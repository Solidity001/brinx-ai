export function buildOpenApiSpec(baseUrl = "https://brinx.lol") {
  return {
    openapi: "3.1.0",
    info: {
      title: "BRINX Computational Trading Infrastructure API",
      version: "1.1.0",
      description:
        "Unified REST API for financial market telemetry, Strategy Marketplace verified templates, natural-language strategy synthesis, deterministic quantitative backtesting, parameter optimization, Monte Carlo simulation, onchain $GRNT holder tier verification, and USDG compute authorization on Robinhood Chain (Chain ID 4663).",
      contact: {
        name: "BRINX",
        url: "https://brinx.lol",
      },
      license: {
        name: "MIT",
        url: "https://github.com/BrinxCompute/brinxai/blob/main/LICENSE",
      },
    },
    externalDocs: {
      description: "BRINX Open Source Repository & Changelog",
      url: "https://github.com/BrinxCompute/brinxai",
    },
    servers: [
      {
        url: baseUrl,
        description: "BRINX Production & Edge Runtime",
      },
    ],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
          description: "Scoped agent API key prefixed with gk_live_",
        },
        BearerAuth: {
          type: "http",
          scheme: "bearer",
          description: "Signed wallet session token or scoped agent API key",
        },
      },
    },
    paths: {
      "/api/v1/markets": {
        get: {
          summary: "List market snapshot across Crypto, US Equities, ETFs, and Robinhood Stock Tokens",
          tags: ["Markets"],
          responses: { "200": { description: "Normalized market asset snapshot" } },
        },
      },
      "/api/v1/markets/search": {
        get: {
          summary: "Search market instruments and 200+ Robinhood Stock Tokens",
          tags: ["Markets"],
          parameters: [
            { name: "q", in: "query", schema: { type: "string" } },
            {
              name: "category",
              in: "query",
              schema: { type: "string", enum: ["all", "crypto", "equity", "etf", "stock_token"] },
            },
          ],
          responses: { "200": { description: "Matching instruments" } },
        },
      },
      "/api/v1/markets/{assetId}": {
        get: {
          summary: "Get detailed quote, Stock Token metadata, and corporate actions",
          tags: ["Markets"],
          parameters: [{ name: "assetId", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Asset details" } },
        },
      },
      "/api/v1/markets/{assetId}/candles": {
        get: {
          summary: "Fetch normalized historical OHLCV candles",
          tags: ["Markets"],
          parameters: [
            { name: "assetId", in: "path", required: true, schema: { type: "string" } },
            {
              name: "timeframe",
              in: "query",
              schema: { type: "string", enum: ["1m", "5m", "15m", "1h", "4h", "1d"] },
            },
            { name: "limit", in: "query", schema: { type: "integer", default: 240 } },
          ],
          responses: { "200": { description: "Chronological OHLCV candles and dataset metadata" } },
        },
      },
      "/api/v1/marketplace/strategies": {
        get: {
          summary: "List verified Strategy Marketplace templates and community listings across market regimes and Robinhood Stock Tokens",
          tags: ["Marketplace"],
          parameters: [
            {
              name: "regime",
              in: "query",
              schema: {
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
            },
            {
              name: "assetClass",
              in: "query",
              schema: { type: "string", enum: ["all", "stock_token", "crypto", "etf"] },
            },
            { name: "symbol", in: "query", schema: { type: "string" } },
            { name: "search", in: "query", schema: { type: "string" } },
          ],
          responses: { "200": { description: "Verified marketplace templates and OOS benchmark metrics" } },
        },
      },
      "/api/v1/marketplace/strategies/{slug}": {
        get: {
          summary: "Inspect a Strategy Marketplace template, rule schema, and full causal backtest report",
          tags: ["Marketplace"],
          parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Marketplace strategy details and backtest tearsheet" } },
        },
      },
      "/api/v1/marketplace/strategies/{slug}/backtest": {
        post: {
          summary: "Run an instant causal backtest of a Marketplace template on any Robinhood Stock Token, ETF, or Crypto pair",
          tags: ["Marketplace"],
          parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Deterministic next-open backtest metrics and OOS split" } },
        },
      },
      "/api/v1/marketplace/publish": {
        post: {
          summary: "Publish a verified StrategyDefinition to the public Marketplace (requires Researcher 250K+ $GRNT tier)",
          tags: ["Marketplace"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          responses: { "201": { description: "Published community marketplace strategy with verified OOS metrics" } },
        },
      },
      "/api/v1/strategies/generate": {
        post: {
          summary: "Synthesize a validated StrategyDefinition via Girnt Intelligence",
          tags: ["Strategies"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          responses: { "200": { description: "Validated strategy schema and rationale" } },
        },
      },
      "/api/v1/strategies": {
        get: {
          summary: "List user saved strategies",
          tags: ["Strategies"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          responses: { "200": { description: "Saved strategy list" } },
        },
        post: {
          summary: "Save a validated strategy definition and create version 1",
          tags: ["Strategies"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          responses: { "201": { description: "Created strategy and version hash" } },
        },
      },
      "/api/v1/backtests": {
        post: {
          summary: "Execute a deterministic historical backtest",
          tags: ["Research"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          responses: { "200": { description: "Compute job and deterministic backtest metrics" } },
        },
      },
      "/api/v1/optimizations": {
        post: {
          summary: "Execute bounded multi-parameter strategy optimization",
          tags: ["Research"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          responses: { "200": { description: "Ranked configurations, heatmaps, and OOS metrics" } },
        },
      },
      "/api/v1/simulations": {
        post: {
          summary: "Execute seeded correlated Monte Carlo market simulation",
          tags: ["Research"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          responses: { "200": { description: "Percentile fan, VaR, Expected Shortfall, and stress tests" } },
        },
      },
      "/api/v1/portfolio/analyze": {
        post: {
          summary: "Analyze hypothetical multi-asset portfolio risk and correlations",
          tags: ["Research"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          responses: { "200": { description: "Portfolio analytics, HHI concentration, and stress scenarios" } },
        },
      },
      "/api/v1/compute/quote": {
        post: {
          summary: "Create an expiring USDG price quote bound to an exact workload hash",
          tags: ["Compute"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          responses: { "200": { description: "Expiring compute quote" } },
        },
      },
      "/api/v1/compute/jobs": {
        post: {
          summary: "Submit an authorized computational job",
          tags: ["Compute"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          responses: { "201": { description: "Submitted compute job" } },
        },
      },
      "/api/v1/jobs/{id}": {
        get: {
          summary: "Get compute job status and metadata",
          tags: ["Compute"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Job lifecycle state" } },
        },
      },
      "/api/v1/jobs/{id}/result": {
        get: {
          summary: "Retrieve persisted quantitative compute result",
          tags: ["Compute"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Computed metrics and payload" } },
        },
      },
      "/api/v1/jobs/{id}/cancel": {
        post: {
          summary: "Cancel a queued or running compute job",
          tags: ["Compute"],
          security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Cancelled job record" } },
        },
      },
      "/api/v1/payments/verify": {
        post: {
          summary: "Verify onchain Robinhood Chain USDG transaction for a compute quote",
          tags: ["Payments"],
          security: [{ BearerAuth: [] }],
          responses: { "200": { description: "Verified payment receipt" } },
        },
      },
      "/api/v1/payments/{id}": {
        get: {
          summary: "Retrieve verified payment receipt",
          tags: ["Payments"],
          security: [{ BearerAuth: [] }],
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Payment record" } },
        },
      },
      "/api/v1/agents": {
        get: {
          summary: "List registered external agent profiles",
          tags: ["Agents"],
          security: [{ BearerAuth: [] }],
          responses: { "200": { description: "Agent profiles" } },
        },
        post: {
          summary: "Create an external agent profile",
          tags: ["Agents"],
          security: [{ BearerAuth: [] }],
          responses: { "201": { description: "Created agent profile" } },
        },
      },
      "/api/v1/api-keys": {
        post: {
          summary: "Issue a scoped, budget-capped agent API key (plaintext shown once)",
          tags: ["Agents"],
          security: [{ BearerAuth: [] }],
          responses: { "201": { description: "Issued API key" } },
        },
      },
      "/api/v1/api-keys/{id}": {
        delete: {
          summary: "Revoke an agent API key",
          tags: ["Agents"],
          security: [{ BearerAuth: [] }],
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Revocation confirmation" } },
        },
      },
      "/api/v1/token/tier": {
        get: {
          summary: "Resolve live onchain $GRNT balance, active holder tier, and daily compute quotas on Robinhood Chain (Chain ID 4663)",
          tags: ["Token"],
          parameters: [
            { name: "address", in: "query", schema: { type: "string" } },
            { name: "refresh", in: "query", schema: { type: "string", enum: ["1"] } },
          ],
          responses: { "200": { description: "Verified wallet holder tier and unlocked compute limits" } },
        },
      },
      "/api/v1/trial/status": {
        get: {
          summary: "Check guest single free run availability",
          tags: ["Research"],
          responses: { "200": { description: "Guest trial eligibility state" } },
        },
      },
      "/api/v1/mcp": {
        post: {
          summary: "Model Context Protocol (JSON-RPC 2.0) 15-tool quantitative endpoint",
          tags: ["Agents"],
          responses: { "200": { description: "JSON-RPC 2.0 MCP response" } },
        },
      },
      "/api/v1/status": {
        get: {
          summary: "Get live operational health across compute, market feeds, and storage",
          tags: ["System"],
          responses: { "200": { description: "System telemetry status" } },
        },
      },
    },
  };
}
