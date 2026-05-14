import {
  weeklyDriftStats,
  perSymbolWeeklyDrift,
  topSymbolsByActivity,
} from "@/lib/queries";
import { SP500_TICKERS } from "@/lib/sp500";
import HealthView from "./view";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ weeks?: string }> };

const DEFAULT_WEEKS = 12;

function parseWeeks(value: string | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_WEEKS;
  // Clamp to the selector's options so a bad URL value can't fire a huge scan.
  return [4, 12, 26, 52].includes(n) ? n : DEFAULT_WEEKS;
}

export default async function HealthPage({ searchParams }: Props) {
  const { weeks: rawWeeks } = await searchParams;
  const weeks = parseWeeks(rawWeeks);

  // Top-N most-active S&P 500 symbols come from the pre-computed baselines
  // table (instant lookup) and we use them to bound the per-symbol query.
  const top = await topSymbolsByActivity({
    symbolFilter: SP500_TICKERS,
    limit: 10,
  });
  const topSymbols = top.map((r) => r.sym);

  const [weekly, perSym] = await Promise.all([
    weeklyDriftStats({ weeks, symbolFilter: SP500_TICKERS }),
    perSymbolWeeklyDrift({ weeks, symbols: topSymbols }),
  ]);

  return (
    <HealthView
      initialWeeks={weeks}
      initialWeekly={weekly}
      initialPerSym={perSym}
      initialTop={top}
    />
  );
}
