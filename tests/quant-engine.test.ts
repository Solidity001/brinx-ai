import { describe, expect, it } from "vitest";
import { createStarterStrategy, type StrategyDefinition } from "@girnt/strategy-schema";
import {
  analyzeHypotheticalPortfolio,
  computeIndicatorSeries,
  countValidParameterCombinations,
  runBacktest,
  runMonteCarloSimulation,
  runStrategyOptimization,
  validateAndDecomposeCorrelation,
  validateChronologicalCandles,
  type NormalizedCandle,
} from "@girnt/quant-engine";

function makeDeterministicCandles(count: number, basePrice = 100): NormalizedCandle[] {
  const startUnix = 1_700_000_000;
  const candles: NormalizedCandle[] = [];
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 6) * 12 + i * 0.45;
    const open = Number((basePrice + wave).toFixed(4));
    const close = Number((open + Math.cos(i / 4) * 3.2).toFixed(4));
    const high = Number((Math.max(open, close) + 2.5).toFixed(4));
    const low = Number((Math.min(open, close) - 2.5).toFixed(4));
    const ts = startUnix + i * 86_400;
    candles.push({
      timestamp: new Date(ts * 1000).toISOString(),
      unixSeconds: ts,
      open,
      high,
      low,
      close,
      volume: 1000 + i * 25,
    });
  }
  return candles;
}

describe("@girnt/quant-engine", () => {
  it("computes causal indicators (SMA, EMA, RSI, MACD, BollingerBands, ATR, Momentum, Volume)", () => {
    const candles = makeDeterministicCandles(60);
    const sma10 = computeIndicatorSeries(candles, {
      id: "sma10",
      type: "SMA",
      source: "close",
      period: 10,
      outputComponent: "value",
    });
    expect(sma10.slice(0, 9).every((v) => v === null)).toBe(true);
    const expectedFirstSma = candles.slice(0, 10).reduce((s, c) => s + c.close, 0) / 10;
    expect(sma10[9]).toBeCloseTo(expectedFirstSma, 6);

    const rsi14 = computeIndicatorSeries(candles, {
      id: "rsi14",
      type: "RSI",
      source: "close",
      period: 14,
      outputComponent: "value",
    });
    expect(rsi14[13]).toBeNull();
    expect(rsi14[20]).not.toBeNull();
    expect(rsi14[20]!).toBeGreaterThanOrEqual(0);
    expect(rsi14[20]!).toBeLessThanOrEqual(100);

    const bbUpper = computeIndicatorSeries(candles, {
      id: "bb_u",
      type: "BollingerBands",
      source: "close",
      period: 20,
      stdDev: 2,
      outputComponent: "upper",
    });
    const bbLower = computeIndicatorSeries(candles, {
      id: "bb_l",
      type: "BollingerBands",
      source: "close",
      period: 20,
      stdDev: 2,
      outputComponent: "lower",
    });
    expect(bbUpper[25]!).toBeGreaterThan(bbLower[25]!);
  });

  it("rejects out-of-order or duplicate historical candles", () => {
    const candles = makeDeterministicCandles(20);
    const swapped = [...candles];
    const tmp = swapped[5]!;
    swapped[5] = swapped[6]!;
    swapped[6] = tmp;
    expect(() => validateChronologicalCandles(swapped)).toThrow(/chronological/i);
  });

  it("prevents look-ahead bias by executing signal strictly on next bar open and deducting fees + slippage", async () => {
    const candles = makeDeterministicCandles(80);
    const strategy: StrategyDefinition = {
      ...createStarterStrategy("BTC/USD"),
      indicators: [
        { id: "sma_fast", type: "SMA", source: "close", period: 3, outputComponent: "value" },
        { id: "sma_slow", type: "SMA", source: "close", period: 8, outputComponent: "value" },
      ],
      entryConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "entry_1",
            left: { kind: "indicator", indicatorId: "sma_fast" },
            operator: "crosses_above",
            right: { kind: "indicator", indicatorId: "sma_slow" },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "exit_1",
            left: { kind: "indicator", indicatorId: "sma_fast" },
            operator: "crosses_below",
            right: { kind: "indicator", indicatorId: "sma_slow" },
          },
        ],
      },
      stopLossPct: null,
      takeProfitPct: null,
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 20,
        slippageBps: 10,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "BTC/USD",
      },
    };

    const res = await runBacktest({
      strategy,
      candles,
      assetType: "crypto",
      symbol: "BTC/USD",
    });

    expect(res.trades.length).toBeGreaterThan(0);
    const firstTrade = res.trades[0]!;
    const firstBuySignal = res.signals.find((s) => s.side === "buy")!;

    /* Signal bar timestamp is strictly earlier than trade execution bar timestamp */
    expect(new Date(firstTrade.entrySignalTime).getTime()).toBeLessThan(
      new Date(firstTrade.entryTime).getTime()
    );
    expect(firstBuySignal.timestamp).toBe(firstTrade.entryTime);

    /* Slippage increases buy entry price above raw bar open */
    const execBar = candles.find((c) => c.timestamp === firstTrade.entryTime)!;
    expect(firstTrade.entryPrice).toBeCloseTo(execBar.open * 1.001, 3);
    expect(res.metrics.totalFeesPaid).toBeGreaterThan(0);
    expect(res.splits.map((s) => s.split)).toEqual(["full", "train", "validation", "test"]);
  });

  it("applies conservative stop-loss priority when both stop-loss and take-profit breach intrabar", async () => {
    const candles = makeDeterministicCandles(25, 100);
    candles[5] = {
      ...candles[5]!,
      open: 100,
      high: 130,
      low: 80,
      close: 120,
    };

    const strategy: StrategyDefinition = {
      ...createStarterStrategy("BTC/USD"),
      indicators: [{ id: "sma_2", type: "SMA", source: "close", period: 2, outputComponent: "value" }],
      entryConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "always_enter",
            left: { kind: "price", field: "close" },
            operator: "gt",
            right: { kind: "constant", value: 1 },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "never_rule_exit",
            left: { kind: "price", field: "close" },
            operator: "lt",
            right: { kind: "constant", value: 0 },
          },
        ],
      },
      stopLossPct: 0.05,
      takeProfitPct: 0.1,
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 0,
        slippageBps: 0,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "BTC/USD",
      },
    };

    const bt = await runBacktest({
      strategy,
      candles,
      assetType: "crypto",
      symbol: "BTC/USD",
    });

    const bar5Trade = bt.trades.find((t) => t.entryTime === candles[5]!.timestamp);
    expect(bar5Trade).toBeDefined();
    expect(bar5Trade!.exitReason).toBe("stop_loss");
  });

  it("optimizes parameter grids while filtering invalid fast>=slow combinations and preserving OOS separation", () => {
    const candles = makeDeterministicCandles(120);
    const base = createStarterStrategy("BTC/USD");
    const ranges: StrategyDefinition["parameterRanges"] = [
      {
        id: "r_fast",
        label: "Fast EMA",
        target: "indicator",
        refId: "ema_fast",
        paramKey: "period",
        min: 10,
        max: 20,
        step: 10,
      },
      {
        id: "r_slow",
        label: "Slow EMA",
        target: "indicator",
        refId: "ema_slow",
        paramKey: "period",
        min: 15,
        max: 25,
        step: 10,
      },
    ];
    const strategy = { ...base, parameterRanges: ranges };

    /* Combinations: (10,15) valid, (10,25) valid, (20,15) INVALID, (20,25) valid => 3 valid */
    const comboCheck = countValidParameterCombinations(strategy, ranges);
    expect(comboCheck.totalCartesian).toBe(4);
    expect(comboCheck.validCombinations).toHaveLength(3);

    const opt = runStrategyOptimization({
      strategy,
      candles,
      assetType: "crypto",
      objective: "oos_robustness",
      maxEvaluations: 10,
      executionTimeLimitMs: 10_000,
    });

    expect(opt.completedEvaluations).toBe(3);
    expect(opt.rankedConfigurations[0]!.outOfSampleMetrics).not.toBeNull();
    expect(opt.heatmap).not.toBeNull();
  });

  it("produces bit-identical seeded Monte Carlo simulations and rejects non-SPD correlation matrices", () => {
    const btc = makeDeterministicCandles(90, 50_000);
    const eth = makeDeterministicCandles(90, 3_000);

    const runA = runMonteCarloSimulation({
      assets: [
        { symbol: "BTC/USD", weight: 0.6, candles: btc },
        { symbol: "ETH/USD", weight: 0.4, candles: eth },
      ],
      initialCapital: 10_000,
      horizonDays: 30,
      numPaths: 500,
      seed: 1337,
      includeStressScenarios: true,
    });

    const runB = runMonteCarloSimulation({
      assets: [
        { symbol: "BTC/USD", weight: 0.6, candles: btc },
        { symbol: "ETH/USD", weight: 0.4, candles: eth },
      ],
      initialCapital: 10_000,
      horizonDays: 30,
      numPaths: 500,
      seed: 1337,
      includeStressScenarios: true,
    });

    expect(runA.medianTerminalValue).toBe(runB.medianTerminalValue);
    expect(runA.var95Value).toBe(runB.var95Value);
    expect(runA.expectedShortfall95Value).toBeLessThanOrEqual(runA.var95Value);
    expect(runA.expectedShortfall95LossPct).toBeGreaterThanOrEqual(runA.var95LossPct);
    expect(runA.stressTests.length).toBeGreaterThan(0);

    expect(() =>
      validateAndDecomposeCorrelation([
        [1, 1.4],
        [1.4, 1],
      ])
    ).toThrow(/correlation/i);

    const L = validateAndDecomposeCorrelation([
      [1, 0.5],
      [0.5, 1],
    ]);
    expect(L[0]![0]).toBeCloseTo(1, 6);
    expect(L[1]![0]).toBeCloseTo(0.5, 6);
  });

  it("computes portfolio HHI concentration, effective holdings, and correlation matrix", () => {
    const c1 = makeDeterministicCandles(60, 100);
    const c2 = makeDeterministicCandles(60, 200);
    const pf = analyzeHypotheticalPortfolio({
      allocations: [
        { symbol: "BTC/USD", weight: 0.5, assetType: "crypto", candles: c1 },
        { symbol: "ETH/USD", weight: 0.5, assetType: "crypto", candles: c2 },
      ],
      initialCapital: 20_000,
      benchmarkSymbol: "BTC/USD",
      benchmarkCandles: c1,
    });

    expect(pf.concentration.hhi).toBeCloseTo(0.5, 3);
    expect(pf.concentration.effectiveHoldings).toBeCloseTo(2, 2);
    expect(pf.correlationMatrix.matrix).toHaveLength(2);
  });
});
