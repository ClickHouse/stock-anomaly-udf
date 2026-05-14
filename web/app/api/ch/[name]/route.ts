import type { NextRequest } from "next/server";
import {
  leaderboard,
  timeSeries,
  symbolStats,
  symbolFeed,
  symbolDistribution,
  symbolCandles,
  similaritySeed,
  similarTrades,
  symbolDimStats,
  auctionFeed,
  auctionDailyCounts,
  auctionStats,
  auctionTopSymbols,
  weeklyDriftStats,
  perSymbolWeeklyDrift,
  topSymbolsByActivity,
  nearbyEvents,
  classifyTrade,
} from "@/lib/queries";
import { SP500_TICKERS } from "@/lib/sp500";

const HANDLERS = {
  leaderboard,
  "time-series": timeSeries,
  "symbol-stats": symbolStats,
  "symbol-feed": symbolFeed,
  "symbol-distribution": symbolDistribution,
  "symbol-candles": symbolCandles,
  "similarity-seed": similaritySeed,
  "similar-trades": similarTrades,
  "symbol-dim-stats": symbolDimStats,
  "auction-feed": auctionFeed,
  "auction-daily-counts": auctionDailyCounts,
  "auction-stats": auctionStats,
  "auction-top-symbols": auctionTopSymbols,
  "weekly-drift-stats": weeklyDriftStats,
  "per-symbol-weekly-drift": perSymbolWeeklyDrift,
  "top-symbols-by-activity": topSymbolsByActivity,
  "nearby-events": nearbyEvents,
  "classify-trade": classifyTrade,
} as const;

type QueryName = keyof typeof HANDLERS;

// Resolve `scope: 'sp500' | 'all'` (defaults to sp500) into a symbol filter.
// Only applied for cross-symbol aggregate queries — drilldown queries ignore
// the scope and use their own `sym` predicate.
const SCOPE_AWARE: Set<QueryName> = new Set(["leaderboard", "time-series"]);

function resolveScope(name: QueryName, body: Record<string, unknown>) {
  if (!SCOPE_AWARE.has(name)) return body;
  const scope = (body.scope as string | undefined) ?? "sp500";
  // Strip scope so it doesn't reach the query function as an unknown param.
  const rest = { ...body };
  delete rest.scope;
  if (scope === "all") return rest;
  return { ...rest, symbolFilter: SP500_TICKERS };
}

export async function POST(
  req: NextRequest,
  ctx: RouteContext<"/api/ch/[name]">,
) {
  const { name } = await ctx.params;
  const handler = HANDLERS[name as QueryName];
  if (!handler) {
    return Response.json({ error: `Unknown query: ${name}` }, { status: 404 });
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) ?? {};
  } catch {
    // Empty body is fine for queries with all-default params.
  }
  const params = resolveScope(name as QueryName, body);
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = await (handler as any)(params);
    return Response.json({ rows });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 500 });
  }
}
