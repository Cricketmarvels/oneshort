/**
 * Velocity tilt (motion trial, effect 8), and the photograph viewer it lives in.
 *
 * OneShort had no photo viewer or carousel, and the tilt is only meant for a photograph being dragged in one.
 * So the trial adds a small viewer, opened by tapping the portrait on a profile: the portrait, and the cover
 * photograph when the person uploaded one. It exists only while this effect is on (UAT trial).
 *
 * Drag a photograph sideways and it leans into the movement, by its smoothed horizontal speed, never more than
 * 3 degrees; when the finger stops or lets go (or the touch is cancelled or lost) it springs back upright.
 * Vertical scrolling and pinch-zoom stay with the browser (touch-action: pan-y pinch-zoom), a tap on the left
 * or right edge moves between photographs, a tap outside closes. With reduced motion nothing leans or slides.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useFocusTrap } from "@/lib/recede";
import { prefersReducedMotion } from "@/lib/motion-trial";

export type ViewerPhoto = { src: string; alt: string; round?: boolean };

const MAX_TILT = 3;          // degrees
const TILT_PER_SPEED = 3.2;  // degrees for each px/ms of smoothed speed
const SPRING = "linear(0, 0.096, 0.309, 0.549, 0.762, 0.922, 1.026, 1.079, 1.095, 1.087, 1.067, 1.045, 1.024, 1.008, 0.998, 0.993, 0.991, 0.992, 0.993, 0.996, 0.998, 0.999, 1)";

type Drag = { id: number; x0: number; y0: number; x: number; lastX: number; lastT: number; v: number; active: boolean; raf: number };

export function PhotoViewer({ photos, name, onClose }: { photos: ViewerPhoto[]; name: string; onClose: () => void }) {
  const [at, setAt] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const drag = useRef<Drag | null>(null);
  const tapOk = useRef(true);
  const many = photos.length > 1;
  useFocusTrap(true, host);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      else if (e.key === "ArrowRight") setAt((i) => Math.min(photos.length - 1, i + 1));
      else if (e.key === "ArrowLeft") setAt((i) => Math.max(0, i - 1));
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose, photos.length]);

  const upright = (el: HTMLElement) => {
    const from = el.style.transform;
    el.style.transform = "";
    el.dataset.tilt = "0";
    if (!from || prefersReducedMotion()) return;
    try { el.animate([{ transform: from }, { transform: "translate3d(0,0,0) rotate(0deg)" }], { duration: 360, easing: SPRING }); }
    catch { el.animate([{ transform: from }, { transform: "translate3d(0,0,0) rotate(0deg)" }], { duration: 300, easing: "cubic-bezier(0.2, 1.25, 0.35, 1)" }); }
  };

  const stop = (go: -1 | 0 | 1) => {
    const d = drag.current, el = img.current;
    drag.current = null;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    if (el?.hasPointerCapture(d.id)) el.releasePointerCapture(d.id);
    if (!d.active || !el) return;
    tapOk.current = false;
    const next = at + go;
    if (go !== 0 && next >= 0 && next < photos.length) { el.style.transform = ""; el.dataset.tilt = "0"; setAt(next); }
    else upright(el);
  };

  /** One frame of a drag: follow the finger, lean by the smoothed speed. Runs outside React. */
  const frame = (now: number) => {
    const d = drag.current, el = img.current;
    if (!d || !el) return;
    const dt = Math.max(1, now - d.lastT);
    d.v = d.v * 0.8 + ((d.x - d.lastX) / dt) * 0.2;   // smoothed: a still finger lets the lean fall away
    d.lastX = d.x; d.lastT = now;
    const dx = d.x - d.x0;
    const edge = (dx < 0 && at === photos.length - 1) || (dx > 0 && at === 0);
    const x = edge ? dx * 0.35 : dx;                    // nothing further that way: resist
    const tilt = prefersReducedMotion() ? 0 : Math.max(-MAX_TILT, Math.min(MAX_TILT, d.v * TILT_PER_SPEED));
    el.style.transform = `translate3d(${x.toFixed(1)}px,0,0) rotate(${tilt.toFixed(2)}deg)`;
    el.dataset.tilt = tilt.toFixed(2);
    d.raf = requestAnimationFrame(frame);
  };

  const photo = photos[at]!;
  return createPortal(
    <div ref={host} className="font-ui">
      <div role="dialog" aria-modal aria-label={`${name}'s photographs`} className="fx-viewer" onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("fx-viewer-stage")) onClose(); }}>
        <div className="fx-viewer-stage">
          <img ref={img} key={photo.src} src={photo.src} alt={photo.alt} draggable={false} data-round={photo.round ? "" : undefined} data-tilt="0" className="fx-viewer-photo"
            onPointerDown={(e) => {
              if (e.button !== 0 || !e.isPrimary) return;
              e.currentTarget.getAnimations().forEach((a) => a.cancel());
              tapOk.current = true;
              drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, lastX: e.clientX, lastT: e.timeStamp, v: 0, active: false, raf: 0 };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || e.pointerId !== d.id) return;
              d.x = e.clientX;
              if (!d.active) {
                const dx = Math.abs(e.clientX - d.x0), dy = Math.abs(e.clientY - d.y0);
                if (dy > 8 && dy > dx) { drag.current = null; return; }   // a vertical move belongs to the page
                if (dx < 6) return;
                d.active = true; d.lastX = e.clientX; d.lastT = performance.now();
                try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone: the drag simply ends with it */ }
                d.raf = requestAnimationFrame(frame);
              }
            }}
            onPointerUp={(e) => {
              const d = drag.current;
              if (!d) return;
              const dx = e.clientX - d.x0;
              const far = Math.abs(dx) > e.currentTarget.offsetWidth * 0.28 || Math.abs(d.v) > 0.55;
              stop(d.active && far ? (dx < 0 ? 1 : -1) : 0);
            }}
            onPointerCancel={() => stop(0)}
            onLostPointerCapture={() => stop(0)}
            onClick={(e) => {
              e.stopPropagation();
              if (!tapOk.current) { tapOk.current = true; return; }
              if (!many) return;
              const r = e.currentTarget.getBoundingClientRect();
              const where = (e.clientX - r.left) / r.width;
              if (where < 0.25) setAt((i) => Math.max(0, i - 1)); else if (where > 0.75) setAt((i) => Math.min(photos.length - 1, i + 1));
            }} />
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="fx-viewer-btn right-3 top-[max(env(safe-area-inset-top),12px)]">
          <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
        {many ? (
          <>
            <button type="button" aria-label="Previous photograph" disabled={at === 0} onClick={() => setAt((i) => Math.max(0, i - 1))} className="fx-viewer-btn bottom-[max(env(safe-area-inset-bottom),20px)] left-4 disabled:opacity-35">
              <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            </button>
            <p role="status" className="absolute bottom-[max(env(safe-area-inset-bottom),20px)] grid h-11 place-items-center text-[0.9375rem] font-medium tabular-nums text-white/85">{at + 1} of {photos.length}</p>
            <button type="button" aria-label="Next photograph" disabled={at === photos.length - 1} onClick={() => setAt((i) => Math.min(photos.length - 1, i + 1))} className="fx-viewer-btn bottom-[max(env(safe-area-inset-bottom),20px)] right-4 disabled:opacity-35">
              <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
            </button>
          </>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
