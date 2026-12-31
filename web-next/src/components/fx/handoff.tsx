/**
 * Skeleton handoff (motion trial, effect 1). A card that is still loading shows a placeholder built from the
 * card's own layout; when the data arrives the real card fades in over it, in the same place, in 200 ms.
 *
 *   - data already saved on the device: the card is drawn at once, no placeholder at all
 *   - a quick answer (under about a tenth of a second): the space is kept, nothing flashes, no fade
 *   - a refresh in the background: what is on screen stays
 *   - "couldn't load" and "nothing here" are the caller's own states and never pass through here
 *
 * With the effect off this renders exactly what the screen rendered before: the old placeholder, then the card.
 */
import { useReducedMotion } from "motion/react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

import { cx } from "@/components/ui";
import { useFx } from "@/lib/motion-trial";

type Phase = "wait" | "skeleton" | "fade" | "content";
const GRACE_MS = 120;   // an answer inside this window never shows a placeholder
const FADE_MS = 200;

export function Handoff({ ready, skeleton, before, children, label }: { ready: boolean; skeleton: ReactNode; before: ReactNode; children: ReactNode; label: string }) {
  const on = useFx("skeleton");
  const reduce = useReducedMotion();
  const [phase, setPhase] = useState<Phase>(ready ? "content" : "wait");
  // decided while rendering, so the real card is never a frame late
  if (ready && phase === "wait") setPhase("content");
  else if (ready && phase === "skeleton") setPhase(reduce ? "content" : "fade");
  else if (!ready && (phase === "content" || phase === "fade")) setPhase("wait");

  useEffect(() => {
    if (!on) return;
    if (phase === "wait") { const t = window.setTimeout(() => setPhase((p) => (p === "wait" ? "skeleton" : p)), GRACE_MS); return () => window.clearTimeout(t); }
    if (phase === "fade") { const t = window.setTimeout(() => setPhase((p) => (p === "fade" ? "content" : p)), FADE_MS + 60); return () => window.clearTimeout(t); }
  }, [on, phase]);

  if (!on) return <>{ready ? children : before}</>;
  return (
    <div className="fx-stack" data-handoff={phase} aria-busy={!ready || undefined} aria-label={ready ? undefined : label}>
      {phase !== "content" ? <div aria-hidden className={phase === "wait" ? "fx-wait" : phase === "fade" ? "fx-out" : undefined}>{skeleton}</div> : null}
      {ready ? <div className={phase === "fade" ? "fx-in" : undefined} onAnimationEnd={(e) => { if (e.target === e.currentTarget) setPhase((p) => (p === "fade" ? "content" : p)); }}>{children}</div> : null}
    </div>
  );
}

/** A line of placeholder text. It takes the real line's classes, so it is exactly as tall as the text it stands for. */
export function Line({ className, w, style }: { className?: string; w: string; style?: CSSProperties }) {
  return <p className={cx("fx-line", className)} style={style}>&nbsp;<i className="skeleton" style={{ width: w }} /></p>;
}

/** A placeholder block (photo, button, chip). */
export function Block({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div className={cx("skeleton", className)} style={style} />;
}
