/** The shared pieces of a profile: the bar at the top, the identity block, the date tile, the squad segments, rows. */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { Skeleton, Spinner, cx } from "@/components/ui";
import { claimMorph } from "@/lib/photo-morph";
import { dateTile, type ProfileView } from "@/lib/profile";

import { BackIcon, ChevronIcon, PinIcon, ShareIcon, SwapIcon } from "./icons";

/** Back, the wordmark, share. Nothing else competes with the photograph underneath. */
export function ProfileNav({ onShare, trailing }: { onShare?: () => void; trailing?: ReactNode }) {
  const nav = useNavigate();
  return (
    <header className="flex h-12 items-center justify-between">
      <button type="button" aria-label="Back" onClick={() => (window.history.length > 1 ? nav(-1) : nav("/"))} className="p-press -ml-2 grid size-11 place-items-center rounded-full text-ink hover:bg-surface-2"><BackIcon size={24} /></button>
      <Link to="/" aria-label="OneShort home" className="font-serif text-[1.625rem] font-semibold leading-none tracking-[-0.01em] text-ink">OneShort<span className="text-accent">.</span></Link>
      {trailing ?? (onShare
        ? <button type="button" aria-label="Share this profile" onClick={onShare} className="p-press -mr-2 grid size-11 place-items-center rounded-full text-ink hover:bg-surface-2"><ShareIcon size={23} /></button>
        : <span className="size-11" />)}
    </header>
  );
}

/** A small dot and a few words: recruiting, available Sunday. Grey when there is nothing to act on. */
export function StatusDot({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <span className="inline-flex min-h-6 items-center gap-2 text-[0.9375rem] font-medium text-ink">
      <span aria-hidden className={cx("size-2.5 rounded-full", on ? "bg-ok shadow-[0_0_0_3px_var(--ok-soft)]" : "bg-line-strong")} />
      {children}
    </span>
  );
}

/** CAPTAIN ────────, the name, the place. With both sides on one account, a quiet switch sits at the end of the rule. */
export function Identity({ view, name, place, other, onSwitch }: { view: ProfileView; name: string; place: string | null; other: ProfileView | null; onSwitch?: () => void }) {
  return (
    <div>
      <div className="flex items-center gap-3">
        <span className="p-label text-accent">{view === "captain" ? "Captain" : "Player"}</span>
        <span aria-hidden className="h-px flex-1 bg-accent/45" />
        {other && onSwitch ? (
          <button type="button" onClick={onSwitch} className="p-press -my-2 inline-flex min-h-11 items-center gap-1.5 rounded-full px-1 text-[0.8125rem] font-medium text-ink-2 hover:text-ink">
            <SwapIcon size={16} />{other === "captain" ? "Captain profile" : "Player profile"}
          </button>
        ) : null}
      </div>
      <h1 className="p-name mt-1.5 text-ink">{name}</h1>
      {place ? <p className="mt-1.5 flex items-center gap-1.5 text-base text-ink-2"><PinIcon size={19} className="shrink-0 text-ink" /><span className="min-w-0 truncate">{place}</span></p> : null}
    </div>
  );
}

/** SUN / 27 on bronze. */
export function DateTile({ iso, tz, size = "md" }: { iso: string; tz?: string | null; size?: "md" | "sm" }) {
  const d = dateTile(iso, tz);
  return (
    <span className={cx("grid shrink-0 place-items-center rounded-xl bg-accent text-on-accent", size === "md" ? "h-[76px] w-[68px]" : "h-14 w-[52px]")} aria-hidden>
      <span className="text-center leading-none">
        <span className={cx("block font-semibold tracking-[0.14em]", size === "md" ? "text-[0.8125rem]" : "text-[0.6875rem]")}>{d.weekday}</span>
        <span className={cx("mt-1 block font-serif font-semibold", size === "md" ? "text-[2.125rem]" : "text-[1.5rem]")}>{d.day}</span>
      </span>
    </span>
  );
}

/** One segment per place in the squad; filled ones are confirmed. Beyond 18 places it becomes one bar. */
export function SquadSegments({ capacity, confirmed }: { capacity: number; confirmed: number }) {
  const cap = Math.max(0, capacity), done = Math.min(Math.max(0, confirmed), cap);
  const label = `${done} of ${cap} places confirmed`;
  if (cap > 18) {
    return <div role="img" aria-label={label} className="h-3 w-full overflow-hidden rounded-full bg-accent-soft"><div className="h-full rounded-full bg-accent" style={{ width: `${cap ? (done / cap) * 100 : 0}%` }} /></div>;
  }
  return (
    <div role="img" aria-label={label} className="flex h-[26px] items-stretch gap-[5px]">
      {Array.from({ length: cap }, (_, i) => (
        <span key={i} className={cx("min-w-[5px] max-w-[18px] flex-1 rounded-[5px]", i < done ? "bg-accent" : "shadow-[inset_0_0_0_1.5px_var(--accent)]")} />
      ))}
    </div>
  );
}

/** A full-width row between hairlines: leading mark, two lines, chevron. */
export function Row({ leading, title, sub, onClick, to, trailing, label }: { leading?: ReactNode; title: ReactNode; sub?: ReactNode; onClick?: () => void; to?: string; trailing?: ReactNode; label?: string }) {
  const inner = (
    <>
      {leading}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-serif text-[1.375rem] font-semibold leading-tight text-ink">{title}</span>
        {sub ? <span className="mt-0.5 block truncate text-[0.9375rem] text-ink-2">{sub}</span> : null}
      </span>
      {trailing === undefined ? (onClick || to ? <ChevronIcon size={20} className="shrink-0 text-ink" /> : null) : trailing}
    </>
  );
  const cls = "p-press flex min-h-[68px] w-full items-center gap-4 py-2.5 text-left";
  if (to) return <Link to={to} aria-label={label} className={cls}>{inner}</Link>;
  if (onClick) return <button type="button" aria-label={label} onClick={onClick} className={cls}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
}

export const Rule = ({ className }: { className?: string }) => <hr className={cx("h-px border-0 bg-accent/30", className)} />;

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="mb-3 flex items-end justify-between gap-3"><h2 className="p-h2 text-ink">{children}</h2>{action}</div>;
}

export function TextLink({ children, onClick, to }: { children: ReactNode; onClick?: () => void; to?: string }) {
  const cls = "p-press -my-2 inline-flex min-h-11 items-center text-[0.875rem] font-semibold text-accent-deep underline decoration-accent/40 underline-offset-4";
  return to ? <Link to={to} className={cls}>{children}</Link> : <button type="button" onClick={onClick} className={cls}>{children}</button>;
}

/** A label over a value, for the identity and overview grids. */
export function Fact({ label, value }: { label: string; value: ReactNode }) {
  return <div className="min-w-0"><div className="text-[0.75rem] font-medium uppercase tracking-[0.1em] text-ink-2">{label}</div><div className="mt-1 truncate text-[0.9375rem] font-medium text-ink">{value}</div></div>;
}

/** The one main action, in thumb reach above the tab bar. */
export function ActionBar({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-20 -mx-4 mt-6 bg-gradient-to-t from-bg from-80% to-transparent px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-5">
      {children}
      {note ? <p className="mt-2 text-center text-[0.8125rem] text-ink-2">{note}</p> : null}
    </div>
  );
}

export function PrimaryButton({ children, onClick, loading, disabled, icon, tone = "accent" }: { children: ReactNode; onClick?: () => void; loading?: boolean; disabled?: boolean; icon?: ReactNode; tone?: "accent" | "done" }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cx("p-press flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl text-base font-semibold shadow-[0_10px_24px_-14px_rgb(99_64_31/0.7)] disabled:pointer-events-none",
        tone === "accent" ? "bg-accent text-on-accent hover:bg-accent-deep disabled:opacity-60" : "bg-ok-soft text-ok shadow-none")}>
      {loading ? <Spinner /> : icon}{children}
    </button>
  );
}

export function QuietButton({ children, onClick, icon }: { children: ReactNode; onClick?: () => void; icon?: ReactNode }) {
  return <button type="button" onClick={onClick} className="p-press flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[0.9375rem] font-semibold text-accent-deep shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-surface-2">{icon}{children}</button>;
}

/** The shape of the page while it loads, so nothing jumps when it arrives. */
/** The portrait's place while the profile loads. Motion trial, shared photo: a travelling photograph rests here
 *  (inside the 4px ring, where the real one will sit) until the real portrait takes over. */
function PortraitSlot({ morphId }: { morphId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => (morphId ? claimMorph(morphId, "in", ref.current, { final: false, inset: 4 }) : undefined), [morphId]);
  return <div ref={ref} aria-hidden className="skeleton size-[100px] !rounded-full ring-4 ring-bg" />;
}

export function ProfileSkeleton({ morphId }: { morphId?: string }) {
  return (
    <div aria-busy aria-label="Loading profile">
      <Skeleton className="-mx-4 h-[188px] !rounded-none" />
      <div className="-mt-[54px] flex items-end justify-between"><PortraitSlot morphId={morphId} /><Skeleton className="mb-2 h-5 w-28" /></div>
      <Skeleton className="mt-6 h-3 w-24" />
      <Skeleton className="mt-3 h-9 w-3/4" />
      <Skeleton className="mt-3 h-5 w-32" />
      <Skeleton className="mt-7 h-[72px]" />
      <Skeleton className="mt-6 h-7 w-36" />
      <Skeleton className="mt-3 h-36 !rounded-2xl" />
      <Skeleton className="mt-6 h-14 !rounded-2xl" />
    </div>
  );
}
