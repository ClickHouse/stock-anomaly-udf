-- Materialized view that auto-embeds new trades.
--
-- Every INSERT into `default.trades` fires this MV, which invokes the
-- `embed_trade` UDF (registered in ClickHouse Cloud — see udf/cloud-deployment.md)
-- to produce a 32-dim embedding + reconstruction score per row. Output lands
-- in `default.trades_embeddings`.
--
-- The 14 inputs to `embed_trade` match the autoencoder's training schema:
--   sym_hash, p, s, x, z, num_conditions, trfi, trft,
--   hour_of_day, day_of_week, hour_sin, hour_cos, dow_sin, dow_cos
--
-- The optional `WHERE ts >= ...` predicate is useful when you've done a
-- one-shot bulk backfill up to some cutoff and only want the MV to handle
-- everything newer. Adjust or remove for your deployment.

CREATE MATERIALIZED VIEW IF NOT EXISTS default.trades_embeddings_mv
TO default.trades_embeddings
AS
WITH
    fromUnixTimestamp64Milli(t, 'America/New_York') AS ts,
    embed_trade(
        xxHash32(sym),
        p,
        s,
        x,
        z,
        toUInt64(length(c)),
        trfi,
        trft,
        toUInt8(toHour(ts)),
        toUInt8(toDayOfWeek(ts, 1)),
        sin(((toHour(ts) * 2) * pi()) / 24),
        cos(((toHour(ts) * 2) * pi()) / 24),
        sin(((toDayOfWeek(ts, 1) * 2) * pi()) / 7),
        cos(((toDayOfWeek(ts, 1) * 2) * pi()) / 7)
    ) AS result
SELECT
    sym, i, x, p, s, c, t, q, z, trfi, trft, inserted_at,
    result.2 AS recon_score,
    result.1 AS embedding
FROM default.trades;
