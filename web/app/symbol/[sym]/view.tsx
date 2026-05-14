"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Badge,
  BigStat,
  ButtonGroup,
  Container,
  Panel,
  Table,
  Text,
  Title,
} from "@clickhouse/click-ui";
import styled from "styled-components";
import Chart from "@/lib/Chart";
import type {
  CandleRow,
  SymbolFeedRow,
  SymbolStats,
} from "@/lib/queries";
import { fmtCompact, fmtFloat, fmtInt, toNum } from "@/lib/format";
import {
  TIER_BADGE_STATE,
  TIER_COLOR,
  TIER_LABEL,
  isKnownPriceOutlier,
  tierFromScore,
  type Tier,
} from "@/lib/tier";
import { companyName } from "@/lib/sp500";
import { exchangeLabel } from "@/lib/exchanges";
import { WINDOW_OPTIONS, persistWindowToUrl } from "@/lib/window";
import SimilarityModal from "./SimilarityModal";

const StatsRow = styled.div`
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
  @media (max-width: 1100px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  @media (max-width: 700px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`;

const TableScroll = styled.div`
  max-height: 480px;
  overflow: auto;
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

type Props = {
  sym: string;
  initialWindowSeconds: number;
  initialStats: SymbolStats;
  initialFeed: SymbolFeedRow[];
  initialCandles: CandleRow[];
};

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

export default function SymbolView({
  sym,
  initialWindowSeconds,
  initialStats,
  initialFeed,
  initialCandles,
}: Props) {
  const [windowSeconds, _setWindowSeconds] = useState(initialWindowSeconds);
  const [stats, setStats] = useState(initialStats);
  const [feed, setFeed] = useState(initialFeed);
  const [candles, setCandles] = useState(initialCandles);
  const [loading, setLoading] = useState(false);
  const [hovered, setHovered] = useState<SymbolFeedRow | null>(null);
  const [modalSeedT, setModalSeedT] = useState<number | null>(null);

  const isOutlier = isKnownPriceOutlier(sym);
  const anomalyRate = stats.total_trades
    ? (toNum(stats.anomaly_count) / toNum(stats.total_trades)) * 100
    : 0;

  const changeWindow = useCallback(
    async (next: number) => {
      _setWindowSeconds(next);
      persistWindowToUrl(next);
      setLoading(true);
      try {
        const [s, f, c] = await Promise.all([
          postJson<SymbolStats>("symbol-stats", { sym, windowSeconds: next }),
          postJson<SymbolFeedRow[]>("symbol-feed", {
            sym,
            windowSeconds: next,
            limit: 200,
          }),
          postJson<CandleRow[]>("symbol-candles", {
            sym,
            windowSeconds: next,
          }),
        ]);
        if (s) setStats(s);
        setFeed(f);
        setCandles(c);
      } finally {
        setLoading(false);
      }
    },
    [sym],
  );

  // ------- candlestick chart options -------
  const candleOptions = useMemo(() => {
    const candleData = candles.map((c) => [
      toNum(c.bucket_ms),
      toNum(c.open),
      toNum(c.high),
      toNum(c.low),
      toNum(c.close),
    ]);
    const volumeData = candles.map((c) => [
      toNum(c.bucket_ms),
      toNum(c.volume),
    ]);

    // Bucket size auto-derived from the data so we can align the hovered trade
    // to its containing volume bar without re-deriving the SQL bucket logic.
    const bucketSizeMs =
      candles.length >= 2
        ? toNum(candles[1].bucket_ms) - toNum(candles[0].bucket_ms)
        : 60_000;

    const hoveredX = hovered ? toNum(hovered.t) : null;
    const hoveredY = hovered ? toNum(hovered.p) : null;
    const hoveredTier = hovered ? tierFromScore(hovered.recon_score) : null;
    const hoveredSize = hovered ? toNum(hovered.s) : null;
    // Highcharts plots candles centered on the data point's x value, and we
    // pass bucket_start as the x. So snapping the crosshair / marker to
    // bucket_start aligns it with the candle's horizontal center.
    const hoveredBucketMs =
      hoveredX != null
        ? Math.floor(hoveredX / bucketSizeMs) * bucketSizeMs
        : null;

    const ACCENT = "#fbbf24";
    const MUTED_VOL = "rgba(138, 147, 163, 0.45)";

    // Unified plot area: both axes span the full height, but we expand the
    // price axis downward and cap the volume axis high so candles cluster in
    // the upper ~65% and volume bars cluster in the lower ~30%.
    const lows = candles.map((c) => toNum(c.low));
    const highs = candles.map((c) => toNum(c.high));
    const vols = candles.map((c) => toNum(c.volume));
    const minPrice = lows.length ? Math.min(...lows) : 0;
    const maxPrice = highs.length ? Math.max(...highs) : 1;
    const priceRange = Math.max(maxPrice - minPrice, Math.max(maxPrice, 1) * 0.002);
    const maxVolume = vols.length ? Math.max(...vols) : 1;

    return {
      chart: { type: "candlestick" as const, height: 460, zoomType: "x" },
      title: { text: undefined },
      rangeSelector: { enabled: false },
      navigator: { enabled: false },
      scrollbar: { enabled: false },
      xAxis: {
        type: "datetime" as const,
        ordinal: false,
        plotLines:
          hoveredBucketMs != null
            ? [
                {
                  color: ACCENT,
                  width: 1,
                  value: hoveredBucketMs,
                  dashStyle: "Dash" as const,
                  zIndex: 5,
                },
              ]
            : [],
      },
      yAxis: [
        {
          title: { text: "Price ($)" },
          // Push the candles upward by extending the axis below the lowest
          // low — leaves room for the volume bars without splitting the panel.
          min: minPrice - priceRange * 0.55,
          max: maxPrice + priceRange * 0.05,
          startOnTick: false,
          endOnTick: false,
          lineWidth: 1,
          labels: { format: "${value:.2f}" },
          plotLines:
            hoveredY != null
              ? [
                  {
                    color: ACCENT,
                    width: 1,
                    value: hoveredY,
                    dashStyle: "Dash" as const,
                    zIndex: 5,
                  },
                ]
              : [],
        },
        {
          title: { text: "Volume" },
          opposite: true,
          // Cap well above the actual max so bars take only the bottom ~30%.
          min: 0,
          max: maxVolume * 3.3,
          startOnTick: false,
          endOnTick: false,
          gridLineWidth: 0,
          offset: 0,
          lineWidth: 1,
          labels: {
            align: "left" as const,
            formatter: function (this: { value: number | string }) {
              const n = Number(this.value);
              if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
              if (n >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
              return String(n);
            },
          },
        },
      ],
      legend: { enabled: false },
      tooltip: { useHTML: true, split: false },
      plotOptions: {
        candlestick: {
          color: TIER_COLOR.anomalous,
          upColor: "#22c55e",
          lineColor: TIER_COLOR.anomalous,
          upLineColor: "#22c55e",
        },
        column: {
          borderWidth: 0,
          pointPadding: 0,
          groupPadding: 0.1,
        },
        scatter: { enableMouseTracking: false },
      },
      series: [
        {
          type: "candlestick" as const,
          name: sym,
          yAxis: 0,
          data: candleData,
        },
        {
          type: "column" as const,
          name: "Volume",
          yAxis: 1,
          data: volumeData,
          color: MUTED_VOL,
          enableMouseTracking: false,
        },
        ...(hoveredBucketMs != null && hoveredSize != null
          ? [
              {
                type: "column" as const,
                name: "Hovered trade size",
                yAxis: 1,
                // Match the muted series' shape so column width is identical.
                data: candles.map((c) => {
                  const bms = toNum(c.bucket_ms);
                  return [
                    bms,
                    bms === hoveredBucketMs ? hoveredSize : 0,
                  ] as [number, number];
                }),
                color: ACCENT,
                grouping: false,
                enableMouseTracking: false,
                showInLegend: false,
                zIndex: 3,
              },
            ]
          : []),
        ...(hoveredBucketMs != null && hoveredY != null && hoveredTier
          ? [
              {
                type: "scatter" as const,
                name: "Hovered trade",
                yAxis: 0,
                data: [{ x: hoveredBucketMs, y: hoveredY }],
                marker: {
                  radius: 7,
                  symbol: "circle" as const,
                  fillColor: TIER_COLOR[hoveredTier],
                  lineColor: "#fef3c7",
                  lineWidth: 2,
                },
                showInLegend: false,
                zIndex: 6,
              },
            ]
          : []),
      ],
    };
  }, [candles, hovered, sym]);

  // ------- feed table -------
  const tableHeaders = useMemo(
    () => [
      { label: "Timestamp (ET)", width: "200px" },
      { label: "Price", width: "100px" },
      { label: "Size", width: "90px" },
      { label: "Exchange", width: "120px" },
      { label: "Score", width: "120px" },
      { label: "Tier" },
    ],
    [],
  );

  const tableRows = useMemo(
    () =>
      feed.map((row, i) => {
        const tier: Tier = tierFromScore(row.recon_score);
        const exchange = exchangeLabel(row.x);
        return {
          id: `${row.t}-${row.q}-${i}`,
          onClick: () => setModalSeedT(toNum(row.t)),
          onMouseEnter: () => setHovered(row),
          onMouseLeave: () => setHovered((h) => (h === row ? null : h)),
          style: { cursor: "pointer" } as const,
          items: [
            { label: fmtTs(row.ts) },
            { label: `$${fmtFloat(row.p, 4)}` },
            { label: fmtCompact(row.s) },
            { label: exchange },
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
                <Badge text={TIER_LABEL[tier]} state={TIER_BADGE_STATE[tier]} />
              ),
            },
          ],
        };
      }),
    [feed],
  );

  return (
    <Container orientation="vertical" gap="md" fillWidth>
      <Container
        orientation="horizontal"
        justifyContent="space-between"
        alignItems="end"
        fillWidth
      >
        <Container orientation="vertical" gap="xxs">
          <Title type="h2">{sym}</Title>
          <Text color="muted">{companyName(sym) ?? " "}</Text>
        </Container>
        <Container orientation="horizontal" gap="sm" alignItems="center">
          {loading ? <Badge text="loading" state="info" /> : null}
          {isOutlier ? (
            <Badge
              text="Known high-price outlier"
              state="info"
              title="Price magnitude is far outside the model's training distribution — nearly every trade scores extremely high."
            />
          ) : null}
          <ButtonGroup
            selected={String(windowSeconds)}
            options={WINDOW_OPTIONS.map((o) => ({
              value: String(o.value),
              label: o.label,
            }))}
            onClick={(value) => changeWindow(Number(value))}
          />
        </Container>
      </Container>

      <StatsRow>
        <BigStat label="Total trades" title={fmtInt(stats.total_trades)} />
        <BigStat
          label="Above baseline"
          title={fmtInt(stats.anomaly_count)}
        />
        <BigStat
          label="Spike rate"
          title={`${anomalyRate.toFixed(2)}%`}
        />
        <BigStat
          label="Symbol baseline (p95)"
          title={fmtFloat(stats.baseline_p95, 4)}
        />
        <BigStat label="Max score" title={fmtFloat(stats.max_score, 3)} />
      </StatsRow>

      <Panel padding="md" color="muted" hasBorder fillWidth>
        <Container orientation="vertical" gap="sm" fillWidth>
          <Title type="h4">
            Price ·{" "}
            {WINDOW_OPTIONS.find((o) => o.value === windowSeconds)?.label}
            {candles.length === 0 ? " · no data in window" : ""}
          </Title>
          <Chart options={candleOptions} height={460} />
        </Container>
      </Panel>

      <Panel padding="md" color="muted" hasBorder fillWidth>
        <Container orientation="vertical" gap="sm" fillWidth>
          <Title type="h4">
            Top anomalous trades ·{" "}
            {WINDOW_OPTIONS.find((o) => o.value === windowSeconds)?.label} ·{" "}
            {feed.length} trades
          </Title>
          <TableScroll onMouseLeave={() => setHovered(null)}>
            <Table
              headers={tableHeaders}
              rows={tableRows}
              size="sm"
              noDataMessage="No anomalies in window"
            />
          </TableScroll>
        </Container>
      </Panel>

      <SimilarityModal
        sym={sym}
        seedT={modalSeedT}
        windowSeconds={windowSeconds}
        onClose={() => setModalSeedT(null)}
      />
    </Container>
  );
}
