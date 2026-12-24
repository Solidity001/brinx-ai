import {
  QUANT_ENGINE_VERSION,
  type NormalizedCandle,
  type PortfolioAllocationInput,
  type PortfolioAnalysisResult,
} from "./types";

export function analyzeHypotheticalPortfolio(params: {
  allocations: PortfolioAllocationInput[];
  initialCapital: number;
  benchmarkSymbol?: string;
  benchmarkCandles?: NormalizedCandle[];
}): PortfolioAnalysisResult {
  const { allocations, initialCapital } = params;
  if (allocations.length === 0 || allocations.length > 15) {
    throw new Error("Portfolio analysis requires between 1 and 15 asset allocations.");
  }

  const weightSum = allocations.reduce((s, a) => s + a.weight, 0);
  if (weightSum <= 0) {
    throw new Error("Portfolio weights must sum to a positive number.");
  }
  const normWeights = allocations.map((a) => a.weight / weightSum);

  /* Align timestamps by calendar UTC day ("YYYY-MM-DD") so crypto + equities align cleanly on trading days */
  const dayMaps = allocations.map((alloc) => {
    const map = new Map<string, NormalizedCandle>();
    for (const c of alloc.candles) {
      const dayKey = c.timestamp.slice(0, 10);
      map.set(dayKey, c);
    }
    return map;
  });

  const firstKeys = Array.from(dayMaps[0]!.keys()).sort();
  const commonDays = firstKeys.filter((day) => dayMaps.every((m) => m.has(day)));

  if (commonDays.length < 5) {
    throw new Error(
      "Insufficient overlapping historical trading days across selected portfolio assets (minimum 5 required)."
    );
  }

  const benchMap = new Map<string, number>();
  if (params.benchmarkCandles) {
    for (const bc of params.benchmarkCandles) {
      benchMap.set(bc.timestamp.slice(0, 10), bc.close);
    }
  }

  const m = allocations.length;
  const startPrices = allocations.map((_, idx) => dayMaps[idx]!.get(commonDays[0]!)!.close);
  const assetDailyReturns: number[][] = Array.from({ length: m }, () => []);
  const portfolioDailyReturns: number[] = [];

  let peakEquity = initialCapital;
  let maxDrawdownPct = 0;

  const firstBench = benchMap.get(commonDays[0]!) ?? null;
  let lastBench = firstBench;

  const equityCurve: PortfolioAnalysisResult["equityCurve"] = [];

  for (let t = 0; t < commonDays.length; t++) {
    const day = commonDays[t]!;
    const refCandle = dayMaps[0]!.get(day)!;

    let currentEquity = 0;
    for (let a = 0; a < m; a++) {
      const close = dayMaps[a]!.get(day)!.close;
      currentEquity += initialCapital * normWeights[a]! * (close / startPrices[a]!);

      if (t > 0) {
        const prevClose = dayMaps[a]!.get(commonDays[t - 1]!)!.close;
        assetDailyReturns[a]!.push((close - prevClose) / prevClose);
      }
    }

    if (t > 0) {
      const prevEq = equityCurve[t - 1]!.portfolioEquity;
      portfolioDailyReturns.push((currentEquity - prevEq) / prevEq);
    }

    if (currentEquity > peakEquity) peakEquity = currentEquity;
    const dd = peakEquity > 0 ? ((peakEquity - currentEquity) / peakEquity) * 100 : 0;
    if (dd > maxDrawdownPct) maxDrawdownPct = dd;

    if (benchMap.has(day)) {
      lastBench = benchMap.get(day)!;
    }
    const benchmarkEquity =
      firstBench !== null && lastBench !== null && firstBench > 0
        ? initialCapital * (lastBench / firstBench)
        : null;

    equityCurve.push({
      timestamp: refCandle.timestamp,
      unixSeconds: refCandle.unixSeconds,
      portfolioEquity: round2(currentEquity),
      drawdownPct: round2(dd),
      benchmarkEquity: benchmarkEquity !== null ? round2(benchmarkEquity) : null,
    });
  }

  const finalEquity = equityCurve[equityCurve.length - 1]!.portfolioEquity;
  const totalReturnPct = ((finalEquity - initialCapital) / initialCapital) * 100;

  const allCrypto = allocations.every((a) => a.assetType === "crypto");
  const annFactor = allCrypto ? 365 : 252;
  const years = commonDays.length / annFactor;
  const annualizedReturnPct =
    years >= 0.05 && finalEquity > 0
      ? (Math.pow(finalEquity / initialCapital, 1 / years) - 1) * 100
      : null;

  const meanDaily =
    portfolioDailyReturns.reduce((s, r) => s + r, 0) / Math.max(1, portfolioDailyReturns.length);
  const dailyVar =
    portfolioDailyReturns.length > 1
      ? portfolioDailyReturns.reduce((acc, r) => acc + (r - meanDaily) * (r - meanDaily), 0) /
        (portfolioDailyReturns.length - 1)
      : 0;
  const dailyStd = Math.sqrt(dailyVar);
  const annualizedVolatilityPct = dailyStd * Math.sqrt(annFactor) * 100;
  const sharpeRatio =
    dailyStd > 1e-10 ? round4((meanDaily / dailyStd) * Math.sqrt(annFactor)) : null;

  /* Correlation Matrix */
  const symbols = allocations.map((a) => a.symbol);
  const matrix: number[][] = Array.from({ length: m }, (_, i) =>
    Array.from({ length: m }, (__, j) => (i === j ? 1 : 0))
  );
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < i; j++) {
      const ra = assetDailyReturns[i]!;
      const rb = assetDailyReturns[j]!;
      const len = Math.min(ra.length, rb.length);
      if (len >= 3) {
        const ma = ra.reduce((s, x) => s + x, 0) / len;
        const mb = rb.reduce((s, x) => s + x, 0) / len;
        let cov = 0;
        let va = 0;
        let vb = 0;
        for (let k = 0; k < len; k++) {
          const da = ra[k]! - ma;
          const db = rb[k]! - mb;
          cov += da * db;
          va += da * da;
          vb += db * db;
        }
        const denom = Math.sqrt(va * vb);
        const corr = denom > 1e-12 ? cov / denom : 0;
        matrix[i]![j] = round4(corr);
        matrix[j]![i] = round4(corr);
      }
    }
  }

  /* Concentration (HHI) */
  const hhi = normWeights.reduce((s, w) => s + w * w, 0);
  const effectiveHoldings = hhi > 0 ? 1 / hhi : 1;
  let topIdx = 0;
  for (let i = 1; i < normWeights.length; i++) {
    if (normWeights[i]! > normWeights[topIdx]!) topIdx = i;
  }

  const assetSummaries = allocations.map((alloc, a) => {
    const endPrice = dayMaps[a]!.get(commonDays[commonDays.length - 1]!)!.close;
    const retPct = ((endPrice - startPrices[a]!) / startPrices[a]!) * 100;
    const ra = assetDailyReturns[a]!;
    const ma = ra.reduce((s, x) => s + x, 0) / Math.max(1, ra.length);
    const va =
      ra.length > 1 ? ra.reduce((s, x) => s + (x - ma) * (x - ma), 0) / (ra.length - 1) : 0;
    const volPct = Math.sqrt(va) * Math.sqrt(annFactor) * 100;
    return {
      symbol: alloc.symbol,
      weightPct: round2(normWeights[a]! * 100),
      returnPct: round2(retPct),
      annualizedVolatilityPct: round2(volPct),
      contributionPct: round2(normWeights[a]! * retPct),
    };
  });

  const lastBenchEq = equityCurve[equityCurve.length - 1]?.benchmarkEquity ?? null;
  const benchmarkReturnPct =
    lastBenchEq !== null ? round2(((lastBenchEq - initialCapital) / initialCapital) * 100) : null;

  /* Parametric & asset-type weighted stress tests */
  const cryptoWeight = allocations.reduce(
    (s, a, idx) => (a.assetType === "crypto" ? s + normWeights[idx]! : s),
    0
  );
  const equityWeight = 1 - cryptoWeight;

  const stressDefs = [
    {
      name: "Broad Equity Correction (-20%) & Crypto Beta (-35%)",
      description: "Simultaneous risk-off contraction across growth equities and digital assets.",
      pct: -(equityWeight * 20 + cryptoWeight * 35),
    },
    {
      name: "Liquidity Volatility Shock (2.5 Sigma Weekly Drawdown)",
      description: "Estimated 2.5 standard deviation weekly shock derived from realized portfolio volatility.",
      pct: -Math.min(75, (annualizedVolatilityPct / Math.sqrt(52)) * 2.5),
    },
    {
      name: "Digital Asset De-leveraging (-45% Crypto, -8% Equities)",
      description: "Crypto-led liquidation cascade with moderate equity spillover.",
      pct: -(cryptoWeight * 45 + equityWeight * 8),
    },
  ];

  const stressTests = stressDefs.map((sd) => ({
    name: sd.name,
    description: sd.description,
    estimatedPortfolioImpactPct: round2(sd.pct),
    estimatedDollarImpact: round2((finalEquity * sd.pct) / 100),
  }));

  return {
    engineVersion: QUANT_ENGINE_VERSION,
    initialCapital: round2(initialCapital),
    alignedBarCount: commonDays.length,
    startTime: equityCurve[0]!.timestamp,
    endTime: equityCurve[equityCurve.length - 1]!.timestamp,
    totalReturnPct: round2(totalReturnPct),
    annualizedReturnPct: annualizedReturnPct !== null ? round2(annualizedReturnPct) : null,
    annualizedVolatilityPct: round2(annualizedVolatilityPct),
    sharpeRatio,
    maxDrawdownPct: round2(maxDrawdownPct),
    benchmarkSymbol: params.benchmarkSymbol ?? null,
    benchmarkReturnPct,
    concentration: {
      hhi: round4(hhi),
      effectiveHoldings: round2(effectiveHoldings),
      topHoldingSymbol: allocations[topIdx]!.symbol,
      topHoldingWeightPct: round2(normWeights[topIdx]! * 100),
      classification:
        hhi > 0.5 ? "concentrated" : hhi > 0.28 ? "moderate" : "diversified",
    },
    assetSummaries,
    correlationMatrix: {
      symbols,
      matrix,
    },
    equityCurve,
    stressTests,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}
