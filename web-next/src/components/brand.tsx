import { motion } from "motion/react";

import { cx } from "./ui";

/** The OneShort mark: ten quiet dots and the lit eleventh one, the player who was missing.
 *  It is alive wherever it appears: the ring turns slowly and the eleventh dot breathes (styles/app.css, off for
 *  people who ask their device for less motion). `animate` adds the one-time entrance used on the opening card. */
export function Mark({ size = 28, className, animate = false, still = false }: { size?: number; className?: string; animate?: boolean; still?: boolean }) {
  const r = size / 2;
  const pts = Array.from({ length: 11 }, (_, i) => { const a = (i / 11) * Math.PI * 2 - Math.PI / 2; return [r + Math.cos(a) * r * 0.72, r + Math.sin(a) * r * 0.72] as const; });
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={cx("shrink-0 overflow-visible", className)} aria-hidden>
      <g className={still ? undefined : "mark-turn"}>
      {pts.map(([x, y], i) => (
        <g key={i} className={i === 0 && !still ? "mark-breathe" : undefined} style={{ transformOrigin: `${x}px ${y}px` }}>
        <motion.circle cx={x} cy={y} r={i === 0 ? size * 0.085 : size * 0.065} fill={i === 0 ? "var(--dot)" : "currentColor"} opacity={i === 0 ? 1 : 0.85}
          initial={animate ? { scale: 0, opacity: 0 } : false} animate={{ scale: 1, opacity: i === 0 ? 1 : 0.85 }} transition={{ delay: 0.05 * i, type: "spring", stiffness: 420, damping: 26 }} style={{ transformOrigin: `${x}px ${y}px` }} />
        </g>
      ))}
      </g>
    </svg>
  );
}

export function Wordmark({ size = 26, className, light = false }: { size?: number; className?: string; light?: boolean }) {
  return (
    <span className={cx("inline-flex items-center gap-2.5", light ? "text-on-accent" : "text-ink", className)}>
      <Mark size={size} />
      <span className="font-semibold tracking-tight" style={{ fontSize: size * 1.05, lineHeight: 1 }}>OneShort</span>
    </span>
  );
}

/** Slow drift of the eleventh dot's cousins across the opening screen, like petals on an invitation. */
export function DriftField({ count = 14 }: { count?: number }) {
  const items = Array.from({ length: count }, (_, i) => ({ left: `${(i * 37) % 100}%`, delay: `${(i * 1.7) % 12}s`, dur: `${14 + (i % 5) * 3}s`, size: 4 + (i % 4) * 2, dx: `${((i % 3) - 1) * 40}px`, rot: `${200 + (i % 4) * 90}deg`, dot: i % 5 === 0 }));
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {items.map((p, i) => (
        <span key={i} className={cx("absolute top-0 rounded-full", p.dot ? "bg-dot/70" : "bg-accent/35")}
          style={{ left: p.left, width: p.size, height: p.size, animation: `drift ${p.dur} linear ${p.delay} infinite`, ["--dx" as string]: p.dx, ["--rot" as string]: p.rot }} />
      ))}
    </div>
  );
}
