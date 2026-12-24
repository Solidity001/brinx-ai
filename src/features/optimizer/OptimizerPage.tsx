import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Play, Sliders } from "lucide-react";
import type { ParameterRange } from "@girnt/strategy-schema";
import {
  countValidParameterCombinations,
  type NormalizedCandle,
  type OptimizationObjective,
  type OptimizationResult,
} from "@girnt/quant-engine";
import { AppWorkspaceShell } from "@/components/layout/AppWorkspaceShell";
import { TierErrorBanner } from "@/components/token/TierErrorBanner";
import { Button, MetricTile, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch } from "@/lib/api";
import { formatSignedPct } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/store";

export function OptimizerPage() {
  const { activeStrategy } = useWorkspaceStore();
  const primarySymbol = activeStrategy.assets[0] || "BTC/USD";

  const [ranges, setRanges] = useState<ParameterRange[]>(
    activeStrategy.parameterRanges.length >= 2
      ? activeStrategy.parameterRanges
      : [
          {
            id: "range_fast_ema",
            label: "Fast EMA Period",
            target: "indicator",
            refId: activeStrategy.indicators[0]?.id || "ema_fast",
            paramKey: "period",
            min: 6,
            max: 22,
            step: 4,
          },
          {
            id: "range_slow_ema",
            label: "Slow EMA Period",
            target: "indicator",
            refId: activeStrategy.indicators[1]?.id || "ema_slow",
            paramKey: "period",
            min: 24,
            max: 72,
            step: 12,
          },
          {
            id: "range_stop_loss",
            label: "Stop Loss Pct",
            target: "stop_loss",
            refId: "stop_loss",
            paramKey: "stopLossPct",
            min: 0.02,
            max: 0.08,
            step: 0.02,
          },
        ]
  );

  const [objective, setObjective] = useState<OptimizationObjective>("oos_robustness");
  const [maxEvaluations, setMaxEvaluations] = useState(36);
  const [maxDrawdownConstraintPct, setMaxDrawdownConstraintPct] = useState(30);
  const [barLimit, setBarLimit] = useState(300);

  const [result, setResult] = useState<OptimizationResult | null>(() => {
    try {
      const saved = typeof window !== "undefined" ? window.localStorage.getItem("girnt_last_opt_v1") : null;
      return saved ? (JSON.parse(saved) as OptimizationResult) : null;
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validComboCount = useMemo(() => {
    try {
      return countValidParameterCombinations(activeStrategy, ranges).validCombinations.length;
    } catch {
      return 0;
    }
  }, [activeStrategy, ranges]);

  const candlesQuery = useQuery({
    queryKey: ["opt-candles", primarySymbol, activeStrategy.timeframe, barLimit],
    queryFn: () =>
      apiFetch<{ candles: NormalizedCandle[] }>(
        `/api/v1/markets/${encodeURIComponent(primarySymbol)}/candles?timeframe=${
          activeStrategy.timeframe
        }&limit=${barLimit}`
      ),
    retry: false,
  });

  function updateRange(index: number, key: "min" | "max" | "step", value: number) {
    setRanges((prev) => {
      const next = [...prev];
      next[index] = { ...next[index]!, [key]: value };
      return next;
    });
  }

  async function handleRunOptimization() {
    setBusy(true);
    setError(null);
    const strategyWithRanges = {
      ...activeStrategy,
      parameterRanges: ranges,
    };

    try {
      const loadedCandles = candlesQuery.data?.candles;
      const res = await apiFetch<{
        result: { optimization: OptimizationResult };
      }>("/api/v1/optimizations", {
        method: "POST",
        body: JSON.stringify({
          strategy: strategyWithRanges,
          symbol: primarySymbol,
          objective,
          maxEvaluations,
          maxDrawdownConstraintPct,
          limit: barLimit,
          candles: loadedCandles && loadedCandles.length >= 45 ? loadedCandles : undefined,
        }),
      });
      setResult(res.result.optimization);
      try {
        if (typeof window !== "undefined") {
          window.localStorage.setItem("girnt_last_opt_v1", JSON.stringify(res.result.optimization));
        }
      } catch {
        /* ignore */
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Optimization run failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppWorkspaceShell
      title="Strategy Parameter Optimizer"
      subtitle="Bounded chronological parameter search with strict held-out out-of-sample separation"
    >
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Configurator */}
        <div className="xl:col-span-4 space-y-5">
          <Panel
            title="Parameter Search Grid"
            rightSlot={<StatusBadge label={`${validComboCount} VALID COMBOS`} tone="cobalt" />}
          >
            <div className="space-y-3 text-xs">
              <div className="p-2.5 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] font-mono">
                <div className="text-[#657187]">ACTIVE STRATEGY</div>
                <div className="font-semibold text-[#10172B] mt-0.5">
                  {activeStrategy.name} ({primarySymbol} · {activeStrategy.timeframe})
                </div>
              </div>

              {ranges.map((r, idx) => (
                <div key={r.id} className="p-3 border border-[#E4E9F2] rounded-[3px] space-y-2">
                  <div className="font-semibold flex items-center justify-between">
                    <span>{r.label}</span>
                    <span className="font-mono text-[10px] text-[#657187]">
                      {r.refId}.{r.paramKey}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono">
                    <div>
                      <label className="block text-[10px] text-[#657187]">Min</label>
                      <input
                        type="number"
                        step="any"
                        value={r.min}
                        onChange={(e) => updateRange(idx, "min", Number(e.target.value))}
                        className="w-full h-7 px-2 border border-[#E4E9F2] rounded-[2px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#657187]">Max</label>
                      <input
                        type="number"
                        step="any"
                        value={r.max}
                        onChange={(e) => updateRange(idx, "max", Number(e.target.value))}
                        className="w-full h-7 px-2 border border-[#E4E9F2] rounded-[2px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#657187]">Step</label>
                      <input
                        type="number"
                        step="any"
                        min={0.001}
                        value={r.step}
                        onChange={(e) =>
                          updateRange(idx, "step", Math.max(0.001, Number(e.target.value)))
                        }
                        className="w-full h-7 px-2 border border-[#E4E9F2] rounded-[2px]"
                      />
                    </div>
                  </div>
                </div>
              ))}

              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Objective</label>
                  <select
                    value={objective}
                    onChange={(e) => setObjective(e.target.value as OptimizationObjective)}
                    className="w-full h-8 px-2 border border-[#E4E9F2] bg-white rounded-[3px] font-mono text-[11px]"
                  >
                    <option value="oos_robustness">OOS Robustness</option>
                    <option value="sharpe">Risk-Adjusted Sharpe</option>
                    <option value="max_drawdown_constrained">Drawdown Constrained</option>
                    <option value="profit_factor">Profit Factor</option>
                  </select>
                </div>

                <div>
                  <label className="block font-mono text-[#657187] mb-1">Max Evaluations</label>
                  <input
                    type="number"
                    min={4}
                    max={500}
                    value={maxEvaluations}
                    onChange={(e) =>
                      setMaxEvaluations(Math.min(500, Math.max(4, Number(e.target.value))))
                    }
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Max DD Limit (%)</label>
                  <input
                    type="number"
                    min={5}
                    max={80}
                    value={maxDrawdownConstraintPct}
                    onChange={(e) => setMaxDrawdownConstraintPct(Number(e.target.value))}
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[#657187] mb-1">History Bars</label>
                  <input
                    type="number"
                    min={60}
                    max={1500}
                    value={barLimit}
                    onChange={(e) => setBarLimit(Number(e.target.value))}
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
              </div>

              <Button
                variant="primary"
                size="md"
                disabled={busy || validComboCount === 0}
                onClick={handleRunOptimization}
                className="w-full mt-2"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {busy
                    ? "Evaluating Parameter Space..."
                    : `Execute ${Math.min(validComboCount, maxEvaluations)} Evaluations`}
                </span>
              </Button>

              <TierErrorBanner message={error} />
            </div>
          </Panel>
        </div>

        {/* Results */}
        <div className="xl:col-span-8 space-y-5">
          {!result ? (
            <Panel title="Optimization Telemetry">
              <div className="py-16 text-center text-xs text-[#657187] space-y-2">
                <Sliders className="w-6 h-6 text-[#2449F5] mx-auto" />
                <div className="font-medium text-[#10172B]">Ready to evaluate parameter grid</div>
                <p className="max-w-md mx-auto">
                  Configurations are scored strictly on Training + Validation windows. Held-out Test metrics are reported alongside without leaking into ranking scores.
                </p>
              </div>
            </Panel>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <MetricTile
                  label="Completed Evals"
                  value={`${result.completedEvaluations} / ${result.totalPossibleCombinations}`}
                  subValue={result.truncatedByLimit ? "Capped by budget" : "Exhaustive sweep"}
                />
                <MetricTile
                  label="Compute Duration"
                  value={`${result.processingDurationMs} ms`}
                  subValue="Quantitative Compute (CPU)"
                />
                <MetricTile
                  label="Top Rank #1 Score"
                  value={
                    result.rankedConfigurations[0]
                      ? result.rankedConfigurations[0].objectiveScore.toFixed(3)
                      : "n/a"
                  }
                  subValue={`Objective: ${result.objective}`}
                  tone="cobalt"
                />
                <MetricTile
                  label="Top #1 Held-Out OOS"
                  value={formatSignedPct(
                    result.rankedConfigurations[0]?.outOfSampleMetrics?.totalReturnPct ?? null
                  )}
                  subValue={`Benchmark: ${formatSignedPct(result.benchmarkReturnPct)}`}
                  tone={
                    (result.rankedConfigurations[0]?.outOfSampleMetrics?.totalReturnPct ?? 0) >= 0
                      ? "positive"
                      : "negative"
                  }
                />
              </div>

              {/* Heatmap + Return vs Risk Scatter */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {result.heatmap && (
                  <Panel
                    title="2D Parameter Objective Heatmap"
                    subtitle={`${result.heatmap.xAxisLabel} vs ${result.heatmap.yAxisLabel}`}
                  >
                    <div className="overflow-x-auto">
                      <table className="w-full text-center text-[11px] font-mono border-collapse">
                        <thead>
                          <tr>
                            <th className="p-1.5 text-[#657187] border border-[#E4E9F2]">Y \ X</th>
                            {result.heatmap.xValues.map((xv) => (
                              <th
                                key={xv}
                                className="p-1.5 text-[#10172B] border border-[#E4E9F2] bg-[#F5F7FC]"
                              >
                                {xv}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {result.heatmap.yValues.map((yv) => (
                            <tr key={yv}>
                              <td className="p-1.5 font-semibold bg-[#F5F7FC] border border-[#E4E9F2]">
                                {yv}
                              </td>
                              {result.heatmap!.xValues.map((xv) => {
                                const cell = result.heatmap!.cells.find(
                                  (c) => c.xValue === xv && c.yValue === yv
                                );
                                const sc = cell ? cell.score : null;
                                const intensity =
                                  sc === null
                                    ? 0
                                    : Math.max(0.08, Math.min(0.85, (sc + 2) / 5));
                                return (
                                  <td
                                    key={`${xv}-${yv}`}
                                    className="p-2 border border-[#E4E9F2]"
                                    style={{
                                      backgroundColor:
                                        sc === null
                                          ? "#F5F7FC"
                                          : `rgba(36, 73, 245, ${intensity.toFixed(2)})`,
                                      color: intensity > 0.48 ? "#FFFFFF" : "#10172B",
                                    }}
                                  >
                                    {sc === null ? "invalid" : sc.toFixed(2)}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Panel>
                )}

                <Panel
                  title="Return vs Max Drawdown Scatter"
                  subtitle="Each point represents one evaluated parameter vector"
                >
                  <svg
                    viewBox="0 0 360 200"
                    className="w-full h-48 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[2px]"
                  >
                    <line x1="36" y1="170" x2="340" y2="170" stroke="#D8DEEB" />
                    <line x1="36" y1="16" x2="36" y2="170" stroke="#D8DEEB" />
                    <text
                      x="180"
                      y="192"
                      textAnchor="middle"
                      fontSize="9"
                      fill="#657187"
                      fontFamily="IBM Plex Mono"
                    >
                      Max Drawdown (%)
                    </text>
                    <text
                      x="12"
                      y="95"
                      textAnchor="middle"
                      fontSize="9"
                      fill="#657187"
                      fontFamily="IBM Plex Mono"
                      transform="rotate(-90 12 95)"
                    >
                      Ann Return (%)
                    </text>
                    {result.scatterPoints.map((pt) => {
                      const maxDd = Math.max(
                        10,
                        ...result.scatterPoints.map((p) => p.maxDrawdownPct)
                      );
                      const minRet = Math.min(
                        -10,
                        ...result.scatterPoints.map((p) => p.annualizedReturnPct)
                      );
                      const maxRet = Math.max(
                        15,
                        ...result.scatterPoints.map((p) => p.annualizedReturnPct)
                      );
                      const cx = 40 + (pt.maxDrawdownPct / maxDd) * 290;
                      const cy =
                        164 -
                        ((pt.annualizedReturnPct - minRet) / Math.max(1, maxRet - minRet)) * 140;
                      return (
                        <circle
                          key={pt.rank}
                          cx={cx}
                          cy={cy}
                          r={pt.rank <= 3 ? 5 : 3.5}
                          fill={pt.rank === 1 ? "#2449F5" : "#657187"}
                          fillOpacity={pt.rank <= 3 ? 0.95 : 0.55}
                        >
                          <title>
                            Rank #{pt.rank}: AnnRet {pt.annualizedReturnPct.toFixed(2)}% | MaxDD{" "}
                            {pt.maxDrawdownPct.toFixed(2)}%
                          </title>
                        </circle>
                      );
                    })}
                  </svg>
                </Panel>
              </div>

              {/* Ranked Configurations Table */}
              <Panel title="Ranked Parameter Configurations (Train / Validation / Held-Out OOS)">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono">
                    <thead>
                      <tr className="border-b border-[#E4E9F2] text-[#657187]">
                        <th className="py-2">RANK</th>
                        <th className="py-2">PARAMETERS</th>
                        <th className="py-2 text-right">SCORE</th>
                        <th className="py-2 text-right">TRAIN RET</th>
                        <th className="py-2 text-right">VAL RET</th>
                        <th className="py-2 text-right">OOS TEST RET</th>
                        <th className="py-2 text-right">TRAIN MAX DD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF1F7]/60">
                      {result.rankedConfigurations.slice(0, 12).map((cfg) => (
                        <tr key={cfg.rank} className="hover:bg-[#F5F7FC]">
                          <td className="py-2 font-semibold">#{cfg.rank}</td>
                          <td className="py-2 text-[11px]">
                            {Object.entries(cfg.parameters)
                              .map(([k, v]) => `${k.replace("range_", "")}=${v}`)
                              .join(", ")}
                          </td>
                          <td className="py-2 text-right text-[#2449F5]">
                            {cfg.objectiveScore.toFixed(3)}
                          </td>
                          <td className="py-2 text-right">
                            {formatSignedPct(cfg.inSampleMetrics.totalReturnPct)}
                          </td>
                          <td className="py-2 text-right">
                            {formatSignedPct(cfg.validationMetrics?.totalReturnPct ?? null)}
                          </td>
                          <td
                            className={`py-2 text-right font-semibold ${
                              (cfg.outOfSampleMetrics?.totalReturnPct ?? 0) >= 0
                                ? "text-[#16A34A]"
                                : "text-[#DC2626]"
                            }`}
                          >
                            {formatSignedPct(cfg.outOfSampleMetrics?.totalReturnPct ?? null)}
                          </td>
                          <td className="py-2 text-right text-[#DC2626]">
                            -{cfg.inSampleMetrics.maxDrawdownPct.toFixed(2)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </>
          )}
        </div>
      </div>
    </AppWorkspaceShell>
  );
}
