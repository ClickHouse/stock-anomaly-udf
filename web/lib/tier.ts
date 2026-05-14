export type Tier =
  | "normal"
  | "elevated"
  | "suspicious"
  | "anomalous"
  | "extreme"
  | "auction";

export function tierFromScore(score: number): Tier {
  if (score > 1000) return "auction";
  if (score > 10) return "extreme";
  if (score > 0.233) return "anomalous";
  if (score > 0.062) return "suspicious";
  if (score > 0.031) return "elevated";
  return "normal";
}

export const TIER_COLOR: Record<Tier, string> = {
  normal: "#94a3b8",
  elevated: "#fbbf24",
  suspicious: "#f97316",
  anomalous: "#ef4444",
  extreme: "#991b1b",
  auction: "#7c3aed",
};

export const TIER_LABEL: Record<Tier, string> = {
  normal: "Normal",
  elevated: "Elevated",
  suspicious: "Suspicious",
  anomalous: "Anomalous",
  extreme: "Extreme",
  auction: "Auction",
};

// Map to Click UI Badge `state` for inline tier indicators.
export type BadgeState = "default" | "success" | "warning" | "danger" | "info";

export const TIER_BADGE_STATE: Record<Tier, BadgeState> = {
  normal: "default",
  elevated: "warning",
  suspicious: "warning",
  anomalous: "danger",
  extreme: "danger",
  auction: "info",
};

// Symbols whose absolute price is so far outside the model's training
// distribution that almost every trade scores as anomalous. These are model
// artifacts, not real anomalies — label them in the UI so viewers don't
// mistake them.
export const KNOWN_PRICE_OUTLIERS = new Set<string>(["BRK.A"]);

export function isKnownPriceOutlier(sym: string): boolean {
  return KNOWN_PRICE_OUTLIERS.has(sym);
}
