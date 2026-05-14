import { leaderboard } from "@/lib/queries";
import { SP500_TICKERS } from "@/lib/sp500";
import { parseWindowParam } from "@/lib/window";
import Dashboard from "./dashboard";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ w?: string }> };

export default async function Home({ searchParams }: Props) {
  const { w } = await searchParams;
  const windowSeconds = parseWindowParam(w);
  const initialLeaderboard = await leaderboard({
    windowSeconds,
    limit: 50,
    symbolFilter: SP500_TICKERS,
  });
  return (
    <Dashboard
      initialLeaderboard={initialLeaderboard}
      initialWindowSeconds={windowSeconds}
    />
  );
}
