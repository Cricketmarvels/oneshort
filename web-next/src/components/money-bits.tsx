/**
 * Small pieces shared by the fee and payments screens: status pills, list rows, numbered sections,
 * the copy/WhatsApp share box, a bottom sheet, and the parser for a pending-fees list pasted from WhatsApp.
 */
import type { S } from "@cm/shared";
import { formatPaise } from "@cm/shared";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";

import { Lifted } from "@/components/fx/recede";
import { useFx } from "@/lib/motion-trial";

import { Button, Icon, Muted, cx } from "./ui";

// ------------------------------------------------------------------ labels
type Tone = "ok" | "warn" | "bad" | "neutral" | "info";
export const STATUS: Record<string, [Tone, string]> = {
  pending: ["warn", "Pending"], paid: ["ok", "Paid"], exempted: ["neutral", "Exempt"], disputed: ["bad", "Disputed"], carried_forward: ["neutral", "Moved"],
};
export const PLAYER_STATUS: Record<string, [Tone, string]> = { ...STATUS, pending: ["warn", "To pay"] };
export const CATS: { v: S<"ExpenseCategory">; l: string }[] = [
  { v: "ground", l: "Ground" }, { v: "balls", l: "Balls" }, { v: "umpire", l: "Umpire" }, { v: "refreshments", l: "Refreshments" },
  { v: "equipment", l: "Equipment" }, { v: "travel", l: "Travel" }, { v: "other", l: "Other" },
];
export const METHODS: { v: S<"PaymentMethod">; l: string }[] = [
  { v: "upi", l: "UPI" }, { v: "cash", l: "Cash" }, { v: "gpay", l: "GPay" }, { v: "phonepe", l: "PhonePe" }, { v: "paytm", l: "Paytm" }, { v: "bank_transfer", l: "Bank" },
];
/** Same shape the server accepts: name@bank (e.g. rahul@okaxis, 9876543210@ybl). */
export const UPI_RE = /^[A-Za-z0-9][A-Za-z0-9.\-_]{1,99}@[A-Za-z][A-Za-z0-9.\-]{1,49}$/;

/** "₹500 + ₹600 earlier − ₹577 advance": what makes up a player's amount. */
export function breakdown(l: { share_paise?: number; carried_paise?: number; prior_paise?: number; prior_note?: string | null }) {
  const parts = [formatPaise(l.share_paise ?? 0)];
  if (l.carried_paise) parts.push(`+ ${formatPaise(l.carried_paise)} earlier`);
  if ((l.prior_paise ?? 0) > 0) parts.push(`+ ${formatPaise(l.prior_paise!)} ${(l.prior_note || "previous dues").toLowerCase()}`);
  if ((l.prior_paise ?? 0) < 0) parts.push(`− ${formatPaise(-l.prior_paise!)} advance`);
  return parts.join(" ");
}

// ------------------------------------------------------------------ atoms
export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  const T = { ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", neutral: "bg-surface-2 text-ink-2", info: "bg-accent-soft text-accent-deep" }[tone];
  return <span className={cx("inline-flex h-7 items-center whitespace-nowrap rounded-full px-2.5 text-micro font-semibold", T)}>{children}</span>;
}

export function Money({ paise, className, muted }: { paise: number; className?: string; muted?: boolean }) {
  return <span className={cx("tabular font-semibold whitespace-nowrap", muted ? "text-muted" : "text-ink", className)}>{formatPaise(paise)}</span>;
}

/** A numbered step of the split, e.g. "1 · Expenses". */
export function Section({ title, hint, children, action }: { title: string; hint?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-3">
        <h2 className="text-title">{title}</h2>
        {action}
      </div>
      {hint ? <Muted>{hint}</Muted> : null}
      {children}
    </section>
  );
}

/** One row in a card list; a hairline above every row but the first. */
export function Row({ children, onClick, className, first, label, checked }: { children: ReactNode; onClick?: () => void; className?: string; first?: boolean; label?: string; checked?: boolean }) {
  const cls = cx("flex w-full items-center gap-3 py-3 text-left", !first && "border-t border-line", onClick && "cursor-pointer", className);
  return onClick ? (
    <button type="button" aria-label={label} role={checked === undefined ? "button" : "checkbox"} aria-checked={checked} onClick={onClick} className={cls}>{children}</button>
  ) : <div className={cls}>{children}</div>;
}

export function Check({ on }: { on: boolean }) {
  return <Icon name={on ? "check_box" : "check_box_outline_blank"} size={24} filled={on} className={on ? "text-accent" : "text-muted"} />;
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-3 rounded-2xl bg-bad-soft px-4 py-3 text-bad">
      <Icon name="error" size={22} />
      <span className="flex-1 text-small">{error instanceof Error ? error.message : "Something went wrong"}</span>
      {onRetry ? <Button size="sm" variant="secondary" onClick={onRetry}>Retry</Button> : null}
    </div>
  );
}

/** A short confirmation or failure message under an action; fades out by itself. */
export function Note({ text, tone = "neutral" }: { text: string | null; tone?: "neutral" | "bad" }) {
  if (!text) return null;
  return <motion.p initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className={cx("text-small", tone === "bad" ? "text-bad" : "text-ink-2")} role="status">{text}</motion.p>;
}

// ------------------------------------------------------------------ share
async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** WhatsApp-style text (*bold*, _italic_) in a quiet box, with Copy and WhatsApp buttons. */
export function ShareBox({ text, url }: { text: string; url?: string }) {
  const [copied, setCopied] = useState(false);
  const wa = url ?? `https://wa.me/?text=${encodeURIComponent(text)}`;
  return (
    <div className="flex flex-col gap-3">
      <pre className="whitespace-pre-wrap break-words rounded-2xl bg-surface-2 px-4 py-3 font-[inherit] text-small text-ink">{text.split(/(\*[^*\n]+\*)/g).map((p, i) => (p.startsWith("*") && p.endsWith("*") ? <strong key={i}>{p.slice(1, -1)}</strong> : p))}</pre>
      <div className="flex gap-2">
        <Button variant="secondary" full icon={copied ? "check" : "content_copy"} onClick={() => void copyText(text).then((ok) => { if (ok) { setCopied(true); setTimeout(() => setCopied(false), 2500); } })}>{copied ? "Copied" : "Copy for group"}</Button>
        <Button full icon="chat" onClick={() => window.open(wa, "_blank", "noopener")}>WhatsApp</Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ sheet
/** Bottom sheet: slides up over a veil; closes on the veil, Escape, or the handle. */
/** `recede` and `handle` are used by the UAT motion trial only (the page stepping back behind a filter sheet, and a
 *  sheet with a resize handle). Without the trial they change nothing. */
export function Sheet({ open, onClose, title, children, recede = false, handle }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; recede?: boolean; handle?: ReactNode }) {
  const reduce = useReducedMotion();
  const lifted = useFx("recede") && recede;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  const sheet = (
    <AnimatePresence>
      {open ? (
        <motion.div key="veil" className="fixed inset-0 z-50 flex items-end justify-center veil" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-modal aria-label={title} onClick={(e) => e.stopPropagation()}
            initial={reduce ? false : { y: "100%" }} animate={{ y: 0 }} exit={reduce ? undefined : { y: "100%" }} transition={{ type: "spring", stiffness: 420, damping: 40 }}
            className="w-full max-w-[560px] rounded-t-[28px] bg-surface px-5 pb-[max(env(safe-area-inset-bottom),20px)] pt-3 shadow-card">
            {handle ?? <button type="button" aria-label="Close" onClick={onClose} className="mx-auto mb-3 block h-1.5 w-12 rounded-full bg-line-strong" />}
            {title ? <h3 className="text-title mb-4">{title}</h3> : null}
            {children}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
  return lifted ? <Lifted open={open}>{sheet}</Lifted> : sheet;
}

/** Ask for one line of text (a reason, a message) in a sheet. */
export function Prompt({ open, onClose, title, body, placeholder, confirm, minLength = 1, onSubmit }: { open: boolean; onClose: () => void; title: string; body?: string; placeholder?: string; confirm: string; minLength?: number; onSubmit: (text: string) => void | Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!open) setText(""); }, [open]);
  const ok = text.trim().length >= minLength;
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {body ? <Muted className="mb-3">{body}</Muted> : null}
      <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={title}
        className="w-full min-h-24 rounded-2xl bg-surface-2 px-4 py-3 text-body outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]" />
      <div className="mt-3 flex gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button full disabled={!ok} loading={busy} onClick={async () => { setBusy(true); try { await onSubmit(text.trim()); } finally { setBusy(false); } }}>{confirm}</Button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ pasted dues list
/**
 * Reads a pending-fees list pasted from WhatsApp, e.g.
 *   shubhang.dixit@ybl
 *   2. Ajay Sinha - 600
 *   5. mohitbirbalgaur - 588 + 500 = 1088
 *   10. Abhishek Tyagi - 577 (advance)
 * into rows (name, signed amount) plus the UPI ID if the list has one. "588 + 500 = 1088" takes the total;
 * "advance"/"adv" makes it a credit; a bare subtraction is flagged for the captain to check.
 */
export type DueRow = { name: string; amountPaise: number; note: string; check: boolean; raw: string };
export type Person = { key: string; name: string };
const UPI_IN_TEXT = /[A-Za-z0-9][A-Za-z0-9.\-_]{1,99}@[A-Za-z][A-Za-z0-9.\-]{1,49}/;

export function parseDuesList(text: string): { upi: string | null; rows: DueRow[] } {
  let upi: string | null = null;
  const rows: DueRow[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const u = line.match(UPI_IN_TEXT);
    if (u && !/\d/.test(line.replace(u[0], ""))) { upi = upi ?? u[0]; continue; }
    const body = line.replace(/^\d+\s*[.)]\s*/, "").replace(/@/g, "");
    const at = body.search(/\d/);
    if (at < 0) continue;
    const name = body.slice(0, at).replace(/[\s\-–—:=]+$/, "").trim();
    if (name.length < 2) continue;
    const expr = body.slice(at);
    const advance = /\b(adv|advance|credit)\b/i.test(expr);
    const nums = expr.replace(/\([^)]*\)/g, " ").replace(/,/g, "");
    let value: number;
    if (nums.includes("=")) {
      const last = nums.slice(nums.lastIndexOf("=") + 1).match(/\d+(?:\.\d+)?/);
      if (!last) continue;
      value = Number(last[0]);
    } else {
      value = 0;
      let seen = false;
      for (const m of nums.matchAll(/([+\-–]?)\s*(\d+(?:\.\d+)?)/g)) {
        const sign = m[1] === "-" || m[1] === "–" ? -1 : 1;
        value += sign * Number(m[2]);
        seen = true;
      }
      if (!seen) continue;
    }
    let paise = Math.round(value * 100);
    if (advance) paise = -Math.abs(paise);
    rows.push({ name, amountPaise: paise, note: paise < 0 ? "Advance" : "Previous dues", check: !nums.includes("=") && /\d\s*[-–]\s*\d/.test(nums), raw: line });
  }
  return { upi, rows };
}

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);

/** The person in the split a pasted name refers to, or null if unclear. "mohitbirbalgaur" finds "Mohit Birbal Gaur". */
export function matchPerson(name: string, people: Person[]): string | null {
  const w = words(name);
  if (!w.length) return null;
  const compact = w.join("");
  let best: { key: string; score: number } | null = null;
  let tie = false;
  for (const p of people) {
    const pw = words(p.name);
    const pc = pw.join("");
    let score = 0;
    if (pc === compact) score = 4;
    else if (pw[0] === w[0] && (w.length === 1 || pw.length === 1)) score = 3;
    else if (compact.length >= 4 && (pc.startsWith(compact) || compact.startsWith(pc))) score = 2;
    else if (w[0]!.length >= 3 && pw[0] === w[0]) score = 1;
    if (!score) continue;
    if (!best || score > best.score) { best = { key: p.key, score }; tie = false; }
    else if (score === best.score) tie = true;
  }
  return best && !tie ? best.key : null;
}
