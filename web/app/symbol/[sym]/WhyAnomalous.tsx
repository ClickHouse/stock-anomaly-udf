"use client";

import { useEffect, useState } from "react";
import { Badge, Text } from "@clickhouse/click-ui";
import styled from "styled-components";
import type { ClassifyResult, NearbyEvent } from "@/lib/queries";

const MUTED = "#8a93a3";
const ACCENT = "#fbbf24";

const CAUSE_COLOR: Record<string, "success" | "warning" | "danger" | "info" | "default"> = {
  earnings: "warning",
  m_and_a: "danger",
  halt: "danger",
  rumor: "warning",
  sector_move: "info",
  block_trade: "info",
  no_news_found: "default",
};

const CAUSE_LABEL: Record<string, string> = {
  earnings: "Earnings",
  m_and_a: "M&A",
  halt: "Trading halt",
  rumor: "Rumor / news",
  sector_move: "Sector move",
  block_trade: "Block trade",
  no_news_found: "No signal",
};

const Wrap = styled.div`
  border: 1px solid #23262d;
  border-radius: 6px;
  padding: 12px 14px;
  background: rgba(251, 191, 36, 0.05);
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
`;

const Summary = styled.p`
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.45;
  color: #e6e6e6;
`;

const EventList = styled.ul`
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const EventItem = styled.li`
  font-size: 11px;
  color: ${MUTED};
  display: flex;
  gap: 8px;
  align-items: baseline;
  a {
    color: #e6e6e6;
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1;
  }
  a:hover {
    color: ${ACCENT};
    text-decoration: underline;
  }
`;

const SourceTag = styled.span`
  background: #1f2630;
  color: ${MUTED};
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  flex-shrink: 0;
`;

async function postJson<T>(name: string, params: unknown): Promise<T> {
  const res = await fetch(`/api/ch/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.rows as T;
}

type Props = { sym: string; t: number | null };

export default function WhyAnomalous({ sym, t }: Props) {
  const [loading, setLoading] = useState(false);
  const [classification, setClassification] = useState<ClassifyResult | null>(null);
  const [events, setEvents] = useState<NearbyEvent[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (t == null) return;
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const [c, e] = await Promise.all([
          postJson<ClassifyResult | null>("classify-trade", { sym, t }),
          postJson<NearbyEvent[]>("nearby-events", {
            sym,
            t,
            windowMin: 120,
          }),
        ]);
        if (cancelled) return;
        setClassification(c);
        setEvents(Array.isArray(e) ? e : []);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [sym, t]);

  if (t == null) return null;

  const causeKey = classification?.cause ?? "no_news_found";
  const causeColor = CAUSE_COLOR[causeKey] ?? "default";
  const causeLabel = CAUSE_LABEL[causeKey] ?? causeKey;

  return (
    <Wrap>
      <Row>
        <Text size="sm" weight="medium">
          Why anomalous?
        </Text>
        {loading ? <Badge text="…" state="info" /> : null}
        {!loading && classification ? (
          <>
            <Badge text={causeLabel} state={causeColor} />
            <span style={{ color: MUTED, fontSize: 12 }}>
              confidence {(classification.confidence * 100).toFixed(0)}%
            </span>
          </>
        ) : null}
        {error ? <Badge text="error" state="danger" title={error} /> : null}
        {!loading && !classification && !error ? (
          <Badge text="UDF unavailable" state="default" />
        ) : null}
      </Row>

      {classification?.summary ? (
        <Summary>{classification.summary}</Summary>
      ) : null}

      {events.length > 0 ? (
        <EventList>
          {events.slice(0, 5).map((e, i) => (
            <EventItem key={`${e.url}-${i}`}>
              <SourceTag>{e.source.replace("_", " ")}</SourceTag>
              <a href={e.url} target="_blank" rel="noopener noreferrer">
                {e.title}
              </a>
            </EventItem>
          ))}
        </EventList>
      ) : null}

      {!loading && events.length === 0 && classification ? (
        <Text size="xs" color="muted">
          No nearby events surfaced.
        </Text>
      ) : null}
    </Wrap>
  );
}

// Re-export for convenience.
export type { Props as WhyAnomalousProps };
