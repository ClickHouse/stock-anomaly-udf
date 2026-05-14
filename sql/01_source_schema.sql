-- Source data tables on ClickHouse Cloud.
--
-- `trades` holds raw equity trade ticks ingested from upstream (e.g. Polygon).
-- `trades_embeddings` holds one row per scored trade — same fields plus a
-- 32-dim `embedding` and `recon_score` produced by the `embed_trade` UDF.
-- The webapp queries `trades_embeddings` exclusively.

CREATE TABLE IF NOT EXISTS default.trades
(
    sym         LowCardinality(String),  -- ticker (e.g. 'AAPL', 'SPY')
    i           String,                  -- trade ID
    x           UInt8,                   -- exchange code
    p           Float64,                 -- price
    s           UInt64,                  -- size (shares)
    c           Array(UInt8),            -- condition codes
    t           UInt64,                  -- trade timestamp, Unix ms UTC
    q           UInt64,                  -- sequence number
    z           UInt8,                   -- tape (1=A, 2=B, 3=C)
    trfi        UInt64,                  -- TRF ID
    trft        UInt64,                  -- TRF timestamp
    inserted_at UInt64                   -- ingest timestamp, Unix ms UTC
)
ENGINE = MergeTree
ORDER BY (sym, t)
PARTITION BY toYYYYMM(fromUnixTimestamp64Milli(t, 'America/New_York'));


CREATE TABLE IF NOT EXISTS default.trades_embeddings
(
    sym         LowCardinality(String),
    i           String,
    x           UInt8,
    p           Float64,
    s           UInt64,
    c           Array(UInt8),
    t           UInt64,
    q           UInt64,
    z           UInt8,
    trfi        UInt64,
    trft        UInt64,
    inserted_at UInt64,
    recon_score Float32,                 -- autoencoder reconstruction error
    embedding   Array(Float32)           -- 32-dim latent vector
)
ENGINE = MergeTree
ORDER BY (sym, t)
PARTITION BY toYYYYMM(fromUnixTimestamp64Milli(t, 'America/New_York'));
