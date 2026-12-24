import type { IndicatorConfig } from "@girnt/strategy-schema";
import type { NormalizedCandle } from "./types";

export function extractPriceSeries(
  candles: NormalizedCandle[],
  source: "close" | "open" | "high" | "low" | "volume"
): number[] {
  return candles.map((c) => c[source]);
}

export function calculateSMA(values: number[], period: number): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period < 1 || n < period) return out;

  let rollingSum = 0;
  for (let i = 0; i < n; i++) {
    rollingSum += values[i]!;
    if (i >= period) {
      rollingSum -= values[i - period]!;
    }
    if (i >= period - 1) {
      out[i] = rollingSum / period;
    }
  }
  return out;
}

export function calculateEMA(values: number[], period: number): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period < 1 || n < period) return out;

  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    seedSum += values[i]!;
  }
  let prevEma = seedSum / period;
  out[period - 1] = prevEma;

  const k = 2 / (period + 1);
  for (let i = period; i < n; i++) {
    prevEma = values[i]! * k + prevEma * (1 - k);
    out[i] = prevEma;
  }
  return out;
}

export function calculateRSI(values: number[], period = 14): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period < 1 || n <= period) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const delta = values[i]! - values[i - 1]!;
    if (delta >= 0) gainSum += delta;
    else lossSum -= delta;
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < n; i++) {
    const delta = values[i]! - values[i - 1]!;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export interface MacdOutput {
  macd: Array<number | null>;
  signal: Array<number | null>;
  histogram: Array<number | null>;
}

export function calculateMACD(
  values: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): MacdOutput {
  const n = values.length;
  const macd: Array<number | null> = new Array(n).fill(null);
  const signal: Array<number | null> = new Array(n).fill(null);
  const histogram: Array<number | null> = new Array(n).fill(null);

  const fastEma = calculateEMA(values, fastPeriod);
  const slowEma = calculateEMA(values, slowPeriod);

  const validMacdValues: number[] = [];
  const validIndices: number[] = [];

  for (let i = 0; i < n; i++) {
    const f = fastEma[i];
    const s = slowEma[i];
    if (f !== null && f !== undefined && s !== null && s !== undefined) {
      const m = f - s;
      macd[i] = m;
      validMacdValues.push(m);
      validIndices.push(i);
    }
  }

  const sigSeries = calculateEMA(validMacdValues, signalPeriod);
  for (let j = 0; j < validIndices.length; j++) {
    const idx = validIndices[j]!;
    const sig = sigSeries[j];
    if (sig !== null && sig !== undefined && macd[idx] !== null) {
      signal[idx] = sig;
      histogram[idx] = macd[idx]! - sig;
    }
  }

  return { macd, signal, histogram };
}

export interface BollingerBandsOutput {
  upper: Array<number | null>;
  middle: Array<number | null>;
  lower: Array<number | null>;
}

export function calculateBollingerBands(
  values: number[],
  period = 20,
  stdDevMultiplier = 2
): BollingerBandsOutput {
  const n = values.length;
  const middle = calculateSMA(values, period);
  const upper: Array<number | null> = new Array(n).fill(null);
  const lower: Array<number | null> = new Array(n).fill(null);

  for (let i = period - 1; i < n; i++) {
    const mean = middle[i];
    if (mean === null || mean === undefined) continue;
    let sumSq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = values[j]! - mean;
      sumSq += diff * diff;
    }
    const std = Math.sqrt(sumSq / period);
    upper[i] = mean + stdDevMultiplier * std;
    lower[i] = mean - stdDevMultiplier * std;
  }

  return { upper, middle, lower };
}

export function calculateMomentum(values: number[], period = 10): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period < 1 || n <= period) return out;

  for (let i = period; i < n; i++) {
    const prev = values[i - period]!;
    if (prev !== 0) {
      out[i] = ((values[i]! - prev) / prev) * 100;
    }
  }
  return out;
}

export function calculateATR(candles: NormalizedCandle[], period = 14): Array<number | null> {
  const n = candles.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period < 1 || n <= period) return out;

  const tr: number[] = new Array(n).fill(0);
  tr[0] = candles[0]!.high - candles[0]!.low;

  for (let i = 1; i < n; i++) {
    const c = candles[i]!;
    const prevClose = candles[i - 1]!.close;
    tr[i] = Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose)
    );
  }

  let atrSum = 0;
  for (let i = 1; i <= period; i++) {
    atrSum += tr[i]!;
  }
  let prevAtr = atrSum / period;
  out[period] = prevAtr;

  for (let i = period + 1; i < n; i++) {
    prevAtr = (prevAtr * (period - 1) + tr[i]!) / period;
    out[i] = prevAtr;
  }
  return out;
}

export function computeIndicatorSeries(
  candles: NormalizedCandle[],
  config: IndicatorConfig
): Array<number | null> {
  const sourceValues = extractPriceSeries(candles, config.source);

  switch (config.type) {
    case "SMA":
      return calculateSMA(sourceValues, config.period);
    case "EMA":
      return calculateEMA(sourceValues, config.period);
    case "RSI":
      return calculateRSI(sourceValues, config.period);
    case "Momentum":
      return calculateMomentum(sourceValues, config.period);
    case "ATR":
      return calculateATR(candles, config.period);
    case "Volume": {
      const vol = candles.map((c) => c.volume);
      return config.period <= 1 ? vol : calculateSMA(vol, config.period);
    }
    case "MACD": {
      const res = calculateMACD(
        sourceValues,
        config.fastPeriod ?? 12,
        config.slowPeriod ?? 26,
        config.signalPeriod ?? 9
      );
      if (config.outputComponent === "signal") return res.signal;
      if (config.outputComponent === "histogram") return res.histogram;
      return res.macd;
    }
    case "BollingerBands": {
      const bb = calculateBollingerBands(sourceValues, config.period, config.stdDev ?? 2);
      if (config.outputComponent === "upper") return bb.upper;
      if (config.outputComponent === "lower") return bb.lower;
      return bb.middle;
    }
  }
}
