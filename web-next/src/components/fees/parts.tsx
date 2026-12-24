/**
 * Pieces of the match-fee screens (captain and player): header, match card, the green summary card, the payment
 * list with its fold-out breakdown, and the bottom sheets for confirming, correcting, reminding and the UPI ID.
 *
 * Money rule for this folder: nothing here adds amounts up. Every total comes from the server's summary
 * (`FeeSummaryOut`) or from one fee record; the screen only formats paise as rupees.
 */
import { formatPaise, rupeesToPaise, type S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { BellIcon, WalletIcon } from "@/components/dashboard/icons";
import { FALLBACK_PHOTO } from "@/components/dashboard/parts";
import { PlayerAvatar } from "@/components/leaderboard/parts";
import { METHODS, Sheet, ShareBox, UPI_RE } from "@/components/money-bits";
import { Skeleton, cx } from "@/components/ui";
import { ApiError, api, errorText, mediaUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ago, when } from "@/lib/format";

import { AlertIcon, BackIcon, ChevronIcon, ChevronRightIcon, CircleCheckIcon, CopyIcon, StumpsArt } from "./art";

export type Dashboard = S<"CaptainDashboardOut">;
export type Rec = S<"PaymentRecordOut">;
export type Summary = S<"FeeSummaryOut">;
type Method = S<"PaymentMethod">;

export const rs = formatPaise;
export const methodLabel = (m?: string | null) => (m === "other" ? "Other" : METHODS.find((x) => x.v === m)?.l ?? null);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const shortDate = (iso?: string | null) => (iso ? when(iso, { day: "numeric", month: "short" }) : "");

/** What a failed money request should say. Never the raw server text for a clash: the screen reloads instead. */
export function friendly(e: unknown, fallback = "We couldn't save this. Please try again."): string {
  if (e instanceof ApiError) {
    if (e.code === "CONCURRENT_UPDATE") return "This payment was just updated somewhere else. Here is the latest.";
    if (e.code === "SETTLEMENT_NOT_CURRENT" || e.code === "FEES_CHANGED") return "The fees have changed. Review the latest amounts.";
    if (e.status >= 500) return fallback;
    return errorText(e);
  }
  return fallback;
}

// ------------------------------------------------------------------ page chrome
export function FeesHeader({ title, sub, onBack }: { title: string; sub?: string; onBack?: () => void }) {
  const nav = useNavigate();
  return (
    <header className="flex items-start gap-3 pt-2">
      <button type="button" aria-label="Back" onClick={onBack ?? (() => (window.history.length > 1 ? nav(-1) : nav("/")))}
        className="d-press grid size-11 shrink-0 place-items-center rounded-full border border-[var(--d-line)] bg-white text-[var(--d-ink)]"><BackIcon /></button>
      <div className="min-w-0 flex-1 pt-0.5">
        <h1 className="d-h1">{title}</h1>
        {sub ? <p className="d-sub mt-1 break-words">{sub}</p> : null}
      </div>
    </header>
  );
}

/** The match in one compact card: picture, where, when. The picture is the match's own; otherwise OneShort artwork. */
export function MatchCard({ photo, name, line, to }: { photo?: string | null; name: string; line: string; to?: string }) {
  const [failed, setFailed] = useState(false);
  const own = photo && !failed ? mediaUrl(photo) : null;
  const body = (
    <>
      <img src={own ?? FALLBACK_PHOTO} alt="" width={72} height={72} decoding="async" onError={() => setFailed(true)} className="size-[72px] shrink-0 rounded-[12px] object-cover" />
      <span className="min-w-0 flex-1">
        <span className="d-serif block text-[1.25rem] font-semibold leading-tight [overflow-wrap:anywhere]">{name}</span>
        <span className="d-sub mt-1 block">{line}</span>
      </span>
    </>
  );
  return to ? <Link to={to} aria-label={`${name}. Open match details`} className="d-card d-press flex items-center gap-3.5 p-3">{body}</Link> : <div className="d-card flex items-center gap-3.5 p-3">{body}</div>;
}

/** The forest-green card: the one number that matters right now, in a large serif figure. */
export function GreenCard({ label, amount, line, children, testId }: { label: string; amount?: string; line?: string; children?: ReactNode; testId?: string }) {
  return (
    <section aria-label={label} data-testid={testId} className="relative overflow-hidden rounded-[16px] bg-[var(--d-green)] px-5 py-[18px] text-white">
      <StumpsArt className="pointer-events-none absolute -bottom-1 right-1 h-[112px] w-[140px] opacity-90 max-[359px]:opacity-40" />
      <div className="relative">
        <p className="text-[1.0625rem] font-medium">{label}</p>
        {amount ? <p className="d-serif mt-0.5 text-[clamp(2.25rem,11vw,2.75rem)] font-semibold leading-[1.05] tabular-nums [overflow-wrap:anywhere]">{amount}</p> : null}
        {line ? <p className="mt-1.5 text-[0.9375rem] text-white/90">{line}</p> : null}
        {children}
      </div>
    </section>
  );
}

export function AmountRow({ label, value, strong, muted, sub }: { label: string; value: string; strong?: boolean; muted?: boolean; sub?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2.5">
      <span className={cx("min-w-0 text-[0.9688rem]", strong ? "font-semibold" : "text-[var(--d-ink-2)]")}>{label}{sub ? <span className="block text-[0.8125rem] text-[var(--d-ink-2)]">{sub}</span> : null}</span>
      <span className={cx("shrink-0 tabular-nums", strong ? "text-[1.0625rem] font-bold" : "font-semibold", muted && "text-[var(--d-ink-2)]")}>{value}</span>
    </div>
  );
}

/** Up to three overlapping photos and "+9". Opens the full list. */
export function AvatarStack({ people, onOpen }: { people: Array<{ id: string; name: string; image?: string | null }>; onOpen?: () => void }) {
  const shown = people.slice(0, 3);
  const rest = people.length - shown.length;
  return (
    <button type="button" onClick={onOpen} aria-label={`See all ${plural(people.length, "player")}`} className="flex min-h-11 items-center">
      {shown.map((p, i) => <span key={p.id} className={cx("rounded-full ring-2 ring-white", i > 0 && "-ml-2.5")}><PlayerAvatar src={p.image} name={p.name} size={40} /></span>)}
      {rest > 0 ? <span className="-ml-2.5 grid size-10 place-items-center rounded-full bg-[#f3ede5] text-[0.8125rem] font-semibold text-[var(--d-ink-2)] ring-2 ring-white">+{rest}</span> : null}
    </button>
  );
}

type Tone = "ok" | "warn" | "bad" | "neutral";
export function StatusBadge({ tone, children, icon }: { tone: Tone; children: ReactNode; icon?: boolean }) {
  const cls = { ok: "bg-[#e4f3e7] text-[#165c32]", warn: "bg-[#fff3d9] text-[#895511]", bad: "bg-[#fde8e6] text-[#b42318]", neutral: "bg-[#f3ede5] text-[var(--d-ink-2)]" }[tone];
  return <span className={cx("inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[0.8125rem] font-semibold", cls)}>{icon ? <CircleCheckIcon size={16} /> : null}{children}</span>;
}

/** One player's standing in plain words. Used for the badge and for screen readers. */
export function statusOf(r: Rec): { tone: Tone; label: string } {
  if (r.status === "paid") return { tone: "ok", label: "Paid" };
  if (r.status === "exempted") return { tone: "neutral", label: "No fee" };
  if (r.status === "carried_forward") return { tone: "neutral", label: "Moved to a later match" };
  if (r.status === "disputed") return { tone: "bad", label: "Problem reported" };
  if (r.paid_claim_at) return { tone: "warn", label: "Says they paid" };
  if (r.credited_paise > 0 && r.balance_paise > 0) return { tone: "warn", label: "Partly paid" };
  return { tone: "neutral", label: "Unpaid" };
}

export function ActionRow({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="d-press flex min-h-[52px] w-full items-center gap-3.5 px-4 text-left text-[var(--d-action)]">
      <span className="shrink-0">{icon}</span>
      <span className="flex-1 text-[1rem] font-semibold">{label}</span>
      <ChevronRightIcon size={20} />
    </button>
  );
}

export function FeeSkeleton() {
  return <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading fees"><Skeleton className="h-[96px] rounded-[16px]" /><Skeleton className="h-[150px] rounded-[16px]" /><Skeleton className="h-[170px] rounded-[16px]" /><Skeleton className="h-[52px] rounded-[12px]" /></div>;
}

export function Notice({ tone = "neutral", children, action }: { tone?: "neutral" | "bad" | "ok" | "warn"; children: ReactNode; action?: ReactNode }) {
  const cls = { neutral: "bg-[var(--d-cream)] text-[var(--d-ink)]", bad: "bg-[#fde8e6] text-[#b42318]", ok: "bg-[#e4f3e7] text-[#165c32]", warn: "bg-[#fff3d9] text-[#895511]" }[tone];
  return <div role={tone === "bad" ? "alert" : "status"} className={cx("flex items-start gap-2.5 rounded-[12px] px-3.5 py-3 text-[0.9375rem] leading-snug", cls)}>{tone === "bad" ? <AlertIcon size={20} className="mt-px shrink-0" /> : null}<span className="min-w-0 flex-1">{children}</span>{action}</div>;
}

// ------------------------------------------------------------------ filters
export type Filter = "unpaid" | "paid" | "all" | "waiting";
export function PaymentFilters({ value, onChange, options }: { value: Filter; onChange: (f: Filter) => void; options: Array<{ value: Filter; label: string; count: number }> }) {
  return (
    <div role="tablist" aria-label="Payments" className="flex gap-1 rounded-full bg-[#f1ebe2] p-1">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={cx("h-11 min-w-0 flex-1 whitespace-nowrap rounded-full px-2 text-[0.9375rem] font-semibold transition-colors", value === o.value ? "bg-[var(--d-green)] text-white" : "text-[var(--d-ink)]")}>
          {o.label} ({o.count})
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ one player's breakdown
/** The lines that make up one fee: this match, earlier dues (with the matches behind them), received, left to pay. */
export function Breakdown({ r, total = false }: { r: Rec; total?: boolean }) {
  const [open, setOpen] = useState(false);
  const outside = r.prior_paise ?? 0;
  const items = r.carried ?? [];
  const details = items.length + (outside > 0 ? 1 : 0);
  const unpaid = r.status === "pending" || r.status === "disputed";
  const id = useId();
  return (
    <div className="rounded-[12px] bg-[var(--d-cream)] px-3.5 py-1">
      <AmountRow label="This match" value={rs(r.share_paise)} />
      {r.earlier_paise > 0 ? (
        <div className="border-t border-[#eadfd0]">
          {details ? (
            <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left">
              <span className="flex items-center gap-1 text-[0.9688rem] text-[var(--d-ink-2)]">Earlier dues<ChevronIcon up={open} size={16} /></span>
              <span className="font-semibold tabular-nums">{rs(r.earlier_paise)}</span>
            </button>
          ) : <AmountRow label="Earlier dues" value={rs(r.earlier_paise)} />}
          {open ? (
            <ul id={id} className="pb-2">
              {items.map((c) => <li key={c.record_id} className="flex justify-between gap-3 py-1 text-[0.875rem] text-[var(--d-ink-2)]"><span className="min-w-0 [overflow-wrap:anywhere]">{c.match_start_at ? `${shortDate(c.match_start_at)} · ` : ""}{c.match_title}</span><span className="shrink-0 tabular-nums">{rs(c.amount_paise)}</span></li>)}
              {outside > 0 ? <li className="flex justify-between gap-3 py-1 text-[0.875rem] text-[var(--d-ink-2)]"><span>{r.prior_note || "Previous dues"} (your list)</span><span className="shrink-0 tabular-nums">{rs(outside)}</span></li> : null}
            </ul>
          ) : null}
        </div>
      ) : null}
      {outside < 0 ? <div className="border-t border-[#eadfd0]"><AmountRow label="Paid in advance" value={`− ${rs(-outside)}`} /></div> : null}
      {total || r.earlier_paise > 0 || outside < 0 ? <div className="border-t border-[#eadfd0]"><AmountRow label="Total" value={rs(r.amount_paise)} strong={total && !(unpaid && r.credited_paise > 0)} /></div> : null}
      {unpaid && r.credited_paise > 0 ? (
        <>
          <div className="border-t border-[#eadfd0]"><AmountRow label="Already received" value={rs(r.credited_paise)} /></div>
          <div className="border-t border-[#eadfd0]"><AmountRow label="Still to pay" value={rs(r.balance_paise)} strong /></div>
        </>
      ) : null}
    </div>
  );
}

/** Every amount recorded for this fee, newest last. A payment taken back stays in the list, struck through. */
export function PaymentHistory({ r }: { r: Rec }) {
  const rows = r.receipts ?? [];
  if (!rows.length) return <p className="d-sub">No payments recorded yet.</p>;
  return (
    <ul className="flex flex-col">
      {rows.map((x) => (
        <li key={x.id} className="flex items-baseline justify-between gap-3 border-t border-[var(--d-line)] py-2 first:border-t-0">
          <span className="min-w-0 text-[0.9063rem]">
            <span className={cx(x.taken_back_at && "line-through")}>{shortDate(x.at)}{methodLabel(x.method) ? ` · ${methodLabel(x.method)}` : ""}</span>
            {x.note ? <span className="block text-[0.8125rem] text-[var(--d-ink-2)]">{x.note}</span> : null}
            {x.taken_back_at ? <span className="block text-[0.8125rem] text-[#b42318]">Removed{x.taken_back_reason ? `: ${x.taken_back_reason}` : ""}</span> : null}
          </span>
          <span className={cx("shrink-0 font-semibold tabular-nums", x.taken_back_at && "line-through text-[var(--d-ink-2)]")}>{rs(x.amount_paise)}</span>
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------ payment list (captain)
export function PaymentRow({ r, open, onToggle, inFilter, children }: { r: Rec; open: boolean; onToggle: () => void; inFilter: Filter; children: ReactNode }) {
  const st = statusOf(r);
  const amount = r.status === "paid" ? r.amount_paise : r.status === "exempted" ? null : r.status === "carried_forward" ? r.amount_paise : r.balance_paise;
  // inside "Unpaid" the plain Unpaid badge says nothing new; the unusual ones still show
  const badge = st.label === "Unpaid" || (st.label === "Paid" && inFilter === "paid") ? null : st;
  const id = useId();
  return (
    <li className="border-t border-[var(--d-line)] first:border-t-0" data-status={r.status}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}
        aria-label={`${r.player.full_name}${r.player_is_guest ? ", guest" : ""}, ${amount === null ? "no fee" : rs(amount)}, ${st.label}`}
        className="flex min-h-[64px] w-full items-center gap-3 py-2.5 text-left">
        <PlayerAvatar src={r.player.profile_image} name={r.player.full_name} size={44} />
        <span className="min-w-0 flex-1">
          <span className="block text-[1.0625rem] font-semibold leading-tight [overflow-wrap:anywhere]">{r.player.full_name}</span>
          {r.player_is_guest || badge ? (
            <span className="mt-1 flex flex-wrap gap-1.5">
              {r.player_is_guest ? <StatusBadge tone="ok">Guest</StatusBadge> : null}
              {badge ? <StatusBadge tone={badge.tone} icon={badge.label === "Paid"}>{badge.label}</StatusBadge> : null}
            </span>
          ) : null}
        </span>
        <span className={cx("shrink-0 text-[1.0625rem] font-bold tabular-nums", (r.status === "carried_forward" || amount === null) && "font-semibold text-[var(--d-ink-2)]")}>{amount === null ? "No fee" : rs(amount)}</span>
        <ChevronIcon up={open} size={20} className="shrink-0 text-[var(--d-ink)]" />
      </button>
      {open ? <div id={id} role="region" aria-label={`${r.player.full_name}: payment details`} className="flex flex-col gap-3 pb-4">{children}</div> : null}
    </li>
  );
}

export function GreenOutlineButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return <button type="button" disabled={disabled} onClick={onClick} className="d-press mx-auto flex min-h-11 items-center justify-center gap-2 rounded-full border-[1.5px] border-[var(--d-green)] bg-white px-7 text-[1rem] font-semibold text-[var(--d-green)] disabled:opacity-50"><CircleCheckIcon size={20} />{children}</button>;
}
export function TextAction({ children, onClick, tone = "action" }: { children: ReactNode; onClick: () => void; tone?: "action" | "quiet" }) {
  return <button type="button" onClick={onClick} className={cx("min-h-11 px-1 text-[0.9375rem] font-semibold", tone === "action" ? "text-[var(--d-action)]" : "text-[var(--d-ink-2)] underline underline-offset-2")}>{children}</button>;
}

// ------------------------------------------------------------------ sheets
const SHEET_METHODS: { v: Method; l: string }[] = [{ v: "upi", l: "UPI" }, { v: "cash", l: "Cash" }, { v: "other", l: "Other" }];

function MethodPicker({ value, onChange }: { value: Method; onChange: (m: Method) => void }) {
  return (
    <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-3 gap-2">
      {SHEET_METHODS.map((m) => (
        <button key={m.v} type="button" role="radio" aria-checked={value === m.v} onClick={() => onChange(m.v)}
          className={cx("h-11 rounded-[11px] border text-[0.9688rem] font-semibold", value === m.v ? "border-[var(--d-green)] bg-[#e4f3e7] text-[var(--d-green)]" : "border-[var(--d-line)] bg-white text-[var(--d-ink)]")}>{m.l}</button>
      ))}
    </div>
  );
}

const newRequestId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).slice(0, 48);

/**
 * "Confirm payment": the captain says how much came in and how. The amount starts at everything still owed; a
 * smaller amount is recorded as a part payment. One tap = one request id, so a retry after a dropped connection
 * can never record the money twice. After any failure the list is reloaded before another try is allowed.
 */
export function ConfirmPaymentSheet({ r, settlementId, onClose, onDone, onStale }: { r: Rec | null; settlementId: string; onClose: () => void; onDone: (msg: string) => void; onStale: () => Promise<unknown> }) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method>("upi");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [requestId, setRequestId] = useState(newRequestId);
  const [key, setKey] = useState<string | null>(null);
  if (r && key !== r.id) { // a different player: start clean (adjusted during render, not in an effect)
    setKey(r.id); setAmount(String(r.balance_paise / 100)); setMethod(r.paid_claim_method === "cash" ? "cash" : r.paid_claim_method && r.paid_claim_method !== "upi" ? "other" : "upi"); setNote(""); setErr(null); setRequestId(newRequestId());
  }
  if (!r && key !== null) setKey(null);
  const paise = rupeesToPaise(amount) || 0;
  const owed = r?.balance_paise ?? 0;
  const part = paise > 0 && paise < owed;
  const bad = amount.trim() === "" ? "Type the amount you received." : paise <= 0 ? "Type an amount above zero." : paise > owed ? `That is more than the ${rs(owed)} still to pay.` : null;
  const save = useMutation({
    mutationFn: () => api<Rec>(`/settlements/${settlementId}/payments/${r!.player.id}/mark-paid`, { method: "POST", body: { method, amount_paise: paise, remarks: note.trim() || null, request_id: requestId } }),
    onSuccess: (out) => onDone(out.status === "paid" ? `${r!.player.full_name} is marked as paid.` : `${rs(paise)} recorded for ${r!.player.full_name}. ${rs(out.balance_paise)} still to pay.`),
    // Whatever went wrong, show what the server has now before the captain can try again.
    onError: async (e) => { setErr(friendly(e, "We couldn't save this payment. Check your connection and try again.")); await onStale(); },
  });
  return (
    <Sheet open={!!r} onClose={save.isPending ? () => undefined : onClose} title="Confirm payment">
      {r ? (
        <div className="dash font-ui flex flex-col gap-4">
          <div className="flex items-center gap-3"><PlayerAvatar src={r.player.profile_image} name={r.player.full_name} size={44} /><div className="min-w-0"><p className="d-serif text-[1.125rem] font-semibold leading-tight [overflow-wrap:anywhere]">{r.player.full_name}</p><p className="d-sub">Still to pay {rs(owed)}</p></div></div>
          {r.paid_claim_at ? <Notice tone="warn">{r.player.full_name.split(" ")[0]} said they paid{methodLabel(r.paid_claim_method) ? ` by ${methodLabel(r.paid_claim_method)}` : ""} {ago(r.paid_claim_at)}. Check you received it first.</Notice> : null}
          <label className="block">
            <span className="mb-1.5 block text-[0.9375rem] font-semibold">Amount received</span>
            <span className={cx("flex h-14 items-center gap-1.5 rounded-[12px] border bg-white px-4 focus-within:border-[var(--d-green)] focus-within:ring-2 focus-within:ring-[var(--d-green)]/20", bad && amount.trim() ? "border-[#b42318]" : "border-[var(--d-line)]")}>
              <span className="text-[1.375rem] font-semibold text-[var(--d-ink-2)]">₹</span>
              <input inputMode="decimal" aria-label="Amount received in rupees" aria-invalid={!!bad} value={amount} onChange={(e) => { setAmount(e.target.value.replace(/[^\d.]/g, "")); setErr(null); }} maxLength={10}
                className="w-full min-w-0 bg-transparent text-[1.5rem] font-bold tabular-nums outline-none" />
            </span>
          </label>
          {bad && amount.trim() ? <p className="-mt-2 text-[0.875rem] text-[#b42318]" role="alert">{bad}</p>
            : part ? <p className="-mt-2 text-[0.9375rem]" role="status">Remaining after payment: <strong className="tabular-nums">{rs(owed - paise)}</strong></p>
            : <p className="-mt-2 d-sub">Received less? Type the amount you got. The rest stays unpaid.</p>}
          <div><p className="mb-1.5 text-[0.9375rem] font-semibold">Payment method</p><MethodPicker value={method} onChange={setMethod} /></div>
          <label className="block">
            <span className="mb-1.5 block text-[0.9375rem] font-semibold">Note <span className="font-normal text-[var(--d-ink-2)]">(optional)</span></span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="e.g. Cash at the ground" className="h-12 w-full rounded-[12px] border border-[var(--d-line)] bg-white px-3.5 text-[1rem] outline-none focus:border-[var(--d-green)]" />
          </label>
          <p className="d-sub">Only confirm after you receive the money. {r.player.full_name.split(" ")[0]} will be told.</p>
          {err ? <Notice tone="bad">{err}</Notice> : null}
          <div className="grid grid-cols-[auto_1fr] gap-2.5">
            <button type="button" className="d-btn-2 px-5" disabled={save.isPending} onClick={onClose}>Cancel</button>
            <button type="button" className="d-btn" disabled={!!bad || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : part ? "Confirm amount received" : "Confirm payment"}</button>
          </div>
        </div>
      ) : null}
    </Sheet>
  );
}

/**
 * "Correct payment": undo a payment recorded by mistake. Nothing is deleted: the fee goes back to unpaid (or the
 * part payment is marked removed) and the reason is kept with who did it and when.
 */
export function CorrectPaymentSheet({ r, settlementId, onClose, onDone, onStale }: { r: Rec | null; settlementId: string; onClose: () => void; onDone: (msg: string) => void; onStale: () => Promise<unknown> }) {
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  if (r && key !== r.id) { setKey(r.id); setReason(""); setErr(null); }
  if (!r && key !== null) setKey(null);
  const parts = (r?.receipts ?? []).filter((x) => !x.full && !x.taken_back_at);
  const whole = r?.status === "paid";
  const [pick, setPick] = useState<string | null>(null);
  const target = whole ? null : parts.find((x) => x.id === pick) ?? parts[parts.length - 1] ?? null;
  const amount = whole ? r!.amount_paise : target?.amount_paise ?? 0;
  const ok = reason.trim().length >= 3 && (whole || !!target);
  const save = useMutation({
    mutationFn: () => api<Rec>(`/settlements/${settlementId}/payments/${r!.player.id}/correct`, { method: "POST", body: { status: "pending", reason: reason.trim(), receipt_id: whole ? null : target!.id } }),
    onSuccess: () => onDone(`Corrected. ${r!.player.full_name} is told, and the change is kept in the payment history.`),
    onError: async (e) => { setErr(friendly(e, "We couldn't correct this payment. Please try again.")); await onStale(); },
  });
  const first = r?.player.full_name.split(" ")[0] ?? "";
  return (
    <Sheet open={!!r} onClose={save.isPending ? () => undefined : onClose} title="Correct payment">
      {r ? (
        <div className="dash font-ui flex flex-col gap-4">
          {whole || target ? <p className="text-[1rem] leading-snug">You marked <strong className="tabular-nums">{rs(amount)}</strong> as received from {first}. Do you want to correct this payment?</p> : <p className="text-[1rem]">There is no recorded payment to correct for {first}.</p>}
          {!whole && parts.length > 1 ? (
            <div role="radiogroup" aria-label="Which payment" className="flex flex-col gap-2">
              {parts.map((x) => <button key={x.id} type="button" role="radio" aria-checked={target?.id === x.id} onClick={() => setPick(x.id)} className={cx("flex min-h-11 items-center justify-between rounded-[11px] border px-3.5 text-[0.9375rem]", target?.id === x.id ? "border-[var(--d-green)] bg-[#e4f3e7]" : "border-[var(--d-line)]")}><span>{shortDate(x.at)}{methodLabel(x.method) ? ` · ${methodLabel(x.method)}` : ""}</span><span className="font-semibold tabular-nums">{rs(x.amount_paise)}</span></button>)}
            </div>
          ) : null}
          <p className="d-sub">{whole ? `${first}'s fee goes back to unpaid.` : "The amount goes back onto what they still have to pay."} The original entry stays in the history.</p>
          <label className="block">
            <span className="mb-1.5 block text-[0.9375rem] font-semibold">What went wrong?</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} placeholder="e.g. Marked the wrong player" className="h-12 w-full rounded-[12px] border border-[var(--d-line)] bg-white px-3.5 text-[1rem] outline-none focus:border-[var(--d-green)]" />
          </label>
          {err ? <Notice tone="bad">{err}</Notice> : null}
          <div className="grid grid-cols-[auto_1fr] gap-2.5">
            <button type="button" className="d-btn-2 px-5" disabled={save.isPending} onClick={onClose}>Keep it</button>
            <button type="button" className="d-btn" disabled={!ok || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Correct payment"}</button>
          </div>
        </div>
      ) : null}
    </Sheet>
  );
}

/** "Send payment reminders?": who gets one, who doesn't and why. Nothing goes out until "Send reminders". */
export function ReminderSheet({ open, onClose, settlementId, records, summary, onDone }: { open: boolean; onClose: () => void; settlementId: string; records: Rec[]; summary: Summary; onDone: (msg: string) => void }) {
  const [list, setList] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const who = records.filter((r) => r.remindable);
  const guests = records.filter((r) => r.player_is_guest && r.balance_paise > 0 && r.status === "pending");
  const send = useMutation({
    mutationFn: () => api<S<"RemindAllOut">>(`/settlements/${settlementId}/remind-all`, { method: "POST", body: {} }),
    // "Queued", not "delivered": the app hands the reminders over; WhatsApp and the phone decide when they arrive.
    onSuccess: (out) => onDone(`${plural(out.reminded, "reminder")} queued, each with the player's own amount${out.guests.length ? `. ${out.guests.join(", ")} ${out.guests.length === 1 ? "is a guest" : "are guests"}: send them the message yourself` : ""}.`),
    onError: (e) => setErr(friendly(e, "We couldn't send the reminders. Please try again.")),
  });
  return (
    <Sheet open={open} onClose={send.isPending ? () => undefined : onClose} title="Send payment reminders?">
      <div className="dash font-ui flex flex-col gap-3.5">
        <p className="text-[1rem]">{plural(who.length, "player")} still {who.length === 1 ? "needs" : "need"} to pay. Each gets their own amount{summary.unpaid_count ? " and your UPI ID" : ""}, in the app and on WhatsApp if they have it switched on.</p>
        <button type="button" aria-expanded={list} onClick={() => setList((v) => !v)} className="d-link self-start">{list ? "Hide players" : "View players"}<ChevronIcon up={list} size={18} /></button>
        {list ? <ul className="rounded-[12px] bg-[var(--d-cream)] px-3.5 py-1">{who.map((r) => <li key={r.id} className="flex justify-between gap-3 border-t border-[#eadfd0] py-2 text-[0.9375rem] first:border-t-0"><span className="min-w-0 [overflow-wrap:anywhere]">{r.player.full_name}</span><span className="shrink-0 font-semibold tabular-nums">{rs(r.balance_paise)}</span></li>)}</ul> : null}
        {summary.waiting_count ? <p className="d-sub">Not reminded: {plural(summary.waiting_count, "player")} who said they paid. Check and mark them as paid instead.</p> : null}
        {summary.disputed_count ? <p className="d-sub">Not reminded: {plural(summary.disputed_count, "player")} who reported a problem.</p> : null}
        {guests.length ? <p className="d-sub">{guests.map((g) => g.player.full_name).join(", ")} {guests.length === 1 ? "is a guest" : "are guests"} without the app. Send them the WhatsApp message yourself.</p> : null}
        {err ? <Notice tone="bad">{err}</Notice> : null}
        <div className="grid grid-cols-[auto_1fr] gap-2.5 pt-1">
          <button type="button" className="d-btn-2 px-5" disabled={send.isPending} onClick={onClose}>Cancel</button>
          <button type="button" className="d-btn" disabled={send.isPending || !who.length} onClick={() => send.mutate()}>{send.isPending ? "Sending…" : "Send reminders"}</button>
        </div>
      </div>
    </Sheet>
  );
}

/** Copy to the clipboard and say so for a moment. */
export function useCopy() {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 2200); return () => clearTimeout(t); }, [copied]);
  return { copied, copy: async (text: string) => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } } };
}

/** "Your UPI ID": see it, copy it, change it. Saved on the captain's account; shown to players of their matches only. */
export function UpiSheet({ open, onClose, current, onSaved }: { open: boolean; onClose: () => void; current?: string | null; onSaved: () => void }) {
  const reload = useAuth((s) => s.reload);
  const [editing, setEditing] = useState(false);
  const [upi, setUpi] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) { setWasOpen(open); if (open) { setEditing(!current); setUpi(current ?? ""); setErr(null); } }
  const ok = UPI_RE.test(upi.trim());
  const { copied, copy } = useCopy();
  const save = useMutation({
    mutationFn: () => api("/users/me", { method: "PUT", body: { fee_upi_id: upi.trim() } }),
    onSuccess: () => { setEditing(false); void reload(); onSaved(); },
    onError: (e) => setErr(friendly(e, "We couldn't save your UPI ID. Please try again.")),
  });
  return (
    <Sheet open={open} onClose={onClose} title="Your UPI ID">
      <div className="dash font-ui flex flex-col gap-3.5">
        {!editing && current ? (
          <>
            <p className="d-sub">Players of your matches see this so they know where to pay. It is not shown on your profile.</p>
            <div className="flex items-center gap-2 rounded-[12px] bg-[var(--d-cream)] px-3.5 py-3"><span className="min-w-0 flex-1 select-all break-all text-[1.0625rem] font-semibold">{current}</span>
              <button type="button" onClick={() => void copy(current)} className="d-link shrink-0"><CopyIcon size={18} />{copied ? "Copied" : "Copy"}</button></div>
            <div className="grid grid-cols-2 gap-2.5"><button type="button" className="d-btn-2" onClick={onClose}>Done</button><button type="button" className="d-btn-2" onClick={() => setEditing(true)}>Edit</button></div>
          </>
        ) : (
          <>
            <p className="d-sub">{current ? "Type your new UPI ID." : "Add your UPI ID so players know where to pay."} Never share your UPI PIN with anyone, including OneShort.</p>
            <label className="block">
              <span className="mb-1.5 block text-[0.9375rem] font-semibold">UPI ID</span>
              <input value={upi} onChange={(e) => { setUpi(e.target.value.replace(/\s/g, "")); setErr(null); }} placeholder="e.g. rahul@okaxis" autoCapitalize="none" autoCorrect="off" inputMode="email" maxLength={100} aria-invalid={!!upi.trim() && !ok}
                className={cx("h-12 w-full rounded-[12px] border bg-white px-3.5 text-[1rem] outline-none focus:border-[var(--d-green)]", upi.trim() && !ok ? "border-[#b42318]" : "border-[var(--d-line)]")} />
            </label>
            {upi.trim() && !ok ? <p className="-mt-2 text-[0.875rem] text-[#b42318]" role="alert">That doesn't look like a UPI ID. It should look like name@bank.</p> : null}
            {err ? <Notice tone="bad">{err}</Notice> : null}
            <div className="grid grid-cols-[auto_1fr] gap-2.5">
              <button type="button" className="d-btn-2 px-5" onClick={() => (current ? setEditing(false) : onClose())}>Cancel</button>
              <button type="button" className="d-btn" disabled={!ok || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save changes"}</button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

/**
 * "Preview WhatsApp message": the exact text, with Copy and Share on WhatsApp. Sharing opens WhatsApp for the
 * captain to send it themselves; OneShort sends nothing from here.
 */
export function MessageSheet({ open, onClose, title, path, queryKey, note }: { open: boolean; onClose: () => void; title: string; path: string; queryKey: unknown[]; note: string }) {
  const msg = useQuery({ queryKey, queryFn: () => api<S<"ShareOut">>(path), enabled: open, staleTime: 0 });
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="dash font-ui flex max-h-[70vh] flex-col gap-3 overflow-y-auto">
        <p className="d-sub">{note}</p>
        {msg.isPending ? <Skeleton className="h-40" /> : msg.isError ? <Notice tone="bad" action={<button type="button" className="font-semibold underline" onClick={() => void msg.refetch()}>Try again</button>}>We couldn't load the message.</Notice>
          : <ShareBox text={msg.data.text} url={msg.data.whatsapp_url} />}
      </div>
    </Sheet>
  );
}

/** Row at the foot of the payments screen: "Your UPI ID · View or edit". */
export function UpiRow({ has, onOpen }: { has: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={cx("d-card d-press flex min-h-[60px] w-full items-center gap-3 px-4 text-left", !has && "border-[#e9c98a] bg-[#fff8ea]")}>
      <WalletIcon size={24} className="shrink-0 text-[var(--d-action)]" />
      <span className="flex-1 text-[1rem] font-medium">{has ? "Your UPI ID" : "Add your UPI ID so players know where to pay"}</span>
      <span className="d-link shrink-0 !min-h-0">{has ? "View or edit" : "Add"}<ChevronRightIcon size={18} /></span>
    </button>
  );
}

export function RemindButton({ count, onClick, pausedUntil }: { count: number; onClick: () => void; pausedUntil?: string | null }) {
  const paused = !!pausedUntil; // the server only sends a time while the pause is still on
  return (
    <div className="flex flex-col gap-1.5">
      <button type="button" className="d-btn d-press" disabled={paused || !count} onClick={onClick}><BellIcon size={22} />Remind {plural(count, "player")}</button>
      {paused ? <p className="d-sub text-center">Reminders were just sent. You can remind again at {when(pausedUntil, { hour: "numeric", minute: "2-digit" })}.</p> : null}
    </div>
  );
}

/** Refetch everything a money change touches. Returns once the fee page itself is fresh. */
export function useFeeReload(ledger: string | undefined, settlementId: string | undefined) {
  const qc = useQueryClient();
  return async () => {
    for (const k of [["payments"], ["spend"], ["fees-to-collect"], ["dashboard"], ["home"]]) void qc.invalidateQueries({ queryKey: k });
    await Promise.all([qc.invalidateQueries({ queryKey: ["fee", ledger] }), qc.invalidateQueries({ queryKey: ["fee", settlementId] })]);
  };
}
