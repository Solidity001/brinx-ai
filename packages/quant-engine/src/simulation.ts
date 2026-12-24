import {
  QUANT_ENGINE_VERSION,
  type MonteCarloInput,
  type MonteCarloResult,
  type NormalizedCandle,
  type PercentileBandPoint,
  type StressScenarioId,
  type StressTestSummary,
} from "./types";

/**
 * Deterministic Mulberry32 PRNG for reproducible seeded Monte Carlo simulation.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createStandardNormalSampler(rng: () => number): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const val = spare;
      spare = null;
      return val;
    }
    let u = 0;
    let v = 0;
    while (u <= 1e-12) u = rng();
    v = rng();
    const mag = Math.sqrt(-2.0 * Math.log(u));
    spare = mag * Math.sin(2.0 * Math.PI * v);
    return mag * Math.cos(2.0 * Math.PI * v);
  };
}

export function validateAndDecomposeCorrelation(matrix: number[][]): number[][] {
  const n = matrix.length;
  if (n === 0) throw new Error("Correlation matrix cannot be empty.");

  for (let i = 0; i < n; i++) {
    if (matrix[i]!.length !== n) {
      throw new Error("Correlation matrix must be square.");
    }
    if (Math.abs(matrix[i]![i]! - 1) > 1e-4) {
      throw new Error(`Correlation matrix diagonal at [${i},${i}] must equal 1.`);
    }
    for (let j = 0; j < i; j++) {
      const mij = matrix[i]![j]!;
      const mji = matrix[j]![i]!;
      if (!Number.isFinite(mij) || mij < -1 || mij > 1) {
        throw new Error(`Correlation entry [${i},${j}] must lie within [-1, 1].`);
      }
      if (Math.abs(mij - mji) > 1e-4) {
        throw new Error(`Correlation matrix must be symmetric at [${i},${j}].`);
      }
    }
  }

  /* Cholesky decomposition L * L^T = Sigma with tiny ridge fallback for near-collinear inputs */
  const L: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = 0;
      for (let k = 0; k < j; k++) {
        sum += L[i]![k]! * L[j]![k]!;
      }
      if (i === j) {
        const diag = matrix[i]![i]! - sum;
        if (diag < -1e-5) {
          throw new Error("Correlation matrix is not positive semi-definite.");
        }
        L[i]![j] = Math.sqrt(Math.max(1e-10, diag));
      } else {
        L[i]![j] = (matrix[i]![j]! - sum) / L[j]![j]!;
      }
    }
  }
  return L;
}

function estimateFromCandles(candles: NormalizedCandle[]): {
  annualDrift: number;
  annualVol: number;
  logReturns: number[];
} {
  const logReturns: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1]!.close;
    const curr = candles[i]!.close;
    if (prev > 0 && curr > 0) {
      logReturns.push(Math.log(curr / prev));
    }
  }
  if (logReturns.length < 5) {
    return { annualDrift: 0.08, annualVol: 0.35, logReturns };
  }
  const mean = logReturns.reduce((a, b) => a + b, 0) / logReturns.length;
  const variance =
    logReturns.reduce((acc, r) => acc + (r - mean) * (r - mean), 0) / (logReturns.length - 1);
  const dailyStd = Math.sqrt(variance);
  const annualVol = Math.min(2.5, Math.max(0.05, dailyStd * Math.sqrt(252)));
  const annualDrift = Math.min(1.2, Math.max(-0.8, mean * 252 + 0.5 * annualVol * annualVol));
  return { annualDrift, annualVol, logReturns };
}

function estimateEmpiricalCorrelation(returnSeries: number[][]): number[][] {
  const m = returnSeries.length;
  const mat: number[][] = Array.from({ length: m }, (_, i) =>
    Array.from({ length: m }, (__, j) => (i === j ? 1 : 0))
  );
  if (m === 1) return mat;

  for (let i = 0; i < m; i++) {
    for (let j = 0; j < i; j++) {
      const a = returnSeries[i]!;
      const b = returnSeries[j]!;
      const len = Math.min(a.length, b.length);
      if (len < 10) {
        mat[i]![j] = 0.35;
        mat[j]![i] = 0.35;
        continue;
      }
      const sliceA = a.slice(a.length - len);
      const sliceB = b.slice(b.length - len);
      const meanA = sliceA.reduce((s, x) => s + x, 0) / len;
      const meanB = sliceB.reduce((s, x) => s + x, 0) / len;
      let cov = 0;
      let varA = 0;
      let varB = 0;
      for (let k = 0; k < len; k++) {
        const da = sliceA[k]! - meanA;
        const db = sliceB[k]! - meanB;
        cov += da * db;
        varA += da * da;
        varB += db * db;
      }
      const denom = Math.sqrt(varA * varB);
      const corr = denom > 1e-12 ? Math.max(-0.98, Math.min(0.98, cov / denom)) : 0;
      mat[i]![j] = Math.round(corr * 10_000) / 10_000;
      mat[j]![i] = mat[i]![j]!;
    }
  }
  return mat;
}

function percentileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, (p / 100) * (sorted.length - 1)));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo]!;
  const frac = idx - lo;
  return sorted[lo]! * (1 - frac) + sorted[hi]! * frac;
}

function simulatePathsCore(params: {
  initialCapital: number;
  weights: number[];
  drifts: number[];
  vols: number[];
  cholesky: number[][];
  horizonDays: number;
  numPaths: number;
  seed: number;
  collectBands: boolean;
}): {
  terminalValues: number[];
  maxDrawdownsPct: number[];
  percentileFan: PercentileBandPoint[];
  samplePaths: number[][];
} {
  const {
    initialCapital,
    weights,
    drifts,
    vols,
    cholesky,
    horizonDays,
    numPaths,
    seed,
    collectBands,
  } = params;
  const rng = createSeededRng(seed);
  const randn = createStandardNormalSampler(rng);

  const m = weights.length;
  const dt = 1 / 252;
  const sqrtDt = Math.sqrt(dt);

  const driftSteps = drifts.map((mu, idx) => (mu - 0.5 * vols[idx]! * vols[idx]!) * dt);
  const volSteps = vols.map((v) => v * sqrtDt);

  const terminalValues: number[] = new Array(numPaths);
  const maxDrawdownsPct: number[] = new Array(numPaths);
  const sampleCount = Math.min(24, numPaths);
  const samplePaths: number[][] = [];

  const dayColumns: number[][] = collectBands
    ? Array.from({ length: horizonDays + 1 }, () => new Array(numPaths))
    : [];

  const zIndep = new Array<number>(m);
  const assetMultipliers = new Array<number>(m);

  for (let p = 0; p < numPaths; p++) {
    for (let a = 0; a < m; a++) assetMultipliers[a] = 1.0;
    let peak = initialCapital;
    let maxDd = 0;
    const isSample = collectBands && p < sampleCount;
    const pathTrace = isSample ? new Array<number>(horizonDays + 1) : null;

    if (collectBands) dayColumns[0]![p] = initialCapital;
    if (pathTrace) pathTrace[0] = initialCapital;

    for (let d = 1; d <= horizonDays; d++) {
      for (let a = 0; a < m; a++) {
        zIndep[a] = randn();
      }
      let portfolioVal = 0;
      for (let a = 0; a < m; a++) {
        let corrZ = 0;
        const row = cholesky[a]!;
        for (let k = 0; k <= a; k++) {
          corrZ += row[k]! * zIndep[k]!;
        }
        assetMultipliers[a]! *= Math.exp(driftSteps[a]! + volSteps[a]! * corrZ);
        portfolioVal += initialCapital * weights[a]! * assetMultipliers[a]!;
      }

      if (portfolioVal > peak) peak = portfolioVal;
      const dd = peak > 0 ? ((peak - portfolioVal) / peak) * 100 : 0;
      if (dd > maxDd) maxDd = dd;

      if (collectBands) dayColumns[d]![p] = portfolioVal;
      if (pathTrace) pathTrace[d] = Math.round(portfolioVal * 100) / 100;

      if (d === horizonDays) {
        terminalValues[p] = portfolioVal;
      }
    }

    maxDrawdownsPct[p] = maxDd;
    if (pathTrace) samplePaths.push(pathTrace);
  }

  const percentileFan: PercentileBandPoint[] = [];
  if (collectBands) {
    const stride = horizonDays > 180 ? Math.ceil(horizonDays / 90) : 1;
    for (let d = 0; d <= horizonDays; d += stride) {
      const col = [...dayColumns[d]!].sort((a, b) => a - b);
      percentileFan.push({
        day: d,
        p5: round2(percentileSorted(col, 5)),
        p25: round2(percentileSorted(col, 25)),
        p50: round2(percentileSorted(col, 50)),
        p75: round2(percentileSorted(col, 75)),
        p95: round2(percentileSorted(col, 95)),
      });
    }
    if (percentileFan[percentileFan.length - 1]?.day !== horizonDays) {
      const col = [...dayColumns[horizonDays]!].sort((a, b) => a - b);
      percentileFan.push({
        day: horizonDays,
        p5: round2(percentileSorted(col, 5)),
        p25: round2(percentileSorted(col, 25)),
        p50: round2(percentileSorted(col, 50)),
        p75: round2(percentileSorted(col, 75)),
        p95: round2(percentileSorted(col, 95)),
      });
    }
  }

  return { terminalValues, maxDrawdownsPct, percentileFan, samplePaths };
}

export function runMonteCarloSimulation(input: MonteCarloInput): MonteCarloResult {
  const startedAt = performance.now();
  if (input.assets.length === 0 || input.assets.length > 10) {
    throw new Error("Monte Carlo simulation requires between 1 and 10 assets.");
  }
  if (input.numPaths < 50 || input.numPaths > 10_000) {
    throw new Error("Supported CPU Monte Carlo path count is between 50 and 10,000.");
  }
  if (input.horizonDays < 5 || input.horizonDays > 756) {
    throw new Error("Simulation horizon must be between 5 and 756 trading days.");
  }
  if (input.initialCapital < 100) {
    throw new Error("Initial capital must be at least 100.");
  }

  const rawWeightSum = input.assets.reduce((s, a) => s + a.weight, 0);
  if (rawWeightSum <= 0) {
    throw new Error("Portfolio asset weights must sum to a positive value.");
  }
  const weights = input.assets.map((a) => a.weight / rawWeightSum);

  const returnSeries: number[][] = [];
  const assetAssumptions = input.assets.map((asset, idx) => {
    const est = asset.candles && asset.candles.length >= 10 ? estimateFromCandles(asset.candles) : null;
    returnSeries.push(est?.logReturns ?? []);
    const annualDrift = asset.annualExpectedReturn ?? est?.annualDrift ?? 0.08;
    const annualVolatility = asset.annualVolatility ?? est?.annualVol ?? 0.35;
    return {
      symbol: asset.symbol,
      weight: round4(weights[idx]!),
      annualDrift: round4(annualDrift),
      annualVolatility: round4(annualVolatility),
      source: (
        asset.annualExpectedReturn !== undefined && asset.annualVolatility !== undefined
          ? "user_configured"
          : "historical_candles"
      ) as "historical_candles" | "user_configured",
    };
  });

  const corrMatrix = input.correlationMatrix ?? estimateEmpiricalCorrelation(returnSeries);
  const cholesky = validateAndDecomposeCorrelation(corrMatrix);

  const drifts = assetAssumptions.map((a) => a.annualDrift);
  const vols = assetAssumptions.map((a) => a.annualVolatility);

  const baseRun = simulatePathsCore({
    initialCapital: input.initialCapital,
    weights,
    drifts,
    vols,
    cholesky,
    horizonDays: input.horizonDays,
    numPaths: input.numPaths,
    seed: input.seed,
    collectBands: true,
  });

  const sortedTerminals = [...baseRun.terminalValues].sort((a, b) => a - b);
  const sortedDrawdowns = [...baseRun.maxDrawdownsPct].sort((a, b) => a - b);

  const medianTerminal = percentileSorted(sortedTerminals, 50);
  const meanTerminal =
    sortedTerminals.reduce((s, x) => s + x, 0) / sortedTerminals.length;
  const p5Terminal = percentileSorted(sortedTerminals, 5);
  const p1Terminal = percentileSorted(sortedTerminals, 1);

  const tailCount95 = Math.max(1, Math.floor(sortedTerminals.length * 0.05));
  const cvar95Value =
    sortedTerminals.slice(0, tailCount95).reduce((s, x) => s + x, 0) / tailCount95;

  const var95LossPct = Math.max(0, ((input.initialCapital - p5Terminal) / input.initialCapital) * 100);
  const var99LossPct = Math.max(0, ((input.initialCapital - p1Terminal) / input.initialCapital) * 100);
  const cvar95LossPct = Math.max(
    0,
    ((input.initialCapital - cvar95Value) / input.initialCapital) * 100
  );

  const gainCount = sortedTerminals.filter((v) => v > input.initialCapital).length;

  /* Histograms */
  const binCount = 20;
  const minVal = sortedTerminals[0]!;
  const maxVal = sortedTerminals[sortedTerminals.length - 1]!;
  const span = Math.max(1, maxVal - minVal);
  const step = span / binCount;
  const outcomeCounts = new Array<number>(binCount).fill(0);
  for (const v of sortedTerminals) {
    const b = Math.min(binCount - 1, Math.max(0, Math.floor((v - minVal) / step)));
    outcomeCounts[b]!++;
  }
  const outcomeHistogram = outcomeCounts.map((count, b) => ({
    binStart: round2(minVal + b * step),
    binEnd: round2(minVal + (b + 1) * step),
    count,
    frequencyPct: round2((count / sortedTerminals.length) * 100),
  }));

  const ddBins = 12;
  const maxDdObs = Math.max(5, sortedDrawdowns[sortedDrawdowns.length - 1]!);
  const ddStep = maxDdObs / ddBins;
  const ddCounts = new Array<number>(ddBins).fill(0);
  for (const d of sortedDrawdowns) {
    const b = Math.min(ddBins - 1, Math.max(0, Math.floor(d / ddStep)));
    ddCounts[b]!++;
  }
  const drawdownHistogram = ddCounts.map((count, b) => ({
    binStartPct: round2(b * ddStep),
    binEndPct: round2((b + 1) * ddStep),
    count,
    frequencyPct: round2((count / sortedDrawdowns.length) * 100),
  }));

  /* Stress tests */
  const stressTests: StressTestSummary[] = [
    {
      scenario: "baseline",
      label: "Baseline Historical Regime",
      medianTerminalValue: round2(medianTerminal),
      medianReturnPct: round2(((medianTerminal - input.initialCapital) / input.initialCapital) * 100),
      var95LossPct: round2(var95LossPct),
      cvar95LossPct: round2(cvar95LossPct),
      medianMaxDrawdownPct: round2(percentileSorted(sortedDrawdowns, 50)),
    },
  ];

  if (input.includeStressScenarios !== false) {
    const stressPaths = Math.min(1_500, input.numPaths);
    const stressConfigs: Array<{
      id: StressScenarioId;
      label: string;
      drifts: number[];
      vols: number[];
      corr: number[][];
    }> = [
      {
        id: "volatility_spike",
        label: "Volatility Doubling (2.0x Sigma)",
        drifts,
        vols: vols.map((v) => Math.min(3.0, v * 2.0)),
        corr: corrMatrix,
      },
      {
        id: "correlation_breakdown",
        label: "Liquidity Contagion (Corr -> 0.85)",
        drifts: drifts.map((d) => d - 0.12),
        vols: vols.map((v) => Math.min(3.0, v * 1.4)),
        corr: corrMatrix.map((row, i) => row.map((c, j) => (i === j ? 1 : Math.max(c, 0.85)))),
      },
      {
        id: "bear_drift",
        label: "Sustained Bear Drift (-25% Annual Drift)",
        drifts: drifts.map(() => -0.25),
        vols: vols.map((v) => Math.min(3.0, v * 1.3)),
        corr: corrMatrix,
      },
    ];

    for (const sc of stressConfigs) {
      const chol = validateAndDecomposeCorrelation(sc.corr);
      const run = simulatePathsCore({
        initialCapital: input.initialCapital,
        weights,
        drifts: sc.drifts,
        vols: sc.vols,
        cholesky: chol,
        horizonDays: input.horizonDays,
        numPaths: stressPaths,
        seed: input.seed + 101,
        collectBands: false,
      });
      const stTerm = [...run.terminalValues].sort((a, b) => a - b);
      const stDd = [...run.maxDrawdownsPct].sort((a, b) => a - b);
      const med = percentileSorted(stTerm, 50);
      const p5 = percentileSorted(stTerm, 5);
      const tailN = Math.max(1, Math.floor(stTerm.length * 0.05));
      const cvar = stTerm.slice(0, tailN).reduce((s, x) => s + x, 0) / tailN;

      stressTests.push({
        scenario: sc.id,
        label: sc.label,
        medianTerminalValue: round2(med),
        medianReturnPct: round2(((med - input.initialCapital) / input.initialCapital) * 100),
        var95LossPct: round2(Math.max(0, ((input.initialCapital - p5) / input.initialCapital) * 100)),
        cvar95LossPct: round2(
          Math.max(0, ((input.initialCapital - cvar) / input.initialCapital) * 100)
        ),
        medianMaxDrawdownPct: round2(percentileSorted(stDd, 50)),
      });
    }
  }

  return {
    engineVersion: QUANT_ENGINE_VERSION,
    seed: input.seed,
    initialCapital: round2(input.initialCapital),
    horizonDays: input.horizonDays,
    numPaths: input.numPaths,
    processingDurationMs: Math.round(performance.now() - startedAt),
    assetAssumptions,
    correlationMatrix: corrMatrix,
    medianTerminalValue: round2(medianTerminal),
    meanTerminalValue: round2(meanTerminal),
    medianReturnPct: round2(((medianTerminal - input.initialCapital) / input.initialCapital) * 100),
    probabilityOfGainPct: round2((gainCount / sortedTerminals.length) * 100),
    var95Value: round2(p5Terminal),
    var95LossPct: round2(var95LossPct),
    var99LossPct: round2(var99LossPct),
    expectedShortfall95Value: round2(cvar95Value),
    expectedShortfall95LossPct: round2(cvar95LossPct),
    medianMaxDrawdownPct: round2(percentileSorted(sortedDrawdowns, 50)),
    p95MaxDrawdownPct: round2(percentileSorted(sortedDrawdowns, 95)),
    percentileFan: baseRun.percentileFan,
    samplePaths: baseRun.samplePaths,
    outcomeHistogram,
    drawdownHistogram,
    stressTests,
    limitations: [
      "Simulated price paths use correlated Geometric Brownian Motion with Cholesky-factored Gaussian innovations and constant drift/volatility per scenario.",
      "Real financial markets exhibit fat tails, volatility clustering, and jump discontinuities that exceed Gaussian VaR under extreme stress.",
      "Monte Carlo scenarios represent hypothetical probability distributions, not directional market forecasts.",
    ],
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}
