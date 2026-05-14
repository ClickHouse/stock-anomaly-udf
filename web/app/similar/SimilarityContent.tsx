"use client";

import { useMemo, useState } from "react";
import { Badge, Table } from "@clickhouse/click-ui";
import styled from "styled-components";
import Chart from "@/lib/Chart";
import type {
  DimVec,
  SimilarRow,
  SimilaritySeed,
  SymbolDimStats,
} from "@/lib/queries";
import { DIM_LABELS } from "@/lib/dimensions";
import { fmtCompact, fmtFloat, toNum } from "@/lib/format";
import {
  TIER_BADGE_STATE,
  TIER_COLOR,
  TIER_LABEL,
  tierFromScore,
  type Tier,
} from "@/lib/tier";

const ACCENT = "#fbbf24";
const MUTED = "#8a93a3";

const ColumnFill = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
`;

const TwoCol = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  gap: 16px;
  flex: 1;
  min-height: 0;
  @media (max-width: 1100px) {
    grid-template-columns: 1fr;
  }
`;

const TableScroll = styled.div`
  overflow: auto;
  min-height: 0;
  flex: 1;
`;

const ChartPane = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 360px;
  height: 100%;
`;

const TierPill = styled.span<{ $color: string }>`
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${(p) => p.$color};
  margin-right: 6px;
  vertical-align: middle;
`;

function fmtTs(ts: string): string {
  return ts.replace("T", " ").slice(0, 19);
}

// Piecewise-linear normalization that anchors the symbol's lifetime avg at
// 0.5 on every axis, so the baseline series renders as a perfect polygon at
// the chart's midpoint. Values below avg map into [0, 0.5]; values above map
// into [0.5, 1.0].
function normalize(
  value: number,
  min: number,
  avg: number,
  max: number,
): number {
  if (
    !Number.isFinite(value) ||
    !Number.isFinite(min) ||
    !Number.isFinite(avg) ||
    !Number.isFinite(max)
  )
    return 0.5;
  if (value <= avg) {
    if (avg === min) return 0.5;
    return Math.max(0, Math.min(0.5, (0.5 * (value - min)) / (avg - min)));
  }
  if (max === avg) return 0.5;
  return Math.max(0.5, Math.min(1, 0.5 + (0.5 * (value - avg)) / (max - avg)));
}

type RadarPoint = {
  y: number;
  raw: number;
  dimAvg: number;
  dimMin: number;
  dimMax: number;
};

function buildRadarSeriesData(
  dims: DimVec,
  stats: SymbolDimStats,
): RadarPoint[] {
  return dims.map((v, i) => {
    const raw = toNum(v);
    const dimMin = toNum(stats.min[i]);
    const dimAvg = toNum(stats.avg[i]);
    const dimMax = toNum(stats.max[i]);
    return {
      y: normalize(raw, dimMin, dimAvg, dimMax),
      raw,
      dimAvg,
      dimMin,
      dimMax,
    };
  });
}

export type SimilarityContentProps = {
  seed: SimilaritySeed;
  similar: SimilarRow[];
  dimStats: SymbolDimStats;
  // Called when the user clicks a non-seed row in the table. The caller
  // decides whether to re-seed in place (modal) or navigate to the deep-link
  // route (full-view page).
  onPickTrade: (row: SimilarRow) => void;
};

export default function SimilarityContent({
  seed,
  similar,
  dimStats,
  onPickTrade,
}: SimilarityContentProps) {
  const [hovered, setHovered] = useState<SimilarRow | null>(null);

  const avgSeriesData = useMemo(
    () => buildRadarSeriesData(dimStats.avg, dimStats),
    [dimStats],
  );
  const seedSeriesData = useMemo(
    () => buildRadarSeriesData(seed.dims, dimStats),
    [seed.dims, dimStats],
  );
  const hoveredSeriesData = useMemo(
    () => (hovered ? buildRadarSeriesData(hovered.dims, dimStats) : null),
    [hovered, dimStats],
  );

  const radarOptions = useMemo(() => {
    const hoveredLabel =
      hovered != null
        ? `Hovered · ${fmtTs(hovered.ts).slice(11, 19)} (dist ${hovered.dist.toFixed(4)})`
        : null;
    return {
      chart: { polar: true, type: "area" as const, height: undefined },
      title: { text: undefined },
      pane: { size: "75%" },
      xAxis: {
        categories: [...DIM_LABELS],
        tickmarkPlacement: "on" as const,
        lineWidth: 0,
        labels: { style: { fontSize: "11px", color: "#cfd3da" } },
      },
      yAxis: {
        gridLineInterpolation: "polygon" as const,
        gridLineColor: "#23262d",
        lineWidth: 0,
        min: 0,
        max: 1,
        tickAmount: 5,
        labels: { enabled: false },
      },
      legend: {
        align: "center" as const,
        verticalAlign: "bottom" as const,
        itemStyle: { color: "#cfd3da", fontSize: "11px" },
      },
      tooltip: {
        shared: true,
        useHTML: true,
        headerFormat:
          '<b>{point.key}</b> <span style="color:#8a93a3">' +
          "(lifetime: {point.dimMin:.3g} → {point.dimAvg:.3g} → {point.dimMax:.3g})" +
          "</span><br/>",
        pointFormat:
          '<span style="color:{series.color}">●</span> ' +
          "{series.name}: <b>{point.raw:.3g}</b><br/>",
      },
      plotOptions: {
        series: {
          marker: { enabled: true, radius: 3 },
        },
      },
      series: [
        {
          type: "line" as const,
          name: "Lifetime avg",
          data: avgSeriesData,
          color: MUTED,
          lineColor: MUTED,
          lineWidth: 1.5,
          marker: { enabled: true, radius: 3, fillColor: MUTED },
          dashStyle: "Dash" as const,
          zIndex: 1,
        },
        {
          type: "area" as const,
          name: `Seed (score ${fmtFloat(seed.recon_score, 3)})`,
          data: seedSeriesData,
          color: TIER_COLOR.suspicious,
          fillOpacity: 0.35,
          lineColor: TIER_COLOR.suspicious,
          lineWidth: 2,
          marker: { enabled: true, radius: 4, fillColor: TIER_COLOR.suspicious },
          zIndex: 2,
        },
        ...(hoveredSeriesData != null && hoveredLabel != null
          ? [
              {
                type: "area" as const,
                name: hoveredLabel,
                data: hoveredSeriesData,
                color: ACCENT,
                fillOpacity: 0.25,
                lineColor: ACCENT,
                lineWidth: 2,
                marker: { enabled: true, radius: 4, fillColor: ACCENT },
                zIndex: 3,
              },
            ]
          : []),
      ],
    };
  }, [avgSeriesData, seedSeriesData, hoveredSeriesData, hovered, seed]);

  const seedT = toNum(seed.t);
  const seedQ = toNum(seed.q);

  const tableHeaders = useMemo(
    () => [
      { label: "#", width: "6%" },
      { label: "Timestamp (ET)", width: "23%" },
      { label: "Price", width: "12%" },
      { label: "Size", width: "10%" },
      { label: "Score", width: "12%" },
      { label: "Tier", width: "16%" },
      { label: "Distance", width: "21%", sortDir: "asc" as const },
    ],
    [],
  );

  const tableRows = useMemo(
    () =>
      similar.map((row, i) => {
        const tier: Tier = tierFromScore(toNum(row.recon_score));
        const isSeed = toNum(row.t) === seedT && toNum(row.q) === seedQ;
        return {
          id: `${row.t}-${row.q}-${i}`,
          onClick: () => (isSeed ? undefined : onPickTrade(row)),
          onMouseEnter: () => (isSeed ? null : setHovered(row)),
          onMouseLeave: () => setHovered((h) => (h === row ? null : h)),
          style: { cursor: isSeed ? "default" : "pointer" } as const,
          items: [
            {
              label: isSeed ? (
                <Badge text="seed" state="info" />
              ) : (
                <span style={{ color: MUTED }}>{i + 1}</span>
              ),
            },
            { label: fmtTs(row.ts) },
            { label: `$${fmtFloat(row.p, 4)}` },
            { label: fmtCompact(row.s) },
            {
              label: (
                <>
                  <TierPill $color={TIER_COLOR[tier]} aria-hidden />
                  <span>{fmtFloat(row.recon_score, 3)}</span>
                </>
              ),
            },
            {
              label: (
                <Badge
                  text={TIER_LABEL[tier]}
                  state={TIER_BADGE_STATE[tier]}
                />
              ),
            },
            { label: toNum(row.dist).toFixed(6) },
          ],
        };
      }),
    [similar, seedT, seedQ, onPickTrade],
  );

  return (
    <ColumnFill>
      <TwoCol>
        <ColumnFill>
          <TableScroll onMouseLeave={() => setHovered(null)}>
            <Table
              headers={tableHeaders}
              rows={tableRows}
              size="sm"
              noDataMessage="No similar trades found"
            />
          </TableScroll>
        </ColumnFill>
        <ChartPane>
          <Chart options={radarOptions} height="100%" />
        </ChartPane>
      </TwoCol>
    </ColumnFill>
  );
}
