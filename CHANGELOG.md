# Changelog

All notable releases of [Brinx](https://brinx.lol) on Robinhood Chain (Chain ID 4663).
Atom feed: [https://brinx.lol/feed.xml](https://brinx.lol/feed.xml) · Web changelog: [https://brinx.lol/changelog](https://brinx.lol/changelog)

## 2026-12-22 · v1.1.0 · Strategy Marketplace, Robinhood Stock Token OHLCV Feeds, and 15-Tool MCP Upgrade

- Launched the live Strategy Marketplace (`src/pages/MarketplacePage.tsx`, `worker/services/marketplace.ts`, `packages/strategy-schema/src/marketplace.ts`) with 10 SHA-256 verified templates across five market regimes (`Robinhood Stock Tokens`, `Momentum & Trend`, `Volatility Breakout`, `Mean Reversion`, and `ETF & Macro Regime`) and one-click `Fork in Lab`.
- Enabled split-adjusted historical OHLCV candles across 200+ Robinhood Stock Tokens, US Equities, and ETFs (`NVDA`, `HOOD`, `TSLA`, `AMD`, `COIN`, `AAPL`, `MSFT`, `META`, `SPY`, `QQQ`) in `worker/providers/market-data.ts` for instant causal next-open backtesting.
- Added non-custodial creator publishing (`POST /api/v1/marketplace/publish`) allowing `Researcher` tier (`250,000+ $BRNX`) and above to publish automatically verified strategies stamped with Held-Out OOS metrics.
- Expanded the JSON-RPC 2.0 MCP server (`worker/mcp.ts`) and `@brinx/sdk` to 15 tools with `list_marketplace_strategies`, `run_marketplace_backtest`, and `get_holder_tier`.

## 2026-12-22 · v1.0.0 · Onchain $BRNX Holder Tiers, Guest Research Trial, and Multi-Model Inference

- Launched and verified `$BRNX` (`0x5da02dc452ec690b6f96e14acc84f754c25fd97f`) on Robinhood Chain Mainnet (Chain ID 4663) with source verification on Sourcify and Blockscout.
- Implemented live onchain ERC-20 `balanceOf` checks across multi-RPC Robinhood Chain endpoints (`worker/services/holder-tiers.ts`), unlocking four non-custodial tiers (`Observer`, `Researcher`, `Strategist`, `Autonomous Desk`) up to unlimited daily runs, 5,000 historical bars, 500 optimizer evaluations, 10,000 Monte Carlo paths, 50 Agent API keys, and 0% CPU and AI compute surcharge.
- Added server-enforced single free guest run (`worker/services/free-trial.ts` and `GET /api/v1/trial/status`) across Strategy Lab, Backtester, Parameter Optimizer, Monte Carlo, and Portfolio Lab without requiring wallet connection on first visit.
- Added multi-model AI inference failover (`worker/providers/openai.ts`) for deterministic `StrategyDefinition` JSON synthesis and published Atom release syndication (`/feed.xml`), OpenAPI 3.1 (`/openapi.json`), and LLM documentation (`/llms.txt`).

## 2026-12-22 · v0.1.0 · Initial Quantitative Engine, Allowlisted Strategy Schema, SDK, and MCP Server

- Shipped `@brinx/strategy-schema` allowlisted strategy AST with Zod validation and canonical SHA-256 strategy definition hashing.
- Shipped `@brinx/quant-engine` with causal SMA, EMA, RSI, MACD, Bollinger Bands, Momentum, ATR, and Volume indicators, next-open backtester, chronological dataset splits, grid optimizer, and seeded Cholesky Monte Carlo engine.
- Shipped `@brinx/sdk` typed client, 12-tool JSON-RPC 2.0 MCP endpoint (`/api/v1/mcp`), non-custodial SIWE EVM wallet authentication, and Robinhood Chain USDG quote/payment verifier.
- Shipped React 19 quantitative workspace with TradingView Lightweight Charts, Alpaca Crypto feeds, and Robinhood Stock Token telemetry.
