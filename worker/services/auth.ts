import { verifyMessage } from "viem";
import { computeHashHex } from "@girnt/strategy-schema";
import type { AuthenticatedContext, WorkerEnv } from "../types";
import type { Repository } from "./repository";

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export interface SessionPayload {
  sub: string;
  wal: string;
  cid: number;
  rol: "user" | "admin";
  iat: number;
  exp: number;
}

export async function issueSessionToken(
  payload: Omit<SessionPayload, "iat" | "exp">,
  env: WorkerEnv
): Promise<string> {
  const secret = env.SESSION_SIGNING_SECRET || "girnt-default-ephemeral-signing-key";
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: SessionPayload = {
    ...payload,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const bodyB64 = base64UrlEncode(new TextEncoder().encode(JSON.stringify(fullPayload)));
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(bodyB64));
  const sigB64 = base64UrlEncode(new Uint8Array(sigBuf));
  return `girnt_sess.${bodyB64}.${sigB64}`;
}

export async function verifySessionToken(
  token: string,
  env: WorkerEnv
): Promise<SessionPayload | null> {
  if (!token.startsWith("girnt_sess.")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [, bodyB64, sigB64] = parts as [string, string, string];
  const secret = env.SESSION_SIGNING_SECRET || "girnt-default-ephemeral-signing-key";

  try {
    const key = await importHmacKey(secret);
    const sigBytes = base64UrlDecode(sigB64);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(bodyB64)
    );
    if (!valid) return null;

    const decoded = JSON.parse(new TextDecoder().decode(base64UrlDecode(bodyB64))) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!decoded.exp || decoded.exp <= now) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function buildWalletAuthMessage(params: {
  domain: string;
  address: string;
  uri: string;
  chainId: number;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
}): string {
  return [
    `${params.domain} wants you to sign in with your Ethereum account:`,
    params.address,
    "",
    "Sign in to BRINX Computational Trading Infrastructure. This signature verifies wallet ownership and never grants custody or spending permissions.",
    "",
    `URI: ${params.uri}`,
    "Version: 1",
    `Chain ID: ${params.chainId}`,
    `Nonce: ${params.nonce}`,
    `Issued At: ${params.issuedAt}`,
    `Expiration Time: ${params.expirationTime}`,
  ].join("\n");
}

export async function verifySignedWalletAuth(params: {
  address: string;
  message: string;
  signature: `0x${string}`;
}): Promise<boolean> {
  try {
    return await verifyMessage({
      address: params.address as `0x${string}`,
      message: params.message,
      signature: params.signature,
    });
  } catch {
    return false;
  }
}

export async function generateScopedApiKey(): Promise<{
  plaintextKey: string;
  keyHash: string;
  keyPrefix: string;
}> {
  const randBytes = new Uint8Array(24);
  crypto.getRandomValues(randBytes);
  const randomPart = base64UrlEncode(randBytes);
  const plaintextKey = `gk_live_${randomPart}`;
  const keyHash = await computeHashHex(plaintextKey);
  const keyPrefix = plaintextKey.slice(0, 14);
  return { plaintextKey, keyHash, keyPrefix };
}

export function isWalletAllowlistedAdmin(address: string | null, env: WorkerEnv): boolean {
  if (!address || !env.ADMIN_WALLET_ALLOWLIST) return false;
  const allowlist = env.ADMIN_WALLET_ALLOWLIST.split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(address.toLowerCase());
}

export async function resolveAuthContext(
  req: Request,
  env: WorkerEnv,
  repo: Repository
): Promise<AuthenticatedContext | null> {
  const authHeader = req.headers.get("Authorization") ?? "";
  const apiKeyHeader = req.headers.get("X-API-Key") ?? "";

  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const candidateKey = apiKeyHeader.trim() || (bearerToken.startsWith("gk_live_") ? bearerToken : "");

  /* 1. Scoped Agent API Key */
  if (candidateKey.startsWith("gk_live_")) {
    if (env.AGENT_API_ENABLED === "false") {
      return null;
    }
    const keyHash = await computeHashHex(candidateKey);
    const keyRecord = await repo.getApiKeyByHash(keyHash);
    if (!keyRecord || keyRecord.revokedAt !== null) {
      return null;
    }
    await repo.touchApiKey(keyRecord.id);
    const profile = await repo.getProfileById(keyRecord.userId);
    const wallets = await repo.listWalletsByUser(keyRecord.userId);
    const primaryWallet = wallets[0] ?? null;

    return {
      userId: keyRecord.userId,
      walletAddress: primaryWallet?.address ?? null,
      chainId: primaryWallet?.chainId ?? null,
      role: profile?.role ?? "user",
      authMethod: "api_key",
      apiKeyId: keyRecord.id,
      scopes: keyRecord.scopes,
      perJobLimitMinorUnits: keyRecord.perJobLimitMinorUnits,
      dailyBudgetMinorUnits: keyRecord.dailyBudgetMinorUnits,
    };
  }

  /* 2. Signed Session Token (Authorization Bearer or Cookie) */
  let sessToken = bearerToken.startsWith("girnt_sess.") ? bearerToken : "";
  if (!sessToken) {
    const cookieHeader = req.headers.get("Cookie") ?? "";
    const match = cookieHeader.match(/(?:^|;\s*)girnt_session=([^;]+)/);
    if (match?.[1]) {
      sessToken = decodeURIComponent(match[1]);
    }
  }

  if (sessToken) {
    const verified = await verifySessionToken(sessToken, env);
    if (!verified) return null;

    const isAdmin =
      verified.rol === "admin" || isWalletAllowlistedAdmin(verified.wal, env);

    return {
      userId: verified.sub,
      walletAddress: verified.wal,
      chainId: verified.cid,
      role: isAdmin ? "admin" : "user",
      authMethod: "session",
      apiKeyId: null,
      scopes: ["markets:read", "research:run", "jobs:read", "jobs:write", "account:manage"],
      perJobLimitMinorUnits: null,
      dailyBudgetMinorUnits: null,
    };
  }

  return null;
}

export function hasRequiredScope(auth: AuthenticatedContext, requiredScope: string): boolean {
  return auth.scopes.includes(requiredScope) || auth.scopes.includes("*");
}

/* Sliding-window in-memory rate limiter per Worker isolate */
const rateBuckets = new Map<string, { count: number; resetAtMs: number }>();

export function checkRateLimit(
  identifier: string,
  limitPerMinute: number
): { allowed: boolean; remaining: number; resetAtMs: number } {
  const now = Date.now();
  const existing = rateBuckets.get(identifier);
  if (!existing || existing.resetAtMs <= now) {
    const resetAtMs = now + 60_000;
    rateBuckets.set(identifier, { count: 1, resetAtMs });
    return { allowed: true, remaining: Math.max(0, limitPerMinute - 1), resetAtMs };
  }
  existing.count += 1;
  const allowed = existing.count <= limitPerMinute;
  return {
    allowed,
    remaining: Math.max(0, limitPerMinute - existing.count),
    resetAtMs: existing.resetAtMs,
  };
}

export function resetRateLimitsForTests(): void {
  rateBuckets.clear();
}
