import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { createStarterStrategy } from "@girnt/strategy-schema";
import { executeBacktestSlice, type NormalizedCandle } from "@girnt/quant-engine";
import { TrajectoryHeroCanvas } from "@/components/landing/TrajectoryHeroCanvas";
import { PublicFooter, PublicNavbar } from "@/components/layout/PublicShell";
import { HeroTokenSlot } from "@/components/token/TokenContractBar";
import { EquityCurveChart } from "@/components/charts/EquityCurveChart";
import { BRINX_MARK_PATH } from "@/components/brand/GirntLogo";
import { DecodeText, Reveal, SectionIndex, StatusDot } from "@/components/ui/Editorial";
import { apiFetch, trackProductEvent } from "@/lib/api";
import { formatSignedPct } from "@/lib/format";

const CONTAINER = "max-w-[1440px] mx-auto px-5 sm:px-10";
const H2 = "text-[clamp(34px,4.6vw,68px)] font-light leading-[1.02] tracking-[-0.045em]";

interface TickerAsset {
  id: string;
  symbol: string;
  name: string;
  assetType: string;
  latestPrice: number | null;
  change24hPct: number | null;
}

function formatTickerPrice(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "n/a";
  const digits = value >= 1000 ? 2 : value >= 1 ? 2 : 4;
  return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function MarketTicker() {
  const marketsQuery = useQuery({
    queryKey: ["landing-ticker"],
    queryFn: () => apiFetch<{ assets: TickerAsset[] }>("/api/v1/markets"),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const assets = (marketsQuery.data?.assets ?? []).filter((a) => a.latestPrice !== null).slice(0, 18);

  if (assets.length === 0) {
    return (
      <div className={`${CONTAINER} h-11 flex items-center text-[11px] font-mono text-[#91D5FF]/55`}>
        {marketsQuery.isError ? "Market feeds unavailable right now." : "Connecting to market feeds"}
      </div>
    );
  }

  const row = (keyPrefix: string) =>
    assets.map((a) => (
      <Link
        key={`${keyPrefix}-${a.id}`}
        to={`/markets/${encodeURIComponent(a.id)}`}
        className="shrink-0 inline-flex gap-3 px-6 h-11 items-center text-[12px] font-mono hover:bg-[#F4F8FF]/[0.04] transition-colors"
      >
        <span className="text-[#F4F8FF]">{a.symbol}</span>
        <span className="text-[#C4E4F9]/70 tabular-nums">{formatTickerPrice(a.latestPrice)}</span>
        {a.change24hPct !== null && (
          <span className={`tabular-nums ${a.change24hPct >= 0 ? "text-[#7EE2A8]" : "text-[#FF8A8A]"}`}>
            {formatSignedPct(a.change24hPct)}
          </span>
        )}
      </Link>
    ));

  return (
    <div className="relative overflow-hidden" aria-label="Live market prices">
      <div className="flex w-max animate-marquee hover:[animation-play-state:paused]">
        {row("a")}
        <div aria-hidden="true" className="flex">
          {row("b")}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-24 bg-linear-to-r from-[#050F1C] to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-linear-to-l from-[#0B2442] to-transparent" />
    </div>
  );
}

function ExecutionLane({ live, seed }: { live: boolean; seed: number }) {
  const cols = 28;
  const rows = 3;
  return (
    <svg viewBox={`0 0 ${cols * 10} ${rows * 10}`} className="w-full h-7" aria-hidden="true">
      {Array.from({ length: cols * rows }, (_, i) => {
        const c = i % cols;
        const r = Math.floor(i / cols);
        const hash = Math.abs(Math.sin(c * 12.9898 + r * 78.233 + seed * 37.719) * 43758.5453) % 1;
        const on = live && hash < 0.42;
        return (
          <rect
            key={i}
            x={c * 10 + 1.5}
            y={r * 10 + 1.5}
            width={7}
            height={7}
            rx={1}
            fill={on ? "#2449F5" : "transparent"}
            stroke={on ? "none" : live ? "#D8DEEB" : "#C9D2E3"}
            strokeDasharray={live ? undefined : "1.5 1.5"}
            strokeWidth={0.6}
            style={
              on
                ? { animation: `g-drift ${2.6 + ((c + r) % 5) * 0.4}s ease-in-out ${(c % 7) * 0.18}s infinite` }
                : undefined
            }
          />
        );
      })}
    </svg>
  );
}

function SplitBar() {
  return (
    <div>
      <div className="flex h-2 gap-[3px]">
        <div className="w-[60%] bg-[#2449F5] rounded-[1px]" />
        <div className="w-[20%] bg-[#91D5FF] rounded-[1px]" />
        <div className="w-[20%] bg-[repeating-linear-gradient(135deg,#C9D2E3_0_2px,transparent_2px_5px)] rounded-[1px]" />
      </div>
      <div className="mt-2 flex text-[10px] font-mono text-[#8A94A8]">
        <span className="w-[60%]">train 60%</span>
        <span className="w-[20%]">val 20%</span>
        <span className="w-[20%]">test 20%</span>
      </div>
    </div>
  );
}

function SchematicFan() {
  const paths = Array.from({ length: 15 }, (_, i) => {
    const spread = (i - 7) / 7;
    const end = 26 - spread * 22;
    const mid = 26 - spread * 8 + Math.sin(i * 1.7) * 2.5;
    return `M0 26 C 70 ${26 + Math.cos(i) * 2}, 140 ${mid}, 240 ${end}`;
  });
  return (
    <div>
      <svg viewBox="0 0 240 52" className="w-full h-14" aria-hidden="true">
        {paths.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke={i === 7 ? "#2449F5" : "#91D5FF"}
            strokeWidth={i === 7 ? 1.2 : 0.6}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <line x1="0" x2="240" y1="44" y2="44" stroke="#DC2626" strokeWidth="0.8" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-1 flex justify-between text-[10px] font-mono text-[#8A94A8]">
        <span>schematic</span>
        <span className="text-[#DC2626]/80">tail threshold</span>
      </div>
    </div>
  );
}

function ParallelDiagram({ mode }: { mode: "cpu" | "gpu" }) {
  const lanes = mode === "cpu" ? 6 : 40;
  return (
    <svg viewBox="0 0 240 120" preserveAspectRatio="xMinYMid meet" className="w-full h-40" aria-hidden="true">
      {Array.from({ length: lanes }, (_, i) => {
        const y = 10 + (i * 100) / Math.max(1, lanes - 1);
        return (
          <g key={i}>
            <path
              d={`M0 ${y} C 90 ${y}, 150 60, 236 60`}
              fill="none"
              stroke={mode === "cpu" ? "#2449F5" : "#91D5FF"}
              strokeWidth={mode === "cpu" ? 0.9 : 0.45}
              strokeDasharray={mode === "gpu" ? "2 2.5" : undefined}
              opacity={mode === "cpu" ? 0.85 : 0.9}
            />
            {mode === "cpu" &&
              [0, 1, 2].map((k) => (
                <rect key={k} x={14 + k * 26} y={y - 3} width={18} height={6} rx={1} fill="#FFFFFF" stroke="#2449F5" strokeWidth={0.7} />
              ))}
          </g>
        );
      })}
      <circle cx="236" cy="60" r="3" fill={mode === "cpu" ? "#2449F5" : "#91D5FF"} />
    </svg>
  );
}

export function LandingPage() {
  useEffect(() => {
    trackProductEvent("landing_page_visited");
  }, []);

  const [fastPeriod, setFastPeriod] = useState(10);
  const [slowPeriod, setSlowPeriod] = useState(32);
  const [rsiMin, setRsiMin] = useState(50);

  const candlesQuery = useQuery({
    queryKey: ["landing-preview-candles"],
    queryFn: () =>
      apiFetch<{ candles: NormalizedCandle[] }>("/api/v1/markets/BTC%2FUSD/candles?timeframe=1d&limit=180"),
    staleTime: 60_000,
  });

  const livePreviewBacktest = useMemo(() => {
    const candles = candlesQuery.data?.candles;
    if (!candles || candles.length < 40) return null;
    const strategy = createStarterStrategy("BTC/USD");
    strategy.indicators[0]!.period = fastPeriod;
    strategy.indicators[1]!.period = Math.max(fastPeriod + 6, slowPeriod);
    const rsiRule = strategy.entryConditions.rules[1];
    if (rsiRule && rsiRule.right.kind === "constant") {
      rsiRule.right.value = rsiMin;
    }
    try {
      return executeBacktestSlice({ strategy, candles, assetType: "crypto", symbol: "BTC/USD" });
    } catch {
      return null;
    }
  }, [candlesQuery.data?.candles, fastPeriod, rsiMin, slowPeriod]);

  const pricingQuery = useQuery({
    queryKey: ["public-pricing"],
    queryFn: () =>
      apiFetch<{
        tiers: Array<{
          id: string;
          name: string;
          priceFormatted: string;
          currency: string;
          available: boolean;
          executionType: string;
          features: string[];
        }>;
      }>("/api/v1/pricing"),
    staleTime: 120_000,
  });

  const [gpuWorkload, setGpuWorkload] = useState("Monte Carlo 250,000+ paths");
  const [gpuFrequency, setGpuFrequency] = useState("Daily automated runs");
  const [gpuScale, setGpuScale] = useState("10,000 to 100,000 parameter evaluations");
  const [gpuBudget, setGpuBudget] = useState("50.00");
  const [gpuSubmitted, setGpuSubmitted] = useState(false);
  const [gpuSubmitting, setGpuSubmitting] = useState(false);

  async function handleGpuEarlyAccess(e: React.FormEvent) {
    e.preventDefault();
    setGpuSubmitting(true);
    try {
      await apiFetch("/api/v1/gpu-early-access", {
        method: "POST",
        body: JSON.stringify({
          workloadType: gpuWorkload,
          expectedFrequency: gpuFrequency,
          requestedComputeScale: gpuScale,
          estimatedBudgetUsdg: gpuBudget,
        }),
      });
      setGpuSubmitted(true);
    } finally {
      setGpuSubmitting(false);
    }
  }

  const [codeTab, setCodeTab] = useState<"python" | "curl" | "mcp">("python");
  const effectiveSlow = Math.max(fastPeriod + 6, slowPeriod);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFE] text-[#10172B]">
      {/* Hero */}
      <section className="relative min-h-[100svh] flex flex-col overflow-hidden bg-[#061525] text-[#F4F8FF]">
        <TrajectoryHeroCanvas />
        <div className="relative z-20 g-fade-up" style={{ animationDelay: "150ms" }}>
          <PublicNavbar transparent />
        </div>

        <div className={`relative z-10 flex-1 flex flex-col justify-end w-full ${CONTAINER} pb-12 md:pb-16`}>
          <div className="flex items-center gap-3 text-[11px] font-mono tracking-[0.18em] text-[#91D5FF]/80">
            <span className="h-px w-10 bg-[#91D5FF]/50 g-rule-in" style={{ animationDelay: "300ms" }} />
            <DecodeText text="COMPUTATIONAL TRADING INFRASTRUCTURE" delayMs={450} />
          </div>

          <div className="g-mask mt-5">
            <h1
              className="g-rise text-[clamp(54px,8.6vw,136px)] font-light leading-[0.92] tracking-[-0.06em] text-[#F4F8FF] lg:whitespace-nowrap"
              style={{ animationDelay: "650ms" }}
            >
              Compute your edge.
            </h1>
          </div>

          <div className="mt-8 lg:mt-10 grid grid-cols-12 gap-6 items-end">
            <div className="col-span-12 lg:col-span-8">
              <p
                className="g-fade-up text-[17px] sm:text-[19px] font-light leading-[1.5] text-[#C4E4F9]/80 max-w-[540px]"
                style={{ animationDelay: "1100ms" }}
              >
                Build strategies. Simulate markets. Explore trading intelligence through on-demand computation designed for humans and autonomous agents.
              </p>

              <div className="g-fade-up mt-9 flex flex-wrap items-center gap-x-7 gap-y-4" style={{ animationDelay: "1300ms" }}>
                <Link
                  to="/app/lab"
                  onClick={() => trackProductEvent("launch_app_clicked", { source: "hero_primary" })}
                  className="group h-12 pl-5 pr-4 bg-[#F4F8FF] text-[#061525] hover:bg-white text-[14px] font-medium inline-flex items-center gap-6 rounded-[3px] transition-colors"
                >
                  <span>Launch Strategy Lab</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                </Link>

                <Link
                  to="/agents"
                  className="group inline-flex items-center gap-2 text-[14px] text-[#F4F8FF] border-b border-[#91D5FF]/35 hover:border-[#F4F8FF] pb-1 transition-colors"
                >
                  <span>Connect your agent</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#91D5FF] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </Link>
              </div>

              <div className="g-fade-up" style={{ animationDelay: "1450ms" }}>
                <HeroTokenSlot />
              </div>
            </div>

            <div className="hidden lg:flex col-span-4 justify-end">
              <div className="text-right text-[11px] font-mono leading-[1.9] text-[#91D5FF]/60">
                {[
                  { text: "MARKETS / COMPUTE / AGENTS", strong: true },
                  { text: "Deterministic research engine" },
                  { text: "Managed AI inference" },
                  { text: "GPU acceleration on the roadmap" },
                ].map((line, idx) => (
                  <div
                    key={line.text}
                    className={`g-fade-up ${line.strong ? "text-[#F4F8FF]/85 tracking-[0.14em]" : ""}`}
                    style={{ animationDelay: `${1450 + idx * 110}ms` }}
                  >
                    {line.text}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 border-t border-[#91D5FF]/10 g-fade-up" style={{ animationDelay: "1800ms" }}>
          <MarketTicker />
        </div>
      </section>

      {/* 01 Trading intelligence */}
      <section className="relative bg-[#F8FAFE]">
        <div className={`${CONTAINER} pt-28 pb-24 lg:pt-36 lg:pb-32`}>
          <Reveal className="grid grid-cols-12 gap-6">
            <div className="col-span-12 lg:col-span-3">
              <SectionIndex index="01" label="Trading intelligence" />
            </div>
            <h2 className={`col-span-12 lg:col-span-9 ${H2} max-w-[900px]`}>
              From market ideas to measurable results.
            </h2>
          </Reveal>

          <div className="mt-16 lg:mt-24 grid grid-cols-12 gap-x-6 gap-y-14">
            <Reveal className="col-span-12 lg:col-span-4 lg:pr-8">
              <p className="text-[17px] font-light leading-[1.6] text-[#657187]">
                Turn trading hypotheses into structured strategies, test them against historical market data and explore their behavior across different market conditions.
              </p>

              <ol className="mt-10">
                {[
                  ["Strategy definition", "Allowlisted indicators and rules, hashed for reproducibility."],
                  ["Market data", "Real historical candles with provider, feed and timestamp."],
                  ["Parameter optimization", "Bounded searches scored away from held-out data."],
                  ["Risk analysis", "Drawdown, tail risk and out-of-sample checks."],
                ].map(([title, desc], idx) => (
                  <li key={title} className="grid grid-cols-[36px_1fr] gap-2 py-4 border-t border-[#E1E7F1]">
                    <span className="text-[11px] font-mono text-[#8A94A8] pt-1">{`0${idx + 1}`}</span>
                    <div>
                      <div className="text-[15px] text-[#10172B]">{title}</div>
                      <div className="mt-1 text-[13px] text-[#8A94A8] leading-relaxed">{desc}</div>
                    </div>
                  </li>
                ))}
              </ol>
            </Reveal>

            <Reveal delayMs={120} className="col-span-12 lg:col-span-8">
              <div className="bg-white rounded-[6px] ring-1 ring-[#E7EBF3] shadow-[0_30px_80px_-40px_rgba(16,43,80,0.25)]">
                <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
                  <div className="flex items-center gap-3">
                    <StatusDot live label="live engine" />
                    <span className="text-[12px] font-mono text-[#8A94A8]">BTC/USD · 1d · Alpaca feed</span>
                  </div>
                  <Link
                    to="/app/lab"
                    className="text-[12px] text-[#2449F5] inline-flex items-center gap-1 hover:gap-2 transition-all"
                  >
                    Open full Strategy Lab <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                <div className="px-6 pt-3 text-[20px] font-light tracking-[-0.02em]">
                  Dual EMA crossover with an RSI momentum filter
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-4 px-6 pt-6">
                  {[
                    { label: "Fast EMA", value: `${fastPeriod} bars`, min: 5, max: 24, v: fastPeriod, set: setFastPeriod },
                    { label: "Slow EMA", value: `${effectiveSlow} bars`, min: 20, max: 70, v: slowPeriod, set: setSlowPeriod },
                    { label: "RSI Entry Floor", value: String(rsiMin), min: 35, max: 68, v: rsiMin, set: setRsiMin },
                  ].map((s) => (
                    <label key={s.label} className="block">
                      <div className="flex justify-between text-[12px]">
                        <span className="text-[#8A94A8]">{s.label}</span>
                        <span className="font-mono text-[#10172B]">{s.value}</span>
                      </div>
                      <input
                        type="range"
                        min={s.min}
                        max={s.max}
                        value={s.v}
                        onChange={(e) => s.set(Number(e.target.value))}
                        className="g-range mt-2"
                      />
                    </label>
                  ))}
                </div>

                {livePreviewBacktest ? (
                  <div className="px-6 pb-6">
                    <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 border-y border-[#EEF1F7]">
                      {[
                        {
                          label: "Total return",
                          value: formatSignedPct(livePreviewBacktest.metrics.totalReturnPct),
                          tone: livePreviewBacktest.metrics.totalReturnPct >= 0 ? "text-[#16A34A]" : "text-[#DC2626]",
                        },
                        {
                          label: "Max drawdown",
                          value: `-${livePreviewBacktest.metrics.maxDrawdownPct.toFixed(2)}%`,
                          tone: "text-[#DC2626]",
                        },
                        {
                          label: "Sharpe ratio",
                          value:
                            livePreviewBacktest.metrics.sharpeRatio !== null
                              ? livePreviewBacktest.metrics.sharpeRatio.toFixed(2)
                              : "n/a",
                          tone: "text-[#10172B]",
                        },
                        {
                          label: "Trades at 10 bps",
                          value: String(livePreviewBacktest.metrics.tradeCount),
                          tone: "text-[#10172B]",
                        },
                      ].map((m, idx) => (
                        <div
                          key={m.label}
                          className={`py-4 border-[#EEF1F7] ${idx % 2 === 1 ? "pl-5 border-l" : ""} ${idx === 2 ? "sm:pl-5 sm:border-l" : ""}`}
                        >
                          <div className="text-[11px] text-[#8A94A8]">{m.label}</div>
                          <div className={`mt-1.5 text-[26px] font-mono font-light tracking-[-0.03em] ${m.tone}`}>
                            {m.value}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-5">
                      <EquityCurveChart points={livePreviewBacktest.equityCurve} height={240} />
                    </div>
                  </div>
                ) : (
                  <div className="h-[300px] flex items-center justify-center text-[12px] font-mono text-[#8A94A8] px-6 text-center">
                    {candlesQuery.isError
                      ? "Live market feed temporarily unreachable. Open Strategy Lab to inspect the full workspace."
                      : "Loading real historical BTC/USD candles from Alpaca"}
                  </div>
                )}
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* 02 Compute infrastructure */}
      <section className="relative bg-white overflow-hidden border-t border-[#EEF1F7]">
        <svg
          aria-hidden="true"
          viewBox="0 0 1000 1000"
          className="hidden lg:block pointer-events-none absolute -left-[17vw] bottom-[-6vw] w-[38vw] h-auto"
        >
          <path d={BRINX_MARK_PATH} fill="none" stroke="#91D5FF" strokeOpacity="0.7" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>

        <div className={`relative ${CONTAINER} py-28 lg:py-36`}>
          <Reveal className="grid grid-cols-12 gap-6">
            <div className="col-span-12 lg:col-span-3">
              <SectionIndex index="02" label="Compute infrastructure" />
            </div>
            <div className="col-span-12 lg:col-span-9">
              <h2 className={`${H2} max-w-[820px]`}>Compute without hardware complexity.</h2>
              <p className="mt-7 text-[17px] font-light leading-[1.6] text-[#657187] max-w-[620px]">
                Access an integrated computational environment for financial research, AI inference and quantitative experiments. BRINX manages the underlying execution layer.
              </p>
            </div>
          </Reveal>

          <div className="mt-20 grid grid-cols-12 gap-6">
            <div className="hidden lg:block col-span-3" />
            <div className="col-span-12 lg:col-span-9">
              <div className="grid grid-cols-12 gap-4 pb-3 text-[11px] font-mono text-[#8A94A8]">
                <span className="col-span-1">layer</span>
                <span className="col-span-5 md:col-span-4">capability</span>
                <span className="hidden md:block col-span-5">execution lanes (schematic)</span>
                <span className="col-span-6 md:col-span-2 text-right">state</span>
              </div>
              {[
                { title: "Managed AI inference", desc: "Strategy synthesis, research summaries and grounded explanations.", live: true },
                { title: "Quantitative computation", desc: "Deterministic backtests, Monte Carlo and portfolio analytics.", live: true },
                { title: "Parallel experiment scheduling", desc: "Queued, idempotent jobs with quotes and usage accounting.", live: true },
                { title: "Dedicated GPU execution", desc: "Serverless CUDA workers for large searches and simulations.", live: false },
                { title: "Shared GPU resources", desc: "Tenant-isolated batching of compatible workloads.", live: false },
              ].map((layer, idx) => (
                <Reveal
                  key={layer.title}
                  delayMs={idx * 70}
                  className="grid grid-cols-12 gap-4 items-center py-6 border-t border-[#E7EBF3] group"
                >
                  <span className="col-span-1 text-[12px] font-mono text-[#8A94A8]">{`0${idx + 1}`}</span>
                  <div className="col-span-5 md:col-span-4">
                    <div className={`text-[19px] font-light tracking-[-0.02em] ${layer.live ? "text-[#10172B]" : "text-[#657187]"}`}>
                      {layer.title}
                    </div>
                    <div className="mt-1 text-[13px] text-[#8A94A8] leading-relaxed">{layer.desc}</div>
                  </div>
                  <div className="hidden md:block col-span-5">
                    <ExecutionLane live={layer.live} seed={idx} />
                  </div>
                  <div className="col-span-6 md:col-span-2 flex justify-end">
                    <StatusDot live={layer.live} label={layer.live ? "available" : "planned"} />
                  </div>
                </Reveal>
              ))}
              <div className="border-t border-[#E7EBF3]" />
            </div>
          </div>
        </div>
      </section>

      {/* 03 Strategy Lab */}
      <section className="relative bg-[#F8FAFE] border-t border-[#EEF1F7]">
        <div className={`${CONTAINER} py-28 lg:py-36`}>
          <Reveal className="grid grid-cols-12 gap-6">
            <div className="col-span-12 lg:col-span-3">
              <SectionIndex index="03" label="Strategy Lab" />
            </div>
            <h2 className={`col-span-12 lg:col-span-7 ${H2}`}>Every strategy starts with a hypothesis.</h2>
            <div className="col-span-12 lg:col-span-2 lg:flex lg:justify-end lg:items-end">
              <Link
                to="/app/lab"
                className="group inline-flex items-center gap-2 text-[14px] text-[#2449F5] border-b border-[#2449F5]/30 hover:border-[#2449F5] pb-1"
              >
                Open Strategy Lab
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
              </Link>
            </div>
          </Reveal>

          <div className="relative mt-20">
            <div className="hidden lg:block absolute left-0 right-0 top-[5px] h-px bg-[#D8DEEB]">
              <span className="g-travel absolute -top-[2px] w-[5px] h-[5px] rounded-full bg-[#2449F5]" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-14">
              {[
                {
                  title: "Describe",
                  desc: "Write the idea in plain language. BRINX Intelligence turns it into a validated strategy schema.",
                  visual: (
                    <div className="text-[12px] font-mono leading-relaxed text-[#10172B] bg-white ring-1 ring-[#E7EBF3] rounded-[4px] p-4">
                      <p>
                        Create a momentum strategy for Nvidia and AMD using moving averages and RSI.
                        <span className="inline-block w-[7px] h-[13px] ml-1 align-middle bg-[#2449F5] animate-[g-drift_1.1s_steps(2)_infinite]" />
                      </p>
                    </div>
                  ),
                },
                {
                  title: "Define",
                  desc: "Inspect every rule before it runs. Only allowlisted indicators and operators are accepted.",
                  visual: (
                    <pre className="text-[11px] font-mono leading-[1.7] text-[#657187] bg-white ring-1 ring-[#E7EBF3] rounded-[4px] p-4 overflow-x-auto">
{`ema_12  crosses_above  ema_34
AND
rsi_14  gt             52
exit    next_open`}
                    </pre>
                  ),
                },
                {
                  title: "Test",
                  desc: "Backtest and optimize on chronological splits. The final test period stays untouched.",
                  visual: (
                    <div className="bg-white ring-1 ring-[#E7EBF3] rounded-[4px] p-4">
                      <SplitBar />
                    </div>
                  ),
                },
                {
                  title: "Stress",
                  desc: "Explore risk with seeded Monte Carlo paths, Value at Risk and expected shortfall.",
                  visual: (
                    <div className="bg-white ring-1 ring-[#E7EBF3] rounded-[4px] px-4 pt-3 pb-2">
                      <SchematicFan />
                    </div>
                  ),
                },
              ].map((step, idx) => (
                <Reveal key={step.title} delayMs={idx * 90}>
                  <div className="flex items-center gap-3">
                    <span className="w-[11px] h-[11px] rounded-[2px] border border-[#2449F5] bg-[#F8FAFE]" />
                    <span className="text-[11px] font-mono text-[#8A94A8]">{`step 0${idx + 1}`}</span>
                  </div>
                  <div className="mt-6 text-[28px] font-light tracking-[-0.035em]">{step.title}</div>
                  <p className="mt-2 text-[14px] text-[#657187] leading-relaxed min-h-[66px]">{step.desc}</p>
                  <div className="mt-5 [&>*]:min-h-[104px] [&>*]:flex [&>*]:flex-col [&>*]:justify-center">{step.visual}</div>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 04 Agents */}
      <section className="relative bg-[#061525] text-[#F4F8FF] overflow-hidden">
        <div className="absolute inset-0 g-columns-dark" aria-hidden="true" />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(55%_70%_at_100%_30%,rgba(145,213,255,0.16),transparent_70%)]"
        />
        <div className={`relative ${CONTAINER} py-28 lg:py-36`}>
          <div className="grid grid-cols-12 gap-x-6 gap-y-14 items-start">
            <Reveal className="col-span-12 lg:col-span-5">
              <SectionIndex index="04" label="Agents" tone="dark" />
              <h2 className={`mt-10 ${H2}`}>Give your agent a computational edge.</h2>
              <p className="mt-7 text-[17px] font-light leading-[1.6] text-[#C4E4F9]/75 max-w-[460px]">
                Autonomous agents can access market data, create strategies and execute quantitative research through a unified API.
              </p>

              <dl className="mt-10 max-w-[460px] text-[13px]">
                {[
                  ["Access", "Scoped, hashed API keys"],
                  ["Budgets", "Per-job and daily USDG limits"],
                  ["Protocols", "REST v1, OpenAPI 3.1, MCP"],
                  ["Safety", "Idempotency keys on every job"],
                ].map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[110px_1fr] py-3 border-t border-[#91D5FF]/10">
                    <dt className="font-mono text-[11px] text-[#91D5FF]/55 pt-0.5">{k}</dt>
                    <dd className="text-[#F4F8FF]/90">{v}</dd>
                  </div>
                ))}
              </dl>

              <Link
                to="/agents"
                className="group mt-10 h-11 pl-5 pr-4 bg-[#2449F5] text-[#F4F8FF] hover:bg-[#3557FF] text-[13px] font-medium inline-flex items-center gap-5 rounded-[3px] transition-colors"
              >
                <span>Explore Agent API</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </Reveal>

            <Reveal delayMs={120} className="col-span-12 lg:col-span-7 lg:pl-6">
              <div className="rounded-[6px] bg-[#040D18]/80 ring-1 ring-[#91D5FF]/12 overflow-hidden">
                <div className="flex items-center justify-between px-5 h-12 border-b border-[#91D5FF]/10">
                  <div className="flex items-center gap-5">
                    {(["python", "curl", "mcp"] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setCodeTab(tab)}
                        className={`relative h-12 text-[12px] font-mono cursor-pointer transition-colors ${
                          codeTab === tab ? "text-[#F4F8FF]" : "text-[#91D5FF]/45 hover:text-[#C4E4F9]"
                        }`}
                      >
                        {tab}
                        {codeTab === tab && <span className="absolute left-0 right-0 bottom-0 h-px bg-[#91D5FF]" />}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] font-mono text-[#91D5FF]/45">
                    {codeTab === "python"
                      ? "POST /api/v1/simulations"
                      : codeTab === "curl"
                        ? "POST /api/v1/compute/jobs"
                        : "POST /api/v1/mcp"}
                  </span>
                </div>

                <pre className="px-6 py-6 text-[12.5px] font-mono font-light text-[#C4E4F9] overflow-x-auto leading-[1.75] min-h-[380px]">
                  {codeTab === "python" &&
                    `import requests

resp = requests.post(
    "https://brinx.lol/api/v1/simulations",
    headers={
        "X-API-Key": "gk_live_your_scoped_agent_key",
        "Idempotency-Key": "agent-run-2026-12-17-001",
    },
    json={
        "assets": [
            {"symbol": "BTC/USD", "weight": 0.60},
            {"symbol": "ETH/USD", "weight": 0.40},
        ],
        "initialCapital": 25000,
        "horizonDays": 90,
        "numPaths": 5000,
        "seed": 42,
    },
)
result = resp.json()["data"]["result"]["simulation"]
print("95% VaR loss:", result["var95LossPct"], "%")`}
                  {codeTab === "curl" &&
                    `curl -X POST https://brinx.lol/api/v1/compute/jobs \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: gk_live_your_scoped_agent_key" \\
  -H "Idempotency-Key: job-btc-ema-01" \\
  -d '{
    "operation": "simulate",
    "input": {
      "assets": [{ "symbol": "BTC/USD", "weight": 1.0 }],
      "initialCapital": 10000,
      "horizonDays": 60,
      "numPaths": 2500,
      "seed": 7
    }
  }'`}
                  {codeTab === "mcp" &&
                    `{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "simulate_market",
    "arguments": {
      "assets": [{ "symbol": "SOL/USD", "weight": 1 }],
      "initialCapital": 10000,
      "horizonDays": 90,
      "numPaths": 1000,
      "seed": 42
    }
  }
}`}
                </pre>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* 05 GPU architecture */}
      <section className="relative bg-white">
        <div className={`${CONTAINER} py-28 lg:py-36`}>
          <Reveal className="grid grid-cols-12 gap-6">
            <div className="col-span-12 lg:col-span-3">
              <SectionIndex index="05" label="GPU architecture" />
            </div>
            <div className="col-span-12 lg:col-span-9">
              <h2 className={`${H2} max-w-[760px]`}>Built for parallel intelligence.</h2>
              <p className="mt-7 text-[17px] font-light leading-[1.6] text-[#657187] max-w-[640px]">
                Strategy definitions are independent of the hardware that runs them. Today research runs on Quantitative Compute and Managed AI Inference. Dedicated GPU execution will be enabled once a real provider is connected and tested.
              </p>
            </div>
          </Reveal>

          <div className="mt-20 grid grid-cols-12 gap-6">
            <div className="hidden lg:block col-span-3" />
            <div className="col-span-12 lg:col-span-9 grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-14">
              <Reveal>
                <div className="flex items-center justify-between pb-4 border-b border-[#E7EBF3]">
                  <span className="text-[15px]">Available now</span>
                  <StatusDot live label="Quantitative Compute" />
                </div>
                <ParallelDiagram mode="cpu" />
                <ul className="text-[14px] text-[#10172B]">
                  {[
                    "Deterministic backtesting",
                    "Bounded parameter searches, up to 500 evaluations",
                    "Correlated Monte Carlo, up to 10,000 paths",
                    "Managed AI strategy synthesis and analysis",
                  ].map((t) => (
                    <li key={t} className="py-3 border-t border-[#EEF1F7] first:border-t-0">{t}</li>
                  ))}
                </ul>
              </Reveal>

              <Reveal delayMs={120}>
                <div className="flex items-center justify-between pb-4 border-b border-[#E7EBF3]">
                  <span className="text-[15px] text-[#657187]">On the roadmap</span>
                  <StatusDot live={false} label="GPU Accelerated · planned" />
                </div>
                <ParallelDiagram mode="gpu" />
                <ul className="text-[14px] text-[#657187]">
                  {[
                    "Large parameter searches",
                    "High-volume Monte Carlo simulations",
                    "Neural network training",
                    "Parallel strategy evaluation",
                  ].map((t) => (
                    <li key={t} className="py-3 border-t border-[#EEF1F7] first:border-t-0">{t}</li>
                  ))}
                </ul>
              </Reveal>

              <Reveal className="md:col-span-2 mt-4">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pt-10 border-t border-[#10172B]">
                  <div className="md:col-span-4">
                    <div className="text-[24px] font-light tracking-[-0.03em]">GPU Early Access</div>
                    <p className="mt-2 text-[14px] text-[#657187] leading-relaxed">
                      Tell us what you want to compute. Requests shape which GPU workloads are built first. This is a waitlist, not a purchase.
                    </p>
                  </div>

                  <div className="md:col-span-8">
                    {gpuSubmitted ? (
                      <div className="py-6 text-[15px] text-[#10172B] border-b border-[#2449F5]">
                        Thank you. Your workload request has been recorded.
                      </div>
                    ) : (
                      <form onSubmit={handleGpuEarlyAccess} className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
                        <label className="block">
                          <span className="text-[11px] font-mono text-[#8A94A8]">Desired Workload</span>
                          <input type="text" required value={gpuWorkload} onChange={(e) => setGpuWorkload(e.target.value)} className="g-field" />
                        </label>
                        <label className="block">
                          <span className="text-[11px] font-mono text-[#8A94A8]">Expected Frequency</span>
                          <input type="text" required value={gpuFrequency} onChange={(e) => setGpuFrequency(e.target.value)} className="g-field" />
                        </label>
                        <label className="block">
                          <span className="text-[11px] font-mono text-[#8A94A8]">Required Simulation or Parameter Scale</span>
                          <input type="text" required value={gpuScale} onChange={(e) => setGpuScale(e.target.value)} className="g-field" />
                        </label>
                        <label className="block">
                          <span className="text-[11px] font-mono text-[#8A94A8]">Monthly Compute Budget (USDG)</span>
                          <input type="text" required value={gpuBudget} onChange={(e) => setGpuBudget(e.target.value)} className="g-field font-mono" />
                        </label>
                        <div className="sm:col-span-2">
                          <button
                            type="submit"
                            disabled={gpuSubmitting}
                            className="group h-11 pl-5 pr-4 bg-[#10172B] text-[#F4F8FF] hover:bg-[#2449F5] text-[13px] font-medium inline-flex items-center gap-5 rounded-[3px] cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <span>{gpuSubmitting ? "Recording" : "Register for GPU Early Access"}</span>
                            <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </div>
      </section>

      {/* 06 Pricing */}
      <section className="relative bg-[#F8FAFE] border-t border-[#EEF1F7]">
        <div className={`${CONTAINER} py-28 lg:py-36`}>
          <Reveal className="grid grid-cols-12 gap-6">
            <div className="col-span-12 lg:col-span-3">
              <SectionIndex index="06" label="Pricing" />
            </div>
            <div className="col-span-12 lg:col-span-9">
              <h2 className={`${H2} max-w-[760px]`}>Pay for the research you run.</h2>
              <p className="mt-7 text-[17px] font-light leading-[1.6] text-[#657187] max-w-[620px]">
                Per-experiment pricing in USDG on Robinhood Chain. Free research is available without a wallet payment.
              </p>
            </div>
          </Reveal>

          <div className="mt-20 grid grid-cols-12 gap-6">
            <div className="hidden lg:block col-span-3" />
            <div className="col-span-12 lg:col-span-9">
              {(pricingQuery.data?.tiers ?? []).length === 0 && (
                <div className="py-8 border-t border-[#E1E7F1] text-[13px] font-mono text-[#8A94A8]">
                  {pricingQuery.isError ? "Pricing is temporarily unavailable." : "Loading pricing"}
                </div>
              )}
              {(pricingQuery.data?.tiers ?? []).map((tier, idx) => (
                <Reveal
                  key={tier.id}
                  delayMs={idx * 60}
                  className="group grid grid-cols-12 gap-x-4 gap-y-3 items-baseline py-7 border-t border-[#E1E7F1] last:border-b"
                >
                  <div className="col-span-12 md:col-span-3">
                    <div className={`text-[20px] font-light tracking-[-0.02em] ${tier.available ? "" : "text-[#8A94A8]"}`}>
                      {tier.name}
                    </div>
                    <div className="mt-1 text-[11px] font-mono text-[#8A94A8]">{tier.executionType}</div>
                  </div>
                  <div className="col-span-6 md:col-span-2">
                    <span className={`text-[28px] font-mono font-light tracking-[-0.04em] ${tier.available ? "text-[#10172B]" : "text-[#8A94A8]"}`}>
                      {tier.priceFormatted}
                    </span>
                    {tier.priceFormatted !== "Usage-based" && (
                      <span className="ml-1.5 text-[11px] font-mono text-[#8A94A8]">{tier.currency}</span>
                    )}
                  </div>
                  <div className="col-span-12 md:col-span-5 text-[13px] text-[#657187] leading-relaxed">
                    {tier.features.join(" · ")}
                  </div>
                  <div className="col-span-6 md:col-span-2 flex md:justify-end row-start-2 md:row-start-auto col-start-7 md:col-start-auto">
                    {tier.available ? (
                      <Link
                        to="/app/lab"
                        className="inline-flex items-center gap-1.5 text-[13px] text-[#2449F5] hover:gap-2.5 transition-all"
                      >
                        Open workspace <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <span className="text-[12px] font-mono text-[#8A94A8]">planned · not purchasable</span>
                    )}
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="relative overflow-hidden bg-white border-t border-[#EEF1F7]">
        <div aria-hidden="true" className="absolute inset-0 g-glow-beam" />
        <div aria-hidden="true" className="absolute inset-0 g-columns" />
        <div className={`relative ${CONTAINER} py-32 lg:py-44`}>
          <Reveal>
            <div className="text-[11px] font-mono tracking-[0.18em] text-[#657187]">MARKETS / COMPUTE / AGENTS</div>
            <h2 className="mt-8 text-[clamp(48px,8vw,128px)] font-light leading-[0.92] tracking-[-0.06em] max-w-[1100px]">
              Ideas are cheap. Test them.
            </h2>
            <div className="mt-12 flex flex-wrap items-center gap-x-8 gap-y-4">
              <Link
                to="/app"
                onClick={() => trackProductEvent("launch_app_clicked", { source: "final_cta" })}
                className="group h-12 pl-5 pr-4 bg-[#2449F5] text-[#F4F8FF] hover:bg-[#1D3DE0] text-[14px] font-medium inline-flex items-center gap-6 rounded-[3px] transition-colors"
              >
                <span>Launch BRINX</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </Link>
              <Link
                to="/docs"
                className="group inline-flex items-center gap-2 text-[14px] text-[#10172B] border-b border-[#10172B]/25 hover:border-[#10172B] pb-1"
              >
                Read Documentation
                <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      <PublicFooter />
    </div>
  );
}
