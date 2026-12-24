import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Bot, Cpu, FolderKanban, Sparkles } from "lucide-react";
import { createStarterStrategy } from "@girnt/strategy-schema";
import { AppWorkspaceShell } from "@/components/layout/AppWorkspaceShell";
import { Button, MetricTile, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch } from "@/lib/api";
import { formatCurrency, formatUsdgMinor, formatUtcShort } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/store";
import type { MarketAssetItem } from "@/pages/MarketsPage";

const SUGGESTED_PROMPTS = [
  {
    label: "Test a Bitcoin momentum strategy.",
    route: "/app/lab",
    asset: "BTC/USD",
  },
  {
    label: "Compare NVDA against SPY.",
    route: "/markets/NVDA",
    asset: "NVDA",
  },
  {
    label: "Analyze the risk of a technology stock portfolio.",
    route: "/app/portfolio",
    asset: "BTC/USD",
  },
  {
    label: "Optimize an EMA crossover strategy.",
    route: "/app/optimizer",
    asset: "ETH/USD",
  },
  {
    label: "Simulate 10,000 possible market scenarios.",
    route: "/app/simulation",
    asset: "BTC/USD",
  },
];

export function OverviewPage() {
  const navigate = useNavigate();
  const [researchInput, setResearchInput] = useState("");
  const { sessionToken, setActiveStrategy } = useWorkspaceStore();

  const marketsQuery = useQuery({
    queryKey: ["overview-markets"],
    queryFn: () =>
      apiFetch<{ assets: MarketAssetItem[] }>(
        "/api/v1/markets?symbols=BTC/USD,ETH/USD,SOL/USD,NVDA,AMD,SPY"
      ),
    refetchInterval: 25_000,
  });

  const strategiesQuery = useQuery({
    queryKey: ["overview-strategies", sessionToken],
    queryFn: () =>
      apiFetch<{
        strategies: Array<{
          id: string;
          name: string;
          currentVersion: number;
          updatedAt: string;
        }>;
      }>("/api/v1/strategies"),
    enabled: Boolean(sessionToken),
  });

  const jobsQuery = useQuery({
    queryKey: ["overview-jobs", sessionToken],
    queryFn: () =>
      apiFetch<{
        jobs: Array<{
          id: string;
          operation: string;
          executionType: string;
          status: string;
          createdAt: string;
        }>;
      }>("/api/v1/compute/jobs"),
    enabled: Boolean(sessionToken),
  });

  const agentsQuery = useQuery({
    queryKey: ["overview-agents", sessionToken],
    queryFn: () =>
      apiFetch<{
        apiKeys: Array<{ id: string; name: string; keyPrefix: string; revokedAt: string | null }>;
        usage: Array<{ billedAmountMinorUnits: number }>;
      }>("/api/v1/agents"),
    enabled: Boolean(sessionToken),
  });

  const watchlistQuery = useQuery({
    queryKey: ["overview-watchlist", sessionToken],
    queryFn: () => apiFetch<{ symbols: string[] }>("/api/v1/watchlists"),
    enabled: Boolean(sessionToken),
  });

  function handleResearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = researchInput.trim();
    if (!q) {
      navigate("/app/lab");
      return;
    }
    const lower = q.toLowerCase();
    if (lower.includes("simulate") || lower.includes("monte carlo")) {
      navigate("/app/simulation");
      return;
    }
    if (lower.includes("optimize")) {
      navigate("/app/optimizer");
      return;
    }
    if (lower.includes("portfolio")) {
      navigate("/app/portfolio");
      return;
    }
    const asset = lower.includes("eth")
      ? "ETH/USD"
      : lower.includes("sol")
        ? "SOL/USD"
        : "BTC/USD";
    const starter = createStarterStrategy(asset);
    starter.description = q;
    setActiveStrategy(starter, null);
    navigate(`/app/lab?prompt=${encodeURIComponent(q)}`);
  }

  const totalSpendMinor = (agentsQuery.data?.usage ?? []).reduce(
    (s, u) => s + u.billedAmountMinorUnits,
    0
  );
  const activeKeys = (agentsQuery.data?.apiKeys ?? []).filter((k) => k.revokedAt === null);

  return (
    <AppWorkspaceShell
      title="Research Overview"
      subtitle="Unified quantitative workspace for humans and autonomous agents"
    >
      <div className="space-y-6">
        {/* Natural-Language Research Launcher */}
        <section className="bg-white border border-[#E4E9F2] rounded-[4px] p-5 sm:p-6">
          <div className="flex items-center gap-2 text-xs font-mono text-[#2449F5]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>BRINX Research Dispatcher</span>
          </div>
          <h1 className="mt-2 text-[clamp(28px,3.2vw,44px)] font-light tracking-[-0.04em] leading-[1.05] text-[#10172B]">
            What would you like to test?
          </h1>

          <form onSubmit={handleResearchSubmit} className="mt-4 flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={researchInput}
              onChange={(e) => setResearchInput(e.target.value)}
              placeholder="Describe a trading hypothesis, asset comparison, optimization, or 10,000-path simulation..."
              className="flex-1 h-10 px-3.5 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] text-sm text-[#10172B]"
            />
            <Button type="submit" variant="primary" size="md" className="h-10 px-5">
              <span>Configure Experiment</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </form>

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {SUGGESTED_PROMPTS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setActiveStrategy(createStarterStrategy(item.asset), null);
                  navigate(
                    item.route === "/app/lab"
                      ? `/app/lab?prompt=${encodeURIComponent(item.label)}`
                      : item.route
                  );
                }}
                className="px-2.5 py-1 text-xs font-mono bg-[#F5F7FC] hover:bg-[#EBF0FA] text-[#10172B] border border-[#E4E9F2] rounded-[2px] cursor-pointer transition-colors"
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>

        {/* Account Telemetry Summary */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <MetricTile
            label="Saved Strategies"
            value={String(strategiesQuery.data?.strategies.length ?? 0)}
            subValue={sessionToken ? "Versioned definitions" : "Sign in to persist"}
          />
          <MetricTile
            label="Compute Jobs"
            value={String(jobsQuery.data?.jobs.length ?? 0)}
            subValue="Recorded executions"
          />
          <MetricTile
            label="Actual Compute Spend"
            value={formatUsdgMinor(totalSpendMinor)}
            subValue="Verified billing ledger"
            tone="cobalt"
          />
          <MetricTile
            label="Active Agent API Keys"
            value={String(activeKeys.length)}
            subValue="Scoped external access"
          />
        </div>

        {/* Market Overview Strip */}
        <Panel
          title="Live Market Snapshot"
          rightSlot={
            <Link to="/markets" className="text-xs font-mono text-[#2449F5] hover:underline">
              All Markets
            </Link>
          }
        >
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {(marketsQuery.data?.assets ?? []).slice(0, 6).map((m) => (
              <Link
                key={m.id}
                to={`/markets/${encodeURIComponent(m.id)}`}
                className="p-3 border border-[#E4E9F2] bg-[#F5F7FC] hover:border-[#2449F5] rounded-[3px] transition-colors"
              >
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="font-semibold text-[#10172B]">{m.symbol}</span>
                  <span className="text-[10px] text-[#657187]">{m.assetType.toUpperCase()}</span>
                </div>
                <div className="mt-1.5 text-sm font-mono font-semibold text-[#10172B]">
                  {formatCurrency(m.latestPrice)}
                </div>
              </Link>
            ))}
          </div>
        </Panel>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Panel
            title="Saved Strategies"
            rightSlot={
              <Link to="/app/lab" className="text-xs font-mono text-[#2449F5] hover:underline">
                New Strategy
              </Link>
            }
          >
            {!sessionToken ? (
              <div className="py-6 text-xs text-[#657187] space-y-2">
                <p>Connect and verify your wallet signature to save private versioned strategies.</p>
              </div>
            ) : (strategiesQuery.data?.strategies.length ?? 0) === 0 ? (
              <div className="py-6 text-xs text-[#657187] space-y-3">
                <div className="flex items-center gap-2 text-[#10172B] font-medium">
                  <FolderKanban className="w-4 h-4 text-[#2449F5]" />
                  <span>No saved strategies yet</span>
                </div>
                <p>Open Strategy Lab to design and version your first validated trading rule set.</p>
                <Link
                  to="/app/lab"
                  className="inline-flex items-center gap-1 text-xs font-mono text-[#2449F5] hover:underline"
                >
                  Open Strategy Lab <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-[#EEF1F7]/70 text-xs">
                {strategiesQuery.data!.strategies.slice(0, 5).map((s) => (
                  <li key={s.id} className="py-2.5 flex items-center justify-between">
                    <Link
                      to={`/app/strategies/${s.id}`}
                      className="font-medium text-[#10172B] hover:text-[#2449F5]"
                    >
                      {s.name}
                    </Link>
                    <span className="font-mono text-[#657187]">v{s.currentVersion}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Recent Compute Jobs"
            rightSlot={
              <Link to="/app/jobs" className="text-xs font-mono text-[#2449F5] hover:underline">
                Job History
              </Link>
            }
          >
            {!sessionToken ? (
              <div className="py-6 text-xs text-[#657187]">
                Authenticate with your wallet to track personal backtests, optimizations, and simulations.
              </div>
            ) : (jobsQuery.data?.jobs.length ?? 0) === 0 ? (
              <div className="py-6 text-xs text-[#657187] space-y-2">
                <div className="flex items-center gap-2 text-[#10172B] font-medium">
                  <Cpu className="w-4 h-4 text-[#2449F5]" />
                  <span>Zero completed jobs on this account</span>
                </div>
                <p>Accounts start clean without synthetic research records. Submit a backtest or simulation to record telemetry.</p>
              </div>
            ) : (
              <ul className="divide-y divide-[#EEF1F7]/70 text-xs">
                {jobsQuery.data!.jobs.slice(0, 5).map((j) => (
                  <li key={j.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <Link
                        to={`/app/jobs/${j.id}`}
                        className="font-mono font-medium text-[#10172B] hover:text-[#2449F5]"
                      >
                        {j.operation}
                      </Link>
                      <div className="text-[10px] font-mono text-[#657187]">
                        {formatUtcShort(j.createdAt)}
                      </div>
                    </div>
                    <StatusBadge
                      label={j.status}
                      tone={j.status === "COMPLETED" ? "positive" : "cobalt"}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Watchlist & Connected Agents"
            rightSlot={
              <Link to="/app/agents" className="text-xs font-mono text-[#2449F5] hover:underline">
                Manage Agents
              </Link>
            }
          >
            <div className="space-y-4 text-xs">
              <div>
                <div className="font-mono text-[10px] text-[#657187] uppercase">Watchlist</div>
                {(watchlistQuery.data?.symbols.length ?? 0) === 0 ? (
                  <p className="mt-1 text-[#657187]">
                    No starred symbols yet. Star assets from Markets to pin them here.
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {watchlistQuery.data!.symbols.map((sym) => (
                      <Link
                        key={sym}
                        to={`/markets/${encodeURIComponent(sym)}`}
                        className="px-2 py-1 font-mono bg-[#F5F7FC] border border-[#E4E9F2] rounded-[2px] hover:border-[#2449F5]"
                      >
                        {sym}
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-[#E4E9F2]">
                <div className="font-mono text-[10px] text-[#657187] uppercase">
                  Scoped Agent Keys
                </div>
                {activeKeys.length === 0 ? (
                  <div className="mt-1.5 flex items-center justify-between text-[#657187]">
                    <span>No active API keys</span>
                    <Link to="/app/agents" className="text-[#2449F5] font-mono hover:underline">
                      Create Key
                    </Link>
                  </div>
                ) : (
                  <ul className="mt-1.5 space-y-1 font-mono">
                    {activeKeys.slice(0, 3).map((k) => (
                      <li key={k.id} className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5">
                          <Bot className="w-3 h-3 text-[#2449F5]" />
                          {k.name}
                        </span>
                        <span className="text-[#657187]">{k.keyPrefix}...</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </AppWorkspaceShell>
  );
}
