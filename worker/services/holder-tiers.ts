import {
  GRNT_HOLDER_TIERS,
  TOKEN_CHAIN_ID,
  TOKEN_DECIMALS,
  resolveHolderTier,
  type HolderTierSpec,
} from "../../src/lib/token";
import { ROBINHOOD_MAINNET, type AuthenticatedContext, type WorkerEnv } from "../types";
import type { Repository } from "./repository";

interface BalanceCacheEntry {
  rawWei: string;
  balanceGrnt: number;
  fetchedAt: number;
}

const balanceCache = new Map<string, BalanceCacheEntry>();
const BALANCE_CACHE_TTL_MS = 20_000;

export function clearHolderBalanceCacheForTests(): void {
  balanceCache.clear();
}

function getActiveGrntContract(env: WorkerEnv): string {
  // Only return a valid configured BRNX address from environment
  // Never fall back to any hardcoded default (removed old TOKEN_CA fallback)
  const fromEnv = env.TOKEN_CA?.trim();
  if (fromEnv && /^0x[a-fA-F0-9]{40}$/.test(fromEnv)) {
    return fromEnv;
  }
  return "";
}

function weiToTokenFloat(wei: bigint, decimals = TOKEN_DECIMALS): number {
  if (wei <= 0n) return 0;
  const divisor = 10n ** BigInt(decimals);
  const whole = Number(wei / divisor);
  const rem = Number((wei % divisor) / 10n ** BigInt(Math.max(0, decimals - 4))) / 10_000;
  return whole + rem;
}

export async function readOnchainGrntBalance(params: {
  walletAddress: string;
  env: WorkerEnv;
  forceRefresh?: boolean;
}): Promise<{ rawWei: string; balanceGrnt: number }> {
  const lower = params.walletAddress.toLowerCase();
  if (!/^0x[a-f0-9]{40}$/.test(lower)) {
    return { rawWei: "0", balanceGrnt: 0 };
  }

  /* Support deterministic unit testing without external RPC dependency */
  if (params.env.TEST_MOCK_GRNT_BALANCES) {
    try {
      const mockMap = JSON.parse(params.env.TEST_MOCK_GRNT_BALANCES) as Record<string, number>;
      const mocked = mockMap[lower] ?? mockMap[params.walletAddress] ?? 0;
      const rawWei = (BigInt(Math.floor(mocked)) * 10n ** 18n).toString();
      return { rawWei, balanceGrnt: mocked };
    } catch {
      return { rawWei: "0", balanceGrnt: 0 };
    }
  }

  const tokenAddress = getActiveGrntContract(params.env);
  if (!tokenAddress || !/^0x[a-fA-F0-9]{40}$/.test(tokenAddress)) {
    return { rawWei: "0", balanceGrnt: 0 };
  }

  const cacheKey = `${tokenAddress.toLowerCase()}:${lower}`;
  if (!params.forceRefresh) {
    const cached = balanceCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < BALANCE_CACHE_TTL_MS) {
      return { rawWei: cached.rawWei, balanceGrnt: cached.balanceGrnt };
    }
  }

  const candidateRpcs = Array.from(
    new Set(
      [
        "https://robinhood-rpc.publicnode.com",
        "https://robinhood.drpc.org",
        "https://robinhood-mainnet-rpc.blockreq.com/v1/rpc/public",
        params.env.ROBINHOOD_MAINNET_RPC_URL,
        ROBINHOOD_MAINNET.rpcUrl,
      ].filter((u): u is string => Boolean(u && u.trim()))
    )
  );
  const callData = `0x70a08231${lower.slice(2).padStart(64, "0")}`;

  for (const rpcUrl of candidateRpcs) {
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "GirntCompute/1.0",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "eth_call",
          params: [{ to: tokenAddress, data: callData }, "latest"],
        }),
        signal: AbortSignal.timeout(4_000),
      });

      if (res.ok) {
        const json = (await res.json()) as { result?: string };
        if (typeof json.result === "string" && json.result.startsWith("0x")) {
          const wei = json.result === "0x" ? 0n : BigInt(json.result);
          const balanceGrnt = weiToTokenFloat(wei);
          const entry = { rawWei: wei.toString(), balanceGrnt, fetchedAt: Date.now() };
          balanceCache.set(cacheKey, entry);
          return { rawWei: entry.rawWei, balanceGrnt: entry.balanceGrnt };
        }
      }
    } catch {
      /* Try next RPC provider */
    }
  }

  try {
    const bsRes = await fetch(
      `${ROBINHOOD_MAINNET.explorerUrl}/api/v2/addresses/${lower}/tokens?type=ERC-20`,
      { signal: AbortSignal.timeout(5_000) }
    );
    if (bsRes.ok) {
      const bsJson = (await bsRes.json()) as {
        items?: Array<{
          token?: { address?: string; address_hash?: string };
          value?: string;
        }>;
      };
      const match = (bsJson.items ?? []).find((it) => {
        const addr = (it.token?.address || it.token?.address_hash || "").toLowerCase();
        return addr === tokenAddress.toLowerCase();
      });
      const wei = match?.value ? BigInt(match.value) : 0n;
      const balanceGrnt = weiToTokenFloat(wei);
      const entry = { rawWei: wei.toString(), balanceGrnt, fetchedAt: Date.now() };
      balanceCache.set(cacheKey, entry);
      return { rawWei: entry.rawWei, balanceGrnt: entry.balanceGrnt };
    }
  } catch {
    /* ignore */
  }

  return { rawWei: "0", balanceGrnt: 0 };
}

export interface WalletHolderStatus {
  walletAddress: string | null;
  tokenAddress: string;
  chainId: number;
  balanceRaw: string;
  balanceGrnt: number;
  balanceFormatted: string;
  tier: HolderTierSpec;
  nextTier: {
    id: string;
    name: string;
    minTokens: number;
    tokensNeeded: number;
  } | null;
  dailyRunsUsed: number;
  dailyRunsLimit: number | null;
  dailyRunsRemaining: number | null;
  tiers: HolderTierSpec[];
}

export function currentUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function resolveOwnerWalletAddress(
  auth: AuthenticatedContext,
  repo: Repository
): Promise<string | null> {
  if (auth.walletAddress) return auth.walletAddress.toLowerCase();
  const wallets = await repo.listWalletsByUser(auth.userId);
  return wallets[0]?.address?.toLowerCase() ?? null;
}

export async function getWalletHolderStatus(params: {
  walletAddress: string | null;
  env: WorkerEnv;
  repo: Repository;
  forceRefresh?: boolean;
}): Promise<WalletHolderStatus> {
  const tokenAddress = getActiveGrntContract(params.env);
  if (!params.walletAddress) {
    const resolved = resolveHolderTier(0);
    return {
      walletAddress: null,
      tokenAddress,
      chainId: TOKEN_CHAIN_ID,
      balanceRaw: "0",
      balanceGrnt: 0,
      balanceFormatted: "0 BRNX",
      tier: resolved.tier,
      nextTier: resolved.nextTier,
      dailyRunsUsed: 0,
      dailyRunsLimit: resolved.tier.dailyRunsLimit,
      dailyRunsRemaining: resolved.tier.dailyRunsLimit,
      tiers: GRNT_HOLDER_TIERS,
    };
  }

  const lower = params.walletAddress.toLowerCase();
  const [{ rawWei, balanceGrnt }, dailyRunsUsed] = await Promise.all([
    readOnchainGrntBalance({
      walletAddress: lower,
      env: params.env,
      forceRefresh: params.forceRefresh,
    }),
    params.repo.getWalletDailyRuns(lower, currentUtcDateKey()),
  ]);

  const { tier, nextTier } = resolveHolderTier(balanceGrnt);
  const dailyRunsRemaining =
    tier.dailyRunsLimit === null ? null : Math.max(0, tier.dailyRunsLimit - dailyRunsUsed);

  return {
    walletAddress: lower,
    tokenAddress,
    chainId: TOKEN_CHAIN_ID,
    balanceRaw: rawWei,
    balanceGrnt,
    balanceFormatted: `${Math.floor(balanceGrnt).toLocaleString("en-US")} BRNX`,
    tier,
    nextTier,
    dailyRunsUsed,
    dailyRunsLimit: tier.dailyRunsLimit,
    dailyRunsRemaining,
    tiers: GRNT_HOLDER_TIERS,
  };
}

function findRequiredTierFor(
  predicate: (t: HolderTierSpec) => boolean
): HolderTierSpec {
  return (
    GRNT_HOLDER_TIERS.find(predicate) ??
    GRNT_HOLDER_TIERS[GRNT_HOLDER_TIERS.length - 1]!
  );
}

export async function checkWorkloadTierAllowance(params: {
  auth: AuthenticatedContext;
  isGuestTrial: boolean;
  env: WorkerEnv;
  repo: Repository;
  bars?: number;
  maxEvaluations?: number;
  numPaths?: number;
}): Promise<
  | {
      allowed: true;
      holderStatus: WalletHolderStatus | null;
      recordRun: () => Promise<void>;
    }
  | {
      allowed: false;
      code: "TIER_DAILY_LIMIT_REACHED" | "TIER_UPGRADE_REQUIRED";
      message: string;
      holderStatus: WalletHolderStatus | null;
    }
> {
  const baselineTier = GRNT_HOLDER_TIERS[0]!;

  if (params.isGuestTrial) {
    if (params.bars && params.bars > baselineTier.maxBars) {
      const reqTier = findRequiredTierFor((t) => t.maxBars >= params.bars!);
      return {
        allowed: false,
        code: "TIER_UPGRADE_REQUIRED",
        message: `${params.bars.toLocaleString("en-US")} bars requires ${reqTier.name} tier (${reqTier.minFormatted}). Free guest runs support up to ${baselineTier.maxBars} bars.`,
        holderStatus: null,
      };
    }
    if (params.maxEvaluations && params.maxEvaluations > baselineTier.maxEvaluations) {
      const reqTier = findRequiredTierFor((t) => t.maxEvaluations >= params.maxEvaluations!);
      return {
        allowed: false,
        code: "TIER_UPGRADE_REQUIRED",
        message: `${params.maxEvaluations} grid runs requires ${reqTier.name} tier (${reqTier.minFormatted}). Free guest runs support up to ${baselineTier.maxEvaluations} grid runs.`,
        holderStatus: null,
      };
    }
    if (params.numPaths && params.numPaths > baselineTier.maxPaths) {
      const reqTier = findRequiredTierFor((t) => t.maxPaths >= params.numPaths!);
      return {
        allowed: false,
        code: "TIER_UPGRADE_REQUIRED",
        message: `${params.numPaths.toLocaleString("en-US")} Monte Carlo paths requires ${reqTier.name} tier (${reqTier.minFormatted}). Free guest runs support up to ${baselineTier.maxPaths.toLocaleString("en-US")} paths.`,
        holderStatus: null,
      };
    }
    return {
      allowed: true,
      holderStatus: null,
      recordRun: async () => {},
    };
  }

  const walletAddress = await resolveOwnerWalletAddress(params.auth, params.repo);
  const holderStatus = await getWalletHolderStatus({
    walletAddress,
    env: params.env,
    repo: params.repo,
  });

  const { tier } = holderStatus;

  if (
    tier.dailyRunsLimit !== null &&
    holderStatus.dailyRunsUsed >= tier.dailyRunsLimit
  ) {
    const upgradeHint = holderStatus.nextTier
      ? ` Hold ${holderStatus.nextTier.minTokens.toLocaleString("en-US")} BRNX to unlock ${holderStatus.nextTier.name} tier.`
      : "";
    return {
      allowed: false,
      code: "TIER_DAILY_LIMIT_REACHED",
      message: `Daily run quota reached (${holderStatus.dailyRunsUsed}/${tier.dailyRunsLimit} runs for ${tier.name} tier, wallet balance ${holderStatus.balanceFormatted}).${upgradeHint}`,
      holderStatus,
    };
  }

  if (params.bars && params.bars > tier.maxBars) {
    const reqTier = findRequiredTierFor((t) => t.maxBars >= params.bars!);
    return {
      allowed: false,
      code: "TIER_UPGRADE_REQUIRED",
      message: `${params.bars.toLocaleString("en-US")} historical bars requires ${reqTier.name} tier (${reqTier.minFormatted}). Current tier: ${tier.name} (${holderStatus.balanceFormatted}, max ${tier.maxBars.toLocaleString("en-US")} bars).`,
      holderStatus,
    };
  }

  if (params.maxEvaluations && params.maxEvaluations > tier.maxEvaluations) {
    const reqTier = findRequiredTierFor((t) => t.maxEvaluations >= params.maxEvaluations!);
    return {
      allowed: false,
      code: "TIER_UPGRADE_REQUIRED",
      message: `${params.maxEvaluations} parameter grid runs requires ${reqTier.name} tier (${reqTier.minFormatted}). Current tier: ${tier.name} (${holderStatus.balanceFormatted}, max ${tier.maxEvaluations} grid runs).`,
      holderStatus,
    };
  }

  if (params.numPaths && params.numPaths > tier.maxPaths) {
    const reqTier = findRequiredTierFor((t) => t.maxPaths >= params.numPaths!);
    return {
      allowed: false,
      code: "TIER_UPGRADE_REQUIRED",
      message: `${params.numPaths.toLocaleString("en-US")} Monte Carlo paths requires ${reqTier.name} tier (${reqTier.minFormatted}). Current tier: ${tier.name} (${holderStatus.balanceFormatted}, max ${tier.maxPaths.toLocaleString("en-US")} paths).`,
      holderStatus,
    };
  }

  return {
    allowed: true,
    holderStatus,
    recordRun: async () => {
      if (walletAddress) {
        await params.repo.incrementWalletDailyRuns(walletAddress, currentUtcDateKey());
      }
    },
  };
}
