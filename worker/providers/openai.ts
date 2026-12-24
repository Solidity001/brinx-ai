import {
  StrategyDefinitionSchema,
  type ParameterRange,
  type StrategyDefinition,
  type Timeframe,
} from "@girnt/strategy-schema";
import type {
  BacktestResult,
  MonteCarloResult,
  OptimizationResult,
  PortfolioAnalysisResult,
} from "@girnt/quant-engine";
import type { WorkerEnv } from "../types";
import { ProviderConfigurationError, type MarketAssetSummary } from "./market-data";

export interface ResearchExplanation {
  headline: string;
  summary: string;
  keyObservations: string[];
  riskConsiderations: string[];
  suggestedNextSteps: string[];
  providerModel: string;
}

export interface GirntIntelligenceProvider {
  isConfigured(): boolean;
  generateStrategy(params: {
    prompt: string;
    preferredAssets?: string[];
    timeframe?: Timeframe;
    initialCapital?: number;
  }): Promise<{ strategy: StrategyDefinition; rationale: string; model: string }>;
  refineStrategy(params: {
    currentStrategy: StrategyDefinition;
    instruction: string;
  }): Promise<{ strategy: StrategyDefinition; rationale: string; model: string }>;
  analyzeAsset(params: {
    asset: MarketAssetSummary;
    recentCandlesSummary?: {
      barCount: number;
      startPrice: number;
      endPrice: number;
      periodReturnPct: number;
      highPrice: number;
      lowPrice: number;
    };
  }): Promise<ResearchExplanation>;
  suggestExperiment(params: { prompt: string }): Promise<{
    recommendedModule: "lab" | "backtest" | "optimizer" | "simulation" | "portfolio";
    hypothesis: string;
    suggestedAssets: string[];
    rationale: string;
  }>;
  suggestParameterRanges(params: {
    strategy: StrategyDefinition;
  }): Promise<{ ranges: ParameterRange[]; rationale: string }>;
  explainBacktest(params: {
    strategy: StrategyDefinition;
    result: BacktestResult;
  }): Promise<ResearchExplanation>;
  explainOptimization(params: {
    strategy: StrategyDefinition;
    result: OptimizationResult;
  }): Promise<ResearchExplanation>;
  explainSimulation(params: { result: MonteCarloResult }): Promise<ResearchExplanation>;
  analyzePortfolio(params: { result: PortfolioAnalysisResult }): Promise<ResearchExplanation>;
  generateResearchReport(params: {
    title: string;
    context: Record<string, unknown>;
  }): Promise<ResearchExplanation>;
}

function sanitizeUserPrompt(raw: string): string {
  let cleaned = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    const isUnsafeCtrl =
      (code >= 0 && code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31);
    cleaned += isUnsafeCtrl ? " " : raw[i];
  }
  return cleaned.trim().slice(0, 2000);
}

const EXPLANATION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "headline",
    "summary",
    "keyObservations",
    "riskConsiderations",
    "suggestedNextSteps",
  ],
  properties: {
    headline: { type: "string" },
    summary: { type: "string" },
    keyObservations: { type: "array", items: { type: "string" } },
    riskConsiderations: { type: "array", items: { type: "string" } },
    suggestedNextSteps: { type: "array", items: { type: "string" } },
  },
};

const STRATEGY_GENERATION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["rationale", "strategy"],
  properties: {
    rationale: { type: "string" },
    strategy: {
      type: "object",
      additionalProperties: false,
      required: [
        "name",
        "description",
        "assets",
        "timeframe",
        "indicators",
        "entryConditions",
        "exitConditions",
        "stopLossPct",
        "takeProfitPct",
      ],
      properties: {
        name: { type: "string" },
        description: { type: "string" },
        assets: { type: "array", items: { type: "string" } },
        timeframe: { type: "string", enum: ["1m", "5m", "15m", "1h", "4h", "1d"] },
        indicators: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "type", "source", "period", "outputComponent"],
            properties: {
              id: { type: "string" },
              type: {
                type: "string",
                enum: [
                  "SMA",
                  "EMA",
                  "RSI",
                  "MACD",
                  "BollingerBands",
                  "Momentum",
                  "ATR",
                  "Volume",
                ],
              },
              source: {
                type: "string",
                enum: ["close", "open", "high", "low", "volume"],
              },
              period: { type: "integer" },
              outputComponent: {
                type: "string",
                enum: ["value", "macd", "signal", "histogram", "upper", "middle", "lower"],
              },
            },
          },
        },
        entryConditions: {
          type: "object",
          additionalProperties: false,
          required: ["logicalOperator", "rules"],
          properties: {
            logicalOperator: { type: "string", enum: ["AND", "OR"] },
            rules: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["id", "leftKind", "leftRef", "operator", "rightKind", "rightRef"],
                properties: {
                  id: { type: "string" },
                  leftKind: { type: "string", enum: ["indicator", "price", "constant"] },
                  leftRef: { type: "string" },
                  operator: {
                    type: "string",
                    enum: ["gt", "lt", "crosses_above", "crosses_below", "eq", "pct_change"],
                  },
                  rightKind: { type: "string", enum: ["indicator", "price", "constant"] },
                  rightRef: { type: "string" },
                },
              },
            },
          },
        },
        exitConditions: {
          type: "object",
          additionalProperties: false,
          required: ["logicalOperator", "rules"],
          properties: {
            logicalOperator: { type: "string", enum: ["AND", "OR"] },
            rules: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["id", "leftKind", "leftRef", "operator", "rightKind", "rightRef"],
                properties: {
                  id: { type: "string" },
                  leftKind: { type: "string", enum: ["indicator", "price", "constant"] },
                  leftRef: { type: "string" },
                  operator: {
                    type: "string",
                    enum: ["gt", "lt", "crosses_above", "crosses_below", "eq", "pct_change"],
                  },
                  rightKind: { type: "string", enum: ["indicator", "price", "constant"] },
                  rightRef: { type: "string" },
                },
              },
            },
          },
        },
        stopLossPct: { type: ["number", "null"] },
        takeProfitPct: { type: ["number", "null"] },
      },
    },
  },
};

function mapOperandFromModel(kind: string, ref: string) {
  if (kind === "indicator") {
    return { kind: "indicator" as const, indicatorId: ref };
  }
  if (kind === "price") {
    const field = ["close", "open", "high", "low", "volume"].includes(ref)
      ? (ref as "close" | "open" | "high" | "low" | "volume")
      : "close";
    return { kind: "price" as const, field };
  }
  const num = Number(ref);
  return { kind: "constant" as const, value: Number.isFinite(num) ? num : 50 };
}

export class OpenAIResponsesIntelligenceProvider implements GirntIntelligenceProvider {
  constructor(private readonly env: WorkerEnv) {}

  isConfigured(): boolean {
    return Boolean(this.env.OPENAI_API_KEY && this.env.OPENAI_API_KEY.trim().length > 0);
  }

  private isOpenRouter(): boolean {
    return Boolean(this.env.OPENAI_API_KEY?.trim().startsWith("sk-or-"));
  }

  private getModel(): string {
    const raw = (this.env.OPENAI_MODEL || "").trim();
    if (this.isOpenRouter()) {
      if (!raw || raw === "gpt-4.1-mini" || raw === "openai/gpt-4.1-mini") {
        return "qwen/qwen-2.5-72b-instruct";
      }
      return raw.includes("/") ? raw : `qwen/${raw}`;
    }
    return raw || "gpt-4.1-mini";
  }

  private getMaxOutputTokens(): number {
    const parsed = Number(this.env.OPENAI_MAX_OUTPUT_TOKENS || "2400");
    return Number.isFinite(parsed) && parsed >= 256 ? Math.min(parsed, 8192) : 2400;
  }

  private async callResponsesStructured<T>(params: {
    schemaName: string;
    schema: Record<string, unknown>;
    systemPrompt: string;
    userPrompt: string;
  }): Promise<T> {
    if (!this.isConfigured()) {
      throw new ProviderConfigurationError(
        "OPENAI_API_KEY_REQUIRED",
        "Girnt Intelligence requires OPENAI_API_KEY in server configuration (.dev.vars or Cloudflare Secrets). Deterministic quantitative backtesting, optimization, simulation, and visual strategy editing remain fully operational."
      );
    }

    const systemText = `${params.systemPrompt}\nNever invent market prices, historical candles, backtest returns, equity curves, or GPU hardware metrics. Use only verified data supplied in context. Never use em-dashes or en-dashes in prose.`;
    const apiKey = this.env.OPENAI_API_KEY!.trim();

    if (this.isOpenRouter()) {
      const orSystemPrompt = `${systemText}\n\nRespond ONLY with a single valid JSON object (no markdown fences, no commentary) matching this exact JSON Schema:\n${JSON.stringify(params.schema)}`;
      const primary = this.getModel();
      const fallbackModels = Array.from(
        new Set([
          primary,
          "qwen/qwen-2.5-72b-instruct",
          "mistralai/mistral-small-3.1-24b-instruct",
          "deepseek/deepseek-chat-v3-0324",
        ])
      );

      const orRes = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": "https://girnt.com",
          "X-Title": "Girnt",
        },
        body: JSON.stringify({
          models: fallbackModels,
          max_tokens: this.getMaxOutputTokens(),
          temperature: 0.2,
          messages: [
            { role: "system", content: orSystemPrompt },
            { role: "user", content: params.userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(28_000),
      });

      if (!orRes.ok) {
        const errBody = await orRes.text().catch(() => "");
        throw new Error(
          `AI inference provider error (HTTP ${orRes.status}): ${errBody.slice(0, 240)}`
        );
      }

      const orData = (await orRes.json()) as {
        choices?: Array<{
          message?: { content?: string | null; refusal?: string | null };
        }>;
      };

      const msg = orData.choices?.[0]?.message;
      if (msg?.refusal) {
        throw new Error(`Model declined request: ${msg.refusal}`);
      }

      const rawContent = (msg?.content ?? "").trim();
      const stripped = rawContent
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      const startBrace = stripped.indexOf("{");
      const endBrace = stripped.lastIndexOf("}");
      const cleanedJson =
        startBrace >= 0 && endBrace > startBrace
          ? stripped.slice(startBrace, endBrace + 1)
          : stripped;

      if (!cleanedJson) {
        throw new Error("AI inference provider returned an empty structured output payload.");
      }

      return JSON.parse(cleanedJson) as T;
    }

    const res = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: this.getModel(),
        max_output_tokens: this.getMaxOutputTokens(),
        input: [
          {
            role: "system",
            content: [
              {
                type: "input_text",
                text: systemText,
              },
            ],
          },
          {
            role: "user",
            content: [{ type: "input_text", text: params.userPrompt }],
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: params.schemaName,
            strict: true,
            schema: params.schema,
          },
        },
      }),
      signal: AbortSignal.timeout(22_000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `OpenAI Responses API error (HTTP ${res.status}): ${errBody.slice(0, 240)}`
      );
    }

    const data = (await res.json()) as {
      output_text?: string;
      output?: Array<{
        content?: Array<{ type?: string; text?: string; refusal?: string }>;
      }>;
    };

    for (const item of data.output ?? []) {
      for (const c of item.content ?? []) {
        if (c.type === "refusal" && c.refusal) {
          throw new Error(`Model declined request: ${c.refusal}`);
        }
      }
    }

    const textPayload =
      data.output_text ??
      data.output
        ?.flatMap((o) => o.content ?? [])
        .find((c) => typeof c.text === "string")?.text;

    if (!textPayload) {
      throw new Error("OpenAI Responses API returned an empty structured output payload.");
    }

    return JSON.parse(textPayload) as T;
  }

  async generateStrategy(params: {
    prompt: string;
    preferredAssets?: string[];
    timeframe?: Timeframe;
    initialCapital?: number;
  }): Promise<{ strategy: StrategyDefinition; rationale: string; model: string }> {
    const cleanPrompt = sanitizeUserPrompt(params.prompt);
    const raw = await this.callResponsesStructured<{
      rationale: string;
      strategy: {
        name: string;
        description: string;
        assets: string[];
        timeframe: Timeframe;
        indicators: StrategyDefinition["indicators"];
        entryConditions: {
          logicalOperator: "AND" | "OR";
          rules: Array<{
            id: string;
            leftKind: string;
            leftRef: string;
            operator: "gt" | "lt" | "crosses_above" | "crosses_below" | "eq" | "pct_change";
            rightKind: string;
            rightRef: string;
          }>;
        };
        exitConditions: {
          logicalOperator: "AND" | "OR";
          rules: Array<{
            id: string;
            leftKind: string;
            leftRef: string;
            operator: "gt" | "lt" | "crosses_above" | "crosses_below" | "eq" | "pct_change";
            rightKind: string;
            rightRef: string;
          }>;
        };
        stopLossPct: number | null;
        takeProfitPct: number | null;
      };
    }>({
      schemaName: "girnt_strategy_generation",
      schema: STRATEGY_GENERATION_JSON_SCHEMA,
      systemPrompt:
        "You are Girnt Intelligence, a quantitative strategy architect. Convert the user trading hypothesis into a strictly valid long-only StrategyDefinition using allowlisted indicators and operators. Every rule with leftKind or rightKind equal to 'indicator' must reference an exact id present in indicators. Express stopLossPct and takeProfitPct as decimal fractions (for example 0.05 for 5% stop loss, 0.15 for 15% take profit, or null). Never promise trading profits.",
      userPrompt: JSON.stringify({
        hypothesis: cleanPrompt,
        preferredAssets: params.preferredAssets ?? ["BTC/USD"],
        timeframe: params.timeframe ?? "1d",
      }),
    });

    const primaryAsset =
      params.preferredAssets?.[0] ?? raw.strategy.assets[0] ?? "BTC/USD";
    const isCrypto = primaryAsset.includes("/");

    const normalizeStopLoss = (v: number | null): number | null => {
      if (v === null || !Number.isFinite(v) || v <= 0) return null;
      const frac = v > 0.75 ? v / 100 : v;
      return Math.min(0.75, Math.max(0.002, frac));
    };
    const normalizeTakeProfit = (v: number | null): number | null => {
      if (v === null || !Number.isFinite(v) || v <= 0) return null;
      const frac = v > 5.0 ? v / 100 : v;
      return Math.min(5.0, Math.max(0.005, frac));
    };

    const sanitizedIndicators = raw.strategy.indicators.map((ind) => ({
      ...ind,
      period: Math.min(500, Math.max(2, Math.round(ind.period || 14))),
    }));

    const mapped = StrategyDefinitionSchema.parse({
      name: raw.strategy.name,
      description: raw.strategy.description,
      assets: raw.strategy.assets.length > 0 ? raw.strategy.assets : [primaryAsset],
      timeframe: params.timeframe ?? raw.strategy.timeframe,
      indicators: sanitizedIndicators,
      entryConditions: {
        logicalOperator: raw.strategy.entryConditions.logicalOperator,
        rules: raw.strategy.entryConditions.rules.map((r) => ({
          id: r.id,
          left: mapOperandFromModel(r.leftKind, r.leftRef),
          operator: r.operator,
          right: mapOperandFromModel(r.rightKind, r.rightRef),
        })),
      },
      exitConditions: {
        logicalOperator: raw.strategy.exitConditions.logicalOperator,
        rules: raw.strategy.exitConditions.rules.map((r) => ({
          id: r.id,
          left: mapOperandFromModel(r.leftKind, r.leftRef),
          operator: r.operator,
          right: mapOperandFromModel(r.rightKind, r.rightRef),
        })),
      },
      positionSizing: { mode: "fixed_fraction", fraction: 0.95 },
      maxExposurePct: 1.0,
      stopLossPct: normalizeStopLoss(raw.strategy.stopLossPct),
      takeProfitPct: normalizeTakeProfit(raw.strategy.takeProfitPct),
      parameterRanges: [],
      riskAssumptions: {
        initialCapital: params.initialCapital ?? 10_000,
        feeBps: 10,
        slippageBps: 5,
        executionTiming: "next_open",
        intrabarConflictRule: "stop_loss_first",
        benchmarkSymbol: isCrypto ? "BTC/USD" : "SPY",
      },
    });

    return {
      strategy: mapped,
      rationale: raw.rationale,
      model: this.getModel(),
    };
  }

  async refineStrategy(params: {
    currentStrategy: StrategyDefinition;
    instruction: string;
  }): Promise<{ strategy: StrategyDefinition; rationale: string; model: string }> {
    return this.generateStrategy({
      prompt: `Refine existing strategy (${JSON.stringify(params.currentStrategy)}) according to: ${sanitizeUserPrompt(params.instruction)}`,
      preferredAssets: params.currentStrategy.assets,
      timeframe: params.currentStrategy.timeframe,
      initialCapital: params.currentStrategy.riskAssumptions.initialCapital,
    });
  }

  async analyzeAsset(params: {
    asset: MarketAssetSummary;
    recentCandlesSummary?: {
      barCount: number;
      startPrice: number;
      endPrice: number;
      periodReturnPct: number;
      highPrice: number;
      lowPrice: number;
    };
  }): Promise<ResearchExplanation> {
    const out = await this.callResponsesStructured<Omit<ResearchExplanation, "providerModel">>({
      schemaName: "girnt_asset_analysis",
      schema: EXPLANATION_JSON_SCHEMA,
      systemPrompt:
        "You are Girnt Intelligence. Summarize verified market telemetry objectively and suggest testable quantitative hypotheses without fabricating price numbers.",
      userPrompt: JSON.stringify(params),
    });
    return { ...out, providerModel: this.getModel() };
  }

  async suggestExperiment(params: { prompt: string }) {
    const schema = {
      type: "object",
      additionalProperties: false,
      required: ["recommendedModule", "hypothesis", "suggestedAssets", "rationale"],
      properties: {
        recommendedModule: {
          type: "string",
          enum: ["lab", "backtest", "optimizer", "simulation", "portfolio"],
        },
        hypothesis: { type: "string" },
        suggestedAssets: { type: "array", items: { type: "string" } },
        rationale: { type: "string" },
      },
    };
    return this.callResponsesStructured<{
      recommendedModule: "lab" | "backtest" | "optimizer" | "simulation" | "portfolio";
      hypothesis: string;
      suggestedAssets: string[];
      rationale: string;
    }>({
      schemaName: "girnt_experiment_suggestion",
      schema,
      systemPrompt:
        "Map the user research question onto the appropriate Girnt quantitative module and propose concrete assets.",
      userPrompt: sanitizeUserPrompt(params.prompt),
    });
  }

  async suggestParameterRanges(params: {
    strategy: StrategyDefinition;
  }): Promise<{ ranges: ParameterRange[]; rationale: string }> {
    const ranges: ParameterRange[] = params.strategy.indicators.slice(0, 2).map((ind) => ({
      id: `range_${ind.id}`,
      label: `${ind.type} (${ind.id}) Period`,
      target: "indicator" as const,
      refId: ind.id,
      paramKey: "period" as const,
      min: Math.max(4, Math.floor(ind.period * 0.6)),
      max: Math.min(200, Math.ceil(ind.period * 1.6)),
      step: Math.max(2, Math.round(ind.period * 0.2)),
    }));
    return {
      ranges,
      rationale:
        "Generated bounded step intervals around baseline indicator periods to evaluate parameter plateau stability within CPU budget limits.",
    };
  }

  async explainBacktest(params: {
    strategy: StrategyDefinition;
    result: BacktestResult;
  }): Promise<ResearchExplanation> {
    const out = await this.callResponsesStructured<Omit<ResearchExplanation, "providerModel">>({
      schemaName: "girnt_backtest_explanation",
      schema: EXPLANATION_JSON_SCHEMA,
      systemPrompt:
        "Explain deterministic backtest results strictly from supplied metrics and split summaries. Highlight drawdown, trade count reliability, and out-of-sample behavior.",
      userPrompt: JSON.stringify({
        strategyName: params.strategy.name,
        metrics: params.result.metrics,
        splits: params.result.splits,
        warnings: params.result.warnings,
      }),
    });
    return { ...out, providerModel: this.getModel() };
  }

  async explainOptimization(params: {
    strategy: StrategyDefinition;
    result: OptimizationResult;
  }): Promise<ResearchExplanation> {
    const out = await this.callResponsesStructured<Omit<ResearchExplanation, "providerModel">>({
      schemaName: "girnt_optimization_explanation",
      schema: EXPLANATION_JSON_SCHEMA,
      systemPrompt:
        "Interpret parameter optimization results focusing on out-of-sample robustness, drawdown constraints, and overfitting risks.",
      userPrompt: JSON.stringify({
        strategyName: params.strategy.name,
        objective: params.result.objective,
        completedEvaluations: params.result.completedEvaluations,
        topCandidates: params.result.rankedConfigurations.slice(0, 5),
        sensitivity: params.result.sensitivity,
      }),
    });
    return { ...out, providerModel: this.getModel() };
  }

  async explainSimulation(params: { result: MonteCarloResult }): Promise<ResearchExplanation> {
    const out = await this.callResponsesStructured<Omit<ResearchExplanation, "providerModel">>({
      schemaName: "girnt_simulation_explanation",
      schema: EXPLANATION_JSON_SCHEMA,
      systemPrompt:
        "Explain Monte Carlo distribution outcomes, VaR, Expected Shortfall, and stress scenarios clearly as hypothetical scenarios rather than price forecasts.",
      userPrompt: JSON.stringify({
        horizonDays: params.result.horizonDays,
        numPaths: params.result.numPaths,
        medianTerminalValue: params.result.medianTerminalValue,
        var95LossPct: params.result.var95LossPct,
        expectedShortfall95LossPct: params.result.expectedShortfall95LossPct,
        stressTests: params.result.stressTests,
      }),
    });
    return { ...out, providerModel: this.getModel() };
  }

  async analyzePortfolio(params: {
    result: PortfolioAnalysisResult;
  }): Promise<ResearchExplanation> {
    const out = await this.callResponsesStructured<Omit<ResearchExplanation, "providerModel">>({
      schemaName: "girnt_portfolio_explanation",
      schema: EXPLANATION_JSON_SCHEMA,
      systemPrompt:
        "Evaluate hypothetical portfolio historical volatility, HHI concentration, asset correlations, and stress scenarios.",
      userPrompt: JSON.stringify({
        totalReturnPct: params.result.totalReturnPct,
        annualizedVolatilityPct: params.result.annualizedVolatilityPct,
        maxDrawdownPct: params.result.maxDrawdownPct,
        concentration: params.result.concentration,
        assetSummaries: params.result.assetSummaries,
        stressTests: params.result.stressTests,
      }),
    });
    return { ...out, providerModel: this.getModel() };
  }

  async generateResearchReport(params: {
    title: string;
    context: Record<string, unknown>;
  }): Promise<ResearchExplanation> {
    const out = await this.callResponsesStructured<Omit<ResearchExplanation, "providerModel">>({
      schemaName: "girnt_research_report",
      schema: EXPLANATION_JSON_SCHEMA,
      systemPrompt:
        "Produce an institutional quantitative research memo grounded exclusively in the provided numerical inputs.",
      userPrompt: JSON.stringify(params),
    });
    return { ...out, providerModel: this.getModel() };
  }
}
