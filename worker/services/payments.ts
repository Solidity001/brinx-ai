import { createPublicClient, decodeEventLog, http, parseAbi } from "viem";
import {
  ROBINHOOD_MAINNET,
  ROBINHOOD_TESTNET,
  USDG_MAINNET_ADDRESS,
  type AuthenticatedContext,
  type PaymentRecord,
  type WorkerEnv,
} from "../types";
import type { Repository } from "./repository";

const ERC20_TRANSFER_ABI = parseAbi([
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "event QuotePaid(bytes32 indexed quoteId, address indexed payer, address indexed token, uint256 amount)",
]);

export interface OnchainTxReceiptLike {
  status: "success" | "reverted";
  blockNumber: bigint;
  from: string;
  to: string | null;
  logs: Array<{
    address: string;
    data: `0x${string}`;
    topics: [`0x${string}`, ...`0x${string}`[]] | [];
    logIndex: number;
  }>;
}

export type ReceiptFetcher = (params: {
  chainId: number;
  rpcUrl: string;
  txHash: `0x${string}`;
}) => Promise<{ receipt: OnchainTxReceiptLike | null; latestBlock: bigint }>;

let customReceiptFetcherForTests: ReceiptFetcher | null = null;

export function setReceiptFetcherForTests(fn: ReceiptFetcher | null): void {
  customReceiptFetcherForTests = fn;
}

async function defaultFetchReceipt(params: {
  chainId: number;
  rpcUrl: string;
  txHash: `0x${string}`;
}): Promise<{ receipt: OnchainTxReceiptLike | null; latestBlock: bigint }> {
  const client = createPublicClient({
    transport: http(params.rpcUrl, {
      fetchOptions: {
        headers: { "User-Agent": "Girnt/0.1" },
      },
      timeout: 8_000,
    }),
  });

  const [receipt, latestBlock] = await Promise.all([
    client.getTransactionReceipt({ hash: params.txHash }).catch(() => null),
    client.getBlockNumber(),
  ]);

  if (!receipt) {
    return { receipt: null, latestBlock };
  }

  return {
    latestBlock,
    receipt: {
      status: receipt.status,
      blockNumber: receipt.blockNumber,
      from: receipt.from,
      to: receipt.to,
      logs: receipt.logs.map((l, idx) => ({
        address: l.address,
        data: l.data,
        topics: l.topics as [`0x${string}`, ...`0x${string}`[]] | [],
        logIndex: typeof l.logIndex === "number" ? l.logIndex : idx,
      })),
    },
  };
}

export async function verifyAndRecordOnchainPayment(params: {
  auth: AuthenticatedContext;
  quoteId: string;
  chainId: number;
  transactionHash: string;
  env: WorkerEnv;
  repo: Repository;
}): Promise<PaymentRecord> {
  const { auth, quoteId, chainId, env, repo } = params;
  const txHash = params.transactionHash.trim().toLowerCase() as `0x${string}`;

  if (!/^0x[a-f0-9]{64}$/.test(txHash)) {
    throw new Error("INVALID_TX_HASH: Transaction hash must be a 32-byte hex string.");
  }

  if (env.PAYMENTS_ENABLED !== "true") {
    throw new Error(
      "PAYMENTS_DISABLED: Onchain payment verification is currently disabled in server configuration."
    );
  }

  if (chainId === ROBINHOOD_MAINNET.chainId && env.MAINNET_PAYMENTS_ENABLED !== "true") {
    throw new Error(
      "MAINNET_PAYMENTS_DISABLED: Mainnet payments on Robinhood Chain (4663) are disabled until testing sign-off."
    );
  }

  if (chainId !== ROBINHOOD_TESTNET.chainId && chainId !== ROBINHOOD_MAINNET.chainId) {
    throw new Error(
      `UNSUPPORTED_NETWORK: Expected Robinhood Chain Testnet (46630) or Mainnet (4663), received ${chainId}.`
    );
  }

  const quote = await repo.getQuoteById(quoteId);
  if (!quote) {
    throw new Error("INVALID_QUOTE: Compute quote does not exist.");
  }
  if (quote.userId !== auth.userId) {
    throw new Error("UNAUTHORIZED_QUOTE_CLAIM: Quote belongs to a different account.");
  }
  if (quote.status === "expired") {
    throw new Error("EXPIRED_QUOTE: Compute quote expired before payment verification.");
  }
  if (quote.status === "consumed" || quote.status === "authorized") {
    const existingPayment = await repo.getPaymentByQuoteId(quote.id);
    if (existingPayment && existingPayment.transactionHash === txHash) {
      return existingPayment;
    }
    throw new Error("QUOTE_ALREADY_PAID: Quote has already been paid.");
  }
  if (quote.chainId !== chainId) {
    throw new Error(
      `INCORRECT_NETWORK: Quote requires chain ${quote.chainId}, transaction submitted on ${chainId}.`
    );
  }

  const verifiedWallets = await repo.listWalletsByUser(auth.userId);
  const allowedPayers = new Set(verifiedWallets.map((w) => w.address.toLowerCase()));
  if (auth.walletAddress) {
    allowedPayers.add(auth.walletAddress.toLowerCase());
  }
  if (allowedPayers.size === 0) {
    throw new Error("WALLET_REQUIRED: Authenticated user has no verified wallet address.");
  }

  const expectedToken = (
    quote.tokenAddress ||
    env.USDG_CONTRACT_ADDRESS ||
    USDG_MAINNET_ADDRESS
  ).toLowerCase();

  const expectedRecipient = (
    quote.recipientAddress ||
    env.PAYMENT_CONTRACT_ADDRESS ||
    env.TREASURY_WALLET_ADDRESS ||
    ""
  ).toLowerCase();

  if (
    !expectedRecipient ||
    expectedRecipient === "0x0000000000000000000000000000000000000000"
  ) {
    throw new Error(
      "TREASURY_UNCONFIGURED: TREASURY_WALLET_ADDRESS or PAYMENT_CONTRACT_ADDRESS must be configured."
    );
  }

  const rpcUrl =
    chainId === ROBINHOOD_MAINNET.chainId
      ? env.ROBINHOOD_MAINNET_RPC_URL || ROBINHOOD_MAINNET.rpcUrl
      : env.ROBINHOOD_RPC_URL || ROBINHOOD_TESTNET.rpcUrl;

  const fetcher = customReceiptFetcherForTests ?? defaultFetchReceipt;
  const { receipt, latestBlock } = await fetcher({ chainId, rpcUrl, txHash });

  if (!receipt) {
    throw new Error("TX_NOT_FOUND: Transaction receipt not found on Robinhood Chain yet.");
  }
  if (receipt.status !== "success") {
    throw new Error("TX_REVERTED: Onchain transaction reverted.");
  }
  if (latestBlock < receipt.blockNumber) {
    throw new Error("CONFIRMATIONS_PENDING: Waiting for block confirmation.");
  }

  const requiredMinor = BigInt(quote.priceMinorUnits);
  let matchedTransfer: {
    logIndex: number;
    from: string;
    to: string;
    amount: bigint;
    token: string;
  } | null = null;

  for (const log of receipt.logs) {
    const logAddr = log.address.toLowerCase();
    if (logAddr !== expectedToken) {
      continue;
    }
    if (log.topics.length === 0) continue;

    try {
      const decoded = decodeEventLog({
        abi: ERC20_TRANSFER_ABI,
        data: log.data,
        topics: log.topics,
      });

      if (decoded.eventName === "Transfer") {
        const fromAddr = decoded.args.from.toLowerCase();
        const toAddr = decoded.args.to.toLowerCase();
        const value = decoded.args.value;

        if (!allowedPayers.has(fromAddr)) {
          throw new Error(
            "UNAUTHORIZED_PAYER: Token transfer sender does not match authenticated user wallet."
          );
        }
        if (toAddr !== expectedRecipient) {
          continue;
        }
        if (value < requiredMinor) {
          throw new Error(
            `INCORRECT_AMOUNT: Paid ${value.toString()} minor units, quote requires ${requiredMinor.toString()}.`
          );
        }

        matchedTransfer = {
          logIndex: log.logIndex,
          from: fromAddr,
          to: toAddr,
          amount: value,
          token: logAddr,
        };
        break;
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.startsWith("UNAUTHORIZED_PAYER:") ||
          err.message.startsWith("INCORRECT_AMOUNT:"))
      ) {
        throw err;
      }
    }
  }

  if (!matchedTransfer) {
    throw new Error(
      "INVALID_TOKEN_TRANSFER: No matching USDG Transfer event to configured treasury/payment contract found in receipt."
    );
  }

  const recorded = await repo.recordConfirmedPayment({
    userId: auth.userId,
    quoteId: quote.id,
    jobId: null,
    chainId,
    transactionHash: txHash,
    logIndex: matchedTransfer.logIndex,
    payerAddress: matchedTransfer.from,
    recipientAddress: matchedTransfer.to,
    tokenAddress: matchedTransfer.token,
    amountMinorUnits: Number(matchedTransfer.amount),
  });

  return recorded;
}
