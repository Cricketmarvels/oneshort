/**
 * The app's one query cache, kept on this device between opens so screens show the last data straight away and
 * refresh it in the background (instead of starting blank and waiting on the network every time).
 *
 * The saved copy belongs to one account: it is wiped on sign-out, on session expiry, and when someone else signs in.
 */
import { dehydrate, hydrate, QueryClient, type DehydratedState } from "@tanstack/react-query";

import { ApiError } from "./api";

const KEY = "oneshort.cache.v1";
const MAX_AGE = 24 * 60 * 60_000; // older saved data is dropped, not shown
const MAX_BYTES = 1_500_000; // stay well inside the browser's storage quota

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: MAX_AGE, // revisiting a tab shows its data at once (then refreshes if older than 30 s)
      refetchOnWindowFocus: true,
      // a second try only helps with network/server trouble: "bad request", "not allowed" etc. won't change
      retry: (n, e) => n < 1 && !(e instanceof ApiError && e.status >= 400 && e.status < 500),
    },
  },
});

type Saved = { uid: string; at: number; state: DehydratedState };

const read = (): Saved | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null; } catch { return null; } };
const write = (v: string | null) => { try { v === null ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, v); } catch { /* full or blocked: just don't save */ } };

let owner: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Load the saved screens for this account (called once the session is known). Another account's data is wiped. */
/** Never opened from a saved copy: the fee split is edited from what these return, so an old copy could be saved back over a newer split. */
const LIVE_ONLY = new Set(["fee", "fee-side", "roster"]);

export function restoreFor(uid: string) {
  owner = uid;
  const saved = read();
  if (!saved) return;
  if (saved.uid !== uid || Date.now() - saved.at > MAX_AGE) { write(null); return; }
  hydrate(queryClient, saved.state);
  // saved data is only for showing at once: every screen still asks the server again when it opens
  void queryClient.invalidateQueries({ refetchType: "none" });
}

/** Forget everything: on sign-out, session expiry, or a different account signing in. */
export function forgetCache() {
  owner = null;
  clearTimeout(timer);
  queryClient.clear();
  write(null);
}

function save() {
  if (!owner) return;
  const state = dehydrate(queryClient, { shouldDehydrateQuery: (q) => q.state.status === "success" && q.state.data !== undefined && !LIVE_ONLY.has(String(q.queryKey[0])) });
  const json = JSON.stringify({ uid: owner, at: Date.now(), state } satisfies Saved);
  write(json.length > MAX_BYTES ? null : json);
}

queryClient.getQueryCache().subscribe((e) => {
  if (!owner || e.type !== "updated" || e.action.type !== "success") return;
  clearTimeout(timer);
  timer = setTimeout(save, 1000); // batch a burst of screen loads into one write
});
