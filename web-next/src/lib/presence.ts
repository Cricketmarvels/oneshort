/**
 * Who opened OneShort. Personal links look like https://oneshort.co/i/<token>; the token is kept on this device so
 * later opens are still attributed. Each app open posts one event (deduplicated server-side per device per 10
 * minutes). While the app is on screen it also reports, about once a minute, how many seconds it has been there,
 * so a visit has a length. The server works out the city of an open from the connection; nothing here sends a place.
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

const BEAT = 60_000; // report about once a minute while the app is on screen
const IDLE = 5 * 60_000; // a screen nobody has touched for five minutes stops counting
const AWAY = 10 * 60_000; // coming back after this long is a new open

let from: number | null = null; // start of the on-screen time not reported yet
let lastTouch = 0;
let hiddenAt: number | null = null;
let tracking = false;

function reportActive() {
  if (from === null) return;
  const now = Date.now();
  const seconds = Math.round((Math.min(now, lastTouch + IDLE) - from) / 1000);
  from = document.visibilityState === "visible" ? now : null;
  if (seconds < 1) return;
  const body = JSON.stringify({ device_id: deviceId(), seconds: Math.min(seconds, 3600) });
  try { void fetch(`${API_URL}/presence/active`, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => { /* best effort */ }); } catch { /* best effort */ }
}

/**
 * Start counting time on screen. Call once. Only time with the app visible counts, and it stops five minutes after
 * the last tap, key or scroll. Leaving sends what is owed; coming back after ten minutes away counts as a new open.
 */
export function trackTime(who: () => string | null) {
  if (tracking || typeof document === "undefined") return;
  tracking = true;
  const touch = () => { lastTouch = Date.now(); };
  touch();
  if (document.visibilityState === "visible") from = Date.now();
  for (const ev of ["pointerdown", "keydown", "scroll", "touchstart"]) addEventListener(ev, touch, { passive: true, capture: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { reportActive(); hiddenAt = Date.now(); return; }
    const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    touch();
    from = Date.now();
    if (away >= AWAY) { sentFor = null; void reportOpen(location.pathname, who()); }
  });
  addEventListener("pagehide", reportActive);
  setInterval(() => { if (document.visibilityState === "visible") reportActive(); }, BEAT);
}
