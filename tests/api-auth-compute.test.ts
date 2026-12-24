import { beforeEach, describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { createStarterStrategy } from "@girnt/strategy-schema";
import { app } from "../worker/app";
import { processComputeQueueBatch } from "../worker/index";
import { resetMemoryRepositoryForTests } from "../worker/services/repository";
import { resetRateLimitsForTests } from "../worker/services/auth";
import { clearHolderBalanceCacheForTests } from "../worker/services/holder-tiers";
import type { QueueMessageBody, WorkerEnv } from "../worker/types";

const TEST_ENV: WorkerEnv = {
  SESSION_SIGNING_SECRET: "test-girnt-hmac-secret-32bytes-minimum!!",
  AGENT_API_ENABLED: "true",
  PAYMENTS_ENABLED: "false",
  MAINNET_PAYMENTS_ENABLED: "false",
  GPU_ENABLED: "false",
  TEST_MOCK_GRNT_BALANCES: "{}",
};

const WALLET_A = privateKeyToAccount(
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
);
const WALLET_B = privateKeyToAccount(
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"
);

async function signInWallet(account: ReturnType<typeof privateKeyToAccount>): Promise<string> {
  const chRes = await app.request(
    "/api/v1/auth/nonce",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: account.address, chainId: 46630 }),
    },
    TEST_ENV
  );
  expect(chRes.status).toBe(200);
  const chJson = (await chRes.json()) as { data: { nonce: string; message: string } };

  const signature = await account.signMessage({ message: chJson.data.message });
  const verifyRes = await app.request(
    "/api/v1/auth/verify",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        address: account.address,
        chainId: 46630,
        nonce: chJson.data.nonce,
        message: chJson.data.message,
        signature,
      }),
    },
    TEST_ENV
  );
  expect(verifyRes.status).toBe(200);
  const vJson = (await verifyRes.json()) as { data: { token: string } };
  return vJson.data.token;
}

describe("Worker API: Auth, Owner Isolation, Scoped Agent Keys, Rate Limits & Compute Jobs", () => {
  beforeEach(() => {
    resetMemoryRepositoryForTests();
    resetRateLimitsForTests();
    clearHolderBalanceCacheForTests();
  });

  it("validates malformed payloads and rejects unauthenticated writes", async () => {
    const unauth = await app.request(
      "/api/v1/strategies",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
      TEST_ENV
    );
    expect(unauth.status).toBe(401);

    const tokenA = await signInWallet(WALLET_A);
    const badSchema = await app.request(
      "/api/v1/strategies",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({ definition: { name: "x" } }),
      },
      TEST_ENV
    );
    expect(badSchema.status).toBe(400);
  });

  it("enforces strict owner isolation across private strategies", async () => {
    const tokenA = await signInWallet(WALLET_A);
    const tokenB = await signInWallet(WALLET_B);

    const createRes = await app.request(
      "/api/v1/strategies",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({
          definition: createStarterStrategy("BTC/USD"),
          visibility: "private",
        }),
      },
      TEST_ENV
    );
    expect(createRes.status).toBe(201);
    const createBody = (await createRes.json()) as { data: { strategy: { id: string } } };

    /* Wallet B cannot read Wallet A's private strategy */
    const readByB = await app.request(
      `/api/v1/strategies/${createBody.data.strategy.id}`,
      {
        headers: { Authorization: `Bearer ${tokenB}` },
      },
      TEST_ENV
    );
    expect(readByB.status).toBe(403);
  });

  it("enforces API key scopes, budget limits, and instant revocation", async () => {
    const tokenA = await signInWallet(WALLET_A);

    /* Issue key with ONLY jobs:read (missing research:run) */
    const readOnlyKeyRes = await app.request(
      "/api/v1/api-keys",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({
          name: "Read Only Agent",
          scopes: ["jobs:read"],
          perJobLimitUsdg: "0.10",
          dailyBudgetUsdg: "0.20",
        }),
      },
      TEST_ENV
    );
    expect(readOnlyKeyRes.status).toBe(201);
    const roData = (
      (await readOnlyKeyRes.json()) as {
        data: { apiKey: { id: string }; plaintextKey: string };
      }
    ).data;

    /* Attempting compute job with jobs:read key returns 403 */
    const scopeDenied = await app.request(
      "/api/v1/compute/jobs",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": roData.plaintextKey,
        },
        body: JSON.stringify({
          operation: "simulate",
          input: { assets: [{ symbol: "BTC/USD", weight: 1 }], numPaths: 500 },
        }),
      },
      TEST_ENV
    );
    expect(scopeDenied.status).toBe(403);

    /* Issue compute key with per-job budget 0.10 USDG while PAYMENTS_ENABLED=true charges 1.99 USDG for 2000 paths */
    const payEnv: WorkerEnv = { ...TEST_ENV, PAYMENTS_ENABLED: "true" };
    const lowBudgetKeyRes = await app.request(
      "/api/v1/api-keys",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({
          name: "Capped Agent",
          scopes: ["research:run", "jobs:read"],
          perJobLimitUsdg: "0.10",
          dailyBudgetUsdg: "0.25",
        }),
      },
      payEnv
    );
    const capData = (
      (await lowBudgetKeyRes.json()) as {
        data: { apiKey: { id: string }; plaintextKey: string };
      }
    ).data;

    const budgetDenied = await app.request(
      "/api/v1/compute/jobs",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": capData.plaintextKey,
        },
        body: JSON.stringify({
          operation: "simulate",
          input: { assets: [{ symbol: "BTC/USD", weight: 1 }], numPaths: 2000 },
        }),
      },
      payEnv
    );
    expect(budgetDenied.status).toBe(400);
    const bErr = (await budgetDenied.json()) as { error: { code: string } };
    expect(bErr.error.code).toBe("BUDGET_EXCEEDED");

    /* Revoke roData key and confirm subsequent calls return 401 */
    const revRes = await app.request(
      `/api/v1/api-keys/${roData.apiKey.id}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${tokenA}` },
      },
      TEST_ENV
    );
    expect(revRes.status).toBe(200);

    const afterRevoke = await app.request(
      "/api/v1/compute/jobs",
      {
        headers: { "X-API-Key": roData.plaintextKey },
      },
      TEST_ENV
    );
    expect(afterRevoke.status).toBe(401);
  });

  it("enforces sliding-window rate limits on excessive anonymous bursts", async () => {
    let lastStatus = 200;
    for (let i = 0; i < 65; i++) {
      const r = await app.request(
        "/api/v1/pricing",
        {
          headers: {
            "CF-Connecting-IP": "198.51.100.99",
          },
        },
        TEST_ENV
      );
      lastStatus = r.status;
    }
    expect(lastStatus).toBe(429);
  });

  it("handles queue submission, job cancellation, and duplicate queue message idempotency", async () => {
    const tokenA = await signInWallet(WALLET_A);

    const queuedMessages: QueueMessageBody[] = [];
    const envWithQueue: WorkerEnv = {
      ...TEST_ENV,
      COMPUTE_QUEUE: {
        send: async (msg) => {
          queuedMessages.push(msg);
        },
      },
    };

    const syntheticCandles = Array.from({ length: 40 }, (_, i) => ({
      timestamp: new Date((1_700_000_000 + i * 86_400) * 1000).toISOString(),
      unixSeconds: 1_700_000_000 + i * 86_400,
      open: 100 + i,
      high: 103 + i,
      low: 98 + i,
      close: 101 + i,
      volume: 1000,
    }));

    /* Submit async queued job */
    const submitRes = await app.request(
      "/api/v1/compute/jobs",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
          "Idempotency-Key": "idem-job-1",
        },
        body: JSON.stringify({
          operation: "simulate",
          async: true,
          input: {
            assets: [
              {
                symbol: "BTC/USD",
                weight: 1,
                candles: syntheticCandles,
              },
            ],
            initialCapital: 10_000,
            horizonDays: 20,
            numPaths: 300,
            seed: 99,
          },
        }),
      },
      envWithQueue
    );
    expect(submitRes.status).toBe(201);
    const { job } = (
      (await submitRes.json()) as { data: { job: { id: string; status: string } } }
    ).data;
    expect(job.status).toBe("QUEUED");
    expect(queuedMessages).toHaveLength(1);

    /* Re-submitting same Idempotency-Key returns same job without duplicating queue push */
    const dupSubmitRes = await app.request(
      "/api/v1/compute/jobs",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
          "Idempotency-Key": "idem-job-1",
        },
        body: JSON.stringify({
          operation: "simulate",
          async: true,
          input: { assets: [{ symbol: "BTC/USD", weight: 1 }], numPaths: 300 },
        }),
      },
      envWithQueue
    );
    const dupBody = (
      (await dupSubmitRes.json()) as { data: { job: { id: string } } }
    ).data;
    expect(dupBody.job.id).toBe(job.id);
    expect(queuedMessages).toHaveLength(1);

    /* Deliver duplicate queue messages (at-least-once delivery check) */
    let ackCount = 0;
    await processComputeQueueBatch(
      {
        messages: [
          {
            id: "m1",
            body: { jobId: job.id, attempt: 1 },
            ack: () => {
              ackCount += 1;
            },
            retry: () => {},
          },
          {
            id: "m2",
            body: { jobId: job.id, attempt: 2 },
            ack: () => {
              ackCount += 1;
            },
            retry: () => {},
          },
        ],
      },
      envWithQueue
    );
    expect(ackCount).toBe(2);

    const resEndpoint = await app.request(
      `/api/v1/jobs/${job.id}/result`,
      { headers: { Authorization: `Bearer ${tokenA}` } },
      envWithQueue
    );
    expect(resEndpoint.status).toBe(200);
    const resJson = (
      (await resEndpoint.json()) as {
        data: { job: { status: string }; result: { metrics: { numPaths: number } } };
      }
    ).data;
    expect(resJson.job.status).toBe("COMPLETED");
    expect(resJson.result.metrics.numPaths).toBe(300);

    /* Submit second queued job and cancel it before consumer runs */
    const secondRes = await app.request(
      "/api/v1/compute/jobs",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({
          operation: "simulate",
          async: true,
          input: {
            assets: [{ symbol: "BTC/USD", weight: 1, candles: syntheticCandles }],
            numPaths: 200,
          },
        }),
      },
      envWithQueue
    );
    const secondJob = (
      (await secondRes.json()) as { data: { job: { id: string } } }
    ).data.job;
    const cancelRes = await app.request(
      `/api/v1/jobs/${secondJob.id}/cancel`,
      { method: "POST", headers: { Authorization: `Bearer ${tokenA}` } },
      envWithQueue
    );
    expect(cancelRes.status).toBe(200);
    const cancelledBody = (
      (await cancelRes.json()) as { data: { job: { status: string } } }
    ).data;
    expect(cancelledBody.job.status).toBe("CANCELLED");
  });

  it("grants exactly 1 free guest run and blocks repeat runs across reloads, cleared cookies, or IP switches until wallet auth", async () => {
    const syntheticCandles = Array.from({ length: 45 }, (_, i) => ({
      timestamp: new Date((1_710_000_000 + i * 86_400) * 1000).toISOString(),
      unixSeconds: 1_710_000_000 + i * 86_400,
      open: 100 + i,
      high: 103 + i,
      low: 98 + i,
      close: 101 + i,
      volume: 1200,
    }));

    /* 1. First unauthenticated guest run succeeds */
    const firstRun = await app.request(
      "/api/v1/backtests",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "203.0.113.44",
          "X-Girnt-Guest-Id": "guest_device_token_alpha_12345",
        },
        body: JSON.stringify({
          strategy: createStarterStrategy("BTC/USD"),
          symbol: "BTC/USD",
          candles: syntheticCandles,
        }),
      },
      TEST_ENV
    );
    expect(firstRun.status).toBe(200);
    const setCookie = firstRun.headers.get("Set-Cookie") || "";
    expect(setCookie).toContain("girnt_trial=");
    const cookiePair = setCookie.split(";")[0]!;

    /* 2. Page reload / new incognito window (no cookies, new guest header, SAME IP) -> blocked */
    const sameIpReload = await app.request(
      "/api/v1/backtests",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "203.0.113.44",
          "X-Girnt-Guest-Id": "brand_new_incognito_header_99999",
        },
        body: JSON.stringify({
          strategy: createStarterStrategy("BTC/USD"),
          symbol: "BTC/USD",
          candles: syntheticCandles,
        }),
      },
      TEST_ENV
    );
    expect(sameIpReload.status).toBe(401);
    const sameIpErr = (await sameIpReload.json()) as { error: { code: string } };
    expect(sameIpErr.error.code).toBe("FREE_TRIAL_EXHAUSTED");

    /* 3. Different IP / VPN switch, SAME browser cookie -> blocked */
    const diffIpSameCookie = await app.request(
      "/api/v1/simulations",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "198.51.100.77",
          Cookie: cookiePair,
        },
        body: JSON.stringify({
          assets: [{ symbol: "BTC/USD", weight: 1, candles: syntheticCandles }],
          numPaths: 200,
        }),
      },
      TEST_ENV
    );
    expect(diffIpSameCookie.status).toBe(401);

    /* 4. Connecting & signing in with a wallet immediately unlocks unlimited runs */
    const walletToken = await signInWallet(WALLET_A);
    const authedRun = await app.request(
      "/api/v1/backtests",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "203.0.113.44",
          Authorization: `Bearer ${walletToken}`,
        },
        body: JSON.stringify({
          strategy: createStarterStrategy("BTC/USD"),
          symbol: "BTC/USD",
          candles: syntheticCandles,
        }),
      },
      TEST_ENV
    );
    expect(authedRun.status).toBe(200);
  });

  it("enforces onchain $GRNT holder tiers: ceilings, daily run quotas, API key limits, and compute quote discounts", async () => {
    const syntheticCandles = Array.from({ length: 45 }, (_, i) => ({
      timestamp: new Date((1_710_000_000 + i * 86_400) * 1000).toISOString(),
      unixSeconds: 1_710_000_000 + i * 86_400,
      open: 100 + i,
      high: 103 + i,
      low: 98 + i,
      close: 101 + i,
      volume: 1200,
    }));

    /* Wallet A starts as Observer (0 GRNT) */
    const tokenA = await signInWallet(WALLET_A);

    /* 1. Observer (0 GRNT) cannot run 2,500 Monte Carlo paths (ceiling is 1,000) */
    const highPathsBlocked = await app.request(
      "/api/v1/simulations",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({
          assets: [{ symbol: "BTC/USD", weight: 1, candles: syntheticCandles }],
          numPaths: 2_500,
        }),
      },
      TEST_ENV
    );
    expect(highPathsBlocked.status).toBe(403);
    const blockedJson = (await highPathsBlocked.json()) as { error: { code: string } };
    expect(blockedJson.error.code).toBe("TIER_UPGRADE_REQUIRED");

    /* 2. Observer gets 5 daily runs, then 6th is blocked with TIER_DAILY_LIMIT_REACHED */
    for (let i = 0; i < 5; i++) {
      const okRun = await app.request(
        "/api/v1/simulations",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${tokenA}`,
          },
          body: JSON.stringify({
            assets: [{ symbol: "BTC/USD", weight: 1, candles: syntheticCandles }],
            numPaths: 500,
          }),
        },
        TEST_ENV
      );
      expect(okRun.status).toBe(200);
    }

    const sixthRun = await app.request(
      "/api/v1/simulations",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({
          assets: [{ symbol: "BTC/USD", weight: 1, candles: syntheticCandles }],
          numPaths: 500,
        }),
      },
      TEST_ENV
    );
    expect(sixthRun.status).toBe(403);
    const sixthJson = (await sixthRun.json()) as { error: { code: string } };
    expect(sixthJson.error.code).toBe("TIER_DAILY_LIMIT_REACHED");

    /* 3. Observer baseline compute quote vs Strategist (1.2M GRNT -> 50% discount) vs Autonomous Desk (5.5M GRNT -> 100% CPU discount) */
    const paymentsTestEnv: WorkerEnv = { ...TEST_ENV, PAYMENTS_ENABLED: "true" };
    const baseQuoteRes = await app.request(
      "/api/v1/compute/quote",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({
          operation: "simulate",
          input: { numPaths: 5_000 },
        }),
      },
      paymentsTestEnv
    );
    expect(baseQuoteRes.status).toBe(200);
    const baseAmount = (
      (await baseQuoteRes.json()) as { data: { quote: { priceMinorUnits: number } } }
    ).data.quote.priceMinorUnits;
    expect(baseAmount).toBeGreaterThan(0);

    /* Observer allows max 2 active Agent API keys; 3rd is blocked with TIER_UPGRADE_REQUIRED */
    for (let k = 1; k <= 2; k++) {
      const keyRes = await app.request(
        "/api/v1/api-keys",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${tokenA}`,
          },
          body: JSON.stringify({ name: `Observer Key ${k}` }),
        },
        TEST_ENV
      );
      expect(keyRes.status).toBe(201);
    }
    const thirdKeyRes = await app.request(
      "/api/v1/api-keys",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({ name: "Observer Key 3" }),
      },
      TEST_ENV
    );
    expect(thirdKeyRes.status).toBe(403);

    const holderMockJson = JSON.stringify({
      [WALLET_A.address.toLowerCase()]: 1_200_000,
      [WALLET_B.address.toLowerCase()]: 5_500_000,
    });
    const strategistFreeEnv: WorkerEnv = {
      ...TEST_ENV,
      TEST_MOCK_GRNT_BALANCES: holderMockJson,
    };
    const strategistEnv: WorkerEnv = {
      ...TEST_ENV,
      PAYMENTS_ENABLED: "true",
      TEST_MOCK_GRNT_BALANCES: holderMockJson,
    };

    /* Wallet A now holds 1.2M GRNT -> Strategist: 6th daily run & 5,000 paths succeed, 50% quote discount */
    const strategistRun = await app.request(
      "/api/v1/simulations",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({
          assets: [{ symbol: "BTC/USD", weight: 1, candles: syntheticCandles }],
          numPaths: 5_000,
        }),
      },
      strategistFreeEnv
    );
    expect(strategistRun.status).toBe(200);

    const strategistQuoteRes = await app.request(
      "/api/v1/compute/quote",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({
          operation: "simulate",
          input: { numPaths: 5_000 },
        }),
      },
      strategistEnv
    );
    const strategistAmount = (
      (await strategistQuoteRes.json()) as { data: { quote: { priceMinorUnits: number } } }
    ).data.quote.priceMinorUnits;
    expect(strategistAmount).toBe(Math.round(baseAmount * 0.5));

    /* Wallet B holds 5.5M GRNT -> Autonomous Desk: Unlimited daily runs & 100% CPU quote discount (0 minor units) */
    const tokenB = await signInWallet(WALLET_B);
    const tierCheckB = await app.request(
      "/api/v1/token/tier",
      { headers: { Authorization: `Bearer ${tokenB}` } },
      strategistEnv
    );
    const tierDataB = (
      (await tierCheckB.json()) as {
        data: { tier: { id: string; discountPct: number }; dailyRunsLimit: number | null };
      }
    ).data;
    expect(tierDataB.tier.id).toBe("autonomous_desk");
    expect(tierDataB.tier.discountPct).toBe(100);
    expect(tierDataB.dailyRunsLimit).toBeNull();

    const deskQuoteRes = await app.request(
      "/api/v1/compute/quote",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenB}`,
        },
        body: JSON.stringify({
          operation: "simulate",
          input: { numPaths: 5_000 },
        }),
      },
      strategistEnv
    );
    const deskAmount = (
      (await deskQuoteRes.json()) as { data: { quote: { priceMinorUnits: number } } }
    ).data.quote.priceMinorUnits;
    expect(deskAmount).toBe(0);
  });
});
