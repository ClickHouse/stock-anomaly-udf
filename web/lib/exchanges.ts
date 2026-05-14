// Polygon exchange ID → display label.
// Source: Polygon /v3/reference/exchanges (asset_class=stocks).
// Labels favor recognizable acronyms / short names over full legal names.
export const EXCHANGE_LABEL: Record<number, string> = {
  1: "AMEX",                   // NYSE American, LLC
  2: "Nasdaq BX",              // Nasdaq OMX BX, Inc.
  3: "NSX",                    // NYSE National, Inc.
  4: "FINRA ADF",              // FINRA Alternative Display Facility (TRF)
  5: "UTP",                    // Unlisted Trading Privileges (SIP)
  6: "ISE",                    // International Securities Exchange — Stocks (TRF)
  7: "Cboe EDGA",
  8: "Cboe EDGX",
  9: "NYSE Chicago",
  10: "NYSE",                  // New York Stock Exchange
  11: "NYSE Arca",
  12: "Nasdaq",
  13: "CTA",                   // Consolidated Tape Association (SIP)
  14: "LTSE",                  // Long-Term Stock Exchange
  15: "IEX",                   // Investors Exchange
  16: "CBSX",                  // Cboe Stock Exchange (TRF)
  17: "Nasdaq PSX",            // Nasdaq Philadelphia Exchange
  18: "Cboe BYX",
  19: "Cboe BZX",
  20: "MIAX Pearl",
  21: "MEMX",                  // Members Exchange
  22: "24X",                   // 24X National Exchange
  62: "OTC",                   // OTC Equity Security (ORF)
  201: "FINRA NYSE TRF",
  202: "FINRA Nasdaq TRF (Carteret)",
  203: "FINRA Nasdaq TRF (Chicago)",
};

export function exchangeLabel(id: number): string {
  return EXCHANGE_LABEL[id] ?? `#${id}`;
}
