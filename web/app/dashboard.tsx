"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Badge,
  ButtonGroup,
  Container,
  Panel,
  Table,
  Text,
  Title,
} from "@clickhouse/click-ui";
import styled from "styled-components";
import type { LeaderboardRow } from "@/lib/queries";
import { fmtCompact, fmtFloat, fmtInt, toNum } from "@/lib/format";
import {
  TIER_COLOR,
  TIER_LABEL,
  isKnownPriceOutlier,
  tierFromScore,
} from "@/lib/tier";
import { usePoll } from "@/lib/use-poll";
import Chart from "@/lib/Chart";
import { companyName } from "@/lib/sp500";
import {
  WINDOW_OPTIONS,
  appendWindow,
  persistWindowToUrl,
} from "@/lib/window";

// Light → deep monochromatic ramp so min/max of pct_of_volume span a single
// hue family — most-anomalous = darkest, least = lightest.
const COLOR_RAMP: Array<[number, string]> = [
  [0, "#fef3c7"], // very light amber
  [0.5, "#f97316"], // orange
  [1, "#7f1d1d"], // deep red
];

const TopRow = styled.div`
  display: grid;
  grid-template-columns: 35% minmax(0, 1fr);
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

const ColumnFill = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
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

const CompanyName = styled.span`
  color: #8a93a3;
  font-weight: 400;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
`;

const PageColumn = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
`;

const FillPanel = styled.div`
  height: calc(100vh - 220px);
  min-height: 520px;
  display: flex;
`;

type Props = {
  initialLeaderboard: LeaderboardRow[];
  initialWindowSeconds: number;
};

async function fetchLeaderboard(
  windowSeconds: number,
): Promise<LeaderboardRow[]> {
  const res = await fetch("/api/ch/leaderboard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ windowSeconds, limit: 50 }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.rows as LeaderboardRow[];
}

export default function Dashboard({
  initialLeaderboard,
  initialWindowSeconds,
}: Props) {
  const router = useRouter();
  const [windowSeconds, _setWindowSeconds] = useState(initialWindowSeconds);

  const setWindowSeconds = useCallback((next: number) => {
    _setWindowSeconds(next);
    persistWindowToUrl(next);
  }, []);

  const lb = usePoll<LeaderboardRow[]>(
    () => fetchLeaderboard(windowSeconds),
    30_000,
    initialLeaderboard,
  );

  const tableHeaders = useMemo(
    () => [
      { label: "Symbol", width: "28%" },
      { label: "OHLC", width: "26%" },
      { label: "Baseline", width: "9%" },
      { label: "Max", width: "9%" },
      { label: "Volume", width: "8%" },
      { label: "Anomalous", width: "8%" },
      { label: "% of vol", width: "12%", sortDir: "desc" as const },
    ],
    [],
  );

  const tableRows = useMemo(
    () =>
      lb.data.map((r) => {
        const tier = tierFromScore(r.max_score);
        const isOutlier = isKnownPriceOutlier(r.sym);
        const open = toNum(r.open_price);
        const close = toNum(r.close_price);
        const high = toNum(r.high_price);
        const low = toNum(r.low_price);
        const changeColor =
          close > open ? "#22c55e" : close < open ? "#ef4444" : "#8a93a3";
        const name = companyName(r.sym);
        return {
          id: r.sym,
          onClick: () =>
            router.push(
              appendWindow(`/symbol/${encodeURIComponent(r.sym)}`, windowSeconds),
            ),
          style: { cursor: "pointer" } as const,
          items: [
            {
              label: (
                <Container
                  orientation="horizontal"
                  gap="xs"
                  alignItems="center"
                >
                  <strong>{r.sym}</strong>
                  {name ? <CompanyName>{name}</CompanyName> : null}
                  {isOutlier ? (
                    <Badge
                      text="outlier"
                      state="info"
                      title="High-price outlier — model flags every trade due to price magnitude"
                    />
                  ) : null}
                </Container>
              ),
            },
            {
              label: (
                <div
                  style={{
                    fontFamily:
                      "ui-monospace, SFMono-Regular, Menlo, monospace",
                    fontSize: "11px",
                    lineHeight: 1.35,
                    whiteSpace: "nowrap",
                  }}
                >
                  <div>
                    <span style={{ color: "#8a93a3" }}>O</span>{" "}
                    {fmtFloat(open, 2)} →{" "}
                    <span style={{ color: changeColor, fontWeight: 600 }}>
                      {fmtFloat(close, 2)}
                    </span>
                  </div>
                  <div style={{ color: "#8a93a3" }}>
                    L {fmtFloat(low, 2)} · H {fmtFloat(high, 2)}
                  </div>
                </div>
              ),
            },
            {
              label: (
                <span title="Symbol's own lifetime p95 score — anomalies are trades that exceed this baseline">
                  {fmtFloat(r.baseline_p95, 4)}
                </span>
              ),
            },
            {
              label: (
                <span style={{ whiteSpace: "nowrap" }}>
                  <TierPill $color={TIER_COLOR[tier]} aria-hidden />
                  <span title={TIER_LABEL[tier]}>
                    {fmtFloat(r.max_score, 3)}
                  </span>
                </span>
              ),
            },
            {
              label: (
                <span title={`${fmtInt(r.total_volume)} shares`}>
                  {fmtCompact(r.total_volume)}
                </span>
              ),
            },
            { label: fmtInt(r.anomaly_count) },
            {
              label: (
                <div
                  style={{
                    lineHeight: 1.3,
                    whiteSpace: "nowrap",
                  }}
                  title={`${fmtInt(r.anomaly_volume)} of ${fmtInt(r.total_volume)} shares were from anomalous trades`}
                >
                  <div style={{ fontWeight: 600 }}>
                    {fmtFloat(r.pct_of_volume, 2)}%
                  </div>
                  <div style={{ color: "#8a93a3", fontSize: "11px" }}>
                    {fmtCompact(r.anomaly_volume)} / {fmtCompact(r.total_volume)}
                  </div>
                </div>
              ),
            },
          ],
        };
      }),
    [lb.data, router, windowSeconds],
  );

  // ------- packedbubble chart options -------
  // Size + color both encode pct_of_volume so the most-anomalous symbols
  // dominate visually (large + dark) and unambiguously.
  const bubbleOptions = useMemo(() => {
    const pctValues = lb.data.map((r) => toNum(r.pct_of_volume));
    const colorMin = pctValues.length ? Math.min(...pctValues) : 0;
    const colorMax = pctValues.length ? Math.max(...pctValues) : 1;
    return {
      chart: { type: "packedbubble" as const },
      title: { text: undefined },
      colorAxis: {
        min: colorMin,
        max: colorMax,
        type: "linear" as const,
        stops: COLOR_RAMP,
        labels: { format: "{value:.2f}%", style: { color: "#8a93a3" } },
        gridLineColor: "#23262d",
      },
      legend: { enabled: false },
      tooltip: {
        useHTML: true,
        headerFormat: "",
        pointFormat:
          "<b>{point.name}</b><br/>" +
          "anomalous: <b>{point.anomalyCount}</b> trades<br/>" +
          "% of volume: <b>{point.value:.2f}%</b><br/>" +
          "max score: <b>{point.maxScore:.3f}</b>",
      },
      plotOptions: {
        packedbubble: {
          minSize: 20,
          maxSize: 300,
          zMin: 0.01,
          colorKey: "colorValue",
          dataLabels: {
            enabled: true,
            format: "{point.name}",
            allowOverlap: false,
            style: {
              color: "#0b0e14",
              textOutline: "none",
              fontWeight: "700",
              fontSize: "13px",
            },
          },
          layoutAlgorithm: {
            // Deterministic packing — skips the force-directed simulation
            // that was visibly settling for several seconds after render.
            enableSimulation: false,
            gravitationalConstant: 0.05,
            splitSeries: false,
            seriesInteraction: false,
            dragBetweenSeries: false,
            parentNodeLimit: true,
          },
          events: {
            click: function (this: unknown, e: { point?: { name?: string } }) {
              const sym = e?.point?.name;
              if (sym)
                router.push(
                  appendWindow(`/symbol/${encodeURIComponent(sym)}`, windowSeconds),
                );
            },
          },
        },
      },
      series: [
        {
          type: "packedbubble" as const,
          name: "Symbols",
          data: lb.data.map((r) => ({
            name: r.sym,
            value: toNum(r.pct_of_volume),
            colorValue: toNum(r.pct_of_volume),
            anomalyCount: toNum(r.anomaly_count),
            maxScore: toNum(r.max_score),
          })),
        },
      ],
    };
  }, [lb.data, router, windowSeconds]);

  return (
    <PageColumn>
      <Container
        orientation="horizontal"
        justifyContent="space-between"
        alignItems="center"
        fillWidth
      >
        <Container orientation="vertical" gap="xxs">
          <Title type="h2">Anomaly dashboard</Title>
          <Text color="muted">
            S&amp;P 500 · symbols ranked by share of trading volume that
            exceeds the symbol&apos;s own lifetime p95 score. Click a bubble or
            row to drill in.
          </Text>
        </Container>
        <Container orientation="horizontal" gap="sm" alignItems="center">
          {lb.error ? (
            <Badge text="error" state="danger" />
          ) : lb.loading ? (
            <Badge text="refreshing" state="info" />
          ) : null}
          <ButtonGroup
            selected={String(windowSeconds)}
            options={WINDOW_OPTIONS.map((o) => ({
              value: String(o.value),
              label: o.label,
            }))}
            onClick={(value) => {
              const next = Number(value);
              setWindowSeconds(next);
              lb.refresh();
            }}
          />
        </Container>
      </Container>

      <FillPanel>
        <Panel padding="md" color="muted" hasBorder fillWidth fillHeight>
          <ColumnFill>
            <TopRow>
              <ColumnFill>
                <TableScroll>
                  <Table
                    headers={tableHeaders}
                    rows={tableRows}
                    size="sm"
                    noDataMessage="No anomalies in window"
                  />
                </TableScroll>
              </ColumnFill>
              <ChartPane>
                <Chart options={bubbleOptions} height="100%" />
              </ChartPane>
            </TopRow>
          </ColumnFill>
        </Panel>
      </FillPanel>
    </PageColumn>
  );
}
