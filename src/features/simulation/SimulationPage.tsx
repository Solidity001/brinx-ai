import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Play, Plus, Trash2 } from "lucide-react";
import {
  type MonteCarloResult,
  type NormalizedCandle,
} from "@girnt/quant-engine";
import { AppWorkspaceShell } from "@/components/layout/AppWorkspaceShell";
import { TierErrorBanner } from "@/components/token/TierErrorBanner";
import { Button, MetricTile, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch } from "@/lib/api";
import { formatCurrency, formatSignedPct } from "@/lib/format";

interface AssetWeightRow {
  symbol: string;
  weight: number;
}

export function SimulationPage() {

  const [allocations, setAllocations] = useState<AssetWeightRow[]>([
    { symbol: "BTC/USD", weight: 0.6 },
    { symbol: "ETH/USD", weight: 0.4 },
  ]);
  const [initialCapital, setInitialCapital] = useState(10_000);
  const [horizonDays, setHorizonDays] = useState(90);
  const [numPaths, setNumPaths] = useState(1_000);
  const [seed, setSeed] = useState(42);
  const [includeStress, setIncludeStress] = useState(true);

  const [result, setResult] = useState<MonteCarloResult | null>(() => {
    try {
      const saved = typeof window !== "undefined" ? window.localStorage.getItem("girnt_last_sim_v1") : null;
      return saved ? (JSON.parse(saved) as MonteCarloResult) : null;
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const btcCandlesQuery = useQuery({
    queryKey: ["sim-candles-btc"],
    queryFn: () =>
      apiFetch<{ candles: NormalizedCandle[] }>(
        "/api/v1/markets/BTC%2FUSD/candles?timeframe=1d&limit=252"
      ),
    retry: false,
  });

  const ethCandlesQuery = useQuery({
    queryKey: ["sim-candles-eth"],
    queryFn: () =>
      apiFetch<{ candles: NormalizedCandle[] }>(
        "/api/v1/markets/ETH%2FUSD/candles?timeframe=1d&limit=252"
      ),
    retry: false,
  });

  async function handleRunSimulation() {
    setBusy(true);
    setError(null);
    try {
      const candleMap: Record<string, NormalizedCandle[]> = {
        "BTC/USD": btcCandlesQuery.data?.candles ?? [],
        "ETH/USD": ethCandlesQuery.data?.candles ?? [],
      };
      const res = await apiFetch<{
        result: { simulation: MonteCarloResult };
      }>("/api/v1/simulations", {
        method: "POST",
        body: JSON.stringify({
          assets: allocations.map((a) => ({
            symbol: a.symbol,
            weight: a.weight,
            candles:
              candleMap[a.symbol] && candleMap[a.symbol]!.length >= 15
                ? candleMap[a.symbol]
                : undefined,
          })),
          initialCapital,
          horizonDays,
          numPaths,
          seed,
          includeStressScenarios: includeStress,
        }),
      });
      setResult(res.result.simulation);
      try {
        if (typeof window !== "undefined") {
          window.localStorage.setItem("girnt_last_sim_v1", JSON.stringify(res.result.simulation));
        }
      } catch {
        /* ignore */
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Monte Carlo simulation failed.");
    } finally {
      setBusy(false);
    }
  }

  const lastFanBand =
    result && result.percentileFan.length > 0
      ? result.percentileFan[result.percentileFan.length - 1]!
      : null;

  return (
    <AppWorkspaceShell
      title="Monte Carlo Market Simulator"
      subtitle="Seeded correlated Geometric Brownian Motion with Cholesky decomposition and tail-risk stress scenarios"
    >
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Config */}
        <div className="xl:col-span-4 space-y-5">
          <Panel
            title="Simulation Specification"
            rightSlot={<StatusBadge label={`SEED ${seed}`} tone="cobalt" />}
          >
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between font-mono text-[#657187]">
                <span>ASSETS & WEIGHTS</span>
                <button
                  type="button"
                  onClick={() =>
                    setAllocations((prev) => [...prev, { symbol: "SOL/USD", weight: 0.2 }])
                  }
                  className="inline-flex items-center gap-1 text-[#2449F5] cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Asset
                </button>
              </div>

              {allocations.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={row.symbol}
                    onChange={(e) =>
                      setAllocations((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, symbol: e.target.value } : r))
                      )
                    }
                    className="col-span-6 h-8 px-2 border border-[#E4E9F2] bg-white rounded-[3px] font-mono"
                  >
                    {["BTC/USD", "ETH/USD", "SOL/USD", "XRP/USD", "DOGE/USD", "NVDA", "SPY"].map(
                      (s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      )
                    )}
                  </select>
                  <input
                    type="number"
                    step={0.05}
                    min={0.01}
                    max={1}
                    value={row.weight}
                    onChange={(e) =>
                      setAllocations((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, weight: Math.max(0.01, Number(e.target.value)) } : r
                        )
                      )
                    }
                    className="col-span-5 h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                  {allocations.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setAllocations((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="col-span-1 text-[#657187] hover:text-[#DC2626] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}

              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Initial Capital ($)</label>
                  <input
                    type="number"
                    min={100}
                    value={initialCapital}
                    onChange={(e) => setInitialCapital(Math.max(100, Number(e.target.value)))}
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Horizon (Days)</label>
                  <input
                    type="number"
                    min={5}
                    max={756}
                    value={horizonDays}
                    onChange={(e) =>
                      setHorizonDays(Math.min(756, Math.max(5, Number(e.target.value))))
                    }
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Paths (Max 10,000)</label>
                  <input
                    type="number"
                    min={100}
                    max={10000}
                    step={500}
                    value={numPaths}
                    onChange={(e) =>
                      setNumPaths(Math.min(10_000, Math.max(100, Number(e.target.value))))
                    }
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[#657187] mb-1">PRNG Seed</label>
                  <input
                    type="number"
                    value={seed}
                    onChange={(e) => setSeed(Number(e.target.value))}
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeStress}
                  onChange={(e) => setIncludeStress(e.target.checked)}
                />
                <span>Include volatility and correlation stress regimes</span>
              </label>

              <Button
                variant="primary"
                size="md"
                disabled={busy}
                onClick={handleRunSimulation}
                className="w-full mt-2"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {busy
                    ? "Running Correlated Paths..."
                    : `Simulate ${numPaths.toLocaleString()} Scenarios`}
                </span>
              </Button>

              <TierErrorBanner message={error} />
            </div>
          </Panel>
        </div>

        {/* Right Output */}
        <div className="xl:col-span-8 space-y-5">
          {!result ? (
            <Panel title="Monte Carlo Distribution Output">
              <div className="py-16 text-center text-xs text-[#657187] space-y-2">
                <Activity className="w-6 h-6 text-[#2449F5] mx-auto" />
                <div className="font-medium text-[#10172B]">
                  Configure horizon and path count up to 10,000
                </div>
                <p className="max-w-md mx-auto">
                  Generates reproducible correlated GBM trajectories calibrated to empirical log-return volatility and covariance.
                </p>
              </div>
            </Panel>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <MetricTile
                  label="Median Terminal Equity"
                  value={formatCurrency(result.medianTerminalValue)}
                  subValue={`Prob of Gain: ${result.probabilityOfGainPct}%`}
                  tone={
                    result.medianTerminalValue >= result.initialCapital ? "positive" : "negative"
                  }
                />
                <MetricTile
                  label="95% VaR Floor (5th Pct)"
                  value={`${formatCurrency(result.var95Value)} (-${result.var95LossPct}%)`}
                  subValue={`99% VaR Loss: -${result.var99LossPct}%`}
                  tone="negative"
                />
                <MetricTile
                  label="95% Expected Shortfall"
                  value={`${formatCurrency(result.expectedShortfall95Value)} (-${
                    result.expectedShortfall95LossPct
                  }%)`}
                  subValue="Worst 5% tail mean equity"
                  tone="negative"
                />
                <MetricTile
                  label="P5 to P95 Interval"
                  value={
                    lastFanBand
                      ? `${formatCurrency(lastFanBand.p5)} to ${formatCurrency(lastFanBand.p95)}`
                      : "n/a"
                  }
                  subValue={`${result.numPaths.toLocaleString()} paths · ${
                    result.processingDurationMs
                  } ms`}
                />
              </div>

              {/* Percentile Fan SVG Chart */}
              <Panel
                title="Simulated Equity Percentile Fan & Sampled Paths"
                subtitle="Shaded P5-P95 and P25-P75 bands with P50 median trajectory"
              >
                {(() => {
                  const series = result.percentileFan;
                  const w = 720;
                  const h = 250;
                  const maxVal = Math.max(
                    ...series.map((s) => s.p95),
                    ...result.samplePaths.flat()
                  );
                  const minVal = Math.min(
                    ...series.map((s) => s.p5),
                    ...result.samplePaths.flat()
                  );
                  const span = Math.max(1, maxVal - minVal);
                  const xAt = (stepIdx: number) =>
                    48 + (stepIdx / Math.max(1, series.length - 1)) * (w - 64);
                  const yAt = (v: number) => h - 24 - ((v - minVal) / span) * (h - 40);

                  const outerPoly = [
                    ...series.map((s, i) => `${xAt(i)},${yAt(s.p95)}`),
                    ...series
                      .slice()
                      .reverse()
                      .map((s, i) => `${xAt(series.length - 1 - i)},${yAt(s.p5)}`),
                  ].join(" ");

                  const innerPoly = [
                    ...series.map((s, i) => `${xAt(i)},${yAt(s.p75)}`),
                    ...series
                      .slice()
                      .reverse()
                      .map((s, i) => `${xAt(series.length - 1 - i)},${yAt(s.p25)}`),
                  ].join(" ");

                  const medianLine = series
                    .map((s, i) => `${i === 0 ? "M" : "L"}${xAt(i)},${yAt(s.p50)}`)
                    .join(" ");

                  return (
                    <svg
                      viewBox={`0 0 ${w} ${h}`}
                      className="w-full h-64 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[2px]"
                    >
                      <polygon points={outerPoly} fill="rgba(36, 73, 245, 0.12)" />
                      <polygon points={innerPoly} fill="rgba(36, 73, 245, 0.24)" />
                      {result.samplePaths.slice(0, 12).map((path, pIdx) => (
                        <path
                          key={pIdx}
                          d={path
                            .map((v, i) => `${i === 0 ? "M" : "L"}${xAt(i)},${yAt(v)}`)
                            .join(" ")}
                          fill="none"
                          stroke="rgba(16, 23, 43, 0.14)"
                          strokeWidth="1"
                        />
                      ))}
                      <path d={medianLine} fill="none" stroke="#2449F5" strokeWidth="2.2" />
                      <text x="52" y="18" fontSize="10" fontFamily="IBM Plex Mono" fill="#657187">
                        P95 Peak: {formatCurrency(maxVal)}
                      </text>
                      <text
                        x="52"
                        y={h - 8}
                        fontSize="10"
                        fontFamily="IBM Plex Mono"
                        fill="#657187"
                      >
                        P5 Floor: {formatCurrency(minVal)} · Horizon {result.horizonDays}d
                      </text>
                    </svg>
                  );
                })()}
              </Panel>

              {/* Terminal Distribution & Stress Scenarios */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <Panel title="Terminal Outcome Histogram">
                  <div className="space-y-1.5 text-[11px] font-mono">
                    {result.outcomeHistogram.slice(0, 10).map((b, i) => (
                      <div key={i} className="grid grid-cols-12 items-center gap-2">
                        <span className="col-span-5 text-[#657187] truncate">
                          ${Math.round(b.binStart).toLocaleString()} - $
                          {Math.round(b.binEnd).toLocaleString()}
                        </span>
                        <div className="col-span-5 h-3 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[1px] overflow-hidden">
                          <div
                            className="h-full bg-[#2449F5]"
                            style={{ width: `${Math.min(100, b.frequencyPct * 3)}%` }}
                          />
                        </div>
                        <span className="col-span-2 text-right">{b.frequencyPct}%</span>
                      </div>
                    ))}
                  </div>
                </Panel>

                <Panel title="Stress Scenario Regimes">
                  {result.stressTests.length === 0 ? (
                    <p className="text-xs text-[#657187]">Stress scenarios disabled for this run.</p>
                  ) : (
                    <div className="space-y-2.5 text-xs">
                      {result.stressTests.map((st) => (
                        <div
                          key={st.scenario}
                          className="p-2.5 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px]"
                        >
                          <div className="flex items-center justify-between font-semibold">
                            <span>{st.label}</span>
                            <span className="font-mono text-[#DC2626]">
                              VaR95: -{st.var95LossPct}%
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-[#657187]">
                            <span>Median: {formatCurrency(st.medianTerminalValue)}</span>
                            <span>Median Ret: {formatSignedPct(st.medianReturnPct)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Panel>
              </div>

              <Panel title="Model Methodology & Limitations">
                <ul className="space-y-1 text-xs text-[#657187]">
                  {result.limitations.map((lim) => (
                    <li key={lim}>· {lim}</li>
                  ))}
                </ul>
              </Panel>
            </>
          )}
        </div>
      </div>
    </AppWorkspaceShell>
  );
}
