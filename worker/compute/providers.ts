import {
  QUANT_ENGINE_VERSION,
  analyzeHypotheticalPortfolio,
  computeHashHex,
  runBacktest,
  runMonteCarloSimulation,
  runStrategyOptimization,
  type OptimizationObjective,
} from "../quant-bridge";
import { StrategyDefinitionSchema, type Timeframe } from "@girnt/strategy-schema";
import {
  ProviderConfigurationError,
  UnifiedMarketDataProvider,
} from "../providers/market-data";
import { OpenAIResponsesIntelligenceProvider } from "../providers/openai";
import type {
  ComputeJobStatus,
  ComputeOperation,
  ComputeProviderId,
  ComputeTierId,
  ExecutionTypeLabel,
  WorkerEnv,
} from "../types";

export interface ComputeCapabilities {
  provider: ComputeProviderId;
  executionType: ExecutionTypeLabel;
  enabled: boolean;
  supportedOperations: ComputeOperation[];
  maxOptimizationEvaluations: number;
  maxSimulationPaths: number;
}

export interface ComputeHealth {
  provider: ComputeProviderId;
  executionType: ExecutionTypeLabel;
  status: "operational" | "disabled" | "unconfigured" | "degraded";
  message: string;
  checkedAt: string;
}

export interface CostEstimateResult {
  tier: ComputeTierId;
  priceMinorUnits: number;
  internalCostEstimateMinorUnits: number;
  executionType: ExecutionTypeLabel;
  provider: ComputeProviderId;
}

export interface ProviderExecutionOutput {
  providerJobId?: string | null;
  hardwareMetadata?: Record<string, unknown> | null;
  metrics: Record<string, unknown>;
  resultPayload: Record<string, unknown>;
  datasetHash: string;
  engineVersion: string;
}

export interface ComputeProvider {
  readonly id: ComputeProviderId;
  readonly executionType: ExecutionTypeLabel;

  estimateCost(operation: ComputeOperation, input: Record<string, unknown>): CostEstimateResult;
  submitJob(
    jobId: string,
    operation: ComputeOperation,
    input: Record<string, unknown>
  ): Promise<ProviderExecutionOutput>;
  getJobStatus(providerJobId: string): Promise<{
    status: ComputeJobStatus;
    progress: number | null;
  }>;
  cancelJob(providerJobId: string): Promise<boolean>;
  getJobResult(providerJobId: string): Promise<Record<string, unknown> | null>;
  getCapabilities(): ComputeCapabilities;
  getHealth(): Promise<ComputeHealth>;
}

/**
 * 1. Managed AI Inference Provider (OpenAI Responses API)
 */
export class AIInferenceComputeProvider implements ComputeProvider {
  readonly id = "ai_inference" as const;
  readonly executionType = "Managed AI Inference" as const;
  private readonly ai: OpenAIResponsesIntelligenceProvider;

  constructor(private readonly env: WorkerEnv) {
    this.ai = new OpenAIResponsesIntelligenceProvider(env);
  }

  estimateCost(_operation: ComputeOperation, _input: Record<string, unknown>): CostEstimateResult {
    const paymentsEnabled = this.env.PAYMENTS_ENABLED === "true";
    return {
      tier: paymentsEnabled ? "standard" : "free",
      priceMinorUnits: paymentsEnabled ? 490_000 : 0,
      internalCostEstimateMinorUnits: 12_000,
      executionType: this.executionType,
      provider: this.id,
    };
  }

  async submitJob(
    _jobId: string,
    operation: ComputeOperation,
    input: Record<string, unknown>
  ): Promise<ProviderExecutionOutput> {
    if (operation !== "strategy_generate") {
      throw new Error(`AIInferenceComputeProvider does not execute operation '${operation}'.`);
    }
    const prompt = String(input.prompt ?? "");
    const preferredAssets = Array.isArray(input.preferredAssets)
      ? input.preferredAssets.map(String)
      : undefined;
    const timeframe = (input.timeframe as Timeframe | undefined) ?? "1d";
    const initialCapital =
      typeof input.initialCapital === "number" ? input.initialCapital : 10_000;

    const generated = await this.ai.generateStrategy({
      prompt,
      preferredAssets,
      timeframe,
      initialCapital,
    });

    const inputDigest = await computeHashHex(JSON.stringify(generated.strategy));
    return {
      providerJobId: null,
      hardwareMetadata: null,
      metrics: {
        indicatorCount: generated.strategy.indicators.length,
        entryRuleCount: generated.strategy.entryConditions.rules.length,
        exitRuleCount: generated.strategy.exitConditions.rules.length,
      },
      resultPayload: {
        strategy: generated.strategy,
        rationale: generated.rationale,
        model: generated.model,
      },
      datasetHash: inputDigest,
      engineVersion: QUANT_ENGINE_VERSION,
    };
  }

  async getJobStatus(_providerJobId: string) {
    return { status: "COMPLETED" as const, progress: 100 };
  }

  async cancelJob(_providerJobId: string): Promise<boolean> {
    return true;
  }

  async getJobResult(_providerJobId: string): Promise<Record<string, unknown> | null> {
    return null;
  }

  getCapabilities(): ComputeCapabilities {
    return {
      provider: this.id,
      executionType: this.executionType,
      enabled: this.ai.isConfigured(),
      supportedOperations: ["strategy_generate"],
      maxOptimizationEvaluations: 0,
      maxSimulationPaths: 0,
    };
  }

  async getHealth(): Promise<ComputeHealth> {
    const ok = this.ai.isConfigured();
    return {
      provider: this.id,
      executionType: this.executionType,
      status: ok ? "operational" : "unconfigured",
      message: ok
        ? "Managed AI inference endpoint configured."
        : "OPENAI_API_KEY not configured; natural-language generation requires configuration while visual rule builder remains active.",
      checkedAt: new Date().toISOString(),
    };
  }
}

/**
 * 2. Quantitative CPU Compute Provider
 */
export class CPUQuantComputeProvider implements ComputeProvider {
  readonly id = "cpu_quant" as const;
  readonly executionType = "Quantitative Compute" as const;
  private readonly market: UnifiedMarketDataProvider;
  private readonly ai: OpenAIResponsesIntelligenceProvider;

  constructor(private readonly env: WorkerEnv) {
    this.market = new UnifiedMarketDataProvider(env);
    this.ai = new OpenAIResponsesIntelligenceProvider(env);
  }

  estimateCost(operation: ComputeOperation, input: Record<string, unknown>): CostEstimateResult {
    const paymentsEnabled = this.env.PAYMENTS_ENABLED === "true";

    let tier: ComputeTierId = "free";
    let price = 0;
    let internalCost = 1_000;

    if (operation === "optimize") {
      const maxEvals = Number(input.maxEvaluations ?? 60);
      if (maxEvals > 250) {
        tier = "deep";
        price = 4_990_000;
        internalCost = 35_000;
      } else if (maxEvals > 36) {
        tier = "advanced";
        price = 1_990_000;
        internalCost = 15_000;
      }
    } else if (operation === "simulate") {
      const numPaths = Number(input.numPaths ?? 1_000);
      if (numPaths > 5_000) {
        tier = "deep";
        price = 4_990_000;
        internalCost = 30_000;
      } else if (numPaths > 1_000) {
        tier = "advanced";
        price = 1_990_000;
        internalCost = 14_000;
      }
    } else if (operation === "portfolio_analyze") {
      const assets = Array.isArray(input.allocations) ? input.allocations.length : 2;
      if (assets > 3) {
        tier = "deep";
        price = 4_990_000;
        internalCost = 20_000;
      } else {
        tier = "standard";
        price = 490_000;
        internalCost = 8_000;
      }
    } else if (operation === "backtest") {
      const limit = Number(input.limit ?? 240);
      if (limit > 500) {
        tier = "standard";
        price = 490_000;
        internalCost = 5_000;
      }
    }

    if (!paymentsEnabled) {
      price = 0;
    }

    return {
      tier,
      priceMinorUnits: price,
      internalCostEstimateMinorUnits: internalCost,
      executionType: this.executionType,
      provider: this.id,
    };
  }

  async submitJob(
    _jobId: string,
    operation: ComputeOperation,
    input: Record<string, unknown>
  ): Promise<ProviderExecutionOutput> {
    if (operation === "backtest") {
      const strategy = StrategyDefinitionSchema.parse(input.strategy);
      const symbol = String(input.symbol ?? strategy.assets[0] ?? "BTC/USD");
      const limit = Math.min(5000, Math.max(20, Number(input.limit ?? 250)));

      const suppliedCandles = Array.isArray(input.candles) ? input.candles : null;
      const candleData = suppliedCandles
        ? {
            candles: suppliedCandles,
            meta: {
              assetType: (symbol.includes("/") ? "crypto" : "equity") as
                | "crypto"
                | "equity"
                | "etf"
                | "stock_token",
            },
          }
        : await this.market.getHistoricalCandles({
            symbol,
            timeframe: strategy.timeframe,
            start: typeof input.start === "string" ? input.start : undefined,
            end: typeof input.end === "string" ? input.end : undefined,
            limit,
          });

      const bt = await runBacktest({
        strategy,
        candles: candleData.candles,
        assetType: candleData.meta.assetType,
        symbol,
      });

      let aiExplanation = null;
      if (input.includeExplanation === true && this.ai.isConfigured()) {
        aiExplanation = await this.ai
          .explainBacktest({ strategy, result: bt })
          .catch(() => null);
      }

      return {
        metrics: bt.metrics as unknown as Record<string, unknown>,
        resultPayload: {
          backtest: bt,
          explanation: aiExplanation,
        },
        datasetHash: bt.datasetHash,
        engineVersion: bt.engineVersion,
      };
    }

    if (operation === "optimize") {
      const strategy = StrategyDefinitionSchema.parse(input.strategy);
      const symbol = String(input.symbol ?? strategy.assets[0] ?? "BTC/USD");
      const limit = Math.min(3000, Math.max(45, Number(input.limit ?? 250)));
      const objective = (input.objective as OptimizationObjective | undefined) ?? "sharpe";
      const maxEvaluations = Math.min(500, Math.max(4, Number(input.maxEvaluations ?? 64)));
      const maxDrawdownConstraintPct =
        typeof input.maxDrawdownConstraintPct === "number"
          ? input.maxDrawdownConstraintPct
          : 35;

      const suppliedCandles = Array.isArray(input.candles) ? input.candles : null;
      const candleData = suppliedCandles
        ? {
            candles: suppliedCandles,
            meta: {
              assetType: (symbol.includes("/") ? "crypto" : "equity") as
                | "crypto"
                | "equity"
                | "etf"
                | "stock_token",
            },
          }
        : await this.market.getHistoricalCandles({
            symbol,
            timeframe: strategy.timeframe,
            limit,
          });

      const opt = runStrategyOptimization({
        strategy,
        candles: candleData.candles,
        assetType: candleData.meta.assetType,
        objective,
        maxEvaluations,
        maxDrawdownConstraintPct,
      });

      const dsHash = await computeHashHex(
        `${symbol}:${candleData.candles.length}:${candleData.candles[0]?.unixSeconds ?? 0}`
      );

      let aiExplanation = null;
      if (input.includeExplanation === true && this.ai.isConfigured()) {
        aiExplanation = await this.ai
          .explainOptimization({ strategy, result: opt })
          .catch(() => null);
      }

      return {
        metrics: {
          completedEvaluations: opt.completedEvaluations,
          totalPossibleCombinations: opt.totalPossibleCombinations,
          processingDurationMs: opt.processingDurationMs,
          topScore: opt.rankedConfigurations[0]?.objectiveScore ?? null,
        },
        resultPayload: {
          optimization: opt,
          explanation: aiExplanation,
        },
        datasetHash: dsHash,
        engineVersion: opt.engineVersion,
      };
    }

    if (operation === "simulate") {
      const rawAssets = Array.isArray(input.assets)
        ? (input.assets as Array<{
            symbol: string;
            weight: number;
            annualExpectedReturn?: number;
            annualVolatility?: number;
            candles?: any[];
          }>)
        : [{ symbol: "BTC/USD", weight: 1 }];

      const hydratedAssets = await Promise.all(
        rawAssets.map(async (a) => {
          if (
            Array.isArray(a.candles) ||
            (typeof a.annualExpectedReturn === "number" && typeof a.annualVolatility === "number")
          ) {
            return a;
          }
          try {
            const hist = await this.market.getHistoricalCandles({
              symbol: a.symbol,
              timeframe: "1d",
              limit: 252,
            });
            return { ...a, candles: hist.candles };
          } catch {
            return a;
          }
        })
      );

      const sim = runMonteCarloSimulation({
        assets: hydratedAssets,
        initialCapital: Number(input.initialCapital ?? 10_000),
        horizonDays: Number(input.horizonDays ?? 90),
        numPaths: Number(input.numPaths ?? 1_000),
        seed: Number(input.seed ?? 42),
        correlationMatrix: Array.isArray(input.correlationMatrix)
          ? (input.correlationMatrix as number[][])
          : undefined,
        includeStressScenarios: input.includeStressScenarios !== false,
      });

      const dsHash = await computeHashHex(
        JSON.stringify({ seed: sim.seed, assumptions: sim.assetAssumptions })
      );

      let aiExplanation = null;
      if (input.includeExplanation === true && this.ai.isConfigured()) {
        aiExplanation = await this.ai.explainSimulation({ result: sim }).catch(() => null);
      }

      return {
        metrics: {
          numPaths: sim.numPaths,
          horizonDays: sim.horizonDays,
          medianTerminalValue: sim.medianTerminalValue,
          var95LossPct: sim.var95LossPct,
          expectedShortfall95LossPct: sim.expectedShortfall95LossPct,
        },
        resultPayload: {
          simulation: sim,
          explanation: aiExplanation,
        },
        datasetHash: dsHash,
        engineVersion: sim.engineVersion,
      };
    }

    if (operation === "portfolio_analyze") {
      const rawAllocs = Array.isArray(input.allocations)
        ? (input.allocations as Array<{
            symbol: string;
            weight: number;
            candles?: any[];
          }>)
        : [];
      if (rawAllocs.length === 0) {
        throw new Error("Portfolio analysis requires at least one asset allocation.");
      }

      const hydrated = await Promise.all(
        rawAllocs.map(async (item) => {
          const isCrypto = item.symbol.includes("/");
          if (Array.isArray(item.candles)) {
            return {
              symbol: item.symbol,
              weight: item.weight,
              assetType: (isCrypto ? "crypto" : "equity") as "crypto" | "equity",
              candles: item.candles,
            };
          }
          const hist = await this.market.getHistoricalCandles({
            symbol: item.symbol,
            timeframe: "1d",
            limit: 252,
          });
          return {
            symbol: item.symbol,
            weight: item.weight,
            assetType: hist.meta.assetType,
            candles: hist.candles,
          };
        })
      );

      const benchmarkSymbol =
        typeof input.benchmarkSymbol === "string" ? input.benchmarkSymbol : "BTC/USD";
      let benchmarkCandles = undefined;
      try {
        const bHist = await this.market.getHistoricalCandles({
          symbol: benchmarkSymbol,
          timeframe: "1d",
          limit: 252,
        });
        benchmarkCandles = bHist.candles;
      } catch {
        benchmarkCandles = undefined;
      }

      const port = analyzeHypotheticalPortfolio({
        allocations: hydrated,
        initialCapital: Number(input.initialCapital ?? 10_000),
        benchmarkSymbol,
        benchmarkCandles,
      });

      const dsHash = await computeHashHex(
        `${port.startTime}:${port.endTime}:${port.alignedBarCount}`
      );

      let aiExplanation = null;
      if (input.includeExplanation === true && this.ai.isConfigured()) {
        aiExplanation = await this.ai.analyzePortfolio({ result: port }).catch(() => null);
      }

      return {
        metrics: {
          totalReturnPct: port.totalReturnPct,
          annualizedVolatilityPct: port.annualizedVolatilityPct,
          maxDrawdownPct: port.maxDrawdownPct,
          sharpeRatio: port.sharpeRatio,
          hhi: port.concentration.hhi,
        },
        resultPayload: {
          portfolio: port,
          explanation: aiExplanation,
        },
        datasetHash: dsHash,
        engineVersion: port.engineVersion,
      };
    }

    throw new Error(`Unsupported CPU quantitative operation: ${operation}`);
  }

  async getJobStatus(_providerJobId: string) {
    return { status: "COMPLETED" as const, progress: 100 };
  }

  async cancelJob(_providerJobId: string): Promise<boolean> {
    return true;
  }

  async getJobResult(_providerJobId: string): Promise<Record<string, unknown> | null> {
    return null;
  }

  getCapabilities(): ComputeCapabilities {
    return {
      provider: this.id,
      executionType: this.executionType,
      enabled: true,
      supportedOperations: ["backtest", "optimize", "simulate", "portfolio_analyze"],
      maxOptimizationEvaluations: 500,
      maxSimulationPaths: 10_000,
    };
  }

  async getHealth(): Promise<ComputeHealth> {
    return {
      provider: this.id,
      executionType: this.executionType,
      status: "operational",
      message: `Deterministic TypeScript quantitative engine v${QUANT_ENGINE_VERSION} online.`,
      checkedAt: new Date().toISOString(),
    };
  }
}

/**
 * 3. Runpod Serverless GPU Compute Provider (Prepared & disabled by default until activated)
 */
export class RunpodGPUComputeProvider implements ComputeProvider {
  readonly id = "runpod_gpu" as const;
  readonly executionType = "GPU Accelerated" as const;

  constructor(private readonly env: WorkerEnv) {}

  isEnabled(): boolean {
    return (
      this.env.GPU_ENABLED === "true" &&
      Boolean(this.env.RUNPOD_API_KEY) &&
      Boolean(this.env.RUNPOD_STANDARD_ENDPOINT_ID)
    );
  }

  private getEndpointBase(advanced = false): string {
    const endpointId =
      advanced && this.env.RUNPOD_ADVANCED_ENDPOINT_ID
        ? this.env.RUNPOD_ADVANCED_ENDPOINT_ID
        : this.env.RUNPOD_STANDARD_ENDPOINT_ID;
    if (!endpointId) {
      throw new ProviderConfigurationError(
        "RUNPOD_ENDPOINT_REQUIRED",
        "Runpod serverless endpoint ID is not configured."
      );
    }
    return `https://api.runpod.ai/v2/${endpointId}`;
  }

  estimateCost(_operation: ComputeOperation, input: Record<string, unknown>): CostEstimateResult {
    const paths = Number(input.numPaths ?? 100_000);
    const estPrice = Math.max(990_000, Math.ceil((paths / 100_000) * 990_000));
    return {
      tier: "gpu_accelerated",
      priceMinorUnits: estPrice,
      internalCostEstimateMinorUnits: Math.ceil(estPrice * 0.45),
      executionType: this.executionType,
      provider: this.id,
    };
  }

  async submitJob(
    jobId: string,
    operation: ComputeOperation,
    input: Record<string, unknown>
  ): Promise<ProviderExecutionOutput> {
    if (!this.isEnabled()) {
      throw new ProviderConfigurationError(
        "GPU_PROVIDER_DISABLED",
        "Dedicated GPU execution is currently disabled. Join GPU Early Access or execute bounded workloads via Quantitative Compute."
      );
    }

    const base = this.getEndpointBase(operation === "optimize");
    const res = await fetch(`${base}/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.env.RUNPOD_API_KEY}`,
      },
      body: JSON.stringify({
        input: {
          girntJobId: jobId,
          operation,
          payload: input,
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      throw new Error(`Runpod submission failed with HTTP ${res.status}.`);
    }

    const data = (await res.json()) as {
      id: string;
      status: string;
      output?: {
        metrics?: Record<string, unknown>;
        result?: Record<string, unknown>;
        gpuModel?: string;
        executionTimeMs?: number;
        datasetHash?: string;
      };
    };

    return {
      providerJobId: data.id,
      hardwareMetadata: data.output?.gpuModel
        ? {
            gpuModel: data.output.gpuModel,
            executionTimeMs: data.output.executionTimeMs ?? null,
          }
        : null,
      metrics: data.output?.metrics ?? {},
      resultPayload: data.output?.result ?? { providerStatus: data.status },
      datasetHash: data.output?.datasetHash ?? "pending_gpu_dataset_hash",
      engineVersion: "runpod-cuda-1.0.0",
    };
  }

  async getJobStatus(providerJobId: string): Promise<{
    status: ComputeJobStatus;
    progress: number | null;
  }> {
    if (!this.isEnabled()) {
      return { status: "FAILED", progress: null };
    }
    const base = this.getEndpointBase();
    const res = await fetch(`${base}/status/${encodeURIComponent(providerJobId)}`, {
      headers: { Authorization: `Bearer ${this.env.RUNPOD_API_KEY}` },
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) {
      throw new Error(`Runpod status check failed (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as { status?: string };
    const statusMap: Record<string, ComputeJobStatus> = {
      IN_QUEUE: "QUEUED",
      IN_PROGRESS: "RUNNING",
      COMPLETED: "COMPLETED",
      FAILED: "FAILED",
      CANCELLED: "CANCELLED",
      TIMED_OUT: "FAILED",
    };
    return {
      status: statusMap[data.status ?? ""] ?? "RUNNING",
      progress: data.status === "COMPLETED" ? 100 : null,
    };
  }

  async cancelJob(providerJobId: string): Promise<boolean> {
    if (!this.isEnabled()) return false;
    const base = this.getEndpointBase();
    const res = await fetch(`${base}/cancel/${encodeURIComponent(providerJobId)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.env.RUNPOD_API_KEY}` },
      signal: AbortSignal.timeout(6_000),
    });
    return res.ok;
  }

  async getJobResult(providerJobId: string): Promise<Record<string, unknown> | null> {
    if (!this.isEnabled()) return null;
    const base = this.getEndpointBase();
    const res = await fetch(`${base}/status/${encodeURIComponent(providerJobId)}`, {
      headers: { Authorization: `Bearer ${this.env.RUNPOD_API_KEY}` },
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { output?: Record<string, unknown> };
    return data.output ?? null;
  }

  getCapabilities(): ComputeCapabilities {
    return {
      provider: this.id,
      executionType: this.executionType,
      enabled: this.isEnabled(),
      supportedOperations: ["optimize", "simulate"],
      maxOptimizationEvaluations: 50_000,
      maxSimulationPaths: 1_000_000,
    };
  }

  async getHealth(): Promise<ComputeHealth> {
    if (!this.isEnabled()) {
      return {
        provider: this.id,
        executionType: this.executionType,
        status: "disabled",
        message:
          "Dedicated GPU execution is disabled until GPU_ENABLED=true and Runpod serverless credentials are activated.",
        checkedAt: new Date().toISOString(),
      };
    }

    try {
      const base = this.getEndpointBase();
      const res = await fetch(`${base}/health`, {
        headers: { Authorization: `Bearer ${this.env.RUNPOD_API_KEY}` },
        signal: AbortSignal.timeout(5_000),
      });
      return {
        provider: this.id,
        executionType: this.executionType,
        status: res.ok ? "operational" : "degraded",
        message: res.ok
          ? "Runpod serverless endpoint healthy."
          : `Runpod health check returned HTTP ${res.status}.`,
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      return {
        provider: this.id,
        executionType: this.executionType,
        status: "degraded",
        message: err instanceof Error ? err.message : "Runpod health probe failed.",
        checkedAt: new Date().toISOString(),
      };
    }
  }
}

/**
 * Future GPU Pool compatibility & tenant-isolated batching descriptor (Section 26)
 */
export interface GpuPoolScheduleDescriptor {
  batchCompatible: boolean;
  compatibilityGroupKey: string | null;
  tenantIsolated: true;
  maxQueueDelayMs: number;
  status: "planned" | "enabled";
}

export function evaluateGpuPoolCompatibility(
  operation: ComputeOperation,
  input: Record<string, unknown>,
  env: WorkerEnv
): GpuPoolScheduleDescriptor {
  const poolEnabled = env.GPU_POOL_ENABLED === "true" && env.GPU_ENABLED === "true";
  const compatible = operation === "simulate" || operation === "optimize";
  const horizon = operation === "simulate" ? Number(input.horizonDays ?? 90) : 0;

  return {
    batchCompatible: compatible,
    compatibilityGroupKey: compatible ? `pool:${operation}:h${horizon}` : null,
    tenantIsolated: true,
    maxQueueDelayMs: 2_500,
    status: poolEnabled ? "enabled" : "planned",
  };
}
