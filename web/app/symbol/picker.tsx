"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Container, TextField, Text, Title } from "@clickhouse/click-ui";

export default function SymbolPicker() {
  const router = useRouter();
  const params = useSearchParams();
  const [value, setValue] = useState("");
  const go = () => {
    const sym = value.trim().toUpperCase();
    if (!sym) return;
    const qs = params.toString();
    router.push(
      qs
        ? `/symbol/${encodeURIComponent(sym)}?${qs}`
        : `/symbol/${encodeURIComponent(sym)}`,
    );
  };
  return (
    <Container orientation="vertical" gap="md" maxWidth="540px">
      <Title type="h2">Symbol drilldown</Title>
      <Text color="muted">
        Type a ticker to inspect its anomalous trades, or click a row on the
        dashboard.
      </Text>
      <Container orientation="horizontal" gap="sm" alignItems="end">
        <TextField
          label="Ticker"
          placeholder="AAPL"
          value={value}
          onChange={setValue}
          onKeyDown={(e) => {
            if (e.key === "Enter") go();
          }}
        />
        <Button label="Open" onClick={go} type="primary" />
      </Container>
    </Container>
  );
}
