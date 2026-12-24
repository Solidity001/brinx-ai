import { z } from "zod";

export const TimeframeSchema = z.enum(["1m", "5m", "15m", "1h", "4h", "1d"]);
export type Timeframe = z.infer<typeof TimeframeSchema>;

export const IndicatorTypeSchema = z.enum([
  "SMA",
  "EMA",
  "RSI",
  "MACD",
  "BollingerBands",
  "Momentum",
  "ATR",
  "Volume",
]);
export type IndicatorType = z.infer<typeof IndicatorTypeSchema>;

export const ComparisonOperatorSchema = z.enum([
  "gt",
  "lt",
  "crosses_above",
  "crosses_below",
  "eq",
  "pct_change",
]);
export type ComparisonOperator = z.infer<typeof ComparisonOperatorSchema>;

export const LogicalOperatorSchema = z.enum(["AND", "OR"]);
export type LogicalOperator = z.infer<typeof LogicalOperatorSchema>;

export const IndicatorConfigSchema = z.object({
  id: z.string().min(1).max(64),
  type: IndicatorTypeSchema,
  source: z.enum(["close", "open", "high", "low", "volume"]).default("close"),
  period: z.number().int().min(1).max(500).default(14),
  fastPeriod: z.number().int().min(1).max(250).optional(),
  slowPeriod: z.number().int().min(2).max(500).optional(),
  signalPeriod: z.number().int().min(1).max(100).optional(),
  stdDev: z.number().min(0.1).max(10).optional(),
  outputComponent: z
    .enum(["value", "macd", "signal", "histogram", "upper", "middle", "lower"])
    .default("value"),
});
export type IndicatorConfig = z.infer<typeof IndicatorConfigSchema>;

export const OperandSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("indicator"),
    indicatorId: z.string().min(1),
  }),
  z.object({
    kind: z.literal("price"),
    field: z.enum(["close", "open", "high", "low", "volume"]),
  }),
  z.object({
    kind: z.literal("constant"),
    value: z.number().finite(),
  }),
]);
export type Operand = z.infer<typeof OperandSchema>;

export const ConditionRuleSchema = z.object({
  id: z.string().min(1).max(64),
  left: OperandSchema,
  operator: ComparisonOperatorSchema,
  right: OperandSchema,
  lookbackBars: z.number().int().min(1).max(252).optional(),
});
export type ConditionRule = z.infer<typeof ConditionRuleSchema>;

export const ConditionGroupSchema = z.object({
  logicalOperator: LogicalOperatorSchema.default("AND"),
  rules: z.array(ConditionRuleSchema).min(1).max(12),
});
export type ConditionGroup = z.infer<typeof ConditionGroupSchema>;

export const PositionSizingSchema = z.object({
  mode: z.enum(["fixed_fraction", "volatility_target", "full_allocation"]).default("fixed_fraction"),
  fraction: z.number().min(0.01).max(1.0).default(0.95),
  targetAnnualVolPct: z.number().min(0.02).max(1.5).optional(),
});
export type PositionSizing = z.infer<typeof PositionSizingSchema>;

export const ParameterRangeSchema = z
  .object({
    id: z.string().min(1).max(64),
    label: z.string().min(1).max(80),
    target: z.enum(["indicator", "stop_loss", "take_profit", "condition_constant"]),
    refId: z.string().min(1).max(64),
    paramKey: z.enum([
      "period",
      "fastPeriod",
      "slowPeriod",
      "signalPeriod",
      "stdDev",
      "value",
      "stopLossPct",
      "takeProfitPct",
    ]),
    min: z.number().finite(),
    max: z.number().finite(),
    step: z.number().positive(),
  })
  .refine((r) => r.max >= r.min, {
    message: "Parameter range maximum must be greater than or equal to minimum.",
  });
export type ParameterRange = z.infer<typeof ParameterRangeSchema>;

export const RiskAssumptionsSchema = z.object({
  initialCapital: z.number().min(100).max(100_000_000).default(10_000),
  feeBps: z.number().min(0).max(500).default(10),
  slippageBps: z.number().min(0).max(500).default(5),
  executionTiming: z.enum(["next_open"]).default("next_open"),
  intrabarConflictRule: z.enum(["stop_loss_first"]).default("stop_loss_first"),
  benchmarkSymbol: z.string().min(1).max(24).default("SPY"),
});
export type RiskAssumptions = z.infer<typeof RiskAssumptionsSchema>;

export const StrategyDefinitionSchema = z
  .object({
    name: z.string().min(2).max(120),
    description: z.string().min(4).max(1200),
    assets: z.array(z.string().min(1).max(24)).min(1).max(10),
    timeframe: TimeframeSchema.default("1d"),
    indicators: z.array(IndicatorConfigSchema).min(1).max(16),
    entryConditions: ConditionGroupSchema,
    exitConditions: ConditionGroupSchema,
    positionSizing: PositionSizingSchema.default({
      mode: "fixed_fraction",
      fraction: 0.95,
    }),
    maxExposurePct: z.number().min(0.05).max(1.0).default(1.0),
    stopLossPct: z.number().min(0.002).max(0.75).nullable().default(0.05),
    takeProfitPct: z.number().min(0.005).max(5.0).nullable().default(0.15),
    parameterRanges: z.array(ParameterRangeSchema).max(6).default([]),
    riskAssumptions: RiskAssumptionsSchema.default({
      initialCapital: 10_000,
      feeBps: 10,
      slippageBps: 5,
      executionTiming: "next_open",
      intrabarConflictRule: "stop_loss_first",
      benchmarkSymbol: "SPY",
    }),
  })
  .superRefine((strategy, ctx) => {
    const indicatorIds = new Set(strategy.indicators.map((i) => i.id));
    if (indicatorIds.size !== strategy.indicators.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Duplicate indicator IDs are not permitted.",
        path: ["indicators"],
      });
    }

    const checkGroup = (group: ConditionGroup, pathKey: "entryConditions" | "exitConditions") => {
      for (const rule of group.rules) {
        if (rule.left.kind === "indicator" && !indicatorIds.has(rule.left.indicatorId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Unknown indicator reference '${rule.left.indicatorId}' in ${pathKey}.`,
            path: [pathKey],
          });
        }
        if (rule.right.kind === "indicator" && !indicatorIds.has(rule.right.indicatorId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Unknown indicator reference '${rule.right.indicatorId}' in ${pathKey}.`,
            path: [pathKey],
          });
        }
      }
    };

    checkGroup(strategy.entryConditions, "entryConditions");
    checkGroup(strategy.exitConditions, "exitConditions");
  });

export type StrategyDefinition = z.infer<typeof StrategyDefinitionSchema>;

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value !== null && typeof value === "object") {
    const sortedKeys = Object.keys(value as Record<string, unknown>).sort();
    const result: Record<string, unknown> = {};
    for (const k of sortedKeys) {
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) {
        result[k] = canonicalizeValue(v);
      }
    }
    return result;
  }
  return value;
}

export function canonicalizeStrategyJson(definition: StrategyDefinition): string {
  const parsed = StrategyDefinitionSchema.parse(definition);
  return JSON.stringify(canonicalizeValue(parsed));
}

export async function computeHashHex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function computeStrategyDefinitionHash(definition: StrategyDefinition): Promise<string> {
  return computeHashHex(canonicalizeStrategyJson(definition));
}

export function formatRuleSummary(rule: ConditionRule): string {
  const fmtOp = (op: Operand): string => {
    if (op.kind === "indicator") return op.indicatorId;
    if (op.kind === "price") return `Price.${op.field}`;
    return String(op.value);
  };
  const opMap: Record<ComparisonOperator, string> = {
    gt: ">",
    lt: "<",
    crosses_above: "crosses above",
    crosses_below: "crosses below",
    eq: "=",
    pct_change: `% change (${rule.lookbackBars ?? 1} bars) >`,
  };
  return `${fmtOp(rule.left)} ${opMap[rule.operator]} ${fmtOp(rule.right)}`;
}

export function createStarterStrategy(asset = "BTC/USD"): StrategyDefinition {
  const isCrypto = asset.includes("/");
  return {
    name: `${asset} Dual EMA & RSI Momentum`,
    description: `Long-only trend-following strategy on ${asset} entering when fast EMA crosses above slow EMA with constructive RSI momentum, exiting on trend reversal or RSI exhaustion.`,
    assets: [asset],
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
          right: { kind: "constant", value: 78 },
        },
      ],
    },
    positionSizing: {
      mode: "fixed_fraction",
      fraction: 0.95,
    },
    maxExposurePct: 1.0,
    stopLossPct: 0.06,
    takeProfitPct: 0.18,
    parameterRanges: [
      {
        id: "range_ema_fast",
        label: "Fast EMA Period",
        target: "indicator",
        refId: "ema_fast",
        paramKey: "period",
        min: 8,
        max: 24,
        step: 4,
      },
      {
        id: "range_ema_slow",
        label: "Slow EMA Period",
        target: "indicator",
        refId: "ema_slow",
        paramKey: "period",
        min: 28,
        max: 68,
        step: 10,
      },
      {
        id: "range_stop_loss",
        label: "Stop Loss",
        target: "stop_loss",
        refId: "stop_loss",
        paramKey: "stopLossPct",
        min: 0.03,
        max: 0.09,
        step: 0.03,
      },
    ],
    riskAssumptions: {
      initialCapital: 10_000,
      feeBps: 10,
      slippageBps: 5,
      executionTiming: "next_open",
      intrabarConflictRule: "stop_loss_first",
      benchmarkSymbol: isCrypto ? "BTC/USD" : "SPY",
    },
  };
}

export * from "./marketplace";
