import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { RainbowKitProvider } from "@rainbow-me/rainbowkit";
import { wagmiConfig } from "../src/lib/wagmi";
import { AppRoutes } from "../src/app/App";
import { createStarterStrategy } from "@girnt/strategy-schema";
import { runBacktest } from "@girnt/quant-engine";

const MOCK_CANDLES = Array.from({ length: 65 }, (_, i) => ({
  timestamp: new Date((1_710_000_000 + i * 86_400) * 1000).toISOString(),
  unixSeconds: 1_710_000_000 + i * 86_400,
  open: 60_000 + i * 180,
  high: 60_450 + i * 180,
  low: 59_700 + i * 180,
  close: 60_220 + i * 180 + Math.sin(i / 3) * 900,
  volume: 1200 + i * 15,
}));

function renderAtRoute(initialRoute: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider>
          <MemoryRouter initialEntries={[initialRoute]}>
            <AppRoutes />
          </MemoryRouter>
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

describe("Frontend UI: Landing, Markets, Strategy Lab, Mobile Nav & Provider Errors", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/candles")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              candles: MOCK_CANDLES,
              meta: {
                symbol: "BTC/USD",
                provider: "Alpaca Crypto",
                exchange: "US",
                currency: "USD",
                timeframe: "1d",
                adjustmentMode: "raw",
                assetType: "crypto",
                fetchedAt: new Date().toISOString(),
                delayed: false,
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/v1/markets")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              assets: [
                {
                  id: "BTC/USD",
                  symbol: "BTC/USD",
                  name: "Bitcoin",
                  assetType: "crypto",
                  provider: "Alpaca Crypto",
                  exchange: "ALPACA_US",
                  currency: "USD",
                  latestPrice: 88_420.5,
                  bidPrice: 88_418.0,
                  askPrice: 88_423.0,
                  change24hPct: 2.34,
                  high24h: 89_100.0,
                  low24h: 86_500.0,
                  volume24h: 18_420,
                  updatedAt: "2026-12-17T05:00:00Z",
                  marketStatus: "24_7",
                  delayed: false,
                  historicalAvailable: true,
                },
                {
                  id: "token:NVDA",
                  symbol: "NVDA",
                  name: "Nvidia Stock Token",
                  assetType: "stock_token",
                  provider: "Robinhood Stock Token API",
                  exchange: "ROBINHOOD_CHAIN",
                  currency: "USD",
                  latestPrice: 138.25,
                  bidPrice: 138.2,
                  askPrice: 138.3,
                  change24hPct: null,
                  high24h: 140.1,
                  low24h: 136.4,
                  volume24h: 95_000,
                  updatedAt: "2026-12-17T05:00:00Z",
                  marketStatus: "24_7",
                  delayed: false,
                  historicalAvailable: false,
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/v1/strategies/generate")) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: {
              code: "OPENAI_API_KEY_REQUIRED",
              message: "OPENAI_API_KEY is not configured on this environment.",
            },
          }),
          { status: 503, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/v1/backtests")) {
        const bt = await runBacktest({
          strategy: createStarterStrategy("BTC/USD"),
          candles: MOCK_CANDLES,
          assetType: "crypto",
          symbol: "BTC/USD",
        });
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              job: { id: "job_trial_12345678" },
              result: { backtest: bt },
              freeTrialConsumed: true,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/v1/pricing")) {
        return new Response(JSON.stringify({ ok: true, data: { tiers: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true, data: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders the cinematic Landing Page hero, interactive preview, and navigation CTAs", async () => {
    renderAtRoute("/");
    expect(screen.getByText("Compute your edge.")).toBeInTheDocument();
    expect(screen.getByText("Launch Strategy Lab")).toBeInTheDocument();
    expect(screen.getByText("Connect your agent")).toBeInTheDocument();
    expect(screen.getByText("Ideas are cheap. Test them.")).toBeInTheDocument();

    const mobileBtn = screen.getByLabelText("Toggle Menu");
    fireEvent.click(mobileBtn);
    expect(screen.getAllByText("Documentation").length).toBeGreaterThan(1);
  });

  it("renders the Markets directory with live Crypto and Robinhood Stock Token rows", async () => {
    renderAtRoute("/markets");
    await waitFor(() => {
      expect(screen.getByText("Bitcoin")).toBeInTheDocument();
      expect(screen.getByText("Nvidia Stock Token")).toBeInTheDocument();
    });
  });

  it("renders Workspace Overview clean empty states and mobile workspace drawer", async () => {
    renderAtRoute("/app");
    expect(screen.getByText("What would you like to test?")).toBeInTheDocument();
    expect(screen.getByText("Simulate 10,000 possible market scenarios.")).toBeInTheDocument();

    const drawerBtn = screen.getByLabelText("Open Workspace Menu");
    fireEvent.click(drawerBtn);
    expect(screen.getByLabelText("Close sidebar")).toBeInTheDocument();
  });

  it("executes a deterministic backtest in Strategy Lab and surfaces honest provider errors when OPENAI_API_KEY is absent", async () => {
    renderAtRoute("/app/lab");

    await waitFor(() => {
      expect(screen.queryByText("Loading historical candles...")).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Generate Strategy/i }));
    await waitFor(() => {
      expect(screen.getByText(/OPENAI_API_KEY is not configured/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Run Backtest$/i }));
    await waitFor(() => {
      expect(screen.getByText("Chronological Regime Splits")).toBeInTheDocument();
    });
  });
});
