/**
 * Hold to confirm (motion trial, effect 9). Only for a destructive confirmation that already exists: calling
 * off a match. Inside that sheet, the red button must be held for 900 ms while it fills; letting go early,
 * sliding off it, losing focus, the page being hidden or the touch being cancelled empties it again and sends
 * nothing. A completed hold calls the sheet's own handler once, and the click that follows the release is
 * ignored.
 *
 * Holding is never the only way. "Confirm without holding" (and Enter or Space on the button, and anyone with
 * reduced motion) gets the same decision as two plain, untimed steps: "Call it off", then "Yes, call it off".
 * Invites, joining, accepting and availability never use this.
 */
import { useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { cx } from "@/components/ui";

export const HOLD_MS = 900;

export function HoldToConfirm({ action, holdLabel, yesLabel, busyLabel, backLabel, question, busy, disabled, onConfirm, onBack, className, secondaryClassName }: {
  /** the plain label, used for the two-step path: "Call it off" */
  action: string; holdLabel: string; yesLabel: string; busyLabel: string; backLabel: string;
  /** what the second step asks, naming the thing: "Call off SFCC vs Royals on Sunday?" */
  question: string; busy: boolean; disabled: boolean; onConfirm: () => void; onBack: () => void; className: string; secondaryClassName: string;
}) {
  const reduce = useReducedMotion();
  const [step, setStep] = useState<"first" | "second">("first");
  const [holding, setHolding] = useState(false);
  const [nudge, setNudge] = useState(false);
  const timer = useRef(0);
  const completed = useRef(false);   // the release after a finished hold produces a click: ignore that one
  const sent = useRef(false);
  const yes = useRef<HTMLButtonElement>(null);
  const plain = !!reduce;            // reduced motion: no timed fill, the two plain steps only

  const cancel = () => { window.clearTimeout(timer.current); timer.current = 0; setHolding(false); };
  const fire = () => { if (sent.current || busy || disabled) return; sent.current = true; onConfirm(); };
  useEffect(() => { if (!busy) sent.current = false; }, [busy]);                    // a failed attempt can be tried again
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!holding) return;
    const hidden = () => { if (document.visibilityState !== "visible") cancel(); };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("blur", cancel);
    return () => { document.removeEventListener("visibilitychange", hidden); window.removeEventListener("blur", cancel); };
  }, [holding]);
  useEffect(() => { if (step === "second") yes.current?.focus(); }, [step]);

  if (step === "second") {
    return (
      <div className="flex flex-col gap-2.5" data-hold-step="second">
        <p role="alert" className="text-[1rem] font-semibold">{question}</p>
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" className={secondaryClassName} disabled={busy} onClick={() => setStep("first")}>Go back</button>
          <button ref={yes} type="button" className={className} disabled={busy || disabled} onClick={fire}>{busy ? busyLabel : yesLabel}</button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2" data-hold-step="first">
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" className={secondaryClassName} disabled={busy} onClick={onBack}>{backLabel}</button>
        {plain ? (
          <button type="button" className={className} disabled={busy || disabled} onClick={() => setStep("second")}>{action}</button>
        ) : (
          <button type="button" className={cx("fx-hold", className)} disabled={busy || disabled} data-holding={holding ? "" : undefined} aria-describedby="fx-hold-how"
            onPointerDown={(e) => {
              if (e.button !== 0 || busy || disabled) return;
              completed.current = false;
              setNudge(false);
              setHolding(true);
              window.clearTimeout(timer.current);
              timer.current = window.setTimeout(() => { timer.current = 0; completed.current = true; setHolding(false); fire(); }, HOLD_MS);
            }}
            onPointerMove={(e) => {   // a finger keeps "pressing" the button wherever it slides, so moving off it is checked by position
              if (!timer.current) return;
              const r = e.currentTarget.getBoundingClientRect();
              if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cancel();
            }}
            onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel} onBlur={cancel} onContextMenu={(e) => e.preventDefault()}
            onClick={(e) => {
              if (completed.current) { completed.current = false; return; }   // the hold already did it
              if (e.detail === 0) { setStep("second"); return; }             // keyboard or assistive technology: the two plain steps
              setNudge(true);                                                // a quick tap: nothing is sent
            }}>
            <span aria-hidden className="fx-hold-fill" />
            <span>{busy ? busyLabel : holdLabel}</span>
          </button>
        )}
      </div>
      {plain ? null : (
        <p id="fx-hold-how" className="text-[0.875rem] leading-snug text-[var(--d-ink-2)]">
          <span role="status">{nudge ? "Keep holding for about a second." : "Press and hold the red button for about a second."}</span>{" "}
          <button type="button" className="inline-flex min-h-11 items-center font-semibold text-[var(--d-ink)] underline underline-offset-4" disabled={busy || disabled} onClick={() => setStep("second")}>Confirm without holding</button>
        </p>
      )}
    </div>
  );
}
