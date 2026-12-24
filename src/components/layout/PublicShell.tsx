import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { BrinxWordmark } from "@/components/brand/GirntLogo";
import { trackProductEvent } from "@/lib/api";

const NAV_ITEMS = [
  { label: "Markets", to: "/markets" },
  { label: "Marketplace", to: "/marketplace" },
  { label: "Strategy Lab", to: "/app/lab" },
  { label: "Compute", to: "/compute" },
  { label: "Agents", to: "/agents" },
  { label: "$BRNX", to: "/token" },
  { label: "Documentation", to: "/docs" },
];

export function PublicNavbar({ transparent = false }: { transparent?: boolean }) {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const dark = transparent;

  return (
    <header
      className={`w-full z-30 ${dark
        ? "relative bg-transparent text-[#F4F8FF]"
        : "sticky top-0 bg-[#F8FAFE]/85 backdrop-blur-md text-[#10172B] border-b border-[#E7EBF3]"
        }`}
    >
      <div className="max-w-[1440px] mx-auto px-5 sm:px-10 h-[68px] flex items-center justify-between gap-6">
        <Link to="/" aria-label="BRINX Home" className="shrink-0">
          <BrinxWordmark variant={dark ? "dark-bg" : "light-bg"} markSize={22} />
        </Link>

        <nav
          aria-label="Primary Navigation"
          className={`hidden lg:flex items-center gap-1 px-1.5 h-10 rounded-[4px] ${dark ? "bg-[#F4F8FF]/[0.04] ring-1 ring-[#91D5FF]/15" : ""
            }`}
        >
          {NAV_ITEMS.map((item) => {
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`relative px-4 h-8 inline-flex items-center text-[13px] rounded-[3px] transition-colors ${dark
                  ? active
                    ? "text-[#F4F8FF] bg-[#F4F8FF]/[0.07]"
                    : "text-[#C4E4F9]/70 hover:text-[#F4F8FF]"
                  : active
                    ? "text-[#2449F5]"
                    : "text-[#657187] hover:text-[#10172B]"
                  }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden lg:flex items-center gap-2.5">
          <Link
            to="/app"
            onClick={() => trackProductEvent("launch_app_clicked", { source: "navbar" })}
            className={`group h-9 pl-4 pr-3 text-[13px] font-medium inline-flex items-center gap-3 rounded-[3px] transition-colors ${dark
              ? "bg-[#F4F8FF] text-[#061525] hover:bg-white"
              : "bg-[#10172B] text-[#F4F8FF] hover:bg-[#2449F5]"
              }`}
          >
            <span>Launch App</span>
            <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label="Toggle Menu"
          className={`lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-[3px] ${dark ? "ring-1 ring-[#91D5FF]/25 text-[#F4F8FF]" : "ring-1 ring-[#D8DEEB] text-[#10172B]"
            }`}
        >
          {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </button>
      </div>

      {mobileOpen && (
        <div
          className={`lg:hidden px-5 pb-5 pt-1 ${dark ? "bg-[#061525]/95 backdrop-blur-md" : "bg-[#F8FAFE]"
            }`}
        >
          {NAV_ITEMS.map((item, idx) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={`flex items-baseline gap-4 py-3 text-[22px] font-light tracking-[-0.02em] border-b ${dark ? "text-[#F4F8FF] border-[#91D5FF]/10" : "text-[#10172B] border-[#E7EBF3]"
                }`}
            >
              <span className="text-[11px] font-mono text-[#8A94A8]">{`0${idx + 1}`}</span>
              {item.label}
            </Link>
          ))}
          <Link
            to="/app"
            onClick={() => {
              setMobileOpen(false);
              trackProductEvent("launch_app_clicked", { source: "mobile_nav" });
            }}
            className="mt-5 bg-[#2449F5] w-full h-11 text-[#F4F8FF] text-sm font-medium inline-flex items-center justify-center gap-2 rounded-[3px]"
          >
            <span>Launch App</span>
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>
      )}
    </header>
  );
}

function FooterColumn({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[12px] font-mono text-[#8A94A8]">{title}</div>
      <ul className="mt-4 space-y-2.5 text-[14px] text-[#10172B]">{children}</ul>
    </div>
  );
}

const footerLink = "hover:text-[#2449F5] transition-colors";

export function PublicFooter() {
  const socialX = "https://x.com/Brinx_AI";
  const socialGithub = "https://github.com/BrinxCompute/brinxai";

  return (
    <footer className="relative bg-[#F4F8FF] text-[#10172B] border-t border-[#E7EBF3] overflow-hidden">
      <div className="relative max-w-[1440px] mx-auto px-5 sm:px-10 pt-16 pb-10">
        <div className="grid grid-cols-2 md:grid-cols-12 gap-10">
          <div className="col-span-2 md:col-span-4 space-y-5">
            <BrinxWordmark variant="light-bg" markSize={22} />
            <p className="text-[15px] font-light text-[#657187] max-w-xs leading-relaxed">
              The compute layer for trading intelligence.
            </p>
            <p className="text-[11px] font-mono text-[#8A94A8] max-w-xs leading-relaxed">
              Native Robinhood Chain token: $BRNX coming soon. Free Research and USDG pay-per-job remain open without holding tokens.
            </p>
          </div>

          <div className="md:col-span-2">
            <FooterColumn title="Product">
              <li><Link to="/app" className={footerLink}>Product</Link></li>
              <li><Link to="/markets" className={footerLink}>Markets</Link></li>
              <li><Link to="/marketplace" className={footerLink}>Strategy Marketplace</Link></li>
              <li><Link to="/compute" className={footerLink}>Compute</Link></li>
              <li><Link to="/agents" className={footerLink}>Agents</Link></li>
              <li><Link to="/token" className={footerLink}>Token ($BRNX)</Link></li>
              <li><Link to="/pricing" className={footerLink}>Pricing</Link></li>
            </FooterColumn>
          </div>

          <div className="md:col-span-3">
            <FooterColumn title="Developers">
              <li><Link to="/docs" className={footerLink}>Documentation</Link></li>
              <li><Link to="/docs/api" className={footerLink}>API Reference</Link></li>
              <li><Link to="/status" className={footerLink}>Status</Link></li>
              <li><Link to="/changelog" className={footerLink}>Changelog</Link></li>
              <li><a href="/feed.xml" className={footerLink}>Atom Feed</a></li>
              <li><a href="/openapi.json" className={footerLink}>OpenAPI 3.1</a></li>
            </FooterColumn>
          </div>

          <div className="md:col-span-3">
            <FooterColumn title="Legal and community">
              <li><Link to="/terms" className={footerLink}>Terms</Link></li>
              <li><Link to="/privacy" className={footerLink}>Privacy</Link></li>
              <li><Link to="/risk" className={footerLink}>Risk Disclosure</Link></li>
              {socialX && (
                <li>
                  <a href={socialX} target="_blank" rel="noopener noreferrer" className={footerLink}>
                    X
                  </a>
                </li>
              )}
              {socialGithub && (
                <li>
                  <a href={socialGithub} target="_blank" rel="noopener noreferrer" className={footerLink}>
                    GitHub
                  </a>
                </li>
              )}
            </FooterColumn>
          </div>
        </div>

        <div className="mt-16 pt-6 border-t border-[#E1E7F1] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[11px] text-[#8A94A8] font-mono">
          <span>BRINX · Markets / Compute / Agents</span>
          <span>Historical and simulated results are not financial advice or a guarantee of returns.</span>
        </div>
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none select-none -mb-[0.24em] px-3 text-[clamp(120px,27vw,420px)] font-light leading-[0.8] tracking-[-0.07em] text-transparent [-webkit-text-stroke:1px_#C4E4F9]"
      >
        brinx
      </div>
    </footer>
  );
}

export function PublicShell({
  children,
  darkBody = false,
}: {
  children: React.ReactNode;
  darkBody?: boolean;
}) {
  return (
    <div
      className={`min-h-screen flex flex-col ${darkBody ? "bg-[#061525] text-[#F4F8FF]" : "bg-[#F8FAFE] text-[#10172B]"
        }`}
    >
      <PublicNavbar />
      <main className="flex-1">{children}</main>
      <PublicFooter />
    </div>
  );
}
