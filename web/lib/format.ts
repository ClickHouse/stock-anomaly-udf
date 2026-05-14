// ClickHouse returns UInt64 as a string in JSON to avoid JS precision loss.
// Use this anywhere we need to display or compare those values as numbers.
export function toNum(v: number | string | null | undefined): number {
  if (v == null) return 0;
  if (typeof v === "number") return v;
  return Number(v);
}

export function fmtInt(v: number | string): string {
  return toNum(v).toLocaleString("en-US");
}

export function fmtFloat(v: number | string, digits = 3): string {
  return toNum(v).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function fmtMoney(v: number | string): string {
  const n = toNum(v);
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(2)}K`;
  return `$${n.toFixed(2)}`;
}

// Compact integer abbreviator: 1234567 -> "1.23M", 4500 -> "4.5K"
export function fmtCompact(v: number | string): string {
  const n = toNum(v);
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toFixed(0);
}
