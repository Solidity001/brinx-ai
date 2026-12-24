import React, { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, FlaskConical, Sparkles, Star } from "lucide-react";
import { createStarterStrategy, type Timeframe } from "@girnt/strategy-schema";
import type { CandleDatasetMeta, NormalizedCandle } from "@girnt/quant-engine";
import { PublicShell } from "@/components/layout/PublicShell";
import { FinancialChart } from "@/components/charts/FinancialChart";
import { Button, MetricTile, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatCurrency, formatNumber, formatUtcShort } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/store";
import type { MarketAssetItem } from "./MarketsPage";

export function MarketDetailPage() {
  const { assetId = "BTC%2FUSD" } = useParams<{ assetId: string }>();
  const decodedId = decodeURIComponent(assetId);
  const navigate = useNavigate();

  const [timeframe, setTimeframe] = useState<Timeframe>("1d");
  const [chartMode, setChartMode] = useState<"candles" | "line" | "area">("candles");
  const [aiAnalysis, setAiAnalysis] = useState<{
    headline: string;
    summary: string;
    keyObservations: string[];
    riskConsiderations: string[];
  } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const { sessionToken, setActiveStrategy } = useWorkspaceStore();

  const detailQuery = useQuery({
    queryKey: ["market-detail", decodedId],
    queryFn: () =>
      apiFetch<{
        asset: MarketAssetItem;
        corporateActions: Array<{
          id: string;
          tokenSymbol: string;
          summary: string;
          processDate: string | null;
          status: string;
        }>;
      }>(`/api/v1/markets/${encodeURIComponent(decodedId)}`),
    refetchInterval: 20_000,
  });

  const candlesQuery = useQuery({
    queryKey: ["market-candles", decodedId, timeframe],
    queryFn: () =>
      apiFetch<{ candles: NormalizedCandle[]; meta: CandleDatasetMeta }>(
        `/api/v1/markets/${encodeURIComponent(decodedId)}/candles?timeframe=${timeframe}&limit=240`
      ),
    retry: false,
  });

  const asset = detailQuery.data?.asset;

  async function handleRunAiResearch() {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiFetch<{
        analysis: {
          headline: string;
          summary: string;
          keyObservations: string[];
          riskConsiderations: string[];
        };
      }>(`/api/v1/markets/${encodeURIComponent(decodedId)}/analyze`, {
        method: "POST",
      });
      setAiAnalysis(res.analysis);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI analysis request failed.");
    } finally {
      setAiLoading(false);
    }
  }

  function handleOpenInLab() {
    const sym = asset?.symbol ?? decodedId;
    setActiveStrategy(createStarterStrategy(sym), null);
    navigate("/app/lab");
  }

  async function handleAddWatchlist() {
    if (!asset || !sessionToken) return;
    await apiFetch("/api/v1/watchlists", {
      method: "POST",
      body: JSON.stringify({ symbol: asset.symbol }),
    });
  }

  const candleErr = candlesQuery.error as ApiClientError | null;

  return (
    <PublicShell>
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            to="/markets"
            className="inline-flex items-center gap-1.5 text-xs font-mono text-[#657187] hover:text-[#10172B]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Markets</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {sessionToken && (
              <Button variant="secondary" size="sm" onClick={handleAddWatchlist}>
                <Star className="w-3.5 h-3.5" />
                <span>Add to Watchlist</span>
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={handleOpenInLab}>
              <FlaskConical className="w-3.5 h-3.5" />
              <span>Open in Strategy Lab</span>
            </Button>
          </div>
        </div>

        {detailQuery.isLoading ? (
          <div className="py-16 text-center text-xs font-mono text-[#657187]">
            Loading asset telemetry...
          </div>
        ) : !asset ? (
          <Panel title="Asset Not Found">
            <p className="text-sm text-[#657187]">
              Requested instrument `{decodedId}` could not be resolved from configured market providers.
            </p>
          </Panel>
        ) : (
          <>
            <div className="bg-white border border-[#E4E9F2] rounded-[4px] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="text-[34px] font-light tracking-[-0.04em] text-[#10172B] font-mono">
                    {asset.symbol}
                  </h1>
                  <StatusBadge
                    label={asset.assetType.replace("_", " ").toUpperCase()}
                    tone="cobalt"
                  />
                  <StatusBadge
                    label={asset.marketStatus.toUpperCase()}
                    tone={asset.marketStatus === "halted" ? "negative" : "positive"}
                  />
                </div>
                <div className="text-sm text-[#657187] mt-1">
                  {asset.name} · {asset.exchange} · Provider: {asset.provider}
                </div>
              </div>

              <div className="text-left md:text-right">
                <div className="text-3xl font-mono font-semibold text-[#10172B]">
                  {formatCurrency(asset.latestPrice)}
                </div>
                <div className="text-xs font-mono text-[#657187] mt-1">
                  Updated: {formatUtcShort(asset.updatedAt)}
                  {asset.delayed ? " (Reference / Delayed)" : " (Real-Time)"}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <MetricTile label="Bid Price" value={formatCurrency(asset.bidPrice)} />
              <MetricTile label="Ask Price" value={formatCurrency(asset.askPrice)} />
              <MetricTile
                label="Session Range"
                value={
                  asset.low24h && asset.high24h
                    ? `${formatCurrency(asset.low24h)} to ${formatCurrency(asset.high24h)}`
                    : "n/a"
                }
              />
              <MetricTile
                label="24h / Daily Volume"
                value={asset.volume24h !== null ? formatNumber(asset.volume24h, 0) : "n/a"}
              />
            </div>

            {/* Robinhood Stock Token explicit price decomposition (Section 14) */}
            {asset.stockTokenMeta && (
              <Panel
                title="Robinhood Stock Token Telemetry (Chain ID 4663)"
                subtitle="Explicit separation between underlying US equity quote, multiplier-adjusted token reference price, and onchain DEX pool price."
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <MetricTile
                    label="Underlying Equity Price"
                    value={formatCurrency(asset.stockTokenMeta.underlyingEquityPrice)}
                    subValue="Raw US equity midpoint"
                  />
                  <MetricTile
                    label="Token Reference Price"
                    value={formatCurrency(asset.stockTokenMeta.tokenReferencePrice)}
                    subValue={`Multiplier: ${Number(
                      asset.stockTokenMeta.currentMultiplier
                    ).toFixed(4)}x`}
                    tone="cobalt"
                  />
                  <MetricTile
                    label="Onchain DEX Trading Price"
                    value={
                      asset.stockTokenMeta.onchainTradingPrice !== null
                        ? formatCurrency(asset.stockTokenMeta.onchainTradingPrice)
                        : "No indexed DEX quote"
                    }
                    subValue="Robinhood Chain pool spot"
                  />
                  <MetricTile
                    label="Token Contract"
                    value={
                      asset.stockTokenMeta.contractAddress
                        ? `${asset.stockTokenMeta.contractAddress.slice(
                            0,
                            8
                          )}...${asset.stockTokenMeta.contractAddress.slice(-6)}`
                        : "Unlisted"
                    }
                    subValue={`24/5 Tradability: ${
                      asset.stockTokenMeta.allDayTradability ?? "standard"
                    }`}
                  />
                </div>
                <p className="mt-3 text-xs font-mono text-[#657187]">
                  Disclosure: Historical candle charts reflect underlying US equity market history and do not represent historical onchain Stock Token trading activity.
                </p>
              </Panel>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8">
                <Panel
                  title={`${asset.symbol} Historical Chart`}
                  rightSlot={
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(["15m", "1h", "4h", "1d"] as Timeframe[]).map((tf) => (
                        <button
                          key={tf}
                          type="button"
                          onClick={() => setTimeframe(tf)}
                          className={`px-2 py-1 text-xs font-mono rounded-[2px] border cursor-pointer ${
                            timeframe === tf
                              ? "bg-[#2449F5] text-white border-[#2449F5]"
                              : "bg-white text-[#657187] border-[#E4E9F2]"
                          }`}
                        >
                          {tf}
                        </button>
                      ))}
                      <span className="mx-1 text-[#D8DEEB]">|</span>
                      {(["candles", "area", "line"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setChartMode(m)}
                          className={`px-2 py-1 text-xs font-mono rounded-[2px] border cursor-pointer ${
                            chartMode === m
                              ? "bg-[#10172B] text-white border-[#10172B]"
                              : "bg-white text-[#657187] border-[#E4E9F2]"
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  }
                >
                  {candlesQuery.isLoading ? (
                    <div className="h-[380px] flex items-center justify-center text-xs font-mono text-[#657187]">
                      Fetching chronological OHLCV bars...
                    </div>
                  ) : candleErr ? (
                    <div className="p-6 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] space-y-2">
                      <div className="text-xs font-mono font-semibold text-[#10172B]">
                        {candleErr.code}
                      </div>
                      <p className="text-xs text-[#657187] leading-relaxed">
                        {candleErr.message}
                      </p>
                      <div className="pt-2">
                        <Link
                          to="/markets/BTC%2FUSD"
                          className="text-xs font-mono text-[#2449F5] hover:underline"
                        >
                          View live historical BTC/USD candles
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <FinancialChart
                      candles={candlesQuery.data?.candles ?? []}
                      chartMode={chartMode}
                      height={390}
                    />
                  )}
                </Panel>
              </div>

              <div className="lg:col-span-4 space-y-6">
                <Panel
                  title="BRINX Intelligence Asset Brief"
                  subtitle="Grounded analysis over verified quote & bar telemetry"
                >
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleRunAiResearch}
                    disabled={aiLoading}
                    className="w-full"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{aiLoading ? "Analyzing..." : "Generate Research Brief"}</span>
                  </Button>

                  {aiError && (
                    <div className="mt-3 p-3 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] text-xs text-[#657187]">
                      {aiError}
                    </div>
                  )}

                  {aiAnalysis && (
                    <div className="mt-4 space-y-3 text-xs">
                      <div className="font-semibold text-[#10172B]">{aiAnalysis.headline}</div>
                      <p className="text-[#657187] leading-relaxed">{aiAnalysis.summary}</p>
                      <div>
                        <div className="font-mono text-[10px] text-[#2449F5] uppercase">
                          Observations
                        </div>
                        <ul className="mt-1 space-y-1 text-[#10172B]">
                          {aiAnalysis.keyObservations.map((o) => (
                            <li key={o}>· {o}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </Panel>

                {(detailQuery.data?.corporateActions?.length ?? 0) > 0 && (
                  <Panel title="Corporate Action History">
                    <div className="space-y-2 text-xs">
                      {detailQuery.data!.corporateActions.slice(0, 5).map((ca) => (
                        <div
                          key={ca.id}
                          className="p-2.5 border border-[#E4E9F2] rounded-[3px] bg-[#F5F7FC]"
                        >
                          <div className="font-mono font-medium text-[#10172B]">{ca.summary}</div>
                          <div className="text-[11px] font-mono text-[#657187] mt-0.5">
                            Date: {ca.processDate ?? "Pending"}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Panel>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </PublicShell>
  );
}
