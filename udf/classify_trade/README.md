# `classify_trade` UDF

Network UDF that classifies an anomalous trade by its most likely cause.
Internally fans out to the Polygon (now branded as Massive) news API and
SEC EDGAR for context, then asks **Anthropic Claude** to classify via
tool-use against a fixed taxonomy.

## Signature

```sql
classify_trade(sym String, t UInt64) → Tuple(cause String, confidence Float32, summary String)
```

`cause` is one of:

```
earnings   m_and_a   halt   rumor   sector_move   block_trade   no_news_found
```

Example:

```sql
WITH classify_trade('LLY', 1778777944818) AS c
SELECT c.1 AS cause, c.2 AS confidence, c.3 AS summary;

/*
┌─cause────┬─confidence─┬─summary──────────────────────────────────────────────┐
│ earnings │       0.92 │ LLY traded heavily following its Q1 earnings release │
│          │            │ at 16:30 ET; the trade lands inside the post-market  │
│          │            │ reaction window with elevated volume across multiple │
│          │            │ exchanges.                                            │
└──────────┴────────────┴──────────────────────────────────────────────────────┘
*/
```

## Why this is a UDF (vs. chained `url()` calls)

1. **Multi-step network pipeline.** The function makes three external
   calls (news, SEC, LLM), in parallel where possible, then assembles
   the result. Expressing this with `url()` would require three CTEs
   plus manual JSON parsing.

2. **Structured LLM output.** The classification is constrained to a
   fixed enum via Anthropic's tool-use mechanism. The tool's
   `input_schema` includes an enum on `cause`, so the response is
   always parseable and always one of the known values. Doing this with
   `url()` would require building a multi-kilobyte JSON request body in
   SQL — possible, but unpleasant.

3. **Auth in env.** Both `ANTHROPIC_API_KEY` and `POLYGON_API_KEY` are
   loaded from environment variables once at pool-process startup. They
   never appear in SQL or query logs.

4. **Per-process LRU cache.** Re-classifying the same trade is free
   within a pool process's lifetime. Useful if the UI calls this on
   hover, or if a materialized view fires it from multiple downstream
   queries.

## Required environment variables

| Variable | Required | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | yes | API key for Anthropic. Without it the UDF returns `no_news_found` with confidence 0. |
| `POLYGON_API_KEY` | yes | Used for the news context. Same key as the trade-data feed. |
| `ANTHROPIC_MODEL` | optional | Defaults to `claude-haiku-4-5`. Override to use a different model. |
| `HTTP_USER_AGENT` | optional | SEC requires a descriptive User-Agent. |

## Cost

Claude Haiku 4.5 input/output token prices are low; a single
classification call is on the order of fractions of a cent. The LRU
cache means repeated calls for the same trade are free. The UI calls
this on-demand (a button on the symbol drilldown), not from every row,
so total cost is bounded by user clicks.
