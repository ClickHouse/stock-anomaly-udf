"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Badge,
  Button,
  Container,
  Dialog,
  Text,
} from "@clickhouse/click-ui";
import styled from "styled-components";
import SimilarityContent from "@/app/similar/SimilarityContent";
import WhyAnomalous from "./WhyAnomalous";
import type {
  SimilarRow,
  SimilaritySeed,
  SymbolDimStats,
} from "@/lib/queries";
import { fmtCompact, fmtFloat, toNum } from "@/lib/format";
import { appendWindow } from "@/lib/window";

const MUTED = "#8a93a3";

const ModalBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  height: min(82vh, 900px);
`;

const HeaderRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
`;

const ContentArea = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
`;

const LoadingBox = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: ${MUTED};
  font-size: 13px;
`;

function fmtTs(ts: string): string {
  return ts.replace("T", " ").slice(0, 19);
}

async function postJson<T>(name: string, params: unknown): Promise<T> {
  const res = await fetch(`/api/ch/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${name}`);
  const json = await res.json();
  return json.rows as T;
}

type Props = {
  sym: string;
  seedT: number | null;
  windowSeconds: number;
  onClose: () => void;
};

export default function SimilarityModal({
  sym,
  seedT,
  windowSeconds,
  onClose,
}: Props) {
  const router = useRouter();
  const [seed, setSeed] = useState<SimilaritySeed | null>(null);
  const [similar, setSimilar] = useState<SimilarRow[]>([]);
  const [dimStats, setDimStats] = useState<SymbolDimStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Track the *current* seed time inside the modal — distinct from the
  // initially-passed seedT so clicking a similar row can re-seed in place.
  // Sync from props using the "previous-prop in state" pattern (per React
  // docs) so re-opens with a different prop reset the internal seed.
  const [currentT, setCurrentT] = useState<number | null>(seedT);
  const [lastPropSeedT, setLastPropSeedT] = useState<number | null>(seedT);
  if (lastPropSeedT !== seedT) {
    setLastPropSeedT(seedT);
    setCurrentT(seedT);
  }

  const open = seedT != null;

  // Fetch all three datasets whenever the active seed changes.
  useEffect(() => {
    if (!open || currentT == null) return;
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const [s, sim, ds] = await Promise.all([
          postJson<SimilaritySeed>("similarity-seed", { sym, t: currentT }),
          postJson<SimilarRow[]>("similar-trades", {
            sym,
            t: currentT,
            limit: 50,
          }),
          postJson<SymbolDimStats>("symbol-dim-stats", { sym }),
        ]);
        if (cancelled) return;
        setSeed(s);
        setSimilar(sim);
        setDimStats(ds);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [sym, currentT, open]);

  const onPickTrade = useCallback((row: SimilarRow) => {
    setCurrentT(toNum(row.t));
  }, []);

  const openInFullView = () => {
    if (currentT == null) return;
    router.push(
      appendWindow(
        `/similar/${encodeURIComponent(sym)}/${currentT}`,
        windowSeconds,
      ),
    );
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <Dialog.Content
        // ClickUI types `title` as string but Radix's underlying DialogTitle
        // accepts ReactNode — cast through unknown so we can inline a button.
        title={
          (
            <Container orientation="horizontal" gap="lg" alignItems="center">
              <span>Similarity · {sym}</span>
              <Button
                label="Open in full view"
                iconRight="popout"
                type="secondary"
                onClick={openInFullView}
              />
            </Container>
          ) as unknown as string
        }
        showClose
        onClose={onClose}
        style={{ width: "85vw", maxWidth: "none" }}
      >
        <ModalBody>
          <HeaderRow>
            <Container orientation="vertical" gap="xxs">
              {seed ? (
                <Text color="muted">
                  Seed · {fmtTs(seed.ts)} · ${fmtFloat(seed.p, 4)} ·{" "}
                  {fmtCompact(seed.s)} shares · score{" "}
                  {fmtFloat(seed.recon_score, 3)}
                </Text>
              ) : (
                <Text color="muted">Loading seed…</Text>
              )}
            </Container>
            <Container
              orientation="horizontal"
              gap="sm"
              alignItems="center"
            >
              {loading ? <Badge text="loading" state="info" /> : null}
              {error ? <Badge text="error" state="danger" /> : null}
            </Container>
          </HeaderRow>

          <WhyAnomalous sym={sym} t={currentT} />

          <ContentArea>
            {seed && dimStats ? (
              <SimilarityContent
                seed={seed}
                similar={similar}
                dimStats={dimStats}
                onPickTrade={onPickTrade}
              />
            ) : (
              <LoadingBox>
                {error ? `Error: ${error}` : "Fetching similar trades…"}
              </LoadingBox>
            )}
          </ContentArea>
        </ModalBody>
      </Dialog.Content>
    </Dialog>
  );
}
