import { createStarterStrategy, type Timeframe } from "@girnt/strategy-schema";
import { ComputeOrchestrator } from "./compute/orchestrator";
import { UnifiedMarketDataProvider } from "./providers/market-data";
import { OpenAIResponsesIntelligenceProvider } from "./providers/openai";
import { hasRequiredScope } from "./services/auth";
import { getWalletHolderStatus, resolveOwnerWalletAddress } from "./services/holder-tiers";
import {
  listMarketplaceStrategies,
  runInstantMarketplaceBacktest,
} from "./services/marketplace";
import type { Repository } from "./services/repository";
import type { AuthenticatedContext, ComputeOperation, WorkerEnv } from "./types";

export const MCP_AGENT_TOOLS = [
  {
    name: "get_market_data",
    description: "Fetch historical OHLCV candles or market snapshots for crypto, equities, ETFs, and Stock Tokens.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "Instrument symbol such as BTC/USD, ETH/USD, NVDA, or SPY" },
        timeframe: { type: "string", enum: ["1m", "5m", "15m", "1h", "4h", "1d"], default: "1d" },
        limit: { type: "integer", default: 120 },
      },
      required: ["symbol"],
    },
  },
  {
    name: "get_asset_details",
    description: "Fetch live bid/ask quote, Robinhood Stock Token metadata, multipliers, and corporate actions.",
    inputSchema: {
      type: "object",
      properties: {
        assetId: { type: "string" },
      },
      required: ["assetId"],
    },
  },
  {
    name: "generate_strategy",
    description: "Convert a natural-language trading hypothesis into a validated Girnt StrategyDefinition.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string" },
        preferredAssets: { type: "array", items: { type: "string" } },
        timeframe: { type: "string", enum: ["1m", "5m", "15m", "1h", "4h", "1d"] },
      },
      required: ["prompt"],
    },
  },
  {
    name: "run_backtest",
    description: "Run a deterministic no-lookahead historical backtest on a validated StrategyDefinition.",
    inputSchema: {
      type: "object",
      properties: {
        strategy: { type: "object" },
        symbol: { type: "string" },
        limit: { type: "integer", default: 250 },
      },
      required: ["strategy"],
    },
  },
  {
    name: "optimize_strategy",
    description: "Run bounded parameter optimization with out-of-sample split verification.",
    inputSchema: {
      type: "object",
      properties: {
        strategy: { type: "object" },
        symbol: { type: "string" },
        objective: {
          type: "string",
          enum: ["sharpe", "max_drawdown_constrained", "profit_factor", "oos_robustness"],
        },
        maxEvaluations: { type: "integer", default: 64 },
      },
      required: ["strategy"],
    },
  },
  {
    name: "simulate_market",
    description: "Run a reproducible seeded Cholesky Monte Carlo simulation with VaR and Expected Shortfall.",
    inputSchema: {
      type: "object",
      properties: {
        assets: { type: "array", items: { type: "object" } },
        initialCapital: { type: "number", default: 10000 },
        horizonDays: { type: "integer", default: 90 },
        numPaths: { type: "integer", default: 1000 },
        seed: { type: "integer", default: 42 },
      },
      required: ["assets"],
    },
  },
  {
    name: "analyze_portfolio",
    description: "Analyze hypothetical multi-asset portfolio volatility, HHI concentration, correlations, and stress scenarios.",
    inputSchema: {
      type: "object",
      properties: {
        allocations: { type: "array", items: { type: "object" } },
        initialCapital: { type: "number", default: 10000 },
      },
      required: ["allocations"],
    },
  },
  {
    name: "estimate_compute_cost",
    description: "Estimate USDG minor-unit compute cost and create an expiring quote bound to workload hash.",
    inputSchema: {
      type: "object",
      properties: {
        operation: {
          type: "string",
          enum: ["strategy_generate", "backtest", "optimize", "simulate", "portfolio_analyze"],
        },
        input: { type: "object" },
      },
      required: ["operation", "input"],
    },
  },
  {
    name: "submit_compute_job",
    description: "Submit an asynchronous or inline compute job using an authorized quote or free research tier.",
    inputSchema: {
      type: "object",
      properties: {
        operation: {
          type: "string",
          enum: ["strategy_generate", "backtest", "optimize", "simulate", "portfolio_analyze"],
        },
        input: { type: "object" },
        quoteId: { type: "string" },
        idempotencyKey: { type: "string" },
      },
      required: ["operation", "input"],
    },
  },
  {
    name: "get_job_status",
    description: "Inspect lifecycle status and progress of a submitted compute job.",
    inputSchema: {
      type: "object",
      properties: { jobId: { type: "string" } },
      required: ["jobId"],
    },
  },
  {
    name: "get_job_results",
    description: "Retrieve deterministic numerical metrics and payload of a completed compute job.",
    inputSchema: {
      type: "object",
      properties: { jobId: { type: "string" } },
      required: ["jobId"],
    },
  },
  {
    name: "cancel_job",
    description: "Cancel a queued or active compute job owned by the authenticated agent.",
    inputSchema: {
      type: "object",
      properties: { jobId: { type: "string" } },
      required: ["jobId"],
    },
  },
  {
    name: "list_marketplace_strategies",
    description:
      "Browse verified Strategy Marketplace templates and community listings filtered by market regime, asset class, or Robinhood Stock Token symbol.",
    inputSchema: {
      type: "object",
      properties: {
        regime: {
          type: "string",
          enum: [
            "all",
            "stock_token_alpha",
            "momentum",
            "volatility_breakout",
            "mean_reversion",
            "macro_rotation",
          ],
        },
        assetClass: {
          type: "string",
          enum: ["all", "stock_token", "crypto", "etf"],
        },
        symbol: { type: "string" },
        search: { type: "string" },
      },
    },
  },
  {
    name: "run_marketplace_backtest",
    description:
      "Run an instant causal next-open backtest on a Marketplace strategy template across any Robinhood Stock Token, ETF, or Crypto pair.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string" },
        symbol: { type: "string" },
        timeframe: { type: "string", enum: ["1m", "5m", "15m", "1h", "4h", "1d"] },
        limit: { type: "integer", default: 250 },
      },
      required: ["slug"],
    },
  },
  {
    name: "get_holder_tier",
    description:
      "Inspect live onchain $GRNT balance on Robinhood Chain (Chain ID 4663), active holder tier, and daily compute quotas.",
    inputSchema: {
      type: "object",
      properties: {
        address: {
          type: "string",
          description: "Optional wallet address (0x...). Defaults to authenticated wallet.",
        },
      },
    },
  },
];

export async function executeAgentToolCall(params: {
  toolName: string;
  args: Record<string, unknown>;
  auth: AuthenticatedContext | null;
  env: WorkerEnv;
  repo: Repository;
}): Promise<unknown> {
  const { toolName, args, auth, env, repo } = params;
  const market = new UnifiedMarketDataProvider(env);
  const orchestrator = new ComputeOrchestrator(env, repo);
  const ai = new OpenAIResponsesIntelligenceProvider(env);

  if (toolName === "get_market_data") {
    const symbol = String(args.symbol ?? "BTC/USD");
    const timeframe = (args.timeframe as Timeframe | undefined) ?? "1d";
    const limit = Number(args.limit ?? 120);
    return market.getHistoricalCandles({ symbol, timeframe, limit });
  }

  if (toolName === "get_asset_details") {
    return market.getAssetDetails(String(args.assetId ?? "BTC/USD"));
  }

  if (toolName === "list_marketplace_strategies") {
    return listMarketplaceStrategies({
      env,
      repo,
      regime: typeof args.regime === "string" ? args.regime : undefined,
      assetClass: typeof args.assetClass === "string" ? args.assetClass : undefined,
      symbol: typeof args.symbol === "string" ? args.symbol : undefined,
      search: typeof args.search === "string" ? args.search : undefined,
    });
  }

  if (toolName === "run_marketplace_backtest") {
    return runInstantMarketplaceBacktest({
      env,
      repo,
      slug: String(args.slug ?? ""),
      symbol: typeof args.symbol === "string" ? args.symbol : undefined,
      timeframe: (args.timeframe as Timeframe | undefined) ?? undefined,
      limit: typeof args.limit === "number" ? args.limit : 250,
    });
  }

  if (toolName === "get_holder_tier") {
    const explicitAddr = typeof args.address === "string" ? args.address.trim() : "";
    const resolved =
      explicitAddr || (auth ? await resolveOwnerWalletAddress(auth, repo) : null);
    if (!resolved) {
      return {
        tierId: "observer",
        tierName: "Observer",
        balanceFormatted: "0 GRNT",
        note: "Pass address (0x...) or authenticate with a wallet-bound API key.",
      };
    }
    return getWalletHolderStatus({ walletAddress: resolved, env, repo });
  }

  if (!auth) {
    throw new Error("AUTHENTICATION_REQUIRED: Provide a scoped agent API key (X-API-Key).");
  }

  if (toolName === "generate_strategy") {
    if (!hasRequiredScope(auth, "research:run")) {
      throw new Error("INSUFFICIENT_SCOPE: Requires research:run scope.");
    }
    if (!ai.isConfigured()) {
      const asset = Array.isArray(args.preferredAssets)
        ? String(args.preferredAssets[0] ?? "BTC/USD")
        : "BTC/USD";
      return {
        mode: "template_fallback_openai_unconfigured",
        strategy: createStarterStrategy(asset),
      };
    }
    return ai.generateStrategy({
      prompt: String(args.prompt ?? ""),
      preferredAssets: Array.isArray(args.preferredAssets)
        ? args.preferredAssets.map(String)
        : undefined,
      timeframe: (args.timeframe as Timeframe | undefined) ?? "1d",
    });
  }

  if (toolName === "run_backtest") {
    if (!hasRequiredScope(auth, "research:run")) {
      throw new Error("INSUFFICIENT_SCOPE: Requires research:run scope.");
    }
    return orchestrator.submitComputeJob({
      auth,
      operation: "backtest",
      input: args,
      executeInline: true,
    });
  }

  if (toolName === "optimize_strategy") {
    if (!hasRequiredScope(auth, "research:run")) {
      throw new Error("INSUFFICIENT_SCOPE: Requires research:run scope.");
    }
    return orchestrator.submitComputeJob({
      auth,
      operation: "optimize",
      input: args,
      executeInline: true,
    });
  }

  if (toolName === "simulate_market") {
    if (!hasRequiredScope(auth, "research:run")) {
      throw new Error("INSUFFICIENT_SCOPE: Requires research:run scope.");
    }
    return orchestrator.submitComputeJob({
      auth,
      operation: "simulate",
      input: args,
      executeInline: true,
    });
  }

  if (toolName === "analyze_portfolio") {
    if (!hasRequiredScope(auth, "research:run")) {
      throw new Error("INSUFFICIENT_SCOPE: Requires research:run scope.");
    }
    return orchestrator.submitComputeJob({
      auth,
      operation: "portfolio_analyze",
      input: args,
      executeInline: true,
    });
  }

  if (toolName === "estimate_compute_cost") {
    return orchestrator.createQuote({
      auth,
      operation: args.operation as ComputeOperation,
      input: (args.input as Record<string, unknown>) ?? {},
    });
  }

  if (toolName === "submit_compute_job") {
    if (!hasRequiredScope(auth, "research:run")) {
      throw new Error("INSUFFICIENT_SCOPE: Requires research:run scope.");
    }
    return orchestrator.submitComputeJob({
      auth,
      operation: args.operation as ComputeOperation,
      input: (args.input as Record<string, unknown>) ?? {},
      quoteId: typeof args.quoteId === "string" ? args.quoteId : null,
      idempotencyKey: typeof args.idempotencyKey === "string" ? args.idempotencyKey : null,
      executeInline: true,
    });
  }

  if (toolName === "get_job_status") {
    if (!hasRequiredScope(auth, "jobs:read")) {
      throw new Error("INSUFFICIENT_SCOPE: Requires jobs:read scope.");
    }
    const job = await repo.getJobById(String(args.jobId ?? ""));
    if (!job || job.userId !== auth.userId) {
      throw new Error("JOB_NOT_FOUND");
    }
    return job;
  }

  if (toolName === "get_job_results") {
    if (!hasRequiredScope(auth, "jobs:read")) {
      throw new Error("INSUFFICIENT_SCOPE: Requires jobs:read scope.");
    }
    const job = await repo.getJobById(String(args.jobId ?? ""));
    if (!job || job.userId !== auth.userId) {
      throw new Error("JOB_NOT_FOUND");
    }
    return repo.getResultByJobId(job.id);
  }

  if (toolName === "cancel_job") {
    if (!hasRequiredScope(auth, "jobs:write") && !hasRequiredScope(auth, "research:run")) {
      throw new Error("INSUFFICIENT_SCOPE: Requires jobs:write scope.");
    }
    return orchestrator.cancelJob(auth.userId, String(args.jobId ?? ""));
  }

  throw new Error(`Unknown MCP agent tool: ${toolName}`);
}
