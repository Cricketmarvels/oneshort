/**
 * Shared photo transition (motion trial, effect 5). The photograph a captain taps in a list travels to the
 * profile's portrait and, on the way back, returns to the row it came from. About 260 ms each way.
 *
 * The app's router is the declarative one, which has no View Transition support, so this is done by hand: a
 * copy of the tapped photograph (the "ghost") is laid over the page and moved with a transform while the real
 * pages swap underneath. Only the tapped photograph and its one destination are paired, by the player's id.
 * Both are circles showing the whole square photo, so the crop does not change on the way.
 *
 * It gives way at once to ordinary navigation when anything is missing: no photograph, a photograph still
 * loading, the destination not on screen in time, a direct link, reduced motion, or the effect being off. In
 * those cases the ghost (if one was made) fades out in 120 ms and the pages change as they always did.
 */
import { fx, prefersReducedMotion } from "@/lib/motion-trial";

type Dir = "in" | "out";
type Flight = {
  id: string; dir: Dir; ghost: HTMLImageElement; from: DOMRect;
  state: "waiting" | "flying" | "landed"; target: HTMLElement | null; final: boolean; inset: number;
  to: { left: number; top: number; width: number; height: number } | null; t0: number; raf: number; timer: number;
};

const FLY_MS = 260;
const WAIT_MS = 320;    // how long a ghost waits for its destination before giving up
const HOLD_MS = 2500;   // how long it rests on a loading placeholder before giving up
const ease = (t: number) => 1 - Math.pow(1 - t, 4);

let flight: Flight | null = null;
let arrived: string | null = null;   // the profile we reached by a photo transition (so Back can return it)
const subs = new Set<() => void>();
const tell = () => { for (const f of subs) f(); };
export const subscribeMorph = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** True while a photograph is travelling: the page's own fade is skipped so only the photograph moves. */
export const morphing = () => flight !== null;

function end(fade: boolean) {
  const f = flight;
  if (!f) return;
  flight = null;
  cancelAnimationFrame(f.raf);
  window.clearTimeout(f.timer);
  if (f.target && f.final) f.target.style.opacity = "";
  const g = f.ghost;
  if (fade) { g.style.transition = "opacity 120ms ease-out"; g.style.opacity = "0"; window.setTimeout(() => g.remove(), 150); }
  else requestAnimationFrame(() => requestAnimationFrame(() => g.remove()));   // after the real photograph has been painted
  tell();
}

/** Begin from a photograph that is on screen and loaded. Returns false (and does nothing) when it cannot. */
export function startMorph(id: string, img: Element | null | undefined, dir: Dir): boolean {
  if (!fx("photo") || prefersReducedMotion()) return false;
  if (!(img instanceof HTMLImageElement) || !img.complete || !img.naturalWidth) return false;
  const r = img.getBoundingClientRect();
  if (r.width < 8 || r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth) return false;
  end(false);
  const ghost = document.createElement("img");
  ghost.alt = "";
  ghost.setAttribute("aria-hidden", "true");
  ghost.className = "fx-ghost";
  ghost.dataset.fxGhost = id;
  ghost.decoding = "sync";
  ghost.src = img.currentSrc || img.src;
  ghost.style.width = `${r.width}px`;
  ghost.style.height = `${r.height}px`;
  ghost.style.transform = `translate(${r.left}px, ${r.top}px)`;
  document.body.appendChild(ghost);
  flight = { id, dir, ghost, from: r, state: "waiting", target: null, final: false, inset: 0, to: null, t0: 0, raf: 0, timer: window.setTimeout(() => end(true), WAIT_MS) };
  if (dir === "in") arrived = null;
  tell();
  return true;
}

function rectOf(f: Flight) {
  const el = f.target;
  if (!el || !el.isConnected) return f.to;
  const r = el.getBoundingClientRect();
  if (!r.width) return f.to;
  return { left: r.left + f.inset, top: r.top + f.inset, width: r.width - 2 * f.inset, height: r.height - 2 * f.inset };
}

function frame(now: number) {
  const f = flight;
  if (!f) return;
  const to = (f.to = rectOf(f));
  if (to) {
    const p = f.state === "landed" ? 1 : Math.min(1, (now - f.t0) / FLY_MS);
    const e = ease(p);
    const x = f.from.left + (to.left - f.from.left) * e, y = f.from.top + (to.top - f.from.top) * e;
    const w = f.from.width + (to.width - f.from.width) * e, h = f.from.height + (to.height - f.from.height) * e;
    f.ghost.style.width = `${to.width}px`;
    f.ghost.style.height = `${to.height}px`;
    f.ghost.style.transform = `translate(${x}px, ${y}px) scale(${w / to.width}, ${h / to.height})`;
    if (p >= 1 && f.state === "flying") { f.state = "landed"; settle(f); if (flight !== f) return; }
  }
  f.raf = requestAnimationFrame(frame);
}

/** The ghost has arrived. Swap in the real photograph once it can be shown; rest on a placeholder meanwhile. */
function settle(f: Flight) {
  window.clearTimeout(f.timer);
  const el = f.target;
  if (!f.final || !el) { f.timer = window.setTimeout(() => end(true), HOLD_MS); return; }
  const img = el instanceof HTMLImageElement ? el : el.querySelector("img");
  const show = () => { if (flight !== f) return; if (f.dir === "in") arrived = f.id; end(false); };
  if (!img || (img.complete && img.naturalWidth)) { show(); return; }
  img.addEventListener("load", show, { once: true });
  img.addEventListener("error", () => { if (flight === f) end(true); }, { once: true });
  f.timer = window.setTimeout(() => end(true), HOLD_MS);
}

/**
 * A destination says "that photograph is mine". `final` is the real photograph; a loading placeholder passes
 * false and the ghost rests on it until the real one takes over. Returns the undo for when it leaves the page.
 */
export function claimMorph(id: string, dir: Dir, el: HTMLElement | null, opts: { final: boolean; inset?: number }): () => void {
  const f = flight;
  if (!f || f.id !== id || f.dir !== dir) return () => undefined;
  if (!el) { end(true); return () => undefined; }
  window.clearTimeout(f.timer);
  f.target = el;
  f.final = opts.final;
  f.inset = opts.inset ?? 0;
  if (opts.final) { el.style.animation = "none"; el.style.opacity = "0"; }
  if (f.state === "waiting") {
    // A new page starts at its top. (Normally the old page leaves first and the scroll position resets on its
    // own; here both pages change in one step, so it is done by hand. The way back restores the list's place itself.)
    if (dir === "in") window.scrollTo(0, 0);
    f.state = "flying"; f.t0 = performance.now(); f.raf = requestAnimationFrame(frame);
  }
  else if (f.state === "landed") settle(f);
  return () => {
    if (opts.final) el.style.opacity = "";
    if (flight !== f || f.target !== el) return;
    f.target = null;   // e.g. the placeholder was replaced: keep the last position and wait for the real one
    window.clearTimeout(f.timer);
    f.timer = window.setTimeout(() => end(true), f.state === "landed" ? HOLD_MS : WAIT_MS);
  };
}

// ------------------------------------------------------------------ the way back
let hero: { id: string; el: HTMLElement; idx: number } | null = null;
const historyIdx = (): number | null => { const i = (window.history.state as { idx?: unknown } | null)?.idx; return typeof i === "number" ? i : null; };

/** The profile's portrait registers itself, so a Back from this page can send the photograph home. */
export function registerHero(id: string, el: HTMLElement): () => void {
  hero = { id, el, idx: historyIdx() ?? 0 };
  return () => { if (hero?.el === el) hero = null; };
}

if (typeof window !== "undefined") {
  // Back (the button on the page, the browser's, or a swipe) fires this before the page changes underneath.
  window.addEventListener("popstate", () => {
    const h = hero;
    if (!h || arrived !== h.id) return;        // only undo a transition that actually happened
    const idx = historyIdx();
    if (idx === null || idx >= h.idx) return;  // going forward, not back
    arrived = null;
    startMorph(h.id, h.el.querySelector("img"), "out");
  });
}
