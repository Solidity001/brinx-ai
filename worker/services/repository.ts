import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  MarketplaceAssetClass,
  MarketplaceRegime,
  StrategyDefinition,
} from "@girnt/strategy-schema";

import {
  DEFAULT_PRICING_TIERS,
  type AgentProfileRecord,
  type ApiKeyRecord,
  type ComputeJobRecord,
  type ComputeJobStatus,
  type ComputeOperation,
  type ComputeProviderId,
  type ComputeQuoteRecord,
  type ComputeResultRecord,
  type ComputeTierId,
  type ExecutionTypeLabel,
  type PaymentRecord,
  type PricingTierConfig,
  type ProfileRecord,
  type StrategyRecord,
  type StrategyVersionRecord,
  type UsageRecord,
  type WalletRecord,
  type WorkerEnv,
} from "../types";

export interface NonceRecord {
  nonce: string;
  address: string;
  chainId: number;
  domain: string;
  issuedAt: string;
  expiresAt: string;
  consumedAt: string | null;
}

export interface GpuEarlyAccessSubmission {
  id: string;
  userId: string | null;
  workloadType: string;
  expectedFrequency: string;
  requestedComputeScale: string;
  estimatedBudgetMinorUnits: number;
  createdAt: string;
}

export interface FeedbackSubmission {
  id: string;
  userId: string | null;
  category: string;
  message: string;
  createdAt: string;
}

export interface ProductEventRecord {
  id: string;
  userId: string | null;
  sessionId: string | null;
  eventName: string;
  properties: Record<string, unknown>;
  createdAt: string;
}

export interface AdminAuditRecord {
  id: string;
  adminUserId: string;
  action: string;
  targetKey: string;
  previousValue: unknown;
  nextValue: unknown;
  createdAt: string;
}

export interface MarketplaceVerifiedMetricsSnapshot {
  symbol: string;
  timeframe: string;
  barCount: number;
  datasetHash: string;
  totalReturnPct: number;
  annualizedReturnPct: number | null;
  outOfSampleReturnPct: number | null;
  sharpeRatio: number | null;
  sortinoRatio: number | null;
  maxDrawdownPct: number;
  winRatePct: number | null;
  profitFactor: number | null;
  tradeCount: number;
  sparkline: number[];
  evaluatedAt: string;
}

export interface CommunityMarketplaceListingRecord {
  slug: string;
  userId: string;
  authorAddress: string;
  authorName: string;
  authorTier: "Researcher" | "Strategist" | "Autonomous Desk";
  regime: MarketplaceRegime;
  assetClass: MarketplaceAssetClass;
  primarySymbol: string;
  compatibleSymbols: string[];
  tags: string[];
  definition: StrategyDefinition;
  definitionHash: string;
  verifiedMetrics: MarketplaceVerifiedMetricsSnapshot;
  publishedAt: string;
}


export interface ComputeExplorerSummary {
  completedJobs: number;
  completedBacktests: number;
  completedOptimizations: number;
  completedSimulations: number;
  completedAiInferences: number;
  totalParameterEvaluations: number;
  totalSimulatedPaths: number;
  confirmedPaymentsCount: number;
  confirmedPaymentsMinorUnits: number;
  averageExecutionDurationMs: number | null;
  activeApiKeysCount: number;
  recentPublicActivity: Array<{
    id: string;
    operation: ComputeOperation;
    executionType: ExecutionTypeLabel;
    status: ComputeJobStatus;
    durationMs: number | null;
    createdAt: string;
  }>;
}

export interface Repository {
  readonly mode: "supabase" | "memory";

  /* Auth & Profiles */
  saveAuthNonce(record: NonceRecord): Promise<void>;
  consumeAuthNonce(nonce: string): Promise<NonceRecord | null>;
  upsertVerifiedWalletUser(params: {
    address: string;
    chainId: number;
    isAdmin?: boolean;
  }): Promise<{ profile: ProfileRecord; wallet: WalletRecord }>;
  getProfileById(userId: string): Promise<ProfileRecord | null>;
  updateProfile(userId: string, patch: { displayName?: string }): Promise<ProfileRecord | null>;
  listWalletsByUser(userId: string): Promise<WalletRecord[]>;

  /* Watchlists */
  getWatchlistSymbols(userId: string): Promise<string[]>;
  addWatchlistSymbol(userId: string, symbol: string): Promise<string[]>;
  removeWatchlistSymbol(userId: string, symbol: string): Promise<string[]>;

  /* Strategies */
  createStrategy(params: {
    userId: string;
    definition: StrategyDefinition;
    definitionHash: string;
    visibility?: "private" | "public";
  }): Promise<{ strategy: StrategyRecord; version: StrategyVersionRecord }>;
  createStrategyVersion(params: {
    strategyId: string;
    userId: string;
    definition: StrategyDefinition;
    definitionHash: string;
  }): Promise<StrategyVersionRecord>;
  listStrategiesByUser(userId: string): Promise<StrategyRecord[]>;
  getStrategyById(strategyId: string): Promise<{
    strategy: StrategyRecord;
    versions: StrategyVersionRecord[];
  } | null>;

  /* Quotes & Payments */
  createComputeQuote(params: {
    userId: string;
    operation: ComputeOperation;
    tier: ComputeTierId;
    inputHash: string;
    priceMinorUnits: number;
    currency: string;
    chainId: number;
    tokenAddress: string;
    recipientAddress: string;
    expiresAt: string;
  }): Promise<ComputeQuoteRecord>;
  getQuoteById(quoteId: string): Promise<ComputeQuoteRecord | null>;
  updateQuoteStatus(
    quoteId: string,
    status: ComputeQuoteRecord["status"]
  ): Promise<ComputeQuoteRecord | null>;
  recordConfirmedPayment(params: {
    userId: string;
    quoteId: string;
    jobId: string | null;
    chainId: number;
    transactionHash: string;
    logIndex: number;
    payerAddress: string;
    recipientAddress: string;
    tokenAddress: string;
    amountMinorUnits: number;
  }): Promise<PaymentRecord>;
  getPaymentById(paymentId: string): Promise<PaymentRecord | null>;
  getPaymentByQuoteId(quoteId: string): Promise<PaymentRecord | null>;
  listPaymentsByUser(userId: string): Promise<PaymentRecord[]>;

  /* Compute Jobs & Results */
  createComputeJob(params: {
    userId: string;
    strategyVersionId: string | null;
    quoteId: string | null;
    idempotencyKey: string | null;
    operation: ComputeOperation;
    provider: ComputeProviderId;
    executionType: ExecutionTypeLabel;
    status: ComputeJobStatus;
    input: Record<string, unknown>;
    inputHash: string;
    maxAuthorizedMinorUnits: number;
  }): Promise<ComputeJobRecord>;
  getJobById(jobId: string): Promise<ComputeJobRecord | null>;
  getJobByIdempotencyKey(
    userId: string,
    idempotencyKey: string
  ): Promise<ComputeJobRecord | null>;
  listJobsByUser(userId: string, limit?: number): Promise<ComputeJobRecord[]>;
  transitionJobStatus(
    jobId: string,
    allowedFrom: ComputeJobStatus[],
    nextStatus: ComputeJobStatus,
    patch?: {
      progress?: number | null;
      providerJobId?: string | null;
      hardwareMetadata?: Record<string, unknown> | null;
      errorCode?: string | null;
      errorMessage?: string | null;
    }
  ): Promise<ComputeJobRecord | null>;
  saveComputeResult(params: {
    jobId: string;
    userId: string;
    metrics: Record<string, unknown>;
    resultInline: Record<string, unknown>;
    datasetHash: string;
    engineVersion: string;
  }): Promise<ComputeResultRecord>;
  getResultByJobId(jobId: string): Promise<ComputeResultRecord | null>;

  /* Agents, API Keys, Usage */
  createAgentProfile(params: {
    userId: string;
    name: string;
    description: string;
    framework: string;
  }): Promise<AgentProfileRecord>;
  listAgentProfiles(userId: string): Promise<AgentProfileRecord[]>;
  createApiKey(params: {
    userId: string;
    agentProfileId: string | null;
    name: string;
    keyHash: string;
    keyPrefix: string;
    scopes: string[];
    perJobLimitMinorUnits: number;
    dailyBudgetMinorUnits: number;
  }): Promise<ApiKeyRecord>;
  listApiKeys(userId: string): Promise<ApiKeyRecord[]>;
  getApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null>;
  touchApiKey(keyId: string): Promise<void>;
  revokeApiKey(userId: string, keyId: string): Promise<boolean>;
  recordUsage(params: {
    userId: string;
    jobId: string | null;
    apiKeyId: string | null;
    provider: string;
    operation: string;
    internalCostMinorUnits: number;
    billedAmountMinorUnits: number;
  }): Promise<UsageRecord>;
  getUserDailySpendMinorUnits(userId: string, apiKeyId?: string | null): Promise<number>;
  listUsageByUser(userId: string): Promise<UsageRecord[]>;

  /* Demand Validation, Explorer, Admin */
  recordProductEvent(params: {
    userId?: string | null;
    sessionId?: string | null;
    eventName: string;
    properties?: Record<string, unknown>;
  }): Promise<ProductEventRecord>;
  submitGpuEarlyAccess(params: {
    userId: string | null;
    workloadType: string;
    expectedFrequency: string;
    requestedComputeScale: string;
    estimatedBudgetMinorUnits: number;
  }): Promise<GpuEarlyAccessSubmission>;
  submitFeedback(params: {
    userId: string | null;
    category: string;
    message: string;
  }): Promise<FeedbackSubmission>;
  getComputeExplorerSummary(): Promise<ComputeExplorerSummary>;
  getPricingTiers(gpuEnabled: boolean): Promise<PricingTierConfig[]>;
  setPlatformConfig(
    adminUserId: string,
    key: string,
    value: unknown
  ): Promise<AdminAuditRecord>;
  getAdminOverview(): Promise<{
    totalUsers: number;
    totalJobs: number;
    failedJobs: number;
    confirmedRevenueMinorUnits: number;
    internalCostMinorUnits: number;
    gpuEarlyAccessRequests: GpuEarlyAccessSubmission[];
    feedbackItems: FeedbackSubmission[];
    eventCounts: Record<string, number>;
    auditLogs: AdminAuditRecord[];
    recentJobs: ComputeJobRecord[];
  }>;
  expireStaleQuotes(): Promise<number>;

  /* Server-enforced single free guest trial across refreshes & sessions */
  getGuestTrialStatus(keys: string[]): Promise<{
    status: "in_progress" | "consumed";
    operation: string;
    startedAt: string;
    consumedAt?: string | null;
  } | null>;
  claimGuestTrial(keys: string[], operation: string): Promise<boolean>;
  finalizeGuestTrial(keys: string[], operation: string): Promise<void>;
  releaseGuestTrial(keys: string[]): Promise<void>;

  /* Per-wallet daily run counter for $GRNT holder tiers */
  getWalletDailyRuns(walletAddress: string, utcDate: string): Promise<number>;
  incrementWalletDailyRuns(walletAddress: string, utcDate: string): Promise<number>;

  /* Public Strategy Marketplace community listings */
  listCommunityMarketplaceListings(): Promise<CommunityMarketplaceListingRecord[]>;
  saveCommunityMarketplaceListing(
    record: CommunityMarketplaceListingRecord
  ): Promise<CommunityMarketplaceListingRecord>;
}


export class MemoryRepository implements Repository {
  readonly mode: "supabase" | "memory" = "memory";

  private profiles = new Map<string, ProfileRecord>();
  private wallets = new Map<string, WalletRecord>();
  private nonces = new Map<string, NonceRecord>();
  private watchlists = new Map<string, Set<string>>();
  private strategies = new Map<string, StrategyRecord>();
  private strategyVersions = new Map<string, StrategyVersionRecord[]>();
  private quotes = new Map<string, ComputeQuoteRecord>();
  private jobs = new Map<string, ComputeJobRecord>();
  private results = new Map<string, ComputeResultRecord>();
  private payments = new Map<string, PaymentRecord>();
  private paymentReplayKeys = new Set<string>();
  private agents = new Map<string, AgentProfileRecord>();
  private apiKeys = new Map<string, ApiKeyRecord>();
  private usage: UsageRecord[] = [];
  private gpuRequests: GpuEarlyAccessSubmission[] = [];
  private feedbacks: FeedbackSubmission[] = [];
  private events: ProductEventRecord[] = [];
  private config = new Map<string, unknown>();
  private audits: AdminAuditRecord[] = [];

  async saveAuthNonce(record: NonceRecord): Promise<void> {
    this.nonces.set(record.nonce, record);
  }

  async consumeAuthNonce(nonce: string): Promise<NonceRecord | null> {
    const rec = this.nonces.get(nonce);
    if (!rec) return null;
    if (rec.consumedAt !== null) return null;
    if (Date.parse(rec.expiresAt) <= Date.now()) return null;
    rec.consumedAt = new Date().toISOString();
    return rec;
  }

  async upsertVerifiedWalletUser(params: {
    address: string;
    chainId: number;
    isAdmin?: boolean;
  }): Promise<{ profile: ProfileRecord; wallet: WalletRecord }> {
    const lower = params.address.toLowerCase();
    const now = new Date().toISOString();

    for (const existingWallet of this.wallets.values()) {
      if (existingWallet.address === lower) {
        existingWallet.chainId = params.chainId;
        existingWallet.verifiedAt = now;
        const prof = this.profiles.get(existingWallet.userId)!;
        if (params.isAdmin) prof.role = "admin";
        prof.updatedAt = now;
        return { profile: prof, wallet: existingWallet };
      }
    }

    const userId = crypto.randomUUID();
    const profile: ProfileRecord = {
      id: userId,
      displayName: `${lower.slice(0, 6)}...${lower.slice(-4)}`,
      avatarUrl: null,
      role: params.isAdmin ? "admin" : "user",
      createdAt: now,
      updatedAt: now,
    };
    const wallet: WalletRecord = {
      id: crypto.randomUUID(),
      userId,
      address: lower,
      chainId: params.chainId,
      verifiedAt: now,
      createdAt: now,
    };
    this.profiles.set(userId, profile);
    this.wallets.set(wallet.id, wallet);
    return { profile, wallet };
  }

  async getProfileById(userId: string): Promise<ProfileRecord | null> {
    return this.profiles.get(userId) ?? null;
  }

  async updateProfile(
    userId: string,
    patch: { displayName?: string }
  ): Promise<ProfileRecord | null> {
    const prof = this.profiles.get(userId);
    if (!prof) return null;
    if (patch.displayName !== undefined) {
      prof.displayName = patch.displayName.trim().slice(0, 60);
    }
    prof.updatedAt = new Date().toISOString();
    return prof;
  }

  async listWalletsByUser(userId: string): Promise<WalletRecord[]> {
    return Array.from(this.wallets.values()).filter((w) => w.userId === userId);
  }

  async getWatchlistSymbols(userId: string): Promise<string[]> {
    return Array.from(this.watchlists.get(userId) ?? []);
  }

  async addWatchlistSymbol(userId: string, symbol: string): Promise<string[]> {
    const set = this.watchlists.get(userId) ?? new Set<string>();
    set.add(symbol.toUpperCase());
    this.watchlists.set(userId, set);
    return Array.from(set);
  }

  async removeWatchlistSymbol(userId: string, symbol: string): Promise<string[]> {
    const set = this.watchlists.get(userId) ?? new Set<string>();
    set.delete(symbol.toUpperCase());
    this.watchlists.set(userId, set);
    return Array.from(set);
  }

  async createStrategy(params: {
    userId: string;
    definition: StrategyDefinition;
    definitionHash: string;
    visibility?: "private" | "public";
  }): Promise<{ strategy: StrategyRecord; version: StrategyVersionRecord }> {
    const now = new Date().toISOString();
    const strategyId = crypto.randomUUID();
    const versionId = crypto.randomUUID();

    const version: StrategyVersionRecord = {
      id: versionId,
      strategyId,
      version: 1,
      strategyDefinition: params.definition,
      definitionHash: params.definitionHash,
      createdAt: now,
    };

    const strategy: StrategyRecord = {
      id: strategyId,
      userId: params.userId,
      name: params.definition.name,
      description: params.definition.description,
      visibility: params.visibility ?? "private",
      marketplaceStatus: "draft",
      executionPriceMinorUnits: 0,
      currentVersion: 1,
      latestDefinition: params.definition,
      latestDefinitionHash: params.definitionHash,
      latestVersionId: versionId,
      createdAt: now,
      updatedAt: now,
    };

    this.strategies.set(strategyId, strategy);
    this.strategyVersions.set(strategyId, [version]);
    return { strategy, version };
  }

  async createStrategyVersion(params: {
    strategyId: string;
    userId: string;
    definition: StrategyDefinition;
    definitionHash: string;
  }): Promise<StrategyVersionRecord> {
    const strat = this.strategies.get(params.strategyId);
    if (!strat || strat.userId !== params.userId) {
      throw new Error("Strategy not found or unauthorized.");
    }
    const existing = this.strategyVersions.get(params.strategyId) ?? [];
    const nextVersionNum = strat.currentVersion + 1;
    const now = new Date().toISOString();
    const version: StrategyVersionRecord = {
      id: crypto.randomUUID(),
      strategyId: params.strategyId,
      version: nextVersionNum,
      strategyDefinition: params.definition,
      definitionHash: params.definitionHash,
      createdAt: now,
    };
    existing.push(version);
    this.strategyVersions.set(params.strategyId, existing);

    strat.name = params.definition.name;
    strat.description = params.definition.description;
    strat.currentVersion = nextVersionNum;
    strat.latestDefinition = params.definition;
    strat.latestDefinitionHash = params.definitionHash;
    strat.latestVersionId = version.id;
    strat.updatedAt = now;
    return version;
  }

  async listStrategiesByUser(userId: string): Promise<StrategyRecord[]> {
    return Array.from(this.strategies.values())
      .filter((s) => s.userId === userId)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  async getStrategyById(strategyId: string): Promise<{
    strategy: StrategyRecord;
    versions: StrategyVersionRecord[];
  } | null> {
    const strategy = this.strategies.get(strategyId);
    if (!strategy) return null;
    const versions = this.strategyVersions.get(strategyId) ?? [];
    return { strategy, versions };
  }

  async createComputeQuote(params: {
    userId: string;
    operation: ComputeOperation;
    tier: ComputeTierId;
    inputHash: string;
    priceMinorUnits: number;
    currency: string;
    chainId: number;
    tokenAddress: string;
    recipientAddress: string;
    expiresAt: string;
  }): Promise<ComputeQuoteRecord> {
    const quote: ComputeQuoteRecord = {
      id: crypto.randomUUID(),
      userId: params.userId,
      operation: params.operation,
      tier: params.tier,
      inputHash: params.inputHash,
      priceMinorUnits: Math.trunc(params.priceMinorUnits),
      currency: params.currency,
      chainId: params.chainId,
      tokenAddress: params.tokenAddress.toLowerCase(),
      recipientAddress: params.recipientAddress.toLowerCase(),
      expiresAt: params.expiresAt,
      status: params.priceMinorUnits === 0 ? "authorized" : "active",
      createdAt: new Date().toISOString(),
    };
    this.quotes.set(quote.id, quote);
    return quote;
  }

  async getQuoteById(quoteId: string): Promise<ComputeQuoteRecord | null> {
    const q = this.quotes.get(quoteId);
    if (!q) return null;
    if (q.status === "active" && Date.parse(q.expiresAt) <= Date.now()) {
      q.status = "expired";
    }
    return q;
  }

  async updateQuoteStatus(
    quoteId: string,
    status: ComputeQuoteRecord["status"]
  ): Promise<ComputeQuoteRecord | null> {
    const q = this.quotes.get(quoteId);
    if (!q) return null;
    q.status = status;
    return q;
  }

  async recordConfirmedPayment(params: {
    userId: string;
    quoteId: string;
    jobId: string | null;
    chainId: number;
    transactionHash: string;
    logIndex: number;
    payerAddress: string;
    recipientAddress: string;
    tokenAddress: string;
    amountMinorUnits: number;
  }): Promise<PaymentRecord> {
    const txLower = params.transactionHash.toLowerCase();
    const replayKey = `${params.chainId}:${txLower}:${params.logIndex}`;
    if (this.paymentReplayKeys.has(replayKey)) {
      throw new Error("DUPLICATE_PAYMENT_EVENT: Transaction log has already been used.");
    }
    for (const p of this.payments.values()) {
      if (p.quoteId === params.quoteId && p.status === "confirmed") {
        throw new Error("QUOTE_ALREADY_PAID: This quote already has a verified payment.");
      }
    }

    this.paymentReplayKeys.add(replayKey);
    const now = new Date().toISOString();
    const record: PaymentRecord = {
      id: crypto.randomUUID(),
      userId: params.userId,
      quoteId: params.quoteId,
      jobId: params.jobId,
      chainId: params.chainId,
      transactionHash: txLower,
      logIndex: params.logIndex,
      payerAddress: params.payerAddress.toLowerCase(),
      recipientAddress: params.recipientAddress.toLowerCase(),
      tokenAddress: params.tokenAddress.toLowerCase(),
      amountMinorUnits: Math.trunc(params.amountMinorUnits),
      status: "confirmed",
      failureReason: null,
      createdAt: now,
      confirmedAt: now,
    };
    this.payments.set(record.id, record);

    const quote = this.quotes.get(params.quoteId);
    if (quote && quote.status === "active") {
      quote.status = "authorized";
    }
    return record;
  }

  async getPaymentById(paymentId: string): Promise<PaymentRecord | null> {
    return this.payments.get(paymentId) ?? null;
  }

  async getPaymentByQuoteId(quoteId: string): Promise<PaymentRecord | null> {
    for (const p of this.payments.values()) {
      if (p.quoteId === quoteId) return p;
    }
    return null;
  }

  async listPaymentsByUser(userId: string): Promise<PaymentRecord[]> {
    return Array.from(this.payments.values())
      .filter((p) => p.userId === userId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async createComputeJob(params: {
    userId: string;
    strategyVersionId: string | null;
    quoteId: string | null;
    idempotencyKey: string | null;
    operation: ComputeOperation;
    provider: ComputeProviderId;
    executionType: ExecutionTypeLabel;
    status: ComputeJobStatus;
    input: Record<string, unknown>;
    inputHash: string;
    maxAuthorizedMinorUnits: number;
  }): Promise<ComputeJobRecord> {
    if (params.idempotencyKey) {
      const existing = await this.getJobByIdempotencyKey(params.userId, params.idempotencyKey);
      if (existing) return existing;
    }
    if (params.quoteId) {
      for (const j of this.jobs.values()) {
        if (j.quoteId === params.quoteId) {
          throw new Error("QUOTE_ALREADY_CONSUMED: Quote is already bound to a compute job.");
        }
      }
      const q = this.quotes.get(params.quoteId);
      if (q) q.status = "consumed";
    }

    const job: ComputeJobRecord = {
      id: crypto.randomUUID(),
      userId: params.userId,
      strategyVersionId: params.strategyVersionId,
      quoteId: params.quoteId,
      idempotencyKey: params.idempotencyKey,
      operation: params.operation,
      provider: params.provider,
      executionType: params.executionType,
      status: params.status,
      progress: params.status === "COMPLETED" ? 100 : 0,
      input: params.input,
      inputHash: params.inputHash,
      maxAuthorizedMinorUnits: Math.trunc(params.maxAuthorizedMinorUnits),
      providerJobId: null,
      hardwareMetadata: null,
      createdAt: new Date().toISOString(),
      startedAt: null,
      completedAt: null,
      errorCode: null,
      errorMessage: null,
    };
    this.jobs.set(job.id, job);

    if (params.quoteId) {
      const payment = await this.getPaymentByQuoteId(params.quoteId);
      if (payment) payment.jobId = job.id;
    }

    return job;
  }

  async getJobById(jobId: string): Promise<ComputeJobRecord | null> {
    return this.jobs.get(jobId) ?? null;
  }

  async getJobByIdempotencyKey(
    userId: string,
    idempotencyKey: string
  ): Promise<ComputeJobRecord | null> {
    for (const j of this.jobs.values()) {
      if (j.userId === userId && j.idempotencyKey === idempotencyKey) {
        return j;
      }
    }
    return null;
  }

  async listJobsByUser(userId: string, limit = 50): Promise<ComputeJobRecord[]> {
    return Array.from(this.jobs.values())
      .filter((j) => j.userId === userId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit);
  }

  async transitionJobStatus(
    jobId: string,
    allowedFrom: ComputeJobStatus[],
    nextStatus: ComputeJobStatus,
    patch?: {
      progress?: number | null;
      providerJobId?: string | null;
      hardwareMetadata?: Record<string, unknown> | null;
      errorCode?: string | null;
      errorMessage?: string | null;
    }
  ): Promise<ComputeJobRecord | null> {
    const job = this.jobs.get(jobId);
    if (!job) return null;
    if (!allowedFrom.includes(job.status)) {
      return null;
    }
    const now = new Date().toISOString();
    job.status = nextStatus;
    if (nextStatus === "RUNNING" && !job.startedAt) {
      job.startedAt = now;
    }
    if (
      nextStatus === "COMPLETED" ||
      nextStatus === "FAILED" ||
      nextStatus === "CANCELLED"
    ) {
      job.completedAt = now;
    }
    if (patch?.progress !== undefined) job.progress = patch.progress;
    if (patch?.providerJobId !== undefined) job.providerJobId = patch.providerJobId;
    if (patch?.hardwareMetadata !== undefined) job.hardwareMetadata = patch.hardwareMetadata;
    if (patch?.errorCode !== undefined) job.errorCode = patch.errorCode;
    if (patch?.errorMessage !== undefined) job.errorMessage = patch.errorMessage;
    return job;
  }

  async saveComputeResult(params: {
    jobId: string;
    userId: string;
    metrics: Record<string, unknown>;
    resultInline: Record<string, unknown>;
    datasetHash: string;
    engineVersion: string;
  }): Promise<ComputeResultRecord> {
    const rec: ComputeResultRecord = {
      id: crypto.randomUUID(),
      jobId: params.jobId,
      userId: params.userId,
      metrics: params.metrics,
      resultInline: params.resultInline,
      resultStoragePath: null,
      datasetHash: params.datasetHash,
      engineVersion: params.engineVersion,
      createdAt: new Date().toISOString(),
    };
    this.results.set(params.jobId, rec);
    return rec;
  }

  async getResultByJobId(jobId: string): Promise<ComputeResultRecord | null> {
    return this.results.get(jobId) ?? null;
  }

  async createAgentProfile(params: {
    userId: string;
    name: string;
    description: string;
    framework: string;
  }): Promise<AgentProfileRecord> {
    const agent: AgentProfileRecord = {
      id: crypto.randomUUID(),
      userId: params.userId,
      name: params.name,
      description: params.description,
      framework: params.framework,
      createdAt: new Date().toISOString(),
    };
    this.agents.set(agent.id, agent);
    return agent;
  }

  async listAgentProfiles(userId: string): Promise<AgentProfileRecord[]> {
    return Array.from(this.agents.values())
      .filter((a) => a.userId === userId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async createApiKey(params: {
    userId: string;
    agentProfileId: string | null;
    name: string;
    keyHash: string;
    keyPrefix: string;
    scopes: string[];
    perJobLimitMinorUnits: number;
    dailyBudgetMinorUnits: number;
  }): Promise<ApiKeyRecord> {
    const key: ApiKeyRecord = {
      id: crypto.randomUUID(),
      userId: params.userId,
      agentProfileId: params.agentProfileId,
      name: params.name,
      keyHash: params.keyHash,
      keyPrefix: params.keyPrefix,
      scopes: params.scopes,
      perJobLimitMinorUnits: Math.trunc(params.perJobLimitMinorUnits),
      dailyBudgetMinorUnits: Math.trunc(params.dailyBudgetMinorUnits),
      revokedAt: null,
      lastUsedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.apiKeys.set(key.id, key);
    return key;
  }

  async listApiKeys(userId: string): Promise<ApiKeyRecord[]> {
    return Array.from(this.apiKeys.values())
      .filter((k) => k.userId === userId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async getApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null> {
    for (const k of this.apiKeys.values()) {
      if (k.keyHash === keyHash) return k;
    }
    return null;
  }

  async touchApiKey(keyId: string): Promise<void> {
    const key = this.apiKeys.get(keyId);
    if (key) key.lastUsedAt = new Date().toISOString();
  }

  async revokeApiKey(userId: string, keyId: string): Promise<boolean> {
    const key = this.apiKeys.get(keyId);
    if (!key || key.userId !== userId) return false;
    key.revokedAt = new Date().toISOString();
    return true;
  }

  async recordUsage(params: {
    userId: string;
    jobId: string | null;
    apiKeyId: string | null;
    provider: string;
    operation: string;
    internalCostMinorUnits: number;
    billedAmountMinorUnits: number;
  }): Promise<UsageRecord> {
    const rec: UsageRecord = {
      id: crypto.randomUUID(),
      userId: params.userId,
      jobId: params.jobId,
      apiKeyId: params.apiKeyId,
      provider: params.provider,
      operation: params.operation,
      internalCostMinorUnits: Math.trunc(params.internalCostMinorUnits),
      billedAmountMinorUnits: Math.trunc(params.billedAmountMinorUnits),
      createdAt: new Date().toISOString(),
    };
    this.usage.push(rec);
    return rec;
  }

  async getUserDailySpendMinorUnits(userId: string, apiKeyId?: string | null): Promise<number> {
    const sinceMs = Date.now() - 24 * 3600 * 1000;
    return this.usage
      .filter(
        (u) =>
          u.userId === userId &&
          Date.parse(u.createdAt) >= sinceMs &&
          (apiKeyId ? u.apiKeyId === apiKeyId : true)
      )
      .reduce((sum, u) => sum + u.billedAmountMinorUnits, 0);
  }

  async listUsageByUser(userId: string): Promise<UsageRecord[]> {
    return this.usage
      .filter((u) => u.userId === userId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async recordProductEvent(params: {
    userId?: string | null;
    sessionId?: string | null;
    eventName: string;
    properties?: Record<string, unknown>;
  }): Promise<ProductEventRecord> {
    const rec: ProductEventRecord = {
      id: crypto.randomUUID(),
      userId: params.userId ?? null,
      sessionId: params.sessionId ?? null,
      eventName: params.eventName,
      properties: params.properties ?? {},
      createdAt: new Date().toISOString(),
    };
    this.events.push(rec);
    return rec;
  }

  async submitGpuEarlyAccess(params: {
    userId: string | null;
    workloadType: string;
    expectedFrequency: string;
    requestedComputeScale: string;
    estimatedBudgetMinorUnits: number;
  }): Promise<GpuEarlyAccessSubmission> {
    const rec: GpuEarlyAccessSubmission = {
      id: crypto.randomUUID(),
      userId: params.userId,
      workloadType: params.workloadType,
      expectedFrequency: params.expectedFrequency,
      requestedComputeScale: params.requestedComputeScale,
      estimatedBudgetMinorUnits: Math.trunc(params.estimatedBudgetMinorUnits),
      createdAt: new Date().toISOString(),
    };
    this.gpuRequests.push(rec);
    return rec;
  }

  async submitFeedback(params: {
    userId: string | null;
    category: string;
    message: string;
  }): Promise<FeedbackSubmission> {
    const rec: FeedbackSubmission = {
      id: crypto.randomUUID(),
      userId: params.userId,
      category: params.category,
      message: params.message,
      createdAt: new Date().toISOString(),
    };
    this.feedbacks.push(rec);
    return rec;
  }

  async getComputeExplorerSummary(): Promise<ComputeExplorerSummary> {
    const allJobs = Array.from(this.jobs.values());
    const completed = allJobs.filter((j) => j.status === "COMPLETED");

    let totalParamEvals = 0;
    let totalSimPaths = 0;
    let durationSum = 0;
    let durationCount = 0;

    for (const j of completed) {
      const res = this.results.get(j.id);
      if (j.operation === "optimize" && res?.metrics.completedEvaluations) {
        totalParamEvals += Number(res.metrics.completedEvaluations) || 0;
      }
      if (j.operation === "simulate" && res?.metrics.numPaths) {
        totalSimPaths += Number(res.metrics.numPaths) || 0;
      }
      if (j.startedAt && j.completedAt) {
        const d = Date.parse(j.completedAt) - Date.parse(j.startedAt);
        if (d >= 0) {
          durationSum += d;
          durationCount++;
        }
      }
    }

    const confirmedPayments = Array.from(this.payments.values()).filter(
      (p) => p.status === "confirmed"
    );

    const activeKeys = Array.from(this.apiKeys.values()).filter((k) => k.revokedAt === null);

    return {
      completedJobs: completed.length,
      completedBacktests: completed.filter((j) => j.operation === "backtest").length,
      completedOptimizations: completed.filter((j) => j.operation === "optimize").length,
      completedSimulations: completed.filter((j) => j.operation === "simulate").length,
      completedAiInferences: completed.filter((j) => j.provider === "ai_inference").length,
      totalParameterEvaluations: totalParamEvals,
      totalSimulatedPaths: totalSimPaths,
      confirmedPaymentsCount: confirmedPayments.length,
      confirmedPaymentsMinorUnits: confirmedPayments.reduce(
        (s, p) => s + p.amountMinorUnits,
        0
      ),
      averageExecutionDurationMs:
        durationCount > 0 ? Math.round(durationSum / durationCount) : null,
      activeApiKeysCount: activeKeys.length,
      recentPublicActivity: allJobs
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 20)
        .map((j) => ({
          id: j.id,
          operation: j.operation,
          executionType: j.executionType,
          status: j.status,
          durationMs:
            j.startedAt && j.completedAt
              ? Math.max(0, Date.parse(j.completedAt) - Date.parse(j.startedAt))
              : null,
          createdAt: j.createdAt,
        })),
    };
  }

  async getPricingTiers(gpuEnabled: boolean): Promise<PricingTierConfig[]> {
    const custom = this.config.get("pricing_tiers") as PricingTierConfig[] | undefined;
    const base = custom ?? DEFAULT_PRICING_TIERS;
    return base.map((t) =>
      t.id === "gpu_accelerated" ? { ...t, available: gpuEnabled } : t
    );
  }

  async setPlatformConfig(
    adminUserId: string,
    key: string,
    value: unknown
  ): Promise<AdminAuditRecord> {
    const prev = this.config.get(key) ?? null;
    this.config.set(key, value);
    const audit: AdminAuditRecord = {
      id: crypto.randomUUID(),
      adminUserId,
      action: "update_config",
      targetKey: key,
      previousValue: prev,
      nextValue: value,
      createdAt: new Date().toISOString(),
    };
    this.audits.unshift(audit);
    return audit;
  }

  async getAdminOverview() {
    const allJobs = Array.from(this.jobs.values());
    const confirmedPayments = Array.from(this.payments.values()).filter(
      (p) => p.status === "confirmed"
    );
    const eventCounts: Record<string, number> = {};
    for (const ev of this.events) {
      eventCounts[ev.eventName] = (eventCounts[ev.eventName] ?? 0) + 1;
    }
    return {
      totalUsers: this.profiles.size,
      totalJobs: allJobs.length,
      failedJobs: allJobs.filter((j) => j.status === "FAILED").length,
      confirmedRevenueMinorUnits: confirmedPayments.reduce(
        (s, p) => s + p.amountMinorUnits,
        0
      ),
      internalCostMinorUnits: this.usage.reduce(
        (s, u) => s + u.internalCostMinorUnits,
        0
      ),
      gpuEarlyAccessRequests: [...this.gpuRequests].reverse().slice(0, 50),
      feedbackItems: [...this.feedbacks].reverse().slice(0, 50),
      eventCounts,
      auditLogs: this.audits.slice(0, 50),
      recentJobs: allJobs
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 30),
    };
  }

  async expireStaleQuotes(): Promise<number> {
    let count = 0;
    const now = Date.now();
    for (const q of this.quotes.values()) {
      if (q.status === "active" && Date.parse(q.expiresAt) <= now) {
        q.status = "expired";
        count++;
      }
    }
    return count;
  }

  async getGuestTrialStatus(keys: string[]) {
    const now = Date.now();
    for (const key of keys) {
      const val = this.config.get(key) as
        | {
            status: "in_progress" | "consumed";
            operation: string;
            startedAt: string;
            consumedAt?: string | null;
          }
        | undefined;
      if (!val) continue;
      if (val.status === "consumed") return val;
      if (val.status === "in_progress" && now - Date.parse(val.startedAt) < 45_000) {
        return val;
      }
    }
    return null;
  }

  async claimGuestTrial(keys: string[], operation: string): Promise<boolean> {
    const existing = await this.getGuestTrialStatus(keys);
    if (existing) return false;
    const entry = {
      status: "in_progress" as const,
      operation,
      startedAt: new Date().toISOString(),
      consumedAt: null,
    };
    for (const key of keys) {
      this.config.set(key, entry);
    }
    return true;
  }

  async finalizeGuestTrial(keys: string[], operation: string): Promise<void> {
    const nowIso = new Date().toISOString();
    const entry = {
      status: "consumed" as const,
      operation,
      startedAt: nowIso,
      consumedAt: nowIso,
    };
    for (const key of keys) {
      this.config.set(key, entry);
    }
  }

  async releaseGuestTrial(keys: string[]): Promise<void> {
    for (const key of keys) {
      const val = this.config.get(key) as { status?: string } | undefined;
      if (val && val.status === "in_progress") {
        this.config.delete(key);
      }
    }
  }

  async getWalletDailyRuns(walletAddress: string, utcDate: string): Promise<number> {
    const key = `holder_daily:${utcDate}:${walletAddress.toLowerCase()}`;
    const entry = this.config.get(key) as { count?: number } | undefined;
    return typeof entry?.count === "number" && entry.count > 0 ? entry.count : 0;
  }

  async incrementWalletDailyRuns(walletAddress: string, utcDate: string): Promise<number> {
    const key = `holder_daily:${utcDate}:${walletAddress.toLowerCase()}`;
    const current = await this.getWalletDailyRuns(walletAddress, utcDate);
    const next = current + 1;
    this.config.set(key, { count: next, updatedAt: new Date().toISOString() });
    return next;
  }

  async listCommunityMarketplaceListings(): Promise<CommunityMarketplaceListingRecord[]> {
    const items: CommunityMarketplaceListingRecord[] = [];
    for (const [key, val] of this.config.entries()) {
      if (key.startsWith("marketplace_listing:") && val && typeof val === "object") {
        items.push(val as CommunityMarketplaceListingRecord);
      }
    }
    return items.sort(
      (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
    );
  }

  async saveCommunityMarketplaceListing(
    record: CommunityMarketplaceListingRecord
  ): Promise<CommunityMarketplaceListingRecord> {
    this.config.set(`marketplace_listing:${record.slug}`, record);
    return record;
  }
}


/**
 * Production Supabase PostgreSQL repository backed by service-role server client.
 */
export class SupabaseRepository extends MemoryRepository {
  override readonly mode = "supabase" as const;
  private client: SupabaseClient;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    super();
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  override async saveAuthNonce(record: NonceRecord): Promise<void> {
    const { error } = await this.client.from("wallet_auth_nonces").insert({
      nonce: record.nonce,
      address: record.address.toLowerCase(),
      chain_id: record.chainId,
      domain: record.domain,
      issued_at: record.issuedAt,
      expires_at: record.expiresAt,
      consumed_at: null,
    });
    if (error) throw new Error(`Supabase nonce save failed: ${error.message}`);
  }

  override async consumeAuthNonce(nonce: string): Promise<NonceRecord | null> {
    const nowIso = new Date().toISOString();
    const { data, error } = await this.client
      .from("wallet_auth_nonces")
      .update({ consumed_at: nowIso })
      .eq("nonce", nonce)
      .is("consumed_at", null)
      .gt("expires_at", nowIso)
      .select("*")
      .maybeSingle();

    if (error || !data) return null;
    return {
      nonce: data.nonce,
      address: data.address,
      chainId: data.chain_id,
      domain: data.domain,
      issuedAt: data.issued_at,
      expiresAt: data.expires_at,
      consumedAt: data.consumed_at,
    };
  }

  override async upsertVerifiedWalletUser(params: {
    address: string;
    chainId: number;
    isAdmin?: boolean;
  }): Promise<{ profile: ProfileRecord; wallet: WalletRecord }> {
    const lower = params.address.toLowerCase();
    const nowIso = new Date().toISOString();

    const { data: existingWallet } = await this.client
      .from("wallets")
      .select("*")
      .eq("address", lower)
      .maybeSingle();

    if (existingWallet) {
      await this.client
        .from("wallets")
        .update({ chain_id: params.chainId, verified_at: nowIso })
        .eq("id", existingWallet.id);

      const { data: prof } = await this.client
        .from("profiles")
        .select("*")
        .eq("id", existingWallet.user_id)
        .single();

      return {
        profile: {
          id: prof.id,
          displayName: prof.display_name,
          avatarUrl: prof.avatar_url,
          role: params.isAdmin ? "admin" : prof.role,
          createdAt: prof.created_at,
          updatedAt: prof.updated_at,
        },
        wallet: {
          id: existingWallet.id,
          userId: existingWallet.user_id,
          address: existingWallet.address,
          chainId: params.chainId,
          verifiedAt: nowIso,
          createdAt: existingWallet.created_at,
        },
      };
    }

    const userId = crypto.randomUUID();
    const role = params.isAdmin ? "admin" : "user";
    const displayName = `${lower.slice(0, 6)}...${lower.slice(-4)}`;

    const { data: createdProf, error: pErr } = await this.client
      .from("profiles")
      .insert({
        id: userId,
        display_name: displayName,
        role,
      })
      .select("*")
      .single();
    if (pErr) throw new Error(`Supabase profile create failed: ${pErr.message}`);

    const { data: createdWallet, error: wErr } = await this.client
      .from("wallets")
      .insert({
        user_id: userId,
        address: lower,
        chain_id: params.chainId,
        verified_at: nowIso,
      })
      .select("*")
      .single();
    if (wErr) throw new Error(`Supabase wallet create failed: ${wErr.message}`);

    return {
      profile: {
        id: createdProf.id,
        displayName: createdProf.display_name,
        avatarUrl: createdProf.avatar_url,
        role: createdProf.role,
        createdAt: createdProf.created_at,
        updatedAt: createdProf.updated_at,
      },
      wallet: {
        id: createdWallet.id,
        userId: createdWallet.user_id,
        address: createdWallet.address,
        chainId: createdWallet.chain_id,
        verifiedAt: createdWallet.verified_at,
        createdAt: createdWallet.created_at,
      },
    };
  }

  override async getGuestTrialStatus(keys: string[]) {
    if (keys.length === 0) return null;
    const { data, error } = await this.client
      .from("platform_config")
      .select("key, value")
      .in("key", keys);

    if (error || !data) return null;
    const now = Date.now();

    for (const row of data) {
      const val = row.value as {
        status?: "in_progress" | "consumed";
        operation?: string;
        startedAt?: string;
        consumedAt?: string | null;
      } | null;
      if (!val || !val.status) continue;
      if (val.status === "consumed") {
        return {
          status: "consumed" as const,
          operation: val.operation || "compute",
          startedAt: val.startedAt || new Date(now).toISOString(),
          consumedAt: val.consumedAt ?? null,
        };
      }
      if (
        val.status === "in_progress" &&
        val.startedAt &&
        now - Date.parse(val.startedAt) < 45_000
      ) {
        return {
          status: "in_progress" as const,
          operation: val.operation || "compute",
          startedAt: val.startedAt,
          consumedAt: null,
        };
      }
    }
    return null;
  }

  override async claimGuestTrial(keys: string[], operation: string): Promise<boolean> {
    if (keys.length === 0) return false;
    const existing = await this.getGuestTrialStatus(keys);
    if (existing) return false;

    const nowIso = new Date().toISOString();
    const entry = {
      status: "in_progress" as const,
      operation,
      startedAt: nowIso,
      consumedAt: null,
    };

    /* Clean up any expired (>45s) stale in_progress locks for these keys first */
    const { data: staleRows } = await this.client
      .from("platform_config")
      .select("key, value")
      .in("key", keys);

    if (staleRows && staleRows.length > 0) {
      const staleKeys = staleRows
        .filter((r) => {
          const v = r.value as { status?: string; startedAt?: string } | null;
          if (v?.status === "consumed") return false;
          if (v?.status === "in_progress" && v.startedAt) {
            return Date.now() - Date.parse(v.startedAt) >= 45_000;
          }
          return false;
        })
        .map((r) => r.key as string);

      if (staleKeys.length > 0) {
        await this.client.from("platform_config").delete().in("key", staleKeys);
      }
    }

    /* Atomic primary key insert prevents parallel multi-tab race conditions */
    const primaryKey = keys[0]!;
    const { error: pkErr } = await this.client.from("platform_config").insert({
      key: primaryKey,
      value: entry,
      updated_at: nowIso,
    });

    if (pkErr) {
      return false;
    }

    if (keys.length > 1) {
      await this.client.from("platform_config").upsert(
        keys.slice(1).map((k) => ({
          key: k,
          value: entry,
          updated_at: nowIso,
        })),
        { onConflict: "key" }
      );
    }

    return true;
  }

  override async finalizeGuestTrial(keys: string[], operation: string): Promise<void> {
    if (keys.length === 0) return;
    const nowIso = new Date().toISOString();
    const entry = {
      status: "consumed" as const,
      operation,
      startedAt: nowIso,
      consumedAt: nowIso,
    };

    await this.client.from("platform_config").upsert(
      keys.map((k) => ({
        key: k,
        value: entry,
        updated_at: nowIso,
      })),
      { onConflict: "key" }
    );

    await this.client.from("product_events").insert({
      user_id: null,
      session_id: keys[0] ?? null,
      event_name: "guest_free_run_consumed",
      properties: { operation },
    });
  }

  override async releaseGuestTrial(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    const { data } = await this.client
      .from("platform_config")
      .select("key, value")
      .in("key", keys);

    if (!data || data.length === 0) return;
    const releasable = data
      .filter((r) => (r.value as { status?: string } | null)?.status === "in_progress")
      .map((r) => r.key as string);

    if (releasable.length > 0) {
      await this.client.from("platform_config").delete().in("key", releasable);
    }
  }

  override async getWalletDailyRuns(walletAddress: string, utcDate: string): Promise<number> {
    const key = `holder_daily:${utcDate}:${walletAddress.toLowerCase()}`;
    const { data, error } = await this.client
      .from("platform_config")
      .select("value")
      .eq("key", key)
      .maybeSingle();

    if (error || !data) return 0;
    const count = (data.value as { count?: number } | null)?.count;
    return typeof count === "number" && count > 0 ? count : 0;
  }

  override async incrementWalletDailyRuns(walletAddress: string, utcDate: string): Promise<number> {
    const key = `holder_daily:${utcDate}:${walletAddress.toLowerCase()}`;
    const current = await this.getWalletDailyRuns(walletAddress, utcDate);
    const next = current + 1;
    const nowIso = new Date().toISOString();
    await this.client.from("platform_config").upsert(
      {
        key,
        value: { count: next, updatedAt: nowIso },
        updated_at: nowIso,
      },
      { onConflict: "key" }
    );
    return next;
  }

  override async listCommunityMarketplaceListings(): Promise<CommunityMarketplaceListingRecord[]> {
    const { data, error } = await this.client
      .from("platform_config")
      .select("value")
      .like("key", "marketplace_listing:%")
      .order("updated_at", { ascending: false })
      .limit(100);

    if (error || !data) return [];
    const items: CommunityMarketplaceListingRecord[] = [];
    for (const row of data) {
      if (row.value && typeof row.value === "object") {
        items.push(row.value as CommunityMarketplaceListingRecord);
      }
    }
    return items;
  }

  override async saveCommunityMarketplaceListing(
    record: CommunityMarketplaceListingRecord
  ): Promise<CommunityMarketplaceListingRecord> {
    const nowIso = new Date().toISOString();
    const { error } = await this.client.from("platform_config").upsert(
      {
        key: `marketplace_listing:${record.slug}`,
        value: record,
        updated_at: nowIso,
      },
      { onConflict: "key" }
    );
    if (error) {
      throw new Error(`Supabase marketplace listing save failed: ${error.message}`);
    }
    return record;
  }
}


let sharedMemoryRepo: MemoryRepository | null = null;

export function getRepository(env: WorkerEnv): Repository {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    return new SupabaseRepository(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  }
  if (!sharedMemoryRepo) {
    sharedMemoryRepo = new MemoryRepository();
  }
  return sharedMemoryRepo;
}

export function resetMemoryRepositoryForTests(): MemoryRepository {
  sharedMemoryRepo = new MemoryRepository();
  return sharedMemoryRepo;
}
