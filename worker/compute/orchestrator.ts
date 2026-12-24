import { computeHashHex } from "@girnt/strategy-schema";
import {
  AIInferenceComputeProvider,
  CPUQuantComputeProvider,
  RunpodGPUComputeProvider,
  type ComputeProvider,
} from "./providers";
import { ProviderConfigurationError } from "../providers/market-data";
import { GUEST_TRIAL_USER_ID } from "../services/free-trial";
import {
  getWalletHolderStatus,
  resolveOwnerWalletAddress,
} from "../services/holder-tiers";
import {
  ROBINHOOD_MAINNET,
  ROBINHOOD_TESTNET,
  USDG_MAINNET_ADDRESS,
  type AuthenticatedContext,
  type ComputeJobRecord,
  type ComputeOperation,
  type ComputeQuoteRecord,
  type ComputeResultRecord,
  type WorkerEnv,
} from "../types";
import type { Repository } from "../services/repository";

const QUOTE_TTL_MS = 10 * 60 * 1000; // 10 minutes

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>).sort();
    return `{${keys
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export async function hashJobInput(
  operation: ComputeOperation,
  input: Record<string, unknown>
): Promise<string> {
  return computeHashHex(`${operation}:${stableStringify(input)}`);
}

export class ComputeOrchestrator {
  private readonly aiProvider: AIInferenceComputeProvider;
  private readonly cpuProvider: CPUQuantComputeProvider;
  private readonly gpuProvider: RunpodGPUComputeProvider;

  constructor(
    private readonly env: WorkerEnv,
    private readonly repo: Repository
  ) {
    this.aiProvider = new AIInferenceComputeProvider(env);
    this.cpuProvider = new CPUQuantComputeProvider(env);
    this.gpuProvider = new RunpodGPUComputeProvider(env);
  }

  selectProvider(
    operation: ComputeOperation,
    preferGpu = false
  ): ComputeProvider {
    if (operation === "strategy_generate") {
      return this.aiProvider;
    }
    if (preferGpu) {
      if (!this.gpuProvider.isEnabled()) {
        throw new ProviderConfigurationError(
          "GPU_PROVIDER_DISABLED",
          "Dedicated GPU acceleration is not enabled in this environment. Submit with GPU disabled to run on Quantitative Compute, or join GPU Early Access."
        );
      }
      return this.gpuProvider;
    }
    return this.cpuProvider;
  }

  async getProvidersHealth() {
    return Promise.all([
      this.cpuProvider.getHealth(),
      this.aiProvider.getHealth(),
      this.gpuProvider.getHealth(),
    ]);
  }

  getProvidersCapabilities() {
    return [
      this.cpuProvider.getCapabilities(),
      this.aiProvider.getCapabilities(),
      this.gpuProvider.getCapabilities(),
    ];
  }

  async createQuote(params: {
    auth: AuthenticatedContext;
    operation: ComputeOperation;
    input: Record<string, unknown>;
    preferGpu?: boolean;
  }): Promise<ComputeQuoteRecord> {
    const provider = this.selectProvider(params.operation, params.preferGpu);
    const estimate = provider.estimateCost(params.operation, params.input);
    const inputHash = await hashJobInput(params.operation, params.input);

    const ownerWallet = await resolveOwnerWalletAddress(params.auth, this.repo);
    const holderStatus = await getWalletHolderStatus({
      walletAddress: ownerWallet,
      env: this.env,
      repo: this.repo,
    });
    const appliedDiscountPct =
      estimate.tier === "gpu_accelerated"
        ? Math.min(holderStatus.tier.discountPct, 50)
        : holderStatus.tier.discountPct;
    const discountMultiplier = Math.max(0, 1 - appliedDiscountPct / 100);
    const discountedPriceMinorUnits = Math.round(estimate.priceMinorUnits * discountMultiplier);

    const chainId = Number(this.env.ROBINHOOD_CHAIN_ID || ROBINHOOD_TESTNET.chainId);
    if (chainId === ROBINHOOD_MAINNET.chainId && this.env.MAINNET_PAYMENTS_ENABLED !== "true") {
      if (discountedPriceMinorUnits > 0) {
        throw new ProviderConfigurationError(
          "MAINNET_PAYMENTS_DISABLED",
          "Mainnet USDG payments are disabled until payment and security testing is explicitly signed off."
        );
      }
    }

    const tokenAddress = this.env.USDG_CONTRACT_ADDRESS || USDG_MAINNET_ADDRESS;
    const recipientAddress =
      this.env.PAYMENT_CONTRACT_ADDRESS ||
      this.env.TREASURY_WALLET_ADDRESS ||
      "0x0000000000000000000000000000000000000000";

    const expiresAt = new Date(Date.now() + QUOTE_TTL_MS).toISOString();

    const quote = await this.repo.createComputeQuote({
      userId: params.auth.userId,
      operation: params.operation,
      tier: estimate.tier,
      inputHash,
      priceMinorUnits: discountedPriceMinorUnits,
      currency: "USDG",
      chainId,
      tokenAddress,
      recipientAddress,
      expiresAt,
    });

    await this.repo.recordProductEvent({
      userId: params.auth.userId,
      eventName: "compute_quote_requested",
      properties: {
        operation: params.operation,
        tier: estimate.tier,
        priceMinorUnits: estimate.priceMinorUnits,
      },
    });

    return quote;
  }

  async submitComputeJob(params: {
    auth: AuthenticatedContext;
    operation: ComputeOperation;
    input: Record<string, unknown>;
    quoteId?: string | null;
    strategyVersionId?: string | null;
    idempotencyKey?: string | null;
    preferGpu?: boolean;
    executeInline?: boolean;
    waitUntil?: (promise: Promise<unknown>) => void;
  }): Promise<{
    job: ComputeJobRecord;
    result: ComputeResultRecord | null;
  }> {
    /* 1. Idempotency check prevents duplicate paid executions */
    if (params.idempotencyKey) {
      const existing = await this.repo.getJobByIdempotencyKey(
        params.auth.userId,
        params.idempotencyKey
      );
      if (existing) {
        const existingResult = await this.repo.getResultByJobId(existing.id);
        return { job: existing, result: existingResult };
      }
    }

    const provider = this.selectProvider(params.operation, params.preferGpu);
    const estimate = provider.estimateCost(params.operation, params.input);
    const inputHash = await hashJobInput(params.operation, params.input);

    const isGuestTrial = params.auth.userId === GUEST_TRIAL_USER_ID;
    const ownerWallet = isGuestTrial
      ? null
      : await resolveOwnerWalletAddress(params.auth, this.repo);
    const holderStatus = await getWalletHolderStatus({
      walletAddress: ownerWallet,
      env: this.env,
      repo: this.repo,
    });
    const discountPct =
      estimate.tier === "gpu_accelerated"
        ? Math.min(holderStatus.tier.discountPct, 50)
        : holderStatus.tier.discountPct;
    const effectivePriceMinorUnits = Math.round(
      estimate.priceMinorUnits * Math.max(0, 1 - discountPct / 100)
    );

    /* 2. API Key budget guardrails */
    if (params.auth.authMethod === "api_key") {
      if (
        params.auth.perJobLimitMinorUnits !== null &&
        effectivePriceMinorUnits > params.auth.perJobLimitMinorUnits
      ) {
        throw new Error(
          `BUDGET_EXCEEDED: Estimated cost (${effectivePriceMinorUnits} minor units) exceeds API key per-job limit (${params.auth.perJobLimitMinorUnits}).`
        );
      }
      if (params.auth.dailyBudgetMinorUnits !== null) {
        const spentToday = await this.repo.getUserDailySpendMinorUnits(
          params.auth.userId,
          params.auth.apiKeyId
        );
        if (spentToday + effectivePriceMinorUnits > params.auth.dailyBudgetMinorUnits) {
          throw new Error(
            `DAILY_BUDGET_EXCEEDED: Daily API key spending limit (${params.auth.dailyBudgetMinorUnits} minor units) reached.`
          );
        }
      }
    }

    /* 3. Payment / Quote authorization verification */
    let authorizedQuote: ComputeQuoteRecord | null = null;
    if (params.quoteId) {
      authorizedQuote = await this.repo.getQuoteById(params.quoteId);
      if (!authorizedQuote || authorizedQuote.userId !== params.auth.userId) {
        throw new Error("INVALID_QUOTE: Quote not found or owned by another account.");
      }
      if (authorizedQuote.status === "expired") {
        throw new Error("QUOTE_EXPIRED: Price quote has expired; request a new quote.");
      }
      if (authorizedQuote.status === "consumed") {
        throw new Error("QUOTE_ALREADY_CONSUMED: Quote was already used for another compute job.");
      }
      if (
        authorizedQuote.operation !== params.operation ||
        authorizedQuote.inputHash !== inputHash
      ) {
        throw new Error(
          "WORKLOAD_MISMATCH: Job input does not match the exact workload bound to this quote."
        );
      }
    }

    if (effectivePriceMinorUnits > 0 && !isGuestTrial) {
      if (!authorizedQuote) {
        throw new Error(
          "PAYMENT_QUOTE_REQUIRED: Paid compute tier requires a verified quoteId."
        );
      }
      if (authorizedQuote.status !== "authorized") {
        throw new Error(
          "AWAITING_PAYMENT_VERIFICATION: Quote payment has not been confirmed onchain yet."
        );
      }
    }

    const job = await this.repo.createComputeJob({
      userId: params.auth.userId,
      strategyVersionId: params.strategyVersionId ?? null,
      quoteId: authorizedQuote?.id ?? null,
      idempotencyKey: params.idempotencyKey ?? null,
      operation: params.operation,
      provider: provider.id,
      executionType: provider.executionType,
      status: "QUEUED",
      input: params.input,
      inputHash,
      maxAuthorizedMinorUnits: authorizedQuote?.priceMinorUnits ?? effectivePriceMinorUnits,
    });

    /* 4. Dispatch via Cloudflare Queue or execute deterministically inline / background */
    if (this.env.COMPUTE_QUEUE && !params.executeInline) {
      await this.env.COMPUTE_QUEUE.send({ jobId: job.id, attempt: 1 });
      return { job, result: null };
    }

    if (params.executeInline === false && params.waitUntil) {
      params.waitUntil(this.processQueuedJob(job.id, params.auth.apiKeyId));
      return { job, result: null };
    }

    await this.processQueuedJob(job.id, params.auth.apiKeyId);
    const updatedJob = (await this.repo.getJobById(job.id)) ?? job;
    const result = await this.repo.getResultByJobId(job.id);
    return { job: updatedJob, result };
  }

  /**
   * Idempotent queue worker execution: safe if Cloudflare Queues delivers message >1 time.
   */
  async processQueuedJob(jobId: string, apiKeyId: string | null = null): Promise<void> {
    const current = await this.repo.getJobById(jobId);
    if (!current) return;

    /* Idempotency guard: skip if already running, completed, cancelled, or failed */
    if (current.status !== "QUEUED" && current.status !== "CREATED") {
      return;
    }

    const claimed = await this.repo.transitionJobStatus(
      jobId,
      ["QUEUED", "CREATED"],
      "RUNNING",
      { progress: null }
    );
    if (!claimed) {
      return;
    }

    const provider = this.selectProvider(
      claimed.operation,
      claimed.provider === "runpod_gpu"
    );
    const estimate = provider.estimateCost(claimed.operation, claimed.input);

    try {
      const output = await provider.submitJob(
        claimed.id,
        claimed.operation,
        claimed.input
      );

      /* Check if user cancelled while workload was running */
      const midCheck = await this.repo.getJobById(jobId);
      if (midCheck?.status === "CANCELLED") {
        return;
      }

      await this.repo.transitionJobStatus(jobId, ["RUNNING"], "VALIDATING", {
        progress: 90,
        providerJobId: output.providerJobId ?? null,
        hardwareMetadata: output.hardwareMetadata ?? null,
      });

      await this.repo.saveComputeResult({
        jobId: claimed.id,
        userId: claimed.userId,
        metrics: output.metrics,
        resultInline: output.resultPayload,
        datasetHash: output.datasetHash,
        engineVersion: output.engineVersion,
      });

      await this.repo.transitionJobStatus(jobId, ["VALIDATING", "RUNNING"], "COMPLETED", {
        progress: 100,
      });

      await this.repo.recordUsage({
        userId: claimed.userId,
        jobId: claimed.id,
        apiKeyId,
        provider: claimed.provider,
        operation: claimed.operation,
        internalCostMinorUnits: estimate.internalCostEstimateMinorUnits,
        billedAmountMinorUnits: claimed.maxAuthorizedMinorUnits,
      });

      await this.repo.recordProductEvent({
        userId: claimed.userId,
        eventName:
          claimed.maxAuthorizedMinorUnits > 0
            ? "paid_compute_job_completed"
            : "compute_job_completed",
        properties: {
          jobId: claimed.id,
          operation: claimed.operation,
          billedMinorUnits: claimed.maxAuthorizedMinorUnits,
        },
      });
    } catch (err) {
      const code =
        err instanceof ProviderConfigurationError ? err.code : "COMPUTE_EXECUTION_ERROR";
      const message = err instanceof Error ? err.message : "Unknown execution failure";

      await this.repo.transitionJobStatus(
        jobId,
        ["RUNNING", "VALIDATING", "QUEUED"],
        "FAILED",
        {
          progress: null,
          errorCode: code,
          errorMessage: message,
        }
      );

      await this.repo.recordProductEvent({
        userId: claimed.userId,
        eventName: "compute_job_failed",
        properties: { jobId: claimed.id, operation: claimed.operation, errorCode: code },
      });
    }
  }

  async cancelJob(userId: string, jobId: string): Promise<ComputeJobRecord> {
    const job = await this.repo.getJobById(jobId);
    if (!job || job.userId !== userId) {
      throw new Error("JOB_NOT_FOUND: Compute job not found.");
    }
    if (job.status === "COMPLETED" || job.status === "FAILED" || job.status === "CANCELLED") {
      return job;
    }
    if (job.provider === "runpod_gpu" && job.providerJobId) {
      await this.gpuProvider.cancelJob(job.providerJobId).catch(() => false);
    }
    const updated = await this.repo.transitionJobStatus(
      jobId,
      ["CREATED", "AWAITING_PAYMENT", "QUEUED", "RUNNING", "VALIDATING"],
      "CANCELLED",
      { progress: null }
    );
    return updated ?? job;
  }
}
