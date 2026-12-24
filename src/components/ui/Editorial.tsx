import React, { useEffect, useRef, useState } from "react";

export function Reveal({
  children,
  className = "",
  delayMs = 0,
  as: Tag = "div",
}: {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  as?: "div" | "section" | "li";
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(
    () => typeof window === "undefined" || typeof window.IntersectionObserver === "undefined"
  );

  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <Tag
      ref={ref as React.Ref<never>}
      data-visible={visible ? "true" : "false"}
      style={delayMs ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`g-reveal ${className}`}
    >
      {children}
    </Tag>
  );
}

export function SectionIndex({
  index,
  label,
  tone = "light",
}: {
  index: string;
  label: string;
  tone?: "light" | "dark";
}) {
  const muted = tone === "dark" ? "text-[#91D5FF]/60" : "text-[#8A94A8]";
  const strong = tone === "dark" ? "text-[#F4F8FF]" : "text-[#10172B]";
  const rule = tone === "dark" ? "bg-[#91D5FF]/25" : "bg-[#C9D2E3]";
  return (
    <div className="flex items-center gap-3 text-[12px] font-mono">
      <span className={strong}>{index}</span>
      <span className={`h-px w-8 ${rule}`} />
      <span className={muted}>{label}</span>
    </div>
  );
}

const DECODE_GLYPHS = "01<>/=+*#:.";

/**
 * Mono label that resolves left to right out of scrambled glyphs.
 * Screen readers always get the final text; reduced motion shows it immediately.
 */
export function DecodeText({
  text,
  delayMs = 0,
  durationMs = 1100,
  className = "",
}: {
  text: string;
  delayMs?: number;
  durationMs?: number;
  className?: string;
}) {
  const [output, setOutput] = useState(() =>
    typeof window === "undefined" || typeof window.requestAnimationFrame !== "function" ? text : ""
  );

  useEffect(() => {
    if (typeof window.requestAnimationFrame !== "function") return;
    if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setOutput(text);
      return;
    }
    let frame = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      if (start === null) start = now;
      const p = Math.min(1, Math.max(0, (now - start - delayMs) / durationMs));
      const resolved = Math.floor(p * text.length);
      const front = p > 0 ? Math.min(text.length, resolved + 6) : 0;
      let next = "";
      for (let i = 0; i < front; i++) {
        const ch = text[i];
        next += i < resolved || ch === " " ? ch : DECODE_GLYPHS[Math.floor(Math.random() * DECODE_GLYPHS.length)];
      }
      setOutput(next);
      if (p < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [text, delayMs, durationMs]);

  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{output || "\u00A0"}</span>
    </span>
  );
}

export function StatusDot({ live, label }: { live: boolean; label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-[11px] font-mono">
      <span className="relative inline-flex w-1.5 h-1.5">
        {live && (
          <span className="absolute inset-0 rounded-full bg-[#2449F5] animate-[g-drift_2.4s_ease-in-out_infinite]" />
        )}
        <span
          className={`relative inline-flex w-1.5 h-1.5 rounded-full ${
            live ? "bg-[#2449F5]" : "border border-[#8A94A8]"
          }`}
        />
      </span>
      {label && <span className={live ? "text-[#2449F5]" : "text-[#8A94A8]"}>{label}</span>}
    </span>
  );
}
