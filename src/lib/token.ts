export const TOKEN_PROJECT_NAME = "BRINX";
export const TOKEN_TICKER = "$BRNX";
export const TOKEN_SYMBOL = "BRNX";
export const TOKEN_DECIMALS = 18;
export const TOKEN_CHAIN_ID = 4663;
export const TOKEN_CHAIN_NAME = "Robinhood Chain";
export const LAUNCHPAD_BASE_URL = "https://ponsfamily.com/launchpad/";
export const EXPLORER_TOKEN_BASE_URL = "https://robinhoodchain.blockscout.com/token/";

export const TOKEN_CA: string = "";

export type HolderTierId = "observer" | "researcher" | "strategist" | "autonomous_desk";

export interface HolderTierSpec {
  id: HolderTierId;
  name: string;
  minTokens: number;
  minFormatted: string;
  discountPct: number;
  dailyRunsLimit: number | null; // null = unlimited
  dailyRunsLabel: string;
  maxBars: number;
  maxBarsLabel: string;
  maxEvaluations: number;
  maxEvalsLabel: string;
  maxPaths: number;
  maxPathsLabel: string;
  maxApiKeys: number;
  perks: string;
}

export const GRNT_HOLDER_TIERS: HolderTierSpec[] = [
  {
    id: "observer",
    name: "Observer",
    minTokens: 0,
    minFormatted: "0 BRNX",
    discountPct: 0,
    dailyRunsLimit: 5,
    dailyRunsLabel: "5 / day",
    maxBars: 500,
    maxBarsLabel: "500 bars",
    maxEvaluations: 36,
    maxEvalsLabel: "36 grid runs",
    maxPaths: 1_000,
    maxPathsLabel: "1,000 paths",
    maxApiKeys: 2,
    perks: "5 daily wallet runs, baseline simulation ceilings, and standard pay-per-job USDG quotes",
  },
  {
    id: "researcher",
    name: "Researcher",
    minTokens: 250_000,
    minFormatted: "250,000 BRNX",
    discountPct: 25,
    dailyRunsLimit: 25,
    dailyRunsLabel: "25 / day",
    maxBars: 1_500,
    maxBarsLabel: "1,500 bars",
    maxEvaluations: 100,
    maxEvalsLabel: "100 grid runs",
    maxPaths: 2_500,
    maxPathsLabel: "2,500 paths",
    maxApiKeys: 5,
    perks: "25 daily runs, 25% lower compute quote rate, and extended train/validation/test horizons",
  },
  {
    id: "strategist",
    name: "Strategist",
    minTokens: 1_000_000,
    minFormatted: "1,000,000 BRNX",
    discountPct: 50,
    dailyRunsLimit: 100,
    dailyRunsLabel: "100 / day",
    maxBars: 3_000,
    maxBarsLabel: "3,000 bars",
    maxEvaluations: 250,
    maxEvalsLabel: "250 grid runs",
    maxPaths: 5_000,
    maxPathsLabel: "5,000 paths",
    maxApiKeys: 15,
    perks: "100 daily runs, 50% lower compute quote rate, 2D stability surfaces, and priority queue routing",
  },
  {
    id: "autonomous_desk",
    name: "Autonomous Desk",
    minTokens: 5_000_000,
    minFormatted: "5,000,000 BRNX",
    discountPct: 100,
    dailyRunsLimit: null,
    dailyRunsLabel: "Unlimited",
    maxBars: 5_000,
    maxBarsLabel: "5,000 bars",
    maxEvaluations: 500,
    maxEvalsLabel: "500 grid runs",
    maxPaths: 10_000,
    maxPathsLabel: "10,000 paths",
    maxApiKeys: 50,
    perks: "Unlimited daily runs, 0% platform surcharge on CPU & AI compute runs, 50 agent keys, and early GPU access",
  },
];

export function resolveHolderTier(balanceGrnt: number): {
  tier: HolderTierSpec;
  nextTier: {
    id: HolderTierId;
    name: string;
    minTokens: number;
    tokensNeeded: number;
  } | null;
} {
  const safeBal = Number.isFinite(balanceGrnt) && balanceGrnt > 0 ? balanceGrnt : 0;
  let activeIdx = 0;
  for (let i = 0; i < GRNT_HOLDER_TIERS.length; i++) {
    if (safeBal >= GRNT_HOLDER_TIERS[i]!.minTokens) {
      activeIdx = i;
    }
  }
  const tier = GRNT_HOLDER_TIERS[activeIdx]!;
  const next = GRNT_HOLDER_TIERS[activeIdx + 1] ?? null;
  return {
    tier,
    nextTier: next
      ? {
        id: next.id,
        name: next.name,
        minTokens: next.minTokens,
        tokensNeeded: Math.max(0, Math.ceil(next.minTokens - safeBal)),
      }
      : null,
  };
}

export function formatGrntCompact(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "0 BRNX";
  if (amount >= 1_000_000) {
    return `${(amount / 1_000_000).toFixed(amount % 1_000_000 === 0 ? 0 : 2)}M BRNX`;
  }
  if (amount >= 1_000) {
    return `${(amount / 1_000).toFixed(amount % 1_000 === 0 ? 0 : 1)}K BRNX`;
  }
  return `${Math.floor(amount).toLocaleString("en-US")} BRNX`;
}

declare global {
  interface Window {
    __GIRNT_TOKEN__?: {
      ticker?: string;
      symbol?: string;
      chainId?: number;
      ca?: string;
      buyUrl?: string;
      explorerUrl?: string;
    };
  }
}

export function isValidTokenCa(value: string | null | undefined): value is string {
  return typeof value === "string" && /^0x[a-fA-F0-9]{40}$/.test(value.trim());
}

export function getActiveTokenCa(): string {
  // Primary source: VITE_TOKEN_CA environment variable (configured at build time)
  // Secondary source: window.__GIRNT_TOKEN__?.ca (populated by brinx-token-config script at launch)
  // Never fall back to any hardcoded default; invalid values yield the
  // unconfigured "Launching soon" state rather than a broken address.
  const envCandidate = import.meta.env.VITE_TOKEN_CA?.trim() ?? "";
  if (isValidTokenCa(envCandidate)) {
    return envCandidate;
  }
  if (typeof window !== "undefined" && isValidTokenCa(window.__GIRNT_TOKEN__?.ca)) {
    return window.__GIRNT_TOKEN__!.ca!.trim();
  }
  // Return empty string if no valid configuration (launches "Launching soon" state)
  return "";
}

export function getBuyOnPonsUrl(ca = getActiveTokenCa()): string {
  return ca ? `${LAUNCHPAD_BASE_URL}${ca}` : "";
}

export function getExplorerTokenUrl(ca = getActiveTokenCa()): string {
  return ca ? `${EXPLORER_TOKEN_BASE_URL}${ca}` : "";
}
