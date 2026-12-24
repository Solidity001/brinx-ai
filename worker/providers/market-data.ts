import type { Timeframe } from "@girnt/strategy-schema";
import type { CandleDatasetMeta, NormalizedCandle } from "@girnt/quant-engine";
import type { WorkerEnv } from "../types";

export class ProviderConfigurationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ProviderConfigurationError";
    this.code = code;
  }
}

export interface MarketAssetSummary {
  id: string;
  symbol: string;
  name: string;
  assetType: "crypto" | "equity" | "etf" | "stock_token";
  provider: string;
  exchange: string;
  currency: string;
  latestPrice: number | null;
  bidPrice: number | null;
  askPrice: number | null;
  change24hPct: number | null;
  high24h: number | null;
  low24h: number | null;
  volume24h: number | null;
  updatedAt: string | null;
  marketStatus: "open" | "closed" | "extended" | "halted" | "24_7";
  delayed: boolean;
  historicalAvailable: boolean;
  stockTokenMeta?: {
    contractAddress: string | null;
    chainId: number;
    currentMultiplier: string;
    pendingMultiplier: string;
    underlyingEquityPrice: number | null;
    tokenReferencePrice: number | null;
    onchainTradingPrice: number | null;
    logoUrl: string | null;
    allDayTradability: string | null;
  };
}

export interface CorporateActionItem {
  id: string;
  tokenSymbol: string;
  type: string;
  status: string;
  processDate: string | null;
  summary: string;
}

export interface MarketStatusInfo {
  equitiesSession: "open" | "closed" | "extended";
  cryptoSession: "24_7";
  stockTokensFeed: "operational" | "degraded";
  alpacaEquitiesConfigured: boolean;
  alpacaFeed: string;
  checkedAt: string;
}

export interface MarketDataProvider {
  searchAssets(query: string, category?: string): Promise<MarketAssetSummary[]>;
  getAssetDetails(assetIdOrSymbol: string): Promise<{
    asset: MarketAssetSummary;
    corporateActions: CorporateActionItem[];
  } | null>;
  getHistoricalCandles(params: {
    symbol: string;
    timeframe: Timeframe;
    start?: string;
    end?: string;
    limit?: number;
  }): Promise<{
    candles: NormalizedCandle[];
    meta: CandleDatasetMeta;
  }>;
  getLatestPrice(symbol: string): Promise<{
    symbol: string;
    price: number | null;
    updatedAt: string | null;
    provider: string;
  }>;
  getMarketSnapshot(symbols?: string[]): Promise<MarketAssetSummary[]>;
  getMarketStatus(): Promise<MarketStatusInfo>;
}

const CORE_CRYPTO_CATALOG: Array<{ symbol: string; name: string }> = [
  { symbol: "BTC/USD", name: "Bitcoin" },
  { symbol: "ETH/USD", name: "Ether" },
  { symbol: "SOL/USD", name: "Solana" },
  { symbol: "XRP/USD", name: "XRP" },
  { symbol: "DOGE/USD", name: "Dogecoin" },
  { symbol: "AVAX/USD", name: "Avalanche" },
  { symbol: "LINK/USD", name: "Chainlink" },
  { symbol: "LTC/USD", name: "Litecoin" },
];

const CORE_EQUITY_CATALOG: Array<{
  symbol: string;
  name: string;
  assetType: "equity" | "etf";
  exchange: string;
}> = [
  { symbol: "NVDA", name: "Nvidia Corporation", assetType: "equity", exchange: "NASDAQ" },
  { symbol: "AMD", name: "Advanced Micro Devices", assetType: "equity", exchange: "NASDAQ" },
  { symbol: "AAPL", name: "Apple Inc.", assetType: "equity", exchange: "NASDAQ" },
  { symbol: "MSFT", name: "Microsoft Corporation", assetType: "equity", exchange: "NASDAQ" },
  { symbol: "TSLA", name: "Tesla Inc.", assetType: "equity", exchange: "NASDAQ" },
  { symbol: "AMZN", name: "Amazon.com Inc.", assetType: "equity", exchange: "NASDAQ" },
  { symbol: "META", name: "Meta Platforms Inc.", assetType: "equity", exchange: "NASDAQ" },
  { symbol: "GOOGL", name: "Alphabet Inc.", assetType: "equity", exchange: "NASDAQ" },
  { symbol: "HOOD", name: "Robinhood Markets Inc.", assetType: "equity", exchange: "NASDAQ" },
  { symbol: "COIN", name: "Coinbase Global Inc.", assetType: "equity", exchange: "NASDAQ" },
  { symbol: "SPY", name: "SPDR S&P 500 ETF Trust", assetType: "etf", exchange: "NYSE ARCA" },
  { symbol: "QQQ", name: "Invesco QQQ Trust", assetType: "etf", exchange: "NASDAQ" },
  { symbol: "IWM", name: "iShares Russell 2000 ETF", assetType: "etf", exchange: "NYSE ARCA" },
  { symbol: "DIA", name: "SPDR Dow Jones Industrial Average ETF", assetType: "etf", exchange: "NYSE ARCA" },
];

interface CacheEntry<T> {
  value: T;
  expiresAtMs: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (entry.expiresAtMs <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): T {
  memoryCache.set(key, { value, expiresAtMs: Date.now() + ttlMs });
  return value;
}

export function normalizeAssetId(assetIdOrSymbol: string): {
  symbol: string;
  explicitStockToken: boolean;
} {
  const raw = decodeURIComponent(assetIdOrSymbol).trim();
  if (raw.toLowerCase().startsWith("rhj:")) {
    return { symbol: raw.slice(4).toUpperCase(), explicitStockToken: true };
  }
  const upper = raw.toUpperCase().replace("-", "/");
  if (
    ["BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD", "DOGEUSD", "AVAXUSD", "LINKUSD", "LTCUSD"].includes(
      upper
    )
  ) {
    return { symbol: `${upper.slice(0, -3)}/USD`, explicitStockToken: false };
  }
  return { symbol: upper, explicitStockToken: false };
}

function toAlpacaTimeframe(tf: Timeframe): string {
  switch (tf) {
    case "1m":
      return "1Min";
    case "5m":
      return "5Min";
    case "15m":
      return "15Min";
    case "1h":
      return "1Hour";
    case "4h":
      return "4Hour";
    case "1d":
      return "1Day";
  }
}

function getUsMarketSessionNow(): "open" | "closed" | "extended" {
  const now = new Date();
  const day = now.getUTCDay();
  if (day === 0 || day === 6) return "closed";
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  /* Regular US session ~14:30 to 21:00 UTC (EST) / 13:30 to 20:00 UTC (EDT) */
  if (utcMinutes >= 13 * 60 + 30 && utcMinutes <= 21 * 60) {
    return "open";
  }
  if (utcMinutes >= 9 * 60 && utcMinutes <= 24 * 60) {
    return "extended";
  }
  return "closed";
}

interface RhjAssetRaw {
  id: string;
  tokenSymbol: string;
  tokenName: string;
  deployments?: Array<{ contractAddress: string; chainId: number }>;
  currentMultiplier?: string;
  pendingMultiplier?: string;
  logoUrl?: string;
  tradingCapabilities?: {
    fractionalTradability?: string | null;
    allDayTradability?: string | null;
    extendedHoursFractionalTradability?: boolean | null;
  } | null;
  status?: string;
}

interface RhjQuoteRaw {
  tokenSymbol: string;
  bid?: string;
  ask?: string;
  tokenBid?: string;
  tokenAsk?: string;
  dailyHigh?: string;
  dailyLow?: string;
  dailyTradingVolume?: string;
  isTradingHalt?: boolean;
  generatedAt?: string;
}

async function fetchRhjAssetsCatalog(): Promise<RhjAssetRaw[]> {
  const cached = getCached<RhjAssetRaw[]>("rhj:assets");
  if (cached) return cached;

  try {
    const res = await fetch("https://api.robinhood.com/rhj/assets", {
      headers: { Accept: "application/json", "User-Agent": "Girnt/0.1" },
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { assets?: RhjAssetRaw[] };
    return setCached("rhj:assets", data.assets ?? [], 120_000);
  } catch {
    return [];
  }
}

async function fetchRhjPriceQuote(symbol: string): Promise<RhjQuoteRaw | null> {
  const cleanSym = symbol.toUpperCase();
  const cacheKey = `rhj:quote:${cleanSym}`;
  const cached = getCached<RhjQuoteRaw | null>(cacheKey);
  if (cached !== null) return cached;

  try {
    const res = await fetch(
      `https://api.robinhood.com/rhj/prices/${encodeURIComponent(cleanSym)}`,
      {
        headers: { Accept: "application/json", "User-Agent": "Girnt/0.1" },
        signal: AbortSignal.timeout(4_500),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { quotes?: RhjQuoteRaw[] };
    const first = data.quotes?.[0] ?? null;
    return setCached(cacheKey, first, 15_000);
  } catch {
    return null;
  }
}

export async function fetchRhjCorporateActions(symbol?: string): Promise<CorporateActionItem[]> {
  const cached = getCached<CorporateActionItem[]>("rhj:corp_actions");
  let all = cached;

  if (!all) {
    try {
      const res = await fetch("https://api.robinhood.com/rhj/corporate-actions", {
        headers: { Accept: "application/json", "User-Agent": "Girnt/0.1" },
        signal: AbortSignal.timeout(6_000),
      });
      if (!res.ok) return [];
      const json = (await res.json()) as {
        corpActions?: Array<{
          id: string;
          type: string;
          status: string;
          processDate?: { year: number; month: number; day: number } | null;
          tokenSymbol: string;
          details?: Record<string, Record<string, string>>;
        }>;
      };
      all = (json.corpActions ?? []).map((ca) => {
        const pd = ca.processDate
          ? `${ca.processDate.year}-${String(ca.processDate.month).padStart(2, "0")}-${String(
              ca.processDate.day
            ).padStart(2, "0")}`
          : null;
        const detailKey = ca.details ? Object.keys(ca.details)[0] : undefined;
        const detailObj = detailKey && ca.details ? ca.details[detailKey] : undefined;
        let summary = ca.type.replace("CORPORATE_ACTION_TYPE_", "").replace(/_/g, " ");
        if (detailObj?.oldRate && detailObj?.newRate) {
          summary = `${summary}: ${detailObj.oldRate} -> ${detailObj.newRate}`;
        } else if (detailObj?.rate) {
          summary = `${summary}: ${detailObj.rate}`;
        }
        return {
          id: ca.id,
          tokenSymbol: ca.tokenSymbol,
          type: ca.type,
          status: ca.status,
          processDate: pd,
          summary,
        };
      });
      setCached("rhj:corp_actions", all, 600_000);
    } catch {
      return [];
    }
  }

  if (symbol) {
    const clean = symbol.toUpperCase();
    return all.filter((c) => c.tokenSymbol.toUpperCase() === clean);
  }
  return all;
}

async function fetchDexOnchainTokenPrice(contractAddress: string | null): Promise<number | null> {
  if (!contractAddress) return null;
  const lower = contractAddress.toLowerCase();
  const cacheKey = `gt:rh:${lower}`;
  const cached = getCached<{ price: number | null }>(cacheKey);
  if (cached) return cached.price;

  try {
    const res = await fetch(
      `https://api.geckoterminal.com/api/v2/networks/robinhood/tokens/${lower}`,
      {
        headers: { Accept: "application/json", "User-Agent": "Girnt/0.1" },
        signal: AbortSignal.timeout(3_500),
      }
    );
    if (!res.ok) {
      setCached(cacheKey, { price: null }, 60_000);
      return null;
    }
    const json = (await res.json()) as {
      data?: { attributes?: { price_usd?: string | null } };
    };
    const p = Number(json.data?.attributes?.price_usd);
    const valid = Number.isFinite(p) && p > 0 ? Math.round(p * 10_000) / 10_000 : null;
    setCached(cacheKey, { price: valid }, 45_000);
    return valid;
  } catch {
    return null;
  }
}

async function fetchPublicEquityCandles(params: {
  symbol: string;
  timeframe: Timeframe;
  limit: number;
}): Promise<NormalizedCandle[]> {
  const intervalMap: Record<Timeframe, { interval: string; range: string; groupSize: number }> = {
    "1d": { interval: "1d", range: params.limit > 480 ? "5y" : "2y", groupSize: 1 },
    "4h": { interval: "1h", range: "730d", groupSize: 4 },
    "1h": { interval: "1h", range: "730d", groupSize: 1 },
    "15m": { interval: "15m", range: "60d", groupSize: 1 },
    "5m": { interval: "5m", range: "60d", groupSize: 1 },
    "1m": { interval: "1m", range: "7d", groupSize: 1 },
  };
  const cfg = intervalMap[params.timeframe];
  const hosts = [
    "https://query1.finance.yahoo.com",
    "https://query2.finance.yahoo.com",
  ];

  for (const host of hosts) {
    try {
      const url = `${host}/v8/finance/chart/${encodeURIComponent(
        params.symbol
      )}?interval=${cfg.interval}&range=${cfg.range}&includePrePost=false`;
      const res = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "Mozilla/5.0 (compatible; GirntMarketData/1.1)",
        },
        signal: AbortSignal.timeout(7_000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        chart?: {
          result?: Array<{
            timestamp?: number[];
            indicators?: {
              quote?: Array<{
                open?: Array<number | null>;
                high?: Array<number | null>;
                low?: Array<number | null>;
                close?: Array<number | null>;
                volume?: Array<number | null>;
              }>;
            };
          }>;
        };
      };
      const first = json.chart?.result?.[0];
      const ts = first?.timestamp ?? [];
      const q = first?.indicators?.quote?.[0];
      if (!q || ts.length === 0) continue;

      const rawBars: NormalizedCandle[] = [];
      for (let i = 0; i < ts.length; i++) {
        const unixSeconds = ts[i]!;
        const o = q.open?.[i] ?? null;
        const h = q.high?.[i] ?? null;
        const l = q.low?.[i] ?? null;
        const c = q.close?.[i] ?? null;
        const v = q.volume?.[i] ?? 0;
        if (
          Number.isFinite(unixSeconds) &&
          o !== null &&
          h !== null &&
          l !== null &&
          c !== null &&
          o > 0 &&
          c > 0 &&
          h >= l
        ) {
          if (rawBars.length === 0 || rawBars[rawBars.length - 1]!.unixSeconds < unixSeconds) {
            rawBars.push({
              timestamp: new Date(unixSeconds * 1000).toISOString(),
              unixSeconds,
              open: Math.round(o * 10_000) / 10_000,
              high: Math.round(h * 10_000) / 10_000,
              low: Math.round(l * 10_000) / 10_000,
              close: Math.round(c * 10_000) / 10_000,
              volume: Math.max(0, Math.round(v ?? 0)),
            });
          }
        }
      }

      if (rawBars.length < 10) continue;

      if (cfg.groupSize === 1) {
        return rawBars.slice(-params.limit);
      }

      const aggregated: NormalizedCandle[] = [];
      for (let i = 0; i < rawBars.length; i += cfg.groupSize) {
        const chunk = rawBars.slice(i, i + cfg.groupSize);
        if (chunk.length === 0) continue;
        aggregated.push({
          timestamp: chunk[0]!.timestamp,
          unixSeconds: chunk[0]!.unixSeconds,
          open: chunk[0]!.open,
          high: Math.max(...chunk.map((b) => b.high)),
          low: Math.min(...chunk.map((b) => b.low)),
          close: chunk[chunk.length - 1]!.close,
          volume: chunk.reduce((s, b) => s + b.volume, 0),
        });
      }
      if (aggregated.length >= 10) {
        return aggregated.slice(-params.limit);
      }
    } catch {
      /* try next host */
    }
  }

  throw new ProviderConfigurationError(
    "MARKET_DATA_UNAVAILABLE",
    `Unable to retrieve historical OHLCV bars for ${params.symbol}.`
  );
}

export class UnifiedMarketDataProvider implements MarketDataProvider {
  constructor(private readonly env: WorkerEnv) {}

  private hasAlpacaCredentials(): boolean {
    return Boolean(this.env.ALPACA_API_KEY && this.env.ALPACA_SECRET_KEY);
  }

  private getAlpacaHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": "Girnt/0.1",
    };
    if (this.env.ALPACA_API_KEY && this.env.ALPACA_SECRET_KEY) {
      headers["APCA-API-KEY-ID"] = this.env.ALPACA_API_KEY;
      headers["APCA-API-SECRET-KEY"] = this.env.ALPACA_SECRET_KEY;
    }
    return headers;
  }

  private async fetchCryptoSnapshots(
    symbols: string[]
  ): Promise<
    Map<
      string,
      {
        price: number | null;
        bid: number | null;
        ask: number | null;
        change24hPct: number | null;
        high24h: number | null;
        low24h: number | null;
        volume24h: number | null;
        updatedAt: string | null;
      }
    >
  > {
    const key = `alpaca:crypto:snap:${symbols.join(",")}`;
    const cached = getCached<ReturnType<UnifiedMarketDataProvider["fetchCryptoSnapshots"]> extends Promise<infer R> ? R : never>(key);
    if (cached) return cached;

    const map = new Map<
      string,
      {
        price: number | null;
        bid: number | null;
        ask: number | null;
        change24hPct: number | null;
        high24h: number | null;
        low24h: number | null;
        volume24h: number | null;
        updatedAt: string | null;
      }
    >();

    if (symbols.length === 0) return map;

    try {
      const encoded = encodeURIComponent(symbols.join(","));
      const url = `https://data.alpaca.markets/v1beta3/crypto/us/snapshots?symbols=${encoded}`;
      const res = await fetch(url, {
        headers: this.getAlpacaHeaders(),
        signal: AbortSignal.timeout(6_000),
      });
      if (!res.ok) return map;
      const json = (await res.json()) as {
        snapshots?: Record<
          string,
          {
            latestTrade?: { p?: number; t?: string };
            latestQuote?: { bp?: number; ap?: number; t?: string };
            dailyBar?: { o?: number; h?: number; l?: number; c?: number; v?: number; t?: string };
            prevDailyBar?: { c?: number };
          }
        >;
      };

      for (const sym of symbols) {
        const s = json.snapshots?.[sym];
        if (!s) continue;
        const price = s.latestTrade?.p ?? s.dailyBar?.c ?? null;
        const prevClose = s.prevDailyBar?.c ?? s.dailyBar?.o ?? null;
        const changePct =
          price !== null && prevClose !== null && prevClose > 0
            ? Math.round(((price - prevClose) / prevClose) * 10_000) / 100
            : null;
        map.set(sym, {
          price: price !== null ? Math.round(price * 10_000) / 10_000 : null,
          bid: s.latestQuote?.bp ?? null,
          ask: s.latestQuote?.ap ?? null,
          change24hPct: changePct,
          high24h: s.dailyBar?.h ?? null,
          low24h: s.dailyBar?.l ?? null,
          volume24h: s.dailyBar?.v ?? null,
          updatedAt: s.latestTrade?.t ?? s.latestQuote?.t ?? s.dailyBar?.t ?? null,
        });
      }
      return setCached(key, map, 15_000);
    } catch {
      return map;
    }
  }

  private async buildEquityOrTokenSummary(params: {
    symbol: string;
    name: string;
    assetType: "equity" | "etf" | "stock_token";
    exchange: string;
    rhjAsset?: RhjAssetRaw;
    includeDexLookup?: boolean;
  }): Promise<MarketAssetSummary> {
    const quote = await fetchRhjPriceQuote(params.symbol);
    const bid = quote?.bid ? Number(quote.bid) : null;
    const ask = quote?.ask ? Number(quote.ask) : null;
    const mid =
      bid !== null && ask !== null && Number.isFinite(bid) && Number.isFinite(ask) && bid > 0
        ? Math.round(((bid + ask) / 2) * 10_000) / 10_000
        : null;

    const tokenBid = quote?.tokenBid ? Number(quote.tokenBid) : null;
    const tokenAsk = quote?.tokenAsk ? Number(quote.tokenAsk) : null;
    const multiplierNum = Number(params.rhjAsset?.currentMultiplier ?? "1");
    const tokenRef =
      tokenBid !== null && tokenAsk !== null && tokenBid > 0
        ? Math.round(((tokenBid + tokenAsk) / 2) * 10_000) / 10_000
        : mid !== null && Number.isFinite(multiplierNum)
          ? Math.round(mid * multiplierNum * 10_000) / 10_000
          : null;

    const rhChainDeployment = params.rhjAsset?.deployments?.find((d) => d.chainId === 4663);
    const contractAddress = rhChainDeployment?.contractAddress ?? null;
    const onchainPrice = params.includeDexLookup
      ? await fetchDexOnchainTokenPrice(contractAddress)
      : null;

    const high = quote?.dailyHigh ? Number(quote.dailyHigh) : null;
    const low = quote?.dailyLow ? Number(quote.dailyLow) : null;
    const vol = quote?.dailyTradingVolume ? Number(quote.dailyTradingVolume) : null;

    return {
      id: params.assetType === "stock_token" ? `rhj:${params.symbol}` : params.symbol,
      symbol: params.symbol,
      name: params.name,
      assetType: params.assetType,
      provider:
        params.assetType === "stock_token"
          ? "Robinhood Stock Token API"
          : this.hasAlpacaCredentials()
            ? "Alpaca Markets"
            : "Robinhood Reference Feed",
      exchange: params.exchange,
      currency: "USD",
      latestPrice: params.assetType === "stock_token" ? tokenRef ?? mid : mid,
      bidPrice: bid,
      askPrice: ask,
      change24hPct: null,
      high24h: high && Number.isFinite(high) ? high : null,
      low24h: low && Number.isFinite(low) ? low : null,
      volume24h: vol && Number.isFinite(vol) ? vol : null,
      updatedAt: quote?.generatedAt ?? null,
      marketStatus: quote?.isTradingHalt ? "halted" : getUsMarketSessionNow(),
      delayed: !this.hasAlpacaCredentials(),
      historicalAvailable: true,
      stockTokenMeta: params.rhjAsset
        ? {
            contractAddress,
            chainId: 4663,
            currentMultiplier: params.rhjAsset.currentMultiplier ?? "1.000000000000000000",
            pendingMultiplier: params.rhjAsset.pendingMultiplier ?? "",
            underlyingEquityPrice: mid,
            tokenReferencePrice: tokenRef,
            onchainTradingPrice: onchainPrice,
            logoUrl: params.rhjAsset.logoUrl ?? null,
            allDayTradability:
              params.rhjAsset.tradingCapabilities?.allDayTradability ?? null,
          }
        : undefined,
    };
  }

  async getMarketSnapshot(symbols?: string[]): Promise<MarketAssetSummary[]> {
    const cryptoSymbols = CORE_CRYPTO_CATALOG.map((c) => c.symbol);
    const [cryptoSnaps, rhjAssets] = await Promise.all([
      this.fetchCryptoSnapshots(cryptoSymbols),
      fetchRhjAssetsCatalog(),
    ]);

    const rhjBySymbol = new Map<string, RhjAssetRaw>();
    for (const a of rhjAssets) {
      rhjBySymbol.set(a.tokenSymbol.toUpperCase(), a);
    }

    const cryptoItems: MarketAssetSummary[] = CORE_CRYPTO_CATALOG.map((c) => {
      const snap = cryptoSnaps.get(c.symbol);
      return {
        id: c.symbol,
        symbol: c.symbol,
        name: c.name,
        assetType: "crypto",
        provider: "Alpaca Crypto",
        exchange: "US Crypto",
        currency: "USD",
        latestPrice: snap?.price ?? null,
        bidPrice: snap?.bid ?? null,
        askPrice: snap?.ask ?? null,
        change24hPct: snap?.change24hPct ?? null,
        high24h: snap?.high24h ?? null,
        low24h: snap?.low24h ?? null,
        volume24h: snap?.volume24h ?? null,
        updatedAt: snap?.updatedAt ?? null,
        marketStatus: "24_7",
        delayed: false,
        historicalAvailable: true,
      };
    });

    const equityItems = await Promise.all(
      CORE_EQUITY_CATALOG.map((eq) =>
        this.buildEquityOrTokenSummary({
          symbol: eq.symbol,
          name: eq.name,
          assetType: eq.assetType,
          exchange: eq.exchange,
          rhjAsset: rhjBySymbol.get(eq.symbol),
        })
      )
    );

    const featuredTokenSymbols = ["NVDA", "AMD", "AAPL", "MSFT", "TSLA", "HOOD", "COIN", "SPY"];
    const stockTokenItems: MarketAssetSummary[] = [];
    for (const sym of featuredTokenSymbols) {
      const rhj = rhjBySymbol.get(sym);
      if (rhj) {
        stockTokenItems.push(
          await this.buildEquityOrTokenSummary({
            symbol: rhj.tokenSymbol,
            name: rhj.tokenName,
            assetType: "stock_token",
            exchange: "Robinhood Chain (4663)",
            rhjAsset: rhj,
          })
        );
      }
    }

    const combined = [...cryptoItems, ...equityItems, ...stockTokenItems];
    if (!symbols || symbols.length === 0) return combined;
    const filterSet = new Set(symbols.map((s) => s.toUpperCase()));
    return combined.filter(
      (item) => filterSet.has(item.symbol.toUpperCase()) || filterSet.has(item.id.toUpperCase())
    );
  }

  async searchAssets(query: string, category?: string): Promise<MarketAssetSummary[]> {
    const q = query.trim().toLowerCase();
    const baseSnapshot = await this.getMarketSnapshot();
    const rhjAssets = await fetchRhjAssetsCatalog();

    /* Discover across all 216+ live Robinhood Stock Tokens as well as core crypto/equities */
    const seenIds = new Set(baseSnapshot.map((b) => b.id));
    const extraTokens: MarketAssetSummary[] = [];

    for (const a of rhjAssets) {
      const tokenId = `rhj:${a.tokenSymbol.toUpperCase()}`;
      if (seenIds.has(tokenId)) continue;
      if (
        !q ||
        a.tokenSymbol.toLowerCase().includes(q) ||
        a.tokenName.toLowerCase().includes(q)
      ) {
        if (extraTokens.length < 24) {
          const rhDeployment = a.deployments?.find((d) => d.chainId === 4663);
          extraTokens.push({
            id: tokenId,
            symbol: a.tokenSymbol.toUpperCase(),
            name: a.tokenName,
            assetType: "stock_token",
            provider: "Robinhood Stock Token API",
            exchange: "Robinhood Chain (4663)",
            currency: "USD",
            latestPrice: null,
            bidPrice: null,
            askPrice: null,
            change24hPct: null,
            high24h: null,
            low24h: null,
            volume24h: null,
            updatedAt: null,
            marketStatus: getUsMarketSessionNow(),
            delayed: false,
            historicalAvailable: true,
            stockTokenMeta: {
              contractAddress: rhDeployment?.contractAddress ?? null,
              chainId: 4663,
              currentMultiplier: a.currentMultiplier ?? "1.000000000000000000",
              pendingMultiplier: a.pendingMultiplier ?? "",
              underlyingEquityPrice: null,
              tokenReferencePrice: null,
              onchainTradingPrice: null,
              logoUrl: a.logoUrl ?? null,
              allDayTradability: a.tradingCapabilities?.allDayTradability ?? null,
            },
          });
        }
      }
    }

    let results = [...baseSnapshot, ...extraTokens];
    if (category && category !== "all") {
      results = results.filter((r) => r.assetType === category);
    }
    if (q) {
      results = results.filter(
        (r) =>
          r.symbol.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.id.toLowerCase().includes(q)
      );
    }
    return results.slice(0, 60);
  }

  async getAssetDetails(assetIdOrSymbol: string): Promise<{
    asset: MarketAssetSummary;
    corporateActions: CorporateActionItem[];
  } | null> {
    const { symbol, explicitStockToken } = normalizeAssetId(assetIdOrSymbol);

    if (symbol.includes("/")) {
      const snaps = await this.fetchCryptoSnapshots([symbol]);
      const snap = snaps.get(symbol);
      const catalogEntry = CORE_CRYPTO_CATALOG.find((c) => c.symbol === symbol);
      return {
        asset: {
          id: symbol,
          symbol,
          name: catalogEntry?.name ?? symbol,
          assetType: "crypto",
          provider: "Alpaca Crypto",
          exchange: "US Crypto",
          currency: "USD",
          latestPrice: snap?.price ?? null,
          bidPrice: snap?.bid ?? null,
          askPrice: snap?.ask ?? null,
          change24hPct: snap?.change24hPct ?? null,
          high24h: snap?.high24h ?? null,
          low24h: snap?.low24h ?? null,
          volume24h: snap?.volume24h ?? null,
          updatedAt: snap?.updatedAt ?? null,
          marketStatus: "24_7",
          delayed: false,
          historicalAvailable: true,
        },
        corporateActions: [],
      };
    }

    const [rhjAssets, corpActions] = await Promise.all([
      fetchRhjAssetsCatalog(),
      fetchRhjCorporateActions(symbol),
    ]);
    const rhjAsset = rhjAssets.find((a) => a.tokenSymbol.toUpperCase() === symbol);
    const equityCat = CORE_EQUITY_CATALOG.find((e) => e.symbol === symbol);

    if (!rhjAsset && !equityCat) {
      return null;
    }

    const assetType: MarketAssetSummary["assetType"] = explicitStockToken
      ? "stock_token"
      : equityCat?.assetType ?? (rhjAsset ? "stock_token" : "equity");

    const summary = await this.buildEquityOrTokenSummary({
      symbol,
      name:
        assetType === "stock_token" && rhjAsset
          ? rhjAsset.tokenName
          : equityCat?.name ?? rhjAsset?.tokenName ?? symbol,
      assetType,
      exchange:
        assetType === "stock_token"
          ? "Robinhood Chain (4663)"
          : equityCat?.exchange ?? "US Equities",
      rhjAsset,
      includeDexLookup: true,
    });

    return {
      asset: summary,
      corporateActions: corpActions,
    };
  }

  async getHistoricalCandles(params: {
    symbol: string;
    timeframe: Timeframe;
    start?: string;
    end?: string;
    limit?: number;
  }): Promise<{
    candles: NormalizedCandle[];
    meta: CandleDatasetMeta;
  }> {
    const { symbol, explicitStockToken } = normalizeAssetId(params.symbol);
    const limit = Math.min(Math.max(10, params.limit ?? 240), 5000);
    const alpacaTf = toAlpacaTimeframe(params.timeframe);

    const endDate = params.end ? new Date(params.end) : new Date();
    const defaultDaysBack =
      params.timeframe === "1d"
        ? Math.ceil(limit * 1.45)
        : params.timeframe === "4h"
          ? Math.ceil((limit * 4) / 16) + 10
          : params.timeframe === "1h"
            ? Math.ceil(limit / 12) + 7
            : 14;
    const startDate = params.start
      ? new Date(params.start)
      : new Date(endDate.getTime() - defaultDaysBack * 86_400_000);

    const cacheKey = `candles:${symbol}:${params.timeframe}:${startDate
      .toISOString()
      .slice(0, 13)}:${limit}`;
    const cached = getCached<{ candles: NormalizedCandle[]; meta: CandleDatasetMeta }>(cacheKey);
    if (cached) return cached;

    /* 1. Cryptocurrency historical bars via Alpaca v1beta3/crypto/us/bars */
    if (symbol.includes("/")) {
      const candles: NormalizedCandle[] = [];
      let pageToken: string | null = null;
      let pages = 0;

      while (candles.length < limit && pages < 5) {
        const qs = new URLSearchParams({
          symbols: symbol,
          timeframe: alpacaTf,
          start: startDate.toISOString(),
          end: endDate.toISOString(),
          limit: String(Math.min(1000, limit - candles.length)),
          sort: "asc",
        });
        if (pageToken) qs.set("page_token", pageToken);

        const url = `https://data.alpaca.markets/v1beta3/crypto/us/bars?${qs.toString()}`;
        const res = await fetch(url, {
          headers: this.getAlpacaHeaders(),
          signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) {
          throw new Error(`Alpaca Crypto historical request failed with HTTP ${res.status}.`);
        }
        const json = (await res.json()) as {
          bars?: Record<
            string,
            Array<{ t: string; o: number; h: number; l: number; c: number; v: number }>
          >;
          next_page_token?: string | null;
        };
        const rawBars = json.bars?.[symbol] ?? [];
        for (const b of rawBars) {
          const unixSeconds = Math.floor(Date.parse(b.t) / 1000);
          if (Number.isFinite(unixSeconds) && b.c > 0) {
            candles.push({
              timestamp: b.t,
              unixSeconds,
              open: b.o,
              high: b.h,
              low: b.l,
              close: b.c,
              volume: b.v ?? 0,
            });
          }
        }
        pageToken = json.next_page_token ?? null;
        pages++;
        if (!pageToken || rawBars.length === 0) break;
      }

      candles.sort((a, b) => a.unixSeconds - b.unixSeconds);
      /* Deduplicate timestamps if pagination overlapped */
      const deduped: NormalizedCandle[] = [];
      for (const c of candles) {
        if (deduped.length === 0 || deduped[deduped.length - 1]!.unixSeconds < c.unixSeconds) {
          deduped.push(c);
        }
      }

      const result = {
        candles: deduped.slice(-limit),
        meta: {
          symbol,
          provider: "Alpaca Crypto",
          exchange: "US Crypto",
          currency: "USD",
          timeframe: params.timeframe,
          adjustmentMode: "raw" as const,
          assetType: "crypto" as const,
          fetchedAt: new Date().toISOString(),
          delayed: false,
        },
      };
      return setCached(cacheKey, result, 45_000);
    }

    /* 2. US Equities, ETFs & Robinhood Stock Tokens: Alpaca v2 when configured, else public split-adjusted feed */
    const eqCat = CORE_EQUITY_CATALOG.find((e) => e.symbol === symbol);
    const assetType: "crypto" | "equity" | "etf" | "stock_token" = explicitStockToken
      ? "stock_token"
      : (eqCat?.assetType as "crypto" | "equity" | "etf" | "stock_token" | undefined) ?? "equity";

    if (!this.hasAlpacaCredentials()) {
      const publicBars = await fetchPublicEquityCandles({
        symbol,
        timeframe: params.timeframe,
        limit,
      });
      const result = {
        candles: publicBars,
        meta: {
          symbol,
          provider: "Split-Adjusted Public Market Feed",
          exchange: explicitStockToken ? "Robinhood Chain (4663)" : eqCat?.exchange ?? "US Equities",
          currency: "USD",
          timeframe: params.timeframe,
          adjustmentMode: "split" as const,
          assetType,
          fetchedAt: new Date().toISOString(),
          delayed: false,
        },
      };
      return setCached(cacheKey, result, 90_000);
    }

    const feed = this.env.ALPACA_DATA_FEED || "iex";
    const candles: NormalizedCandle[] = [];
    let pageToken: string | null = null;
    let pages = 0;

    while (candles.length < limit && pages < 5) {
      const qs = new URLSearchParams({
        symbols: symbol,
        timeframe: alpacaTf,
        start: startDate.toISOString(),
        end: endDate.toISOString(),
        limit: String(Math.min(1000, limit - candles.length)),
        adjustment: "split",
        feed,
        sort: "asc",
      });
      if (pageToken) qs.set("page_token", pageToken);

      const url = `https://data.alpaca.markets/v2/stocks/bars?${qs.toString()}`;
      const res = await fetch(url, {
        headers: this.getAlpacaHeaders(),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) {
        throw new Error(`Alpaca Equities historical request failed with HTTP ${res.status}.`);
      }
      const json = (await res.json()) as {
        bars?: Record<
          string,
          Array<{ t: string; o: number; h: number; l: number; c: number; v: number }>
        >;
        next_page_token?: string | null;
      };
      const rawBars = json.bars?.[symbol] ?? [];
      for (const b of rawBars) {
        const unixSeconds = Math.floor(Date.parse(b.t) / 1000);
        if (Number.isFinite(unixSeconds) && b.c > 0) {
          candles.push({
            timestamp: b.t,
            unixSeconds,
            open: b.o,
            high: b.h,
            low: b.l,
            close: b.c,
            volume: b.v ?? 0,
          });
        }
      }
      pageToken = json.next_page_token ?? null;
      pages++;
      if (!pageToken || rawBars.length === 0) break;
    }

    candles.sort((a, b) => a.unixSeconds - b.unixSeconds);

    const result = {
      candles: candles.slice(-limit),
      meta: {
        symbol,
        provider: `Alpaca Markets (${feed.toUpperCase()})`,
        exchange: eqCat?.exchange ?? "US Equities",
        currency: "USD",
        timeframe: params.timeframe,
        adjustmentMode: "split" as const,
        assetType,
        fetchedAt: new Date().toISOString(),
        delayed: feed === "iex",
      },
    };
    return setCached(cacheKey, result, 45_000);
  }

  async getLatestPrice(symbolInput: string): Promise<{
    symbol: string;
    price: number | null;
    updatedAt: string | null;
    provider: string;
  }> {
    const details = await this.getAssetDetails(symbolInput);
    return {
      symbol: details?.asset.symbol ?? symbolInput.toUpperCase(),
      price: details?.asset.latestPrice ?? null,
      updatedAt: details?.asset.updatedAt ?? null,
      provider: details?.asset.provider ?? "unavailable",
    };
  }

  async getMarketStatus(): Promise<MarketStatusInfo> {
    const rhjAssets = await fetchRhjAssetsCatalog();
    return {
      equitiesSession: getUsMarketSessionNow(),
      cryptoSession: "24_7",
      stockTokensFeed: rhjAssets.length > 0 ? "operational" : "degraded",
      alpacaEquitiesConfigured: this.hasAlpacaCredentials(),
      alpacaFeed: this.env.ALPACA_DATA_FEED || "iex",
      checkedAt: new Date().toISOString(),
    };
  }
}
