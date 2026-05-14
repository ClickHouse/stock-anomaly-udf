import { notFound } from "next/navigation";
import {
  symbolStats,
  symbolFeed,
  symbolCandles,
} from "@/lib/queries";
import { parseWindowParam } from "@/lib/window";
import SymbolView from "./view";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ sym: string }>;
  searchParams: Promise<{ w?: string }>;
};

export default async function SymbolPage({ params, searchParams }: Props) {
  const { sym: raw } = await params;
  const { w } = await searchParams;
  const sym = decodeURIComponent(raw).toUpperCase();
  const windowSeconds = parseWindowParam(w);
  const [stats, feed, candles] = await Promise.all([
    symbolStats({ sym, windowSeconds }),
    symbolFeed({ sym, windowSeconds, limit: 200 }),
    symbolCandles({ sym, windowSeconds }),
  ]);
  if (!stats) notFound();
  return (
    <SymbolView
      sym={sym}
      initialWindowSeconds={windowSeconds}
      initialStats={stats}
      initialFeed={feed}
      initialCandles={candles}
    />
  );
}
