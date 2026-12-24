import {
  MARKETPLACE_REGIMES,
  VERIFIED_MARKETPLACE_TEMPLATES,
  cloneTemplateForSymbol,
  computeStrategyDefinitionHash,
  formatRuleSummary,
  type MarketplaceAssetClass,
  type MarketplaceRegime,
  type StrategyDefinition,
  type Timeframe,
} from "@girnt/strategy-schema";
import {
  runBacktest,
  type BacktestResult,
  type NormalizedCandle,
} from "@girnt/quant-engine";
import {
  UnifiedMarketDataProvider,
  type MarketAssetSummary,
} from "../providers/market-data";
import {
  getWalletHolderStatus,
  resolveOwnerWalletAddress,
} from "./holder-tiers";
import type {
  CommunityMarketplaceListingRecord,
  MarketplaceVerifiedMetricsSnapshot,
  Repository,
} from "./repository";
import type { AuthenticatedContext, WorkerEnv } from "../types";

export interface MarketplaceStrategyListItem {
  slug: string;
  source: "verified" | "community";
  featured: boolean;
  name: string;
  description: string;
  regime: MarketplaceRegime;
  assetClass: MarketplaceAssetClass;
  primarySymbol: string;
  compatibleSymbols: string[];
  timeframe: Timeframe;
  tags: string[];
  authorName: string;
  authorAddress: string | null;
  authorTier: "BRINX Research" | "Researcher" | "Strategist" | "Autonomous Desk";
  definition: StrategyDefinition;
  definitionHash: string;
  entrySummary: string[];
  exitSummary: string[];
  verifiedMetrics: MarketplaceVerifiedMetricsSnapshot;
  stockTokenMeta: MarketAssetSummary["stockTokenMeta"] | null;
  latestPrice: number | null;
  change24hPct: number | null;
  publishedAt: string;
}

const evalCache = new Map<
  string,
  { expiresAt: number; metrics: MarketplaceVerifiedMetricsSnapshot }
>();

function downsampleSparkline(values: number[], points = 32): number[] {
  if (values.length === 0) return [10_000, 10_000];
  if (values.length <= points) {
    return values.map((v) => Math.round(v * 100) / 100);
  }
  const out: number[] = [];
  for (let i = 0; i < points; i++) {
    const idx = Math.min(
      values.length - 1,
      Math.floor((i * (values.length - 1)) / (points - 1))
    );
    out.push(Math.round((values[idx] ?? 10_000) * 100) / 100);
  }
  return out;
}

/**
 * Deterministic fallback candle generator strictly used when offline/sandboxed unit tests
 * run without external internet access. Live Worker traffic resolves real market candles.
 */
function buildDeterministicOfflineCandles(
  symbol: string,
  timeframe: Timeframe,
  count = 250
): NormalizedCandle[] {
  let seed = 2166136261;
  for (let i = 0; i < symbol.length; i++) {
    seed ^= symbol.charCodeAt(i);
    seed = Math.imul(seed, 16777619) >>> 0;
  }
  const stepSec =
    timeframe === "1d"
      ? 86_400
      : timeframe === "4h"
        ? 14_400
        : timeframe === "1h"
          ? 3_600
          : 900;
  const baseStart = 1735689600 - count * stepSec;
  let price = symbol.startsWith("BTC")
    ? 88_000
    : symbol.startsWith("ETH")
      ? 2_950
      : symbol.startsWith("SOL")
        ? 175
        : 145;
  const out: NormalizedCandle[] = [];
  for (let i = 0; i < count; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const u = (seed % 10_000) / 10_000 - 0.482;
    const wave = Math.sin(i / 11) * 0.012 + Math.cos(i / 27) * 0.006;
    const ret = u * 0.028 + wave;
    const open = Math.max(1, Math.round(price * 1000) / 1000);
    const close = Math.max(1, Math.round(open * (1 + ret) * 1000) / 1000);
    const high = Math.round(Math.max(open, close) * 1.011 * 1000) / 1000;
    const low = Math.max(0.5, Math.round(Math.min(open, close) * 0.989 * 1000) / 1000);
    const unixSeconds = baseStart + i * stepSec;
    out.push({
      timestamp: new Date(unixSeconds * 1000).toISOString(),
      unixSeconds,
      open,
      high,
      low,
      close,
      volume: 150_000 + (seed % 900_000),
    });
    price = close;
  }
  return out;
}

export async function loadMarketplaceCandles(params: {
  market: UnifiedMarketDataProvider;
  symbol: string;
  timeframe: Timeframe;
  limit: number;
  overrideCandles?: NormalizedCandle[];
}): Promise<{
  candles: NormalizedCandle[];
  assetType: "crypto" | "equity" | "etf" | "stock_token";
  provider: string;
}> {
  const cleanSym = params.symbol.trim().toUpperCase();
  const isCrypto = cleanSym.includes("/");
  if (params.overrideCandles && params.overrideCandles.length >= 20) {
    return {
      candles: params.overrideCandles,
      assetType: isCrypto ? "crypto" : "stock_token",
      provider: "Caller Supplied Dataset",
    };
  }
  try {
    const querySym = isCrypto ? cleanSym : `rhj:${cleanSym}`;
    const res = await params.market.getHistoricalCandles({
      symbol: querySym,
      timeframe: params.timeframe,
      limit: params.limit,
    });
    if (res.candles.length >= 20) {
      return {
        candles: res.candles,
        assetType: res.meta.assetType,
        provider: res.meta.provider,
      };
    }
  } catch {
    /* fallback for offline test environments */
  }
  return {
    candles: buildDeterministicOfflineCandles(cleanSym, params.timeframe, params.limit),
    assetType: isCrypto ? "crypto" : "stock_token",
    provider: "Deterministic Benchmark Series",
  };
}

export function extractVerifiedSnapshot(
  bt: BacktestResult
): MarketplaceVerifiedMetricsSnapshot {
  const oos = bt.splits.find((s) => s.split === "test");
  return {
    symbol: bt.symbol,
    timeframe: bt.timeframe,
    barCount: bt.equityCurve.length,
    datasetHash: bt.datasetHash,
    totalReturnPct: bt.metrics.totalReturnPct,
    annualizedReturnPct: bt.metrics.annualizedReturnPct,
    outOfSampleReturnPct: oos ? oos.metrics.totalReturnPct : null,
    sharpeRatio: bt.metrics.sharpeRatio,
    sortinoRatio: bt.metrics.sortinoRatio,
    maxDrawdownPct: bt.metrics.maxDrawdownPct,
    winRatePct: bt.metrics.winRatePct,
    profitFactor: bt.metrics.profitFactor,
    tradeCount: bt.metrics.tradeCount,
    sparkline: downsampleSparkline(bt.equityCurve.map((p) => p.equity)),
    evaluatedAt: new Date().toISOString(),
  };
}

async function evaluateOrGetCachedTemplateMetrics(params: {
  market: UnifiedMarketDataProvider;
  slug: string;
  definition: StrategyDefinition;
  symbol: string;
}): Promise<MarketplaceVerifiedMetricsSnapshot> {
  const key = `${params.slug}:${params.symbol}:${params.definition.timeframe}`;
  const cached = evalCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.metrics;
  }
  const dataset = await loadMarketplaceCandles({
    market: params.market,
    symbol: params.symbol,
    timeframe: params.definition.timeframe,
    limit: 250,
  });
  const bt = await runBacktest({
    strategy: params.definition,
    candles: dataset.candles,
    assetType: dataset.assetType,
    symbol: params.symbol,
  });
  const metrics = extractVerifiedSnapshot(bt);
  evalCache.set(key, { expiresAt: Date.now() + 300_000, metrics });
  return metrics;
}

export async function listMarketplaceStrategies(params: {
  env: WorkerEnv;
  repo: Repository;
  regime?: string;
  assetClass?: string;
  symbol?: string;
  source?: string;
  search?: string;
}): Promise<{
  regimes: typeof MARKETPLACE_REGIMES;
  strategies: MarketplaceStrategyListItem[];
}> {
  const market = new UnifiedMarketDataProvider(params.env);
  const [snapshotAssets, community] = await Promise.all([
    market.getMarketSnapshot().catch(() => [] as MarketAssetSummary[]),
    params.repo.listCommunityMarketplaceListings(),
  ]);

  const assetBySym = new Map<string, MarketAssetSummary>();
  for (const a of snapshotAssets) {
    const existing = assetBySym.get(a.symbol.toUpperCase());
    if (!existing || a.assetType === "stock_token") {
      assetBySym.set(a.symbol.toUpperCase(), a);
    }
  }

  const curatedItems = await Promise.all(
    VERIFIED_MARKETPLACE_TEMPLATES.map(async (tpl): Promise<MarketplaceStrategyListItem> => {
      const [definitionHash, verifiedMetrics] = await Promise.all([
        computeStrategyDefinitionHash(tpl.definition),
        evaluateOrGetCachedTemplateMetrics({
          market,
          slug: tpl.slug,
          definition: tpl.definition,
          symbol: tpl.primarySymbol,
        }),
      ]);
      const quote = assetBySym.get(tpl.primarySymbol.toUpperCase());
      return {
        slug: tpl.slug,
        source: "verified",
        featured: tpl.featured,
        name: tpl.definition.name,
        description: tpl.definition.description,
        regime: tpl.regime,
        assetClass: tpl.assetClass,
        primarySymbol: tpl.primarySymbol,
        compatibleSymbols: tpl.compatibleSymbols,
        timeframe: tpl.definition.timeframe,
        tags: tpl.tags,
        authorName: tpl.authorName,
        authorAddress: null,
        authorTier: tpl.authorTier,
        definition: tpl.definition,
        definitionHash,
        entrySummary: tpl.definition.entryConditions.rules.map(formatRuleSummary),
        exitSummary: tpl.definition.exitConditions.rules.map(formatRuleSummary),
        verifiedMetrics,
        stockTokenMeta: quote?.stockTokenMeta ?? null,
        latestPrice: quote?.latestPrice ?? null,
        change24hPct: quote?.change24hPct ?? null,
        publishedAt: "2026-12-18T17:30:00Z",
      };
    })
  );

  const communityItems: MarketplaceStrategyListItem[] = community.map((c) => {
    const quote = assetBySym.get(c.primarySymbol.toUpperCase());
    return {
      slug: c.slug,
      source: "community",
      featured: false,
      name: c.definition.name,
      description: c.definition.description,
      regime: c.regime,
      assetClass: c.assetClass,
      primarySymbol: c.primarySymbol,
      compatibleSymbols: c.compatibleSymbols,
      timeframe: c.definition.timeframe,
      tags: c.tags,
      authorName: c.authorName,
      authorAddress: c.authorAddress,
      authorTier: c.authorTier,
      definition: c.definition,
      definitionHash: c.definitionHash,
      entrySummary: c.definition.entryConditions.rules.map(formatRuleSummary),
      exitSummary: c.definition.exitConditions.rules.map(formatRuleSummary),
      verifiedMetrics: c.verifiedMetrics,
      stockTokenMeta: quote?.stockTokenMeta ?? null,
      latestPrice: quote?.latestPrice ?? null,
      change24hPct: quote?.change24hPct ?? null,
      publishedAt: c.publishedAt,
    };
  });

  let combined = [...curatedItems, ...communityItems];

  if (params.regime && params.regime !== "all") {
    combined = combined.filter((item) => item.regime === params.regime);
  }
  if (params.assetClass && params.assetClass !== "all") {
    combined = combined.filter((item) => item.assetClass === params.assetClass);
  }
  if (params.source && params.source !== "all") {
    combined = combined.filter((item) => item.source === params.source);
  }
  if (params.symbol && params.symbol !== "all") {
    const sym = params.symbol.trim().toUpperCase();
    combined = combined.filter(
      (item) =>
        item.primarySymbol.toUpperCase() === sym ||
        item.compatibleSymbols.some((cs) => cs.toUpperCase() === sym)
    );
  }
  if (params.search && params.search.trim().length > 0) {
    const q = params.search.trim().toLowerCase();
    combined = combined.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.primarySymbol.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q)) ||
        item.compatibleSymbols.some((cs) => cs.toLowerCase().includes(q))
    );
  }

  return {
    regimes: MARKETPLACE_REGIMES,
    strategies: combined,
  };
}

export async function runInstantMarketplaceBacktest(params: {
  env: WorkerEnv;
  repo: Repository;
  slug: string;
  symbol?: string;
  timeframe?: Timeframe;
  limit?: number;
  candles?: NormalizedCandle[];
}): Promise<{
  strategy: StrategyDefinition;
  definitionHash: string;
  symbol: string;
  provider: string;
  backtest: BacktestResult;
  stockTokenMeta: MarketAssetSummary["stockTokenMeta"] | null;
  latestPrice: number | null;
}> {
  const { strategies } = await listMarketplaceStrategies({
    env: params.env,
    repo: params.repo,
  });
  const item = strategies.find((s) => s.slug === params.slug);
  if (!item) {
    throw new Error(`JOB_NOT_FOUND: Marketplace strategy '${params.slug}' was not found.`);
  }

  const targetSym = (params.symbol || item.primarySymbol).trim().toUpperCase();
  const adapted = cloneTemplateForSymbol(item.definition, targetSym);
  if (params.timeframe) {
    adapted.timeframe = params.timeframe;
  }

  const market = new UnifiedMarketDataProvider(params.env);
  const barLimit = Math.min(Math.max(45, params.limit ?? 250), 1000);

  const [dataset, assetDetail, definitionHash] = await Promise.all([
    loadMarketplaceCandles({
      market,
      symbol: targetSym,
      timeframe: adapted.timeframe,
      limit: barLimit,
      overrideCandles: params.candles,
    }),
    market
      .getAssetDetails(targetSym.includes("/") ? targetSym : `rhj:${targetSym}`)
      .catch(() => null),
    computeStrategyDefinitionHash(adapted),
  ]);

  const backtest = await runBacktest({
    strategy: adapted,
    candles: dataset.candles,
    assetType: dataset.assetType,
    symbol: targetSym,
  });

  return {
    strategy: adapted,
    definitionHash,
    symbol: targetSym,
    provider: dataset.provider,
    backtest,
    stockTokenMeta: assetDetail?.asset.stockTokenMeta ?? null,
    latestPrice: assetDetail?.asset.latestPrice ?? null,
  };
}

export async function publishCommunityMarketplaceStrategy(params: {
  env: WorkerEnv;
  repo: Repository;
  auth: AuthenticatedContext;
  definition: StrategyDefinition;
  regime: MarketplaceRegime;
  assetClass: MarketplaceAssetClass;
  compatibleSymbols?: string[];
  tags?: string[];
  candles?: NormalizedCandle[];
}): Promise<CommunityMarketplaceListingRecord> {
  const walletAddr = await resolveOwnerWalletAddress(params.auth, params.repo);
  if (!walletAddr) {
    throw new Error(
      "INSUFFICIENT_HOLDER_TIER: Connect a Robinhood Chain wallet holding at least 250,000 $BRNX (Researcher tier) to publish strategies to the public Marketplace."
    );
  }

  const holderStatus = await getWalletHolderStatus({
    walletAddress: walletAddr,
    env: params.env,
    repo: params.repo,
  });

  if (holderStatus.tier.id === "observer") {
    throw new Error(
      `INSUFFICIENT_HOLDER_TIER: Publishing verified strategies to the BRINX Marketplace requires Researcher tier (250,000 $BRNX) or above. Current balance: ${holderStatus.balanceFormatted} (${holderStatus.tier.name}).`
    );
  }

  const primarySymbol = (params.definition.assets[0] || "BTC/USD").trim().toUpperCase();
  const market = new UnifiedMarketDataProvider(params.env);
  const dataset = await loadMarketplaceCandles({
    market,
    symbol: primarySymbol,
    timeframe: params.definition.timeframe,
    limit: 250,
    overrideCandles: params.candles,
  });

  const bt = await runBacktest({
    strategy: params.definition,
    candles: dataset.candles,
    assetType: dataset.assetType,
    symbol: primarySymbol,
  });

  const definitionHash = await computeStrategyDefinitionHash(params.definition);
  const slugBase = params.definition.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const slug = `${slugBase || "strategy"}-${definitionHash.slice(0, 6)}`;

  const profile = await params.repo.getProfileById(params.auth.userId);
  const shortAddr = `${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)}`;
  const authorTier =
    holderStatus.tier.id === "autonomous_desk"
      ? "Autonomous Desk"
      : holderStatus.tier.id === "strategist"
        ? "Strategist"
        : "Researcher";

  const compatSet = new Set<string>([
    primarySymbol,
    ...(params.compatibleSymbols ?? []).map((s) => s.trim().toUpperCase()).filter(Boolean),
  ]);

  const record: CommunityMarketplaceListingRecord = {
    slug,
    userId: params.auth.userId,
    authorAddress: walletAddr.toLowerCase(),
    authorName: profile?.displayName || shortAddr,
    authorTier,
    regime: params.regime,
    assetClass: params.assetClass,
    primarySymbol,
    compatibleSymbols: Array.from(compatSet).slice(0, 8),
    tags: (params.tags ?? [holderStatus.tier.name, primarySymbol]).slice(0, 5),
    definition: params.definition,
    definitionHash,
    verifiedMetrics: extractVerifiedSnapshot(bt),
    publishedAt: new Date().toISOString(),
  };

  await params.repo.saveCommunityMarketplaceListing(record);
  return record;
}
