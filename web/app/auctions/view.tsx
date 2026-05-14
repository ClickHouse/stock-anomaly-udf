"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Badge,
  BigStat,
  ButtonGroup,
  Container,
  Panel,
  Switch,
  Table,
  Text,
  Title,
} from "@clickhouse/click-ui";
import styled from "styled-components";
import Chart from "@/lib/Chart";
import type {
  AuctionRow,
  AuctionDailyRow,
  AuctionStats,
  AuctionTopSymbolRow,
} from "@/lib/queries";
import { fmtCompact, fmtFloat, fmtInt, fmtMoney, toNum } from "@/lib/format";
import { companyName } from "@/lib/sp500";
import {
  TIER_BADGE_STATE,
  TIER_COLOR,
  TIER_LABEL,
  isKnownPriceOutlier,
  tierFromScore,
  type Tier,
} from "@/lib/tier";
import {
  WINDOW_OPTIONS,
  appendWindow,
  persistWindowToUrl,
} from "@/lib/window";

const MUTED = "#8a93a3";

const PageColumn = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
`;

const StatsRow = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  @media (max-width: 900px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`;

const FillPanel = styled.div`
  height: calc(100vh - 320px);
  min-height: 520px;
  display: flex;
`;

const TwoCol = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  gap: 16px;
  flex: 1;
  min-height: 0;
  @media (max-width: 1100px) {
    grid-template-columns: 1fr;
  }
`;

const ColumnFill = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
`;

const TableScroll = styled.div`
  overflow: auto;
  min-height: 0;
  flex: 1;
`;

const ChartStack = styled.div`
  display: grid;
  grid-template-rows: 1fr 1fr;
  gap: 12px;
  min-height: 0;
  flex: 1;
`;

const ChartCell = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
`;

const ChartPane = styled.div`
  flex: 1;
  min-height: 0;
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
  color: ${MUTED};
  font-weight: 400;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
`;

function fmtTs(ts: string): string {
  return ts.replace("T", " ").slice(0, 19);
}

type Props = {
  initialWindowSeconds: number;
  initialFeed: AuctionRow[];
  initialDaily: AuctionDailyRow[];
  initialStats: AuctionStats | null;
  initialTopSymbols: AuctionTopSymbolRow[];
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

export default function AuctionView({
  initialWindowSeconds,
  initialFeed,
  initialDaily,
  initialStats,
  initialTopSymbols,
}: Props) {
  const router = useRouter();
  const [windowSeconds, _setWindowSeconds] = useState(initialWindowSeconds);
  const [includeOpen, setIncludeOpen] = useState(true);
  const [includeClose, setIncludeClose] = useState(true);
  const [feed, setFeed] = useState(initialFeed);
  const [daily, setDaily] = useState(initialDaily);
  const [stats, setStats] = useState(initialStats);
  const [topSymbols, setTopSymbols] = useState(initialTopSymbols);
  const [loading, setLoading] = useState(false);

  const setWindowSeconds = useCallback((next: number) => {
    _setWindowSeconds(next);
    persistWindowToUrl(next);
  }, []);

  const refreshAll = useCallback(
    async (ws: number, openOn: boolean, closeOn: boolean) => {
      setLoading(true);
      try {
        const [f, d, s, ts] = await Promise.all([
          postJson<AuctionRow[]>("auction-feed", {
            windowSeconds: ws,
            includeOpen: openOn,
            includeClose: closeOn,
            limit: 100,
          }),
          postJson<AuctionDailyRow[]>("auction-daily-counts", {
            windowSeconds: ws,
          }),
          postJson<AuctionStats>("auction-stats", { windowSeconds: ws }),
          postJson<AuctionTopSymbolRow[]>("auction-top-symbols", {
            windowSeconds: ws,
            limit: 10,
          }),
        ]);
        setFeed(f);
        setDaily(d);
        setStats(s);
        setTopSymbols(ts);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const brkShare =
    stats && toNum(stats.total_notional) > 0
      ? (toNum(stats.brk_notional) / toNum(stats.total_notional)) * 100
      : 0;

  // ------- daily counts stacked column -------
  const dailyOptions = useMemo(() => {
    const cats = daily.map((d) => d.day);
    return {
      chart: { type: "column" as const, height: undefined },
      title: { text: undefined },
      xAxis: {
        categories: cats,
        labels: { rotation: -45, style: { fontSize: "10px" } },
      },
      yAxis: { title: { text: "Auction prints" }, gridLineColor: "#1f2630" },
      legend: { align: "left" as const, verticalAlign: "top" as const },
      tooltip: { shared: true },
      plotOptions: {
        column: { stacking: "normal" as const, borderWidth: 0 },
      },
      series: [
        {
          type: "column" as const,
          name: "Open",
          color: TIER_COLOR.elevated,
          data: daily.map((d) => toNum(d.open_count)),
        },
        {
          type: "column" as const,
          name: "Close",
          color: "#7c3aed",
          data: daily.map((d) => toNum(d.close_count)),
        },
      ],
    };
  }, [daily]);

  // ------- top symbols by notional (horizontal bar) -------
  const topSymbolsOptions = useMemo(() => {
    const cats = topSymbols.map((r) => r.sym);
    return {
      chart: { type: "bar" as const, height: undefined },
      title: { text: undefined },
      xAxis: { categories: cats, labels: { style: { fontSize: "11px" } } },
      yAxis: {
        title: { text: "Notional ($)" },
        gridLineColor: "#1f2630",
        labels: {
          formatter: function (this: { value: number | string }) {
            const n = Number(this.value);
            if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
            if (n >= 1e6) return `$${(n / 1e6).toFixed(0)}M`;
            if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
            return `$${n.toFixed(0)}`;
          },
        },
      },
      legend: { enabled: false },
      tooltip: {
        pointFormat:
          "<b>${point.y:,.0f}</b> notional · {point.count:,} prints",
      },
      plotOptions: { bar: { borderWidth: 0, color: TIER_COLOR.anomalous } },
      series: [
        {
          type: "bar" as const,
          name: "Notional",
          data: topSymbols.map((r) => ({
            y: toNum(r.notional),
            count: toNum(r.count),
          })),
        },
      ],
    };
  }, [topSymbols]);

  // ------- feed table -------
  const tableHeaders = useMemo(
    () => [
      { label: "Timestamp (ET)", width: "16%" },
      { label: "Symbol", width: "18%" },
      { label: "Kind", width: "9%" },
      { label: "Price", width: "10%" },
      { label: "Size", width: "9%" },
      { label: "Notional", width: "13%" },
      { label: "Score", width: "13%", sortDir: "desc" as const },
      { label: "Tier", width: "12%" },
    ],
    [],
  );

  const tableRows = useMemo(
    () =>
      feed.map((row, i) => {
        const tier: Tier = tierFromScore(toNum(row.recon_score));
        const isOutlier = isKnownPriceOutlier(row.sym);
        const name = companyName(row.sym);
        return {
          id: `${row.t}-${row.q}-${i}`,
          onClick: () =>
            router.push(
              appendWindow(
                `/symbol/${encodeURIComponent(row.sym)}`,
                windowSeconds,
              ),
            ),
          style: { cursor: "pointer" } as const,
          items: [
            { label: fmtTs(row.ts) },
            {
              label: (
                <Container
                  orientation="horizontal"
                  gap="xs"
                  alignItems="center"
                >
                  <strong>{row.sym}</strong>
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
                <Badge
                  text={row.c_kind}
                  state={row.c_kind === "close" ? "warning" : "info"}
                />
              ),
            },
            { label: `$${fmtFloat(row.p, 4)}` },
            { label: fmtCompact(row.s) },
            { label: fmtMoney(row.notional) },
            {
              label: (
                <span style={{ whiteSpace: "nowrap" }}>
                  <TierPill $color={TIER_COLOR[tier]} aria-hidden />
                  <span>{fmtFloat(row.recon_score, 1)}</span>
                </span>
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
    [feed, router, windowSeconds],
  );

  return (
    <PageColumn>
      <Container
        orientation="horizontal"
        justifyContent="space-between"
        alignItems="center"
        fillWidth
      >
        <Container orientation="vertical" gap="xxs">
          <Title type="h2">Auction print monitor</Title>
          <Text color="muted">
            Closing and opening auction prints carry recon scores orders
            of magnitude higher than regular trades. They&apos;re excluded
            from every other view — this page is where they live.
          </Text>
        </Container>
        <Container orientation="horizontal" gap="sm" alignItems="center">
          {loading ? <Badge text="loading" state="info" /> : null}
          <ButtonGroup
            selected={String(windowSeconds)}
            options={WINDOW_OPTIONS.map((o) => ({
              value: String(o.value),
              label: o.label,
            }))}
            onClick={(value) => {
              const next = Number(value);
              setWindowSeconds(next);
              refreshAll(next, includeOpen, includeClose);
            }}
          />
        </Container>
      </Container>

      <StatsRow>
        <BigStat
          label="Total auctions"
          title={stats ? fmtInt(stats.total_count) : "—"}
        />
        <BigStat
          label="Total notional"
          title={stats ? fmtMoney(stats.total_notional) : "—"}
        />
        <BigStat
          label="Max score"
          title={stats ? fmtFloat(stats.max_score, 0) : "—"}
        />
        <BigStat
          label="BRK.A share of notional"
          title={stats ? `${brkShare.toFixed(2)}%` : "—"}
        />
      </StatsRow>

      <Container
        orientation="horizontal"
        gap="md"
        alignItems="center"
        fillWidth
      >
        <Switch
          checked={includeOpen}
          onCheckedChange={(v) => {
            setIncludeOpen(v);
            refreshAll(windowSeconds, v, includeClose);
          }}
          label="Open auctions"
        />
        <Switch
          checked={includeClose}
          onCheckedChange={(v) => {
            setIncludeClose(v);
            refreshAll(windowSeconds, includeOpen, v);
          }}
          label="Close auctions"
        />
      </Container>

      <FillPanel>
        <Panel padding="md" color="muted" hasBorder fillWidth fillHeight>
          <ColumnFill>
            <TwoCol>
              <ColumnFill>
                <Title type="h4">Top 100 auction prints by score</Title>
                <TableScroll>
                  <Table
                    headers={tableHeaders}
                    rows={tableRows}
                    size="sm"
                    noDataMessage="No auction prints in window"
                  />
                </TableScroll>
              </ColumnFill>
              <ChartStack>
                <ChartCell>
                  <Title type="h4">Daily counts · open vs close</Title>
                  <ChartPane>
                    <Chart options={dailyOptions} height="100%" />
                  </ChartPane>
                </ChartCell>
                <ChartCell>
                  <Title type="h4">Top 10 symbols by auction notional</Title>
                  <ChartPane>
                    <Chart options={topSymbolsOptions} height="100%" />
                  </ChartPane>
                </ChartCell>
              </ChartStack>
            </TwoCol>
          </ColumnFill>
        </Panel>
      </FillPanel>
    </PageColumn>
  );
}
