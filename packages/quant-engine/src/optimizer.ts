import type { ParameterRange, StrategyDefinition } from "@girnt/strategy-schema";
import { executeBacktestSlice, validateChronologicalCandles } from "./backtest";
import {
  QUANT_ENGINE_VERSION,
  type OptimizationCandidateResult,
  type OptimizationInput,
  type OptimizationObjective,
  type OptimizationResult,
  type ParameterHeatmapCell,
  type PerformanceMetrics,
} from "./types";

function enumerateRangeValues(range: ParameterRange): number[] {
  if (range.step <= 0 || range.max < range.min) {
    throw new Error(`Invalid parameter range for '${range.label}'.`);
  }
  const values: number[] = [];
  const maxSteps = 200;
  let current = range.min;
  let guard = 0;
  while (current <= range.max + 1e-9 && guard < maxSteps) {
    values.push(Math.round(current * 1_000_000) / 1_000_000);
    current += range.step;
    guard++;
  }
  return values;
}

function applyParameterSet(
  baseStrategy: StrategyDefinition,
  ranges: ParameterRange[],
  assignment: Record<string, number>
): StrategyDefinition | null {
  const next: StrategyDefinition = structuredClone(baseStrategy);

  for (const r of ranges) {
    const val = assignment[r.id];
    if (val === undefined) continue;

    if (r.target === "stop_loss") {
      next.stopLossPct = val;
    } else if (r.target === "take_profit") {
      next.takeProfitPct = val;
    } else if (r.target === "indicator") {
      const ind = next.indicators.find((i) => i.id === r.refId);
      if (!ind) return null;
      if (r.paramKey === "period") ind.period = Math.max(1, Math.round(val));
      if (r.paramKey === "fastPeriod") ind.fastPeriod = Math.max(1, Math.round(val));
      if (r.paramKey === "slowPeriod") ind.slowPeriod = Math.max(2, Math.round(val));
      if (r.paramKey === "signalPeriod") ind.signalPeriod = Math.max(1, Math.round(val));
      if (r.paramKey === "stdDev") ind.stdDev = val;
    } else if (r.target === "condition_constant") {
      for (const group of [next.entryConditions, next.exitConditions]) {
        for (const rule of group.rules) {
          if (rule.id === r.refId && rule.right.kind === "constant") {
            rule.right.value = val;
          }
        }
      }
    }
  }

  /* Reject structurally invalid combinations such as fast MA >= slow MA */
  const fastInd = next.indicators.find((i) => i.id.includes("fast"));
  const slowInd = next.indicators.find((i) => i.id.includes("slow"));
  if (fastInd && slowInd && fastInd.period >= slowInd.period) {
    return null;
  }
  for (const ind of next.indicators) {
    if (
      ind.type === "MACD" &&
      (ind.fastPeriod ?? 12) >= (ind.slowPeriod ?? 26)
    ) {
      return null;
    }
  }
  if (
    next.stopLossPct !== null &&
    next.takeProfitPct !== null &&
    next.takeProfitPct <= next.stopLossPct * 0.5
  ) {
    return null;
  }

  return next;
}

export function countValidParameterCombinations(
  strategy: StrategyDefinition,
  ranges: ParameterRange[] = strategy.parameterRanges
): { totalCartesian: number; validCombinations: Array<Record<string, number>> } {
  if (ranges.length === 0) {
    throw new Error("At least one parameter range is required for optimization.");
  }
  const perAxis = ranges.map(enumerateRangeValues);
  const totalCartesian = perAxis.reduce((acc, arr) => acc * arr.length, 1);
  if (totalCartesian > 5_000) {
    throw new Error(
      `Parameter space of ${totalCartesian} combinations exceeds bounded CPU limit (5,000). Narrow step sizes or ranges.`
    );
  }

  const validCombinations: Array<Record<string, number>> = [];

  const backtrack = (idx: number, current: Record<string, number>) => {
    if (idx === ranges.length) {
      const candidate = applyParameterSet(strategy, ranges, current);
      if (candidate !== null) {
        validCombinations.push({ ...current });
      }
      return;
    }
    const axisRange = ranges[idx]!;
    const vals = perAxis[idx]!;
    for (const v of vals) {
      current[axisRange.id] = v;
      backtrack(idx + 1, current);
    }
  };

  backtrack(0, {});
  return { totalCartesian, validCombinations };
}

function scoreCandidate(
  objective: OptimizationObjective,
  trainMetrics: PerformanceMetrics,
  valMetrics: PerformanceMetrics | null,
  maxDrawdownConstraintPct: number
): { score: number; meetsConstraints: boolean } {
  const meetsDd = trainMetrics.maxDrawdownPct <= maxDrawdownConstraintPct;
  const sharpe = trainMetrics.sharpeRatio ?? -2;
  const pf = trainMetrics.profitFactor ?? (trainMetrics.totalReturnPct > 0 ? 1.5 : 0.2);

  let rawScore = 0;
  switch (objective) {
    case "sharpe":
      rawScore = sharpe - trainMetrics.maxDrawdownPct * 0.015;
      break;
    case "max_drawdown_constrained":
      rawScore = meetsDd
        ? (trainMetrics.annualizedReturnPct ?? trainMetrics.totalReturnPct) /
            Math.max(2, trainMetrics.maxDrawdownPct) +
          sharpe * 0.35
        : -100 - trainMetrics.maxDrawdownPct;
      break;
    case "profit_factor":
      rawScore = pf + sharpe * 0.25;
      break;
    case "oos_robustness": {
      const valSharpe = valMetrics?.sharpeRatio ?? sharpe * 0.5;
      const consistencyPenalty = Math.abs(sharpe - valSharpe) * 0.4;
      rawScore = 0.55 * sharpe + 0.45 * valSharpe - consistencyPenalty;
      break;
    }
  }

  if (trainMetrics.tradeCount < 3) {
    rawScore -= 2.5;
  }

  return {
    score: Math.round(rawScore * 10_000) / 10_000,
    meetsConstraints: meetsDd && trainMetrics.tradeCount >= 1,
  };
}

export function runStrategyOptimization(input: OptimizationInput): OptimizationResult {
  const startedAt = performance.now();
  validateChronologicalCandles(input.candles);

  const ranges = input.strategy.parameterRanges;
  const { validCombinations } = countValidParameterCombinations(input.strategy, ranges);
  if (validCombinations.length === 0) {
    throw new Error("Zero valid parameter combinations remain after structural validation.");
  }

  const maxEvaluations = Math.min(Math.max(1, input.maxEvaluations), 500);
  const timeLimitMs = Math.min(input.executionTimeLimitMs ?? 8_000, 15_000);
  const maxDdConstraint = input.maxDrawdownConstraintPct ?? 35;

  /* Evenly stride across validCombinations when validCombinations.length > maxEvaluations */
  const selectedCombinations: Array<Record<string, number>> = [];
  if (validCombinations.length <= maxEvaluations) {
    selectedCombinations.push(...validCombinations);
  } else {
    const step = validCombinations.length / maxEvaluations;
    for (let i = 0; i < maxEvaluations; i++) {
      selectedCombinations.push(validCombinations[Math.floor(i * step)]!);
    }
  }

  /* Split chronologically into Train / Validation / Held-Out Test */
  const ratios = input.splitRatios ?? { train: 0.6, validation: 0.2, test: 0.2 };
  const n = input.candles.length;
  const hasSplits = n >= 45;
  const trainEnd = hasSplits ? Math.max(15, Math.floor(n * ratios.train)) : n;
  const valEnd = hasSplits
    ? Math.max(trainEnd + 10, Math.floor(n * (ratios.train + ratios.validation)))
    : n;

  const trainCandles = input.candles.slice(0, trainEnd);
  const valCandles = hasSplits ? input.candles.slice(trainEnd, valEnd) : [];
  const testCandles = hasSplits ? input.candles.slice(valEnd) : [];

  const symbol = input.strategy.assets[0] ?? "ASSET";
  const evaluated: Omit<OptimizationCandidateResult, "rank">[] = [];
  let truncatedByLimit = validCombinations.length > selectedCombinations.length;

  for (const params of selectedCombinations) {
    if (performance.now() - startedAt > timeLimitMs) {
      truncatedByLimit = true;
      break;
    }

    const candidateStrategy = applyParameterSet(input.strategy, ranges, params);
    if (!candidateStrategy) continue;

    const trainRun = executeBacktestSlice({
      strategy: candidateStrategy,
      candles: trainCandles,
      assetType: input.assetType,
      symbol,
    });

    const valRun =
      valCandles.length >= 10
        ? executeBacktestSlice({
            strategy: candidateStrategy,
            candles: valCandles,
            assetType: input.assetType,
            symbol,
          })
        : null;

    /* Held-out out-of-sample period is NEVER used inside scoreCandidate! */
    const testRun =
      testCandles.length >= 10
        ? executeBacktestSlice({
            strategy: candidateStrategy,
            candles: testCandles,
            assetType: input.assetType,
            symbol,
          })
        : null;

    const { score, meetsConstraints } = scoreCandidate(
      input.objective,
      trainRun.metrics,
      valRun?.metrics ?? null,
      maxDdConstraint
    );

    evaluated.push({
      parameters: params,
      objectiveScore: score,
      inSampleMetrics: trainRun.metrics,
      validationMetrics: valRun?.metrics ?? null,
      outOfSampleMetrics: testRun?.metrics ?? null,
      meetsConstraints,
    });
  }

  evaluated.sort((a, b) => {
    if (a.meetsConstraints !== b.meetsConstraints) {
      return a.meetsConstraints ? -1 : 1;
    }
    return b.objectiveScore - a.objectiveScore;
  });

  const rankedConfigurations: OptimizationCandidateResult[] = evaluated.map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));

  /* 2D Heatmap for first two parameter axes */
  let heatmap: OptimizationResult["heatmap"] = null;
  if (ranges.length >= 2 && rankedConfigurations.length > 0) {
    const rX = ranges[0]!;
    const rY = ranges[1]!;
    const xSet = Array.from(new Set(rankedConfigurations.map((c) => c.parameters[rX.id]!))).sort(
      (a, b) => a - b
    );
    const ySet = Array.from(new Set(rankedConfigurations.map((c) => c.parameters[rY.id]!))).sort(
      (a, b) => a - b
    );

    const cellGroup = new Map<string, OptimizationCandidateResult[]>();
    for (const c of rankedConfigurations) {
      const key = `${c.parameters[rX.id]}::${c.parameters[rY.id]}`;
      const list = cellGroup.get(key) ?? [];
      list.push(c);
      cellGroup.set(key, list);
    }

    const cells: ParameterHeatmapCell[] = [];
    for (const xv of xSet) {
      for (const yv of ySet) {
        const matches = cellGroup.get(`${xv}::${yv}`);
        if (!matches || matches.length === 0) continue;
        const avgScore = matches.reduce((s, m) => s + m.objectiveScore, 0) / matches.length;
        const avgRet =
          matches.reduce((s, m) => s + m.inSampleMetrics.totalReturnPct, 0) / matches.length;
        const avgDd =
          matches.reduce((s, m) => s + m.inSampleMetrics.maxDrawdownPct, 0) / matches.length;
        cells.push({
          xValue: xv,
          yValue: yv,
          score: Math.round(avgScore * 1000) / 1000,
          inSampleReturnPct: Math.round(avgRet * 100) / 100,
          maxDrawdownPct: Math.round(avgDd * 100) / 100,
        });
      }
    }

    heatmap = {
      xAxisLabel: rX.label,
      yAxisLabel: rY.label,
      xValues: xSet,
      yValues: ySet,
      cells,
    };
  }

  /* Sensitivity per parameter */
  const sensitivity = ranges.map((r) => {
    const bucketMap = new Map<number, OptimizationCandidateResult[]>();
    for (const c of rankedConfigurations) {
      const v = c.parameters[r.id]!;
      const arr = bucketMap.get(v) ?? [];
      arr.push(c);
      bucketMap.set(v, arr);
    }
    const buckets = Array.from(bucketMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([value, items]) => ({
        value,
        meanScore:
          Math.round((items.reduce((s, x) => s + x.objectiveScore, 0) / items.length) * 1000) /
          1000,
        meanReturnPct:
          Math.round(
            (items.reduce((s, x) => s + x.inSampleMetrics.totalReturnPct, 0) / items.length) * 100
          ) / 100,
      }));
    return {
      parameterId: r.id,
      label: r.label,
      buckets,
    };
  });

  const scatterPoints = rankedConfigurations.slice(0, 120).map((c) => ({
    rank: c.rank,
    annualizedReturnPct:
      c.inSampleMetrics.annualizedReturnPct ?? c.inSampleMetrics.totalReturnPct,
    maxDrawdownPct: c.inSampleMetrics.maxDrawdownPct,
    sharpeRatio: c.inSampleMetrics.sharpeRatio ?? 0,
    outOfSampleReturnPct: c.outOfSampleMetrics?.totalReturnPct ?? null,
    parameters: c.parameters,
  }));

  const fullFirstClose = input.candles[0]!.open;
  const fullLastClose = input.candles[input.candles.length - 1]!.close;
  const benchmarkReturnPct =
    Math.round(((fullLastClose - fullFirstClose) / fullFirstClose) * 10_000) / 100;

  const durationMs = Math.round(performance.now() - startedAt);

  return {
    engineVersion: QUANT_ENGINE_VERSION,
    objective: input.objective,
    totalPossibleCombinations: validCombinations.length,
    completedEvaluations: rankedConfigurations.length,
    processingDurationMs: durationMs,
    truncatedByLimit,
    rankedConfigurations: rankedConfigurations.slice(0, 50),
    scatterPoints,
    heatmap,
    sensitivity,
    benchmarkReturnPct,
    warnings: [
      "Parameter ranking uses only training and validation segments; held-out out-of-sample metrics are reported separately without influencing selection.",
      "High parameter counts increase multiple-testing and overfitting risk. Prefer parameter regions with broad plateau stability rather than isolated spikes.",
    ],
  };
}
