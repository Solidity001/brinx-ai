import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Check, Copy } from "lucide-react";
import {
  TOKEN_CHAIN_ID,
  TOKEN_CHAIN_NAME,
  TOKEN_TICKER,
  getActiveTokenCa,
  getBuyOnPonsUrl,
  getExplorerTokenUrl,
} from "@/lib/token";

export function CopyCaButton({
  ca,
  tone = "dark",
}: {
  ca: string;
  tone?: "dark" | "light";
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!ca) return;
    try {
      await navigator.clipboard.writeText(ca);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[3px] text-[11px] font-mono transition-colors cursor-pointer shrink-0 ${
        tone === "dark"
          ? "bg-[#F4F8FF]/10 hover:bg-[#F4F8FF]/18 text-[#F4F8FF] ring-1 ring-[#91D5FF]/20"
          : "bg-[#F4F8FF] hover:bg-[#E8F0FF] text-[#10172B] ring-1 ring-[#D8DEEB]"
      }`}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-[#2449F5]" /> : <Copy className="w-3.5 h-3.5 opacity-75" />}
      <span>{copied ? "Copied" : "Copy CA"}</span>
    </button>
  );
}

export function HeroTokenSlot() {
  const ca = getActiveTokenCa();
  const buyUrl = getBuyOnPonsUrl(ca);
  const explorerUrl = getExplorerTokenUrl(ca);

  if (!ca) {
    return (
      <div className="mt-7 inline-flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 rounded-[4px] bg-[#040D18]/70 ring-1 ring-[#91D5FF]/16 backdrop-blur-sm text-[12px] font-mono">
        <span className="inline-flex items-center gap-2 text-[#F4F8FF]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#91D5FF] animate-pulse" />
          <span>{TOKEN_TICKER}</span>
        </span>
        <span className="text-[#91D5FF]/55">
          {TOKEN_CHAIN_NAME} ({TOKEN_CHAIN_ID})
        </span>
        <span className="px-2 py-0.5 rounded-[2px] bg-[#91D5FF]/10 text-[#91D5FF] text-[11px]">
          Launching soon
        </span>
        <Link
          to="/token"
          className="inline-flex items-center gap-1 text-[#F4F8FF]/90 hover:text-white transition-colors"
        >
          <span>Token utility</span>
          <ArrowRight className="w-3 h-3 text-[#91D5FF]" />
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-7 max-w-[760px] rounded-[4px] bg-[#040D18]/82 ring-1 ring-[#91D5FF]/22 backdrop-blur-md p-3.5 sm:px-4 sm:py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center gap-2 text-[12px] font-mono text-[#F4F8FF] shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#7EE2A8]" />
            <span>{TOKEN_TICKER}</span>
          </span>
          <span className="text-[11px] font-mono text-[#91D5FF]/55 shrink-0">CA</span>
          <span className="text-[12px] font-mono text-[#F4F8FF] select-all break-all">{ca}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <CopyCaButton ca={ca} tone="dark" />
          <a
            href={buyUrl}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[3px] bg-[#2449F5] hover:bg-[#3557FF] text-[#F4F8FF] text-[12px] font-medium transition-colors"
          >
            <span>Buy on Pons</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
          <a
            href={explorerUrl}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[3px] text-[11px] font-mono text-[#91D5FF] hover:text-[#F4F8FF] transition-colors"
          >
            <span>Blockscout</span>
            <ArrowUpRight className="w-3 h-3" />
          </a>
        </div>
      </div>
    </div>
  );
}

export function LightTokenCard() {
  const ca = getActiveTokenCa();
  const buyUrl = getBuyOnPonsUrl(ca);
  const explorerUrl = getExplorerTokenUrl(ca);

  return (
    <div className="bg-white rounded-[6px] ring-1 ring-[#E4E9F2] p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#EEF1F7]">
        <div>
          <div className="flex items-center gap-2.5 text-[12px] font-mono text-[#657187]">
            <span className={`w-2 h-2 rounded-full ${ca ? "bg-[#159960]" : "bg-[#2449F5]"}`} />
            <span>
              {TOKEN_TICKER} · {TOKEN_CHAIN_NAME} (Chain ID {TOKEN_CHAIN_ID})
            </span>
          </div>
          <div className="mt-2 text-[22px] font-light tracking-[-0.03em] text-[#10172B]">
            {ca ? "Official Contract Address" : "Contract Launching Soon on Pons"}
          </div>
        </div>

        {ca ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={buyUrl}
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-2 h-10 px-4 rounded-[3px] bg-[#2449F5] hover:bg-[#1D3DE0] text-[#F4F8FF] text-[13px] font-medium transition-colors"
            >
              <span>Buy on Pons</span>
              <ArrowUpRight className="w-4 h-4" />
            </a>
            <a
              href={explorerUrl}
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[3px] ring-1 ring-[#D8DEEB] hover:ring-[#2449F5] text-[#10172B] text-[12px] font-mono transition-colors"
            >
              <span>Blockscout</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#2449F5]" />
            </a>
          </div>
        ) : (
          <span className="inline-flex items-center h-9 px-3.5 rounded-[3px] bg-[#F4F8FF] ring-1 ring-[#D8DEEB] text-[12px] font-mono text-[#2449F5]">
            Launching soon
          </span>
        )}
      </div>

      <div className="pt-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] font-mono text-[#8A94A8]">CONTRACT ADDRESS (CA)</div>
          {ca ? (
            <div className="mt-1.5 text-[14px] font-mono text-[#10172B] select-all break-all">{ca}</div>
          ) : (
            <div className="mt-1.5 text-[13px] font-mono text-[#657187]">
              Not yet deployed. Never interact with unverified contracts claiming to be {TOKEN_TICKER}.
            </div>
          )}
        </div>
        {ca && <CopyCaButton ca={ca} tone="light" />}
      </div>
    </div>
  );
}
