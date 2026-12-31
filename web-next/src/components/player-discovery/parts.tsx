/**
 * Building blocks shared by the two Find players tabs (Auto invite, Browse players): the header, the tab
 * selector, the "How it works" sheet, the selected-match card and its picker, the option sheet used for
 * distance / time / sort, and the loading and error cards. Nothing here fetches data.
 */
import { MicIcon } from "@/components/player-discovery/voice";
import { speechSupported } from "@/lib/speech";
import type { S } from "@cm/shared";
import { type ReactNode } from "react";
import { useNavigate } from "react-router";

import { CalendarIcon, CheckIcon, ChevronDownIcon, PinIcon, PlusIcon } from "@/components/dashboard/icons";
import { FALLBACK_PHOTO } from "@/components/dashboard/parts";
import { Block, Line } from "@/components/fx/handoff";
import { TabPill } from "@/components/fx/pill";
import { Roll } from "@/components/fx/roll";
import { Sheet } from "@/components/money-bits";
import { BoltIcon, HelpIcon, PlayerSearchIcon } from "@/components/player-discovery/art";
import { BackIcon } from "@/components/profile/icons";
import { Skeleton, cx } from "@/components/ui";
import { mediaUrl } from "@/lib/api";
import { useFx } from "@/lib/motion-trial";

export type Match = S<"MatchOut">;
export type Mode = "auto" | "browse";
export const RADII = [5, 10, 15, 20] as const;
export type Km = (typeof RADII)[number];
/** Matches a captain can still add players to. */
export const OPEN_STATUSES = ["published", "recruiting", "squad_confirmed"];

const fmt = (iso: string, tz: string | null | undefined, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...o, timeZone: tz || "Asia/Kolkata" }).format(new Date(iso));
const clock = (iso: string, tz?: string | null) => fmt(iso, tz, { hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?(am|pm)$/i, (x) => ` ${x.trim().toUpperCase()}`);
/** "Sun, 27 Dec · 7:15 AM" in the match's own timezone. */
export const matchShortWhen = (m: Pick<Match, "start_at" | "timezone">) => `${fmt(m.start_at, m.timezone, { weekday: "short", day: "numeric", month: "short" })} · ${clock(m.start_at, m.timezone)}`;
/** "Sunday, 27 December · 7:15 AM". */
export const matchLongWhen = (m: Pick<Match, "start_at" | "timezone">) => `${fmt(m.start_at, m.timezone, { weekday: "long", day: "numeric", month: "long" })} · ${clock(m.start_at, m.timezone)}`;
/** The match's calendar day in India time, YYYY-MM-DD. */
export const matchDay = (m: Pick<Match, "start_at">) => new Date(new Date(m.start_at).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
export const groundName = (m: Pick<Match, "venue">) => m.venue.name ?? m.venue.area ?? "Ground to be confirmed";
export const spotsLeft = (m: Pick<Match, "composition">) => Math.max(0, m.composition.vacancies ?? 0);

// ------------------------------------------------------------------ header and tabs
export function FindPlayersHeader({ title = "Find players", onBack, onHelp }: { title?: string; onBack?: () => void; onHelp?: () => void }) {
  const nav = useNavigate();
  const btn = "d-press grid size-11 shrink-0 place-items-center rounded-full text-[var(--d-ink)]";
  return (
    <header className="grid grid-cols-[44px_1fr_44px] items-center pt-1">
      <button type="button" aria-label="Back" onClick={onBack ?? (() => (window.history.state?.idx > 0 ? nav(-1) : nav("/")))} className={cx(btn, "border border-[var(--d-line)] bg-white")}><BackIcon size={22} /></button>
      <h1 className="d-serif text-center text-[1.75rem] font-semibold leading-tight">{title}</h1>
      {onHelp ? <button type="button" aria-label="How it works" aria-haspopup="dialog" onClick={onHelp} className={btn}><HelpIcon size={26} /></button> : <span />}
    </header>
  );
}

const MODES: Array<{ v: Mode; l: string; Icon: (p: { size?: number }) => ReactNode }> = [{ v: "auto", l: "Auto invite", Icon: BoltIcon }, { v: "browse", l: "Browse players", Icon: PlayerSearchIcon }];
/** Auto invite / Browse players. Left and right arrow keys move between them. */
export function DiscoveryModeTabs({ value, onChange }: { value: Mode; onChange: (m: Mode) => void }) {
  const pill = useFx("tabs");   // motion trial: one green background slides between the two tabs
  return (
    <div role="tablist" aria-label="Find players" className={cx("flex gap-1 rounded-full border border-[var(--d-line)] bg-[#f4efe8] p-1", pill && "fx-pill-host")}
      onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const next = value === "auto" ? "browse" : "auto"; onChange(next); document.getElementById(`find-tab-${next}`)?.focus(); } }}>
      {pill ? <TabPill active={value} /> : null}
      {MODES.map(({ v, l, Icon }) => (
        <button key={v} id={`find-tab-${v}`} type="button" role="tab" aria-selected={value === v} aria-controls={`find-panel-${v}`} tabIndex={value === v ? 0 : -1} onClick={() => onChange(v)}
          className={cx("flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full text-[1rem] font-semibold transition-colors duration-200 motion-reduce:transition-none max-[359px]:text-[0.9375rem]", value === v ? (pill ? "text-white" : "bg-[var(--d-green)] text-white") : "text-[var(--d-ink)]")}>
          <Icon size={20} /><span className="truncate">{l}</span>
        </button>
      ))}
    </div>
  );
}

export function HowItWorksSheet({ open, onClose, auto }: { open: boolean; onClose: () => void; auto: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} title="How it works">
      <dl className="font-ui space-y-4 pb-1">
        {auto ? (
          <div className="flex gap-3"><span className="mt-0.5 text-[var(--d-green)]"><BoltIcon size={22} /></span>
            <div><dt className="text-[1.0625rem] font-semibold">Auto invite</dt><dd className="mt-0.5 text-[0.9375rem] leading-snug text-[var(--d-ink-2)]">Tell us who you need. We'll look for suitable players and invite them after you review the request.</dd></div></div>
        ) : null}
        <div className="flex gap-3"><span className="mt-0.5 text-[var(--d-green)]"><PlayerSearchIcon size={22} /></span>
          <div><dt className="text-[1.0625rem] font-semibold">Browse players</dt><dd className="mt-0.5 text-[0.9375rem] leading-snug text-[var(--d-ink-2)]">See who's available and choose whom to invite.</dd></div></div>
        {speechSupported() ? (
          <div className="flex gap-3"><span className="mt-0.5 text-[var(--d-green)]"><MicIcon size={22} /></span>
            <div><dt className="text-[1.0625rem] font-semibold">Speak instead of typing</dt><dd className="mt-0.5 text-[0.9375rem] leading-snug text-[var(--d-ink-2)]">Tap the microphone and say it in English or Hindi. Your phone's browser turns your voice into words; OneShort does not record or keep any audio. Nothing is sent until you check it.</dd></div></div>
        ) : null}
      </dl>
      <button type="button" className="d-btn-2 mt-5 w-full" onClick={onClose}>Got it</button>
    </Sheet>
  );
}

// ------------------------------------------------------------------ small pieces
export function SectionHead({ children, action, id }: { children: ReactNode; action?: ReactNode; id?: string }) {
  return <div className="flex items-center justify-between gap-3"><h2 id={id} className="d-serif min-w-0 text-[1.5rem] font-semibold leading-tight">{children}</h2>{action}</div>;
}
export const linkBtn = "inline-flex min-h-11 shrink-0 items-center gap-1 text-[1rem] font-semibold text-[var(--d-action)]";

/** A row that opens a choice: icon, label, current value, chevron. */
export function PrefRow({ icon, label, value, onClick, first, hint }: { icon: ReactNode; label: string; value: string; onClick: () => void; first?: boolean; hint?: string }) {
  return (
    <button type="button" aria-haspopup="dialog" aria-label={`${label}: ${value}. Change`} onClick={onClick}
      className={cx("flex min-h-14 w-full items-center gap-3 px-4 text-left", !first && "border-t border-[var(--d-line)]")}>
      <span className="shrink-0 text-[var(--d-ink)]">{icon}</span>
      <span className="min-w-0 flex-1"><span className="block truncate text-[1.0625rem] font-medium">{label}</span>{hint ? <span className="block truncate text-[0.8125rem] text-[var(--d-ink-2)]">{hint}</span> : null}</span>
      <span className="shrink-0 text-[1.0625rem] font-medium">{value}</span>
      <ChevronDownIcon size={18} className="shrink-0" />
    </button>
  );
}

/** One-of-several choice in a bottom sheet (distance, time, sort order). */
export function OptionSheet<T extends string | number>({ open, onClose, title, note, value, options, onPick, recede }: { open: boolean; onClose: () => void; title: string; note?: string; value: T; options: Array<{ value: T; label: string; sub?: string }>; onPick: (v: T) => void; recede?: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} title={title} recede={recede}>
      {note ? <p className="font-ui -mt-2 mb-3 text-[0.9375rem] leading-snug text-[var(--d-ink-2)]">{note}</p> : null}
      <div role="radiogroup" aria-label={title} className="font-ui overflow-hidden rounded-[14px] border border-[var(--d-line)]">
        {options.map((o, i) => {
          const on = o.value === value;
          return (
            <button key={String(o.value)} type="button" role="radio" aria-checked={on} onClick={() => { onPick(o.value); onClose(); }}
              className={cx("flex min-h-[52px] w-full items-center gap-3 px-4 text-left", i > 0 && "border-t border-[var(--d-line)]", on && "bg-[#f1f7f3]")}>
              <span className="min-w-0 flex-1"><span className={cx("block text-[1.0625rem]", on ? "font-semibold text-[var(--d-green)]" : "font-medium")}>{o.label}</span>{o.sub ? <span className="block text-[0.8125rem] text-[var(--d-ink-2)]">{o.sub}</span> : null}</span>
              {on ? <CheckIcon size={20} className="shrink-0 text-[var(--d-green)]" /> : null}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

export function Notice({ tone, children, role }: { tone: "warn" | "bad" | "ok" | "info"; children: ReactNode; role?: "alert" | "status" }) {
  const cls = { warn: "bg-[#fff0c8] text-[#895511]", bad: "bg-[#fdecea] text-[#b42318]", ok: "bg-[#e4f3e7] text-[#165c32]", info: "bg-[var(--d-cream)] text-[var(--d-ink)]" }[tone];
  return <p role={role} className={cx("rounded-[12px] px-3.5 py-3 text-[0.9375rem] leading-snug", cls)}>{children}</p>;
}

// ------------------------------------------------------------------ the match
function MatchThumb({ m, size }: { m: Match; size: number }) {
  const own = mediaUrl(m.cover_image);
  return <img src={own ?? FALLBACK_PHOTO} alt="" width={size} height={size} loading="lazy" decoding="async" onError={(e) => { if (!e.currentTarget.src.endsWith(FALLBACK_PHOTO)) e.currentTarget.src = FALLBACK_PHOTO; }}
    className={cx("shrink-0 rounded-[12px] bg-[var(--d-track)] object-cover", own ? "object-center" : "object-[50%_62%]")} style={{ width: size, height: size }} />;
}

/** The chosen match: picture, name, when and where, and the real squad count out of the match's own size. */
export function SelectedMatchCard({ m, suggested }: { m: Match; suggested?: boolean }) {
  const c = m.composition;
  const joined = c.confirmed_total, cap = c.capacity, left = spotsLeft(m);
  const pct = cap > 0 ? Math.min(100, Math.round((joined / cap) * 100)) : 0;
  return (
    <section aria-label="Selected match" className="d-card p-3.5">
      <div className="flex gap-3.5">
        <MatchThumb m={m} size={84} />
        <div className="min-w-0 flex-1 self-center">
          <h3 className="d-serif truncate text-[1.25rem] font-semibold leading-tight">{m.title}</h3>
          <p className="mt-1.5 flex items-center gap-2 text-[0.9375rem]"><CalendarIcon size={18} className="shrink-0" /><span className="truncate">{matchShortWhen(m)}</span></p>
          <p className="mt-1 flex items-center gap-2 text-[0.9375rem]"><PinIcon size={18} className="shrink-0" /><span className="truncate">{groundName(m)}</span></p>
        </div>
      </div>
      <div className="mt-3.5 flex items-center gap-3">
        <div role="progressbar" aria-label="Squad filled" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={joined} aria-valuetext={`${joined} of ${cap} joined`} className="h-[9px] min-w-0 flex-1 overflow-hidden rounded-full bg-[#e8e3dc]">
          <div className="h-full rounded-full bg-[var(--d-green)] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
        </div>
        <span className="shrink-0 text-[0.9375rem] tabular-nums">{pct}%</span>
      </div>
      <div className="mt-1.5 flex items-baseline justify-between gap-3 text-[0.9375rem]">
        <span><Roll value={joined} /> of {cap} joined</span>
        <span className={cx("font-semibold", left ? "text-[var(--d-action)]" : "text-[#165c32]")}>{left ? `${left} ${left === 1 ? "spot" : "spots"} left` : "Squad full"}</span>
      </div>
      {suggested ? <p className="mt-2 text-[0.8125rem] text-[var(--d-ink-2)]">Your next match with open spots. Tap Change to pick another.</p> : null}
    </section>
  );
}

export function MatchSelectionSheet({ open, onClose, matches, selectedId, onPick, onCreate }: { open: boolean; onClose: () => void; matches: Match[]; selectedId?: string | null; onPick: (m: Match) => void; onCreate: () => void }) {
  const teams = new Set(matches.map((m) => m.team_name));
  return (
    <Sheet open={open} onClose={onClose} title="Choose a match">
      <div role="radiogroup" aria-label="Your matches" className="font-ui -mx-1 max-h-[56dvh] space-y-2 overflow-y-auto px-1">
        {matches.map((m) => {
          const on = m.id === selectedId, left = spotsLeft(m);
          return (
            <button key={m.id} type="button" role="radio" aria-checked={on} disabled={!left} onClick={() => { onPick(m); onClose(); }}
              className={cx("flex w-full items-center gap-3 rounded-[14px] border p-3 text-left disabled:opacity-60", on ? "border-[var(--d-green)] bg-[#f1f7f3]" : "border-[var(--d-line)] bg-white")}>
              <MatchThumb m={m} size={52} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[1.0625rem] font-semibold">{m.title}</span>
                <span className="block truncate text-[0.875rem] text-[var(--d-ink-2)]">{matchShortWhen(m)}</span>
                <span className="block truncate text-[0.875rem] text-[var(--d-ink-2)]">{groundName(m)}{teams.size > 1 && m.team_name ? ` · ${m.team_name}` : ""}</span>
              </span>
              <span className={cx("shrink-0 text-[0.875rem] font-semibold", left ? "text-[var(--d-action)]" : "text-[var(--d-ink-2)]")}>{left ? `${left} ${left === 1 ? "spot" : "spots"} left` : "Full"}</span>
            </button>
          );
        })}
      </div>
      <button type="button" className="d-btn-2 font-ui mt-4 w-full" onClick={onCreate}><PlusIcon size={18} />Create match</button>
    </Sheet>
  );
}

/** The four states of "Your match" that are not a chosen match. */
export function MatchSlotState({ state, onRetry, onCreate, onChoose, others }: { state: "loading" | "error" | "none" | "full" | "closed"; onRetry: () => void; onCreate: () => void; onChoose: () => void; others: boolean }) {
  if (state === "loading") return <div aria-busy aria-label="Loading your matches"><Skeleton className="h-[150px] !rounded-2xl" /></div>;
  const box = "d-card flex flex-col items-start gap-1 p-4";
  if (state === "error") return <div role="alert" className={box}><p className="text-[1.0625rem] font-semibold">We couldn't load your matches.</p><p className="d-sub">Check your connection and try again.</p><button type="button" className="d-btn-2 mt-2 px-4" onClick={onRetry}>Try again</button></div>;
  if (state === "none") return <div className={box}><p className="text-[1.0625rem] font-semibold">No upcoming match</p><p className="d-sub">Create a match to start inviting players.</p><button type="button" className="d-btn-2 mt-2 px-4" onClick={onCreate}><PlusIcon size={18} />Create match</button></div>;
  return (
    <div className={box}>
      <p className="text-[1.0625rem] font-semibold">{state === "full" ? "This squad is full." : "This match isn't taking players."}</p>
      <p className="d-sub">{state === "full" ? "Nobody else is needed for this match." : "It has finished, been called off or isn't published yet."}</p>
      {others ? <button type="button" className="d-btn-2 mt-2 px-4" onClick={onChoose}>Choose another match</button> : <button type="button" className="d-btn-2 mt-2 px-4" onClick={onCreate}><PlusIcon size={18} />Create match</button>}
    </div>
  );
}

// ------------------------------------------------------------------ loading and errors
export function DiscoverySkeleton({ rows = 4 }: { rows?: number }) {
  return <div aria-busy aria-label="Loading players" className="space-y-2">{Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-[78px] !rounded-2xl" />)}</div>;
}

/** The classes a player row and its loading placeholder share, so the placeholder is the row's own shape. */
const PLAYER_ROW = { list: "d-card overflow-hidden", item: "px-3.5 py-3", divider: "border-t border-[var(--d-line)]", line: "flex items-center gap-3", name: "text-[1.0625rem] font-semibold", role: "block text-[0.9375rem]", small: "text-[0.8125rem]" };

/** Motion trial: the list of players while it loads, drawn with the real row's layout (photo, name, role, distance, action). */
export function PlayerRowsSkeleton({ rows = 4, action }: { rows?: number; action: boolean }) {
  return (
    <div className={PLAYER_ROW.list}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={cx(PLAYER_ROW.item, i > 0 && PLAYER_ROW.divider)}>
          <div className={PLAYER_ROW.line}>
            <Block className="size-12 shrink-0 !rounded-full" />
            <div className="min-w-0 flex-1">
              <Line className={PLAYER_ROW.name} w={`${[52, 44, 60, 48][i % 4]}%`} />
              <Line className={PLAYER_ROW.role} w={`${[64, 70, 56, 62][i % 4]}%`} />
              <Line className={cx(PLAYER_ROW.small, "mt-0.5")} w="38%" />
              <Line className={cx(PLAYER_ROW.small, "mt-0.5")} w="54%" />
            </div>
            {action ? <Block className="h-10 w-[70px] shrink-0 !rounded-[11px]" /> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function DiscoveryErrorState({ title, body, onRetry, children }: { title: string; body: string; onRetry?: () => void; children?: ReactNode }) {
  return (
    <div role="alert" className="d-card flex flex-col items-center gap-1 px-5 py-7 text-center">
      <p className="d-serif text-[1.375rem] font-semibold leading-tight">{title}</p>
      <p className="d-sub max-w-[30ch]">{body}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {onRetry ? <button type="button" className="d-btn !w-auto px-5" onClick={onRetry}>Try again</button> : null}
        {children}
      </div>
    </div>
  );
}
