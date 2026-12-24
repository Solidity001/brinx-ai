import { useWorkspaceStore } from "./store";

const GUEST_ID_STORAGE_KEY = "girnt_guest_id_v1";
let memoryGuestId: string | null = null;

function getOrCreateGuestId(): string {
  try {
    if (typeof window !== "undefined") {
      const existing = window.localStorage.getItem(GUEST_ID_STORAGE_KEY);
      if (existing && existing.length >= 16) {
        return existing;
      }
      const created =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID().replace(/-/g, "")
          : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
      window.localStorage.setItem(GUEST_ID_STORAGE_KEY, created);
      return created;
    }
  } catch {
    /* ignore storage restrictions */
  }
  if (!memoryGuestId) {
    memoryGuestId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
  }
  return memoryGuestId;
}

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = useWorkspaceStore.getState().sessionToken;
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!headers.has("X-Girnt-Guest-Id")) {
    headers.set("X-Girnt-Guest-Id", getOrCreateGuestId());
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: "include",
  });

  const json = (await res.json().catch(() => null)) as
    | { ok: true; data: T & { freeTrialConsumed?: boolean } }
    | { ok: false; error?: { code?: string; message?: string } }
    | null;

  if (!res.ok || !json || json.ok === false) {
    const code =
      (json && "error" in json && json.error?.code) || `HTTP_${res.status}`;
    if (code === "FREE_TRIAL_EXHAUSTED") {
      useWorkspaceStore.getState().setFreeRunAvailable(false);
    }
    const msg =
      (json && "error" in json && json.error?.message) ||
      `Request failed with status ${res.status}`;
    throw new ApiClientError(res.status, code, msg);
  }

  if (json.data && typeof json.data === "object" && "freeTrialConsumed" in json.data && json.data.freeTrialConsumed) {
    useWorkspaceStore.getState().setFreeRunAvailable(false);
  }

  return json.data;
}

export function trackProductEvent(
  eventName: string,
  properties?: Record<string, unknown>
): void {
  apiFetch("/api/v1/events", {
    method: "POST",
    body: JSON.stringify({ eventName, properties }),
  }).catch(() => {});
}
