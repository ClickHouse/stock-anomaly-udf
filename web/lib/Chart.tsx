"use client";

import dynamic from "next/dynamic";
import type * as HighchartsNs from "highcharts";

// HighchartsReact + Highcharts both touch `window` at module load time, so
// gate them behind a client-only dynamic import.
const HighchartsClient = dynamic(() => import("./HighchartsClient"), {
  ssr: false,
  loading: () => null,
});

export type ChartOptions = HighchartsNs.Options;

export default function Chart({
  options,
  height = 320,
}: {
  options: ChartOptions;
  height?: number | string;
}) {
  return (
    <div style={{ width: "100%", height }}>
      <HighchartsClient options={options} />
    </div>
  );
}
