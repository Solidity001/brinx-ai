import React, { useEffect, useRef } from "react";
import {
  AreaSeries,
  ColorType,
  LineSeries,
  createChart,
  type IChartApi,
  type Time,
} from "lightweight-charts";
import type { EquityPoint } from "@girnt/quant-engine";

export function EquityCurveChart({
  points,
  height = 260,
  mode = "equity",
}: {
  points: EquityPoint[];
  height?: number;
  mode?: "equity" | "drawdown";
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || points.length === 0) return;

    let chart: IChartApi | null = null;
    try {
      chart = createChart(el, {
        width: Math.max(260, el.clientWidth),
        height,
        layout: {
          background: { type: ColorType.Solid, color: "#FFFFFF" },
          textColor: "#657187",
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 11,
        },
        grid: {
          vertLines: { visible: false },
          horzLines: { color: "#F0F3F8" },
        },
        rightPriceScale: { borderVisible: false },
        timeScale: { borderColor: "#E7EBF3", timeVisible: true },
      });

      const sorted = [...points].sort((a, b) => a.unixSeconds - b.unixSeconds);

      if (mode === "drawdown") {
        const ddSeries = chart.addSeries(AreaSeries, {
          lineColor: "#DC2626",
          topColor: "rgba(220, 38, 38, 0.04)",
          bottomColor: "rgba(220, 38, 38, 0.22)",
          lineWidth: 2,
        });
        ddSeries.setData(
          sorted.map((p) => ({
            time: p.unixSeconds as Time,
            value: -Math.abs(p.drawdownPct),
          }))
        );
      } else {
        const eqSeries = chart.addSeries(AreaSeries, {
          lineColor: "#2449F5",
          topColor: "rgba(145, 213, 255, 0.38)",
          bottomColor: "rgba(145, 213, 255, 0)",
          lineWidth: 2,
        });
        eqSeries.setData(
          sorted.map((p) => ({
            time: p.unixSeconds as Time,
            value: p.equity,
          }))
        );

        const hasBenchmark = sorted.some((p) => p.benchmarkEquity !== null);
        if (hasBenchmark) {
          const benchSeries = chart.addSeries(LineSeries, {
            color: "#657187",
            lineWidth: 1,
            priceLineVisible: false,
          });
          benchSeries.setData(
            sorted
              .filter((p) => p.benchmarkEquity !== null)
              .map((p) => ({
                time: p.unixSeconds as Time,
                value: p.benchmarkEquity!,
              }))
          );
        }
      }

      chart.timeScale().fitContent();

      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (entry && chart) {
          chart.applyOptions({ width: Math.max(240, Math.floor(entry.contentRect.width)) });
        }
      });
      observer.observe(el);

      return () => {
        observer.disconnect();
        chart?.remove();
      };
    } catch {
      return undefined;
    }
  }, [height, mode, points]);

  return (
    <div>
      <div
        ref={containerRef}
        style={{ height }}
        className="w-full bg-white overflow-hidden"
      />
      <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-[#8A94A8]">
        <span>
          {mode === "equity"
            ? "Cobalt: Strategy Equity · Slate: Buy-and-Hold Benchmark"
            : "Peak-to-trough percentage drawdown"}
        </span>
        <a
          href="https://www.tradingview.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:underline"
        >
          Charts by TradingView
        </a>
      </div>
    </div>
  );
}
