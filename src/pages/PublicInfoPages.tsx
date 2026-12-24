import React from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Cpu, FileCode2, Terminal } from "lucide-react";
import { PublicShell } from "@/components/layout/PublicShell";
import { MetricTile, Panel, StatusBadge } from "@/components/ui/Primitives";
import { apiFetch } from "@/lib/api";
import { formatUsdgMinor, formatUtcShort } from "@/lib/format";
import { GIRNT_RELEASES } from "@/lib/releases";

export function ComputeInfrastructurePage() {
  const explorerQuery = useQuery({
    queryKey: ["compute-explorer"],
    queryFn: () =>
      apiFetch<{
        summary: {
          completedJobs: number;
          completedBacktests: number;
          completedOptimizations: number;
          completedSimulations: number;
          completedAiInferences: number;
          totalParameterEvaluations: number;
          totalSimulatedPaths: number;
          confirmedPaymentsCount: number;
          confirmedPaymentsMinorUnits: number;
          averageExecutionDurationMs: number | null;
          activeApiKeysCount: number;
          recentPublicActivity: Array<{
            id: string;
            operation: string;
            executionType: string;
            status: string;
            durationMs: number | null;
            createdAt: string;
          }>;
        };
        providersHealth: Array<{
          provider: string;
          executionType: string;
          status: string;
          message: string;
        }>;
      }>("/api/v1/compute/explorer"),
    refetchInterval: 15_000,
  });

  const s = explorerQuery.data?.summary;

  return (
    <PublicShell>
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8 py-10 space-y-8">
        <div>
          <div className="text-[12px] font-mono text-[#8A94A8]">
            Compute Explorer & Architecture
          </div>
          <h1 className="mt-4 text-[clamp(36px,4.4vw,60px)] font-light leading-[1.02] tracking-[-0.045em]">
            Verifiable Computational Activity
          </h1>
          <p className="mt-5 text-[16px] font-light leading-relaxed text-[#657187] max-w-2xl">
            Real platform telemetry recorded directly from executed quantitative jobs and verified Robinhood Chain USDG settlements. Zero simulated cluster activity.
          </p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <MetricTile label="Completed Research Jobs" value={String(s?.completedJobs ?? 0)} />
          <MetricTile
            label="Parameter Evaluations"
            value={String(s?.totalParameterEvaluations ?? 0)}
          />
          <MetricTile
            label="Simulated Monte Carlo Paths"
            value={String(s?.totalSimulatedPaths ?? 0)}
          />
          <MetricTile
            label="Confirmed Payments"
            value={formatUsdgMinor(s?.confirmedPaymentsMinorUnits ?? 0)}
            subValue={`${s?.confirmedPaymentsCount ?? 0} verified receipts`}
            tone="cobalt"
          />
        </div>

        <Panel title="Execution Providers" subtitle="Modular ComputeProvider interface status">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(explorerQuery.data?.providersHealth ?? []).map((p) => (
              <div
                key={p.provider}
                className="p-4 border border-[#E4E9F2] bg-[#F5F7FC] rounded-[3px] space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-[#10172B]">
                    {p.executionType}
                  </span>
                  <StatusBadge
                    label={p.status.toUpperCase()}
                    tone={
                      p.status === "operational"
                        ? "positive"
                        : p.status === "disabled"
                          ? "neutral"
                          : "warning"
                    }
                  />
                </div>
                <p className="text-xs text-[#657187] leading-relaxed">{p.message}</p>
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          title="Recent Platform Jobs"
          subtitle="Displays only actual recorded jobs in the current persistence store."
        >
          {(s?.recentPublicActivity?.length ?? 0) === 0 ? (
            <div className="py-8 text-center text-xs font-mono text-[#657187]">
              No computational jobs recorded yet in this instance. Run a backtest or simulation in Strategy Lab to populate real activity.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead>
                  <tr className="border-b border-[#E4E9F2] text-[#657187]">
                    <th className="py-2">JOB ID</th>
                    <th className="py-2">OPERATION</th>
                    <th className="py-2">EXECUTION LAYER</th>
                    <th className="py-2">STATUS</th>
                    <th className="py-2 text-right">DURATION</th>
                    <th className="py-2 text-right">CREATED</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1F7]/60">
                  {s!.recentPublicActivity.map((job) => (
                    <tr key={job.id}>
                      <td className="py-2.5 text-[#10172B]">{job.id.slice(0, 12)}...</td>
                      <td className="py-2.5">{job.operation}</td>
                      <td className="py-2.5 text-[#657187]">{job.executionType}</td>
                      <td className="py-2.5">
                        <StatusBadge
                          label={job.status}
                          tone={job.status === "COMPLETED" ? "positive" : "cobalt"}
                        />
                      </td>
                      <td className="py-2.5 text-right">
                        {job.durationMs !== null ? `${job.durationMs} ms` : "n/a"}
                      </td>
                      <td className="py-2.5 text-right text-[#657187]">
                        {formatUtcShort(job.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </PublicShell>
  );
}

export function AgentsPublicPage() {
  return (
    <PublicShell>
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8 py-10 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="text-[12px] font-mono text-[#8A94A8]">
              Autonomous Agent Infrastructure
            </div>
            <h1 className="mt-4 text-[clamp(36px,4.4vw,60px)] font-light leading-[1.02] tracking-[-0.045em]">
              Quantitative Compute for External AI Agents
            </h1>
            <p className="mt-5 text-[16px] font-light leading-relaxed text-[#657187] max-w-2xl">
              Connect OpenClaw, LangChain, MCP clients, or custom Python research agents to real market data and deterministic backtesting without scraping charts or managing GPUs.
            </p>
          </div>
          <Link
            to="/app/agents"
            className="h-9 px-4 bg-[#2449F5] text-[#F4F8FF] text-xs font-medium inline-flex items-center gap-2 rounded-[3px] self-start"
          >
            <span>Manage Agent API Keys</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <Panel title="1. Scoped Key Isolation">
            <p className="text-xs text-[#657187] leading-relaxed">
              Generate SHA-256 hashed keys (`gk_live_...`) restricted to explicit scopes (`markets:read`, `research:run`, `jobs:read`) with strict per-job and daily USDG spending ceilings. Keys never hold custody of wallet private keys.
            </p>
          </Panel>
          <Panel title="2. Twelve Native MCP Tools">
            <p className="text-xs text-[#657187] leading-relaxed">
              Point any Model Context Protocol host at `POST /api/v1/mcp` or run `npm run mcp:server` locally to expose `get_market_data`, `run_backtest`, `optimize_strategy`, `simulate_market`, and `analyze_portfolio`.
            </p>
          </Panel>
          <Panel title="3. OpenAPI 3.1 & SDK">
            <p className="text-xs text-[#657187] leading-relaxed">
              Import `/api/v1/openapi.json` directly into OpenClaw skills or custom TypeScript/Python loops with built-in `Idempotency-Key` protection against duplicate job execution.
            </p>
          </Panel>
        </div>

        <Panel title="Supported Agent Tool Catalog" subtitle="Available via REST /api/v1/* and JSON-RPC 2.0 /api/v1/mcp">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs font-mono">
            {[
              "get_market_data",
              "get_asset_details",
              "generate_strategy",
              "run_backtest",
              "optimize_strategy",
              "simulate_market",
              "analyze_portfolio",
              "estimate_compute_cost",
              "submit_compute_job",
              "get_job_status",
              "get_job_results",
              "cancel_job",
            ].map((tool) => (
              <div
                key={tool}
                className="p-3 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] flex items-center gap-2"
              >
                <Terminal className="w-3.5 h-3.5 text-[#2449F5]" />
                <span>{tool}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </PublicShell>
  );
}

export function PricingPublicPage() {
  const pricingQuery = useQuery({
    queryKey: ["pricing-page"],
    queryFn: () =>
      apiFetch<{
        paymentsEnabled: boolean;
        mainnetPaymentsEnabled: boolean;
        tiers: Array<{
          id: string;
          name: string;
          priceFormatted: string;
          currency: string;
          available: boolean;
          executionType: string;
          maxBacktestBars: number;
          maxOptimizationEvaluations: number;
          maxSimulationPaths: number;
          features: string[];
        }>;
      }>("/api/v1/pricing"),
  });

  return (
    <PublicShell>
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8 py-10 space-y-8">
        <div>
          <div className="text-[12px] font-mono text-[#8A94A8]">
            Pay-Per-Computation
          </div>
          <h1 className="mt-4 text-[clamp(36px,4.4vw,60px)] font-light leading-[1.02] tracking-[-0.045em]">
            Transparent Research Pricing
          </h1>
          <p className="mt-5 text-[16px] font-light leading-relaxed text-[#657187] max-w-2xl">
            Pay for actual quantitative research runs rather than idle virtual machines. No native token ownership is required.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {(pricingQuery.data?.tiers ?? []).map((t) => (
            <Panel key={t.id} title={t.name} subtitle={t.executionType}>
              <div className="text-2xl font-mono font-semibold text-[#10172B]">
                {t.priceFormatted}{" "}
                {t.priceFormatted !== "Usage-based" && (
                  <span className="text-xs font-normal text-[#657187]">{t.currency}</span>
                )}
              </div>
              <div className="mt-3 pt-3 border-t border-[#E4E9F2] space-y-1 text-[11px] font-mono text-[#657187]">
                <div>Max Bars: {t.maxBacktestBars.toLocaleString()}</div>
                <div>Max Opt Evals: {t.maxOptimizationEvaluations.toLocaleString()}</div>
                <div>Max MC Paths: {t.maxSimulationPaths.toLocaleString()}</div>
              </div>
              <ul className="mt-4 space-y-1.5 text-xs text-[#10172B]">
                {t.features.map((f) => (
                  <li key={f}>· {f}</li>
                ))}
              </ul>
              <div className="mt-5">
                {t.available ? (
                  <Link
                    to="/app/lab"
                    className="w-full h-8 bg-[#2449F5] text-white text-xs font-medium inline-flex items-center justify-center rounded-[3px]"
                  >
                    Launch Tier
                  </Link>
                ) : (
                  <span className="w-full h-8 border border-[#E4E9F2] bg-[#F5F7FC] text-[#657187] text-xs font-mono inline-flex items-center justify-center rounded-[3px]">
                    Planned · GPU Activation
                  </span>
                )}
              </div>
            </Panel>
          ))}
        </div>
      </div>
    </PublicShell>
  );
}

export function DocsPage({ apiTab = false }: { apiTab?: boolean }) {
  return (
    <PublicShell>
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8 py-10 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4E9F2] pb-5">
          <div>
            <div className="text-[12px] font-mono text-[#8A94A8]">
              Technical Documentation
            </div>
            <h1 className="mt-4 text-[clamp(36px,4.4vw,60px)] font-light leading-[1.02] tracking-[-0.045em]">
              {apiTab ? "Developer API & MCP Reference" : "BRINX Platform Architecture & Methodology"}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/docs"
              className={`h-8 px-3 text-xs font-mono inline-flex items-center rounded-[3px] border ${
                !apiTab
                  ? "bg-[#2449F5] text-white border-[#2449F5]"
                  : "bg-white text-[#657187] border-[#E4E9F2]"
              }`}
            >
              Architecture Guide
            </Link>
            <Link
              to="/docs/api"
              className={`h-8 px-3 text-xs font-mono inline-flex items-center rounded-[3px] border ${
                apiTab
                  ? "bg-[#2449F5] text-white border-[#2449F5]"
                  : "bg-white text-[#657187] border-[#E4E9F2]"
              }`}
            >
              API Reference
            </Link>
            <a
              href="/api/v1/openapi.json"
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-3 text-xs font-mono inline-flex items-center gap-1.5 rounded-[3px] border border-[#E4E9F2] bg-white text-[#10172B]"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>OpenAPI 3.1 JSON</span>
            </a>
          </div>
        </div>

        {!apiTab ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Panel title="Quantitative Methodology & Anti-Bias Rules">
              <div className="space-y-3 text-xs text-[#657187] leading-relaxed">
                <p>
                  1. <strong className="text-[#10172B]">Zero Look-Ahead Bias:</strong> Entry and exit rules evaluated at bar `t` close execute strictly at bar `t + 1` open with explicit fee and slippage basis-point deductions.
                </p>
                <p>
                  2. <strong className="text-[#10172B]">Conservative Intrabar Resolution:</strong> When both stop-loss and take-profit prices lie inside a single candle high-low range, the engine resolves stop-loss first.
                </p>
                <p>
                  3. <strong className="text-[#10172B]">Out-of-Sample Separation:</strong> Parameter optimization scores configurations strictly on Training (60%) and Validation (20%) splits while reporting Held-Out Test (20%) results independently.
                </p>
                <p>
                  4. <strong className="text-[#10172B]">Grounded AI Separation:</strong> BRINX Intelligence (backed server-side by OpenAI Responses Structured Outputs) translates natural-language hypotheses and explains verified numbers; it never fabricates prices, candles, or backtest statistics.
                </p>
              </div>
            </Panel>

            <Panel title="Robinhood Chain & USDG Settlement">
              <div className="space-y-2.5 text-xs font-mono text-[#10172B]">
                <div>Mainnet Chain ID: 4663 (https://rpc.mainnet.chain.robinhood.com)</div>
                <div>Testnet Chain ID: 46630 (https://rpc.testnet.chain.robinhood.com)</div>
                <div>USDG Mainnet Contract: 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168 (6 decimals)</div>
                <p className="font-sans text-[#657187] pt-2 leading-relaxed">
                  Every paid compute job is preceded by an expiring server quote bound to the SHA-256 workload hash. Onchain verification checks chain ID, token contract, payer ownership, recipient address, exact integer minor units, and unique `(chainId, txHash, logIndex)` replay protection.
                </p>
              </div>
            </Panel>
          </div>
        ) : (
          <div className="space-y-6">
            <Panel title="REST v1 Endpoints" subtitle="Base path: /api/v1 · Auth via X-API-Key: gk_live_... or Bearer session">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs font-mono">
                {[
                  ["GET", "/api/v1/markets", "Public market snapshot"],
                  ["GET", "/api/v1/markets/search?q=NVDA", "Search equities, crypto, & 200+ Stock Tokens"],
                  ["GET", "/api/v1/markets/:assetId", "Detailed quote & corporate actions"],
                  ["GET", "/api/v1/markets/:assetId/candles", "Chronological OHLCV bars"],
                  ["POST", "/api/v1/strategies/generate", "BRINX Intelligence strategy synthesis"],
                  ["POST", "/api/v1/strategies", "Save versioned strategy definition"],
                  ["POST", "/api/v1/backtests", "Deterministic historical backtest"],
                  ["POST", "/api/v1/optimizations", "Bounded parameter grid search"],
                  ["POST", "/api/v1/simulations", "Seeded Cholesky Monte Carlo"],
                  ["POST", "/api/v1/portfolio/analyze", "Portfolio correlation & stress test"],
                  ["POST", "/api/v1/compute/quote", "Create workload-bound USDG quote"],
                  ["POST", "/api/v1/compute/jobs", "Submit asynchronous compute job"],
                  ["GET", "/api/v1/jobs/:id/result", "Retrieve persisted job result"],
                  ["POST", "/api/v1/payments/verify", "Verify Robinhood Chain USDG transfer"],
                  ["POST", "/api/v1/mcp", "Model Context Protocol JSON-RPC 2.0"],
                ].map(([method, path, desc]) => (
                  <div
                    key={path}
                    className="p-3 bg-[#F5F7FC] border border-[#E4E9F2] rounded-[3px] flex flex-col gap-1"
                  >
                    <div>
                      <span className="text-[#2449F5] font-semibold mr-2">{method}</span>
                      <span className="text-[#10172B]">{path}</span>
                    </div>
                    <span className="text-[11px] text-[#657187] font-sans">{desc}</span>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        )}
      </div>
    </PublicShell>
  );
}

export function StatusPage() {
  const statusQuery = useQuery({
    queryKey: ["system-status"],
    queryFn: () =>
      apiFetch<{
        service: string;
        version: string;
        storageMode: string;
        checkedAt: string;
        marketStatus: {
          equitiesSession: string;
          cryptoSession: string;
          stockTokensFeed: string;
          alpacaEquitiesConfigured: boolean;
        };
        providersHealth: Array<{
          provider: string;
          executionType: string;
          status: string;
          message: string;
        }>;
        flags: Record<string, boolean>;
      }>("/api/v1/status"),
    refetchInterval: 15_000,
  });

  const d = statusQuery.data;

  return (
    <PublicShell>
      <div className="max-w-[1100px] mx-auto px-5 sm:px-8 py-10 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[12px] font-mono text-[#8A94A8]">
              System Telemetry
            </div>
            <h1 className="mt-4 text-[clamp(36px,4.4vw,60px)] font-light leading-[1.02] tracking-[-0.045em]">BRINX Operational Status</h1>
          </div>
          <div className="inline-flex items-center gap-2 text-xs font-mono text-[#16A34A]">
            <CheckCircle2 className="w-4 h-4" />
            <span>Core Quantitative Engine Online</span>
          </div>
        </div>

        {d && (
          <>
            <Panel title="Compute & Inference Providers">
              <div className="space-y-3">
                {d.providersHealth.map((p) => (
                  <div
                    key={p.provider}
                    className="p-3.5 border border-[#E4E9F2] bg-[#F5F7FC] rounded-[3px] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-mono font-semibold text-[#10172B]">
                        {p.executionType} ({p.provider})
                      </div>
                      <div className="text-xs text-[#657187] mt-0.5">{p.message}</div>
                    </div>
                    <StatusBadge
                      label={p.status.toUpperCase()}
                      tone={p.status === "operational" ? "positive" : "neutral"}
                    />
                  </div>
                ))}
              </div>
            </Panel>

            <Panel title="Market Feeds & Runtime Configuration">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
                <div className="p-3 border border-[#E4E9F2] rounded-[3px]">
                  Crypto Feed (Alpaca): {d.marketStatus.cryptoSession}
                </div>
                <div className="p-3 border border-[#E4E9F2] rounded-[3px]">
                  Robinhood Stock Tokens: {d.marketStatus.stockTokensFeed.toUpperCase()}
                </div>
                <div className="p-3 border border-[#E4E9F2] rounded-[3px]">
                  US Equities Session: {d.marketStatus.equitiesSession.toUpperCase()}
                </div>
                <div className="p-3 border border-[#E4E9F2] rounded-[3px]">
                  Persistence Store: {d.storageMode.toUpperCase()}
                </div>
              </div>
            </Panel>
          </>
        )}
      </div>
    </PublicShell>
  );
}

export function StaticLegalOrChangelogPage({
  kind,
}: {
  kind: "changelog" | "terms" | "privacy" | "risk";
}) {
  if (kind === "changelog") {
    return (
      <PublicShell>
        <div className="max-w-[920px] mx-auto px-5 sm:px-8 py-12 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-[12px] font-mono text-[#8A94A8]">Release History</div>
              <h1 className="mt-4 text-[clamp(36px,4.4vw,60px)] font-light leading-[1.02] tracking-[-0.045em]">
                Changelog
              </h1>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono">
              <a
                href="/feed.xml"
                className="h-8 px-3 border border-[#D8DEEB] bg-white hover:border-[#2449F5] rounded-[3px] inline-flex items-center text-[#10172B]"
              >
                Atom Feed (/feed.xml)
              </a>
              <a
                href="https://github.com/BrinxCompute/brinxai/releases"
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 px-3 bg-[#2449F5] hover:bg-[#1D3DE0] text-[#F4F8FF] rounded-[3px] inline-flex items-center"
              >
                GitHub Releases
              </a>
            </div>
          </div>

          {GIRNT_RELEASES.map((rel) => (
            <article key={rel.tag} id={rel.tag}>
              <Panel
                title={`${rel.date} · ${rel.tag} · ${rel.title}`}
                rightSlot={
                  <a
                    href={rel.githubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-mono text-[#2449F5] hover:underline"
                  >
                    {rel.tag} on GitHub
                  </a>
                }
              >
                <div className="space-y-3 text-sm text-[#657187] leading-relaxed">
                  <p className="text-[#10172B]">{rel.summary}</p>
                  <ul className="space-y-1.5 list-disc pl-5 text-xs sm:text-sm">
                    {rel.highlights.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </Panel>
            </article>
          ))}
        </div>
      </PublicShell>
    );
  }

  const content = {
    terms: {
      eyebrow: "Legal",
      title: "Terms of Use",
      sections: [
        {
          h: "1. Computational Research Service",
          p: "BRINX provides software infrastructure for market data visualization, strategy testing, parameter exploration, and mathematical simulation. BRINX is not a broker-dealer, exchange, custodian, or investment adviser.",
        },
        {
          h: "2. Non-Custodial Wallet & API Usage",
          p: "Users retain sole control over their blockchain wallets and private keys. Scoped API keys authorize computational job requests within user-configured limits and must be kept confidential.",
        },
      ],
    },
    privacy: {
      eyebrow: "Legal",
      title: "Privacy Policy",
      sections: [
        {
          h: "1. Data Collected",
          p: "BRINX stores verified wallet addresses, user-saved strategy definitions, compute job inputs and results, payment transaction hashes, and aggregate product funnel events protected by Supabase Row Level Security.",
        },
        {
          h: "2. External Processing Providers",
          p: "When natural-language generation or explanation features are invoked, prompts and computed summary metrics are processed server-side through configured AI inference APIs (OpenAI Responses API). Private strategies are never shared with other tenants.",
        },
      ],
    },
    risk: {
      eyebrow: "Mandatory Financial Disclosure",
      title: "Risk Disclosure",
      sections: [
        {
          h: "1. Historical Backtests & Hypothetical Simulations",
          p: "Historical backtest performance and Monte Carlo probability distributions are hypothetical mathematical outputs. Past performance does not guarantee future trading results. Backtests cannot fully model live order-book impact, exchange outages, or structural regime shifts.",
        },
        {
          h: "2. No Execution or Profit Guarantees",
          p: "BRINX does not execute live brokerage orders, manage user capital, or guarantee profitable strategies. Users are solely responsible for independent verification before risking capital in any financial market.",
        },
      ],
    },
  }[kind];

  return (
    <PublicShell>
      <div className="max-w-[920px] mx-auto px-5 sm:px-8 py-12 space-y-6">
        <div>
          <div className="text-[12px] font-mono text-[#8A94A8]">
            {content.eyebrow}
          </div>
          <h1 className="mt-4 text-[clamp(36px,4.4vw,60px)] font-light leading-[1.02] tracking-[-0.045em]">{content.title}</h1>
        </div>
        {content.sections.map((s) => (
          <Panel key={s.h} title={s.h}>
            <p className="text-sm text-[#657187] leading-relaxed">{s.p}</p>
          </Panel>
        ))}
      </div>
    </PublicShell>
  );
}

export function PlannedModulePage({
  moduleId,
}: {
  moduleId: "marketplace" | "arena" | "gpu-pool" | "training";
}) {
  const meta = {
    marketplace: {
      title: "Strategy Marketplace",
      summary:
        "Planned module for publishing validated BRINX StrategyDefinitions with transparent out-of-sample metrics and automated creator/compute revenue splits. Arbitrary untrusted code execution remains prohibited until dedicated sandbox isolation is active.",
    },
    arena: {
      title: "Quantitative Research Arena",
      summary:
        "Planned module for forward-tested strategy evaluation and reproducible benchmark competitions across human quants and external autonomous agents.",
    },
    "gpu-pool": {
      title: "Shared GPU Pool",
      summary:
        "Planned scheduling layer for batching compatible Monte Carlo and parameter optimization workloads across shared CUDA accelerators with strict tenant data isolation.",
    },
    training: {
      title: "Agent & Model Training",
      summary:
        "Planned dedicated GPU workflow for walk-forward feature engineering and reinforcement/supervised policy training on historical datasets.",
    },
  }[moduleId];

  return (
    <PublicShell>
      <div className="max-w-[880px] mx-auto px-5 sm:px-8 py-16">
        <Panel
          title={meta.title}
          rightSlot={<StatusBadge label="PLANNED MODULE" tone="cobalt" />}
        >
          <div className="flex items-start gap-3">
            <Cpu className="w-5 h-5 text-[#2449F5] shrink-0 mt-0.5" />
            <div className="space-y-4">
              <p className="text-sm text-[#657187] leading-relaxed">{meta.summary}</p>
              <div className="flex flex-wrap gap-3">
                <Link
                  to="/app/lab"
                  className="h-9 px-4 bg-[#2449F5] text-white text-xs font-medium inline-flex items-center rounded-[3px]"
                >
                  Use Active Strategy Lab
                </Link>
                <Link
                  to="/compute"
                  className="h-9 px-4 border border-[#E4E9F2] bg-white text-[#10172B] text-xs font-medium inline-flex items-center rounded-[3px]"
                >
                  View Live Compute Explorer
                </Link>
              </div>
            </div>
          </div>
        </Panel>
      </div>
    </PublicShell>
  );
}
