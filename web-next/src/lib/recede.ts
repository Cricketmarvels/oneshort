/**
 * Motion trial, effect 6 (see components/fx/recede.tsx): the page stepping back behind a sheet, and the keyboard
 * staying inside a sheet that is drawn outside the page.
 */
import { useEffect, type RefObject } from "react";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let depth = 0;
let undo = 0;
const layers = () => [...document.querySelectorAll<HTMLElement>("[data-fx-recede]")];

function stepBack() {
  window.clearTimeout(undo);
  const mid = window.innerHeight / 2;
  for (const el of layers()) {
    const r = el.getBoundingClientRect();
    el.style.transformOrigin = `50% ${mid - r.top}px`;
    el.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
    el.style.willChange = "transform";
    el.style.transform = "scale(0.98)";
  }
  document.documentElement.dataset.fxReceded = "";
}
function comeBack() {
  for (const el of layers()) el.style.transform = "";
  delete document.documentElement.dataset.fxReceded;
  // once it has settled, leave no trace: a leftover transform would change how fixed children are placed
  undo = window.setTimeout(() => { for (const el of layers()) { el.style.transition = ""; el.style.transformOrigin = ""; el.style.willChange = ""; } }, 240);
}

export function useRecede(active: boolean) {
  useEffect(() => {
    if (!active) return;
    depth += 1;
    if (depth === 1) stepBack();
    return () => { depth -= 1; if (depth === 0) comeBack(); };
  }, [active]);
}

/** Focus goes into the dialog, stays there, and returns to the opener. */
export function useFocusTrap(open: boolean, host: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = () => host.current?.querySelector<HTMLElement>('[role="dialog"]') ?? null;
    const stops = () => [...(dialog()?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => el.getClientRects().length > 0);
    const d = dialog();
    if (d && !d.contains(document.activeElement)) { d.tabIndex = -1; d.style.outline = "none"; d.focus({ preventScroll: true }); }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      // Every Tab is ours: browsers differ on what Tab reaches by itself (Safari skips buttons), the dialog must not.
      const all = stops();
      e.preventDefault();
      if (!all.length) return;
      const i = all.indexOf(document.activeElement as HTMLElement);
      const to = e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : (i < 0 || i === all.length - 1 ? 0 : i + 1);
      all[to]!.focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, [open, host]);
}
