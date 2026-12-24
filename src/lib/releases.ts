export interface GirntReleaseEntry {
  version: string;
  tag: string;
  date: string;
  publishedIso: string;
  title: string;
  summary: string;
  highlights: string[];
  githubUrl: string;
}

export const GIRNT_RELEASES: GirntReleaseEntry[] = [
  {
    version: "1.1.0",
    tag: "v1.1.0",
    date: "2026-12-18",
    publishedIso: "2026-12-18T17:45:00Z",
    title: "Strategy Marketplace, Robinhood Stock Token OHLCV Feeds, and 15-Tool MCP Upgrade",
    summary:
      "Production v1.1.0 release replacing the planned /marketplace route with a live Strategy Marketplace featuring 10 schema-locked regime templates, split-adjusted historical OHLCV bars across 200+ Robinhood Stock Tokens, instant one-click causal backtesting, and $BRNX Researcher-tier community strategy publishing.",
    highlights: [
      "Launched the live Strategy Marketplace (/marketplace) with 10 SHA-256 verified templates across five market regimes (Robinhood Stock Tokens, Momentum & Trend, Volatility Breakout, Mean Reversion, and ETF & Macro Regime) with one-click Fork in Strategy Lab.",
      "Enabled split-adjusted historical OHLCV candles across 200+ Robinhood Stock Tokens, US Equities, and ETFs (NVDA, HOOD, TSLA, AMD, COIN, AAPL, MSFT, META, SPY, QQQ) for instant causal next-open backtests.",
      "Added non-custodial creator publishing (POST /api/v1/marketplace/publish) allowing Researcher tier (250,000+ $BRNX) and above to publish automatically verified strategies stamped with Held-Out OOS metrics.",
      "Expanded the JSON-RPC 2.0 MCP server (/api/v1/mcp) and @brinx/sdk to 15 tools with list_marketplace_strategies, run_marketplace_backtest, and get_holder_tier.",
    ],
    githubUrl: "https://github.com/BrinxCompute/brinxai/releases/tag/v1.1.0",
  },
  {
    version: "1.0.0",
    tag: "v1.0.0",
    date: "2026-12-18",
    publishedIso: "2026-12-18T17:00:00Z",
    title: "Onchain $BRNX Holder Tiers, Guest Research Trial, and Multi-Model Inference",
    summary:
      "Production v1.0.0 release introducing live ERC-20 $BRNX holder tier verification on Robinhood Chain (Chain ID 4663), frictionless single-run guest access, multi-RPC onchain balance failover, and OpenRouter multi-model strategy synthesis.",
    highlights: [
      "Launched and verified $BRNX on Robinhood Chain Mainnet (Chain ID 4663) with source verification on Sourcify and Blockscout.",
      "Implemented live onchain ERC-20 balance checks unlocking four non-custodial tiers (Observer, Researcher, Strategist, Autonomous Desk) up to unlimited daily runs, 5,000 bars, 500 optimizer evaluations, 10,000 Monte Carlo paths, 50 Agent API keys, and 0% CPU and AI compute surcharge.",
      "Added server-enforced single free guest run across Strategy Lab, Backtester, Parameter Optimizer, Monte Carlo, and Portfolio Lab without requiring wallet connection on first visit.",
      "Added multi-model AI inference failover for deterministic StrategyDefinition JSON synthesis and published Atom release syndication (/feed.xml), OpenAPI 3.1 (/openapi.json), and LLM documentation (/llms.txt).",
    ],
    githubUrl: "https://github.com/BrinxCompute/brinxai/releases/tag/v1.0.0",
  },
  {
    version: "0.1.0",
    tag: "v0.1.0",
    date: "2026-12-18",
    publishedIso: "2026-12-18T10:05:26Z",
    title: "Initial Quantitative Engine, Allowlisted Strategy Schema, SDK, and MCP Server",
    summary:
      "Initial open-source release of BRINX computational trading infrastructure across TypeScript quantitative packages, Edge Worker API, React 19 workspace, and Model Context Protocol server.",
    highlights: [
      "Shipped @brinx/strategy-schema allowlisted strategy AST with Zod validation and canonical SHA-256 strategy definition hashing.",
      "Shipped @brinx/quant-engine with causal SMA, EMA, RSI, MACD, Bollinger Bands, Momentum, ATR, and Volume indicators, next-open backtester, chronological dataset splits, grid optimizer, and seeded Cholesky Monte Carlo engine.",
      "Shipped @brinx/sdk typed client, 12-tool JSON-RPC 2.0 MCP endpoint (/api/v1/mcp), non-custodial SIWE EVM wallet authentication, and Robinhood Chain USDG quote/payment verifier.",
      "Shipped React 19 quantitative workspace with TradingView Lightweight Charts, Alpaca Crypto feeds, and Robinhood Stock Token telemetry.",
    ],
    githubUrl: "https://github.com/BrinxCompute/brinxai/releases/tag/v0.1.0",
  },
];
