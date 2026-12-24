import React from "react";

export function Button({
  children,
  variant = "primary",
  size = "md",
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "frost" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}) {
  const base =
    "inline-flex items-center justify-center gap-2 font-medium tracking-[-0.005em] transition-colors duration-150 rounded-[3px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed";

  const sizes = {
    sm: "h-8 px-3 text-xs",
    md: "h-9 px-4 text-[13px]",
    lg: "h-11 px-5 text-sm",
  }[size];

  const variants = {
    primary: "bg-[#2449F5] text-[#F4F8FF] hover:bg-[#1D3DE0] border border-[#2449F5]",
    secondary:
      "bg-white text-[#10172B] hover:border-[#2449F5] hover:text-[#2449F5] border border-[#D8DEEB]",
    frost: "bg-[#F4F8FF] text-[#061525] hover:bg-white border border-[#F4F8FF]",
    ghost: "bg-transparent text-[#657187] hover:text-[#2449F5]",
    danger: "bg-white text-[#DC2626] hover:bg-[#DC2626] hover:text-white border border-[#DC2626]/40",
  }[variant];

  return (
    <button className={`${base} ${sizes} ${variants} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Panel({
  children,
  className = "",
  title,
  subtitle,
  rightSlot,
}: {
  children: React.ReactNode;
  className?: string;
  title?: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
}) {
  return (
    <section className={`bg-white border border-[#E7EBF3] rounded-[6px] ${className}`}>
      {(title || rightSlot) && (
        <header className="flex flex-wrap items-start justify-between gap-2 px-5 pt-4 pb-1">
          <div>
            {title && (
              <h2 className="text-[14px] font-medium text-[#10172B] tracking-[-0.01em]">
                {title}
              </h2>
            )}
            {subtitle && <p className="text-xs text-[#8A94A8] mt-0.5">{subtitle}</p>}
          </div>
          {rightSlot && <div>{rightSlot}</div>}
        </header>
      )}
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

export function MetricTile({
  label,
  value,
  subValue,
  tone = "neutral",
}: {
  label: string;
  value: string;
  subValue?: string;
  tone?: "neutral" | "positive" | "negative" | "cobalt";
}) {
  const valueColor =
    tone === "positive"
      ? "text-[#16A34A]"
      : tone === "negative"
        ? "text-[#DC2626]"
        : tone === "cobalt"
          ? "text-[#2449F5]"
          : "text-[#10172B]";

  return (
    <div className="bg-white border border-[#E7EBF3] rounded-[6px] px-4 py-3.5">
      <div className="text-[12px] text-[#8A94A8]">{label}</div>
      <div
        className={`mt-2 text-[20px] leading-[1.15] font-mono font-light tracking-[-0.02em] tabular-nums ${valueColor}`}
      >
        {value}
      </div>
      {subValue && <div className="mt-2 text-[11px] text-[#8A94A8] font-mono">{subValue}</div>}
    </div>
  );
}

export function StatusBadge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "positive" | "negative" | "cobalt" | "warning";
}) {
  const styles = {
    neutral: "text-[#657187] bg-[#F1F4F9]",
    positive: "text-[#16A34A] bg-[#16A34A]/8",
    negative: "text-[#DC2626] bg-[#DC2626]/8",
    cobalt: "text-[#2449F5] bg-[#2449F5]/8",
    warning: "text-[#92400E] bg-[#FEF3C7]/80",
  }[tone];

  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 text-[11px] font-mono rounded-[2px] ${styles}`}
    >
      {label}
    </span>
  );
}
