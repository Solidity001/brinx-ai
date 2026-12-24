import {
  computeHashHex,
  computeStrategyDefinitionHash,
  type ConditionGroup,
  type ConditionRule,
  type Operand,
  type StrategyDefinition,
  type Timeframe,
} from "@girnt/strategy-schema";
import { calculateATR, computeIndicatorSeries } from "./indicators";
import {
  QUANT_ENGINE_VERSION,
  type BacktestResult,
  type DatasetSplitRatios,
  type EquityPoint,
  type NormalizedCandle,
  type PerformanceMetrics,
  type SignalMarker,
  type SplitBacktestSummary,
  type TradeRecord,
} from "./types";

export function validateChronologicalCandles(candles: NormalizedCandle[]): void {
  if (candles.length < 5) {
    throw new Error("At least 5 historical candles are required to execute a backtest.");
  }
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1]!;
    const curr = candles[i]!;
    if (curr.unixSeconds <= prev.unixSeconds) {
      throw new Error(
        `Historical candles must be strictly chronological. Violation at index ${i} (${curr.timestamp} <= ${prev.timestamp}).`
      );
    }
    if (
      !Number.isFinite(curr.open) ||
      !Number.isFinite(curr.high) ||
      !Number.isFinite(curr.low) ||
      !Number.isFinite(curr.close) ||
      curr.open <= 0 ||
      curr.close <= 0
    ) {
      throw new Error(`Invalid candle OHLC price values at index ${i} (${curr.timestamp}).`);
    }
  }
}

export function getBarsPerYear(
  timeframe: Timeframe,
  assetType: "crypto" | "equity" | "etf" | "stock_token"
): number {
  const tradingDays = assetType === "crypto" ? 365 : 252;
  const hoursPerDay = assetType === "crypto" ? 24 : 6.5;

  switch (timeframe) {
    case "1d":
      return tradingDays;
    case "4h":
      return tradingDays * (hoursPerDay / 4);
    case "1h":
      return tradingDays * hoursPerDay;
    case "15m":
      return tradingDays * hoursPerDay * 4;
    case "5m":
      return tradingDays * hoursPerDay * 12;
    case "1m":
      return tradingDays * hoursPerDay * 60;
  }
}

function resolveOperand(
  operand: Operand,
  barIndex: number,
  candles: NormalizedCandle[],
  indicators: Map<string, Array<number | null>>
): number | null {
  if (operand.kind === "constant") return operand.value;
  if (operand.kind === "price") {
    const bar = candles[barIndex];
    return bar ? bar[operand.field] : null;
  }
  const series = indicators.get(operand.indicatorId);
  if (!series) return null;
  return series[barIndex] ?? null;
}

function evaluateRule(
  rule: ConditionRule,
  barIndex: number,
  candles: NormalizedCandle[],
  indicators: Map<string, Array<number | null>>
): boolean {
  const leftNow = resolveOperand(rule.left, barIndex, candles, indicators);
  const rightNow = resolveOperand(rule.right, barIndex, candles, indicators);
  if (leftNow === null || rightNow === null) return false;

  switch (rule.operator) {
    case "gt":
      return leftNow > rightNow;
    case "lt":
      return leftNow < rightNow;
    case "eq":
      return Math.abs(leftNow - rightNow) <= 1e-6;
    case "crosses_above": {
      if (barIndex < 1) return false;
      const leftPrev = resolveOperand(rule.left, barIndex - 1, candles, indicators);
      const rightPrev = resolveOperand(rule.right, barIndex - 1, candles, indicators);
      if (leftPrev === null || rightPrev === null) return false;
      return leftPrev <= rightPrev && leftNow > rightNow;
    }
    case "crosses_below": {
      if (barIndex < 1) return false;
      const leftPrev = resolveOperand(rule.left, barIndex - 1, candles, indicators);
      const rightPrev = resolveOperand(rule.right, barIndex - 1, candles, indicators);
      if (leftPrev === null || rightPrev === null) return false;
      return leftPrev >= rightPrev && leftNow < rightNow;
    }
    case "pct_change": {
      const lookback = rule.lookbackBars ?? 1;
      if (barIndex < lookback) return false;
      const leftPrev = resolveOperand(rule.left, barIndex - lookback, candles, indicators);
      if (leftPrev === null || leftPrev === 0) return false;
      const pct = ((leftNow - leftPrev) / leftPrev) * 100;
      return pct > rightNow;
    }
  }
}

function evaluateGroup(
  group: ConditionGroup,
  barIndex: number,
  candles: NormalizedCandle[],
  indicators: Map<string, Array<number | null>>
): boolean {
  if (group.rules.length === 0) return false;
  if (group.logicalOperator === "AND") {
    return group.rules.every((r) => evaluateRule(r, barIndex, candles, indicators));
  }
  return group.rules.some((r) => evaluateRule(r, barIndex, candles, indicators));
}

export interface CoreExecutionOutput {
  metrics: PerformanceMetrics;
  equityCurve: EquityPoint[];
  trades: TradeRecord[];
  signals: SignalMarker[];
  indicatorOverlays: Record<string, Array<{ unixSeconds: number; value: number | null }>>;
}

export function executeBacktestSlice(params: {
  strategy: StrategyDefinition;
  candles: NormalizedCandle[];
  benchmarkCandles?: NormalizedCandle[];
  assetType: "crypto" | "equity" | "etf" | "stock_token";
  symbol: string;
}): CoreExecutionOutput {
  const { strategy, candles, benchmarkCandles, assetType, symbol } = params;
  validateChronologicalCandles(candles);

  const indicators = new Map<string, Array<number | null>>();
  const indicatorOverlays: Record<string, Array<{ unixSeconds: number; value: number | null }>> = {};

  for (const ind of strategy.indicators) {
    const values = computeIndicatorSeries(candles, ind);
    indicators.set(ind.id, values);
    indicatorOverlays[ind.id] = candles.map((c, idx) => ({
      unixSeconds: c.unixSeconds,
      value: values[idx] ?? null,
    }));
  }

  const atrSeries =
    strategy.positionSizing.mode === "volatility_target" ? calculateATR(candles, 14) : null;

  const initialCapital = strategy.riskAssumptions.initialCapital;
  const feeRate = strategy.riskAssumptions.feeBps / 10_000;
  const slippageRate = strategy.riskAssumptions.slippageBps / 10_000;
  const barsPerYear = getBarsPerYear(strategy.timeframe, assetType);

  let cash = initialCapital;
  let positionQty = 0;
  let entryFillPrice = 0;
  let entryFee = 0;
  let entryBarIndex = -1;
  let entrySignalTime = "";
  let entryFillTime = "";
  let totalFeesPaid = 0;
  let barsWithPosition = 0;

  let pendingEntrySignalTime: string | null = null;
  let pendingExitSignalTime: string | null = null;

  const trades: TradeRecord[] = [];
  const signals: SignalMarker[] = [];
  const equityCurve: EquityPoint[] = [];

  const benchMap = new Map<number, number>();
  let firstBenchPrice: number | null = null;
  if (benchmarkCandles && benchmarkCandles.length > 0) {
    for (const b of benchmarkCandles) {
      benchMap.set(b.unixSeconds, b.close);
    }
  }

  let lastKnownBenchPrice: number | null = null;
  let peakEquity = initialCapital;
  let maxDrawdownPct = 0;

  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i]!;

    /* 1. Execute queued signals from bar (i - 1) close at bar i OPEN (no look-ahead bias) */
    if (pendingExitSignalTime !== null && positionQty > 0) {
      const exitExecPrice = bar.open * (1 - slippageRate);
      const grossProceeds = positionQty * exitExecPrice;
      const exitFee = grossProceeds * feeRate;
      const netProceeds = grossProceeds - exitFee;
      const costBasis = positionQty * entryFillPrice + entryFee;
      const netPnl = netProceeds - costBasis;

      cash += netProceeds;
      totalFeesPaid += exitFee;

      trades.push({
        id: trades.length + 1,
        symbol,
        entrySignalTime,
        entryTime: entryFillTime,
        entryPrice: round6(entryFillPrice),
        exitSignalTime: pendingExitSignalTime,
        exitTime: bar.timestamp,
        exitPrice: round6(exitExecPrice),
        quantity: round6(positionQty),
        grossReturnPct: round4(((exitExecPrice - entryFillPrice) / entryFillPrice) * 100),
        netReturnPct: round4((netPnl / costBasis) * 100),
        netPnl: round2(netPnl),
        feesPaid: round2(entryFee + exitFee),
        barsHeld: Math.max(1, i - entryBarIndex),
        durationHours: round2((bar.unixSeconds - candles[entryBarIndex]!.unixSeconds) / 3600),
        exitReason: "signal",
      });

      signals.push({
        timestamp: bar.timestamp,
        unixSeconds: bar.unixSeconds,
        side: "sell",
        price: round6(exitExecPrice),
        reason: "Exit rule triggered",
      });

      positionQty = 0;
      pendingExitSignalTime = null;
    } else if (pendingEntrySignalTime !== null && positionQty === 0) {
      const entryExecPrice = bar.open * (1 + slippageRate);
      let targetFraction =
        strategy.positionSizing.mode === "full_allocation"
          ? 1.0
          : strategy.positionSizing.fraction;

      if (
        strategy.positionSizing.mode === "volatility_target" &&
        atrSeries &&
        i > 0 &&
        atrSeries[i - 1] !== null
      ) {
        const prevAtr = atrSeries[i - 1]!;
        const estBarVol = prevAtr / candles[i - 1]!.close;
        const estAnnualVol = estBarVol * Math.sqrt(barsPerYear);
        const targetVol = strategy.positionSizing.targetAnnualVolPct ?? 0.2;
        if (estAnnualVol > 0) {
          targetFraction = Math.min(strategy.maxExposurePct, targetVol / estAnnualVol);
        }
      }

      const cappedFraction = Math.min(strategy.maxExposurePct, Math.max(0.01, targetFraction));
      const budget = cash * cappedFraction;
      const qty = budget / (entryExecPrice * (1 + feeRate));

      if (qty > 0 && Number.isFinite(qty)) {
        const grossCost = qty * entryExecPrice;
        const fee = grossCost * feeRate;
        if (grossCost + fee <= cash + 1e-6) {
          cash = Math.max(0, cash - grossCost - fee);
          positionQty = qty;
          entryFillPrice = entryExecPrice;
          entryFee = fee;
          entryBarIndex = i;
          entrySignalTime = pendingEntrySignalTime;
          entryFillTime = bar.timestamp;
          totalFeesPaid += fee;

          signals.push({
            timestamp: bar.timestamp,
            unixSeconds: bar.unixSeconds,
            side: "buy",
            price: round6(entryExecPrice),
            reason: "Entry rule triggered",
          });
        }
      }
      pendingEntrySignalTime = null;
    }

    /* 2. Conservative intrabar stop-loss & take-profit evaluation */
    if (positionQty > 0) {
      const stopPrice =
        strategy.stopLossPct !== null ? entryFillPrice * (1 - strategy.stopLossPct) : null;
      const takeProfitPrice =
        strategy.takeProfitPct !== null ? entryFillPrice * (1 + strategy.takeProfitPct) : null;

      const hitStop = stopPrice !== null && bar.low <= stopPrice;
      const hitTakeProfit = takeProfitPrice !== null && bar.high >= takeProfitPrice;

      /* Conservative conflict resolution: if both stop-loss and take-profit hit inside same candle, execute stop-loss */
      if (hitStop || hitTakeProfit) {
        const isStop = hitStop;
        const rawTriggerPrice = isStop ? stopPrice! : takeProfitPrice!;
        /* Handle gap openings worse/better than trigger */
        const baseFill = isStop
          ? i > entryBarIndex && bar.open < rawTriggerPrice
            ? bar.open
            : rawTriggerPrice
          : i > entryBarIndex && bar.open > rawTriggerPrice
            ? bar.open
            : rawTriggerPrice;

        const exitExecPrice = baseFill * (1 - slippageRate);
        const grossProceeds = positionQty * exitExecPrice;
        const exitFee = grossProceeds * feeRate;
        const netProceeds = grossProceeds - exitFee;
        const costBasis = positionQty * entryFillPrice + entryFee;
        const netPnl = netProceeds - costBasis;

        cash += netProceeds;
        totalFeesPaid += exitFee;

        trades.push({
          id: trades.length + 1,
          symbol,
          entrySignalTime,
          entryTime: entryFillTime,
          entryPrice: round6(entryFillPrice),
          exitSignalTime: bar.timestamp,
          exitTime: bar.timestamp,
          exitPrice: round6(exitExecPrice),
          quantity: round6(positionQty),
          grossReturnPct: round4(((exitExecPrice - entryFillPrice) / entryFillPrice) * 100),
          netReturnPct: round4((netPnl / costBasis) * 100),
          netPnl: round2(netPnl),
          feesPaid: round2(entryFee + exitFee),
          barsHeld: Math.max(1, i - entryBarIndex + 1),
          durationHours: round2(
            Math.max(1, (bar.unixSeconds - candles[entryBarIndex]!.unixSeconds) / 3600)
          ),
          exitReason: isStop ? "stop_loss" : "take_profit",
        });

        signals.push({
          timestamp: bar.timestamp,
          unixSeconds: bar.unixSeconds,
          side: "sell",
          price: round6(exitExecPrice),
          reason: isStop ? "Stop loss triggered" : "Take profit triggered",
        });

        positionQty = 0;
        pendingExitSignalTime = null;
      }
    }

    if (positionQty > 0) {
      barsWithPosition++;
    }

    /* 3. Close-of-bar mark-to-market equity & drawdown */
    const positionValue = positionQty * bar.close;
    const currentEquity = cash + positionValue;
    if (currentEquity > peakEquity) peakEquity = currentEquity;
    const currentDrawdownPct =
      peakEquity > 0 ? ((peakEquity - currentEquity) / peakEquity) * 100 : 0;
    if (currentDrawdownPct > maxDrawdownPct) maxDrawdownPct = currentDrawdownPct;

    const matchedBench = benchMap.get(bar.unixSeconds) ?? null;
    if (matchedBench !== null) {
      if (firstBenchPrice === null) firstBenchPrice = matchedBench;
      lastKnownBenchPrice = matchedBench;
    } else if (benchmarkCandles === undefined) {
      /* Self buy-and-hold fallback when external benchmark candles are not passed */
      if (firstBenchPrice === null) firstBenchPrice = candles[0]!.open;
      lastKnownBenchPrice = bar.close;
    }

    const benchmarkEquity =
      firstBenchPrice !== null && lastKnownBenchPrice !== null
        ? initialCapital * (lastKnownBenchPrice / firstBenchPrice)
        : null;

    equityCurve.push({
      timestamp: bar.timestamp,
      unixSeconds: bar.unixSeconds,
      equity: round2(currentEquity),
      cash: round2(cash),
      positionValue: round2(positionValue),
      drawdownPct: round4(currentDrawdownPct),
      benchmarkEquity: benchmarkEquity !== null ? round2(benchmarkEquity) : null,
    });

    /* 4. Evaluate close-of-bar entry/exit conditions to queue for bar (i + 1) open */
    if (i < candles.length - 1) {
      if (positionQty > 0) {
        if (evaluateGroup(strategy.exitConditions, i, candles, indicators)) {
          pendingExitSignalTime = bar.timestamp;
        }
      } else {
        if (evaluateGroup(strategy.entryConditions, i, candles, indicators)) {
          pendingEntrySignalTime = bar.timestamp;
        }
      }
    }
  }

  /* 5. Mark open position at end of period without fabricating an unexecuted future bar */
  const lastBar = candles[candles.length - 1]!;
  const finalEquity = cash + positionQty * lastBar.close;

  const barReturns: number[] = [];
  for (let i = 1; i < equityCurve.length; i++) {
    const prevEq = equityCurve[i - 1]!.equity;
    const currEq = equityCurve[i]!.equity;
    if (prevEq > 0) {
      barReturns.push((currEq - prevEq) / prevEq);
    }
  }

  const totalReturnPct = ((finalEquity - initialCapital) / initialCapital) * 100;
  const yearsElapsed = candles.length / barsPerYear;
  const annualizedReturnPct =
    yearsElapsed >= 0.05 && finalEquity > 0
      ? (Math.pow(finalEquity / initialCapital, 1 / yearsElapsed) - 1) * 100
      : null;

  let sharpeRatio: number | null = null;
  let sortinoRatio: number | null = null;

  if (barReturns.length >= 10) {
    const meanRet = barReturns.reduce((a, b) => a + b, 0) / barReturns.length;
    const variance =
      barReturns.reduce((acc, r) => acc + (r - meanRet) * (r - meanRet), 0) /
      (barReturns.length - 1);
    const stdDev = Math.sqrt(variance);
    if (stdDev > 1e-10) {
      sharpeRatio = round4((meanRet / stdDev) * Math.sqrt(barsPerYear));
    }

    const downsideSq = barReturns.reduce((acc, r) => (r < 0 ? acc + r * r : acc), 0);
    const downsideDev = Math.sqrt(downsideSq / barReturns.length);
    if (downsideDev > 1e-10) {
      sortinoRatio = round4((meanRet / downsideDev) * Math.sqrt(barsPerYear));
    }
  }

  const winningTrades = trades.filter((t) => t.netPnl > 0);
  const losingTrades = trades.filter((t) => t.netPnl <= 0);
  const grossProfit = winningTrades.reduce((s, t) => s + t.netPnl, 0);
  const grossLossAbs = Math.abs(losingTrades.reduce((s, t) => s + t.netPnl, 0));

  const winRatePct =
    trades.length > 0 ? round2((winningTrades.length / trades.length) * 100) : null;
  const profitFactor =
    trades.length > 0 && grossLossAbs > 0
      ? round4(grossProfit / grossLossAbs)
      : grossProfit > 0 && grossLossAbs === 0
        ? null
        : null;

  const averageTradeDurationHours =
    trades.length > 0
      ? round2(trades.reduce((s, t) => s + t.durationHours, 0) / trades.length)
      : null;

  const firstBenchEq = equityCurve[0]?.benchmarkEquity ?? null;
  const lastBenchEq = equityCurve[equityCurve.length - 1]?.benchmarkEquity ?? null;
  const benchmarkReturnPct =
    firstBenchEq !== null && lastBenchEq !== null && firstBenchEq > 0
      ? round2(((lastBenchEq - firstBenchEq) / firstBenchEq) * 100)
      : null;

  const reliabilityNotes: string[] = [];
  if (trades.length < 15) {
    reliabilityNotes.push(
      `Sample contains ${trades.length} completed trades; statistical significance typically requires at least 15 to 30 independent trades.`
    );
  }
  if (candles.length < 60) {
    reliabilityNotes.push(
      `Dataset spans ${candles.length} bars, which may capture only a single market regime.`
    );
  }

  const metrics: PerformanceMetrics = {
    initialCapital: round2(initialCapital),
    finalEquity: round2(finalEquity),
    totalReturnPct: round2(totalReturnPct),
    annualizedReturnPct: annualizedReturnPct !== null ? round2(annualizedReturnPct) : null,
    maxDrawdownPct: round2(maxDrawdownPct),
    sharpeRatio,
    sortinoRatio,
    winRatePct,
    profitFactor,
    tradeCount: trades.length,
    averageTradeDurationHours,
    totalFeesPaid: round2(totalFeesPaid),
    exposureTimePct: round2((barsWithPosition / candles.length) * 100),
    benchmarkReturnPct,
    excessReturnPct:
      benchmarkReturnPct !== null ? round2(totalReturnPct - benchmarkReturnPct) : null,
    statisticallyReliable: trades.length >= 15 && candles.length >= 60,
    reliabilityNotes,
  };

  return {
    metrics,
    equityCurve,
    trades,
    signals,
    indicatorOverlays,
  };
}

export async function runBacktest(params: {
  strategy: StrategyDefinition;
  candles: NormalizedCandle[];
  benchmarkCandles?: NormalizedCandle[];
  assetType: "crypto" | "equity" | "etf" | "stock_token";
  symbol?: string;
  splitRatios?: DatasetSplitRatios;
}): Promise<BacktestResult> {
  const symbol = params.symbol ?? params.strategy.assets[0] ?? "ASSET";
  const ratios = params.splitRatios ?? { train: 0.6, validation: 0.2, test: 0.2 };

  const fullRun = executeBacktestSlice({
    strategy: params.strategy,
    candles: params.candles,
    benchmarkCandles: params.benchmarkCandles,
    assetType: params.assetType,
    symbol,
  });

  const splits: SplitBacktestSummary[] = [
    {
      split: "full",
      startTime: params.candles[0]!.timestamp,
      endTime: params.candles[params.candles.length - 1]!.timestamp,
      barCount: params.candles.length,
      metrics: fullRun.metrics,
    },
  ];

  if (params.candles.length >= 45) {
    const n = params.candles.length;
    const trainEnd = Math.max(10, Math.floor(n * ratios.train));
    const valEnd = Math.max(trainEnd + 8, Math.floor(n * (ratios.train + ratios.validation)));

    const sliceConfigs: Array<{
      name: "train" | "validation" | "test";
      slice: NormalizedCandle[];
    }> = [
      { name: "train", slice: params.candles.slice(0, trainEnd) },
      { name: "validation", slice: params.candles.slice(trainEnd, valEnd) },
      { name: "test", slice: params.candles.slice(valEnd) },
    ];

    for (const sc of sliceConfigs) {
      if (sc.slice.length >= 8) {
        const sub = executeBacktestSlice({
          strategy: params.strategy,
          candles: sc.slice,
          assetType: params.assetType,
          symbol,
        });
        splits.push({
          split: sc.name,
          startTime: sc.slice[0]!.timestamp,
          endTime: sc.slice[sc.slice.length - 1]!.timestamp,
          barCount: sc.slice.length,
          metrics: sub.metrics,
        });
      }
    }
  }

  const strategyHash = await computeStrategyDefinitionHash(params.strategy);
  const candleDigestPayload = params.candles
    .map((c) => `${c.unixSeconds}:${c.open}:${c.high}:${c.low}:${c.close}:${c.volume}`)
    .join("|");
  const datasetHash = await computeHashHex(candleDigestPayload);

  const warnings: string[] = [
    "Signals evaluated at bar close execute at the next available candle open with configured fee and slippage assumptions.",
    "Intrabar stop-loss and take-profit conflicts resolve conservatively in favor of stop-loss execution first.",
    "Historical backtest performance does not guarantee future live trading returns and remains subject to regime shifts, survivorship bias, and liquidity constraints.",
    ...fullRun.metrics.reliabilityNotes,
  ];

  return {
    engineVersion: QUANT_ENGINE_VERSION,
    strategyHash,
    datasetHash,
    symbol,
    timeframe: params.strategy.timeframe,
    executionModel: "next_open_conservative_intrabar",
    metrics: fullRun.metrics,
    splits,
    equityCurve: fullRun.equityCurve,
    trades: fullRun.trades,
    signals: fullRun.signals,
    indicatorOverlays: fullRun.indicatorOverlays,
    warnings,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function round6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}
