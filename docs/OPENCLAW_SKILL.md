# BRINX Skill Specification for OpenClaw & MCP Agents

BRINX provides an external computational layer for autonomous trading research agents. Agents never need to interact with the graphical interface.

## 1. Authentication & Budget Isolation

1. Connect and verify an EVM wallet inside `/app/agents`.
2. Create an Agent Profile (`openclaw`, `mcp`, `python`, `langchain`, or `custom`).
3. Issue a scoped API key (`gk_live_...`) with explicit permissions:
   - `markets:read`: Read live cryptocurrency, equity, ETF, and Stock Token data.
   - `strategies:read`: Read saved strategy definitions and SHA-256 rule hashes.
   - `strategies:write`: Synthesize or persist `StrategyDefinition` objects.
   - `compute:execute`: Submit deterministic backtests, optimizations, and Monte Carlo simulations.
   - `jobs:read`: Poll asynchronous job status and download structured JSON results.
4. Set per-job and daily USDG spending limits. Keys never receive raw access to wallet private keys or unrestricted token balances.

## 2. Stdio MCP Configuration

Add the Girnt MCP bridge to your MCP client or OpenClaw runtime configuration:

```json
{
  "mcpServers": {
    "girnt": {
      "command": "node",
      "args": ["./packages/sdk/mcp-server.mjs"],
      "env": {
        "GIRNT_API_URL": "https://brinx.lol",
        "GIRNT_API_KEY": "gk_live_replace_with_your_scoped_key"
      }
    }
  }
}
```

## 3. Available Agent Tools (12 Tools)

- `get_market_data`: Discover assets and quotes across `crypto`, `equity`, `etf`, and `stock_token` categories.
- `get_asset_details`: Fetch asset metadata, Robinhood Stock Token bid/ask/multiplier/corporate-action reference data, and historical OHLCV bars.
- `generate_strategy`: Convert a natural-language hypothesis into a validated `StrategyDefinition` via server-side Structured Outputs.
- `run_backtest`: Execute chronological next-open deterministic backtesting with fees, slippage, and train/validation/test regime splits.
- `optimize_strategy`: Search bounded parameter grids without held-out test-set leakage.
- `simulate_market`: Run seeded correlated Geometric Brownian Motion Monte Carlo paths with Cholesky decomposition, VaR, and Expected Shortfall.
- `analyze_portfolio`: Compute multi-asset correlation matrix, HHI concentration, volatility, and shock scenarios.
- `estimate_compute_cost`: Obtain an expiring integer minor-unit USDG quote bound to the exact workload SHA-256 hash.
- `submit_compute_job`: Enqueue an asynchronous job on Cloudflare Queues or configured compute providers.
- `get_job_status`: Retrieve real job status (`CREATED`, `AWAITING_PAYMENT`, `QUEUED`, `RUNNING`, `VALIDATING`, `COMPLETED`, `FAILED`, `CANCELLED`, `REFUNDED`).
- `get_job_results`: Retrieve structured metrics and result payloads.
- `cancel_job`: Cancel a queued or running job.

## 4. Python Agent Example

```python
import os
import requests

BASE_URL = os.environ.get("GIRNT_API_URL", "http://localhost:5173")
HEADERS = {
    "Authorization": f"Bearer {os.environ['GIRNT_API_KEY']}",
    "Content-Type": "application/json",
    "Idempotency-Key": "agent-sim-001",
}

resp = requests.post(
    f"{BASE_URL}/api/v1/simulations",
    headers=HEADERS,
    json={
        "assets": [
            {"symbol": "BTC/USD", "weight": 0.65},
            {"symbol": "ETH/USD", "weight": 0.35},
        ],
        "initialCapital": 25000,
        "horizonDays": 90,
        "numPaths": 5000,
        "seed": 42,
    },
    timeout=30,
)
resp.raise_for_status()
data = resp.json()
print("Median terminal value:", data["result"]["simulation"]["medianTerminalValue"])
print("95% Expected Shortfall:", data["result"]["simulation"]["expectedShortfall95Usd"])
```

## 5. JavaScript / TypeScript SDK Example

```ts
import { GirntClient } from "@girnt/sdk";

const client = new GirntClient({
  baseUrl: process.env.GIRNT_API_URL,
  apiKey: process.env.GIRNT_API_KEY,
});

const simulation = await client.simulateMarket(
  {
    assets: [{ symbol: "BTC/USD", weight: 1.0 }],
    initialCapital: 10000,
    horizonDays: 60,
    numPaths: 2500,
    seed: 7,
  },
  "run-btc-60d-seed7"
);
console.log(simulation);
```
