import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { LandingPage } from "@/pages/LandingPage";
import { MarketsPage } from "@/pages/MarketsPage";
import { MarketDetailPage } from "@/pages/MarketDetailPage";
import { MarketplacePage } from "@/pages/MarketplacePage";
import { TokenPage } from "@/pages/TokenPage";
import {
  AgentsPublicPage,
  ComputeInfrastructurePage,
  DocsPage,
  PlannedModulePage,
  PricingPublicPage,
  StaticLegalOrChangelogPage,
  StatusPage,
} from "@/pages/PublicInfoPages";
import { OverviewPage } from "@/features/dashboard/OverviewPage";
import { StrategyLabPage } from "@/features/strategies/StrategyLabPage";
import {
  StrategiesListPage,
  StrategyDetailPage,
} from "@/features/strategies/StrategiesPages";
import { OptimizerPage } from "@/features/optimizer/OptimizerPage";
import { SimulationPage } from "@/features/simulation/SimulationPage";
import { PortfolioPage } from "@/features/portfolio/PortfolioPage";
import { JobDetailPage, JobsListPage } from "@/features/compute/JobsPages";
import { WalletPage } from "@/features/wallet/WalletPage";
import { AgentsWorkspacePage } from "@/features/agents/AgentsWorkspacePage";
import { AdminPage, SettingsPage } from "@/features/settings/SettingsAndAdminPages";

export function AppRoutes() {
  return (
    <Routes>
      {/* Public Routes */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/markets" element={<MarketsPage />} />
      <Route path="/markets/:assetId" element={<MarketDetailPage />} />
      <Route path="/compute" element={<ComputeInfrastructurePage />} />
      <Route path="/agents" element={<AgentsPublicPage />} />
      <Route path="/token" element={<TokenPage />} />
      <Route path="/token.html" element={<TokenPage />} />
      <Route path="/pricing" element={<PricingPublicPage />} />
      <Route path="/docs" element={<DocsPage />} />
      <Route path="/docs/api" element={<DocsPage apiTab />} />
      <Route path="/status" element={<StatusPage />} />
      <Route path="/changelog" element={<StaticLegalOrChangelogPage kind="changelog" />} />
      <Route path="/terms" element={<StaticLegalOrChangelogPage kind="terms" />} />
      <Route path="/privacy" element={<StaticLegalOrChangelogPage kind="privacy" />} />
      <Route path="/risk" element={<StaticLegalOrChangelogPage kind="risk" />} />

      {/* Quantitative Workspace Routes */}
      <Route path="/app" element={<OverviewPage />} />
      <Route path="/app/lab" element={<StrategyLabPage />} />
      <Route path="/app/backtest" element={<StrategyLabPage defaultFocusBacktest />} />
      <Route path="/app/strategies" element={<StrategiesListPage />} />
      <Route path="/app/strategies/:id" element={<StrategyDetailPage />} />
      <Route path="/app/optimizer" element={<OptimizerPage />} />
      <Route path="/app/simulation" element={<SimulationPage />} />
      <Route path="/app/portfolio" element={<PortfolioPage />} />
      <Route path="/app/jobs" element={<JobsListPage />} />
      <Route path="/app/jobs/:id" element={<JobDetailPage />} />
      <Route path="/app/wallet" element={<WalletPage />} />
      <Route path="/app/agents" element={<AgentsWorkspacePage />} />
      <Route path="/app/settings" element={<SettingsPage />} />
      <Route path="/app/admin" element={<AdminPage />} />

      {/* Strategy Marketplace (Live in v1.1.0) & Planned Modules */}
      <Route path="/marketplace" element={<MarketplacePage />} />
      <Route path="/marketplace/:slug" element={<MarketplacePage />} />
      <Route path="/arena" element={<PlannedModulePage moduleId="arena" />} />
      <Route path="/gpu-pool" element={<PlannedModulePage moduleId="gpu-pool" />} />
      <Route path="/training" element={<PlannedModulePage moduleId="training" />} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
