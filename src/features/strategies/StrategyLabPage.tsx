import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Download,
  Play,
  Plus,
  Receipt,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  computeStrategyDefinitionHash,
  formatRuleSummary,
  type ComparisonOperator,
  type IndicatorType,
  type StrategyDefinition,
  type Timeframe,
} from "@girnt/strategy-schema";
import {
  type BacktestResult,
  type NormalizedCandle,
} from "@girnt/quant-engine";
import { AppWorkspaceShell } from "@/components/layout/AppWorkspaceShell";
import { TierErrorBanner } from "@/components/token/TierErrorBanner";
import { FinancialChart } from "@/components/charts/FinancialChart";
import { EquityCurveChart } from "@/components/charts/EquityCurveChart";
import { Button, MetricTile, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch } from "@/lib/api";
import { formatCurrency, formatSignedPct, formatUsdgMinor } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/store";

const SUPPORTED_ASSETS = [
  "BTC/USD",
  "ETH/USD",
  "SOL/USD",
  "XRP/USD",
  "DOGE/USD",
  "NVDA",
  "HOOD",
  "TSLA",
  "AMD",
  "COIN",
  "AAPL",
  "MSFT",
  "META",
  "SPY",
  "QQQ",
];

export function StrategyLabPage({
  defaultFocusBacktest = false,
}: {
  defaultFocusBacktest?: boolean;
}) {
  void defaultFocusBacktest;
  const [searchParams] = useSearchParams();
  const {
    sessionToken,
    activeStrategy,
    activeStrategyId,
    setActiveStrategy,
  } = useWorkspaceStore();

  const [prompt, setPrompt] = useState(
    searchParams.get("prompt") ||
      "Create a momentum strategy for BTC/USD using fast and slow EMAs with an RSI confirmation filter."
  );
  const [barLimit, setBarLimit] = useState(250);
  const [strategyHash, setStrategyHash] = useState<string>("");
  const [backtestResult, setBacktestResult] = useState<BacktestResult | null>(() => {
    try {
      const saved = typeof window !== "undefined" ? window.localStorage.getItem("girnt_last_bt_v1") : null;
      return saved ? (JSON.parse(saved) as BacktestResult) : null;
    } catch {
      return null;
    }
  });
  const [aiRationale, setAiRationale] = useState<string | null>(() => {
    try {
      return typeof window !== "undefined" ? window.localStorage.getItem("girnt_last_rationale_v1") : null;
    } catch {
      return null;
    }
  });
  const [curveTab, setCurveTab] = useState<"equity" | "drawdown">("equity");
  const [quoteInfo, setQuoteInfo] = useState<{
    id: string;
    tier: string;
    priceMinorUnits: number;
    expiresAt: string;
  } | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const primarySymbol = activeStrategy.assets[0] || "BTC/USD";

  /* Keep reproducible SHA-256 definition hash synchronized */
  useEffect(() => {
    computeStrategyDefinitionHash(activeStrategy)
      .then(setStrategyHash)
      .catch(() => setStrategyHash("invalid_schema"));
  }, [activeStrategy]);

  /* Hydrate instant causal backtest preview when forked from Strategy Marketplace */
  const templateSlug = searchParams.get("template");
  useEffect(() => {
    if (!templateSlug) return;
    let cancelled = false;
    setStatusMessage(`Loaded Marketplace template (${activeStrategy.name}). Running causal verification...`);
    apiFetch<{ backtest: BacktestResult }>(
      `/api/v1/marketplace/strategies/${encodeURIComponent(templateSlug)}/backtest`,
      {
        method: "POST",
        body: JSON.stringify({
          symbol: primarySymbol,
          timeframe: activeStrategy.timeframe,
          limit: barLimit,
        }),
      }
    )
      .then((res) => {
        if (cancelled) return;
        setBacktestResult(res.backtest);
        setStatusMessage(
          `Forked Marketplace template (${activeStrategy.name}) on ${primarySymbol}. Edit rules or run Optimizer anytime.`
        );
      })
      .catch(() => {
        if (!cancelled) {
          setStatusMessage(`Loaded Marketplace template (${activeStrategy.name}).`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [templateSlug]);

  const candlesQuery = useQuery({
    queryKey: ["lab-candles", primarySymbol, activeStrategy.timeframe, barLimit],
    queryFn: () =>
      apiFetch<{ candles: NormalizedCandle[] }>(
        `/api/v1/markets/${encodeURIComponent(primarySymbol)}/candles?timeframe=${
          activeStrategy.timeframe
        }&limit=${barLimit}`
      ),
    retry: false,
  });

  /* Persist latest backtest & rationale across reloads so free run results are retained */
  useEffect(() => {
    try {
      if (backtestResult && typeof window !== "undefined") {
        window.localStorage.setItem("girnt_last_bt_v1", JSON.stringify(backtestResult));
      }
    } catch {
      /* ignore */
    }
  }, [backtestResult]);

  useEffect(() => {
    try {
      if (aiRationale && typeof window !== "undefined") {
        window.localStorage.setItem("girnt_last_rationale_v1", aiRationale);
      }
    } catch {
      /* ignore */
    }
  }, [aiRationale]);

  function patchStrategy(updater: (draft: StrategyDefinition) => void) {
    const clone = structuredClone(activeStrategy);
    updater(clone);
    setActiveStrategy(clone, activeStrategyId);
  }

  async function handleGenerateWithAi() {
    setBusyAction("generate");
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await apiFetch<{
        strategy: StrategyDefinition;
        definitionHash: string;
        rationale: string;
      }>("/api/v1/strategies/generate", {
        method: "POST",
        body: JSON.stringify({
          prompt,
          preferredAssets: [primarySymbol],
          timeframe: activeStrategy.timeframe,
          initialCapital: activeStrategy.riskAssumptions.initialCapital,
        }),
      });
      setActiveStrategy(res.strategy, null);
      setStrategyHash(res.definitionHash);
      setAiRationale(res.rationale);
      setStatusMessage("Validated StrategyDefinition synthesized by BRINX Intelligence.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Strategy generation failed. You can configure rules directly below."
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRequestQuote() {
    setBusyAction("quote");
    setErrorMessage(null);
    try {
      const res = await apiFetch<{
        quote: { id: string; tier: string; priceMinorUnits: number; expiresAt: string };
      }>("/api/v1/compute/quote", {
        method: "POST",
        body: JSON.stringify({
          operation: "backtest",
          input: {
            strategy: activeStrategy,
            symbol: primarySymbol,
            limit: barLimit,
          },
        }),
      });
      setQuoteInfo(res.quote);
      setStatusMessage(
        `Quote ${res.quote.id.slice(0, 8)} created (${formatUsdgMinor(
          res.quote.priceMinorUnits
        )}).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to request compute quote.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunBacktest() {
    setBusyAction("backtest");
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const loadedCandles = candlesQuery.data?.candles;
      const res = await apiFetch<{
        job: { id: string };
        result: { backtest: BacktestResult; explanation?: { summary?: string } | null };
        freeTrialConsumed?: boolean;
      }>("/api/v1/backtests", {
        method: "POST",
        body: JSON.stringify({
          strategy: activeStrategy,
          symbol: primarySymbol,
          limit: barLimit,
          candles: loadedCandles && loadedCandles.length >= 20 ? loadedCandles : undefined,
          includeExplanation: Boolean(sessionToken),
          quoteId: quoteInfo?.id,
        }),
      });
      setBacktestResult(res.result.backtest);
      if (res.result.explanation?.summary) {
        setAiRationale(res.result.explanation.summary);
      }
      setStatusMessage(
        res.freeTrialConsumed
          ? `Free guest run completed (Job ${res.job.id.slice(0, 8)}). Connect your wallet for unlimited runs.`
          : `Recorded Compute Job ${res.job.id.slice(0, 8)} completed.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Backtest failed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveStrategy() {
    setBusyAction("save");
    setErrorMessage(null);
    try {
      const res = await apiFetch<{
        strategy: { id: string; currentVersion: number };
      }>("/api/v1/strategies", {
        method: "POST",
        body: JSON.stringify({
          strategyId: activeStrategyId ?? undefined,
          definition: activeStrategy,
          visibility: "private",
        }),
      });
      setActiveStrategy(activeStrategy, res.strategy.id);
      setStatusMessage(
        `Saved strategy version v${res.strategy.currentVersion} (hash ${strategyHash.slice(
          0,
          10
        )}...).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Sign in with your wallet to save.");
    } finally {
      setBusyAction(null);
    }
  }

  function handleDownloadReport() {
    if (!backtestResult) return;
    const blob = new Blob(
      [
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            strategy: activeStrategy,
            strategyHash,
            backtest: backtestResult,
          },
          null,
          2
        ),
      ],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `girnt-backtest-${primarySymbol.replace("/", "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppWorkspaceShell
      title={defaultFocusBacktest ? "Deterministic Backtesting" : "Strategy Lab"}
      subtitle="Design, inspect, hash, and test structured quantitative strategies against chronological market data"
    >
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* ================================================================
            LEFT PANEL: STRATEGY SPECIFICATION & EXECUTION CONTROLS
        ================================================================ */}
        <div className="xl:col-span-5 space-y-5">
          <Panel
            title="1. Hypothesis & BRINX Intelligence"
            subtitle="Convert natural language into a validated StrategyDefinition"
          >
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe entry conditions, indicators, stop loss, and target asset..."
              className="w-full p-2.5 text-xs bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] text-[#10172B]"
            />
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-[#657187]">
                Uses server-side OpenAI Structured Outputs
              </span>
              <Button
                variant="primary"
                size="sm"
                disabled={busyAction !== null}
                onClick={handleGenerateWithAi}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {busyAction === "generate" ? "Synthesizing..." : "Generate Strategy"}
                </span>
              </Button>
            </div>
          </Panel>

          <Panel title="2. Market, Capital & Risk Controls">
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-mono text-[#657187] mb-1">Strategy Name</label>
                <input
                  type="text"
                  value={activeStrategy.name}
                  onChange={(e) =>
                    patchStrategy((d) => {
                      d.name = e.target.value;
                    })
                  }
                  className="w-full h-8 px-2.5 border border-[#E4E9F2] rounded-[3px]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Asset</label>
                  <select
                    value={primarySymbol}
                    onChange={(e) =>
                      patchStrategy((d) => {
                        d.assets = [e.target.value];
                        d.riskAssumptions.benchmarkSymbol = e.target.value.includes("/")
                          ? "BTC/USD"
                          : "SPY";
                      })
                    }
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono bg-white"
                  >
                    {SUPPORTED_ASSETS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-mono text-[#657187] mb-1">Timeframe</label>
                  <select
                    value={activeStrategy.timeframe}
                    onChange={(e) =>
                      patchStrategy((d) => {
                        d.timeframe = e.target.value as Timeframe;
                      })
                    }
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono bg-white"
                  >
                    {(["15m", "1h", "4h", "1d"] as Timeframe[]).map((tf) => (
                      <option key={tf} value={tf}>
                        {tf}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-mono text-[#657187] mb-1">History Bars</label>
                  <input
                    type="number"
                    min={45}
                    max={2000}
                    value={barLimit}
                    onChange={(e) => setBarLimit(Number(e.target.value))}
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Initial Capital ($)</label>
                  <input
                    type="number"
                    min={100}
                    value={activeStrategy.riskAssumptions.initialCapital}
                    onChange={(e) =>
                      patchStrategy((d) => {
                        d.riskAssumptions.initialCapital = Math.max(100, Number(e.target.value));
                      })
                    }
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>

                <div>
                  <label className="block font-mono text-[#657187] mb-1">Stop Loss (%)</label>
                  <input
                    type="number"
                    step={0.5}
                    min={0.5}
                    max={50}
                    value={
                      activeStrategy.stopLossPct !== null
                        ? Number((activeStrategy.stopLossPct * 100).toFixed(2))
                        : 5
                    }
                    onChange={(e) =>
                      patchStrategy((d) => {
                        d.stopLossPct = Math.max(0.002, Number(e.target.value) / 100);
                      })
                    }
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>

                <div>
                  <label className="block font-mono text-[#657187] mb-1">Take Profit (%)</label>
                  <input
                    type="number"
                    step={0.5}
                    min={1}
                    max={200}
                    value={
                      activeStrategy.takeProfitPct !== null
                        ? Number((activeStrategy.takeProfitPct * 100).toFixed(2))
                        : 15
                    }
                    onChange={(e) =>
                      patchStrategy((d) => {
                        d.takeProfitPct = Math.max(0.005, Number(e.target.value) / 100);
                      })
                    }
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Max Exposure (%)</label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={Math.round(activeStrategy.maxExposurePct * 100)}
                    onChange={(e) =>
                      patchStrategy((d) => {
                        d.maxExposurePct = Math.min(1, Math.max(0.1, Number(e.target.value) / 100));
                      })
                    }
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Fee (bps)</label>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    value={activeStrategy.riskAssumptions.feeBps}
                    onChange={(e) =>
                      patchStrategy((d) => {
                        d.riskAssumptions.feeBps = Math.max(0, Number(e.target.value));
                      })
                    }
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[#657187] mb-1">Slippage (bps)</label>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    value={activeStrategy.riskAssumptions.slippageBps}
                    onChange={(e) =>
                      patchStrategy((d) => {
                        d.riskAssumptions.slippageBps = Math.max(0, Number(e.target.value));
                      })
                    }
                    className="w-full h-8 px-2 border border-[#E4E9F2] rounded-[3px] font-mono"
                  />
                </div>
              </div>
            </div>
          </Panel>

          <Panel
            title="3. Allowlisted Indicators & Rules"
            rightSlot={
              <button
                type="button"
                onClick={() =>
                  patchStrategy((d) => {
                    const idx = d.indicators.length + 1;
                    d.indicators.push({
                      id: `sma_${idx}`,
                      type: "SMA",
                      source: "close",
                      period: 20,
                      outputComponent: "value",
                    });
                  })
                }
                className="inline-flex items-center gap-1 text-xs font-mono text-[#2449F5] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Indicator
              </button>
            }
          >
            <div className="space-y-2.5 text-xs">
              {activeStrategy.indicators.map((ind, idx) => (
                <div
                  key={ind.id}
                  className="grid grid-cols-12 gap-2 items-center p-2 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px]"
                >
                  <span className="col-span-4 font-mono font-medium truncate">{ind.id}</span>
                  <select
                    value={ind.type}
                    onChange={(e) =>
                      patchStrategy((d) => {
                        d.indicators[idx]!.type = e.target.value as IndicatorType;
                      })
                    }
                    className="col-span-4 h-7 px-1.5 border border-[#E4E9F2] bg-white rounded-[2px] font-mono"
                  >
                    {[
                      "SMA",
                      "EMA",
                      "RSI",
                      "MACD",
                      "BollingerBands",
                      "Momentum",
                      "ATR",
                      "Volume",
                    ].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={400}
                    value={ind.period}
                    onChange={(e) =>
                      patchStrategy((d) => {
                        d.indicators[idx]!.period = Math.max(1, Number(e.target.value));
                      })
                    }
                    className="col-span-3 h-7 px-2 border border-[#E4E9F2] bg-white rounded-[2px] font-mono"
                  />
                  {activeStrategy.indicators.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        patchStrategy((d) => {
                          d.indicators.splice(idx, 1);
                        })
                      }
                      className="col-span-1 text-[#657187] hover:text-[#DC2626] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}

              <div className="pt-2 border-t border-[#E4E9F2] space-y-2">
                <div className="flex items-center justify-between font-mono text-[11px] text-[#657187]">
                  <span>ENTRY CONDITIONS ({activeStrategy.entryConditions.logicalOperator})</span>
                  <select
                    value={activeStrategy.entryConditions.logicalOperator}
                    onChange={(e) =>
                      patchStrategy((d) => {
                        d.entryConditions.logicalOperator = e.target.value as "AND" | "OR";
                      })
                    }
                    className="border border-[#E4E9F2] bg-white px-1.5 py-0.5 rounded-[2px]"
                  >
                    <option value="AND">AND</option>
                    <option value="OR">OR</option>
                  </select>
                </div>
                {activeStrategy.entryConditions.rules.map((r, rIdx) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 p-2 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] font-mono text-[11px]"
                  >
                    <span className="truncate">{formatRuleSummary(r)}</span>
                    <select
                      value={r.operator}
                      onChange={(e) =>
                        patchStrategy((d) => {
                          d.entryConditions.rules[rIdx]!.operator =
                            e.target.value as ComparisonOperator;
                        })
                      }
                      className="border border-[#E4E9F2] bg-white px-1 py-0.5 rounded-[2px]"
                    >
                      <option value="gt">&gt;</option>
                      <option value="lt">&lt;</option>
                      <option value="crosses_above">crosses above</option>
                      <option value="crosses_below">crosses below</option>
                      <option value="eq">=</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-[#E4E9F2] flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="md"
                disabled={busyAction !== null}
                onClick={handleRunBacktest}
                className="flex-1"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {busyAction === "backtest" ? "Computing..." : "Run Backtest"}
                </span>
              </Button>
              {sessionToken && (
                <Button
                  variant="secondary"
                  size="md"
                  disabled={busyAction !== null}
                  onClick={handleRequestQuote}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>Quote</span>
                </Button>
              )}
              <Button
                variant="secondary"
                size="md"
                disabled={busyAction !== null}
                onClick={handleSaveStrategy}
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </Button>
            </div>

            {statusMessage && (
              <div className="mt-3 p-2.5 bg-[#16A34A]/10 border border-[#16A34A]/30 rounded-[3px] text-xs text-[#10172B]">
                {statusMessage}
              </div>
            )}
            <TierErrorBanner message={errorMessage} className="mt-3" />
          </Panel>
        </div>

        {/* ================================================================
            RIGHT PANEL: MARKET CHART, STRATEGY HASH & BACKTEST RESULTS
        ================================================================ */}
        <div className="xl:col-span-7 space-y-5">
          <Panel
            title={`${primarySymbol} Market & Signal Chart`}
            subtitle={`Definition SHA-256: ${strategyHash.slice(0, 20)}...`}
            rightSlot={<StatusBadge label="NEXT-OPEN EXECUTION" tone="cobalt" />}
          >
            {candlesQuery.isLoading ? (
              <div className="h-[340px] flex items-center justify-center text-xs font-mono text-[#657187]">
                Loading historical candles...
              </div>
            ) : (candlesQuery.data?.candles.length ?? 0) > 0 ? (
              <FinancialChart
                candles={candlesQuery.data!.candles}
                signals={backtestResult?.signals ?? []}
                height={340}
              />
            ) : (
              <div className="p-6 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] text-xs text-[#657187]">
                Historical candles for {primarySymbol} require ALPACA_API_KEY and ALPACA_SECRET_KEY. Switch Asset to BTC/USD, ETH/USD, or SOL/USD to run immediate live historical backtests without extra credentials.
              </div>
            )}
          </Panel>

          {aiRationale && (
            <Panel title="BRINX Intelligence Rationale">
              <p className="text-xs text-[#10172B] leading-relaxed">{aiRationale}</p>
            </Panel>
          )}

          {backtestResult ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <MetricTile
                  label="Total Return"
                  value={formatSignedPct(backtestResult.metrics.totalReturnPct)}
                  subValue={`Final: ${formatCurrency(backtestResult.metrics.finalEquity)}`}
                  tone={backtestResult.metrics.totalReturnPct >= 0 ? "positive" : "negative"}
                />
                <MetricTile
                  label="Max Drawdown"
                  value={`-${backtestResult.metrics.maxDrawdownPct.toFixed(2)}%`}
                  subValue={`Benchmark: ${formatSignedPct(
                    backtestResult.metrics.benchmarkReturnPct
                  )}`}
                  tone="negative"
                />
                <MetricTile
                  label="Sharpe / Sortino"
                  value={`${
                    backtestResult.metrics.sharpeRatio !== null
                      ? backtestResult.metrics.sharpeRatio.toFixed(2)
                      : "n/a"
                  } / ${
                    backtestResult.metrics.sortinoRatio !== null
                      ? backtestResult.metrics.sortinoRatio.toFixed(2)
                      : "n/a"
                  }`}
                  subValue={`Ann: ${formatSignedPct(
                    backtestResult.metrics.annualizedReturnPct
                  )}`}
                />
                <MetricTile
                  label="Trades & Win Rate"
                  value={`${backtestResult.metrics.tradeCount} (${
                    backtestResult.metrics.winRatePct !== null
                      ? `${backtestResult.metrics.winRatePct}%`
                      : "n/a"
                  })`}
                  subValue={`PF: ${
                    backtestResult.metrics.profitFactor !== null
                      ? backtestResult.metrics.profitFactor.toFixed(2)
                      : "n/a"
                  } · Fees: $${backtestResult.metrics.totalFeesPaid}`}
                />
              </div>

              <Panel
                title="Strategy Performance Curve"
                rightSlot={
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCurveTab("equity")}
                      className={`px-2.5 py-1 text-xs font-mono rounded-[2px] border cursor-pointer ${
                        curveTab === "equity"
                          ? "bg-[#2449F5] text-white border-[#2449F5]"
                          : "bg-white text-[#657187] border-[#E4E9F2]"
                      }`}
                    >
                      Equity vs Benchmark
                    </button>
                    <button
                      type="button"
                      onClick={() => setCurveTab("drawdown")}
                      className={`px-2.5 py-1 text-xs font-mono rounded-[2px] border cursor-pointer ${
                        curveTab === "drawdown"
                          ? "bg-[#DC2626] text-white border-[#DC2626]"
                          : "bg-white text-[#657187] border-[#E4E9F2]"
                      }`}
                    >
                      Drawdown
                    </button>
                    <Button variant="secondary" size="sm" onClick={handleDownloadReport}>
                      <Download className="w-3.5 h-3.5" />
                      <span>Report JSON</span>
                    </Button>
                  </div>
                }
              >
                <EquityCurveChart
                  points={backtestResult.equityCurve}
                  mode={curveTab}
                  height={250}
                />
              </Panel>

              {/* Chronological Dataset Splits (Train / Validation / Held-Out Test) */}
              <Panel
                title="Chronological Regime Splits"
                subtitle="Out-of-sample verification across sequential historical windows"
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono">
                    <thead>
                      <tr className="border-b border-[#E4E9F2] text-[#657187]">
                        <th className="py-2">SPLIT</th>
                        <th className="py-2">BARS</th>
                        <th className="py-2 text-right">RETURN</th>
                        <th className="py-2 text-right">MAX DD</th>
                        <th className="py-2 text-right">SHARPE</th>
                        <th className="py-2 text-right">TRADES</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF1F7]/60">
                      {backtestResult.splits.map((sp) => (
                        <tr key={sp.split}>
                          <td className="py-2 capitalize">{sp.split}</td>
                          <td className="py-2 text-[#657187]">{sp.barCount}</td>
                          <td
                            className={`py-2 text-right ${
                              sp.metrics.totalReturnPct >= 0
                                ? "text-[#16A34A]"
                                : "text-[#DC2626]"
                            }`}
                          >
                            {formatSignedPct(sp.metrics.totalReturnPct)}
                          </td>
                          <td className="py-2 text-right text-[#DC2626]">
                            -{sp.metrics.maxDrawdownPct.toFixed(2)}%
                          </td>
                          <td className="py-2 text-right">
                            {sp.metrics.sharpeRatio !== null
                              ? sp.metrics.sharpeRatio.toFixed(2)
                              : "n/a"}
                          </td>
                          <td className="py-2 text-right">{sp.metrics.tradeCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>

              {/* Trade History & Methodology Warnings */}
              <Panel title={`Executed Trade Ledger (${backtestResult.trades.length})`}>
                {backtestResult.trades.length === 0 ? (
                  <div className="py-4 text-xs text-[#657187]">
                    Zero trades triggered during this window under current condition thresholds.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-64">
                    <table className="w-full text-left text-xs font-mono">
                      <thead>
                        <tr className="border-b border-[#E4E9F2] text-[#657187]">
                          <th className="py-2">#</th>
                          <th className="py-2">ENTRY</th>
                          <th className="py-2">EXIT</th>
                          <th className="py-2">REASON</th>
                          <th className="py-2 text-right">NET PNL</th>
                          <th className="py-2 text-right">NET %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF1F7]/60">
                        {backtestResult.trades.slice(0, 30).map((t) => (
                          <tr key={t.id}>
                            <td className="py-2">{t.id}</td>
                            <td className="py-2">
                              {t.entryTime.slice(0, 10)} @ ${t.entryPrice.toFixed(2)}
                            </td>
                            <td className="py-2">
                              {t.exitTime.slice(0, 10)} @ ${t.exitPrice.toFixed(2)}
                            </td>
                            <td className="py-2 text-[#657187]">{t.exitReason}</td>
                            <td
                              className={`py-2 text-right ${
                                t.netPnl >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"
                              }`}
                            >
                              {formatCurrency(t.netPnl)}
                            </td>
                            <td
                              className={`py-2 text-right ${
                                t.netReturnPct >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"
                              }`}
                            >
                              {formatSignedPct(t.netReturnPct)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="mt-4 pt-3 border-t border-[#E4E9F2] space-y-1 text-[11px] text-[#657187]">
                  {backtestResult.warnings.map((w) => (
                    <div key={w}>· {w}</div>
                  ))}
                </div>
              </Panel>
            </>
          ) : (
            <Panel title="Quantitative Execution Output">
              <div className="py-10 text-center text-xs text-[#657187] space-y-2">
                <p>
                  Click <strong>Run Backtest</strong> on the left panel to execute the deterministic TypeScript engine over chronological market bars.
                </p>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </AppWorkspaceShell>
  );
}
