import type { StrategyDefinition } from "@girnt/strategy-schema";

export interface GirntClientOptions {
  baseUrl?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

export class GirntClient {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GirntClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "http://localhost:5173").replace(/\/$/, "");
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    idempotencyKey?: string
  ): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Content-Type", "application/json");
    if (this.apiKey) {
      headers.set("X-API-Key", this.apiKey);
    }
    if (idempotencyKey) {
      headers.set("Idempotency-Key", idempotencyKey);
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });
    const body = (await res.json()) as
      | { ok: true; data: T }
      | { ok: false; error?: { message?: string } };
    if (!res.ok || body.ok === false) {
      throw new Error(
        ("error" in body && body.error?.message) || `Girnt API Error (${res.status})`
      );
    }
    return body.data;
  }

  getMarkets(params?: { symbols?: string }) {
    const qs = new URLSearchParams();
    if (params?.symbols) qs.set("symbols", params.symbols);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return this.request(`/api/v1/markets${suffix}`);
  }

  getAssetDetails(assetId: string) {
    return this.request(`/api/v1/markets/${encodeURIComponent(assetId)}`);
  }

  getCandles(assetId: string, timeframe = "1d", limit = 250) {
    return this.request(
      `/api/v1/markets/${encodeURIComponent(assetId)}/candles?timeframe=${timeframe}&limit=${limit}`
    );
  }

  generateStrategy(input: {
    prompt: string;
    preferredAssets?: string[];
    timeframe?: string;
    initialCapital?: number;
  }) {
    return this.request("/api/v1/strategies/generate", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  runBacktest(
    input: {
      strategy: StrategyDefinition;
      symbol: string;
      limit?: number;
      includeExplanation?: boolean;
      quoteId?: string;
    },
    idempotencyKey?: string
  ) {
    return this.request(
      "/api/v1/backtests",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
      idempotencyKey
    );
  }

  optimizeStrategy(
    input: {
      strategy: StrategyDefinition;
      symbol: string;
      objective?: "sharpe" | "max_drawdown_constrained" | "profit_factor" | "oos_robustness";
      maxEvaluations?: number;
    },
    idempotencyKey?: string
  ) {
    return this.request(
      "/api/v1/optimizations",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
      idempotencyKey
    );
  }

  simulateMarket(
    input: {
      assets: Array<{ symbol: string; weight: number }>;
      initialCapital?: number;
      horizonDays?: number;
      numPaths?: number;
      seed?: number;
    },
    idempotencyKey?: string
  ) {
    return this.request(
      "/api/v1/simulations",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
      idempotencyKey
    );
  }

  analyzePortfolio(input: {
    allocations: Array<{ symbol: string; weight: number }>;
    initialCapital?: number;
    benchmarkSymbol?: string;
  }) {
    return this.request("/api/v1/portfolio/analyze", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  estimateComputeCost(operation: string, input: Record<string, unknown>) {
    return this.request("/api/v1/compute/quote", {
      method: "POST",
      body: JSON.stringify({ operation, input }),
    });
  }

  submitComputeJob(
    payload: {
      operation: string;
      input: Record<string, unknown>;
      quoteId?: string;
      async?: boolean;
    },
    idempotencyKey?: string
  ) {
    return this.request(
      "/api/v1/compute/jobs",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      idempotencyKey
    );
  }

  getJobStatus(jobId: string) {
    return this.request(`/api/v1/jobs/${encodeURIComponent(jobId)}`);
  }

  getJobResult(jobId: string) {
    return this.request(`/api/v1/jobs/${encodeURIComponent(jobId)}/result`);
  }

  cancelJob(jobId: string) {
    return this.request(`/api/v1/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
    });
  }

  listMarketplaceStrategies(params?: {
    regime?: string;
    assetClass?: string;
    symbol?: string;
    search?: string;
  }) {
    const qs = new URLSearchParams();
    if (params?.regime) qs.set("regime", params.regime);
    if (params?.assetClass) qs.set("assetClass", params.assetClass);
    if (params?.symbol) qs.set("symbol", params.symbol);
    if (params?.search) qs.set("search", params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return this.request(`/api/v1/marketplace/strategies${suffix}`);
  }

  runMarketplaceBacktest(
    slug: string,
    input?: { symbol?: string; timeframe?: string; limit?: number }
  ) {
    return this.request(
      `/api/v1/marketplace/strategies/${encodeURIComponent(slug)}/backtest`,
      {
        method: "POST",
        body: JSON.stringify(input ?? {}),
      }
    );
  }

  getHolderTier(address?: string) {
    const qs = address ? `?address=${encodeURIComponent(address)}` : "";
    return this.request(`/api/v1/token/tier${qs}`);
  }
}
