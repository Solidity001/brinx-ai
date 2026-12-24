import React, { useState } from "react";
import { Briefcase, Play, Plus, Trash2 } from "lucide-react";
import {
  type EquityPoint,
  type PortfolioAnalysisResult,
} from "@girnt/quant-engine";
import { AppWorkspaceShell } from "@/components/layout/AppWorkspaceShell";
import { TierErrorBanner } from "@/components/token/TierErrorBanner";
import { EquityCurveChart } from "@/components/charts/EquityCurveChart";
import { Button, MetricTile, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch } from "@/lib/api";
import { formatCurrency, formatSignedPct } from "@/lib/format";

export function PortfolioPage() {

  const [allocations, setAllocations] = useState([
    { symbol: "BTC/USD", weight: 0.45 },
    { symbol: "ETH/USD", weight: 0.35 },
    { symbol: "SOL/USD", weight: 0.2 },
  ]);
  const [initialCapital, setInitialCapital] = useState(25_000);
  const [benchmarkSymbol, setBenchmarkSymbol] = useState("BTC/USD");

  const [analysis, setAnalysis] = useState<PortfolioAnalysisResult | null>(() => {
    try {
      const saved = typeof window !== "undefined" ? window.localStorage.getItem("girnt_last_pf_v1") : null;
      return saved ? (JSON.parse(saved) as PortfolioAnalysisResult) : null;
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAnalyzePortfolio() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{
        result: { portfolio: PortfolioAnalysisResult };
      }>("/api/v1/portfolio/analyze", {
        method: "POST",
        body: JSON.stringify({
          allocations,
          initialCapital,
          benchmarkSymbol,
        }),
      });
      setAnalysis(res.result.portfolio);
      try {
        if (typeof window !== "undefined") {
          window.localStorage.setItem("girnt_last_pf_v1", JSON.stringify(res.result.portfolio));
        }
      } catch {
        /* ignore */
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Portfolio analysis failed.");
    } finally {
      setBusy(false);
    }
  }

  const mappedEquityCurve: EquityPoint[] = (analysis?.equityCurve ?? []).map((pt) => ({
    timestamp: pt.timestamp,
    unixSeconds: pt.unixSeconds,
    equity: pt.portfolioEquity,
    cash: 0,
    positionValue: pt.portfolioEquity,
    drawdownPct: pt.drawdownPct,
    benchmarkEquity: pt.benchmarkEquity,
  }));

  const finalPortfolioValue =
    mappedEquityCurve.length > 0
      ? mappedEquityCurve[mappedEquityCurve.length - 1]!.equity
      : initialCapital;

  return (
    <AppWorkspaceShell
      title="Portfolio Risk Lab"
      subtitle="Hypothetical multi-asset correlation, concentration, drawdown, and stress analytics (non-custodial, zero brokerage connection)"
    >
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Config */}
        <div className="xl:col-span-4 space-y-5">
          <Panel
            title="Hypothetical Portfolio Weights"
            rightSlot={<StatusBadge label="RESEARCH ONLY" tone="neutral" />}
          >
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between font-mono text-[#657187]">
                <span>ALLOCATION BASKET</span>
                <button
                  type="button"
                  onClick={() =>
                    setAllocations((prev) => [...prev, { symbol: "XRP/USD", weight: 0.15 }])
                  }
                  className="inline-flex items-center gap-1 text-[#2449F5] cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Holding
                </button>
              </div>

              {allocations.map((h, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={h.symbol}
                    onChange={(e) =>
                      setAllocations((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, symbol: e.target.value } : row
                        )
                      )
                    }
                    className="col-span-6 h-8 px-2 border border-[#E4E9F2] bg-white rounded-[3px] font-mono"
                  >
                    {[
                      "BTC/USD",
                      "ETH/USD",
                      "SOL/USD",
                      "XRP/USD",
                      "DOGE/USD",
                      "NVDA",
                      "AMD",
                      "AAPL",
                      "MSFT",
                      "SPY",
                      "QQQ",
                    ].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step={0.05}
                    min={0.01}
                    max={1}
                    value={h.weight}
                    onChange={(e) =>
                      setAllocations((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, weight: Math.max(0.01, Number(e.target.value)) }
                            : row
                        )
                      )
                    }
                    className="col-span-5 h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                  {allocations.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setAllocations((prev) => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 text-[#657187] hover:text-[#DC2626] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}

              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Capital ($)</label>
                  <input
                    type="number"
                    min={100}
                    value={initialCapital}
                    onChange={(e) => setInitialCapital(Math.max(100, Number(e.target.value)))}
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Benchmark</label>
                  <select
                    value={benchmarkSymbol}
                    onChange={(e) => setBenchmarkSymbol(e.target.value)}
                    className="w-full h-8 px-2 border border-[#E4E9F2] bg-white rounded-[3px] font-mono"
                  >
                    <option value="BTC/USD">BTC/USD</option>
                    <option value="ETH/USD">ETH/USD</option>
                    <option value="SPY">SPY</option>
                  </select>
                </div>
              </div>

              <Button
                variant="primary"
                size="md"
                disabled={busy}
                onClick={handleAnalyzePortfolio}
                className="w-full mt-2"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{busy ? "Computing Covariance..." : "Analyze Portfolio Risk"}</span>
              </Button>

              <TierErrorBanner message={error} />
            </div>
          </Panel>
        </div>

        {/* Right Analytics */}
        <div className="xl:col-span-8 space-y-5">
          {!analysis ? (
            <Panel title="Portfolio Risk Output">
              <div className="py-16 text-center text-xs text-[#657187] space-y-2">
                <Briefcase className="w-6 h-6 text-[#2449F5] mx-auto" />
                <div className="font-medium text-[#10172B]">
                  Evaluate multi-asset correlation and concentration
                </div>
                <p className="max-w-md mx-auto">
                  Computes aligned UTC daily series, HHI concentration index, correlation matrix, and hypothetical shock losses without connecting brokerage accounts.
                </p>
              </div>
            </Panel>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <MetricTile
                  label="Historical Return"
                  value={formatSignedPct(analysis.totalReturnPct)}
                  subValue={`Final: ${formatCurrency(finalPortfolioValue)}`}
                  tone={analysis.totalReturnPct >= 0 ? "positive" : "negative"}
                />
                <MetricTile
                  label="Ann Volatility / Sharpe"
                  value={`${analysis.annualizedVolatilityPct}% / ${
                    analysis.sharpeRatio !== null ? analysis.sharpeRatio.toFixed(2) : "n/a"
                  }`}
                  subValue={`Max DD: -${analysis.maxDrawdownPct}%`}
                />
                <MetricTile
                  label="Concentration (HHI)"
                  value={analysis.concentration.hhi.toFixed(3)}
                  subValue={`Effective N: ${analysis.concentration.effectiveHoldings.toFixed(2)}`}
                  tone="cobalt"
                />
                <MetricTile
                  label="Benchmark Return"
                  value={formatSignedPct(analysis.benchmarkReturnPct)}
                  subValue="Aligned historical window"
                />
              </div>

              <Panel title="Aligned Historical Portfolio vs Benchmark Equity">
                <EquityCurveChart points={mappedEquityCurve} mode="equity" height={240} />
              </Panel>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <Panel title="Asset Correlation Matrix">
                  <div className="overflow-x-auto">
                    <table className="w-full text-center text-xs font-mono border-collapse">
                      <thead>
                        <tr>
                          <th className="p-2 border border-[#E4E9F2] bg-[#F5F7FC]" />
                          {analysis.correlationMatrix.symbols.map((sym) => (
                            <th key={sym} className="p-2 border border-[#E4E9F2] bg-[#F5F7FC]">
                              {sym}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {analysis.correlationMatrix.matrix.map((row, rIdx) => (
                          <tr key={analysis.correlationMatrix.symbols[rIdx]}>
                            <td className="p-2 font-semibold border border-[#E4E9F2] bg-[#F5F7FC]">
                              {analysis.correlationMatrix.symbols[rIdx]}
                            </td>
                            {row.map((val, cIdx) => (
                              <td
                                key={cIdx}
                                className="p-2 border border-[#E4E9F2]"
                                style={{
                                  backgroundColor:
                                    rIdx === cIdx
                                      ? "rgba(36, 73, 245, 0.16)"
                                      : `rgba(36, 73, 245, ${Math.max(0, val * 0.25).toFixed(2)})`,
                                }}
                              >
                                {val.toFixed(2)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>

                <Panel title="Parametric Stress Scenarios">
                  <div className="space-y-2.5 text-xs">
                    {analysis.stressTests.map((sc) => (
                      <div
                        key={sc.name}
                        className="p-3 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px]"
                      >
                        <div className="flex items-center justify-between font-semibold">
                          <span>{sc.name}</span>
                          <span className="font-mono text-[#DC2626]">
                            {sc.estimatedPortfolioImpactPct}% (
                            {formatCurrency(sc.estimatedDollarImpact)})
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-[#657187]">{sc.description}</p>
                      </div>
                    ))}
                  </div>
                </Panel>
              </div>
            </>
          )}
        </div>
      </div>
    </AppWorkspaceShell>
  );
}
