/**
 * Stack recede (motion trial, effect 6). While a filter sheet is open the page behind it steps back a little:
 * it scales to 0.98 in about 200 ms and comes back when the sheet closes, however it closes (a choice, the
 * veil, Escape, Back). The sheet's existing veil does the light dimming; its blur is dropped while the page is
 * scaled (see motion-trial.css), because a blur over a moving layer is redrawn on every frame and would hide the step.
 *
 * A scaled element changes where its "fixed" children sit, so the sheet cannot stay inside the page it scales.
 * `Lifted` therefore draws the sheet at the end of <body>, carrying the page's style scope with it, and looks
 * after the keyboard: focus moves into the sheet, Tab stays inside it, and focus returns to the control that
 * opened it. The page column and the bottom bar are scaled separately, about the same point (the middle of the
 * screen), so the scroll position is untouched. A second sheet opened over the first does not scale again.
 */
import { useReducedMotion } from "motion/react";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useFocusTrap, useRecede } from "@/lib/recede";

const SCOPES = ["dash", "ph", "profile", "font-ui"];

export function Lifted({ open, children }: { open: boolean; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const [scope, setScope] = useState<string | null>(null);
  // the style scope of the page the sheet belongs to (its colours and fonts), read once from where it would have sat
  const anchor = useCallback((el: HTMLSpanElement | null) => {
    if (!el) return;
    const found = new Set<string>();
    for (let up = el.parentElement; up; up = up.parentElement) for (const c of SCOPES) if (up.classList.contains(c)) found.add(c);
    setScope(SCOPES.filter((c) => found.has(c)).join(" "));
  }, []);
  useRecede(open && !reduce);
  useFocusTrap(open && scope !== null, host);
  return (
    <>
      <span ref={anchor} hidden />
      {scope !== null ? createPortal(<div ref={host} className={scope} data-fx-lifted={reduce ? "" : "recede"}>{children}</div>, document.body) : null}
    </>
  );
}
