/**
 * Who opened OneShort. Personal links look like https://oneshort.co/i/<token>; the token is kept on this device so
 * later opens are still attributed. Each app open posts one event (deduplicated server-side per device + hour).
 */
import { API_URL } from "./api";
import { tokens } from "./tokens";

const KEY = "oneshort.invite";
const DEVICE = "oneshort.device";

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

export function rememberInvite(token: string) { write(KEY, token); }
export function inviteToken() { return read(KEY); }

function deviceId() {
  let d = read(DEVICE);
  if (!d) { d = crypto.randomUUID(); write(DEVICE, d); }
  return d;
}

/** Reported once per page load, and once more when the visitor becomes a known person (sign-up or login). */
let sentFor: string | null = null;
export async function reportOpen(path: string, userId: string | null = null) {
  const who = userId ?? "anonymous";
  if (sentFor === who || (sentFor !== null && !userId)) return;
  sentFor = who;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (tokens.access) headers.Authorization = `Bearer ${tokens.access}`;
  const body = { token: inviteToken(), device_id: deviceId(), path, standalone: matchMedia("(display-mode: standalone)").matches, tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
  try { await fetch(`${API_URL}/presence/open`, { method: "POST", headers, body: JSON.stringify(body), keepalive: true }); } catch { /* presence is best effort */ }
}

/** Resolve a personal link: returns the name it belongs to, or null if it is unknown or revoked. */
export async function resolveInvite(token: string): Promise<{ name: string; greeting: string | null } | null> {
  try {
    const r = await fetch(`${API_URL}/presence/invite/${encodeURIComponent(token)}`);
    if (!r.ok) return null;
    return ((await r.json()) as { data: { name: string; greeting: string | null } }).data;
  } catch { return null; }
}
