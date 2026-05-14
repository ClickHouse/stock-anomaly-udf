import {
  auctionFeed,
  auctionDailyCounts,
  auctionStats,
  auctionTopSymbols,
} from "@/lib/queries";
import { parseWindowParam } from "@/lib/window";
import AuctionView from "./view";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ w?: string }> };

export default async function AuctionPage({ searchParams }: Props) {
  const { w } = await searchParams;
  const windowSeconds = parseWindowParam(w);
  const [feed, daily, stats, topSymbols] = await Promise.all([
    auctionFeed({ windowSeconds, limit: 100 }),
    auctionDailyCounts({ windowSeconds }),
    auctionStats({ windowSeconds }),
    auctionTopSymbols({ windowSeconds, limit: 10 }),
  ]);
  return (
    <AuctionView
      initialWindowSeconds={windowSeconds}
      initialFeed={feed}
      initialDaily={daily}
      initialStats={stats}
      initialTopSymbols={topSymbols}
    />
  );
}
