import type { Context } from "hono";
import { computeHashHex } from "@girnt/strategy-schema";
import { hasRequiredScope } from "./auth";
import type { Repository } from "./repository";
import type { AuthenticatedContext, WorkerEnv } from "../types";

export const GUEST_TRIAL_USER_ID = "00000000-0000-4000-8000-000000000001";
const TRIAL_COOKIE_NAME = "girnt_trial";

export const GUEST_AUTH_CONTEXT: AuthenticatedContext = {
  userId: GUEST_TRIAL_USER_ID,
  walletAddress: null,
  chainId: null,
  role: "user",
  authMethod: "session",
  apiKeyId: null,
  scopes: ["research:run"],
  perJobLimitMinorUnits: null,
  dailyBudgetMinorUnits: null,
};

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      const v = part.slice(idx + 1).trim();
      if (v.length >= 8 && v.length <= 128) return v;
    }
  }
  return null;
}

function extractClientIp(req: Request): string {
  const cfIp = req.headers.get("CF-Connecting-IP")?.trim();
  if (cfIp) return cfIp;
  const xff = req.headers.get("X-Forwarded-For")?.split(",")[0]?.trim();
  if (xff) return xff;
  return "127.0.0.1";
}

export async function deriveGuestTrialIdentity(
  req: Request,
  env: WorkerEnv
): Promise<{
  keys: string[];
  cookieValue: string;
  isNewCookie: boolean;
}> {
  const salt = env.SESSION_SIGNING_SECRET || "girnt-trial-salt-v1";
  const ip = extractClientIp(req);
  const existingCookie = parseCookieValue(req.headers.get("Cookie") ?? undefined, TRIAL_COOKIE_NAME);
  const cookieValue = existingCookie || crypto.randomUUID().replace(/-/g, "");
  const clientGuestHeader = req.headers.get("X-Girnt-Guest-Id")?.trim() || "";

  const ipHash = await computeHashHex(`ip:${salt}:${ip}`);
  const ckHash = await computeHashHex(`ck:${salt}:${cookieValue}`);

  const keys = [`guest_trial:ip:${ipHash}`, `guest_trial:ck:${ckHash}`];

  if (clientGuestHeader.length >= 8 && clientGuestHeader.length <= 128) {
    const fpHash = await computeHashHex(`fp:${salt}:${clientGuestHeader}`);
    keys.push(`guest_trial:fp:${fpHash}`);
  }

  return {
    keys,
    cookieValue,
    isNewCookie: !existingCookie,
  };
}

export function attachTrialCookie(
  c: Context,
  cookieValue: string,
  reqUrl: string
): void {
  const isHttps = reqUrl.startsWith("https://");
  const secureFlag = isHttps ? "; Secure" : "";
  c.header(
    "Set-Cookie",
    `${TRIAL_COOKIE_NAME}=${cookieValue}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secureFlag}`,
    { append: true }
  );
}

export async function resolveComputeAccess(params: {
  c: Context<{ Bindings: WorkerEnv; Variables: { requestId: string; auth: AuthenticatedContext | null } }>;
  repo: Repository;
  operation: string;
}): Promise<
  | {
      allowed: true;
      auth: AuthenticatedContext;
      isGuestTrial: boolean;
      finalize: () => Promise<void>;
      release: () => Promise<void>;
    }
  | {
      allowed: false;
      status: 401 | 403;
      code: string;
      message: string;
    }
> {
  const existingAuth = params.c.get("auth");
  if (existingAuth) {
    if (!hasRequiredScope(existingAuth, "research:run")) {
      return {
        allowed: false,
        status: 403,
        code: "FORBIDDEN",
        message: "API key lacks research:run scope.",
      };
    }
    return {
      allowed: true,
      auth: existingAuth,
      isGuestTrial: false,
      finalize: async () => {},
      release: async () => {},
    };
  }

  const identity = await deriveGuestTrialIdentity(params.c.req.raw, params.c.env);
  attachTrialCookie(params.c, identity.cookieValue, params.c.req.url);

  const claimed = await params.repo.claimGuestTrial(identity.keys, params.operation);
  if (!claimed) {
    return {
      allowed: false,
      status: 401,
      code: "FREE_TRIAL_EXHAUSTED",
      message:
        "Your free guest run has already been used. Connect and sign in with your wallet for unlimited runs.",
    };
  }

  return {
    allowed: true,
    auth: GUEST_AUTH_CONTEXT,
    isGuestTrial: true,
    finalize: async () => {
      await params.repo.finalizeGuestTrial(identity.keys, params.operation);
    },
    release: async () => {
      await params.repo.releaseGuestTrial(identity.keys);
    },
  };
}
