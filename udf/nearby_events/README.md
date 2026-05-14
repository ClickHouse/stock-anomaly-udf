# `nearby_events` UDF

Multi-source aggregator for context around an anomalous trade. Given a
`(sym, t, window_min)`, fans out in parallel to:

- **Polygon News API** (Polygon recently rebranded as **Massive**; the
  `api.polygon.io` endpoints still respond as before)
- **SEC EDGAR** (free, public; no API key)

Returns a JSON-encoded array of events sorted by timestamp.

## Files

| File | Purpose |
|---|---|
| `main.py` | Entry point. Reads TSV on stdin, writes JSON-encoded events on stdout. |
| `requirements.txt` | `requests==2.32.3` |

## Signature

```sql
nearby_events(sym String, t UInt64, window_min UInt32) → String
```

The returned string is a JSON array. Use `JSONExtract*` functions to
consume it from SQL:

```sql
SELECT
    sym, t,
    JSONExtractInt(nearby_events(sym, t, 60), 'length') AS n_events,
    JSONExtractString(nearby_events(sym, t, 60), 0, 'title') AS top_title
FROM trades_embeddings
WHERE recon_score > 1.0
LIMIT 5;
```

## Why this is a UDF and not a `url()` call

`url()` can hit one HTTP endpoint per call. This UDF:

- **Fans out in parallel** to N sources via `ThreadPoolExecutor` and
  merges the results in a single Python call. Chaining `url()` reads in
  SQL serializes the requests.
- **Caches per-process** with an LRU. Materialized views that call this
  for every row coalesce repeated `(sym, t, window)` lookups in the same
  pool process.
- **Loads auth from env** (Polygon API key). The key never appears in
  SQL or query logs.
- **Reuses a single `requests.Session()`** across the pool process's
  lifetime. HTTP keep-alive cuts per-call latency vs. a fresh TCP
  connection per `url()` invocation.

## Required environment variables (set in the Cloud UDF deployment page)

| Variable | Required | Notes |
|---|---|---|
| `POLYGON_API_KEY` | yes (for news) | Same key you used for the trade-data feed. Without it, the news source returns empty. |
| `HTTP_USER_AGENT` | optional | SEC requires a descriptive User-Agent. Default `stockhouse-udf nearby_events (contact: ops@example.com)`. |
