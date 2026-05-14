"use client";

import { useRouter } from "next/navigation";
import {
  Button,
  Container,
  Panel,
  Text,
  Title,
} from "@clickhouse/click-ui";
import styled from "styled-components";
import SimilarityContent from "@/app/similar/SimilarityContent";
import type {
  SimilarRow,
  SimilaritySeed,
  SymbolDimStats,
} from "@/lib/queries";
import { fmtCompact, fmtFloat } from "@/lib/format";
import { companyName } from "@/lib/sp500";
import { appendWindow } from "@/lib/window";

const MUTED = "#8a93a3";

const PageColumn = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
`;

const FillPanel = styled.div`
  height: calc(100vh - 220px);
  min-height: 540px;
  display: flex;
`;

function fmtTs(ts: string): string {
  return ts.replace("T", " ").slice(0, 19);
}

type Props = {
  sym: string;
  windowSeconds: number;
  seed: SimilaritySeed;
  similar: SimilarRow[];
  dimStats: SymbolDimStats;
};

export default function SimilarView({
  sym,
  windowSeconds,
  seed,
  similar,
  dimStats,
}: Props) {
  const router = useRouter();

  const onPickTrade = (row: SimilarRow) =>
    router.push(
      appendWindow(
        `/similar/${encodeURIComponent(row.sym)}/${row.t}`,
        windowSeconds,
      ),
    );

  return (
    <PageColumn>
      <Container
        orientation="horizontal"
        gap="md"
        alignItems="center"
        fillWidth
      >
        <Button
          label="Back"
          iconLeft="arrow-left"
          type="secondary"
          onClick={() =>
            router.push(
              appendWindow(
                `/symbol/${encodeURIComponent(sym)}`,
                windowSeconds,
              ),
            )
          }
        />
        <Container orientation="vertical" gap="xxs">
          <Title type="h2">
            Similar trades · {sym}
            {companyName(sym) ? (
              <span
                style={{
                  color: MUTED,
                  fontWeight: 400,
                  fontSize: "14px",
                  marginLeft: 10,
                }}
              >
                {companyName(sym)}
              </span>
            ) : null}
          </Title>
          <Text color="muted">
            Seed · {fmtTs(seed.ts)} · ${fmtFloat(seed.p, 4)} ·{" "}
            {fmtCompact(seed.s)} shares · score{" "}
            {fmtFloat(seed.recon_score, 3)}. Top {similar.length} ranked by
            cosine distance on the embedding (same symbol). Hover a row to
            overlay it on the radar; click to re-seed.
          </Text>
        </Container>
      </Container>

      <FillPanel>
        <Panel padding="md" color="muted" hasBorder fillWidth fillHeight>
          <SimilarityContent
            seed={seed}
            similar={similar}
            dimStats={dimStats}
            onPickTrade={onPickTrade}
          />
        </Panel>
      </FillPanel>
    </PageColumn>
  );
}
