-- Example queries that call the two network UDFs.
--
-- Both functions need to be deployed via the Cloud UDF page (private beta
-- feature, requires network-access UDFs to be enabled). See:
--   udf/nearby_events/README.md
--   udf/classify_trade/README.md
--   udf/cloud-deployment.md (deployment settings + env vars)
--
-- These are called on-demand from the webapp, not in materialized views,
-- to keep external-API spend bounded.


-- 1. nearby_events: news + SEC filings near a trade. Returns a JSON string;
-- use JSONExtract* to read fields out of it.
SELECT
    sym,
    fromUnixTimestamp64Milli(t, 'America/New_York') AS ts,
    recon_score,
    nearby_events(sym, t, 120)                              AS events_json,
    JSONLength(nearby_events(sym, t, 120))                  AS n_events
FROM default.trades_embeddings
WHERE recon_score > 1.0
  AND sym = 'LLY'
ORDER BY recon_score DESC
LIMIT 5;


-- 2. classify_trade: LLM-based cause classification. Returns a tuple of
-- (cause, confidence, summary).
SELECT
    sym,
    fromUnixTimestamp64Milli(t, 'America/New_York') AS ts,
    recon_score,
    c.1 AS cause,
    c.2 AS confidence,
    c.3 AS summary
FROM default.trades_embeddings
ARRAY JOIN classify_trade(sym, t) AS c
WHERE recon_score > 5.0
ORDER BY recon_score DESC
LIMIT 10;


-- 3. Classifications for the top anomalous trade of each S&P 500 symbol
-- in the last hour. The per-process LRU caches inside both UDFs mean repeated
-- (sym, minute-bucket) calls are free, so this scales surprisingly well.
WITH top_per_sym AS (
    SELECT sym, argMax(t, recon_score) AS t
    FROM default.trades_embeddings
    WHERE t >= toUnixTimestamp64Milli(now() - INTERVAL 1 HOUR)
      AND NOT has(c, 15) AND NOT has(c, 12)
    GROUP BY sym
    ORDER BY max(recon_score) DESC
    LIMIT 20
)
SELECT
    sym,
    fromUnixTimestamp64Milli(t, 'America/New_York') AS ts,
    classify_trade(sym, t).1 AS cause,
    classify_trade(sym, t).2 AS confidence,
    classify_trade(sym, t).3 AS summary
FROM top_per_sym
ORDER BY confidence DESC;
