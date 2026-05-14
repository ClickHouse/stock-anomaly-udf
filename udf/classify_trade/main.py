#!/usr/bin/env python3
"""ClickHouse UDF: classify_trade

Given a (sym, t), gather context via the network and ask an LLM to
classify the most likely cause of the anomalous trade. Returns a tuple
of (cause, confidence, summary).

`cause` is constrained to a fixed taxonomy via Anthropic's tool-use
mechanism — the model is forced to call a tool whose input_schema is a
JSON schema with an enum on the `cause` field, so the response is
always parseable and the cause is always one of the known values.

Output format: TabSeparated tuple
    ('earnings',0.92,'LLY traded heavily around its Q1 earnings...')

Required env: ANTHROPIC_API_KEY, POLYGON_API_KEY (for context fetch).
"""
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import requests

ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY", "")
POLYGON_API_KEY = os.environ.get("POLYGON_API_KEY", "")
ANTHROPIC_MODEL = os.environ.get("ANTHROPIC_MODEL", "claude-haiku-4-5")
USER_AGENT = os.environ.get(
    "HTTP_USER_AGENT",
    "stockhouse-udf classify_trade (contact: ops@example.com)",
)

SESSION = requests.Session()
SESSION.headers.update({"User-Agent": USER_AGENT})

_CACHE: dict = {}
_CACHE_MAX = 512

CAUSES = [
    "earnings",
    "m_and_a",
    "halt",
    "rumor",
    "sector_move",
    "block_trade",
    "no_news_found",
]

CLASSIFY_TOOL = {
    "name": "report_classification",
    "description": (
        "Report the most likely cause of an anomalous equity trade based on "
        "available news and filings context. If the context contains no "
        "relevant signal, use `no_news_found` and set confidence accordingly."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "cause": {
                "type": "string",
                "enum": CAUSES,
                "description": "Most likely cause of the anomalous trade.",
            },
            "confidence": {
                "type": "number",
                "minimum": 0.0,
                "maximum": 1.0,
                "description": "Confidence in the chosen cause, 0–1.",
            },
            "summary": {
                "type": "string",
                "maxLength": 400,
                "description": (
                    "One to two sentences in plain English explaining what's "
                    "happening with this trade and why it scored anomalously."
                ),
            },
        },
        "required": ["cause", "confidence", "summary"],
    },
}

SYSTEM_PROMPT = (
    "You are a financial analyst assistant. You receive a single anomalous "
    "equity trade plus contextual signals (recent news headlines, recent SEC "
    "filings). Your job is to classify the most likely *cause* of the "
    "anomalous trade from a fixed taxonomy, and write a short summary. Call "
    "the report_classification tool exactly once. Be conservative: if the "
    "context doesn't support a strong classification, return "
    "no_news_found with low confidence."
)


# --- Context fetchers (copied minimally from nearby_events) ------------------

def _iso(t_seconds: int) -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t_seconds))


def _polygon_news(sym: str, t_ms: int, window_ms: int) -> list:
    if not POLYGON_API_KEY:
        return []
    lo = (t_ms - window_ms) // 1000
    hi = (t_ms + window_ms) // 1000
    try:
        r = SESSION.get(
            "https://api.polygon.io/v2/reference/news",
            params={
                "ticker": sym,
                "published_utc.gte": _iso(lo),
                "published_utc.lte": _iso(hi),
                "limit": 10,
                "apiKey": POLYGON_API_KEY,
            },
            timeout=5,
        )
        r.raise_for_status()
        return [
            {
                "ts": item.get("published_utc", ""),
                "title": item.get("title", "")[:240],
                "publisher": item.get("publisher", {}).get("name", ""),
            }
            for item in r.json().get("results", [])
        ]
    except Exception:
        return []


_TICKER_TO_CIK: dict | None = None


def _ticker_to_cik(sym: str) -> str | None:
    global _TICKER_TO_CIK
    if _TICKER_TO_CIK is None:
        try:
            r = SESSION.get(
                "https://www.sec.gov/files/company_tickers.json",
                timeout=10,
            )
            r.raise_for_status()
            _TICKER_TO_CIK = {
                v["ticker"]: str(v["cik_str"]).zfill(10)
                for v in r.json().values()
            }
        except Exception:
            _TICKER_TO_CIK = {}
    return _TICKER_TO_CIK.get(sym.replace(".", "-"))


def _sec_filings(sym: str, t_ms: int, window_ms: int) -> list:
    cik = _ticker_to_cik(sym)
    if not cik:
        return []
    try:
        r = SESSION.get(
            f"https://data.sec.gov/submissions/CIK{cik}.json",
            timeout=5,
        )
        r.raise_for_status()
        recent = r.json().get("filings", {}).get("recent", {})
        forms = recent.get("form", [])[:50]
        dates = recent.get("filingDate", [])[:50]
        out = []
        for form, date in zip(forms, dates):
            try:
                ts_ms = int(time.mktime(time.strptime(date, "%Y-%m-%d"))) * 1000
            except Exception:
                continue
            if abs(ts_ms - t_ms) > window_ms:
                continue
            out.append({"form": form, "date": date})
        return out
    except Exception:
        return []


# --- LLM call ----------------------------------------------------------------

def _classify(sym: str, t_ms: int, news: list, filings: list) -> dict:
    if not ANTHROPIC_API_KEY:
        return {
            "cause": "no_news_found",
            "confidence": 0.0,
            "summary": "ANTHROPIC_API_KEY not configured.",
        }
    trade_dt = time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime(t_ms / 1000))
    user_block = (
        f"Anomalous trade: {sym} at {trade_dt}.\n\n"
        f"News headlines within ±2h:\n"
        + ("\n".join(f"- [{n['ts']}] ({n['publisher']}) {n['title']}" for n in news) if news else "(none)")
        + "\n\nSEC filings within ±48h:\n"
        + ("\n".join(f"- {f['date']}: {f['form']}" for f in filings) if filings else "(none)")
    )
    try:
        r = SESSION.post(
            "https://api.anthropic.com/v1/messages",
            headers={
                "x-api-key": ANTHROPIC_API_KEY,
                "anthropic-version": "2023-06-01",
                "content-type": "application/json",
            },
            json={
                "model": ANTHROPIC_MODEL,
                "max_tokens": 512,
                "tools": [CLASSIFY_TOOL],
                "tool_choice": {"type": "tool", "name": "report_classification"},
                "system": SYSTEM_PROMPT,
                "messages": [{"role": "user", "content": user_block}],
            },
            timeout=20,
        )
        r.raise_for_status()
        for block in r.json().get("content", []):
            if block.get("type") == "tool_use" and block.get("name") == "report_classification":
                tool_in = block.get("input", {})
                cause = tool_in.get("cause")
                if cause not in CAUSES:
                    cause = "no_news_found"
                return {
                    "cause": cause,
                    "confidence": float(tool_in.get("confidence", 0.0)),
                    "summary": str(tool_in.get("summary", ""))[:400],
                }
        return {"cause": "no_news_found", "confidence": 0.0, "summary": "model returned no tool call"}
    except Exception as e:
        return {"cause": "no_news_found", "confidence": 0.0, "summary": f"llm error: {str(e)[:120]}"}


def _explain(sym: str, t_ms: int) -> dict:
    cache_key = (sym, t_ms // 60000)  # bucket to minute
    if cache_key in _CACHE:
        return _CACHE[cache_key]
    window_news_ms = 2 * 60 * 60 * 1000     # ±2h news
    window_filing_ms = 48 * 60 * 60 * 1000  # ±48h filings
    with ThreadPoolExecutor(max_workers=2) as ex:
        f_news = ex.submit(_polygon_news, sym, t_ms, window_news_ms)
        f_sec = ex.submit(_sec_filings, sym, t_ms, window_filing_ms)
        news = f_news.result() or []
        filings = f_sec.result() or []
    result = _classify(sym, t_ms, news, filings)
    if len(_CACHE) >= _CACHE_MAX:
        _CACHE.clear()
    _CACHE[cache_key] = result
    return result


# --- TabSeparated tuple output -----------------------------------------------

def _ts_escape(s: str) -> str:
    return (
        s.replace("\\", "\\\\")
        .replace("'", "\\'")
        .replace("\n", "\\n")
        .replace("\r", "\\r")
        .replace("\t", "\\t")
    )


def main() -> None:
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            sym, t_str = line.rstrip("\n").split("\t")
            result = _explain(sym, int(t_str))
            cause = _ts_escape(result["cause"])
            summary = _ts_escape(result["summary"])
            conf = float(result["confidence"])
            print(f"('{cause}',{conf:.4f},'{summary}')")
        except Exception as e:
            err = _ts_escape(str(e)[:200])
            print(f"('no_news_found',0.0000,'error: {err}')")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
