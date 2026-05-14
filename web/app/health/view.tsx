"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Alert,
  Badge,
  BigStat,
  ButtonGroup,
  Container,
  Panel,
  Text,
  Title,
} from "@clickhouse/click-ui";
import styled from "styled-components";
import Chart from "@/lib/Chart";
import type {
  PerSymbolWeeklyRow,
  TopSymbolRow,
  WeeklyDriftRow,
} from "@/lib/queries";
import { fmtFloat, fmtInt, toNum } from "@/lib/format";
import { TIER_COLOR } from "@/lib/tier";

const MUTED = "#8a93a3";

// Recon-score thresholds from instructions.md — used as reference lines.
const SPEC_THRESHOLDS = [
  { value: 0.003, label: "spec p50", color: "#3b82f6" },
  { value: 0.031, label: "spec p95", color: TIER_COLOR.elevated },
  { value: 0.062, label: "spec p99", color: TIER_COLOR.suspicious },
  { value: 0.233, label: "spec p99.9", color: TIER_COLOR.anomalous },
];

const WEEK_OPTIONS = [
  { label: "4w", value: 4 },
  { label: "12w", value: 12 },
  { label: "26w", value: 26 },
  { label: "52w", value: 52 },
];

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

const ChartPane = styled.div`
  height: 380px;
  width: 100%;
`;

function persistWeeksToUrl(weeks: number) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (weeks === 12) params.delete("weeks");
  else params.set("weeks", String(weeks));
  const qs = params.toString();
  window.history.replaceState(
    null,
    "",
    qs ? `${window.location.pathname}?${qs}` : window.location.pathname,
  );
}

type Props = {
  initialWeeks: number;
  initialWeekly: WeeklyDriftRow[];
  initialPerSym: PerSymbolWeeklyRow[];
  initialTop: TopSymbolRow[];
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

export default function HealthView({
  initialWeeks,
  initialWeekly,
  initialPerSym,
  initialTop,
}: Props) {
  const [weeks, _setWeeks] = useState(initialWeeks);
  const [weekly, setWeekly] = useState(initialWeekly);
  const [perSym, setPerSym] = useState(initialPerSym);
  const [top] = useState(initialTop);
  const [loading, setLoading] = useState(false);

  const setWeeks = useCallback((next: number) => {
    _setWeeks(next);
    persistWeeksToUrl(next);
  }, []);

  const refresh = useCallback(
    async (nextWeeks: number) => {
      setLoading(true);
      try {
        const symbols = top.map((r) => r.sym);
        const [w, ps] = await Promise.all([
          postJson<WeeklyDriftRow[]>("weekly-drift-stats", {
            weeks: nextWeeks,
            symbolFilter: undefined, // server-side defaults; client passes none
          }),
          postJson<PerSymbolWeeklyRow[]>("per-symbol-weekly-drift", {
            weeks: nextWeeks,
            symbols,
          }),
        ]);
        setWeekly(w);
        setPerSym(ps);
      } finally {
        setLoading(false);
      }
    },
    [top],
  );

  // KPIs
  const latest = weekly.length ? weekly[weekly.length - 1] : null;
  const prev = weekly.length > 1 ? weekly[weekly.length - 2] : null;
  const wowDelta =
    latest && prev && toNum(prev.p99) > 0
      ? ((toNum(latest.p99) - toNum(prev.p99)) / toNum(prev.p99)) * 100
      : null;
  const wowAlert = wowDelta != null && wowDelta > 20;

  // ------- weekly score percentiles -------
  const weeklyOptions = useMemo(() => {
    const cats = weekly.map((r) => r.week);
    return {
      chart: { type: "line" as const, height: undefined },
      title: { text: undefined },
      xAxis: { categories: cats, labels: { style: { fontSize: "10px" } } },
      yAxis: [
        {
          title: { text: "Score (p50 / p95 / p99)" },
          gridLineColor: "#1f2630",
          plotLines: SPEC_THRESHOLDS.map((t) => ({
            value: t.value,
            color: t.color,
            width: 1,
            dashStyle: "Dash" as const,
            label: {
              text: t.label,
              align: "right" as const,
              style: { color: t.color, fontSize: "10px" },
            },
            zIndex: 1,
          })),
        },
        {
          title: { text: "Max score (log)" },
          opposite: true,
          type: "logarithmic" as const,
          gridLineWidth: 0,
        },
      ],
      legend: { align: "left" as const, verticalAlign: "top" as const },
      tooltip: { shared: true, valueDecimals: 5 },
      plotOptions: {
        series: { marker: { enabled: true, radius: 3 }, lineWidth: 2 },
      },
      series: [
        {
          type: "line" as const,
          name: "p50",
          yAxis: 0,
          color: "#3b82f6",
          data: weekly.map((r) => toNum(r.p50)),
        },
        {
          type: "line" as const,
          name: "p95",
          yAxis: 0,
          color: TIER_COLOR.elevated,
          data: weekly.map((r) => toNum(r.p95)),
        },
        {
          type: "line" as const,
          name: "p99",
          yAxis: 0,
          color: TIER_COLOR.suspicious,
          data: weekly.map((r) => toNum(r.p99)),
        },
        {
          type: "line" as const,
          name: "max",
          yAxis: 1,
          color: TIER_COLOR.anomalous,
          dashStyle: "ShortDash" as const,
          data: weekly.map((r) => toNum(r.max)),
        },
      ],
    };
  }, [weekly]);

  // ------- per-symbol weekly p95 / baseline_p95 (drift ratio per sym) -------
  const perSymOptions = useMemo(() => {
    const baselineBySym = new Map<string, number>();
    for (const t of top) baselineBySym.set(t.sym, toNum(t.lifetime_p95));

    // Group rows by sym → { week → p95 }, then build a line per sym.
    const symToWeeks = new Map<string, Map<string, number>>();
    const weekSet = new Set<string>();
    for (const r of perSym) {
      const sym = r.sym;
      if (!symToWeeks.has(sym)) symToWeeks.set(sym, new Map());
      symToWeeks.get(sym)!.set(r.week, toNum(r.p95));
      weekSet.add(r.week);
    }
    const cats = Array.from(weekSet).sort();

    const series = top.map((s) => {
      const weeks = symToWeeks.get(s.sym);
      const baseline = baselineBySym.get(s.sym) || 1;
      const data = cats.map((w) => {
        const v = weeks?.get(w);
        return v != null && baseline > 0 ? Number((v / baseline).toFixed(3)) : null;
      });
      return {
        type: "line" as const,
        name: s.sym,
        data,
      };
    });

    return {
      chart: { type: "line" as const, height: undefined },
      title: { text: undefined },
      xAxis: { categories: cats, labels: { style: { fontSize: "10px" } } },
      yAxis: {
        title: { text: "weekly p95 ÷ lifetime p95" },
        gridLineColor: "#1f2630",
        plotLines: [
          {
            value: 1,
            color: MUTED,
            width: 1,
            dashStyle: "Dash" as const,
            label: {
              text: "baseline (1.0)",
              align: "right" as const,
              style: { color: MUTED, fontSize: "10px" },
            },
          },
        ],
      },
      legend: {
        align: "right" as const,
        verticalAlign: "middle" as const,
        layout: "vertical" as const,
        itemStyle: { color: "#cfd3da", fontSize: "11px" },
      },
      tooltip: { shared: true, valueDecimals: 3 },
      plotOptions: {
        series: { marker: { enabled: true, radius: 3 }, lineWidth: 1.5 },
      },
      series,
    };
  }, [perSym, top]);

  return (
    <PageColumn>
      <Container
        orientation="horizontal"
        justifyContent="space-between"
        alignItems="center"
        fillWidth
      >
        <Container orientation="vertical" gap="xxs">
          <Title type="h2">Model drift monitor</Title>
          <Text color="muted">
            Weekly autoencoder score distribution vs the spec&apos;s static
            thresholds (p50 = 0.003, p95 = 0.031, p99 = 0.062). Rising p99
            week-over-week = market drifting from training distribution.
          </Text>
        </Container>
        <Container orientation="horizontal" gap="sm" alignItems="center">
          {loading ? <Badge text="loading" state="info" /> : null}
          <ButtonGroup
            selected={String(weeks)}
            options={WEEK_OPTIONS.map((o) => ({
              value: String(o.value),
              label: o.label,
            }))}
            onClick={(value) => {
              const next = Number(value);
              setWeeks(next);
              refresh(next);
            }}
          />
        </Container>
      </Container>

      {wowAlert ? (
        <Alert
          state="danger"
          text={`Week-over-week p99 jumped ${wowDelta!.toFixed(1)}% — model may be drifting.`}
          showIcon
        />
      ) : null}

      <StatsRow>
        <BigStat
          label="Latest week"
          title={latest ? latest.week : "—"}
        />
        <BigStat
          label="Latest p99"
          title={latest ? fmtFloat(latest.p99, 5) : "—"}
        />
        <BigStat
          label="WoW Δ p99"
          title={
            wowDelta != null ? `${wowDelta > 0 ? "+" : ""}${wowDelta.toFixed(1)}%` : "—"
          }
        />
        <BigStat
          label="Latest week trades"
          title={latest ? fmtInt(latest.count) : "—"}
        />
      </StatsRow>

      <Panel padding="md" color="muted" hasBorder fillWidth>
        <Container orientation="vertical" gap="sm" fillWidth>
          <Title type="h4">
            Weekly score percentiles · S&amp;P 500
          </Title>
          <ChartPane>
            <Chart options={weeklyOptions} height="100%" />
          </ChartPane>
        </Container>
      </Panel>

      <Panel padding="md" color="muted" hasBorder fillWidth>
        <Container orientation="vertical" gap="sm" fillWidth>
          <Title type="h4">
            Per-symbol drift · top 10 most-traded S&amp;P 500
          </Title>
          <Text color="muted">
            Each line is one symbol&apos;s weekly p95 divided by its lifetime
            p95 baseline. Values above 1.0 = that week scored higher than the
            symbol&apos;s typical 95th percentile. The dashed line at 1.0
            marks baseline.
          </Text>
          <ChartPane>
            <Chart options={perSymOptions} height="100%" />
          </ChartPane>
        </Container>
      </Panel>
    </PageColumn>
  );
}
