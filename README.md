# BRINX

**Compute your edge.**

BRINX is computational trading infrastructure for humans and autonomous agents on Robinhood Chain (Chain ID 4663). It turns plain-English or structured trading hypotheses into validated strategy definitions, runs causal next-open historical backtests, executes bounded out-of-sample parameter sweeps, and models multi-asset tail risk with seeded Cholesky Monte Carlo simulations.

- Live product: [https://brinx.lol](https://brinx.lol)
- Strategy Marketplace: [https://brinx.lol/marketplace](https://brinx.lol/marketplace)
- Changelog & Atom feed: [https://brinx.lol/changelog](https://brinx.lol/changelog) · [https://brinx.lol/feed.xml](https://brinx.lol/feed.xml)
- OpenAPI 3.1 & LLM manifest: [https://brinx.lol/openapi.json](https://brinx.lol/openapi.json) · [https://brinx.lol/llms.txt](https://brinx.lol/llms.txt)
- X: [@GirntAI](https://x.com/GirntAI)

## Onchain Identity ($BRNX on Robinhood Chain)

- Token: `$GRNT` (pre-launch: will be `$BRNX` at BRNX token launch)
- Network: Robinhood Chain Mainnet (`Chain ID 4663`, `eip155:4663`)
- Launch URL: [https://brinx.lol/token](https://brinx.lol/token) (configure token address at launch)
- CAIP-10: `eip155:4663:<token_address>` (token address configured at launch)
- Explorer: [https://robinhoodchain.blockscout.com/token/](https://robinhoodchain.blockscout.com/token/)
- Launchpad: [https://ponsfamily.com/launchpad/](https://ponsfamily.com/launchpad/)

Holding `$BRNX` in a non-custodial EVM wallet unlocks live onchain verified compute tiers (`Observer`, `Researcher`, `Strategist`, `Autonomous Desk`) with up to unlimited daily runs, 5,000 historical bars, 500 grid evaluations, 10,000 Monte Carlo paths, 50 Agent API keys, and 0% CPU and AI surcharge, with zero staking locks.

## Repository Architecture

- `packages/strategy-schema`: Allowlisted strategy AST, Zod validation, curated Strategy Marketplace regime templates, and canonical SHA-256 definition hash
- `packages/quant-engine`: Causal indicators (SMA, EMA, RSI, MACD, Bollinger Bands, Momentum, ATR, Volume), next-open backtests, chronological splits, bounded grid optimization, and seeded Cholesky Monte Carlo
- `packages/sdk`: Typed TypeScript client and stdio Model Context Protocol adapter
- `src`: React 19 quantitative workspace, Strategy Lab, Strategy Marketplace, market browser, `$BRNX` tier telemetry, and procedural trajectory canvas
- `worker`: Hono Cloudflare Worker API, Strategy Marketplace verifier (`worker/services/marketplace.ts`), live ERC-20 `$BRNX` holder tier verifier (`worker/services/holder-tiers.ts`), guest trial gate (`worker/services/free-trial.ts`), OpenAPI 3.1 spec, Atom feed, and 15-tool MCP endpoint
- `contracts`: Non-custodial Solidity USDG payment router (`GirntComputePaymentRouter.sol`)
- `gpu-worker`: Optional CUDA Monte Carlo worker and CPU/GPU parity harness
- `supabase/migrations`: PostgreSQL schema and Row Level Security policies
- `tests`: Automated Vitest suites covering quant math, API auth, holder tiers, guest trial limits, USDG payment verification, and React UI

## Local Development

```bash
cp .env.example .env
cp .env.example .dev.vars
npm install
npm run dev
```

Quality checks and automated tests:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Non-Custodial Scope & Disclosures

Brinx does not place brokerage orders, custody customer funds, or execute arbitrary untrusted code. Historical backtests and simulated probability distributions are hypothetical mathematical outputs and do not constitute financial advice.

## License

MIT. See [LICENSE](LICENSE) and [CHANGELOG.md](CHANGELOG.md).
