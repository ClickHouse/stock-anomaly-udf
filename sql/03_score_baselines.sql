-- Per-symbol recon_score baselines, refreshed hourly.
--
-- The webapp's "anomaly" definition is relative to each symbol's lifetime
-- p95 — surfacing windows that are unusual *for that symbol* rather than
-- using a fixed global threshold that's meaningless for inherently
-- high-baseline tickers (e.g. high-priced stocks where every trade scores
-- elevated). This refreshable MV pre-computes the per-symbol distribution
-- so the dashboard query doesn't have to scan history on every request.
--
-- Target table is plain MergeTree (SharedMergeTree on ClickHouse Cloud) —
-- REFRESH EVERY without APPEND atomically truncates + replaces, so no
-- dedup logic is required at read time.

CREATE TABLE IF NOT EXISTS default.trades_baselines
(
    sym         LowCardinality(String),
    p50         Float32,
    p95         Float32,
    p99         Float32,
    mean        Float32,
    trade_count UInt64,
    min_score   Float32,
    max_score   Float32,
    computed_at DateTime
)
ENGINE = MergeTree
ORDER BY sym;


CREATE MATERIALIZED VIEW IF NOT EXISTS default.trades_baselines_mv
REFRESH EVERY 1 HOUR
TO default.trades_baselines
AS
SELECT sym, p50, p95, p99, mean, trade_count, min_score, max_score, computed_at
FROM (
  SELECT
    sym,
    quantiles(0.5, 0.95, 0.99)(recon_score) AS qs,
    qs[1]            AS p50,
    qs[2]            AS p95,
    qs[3]            AS p99,
    avg(recon_score) AS mean,
    count()          AS trade_count,
    min(recon_score) AS min_score,
    max(recon_score) AS max_score,
    now()            AS computed_at
  FROM default.trades_embeddings
  WHERE NOT has(c, 15) AND NOT has(c, 12)  -- exclude auction prints
  GROUP BY sym
);
