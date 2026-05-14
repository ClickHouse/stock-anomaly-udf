-- Per-symbol input-dimension baselines, refreshed hourly.
--
-- Backs the radar chart on the similarity-search page. For each symbol,
-- stores min / max / avg across all 13 interpretable input dimensions of
-- the `embed_trade` UDF (sym_hash is excluded because it's constant for a
-- given symbol). The webapp uses these to normalize each trade's dims into
-- [0, 1] for radar plotting, anchoring the lifetime avg at 0.5 so every
-- symbol gets a comparable "perfect-polygon" baseline.

CREATE TABLE IF NOT EXISTS default.trades_dim_baselines
(
    sym         LowCardinality(String),
    dim_avg     Array(Float64),
    dim_min     Array(Float64),
    dim_max     Array(Float64),
    trade_count UInt64,
    computed_at DateTime
)
ENGINE = MergeTree
ORDER BY sym;


CREATE MATERIALIZED VIEW IF NOT EXISTS default.trades_dim_baselines_mv
REFRESH EVERY 1 HOUR
TO default.trades_dim_baselines
AS
WITH fromUnixTimestamp64Milli(t, 'America/New_York') AS ts
SELECT
    sym,
    [
        avg(toFloat64(p)),
        avg(toFloat64(s)),
        avg(toFloat64(x)),
        avg(toFloat64(z)),
        avg(toFloat64(length(c))),
        avg(toFloat64(trfi)),
        avg(toFloat64(trft)),
        avg(toFloat64(toHour(ts))),
        avg(toFloat64(toDayOfWeek(ts, 1))),
        avg(sin((toHour(ts) * 2 * pi()) / 24)),
        avg(cos((toHour(ts) * 2 * pi()) / 24)),
        avg(sin((toDayOfWeek(ts, 1) * 2 * pi()) / 7)),
        avg(cos((toDayOfWeek(ts, 1) * 2 * pi()) / 7))
    ] AS dim_avg,
    [
        min(toFloat64(p)),
        min(toFloat64(s)),
        min(toFloat64(x)),
        min(toFloat64(z)),
        min(toFloat64(length(c))),
        min(toFloat64(trfi)),
        min(toFloat64(trft)),
        min(toFloat64(toHour(ts))),
        min(toFloat64(toDayOfWeek(ts, 1))),
        min(sin((toHour(ts) * 2 * pi()) / 24)),
        min(cos((toHour(ts) * 2 * pi()) / 24)),
        min(sin((toDayOfWeek(ts, 1) * 2 * pi()) / 7)),
        min(cos((toDayOfWeek(ts, 1) * 2 * pi()) / 7))
    ] AS dim_min,
    [
        max(toFloat64(p)),
        max(toFloat64(s)),
        max(toFloat64(x)),
        max(toFloat64(z)),
        max(toFloat64(length(c))),
        max(toFloat64(trfi)),
        max(toFloat64(trft)),
        max(toFloat64(toHour(ts))),
        max(toFloat64(toDayOfWeek(ts, 1))),
        max(sin((toHour(ts) * 2 * pi()) / 24)),
        max(cos((toHour(ts) * 2 * pi()) / 24)),
        max(sin((toDayOfWeek(ts, 1) * 2 * pi()) / 7)),
        max(cos((toDayOfWeek(ts, 1) * 2 * pi()) / 7))
    ] AS dim_max,
    count() AS trade_count,
    now() AS computed_at
FROM default.trades_embeddings
WHERE NOT has(c, 15) AND NOT has(c, 12)
GROUP BY sym;
