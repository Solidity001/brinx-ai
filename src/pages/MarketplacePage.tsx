import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  CheckCircle2,
  FlaskConical,
  Layers,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import {
  FEATURED_STOCK_TOKEN_SYMBOLS,
  MARKETPLACE_REGIMES,
  cloneTemplateForSymbol,
  type MarketplaceAssetClass,
  type MarketplaceRegime,
  type StrategyDefinition,
  type Timeframe,
} from "@girnt/strategy-schema";
import type { BacktestResult } from "@girnt/quant-engine";
import { PublicShell } from "@/components/layout/PublicShell";
import { EquityCurveChart } from "@/components/charts/EquityCurveChart";
import { TierErrorBanner } from "@/components/token/TierErrorBanner";
import { LightTokenCard } from "@/components/token/TokenContractBar";
import { Button, MetricTile, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch, trackProductEvent } from "@/lib/api";
import { formatSignedPct } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/store";
import { TOKEN_CA, getBuyOnPonsUrl } from "@/lib/token";

interface VerifiedMetricsSnapshot {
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

interface MarketplaceStrategyItem {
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
  verifiedMetrics: VerifiedMetricsSnapshot;
  stockTokenMeta: {
    contractAddress: string | null;
    chainId: number;
    currentMultiplier: string;
  } | null;
  latestPrice: number | null;
  change24hPct: number | null;
  publishedAt: string;
}

function SparklineSvg({ values }: { values: number[] }) {
  if (!values || values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(1e-6, max - min);
  const w = 180;
  const h = 44;
  const pts = values
    .map((v, idx) => {
      const x = (idx / (values.length - 1)) * w;
      const y = h - 4 - ((v - min) / range) * (h - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const positive = values[values.length - 1]! >= values[0]!;
  const stroke = positive ? "#16A34A" : "#DC2626";

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full h-11 overflow-visible"
      aria-label="Equity curve preview"
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={pts}
      />
    </svg>
  );
}

const REGIME_LABELS: Record<MarketplaceRegime, string> = {
  stock_token_alpha: "Robinhood Stock Tokens",
  momentum: "Momentum & Trend",
  volatility_breakout: "Volatility Breakout",
  mean_reversion: "Mean Reversion",
  macro_rotation: "ETF & Macro Regime",
};

const QUICK_SYMBOLS = [
  "ALL",
  ...FEATURED_STOCK_TOKEN_SYMBOLS.slice(0, 6),
  "BTC/USD",
  "ETH/USD",
  "SOL/USD",
  "SPY",
  "QQQ",
];

export function MarketplacePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeStrategy, sessionToken, setActiveStrategy } = useWorkspaceStore();

  const [regime, setRegime] = useState<string>("all");
  const [assetClass, setAssetClass] = useState<string>("all");
  const [symbolFilter, setSymbolFilter] = useState<string>("ALL");
  const [search, setSearch] = useState<string>("");
  const [sortBy, setSortBy] = useState<"featured" | "oos" | "sharpe" | "return">("featured");

  /* Instant Backtest Drawer State */
  const [selectedItem, setSelectedItem] = useState<MarketplaceStrategyItem | null>(null);
  const [btSymbol, setBtSymbol] = useState<string>("NVDA");
  const [btTimeframe, setBtTimeframe] = useState<Timeframe>("1d");
  const [btLimit, setBtLimit] = useState<number>(250);
  const [btLoading, setBtLoading] = useState(false);
  const [btError, setBtError] = useState<string | null>(null);
  const [btResponse, setBtResponse] = useState<{
    strategy: StrategyDefinition;
    definitionHash: string;
    symbol: string;
    provider: string;
    backtest: BacktestResult;
    latestPrice: number | null;
    stockTokenMeta: MarketplaceStrategyItem["stockTokenMeta"];
  } | null>(null);

  /* Publish Modal State */
  const [publishOpen, setPublishOpen] = useState(false);
  const [pubRegime, setPubRegime] = useState<MarketplaceRegime>("stock_token_alpha");
  const [pubAssetClass, setPubAssetClass] = useState<MarketplaceAssetClass>("stock_token");
  const [pubSymbolsCsv, setPubSymbolsCsv] = useState("NVDA, HOOD, TSLA, AMD");
  const [pubBusy, setPubBusy] = useState(false);
  const [pubError, setPubError] = useState<string | null>(null);
  const [pubSuccess, setPubSuccess] = useState<string | null>(null);

  const marketplaceQuery = useQuery({
    queryKey: ["marketplace-strategies"],
    queryFn: () =>
      apiFetch<{
        regimes: typeof MARKETPLACE_REGIMES;
        strategies: MarketplaceStrategyItem[];
      }>("/api/v1/marketplace/strategies"),
    staleTime: 60_000,
  });

  const filteredStrategies = useMemo(() => {
    const raw = marketplaceQuery.data?.strategies ?? [];
    const q = search.trim().toLowerCase();

    const list = raw.filter((item) => {
      if (regime !== "all" && item.regime !== regime) return false;
      if (assetClass !== "all" && item.assetClass !== assetClass) return false;
      if (symbolFilter !== "ALL") {
        const matchPrimary = item.primarySymbol.toUpperCase() === symbolFilter;
        const matchCompat = item.compatibleSymbols.some(
          (s) => s.toUpperCase() === symbolFilter
        );
        if (!matchPrimary && !matchCompat) return false;
      }
      if (q) {
        const hay = [
          item.name,
          item.description,
          item.primarySymbol,
          ...item.tags,
          ...item.compatibleSymbols,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "oos") {
        return (
          (b.verifiedMetrics.outOfSampleReturnPct ?? -999) -
          (a.verifiedMetrics.outOfSampleReturnPct ?? -999)
        );
      }
      if (sortBy === "sharpe") {
        return (
          (b.verifiedMetrics.sharpeRatio ?? -999) -
          (a.verifiedMetrics.sharpeRatio ?? -999)
        );
      }
      if (sortBy === "return") {
        return b.verifiedMetrics.totalReturnPct - a.verifiedMetrics.totalReturnPct;
      }
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      return b.verifiedMetrics.totalReturnPct - a.verifiedMetrics.totalReturnPct;
    });
  }, [marketplaceQuery.data?.strategies, regime, assetClass, symbolFilter, search, sortBy]);

  async function triggerInstantBacktest(
    item: MarketplaceStrategyItem,
    sym: string,
    tf: Timeframe,
    bars: number
  ) {
    setSelectedItem(item);
    setBtSymbol(sym);
    setBtTimeframe(tf);
    setBtLimit(bars);
    setBtLoading(true);
    setBtError(null);
    try {
      const res = await apiFetch<{
        strategy: StrategyDefinition;
        definitionHash: string;
        symbol: string;
        provider: string;
        backtest: BacktestResult;
        latestPrice: number | null;
        stockTokenMeta: MarketplaceStrategyItem["stockTokenMeta"];
      }>(`/api/v1/marketplace/strategies/${encodeURIComponent(item.slug)}/backtest`, {
        method: "POST",
        body: JSON.stringify({
          symbol: sym,
          timeframe: tf,
          limit: bars,
        }),
      });
      setBtResponse(res);
      trackProductEvent("marketplace_instant_backtest_ui", {
        slug: item.slug,
        symbol: sym,
      });
    } catch (err) {
      setBtError(err instanceof Error ? err.message : "Instant backtest failed.");
    } finally {
      setBtLoading(false);
    }
  }

  function handleOpenInLab(item: MarketplaceStrategyItem, customSymbol?: string) {
    const targetSym = customSymbol || item.primarySymbol;
    const adapted = cloneTemplateForSymbol(item.definition, targetSym);
    setActiveStrategy(adapted, null);
    trackProductEvent("marketplace_fork_to_lab", {
      slug: item.slug,
      symbol: targetSym,
    });
    navigate(`/app/lab?template=${encodeURIComponent(item.slug)}&autorun=1`);
  }

  async function handlePublishActiveStrategy() {
    setPubBusy(true);
    setPubError(null);
    setPubSuccess(null);
    try {
      const compatibleSymbols = pubSymbolsCsv
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const res = await apiFetch<{ listing: { slug: string; name?: string } }>(
        "/api/v1/marketplace/publish",
        {
          method: "POST",
          body: JSON.stringify({
            definition: activeStrategy,
            regime: pubRegime,
            assetClass: pubAssetClass,
            compatibleSymbols,
          }),
        }
      );
      setPubSuccess(
        `Published strategy (${res.listing.slug}) with verified causal backtest metrics.`
      );
      await queryClient.invalidateQueries({ queryKey: ["marketplace-strategies"] });
    } catch (err) {
      setPubError(
        err instanceof Error
          ? err.message
          : "Sign in with a wallet holding 250,000+ $BRNX to publish."
      );
    } finally {
      setPubBusy(false);
    }
  }

  return (
    <PublicShell>
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8 py-10 space-y-8">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 text-[11px] font-mono text-[#2449F5] bg-[#2449F5]/[0.07] border border-[#2449F5]/20 px-2.5 py-1 rounded-[3px]">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Verified Strategy Marketplace · Causal Next-Open Engine</span>
            </div>
            <h1 className="mt-4 text-[clamp(34px,4.2vw,56px)] font-light leading-[1.03] tracking-[-0.04em] text-[#10172B]">
              Quantitative Strategy Marketplace
            </h1>
            <p className="mt-3 text-sm sm:text-[15px] text-[#657187] leading-relaxed">
              Explore schema-validated trading templates organized by market regime, filter across 200+ Robinhood Stock Tokens, US ETFs, and 24/7 Crypto pairs, run instant causal backtests on live market bars, or fork any template directly into Strategy Lab.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              variant="secondary"
              onClick={() => {
                setPublishOpen(true);
                setPubError(null);
                setPubSuccess(null);
              }}
            >
              <Upload className="w-3.5 h-3.5 mr-1.5" />
              Publish Strategy (250K+ $BRNX)
            </Button>
            <Button onClick={() => navigate("/app/lab")}>
              <FlaskConical className="w-3.5 h-3.5 mr-1.5" />
              Open Strategy Lab
            </Button>
          </div>
        </div>

        {/* Telemetry & Token Bar */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <MetricTile
            label="Verified Templates"
            value={String(marketplaceQuery.data?.strategies.length ?? 10)}
            subValue="SHA-256 schema locked"
          />
          <MetricTile
            label="Stock Token Coverage"
            value="200+ Assets"
            subValue="Robinhood Chain (4663)"
          />
          <MetricTile
            label="Execution Model"
            value="Bar t+1 Open"
            subValue="Zero look-ahead · Stop-loss first"
          />
          <MetricTile
            label="Creator Publishing"
            value="250K+ $BRNX"
            subValue="Researcher tier & above"
          />
        </div>

        {/* Regime Tabs & Filters */}
        <Panel
          title="Filter by Market Regime & Asset"
          subtitle="Switch regimes or click any Robinhood Stock Token ticker to filter compatible strategies"
        >
          <div className="space-y-4">
            {/* Regime Selector */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setRegime("all")}
                className={`h-8 px-3 text-xs font-mono rounded-[3px] border transition-colors ${
                  regime === "all"
                    ? "bg-[#10172B] text-white border-[#10172B]"
                    : "bg-white text-[#657187] border-[#E4E9F2] hover:text-[#10172B]"
                }`}
              >
                All Regimes
              </button>
              {MARKETPLACE_REGIMES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRegime(r.id)}
                  className={`h-8 px-3 text-xs font-mono rounded-[3px] border transition-colors ${
                    regime === r.id
                      ? "bg-[#2449F5] text-white border-[#2449F5]"
                      : "bg-white text-[#657187] border-[#E4E9F2] hover:text-[#10172B]"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            {/* Asset Class + Search + Sort */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "all", label: "All Classes" },
                  { id: "stock_token", label: "Robinhood Stock Tokens" },
                  { id: "crypto", label: "Crypto 24/7" },
                  { id: "etf", label: "Index ETFs" },
                ].map((cls) => (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => setAssetClass(cls.id)}
                    className={`h-7 px-2.5 text-[11px] font-mono rounded-[3px] border ${
                      assetClass === cls.id
                        ? "bg-[#2449F5]/10 text-[#2449F5] border-[#2449F5]/40 font-semibold"
                        : "bg-[#F5F7FC] text-[#657187] border-[#E4E9F2] hover:text-[#10172B]"
                    }`}
                  >
                    {cls.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#8A94A8] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search NVDA, Bollinger, RSI..."
                    className="h-8 pl-8 pr-3 text-xs bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] text-[#10172B] w-52 focus:outline-none focus:border-[#2449F5]"
                  />
                </div>
                <select
                  aria-label="Sort Marketplace Strategies"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="h-8 px-2.5 text-xs font-mono bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] text-[#10172B]"
                >
                  <option value="featured">Sort: Featured</option>
                  <option value="oos">Sort: OOS Test Return</option>
                  <option value="sharpe">Sort: Sharpe Ratio</option>
                  <option value="return">Sort: Total Return</option>
                </select>
              </div>
            </div>

            {/* Quick Ticker Pills */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#E4E9F2]">
              <span className="text-[11px] font-mono text-[#8A94A8] mr-1">
                Instrument Filter:
              </span>
              {QUICK_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setSymbolFilter(sym)}
                  className={`h-6 px-2 text-[11px] font-mono rounded-[3px] border transition-colors ${
                    symbolFilter === sym
                      ? "bg-[#10172B] text-white border-[#10172B]"
                      : "bg-white text-[#657187] border-[#E4E9F2] hover:border-[#2449F5]"
                  }`}
                >
                  {sym}
                </button>
              ))}
            </div>
          </div>
        </Panel>

        {/* Strategy Grid */}
        {marketplaceQuery.isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-72 rounded-[3px] border border-[#E4E9F2] bg-white p-5 animate-pulse"
              />
            ))}
          </div>
        ) : filteredStrategies.length === 0 ? (
          <Panel title="No Matching Strategies">
            <div className="py-6 text-center space-y-3">
              <p className="text-sm text-[#657187]">
                No verified templates matched your active regime and instrument filters.
              </p>
              <Button
                variant="secondary"
                onClick={() => {
                  setRegime("all");
                  setAssetClass("all");
                  setSymbolFilter("ALL");
                  setSearch("");
                }}
              >
                Reset Marketplace Filters
              </Button>
            </div>
          </Panel>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredStrategies.map((item) => {
              const m = item.verifiedMetrics;
              return (
                <article
                  key={item.slug}
                  className="bg-white border border-[#E4E9F2] hover:border-[#2449F5]/60 transition-colors rounded-[3px] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    {/* Badges */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge
                          label={REGIME_LABELS[item.regime]}
                          tone={item.assetClass === "stock_token" ? "cobalt" : "neutral"}
                        />
                        {item.assetClass === "stock_token" && (
                          <span className="px-2 py-0.5 text-[10px] font-mono bg-[#10172B] text-[#F4F8FF] rounded-[2px]">
                            STOCK TOKEN · 4663
                          </span>
                        )}
                        <span className="px-2 py-0.5 text-[10px] font-mono bg-[#F5F7FC] border border-[#E4E9F2] text-[#657187] rounded-[2px]">
                          {item.timeframe.toUpperCase()}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-[#657187] inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#2449F5]" />
                        {item.authorTier}
                      </span>
                    </div>

                    {/* Title & Sparkline */}
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h2 className="text-lg font-medium tracking-[-0.02em] text-[#10172B]">
                          {item.name}
                        </h2>
                        <div className="text-[11px] font-mono text-[#8A94A8] mt-0.5">
                          Primary: <span className="text-[#10172B] font-semibold">{item.primarySymbol}</span>
                          {item.latestPrice !== null && (
                            <span> · Live ${item.latestPrice.toLocaleString()}</span>
                          )}
                          <span> · SHA-256 {item.definitionHash.slice(0, 10)}</span>
                        </div>
                      </div>
                      <div className="w-32 shrink-0">
                        <SparklineSvg values={m.sparkline} />
                      </div>
                    </div>

                    <p className="text-xs text-[#657187] leading-relaxed">
                      {item.description}
                    </p>

                    {/* Causal Rule Pills */}
                    <div className="p-2.5 bg-[#F8FAFE] border border-[#E7EBF3] rounded-[3px] space-y-1 text-[11px] font-mono">
                      <div className="text-[#10172B] truncate">
                        <span className="text-[#16A34A] font-semibold mr-1.5">ENTRY:</span>
                        {item.entrySummary.join(` ${item.definition.entryConditions.logicalOperator} `)}
                      </div>
                      <div className="text-[#657187] truncate">
                        <span className="text-[#DC2626] font-semibold mr-1.5">EXIT:</span>
                        {item.exitSummary.join(` ${item.definition.exitConditions.logicalOperator} `)}
                      </div>
                    </div>

                    {/* 4 Key Benchmark Metrics */}
                    <div className="grid grid-cols-4 gap-2 pt-1">
                      <div className="p-2.5 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px]">
                        <div className="text-[10px] font-mono text-[#8A94A8]">250-Bar Return</div>
                        <div
                          className={`text-sm font-mono font-semibold mt-0.5 ${
                            m.totalReturnPct >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"
                          }`}
                        >
                          {formatSignedPct(m.totalReturnPct)}
                        </div>
                      </div>
                      <div className="p-2.5 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px]">
                        <div className="text-[10px] font-mono text-[#8A94A8]">OOS Test (20%)</div>
                        <div
                          className={`text-sm font-mono font-semibold mt-0.5 ${
                            (m.outOfSampleReturnPct ?? 0) >= 0
                              ? "text-[#16A34A]"
                              : "text-[#DC2626]"
                          }`}
                        >
                          {m.outOfSampleReturnPct !== null
                            ? formatSignedPct(m.outOfSampleReturnPct)
                            : "N/A"}
                        </div>
                      </div>
                      <div className="p-2.5 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px]">
                        <div className="text-[10px] font-mono text-[#8A94A8]">Sharpe Ratio</div>
                        <div className="text-sm font-mono font-semibold text-[#10172B] mt-0.5">
                          {m.sharpeRatio !== null ? m.sharpeRatio.toFixed(2) : "N/A"}
                        </div>
                      </div>
                      <div className="p-2.5 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px]">
                        <div className="text-[10px] font-mono text-[#8A94A8]">Max Drawdown</div>
                        <div className="text-sm font-mono font-semibold text-[#DC2626] mt-0.5">
                          -{Math.abs(m.maxDrawdownPct).toFixed(2)}%
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Compatible Tickers + Actions */}
                  <div className="pt-3 border-t border-[#E7EBF3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] font-mono text-[#8A94A8] mr-1">
                        Quick Test:
                      </span>
                      {item.compatibleSymbols.slice(0, 4).map((sym) => (
                        <button
                          key={sym}
                          type="button"
                          onClick={() =>
                            triggerInstantBacktest(item, sym, item.timeframe, 250)
                          }
                          className="px-2 py-0.5 text-[11px] font-mono bg-[#F5F7FC] hover:bg-[#2449F5] hover:text-white border border-[#E4E9F2] rounded-[2px] transition-colors"
                        >
                          {sym}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="secondary"
                        onClick={() =>
                          triggerInstantBacktest(
                            item,
                            symbolFilter !== "ALL" &&
                              item.compatibleSymbols.includes(symbolFilter)
                              ? symbolFilter
                              : item.primarySymbol,
                            item.timeframe,
                            250
                          )
                        }
                      >
                        <Play className="w-3.5 h-3.5 mr-1.5" />
                        Instant Backtest
                      </Button>
                      <Button onClick={() => handleOpenInLab(item)}>
                        <span>Fork in Lab</span>
                        <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Onchain $GRNT Token Bar */}
        <LightTokenCard />
      </div>

      {/* Instant Backtest Modal */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-[#061525]/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Instant Marketplace Backtest"
        >
          <div className="bg-white border border-[#E4E9F2] rounded-[4px] max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-[#E7EBF3] pb-4">
              <div>
                <div className="text-[11px] font-mono text-[#2449F5]">
                  LIVE CAUSAL BACKTEST · NEXT-OPEN EXECUTION
                </div>
                <h2 className="text-xl font-medium text-[#10172B] mt-1">
                  {selectedItem.name} · {btSymbol}
                </h2>
                <p className="text-xs text-[#657187] mt-1">
                  Switch any Robinhood Stock Token, ETF, or Crypto pair below to re-run deterministic historical verification immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedItem(null);
                  setBtResponse(null);
                  setBtError(null);
                }}
                aria-label="Close modal"
                className="p-1.5 rounded-[3px] border border-[#E4E9F2] text-[#657187] hover:text-[#10172B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Interactive Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFE] border border-[#E4E9F2] p-3 rounded-[3px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-mono text-[#657187] mr-1">Asset:</span>
                {Array.from(
                  new Set([
                    ...selectedItem.compatibleSymbols,
                    "NVDA",
                    "HOOD",
                    "TSLA",
                    "BTC/USD",
                    "SPY",
                  ])
                )
                  .slice(0, 7)
                  .map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      disabled={btLoading}
                      onClick={() =>
                        triggerInstantBacktest(selectedItem, sym, btTimeframe, btLimit)
                      }
                      className={`h-7 px-2.5 text-xs font-mono rounded-[3px] border ${
                        btSymbol === sym
                          ? "bg-[#2449F5] text-white border-[#2449F5]"
                          : "bg-white text-[#10172B] border-[#E4E9F2] hover:border-[#2449F5]"
                      }`}
                    >
                      {sym}
                    </button>
                  ))}
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Backtest Timeframe"
                  value={btTimeframe}
                  disabled={btLoading}
                  onChange={(e) => {
                    const nextTf = e.target.value as Timeframe;
                    triggerInstantBacktest(selectedItem, btSymbol, nextTf, btLimit);
                  }}
                  className="h-7 px-2 text-xs font-mono bg-white border border-[#E4E9F2] rounded-[3px]"
                >
                  <option value="1d">1D Bars</option>
                  <option value="4h">4H Bars</option>
                  <option value="1h">1H Bars</option>
                </select>
                <Button
                  onClick={() => handleOpenInLab(selectedItem, btSymbol)}
                >
                  <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                  Customize & Optimize in Lab
                </Button>
              </div>
            </div>

            {btError && <TierErrorBanner message={btError} />}

            {btLoading ? (
              <div className="py-14 text-center text-xs font-mono text-[#657187]">
                Executing causal bar-by-bar simulation on {btSymbol} ({btTimeframe})...
              </div>
            ) : (
              btResponse && (
                <div className="space-y-5">
                  {/* Top Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <MetricTile
                      label="Total Return"
                      value={formatSignedPct(btResponse.backtest.metrics.totalReturnPct)}
                      subValue={`Final $${btResponse.backtest.metrics.finalEquity.toLocaleString()}`}
                    />
                    <MetricTile
                      label="Sharpe Ratio"
                      value={
                        btResponse.backtest.metrics.sharpeRatio !== null
                          ? btResponse.backtest.metrics.sharpeRatio.toFixed(2)
                          : "N/A"
                      }
                      subValue={`Feed: ${btResponse.provider}`}
                    />
                    <MetricTile
                      label="Max Drawdown"
                      value={`-${Math.abs(btResponse.backtest.metrics.maxDrawdownPct).toFixed(2)}%`}
                      subValue="Stop-loss first intrabar"
                    />
                    <MetricTile
                      label="Win Rate"
                      value={
                        btResponse.backtest.metrics.winRatePct !== null
                          ? `${btResponse.backtest.metrics.winRatePct.toFixed(1)}%`
                          : "N/A"
                      }
                      subValue={`${btResponse.backtest.metrics.tradeCount} closed trades`}
                    />
                    <MetricTile
                      label="Profit Factor"
                      value={
                        btResponse.backtest.metrics.profitFactor !== null
                          ? btResponse.backtest.metrics.profitFactor.toFixed(2)
                          : "N/A"
                      }
                      subValue={`Hash ${btResponse.definitionHash.slice(0, 8)}`}
                    />
                  </div>

                  {/* Robinhood Stock Token Metadata Callout */}
                  {btResponse.stockTokenMeta?.contractAddress && (
                    <div className="p-3 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <div>
                        <span className="text-[#2449F5] font-semibold">
                          Robinhood Stock Token ({btResponse.symbol})
                        </span>
                        <span className="text-[#657187] ml-2">
                          Chain 4663 · Contract {btResponse.stockTokenMeta.contractAddress}
                        </span>
                      </div>
                      <span className="text-[#10172B]">
                        Split Multiplier: {Number(btResponse.stockTokenMeta.currentMultiplier).toFixed(4)}x
                      </span>
                    </div>
                  )}

                  {/* Equity Curve */}
                  <div className="border border-[#E4E9F2] rounded-[3px] p-3 bg-white">
                    <div className="text-xs font-mono text-[#657187] mb-2">
                      Equity Curve vs Benchmark ($10,000 Initial Capital)
                    </div>
                    <EquityCurveChart points={btResponse.backtest.equityCurve} mode="equity" />
                  </div>

                  {/* Out-of-Sample Split Breakdown */}
                  <div className="border border-[#E4E9F2] rounded-[3px] overflow-hidden">
                    <table className="w-full text-left text-xs font-mono">
                      <thead className="bg-[#F5F7FC] text-[#657187] border-b border-[#E4E9F2]">
                        <tr>
                          <th className="py-2 px-3">Dataset Split</th>
                          <th className="py-2 px-3">Bars</th>
                          <th className="py-2 px-3">Return</th>
                          <th className="py-2 px-3">Sharpe</th>
                          <th className="py-2 px-3">Max DD</th>
                          <th className="py-2 px-3">Trades</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E7EBF3]">
                        {btResponse.backtest.splits.map((sp) => (
                          <tr key={sp.split}>
                            <td className="py-2 px-3 font-semibold uppercase text-[#10172B]">
                              {sp.split === "test" ? "Held-Out OOS Test (20%)" : sp.split}
                            </td>
                            <td className="py-2 px-3 text-[#657187]">{sp.barCount}</td>
                            <td
                              className={`py-2 px-3 font-semibold ${
                                sp.metrics.totalReturnPct >= 0
                                  ? "text-[#16A34A]"
                                  : "text-[#DC2626]"
                              }`}
                            >
                              {formatSignedPct(sp.metrics.totalReturnPct)}
                            </td>
                            <td className="py-2 px-3">
                              {sp.metrics.sharpeRatio !== null
                                ? sp.metrics.sharpeRatio.toFixed(2)
                                : "N/A"}
                            </td>
                            <td className="py-2 px-3 text-[#DC2626]">
                              -{Math.abs(sp.metrics.maxDrawdownPct).toFixed(2)}%
                            </td>
                            <td className="py-2 px-3">{sp.metrics.tradeCount}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* Publish Community Strategy Modal */}
      {publishOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#061525]/65 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Publish Strategy to Marketplace"
        >
          <div className="bg-white border border-[#E4E9F2] rounded-[4px] max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-[11px] font-mono text-[#2449F5]">
                  CREATOR PUBLISHING · 250,000+ $GRNT
                </div>
                <h2 className="text-lg font-medium text-[#10172B] mt-1">
                  Publish Active Strategy Lab Definition
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPublishOpen(false)}
                className="p-1.5 rounded-[3px] border border-[#E4E9F2] text-[#657187]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#657187] leading-relaxed">
              BRINX automatically verifies your active Strategy Lab schema ({activeStrategy.name}) on 250 live historical bars, computes its SHA-256 hash and Held-Out OOS return, and stamps your verified $BRNX holder tier badge.
            </p>

            {!sessionToken && (
              <div className="p-3 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] text-xs text-[#10172B]">
                Connect and sign in with your Robinhood Chain wallet in the workspace header first, or acquire $BRNX ({TOKEN_CA.slice(0, 10)}...) on{" "}
                <a
                  href={getBuyOnPonsUrl(TOKEN_CA)}
                  target="_blank"
                  rel="noopener"
                  className="text-[#2449F5] underline font-medium"
                >
                  Pons Launchpad
                </a>
                .
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-mono text-[#657187] mb-1">Market Regime</label>
                <select
                  value={pubRegime}
                  onChange={(e) => setPubRegime(e.target.value as MarketplaceRegime)}
                  className="w-full h-9 px-3 border border-[#E4E9F2] rounded-[3px] bg-[#F8FAFE] font-mono"
                >
                  {MARKETPLACE_REGIMES.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[#657187] mb-1">Primary Asset Class</label>
                <select
                  value={pubAssetClass}
                  onChange={(e) => setPubAssetClass(e.target.value as MarketplaceAssetClass)}
                  className="w-full h-9 px-3 border border-[#E4E9F2] rounded-[3px] bg-[#F8FAFE] font-mono"
                >
                  <option value="stock_token">Robinhood Stock Tokens</option>
                  <option value="crypto">Crypto 24/7</option>
                  <option value="etf">Index ETFs</option>
                </select>
              </div>
              <div>
                <label className="block font-mono text-[#657187] mb-1">
                  Compatible Symbols (comma-separated)
                </label>
                <input
                  type="text"
                  value={pubSymbolsCsv}
                  onChange={(e) => setPubSymbolsCsv(e.target.value)}
                  className="w-full h-9 px-3 border border-[#E4E9F2] rounded-[3px] bg-[#F8FAFE] font-mono"
                />
              </div>
            </div>

            {pubError && <TierErrorBanner message={pubError} />}
            {pubSuccess && (
              <div className="p-3 bg-[#16A34A]/10 border border-[#16A34A]/30 rounded-[3px] text-xs text-[#16A34A] font-medium">
                {pubSuccess}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setPublishOpen(false)}>
                Cancel
              </Button>
              <Button disabled={pubBusy} onClick={handlePublishActiveStrategy}>
                <Layers className="w-3.5 h-3.5 mr-1.5" />
                {pubBusy ? "Verifying & Publishing..." : "Verify & Publish"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </PublicShell>
  );
}
