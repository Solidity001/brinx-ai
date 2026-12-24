import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { ArrowRight } from "lucide-react";
import { PublicFooter, PublicNavbar } from "@/components/layout/PublicShell";
import { LightTokenCard } from "@/components/token/TokenContractBar";
import { Reveal, SectionIndex } from "@/components/ui/Editorial";
import { apiFetch } from "@/lib/api";
import {
  GRNT_HOLDER_TIERS,
  TOKEN_CHAIN_ID,
  TOKEN_CHAIN_NAME,
  TOKEN_SYMBOL,
  TOKEN_TICKER,
  type HolderTierSpec,
} from "@/lib/token";

const CONTAINER = "max-w-[1440px] mx-auto px-5 sm:px-10";

export function TokenPage() {
  const { address } = useAccount();
  const [heldIndex, setHeldIndex] = useState(2);
  const [monthlyJobs, setMonthlyJobs] = useState(40);

  const liveWalletTierQuery = useQuery({
    queryKey: ["public-token-page-tier", address],
    queryFn: () =>
      apiFetch<{
        balanceGrnt: number;
        balanceFormatted: string;
        tier: HolderTierSpec;
        nextTier: { name: string; tokensNeeded: number } | null;
        dailyRunsUsed: number;
        dailyRunsLimit: number | null;
      }>(`/api/v1/token/tier?address=${encodeURIComponent(address!)}`),
    enabled: Boolean(address),
  });

  const selectedTier = GRNT_HOLDER_TIERS[heldIndex] ?? GRNT_HOLDER_TIERS[0]!;
  const estimate = useMemo(() => {
    const baseJobUsdg = 1.99;
    const baseline = monthlyJobs * baseJobUsdg;
    const discounted = baseline * (1 - selectedTier.discountPct / 100);
    const saved = Math.max(0, baseline - discounted);
    return {
      baseline: baseline.toFixed(2),
      discounted: discounted.toFixed(2),
      saved: saved.toFixed(2),
    };
  }, [monthlyJobs, selectedTier.discountPct]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFE] text-[#10172B]">
      <PublicNavbar />

      <main className="flex-1">
        <section className="relative border-b border-[#E7EBF3] overflow-hidden">
          <div aria-hidden="true" className="absolute inset-0 g-columns" />
          <div className={`relative ${CONTAINER} pt-16 pb-20 lg:pt-24 lg:pb-24`}>
            <SectionIndex index="01" label={`${TOKEN_TICKER} Token Utility`} />
            <h1 className="mt-8 text-[clamp(38px,5.4vw,76px)] font-light leading-[1.02] tracking-[-0.045em] max-w-[920px]">
              Hold to unlock quantitative compute capacity.
            </h1>
            <p className="mt-5 text-[16px] sm:text-[18px] font-light text-[#657187] max-w-[660px] leading-relaxed">
              {TOKEN_TICKER} lives natively on {TOKEN_CHAIN_NAME} (Chain ID {TOKEN_CHAIN_ID}). Holding{" "}
              {TOKEN_SYMBOL} in a verified EVM wallet unlocks higher daily quotas, deeper simulation ceilings,
              and reduced compute rates with zero staking locks and zero token custody.
            </p>

            <div className="mt-10 max-w-[920px] space-y-4">
              <LightTokenCard />
              {address && liveWalletTierQuery.data && (
                <div className="rounded-[5px] bg-[#EEF3FF] ring-1 ring-[#C8D6FF] px-5 py-4 flex flex-wrap items-center justify-between gap-4 text-[13px]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-[3px] bg-[#2449F5] text-[#F4F8FF] font-mono text-[11px]">
                      LIVE WALLET TIER: {liveWalletTierQuery.data.tier.name.toUpperCase()}
                    </span>
                    <span className="font-mono text-[#10172B]">
                      Balance: {liveWalletTierQuery.data.balanceFormatted}
                    </span>
                    <span className="font-mono text-[#657187]">
                      · Daily runs:{" "}
                      {liveWalletTierQuery.data.dailyRunsLimit === null
                        ? `${liveWalletTierQuery.data.dailyRunsUsed} / Unlimited`
                        : `${liveWalletTierQuery.data.dailyRunsUsed} / ${liveWalletTierQuery.data.dailyRunsLimit}`}
                    </span>
                  </div>
                  {liveWalletTierQuery.data.nextTier && (
                    <span className="font-mono text-[12px] text-[#2449F5]">
                      +{liveWalletTierQuery.data.nextTier.tokensNeeded.toLocaleString("en-US")} BRNX to{" "}
                      {liveWalletTierQuery.data.nextTier.name}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="border-b border-[#E7EBF3]">
          <div className={`${CONTAINER} py-20 lg:py-28`}>
            <Reveal>
              <SectionIndex index="02" label="Access Tiers" />
              <div className="mt-8 flex flex-wrap items-end justify-between gap-6">
                <h2 className="text-[clamp(30px,4vw,54px)] font-light leading-[1.05] tracking-[-0.04em] max-w-[700px]">
                  Four live wallet tiers, verified directly onchain.
                </h2>
                <p className="text-[13px] font-mono text-[#657187] max-w-[380px]">
                  Balances are checked live on {TOKEN_CHAIN_NAME} at execution time. Tokens never leave your wallet.
                </p>
              </div>
            </Reveal>

            <div className="mt-14 border-t border-[#E1E7F1]">
              {GRNT_HOLDER_TIERS.map((tier, idx) => {
                const isActiveWalletTier = liveWalletTierQuery.data?.tier.id === tier.id;
                return (
                  <Reveal
                    key={tier.id}
                    delayMs={idx * 50}
                    className={`grid grid-cols-12 gap-x-6 gap-y-3 items-baseline py-7 border-b border-[#E1E7F1] ${
                      isActiveWalletTier ? "bg-[#EEF3FF]/65 px-4 -mx-4 rounded-[4px]" : ""
                    }`}
                  >
                    <div className="col-span-12 md:col-span-3">
                      <div className="flex items-center gap-2.5">
                        <span className="text-[22px] font-light tracking-[-0.025em]">{tier.name}</span>
                        {isActiveWalletTier && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-[3px] bg-[#2449F5] text-[#F4F8FF]">
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-[12px] font-mono text-[#2449F5]">{tier.minFormatted}</div>
                    </div>
                    <div className="col-span-12 sm:col-span-6 md:col-span-4 text-[12px] font-mono text-[#10172B]">
                      {tier.dailyRunsLabel} · {tier.maxBarsLabel} · {tier.maxEvalsLabel} · {tier.maxPathsLabel}
                    </div>
                    <div className="col-span-12 sm:col-span-6 md:col-span-5 text-[14px] text-[#657187] leading-relaxed">
                      {tier.perks}
                    </div>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section className="bg-white">
          <div className={`${CONTAINER} py-20 lg:py-28`}>
            <div className="grid grid-cols-12 gap-10 items-start">
              <Reveal className="col-span-12 lg:col-span-5">
                <SectionIndex index="03" label="Compute Estimator" />
                <h2 className="mt-8 text-[clamp(28px,3.6vw,48px)] font-light leading-[1.06] tracking-[-0.04em]">
                  Estimate holder compute savings.
                </h2>
                <p className="mt-4 text-[15px] font-light text-[#657187] leading-relaxed">
                  Model how wallet balance affects monthly Advanced Compute workloads across backtests, parameter sweeps, and Monte Carlo runs.
                </p>

                <div className="mt-8">
                  <Link
                    to="/app/lab"
                    className="group inline-flex items-center gap-3 h-11 px-5 rounded-[3px] bg-[#2449F5] hover:bg-[#1D3DE0] text-[#F4F8FF] text-[13px] font-medium transition-colors"
                  >
                    <span>Open Strategy Lab</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                  </Link>
                </div>
              </Reveal>

              <Reveal delayMs={80} className="col-span-12 lg:col-span-7">
                <div className="rounded-[6px] bg-[#F8FAFE] ring-1 ring-[#E4E9F2] p-6 sm:p-8 space-y-7">
                  <div>
                    <div className="flex justify-between text-[12px] font-mono">
                      <span className="text-[#657187]">WALLET TIER</span>
                      <span className="text-[#10172B]">
                        {selectedTier.name} ({selectedTier.minFormatted})
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={GRNT_HOLDER_TIERS.length - 1}
                      step={1}
                      value={heldIndex}
                      onChange={(e) => setHeldIndex(Number(e.target.value))}
                      className="g-range mt-3 w-full"
                      aria-label="Select holder tier"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[12px] font-mono">
                      <span className="text-[#657187]">MONTHLY ADVANCED JOBS</span>
                      <span className="text-[#10172B]">{monthlyJobs} runs / month</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={200}
                      step={5}
                      value={monthlyJobs}
                      onChange={(e) => setMonthlyJobs(Number(e.target.value))}
                      className="g-range mt-3 w-full"
                      aria-label="Monthly compute jobs"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#E4E9F2]">
                    <div>
                      <div className="text-[11px] font-mono text-[#8A94A8]">STANDARD COST</div>
                      <div className="mt-1 text-[24px] font-mono font-light text-[#657187]">
                        {estimate.baseline} USDG
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-mono text-[#8A94A8]">HOLDER COST</div>
                      <div className="mt-1 text-[24px] font-mono font-light text-[#10172B]">
                        {estimate.discounted} USDG
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-mono text-[#8A94A8]">MONTHLY REDUCTION</div>
                      <div className="mt-1 text-[24px] font-mono font-light text-[#2449F5]">
                        {estimate.saved} USDG ({selectedTier.discountPct}%)
                      </div>
                    </div>
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
