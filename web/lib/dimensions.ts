// Labels for the 13 interpretable input dims to the `embed_trade` UDF.
// Lives in its own module (no `server-only`) so client components can
// import the value safely. xxHash32(sym) is omitted — it's constant on
// the similarity-search page which is always scoped to one symbol.
export const DIM_LABELS: readonly string[] = [
  "Price",
  "Size",
  "Exchange",
  "Tape",
  "Cond codes",
  "TRF ID",
  "TRF ts",
  "Hour",
  "Day of week",
  "Hour sin",
  "Hour cos",
  "DoW sin",
  "DoW cos",
];
