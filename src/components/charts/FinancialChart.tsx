import React, { useEffect, useRef, useState } from "react";
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type Time,
} from "lightweight-charts";
import { calculateEMA, type NormalizedCandle, type SignalMarker } from "@girnt/quant-engine";

export interface FinancialChartProps {
  candles: NormalizedCandle[];
  signals?: SignalMarker[];
  height?: number;
  showVolume?: boolean;
  showMaOverlays?: boolean;
  chartMode?: "candles" | "line" | "area";
  dark?: boolean;
}

export function FinancialChart({
  candles,
  signals = [],
  height = 380,
  showVolume = true,
  showMaOverlays = true,
  chartMode = "candles",
  dark = false,
}: FinancialChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;

    const bgColor = dark ? "#061525" : "#FFFFFF";
    const textColor = dark ? "#91D5FF" : "#657187";
    const gridColor = dark ? "rgba(145, 213, 255, 0.08)" : "#EDF1F8";
    const borderColor = dark ? "rgba(145, 213, 255, 0.18)" : "#D8DEEB";

    let chart: IChartApi | null = null;
    try {
      chart = createChart(el, {
        width: Math.max(280, el.clientWidth),
        height,
        layout: {
          background: { type: ColorType.Solid, color: bgColor },
          textColor,
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 11,
        },
        grid: {
          vertLines: { color: gridColor },
          horzLines: { color: gridColor },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
        },
        rightPriceScale: {
          borderColor,
          scaleMargins: { top: 0.08, bottom: showVolume ? 0.24 : 0.08 },
        },
        timeScale: {
          borderColor,
          timeVisible: true,
          secondsVisible: false,
        },
      });

      const sorted = [...candles].sort((a, b) => a.unixSeconds - b.unixSeconds);
      const candleBySec = new Map<number, NormalizedCandle>();
      for (const c of sorted) {
        candleBySec.set(c.unixSeconds, c);
      }

      let mainSeries: any;
      if (chartMode === "candles") {
        mainSeries = chart.addSeries(CandlestickSeries, {
          upColor: "#16A34A",
          downColor: "#DC2626",
          borderUpColor: "#16A34A",
          borderDownColor: "#DC2626",
          wickUpColor: "#16A34A",
          wickDownColor: "#DC2626",
        });
        mainSeries.setData(
          sorted.map((c) => ({
            time: c.unixSeconds as Time,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );
      } else if (chartMode === "area") {
        mainSeries = chart.addSeries(AreaSeries, {
          lineColor: "#2449F5",
          topColor: "rgba(36, 73, 245, 0.24)",
          bottomColor: "rgba(36, 73, 245, 0.01)",
          lineWidth: 2,
        });
        mainSeries.setData(
          sorted.map((c) => ({
            time: c.unixSeconds as Time,
            value: c.close,
          }))
        );
      } else {
        mainSeries = chart.addSeries(LineSeries, {
          color: "#2449F5",
          lineWidth: 2,
        });
        mainSeries.setData(
          sorted.map((c) => ({
            time: c.unixSeconds as Time,
            value: c.close,
          }))
        );
      }

      if (showMaOverlays && sorted.length >= 14) {
        const closes = sorted.map((c) => c.close);
        const ema12 = calculateEMA(closes, 12);
        const ema34 = calculateEMA(closes, 34);

        const fastLine = chart.addSeries(LineSeries, {
          color: "#2449F5",
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        fastLine.setData(
          sorted
            .map((c, idx) =>
              ema12[idx] !== null
                ? { time: c.unixSeconds as Time, value: ema12[idx]! }
                : null
            )
            .filter(Boolean) as Array<{ time: Time; value: number }>
        );

        if (sorted.length >= 36) {
          const slowLine = chart.addSeries(LineSeries, {
            color: "#91D5FF",
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          slowLine.setData(
            sorted
              .map((c, idx) =>
                ema34[idx] !== null
                  ? { time: c.unixSeconds as Time, value: ema34[idx]! }
                  : null
              )
              .filter(Boolean) as Array<{ time: Time; value: number }>
          );
        }
      }

      if (showVolume) {
        const volSeries = chart.addSeries(HistogramSeries, {
          priceFormat: { type: "volume" },
          priceScaleId: "vol",
        });
        chart.priceScale("vol").applyOptions({
          scaleMargins: { top: 0.82, bottom: 0 },
        });
        volSeries.setData(
          sorted.map((c) => ({
            time: c.unixSeconds as Time,
            value: c.volume,
            color:
              c.close >= c.open
                ? "rgba(22, 163, 74, 0.28)"
                : "rgba(220, 38, 38, 0.28)",
          }))
        );
      }

      if (signals.length > 0 && typeof createSeriesMarkers === "function") {
        const sortedMarkers = [...signals]
          .sort((a, b) => a.unixSeconds - b.unixSeconds)
          .map((s) => ({
            time: s.unixSeconds as Time,
            position: (s.side === "buy" ? "belowBar" : "aboveBar") as
              | "belowBar"
              | "aboveBar",
            color: s.side === "buy" ? "#16A34A" : "#DC2626",
            shape: (s.side === "buy" ? "arrowUp" : "arrowDown") as
              | "arrowUp"
              | "arrowDown",
            text: s.side === "buy" ? "BUY" : "SELL",
          }));
        createSeriesMarkers(mainSeries, sortedMarkers);
      }

      chart.subscribeCrosshairMove((param) => {
        if (!param.time || typeof param.time !== "number") {
          setHoverInfo(null);
          return;
        }
        const bar = candleBySec.get(param.time);
        if (bar) {
          setHoverInfo({
            time: bar.timestamp.slice(0, 16).replace("T", " "),
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            volume: bar.volume,
          });
        }
      });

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
      /* Safe fallback in headless jsdom test environments without full HTMLCanvas 2D context */
      return undefined;
    }
  }, [candles, chartMode, dark, height, showMaOverlays, showVolume, signals]);

  const latest = candles[candles.length - 1] ?? null;
  const active = hoverInfo ?? (latest
    ? {
        time: latest.timestamp.slice(0, 16).replace("T", " "),
        open: latest.open,
        high: latest.high,
        low: latest.low,
        close: latest.close,
        volume: latest.volume,
      }
    : null);

  return (
    <div className="relative w-full">
      {active && (
        <div
          className={`flex flex-wrap items-center gap-3 text-[11px] font-mono mb-2 ${
            dark ? "text-[#C4E4F9]" : "text-[#657187]"
          }`}
        >
          <span>{active.time} UTC</span>
          <span>O {active.open.toFixed(2)}</span>
          <span>H {active.high.toFixed(2)}</span>
          <span>L {active.low.toFixed(2)}</span>
          <span className={active.close >= active.open ? "text-[#16A34A]" : "text-[#DC2626]"}>
            C {active.close.toFixed(2)}
          </span>
          <span>Vol {active.volume.toFixed(2)}</span>
          {showMaOverlays && (
            <span className="inline-flex items-center gap-2 ml-auto">
              <span className="text-[#2449F5]">EMA 12</span>
              <span className="text-[#5EA8DB]">EMA 34</span>
            </span>
          )}
        </div>
      )}

      <div
        ref={containerRef}
        data-testid="financial-chart-canvas"
        style={{ height }}
        className={`w-full border rounded-[3px] overflow-hidden ${
          dark ? "border-[#102B50] bg-[#061525]" : "border-[#D8DEEB] bg-white"
        }`}
      />

      <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-[#657187]">
        <span>UTC timestamps · Deterministic historical feed</span>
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
