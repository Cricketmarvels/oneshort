/**
 * Shared pieces of the two home dashboards (Captain hub and Player): the header with the signed-in person's own
 * photograph, the role switch, the greeting, the photo card for the next match, the squad bar and the small cards.
 * Nothing here fetches match or money data; each piece draws what it is given.
 */
import { motion } from "motion/react";
import { type ReactNode, useState } from "react";
import { Link, useNavigate } from "react-router";

import { Wordmark } from "@/components/brand";
import { Block, Line } from "@/components/fx/handoff";
import { Roll } from "@/components/fx/roll";
import { LocationSheet, useSearchFrom } from "@/components/misc-bits";
import { Skeleton, cx } from "@/components/ui";
import { mediaUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { badgeText, useUnread } from "@/lib/unread";
import type { HomeView } from "@/lib/view";

import { ArrowIcon, BatBallIcon, BellIcon, ChevronDownIcon, PinIcon, ShieldIcon } from "./icons";

/** A licensed cricket photograph used when a match has no picture of its own. Never captioned as the venue. */
export const FALLBACK_PHOTO = "/images/batting-action.jpg";

const zone = (iso: string, tz: string | null | undefined, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-IN", { ...o, timeZone: tz || "Asia/Kolkata" }).format(new Date(iso));
/** "Sun, 27 Dec · 7:15 AM" in the match's own time zone. */
export const dayTime = (iso: string, tz?: string | null) =>
  `${zone(iso, tz, { weekday: "short", day: "numeric", month: "short" })} · ${clockTime(iso, tz)}`;
export const clockTime = (iso: string, tz?: string | null) =>
  zone(iso, tz, { hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?(am|pm)/i, (m) => ` ${m.trim().toUpperCase()}`);
export const firstName = (full: string) => full.trim().split(/\s+/)[0] || full;

/**
 * The signed-in person's photograph, round. Initials only when there is no photograph or it fails to load.
 * The link is signed and changes when the photo changes, so a new photo is never served from an old cache entry.
 */
export function UserAvatar({ src, name, size = 44 }: { src?: string | null; name: string; size?: number }) {
  const url = mediaUrl(src);
  const [broken, setBroken] = useState<string | null>(null);
  const initial = name.trim()[0]?.toUpperCase() ?? "?";
  if (url && broken !== url) {
    return <img src={url} alt="" width={size} height={size} decoding="async" onError={() => setBroken(url)} data-testid="user-photo"
      className="shrink-0 rounded-full bg-[var(--d-track)] object-cover object-center ring-1 ring-[var(--d-line)]" style={{ width: size, height: size }} />;
  }
  return <span aria-hidden data-testid="user-initial" className="d-serif grid shrink-0 place-items-center rounded-full bg-[var(--d-green)] font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.5 }}>{initial}</span>;
}

/** Brand and place on the left; notifications and the person's own photograph on the right. */
export function DashHeader() {
  const user = useAuth((s) => s.user)!;
  const nav = useNavigate();
  const unread = useUnread();
  const from = useSearchFrom();
  const [placeOpen, setPlaceOpen] = useState(false);
  return (
    <header className="flex items-start justify-between gap-3 pt-2">
      <div className="min-w-0">
        <Wordmark size={24} className="d-serif !gap-2 !text-[var(--d-ink)]" />
        {/* where home, Find a game and Find a player search from */}
        <button type="button" onClick={() => setPlaceOpen(true)} aria-haspopup="dialog" className="-ml-0.5 flex min-h-9 max-w-full items-center gap-1.5 text-[0.9375rem] text-[var(--d-ink)]">
          <PinIcon size={18} className="shrink-0" /><span className="truncate">{from.label}</span><ChevronDownIcon size={16} className="shrink-0" />
        </button>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <button type="button" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} onClick={() => nav("/notifications")}
          className="d-press relative grid size-11 place-items-center rounded-full border border-[var(--d-line)] bg-white text-[var(--d-ink)]">
          <BellIcon size={22} />
          {unread > 0 ? <span data-testid="bell-count" className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--d-action)] px-1.5 text-[11px] font-bold leading-none text-white ring-2 ring-bg">{badgeText(unread)}</span> : null}
        </button>
        <button type="button" aria-label="Your profile" onClick={() => nav("/me")} className="d-press rounded-full"><UserAvatar src={user.profile_image} name={user.full_name} /></button>
      </div>
      <LocationSheet open={placeOpen} onClose={() => setPlaceOpen(false)} radius={false} />
    </header>
  );
}

/** The two sides of one account. A full-width rounded switch; the active side is forest green. */
export function RoleSwitch({ value, onChange }: { value: HomeView; onChange: (v: HomeView) => void }) {
  const options: Array<{ value: HomeView; label: string; icon: ReactNode }> = [
    { value: "captain", label: "Captain hub", icon: <ShieldIcon size={20} /> },
    { value: "player", label: "Player", icon: <BatBallIcon size={20} /> },
  ];
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    onChange(value === "captain" ? "player" : "captain");
  };
  return (
    <div role="tablist" aria-label="Home view" onKeyDown={move} className="mt-3 flex rounded-full border border-[var(--d-line)] bg-[var(--d-track)] p-[3px]">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => onChange(o.value)}
            className={cx("relative h-[38px] min-w-0 flex-1 rounded-full text-[0.9688rem] font-semibold transition-colors duration-200", on ? "text-white" : "text-[var(--d-ink)]")}>
            {on ? <motion.span layoutId="role-switch" className="absolute inset-0 rounded-full bg-[var(--d-green)]" transition={{ type: "spring", stiffness: 520, damping: 40 }} /> : null}
            <span className="relative inline-flex items-center justify-center gap-2">{o.icon}<span className="truncate">{o.label}</span></span>
          </button>
        );
      })}
    </div>
  );
}

export function Greeting({ name }: { name: string }) {
  return <h1 className="d-h1 mt-5">Hi, {firstName(name)}</h1>;
}

/** The match photograph across the top of a card, with a small ivory label. Decoration: it has no text alternative. */
export function PhotoTop({ src, label }: { src?: string | null; label: string }) {
  const own = mediaUrl(src);
  const [failed, setFailed] = useState(false);
  return (
    <div className="relative aspect-[3/1] w-full overflow-hidden bg-[var(--d-track)]">
      <img src={own && !failed ? own : FALLBACK_PHOTO} alt="" decoding="async" fetchPriority="high" onError={() => setFailed(true)} className={cx("size-full object-cover", own && !failed ? "object-center" : "object-[50%_62%]")} />
      <span className="d-serif absolute left-3 top-3 rounded-full bg-[#fbf7f0] px-3 py-[3px] text-[0.8125rem] font-semibold uppercase leading-5 tracking-[0.14em] text-[var(--d-ink)]">{label}</span>
    </div>
  );
}

/** The squad bar: real confirmed places out of the match's own size. Never assumes eleven. */
export function SquadProgress({ confirmed, capacity, closed = false }: { confirmed: number; capacity: number; closed?: boolean }) {
  const cap = Number.isFinite(capacity) && capacity > 0 ? Math.round(capacity) : 0;
  const got = Math.max(0, Math.min(cap || confirmed, Math.round(confirmed) || 0));
  const left = Math.max(0, cap - got);
  if (!cap) return <p className="d-sub mt-3">{got} confirmed</p>;
  const note = left === 0 ? "Squad complete" : closed ? "Recruitment closed" : `${left} needed`;
  return (
    <div className="mt-3">
      <div role="progressbar" aria-label="Squad" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={got} aria-valuetext={`${got} of ${cap} confirmed, ${note.toLowerCase()}`} className="h-[9px] overflow-hidden rounded-full bg-[var(--d-track)]">
        <div className="h-full rounded-full bg-[var(--d-green)] transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${(100 * got) / cap}%` }} />
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-3 text-[0.9375rem]">
        <span className="text-[var(--d-ink-2)]"><Roll value={got} /> of {cap} confirmed</span>
        <span className={cx("font-medium", left === 0 ? "text-[var(--d-green)]" : "text-[var(--d-action)]")}>{note}</span>
      </div>
    </div>
  );
}

/** The one main action of a card: solid bronze, full width. A link when it only navigates. */
export function MainAction({ to, onClick, children, icon, disabled, label }: { to?: string; onClick?: () => void; children: ReactNode; icon?: ReactNode; disabled?: boolean; label?: string }) {
  const inner = <>{icon}<span className="truncate">{children}</span><ArrowIcon size={20} /></>;
  return to ? <Link to={to} aria-label={label} className="d-btn d-press">{inner}</Link>
    : <button type="button" onClick={onClick} disabled={disabled} aria-label={label} className="d-btn d-press">{inner}</button>;
}

/** A secondary action: white with a thin bronze outline. */
export function SideAction({ to, onClick, children, icon, disabled }: { to?: string; onClick?: () => void; children: ReactNode; icon?: ReactNode; disabled?: boolean }) {
  const inner = <>{icon}<span className="truncate">{children}</span></>;
  return to ? <Link to={to} className="d-btn-2 d-press">{inner}</Link>
    : <button type="button" onClick={onClick} disabled={disabled} className="d-btn-2 d-press disabled:opacity-55">{inner}</button>;
}

/** Bronze text action at the right of a row ("Collect →"). */
export function TextAction({ to, children, plus = false, label }: { to: string; children: ReactNode; plus?: boolean; label?: string }) {
  return <Link to={to} aria-label={label} className="d-link d-press shrink-0 whitespace-nowrap">{children}{plus ? <span aria-hidden className="text-[1.25rem] leading-none">+</span> : <ArrowIcon size={20} />}</Link>;
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="mb-2 mt-6 flex items-baseline justify-between gap-3"><h2 className="d-h2">{children}</h2>{action}</div>;
}

/** A small engraved cricket ball in flight, for the empty "Games near you" card. Decoration only. */
export function BallArt({ className }: { className?: string }) {
  return (
    <svg viewBox="10 8 122 104" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true" focusable="false" className={cx("pointer-events-none text-[#b07a4a]", className)}>
      <path d="M92 38 L124 20" strokeWidth="1.2" />
      <path d="M100 52 L129 39" strokeWidth="1.2" opacity="0.75" />
      <path d="M82 27 L106 11" strokeWidth="1.2" opacity="0.55" />
      <circle cx="50" cy="68" r="33" strokeWidth="1.4" />
      <path d="M27 44 C44 56 58 76 62 99" strokeWidth="1.1" />
      <path d="M37 37 C55 50 69 70 73 92" strokeWidth="1.1" />
      <g strokeWidth="0.9" opacity="0.85">
        <path d="M30 51 l-5 3 M36 57 l-5 4 M42 64 l-6 4 M47 72 l-6 3 M51 80 l-6 3 M55 89 l-6 2" />
        <path d="M45 39 l5 -3 M52 46 l5 -4 M58 54 l6 -4 M63 62 l6 -3 M67 71 l6 -3 M70 80 l6 -2" />
      </g>
      <path d="M22 80 C28 92 38 99 50 101" strokeWidth="0.8" opacity="0.5" />
      <path d="M19 70 C20 76 22 81 25 86" strokeWidth="0.8" opacity="0.35" />
    </svg>
  );
}

/** The shape of the photo card while its match is still loading: nothing is guessed. */
export function HeroSkeleton() {
  return (
    <div className="d-card mt-4 overflow-hidden" aria-busy="true" aria-label="Loading your next match">
      <Skeleton className="aspect-[3/1] w-full !rounded-none" />
      <div className="p-4"><Skeleton className="h-7 w-3/5" /><Skeleton className="mt-3 h-5 w-2/5" /><Skeleton className="mt-4 h-[9px] w-full" /><Skeleton className="mt-4 h-[50px] w-full !rounded-xl" /></div>
    </div>
  );
}

/** Motion trial: the next-match card while it loads, laid out as the card itself (photo, date, ground, squad bar,
 *  main button, two side buttons), so the real card can take its place without anything moving. */
export function NextMatchSkeleton() {
  return (
    <div className="d-card mt-4 overflow-hidden">
      <Block className="aspect-[3/1] w-full !rounded-none" />
      <div className="p-4">
        <Line className="d-fact" w="58%" />
        <div className="mt-1.5 flex min-h-9 items-center"><Line className="min-w-0 flex-1 text-[1.0625rem]" w="46%" /></div>
        <div className="mt-3"><Block className="h-[9px] w-full !rounded-full" /><Line className="mt-2 text-[0.9375rem]" w="40%" /></div>
        <div className="mt-4"><Block className="h-[50px] w-full !rounded-xl" /></div>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5"><Block className="h-[46px] !rounded-[11px]" /><Block className="h-[46px] !rounded-[11px]" /></div>
      </div>
    </div>
  );
}

/** A card could not load: say so and offer the retry, instead of showing a made-up zero. */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" className="d-card mt-4 flex items-center justify-between gap-3 px-4 py-3">
      <span className="d-sub">Couldn't load {what}.</span>
      <button type="button" onClick={onRetry} className="d-link d-press">Try again</button>
    </div>
  );
}
