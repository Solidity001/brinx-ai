# Girnt Production Setup & Deployment Guide

This document covers the 10-step production deployment workflow for Girnt on Cloudflare Workers, Supabase PostgreSQL, and Robinhood Chain.

## 1. Supabase Project Creation

1. Create a new Supabase project.
2. Copy the Project URL (`SUPABASE_URL` / `VITE_SUPABASE_URL`), Publishable Anon Key (`VITE_SUPABASE_PUBLISHABLE_KEY`), and Server Service Role Key (`SUPABASE_SERVICE_ROLE_KEY`).
3. Never place `SUPABASE_SERVICE_ROLE_KEY` in frontend `VITE_*` variables.

## 2. Database Migrations & Row Level Security

Apply `supabase/migrations/20261217000001_girnt_core_schema.sql` using the Supabase SQL Editor or Supabase CLI:

```bash
supabase db push
```

This creates all 20 tables (`profiles`, `wallets`, `wallet_auth_nonces`, `market_assets`, `watchlists`, `watchlist_items`, `strategies`, `strategy_versions`, `compute_quotes`, `compute_jobs`, `compute_results`, `payments`, `agent_profiles`, `api_keys`, `usage_records`, `gpu_early_access`, `user_feedback`, `product_events`, `platform_config`, and `admin_audit_logs`), enables Row Level Security on every table, provisions the private `compute-results` Storage bucket, and registers `compute_jobs` in `supabase_realtime`.

## 3. Web3 Wallet Authentication Settings

1. Set a strong random 32+ byte `SESSION_SIGNING_SECRET` in Cloudflare Worker secrets.
2. Configure allowed authentication origins (`VITE_APP_URL`) so signed EIP-191 / SIWE wallet challenges bind strictly to your deployment domain, nonce, and chain ID.
3. Optional: Enable native Supabase Web3 Ethereum auth in the Supabase dashboard under Authentication Providers if direct client-to-Supabase JWT exchange is also desired alongside Worker session verification.

## 4. Cloudflare Project & Queue Configuration

1. Review `wrangler.jsonc` at the repository root.
2. Create the Cloudflare Queue and Dead-Letter Queue in your Cloudflare account:

```bash
npx wrangler queues create girnt-compute-jobs
npx wrangler queues create girnt-compute-dlq
```

3. Build the frontend SPA and deploy the Worker + Static Assets bundle:

```bash
npm run build
npx wrangler deploy
```

## 5. OpenAI API Credentials

Store your OpenAI Responses API key as a Cloudflare Secret:

```bash
npx wrangler secret put OPENAI_API_KEY
```

Default model configuration in `wrangler.jsonc` uses `gpt-4.1-mini` with `OPENAI_MAX_OUTPUT_TOKENS=2400`. When `OPENAI_API_KEY` is absent, Girnt Intelligence endpoints return an explicit `OPENAI_NOT_CONFIGURED` error and never fabricate model output.

## 6. Alpaca Market Data Credentials

Cryptocurrency bars (`BTC/USD`, `ETH/USD`, `SOL/USD`, `XRP/USD`, `DOGE/USD`) work out of the box via Alpaca's public v1beta3 crypto endpoint. To enable US Equity and ETF historical candles (`NVDA`, `AMD`, `AAPL`, `MSFT`, `SPY`, `QQQ`):

```bash
npx wrangler secret put ALPACA_API_KEY
npx wrangler secret put ALPACA_SECRET_KEY
```

Confirm commercial market data display and redistribution terms with Alpaca prior to high-volume public commercial launch.

## 7. WalletConnect Configuration

Create a Project ID at WalletConnect Cloud and set `VITE_WALLETCONNECT_PROJECT_ID` in `.env` before building the frontend bundle.

## 8. Robinhood Chain RPC Configuration

Centralized chain parameters live in `src/lib/chains.ts` and `worker/types.ts`:

- **Robinhood Chain Mainnet**: Chain ID `4663`, RPC `https://rpc.mainnet.chain.robinhood.com`, Explorer `https://robinhoodchain.blockscout.com`, USDG `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` (`6` decimals).
- **Robinhood Chain Testnet**: Chain ID `46630`, RPC `https://rpc.testnet.chain.robinhood.com`, Explorer `https://explorer.testnet.chain.robinhood.com`.

If using a dedicated Alchemy or private RPC endpoint, set `ROBINHOOD_RPC_URL` via `wrangler secret put ROBINHOOD_RPC_URL` so credentials remain server-side.

## 9. Onchain Payment Configuration

1. Start in free/testnet research mode (`PAYMENTS_ENABLED="false"`, `MAINNET_PAYMENTS_ENABLED="false"`).
2. Set `TREASURY_WALLET_ADDRESS` to your verified non-custodial receiving address.
3. Optional: Review and audit `contracts/GirntComputePaymentRouter.sol` before deploying to Robinhood Chain Testnet (`46630`) and later Mainnet (`4663`).
4. Keep `MAINNET_PAYMENTS_ENABLED="false"` until end-to-end payment and replay tests have been verified on testnet.

## 10. Optional Runpod Serverless GPU Setup

Dedicated GPU acceleration is disabled by default (`GPU_ENABLED="false"`). Once customer demand from `/api/v1/gpu-early-access` justifies activation:

1. Package `gpu-worker/` (`handler.py` + `monte_carlo_cuda.py` + `requirements.txt`) into a Runpod Serverless container image with CUDA 12.
2. Run `python gpu-worker/test_parity.py` on the target GPU image to verify numerical parity between CPU and CUDA kernels.
3. Set `RUNPOD_API_KEY`, `RUNPOD_STANDARD_ENDPOINT_ID`, `RUNPOD_ADVANCED_ENDPOINT_ID`, and `GPU_ENABLED="true"` in Worker configuration.
