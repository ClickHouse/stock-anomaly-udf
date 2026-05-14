#!/usr/bin/env python3
"""ClickHouse UDF: nearby_events

For a given (sym, t, window_min), fan out to multiple external APIs in
parallel, dedupe, and return a JSON-encoded array of events near that
trade time.

Currently fans out to:
  - Polygon (now branded as "Massive") news API
  - SEC EDGAR (free, public)

This is the kind of work that doesn't fit cleanly into the `url()` table
function:

  - Auth tokens (Polygon API key) read once from env at process startup,
    never visible to the SQL caller.
  - Per-pool-process `requests.Session()` keeps HTTP connections alive
    across calls (every executable_pool process holds the same session
    for its lifetime).
  - Per-process LRU cache so a re-call with the same (sym, t, window) is
    free. Materialized views that hit this from every row will saturate
    the cache for hot symbols.
  - Parallel fan-out via `ThreadPoolExecutor` — multiple `url()` calls
    chained in SQL would serialize them.

Input  (TabSeparated, one row per line):
    sym \\t t_ms \\t window_min

Output (TabSeparated, one row per line):
    JSON-encoded string  e.g.  [{"source":"polygon_news","ts":...,...}, ...]
"""
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import requests

POLYGON_API_KEY = os.environ.get("POLYGON_API_KEY", "")
USER_AGENT = os.environ.get(
    "HTTP_USER_AGENT",
    "stockhouse-udf nearby_events (contact: ops@example.com)",
)

SESSION = requests.Session()
SESSION.headers.update({"User-Agent": USER_AGENT})

_CACHE: dict = {}
_CACHE_MAX = 1024


def _iso(t_seconds: int) -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t_seconds))


def _polygon_news(sym: str, t_ms: int, window_ms: int) -> list:
    """Polygon /v2/reference/news. Filterable by ticker + time window."""
    if not POLYGON_API_KEY:
        return []
    lo = (t_ms - window_ms) // 1000
    hi = (t_ms + window_ms) // 1000
    url = (
        "https://api.polygon.io/v2/reference/news"
        f"?ticker={sym}"
        f"&published_utc.gte={_iso(lo)}"
        f"&published_utc.lte={_iso(hi)}"
        "&limit=10"
        f"&apiKey={POLYGON_API_KEY}"
    )
    try:
        r = SESSION.get(url, timeout=5)
        r.raise_for_status()
        out = []
        for item in r.json().get("results", []):
            ts_iso = item.get("published_utc", "")
            try:
                ts_ms = int(time.mktime(time.strptime(ts_iso[:19], "%Y-%m-%dT%H:%M:%S"))) * 1000
            except Exception:
                ts_ms = 0
            out.append({
                "source": "polygon_news",
                "ts": ts_ms,
                "title": item.get("title", "")[:240],
                "url": item.get("article_url", ""),
            })
        return out
    except Exception:
        return []


# SEC ticker → CIK mapping, fetched once per pool process.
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
    # SEC uses BRK-B / BF-B; our data uses BRK.B / BF.B
    return _TICKER_TO_CIK.get(sym.replace(".", "-"))


def _sec_filings(sym: str, t_ms: int, window_ms: int) -> list:
    """SEC EDGAR recent filings, filtered to those within the time window."""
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
        accessions = recent.get("accessionNumber", [])[:50]
        out = []
        for form, date, _acc in zip(forms, dates, accessions):
            try:
                ts_ms = int(time.mktime(time.strptime(date, "%Y-%m-%d"))) * 1000
            except Exception:
                continue
            if abs(ts_ms - t_ms) > window_ms:
                continue
            out.append({
                "source": "edgar",
                "ts": ts_ms,
                "title": f"{form} filing",
                "url": (
                    "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany"
                    f"&CIK={cik}&type={form}"
                ),
            })
        return out
    except Exception:
        return []


def _events(sym: str, t_ms: int, window_min: int) -> list:
    window_ms = window_min * 60 * 1000
    cache_key = (sym, t_ms // 60000, window_min)  # minute-bucketed
    if cache_key in _CACHE:
        return _CACHE[cache_key]
    with ThreadPoolExecutor(max_workers=2) as ex:
        f_news = ex.submit(_polygon_news, sym, t_ms, window_ms)
        f_sec = ex.submit(_sec_filings, sym, t_ms, window_ms)
        events = (f_news.result() or []) + (f_sec.result() or [])
    # Dedupe by URL, sort chronologically, cap.
    seen = set()
    deduped = []
    for e in events:
        if e["url"] in seen:
            continue
        seen.add(e["url"])
        deduped.append(e)
    deduped.sort(key=lambda e: e["ts"])
    deduped = deduped[:20]
    if len(_CACHE) >= _CACHE_MAX:
        _CACHE.clear()
    _CACHE[cache_key] = deduped
    return deduped


def main() -> None:
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            sym, t_str, w_str = line.rstrip("\n").split("\t")
            events = _events(sym, int(t_str), int(w_str))
            print(json.dumps(events, separators=(",", ":")))
        except Exception as e:
            print(json.dumps({"error": str(e)[:200]}))
        sys.stdout.flush()


if __name__ == "__main__":
    main()
