import React from "react";

export const BRINX_MARK_PATH =
  "M0 0H1000V300M300 300V700H1000M0 700H1000V1000H0 Z";

// Legacy alias for backwards compatibility
export const GIRNT_MARK_PATH = BRINX_MARK_PATH;

export interface BrinxMarkProps {
  size?: number;
  color?: string;
  className?: string;
}

// Legacy alias for consistency
export type GirntMarkProps = BrinxMarkProps;

export function BrinxMark({
  size = 26,
  color = "currentColor",
  className = "",
}: BrinxMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1000 1000"
      width={size}
      height={size}
      fill={color}
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <g>
        {/* Angular geometric emblem - overlapping diamond cross */}
        <polygon points="500,0 1000,500 500,1000 0,500" />
        <rect x="250" y="250" width="500" height="500" />
      </g>
    </svg>
  );
}

// Legacy alias for backwards compatibility
export const GirntMark = BrinxMark;

export interface BrinxWordmarkProps {
  markSize?: number;
  variant?: "dark-bg" | "light-bg" | "cobalt";
  className?: string;
}

// Legacy alias for consistency
export type GirntWordmarkProps = BrinxWordmarkProps;

export function BrinxWordmark({
  markSize = 26,
  variant = "light-bg",
  className = "",
}: BrinxWordmarkProps) {
  const markColor =
    variant === "dark-bg"
      ? "#F4F8FF"
      : variant === "cobalt"
        ? "#2449F5"
        : "#10172B";

  const textClass =
    variant === "dark-bg" ? "text-[#F4F8FF]" : "text-[#10172B]";

  return (
    <span className={`inline-flex items-center gap-2 select-none ${className}`}>
      <BrinxMark size={markSize} color={markColor} />
      <span
        className={`text-[21px] font-medium tracking-[-0.04em] leading-none ${textClass}`}
      >
        BRINX
      </span>
    </span>
  );
}

// Legacy alias for backwards compatibility
export const GirntWordmark = BrinxWordmark;
