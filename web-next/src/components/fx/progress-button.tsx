/**
 * Button to progress (motion trial, effect 3). One button that says what is happening to the request it sent:
 * the action ("Send invite"), then "Sending…" with a moving line while the server is working, then the result
 * ("Invited") only once the server has confirmed it. A failure puts the action back.
 *
 * The button keeps its size and place (the three labels share one cell) and keeps keyboard focus: while it is
 * busy or done it is marked aria-disabled, not disabled, and further taps are ignored. The state is also spoken.
 * Nothing here waits or pretends: every state comes from the caller's request.
 */
import type { ReactNode } from "react";

import { cx } from "@/components/ui";

export type ProgressPhase = "idle" | "busy" | "done";

export function ProgressButton({ phase, idle, busy, done, say, disabled, onClick, className, label }: {
  phase: ProgressPhase; idle: ReactNode; busy: ReactNode; done: ReactNode;
  /** what a screen reader hears for the current state, e.g. "Sending the invite" */
  say: string; disabled?: boolean; onClick: () => void; className?: string; label?: string;
}) {
  const locked = phase !== "idle";
  return (
    <button type="button" className={cx("fx-pb", className)} data-phase={phase} disabled={disabled && !locked} aria-disabled={locked || undefined} aria-busy={phase === "busy" || undefined} aria-label={label}
      onClick={(e) => {
        e.currentTarget.focus({ preventScroll: true });   // Safari does not focus a button that is tapped: keep it here so the status that follows is read from the right place
        if (!locked && !disabled) onClick();
      }}>
      <span className="fx-pb-labels">
        <span aria-hidden={phase !== "idle"}>{idle}</span>
        <span aria-hidden={phase !== "busy"}>{busy}</span>
        <span aria-hidden={phase !== "done"}>{phase === "done" ? <Tick /> : null}{done}</span>
      </span>
      {phase === "busy" ? <span aria-hidden className="fx-pb-bar" /> : null}
      <span role="status" className="sr-only">{locked ? say : ""}</span>
    </button>
  );
}

function Tick() {
  return <svg aria-hidden className="fx-pb-tick shrink-0" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
}
