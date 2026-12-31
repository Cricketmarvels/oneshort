/**
 * Tab pill guide (motion trial, effect 2). One background that slides between the tabs of a segmented control.
 *
 * It is drawn as the first child of the control and measures the selected tab's real position, so unequal tabs
 * work. The selection itself (aria-selected, the address bar, the panel) changes at once; only the background
 * travels, on a damped spring (a CSS transition, so the compositor runs it) that settles in about 300 ms; another
 * tap mid-flight redirects it from wherever it is.
 * A change of size (fonts arriving, the window resizing, the phone turning) moves it without animation.
 */
import { useReducedMotion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cx } from "@/components/ui";

type Box = { x: number; y: number; w: number; h: number; jump: boolean };
const same = (a: Box | null, b: Box) => !!a && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

export function TabPill({ active, selector = '[aria-selected="true"]', className = "rounded-full" }: { active: string; selector?: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const [box, setBox] = useState<Box | null>(null);

  const measure = useCallback((jump: boolean) => {
    const host = ref.current?.parentElement;
    const tab = host?.querySelector<HTMLElement>(`:scope > ${selector}`);
    if (!host || !tab) return;
    const b: Box = { x: tab.offsetLeft, y: tab.offsetTop, w: tab.offsetWidth, h: tab.offsetHeight, jump };
    setBox((prev) => (same(prev, b) ? prev : { ...b, jump: jump || prev === null }));
  }, [selector]);

  // a new selection: travel there
  useLayoutEffect(() => { measure(false); }, [active, measure]);
  // a new size: be there
  useEffect(() => {
    const host = ref.current?.parentElement;
    if (!host) return;
    const again = () => measure(true);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(again);
    ro?.observe(host);
    for (const el of host.children) if (el !== ref.current) ro?.observe(el);
    window.addEventListener("orientationchange", again);
    void document.fonts?.ready.then(again);
    document.fonts?.addEventListener?.("loadingdone", again);
    return () => { ro?.disconnect(); window.removeEventListener("orientationchange", again); document.fonts?.removeEventListener?.("loadingdone", again); };
  }, [measure]);

  return (
    <span ref={ref} aria-hidden data-fx-pill={box ? (box.jump || reduce ? "placed" : "travelling") : "unplaced"} className={cx("fx-pill", className)}
      style={box ? { transform: `translate3d(${box.x}px, ${box.y}px, 0)`, width: box.w, height: box.h, transition: box.jump || reduce ? "none" : undefined } : { visibility: "hidden" }} />
  );
}
