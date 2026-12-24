import React from "react";
import { Link } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { getBuyOnPonsUrl, TOKEN_TICKER } from "@/lib/token";

export function TierErrorBanner({
  message,
  className = "",
}: {
  message: string | null;
  className?: string;
}) {
  if (!message) return null;

  const isTierRelated = /\b(grnt|tier)\b/i.test(message);
  const ponsUrl = getBuyOnPonsUrl();

  if (isTierRelated) {
    return (
      <div
        className={`p-3 bg-[#EEF3FF] border border-[#2449F5]/40 rounded-[3px] text-xs text-[#10172B] space-y-2 ${className}`}
      >
        <div className="leading-relaxed">{message}</div>
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Link
            to="/token"
            className="inline-flex items-center h-7 px-2.5 bg-white border border-[#C8D6FF] hover:border-[#2449F5] rounded-[3px] font-mono text-[11px] text-[#2449F5]"
          >
            View {TOKEN_TICKER} Tiers
          </Link>
          {ponsUrl && (
            <a
              href={ponsUrl}
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 h-7 px-2.5 bg-[#2449F5] hover:bg-[#1D3DE0] text-[#F4F8FF] rounded-[3px] font-medium text-[11px]"
            >
              <span>Buy {TOKEN_TICKER} on Pons</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`p-2.5 bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-[3px] text-xs text-[#DC2626] ${className}`}
    >
      {message}
    </div>
  );
}
