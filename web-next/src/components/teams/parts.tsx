/**
 * Building blocks of the Team profile: header, photo banner with the team's badge, captain rows, the three tabs,
 * the Next match card, the record strip and record card, the role breakdown and player rows, result rows and the
 * empty states. Every number shown here is the server's: team size comes from active members, a match's places
 * come from that match, and the record from the team record (see docs/TEAM_STATISTICS_METHODOLOGY.md).
 */
import type { S } from "@cm/shared";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { ArrowIcon, ClockIcon, PinIcon } from "@/components/dashboard/icons";
import { BackIcon, ChevronRightIcon } from "@/components/fees/art";
import { PlayerAvatar } from "@/components/leaderboard/parts";
import { AllRounderIcon, BallIcon, BatIcon, GlovesIcon, MoreIcon, ShareOutIcon } from "@/components/matches/art";
import { ROLE_ORDER, Pill, roleName, roleWord, splitTitle } from "@/components/matches/parts";
import { ProfileCover } from "@/components/profile/cover";
import { CATEGORY_LABEL, FORMAT_LABEL } from "@/components/team-bits";
import { OUTCOME, type Outcome } from "@/components/team-record";
import { cx } from "@/components/ui";

import { BatAndStumps, SeamBallIcon, ShieldCheckIcon, TeamLogo } from "./art";

export type Dash = S<"TeamDashboardOut">;
export type TeamOut = S<"TeamOut">;
export type Member = S<"RosterEntry">;
export type NextMatch = TeamOut["upcoming_matches"][number];
export type Tally = S<"Tally">;
export type Result = S<"TeamRecordOut">["recent"][number];
export type Tab = "overview" | "players" | "results";
export const TABS: Tab[] = ["overview", "players", "results"];

// ------------------------------------------------------------------ words
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** "greater noida west" → "Greater Noida West". Only words typed fully in lower case are touched; the stored text is not changed. */
const tidy = (s: string) => s.trim().replace(/\s+/g, " ").split(" ").map((w) => (w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(" ");
/** Area and city once each: "Greater noida west, Greater noida west" → "Greater Noida West". */
export function teamPlace(area: string | null | undefined, city: string | null | undefined): string {
  const out: string[] = [];
  for (const p of [area, city]) if (p && p.trim() && !out.some((o) => same(o, p))) out.push(tidy(p));
  return out.join(", ");
}
/** "Friendly · T20", or "Friendly · T20, 30 overs +1" when the team plays several formats. */
export function teamKind(category: string | null | undefined, formats: readonly string[] | null | undefined): string {
  const f = (formats ?? []).map((x) => FORMAT_LABEL[x] ?? x);
  const shown = f.slice(0, 2).join(", ") + (f.length > 2 ? ` +${f.length - 2}` : "");
  return [category ? CATEGORY_LABEL[category] ?? null : null, shown || null].filter(Boolean).join(" · ");
}
const fmt = (iso: string, tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: tz, ...o }).format(new Date(iso));
export const clock = (iso: string, tz: string) => fmt(iso, tz, { hour: "numeric", minute: "2-digit" }).replace(/\s?(am|pm)/i, (_m, p: string) => ` ${p.toUpperCase()}`);
export const shortDay = (iso: string, tz = "Asia/Kolkata") => fmt(iso, tz, { day: "numeric", month: "short", year: "numeric" });
export const people = (n: number) => `${n} ${n === 1 ? "player" : "players"}`;

// ------------------------------------------------------------------ chrome
export function TeamHeader({ onShare }: { onShare?: () => void }) {
  const nav = useNavigate();
  const btn = "d-press grid size-11 shrink-0 place-items-center rounded-full border border-[var(--d-line)] bg-white text-[var(--d-ink)]";
  return (
    <header className="grid grid-cols-[44px_1fr_44px] items-center pt-1">
      <button type="button" aria-label="Back" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav("/teams"))} className={btn}><BackIcon size={22} /></button>
      <h1 className="d-serif text-center text-[1.625rem] font-semibold leading-tight">Team profile</h1>
      {onShare ? <button type="button" aria-label="Share team" onClick={onShare} className={btn}><ShareOutIcon size={22} /></button> : <span />}
    </header>
  );
}

/** The banner: the team's own cover photograph, or OneShort's drawn ground (never passed off as the team's ground). */
export function TeamHero({ team, kind }: { team: Dash["team"]; kind: string }) {
  const where = teamPlace(team.area, team.city);
  const long = team.team_name.length > 20;
  return (
    <section aria-label={team.team_name} className="relative isolate flex min-h-[150px] items-center overflow-hidden rounded-[16px] bg-[var(--d-green)] px-4 py-4 text-white">
      <ProfileCover src={team.cover_image} seed={team.id} className="!absolute inset-0 -z-20" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-black/75 via-black/45 to-black/15" />
      <div className="flex min-w-0 items-center gap-3.5">
        <TeamLogo team={team} size={76} className="drop-shadow-[0_2px_6px_rgb(0_0_0/0.35)]" />
        <div className="min-w-0 [text-shadow:0_1px_8px_rgb(0_0_0/0.5)]">
          <h2 className={cx("d-serif font-semibold leading-[1.1] !text-white [overflow-wrap:anywhere]", long ? "text-[1.375rem]" : "text-[clamp(1.4375rem,7.4vw,1.875rem)]")}>{team.team_name}</h2>
          {where ? <p className="mt-1.5 flex items-start gap-1.5 text-[0.9688rem] leading-snug"><PinIcon size={17} className="mt-px shrink-0" /><span className="[overflow-wrap:anywhere]">{where}</span></p> : null}
          {kind ? <p className="mt-1 flex items-center gap-1.5 text-[0.9688rem] leading-snug"><SeamBallIcon size={17} className="shrink-0" />{kind}</p> : null}
        </div>
      </div>
    </section>
  );
}

/** Captain first, then any co-captains. A photograph when the person has one, otherwise the shield icon. */
export function CaptainCard({ captain, coCaptains }: { captain: Dash["captain"]; coCaptains: Member[] }) {
  const row = (label: string, u: Dash["captain"], to: string) => (
    <Link key={u.id} to={to} aria-label={`${label}: ${u.full_name}. View profile`} className="d-press flex min-h-[60px] items-center gap-3.5 px-4 py-2">
      {u.profile_image ? <PlayerAvatar src={u.profile_image} name={u.full_name} size={38} /> : <span className="grid size-[38px] shrink-0 place-items-center text-[var(--d-green)]"><ShieldCheckIcon size={30} /></span>}
      <span className="min-w-0 flex-1"><span className="d-sub block !text-[0.875rem] leading-tight">{label}</span><span className="d-serif block text-[1.1875rem] font-semibold leading-tight [overflow-wrap:anywhere]">{u.full_name}</span></span>
      <ChevronRightIcon size={20} className="shrink-0" />
    </Link>
  );
  return (
    <section aria-label="Captain" className="d-card divide-y divide-[var(--d-line)]">
      {row("Captain", captain, `/captain/${captain.id}`)}
      {coCaptains.map((m) => row("Co-captain", m.user, `/player/${m.user.id}`))}
    </section>
  );
}

export function TeamTabs({ value, onChange, players }: { value: Tab; onChange: (t: Tab) => void; players: number }) {
  const label: Record<Tab, string> = { overview: "Overview", players: `Players (${players})`, results: "Results" };
  return (
    <div role="tablist" aria-label="Team profile" className="flex gap-1 rounded-full border border-[var(--d-line)] bg-[#f4efe8] p-1"
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const next = TABS[(TABS.indexOf(value) + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
        onChange(next); document.getElementById(`team-tab-${next}`)?.focus();
      }}>
      {TABS.map((t) => (
        <button key={t} id={`team-tab-${t}`} type="button" role="tab" aria-selected={value === t} aria-controls={`team-panel-${t}`} tabIndex={value === t ? 0 : -1} onClick={() => onChange(t)}
          className={cx("h-11 min-w-0 flex-1 whitespace-nowrap rounded-full px-1 text-[clamp(0.875rem,4.1vw,1.0313rem)] font-semibold transition-colors duration-200 motion-reduce:transition-none", value === t ? "bg-[var(--d-green)] text-white" : "text-[var(--d-ink)]")}>{label[t]}</button>
      ))}
    </div>
  );
}

export function Heading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="flex items-end justify-between gap-3"><h2 className="d-serif text-[1.5rem] font-semibold leading-tight">{children}</h2>{action}</div>;
}
export const linkCls = "inline-flex min-h-11 shrink-0 items-center gap-1.5 text-[1rem] font-semibold text-[var(--d-action)]";

// ------------------------------------------------------------------ overview
/** Places in one match. These belong to the match: a team of 6 can have a 12-place match with 5 joined. */
export function MatchPlaces({ joined, capacity }: { joined: number; capacity: number }) {
  const left = Math.max(0, capacity - joined);
  const pct = capacity > 0 ? Math.min(100, Math.round((joined / capacity) * 100)) : 0;
  return (
    <div>
      <div role="progressbar" aria-label="Match squad filled" aria-valuemin={0} aria-valuemax={capacity} aria-valuenow={joined} aria-valuetext={`${joined} of ${capacity} joined`} className="h-[9px] overflow-hidden rounded-full bg-[#e8e3dc]">
        <div className="h-full rounded-full bg-[var(--d-green)] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-3 text-[1rem]">
        <span>{joined === 0 ? "Nobody has joined yet" : `${joined} of ${capacity} joined`}</span>
        {left === 0 ? <span className="shrink-0 font-semibold text-[#165c32]">Squad full</span> : <span className="d-serif shrink-0 text-[1.0625rem] font-semibold text-[var(--d-action)]">{left} {left === 1 ? "spot" : "spots"} left</span>}
      </div>
    </div>
  );
}

export function NextMatchCard({ m, children }: { m: NextMatch; children?: ReactNode }) {
  const t = splitTitle(m.title);
  const tz = m.timezone || "Asia/Kolkata";
  const ground = [m.venue_name, m.area].filter((x): x is string => !!x && !!x.trim()).filter((x, i, a) => a.findIndex((y) => same(x, y)) === i).join(", ");
  return (
    <section aria-label="Next match" className="d-card flex flex-col gap-4 p-4">
      <div className="flex gap-4">
        <time dateTime={m.start_at} aria-label={fmt(m.start_at, tz, { weekday: "long", day: "numeric", month: "long" })} className="flex w-[68px] shrink-0 flex-col items-center justify-center self-start rounded-[12px] bg-[var(--d-cream)] py-2.5">
          <span className="text-[0.8125rem] font-semibold uppercase tracking-[0.1em]">{fmt(m.start_at, tz, { weekday: "short" })}</span>
          <span className="d-serif text-[2.125rem] font-semibold leading-none">{fmt(m.start_at, tz, { day: "numeric" })}</span>
          <span className="text-[0.8125rem] font-semibold uppercase tracking-[0.1em]">{fmt(m.start_at, tz, { month: "short" })}</span>
        </time>
        <div className="min-w-0 flex-1 border-l border-[var(--d-line)] pl-4">
          <h3 className="d-serif text-[1.3125rem] font-semibold leading-tight [overflow-wrap:anywhere]">{t.main}</h3>
          {t.sub ? <p className="d-sub mt-0.5">{t.sub}</p> : null}
          <p className="mt-2 flex items-center gap-2 text-[1rem]"><ClockIcon size={18} className="shrink-0" />{clock(m.start_at, tz)}<span className="d-sub">· {FORMAT_LABEL[m.format] ?? m.format}</span></p>
          {ground ? <p className="mt-1.5 flex items-start gap-2 text-[1rem]"><PinIcon size={18} className="mt-0.5 shrink-0" /><span className="[overflow-wrap:anywhere]">{ground}</span></p> : null}
        </div>
      </div>
      {m.squad_capacity > 0 ? <MatchPlaces joined={m.joined} capacity={m.squad_capacity} /> : null}
      <Link to={`/match/${m.id}`} className="d-btn d-press">View match<ArrowIcon size={20} /></Link>
      {children}
    </section>
  );
}

/** A later match, in one line. */
export function MatchRow({ m }: { m: NextMatch }) {
  const tz = m.timezone || "Asia/Kolkata";
  return (
    <li><Link to={`/match/${m.id}`} className="d-press flex min-h-[60px] items-center gap-3 py-2">
      <span className="min-w-0 flex-1"><span className="block text-[1.0313rem] font-semibold leading-tight [overflow-wrap:anywhere]">{m.title}</span>
        <span className="d-sub block">{fmt(m.start_at, tz, { weekday: "short", day: "numeric", month: "short" })} · {clock(m.start_at, tz)}{m.area ? ` · ${m.area}` : ""}</span></span>
      {m.vacancies > 0 ? <span className="shrink-0 text-[0.9063rem] font-semibold text-[var(--d-action)]">{m.vacancies} {m.vacancies === 1 ? "spot" : "spots"} left</span> : null}
      <ChevronRightIcon size={20} className="shrink-0" />
    </Link></li>
  );
}

/** Matches, wins and win rate in one strip. */
export function RecordStrip({ t }: { t: Tally }) {
  const cell = (value: ReactNode, label: string) => (
    <div className="flex min-w-0 flex-1 flex-col items-center px-1 py-3.5 text-center"><span className="d-serif text-[1.875rem] font-semibold leading-none tabular-nums">{value}</span><span className="mt-2 text-[0.75rem] font-semibold uppercase tracking-[0.14em] text-[var(--d-ink-2)]">{label}</span></div>
  );
  return (
    <div role="group" aria-label={`${t.played} matches, ${t.won} wins${t.win_pct != null ? `, ${Math.round(t.win_pct)}% win rate` : ""}`} className="d-card flex divide-x divide-[var(--d-line)]">
      {cell(t.played, "Matches")}{cell(t.won, "Wins")}{cell(t.win_pct != null ? `${Math.round(t.win_pct)}%` : "–", "Win rate")}
    </div>
  );
}

// ------------------------------------------------------------------ players
const ROLE_ICON: Record<string, (p: { size?: number }) => ReactNode> = { batsman: BatIcon, bowler: BallIcon, wicketkeeper: GlovesIcon, all_rounder: AllRounderIcon };
/** Team members by main role. Each player counts once; players who have not chosen a role are named separately. */
export function TeamRoles({ members }: { members: Member[] }) {
  const count = (r: string) => members.filter((m) => m.primary_role === r).length;
  const unknown = members.filter((m) => !m.primary_role || !ROLE_ORDER.includes(m.primary_role as (typeof ROLE_ORDER)[number])).length;
  return (
    <>
      <ul aria-label="Players by role" className="mt-3 grid grid-cols-[1fr_1fr_1fr_1.3fr] divide-x divide-[var(--d-line)] border-t border-[var(--d-line)] py-3">
        {ROLE_ORDER.map((r) => {
          const n = count(r); const Icon = ROLE_ICON[r]!;
          return (
            <li key={r} className="flex min-w-0 flex-col items-center gap-1.5 px-1 text-center">
              <span className="text-[var(--d-ink)]"><Icon size={30} /></span>
              <span className="text-[clamp(0.6875rem,3.3vw,0.8438rem)] leading-tight text-[var(--d-ink-2)] min-[360px]:whitespace-nowrap"><b className="font-bold text-[var(--d-ink)]">{n}</b> {roleWord(r, n)}</span>
            </li>
          );
        })}
      </ul>
      {unknown ? <p className="d-sub border-t border-[var(--d-line)] py-2.5">{unknown === 1 ? "1 player hasn't chosen a role yet" : `${unknown} players haven't chosen a role yet`}</p> : null}
    </>
  );
}

export function TeamPlayerRow({ m, you, onOpen, onManage, note }: { m: Member; you: boolean; onOpen: () => void; onManage?: () => void; note?: string }) {
  const role = roleName(m.primary_role);
  const badge = m.member_role === "captain" ? "Captain" : m.member_role === "admin" || m.member_role === "moderator" ? "Co-captain" : null;
  const sub = [note ?? role, !note && m.available_next_7_days === true ? "Free to play this week" : null].filter(Boolean).join(" · ");
  return (
    <li className="flex items-center gap-1">
      <button type="button" onClick={onOpen} aria-label={`${m.user.full_name}${you ? " (You)" : ""}${badge ? `, ${badge}` : ""}${role ? `, ${role}` : ""}. View profile`} className="d-press flex min-h-[64px] min-w-0 flex-1 items-center gap-3.5 py-2 text-left">
        <PlayerAvatar src={m.user.profile_image} name={m.user.full_name} size={44} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><span className="text-[1.0625rem] font-semibold leading-tight [overflow-wrap:anywhere]">{m.user.full_name}{you ? " (You)" : ""}</span>{badge ? <Pill tone="ok">{badge}</Pill> : null}</span>
          {sub ? <span className="d-sub block">{sub}</span> : null}
        </span>
        {onManage ? null : <ChevronRightIcon size={20} className="shrink-0" />}
      </button>
      {onManage ? <button type="button" aria-label={`Manage ${m.user.full_name}`} onClick={onManage} className="d-press grid size-11 shrink-0 place-items-center rounded-full text-[var(--d-ink)]"><MoreIcon size={22} /></button> : null}
    </li>
  );
}

// ------------------------------------------------------------------ results
const BAR: Record<Outcome, string> = { won: "#10472f", lost: "#c86d47", tied: "#b08a5a", no_result: "#b8b1a8" };
const ORDER: Outcome[] = ["won", "lost", "tied", "no_result"];

/** Win rate, one bar split by outcome, and the numbers in words (so nothing depends on colour). */
export function RecordCard({ t, children }: { t: Tally; children?: ReactNode }) {
  const described = `${t.played} played: ${t.won} won, ${t.lost} lost, ${t.tied} tied or drawn, ${t.no_result} no result`;
  return (
    <div className="d-card p-4">
      <div className="flex items-center gap-4">
        <span className="d-serif text-[3.25rem] font-semibold leading-none tabular-nums text-[var(--d-green)]">{t.win_pct != null ? `${Math.round(t.win_pct)}%` : "–"}</span>
        <span className="border-l border-[var(--d-line)] pl-4"><span className="block text-[1.125rem] font-medium leading-tight">Win rate</span><span className="d-sub block">{t.played} {t.played === 1 ? "match" : "matches"} played</span></span>
      </div>
      <div role="img" aria-label={described} className="mt-4 flex h-[14px] gap-[2px] overflow-hidden rounded-full bg-[#e8e3dc]">
        {ORDER.filter((k) => t[k] > 0).map((k) => <span key={k} style={{ width: `${(t[k] / t.played) * 100}%`, background: BAR[k] }} className="h-full min-w-[4px]" />)}
      </div>
      <dl className="mt-4 grid grid-cols-2 divide-x divide-[var(--d-line)] text-[1.125rem]">
        <div className="flex items-center gap-2.5"><span aria-hidden className="h-3.5 w-5 rounded-[4px]" style={{ background: BAR.won }} /><dd className="font-semibold tabular-nums">{t.won}</dd><dt>Won</dt></div>
        <div className="flex items-center gap-2.5 pl-5"><span aria-hidden className="h-3.5 w-5 rounded-[4px]" style={{ background: BAR.lost }} /><dd className="font-semibold tabular-nums">{t.lost}</dd><dt>Lost</dt></div>
      </dl>
      <p className="d-sub mt-2.5">{t.tied} {t.tied === 1 ? "tie or draw" : "ties or draws"} · {t.no_result} {t.no_result === 1 ? "no result" : "no results"}</p>
      {t.no_result > 0 && t.win_pct != null ? <p className="d-sub mt-1">Win rate counts matches with a result: {t.won} won out of {t.played - t.no_result}.</p> : null}
      {children}
    </div>
  );
}

/** Where the numbers come from: what the captain entered for earlier seasons, and what was recorded here. */
export function HistoryRows({ before, here }: { before: Tally | null | undefined; here: Tally }) {
  const row = (label: string, n: ReactNode) => <div className="flex items-baseline justify-between gap-3 py-2.5"><dt className="text-[1.0625rem]">{label}</dt><dd className="d-serif text-[1.3125rem] font-semibold tabular-nums">{n}</dd></div>;
  return (
    <div className="mt-4 border-t border-[var(--d-line)] pt-3.5">
      <h3 className="d-serif text-[1.375rem] font-semibold leading-tight">Match history</h3>
      <dl className="mt-1 divide-y divide-[var(--d-line)]">{row("Before OneShort", before ? before.played : "Not added")}{row("On OneShort", here.played)}</dl>
      <p className="d-sub mt-1 !text-[0.875rem]">Before OneShort is the record the captain entered. On OneShort counts results recorded here. Each match is counted once.</p>
    </div>
  );
}

/** Latest five recorded results, newest first. Only real match-by-match results: never made from the totals. */
export function RecentForm({ results }: { results: Result[] }) {
  const five = results.slice(0, 5);
  return (
    <section aria-label="Recent form" className="d-card flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1"><h3 className="d-serif text-[1.25rem] font-semibold leading-tight">Recent form</h3><p className="d-sub !text-[0.875rem]">Latest first</p></div>
      <ol className="flex gap-1.5">
        {five.map((r, i) => <li key={i} title={`${OUTCOME[r.outcome].label}: ${r.title}`} className="grid size-9 place-items-center rounded-full text-[0.8125rem] font-bold text-white" style={{ background: BAR[r.outcome] }}><span aria-hidden>{OUTCOME[r.outcome].short}</span><span className="sr-only">{OUTCOME[r.outcome].label}</span></li>)}
      </ol>
    </section>
  );
}

const BADGE: Record<Outcome, string> = { won: "bg-[#e4f3e7] text-[#165c32]", lost: "bg-[#fbe9e1] text-[#9a4424]", tied: "bg-[#f6ecdc] text-[#7a5417]", no_result: "bg-[#efece8] text-[#514b46]" };
export function ResultRow({ r, onOpen }: { r: Result; onOpen?: () => void }) {
  const meta = [r.format ? FORMAT_LABEL[r.format] ?? r.format : null, r.area].filter(Boolean).join(" · ");
  const body = (
    <>
      <span className="min-w-0 flex-1"><span className="block text-[1.0313rem] font-semibold leading-tight [overflow-wrap:anywhere]">{r.title}</span><span className="d-sub block">{shortDay(r.start_at)}{meta ? ` · ${meta}` : ""}</span></span>
      <span className={cx("shrink-0 rounded-full px-3 py-1 text-[0.875rem] font-semibold", BADGE[r.outcome])}>{OUTCOME[r.outcome].label}</span>
      {onOpen ? <ChevronRightIcon size={20} className="shrink-0" /> : null}
    </>
  );
  return <li>{onOpen ? <button type="button" onClick={onOpen} className="d-press flex min-h-[64px] w-full items-center gap-3 py-2 text-left">{body}</button> : <div className="flex min-h-[64px] items-center gap-3 py-2">{body}</div>}</li>;
}

export function NoResults({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <section className="rounded-[16px] border border-[var(--d-bronze-line)] bg-[var(--d-cream)] p-4">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1"><h3 className="d-serif text-[1.5rem] font-semibold leading-tight text-[var(--d-action)]">{title}</h3><p className="mt-1.5 text-[1rem] text-[var(--d-ink-2)]">{body}</p></div>
        <BatAndStumps className="h-[84px] w-[116px] shrink-0" />
      </div>
      {children}
    </section>
  );
}

export function TeamSkeleton() {
  const bar = "animate-pulse rounded-[16px] bg-[#ece6dd] motion-reduce:animate-none skeleton";
  return <div aria-busy aria-label="Loading team" className="flex flex-col gap-4"><div className={cx(bar, "h-[150px]")} /><div className={cx(bar, "h-[60px]")} /><div className={cx(bar, "h-12 !rounded-full")} /><div className={cx(bar, "h-56")} /><div className={cx(bar, "h-24")} /></div>;
}
