/**
 * Haptic detents (motion trial, effect 7). The "Where to look" sheet can rest at up to three heights: compact,
 * medium (the height it always had) and expanded. Drag the handle and it snaps to the nearest; tap the handle
 * to step through them; with a keyboard, focus the handle and use the arrow keys, Home and End.
 *
 * The heights come from the sheet's own content, the visible screen (so the on-screen keyboard counts) and the
 * safe area at the top; heights that would be nearly the same are merged, so a short sheet has fewer stops.
 *
 * One short, light buzz marks a snap the person chose and that actually changed the height. Nothing buzzes
 * while dragging, when the sheet opens, when it springs back to where it was, or when the screen resizes. The
 * buzz is only a garnish: phones without it (every iPhone browser) behave the same, and the handle's dots and
 * the sheet's height always show where it rests.
 *
 * Dragging moves the sheet with a transform; its height is written once when the drag starts and once when the
 * snap has settled, never per frame.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { haptic, prefersReducedMotion, useFx } from "@/lib/motion-trial";

const NAMES: Record<number, string[]> = { 1: ["Full height"], 2: ["Compact", "Expanded"], 3: ["Compact", "Medium", "Expanded"] };
const MERGE_PX = 28;
const SNAP_MS = 260;

function safeTop(): number {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none";
  document.body.appendChild(probe);
  const h = probe.offsetHeight;
  probe.remove();
  return h;
}

type Drag = { y0: number; visible0: number; lastY: number; lastT: number; v: number; moved: boolean; id: number };

export function useDetents(open: boolean, onClose: () => void): { on: boolean; scroller: RefObject<HTMLDivElement | null>; content: RefObject<HTMLDivElement | null>; handle: ReactNode } {
  const on = useFx("detents");
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const s = useRef({ stops: [] as number[], idx: 0, h: 0, settle: 0, pending: null as number | null, drag: null as Drag | null, swallowClick: false });
  const [view, setView] = useState({ idx: 0, count: 1 });
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  const dialog = () => scroller.current?.closest<HTMLElement>('[role="dialog"]') ?? null;
  /** How much of the scrolling area can be seen right now (its height, less what is pushed below the screen). */
  const visible = () => {
    const dlg = dialog();
    const moved = dlg ? Number.parseFloat(getComputedStyle(dlg).translate.split(" ")[1] ?? "0") || 0 : 0;
    return s.current.h - moved;
  };
  const commit = useCallback((h: number) => {
    const sc = scroller.current, dlg = dialog();
    if (!sc || !dlg) return;
    window.clearTimeout(s.current.settle);
    s.current.pending = null;
    sc.style.height = `${h}px`;
    dlg.style.transition = "";
    dlg.style.translate = "";
    s.current.h = h;
  }, []);

  /** Work out the stops. Returns the index of "medium", the height the sheet had before the trial. */
  const measure = useCallback((): number => {
    const sc = scroller.current, inner = content.current, dlg = dialog();
    if (!sc || !inner || !dlg) return 0;
    const screen = window.visualViewport?.height ?? window.innerHeight;
    const chrome = dlg.offsetHeight - sc.offsetHeight;                     // handle, title and padding
    const room = Math.max(160, Math.floor(screen - safeTop() - 8 - chrome));
    const natural = Math.ceil(inner.offsetHeight);
    const medium = Math.min(natural, Math.round(window.innerHeight * 0.7), room);
    const expanded = Math.min(natural, room);
    const compact = Math.min(medium, Math.max(200, Math.round(window.innerHeight * 0.36)));
    const stops = [medium];
    if (expanded - medium >= MERGE_PX) stops.push(expanded);
    if (medium - compact >= MERGE_PX) stops.unshift(compact);
    s.current.stops = stops;
    return stops.indexOf(medium);
  }, []);

  const go = useCallback((idx: number, how: { buzz: boolean; glide: boolean }) => {
    const st = s.current, sc = scroller.current, dlg = dialog();
    if (!sc || !dlg || !st.stops.length) return;
    const to = Math.max(0, Math.min(st.stops.length - 1, idx));
    const target = st.stops[to]!;
    const now = visible();
    if (how.buzz && to !== st.idx) haptic(10);
    st.idx = to;
    setView({ idx: to, count: st.stops.length });
    if (!how.glide || prefersReducedMotion() || Math.abs(target - now) < 1) { commit(target); return; }
    const big = Math.max(target, st.h);
    if (big !== st.h) { sc.style.height = `${big}px`; st.h = big; }
    dlg.style.transition = "none";
    dlg.style.translate = `0 ${big - now}px`;
    void dlg.offsetHeight;   // start the glide from exactly where the sheet is
    dlg.style.transition = `translate ${SNAP_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    dlg.style.translate = `0 ${big - target}px`;
    st.pending = target;
    window.clearTimeout(st.settle);
    st.settle = window.setTimeout(() => { if (st.pending !== null) commit(st.pending); }, SNAP_MS + 60);
  }, [commit]);

  // opening: rest at medium, silently
  useLayoutEffect(() => {
    if (!on || !open) return;
    const mid = measure();
    s.current.idx = mid;
    commit(s.current.stops[mid] ?? 0);
    setView({ idx: mid, count: s.current.stops.length });
  }, [on, open, measure, commit]);

  // the screen, the keyboard or the content changed: new stops, same resting place, no buzz
  useEffect(() => {
    if (!on || !open) return;
    const again = () => {
      if (s.current.drag) return;
      const before = NAMES[s.current.stops.length]?.[s.current.idx];
      const mid = measure();
      const names = NAMES[s.current.stops.length] ?? [];
      const keep = names.indexOf(before ?? "");
      go(keep >= 0 ? keep : mid, { buzz: false, glide: false });
    };
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(again);
    if (content.current) ro?.observe(content.current);
    window.addEventListener("resize", again);
    window.visualViewport?.addEventListener("resize", again);
    return () => { ro?.disconnect(); window.removeEventListener("resize", again); window.visualViewport?.removeEventListener("resize", again); };
  }, [on, open, measure, go]);

  const release = (el: HTMLElement, chosen: boolean, at = 0) => {
    const st = s.current, d = st.drag;
    if (!d) return;
    if (at - d.lastT > 80) d.v = 0;                                         // the finger rested before letting go: that is a placement, not a flick
    st.drag = null;
    if (el.hasPointerCapture(d.id)) el.releasePointerCapture(d.id);
    if (!d.moved) { go(st.idx, { buzz: false, glide: false }); return; }   // a tap: the click that follows steps to the next height
    st.swallowClick = true;
    if (!chosen) { go(st.idx, { buzz: false, glide: true }); return; }     // interrupted: back to where it was
    const now = visible();
    const aim = now + d.v * 140;                                            // where the flick is heading
    if (aim < st.stops[0]! - 90) { closeRef.current(); return; }            // pulled well below the smallest height: close
    let best = 0;
    st.stops.forEach((h, i) => { if (Math.abs(h - aim) < Math.abs(st.stops[best]! - aim)) best = i; });
    go(best, { buzz: true, glide: true });
  };

  const handle = !on ? null : (
    <>
      <button type="button" role="slider" className="fx-handle" aria-label="Sheet height" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={Math.max(0, view.count - 1)} aria-valuenow={view.idx}
        aria-valuetext={NAMES[view.count]?.[view.idx] ?? "Full height"} data-detent={(NAMES[view.count]?.[view.idx] ?? "full").toLowerCase().replace(/\s.*/, "")}
        onPointerDown={(e) => {
          const st = s.current, sc = scroller.current, dlg = dialog();
          if (e.button !== 0 || !sc || !dlg || st.stops.length < 2) return;
          const now = visible();
          const top = st.stops[st.stops.length - 1]!;
          window.clearTimeout(st.settle); st.pending = null;
          if (st.h !== top) { sc.style.height = `${top}px`; st.h = top; }   // one layout, at the start
          dlg.style.transition = "none";
          dlg.style.translate = `0 ${top - now}px`;
          st.swallowClick = false;
          st.drag = { y0: e.clientY, visible0: now, lastY: e.clientY, lastT: e.timeStamp, v: 0, moved: false, id: e.pointerId };
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone: the drag simply ends with it */ }
        }}
        onPointerMove={(e) => {
          const st = s.current, d = st.drag, dlg = dialog();
          if (!d || !dlg || e.pointerId !== d.id) return;
          const dy = d.y0 - e.clientY;   // up is taller
          if (Math.abs(dy) > 4) d.moved = true;
          const dt = Math.max(1, e.timeStamp - d.lastT);
          d.v = d.v * 0.7 + ((d.lastY - e.clientY) / dt) * 0.3;
          d.lastY = e.clientY; d.lastT = e.timeStamp;
          const top = st.stops[st.stops.length - 1]!;
          dlg.style.translate = `0 ${top - Math.min(top, d.visible0 + dy)}px`;   // transform only while dragging
        }}
        onPointerUp={(e) => release(e.currentTarget, true, e.timeStamp)}
        onPointerCancel={(e) => release(e.currentTarget, false)}
        onLostPointerCapture={(e) => release(e.currentTarget, false)}
        onClick={() => { const st = s.current; if (st.swallowClick) { st.swallowClick = false; return; } if (st.stops.length > 1) go((st.idx + 1) % st.stops.length, { buzz: true, glide: true }); }}
        onKeyDown={(e) => {
          const st = s.current;
          const to = e.key === "ArrowUp" ? st.idx + 1 : e.key === "ArrowDown" ? st.idx - 1 : e.key === "Home" ? 0 : e.key === "End" ? st.stops.length - 1 : null;
          if (to === null) return;
          e.preventDefault();
          go(to, { buzz: true, glide: true });
        }} />
      <div className="fx-detent-dots" aria-hidden>{Array.from({ length: view.count }).map((_, i) => <i key={i} data-on={i === view.idx ? "" : undefined} />)}</div>
    </>
  );
  return { on, scroller, content, handle };
}
