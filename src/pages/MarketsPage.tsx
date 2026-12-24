import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Search, Star } from "lucide-react";
import { PublicShell } from "@/components/layout/PublicShell";
import { Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch } from "@/lib/api";
import { formatCurrency, formatNumber, formatSignedPct, formatUtcShort } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/store";

export interface MarketAssetItem {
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

export function MarketsTableSection({ inWorkspace = false }: { inWorkspace?: boolean }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const { sessionToken } = useWorkspaceStore();

  const searchQuery = useQuery({
    queryKey: ["markets-search", query, category],
    queryFn: () =>
      apiFetch<{ assets: MarketAssetItem[] }>(
        `/api/v1/markets/search?q=${encodeURIComponent(query)}&category=${encodeURIComponent(
          category
        )}`
      ),
    refetchInterval: 25_000,
  });

  const watchlistQuery = useQuery({
    queryKey: ["user-watchlist", sessionToken],
    queryFn: () => apiFetch<{ symbols: string[] }>("/api/v1/watchlists"),
    enabled: Boolean(sessionToken),
  });

  const corpActionsQuery = useQuery({
    queryKey: ["rhj-corporate-actions"],
    queryFn: () =>
      apiFetch<{
        corporateActions: Array<{
          id: string;
          tokenSymbol: string;
          type: string;
          status: string;
          processDate: string | null;
          summary: string;
        }>;
      }>("/api/v1/stock-tokens/corporate-actions"),
    staleTime: 120_000,
  });

  const watchedSet = new Set(watchlistQuery.data?.symbols ?? []);

  async function toggleWatch(symbol: string) {
    if (!sessionToken) return;
    if (watchedSet.has(symbol.toUpperCase())) {
      await apiFetch(`/api/v1/watchlists/${encodeURIComponent(symbol)}`, {
        method: "DELETE",
      });
    } else {
      await apiFetch("/api/v1/watchlists", {
        method: "POST",
        body: JSON.stringify({ symbol }),
      });
    }
    watchlistQuery.refetch();
  }

  const assets = searchQuery.data?.assets ?? [];
  const detailPrefix = inWorkspace ? "/markets" : "/markets";

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "all", label: "All Instruments" },
            { id: "crypto", label: "Cryptocurrency" },
            { id: "equity", label: "US Equities" },
            { id: "etf", label: "ETFs" },
            { id: "stock_token", label: "Robinhood Stock Tokens" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`h-8 px-3 text-xs font-medium rounded-[3px] border cursor-pointer transition-colors ${
                category === tab.id
                  ? "bg-[#2449F5] text-[#F4F8FF] border-[#2449F5]"
                  : "bg-white text-[#657187] border-[#E4E9F2] hover:text-[#10172B]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-[#657187] absolute left-3 top-2.5" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search BTC/USD, NVDA, SPY, or 200+ tokens..."
            className="w-full h-9 pl-9 pr-3 bg-white border border-[#E4E9F2] rounded-[3px] text-xs text-[#10172B]"
          />
        </div>
      </div>

      <Panel
        title="Live Market Directory"
        subtitle="Real quotes from Alpaca Crypto and Robinhood Stock Token / Reference APIs. Zero fabricated prices."
      >
        {searchQuery.isLoading ? (
          <div className="py-12 text-center text-xs font-mono text-[#657187]">
            Synchronizing market instruments...
          </div>
        ) : assets.length === 0 ? (
          <div className="py-12 text-center text-xs font-mono text-[#657187]">
            No instruments matched your filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E9F2] text-[11px] font-mono text-[#657187]">
                  <th className="py-2.5 pr-3">ASSET</th>
                  <th className="py-2.5 px-3">CATEGORY</th>
                  <th className="py-2.5 px-3 text-right">LATEST PRICE</th>
                  <th className="py-2.5 px-3 text-right">24H / SESSION</th>
                  <th className="py-2.5 px-3 text-right">VOLUME</th>
                  <th className="py-2.5 px-3">FEED / STATUS</th>
                  <th className="py-2.5 pl-3 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1F7]/70">
                {assets.map((item) => {
                  const watched = watchedSet.has(item.symbol.toUpperCase());
                  return (
                    <tr key={item.id} className="hover:bg-[#F5F7FC]/80">
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2.5">
                          {sessionToken && (
                            <button
                              type="button"
                              onClick={() => toggleWatch(item.symbol)}
                              aria-label={`Toggle watchlist ${item.symbol}`}
                              className="text-[#657187] hover:text-[#2449F5] cursor-pointer"
                            >
                              <Star
                                className={`w-3.5 h-3.5 ${
                                  watched ? "fill-[#2449F5] text-[#2449F5]" : ""
                                }`}
                              />
                            </button>
                          )}
                          <div>
                            <div className="font-mono font-semibold text-[#10172B]">
                              {item.symbol}
                            </div>
                            <div className="text-[11px] text-[#657187] truncate max-w-[210px]">
                              {item.name}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <StatusBadge
                          label={item.assetType.replace("_", " ").toUpperCase()}
                          tone={item.assetType === "stock_token" ? "cobalt" : "neutral"}
                        />
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-medium text-[#10172B]">
                        {formatCurrency(item.latestPrice)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        {item.change24hPct !== null ? (
                          <span
                            className={
                              item.change24hPct >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"
                            }
                          >
                            {formatSignedPct(item.change24hPct)}
                          </span>
                        ) : item.high24h && item.low24h ? (
                          <span className="text-[#657187]">
                            L {item.low24h.toFixed(2)} · H {item.high24h.toFixed(2)}
                          </span>
                        ) : (
                          <span className="text-[#657187]">Quote via detail</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[#657187]">
                        {item.volume24h !== null ? formatNumber(item.volume24h, 0) : "n/a"}
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[11px] font-mono text-[#10172B]">{item.provider}</div>
                        <div className="text-[10px] font-mono text-[#657187]">
                          {item.marketStatus.toUpperCase()} · {formatUtcShort(item.updatedAt)}
                        </div>
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <Link
                          to={`${detailPrefix}/${encodeURIComponent(item.id)}`}
                          className="inline-flex items-center gap-1 h-7 px-2.5 border border-[#E4E9F2] bg-white hover:border-[#2449F5] text-[#10172B] font-mono text-[11px] rounded-[2px]"
                        >
                          <span>Chart</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {(category === "all" || category === "stock_token") &&
        (corpActionsQuery.data?.corporateActions?.length ?? 0) > 0 && (
          <Panel
            title="Robinhood Stock Token Corporate Actions"
            subtitle="Live corporate action and multiplier reconciliation feed from api.robinhood.com/rhj/corporate-actions"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {corpActionsQuery.data!.corporateActions.slice(0, 6).map((ca) => (
                <div
                  key={ca.id}
                  className="p-3 border border-[#E4E9F2] bg-[#F5F7FC] rounded-[3px] text-xs"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-[#10172B]">{ca.tokenSymbol}</span>
                    <span className="text-[#657187]">{ca.processDate ?? "Pending"}</span>
                  </div>
                  <div className="mt-1 text-[#2449F5] font-mono text-[11px]">{ca.summary}</div>
                  <div className="mt-1 text-[10px] font-mono text-[#657187]">
                    {ca.status.replace("CORPORATE_ACTION_STATUS_", "")}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        )}
    </div>
  );
}

export function MarketsPage() {
  return (
    <PublicShell>
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8 py-10 space-y-6">
        <div>
          <div className="text-[12px] font-mono text-[#8A94A8]">
            Multi-Asset Telemetry
          </div>
          <h1 className="mt-4 text-[clamp(36px,4.4vw,60px)] font-light leading-[1.02] tracking-[-0.045em] text-[#10172B]">
            Financial Markets & Stock Tokens
          </h1>
          <p className="mt-5 text-[16px] font-light leading-relaxed text-[#657187]">
            Inspect real-time cryptocurrency pairs, US equities, ETFs, and tokenized equities deployed on Robinhood Chain.
          </p>
        </div>

        <MarketsTableSection />
      </div>
    </PublicShell>
  );
}
