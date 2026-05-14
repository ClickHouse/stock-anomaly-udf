import "server-only";
import { runQuery } from "./ch";

// All queries operate on `stockhouse.trades_embeddings`.
// Auction codes (15 = closing print, 12 = opening print) are excluded by
// default — set `excludeAuctions=false` to include them.

// ----------------------------------------------------------------------------
// Leaderboard: top symbols by max recon_score in a rolling window
// ----------------------------------------------------------------------------
export type LeaderboardRow = {
  sym: string;
  anomaly_count: number;
  baseline_p95: number;
  max_score: number;
  avg_score: number;
  p50_score: number;
  p95_score: number;
  p99_score: number;
  total_volume: number;
  anomaly_volume: number;
  pct_of_volume: number;
  open_price: number;
  high_price: number;
  low_price: number;
  close_price: number;
};

export async function leaderboard(params: {
  windowSeconds: number;
  limit?: number;
  excludeAuctions?: boolean;
  symbolFilter?: readonly string[];
}): Promise<LeaderboardRow[]> {
  const limit = params.limit ?? 50;
  const excludeAuctions = params.excludeAuctions ?? true;
  const cutoffMs = Date.now() - params.windowSeconds * 1000;
  const auctionFilterE = excludeAuctions
    ? "AND NOT has(e.c, 15) AND NOT has(e.c, 12)"
    : "";
  const symbolClauseE =
    params.symbolFilter && params.symbolFilter.length > 0
      ? "AND e.sym IN ({symbols:Array(String)})"
      : "";
  // Lifetime per-symbol p95 baselines are pre-computed by the refreshable
  // materialized view `stockhouse.trades_baselines_mv` (refreshes every 1h).
  // `anomaly_count` here is "trades in the window whose score exceeds the
  // symbol's own baseline p95" — surfaces "unusual for this symbol" rather
  // than "high-baseline tickers like BRK.A / LLY". The MV does an atomic
  // truncate+replace each refresh, so the target table needs no dedup logic.
  const sql = `
    SELECT
        e.sym                                                   AS sym,
        countIf(e.recon_score > b.p95)                          AS anomaly_count,
        round(any(b.p95), 4)                                    AS baseline_p95,
        toUInt64(sum(e.s))                                      AS total_volume,
        toUInt64(sumIf(e.s, e.recon_score > b.p95))             AS anomaly_volume,
        round(
          if(sum(e.s) > 0,
             sumIf(e.s, e.recon_score > b.p95) * 100.0 / sum(e.s),
             0),
          2
        )                                                       AS pct_of_volume,
        round(argMin(e.p, e.t), 4)                              AS open_price,
        round(max(e.p), 4)                                      AS high_price,
        round(min(e.p), 4)                                      AS low_price,
        round(argMax(e.p, e.t), 4)                              AS close_price,
        round(maxIf(e.recon_score, e.recon_score > b.p95), 3)   AS max_score,
        round(avgIf(e.recon_score, e.recon_score > b.p95), 4)   AS avg_score,
        quantilesIf(0.50, 0.95, 0.99)(e.recon_score, e.recon_score > b.p95) AS qs,
        round(qs[1], 4)                                         AS p50_score,
        round(qs[2], 4)                                         AS p95_score,
        round(qs[3], 4)                                         AS p99_score
    FROM stockhouse.trades_embeddings AS e
    INNER JOIN stockhouse.trades_baselines AS b ON e.sym = b.sym
    WHERE e.t >= {cutoff_ms:UInt64}
      ${auctionFilterE}
      ${symbolClauseE}
    GROUP BY e.sym
    HAVING anomaly_count >= 2
    ORDER BY pct_of_volume DESC
    LIMIT {row_limit:UInt32}
  `;
  const queryParams: Record<string, unknown> = {
    cutoff_ms: cutoffMs,
    row_limit: limit,
  };
  if (symbolClauseE) queryParams.symbols = params.symbolFilter;
  return runQuery<LeaderboardRow>(sql, queryParams);
}

// ----------------------------------------------------------------------------
// Time-series: hourly anomaly counts over a window
// ----------------------------------------------------------------------------
export type TimeSeriesRow = {
  hour: string;
  anomaly_count: number;
  severe_count: number;
  p99_score: number;
};

export async function timeSeries(params: {
  windowSeconds: number;
  minScore?: number;
  excludeAuctions?: boolean;
  symbolFilter?: readonly string[];
}): Promise<TimeSeriesRow[]> {
  const minScore = params.minScore ?? 0.062;
  const excludeAuctions = params.excludeAuctions ?? true;
  const cutoffMs = Date.now() - params.windowSeconds * 1000;
  const auctionFilter = excludeAuctions
    ? "AND NOT has(c, 15) AND NOT has(c, 12)"
    : "";
  const symbolClause =
    params.symbolFilter && params.symbolFilter.length > 0
      ? "AND sym IN ({symbols:Array(String)})"
      : "";
  const sql = `
    SELECT
        toString(toStartOfHour(fromUnixTimestamp64Milli(t, 'America/New_York'))) AS hour,
        count()                                  AS anomaly_count,
        countIf(recon_score > 0.233)             AS severe_count,
        round(quantile(0.99)(recon_score), 4)    AS p99_score
    FROM stockhouse.trades_embeddings
    WHERE t >= {cutoff_ms:UInt64}
      AND recon_score > {min_score:Float32}
      ${auctionFilter}
      ${symbolClause}
    GROUP BY hour
    ORDER BY hour
  `;
  const queryParams: Record<string, unknown> = {
    cutoff_ms: cutoffMs,
    min_score: minScore,
  };
  if (symbolClause) queryParams.symbols = params.symbolFilter;
  return runQuery<TimeSeriesRow>(sql, queryParams);
}

// ----------------------------------------------------------------------------
// Symbol stats: header card for the drilldown page
//
// `anomaly_count` is defined relative to the symbol's *own* lifetime p95
// recon_score baseline. For a typical hour this gives roughly ~5% (matching
// the definition of p95). For a spiky hour it can climb well above that —
// signalling "this window is unusual *for this symbol*" rather than using a
// global threshold that's meaningless for high-baseline tickers like LLY or
// BRK.A.
// ----------------------------------------------------------------------------
export type SymbolStats = {
  sym: string;
  total_trades: number;
  anomaly_count: number;
  baseline_p95: number;
  max_score: number;
  earliest_ms: number;
  latest_ms: number;
};

export async function symbolStats(params: {
  sym: string;
  windowSeconds?: number;
  excludeAuctions?: boolean;
}): Promise<SymbolStats | null> {
  const excludeAuctions = params.excludeAuctions ?? true;
  // Pre-computed lifetime p95 baseline is read from the refreshable MV
  // target table (refreshes hourly) instead of being recomputed per request.
  const auctionFilterE = excludeAuctions
    ? "AND NOT has(e.c, 15) AND NOT has(e.c, 12)"
    : "";
  const sinceClauseE =
    params.windowSeconds != null ? `AND e.t >= {cutoff_ms:UInt64}` : "";
  const sql = `
    SELECT
        e.sym                                          AS sym,
        count()                                        AS total_trades,
        countIf(e.recon_score > b.p95)                 AS anomaly_count,
        round(any(b.p95), 4)                           AS baseline_p95,
        round(max(e.recon_score), 3)                   AS max_score,
        min(e.t)                                       AS earliest_ms,
        max(e.t)                                       AS latest_ms
    FROM stockhouse.trades_embeddings AS e
    INNER JOIN stockhouse.trades_baselines AS b ON e.sym = b.sym
    WHERE e.sym = {sym:String}
      ${sinceClauseE}
      ${auctionFilterE}
    GROUP BY e.sym
  `;
  const rows = await runQuery<SymbolStats>(sql, {
    sym: params.sym,
    cutoff_ms:
      params.windowSeconds != null
        ? Date.now() - params.windowSeconds * 1000
        : 0,
  });
  return rows[0] ?? null;
}

// ----------------------------------------------------------------------------
// Symbol anomaly feed: trades ordered by recon_score
// ----------------------------------------------------------------------------
export type SymbolFeedRow = {
  sym: string;
  ts: string;
  t: number;
  q: number;
  p: number;
  s: number;
  x: number;
  c: number[];
  recon_score: number;
  log_score: number;
};

export async function symbolFeed(params: {
  sym: string;
  windowSeconds?: number;
  minScore?: number;
  limit?: number;
  excludeAuctions?: boolean;
}): Promise<SymbolFeedRow[]> {
  const minScore = params.minScore ?? 0.031;
  const limit = params.limit ?? 200;
  const excludeAuctions = params.excludeAuctions ?? true;
  const auctionFilter = excludeAuctions
    ? "AND NOT has(c, 15) AND NOT has(c, 12)"
    : "";
  const sinceClause =
    params.windowSeconds != null ? `AND t >= {cutoff_ms:UInt64}` : "";
  const sql = `
    SELECT
        sym,
        toString(fromUnixTimestamp64Milli(t, 'America/New_York'))  AS ts,
        t,
        q,
        p,
        s,
        x,
        c,
        recon_score,
        log(recon_score + 1)                                       AS log_score
    FROM stockhouse.trades_embeddings
    WHERE sym = {sym:String}
      AND recon_score > {min_score:Float32}
      ${sinceClause}
      ${auctionFilter}
    ORDER BY recon_score DESC
    LIMIT {row_limit:UInt32}
  `;
  return runQuery<SymbolFeedRow>(sql, {
    sym: params.sym,
    min_score: minScore,
    row_limit: limit,
    cutoff_ms:
      params.windowSeconds != null
        ? Date.now() - params.windowSeconds * 1000
        : 0,
  });
}

// ----------------------------------------------------------------------------
// Symbol candles: OHLC bars bucketed by an interval that scales with the window
// ----------------------------------------------------------------------------
export type CandleRow = {
  bucket_ms: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

// Pick a bucket size whose count produces a readable chart (~60–200 candles).
function bucketSecondsFor(windowSeconds: number): number {
  if (windowSeconds <= 3600) return 60; // 1h → 1-min candles (60 bars)
  if (windowSeconds <= 86400) return 600; // 24h → 10-min candles (144 bars)
  return 3600; // 7d → 1-hour candles (168 bars)
}

export async function symbolCandles(params: {
  sym: string;
  windowSeconds: number;
  excludeAuctions?: boolean;
}): Promise<CandleRow[]> {
  const excludeAuctions = params.excludeAuctions ?? true;
  const auctionFilter = excludeAuctions
    ? "AND NOT has(c, 15) AND NOT has(c, 12)"
    : "";
  const cutoffMs = Date.now() - params.windowSeconds * 1000;
  const bucketSec = bucketSecondsFor(params.windowSeconds);
  const sql = `
    SELECT
      toUInt64(toUnixTimestamp(toStartOfInterval(
        fromUnixTimestamp64Milli(t, 'America/New_York'),
        toIntervalSecond({bucket_sec:UInt32})
      )) * 1000)             AS bucket_ms,
      round(argMin(p, t), 4) AS open,
      round(max(p), 4)       AS high,
      round(min(p), 4)       AS low,
      round(argMax(p, t), 4) AS close,
      toUInt64(sum(s))       AS volume
    FROM stockhouse.trades_embeddings
    WHERE sym = {sym:String}
      AND t >= {cutoff_ms:UInt64}
      ${auctionFilter}
    GROUP BY bucket_ms
    ORDER BY bucket_ms
  `;
  return runQuery<CandleRow>(sql, {
    sym: params.sym,
    cutoff_ms: cutoffMs,
    bucket_sec: bucketSec,
  });
}

// ----------------------------------------------------------------------------
// Auction Print Monitor
//
// Auction prints (closing print c=15, opening print c=12) carry recon_scores
// orders of magnitude higher than regular trades and are explicitly excluded
// from every other view. This page is where they live.
// ----------------------------------------------------------------------------
export type AuctionRow = {
  sym: string;
  t: number;
  q: number;
  ts: string;
  p: number;
  s: number;
  x: number;
  z: number;
  notional: number;
  recon_score: number;
  c_kind: "open" | "close";
};

export async function auctionFeed(params: {
  windowSeconds: number;
  includeOpen?: boolean;
  includeClose?: boolean;
  limit?: number;
}): Promise<AuctionRow[]> {
  const limit = params.limit ?? 100;
  const includeOpen = params.includeOpen ?? true;
  const includeClose = params.includeClose ?? true;
  let auctionClause: string;
  if (includeOpen && includeClose)
    auctionClause = "AND (has(c, 12) OR has(c, 15))";
  else if (includeOpen) auctionClause = "AND has(c, 12)";
  else if (includeClose) auctionClause = "AND has(c, 15)";
  else return [];
  const cutoffMs = Date.now() - params.windowSeconds * 1000;
  const sql = `
    WITH fromUnixTimestamp64Milli(t, 'America/New_York') AS ts_dt
    SELECT
      sym, t, q, p, s, x, z,
      toString(ts_dt)                       AS ts,
      round(p * toFloat64(s), 2)            AS notional,
      recon_score,
      if(has(c, 15), 'close', 'open')       AS c_kind
    FROM stockhouse.trades_embeddings
    WHERE t >= {cutoff_ms:UInt64}
      ${auctionClause}
    ORDER BY recon_score DESC
    LIMIT {row_limit:UInt32}
  `;
  return runQuery<AuctionRow>(sql, {
    cutoff_ms: cutoffMs,
    row_limit: limit,
  });
}

export type AuctionDailyRow = {
  day: string;
  open_count: number;
  close_count: number;
};

export async function auctionDailyCounts(params: {
  windowSeconds: number;
}): Promise<AuctionDailyRow[]> {
  const cutoffMs = Date.now() - params.windowSeconds * 1000;
  const sql = `
    WITH fromUnixTimestamp64Milli(t, 'America/New_York') AS ts_dt
    SELECT
      toString(toDate(ts_dt))                AS day,
      countIf(has(c, 12))                    AS open_count,
      countIf(has(c, 15))                    AS close_count
    FROM stockhouse.trades_embeddings
    WHERE t >= {cutoff_ms:UInt64}
      AND (has(c, 12) OR has(c, 15))
    GROUP BY day
    ORDER BY day
  `;
  return runQuery<AuctionDailyRow>(sql, { cutoff_ms: cutoffMs });
}

export type AuctionStats = {
  total_count: number;
  total_notional: number;
  max_score: number;
  brk_notional: number;
};

export async function auctionStats(params: {
  windowSeconds: number;
}): Promise<AuctionStats | null> {
  const cutoffMs = Date.now() - params.windowSeconds * 1000;
  const sql = `
    SELECT
      count()                                    AS total_count,
      round(sum(p * toFloat64(s)), 2)            AS total_notional,
      round(max(recon_score), 3)                 AS max_score,
      round(sumIf(p * toFloat64(s), sym = 'BRK.A'), 2) AS brk_notional
    FROM stockhouse.trades_embeddings
    WHERE t >= {cutoff_ms:UInt64}
      AND (has(c, 12) OR has(c, 15))
  `;
  const rows = await runQuery<AuctionStats>(sql, { cutoff_ms: cutoffMs });
  return rows[0] ?? null;
}

export type AuctionTopSymbolRow = {
  sym: string;
  notional: number;
  count: number;
};

export async function auctionTopSymbols(params: {
  windowSeconds: number;
  limit?: number;
}): Promise<AuctionTopSymbolRow[]> {
  const limit = params.limit ?? 10;
  const cutoffMs = Date.now() - params.windowSeconds * 1000;
  const sql = `
    SELECT
      sym,
      round(sum(p * toFloat64(s)), 2) AS notional,
      count()                         AS count
    FROM stockhouse.trades_embeddings
    WHERE t >= {cutoff_ms:UInt64}
      AND (has(c, 12) OR has(c, 15))
    GROUP BY sym
    ORDER BY notional DESC
    LIMIT {row_limit:UInt32}
  `;
  return runQuery<AuctionTopSymbolRow>(sql, {
    cutoff_ms: cutoffMs,
    row_limit: limit,
  });
}

// ----------------------------------------------------------------------------
// Model Drift Monitor
//
// Weekly aggregates of recon_score to detect distribution shift. Rising p99
// week-over-week = model is finding more extreme scores than its training
// baseline expected.
// ----------------------------------------------------------------------------
export type WeeklyDriftRow = {
  week: string;
  count: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  avg: number;
};

export async function weeklyDriftStats(params: {
  weeks: number;
  symbolFilter?: readonly string[];
  excludeAuctions?: boolean;
}): Promise<WeeklyDriftRow[]> {
  const excludeAuctions = params.excludeAuctions ?? true;
  const auctionFilter = excludeAuctions
    ? "AND NOT has(c, 15) AND NOT has(c, 12)"
    : "";
  const symbolClause =
    params.symbolFilter && params.symbolFilter.length > 0
      ? "AND sym IN ({symbols:Array(String)})"
      : "";
  const cutoffMs = Date.now() - params.weeks * 7 * 86400 * 1000;
  const sql = `
    SELECT week, count, p50, p95, p99, max, avg FROM (
      SELECT
        toString(toMonday(fromUnixTimestamp64Milli(t, 'America/New_York'))) AS week,
        count()                                  AS count,
        quantiles(0.5, 0.95, 0.99)(recon_score)  AS qs,
        round(qs[1], 5)                          AS p50,
        round(qs[2], 5)                          AS p95,
        round(qs[3], 5)                          AS p99,
        round(max(recon_score), 3)               AS max,
        round(avg(recon_score), 5)               AS avg
      FROM stockhouse.trades_embeddings
      WHERE t >= {cutoff_ms:UInt64}
        ${auctionFilter}
        ${symbolClause}
      GROUP BY week
    )
    ORDER BY week
  `;
  const queryParams: Record<string, unknown> = { cutoff_ms: cutoffMs };
  if (symbolClause) queryParams.symbols = params.symbolFilter;
  return runQuery<WeeklyDriftRow>(sql, queryParams);
}

export type PerSymbolWeeklyRow = {
  sym: string;
  week: string;
  p95: number;
  count: number;
};

export async function perSymbolWeeklyDrift(params: {
  weeks: number;
  symbols: readonly string[];
}): Promise<PerSymbolWeeklyRow[]> {
  const cutoffMs = Date.now() - params.weeks * 7 * 86400 * 1000;
  const sql = `
    SELECT
      sym,
      toString(toMonday(fromUnixTimestamp64Milli(t, 'America/New_York'))) AS week,
      round(quantile(0.95)(recon_score), 5) AS p95,
      count()                                AS count
    FROM stockhouse.trades_embeddings
    WHERE t >= {cutoff_ms:UInt64}
      AND sym IN ({symbols:Array(String)})
      AND NOT has(c, 15) AND NOT has(c, 12)
    GROUP BY sym, week
    ORDER BY sym, week
  `;
  return runQuery<PerSymbolWeeklyRow>(sql, {
    cutoff_ms: cutoffMs,
    symbols: params.symbols,
  });
}

export type TopSymbolRow = {
  sym: string;
  lifetime_p95: number;
  trade_count: number;
};

export async function topSymbolsByActivity(params: {
  symbolFilter?: readonly string[];
  limit?: number;
}): Promise<TopSymbolRow[]> {
  const limit = params.limit ?? 30;
  const symbolClause =
    params.symbolFilter && params.symbolFilter.length > 0
      ? "WHERE sym IN ({symbols:Array(String)})"
      : "";
  const sql = `
    SELECT sym, p95 AS lifetime_p95, trade_count
    FROM stockhouse.trades_baselines
    ${symbolClause}
    ORDER BY trade_count DESC
    LIMIT {row_limit:UInt32}
  `;
  const queryParams: Record<string, unknown> = { row_limit: limit };
  if (symbolClause) queryParams.symbols = params.symbolFilter;
  return runQuery<TopSymbolRow>(sql, queryParams);
}

// ----------------------------------------------------------------------------
// Network-access UDFs: trade context + LLM classification
//
// Both functions live in udf/nearby_events/ and udf/classify_trade/ in the
// public repo. They're called on-demand from the UI (not from an MV), so
// total external-API spend is bounded by user clicks.
// ----------------------------------------------------------------------------
export type NearbyEvent = {
  source: string;
  ts: number;
  title: string;
  url: string;
};

export async function nearbyEvents(params: {
  sym: string;
  t: number;
  windowMin?: number;
}): Promise<NearbyEvent[]> {
  const windowMin = params.windowMin ?? 120;
  const sql = `
    SELECT nearby_events({sym:String}, {t:UInt64}, {win:UInt32}) AS r
  `;
  try {
    const rows = await runQuery<{ r: string }>(sql, {
      sym: params.sym,
      t: params.t,
      win: windowMin,
    });
    if (!rows.length) return [];
    const parsed = JSON.parse(rows[0].r);
    if (!Array.isArray(parsed)) return [];
    return parsed as NearbyEvent[];
  } catch {
    return [];
  }
}

export type ClassifyResult = {
  cause: string;
  confidence: number;
  summary: string;
};

export async function classifyTrade(params: {
  sym: string;
  t: number;
}): Promise<ClassifyResult | null> {
  const sql = `
    SELECT classify_trade({sym:String}, {t:UInt64}) AS r
  `;
  try {
    // CH returns tuples as arrays in JSONEachRow.
    const rows = await runQuery<{ r: [string, number, string] }>(sql, {
      sym: params.sym,
      t: params.t,
    });
    if (!rows.length) return null;
    const [cause, confidence, summary] = rows[0].r;
    return { cause, confidence, summary };
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------
// Similarity search: seed trade (with embedding + 14 input dims)
//
// The 14 dimensions are the raw inputs to the `embed_trade` UDF (per the MV
// definition on stockhouse.trades_embeddings_mv). They're surfaced here for
// the radar chart on the similarity-search page.
// ----------------------------------------------------------------------------
// DIM_LABELS lives in lib/dimensions.ts so client components can import it
// without dragging the `server-only` boundary across.
export type DimVec = readonly number[]; // length 13

export type SimilaritySeed = {
  sym: string;
  t: number;
  q: number;
  p: number;
  s: number;
  x: number;
  c: number[];
  z: number;
  trfi: number;
  trft: number;
  recon_score: number;
  ts: string;
  dims: DimVec;
};

export async function similaritySeed(params: {
  sym: string;
  t: number;
}): Promise<SimilaritySeed | null> {
  const sql = `
    WITH fromUnixTimestamp64Milli(t, 'America/New_York') AS ts_dt
    SELECT
      sym, t, q, p, s, x, c, z, trfi, trft, recon_score,
      toString(ts_dt) AS ts,
      [
        toFloat64(p),
        toFloat64(s),
        toFloat64(x),
        toFloat64(z),
        toFloat64(length(c)),
        toFloat64(trfi),
        toFloat64(trft),
        toFloat64(toHour(ts_dt)),
        toFloat64(toDayOfWeek(ts_dt, 1)),
        sin((toHour(ts_dt) * 2 * pi()) / 24),
        cos((toHour(ts_dt) * 2 * pi()) / 24),
        sin((toDayOfWeek(ts_dt, 1) * 2 * pi()) / 7),
        cos((toDayOfWeek(ts_dt, 1) * 2 * pi()) / 7)
      ] AS dims
    FROM stockhouse.trades_embeddings
    WHERE sym = {sym:String} AND t = {t:UInt64}
    LIMIT 1
  `;
  const rows = await runQuery<SimilaritySeed>(sql, {
    sym: params.sym,
    t: params.t,
  });
  return rows[0] ?? null;
}

// ----------------------------------------------------------------------------
// Lifetime per-dim stats for a symbol (min, max, mean). Used to normalize the
// radar chart so axes have a consistent 0..1 scale across mixed-unit dims.
// ----------------------------------------------------------------------------
export type SymbolDimStats = {
  avg: DimVec;
  min: DimVec;
  max: DimVec;
  trade_count: number;
};

export async function symbolDimStats(params: {
  sym: string;
}): Promise<SymbolDimStats | null> {
  // Reads from the refreshable MV target `stockhouse.trades_dim_baselines`
  // (refreshes every 1 hour) instead of recomputing min/max/avg over the
  // symbol's full history on every request.
  const sql = `
    SELECT
      dim_avg     AS avg,
      dim_min     AS min,
      dim_max     AS max,
      trade_count
    FROM stockhouse.trades_dim_baselines
    WHERE sym = {sym:String}
    LIMIT 1
  `;
  const rows = await runQuery<SymbolDimStats>(sql, { sym: params.sym });
  return rows[0] ?? null;
}

// ----------------------------------------------------------------------------
// Top-N most similar trades to a seed, by cosineDistance on the embedding.
// Same-sym filter (PK prune) — time is already encoded in the embedding so
// no time-range bound is needed (see project memory).
// ----------------------------------------------------------------------------
export type SimilarRow = {
  sym: string;
  t: number;
  q: number;
  p: number;
  s: number;
  x: number;
  c: number[];
  z: number;
  trfi: number;
  trft: number;
  recon_score: number;
  ts: string;
  dist: number;
  dims: DimVec;
};

export async function similarTrades(params: {
  sym: string;
  t: number;
  limit?: number;
}): Promise<SimilarRow[]> {
  const limit = params.limit ?? 50;
  const sql = `
    WITH (
      SELECT embedding FROM stockhouse.trades_embeddings
      WHERE sym = {sym:String} AND t = {t:UInt64}
      LIMIT 1
    ) AS target_embedding,
    fromUnixTimestamp64Milli(t, 'America/New_York') AS ts_dt
    SELECT
      sym, t, q, p, s, x, c, z, trfi, trft, recon_score,
      toString(ts_dt) AS ts,
      round(cosineDistance(embedding, target_embedding), 6) AS dist,
      [
        toFloat64(p),
        toFloat64(s),
        toFloat64(x),
        toFloat64(z),
        toFloat64(length(c)),
        toFloat64(trfi),
        toFloat64(trft),
        toFloat64(toHour(ts_dt)),
        toFloat64(toDayOfWeek(ts_dt, 1)),
        sin((toHour(ts_dt) * 2 * pi()) / 24),
        cos((toHour(ts_dt) * 2 * pi()) / 24),
        sin((toDayOfWeek(ts_dt, 1) * 2 * pi()) / 7),
        cos((toDayOfWeek(ts_dt, 1) * 2 * pi()) / 7)
      ] AS dims
    FROM stockhouse.trades_embeddings
    WHERE sym = {sym:String}
    ORDER BY dist ASC
    LIMIT {row_limit:UInt32}
  `;
  return runQuery<SimilarRow>(sql, {
    sym: params.sym,
    t: params.t,
    row_limit: limit,
  });
}

// ----------------------------------------------------------------------------
// Symbol score distribution: histogram bins for the drilldown sparkline
// ----------------------------------------------------------------------------
export type DistributionRow = {
  log_score_bucket: number;
  trade_count: number;
};

export async function symbolDistribution(params: {
  sym: string;
  excludeAuctions?: boolean;
}): Promise<DistributionRow[]> {
  const excludeAuctions = params.excludeAuctions ?? true;
  const auctionFilter = excludeAuctions
    ? "AND NOT has(c, 15) AND NOT has(c, 12)"
    : "";
  const sql = `
    SELECT
        round(log(recon_score + 1), 1)  AS log_score_bucket,
        count()                         AS trade_count
    FROM stockhouse.trades_embeddings
    WHERE sym = {sym:String}
      ${auctionFilter}
    GROUP BY log_score_bucket
    ORDER BY log_score_bucket
  `;
  return runQuery<DistributionRow>(sql, { sym: params.sym });
}
