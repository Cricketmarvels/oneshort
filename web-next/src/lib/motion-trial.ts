/**
 * Nine small interaction effects, each behind its own switch. They were tried on UAT first (the "motion trial")
 * and went live on production on 2026-12-31 on the owner's word.
 *
 * Where they run. The same bundle is deployed to UAT and to production (production only accepts a bundle that
 * passed on UAT), so nothing here is decided at build time. It is decided when the app starts:
 *   - production (oneshort.co): as set in LIVE below, and nothing else. No address-bar value and no saved
 *     choice changes it there, and the /motion-trial panel does not exist there.
 *   - every unknown address: always off.
 *   - the UAT address, once the server has confirmed it is the test site: on, as set in TRIAL below.
 *   - a developer's own machine (127.0.0.1 / localhost): off, unless switched on with the override below.
 *
 * Override, for comparing before and after on the UAT site or a local test: add ?motion=… to any address.
 *   ?motion=off               everything off on this device
 *   ?motion=on                everything on
 *   ?motion=tabs,roll         only the named effects
 *   ?motion=reset             forget the choice and follow TRIAL again
 * The choice is remembered on that device until changed. /motion-trial shows the same switches on screen.
 *
 * Switching it off for everyone: on production set LIVE.enabled to false (or one entry of LIVE.effects), on UAT
 * TRIAL.enabled, then deploy (UAT first, then production).
 */
import { useSyncExternalStore } from "react";

export const EFFECTS = ["skeleton", "tabs", "button", "roll", "photo", "recede", "detents", "tilt", "hold"] as const;
export type Effect = (typeof EFFECTS)[number];
export type Flags = Record<Effect, boolean>;
export type Site = "live" | "uat" | "local" | "other";

export const TRIAL: { enabled: boolean; effects: Flags } = {
  enabled: true,
  effects: { skeleton: true, tabs: true, button: true, roll: true, photo: true, recede: true, detents: true, tilt: true, hold: true },
};

/** Production. Changed only here, and only by a deploy. */
export const LIVE: { enabled: boolean; effects: Flags } = {
  enabled: true,
  effects: { skeleton: true, tabs: true, button: true, roll: true, photo: true, recede: true, detents: true, tilt: true, hold: true },
};

const LIVE_HOSTS = ["oneshort.co", "www.oneshort.co"];
const UAT_HOSTS = ["oneshort-uat.vercel.app"];
const LOCAL_HOSTS = ["127.0.0.1", "localhost"];
const KEY = "oneshort.motion";            // this device's choice
const SEEN = "oneshort.motion.site";      // what the server last said about this site

export const siteOf = (host: string): Site => (LIVE_HOSTS.includes(host) ? "live" : UAT_HOSTS.includes(host) ? "uat" : LOCAL_HOSTS.includes(host) ? "local" : "other");
/** Sites where a device may make its own choice (address-bar switch, /motion-trial panel). */
export const canChoose = (site: Site) => site === "uat" || site === "local";
const none = (): Flags => Object.fromEntries(EFFECTS.map((e) => [e, false])) as Flags;
const every = (): Flags => Object.fromEntries(EFFECTS.map((e) => [e, true])) as Flags;

/** "on", "off" or a list of effect names. Anything else is no choice at all. */
export function readChoice(raw: string | null | undefined): Flags | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === "on" || v === "all") return every();
  if (v === "off" || v === "none") return none();
  const named = v.split(/[\s,]+/).filter((x): x is Effect => (EFFECTS as readonly string[]).includes(x));
  if (!named.length) return null;
  const f = none();
  for (const e of named) f[e] = true;
  return f;
}

/** Which effects are on. A pure function of where the app is running, so it can be tested without a browser. */
export function resolve(input: { host: string; serverIsTest: boolean | null; choice: string | null; trial?: typeof TRIAL; live?: typeof LIVE }): Flags {
  const trial = input.trial ?? TRIAL;
  const live = input.live ?? LIVE;
  const site = siteOf(input.host);
  if (site === "other") return none();
  if (site === "live") return live.enabled ? { ...live.effects } : none();   // production: the deployed setting, never a device's choice
  const choice = readChoice(input.choice);
  if (site === "local") return choice ?? none();
  // UAT: the server must have said it is the test site, and the trial flag must be on
  if (input.serverIsTest !== true || !trial.enabled) return none();
  return choice ?? { ...trial.effects };
}

// ------------------------------------------------------------------ the running app
const store = (): Storage | null => { try { return window.localStorage; } catch { return null; } };
const host = typeof location === "undefined" ? "" : location.hostname;
export const SITE: Site = siteOf(host);

let choice: string | null = null;
let serverIsTest: boolean | null = null;
if (canChoose(SITE) && typeof window !== "undefined") {
  const s = store();
  const asked = new URLSearchParams(location.search).get("motion");
  if (asked !== null) {
    if (asked === "reset" || !readChoice(asked)) s?.removeItem(KEY); else s?.setItem(KEY, asked.toLowerCase());
    const url = new URL(location.href);
    url.searchParams.delete("motion");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }
  choice = s?.getItem(KEY) ?? null;
  serverIsTest = s?.getItem(SEEN) === "test" ? true : null;   // last visit's answer, confirmed again by the gate
}

let flags: Flags = resolve({ host, serverIsTest, choice });
const subs = new Set<() => void>();
function publish() {
  flags = resolve({ host, serverIsTest, choice });
  if (typeof document !== "undefined") {
    const on = EFFECTS.filter((e) => flags[e]);
    if (on.length) document.documentElement.dataset.motionTrial = on.join(" "); else delete document.documentElement.dataset.motionTrial;
  }
  for (const f of subs) f();
}
if (SITE !== "other") publish();

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** Is this effect on, right now, on this device? */
export function useFx(e: Effect): boolean { return useSyncExternalStore(subscribe, () => flags[e], () => false); }
export function useFlags(): Flags { return useSyncExternalStore(subscribe, () => flags, none); }
/** For code that is not a component (gesture handlers). */
export const fx = (e: Effect): boolean => flags[e];
export const currentChoice = () => choice;

/** What the server said about this site (/auth/options): only the test site may run the trial. */
export function setServerIsTest(v: boolean) {
  if (SITE !== "uat" || serverIsTest === v) return;
  serverIsTest = v;
  const s = store();
  if (v) s?.setItem(SEEN, "test"); else s?.removeItem(SEEN);
  publish();
}

/** This device's own choice ("on", "off", a list, or null to follow the trial). Ignored on production. */
export function setChoice(v: string | null) {
  if (!canChoose(SITE)) return;
  choice = v && readChoice(v) ? v.toLowerCase() : null;
  const s = store();
  if (choice) s?.setItem(KEY, choice); else s?.removeItem(KEY);
  publish();
}

export const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** One short, light buzz where the phone supports it and allows it. Never needed for anything to work. */
export function haptic(ms = 10): boolean {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") return navigator.vibrate(ms);
  } catch { /* blocked by the browser or a policy: carry on silently */ }
  return false;
}
