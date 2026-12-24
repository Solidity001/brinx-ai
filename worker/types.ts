import type { StrategyDefinition } from "@girnt/strategy-schema";

export interface QueueMessageBody {
  jobId: string;
  attempt?: number;
}

export interface CloudflareQueueBinding {
  send(message: QueueMessageBody): Promise<void>;
}

export interface WorkerEnv {
  ASSETS?: { fetch(req: Request): Promise<Response> };
  COMPUTE_QUEUE?: CloudflareQueueBinding;

  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;

  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  OPENAI_MAX_OUTPUT_TOKENS?: string;

  ALPACA_API_KEY?: string;
  ALPACA_SECRET_KEY?: string;
  ALPACA_DATA_FEED?: string;

  ROBINHOOD_RPC_URL?: string;
  ROBINHOOD_MAINNET_RPC_URL?: string;
  ROBINHOOD_CHAIN_ID?: string;
  USDG_CONTRACT_ADDRESS?: string;
  PAYMENT_CONTRACT_ADDRESS?: string;
  TREASURY_WALLET_ADDRESS?: string;

  RUNPOD_API_KEY?: string;
  RUNPOD_STANDARD_ENDPOINT_ID?: string;
  RUNPOD_ADVANCED_ENDPOINT_ID?: string;

  ADMIN_WALLET_ALLOWLIST?: string;
  SESSION_SIGNING_SECRET?: string;
  TOKEN_CA?: string;
  TEST_MOCK_GRNT_BALANCES?: string;

  GPU_ENABLED?: string;
  GPU_POOL_ENABLED?: string;
  PAYMENTS_ENABLED?: string;
  MAINNET_PAYMENTS_ENABLED?: string;
  AGENT_API_ENABLED?: string;
  MARKETPLACE_ENABLED?: string;
  DEMO_MODE?: string;
}

export const ROBINHOOD_MAINNET = {
  chainId: 4663,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrl: "https://rpc.mainnet.chain.robinhood.com",
  explorerUrl: "https://robinhoodchain.blockscout.com",
} as const;

export const ROBINHOOD_TESTNET = {
  chainId: 46630,
  name: "Robinhood Chain Testnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrl: "https://rpc.testnet.chain.robinhood.com",
  explorerUrl: "https://explorer.testnet.chain.robinhood.com",
} as const;

export const USDG_MAINNET_ADDRESS = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
export const USDG_DECIMALS = 6;
export const USDG_SCALE = 1_000_000;

export function usdgToMinorUnits(usdgDecimal: string | number): number {
  const str = String(usdgDecimal).trim();
  const [wholePart = "0", fracPart = ""] = str.split(".");
  const whole = parseInt(wholePart, 10);
  const fracPadded = (fracPart + "000000").slice(0, 6);
  const frac = parseInt(fracPadded, 10);
  if (!Number.isFinite(whole) || !Number.isFinite(frac) || whole < 0 || frac < 0) {
    throw new Error(`Invalid USDG decimal value: ${usdgDecimal}`);
  }
  return whole * USDG_SCALE + frac;
}

export function minorUnitsToUsdgString(minorUnits: number): string {
  const safe = Math.max(0, Math.trunc(minorUnits));
  const whole = Math.floor(safe / USDG_SCALE);
  const frac = safe % USDG_SCALE;
  const fracStr = String(frac).padStart(6, "0").replace(/0+$/, "");
  return fracStr.length > 0 ? `${whole}.${fracStr.padEnd(2, "0")}` : `${whole}.00`;
}

export type ComputeOperation =
  | "strategy_generate"
  | "backtest"
  | "optimize"
  | "simulate"
  | "portfolio_analyze";

export type ComputeTierId =
  | "free"
  | "standard"
  | "advanced"
  | "deep"
  | "gpu_accelerated";

export type ComputeProviderId = "ai_inference" | "cpu_quant" | "runpod_gpu";

export type ExecutionTypeLabel =
  | "Managed AI Inference"
  | "Quantitative Compute"
  | "GPU Accelerated";

export type ComputeJobStatus =
  | "CREATED"
  | "AWAITING_PAYMENT"
  | "QUEUED"
  | "RUNNING"
  | "VALIDATING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "REFUNDED";

export interface PricingTierConfig {
  id: ComputeTierId;
  name: string;
  priceMinorUnits: number;
  priceFormatted: string;
  currency: "USDG";
  available: boolean;
  executionType: ExecutionTypeLabel;
  maxBacktestBars: number;
  maxOptimizationEvaluations: number;
  maxSimulationPaths: number;
  features: string[];
}

export const DEFAULT_PRICING_TIERS: PricingTierConfig[] = [
  {
    id: "free",
    name: "Free Research",
    priceMinorUnits: 0,
    priceFormatted: "0.00",
    currency: "USDG",
    available: true,
    executionType: "Quantitative Compute",
    maxBacktestBars: 500,
    maxOptimizationEvaluations: 36,
    maxSimulationPaths: 1000,
    features: [
      "Real-time cryptocurrency and Robinhood Stock Token discovery",
      "Deterministic backtesting up to 500 historical bars",
      "Bounded parameter exploration up to 36 evaluations",
      "Seeded Monte Carlo simulations up to 1,000 paths",
    ],
  },
  {
    id: "standard",
    name: "Standard Compute",
    priceMinorUnits: 490_000,
    priceFormatted: "0.49",
    currency: "USDG",
    available: true,
    executionType: "Managed AI Inference",
    maxBacktestBars: 1500,
    maxOptimizationEvaluations: 100,
    maxSimulationPaths: 2500,
    features: [
      "Girnt Intelligence natural-language strategy synthesis",
      "Extended historical backtests up to 1,500 bars",
      "Train, validation, and out-of-sample split verification",
      "Structured quantitative explanation grounded in real metrics",
    ],
  },
  {
    id: "advanced",
    name: "Advanced Compute",
    priceMinorUnits: 1_990_000,
    priceFormatted: "1.99",
    currency: "USDG",
    available: true,
    executionType: "Quantitative Compute",
    maxBacktestBars: 3000,
    maxOptimizationEvaluations: 250,
    maxSimulationPaths: 5000,
    features: [
      "Multi-parameter grid search up to 250 combinations",
      "2D parameter stability heatmaps and sensitivity curves",
      "Monte Carlo VaR and Expected Shortfall up to 5,000 paths",
      "Downloadable structured research report",
    ],
  },
  {
    id: "deep",
    name: "Deep Compute",
    priceMinorUnits: 4_990_000,
    priceFormatted: "4.99",
    currency: "USDG",
    available: true,
    executionType: "Quantitative Compute",
    maxBacktestBars: 5000,
    maxOptimizationEvaluations: 500,
    maxSimulationPaths: 10000,
    features: [
      "Correlated multi-asset Monte Carlo up to 10,000 paths",
      "Extended parameter optimization up to 500 evaluations",
      "Multi-asset portfolio correlation and stress testing",
      "Priority asynchronous queue execution",
    ],
  },
  {
    id: "gpu_accelerated",
    name: "GPU Accelerated",
    priceMinorUnits: 0,
    priceFormatted: "Usage-based",
    currency: "USDG",
    available: false,
    executionType: "GPU Accelerated",
    maxBacktestBars: 50000,
    maxOptimizationEvaluations: 50000,
    maxSimulationPaths: 1000000,
    features: [
      "Dedicated serverless CUDA execution via Runpod",
      "High-volume parallel Monte Carlo kernels",
      "Large-scale multi-dimensional parameter sweeps",
      "Available upon dedicated GPU provider activation",
    ],
  },
];

export interface AuthenticatedContext {
  userId: string;
  walletAddress: string | null;
  chainId: number | null;
  role: "user" | "admin";
  authMethod: "session" | "supabase_jwt" | "api_key";
  apiKeyId: string | null;
  scopes: string[];
  perJobLimitMinorUnits: number | null;
  dailyBudgetMinorUnits: number | null;
}

export interface ProfileRecord {
  id: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: "user" | "admin";
  createdAt: string;
  updatedAt: string;
}

export interface WalletRecord {
  id: string;
  userId: string;
  address: string;
  chainId: number;
  verifiedAt: string;
  createdAt: string;
}

export interface StrategyRecord {
  id: string;
  userId: string;
  name: string;
  description: string;
  visibility: "private" | "public";
  marketplaceStatus: "draft" | "pending_validation" | "published" | "suspended";
  executionPriceMinorUnits: number;
  currentVersion: number;
  latestDefinition?: StrategyDefinition;
  latestDefinitionHash?: string;
  latestVersionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StrategyVersionRecord {
  id: string;
  strategyId: string;
  version: number;
  strategyDefinition: StrategyDefinition;
  definitionHash: string;
  createdAt: string;
}

export interface ComputeQuoteRecord {
  id: string;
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
  status: "active" | "authorized" | "consumed" | "expired" | "cancelled";
  createdAt: string;
}

export interface ComputeJobRecord {
  id: string;
  userId: string;
  strategyVersionId: string | null;
  quoteId: string | null;
  idempotencyKey: string | null;
  operation: ComputeOperation;
  provider: ComputeProviderId;
  executionType: ExecutionTypeLabel;
  status: ComputeJobStatus;
  progress: number | null;
  input: Record<string, unknown>;
  inputHash: string;
  maxAuthorizedMinorUnits: number;
  providerJobId: string | null;
  hardwareMetadata: Record<string, unknown> | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface ComputeResultRecord {
  id: string;
  jobId: string;
  userId: string;
  metrics: Record<string, unknown>;
  resultInline: Record<string, unknown> | null;
  resultStoragePath: string | null;
  datasetHash: string;
  engineVersion: string;
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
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
  status: "pending" | "confirmed" | "failed" | "refunded";
  failureReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
}

export interface AgentProfileRecord {
  id: string;
  userId: string;
  name: string;
  description: string;
  framework: string;
  createdAt: string;
}

export interface ApiKeyRecord {
  id: string;
  userId: string;
  agentProfileId: string | null;
  name: string;
  keyHash: string;
  keyPrefix: string;
  scopes: string[];
  perJobLimitMinorUnits: number;
  dailyBudgetMinorUnits: number;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface UsageRecord {
  id: string;
  userId: string;
  jobId: string | null;
  apiKeyId: string | null;
  provider: string;
  operation: string;
  internalCostMinorUnits: number;
  billedAmountMinorUnits: number;
  createdAt: string;
}
