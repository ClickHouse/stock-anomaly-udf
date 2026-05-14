import { notFound } from "next/navigation";
import {
  similaritySeed,
  similarTrades,
  symbolDimStats,
} from "@/lib/queries";
import { parseWindowParam } from "@/lib/window";
import SimilarView from "./view";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ sym: string; t: string }>;
  searchParams: Promise<{ w?: string }>;
};

export default async function SimilarPage({ params, searchParams }: Props) {
  const { sym: raw, t: tRaw } = await params;
  const { w } = await searchParams;
  const sym = decodeURIComponent(raw).toUpperCase();
  const t = Number(tRaw);
  if (!Number.isFinite(t) || t <= 0) notFound();
  const windowSeconds = parseWindowParam(w);

  // Seed first; the similar-trades query reads its embedding.
  const seed = await similaritySeed({ sym, t });
  if (!seed) notFound();

  const [similar, dimStats] = await Promise.all([
    similarTrades({ sym, t, limit: 50 }),
    symbolDimStats({ sym }),
  ]);
  if (!dimStats) notFound();

  return (
    <SimilarView
      sym={sym}
      windowSeconds={windowSeconds}
      seed={seed}
      similar={similar}
      dimStats={dimStats}
    />
  );
}
