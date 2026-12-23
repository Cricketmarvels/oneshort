import type { S } from "@cm/shared";

import { tokens } from "./tokens";

export const API_URL = import.meta.env.VITE_API_URL ?? "/api/v1";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

type ErrorBody = { error?: { code?: string; message?: string } };

let onSessionExpired: () => void = () => undefined;
export function setSessionExpiredHandler(fn: () => void) { onSessionExpired = fn; }

let refreshing: Promise<S<"TokenOut"> | null> | null = null;
export function refresh(): Promise<S<"TokenOut"> | null> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const rt = tokens.getRefresh();
    if (!rt) return null;
    const r = await fetch(`${API_URL}/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: rt }) });
    if (r.status === 401 || r.status === 403) { tokens.clear(); return null; }
    if (!r.ok) throw new ApiError(r.status, "REFRESH_UNAVAILABLE", "Can't reach the server right now. Try again.");
    const d = ((await r.json()) as { data: S<"TokenOut"> }).data;
    tokens.setAccess(d.access_token);
    tokens.setRefresh(d.refresh_token);
    return d;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export type Query = Record<string, string | number | boolean | undefined | null>;
type Opts = { method?: string; body?: unknown; query?: Query; form?: FormData; headers?: Record<string, string>; signal?: AbortSignal };

export const qs = (q?: Query) => (q ? "?" + Object.entries(q).filter(([, v]) => v != null && v !== "").map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&") : "");

/** Typed fetch: unwraps `{data}` (or returns the whole paged envelope), retries once after renewing an expired token. */
export async function api<T>(path: string, opts: Opts = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (tokens.access) headers.Authorization = `Bearer ${tokens.access}`;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.form ? 60_000 : 20_000);
  opts.signal?.addEventListener("abort", () => ctl.abort());
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}${qs(opts.query)}`, { method: opts.method ?? "GET", headers, body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined), signal: ctl.signal });
  } catch {
    if (ctl.signal.aborted && !opts.signal?.aborted) throw new ApiError(0, "NETWORK_TIMEOUT", "The server is taking too long. Check your connection and try again.");
    throw new ApiError(0, "NETWORK_ERROR", "Can't reach the server. Check your connection.");
  } finally { clearTimeout(timer); }
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => ({}))) as { data?: T } & ErrorBody;
  if (!res.ok) {
    const code = json.error?.code ?? "HTTP_ERROR";
    if (res.status === 401 && code === "TOKEN_EXPIRED" && !retried) {
      const renewed = await refresh().catch((e: unknown) => { throw e instanceof ApiError ? e : new ApiError(0, "NETWORK_ERROR", "Can't reach the server. Check your connection."); });
      if (renewed) return api<T>(path, opts, true);
    }
    if (res.status === 401 && tokens.access) onSessionExpired();
    throw new ApiError(res.status, code, json.error?.message ?? "Something went wrong");
  }
  return ("meta" in json ? json : json.data) as T;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
export const errorCode = (e: unknown) => (e instanceof ApiError ? e.code : null);

/** Media URLs come back relative to the API; make them loadable from the page. */
export const mediaUrl = (u: string | null | undefined) => (!u ? null : /^https?:/.test(u) ? u : u.startsWith("/") ? u : `${API_URL}/${u}`);
