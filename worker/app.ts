import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import {
  MarketplaceAssetClassSchema,
  MarketplaceRegimeSchema,
  StrategyDefinitionSchema,
  TimeframeSchema,
  computeStrategyDefinitionHash,
} from "@girnt/strategy-schema";
import { ComputeOrchestrator } from "./compute/orchestrator";
import { evaluateGpuPoolCompatibility } from "./compute/providers";
import { executeAgentToolCall, MCP_AGENT_TOOLS } from "./mcp";
import { buildOpenApiSpec } from "./openapi";
import {
  fetchRhjCorporateActions,
  ProviderConfigurationError,
  UnifiedMarketDataProvider,
} from "./providers/market-data";
import { OpenAIResponsesIntelligenceProvider } from "./providers/openai";
import {
  buildWalletAuthMessage,
  checkRateLimit,
  generateScopedApiKey,
  hasRequiredScope,
  issueSessionToken,
  isWalletAllowlistedAdmin,
  resolveAuthContext,
  verifySignedWalletAuth,
} from "./services/auth";
import { verifyAndRecordOnchainPayment } from "./services/payments";
import {
  attachTrialCookie,
  deriveGuestTrialIdentity,
  resolveComputeAccess,
} from "./services/free-trial";
import {
  checkWorkloadTierAllowance,
  getWalletHolderStatus,
  resolveOwnerWalletAddress,
} from "./services/holder-tiers";
import {
  listMarketplaceStrategies,
  publishCommunityMarketplaceStrategy,
  runInstantMarketplaceBacktest,
} from "./services/marketplace";
import { getRepository } from "./services/repository";
import {
  ROBINHOOD_MAINNET,
  ROBINHOOD_TESTNET,
  USDG_DECIMALS,
  USDG_MAINNET_ADDRESS,
  usdgToMinorUnits,
  type AuthenticatedContext,
  type ComputeOperation,
  type WorkerEnv,
} from "./types";

type AppVariables = {
  requestId: string;
  auth: AuthenticatedContext | null;
};

type AppEnv = {
  Bindings: WorkerEnv;
  Variables: AppVariables;
};

function okJson(c: Context<AppEnv>, data: unknown, status: 200 | 201 = 200) {
  return c.json(
    {
      ok: true,
      requestId: c.get("requestId"),
      data,
    },
    status
  );
}

function errJson(
  c: Context<AppEnv>,
  status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503,
  code: string,
  message: string,
  details?: unknown
) {
  return c.json(
    {
      ok: false,
      requestId: c.get("requestId"),
      error: {
        code,
        message,
        details: details ?? null,
      },
    },
    status
  );
}

function mapDomainError(c: Context<AppEnv>, err: unknown) {
  if (err instanceof z.ZodError) {
    return errJson(c, 400, "VALIDATION_ERROR", "Request payload failed schema validation.", err.issues);
  }
  if (err instanceof ProviderConfigurationError) {
    return errJson(c, 503, err.code, err.message);
  }
  const msg = err instanceof Error ? err.message : "Unexpected server error";
  if (msg.startsWith("AUTHENTICATION_REQUIRED:")) return errJson(c, 401, "UNAUTHORIZED", msg);
  if (msg.startsWith("INSUFFICIENT_HOLDER_TIER:")) {
    return errJson(c, 403, "INSUFFICIENT_HOLDER_TIER", msg);
  }
  if (msg.startsWith("INSUFFICIENT_SCOPE:") || msg.startsWith("UNAUTHORIZED_")) {
    return errJson(c, 403, "FORBIDDEN", msg);
  }
  if (msg.startsWith("JOB_NOT_FOUND") || msg.includes("not found")) {
    return errJson(c, 404, "NOT_FOUND", msg);
  }
  if (
    msg.startsWith("DUPLICATE_") ||
    msg.startsWith("QUOTE_ALREADY_")
  ) {
    return errJson(c, 409, "CONFLICT", msg);
  }
  if (
    msg.startsWith("INVALID_") ||
    msg.startsWith("EXPIRED_") ||
    msg.startsWith("INCORRECT_") ||
    msg.startsWith("WORKLOAD_MISMATCH") ||
    msg.startsWith("PAYMENT_QUOTE_REQUIRED") ||
    msg.startsWith("AWAITING_PAYMENT") ||
    msg.startsWith("BUDGET_EXCEEDED") ||
    msg.startsWith("DAILY_BUDGET_EXCEEDED") ||
    msg.startsWith("UNSUPPORTED_NETWORK") ||
    msg.startsWith("MAINNET_PAYMENTS_DISABLED") ||
    msg.startsWith("PAYMENTS_DISABLED") ||
    msg.startsWith("TX_")
  ) {
    const code = msg.split(":")[0] || "BAD_REQUEST";
    return errJson(c, 400, code, msg);
  }
  return errJson(c, 500, "INTERNAL_ERROR", msg);
}

export function createWorkerApp() {
  const app = new Hono<AppEnv>();

  app.use(
    "/api/*",
    cors({
      origin: (origin) => origin || "*",
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: [
        "Content-Type",
        "Authorization",
        "X-API-Key",
        "Idempotency-Key",
        "X-Girnt-Guest-Id",
      ],
      credentials: true,
    })
  );

  /* Request ID, Rate Limiting, and Auth Resolution Middleware */
  app.use("/api/*", async (c, next) => {
    const reqId = `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    c.set("requestId", reqId);
    c.header("X-Request-Id", reqId);

    const repo = getRepository(c.env);
    const auth = await resolveAuthContext(c.req.raw, c.env, repo);
    c.set("auth", auth);

    if (auth?.authMethod === "api_key") {
      await repo.recordProductEvent({
        userId: auth.userId,
        eventName: "agent_api_request",
        properties: { path: c.req.path, method: c.req.method },
      });
    }

    const clientIp =
      c.req.header("CF-Connecting-IP") ||
      c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ||
      "local";
    const rateKey = auth?.apiKeyId
      ? `key:${auth.apiKeyId}`
      : auth?.userId
        ? `usr:${auth.userId}`
        : `ip:${clientIp}`;
    const limitPerMin = auth ? 120 : 60;
    const rl = checkRateLimit(rateKey, limitPerMin);
    c.header("X-RateLimit-Remaining", String(rl.remaining));

    if (!rl.allowed) {
      return errJson(
        c,
        429,
        "RATE_LIMIT_EXCEEDED",
        "Too many API requests. Please wait before retrying."
      );
    }

    await next();
  });

  /* ------------------------------------------------------------------------
   * SYSTEM STATUS, PRICING & OPENAPI
   * ---------------------------------------------------------------------- */
  app.get("/api/v1/status", async (c) => {
    const repo = getRepository(c.env);
    const market = new UnifiedMarketDataProvider(c.env);
    const orchestrator = new ComputeOrchestrator(c.env, repo);

    const [marketStatus, providersHealth] = await Promise.all([
      market.getMarketStatus(),
      orchestrator.getProvidersHealth(),
    ]);

    return okJson(c, {
      service: "BRINX Computational Trading Infrastructure",
      version: "1.1.0",
      storageMode: repo.mode,
      marketStatus,
      providersHealth,
      capabilities: orchestrator.getProvidersCapabilities(),
      chains: {
        activeChainId: Number(c.env.ROBINHOOD_CHAIN_ID || ROBINHOOD_TESTNET.chainId),
        mainnet: ROBINHOOD_MAINNET,
        testnet: ROBINHOOD_TESTNET,
        usdgMainnetContract: USDG_MAINNET_ADDRESS,
        usdgDecimals: USDG_DECIMALS,
      },
      flags: {
        gpuEnabled: c.env.GPU_ENABLED === "true",
        gpuPoolEnabled: c.env.GPU_POOL_ENABLED === "true",
        paymentsEnabled: c.env.PAYMENTS_ENABLED === "true",
        mainnetPaymentsEnabled: c.env.MAINNET_PAYMENTS_ENABLED === "true",
        agentApiEnabled: c.env.AGENT_API_ENABLED !== "false",
        marketplaceEnabled: c.env.MARKETPLACE_ENABLED === "true",
        openAiConfigured: Boolean(c.env.OPENAI_API_KEY),
        alpacaEquitiesConfigured: Boolean(c.env.ALPACA_API_KEY && c.env.ALPACA_SECRET_KEY),
      },
      checkedAt: new Date().toISOString(),
    });
  });

  app.get("/api/v1/pricing", async (c) => {
    const repo = getRepository(c.env);
    const tiers = await repo.getPricingTiers(c.env.GPU_ENABLED === "true");
    return okJson(c, {
      currency: "USDG",
      decimals: USDG_DECIMALS,
      paymentsEnabled: c.env.PAYMENTS_ENABLED === "true",
      mainnetPaymentsEnabled: c.env.MAINNET_PAYMENTS_ENABLED === "true",
      tiers,
    });
  });

  app.get("/api/v1/trial/status", async (c) => {
    const auth = c.get("auth");
    if (auth) {
      return okJson(c, {
        authenticated: true,
        freeRunAvailable: true,
        unlimited: true,
        consumedOperation: null,
        consumedAt: null,
      });
    }
    const repo = getRepository(c.env);
    const identity = await deriveGuestTrialIdentity(c.req.raw, c.env);
    attachTrialCookie(c, identity.cookieValue, c.req.url);
    const status = await repo.getGuestTrialStatus(identity.keys);
    return okJson(c, {
      authenticated: false,
      freeRunAvailable: status === null,
      unlimited: false,
      consumedOperation: status?.operation ?? null,
      consumedAt: status?.consumedAt ?? null,
    });
  });

  app.get("/api/v1/token/tier", async (c) => {
    const repo = getRepository(c.env);
    const auth = c.get("auth");
    const queryAddress = c.req.query("address")?.trim() || null;
    const forceRefresh = c.req.query("refresh") === "1" || c.req.query("refresh") === "true";

    let walletAddress: string | null = null;
    if (auth) {
      walletAddress = await resolveOwnerWalletAddress(auth, repo);
    }
    if (!walletAddress && queryAddress && /^0x[a-fA-F0-9]{40}$/.test(queryAddress)) {
      walletAddress = queryAddress.toLowerCase();
    }

    const holderStatus = await getWalletHolderStatus({
      walletAddress,
      env: c.env,
      repo,
      forceRefresh,
    });

    return okJson(c, holderStatus);
  });

  app.get("/api/v1/openapi.json", (c) => {
    const origin = new URL(c.req.url).origin;
    return c.json(buildOpenApiSpec(origin));
  });

  /* ------------------------------------------------------------------------
   * WALLET NON-CUSTODIAL AUTHENTICATION
   * ---------------------------------------------------------------------- */
  app.post("/api/v1/auth/nonce", async (c) => {
    try {
      const schema = z.object({
        address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
        chainId: z.number().int().positive().default(ROBINHOOD_TESTNET.chainId),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);

      const urlObj = new URL(c.req.url);
      const domain = urlObj.host;
      const uri = urlObj.origin;
      const nonce = crypto.randomUUID().replace(/-/g, "");
      const issuedAt = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

      await repo.saveAuthNonce({
        nonce,
        address: body.address.toLowerCase(),
        chainId: body.chainId,
        domain,
        issuedAt,
        expiresAt,
        consumedAt: null,
      });

      const message = buildWalletAuthMessage({
        domain,
        address: body.address,
        uri,
        chainId: body.chainId,
        nonce,
        issuedAt,
        expirationTime: expiresAt,
      });

      return okJson(c, { nonce, message, expiresAt });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.post("/api/v1/auth/verify", async (c) => {
    try {
      const schema = z.object({
        address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
        chainId: z.number().int().positive(),
        nonce: z.string().min(8),
        message: z.string().min(20),
        signature: z.string().regex(/^0x[a-fA-F0-9]+$/),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);

      const nonceRec = await repo.consumeAuthNonce(body.nonce);
      if (!nonceRec || nonceRec.address.toLowerCase() !== body.address.toLowerCase()) {
        return errJson(c, 401, "INVALID_NONCE", "Authentication nonce is invalid, expired, or already consumed.");
      }

      if (!body.message.includes(`Nonce: ${body.nonce}`)) {
        return errJson(c, 401, "MESSAGE_MISMATCH", "Signed message does not match issued nonce.");
      }

      const sigValid = await verifySignedWalletAuth({
        address: body.address,
        message: body.message,
        signature: body.signature as `0x${string}`,
      });
      if (!sigValid) {
        return errJson(c, 401, "INVALID_SIGNATURE", "Cryptographic wallet signature verification failed.");
      }

      const isAdmin = isWalletAllowlistedAdmin(body.address, c.env);
      const { profile, wallet } = await repo.upsertVerifiedWalletUser({
        address: body.address,
        chainId: body.chainId,
        isAdmin,
      });

      const sessionToken = await issueSessionToken(
        {
          sub: profile.id,
          wal: wallet.address,
          cid: wallet.chainId,
          rol: profile.role,
        },
        c.env
      );

      await repo.recordProductEvent({
        userId: profile.id,
        eventName: "wallet_authenticated",
        properties: { chainId: wallet.chainId },
      });

      c.header(
        "Set-Cookie",
        `girnt_session=${encodeURIComponent(sessionToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`
      );

      return okJson(c, {
        token: sessionToken,
        profile,
        wallet,
      });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.get("/api/v1/auth/me", async (c) => {
    const auth = c.get("auth");
    if (!auth) {
      return okJson(c, { authenticated: false, profile: null, wallets: [], holderStatus: null });
    }
    const repo = getRepository(c.env);
    const [profile, wallets, dailySpendMinorUnits] = await Promise.all([
      repo.getProfileById(auth.userId),
      repo.listWalletsByUser(auth.userId),
      repo.getUserDailySpendMinorUnits(auth.userId),
    ]);
    const primaryWallet = auth.walletAddress ?? wallets[0]?.address ?? null;
    const holderStatus = await getWalletHolderStatus({
      walletAddress: primaryWallet,
      env: c.env,
      repo,
    });
    return okJson(c, {
      authenticated: true,
      authMethod: auth.authMethod,
      role: auth.role,
      profile,
      wallets,
      dailySpendMinorUnits,
      holderStatus,
    });
  });

  app.patch("/api/v1/auth/profile", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    try {
      const body = z.object({ displayName: z.string().min(1).max(60) }).parse(await c.req.json());
      const repo = getRepository(c.env);
      const updated = await repo.updateProfile(auth.userId, { displayName: body.displayName });
      return okJson(c, { profile: updated });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.post("/api/v1/auth/logout", (c) => {
    c.header("Set-Cookie", "girnt_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    return okJson(c, { loggedOut: true });
  });

  /* ------------------------------------------------------------------------
   * PUBLIC MARKET DATA & ROBINHOOD STOCK TOKENS
   * ---------------------------------------------------------------------- */
  app.get("/api/v1/markets", async (c) => {
    try {
      const market = new UnifiedMarketDataProvider(c.env);
      const symbolsParam = c.req.query("symbols");
      const symbols = symbolsParam
        ? symbolsParam.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined;
      const [assets, status] = await Promise.all([
        market.getMarketSnapshot(symbols),
        market.getMarketStatus(),
      ]);
      return okJson(c, { assets, status });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.get("/api/v1/markets/search", async (c) => {
    try {
      const q = c.req.query("q") ?? "";
      const category = c.req.query("category") ?? "all";
      const market = new UnifiedMarketDataProvider(c.env);
      const assets = await market.searchAssets(q, category);
      return okJson(c, { assets });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.get("/api/v1/stock-tokens/corporate-actions", async (c) => {
    try {
      const symbol = c.req.query("symbol") || undefined;
      const actions = await fetchRhjCorporateActions(symbol);
      return okJson(c, { corporateActions: actions.slice(0, 50) });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  /* Support slash-containing crypto symbols such as BTC%2FUSD via wildcard or :assetId */
  app.get("/api/v1/markets/:assetId/candles", async (c) => {
    try {
      const assetId = decodeURIComponent(c.req.param("assetId"));
      const tfRaw = c.req.query("timeframe") ?? "1d";
      const timeframe = TimeframeSchema.parse(tfRaw);
      const limit = Number(c.req.query("limit") ?? "240");
      const start = c.req.query("start") || undefined;
      const end = c.req.query("end") || undefined;

      const market = new UnifiedMarketDataProvider(c.env);
      const data = await market.getHistoricalCandles({
        symbol: assetId,
        timeframe,
        limit,
        start,
        end,
      });

      const repo = getRepository(c.env);
      await repo.recordProductEvent({
        userId: c.get("auth")?.userId ?? null,
        eventName: "market_chart_viewed",
        properties: { symbol: data.meta.symbol, timeframe },
      });

      return okJson(c, data);
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.get("/api/v1/markets/:assetId", async (c) => {
    try {
      const assetId = decodeURIComponent(c.req.param("assetId"));
      const market = new UnifiedMarketDataProvider(c.env);
      const details = await market.getAssetDetails(assetId);
      if (!details) {
        return errJson(c, 404, "ASSET_NOT_FOUND", `Instrument '${assetId}' was not found.`);
      }
      return okJson(c, details);
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.post("/api/v1/markets/:assetId/analyze", async (c) => {
    const repo = getRepository(c.env);
    const access = await resolveComputeAccess({
      c,
      repo,
      operation: "market_analyze",
    });
    if (!access.allowed) {
      return errJson(c, access.status, access.code, access.message);
    }

    try {
      const tierCheck = await checkWorkloadTierAllowance({
        auth: access.auth,
        isGuestTrial: access.isGuestTrial,
        env: c.env,
        repo,
      });
      if (!tierCheck.allowed) {
        await access.release();
        return errJson(c, 403, tierCheck.code, tierCheck.message);
      }

      const assetId = decodeURIComponent(c.req.param("assetId"));
      const market = new UnifiedMarketDataProvider(c.env);
      const ai = new OpenAIResponsesIntelligenceProvider(c.env);
      const details = await market.getAssetDetails(assetId);
      if (!details) {
        await access.release();
        return errJson(c, 404, "ASSET_NOT_FOUND", `Instrument '${assetId}' was not found.`);
      }

      let recentCandlesSummary = undefined;
      try {
        const hist = await market.getHistoricalCandles({
          symbol: assetId,
          timeframe: "1d",
          limit: 60,
        });
        if (hist.candles.length >= 2) {
          const first = hist.candles[0]!.close;
          const last = hist.candles[hist.candles.length - 1]!.close;
          recentCandlesSummary = {
            barCount: hist.candles.length,
            startPrice: first,
            endPrice: last,
            periodReturnPct: Math.round(((last - first) / first) * 10_000) / 100,
            highPrice: Math.max(...hist.candles.map((x) => x.high)),
            lowPrice: Math.min(...hist.candles.map((x) => x.low)),
          };
        }
      } catch {
        recentCandlesSummary = undefined;
      }

      const analysis = await ai.analyzeAsset({
        asset: details.asset,
        recentCandlesSummary,
      });
      await access.finalize();
      await tierCheck.recordRun();
      return okJson(c, {
        analysis,
        freeTrialConsumed: access.isGuestTrial,
      });
    } catch (err) {
      await access.release();
      return mapDomainError(c, err);
    }
  });

  /* ------------------------------------------------------------------------
   * WATCHLISTS
   * ---------------------------------------------------------------------- */
  app.get("/api/v1/watchlists", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Sign in with your wallet to view watchlists.");
    const repo = getRepository(c.env);
    const symbols = await repo.getWatchlistSymbols(auth.userId);
    return okJson(c, { symbols });
  });

  app.post("/api/v1/watchlists", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Sign in with your wallet to save watchlist assets.");
    try {
      const body = z.object({ symbol: z.string().min(1).max(24) }).parse(await c.req.json());
      const repo = getRepository(c.env);
      const symbols = await repo.addWatchlistSymbol(auth.userId, body.symbol);
      return okJson(c, { symbols });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.delete("/api/v1/watchlists/:symbol", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    const symbol = decodeURIComponent(c.req.param("symbol"));
    const repo = getRepository(c.env);
    const symbols = await repo.removeWatchlistSymbol(auth.userId, symbol);
    return okJson(c, { symbols });
  });

  /* ------------------------------------------------------------------------
   * STRATEGIES & QUANTITATIVE RESEARCH ENDPOINTS
   * ---------------------------------------------------------------------- */
  app.post("/api/v1/strategies/generate", async (c) => {
    const repo = getRepository(c.env);
    const access = await resolveComputeAccess({
      c,
      repo,
      operation: "strategy_generate",
    });
    if (!access.allowed) {
      return errJson(c, access.status, access.code, access.message);
    }

    try {
      const schema = z.object({
        prompt: z.string().min(4).max(2000),
        preferredAssets: z.array(z.string().min(1)).max(10).optional(),
        timeframe: TimeframeSchema.optional(),
        initialCapital: z.number().min(100).max(100_000_000).optional(),
        quoteId: z.string().uuid().optional(),
      });
      const body = schema.parse(await c.req.json());
      const tierCheck = await checkWorkloadTierAllowance({
        auth: access.auth,
        isGuestTrial: access.isGuestTrial,
        env: c.env,
        repo,
      });
      if (!tierCheck.allowed) {
        await access.release();
        return errJson(c, 403, tierCheck.code, tierCheck.message);
      }

      const orchestrator = new ComputeOrchestrator(c.env, repo);

      const { job, result } = await orchestrator.submitComputeJob({
        auth: access.auth,
        operation: "strategy_generate",
        input: body,
        quoteId: body.quoteId ?? null,
        idempotencyKey: c.req.header("Idempotency-Key") ?? null,
        executeInline: true,
      });

      if (job.status === "FAILED") {
        await access.release();
        return errJson(
          c,
          job.errorCode === "OPENAI_API_KEY_REQUIRED" ? 503 : 400,
          job.errorCode || "STRATEGY_GENERATION_FAILED",
          job.errorMessage || "Strategy generation failed."
        );
      }

      const payload = result?.resultInline as {
        strategy: z.infer<typeof StrategyDefinitionSchema>;
        rationale: string;
        model: string;
      };
      const definitionHash = await computeStrategyDefinitionHash(payload.strategy);

      await access.finalize();
      await tierCheck.recordRun();
      await repo.recordProductEvent({
        userId: access.isGuestTrial ? null : access.auth.userId,
        eventName: "strategy_generated",
        properties: {
          assets: payload.strategy.assets,
          timeframe: payload.strategy.timeframe,
          guestTrial: access.isGuestTrial,
        },
      });

      return okJson(c, {
        job,
        strategy: payload.strategy,
        definitionHash,
        rationale: payload.rationale,
        model: payload.model,
        freeTrialConsumed: access.isGuestTrial,
      });
    } catch (err) {
      await access.release();
      return mapDomainError(c, err);
    }
  });

  app.get("/api/v1/strategies", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    const repo = getRepository(c.env);
    const strategies = await repo.listStrategiesByUser(auth.userId);
    return okJson(c, { strategies });
  });

  app.post("/api/v1/strategies", async (c) => {
    const auth = c.get("auth");
    if (!auth) {
      return errJson(c, 401, "UNAUTHORIZED", "Sign in with your wallet to save strategies.");
    }
    try {
      const schema = z.object({
        strategyId: z.string().uuid().optional(),
        definition: StrategyDefinitionSchema,
        visibility: z.enum(["private", "public"]).default("private"),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);
      const definitionHash = await computeStrategyDefinitionHash(body.definition);

      if (body.strategyId) {
        const version = await repo.createStrategyVersion({
          strategyId: body.strategyId,
          userId: auth.userId,
          definition: body.definition,
          definitionHash,
        });
        const full = await repo.getStrategyById(body.strategyId);
        return okJson(c, { strategy: full?.strategy, version }, 201);
      }

      const created = await repo.createStrategy({
        userId: auth.userId,
        definition: body.definition,
        definitionHash,
        visibility: body.visibility,
      });
      return okJson(c, created, 201);
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.get("/api/v1/strategies/:id", async (c) => {
    const auth = c.get("auth");
    const repo = getRepository(c.env);
    const found = await repo.getStrategyById(c.req.param("id"));
    if (!found) {
      return errJson(c, 404, "STRATEGY_NOT_FOUND", "Strategy not found.");
    }
    if (found.strategy.visibility !== "public" && found.strategy.userId !== auth?.userId) {
      return errJson(c, 403, "FORBIDDEN", "Private strategies are accessible only to their owner.");
    }
    return okJson(c, found);
  });

  /* ---------------------------------------------------------------------- *
   * STRATEGY MARKETPLACE (v1.1.0)
   * ---------------------------------------------------------------------- */
  app.get("/api/v1/marketplace/strategies", async (c) => {
    try {
      const repo = getRepository(c.env);
      const data = await listMarketplaceStrategies({
        env: c.env,
        repo,
        regime: c.req.query("regime"),
        assetClass: c.req.query("assetClass"),
        symbol: c.req.query("symbol"),
        source: c.req.query("source"),
        search: c.req.query("search"),
      });
      return okJson(c, data);
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.get("/api/v1/marketplace/strategies/:slug", async (c) => {
    try {
      const repo = getRepository(c.env);
      const slug = c.req.param("slug");
      const { strategies } = await listMarketplaceStrategies({ env: c.env, repo });
      const item = strategies.find((s) => s.slug === slug);
      if (!item) {
        return errJson(c, 404, "STRATEGY_NOT_FOUND", `Marketplace strategy '${slug}' not found.`);
      }
      const evaluation = await runInstantMarketplaceBacktest({
        env: c.env,
        repo,
        slug,
        symbol: c.req.query("symbol") || item.primarySymbol,
      });
      return okJson(c, {
        item,
        evaluation,
      });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.post("/api/v1/marketplace/strategies/:slug/backtest", async (c) => {
    try {
      const repo = getRepository(c.env);
      const auth = c.get("auth");
      const slug = c.req.param("slug");
      const schema = z.object({
        symbol: z.string().min(1).max(24).optional(),
        timeframe: TimeframeSchema.optional(),
        limit: z.number().int().min(45).max(1000).default(250),
        candles: z.array(z.any()).optional(),
      });
      const body = schema.parse(await c.req.json().catch(() => ({})));

      /* Standard 250-bar Marketplace exploration is open; extended >250-bar runs enforce holder tier */
      if (body.limit > 250) {
        if (!auth) {
          return errJson(
            c,
            403,
            "TIER_UPGRADE_REQUIRED",
            "Connect a Robinhood Chain wallet to run Marketplace backtests above 250 historical bars."
          );
        }
        const tierCheck = await checkWorkloadTierAllowance({
          auth,
          isGuestTrial: false,
          env: c.env,
          repo,
          bars: body.limit,
        });
        if (!tierCheck.allowed) {
          return errJson(c, 403, tierCheck.code, tierCheck.message);
        }
      }

      const result = await runInstantMarketplaceBacktest({
        env: c.env,
        repo,
        slug,
        symbol: body.symbol,
        timeframe: body.timeframe,
        limit: body.limit,
        candles: body.candles,
      });

      await repo.recordProductEvent({
        userId: auth?.userId ?? null,
        eventName: "marketplace_instant_backtest",
        properties: {
          slug,
          symbol: result.symbol,
          timeframe: result.strategy.timeframe,
          bars: result.backtest.equityCurve.length,
        },
      });

      return okJson(c, result);
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.post("/api/v1/marketplace/publish", async (c) => {
    const auth = c.get("auth");
    if (!auth) {
      return errJson(
        c,
        401,
        "UNAUTHORIZED",
        "Sign in with a Robinhood Chain wallet holding 250,000+ $GRNT (Researcher tier) to publish strategies."
      );
    }
    if (auth.authMethod === "api_key" && !hasRequiredScope(auth, "research:run")) {
      return errJson(c, 403, "FORBIDDEN", "Requires research:run scope.");
    }

    try {
      const repo = getRepository(c.env);
      const schema = z.object({
        definition: StrategyDefinitionSchema,
        regime: MarketplaceRegimeSchema.default("stock_token_alpha"),
        assetClass: MarketplaceAssetClassSchema.default("stock_token"),
        compatibleSymbols: z.array(z.string().min(1).max(24)).max(8).optional(),
        tags: z.array(z.string().min(1).max(32)).max(5).optional(),
        candles: z.array(z.any()).optional(),
      });
      const body = schema.parse(await c.req.json());
      const listing = await publishCommunityMarketplaceStrategy({
        env: c.env,
        repo,
        auth,
        definition: body.definition,
        regime: body.regime,
        assetClass: body.assetClass,
        compatibleSymbols: body.compatibleSymbols,
        tags: body.tags,
        candles: body.candles,
      });

      await repo.recordProductEvent({
        userId: auth.userId,
        eventName: "marketplace_strategy_published",
        properties: { slug: listing.slug, authorTier: listing.authorTier },
      });

      return okJson(c, { listing }, 201);
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  /* Backtests */
  app.post("/api/v1/backtests", async (c) => {
    const repo = getRepository(c.env);
    const access = await resolveComputeAccess({
      c,
      repo,
      operation: "backtest",
    });
    if (!access.allowed) {
      return errJson(c, access.status, access.code, access.message);
    }

    try {
      const schema = z.object({
        strategy: StrategyDefinitionSchema,
        symbol: z.string().min(1).max(24).optional(),
        start: z.string().optional(),
        end: z.string().optional(),
        limit: z.number().int().min(20).max(5000).default(250),
        candles: z.array(z.any()).optional(),
        includeExplanation: z.boolean().default(false),
        quoteId: z.string().uuid().optional(),
        strategyVersionId: z.string().uuid().optional(),
      });
      const body = schema.parse(await c.req.json());
      const effectiveBars = body.candles ? body.candles.length : body.limit;
      const tierCheck = await checkWorkloadTierAllowance({
        auth: access.auth,
        isGuestTrial: access.isGuestTrial,
        env: c.env,
        repo,
        bars: effectiveBars,
      });
      if (!tierCheck.allowed) {
        await access.release();
        return errJson(c, 403, tierCheck.code, tierCheck.message);
      }

      const orchestrator = new ComputeOrchestrator(c.env, repo);

      const { job, result } = await orchestrator.submitComputeJob({
        auth: access.auth,
        operation: "backtest",
        input: {
          ...body,
          includeExplanation: access.isGuestTrial ? false : body.includeExplanation,
        },
        quoteId: body.quoteId ?? null,
        strategyVersionId: body.strategyVersionId ?? null,
        idempotencyKey: c.req.header("Idempotency-Key") ?? null,
        executeInline: true,
      });

      if (job.status === "FAILED") {
        await access.release();
        return errJson(
          c,
          job.errorCode === "ALPACA_CREDENTIALS_REQUIRED" ? 503 : 400,
          job.errorCode || "BACKTEST_FAILED",
          job.errorMessage || "Backtest execution failed."
        );
      }

      await access.finalize();
      await tierCheck.recordRun();
      await repo.recordProductEvent({
        userId: access.isGuestTrial ? null : access.auth.userId,
        eventName: "backtest_completed",
        properties: {
          jobId: job.id,
          symbol: body.symbol ?? body.strategy.assets[0],
          guestTrial: access.isGuestTrial,
        },
      });

      return okJson(c, {
        job,
        result: result?.resultInline ?? null,
        datasetHash: result?.datasetHash ?? null,
        engineVersion: result?.engineVersion ?? null,
        freeTrialConsumed: access.isGuestTrial,
      });
    } catch (err) {
      await access.release();
      return mapDomainError(c, err);
    }
  });

  /* Parameter Optimizer */
  app.post("/api/v1/optimizations", async (c) => {
    const repo = getRepository(c.env);
    const access = await resolveComputeAccess({
      c,
      repo,
      operation: "optimize",
    });
    if (!access.allowed) {
      return errJson(c, access.status, access.code, access.message);
    }

    try {
      const schema = z.object({
        strategy: StrategyDefinitionSchema,
        symbol: z.string().min(1).max(24).optional(),
        objective: z
          .enum(["sharpe", "max_drawdown_constrained", "profit_factor", "oos_robustness"])
          .default("sharpe"),
        maxEvaluations: z.number().int().min(4).max(500).default(64),
        maxDrawdownConstraintPct: z.number().min(2).max(90).default(35),
        limit: z.number().int().min(45).max(3000).default(250),
        candles: z.array(z.any()).optional(),
        preferGpu: z.boolean().default(false),
        includeExplanation: z.boolean().default(false),
        quoteId: z.string().uuid().optional(),
      });
      const body = schema.parse(await c.req.json());
      const effectiveBars = body.candles ? body.candles.length : body.limit;
      const tierCheck = await checkWorkloadTierAllowance({
        auth: access.auth,
        isGuestTrial: access.isGuestTrial,
        env: c.env,
        repo,
        bars: effectiveBars,
        maxEvaluations: body.maxEvaluations,
      });
      if (!tierCheck.allowed) {
        await access.release();
        return errJson(c, 403, tierCheck.code, tierCheck.message);
      }

      const cappedBody = access.isGuestTrial
        ? {
            ...body,
            maxEvaluations: Math.min(body.maxEvaluations, 36),
            preferGpu: false,
            includeExplanation: false,
          }
        : body;
      const orchestrator = new ComputeOrchestrator(c.env, repo);

      await repo.recordProductEvent({
        userId: access.isGuestTrial ? null : access.auth.userId,
        eventName: cappedBody.preferGpu ? "gpu_workload_requested" : "optimization_requested",
        properties: {
          maxEvaluations: cappedBody.maxEvaluations,
          objective: cappedBody.objective,
          guestTrial: access.isGuestTrial,
        },
      });

      const { job, result } = await orchestrator.submitComputeJob({
        auth: access.auth,
        operation: "optimize",
        input: cappedBody,
        quoteId: cappedBody.quoteId ?? null,
        preferGpu: cappedBody.preferGpu,
        idempotencyKey: c.req.header("Idempotency-Key") ?? null,
        executeInline: true,
      });

      if (job.status === "FAILED") {
        await access.release();
        return errJson(
          c,
          job.errorCode?.includes("REQUIRED") || job.errorCode?.includes("DISABLED") ? 503 : 400,
          job.errorCode || "OPTIMIZATION_FAILED",
          job.errorMessage || "Optimization failed."
        );
      }

      await access.finalize();
      await tierCheck.recordRun();
      return okJson(c, {
        job,
        result: result?.resultInline ?? null,
        gpuPoolSchedule: evaluateGpuPoolCompatibility("optimize", cappedBody, c.env),
        freeTrialConsumed: access.isGuestTrial,
      });
    } catch (err) {
      await access.release();
      return mapDomainError(c, err);
    }
  });

  /* Monte Carlo Simulator */
  app.post("/api/v1/simulations", async (c) => {
    const repo = getRepository(c.env);
    const access = await resolveComputeAccess({
      c,
      repo,
      operation: "simulate",
    });
    if (!access.allowed) {
      return errJson(c, access.status, access.code, access.message);
    }

    try {
      const schema = z.object({
        assets: z
          .array(
            z.object({
              symbol: z.string().min(1).max(24),
              weight: z.number().positive(),
              annualExpectedReturn: z.number().min(-0.95).max(3.0).optional(),
              annualVolatility: z.number().min(0.02).max(3.0).optional(),
              candles: z.array(z.any()).optional(),
            })
          )
          .min(1)
          .max(10),
        initialCapital: z.number().min(100).max(100_000_000).default(10_000),
        horizonDays: z.number().int().min(5).max(756).default(90),
        numPaths: z.number().int().min(50).max(10_000).default(1_000),
        seed: z.number().int().default(42),
        correlationMatrix: z.array(z.array(z.number())).optional(),
        includeStressScenarios: z.boolean().default(true),
        preferGpu: z.boolean().default(false),
        includeExplanation: z.boolean().default(false),
        quoteId: z.string().uuid().optional(),
      });
      const body = schema.parse(await c.req.json());
      const tierCheck = await checkWorkloadTierAllowance({
        auth: access.auth,
        isGuestTrial: access.isGuestTrial,
        env: c.env,
        repo,
        numPaths: body.numPaths,
      });
      if (!tierCheck.allowed) {
        await access.release();
        return errJson(c, 403, tierCheck.code, tierCheck.message);
      }

      const cappedBody = access.isGuestTrial
        ? {
            ...body,
            numPaths: Math.min(body.numPaths, 1000),
            preferGpu: false,
            includeExplanation: false,
          }
        : body;
      const orchestrator = new ComputeOrchestrator(c.env, repo);

      await repo.recordProductEvent({
        userId: access.isGuestTrial ? null : access.auth.userId,
        eventName: cappedBody.preferGpu ? "gpu_workload_requested" : "simulation_requested",
        properties: {
          numPaths: cappedBody.numPaths,
          horizonDays: cappedBody.horizonDays,
          guestTrial: access.isGuestTrial,
        },
      });

      const { job, result } = await orchestrator.submitComputeJob({
        auth: access.auth,
        operation: "simulate",
        input: cappedBody,
        quoteId: cappedBody.quoteId ?? null,
        preferGpu: cappedBody.preferGpu,
        idempotencyKey: c.req.header("Idempotency-Key") ?? null,
        executeInline: true,
      });

      if (job.status === "FAILED") {
        await access.release();
        return errJson(
          c,
          job.errorCode?.includes("DISABLED") ? 503 : 400,
          job.errorCode || "SIMULATION_FAILED",
          job.errorMessage || "Simulation failed."
        );
      }

      await access.finalize();
      await tierCheck.recordRun();
      return okJson(c, {
        job,
        result: result?.resultInline ?? null,
        gpuPoolSchedule: evaluateGpuPoolCompatibility("simulate", cappedBody, c.env),
        freeTrialConsumed: access.isGuestTrial,
      });
    } catch (err) {
      await access.release();
      return mapDomainError(c, err);
    }
  });

  /* Portfolio Lab */
  app.post("/api/v1/portfolio/analyze", async (c) => {
    const repo = getRepository(c.env);
    const access = await resolveComputeAccess({
      c,
      repo,
      operation: "portfolio_analyze",
    });
    if (!access.allowed) {
      return errJson(c, access.status, access.code, access.message);
    }

    try {
      const schema = z.object({
        allocations: z
          .array(
            z.object({
              symbol: z.string().min(1).max(24),
              weight: z.number().positive(),
              candles: z.array(z.any()).optional(),
            })
          )
          .min(1)
          .max(15),
        initialCapital: z.number().min(100).max(100_000_000).default(10_000),
        benchmarkSymbol: z.string().optional(),
        includeExplanation: z.boolean().default(false),
        quoteId: z.string().uuid().optional(),
      });
      const body = schema.parse(await c.req.json());
      const tierCheck = await checkWorkloadTierAllowance({
        auth: access.auth,
        isGuestTrial: access.isGuestTrial,
        env: c.env,
        repo,
      });
      if (!tierCheck.allowed) {
        await access.release();
        return errJson(c, 403, tierCheck.code, tierCheck.message);
      }

      const orchestrator = new ComputeOrchestrator(c.env, repo);

      const { job, result } = await orchestrator.submitComputeJob({
        auth: access.auth,
        operation: "portfolio_analyze",
        input: {
          ...body,
          includeExplanation: access.isGuestTrial ? false : body.includeExplanation,
        },
        quoteId: body.quoteId ?? null,
        idempotencyKey: c.req.header("Idempotency-Key") ?? null,
        executeInline: true,
      });

      if (job.status === "FAILED") {
        await access.release();
        return errJson(
          c,
          job.errorCode === "ALPACA_CREDENTIALS_REQUIRED" ? 503 : 400,
          job.errorCode || "PORTFOLIO_ANALYSIS_FAILED",
          job.errorMessage || "Portfolio analysis failed."
        );
      }

      await access.finalize();
      await tierCheck.recordRun();
      return okJson(c, {
        job,
        result: result?.resultInline ?? null,
        freeTrialConsumed: access.isGuestTrial,
      });
    } catch (err) {
      await access.release();
      return mapDomainError(c, err);
    }
  });

  /* ------------------------------------------------------------------------
   * COMPUTE QUOTES, JOBS & EXPLORER
   * ---------------------------------------------------------------------- */
  app.post("/api/v1/compute/quote", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    try {
      const schema = z.object({
        operation: z.enum([
          "strategy_generate",
          "backtest",
          "optimize",
          "simulate",
          "portfolio_analyze",
        ]),
        input: z.record(z.unknown()),
        preferGpu: z.boolean().default(false),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);
      const orchestrator = new ComputeOrchestrator(c.env, repo);

      const quote = await orchestrator.createQuote({
        auth,
        operation: body.operation as ComputeOperation,
        input: body.input,
        preferGpu: body.preferGpu,
      });
      return okJson(c, { quote });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.post("/api/v1/compute/jobs", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    if (!hasRequiredScope(auth, "research:run")) {
      return errJson(c, 403, "FORBIDDEN", "API key lacks research:run scope.");
    }
    try {
      const schema = z.object({
        operation: z.enum([
          "strategy_generate",
          "backtest",
          "optimize",
          "simulate",
          "portfolio_analyze",
        ]),
        input: z.record(z.unknown()),
        quoteId: z.string().uuid().optional(),
        strategyVersionId: z.string().uuid().optional(),
        preferGpu: z.boolean().default(false),
        async: z.boolean().default(false),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);
      const orchestrator = new ComputeOrchestrator(c.env, repo);

      let safeWaitUntil: ((promise: Promise<unknown>) => void) | undefined;
      try {
        safeWaitUntil = c.executionCtx?.waitUntil?.bind(c.executionCtx);
      } catch {
        safeWaitUntil = undefined;
      }

      const submitted = await orchestrator.submitComputeJob({
        auth,
        operation: body.operation as ComputeOperation,
        input: body.input,
        quoteId: body.quoteId ?? null,
        strategyVersionId: body.strategyVersionId ?? null,
        preferGpu: body.preferGpu,
        idempotencyKey: c.req.header("Idempotency-Key") ?? null,
        executeInline: !body.async,
        waitUntil: safeWaitUntil,
      });

      return okJson(c, submitted, 201);
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.get("/api/v1/compute/jobs", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    if (!hasRequiredScope(auth, "jobs:read")) {
      return errJson(c, 403, "FORBIDDEN", "API key lacks jobs:read scope.");
    }
    const repo = getRepository(c.env);
    const jobs = await repo.listJobsByUser(auth.userId, 50);
    return okJson(c, { jobs });
  });

  app.get("/api/v1/compute/explorer", async (c) => {
    const repo = getRepository(c.env);
    const orchestrator = new ComputeOrchestrator(c.env, repo);
    const [summary, providersHealth] = await Promise.all([
      repo.getComputeExplorerSummary(),
      orchestrator.getProvidersHealth(),
    ]);
    return okJson(c, { summary, providersHealth });
  });

  app.get("/api/v1/jobs/:id", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    if (!hasRequiredScope(auth, "jobs:read")) {
      return errJson(c, 403, "FORBIDDEN", "API key lacks jobs:read scope.");
    }
    const repo = getRepository(c.env);
    const job = await repo.getJobById(c.req.param("id"));
    if (!job || job.userId !== auth.userId) {
      return errJson(c, 404, "JOB_NOT_FOUND", "Compute job not found.");
    }
    const payment = job.quoteId ? await repo.getPaymentByQuoteId(job.quoteId) : null;
    return okJson(c, { job, payment });
  });

  app.get("/api/v1/jobs/:id/result", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    if (!hasRequiredScope(auth, "jobs:read")) {
      return errJson(c, 403, "FORBIDDEN", "API key lacks jobs:read scope.");
    }
    const repo = getRepository(c.env);
    const job = await repo.getJobById(c.req.param("id"));
    if (!job || job.userId !== auth.userId) {
      return errJson(c, 404, "JOB_NOT_FOUND", "Compute job not found.");
    }
    const result = await repo.getResultByJobId(job.id);
    if (!result) {
      return errJson(c, 404, "RESULT_NOT_READY", `Job status is ${job.status}; result not yet available.`);
    }
    return okJson(c, { job, result });
  });

  app.post("/api/v1/jobs/:id/cancel", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    if (!hasRequiredScope(auth, "jobs:write") && !hasRequiredScope(auth, "research:run")) {
      return errJson(c, 403, "FORBIDDEN", "API key lacks jobs:write scope.");
    }
    try {
      const repo = getRepository(c.env);
      const orchestrator = new ComputeOrchestrator(c.env, repo);
      const cancelled = await orchestrator.cancelJob(auth.userId, c.req.param("id"));
      return okJson(c, { job: cancelled });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  /* ------------------------------------------------------------------------
   * ONCHAIN PAYMENTS (ROBINHOOD CHAIN USDG)
   * ---------------------------------------------------------------------- */
  app.post("/api/v1/payments/verify", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    try {
      const schema = z.object({
        quoteId: z.string().uuid(),
        chainId: z.number().int().positive(),
        transactionHash: z.string().min(66).max(66),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);

      const payment = await verifyAndRecordOnchainPayment({
        auth,
        quoteId: body.quoteId,
        chainId: body.chainId,
        transactionHash: body.transactionHash,
        env: c.env,
        repo,
      });

      return okJson(c, { payment });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.get("/api/v1/payments", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    const repo = getRepository(c.env);
    const [payments, usage] = await Promise.all([
      repo.listPaymentsByUser(auth.userId),
      repo.listUsageByUser(auth.userId),
    ]);
    return okJson(c, { payments, usage });
  });

  app.get("/api/v1/payments/:id", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    const repo = getRepository(c.env);
    const payment = await repo.getPaymentById(c.req.param("id"));
    if (!payment || payment.userId !== auth.userId) {
      return errJson(c, 404, "PAYMENT_NOT_FOUND", "Payment receipt not found.");
    }
    return okJson(c, { payment });
  });

  /* ------------------------------------------------------------------------
   * EXTERNAL AGENTS, SCOPED API KEYS & MCP JSON-RPC
   * ---------------------------------------------------------------------- */
  app.get("/api/v1/agents", async (c) => {
    const auth = c.get("auth");
    if (!auth) return errJson(c, 401, "UNAUTHORIZED", "Authentication required.");
    const repo = getRepository(c.env);
    const [agents, apiKeys, usage] = await Promise.all([
      repo.listAgentProfiles(auth.userId),
      repo.listApiKeys(auth.userId),
      repo.listUsageByUser(auth.userId),
    ]);
    return okJson(c, {
      agents,
      apiKeys: apiKeys.map((k) => ({
        id: k.id,
        agentProfileId: k.agentProfileId,
        name: k.name,
        keyPrefix: k.keyPrefix,
        scopes: k.scopes,
        perJobLimitMinorUnits: k.perJobLimitMinorUnits,
        dailyBudgetMinorUnits: k.dailyBudgetMinorUnits,
        revokedAt: k.revokedAt,
        lastUsedAt: k.lastUsedAt,
        createdAt: k.createdAt,
      })),
      usage,
    });
  });

  app.post("/api/v1/agents", async (c) => {
    const auth = c.get("auth");
    if (!auth || auth.authMethod !== "session") {
      return errJson(c, 401, "SESSION_REQUIRED", "Sign in with your verified wallet to register agents.");
    }
    try {
      const schema = z.object({
        name: z.string().min(2).max(80),
        description: z.string().max(400).default(""),
        framework: z
          .enum(["openclaw", "python", "langchain", "mcp", "custom"])
          .default("custom"),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);
      const agent = await repo.createAgentProfile({
        userId: auth.userId,
        name: body.name,
        description: body.description,
        framework: body.framework,
      });

      await repo.recordProductEvent({
        userId: auth.userId,
        eventName: "agent_registered",
        properties: { framework: body.framework },
      });

      return okJson(c, { agent }, 201);
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.post("/api/v1/api-keys", async (c) => {
    const auth = c.get("auth");
    if (!auth || auth.authMethod !== "session") {
      return errJson(c, 401, "SESSION_REQUIRED", "Sign in with your verified wallet to issue API keys.");
    }
    try {
      const schema = z.object({
        name: z.string().min(2).max(80),
        agentProfileId: z.string().uuid().nullable().optional(),
        scopes: z
          .array(z.enum(["markets:read", "research:run", "jobs:read", "jobs:write"]))
          .min(1)
          .default(["markets:read", "research:run", "jobs:read"]),
        perJobLimitUsdg: z.string().default("5.00"),
        dailyBudgetUsdg: z.string().default("25.00"),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);

      const existingKeys = await repo.listApiKeys(auth.userId);
      const activeKeyCount = existingKeys.filter((k) => k.revokedAt === null).length;
      const ownerWallet = await resolveOwnerWalletAddress(auth, repo);
      const holderStatus = await getWalletHolderStatus({
        walletAddress: ownerWallet,
        env: c.env,
        repo,
      });
      if (activeKeyCount >= holderStatus.tier.maxApiKeys) {
        return errJson(
          c,
          403,
          "TIER_UPGRADE_REQUIRED",
          `${holderStatus.tier.name} tier allows up to ${holderStatus.tier.maxApiKeys} active Agent API keys (${holderStatus.balanceFormatted}). Hold more $GRNT or revoke an unused key.`
        );
      }

      const { plaintextKey, keyHash, keyPrefix } = await generateScopedApiKey();

      const record = await repo.createApiKey({
        userId: auth.userId,
        agentProfileId: body.agentProfileId ?? null,
        name: body.name,
        keyHash,
        keyPrefix,
        scopes: body.scopes,
        perJobLimitMinorUnits: usdgToMinorUnits(body.perJobLimitUsdg),
        dailyBudgetMinorUnits: usdgToMinorUnits(body.dailyBudgetUsdg),
      });

      /* Plaintext API key is returned ONCE upon creation and never persisted */
      return okJson(
        c,
        {
          plaintextKey,
          apiKey: {
            id: record.id,
            name: record.name,
            keyPrefix: record.keyPrefix,
            scopes: record.scopes,
            perJobLimitMinorUnits: record.perJobLimitMinorUnits,
            dailyBudgetMinorUnits: record.dailyBudgetMinorUnits,
            createdAt: record.createdAt,
          },
        },
        201
      );
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.delete("/api/v1/api-keys/:id", async (c) => {
    const auth = c.get("auth");
    if (!auth || auth.authMethod !== "session") {
      return errJson(c, 401, "SESSION_REQUIRED", "Wallet session required to revoke API keys.");
    }
    const repo = getRepository(c.env);
    const ok = await repo.revokeApiKey(auth.userId, c.req.param("id"));
    if (!ok) {
      return errJson(c, 404, "KEY_NOT_FOUND", "API key not found.");
    }
    return okJson(c, { revoked: true, id: c.req.param("id") });
  });

  /* JSON-RPC 2.0 MCP Endpoint for Autonomous Agents */
  app.post("/api/v1/mcp", async (c) => {
    const repo = getRepository(c.env);
    const auth = c.get("auth");
    try {
      const rpc = z
        .object({
          jsonrpc: z.literal("2.0"),
          id: z.union([z.string(), z.number(), z.null()]),
          method: z.string(),
          params: z.record(z.unknown()).optional(),
        })
        .parse(await c.req.json());

      if (rpc.method === "initialize") {
        return c.json({
          jsonrpc: "2.0",
          id: rpc.id,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "girnt-mcp-compute", version: "1.1.0" },
          },
        });
      }

      if (rpc.method === "tools/list") {
        return c.json({
          jsonrpc: "2.0",
          id: rpc.id,
          result: { tools: MCP_AGENT_TOOLS },
        });
      }

      if (rpc.method === "tools/call") {
        const toolName = String(rpc.params?.name ?? "");
        const args = (rpc.params?.arguments as Record<string, unknown>) ?? {};
        const out = await executeAgentToolCall({
          toolName,
          args,
          auth,
          env: c.env,
          repo,
        });
        return c.json({
          jsonrpc: "2.0",
          id: rpc.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(out) }],
          },
        });
      }

      return c.json({
        jsonrpc: "2.0",
        id: rpc.id,
        error: { code: -32601, message: `Unsupported MCP method: ${rpc.method}` },
      });
    } catch (err) {
      return c.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32000,
            message: err instanceof Error ? err.message : "MCP execution failed",
          },
        },
        400
      );
    }
  });

  /* ------------------------------------------------------------------------
   * DEMAND VALIDATION, GPU EARLY ACCESS & FEEDBACK
   * ---------------------------------------------------------------------- */
  app.post("/api/v1/events", async (c) => {
    try {
      const schema = z.object({
        eventName: z.string().min(2).max(64),
        sessionId: z.string().max(64).optional(),
        properties: z.record(z.unknown()).optional(),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);
      await repo.recordProductEvent({
        userId: c.get("auth")?.userId ?? null,
        sessionId: body.sessionId ?? null,
        eventName: body.eventName,
        properties: body.properties ?? {},
      });
      return okJson(c, { tracked: true });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.post("/api/v1/gpu-early-access", async (c) => {
    try {
      const schema = z.object({
        workloadType: z.string().min(2).max(120),
        expectedFrequency: z.string().min(2).max(80),
        requestedComputeScale: z.string().min(2).max(120),
        estimatedBudgetUsdg: z.string().default("25.00"),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);
      const userId = c.get("auth")?.userId ?? null;

      const submission = await repo.submitGpuEarlyAccess({
        userId,
        workloadType: body.workloadType,
        expectedFrequency: body.expectedFrequency,
        requestedComputeScale: body.requestedComputeScale,
        estimatedBudgetMinorUnits: usdgToMinorUnits(body.estimatedBudgetUsdg),
      });

      await repo.recordProductEvent({
        userId,
        eventName: "gpu_early_access_registered",
        properties: { workloadType: body.workloadType },
      });

      return okJson(c, { submission }, 201);
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.post("/api/v1/feedback", async (c) => {
    try {
      const schema = z.object({
        category: z.enum(["strategy_lab", "markets", "gpu_compute", "agent_api", "general"]),
        message: z.string().min(5).max(1500),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);
      const item = await repo.submitFeedback({
        userId: c.get("auth")?.userId ?? null,
        category: body.category,
        message: body.message,
      });
      return okJson(c, { feedback: item }, 201);
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  /* ------------------------------------------------------------------------
   * SERVER-AUTHORIZED ADMIN DASHBOARD
   * ---------------------------------------------------------------------- */
  app.get("/api/v1/admin/overview", async (c) => {
    const auth = c.get("auth");
    if (!auth || auth.role !== "admin") {
      return errJson(
        c,
        403,
        "ADMIN_AUTHORIZATION_REQUIRED",
        "Server-verified administrator authorization is required."
      );
    }
    const repo = getRepository(c.env);
    const overview = await repo.getAdminOverview();
    return okJson(c, overview);
  });

  app.post("/api/v1/admin/config", async (c) => {
    const auth = c.get("auth");
    if (!auth || auth.role !== "admin") {
      return errJson(
        c,
        403,
        "ADMIN_AUTHORIZATION_REQUIRED",
        "Server-verified administrator authorization is required."
      );
    }
    try {
      const schema = z.object({
        key: z.string().min(2).max(64),
        value: z.unknown(),
      });
      const body = schema.parse(await c.req.json());
      const repo = getRepository(c.env);
      const audit = await repo.setPlatformConfig(auth.userId, body.key, body.value);
      return okJson(c, { audit });
    } catch (err) {
      return mapDomainError(c, err);
    }
  });

  app.all("/api/*", (c) => {
    return errJson(c, 404, "ENDPOINT_NOT_FOUND", `API endpoint ${c.req.path} does not exist.`);
  });

  return app;
}

export const app = createWorkerApp();
