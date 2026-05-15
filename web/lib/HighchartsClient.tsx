"use client";

import { useMemo } from "react";
import Highcharts from "highcharts";
import "highcharts/highcharts-more"; // packedbubble, polar, etc.
import "highcharts/modules/coloraxis"; // colorAxis gradient for packedbubble
import "highcharts/modules/stock"; // candlestick, ohlc, range selector, etc.
import HighchartsReact from "highcharts-react-official";

// Apply our dark-theme defaults once (module side effect).
let initialized = false;
function init() {
  if (initialized) return;
  initialized = true;
  Highcharts.setOptions({
    accessibility: { enabled: false },
    credits: { enabled: false },
    time: { timezone: "America/New_York" },
    chart: {
      backgroundColor: "transparent",
      style: {
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
      },
    },
    title: { style: { color: "#e6e6e6" } },
    subtitle: { style: { color: "#8a93a3" } },
    xAxis: {
      labels: { style: { color: "#8a93a3", fontSize: "11px" } },
      lineColor: "#23262d",
      tickColor: "#23262d",
      gridLineColor: "#1f2630",
    },
    yAxis: {
      labels: { style: { color: "#8a93a3", fontSize: "11px" } },
      gridLineColor: "#1f2630",
      title: { style: { color: "#8a93a3" } },
    },
    legend: { itemStyle: { color: "#cfd3da" }, itemHoverStyle: { color: "#fff" } },
    tooltip: {
      backgroundColor: "#0f1218",
      borderColor: "#23262d",
      style: { color: "#e6e6e6", fontSize: "12px" },
    },
    plotOptions: {
      series: { animation: { duration: 280 } },
    },
  });
}

type Props = {
  options: Highcharts.Options;
};

export default function HighchartsClient({ options }: Props) {
  init();
  // Memoize so internal re-renders don't recreate the chart unnecessarily.
  const opts = useMemo(() => options, [options]);
  return (
    <HighchartsReact
      highcharts={Highcharts}
      options={opts}
      containerProps={{ style: { width: "100%", height: "100%" } }}
    />
  );
}
