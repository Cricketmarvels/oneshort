import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { useSyncExternalStore, type ReactNode } from "react";
import { useLocation } from "react-router";

import { morphing, subscribeMorph } from "@/lib/photo-morph";

const EASE = [0.22, 1, 0.36, 1] as const;

export const rise: Variants = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: EASE } } };
export const arrive: Variants = { hidden: { opacity: 0, y: 22, scale: 0.985 }, show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.65, ease: EASE } } };
export const stagger = (delay = 0.05): Variants => ({ hidden: {}, show: { transition: { staggerChildren: delay, delayChildren: 0.05 } } });

/** Page wrapper: fades/rises in on route change, like a card arriving on the table. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  // motion trial, shared photo: while a tapped photograph is travelling between two pages, only it moves
  const still = useSyncExternalStore(subscribeMorph, morphing, () => false) || reduce;
  return (
    <motion.main initial={still ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={still ? undefined : { opacity: 0, y: -8 }} transition={{ duration: 0.4, ease: EASE }} className={className}>
      {children}
    </motion.main>
  );
}

export function Routes({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <AnimatePresence mode="wait" initial={false}><div key={pathname} className="contents">{children}</div></AnimatePresence>;
}

export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div className={className} initial="hidden" whileInView="show" viewport={{ once: true, margin: "-40px" }} variants={{ hidden: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: EASE, delay } } }}>
      {children}
    </motion.div>
  );
}

export function Stagger({ children, className, delay = 0.06 }: { children: ReactNode; className?: string; delay?: number }) {
  return <motion.div className={className} initial="hidden" animate="show" variants={stagger(delay)}>{children}</motion.div>;
}

export function Item({ children, className }: { children: ReactNode; className?: string }) {
  return <motion.div className={className} variants={arrive}>{children}</motion.div>;
}

/** Numbers that count up when they first appear (fees, counts, ratings). */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString("en-IN"), className }: { value: number; format?: (n: number) => string; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.span className={className} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      {reduce ? format(value) : <Counter to={value} format={format} />}
    </motion.span>
  );
}

import { animate } from "motion";
import { useEffect, useState } from "react";
function Counter({ to, format }: { to: number; format: (n: number) => string }) {
  const [v, setV] = useState(0);
  useEffect(() => { const c = animate(0, to, { duration: 0.9, ease: EASE, onUpdate: setV }); return () => c.stop(); }, [to]);
  return <>{format(v)}</>;
}
