import { z } from "zod";
import {
  StrategyDefinitionSchema,
  type StrategyDefinition,
} from "./index";

export const MarketplaceRegimeSchema = z.enum([
  "stock_token_alpha",
  "momentum",
  "volatility_breakout",
  "mean_reversion",
  "macro_rotation",
]);
export type MarketplaceRegime = z.infer<typeof MarketplaceRegimeSchema>;

export const MarketplaceAssetClassSchema = z.enum([
  "stock_token",
  "crypto",
  "etf",
]);
export type MarketplaceAssetClass = z.infer<typeof MarketplaceAssetClassSchema>;

export interface MarketplaceRegimeMeta {
  id: MarketplaceRegime;
  label: string;
  shortLabel: string;
  description: string;
}

export const MARKETPLACE_REGIMES: MarketplaceRegimeMeta[] = [
  {
    id: "stock_token_alpha",
    label: "Robinhood Stock Tokens",
    shortLabel: "Stock Tokens",
    description:
      "Strategies calibrated for tokenized US equities on Robinhood Chain (Chain ID 4663) with split-aware price tracking.",
  },
  {
    id: "momentum",
    label: "Momentum & Trend",
    shortLabel: "Momentum",
    description:
      "Directional trend-following systems capturing multi-week impulse moves with strict next-open execution.",
  },
  {
    id: "volatility_breakout",
    label: "Volatility Breakout",
    shortLabel: "Breakout",
    description:
      "Range compression and band-expansion rules targeting high-velocity regime transitions.",
  },
  {
    id: "mean_reversion",
    label: "Mean Reversion",
    shortLabel: "Mean Reversion",
    description:
      "Statistical pullback entries buying extreme oversold deviations inside broader liquid regimes.",
  },
  {
    id: "macro_rotation",
    label: "ETF & Macro Regime",
    shortLabel: "Macro ETF",
    description:
      "Low-turnover index regime filters designed to compound secular uptrends while stepping aside in drawdowns.",
  },
];

export const FEATURED_STOCK_TOKEN_SYMBOLS = [
  "NVDA",
  "HOOD",
  "TSLA",
  "AMD",
  "COIN",
  "AAPL",
  "MSFT",
  "META",
] as const;

export interface MarketplaceTemplateSeed {
  slug: string;
  regime: MarketplaceRegime;
  assetClass: MarketplaceAssetClass;
  primarySymbol: string;
  compatibleSymbols: string[];
  tags: string[];
  authorName: string;
  authorTier: "BRINX Research" | "Researcher" | "Strategist" | "Autonomous Desk";
  featured: boolean;
  definition: StrategyDefinition;
}

const RAW_TEMPLATES: MarketplaceTemplateSeed[] = [
  {
    slug: "nvda-stock-token-volatility-breakout",
    regime: "stock_token_alpha",
    assetClass: "stock_token",
    primarySymbol: "NVDA",
    compatibleSymbols: ["NVDA", "AMD", "TSLA", "MSFT", "META"],
    tags: ["Robinhood Stock Token", "Bollinger Breakout", "AI Semis"],
    authorName: "BRINX Quant Desk",
    authorTier: "BRINX Research",
    featured: true,
    definition: {
      name: "NVDA Stock Token Volatility Breakout",
      description:
        "Captures upper Bollinger Band breakouts on NVDA Stock Token when 14-period RSI confirms institutional momentum above 54, exiting on middle-band loss or volatility stop.",
      assets: ["NVDA"],
      timeframe: "1d",
      indicators: [
        {
          id: "bb_upper",
          type: "BollingerBands",
          source: "close",
          period: 20,
          stdDev: 1.9,
          outputComponent: "upper",
        },
        {
          id: "bb_mid",
          type: "BollingerBands",
          source: "close",
          period: 20,
          stdDev: 1.9,
          outputComponent: "middle",
        },
        {
          id: "rsi_14",
          type: "RSI",
          source: "close",
          period: 14,
          outputComponent: "value",
        },
      ],
      entryConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "entry_bb_break",
            left: { kind: "price", field: "close" },
            operator: "gt",
            right: { kind: "indicator", indicatorId: "bb_upper" },
          },
          {
            id: "entry_rsi_confirm",
            left: { kind: "indicator", indicatorId: "rsi_14" },
            operator: "gt",
            right: { kind: "constant", value: 54 },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "exit_mid_cross",
            left: { kind: "price", field: "close" },
            operator: "crosses_below",
            right: { kind: "indicator", indicatorId: "bb_mid" },
          },
          {
            id: "exit_rsi_heat",
            left: { kind: "indicator", indicatorId: "rsi_14" },
            operator: "gt",
            right: { kind: "constant", value: 82 },
          },
        ],
      },
      positionSizing: { mode: "fixed_fraction", fraction: 0.95 },
      maxExposurePct: 1.0,
      stopLossPct: 0.065,
      takeProfitPct: 0.24,
      parameterRanges: [
        {
          id: "range_bb_period",
          label: "Bollinger Period",
          target: "indicator",
          refId: "bb_upper",
          paramKey: "period",
          min: 14,
          max: 26,
          step: 4,
        },
        {
          id: "range_stop",
          label: "Stop Loss",
          target: "stop_loss",
          refId: "stop_loss",
          paramKey: "stopLossPct",
          min: 0.04,
          max: 0.09,
          step: 0.025,
        },
      ],
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 8,
        slippageBps: 5,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "SPY",
      },
    },
  },
  {
    slug: "hood-stock-token-dual-ema-regime",
    regime: "stock_token_alpha",
    assetClass: "stock_token",
    primarySymbol: "HOOD",
    compatibleSymbols: ["HOOD", "COIN", "NVDA", "META", "AAPL"],
    tags: ["Robinhood Stock Token", "Dual EMA", "Fintech Beta"],
    authorName: "BRINX Quant Desk",
    authorTier: "BRINX Research",
    featured: true,
    definition: {
      name: "HOOD Stock Token Dual-EMA Impulse",
      description:
        "Follows high-beta Robinhood Stock Token trends when 10-bar EMA leads 30-bar EMA and MACD histogram stays positive, closing on trend loss or profit target.",
      assets: ["HOOD"],
      timeframe: "1d",
      indicators: [
        {
          id: "ema_fast",
          type: "EMA",
          source: "close",
          period: 10,
          outputComponent: "value",
        },
        {
          id: "ema_slow",
          type: "EMA",
          source: "close",
          period: 30,
          outputComponent: "value",
        },
        {
          id: "macd_hist",
          type: "MACD",
          source: "close",
          period: 26,
          fastPeriod: 12,
          slowPeriod: 26,
          signalPeriod: 9,
          outputComponent: "histogram",
        },
      ],
      entryConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "entry_ema_align",
            left: { kind: "indicator", indicatorId: "ema_fast" },
            operator: "gt",
            right: { kind: "indicator", indicatorId: "ema_slow" },
          },
          {
            id: "entry_macd_pos",
            left: { kind: "indicator", indicatorId: "macd_hist" },
            operator: "gt",
            right: { kind: "constant", value: 0 },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "exit_ema_break",
            left: { kind: "indicator", indicatorId: "ema_fast" },
            operator: "crosses_below",
            right: { kind: "indicator", indicatorId: "ema_slow" },
          },
        ],
      },
      positionSizing: { mode: "fixed_fraction", fraction: 0.92 },
      maxExposurePct: 1.0,
      stopLossPct: 0.07,
      takeProfitPct: 0.28,
      parameterRanges: [
        {
          id: "range_fast_ema",
          label: "Fast EMA",
          target: "indicator",
          refId: "ema_fast",
          paramKey: "period",
          min: 8,
          max: 16,
          step: 4,
        },
        {
          id: "range_slow_ema",
          label: "Slow EMA",
          target: "indicator",
          refId: "ema_slow",
          paramKey: "period",
          min: 24,
          max: 44,
          step: 10,
        },
      ],
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 8,
        slippageBps: 5,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "SPY",
      },
    },
  },
  {
    slug: "tsla-stock-token-bollinger-reversion",
    regime: "mean_reversion",
    assetClass: "stock_token",
    primarySymbol: "TSLA",
    compatibleSymbols: ["TSLA", "AAPL", "AMZN", "GOOGL", "META"],
    tags: ["Robinhood Stock Token", "Mean Reversion", "Oversold Bounce"],
    authorName: "BRINX Quant Desk",
    authorTier: "BRINX Research",
    featured: true,
    definition: {
      name: "TSLA Stock Token Oversold Reversion",
      description:
        "Buys statistical oversold dislocations on TSLA Stock Token when price closes near lower Bollinger envelope or 14-day RSI drops under 36, exiting into mean recovery.",
      assets: ["TSLA"],
      timeframe: "1d",
      indicators: [
        {
          id: "bb_lower",
          type: "BollingerBands",
          source: "close",
          period: 20,
          stdDev: 2.0,
          outputComponent: "lower",
        },
        {
          id: "bb_mid",
          type: "BollingerBands",
          source: "close",
          period: 20,
          stdDev: 2.0,
          outputComponent: "middle",
        },
        {
          id: "rsi_14",
          type: "RSI",
          source: "close",
          period: 14,
          outputComponent: "value",
        },
      ],
      entryConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "entry_below_lower",
            left: { kind: "price", field: "close" },
            operator: "lt",
            right: { kind: "indicator", indicatorId: "bb_lower" },
          },
          {
            id: "entry_rsi_oversold",
            left: { kind: "indicator", indicatorId: "rsi_14" },
            operator: "lt",
            right: { kind: "constant", value: 36 },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "exit_above_mid",
            left: { kind: "price", field: "close" },
            operator: "crosses_above",
            right: { kind: "indicator", indicatorId: "bb_mid" },
          },
          {
            id: "exit_rsi_recovered",
            left: { kind: "indicator", indicatorId: "rsi_14" },
            operator: "gt",
            right: { kind: "constant", value: 62 },
          },
        ],
      },
      positionSizing: { mode: "fixed_fraction", fraction: 0.85 },
      maxExposurePct: 0.9,
      stopLossPct: 0.075,
      takeProfitPct: 0.16,
      parameterRanges: [
        {
          id: "range_rsi_period",
          label: "RSI Period",
          target: "indicator",
          refId: "rsi_14",
          paramKey: "period",
          min: 10,
          max: 18,
          step: 4,
        },
      ],
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 8,
        slippageBps: 6,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "QQQ",
      },
    },
  },
  {
    slug: "amd-semis-vol-target-momentum",
    regime: "stock_token_alpha",
    assetClass: "stock_token",
    primarySymbol: "AMD",
    compatibleSymbols: ["AMD", "NVDA", "MSFT", "AAPL", "GOOGL"],
    tags: ["Robinhood Stock Token", "Vol Targeting", "Semiconductors"],
    authorName: "BRINX Quant Desk",
    authorTier: "BRINX Research",
    featured: false,
    definition: {
      name: "AMD Semiconductor Vol-Targeted Trend",
      description:
        "Combines a 50-day SMA structural filter with 12-bar rate-of-change momentum and volatility-targeted sizing (28% annualized target vol) for semiconductor Stock Tokens.",
      assets: ["AMD"],
      timeframe: "1d",
      indicators: [
        {
          id: "sma_50",
          type: "SMA",
          source: "close",
          period: 50,
          outputComponent: "value",
        },
        {
          id: "mom_12",
          type: "Momentum",
          source: "close",
          period: 12,
          outputComponent: "value",
        },
        {
          id: "rsi_14",
          type: "RSI",
          source: "close",
          period: 14,
          outputComponent: "value",
        },
      ],
      entryConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "entry_above_sma50",
            left: { kind: "price", field: "close" },
            operator: "gt",
            right: { kind: "indicator", indicatorId: "sma_50" },
          },
          {
            id: "entry_pos_mom",
            left: { kind: "indicator", indicatorId: "mom_12" },
            operator: "gt",
            right: { kind: "constant", value: 0 },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "exit_lose_sma50",
            left: { kind: "price", field: "close" },
            operator: "crosses_below",
            right: { kind: "indicator", indicatorId: "sma_50" },
          },
          {
            id: "exit_rsi_exhaust",
            left: { kind: "indicator", indicatorId: "rsi_14" },
            operator: "gt",
            right: { kind: "constant", value: 79 },
          },
        ],
      },
      positionSizing: {
        mode: "volatility_target",
        fraction: 0.9,
        targetAnnualVolPct: 0.28,
      },
      maxExposurePct: 1.0,
      stopLossPct: 0.06,
      takeProfitPct: 0.22,
      parameterRanges: [
        {
          id: "range_sma",
          label: "Trend SMA Period",
          target: "indicator",
          refId: "sma_50",
          paramKey: "period",
          min: 35,
          max: 65,
          step: 15,
        },
      ],
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 8,
        slippageBps: 5,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "QQQ",
      },
    },
  },
  {
    slug: "coin-onchain-beta-momentum",
    regime: "momentum",
    assetClass: "stock_token",
    primarySymbol: "COIN",
    compatibleSymbols: ["COIN", "HOOD", "NVDA", "TSLA", "BTC/USD"],
    tags: ["Robinhood Stock Token", "Crypto Equity Proxy", "EMA Crossover"],
    authorName: "BRINX Quant Desk",
    authorTier: "BRINX Research",
    featured: false,
    definition: {
      name: "COIN Onchain Beta Momentum",
      description:
        "Captures high-beta crypto equity proxy cycles on COIN Stock Token using 8/24 EMA alignment and 10-day positive momentum, stepping to cash during prolonged crypto drawdowns.",
      assets: ["COIN"],
      timeframe: "1d",
      indicators: [
        {
          id: "ema_8",
          type: "EMA",
          source: "close",
          period: 8,
          outputComponent: "value",
        },
        {
          id: "ema_24",
          type: "EMA",
          source: "close",
          period: 24,
          outputComponent: "value",
        },
        {
          id: "mom_10",
          type: "Momentum",
          source: "close",
          period: 10,
          outputComponent: "value",
        },
      ],
      entryConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "entry_ema",
            left: { kind: "indicator", indicatorId: "ema_8" },
            operator: "gt",
            right: { kind: "indicator", indicatorId: "ema_24" },
          },
          {
            id: "entry_mom",
            left: { kind: "indicator", indicatorId: "mom_10" },
            operator: "gt",
            right: { kind: "constant", value: 0 },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "exit_cross_down",
            left: { kind: "indicator", indicatorId: "ema_8" },
            operator: "crosses_below",
            right: { kind: "indicator", indicatorId: "ema_24" },
          },
        ],
      },
      positionSizing: { mode: "fixed_fraction", fraction: 0.9 },
      maxExposurePct: 1.0,
      stopLossPct: 0.08,
      takeProfitPct: 0.3,
      parameterRanges: [
        {
          id: "range_ema24",
          label: "Slow EMA Period",
          target: "indicator",
          refId: "ema_24",
          paramKey: "period",
          min: 18,
          max: 34,
          step: 8,
        },
      ],
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 10,
        slippageBps: 6,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "SPY",
      },
    },
  },
  {
    slug: "btc-institutional-ema-trend",
    regime: "momentum",
    assetClass: "crypto",
    primarySymbol: "BTC/USD",
    compatibleSymbols: ["BTC/USD", "ETH/USD", "SOL/USD", "LINK/USD", "AVAX/USD"],
    tags: ["24/7 Crypto", "Trend Following", "Causal Next-Open"],
    authorName: "BRINX Quant Desk",
    authorTier: "BRINX Research",
    featured: true,
    definition: {
      name: "BTC Institutional Dual-EMA & RSI Trend",
      description:
        "Systematic 24/7 trend model entering when 12-day EMA leads 34-day EMA with RSI > 52 confirmation, designed to ride macro crypto expansions while cutting bear reversals.",
      assets: ["BTC/USD"],
      timeframe: "1d",
      indicators: [
        {
          id: "ema_fast",
          type: "EMA",
          source: "close",
          period: 12,
          outputComponent: "value",
        },
        {
          id: "ema_slow",
          type: "EMA",
          source: "close",
          period: 34,
          outputComponent: "value",
        },
        {
          id: "rsi_14",
          type: "RSI",
          source: "close",
          period: 14,
          outputComponent: "value",
        },
      ],
      entryConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "entry_trend",
            left: { kind: "indicator", indicatorId: "ema_fast" },
            operator: "gt",
            right: { kind: "indicator", indicatorId: "ema_slow" },
          },
          {
            id: "entry_rsi",
            left: { kind: "indicator", indicatorId: "rsi_14" },
            operator: "gt",
            right: { kind: "constant", value: 52 },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "exit_cross",
            left: { kind: "indicator", indicatorId: "ema_fast" },
            operator: "crosses_below",
            right: { kind: "indicator", indicatorId: "ema_slow" },
          },
          {
            id: "exit_overbought",
            left: { kind: "indicator", indicatorId: "rsi_14" },
            operator: "gt",
            right: { kind: "constant", value: 80 },
          },
        ],
      },
      positionSizing: { mode: "fixed_fraction", fraction: 0.95 },
      maxExposurePct: 1.0,
      stopLossPct: 0.06,
      takeProfitPct: 0.25,
      parameterRanges: [
        {
          id: "range_fast",
          label: "Fast EMA",
          target: "indicator",
          refId: "ema_fast",
          paramKey: "period",
          min: 8,
          max: 20,
          step: 4,
        },
        {
          id: "range_slow",
          label: "Slow EMA",
          target: "indicator",
          refId: "ema_slow",
          paramKey: "period",
          min: 26,
          max: 50,
          step: 8,
        },
      ],
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 10,
        slippageBps: 5,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "BTC/USD",
      },
    },
  },
  {
    slug: "sol-volatility-squeeze-expansion",
    regime: "volatility_breakout",
    assetClass: "crypto",
    primarySymbol: "SOL/USD",
    compatibleSymbols: ["SOL/USD", "AVAX/USD", "ETH/USD", "DOGE/USD", "XRP/USD"],
    tags: ["Volatility Squeeze", "High Beta L1", "4H Intraday"],
    authorName: "BRINX Quant Desk",
    authorTier: "BRINX Research",
    featured: false,
    definition: {
      name: "SOL Volatility Squeeze Breakout",
      description:
        "Enters 4-hour range expansions on SOL/USD when price clears the 20-period upper Bollinger Band alongside positive 10-bar momentum, with disciplined 5.5% downside protection.",
      assets: ["SOL/USD"],
      timeframe: "4h",
      indicators: [
        {
          id: "bb_up",
          type: "BollingerBands",
          source: "close",
          period: 20,
          stdDev: 2.0,
          outputComponent: "upper",
        },
        {
          id: "bb_mid",
          type: "BollingerBands",
          source: "close",
          period: 20,
          stdDev: 2.0,
          outputComponent: "middle",
        },
        {
          id: "mom_10",
          type: "Momentum",
          source: "close",
          period: 10,
          outputComponent: "value",
        },
      ],
      entryConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "entry_squeeze_break",
            left: { kind: "price", field: "close" },
            operator: "gt",
            right: { kind: "indicator", indicatorId: "bb_up" },
          },
          {
            id: "entry_mom_pos",
            left: { kind: "indicator", indicatorId: "mom_10" },
            operator: "gt",
            right: { kind: "constant", value: 0 },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "exit_below_mid",
            left: { kind: "price", field: "close" },
            operator: "crosses_below",
            right: { kind: "indicator", indicatorId: "bb_mid" },
          },
        ],
      },
      positionSizing: { mode: "fixed_fraction", fraction: 0.9 },
      maxExposurePct: 1.0,
      stopLossPct: 0.055,
      takeProfitPct: 0.22,
      parameterRanges: [
        {
          id: "range_stddev",
          label: "Band StdDev",
          target: "indicator",
          refId: "bb_up",
          paramKey: "stdDev",
          min: 1.6,
          max: 2.4,
          step: 0.4,
        },
      ],
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 10,
        slippageBps: 6,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "BTC/USD",
      },
    },
  },
  {
    slug: "eth-oversold-mean-reversion",
    regime: "mean_reversion",
    assetClass: "crypto",
    primarySymbol: "ETH/USD",
    compatibleSymbols: ["ETH/USD", "BTC/USD", "LINK/USD", "LTC/USD", "SOL/USD"],
    tags: ["Mean Reversion", "4H Liquidity", "RSI + Bollinger"],
    authorName: "BRINX Quant Desk",
    authorTier: "BRINX Research",
    featured: false,
    definition: {
      name: "ETH 4H Oversold Mean Reversion",
      description:
        "Accumulates liquid ETH/USD washouts when price pierces the 20-bar lower Bollinger Band or 14-period RSI dips below 32, taking profits into the 20-bar mean.",
      assets: ["ETH/USD"],
      timeframe: "4h",
      indicators: [
        {
          id: "bb_low",
          type: "BollingerBands",
          source: "close",
          period: 20,
          stdDev: 2.0,
          outputComponent: "lower",
        },
        {
          id: "bb_mid",
          type: "BollingerBands",
          source: "close",
          period: 20,
          stdDev: 2.0,
          outputComponent: "middle",
        },
        {
          id: "rsi_14",
          type: "RSI",
          source: "close",
          period: 14,
          outputComponent: "value",
        },
      ],
      entryConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "entry_band_pierce",
            left: { kind: "price", field: "close" },
            operator: "lt",
            right: { kind: "indicator", indicatorId: "bb_low" },
          },
          {
            id: "entry_rsi_washout",
            left: { kind: "indicator", indicatorId: "rsi_14" },
            operator: "lt",
            right: { kind: "constant", value: 32 },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "exit_mean_revert",
            left: { kind: "price", field: "close" },
            operator: "crosses_above",
            right: { kind: "indicator", indicatorId: "bb_mid" },
          },
          {
            id: "exit_rsi_norm",
            left: { kind: "indicator", indicatorId: "rsi_14" },
            operator: "gt",
            right: { kind: "constant", value: 60 },
          },
        ],
      },
      positionSizing: { mode: "fixed_fraction", fraction: 0.9 },
      maxExposurePct: 1.0,
      stopLossPct: 0.055,
      takeProfitPct: 0.14,
      parameterRanges: [
        {
          id: "range_eth_rsi",
          label: "RSI Period",
          target: "indicator",
          refId: "rsi_14",
          paramKey: "period",
          min: 10,
          max: 18,
          step: 4,
        },
      ],
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 10,
        slippageBps: 5,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "BTC/USD",
      },
    },
  },
  {
    slug: "qqq-secular-regime-compounder",
    regime: "macro_rotation",
    assetClass: "etf",
    primarySymbol: "QQQ",
    compatibleSymbols: ["QQQ", "SPY", "IWM", "DIA", "MSFT"],
    tags: ["Macro Regime", "Low Turnover", "Index ETF"],
    authorName: "BRINX Quant Desk",
    authorTier: "BRINX Research",
    featured: true,
    definition: {
      name: "QQQ Macro Regime Compounder",
      description:
        "Maintains long Nasdaq-100 exposure when price trades above its 80-day SMA and 18-day EMA leads 45-day EMA, rotating to cash during sustained macro tightening regimes.",
      assets: ["QQQ"],
      timeframe: "1d",
      indicators: [
        {
          id: "sma_80",
          type: "SMA",
          source: "close",
          period: 80,
          outputComponent: "value",
        },
        {
          id: "ema_18",
          type: "EMA",
          source: "close",
          period: 18,
          outputComponent: "value",
        },
        {
          id: "ema_45",
          type: "EMA",
          source: "close",
          period: 45,
          outputComponent: "value",
        },
      ],
      entryConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "entry_macro_filter",
            left: { kind: "price", field: "close" },
            operator: "gt",
            right: { kind: "indicator", indicatorId: "sma_80" },
          },
          {
            id: "entry_ema_stack",
            left: { kind: "indicator", indicatorId: "ema_18" },
            operator: "gt",
            right: { kind: "indicator", indicatorId: "ema_45" },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "exit_ema_flip",
            left: { kind: "indicator", indicatorId: "ema_18" },
            operator: "crosses_below",
            right: { kind: "indicator", indicatorId: "ema_45" },
          },
        ],
      },
      positionSizing: { mode: "fixed_fraction", fraction: 0.98 },
      maxExposurePct: 1.0,
      stopLossPct: 0.055,
      takeProfitPct: 0.25,
      parameterRanges: [
        {
          id: "range_macro_sma",
          label: "Macro SMA",
          target: "indicator",
          refId: "sma_80",
          paramKey: "period",
          min: 60,
          max: 120,
          step: 20,
        },
      ],
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 5,
        slippageBps: 3,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "SPY",
      },
    },
  },
  {
    slug: "spy-uptrend-tactical-pullback",
    regime: "macro_rotation",
    assetClass: "etf",
    primarySymbol: "SPY",
    compatibleSymbols: ["SPY", "QQQ", "DIA", "IWM", "AAPL"],
    tags: ["Index Pullback", "RSI(7) Dip", "High Win Rate"],
    authorName: "BRINX Quant Desk",
    authorTier: "BRINX Research",
    featured: false,
    definition: {
      name: "SPY Structural Uptrend Pullback Buyer",
      description:
        "Buys short-horizon tactical pullbacks (7-day RSI under 40) strictly when S&P 500 trades above its 100-day moving average, harvesting mean-reversion rebounds.",
      assets: ["SPY"],
      timeframe: "1d",
      indicators: [
        {
          id: "sma_100",
          type: "SMA",
          source: "close",
          period: 100,
          outputComponent: "value",
        },
        {
          id: "rsi_7",
          type: "RSI",
          source: "close",
          period: 7,
          outputComponent: "value",
        },
      ],
      entryConditions: {
        logicalOperator: "AND",
        rules: [
          {
            id: "entry_uptrend",
            left: { kind: "price", field: "close" },
            operator: "gt",
            right: { kind: "indicator", indicatorId: "sma_100" },
          },
          {
            id: "entry_tactical_dip",
            left: { kind: "indicator", indicatorId: "rsi_7" },
            operator: "lt",
            right: { kind: "constant", value: 40 },
          },
        ],
      },
      exitConditions: {
        logicalOperator: "OR",
        rules: [
          {
            id: "exit_rsi_rebound",
            left: { kind: "indicator", indicatorId: "rsi_7" },
            operator: "gt",
            right: { kind: "constant", value: 68 },
          },
          {
            id: "exit_regime_break",
            left: { kind: "price", field: "close" },
            operator: "crosses_below",
            right: { kind: "indicator", indicatorId: "sma_100" },
          },
        ],
      },
      positionSizing: { mode: "fixed_fraction", fraction: 0.95 },
      maxExposurePct: 1.0,
      stopLossPct: 0.045,
      takeProfitPct: 0.1,
      parameterRanges: [
        {
          id: "range_rsi7",
          label: "Tactical RSI Period",
          target: "indicator",
          refId: "rsi_7",
          paramKey: "period",
          min: 5,
          max: 11,
          step: 2,
        },
      ],
      riskAssumptions: {
        initialCapital: 10_000,
        feeBps: 5,
        slippageBps: 3,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: "SPY",
      },
    },
  },
];

export const VERIFIED_MARKETPLACE_TEMPLATES: MarketplaceTemplateSeed[] =
  RAW_TEMPLATES;

export function cloneTemplateForSymbol(
  definition: StrategyDefinition,
  symbol: string
): StrategyDefinition {
  const clean = symbol.trim().toUpperCase();
  const isCrypto = clean.includes("/");
  const cloned: StrategyDefinition = structuredClone(definition);
  cloned.assets = [clean];
  cloned.riskAssumptions = {
    ...cloned.riskAssumptions,
    benchmarkSymbol: isCrypto ? "BTC/USD" : "SPY",
  };
  return StrategyDefinitionSchema.parse(cloned);
}
