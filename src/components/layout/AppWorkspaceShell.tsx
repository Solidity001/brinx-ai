import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  Briefcase,
  Cpu,
  FileCode2,
  FlaskConical,
  FolderKanban,
  Gauge,
  LayoutDashboard,
  Menu,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  Sun,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import { GirntWordmark } from "@/components/brand/GirntLogo";
import { WalletAuthControl } from "@/features/wallet/WalletAuthControl";
import { apiFetch } from "@/lib/api";
import { formatUsdgMinor } from "@/lib/format";
import { formatGrntCompact } from "@/lib/token";
import { useWorkspaceStore } from "@/lib/store";

interface NavSection {
  heading: string;
  items: Array<{
    label: string;
    to: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const SIDEBAR_SECTIONS: NavSection[] = [
  {
    heading: "Workspace",
    items: [
      { label: "Overview", to: "/app", icon: LayoutDashboard },
      { label: "Markets", to: "/markets", icon: BarChart3 },
      { label: "Marketplace", to: "/marketplace", icon: Gauge },
      { label: "Strategy Lab", to: "/app/lab", icon: FlaskConical },
      { label: "My Strategies", to: "/app/strategies", icon: FolderKanban },
    ],
  },
  {
    heading: "Research",
    items: [
      { label: "Backtesting", to: "/app/backtest", icon: TrendingUp },
      { label: "Optimizer", to: "/app/optimizer", icon: Sliders },
      { label: "Simulations", to: "/app/simulation", icon: Activity },
      { label: "Portfolio", to: "/app/portfolio", icon: Briefcase },
    ],
  },
  {
    heading: "Infrastructure",
    items: [
      { label: "Compute Jobs", to: "/app/jobs", icon: Cpu },
      { label: "Agents", to: "/app/agents", icon: Bot },
      { label: "Developer API", to: "/docs/api", icon: FileCode2 },
    ],
  },
  {
    heading: "Account",
    items: [
      { label: "Wallet", to: "/app/wallet", icon: Wallet },
      { label: "Settings", to: "/app/settings", icon: Settings },
    ],
  },
];

export function AppWorkspaceShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [quickSymbol, setQuickSymbol] = useState("");
  const [notifOpen, setNotifOpen] = useState(false);

  const { address: connectedAddress } = useAccount();
  const {
    sessionToken,
    authenticatedAddress,
    userRole,
    darkWorkspace,
    setDarkWorkspace,
    freeRunAvailable,
    setFreeRunAvailable,
  } = useWorkspaceStore();

  const activeWalletAddr = authenticatedAddress || connectedAddress || null;

  useQuery({
    queryKey: ["guest-trial-status", sessionToken],
    queryFn: async () => {
      const data = await apiFetch<{
        freeRunAvailable: boolean;
      }>("/api/v1/trial/status");
      if (typeof data.freeRunAvailable === "boolean") {
        setFreeRunAvailable(data.freeRunAvailable);
      }
      return data;
    },
    enabled: !sessionToken,
    staleTime: 15_000,
  });

  const holderTierQuery = useQuery({
    queryKey: ["holder-tier-bar", sessionToken, activeWalletAddr],
    queryFn: () =>
      apiFetch<{
        balanceGrnt: number;
        tier: { id: string; name: string; discountPct: number };
        dailyRunsUsed: number;
        dailyRunsLimit: number | null;
        dailyRunsRemaining: number | null;
      }>(
        activeWalletAddr && !sessionToken
          ? `/api/v1/token/tier?address=${encodeURIComponent(activeWalletAddr)}`
          : "/api/v1/token/tier"
      ),
    enabled: Boolean(sessionToken || activeWalletAddr),
    refetchInterval: 20_000,
  });

  const meQuery = useQuery({
    queryKey: ["auth-me-bar", sessionToken],
    queryFn: () =>
      apiFetch<{
        authenticated: boolean;
        dailySpendMinorUnits?: number;
      }>("/api/v1/auth/me"),
    enabled: Boolean(sessionToken),
  });

  const recentJobsQuery = useQuery({
    queryKey: ["topbar-jobs", sessionToken],
    queryFn: () =>
      apiFetch<{
        jobs: Array<{ id: string; operation: string; status: string; createdAt: string }>;
      }>("/api/v1/compute/jobs"),
    enabled: Boolean(sessionToken),
    refetchInterval: 20_000,
  });

  function handleQuickAssetSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = quickSymbol.trim();
    if (!trimmed) return;
    navigate(`/markets/${encodeURIComponent(trimmed.toUpperCase())}`);
    setQuickSymbol("");
  }

  const renderSidebar = (isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full justify-between bg-[#FBFCFE] border-r border-[#EEF1F7] w-[232px] shrink-0">
      <div className="px-4 pt-5 pb-4 space-y-7 overflow-y-auto">
        <div className="flex items-center justify-between px-2">
          <Link to="/" aria-label="BRINX Home">
            <GirntWordmark variant="light-bg" markSize={20} />
          </Link>
          {isMobileDrawer && (
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="lg:hidden text-[#657187] hover:text-[#10172B]"
              aria-label="Close sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav className="space-y-6" aria-label="Workspace Navigation">
          {SIDEBAR_SECTIONS.map((sec) => (
            <div key={sec.heading}>
              <div className="px-2 text-[11px] font-mono text-[#A3ACBD] mb-2">
                {sec.heading}
              </div>
              <ul className="space-y-px">
                {sec.items.map((item) => {
                  const Icon = item.icon;
                  const active = location.pathname === item.to;
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        onClick={() => setDrawerOpen(false)}
                        className={`relative flex items-center gap-3 px-2 h-8 text-[13px] rounded-[3px] transition-colors ${
                          active
                            ? "text-[#2449F5] bg-[#2449F5]/[0.06]"
                            : "text-[#657187] hover:text-[#10172B]"
                        }`}
                      >
                        {active && (
                          <span className="absolute -left-4 top-1.5 bottom-1.5 w-[2px] bg-[#2449F5]" />
                        )}
                        <Icon className="w-[15px] h-[15px] shrink-0 stroke-[1.5]" />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          {userRole === "admin" && (
            <div>
              <div className="px-2 text-[11px] font-mono text-[#A3ACBD] mb-2">
                Administration
              </div>
              <Link
                to="/app/admin"
                className={`flex items-center gap-3 px-2 h-8 text-[13px] rounded-[3px] ${
                  location.pathname === "/app/admin"
                    ? "text-[#2449F5] bg-[#2449F5]/[0.06]"
                    : "text-[#657187] hover:text-[#10172B]"
                }`}
              >
                <ShieldCheck className="w-[15px] h-[15px] stroke-[1.5]" />
                <span>Admin Console</span>
              </Link>
            </div>
          )}
        </nav>
      </div>

      <div className="px-4 py-3 border-t border-[#EEF1F7] space-y-0.5 text-[12px]">
        <Link
          to="/docs"
          className="flex items-center gap-2 px-2 py-1.5 text-[#657187] hover:text-[#10172B] rounded-[3px]"
        >
          <FileCode2 className="w-3.5 h-3.5" />
          <span>Documentation</span>
        </Link>
        <Link
          to="/status"
          className="flex items-center gap-2 px-2 py-1.5 text-[#657187] hover:text-[#10172B] rounded-[3px]"
        >
          <Gauge className="w-3.5 h-3.5 text-[#16A34A]" />
          <span>System Status</span>
        </Link>
        <button
          type="button"
          onClick={() => setDarkWorkspace(!darkWorkspace)}
          className="w-full flex items-center justify-between px-2 py-1.5 text-[#657187] hover:text-[#10172B] rounded-[3px] cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            {darkWorkspace ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{darkWorkspace ? "Light Surface" : "High-Contrast Header"}</span>
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F8FC] text-[#10172B]">
      {/* Persistent Desktop Sidebar */}
      <aside className="hidden lg:block sticky top-0 h-screen">{renderSidebar(false)}</aside>

      {/* Mobile Collapsible Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#061525]/50"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative z-10 h-full">{renderSidebar(true)}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header
          className={`h-[60px] px-4 sm:px-8 border-b flex items-center justify-between gap-3 sticky top-0 z-30 backdrop-blur-md ${
            darkWorkspace
              ? "bg-[#061525]/95 text-[#F4F8FF] border-[#102B50]"
              : "bg-[#F6F8FC]/85 text-[#10172B] border-[#EEF1F7]"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open Workspace Menu"
              className="lg:hidden inline-flex items-center justify-center w-8 h-8 border border-[#D8DEEB] rounded-[3px]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="truncate">
              <div className="text-[17px] font-light tracking-[-0.02em] truncate">{title}</div>
              {subtitle && (
                <div className="hidden md:block text-[11px] text-[#8A94A8] truncate">
                  {subtitle}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <form onSubmit={handleQuickAssetSubmit} className="hidden md:block relative w-56">
              <Search className="w-3.5 h-3.5 text-[#657187] absolute left-2.5 top-2.5" />
              <input
                type="search"
                value={quickSymbol}
                onChange={(e) => setQuickSymbol(e.target.value)}
                placeholder="Jump to BTC/USD, NVDA..."
                className="w-full h-8 pl-8 pr-2.5 text-xs bg-white text-[#10172B] border border-[#E7EBF3] focus:border-[#2449F5] outline-none rounded-[3px] transition-colors"
              />
            </form>

            {holderTierQuery.data && (sessionToken || activeWalletAddr) ? (
              <Link
                to="/app/wallet"
                className={`hidden sm:inline-flex items-center gap-1.5 h-7 px-2.5 text-[11px] font-mono whitespace-nowrap rounded-[3px] border transition-colors ${
                  holderTierQuery.data.tier.id === "observer"
                    ? "bg-[#F4F6FA] text-[#10172B] border-[#D8DEEB] hover:border-[#2449F5]"
                    : "bg-[#EEF3FF] text-[#2449F5] border-[#C8D6FF] hover:border-[#2449F5]"
                }`}
                title="Live onchain $GRNT holder tier & daily compute runs"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    holderTierQuery.data.tier.id === "observer" ? "bg-[#657187]" : "bg-[#2449F5]"
                  }`}
                />
                <span>{holderTierQuery.data.tier.name}</span>
                {holderTierQuery.data.balanceGrnt > 0 && (
                  <span className="opacity-75">
                    · {formatGrntCompact(holderTierQuery.data.balanceGrnt)}
                  </span>
                )}
                <span className="opacity-70">
                  ·{" "}
                  {holderTierQuery.data.dailyRunsRemaining === null
                    ? "Unlimited"
                    : `${holderTierQuery.data.dailyRunsRemaining}/${holderTierQuery.data.dailyRunsLimit}`}
                </span>
              </Link>
            ) : !sessionToken ? (
              <span
                className={`hidden sm:inline-flex items-center gap-1.5 h-7 px-2.5 text-[11px] font-mono whitespace-nowrap rounded-[3px] border ${
                  freeRunAvailable
                    ? "bg-[#EEF3FF] text-[#2449F5] border-[#C8D6FF]"
                    : "bg-[#F4F6FA] text-[#5B667B] border-[#D8DEEB]"
                }`}
                title={
                  freeRunAvailable
                    ? "First compute or AI run is free without a wallet"
                    : "Free guest run used. Connect your wallet for unlimited runs."
                }
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    freeRunAvailable ? "bg-[#2449F5]" : "bg-[#8A94A8]"
                  }`}
                />
                <span>
                  {freeRunAvailable ? "1 Free Run" : "Free Run Used"}
                </span>
              </span>
            ) : null}

            <Link
              to="/app/wallet"
              className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-mono whitespace-nowrap text-[#10172B] hover:text-[#2449F5] rounded-[3px] transition-colors"
              title="24h Compute Spend"
            >
              <span className="text-[#657187]">24h Spend:</span>
              <span>{formatUsdgMinor(meQuery.data?.dailySpendMinorUnits ?? 0)}</span>
            </Link>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Recent Job Notifications"
                className="inline-flex items-center justify-center w-8 h-8 text-[#657187] hover:text-[#2449F5] rounded-[3px] cursor-pointer transition-colors"
              >
                <Bell className="w-3.5 h-3.5" />
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-72 bg-white text-[#10172B] border border-[#D8DEEB] rounded-[4px] shadow-lg p-3 z-40">
                  <div className="text-xs font-mono font-semibold pb-2 border-b border-[#D8DEEB]">
                    Recent Compute Activity
                  </div>
                  {(recentJobsQuery.data?.jobs?.length ?? 0) === 0 ? (
                    <div className="py-4 text-xs text-[#657187]">
                      No compute jobs submitted in this session yet.
                    </div>
                  ) : (
                    <ul className="divide-y divide-[#D8DEEB]/70 max-h-56 overflow-y-auto">
                      {recentJobsQuery.data!.jobs.slice(0, 5).map((j) => (
                        <li key={j.id} className="py-2 text-xs flex items-center justify-between">
                          <Link
                            to={`/app/jobs/${j.id}`}
                            onClick={() => setNotifOpen(false)}
                            className="font-mono hover:text-[#2449F5]"
                          >
                            {j.operation}
                          </Link>
                          <span className="font-mono text-[10px] text-[#657187]">{j.status}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <WalletAuthControl compact />
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-8 sm:py-8 max-w-[1480px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
