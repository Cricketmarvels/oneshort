/**
 * Building blocks of Match details: header, photo banner, Overview / Squad tabs, the information card, the fee row,
 * squad summary, role breakdown and player rows; plus the small rules that turn stored match data into what a
 * player reads (short address, title in two lines, fee line, calendar file). Nothing here counts places or money:
 * those come from the server.
 */
import type { S } from "@cm/shared";
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { CalendarIcon, ClockIcon, PinIcon, UsersIcon, WalletIcon } from "@/components/dashboard/icons";
import { FALLBACK_PHOTO } from "@/components/dashboard/parts";
import { BackIcon, ChevronRightIcon } from "@/components/fees/art";
import { TabPill } from "@/components/fx/pill";
import { Roll } from "@/components/fx/roll";
import { PlayerAvatar } from "@/components/leaderboard/parts";
import { CATEGORIES, formatLabel, type Match } from "@/components/match-bits";
import { cx } from "@/components/ui";
import { ApiError, errorText, mediaUrl } from "@/lib/api";
import { useFx } from "@/lib/motion-trial";
import { formatPaise } from "@cm/shared";

import { AllRounderIcon, ArrowUpRightIcon, BallIcon, BatIcon, GlovesIcon, ShareOutIcon } from "./art";

export type Entry = S<"RosterOut">["active"][number];
export type FeeRecord = S<"CaptainDashboardOut">["records"][number];
export type FeeSummary = NonNullable<S<"CaptainDashboardOut">["summary"]>;
export type Tab = "overview" | "squad";

// ------------------------------------------------------------------ words
const ERRORS: Record<string, string> = {
  SQUAD_FULL: "Someone just took the last spot.",
  ALREADY_IN_SQUAD: "Your spot is already confirmed.",
  DUPLICATE_INVITATION: "You have already asked to join this match.",
  MATCH_CLOSED: "This match is no longer available.",
  MATCH_NOT_RECRUITING: "This match isn't accepting new players.",
  MATCH_STARTED: "This match has already started.",
  ROSTER_LOCKED: "The squad can no longer be changed for this match.",
  INVITATION_EXPIRED: "This invitation has expired. Ask the captain to invite you again.",
  INVITE_EXPIRED: "This invitation has expired. Ask the captain to invite you again.",
  CAPTAIN_CANNOT_LEAVE: "The captain can't leave the squad. Call off the match instead.",
  PLAYER_DOUBLE_BOOKED: "You are already playing another match at this time.",
  CONCURRENT_UPDATE: "This match just changed. Here is the latest.",
};
/** A plain sentence for a failed action; never the server's own error text for a crash. */
export function friendly(e: unknown, fallback = "We couldn't update your availability. Please try again."): string {
  if (e instanceof ApiError) {
    if (ERRORS[e.code]) return ERRORS[e.code]!;
    if (e.status >= 500 || e.status === 0) return fallback;
    return errorText(e);
  }
  return fallback;
}

const cap = (w: string) => (w ? w[0]!.toUpperCase() + w.slice(1) : w);
/**
 * "Cricket sunday season 5 - 4th match" reads better as "Cricket Sunday" over "Season 5 · Match 4". Only done when
 * the name clearly ends in a season and a match number; anything else is shown exactly as the captain typed it.
 */
export function splitTitle(title: string): { main: string; sub: string | null } {
  const t = title.trim().replace(/\s+/g, " ");
  const m = /^(.{2,}?)[\s\-–—·,:|]+season\s+(\d{1,3})[\s\-–—·,:|]+(?:(\d{1,3})(?:st|nd|rd|th)?\s+match|match\s+#?(\d{1,3}))$/i.exec(t);
  if (!m) return { main: t, sub: null };
  return { main: m[1]!.split(" ").map(cap).join(" "), sub: `Season ${m[2]} · Match ${m[3] ?? m[4]}` };
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const uniq = (parts: Array<string | null | undefined>) => {
  const out: string[] = [];
  for (const p of parts) { const v = (p ?? "").trim(); if (v && !out.some((o) => same(o, v))) out.push(v); }
  return out;
};
/** "Sector 115, Noida": locality and city once each, without the ground's own name. */
export function shortPlace(v: Match["venue"]): string {
  return uniq([v.area, v.city]).filter((p) => !v.name || !same(p, v.name)).join(", ");
}
/** The whole stored address with repeats removed, for "Full address". Empty when it adds nothing to the short one. */
export function fullAddress(v: Match["venue"]): string {
  const parts = uniq([...(v.address ?? "").split(","), v.area, v.city]).filter((p) => !v.name || !same(p, v.name));
  const full = parts.join(", ");
  return same(full, shortPlace(v)) ? "" : full;
}
/** Turn-by-turn link: the stored map point when there is one, else the address. Nothing when the venue is hidden. */
export function directionsUrl(v: Match["venue"]): string | null {
  if (v.restricted) return null;
  if (v.lat != null && v.lng != null) return `https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lng}`;
  const q = uniq([v.name, ...(v.address ?? "").split(","), v.area, v.city]).join(", ");
  return q && (v.name || v.address) ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}` : null;
}

const fmt = (iso: string, tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: tz, ...o }).format(new Date(iso));
const clock = (iso: string, tz: string) => fmt(iso, tz, { hour: "numeric", minute: "2-digit" }).replace(/\s?(am|pm)/i, (_m, p: string) => ` ${p.toUpperCase()}`);
/** "Sun, 27 Dec" (with the year when it is not this year) and "7:15 AM – 10:45 AM", in the match's own timezone. */
export function matchWhen(m: Pick<Match, "start_at" | "end_at" | "timezone">) {
  const tz = m.timezone || "Asia/Kolkata";
  const thisYear = fmt(new Date().toISOString(), tz, { year: "numeric" }) === fmt(m.start_at, tz, { year: "numeric" });
  const day = fmt(m.start_at, tz, { weekday: "short", day: "numeric", month: "short", ...(thisYear ? {} : { year: "numeric" }) });
  const nextDay = fmt(m.start_at, tz, { day: "numeric", month: "numeric" }) !== fmt(m.end_at, tz, { day: "numeric", month: "numeric" });
  return { day, long: fmt(m.start_at, tz, { weekday: "long", day: "numeric", month: "long" }), start: clock(m.start_at, tz), time: `${clock(m.start_at, tz)} – ${clock(m.end_at, tz)}${nextDay ? " (next day)" : ""}` };
}
/** "Starts in 2 hours", "Tomorrow at 7:15 AM": only close to the match, and never a ticking clock. */
export function countdown(m: Pick<Match, "start_at" | "end_at" | "timezone" | "match_status">, now: number): string | null {
  if (["completed", "cancelled", "draft"].includes(m.match_status)) return null;
  const tz = m.timezone || "Asia/Kolkata";
  const mins = Math.round((new Date(m.start_at).getTime() - now) / 60_000);
  if (mins <= 0) return now < new Date(m.end_at).getTime() ? "Under way now" : null;
  if (mins < 60) return `Starts in ${Math.max(5, Math.round(mins / 5) * 5)} minutes`;
  if (mins < 6 * 60) return `Starts in ${Math.round(mins / 60)} hour${Math.round(mins / 60) === 1 ? "" : "s"}`;
  const dayOf = (t: number) => fmt(new Date(t).toISOString(), tz, { year: "numeric", month: "numeric", day: "numeric" });
  if (dayOf(now) === dayOf(new Date(m.start_at).getTime())) return `Today at ${clock(m.start_at, tz)}`;
  if (dayOf(now + 86_400_000) === dayOf(new Date(m.start_at).getTime())) return `Tomorrow at ${clock(m.start_at, tz)}`;
  return null;
}

/** A calendar file (.ics) for this match: title, start, end, ground and the match link. Times are absolute (UTC). */
export function calendarFile(m: Match, url: string): string {
  const z = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const where = m.venue.restricted ? shortPlace(m.venue) : uniq([m.venue.name, shortPlace(m.venue)]).join(", ");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//OneShort//Match//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:match-${m.id}@oneshort`, `SEQUENCE:${m.reschedule_count ?? 0}`, `DTSTAMP:${z(new Date().toISOString())}`, `DTSTART:${z(m.start_at)}`, `DTEND:${z(m.end_at)}`,
    `SUMMARY:${esc(m.title)}`, where ? `LOCATION:${esc(where)}` : "", `DESCRIPTION:${esc(`Hosted by ${m.team_name}. ${url}`)}`, `URL:${url}`,
    m.match_status === "cancelled" ? "STATUS:CANCELLED" : "STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
}

export const ROLE_ORDER = ["batsman", "bowler", "wicketkeeper", "all_rounder"] as const;
const ROLE_WORD: Record<string, [string, string]> = { batsman: ["Batter", "Batters"], bowler: ["Bowler", "Bowlers"], wicketkeeper: ["Keeper", "Keepers"], all_rounder: ["All-rounder", "All-rounders"] };
export const roleWord = (role: string, n: number) => (ROLE_WORD[role] ?? [role, `${role}s`])[n === 1 ? 0 : 1];
export const roleName = (role: string | null | undefined) => (role ? ROLE_WORD[role]?.[0] ?? role.replace(/_/g, " ") : null);

/**
 * The one line under "Your match fee". Final figures come from the shared fees (the player's own record); before
 * that only the captain's estimate exists, and it is always worded as an estimate. No amount is ever assumed.
 */
export function feeLine(a: { relation: Match["viewer_relation"]; perHead: number; mine: string | null; shared: boolean; record?: FeeRecord | null; summary?: FeeSummary | null; draft?: boolean }): { label: string; line: string; tone?: "ok" | "warn" } {
  const estimate = a.perHead > 0 ? `Around ${formatPaise(a.perHead)} per player` : "Amount not set yet";
  if (a.relation === "manager") {
    if (a.summary) return a.summary.outstanding_paise > 0 ? { label: "Match fees", line: `${formatPaise(a.summary.outstanding_paise)} still to collect`, tone: "warn" } : { label: "Match fees", line: "All fees collected", tone: "ok" };
    return { label: "Match fees", line: a.draft ? "Draft saved · not shared with players yet" : a.perHead > 0 ? `${estimate} · not shared yet` : "Not shared with players yet" };
  }
  const label = "Your match fee";
  if (a.shared) {
    const r = a.record;
    if (!r || r.status === "exempted" || (r.amount_paise === 0 && r.status !== "paid")) return { label, line: "You don't need to pay", tone: "ok" };
    if (r.status === "paid") return { label, line: `${formatPaise(r.amount_paise)} · Paid`, tone: "ok" };
    if (r.status === "carried_forward") return { label, line: "Moved to a later match" };
    if (r.status === "disputed") return { label, line: "Your captain is checking this fee", tone: "warn" };
    if (r.paid_claim_at && r.balance_paise > 0) return { label, line: "Waiting for captain to confirm", tone: "warn" };
    if (r.credited_paise > 0 && r.balance_paise > 0) return { label, line: `${formatPaise(r.balance_paise)} left to pay`, tone: "warn" };
    if (r.balance_paise <= 0) return { label, line: "Nothing left to pay", tone: "ok" };
    return { label, line: `${formatPaise(r.balance_paise)} to pay`, tone: "warn" };
  }
  if (a.mine === "non_payee") return { label, line: "You don't need to pay", tone: "ok" };
  return { label, line: estimate };
}

// ------------------------------------------------------------------ chrome
export function MatchHeader({ onShare, backTo = "/matches" }: { onShare?: () => void; backTo?: string }) {
  const nav = useNavigate();
  const btn = "d-press grid size-11 shrink-0 place-items-center rounded-full text-[var(--d-ink)]";
  return (
    <header className="grid grid-cols-[44px_1fr_44px] items-center pt-1">
      <button type="button" aria-label="Back" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav(backTo))} className={btn}><BackIcon size={24} /></button>
      <h1 className="d-serif text-center text-[1.625rem] font-semibold leading-tight">Match details</h1>
      {onShare ? <button type="button" aria-label="Share match" onClick={onShare} className={btn}><ShareOutIcon size={24} /></button> : <span />}
    </header>
  );
}

const STATUS_BADGE: Partial<Record<Match["match_status"], { text: string; cls: string }>> = {
  draft: { text: "Draft", cls: "bg-white/90 text-[var(--d-ink)]" },
  in_progress: { text: "Live", cls: "bg-[#b42318] text-white" },
  completed: { text: "Played", cls: "bg-white/90 text-[var(--d-ink)]" },
  cancelled: { text: "Called off", cls: "bg-[#b42318] text-white" },
};

/** The photo banner. The match's own picture when it has one; otherwise OneShort's cricket picture, as decoration. */
export function HeroBanner({ m }: { m: Match }) {
  const [failed, setFailed] = useState(false);
  const own = m.cover_image && !failed ? mediaUrl(m.cover_image) : null;
  const t = splitTitle(m.title);
  const kind = [formatLabel(m.format), CATEGORIES.find((c) => c.v === m.category)?.l].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(" · ");
  const badge = STATUS_BADGE[m.match_status];
  return (
    <section aria-label={m.title} className="relative isolate flex min-h-[160px] flex-col justify-between overflow-hidden rounded-[16px] bg-[var(--d-green)] p-3.5 text-white">
      <img src={own ?? FALLBACK_PHOTO} alt="" width={780} height={320} decoding="async" fetchPriority="high" onError={() => setFailed(true)} className={cx("absolute inset-0 -z-20 size-full object-cover", own ? "object-center" : "object-[50%_62%]")} />
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/40 to-black/10" />
      <div className="flex items-start justify-between gap-2">
        <span className="rounded-full bg-white/95 px-3 py-1 text-[0.8125rem] font-semibold text-[var(--d-ink)]">{kind}</span>
        {badge ? <span className={cx("rounded-full px-3 py-1 text-[0.8125rem] font-semibold", badge.cls)}>{badge.text}</span> : null}
      </div>
      <div className="mt-6 [text-shadow:0_1px_8px_rgb(0_0_0/0.45)]">
        <h2 className={cx("d-serif font-semibold leading-[1.08] !text-white [overflow-wrap:anywhere]", t.main.length > 34 ? "text-[1.375rem]" : "text-[1.875rem]")}>{t.main}</h2>
        {t.sub ? <p className="mt-0.5 text-[1.0625rem]">{t.sub}</p> : null}
      </div>
    </section>
  );
}

export function Tabs({ value, onChange, squadCount }: { value: Tab; onChange: (t: Tab) => void; squadCount: number }) {
  const items: Array<{ v: Tab; l: string }> = [{ v: "overview", l: "Overview" }, { v: "squad", l: `Squad (${squadCount})` }];
  const pill = useFx("tabs");   // motion trial: one green background slides between the two tabs
  return (
    <div role="tablist" aria-label="Match details" className={cx("flex gap-1 rounded-full border border-[var(--d-line)] bg-[#f4efe8] p-1", pill && "fx-pill-host")}
      onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const next = value === "overview" ? "squad" : "overview"; onChange(next); document.getElementById(`match-tab-${next}`)?.focus(); } }}>
      {pill ? <TabPill active={value} /> : null}
      {items.map((t) => (
        <button key={t.v} id={`match-tab-${t.v}`} type="button" role="tab" aria-selected={value === t.v} aria-controls={`match-panel-${t.v}`} tabIndex={value === t.v ? 0 : -1} onClick={() => onChange(t.v)}
          className={cx("h-11 min-w-0 flex-1 rounded-full text-[1.0625rem] font-semibold transition-colors duration-200 motion-reduce:transition-none", value === t.v ? (pill ? "text-white" : "bg-[var(--d-green)] text-white") : "text-[var(--d-ink)]")}>{t.l}</button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ overview
function InfoRow({ icon, children, action }: { icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return <div className="flex items-start gap-3.5 py-3.5"><span className="mt-0.5 shrink-0 text-[var(--d-ink)]">{icon}</span><div className="min-w-0 flex-1">{children}</div>{action}</div>;
}

export function InfoCard({ m, now, teamTo, onCalendar }: { m: Match; now: number; teamTo?: string; onCalendar?: () => void }) {
  const w = matchWhen(m);
  const soon = countdown(m, now);
  const [more, setMore] = useState(false);
  const v = m.venue;
  const place = shortPlace(v);
  const full = v.restricted ? "" : fullAddress(v);
  const dir = directionsUrl(v);
  const over = m.match_status === "completed" || m.match_status === "cancelled";
  return (
    <section aria-label="When and where" className="d-card divide-y divide-[var(--d-line)] px-4">
      <InfoRow icon={<CalendarIcon size={26} />} action={onCalendar && !over ? <button type="button" onClick={onCalendar} className="d-link shrink-0 !min-h-11 text-[0.9375rem]">Add to calendar</button> : null}>
        <p className="d-serif text-[1.25rem] font-semibold leading-tight">{w.day}</p>
        <p className="d-sub mt-0.5">{w.time}</p>
        {soon ? <p className="mt-1 inline-flex items-center gap-1.5 text-[0.875rem] font-semibold text-[#895511]"><ClockIcon size={16} />{soon}</p> : null}
        {m.last_reschedule && !over ? <p className="mt-1 text-[0.875rem] text-[#895511]">The match time has changed. It was {fmt(m.last_reschedule.from_start, m.timezone || "Asia/Kolkata", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}{m.last_reschedule.reason ? ` (${m.last_reschedule.reason})` : ""}.</p> : null}
        {m.match_status === "cancelled" ? <p className="mt-1 text-[0.875rem] font-semibold text-[#b42318]">Called off{m.cancelled_reason ? `: ${m.cancelled_reason}` : ""}.</p> : null}
      </InfoRow>
      <InfoRow icon={<PinIcon size={26} />} action={dir ? <a href={dir} target="_blank" rel="noreferrer" className="d-link shrink-0 !min-h-11" aria-label={`Directions to ${v.name ?? place}`}>Directions<ArrowUpRightIcon size={18} /></a> : null}>
        {v.name || place ? (
          <>
            <p className="d-serif text-[1.25rem] font-semibold leading-tight [overflow-wrap:anywhere]">{v.name ?? place}</p>
            {v.name && place ? <p className="d-sub mt-0.5">{place}</p> : null}
            {v.restricted ? <p className="d-sub mt-0.5">The exact ground is shown once you're in the squad.</p> : null}
            {full ? <button type="button" aria-expanded={more} onClick={() => setMore((x) => !x)} className="mt-0.5 min-h-8 text-[0.875rem] font-semibold text-[var(--d-ink-2)] underline underline-offset-2">{more ? "Hide full address" : "Full address"}</button> : null}
            {more && full ? <p className="d-sub mt-0.5 [overflow-wrap:anywhere]">{full}</p> : null}
          </>
        ) : <p className="d-sub">Ground not set yet</p>}
      </InfoRow>
      <InfoRow icon={<UsersIcon size={26} />}>
        <p className="text-[1rem] text-[var(--d-ink-2)]">Hosted by {teamTo ? <Link to={teamTo} className="font-semibold text-[var(--d-ink)] underline-offset-2 hover:underline">{m.team_name}</Link> : <span className="font-semibold text-[var(--d-ink)]">{m.team_name}</span>}</p>
      </InfoRow>
    </section>
  );
}

export function FeeRow({ label, line, tone, to }: { label: string; line: string; tone?: "ok" | "warn"; to?: string }) {
  const body = (
    <>
      <span className="shrink-0 text-[var(--d-ink)]"><WalletIcon size={26} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[1.0625rem] font-semibold">{label}</span>
        <span className={cx("block text-[0.9688rem] tabular-nums", tone === "ok" ? "text-[#165c32]" : tone === "warn" ? "text-[#895511]" : "text-[var(--d-ink-2)]")}>{line}</span>
      </span>
      {to ? <ChevronRightIcon size={22} className="shrink-0 text-[var(--d-ink)]" /> : null}
    </>
  );
  return to ? <Link to={to} aria-label={`${label}: ${line}`} className="d-card d-press flex min-h-[68px] items-center gap-3.5 px-4 py-3">{body}</Link>
    : <div className="d-card flex min-h-[68px] items-center gap-3.5 px-4 py-3">{body}</div>;
}

export function Pill({ tone, children }: { tone: "ok" | "warn" | "neutral"; children: ReactNode }) {
  return <span className={cx("inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[0.8125rem] font-semibold", tone === "ok" ? "bg-[#e4f3e7] text-[#165c32]" : tone === "warn" ? "bg-[#fff0c8] text-[#895511]" : "bg-[#f1ebe2] text-[var(--d-ink-2)]")}>{children}</span>;
}

export function Flash({ tone, children, onClose }: { tone: "ok" | "bad"; children: ReactNode; onClose?: () => void }) {
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={cx("flex items-start gap-2 rounded-[12px] px-3.5 py-3 text-[0.9375rem]", tone === "ok" ? "bg-[#e4f3e7] text-[#165c32]" : "bg-[#fdecea] text-[#b42318]")}>
      <span className="min-w-0 flex-1">{children}</span>
      {onClose ? <button type="button" aria-label="Dismiss" onClick={onClose} className="-my-1 -mr-1 grid size-8 shrink-0 place-items-center text-[1.125rem] leading-none">×</button> : null}
    </div>
  );
}

// ------------------------------------------------------------------ squad
/** "5 of 12 joined · 7 spots left", the bar, and "4 confirmed · 1 maybe". Every number is the server's. */
export function SquadSummary({ m }: { m: Match }) {
  const c = m.composition;
  if (m.match_status === "completed") {
    const played = c.played_total || c.confirmed_total;
    return (
      <section aria-label="Squad" className="d-card px-4 py-4">
        <h2 className="d-serif text-[1.625rem] font-semibold leading-tight">{played} {played === 1 ? "player" : "players"} played</h2>
        {c.extras?.length ? <p className="d-sub mt-1">{c.confirmed_total} in the squad · {c.extras.length} added on the fees</p> : null}
      </section>
    );
  }
  const joined = c.confirmed_total;
  const maybe = Math.min(c.tentative_total ?? 0, joined);
  const full = c.vacancies === 0 && m.match_status !== "cancelled";
  const pct = c.capacity > 0 ? Math.min(100, Math.round((joined / c.capacity) * 100)) : 0;
  return (
    <section aria-label="Squad" className="d-card px-4 pb-1 pt-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="d-serif text-[1.625rem] font-semibold leading-tight"><Roll value={joined} /> of {c.capacity} joined</h2>
        {m.match_status === "cancelled" ? null : full ? <span className="shrink-0 text-[1rem] font-semibold text-[#165c32]">Squad full</span>
          : <span className="shrink-0 text-[1rem] font-semibold text-[var(--d-action)]">{c.vacancies} {c.vacancies === 1 ? "spot" : "spots"} left</span>}
      </div>
      <div role="progressbar" aria-label="Squad filled" aria-valuemin={0} aria-valuemax={c.capacity} aria-valuenow={joined} aria-valuetext={`${joined} of ${c.capacity} joined`} className="mt-3 h-[9px] overflow-hidden rounded-full bg-[#e8e3dc]">
        <div className="h-full rounded-full bg-[var(--d-green)] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
      <p className="d-sub mt-2">{joined === 0 ? "Nobody has joined yet" : `${joined - maybe} confirmed${maybe ? ` · ${maybe} maybe` : ""}`}</p>
      <RoleBreakdown m={m} />
    </section>
  );
}

const ROLE_ICON: Record<string, (p: { size?: number }) => ReactNode> = { batsman: BatIcon, bowler: BallIcon, wicketkeeper: GlovesIcon, all_rounder: AllRounderIcon };
/** Who is in the squad by main role. "2 of 3" and "needed" lines only when the captain asked for that role. */
export function RoleBreakdown({ m }: { m: Match }) {
  const have = m.composition.confirmed as Record<string, number>;
  const want = m.composition.required as Record<string, number>;
  const needs = ROLE_ORDER.map((r) => [r, (want[r] ?? 0) - (have[r] ?? 0)] as const).filter(([, n]) => n > 0);
  return (
    <>
      <ul aria-label="Players by role" className="mt-3 grid grid-cols-[1fr_1fr_1fr_1.3fr] divide-x divide-[var(--d-line)] border-t border-[var(--d-line)] py-3">
        {ROLE_ORDER.map((r) => {
          const n = have[r] ?? 0, need = want[r] ?? 0;
          const Icon = ROLE_ICON[r]!;
          return (
            <li key={r} className="flex min-w-0 flex-col items-center gap-1.5 px-1 text-center">
              <span className="text-[var(--d-ink)]"><Icon size={30} /></span>
              <span className="text-[clamp(0.6875rem,3.3vw,0.8438rem)] leading-tight text-[var(--d-ink-2)] min-[360px]:whitespace-nowrap"><b className="font-bold text-[var(--d-ink)]">{need > 0 ? `${n} of ${need}` : n}</b> {roleWord(r, need > 0 ? need : n)}</span>
            </li>
          );
        })}
      </ul>
      {needs.length && m.composition.vacancies > 0 ? <p className="border-t border-[var(--d-line)] py-2.5 text-[0.9063rem] font-semibold text-[var(--d-action)]">{needs.map(([r, n]) => `${n} ${roleWord(r, n).toLowerCase()} needed`).join(" · ")}</p> : null}
    </>
  );
}

export function SquadRow({ e, you, onOpen, action }: { e: Entry; you: boolean; onOpen: () => void; action?: ReactNode }) {
  const role = roleName(e.assigned_role);
  return (
    <li className="flex items-center gap-1">
      <button type="button" onClick={onOpen} aria-label={`${e.player.full_name}${you ? " (You)" : ""}${e.is_captain ? ", Captain" : e.is_co_captain ? ", Co-captain" : ""}${role ? `, ${role}` : ""}${e.commitment === "tentative" ? ", Maybe" : ""}. View profile`}
        className="d-press flex min-h-[64px] min-w-0 flex-1 items-center gap-3.5 py-2 text-left">
        <PlayerAvatar src={e.player.profile_image} name={e.player.full_name} size={44} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[1.0625rem] font-semibold leading-tight [overflow-wrap:anywhere]">{e.player.full_name}{you ? " (You)" : ""}</span>
            {e.is_captain ? <Pill tone="ok">Captain</Pill> : e.is_co_captain ? <Pill tone="ok">Co-captain</Pill> : null}
          </span>
          {role ? <span className="d-sub block">{role}</span> : null}
        </span>
        {e.commitment === "tentative" ? <Pill tone="warn">Maybe</Pill> : null}
        {action ? null : <ChevronRightIcon size={20} className="shrink-0 text-[var(--d-ink)]" />}
      </button>
      {action}
    </li>
  );
}

export function GuestRow({ name }: { name: string }) {
  return (
    <li className="flex min-h-[64px] items-center gap-3.5 py-2">
      <PlayerAvatar name={name} size={44} />
      <span className="min-w-0 flex-1"><span className="block text-[1.0625rem] font-semibold leading-tight [overflow-wrap:anywhere]">{name}</span><span className="d-sub block">Added on the fees</span></span>
      <Pill tone="neutral">Guest</Pill>
    </li>
  );
}

export function MatchSkeleton() {
  const bar = "animate-pulse rounded-[16px] bg-[#ece6dd] motion-reduce:animate-none";
  return <div aria-busy aria-label="Loading match" className="flex flex-col gap-4"><div className={cx(bar, "h-[160px]")} /><div className={cx(bar, "h-12 !rounded-full")} /><div className={cx(bar, "h-52")} /><div className={cx(bar, "h-[68px]")} /><div className={cx(bar, "h-40")} /></div>;
}
