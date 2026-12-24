import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics, parseAbiItem } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { app } from "../worker/app";
import { getRepository, resetMemoryRepositoryForTests } from "../worker/services/repository";
import { resetRateLimitsForTests } from "../worker/services/auth";
import { setReceiptFetcherForTests } from "../worker/services/payments";
import type { WorkerEnv } from "../worker/types";

const PAYER = privateKeyToAccount(
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
);
const OTHER_USER = privateKeyToAccount(
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"
);

const TREASURY = "0x1111111111111111111111111111111111111111";
const TESTNET_USDG = "0x2222222222222222222222222222222222222222";
const WRONG_TOKEN = "0x3333333333333333333333333333333333333333";

const PAY_ENV: WorkerEnv = {
  SESSION_SIGNING_SECRET: "test-payment-hmac-secret-32-chars-minimum",
  PAYMENTS_ENABLED: "true",
  MAINNET_PAYMENTS_ENABLED: "false",
  ROBINHOOD_CHAIN_ID: "46630",
  USDG_CONTRACT_ADDRESS: TESTNET_USDG,
  TREASURY_WALLET_ADDRESS: TREASURY,
};

const TRANSFER_EVENT = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)"
);

function buildTransferReceipt(params: {
  tokenAddress?: string;
  from?: `0x${string}`;
  to?: `0x${string}`;
  amountMinorUnits: bigint;
  status?: "success" | "reverted";
}) {
  const topics = encodeEventTopics({
    abi: [TRANSFER_EVENT],
    eventName: "Transfer",
    args: {
      from: params.from ?? PAYER.address,
      to: (params.to ?? TREASURY) as `0x${string}`,
    },
  });
  const data = encodeAbiParameters([{ type: "uint256" }], [params.amountMinorUnits]);
  return {
    latestBlock: 120_005n,
    receipt: {
      status: params.status ?? ("success" as const),
      blockNumber: 120_000n,
      from: params.from ?? PAYER.address,
      to: params.tokenAddress ?? TESTNET_USDG,
      logs: [
        {
          address: params.tokenAddress ?? TESTNET_USDG,
          topics: topics as [`0x${string}`, ...`0x${string}`[]],
          data,
          logIndex: 0,
        },
      ],
    },
  };
}

async function login(account: ReturnType<typeof privateKeyToAccount>): Promise<string> {
  const cRes = await app.request(
    "/api/v1/auth/nonce",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: account.address, chainId: 46630 }),
    },
    PAY_ENV
  );
  const { nonce, message } = (
    (await cRes.json()) as { data: { nonce: string; message: string } }
  ).data;
  const signature = await account.signMessage({ message });
  const vRes = await app.request(
    "/api/v1/auth/verify",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        address: account.address,
        chainId: 46630,
        nonce,
        message,
        signature,
      }),
    },
    PAY_ENV
  );
  return ((await vRes.json()) as { data: { token: string } }).data.token;
}

describe("Robinhood Chain USDG Payment Verification & Replay Protection", () => {
  beforeEach(() => {
    resetMemoryRepositoryForTests();
    resetRateLimitsForTests();
  });

  afterEach(() => {
    setReceiptFetcherForTests(null);
  });

  it("verifies a valid USDG payment and blocks duplicate replay", async () => {
    const token = await login(PAYER);
    const qRes = await app.request(
      "/api/v1/compute/quote",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          operation: "optimize",
          input: { symbol: "BTC/USD", maxEvaluations: 80 },
        }),
      },
      PAY_ENV
    );
    expect(qRes.status).toBe(200);
    const { quote } = (
      (await qRes.json()) as { data: { quote: { id: string; priceMinorUnits: number } } }
    ).data;
    expect(quote.priceMinorUnits).toBe(1_990_000);

    const txHash = `0x${"a".repeat(64)}`;
    setReceiptFetcherForTests(async () =>
      buildTransferReceipt({ amountMinorUnits: BigInt(quote.priceMinorUnits) })
    );

    const verifyOk = await app.request(
      "/api/v1/payments/verify",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          quoteId: quote.id,
          transactionHash: txHash,
          chainId: 46630,
        }),
      },
      PAY_ENV
    );
    expect(verifyOk.status).toBe(200);

    /* Attempt to replay the same txHash on a second quote -> rejected with 409 CONFLICT */
    const qRes2 = await app.request(
      "/api/v1/compute/quote",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          operation: "optimize",
          input: { symbol: "ETH/USD", maxEvaluations: 80 },
        }),
      },
      PAY_ENV
    );
    const quote2 = ((await qRes2.json()) as { data: { quote: { id: string } } }).data.quote;

    const replayRes = await app.request(
      "/api/v1/payments/verify",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          quoteId: quote2.id,
          transactionHash: txHash,
          chainId: 46630,
        }),
      },
      PAY_ENV
    );
    expect(replayRes.status).toBe(409);
  });

  it("rejects wrong token, wrong network, mainnet disabled, underpayment, invalid quote, expired quote, and unauthorized payer", async () => {
    const token = await login(PAYER);
    const otherToken = await login(OTHER_USER);

    const qRes = await app.request(
      "/api/v1/compute/quote",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          operation: "backtest",
          input: { symbol: "BTC/USD", limit: 1000 },
        }),
      },
      PAY_ENV
    );
    const quote = (
      (await qRes.json()) as { data: { quote: { id: string; priceMinorUnits: number } } }
    ).data.quote;
    expect(quote.priceMinorUnits).toBe(490_000);

    /* 1. Invalid quote ID */
    const badQuote = await app.request(
      "/api/v1/payments/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          quoteId: "00000000-0000-4000-8000-000000000099",
          transactionHash: `0x${"b".repeat(64)}`,
          chainId: 46630,
        }),
      },
      PAY_ENV
    );
    expect(((await badQuote.json()) as { error: { code: string } }).error.code).toBe(
      "INVALID_QUOTE"
    );

    /* 2. Cross-account claim attempt by OTHER_USER */
    const crossUser = await app.request(
      "/api/v1/payments/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${otherToken}` },
        body: JSON.stringify({
          quoteId: quote.id,
          transactionHash: `0x${"b".repeat(64)}`,
          chainId: 46630,
        }),
      },
      PAY_ENV
    );
    expect(crossUser.status).toBe(403);

    /* 3. Mainnet disabled guard (4663) */
    const mainnetBlocked = await app.request(
      "/api/v1/payments/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          quoteId: quote.id,
          transactionHash: `0x${"c".repeat(64)}`,
          chainId: 4663,
        }),
      },
      PAY_ENV
    );
    expect(((await mainnetBlocked.json()) as { error: { code: string } }).error.code).toBe(
      "MAINNET_PAYMENTS_DISABLED"
    );

    /* 4. Wrong network ID (e.g., 1) */
    const wrongChain = await app.request(
      "/api/v1/payments/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          quoteId: quote.id,
          transactionHash: `0x${"d".repeat(64)}`,
          chainId: 1,
        }),
      },
      PAY_ENV
    );
    expect(((await wrongChain.json()) as { error: { code: string } }).error.code).toBe(
      "UNSUPPORTED_NETWORK"
    );

    /* 5. Wrong ERC-20 token contract */
    setReceiptFetcherForTests(async () =>
      buildTransferReceipt({
        tokenAddress: WRONG_TOKEN,
        amountMinorUnits: BigInt(quote.priceMinorUnits),
      })
    );
    const wrongTokenRes = await app.request(
      "/api/v1/payments/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          quoteId: quote.id,
          transactionHash: `0x${"e".repeat(64)}`,
          chainId: 46630,
        }),
      },
      PAY_ENV
    );
    expect(((await wrongTokenRes.json()) as { error: { code: string } }).error.code).toBe(
      "INVALID_TOKEN_TRANSFER"
    );

    /* 6. Insufficient amount (underpaid by 1 minor unit) */
    setReceiptFetcherForTests(async () =>
      buildTransferReceipt({
        amountMinorUnits: BigInt(quote.priceMinorUnits - 1),
      })
    );
    const underpaidRes = await app.request(
      "/api/v1/payments/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          quoteId: quote.id,
          transactionHash: `0x${"f".repeat(64)}`,
          chainId: 46630,
        }),
      },
      PAY_ENV
    );
    expect(((await underpaidRes.json()) as { error: { code: string } }).error.code).toBe(
      "INCORRECT_AMOUNT"
    );

    /* 7. Unauthorized onchain sender (sent from OTHER_USER wallet instead of PAYER wallet) */
    setReceiptFetcherForTests(async () =>
      buildTransferReceipt({
        from: OTHER_USER.address,
        amountMinorUnits: BigInt(quote.priceMinorUnits),
      })
    );
    const wrongSenderRes = await app.request(
      "/api/v1/payments/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          quoteId: quote.id,
          transactionHash: `0x${"9".repeat(64)}`,
          chainId: 46630,
        }),
      },
      PAY_ENV
    );
    expect(wrongSenderRes.status).toBe(403);

    /* 8. Expired quote */
    const repo = getRepository(PAY_ENV);
    const ownerUserId = (await repo.getQuoteById(quote.id))!.userId;
    const expiredQuote = await repo.createComputeQuote({
      userId: ownerUserId,
      operation: "backtest",
      tier: "standard",
      inputHash: "expired-hash",
      priceMinorUnits: 490_000,
      currency: "USDG",
      chainId: 46630,
      tokenAddress: TESTNET_USDG,
      recipientAddress: TREASURY,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    await repo.expireStaleQuotes();

    const expiredRes = await app.request(
      "/api/v1/payments/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          quoteId: expiredQuote.id,
          transactionHash: `0x${"8".repeat(64)}`,
          chainId: 46630,
        }),
      },
      PAY_ENV
    );
    expect(((await expiredRes.json()) as { error: { code: string } }).error.code).toBe(
      "EXPIRED_QUOTE"
    );
  });
});
