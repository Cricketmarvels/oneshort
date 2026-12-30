/**
 * Player home. What needs the player comes first, and only what is real is drawn:
 *   search -> anything the account still has to do -> a match being played today -> invitations waiting for an
 *   answer -> the next game -> fees owed -> polls -> the four quick actions -> "When are you playing next?" ->
 *   games for you -> the player's other matches -> teams looking for players -> players nearby -> their cricket card.
 * Nothing owed means no fees row at all. The availability action appears once: in the strip, or (when the player
 * asked not to be asked) as one link under the games.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router";

import { CareerInvite, CareerUpdate } from "@/components/career-bits";
import { JoinRequestCards } from "@/components/join-requests";
import { type Match, MatchRow } from "@/components/match-bits";
import { useSearchFrom } from "@/components/misc-bits";
import { Item, Page, Stagger } from "@/components/motion";
import { useOneShort } from "@/components/one-short";
import { PollPrompts } from "@/components/polls";
import { PhotoPrompt, ProfilePrompt } from "@/components/profile-prompts";
import { AvailabilityStrip, useAvailabilityPrompt } from "@/components/ready-to-play";
import { Avatar, Skeleton } from "@/components/ui";
import { api, mediaUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { roleLabel, rupees } from "@/lib/format";

import { ArrowIcon, CalendarIcon, ChevronRightIcon, ClockIcon, NavigateIcon, PinIcon, SearchIcon, UsersIcon, WalletIcon } from "./icons";
import { dayTime, LoadError } from "./parts";
import { dayKey, friendlyDay, GamesForYou, Heading, IdentityCard, NearbyPlayers, QuickActions, SearchBar, TeamsSection, ViewAll } from "./player-discover";

type Home = S<"HomeOut">;
type Dash = S<"DashboardOut">;
type Invitation = S<"InvitationOut">;
type Fixture = S<"FixtureOut">;

const OPEN_TO_HELP = ["published", "recruiting", "squad_confirmed"];
const label = "text-[0.75rem] font-bold uppercase tracking-[0.08em]";

/** The time now, refreshed every half minute while a match is close, so a countdown never sits still. */
function useNow(live: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!live) return; const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, [live]);
  return now;
}
/** "Starts in 2 h 10 min", "Tomorrow", "In 3 days". Worked out from the match's own start time. */
function countdown(startIso: string, tz: string | null | undefined, now: number) {
  const zone = tz || "Asia/Kolkata";
  const ms = new Date(startIso).getTime() - now;
  const days = Math.round((Date.parse(`${dayKey(startIso, zone)}T00:00:00Z`) - Date.parse(`${dayKey(now, zone)}T00:00:00Z`)) / 86_400_000);
  if (ms <= 0) return days === 0 ? "Today" : null;
  const mins = Math.max(1, Math.round(ms / 60_000));
  if (mins < 60) return `Starts in ${mins} min`;
  if (days === 0 || mins < 6 * 60) return `Starts in ${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ""}`;
  return days === 1 ? "Tomorrow" : `In ${days} days`;
}
const isToday = (iso: string, tz?: string | null) => dayKey(iso, tz || "Asia/Kolkata") === dayKey(Date.now(), tz || "Asia/Kolkata");
/** Directions to the ground: its map point when the viewer may see it, otherwise a search for its name. */
function directions(v: Match["venue"] | null | undefined) {
  if (!v) return null;
  if (v.lat != null && v.lng != null) return `https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lng}`;
  const q = [v.name, v.area, v.city].filter(Boolean).join(", ");
  return v.name ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

/** A captain's invitation that can still be answered. Accepting goes through the server's own place checks. */
function InvitationCard({ inv }: { inv: Invitation }) {
  const qc = useQueryClient();
  const answer = useMutation({
    mutationFn: (yes: boolean) => api(`/invitations/${inv.id}/${yes ? "accept" : "reject"}`, { method: "POST", body: {} }),
    onSettled: () => { for (const k of ["dashboard", "home", "matches", "discovery"]) void qc.invalidateQueries({ queryKey: [k] }); },
  });
  const m = inv.match;
  const facts = [m.format === "OTHER" ? "Practice" : m.format, m.per_head_fee_paise > 0 ? `${rupees(m.per_head_fee_paise)} per player` : "No fee", inv.proposed_role ? `as ${roleLabel(String(inv.proposed_role)).toLowerCase()}` : null].filter(Boolean).join(" · ");
  return (
    <section aria-label={`Invitation from ${inv.captain.full_name}`} className="d-card mt-4 p-4">
      <div className="flex items-center gap-3">
        <Avatar src={mediaUrl(m.team_logo) ?? mediaUrl(inv.captain.profile_image)} name={m.team_name} size={44} className="!rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className={`${label} text-[var(--d-warm)]`}>Invitation</p>
          <p className="truncate text-[1.0313rem] font-bold tracking-[-0.02em]">{m.team_name}</p>
        </div>
      </div>
      <p className="d-fact mt-3">{friendlyDay(m.start_at, m.timezone)}</p>
      <p className="d-sub mt-1 flex items-center gap-1.5"><PinIcon size={16} className="shrink-0" /><span className="truncate">{m.venue_name ?? m.area ?? m.city ?? m.title}</span></p>
      <p className="d-sub mt-0.5">{facts}</p>
      <p className="d-sub mt-0.5 flex items-center gap-1.5"><ClockIcon size={15} className="shrink-0" />Reply by {dayTime(inv.expires_at, m.timezone)}</p>
      {answer.isError ? <p role="alert" className="mt-2 text-[0.9375rem] text-bad">{(answer.error as Error).message || "That didn't go through. Try again."}</p> : null}
      <div className="mt-3 grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-2">
        <button type="button" onClick={() => answer.mutate(true)} disabled={answer.isPending} className="d-btn d-press">Accept invitation</button>
        <button type="button" onClick={() => answer.mutate(false)} disabled={answer.isPending} className="d-btn-2 d-press disabled:opacity-55">Decline</button>
      </div>
      <div className="-mb-2 mt-1 flex flex-wrap gap-x-5">
        <Link to={`/match/${m.id}`} className="d-link d-press">Match details<ChevronRightIcon size={16} /></Link>
        {m.team_id ? <Link to={`/team/${m.team_id}`} className="d-link d-press">Team profile<ChevronRightIcon size={16} /></Link> : null}
      </div>
    </section>
  );
}

/** A small round-cornered action under the next game: an icon and a word. */
function Small({ to, href, icon, children }: { to?: string; href?: string; icon: ReactNode; children: ReactNode }) {
  const cls = "d-btn-2 d-press !gap-1.5 !px-2";
  return to ? <Link to={to} className={cls}>{icon}<span className="truncate">{children}</span></Link>
    : <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{icon}<span className="truncate">{children}</span></a>;
}

function NextGameCard({ m }: { m: Match }) {
  const today = isToday(m.start_at, m.timezone);
  const now = useNow(today);
  const count = countdown(m.start_at, m.timezone, now);
  const note = m.my_invitation_status === "accepted" ? "Awaiting the captain's confirmation" : m.last_reschedule ? "Rescheduled" : null;
  const map = directions(m.venue);
  const c = m.composition;
  const cover = mediaUrl(m.cover_image);
  const fee = m.my_contribution_type === "non_payee" ? "You play free" : m.per_head_fee_paise > 0 ? `${rupees(m.per_head_fee_paise)} per player` : "No fee";
  return (
    <section aria-label="Next game" className="d-card mt-4 overflow-hidden">
      {cover ? <img src={cover} alt="" decoding="async" className="aspect-[4/1] w-full bg-[var(--d-track)] object-cover" /> : null}
      <div className="p-4">
        <div className="flex items-center gap-3">
          <Avatar src={mediaUrl(m.team_logo)} name={m.team_name} size={44} className="!rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className={`${label} text-[var(--d-green)]`}>{today ? "Match day" : "Next game"}</p>
            <p className="truncate text-[1.0313rem] font-bold tracking-[-0.02em]">{m.team_name}</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="d-fact">{friendlyDay(m.start_at, m.timezone)}</p>
          {count ? <span className="ph-tag !px-2.5 !py-1 !text-[0.8125rem]" data-tone={today ? "warm" : "green"}>{count}</span> : null}
        </div>
        <p className="d-sub mt-1 flex items-center gap-1.5"><PinIcon size={16} className="shrink-0" /><span className="truncate">{[m.venue?.name || m.venue?.area || m.team_name, m.venue?.name ? m.venue?.area : null].filter(Boolean).join(" · ")}</span></p>
        <p className="d-sub mt-0.5 truncate">{[m.title, note].filter(Boolean).join(" · ")}</p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {c?.capacity ? <span className="ph-tag" data-tone={c.vacancies === 0 ? "green" : undefined}>{c.vacancies === 0 ? "Squad full" : `${c.confirmed_total} of ${c.capacity} in`}</span> : null}
          <span className="ph-tag">{fee}</span>
          <span className="ph-tag">{m.format === "OTHER" ? "Practice" : m.format}</span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2">
          <Link to={`/match/${m.id}`} aria-label={`View match: ${m.title}`} className="d-btn d-press">View match<ArrowIcon size={18} /></Link>
          <div className={map ? "grid grid-cols-2 gap-2" : "grid grid-cols-1"}>
            <Small to={`/match/${m.id}?tab=squad`} icon={<UsersIcon size={18} />}>Squad</Small>
            {map ? <Small href={map} icon={<NavigateIcon size={17} />}>Directions</Small> : null}
          </div>
        </div>
      </div>
    </section>
  );
}

function NextFixtureCard({ f }: { f: Fixture }) {
  const count = countdown(f.start_at, null, Date.now());
  return (
    <section aria-label="Next game" className="d-card mt-4 p-4">
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--d-green)]"><CalendarIcon size={22} /></span>
        <div className="min-w-0 flex-1">
          <p className={`${label} text-[var(--d-green)]`}>Next game</p>
          <p className="truncate text-[1.0313rem] font-bold tracking-[-0.02em]">{f.home_team.team_name} v {f.away_team.team_name}</p>
        </div>
        {count ? <span className="ph-tag !px-2.5 !py-1 !text-[0.8125rem]" data-tone="green">{count}</span> : null}
      </div>
      <p className="d-fact mt-3">{friendlyDay(f.start_at)}</p>
      {f.venue?.name ? <p className="d-sub mt-1 flex items-center gap-1.5"><PinIcon size={16} className="shrink-0" /><span className="truncate">{f.venue.name}</span></p> : null}
      <Link to={`/fixture/${f.id}`} className="d-btn d-press mt-3">View game<ArrowIcon size={18} /></Link>
    </section>
  );
}

/** What the player owes: drawn only when the server says something is outstanding. */
function FeesDue({ owed }: { owed: number }) {
  return (
    <section aria-label="Your fees">
      <Link to="/payments" aria-label={`${rupees(owed)} outstanding. My fees`} className="d-card d-press mt-4 flex min-h-[60px] items-center gap-3 px-4 py-2">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--d-warm-soft)] text-[var(--d-warm)]"><WalletIcon size={19} /></span>
        <span className="min-w-0 flex-1 truncate text-[1rem] font-semibold"><span className="tabular-nums">{rupees(owed)}</span> outstanding</span>
        <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.875rem] font-semibold text-[var(--d-action)]">My fees<ChevronRightIcon size={16} /></span>
      </Link>
    </section>
  );
}

function HeroLoading() {
  return <div className="d-card mt-4 p-4" aria-busy="true" aria-label="Loading your next match"><Skeleton className="h-11 w-3/5" /><Skeleton className="mt-3 h-6 w-2/5" /><Skeleton className="mt-4 h-[46px] w-full !rounded-xl" /></div>;
}

export function PlayerDashboard({ openPoll, notice }: { openPoll: (id: string) => void; notice?: ReactNode }) {
  const user = useAuth((s) => s.user)!;
  const q = useQuery({ queryKey: ["home"], queryFn: () => api<Home>("/home") });
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => api<Dash>("/dashboard") });
  const from = useSearchFrom();
  const spend = useQuery({ queryKey: ["spend", {}], queryFn: () => api<S<"SpendOut">>("/settlements/me/spend") });
  // matches I'm in the squad for (including ones I created as captain and play in), soonest first
  const mine = useQuery({ queryKey: ["matches", "player", "upcoming"], queryFn: () => api<{ data: Match[] }>("/matches", { query: { role: "player", when: "upcoming" } }) });
  const avail = useAvailabilityPrompt();
  const h = q.data;
  // plus games I have said yes to that the captain has still to confirm, so an accepted invitation does not vanish
  const accepted = ((dash.data?.upcoming_matches ?? []) as Match[]).filter((m) => m.my_invitation_status === "accepted");
  const squadIds = new Set((mine.data?.data ?? []).map((m) => m.id));
  const myMatches = [...(mine.data?.data ?? []), ...accepted.filter((m) => !squadIds.has(m.id))].sort((a, b) => a.start_at.localeCompare(b.start_at));
  const nextMatch = myMatches[0];
  const fixture = ((h?.upcoming ?? []) as Fixture[])[0];
  const matchFirst = nextMatch && (!fixture || nextMatch.start_at <= fixture.start_at);
  const inIds = new Set(myMatches.map((m) => m.id));
  // invitations a captain sent me that I can still answer, soonest to expire first
  const invitations = ((dash.data?.pending_invitations ?? []) as Invitation[])
    .filter((i) => i.direction === "invite" && i.can_accept && i.player.id === user.id && new Date(i.expires_at).getTime() > Date.now())
    .sort((a, b) => a.expires_at.localeCompare(b.expires_at));
  // a squad of mine, or one I play in, that is still short: I can help fill it
  const oneShortOn = useOneShort().on;
  const hiring = myMatches.find((m) => m.viewer_relation === "manager" && m.composition.vacancies > 0);
  const helping = myMatches.find((m) => m.viewer_relation === "roster" && m.composition.vacancies > 0 && OPEN_TO_HELP.includes(m.match_status));
  const fill = hiring ?? helping;
  const fillTo = hiring ? `/match/${hiring.id}/players${oneShortOn ? "?way=one-short" : ""}` : helping ? `/match/${helping.id}/find` : "/find-players";
  const looking = (h?.teams_looking ?? []) as Array<S<"TeamDiscoverEntry">>;
  const place = from.mine ? (h?.city ?? user.city ?? null) : from.label;
  const heroPending = mine.data === undefined && mine.isPending;
  const next = heroPending ? <HeroLoading /> : matchFirst ? <NextGameCard m={nextMatch} /> : fixture ? <NextFixtureCard f={fixture} /> : null;
  const playingToday = !heroPending && (matchFirst ? isToday(nextMatch.start_at, nextMatch.timezone) : fixture ? isToday(fixture.start_at) : false);
  const owed = spend.data?.owed_paise ?? 0;
  const findPlayer = (
    <Link to={fillTo} aria-label={fill ? `Find a player: ${fill.composition.vacancies} short for ${fill.title}` : "Find a player"} className="d-card d-press mt-4 flex min-h-[60px] items-center gap-3 px-4 py-2">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--d-green)]"><SearchIcon size={18} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[1rem] font-semibold">Find a player</span>
        <span className="d-sub block truncate !text-[0.8125rem]">{fill ? `${fill.composition.vacancies} short · ${friendlyDay(fill.start_at, fill.timezone)}` : "Help a captain who is one short"}</span>
      </span>
      <ChevronRightIcon size={18} className="shrink-0 text-[var(--d-ink-2)]" />
    </Link>
  );
  return (
    <Page>
      <SearchBar />
      {notice}
      {playingToday ? next : null}
      {invitations.slice(0, 2).map((i) => <InvitationCard key={i.id} inv={i} />)}
      {playingToday ? null : next}
      {owed > 0 ? <FeesDue owed={owed} /> : spend.isError ? <LoadError what="your fees" onRetry={() => void spend.refetch()} /> : null}
      {fill ? findPlayer : null}
      <JoinRequestCards />
      <PollPrompts onOpen={openPoll} />
      <QuickActions />
      <AvailabilityStrip />
      {/* owner's choice (2026-12-30): "Find a player" sits just above Games for you, not at the foot of the screen */}
      {fill ? null : findPlayer}
      <GamesForYou myRole={h?.primary_role ?? null} ready={h !== undefined || q.isError} exclude={inIds} place={place} />
      {/* the player asked not to be asked about availability: one quiet way back, and only here */}
      {!avail.pending && !avail.shown ? <Link to="/availability" className="d-link d-press mt-1">Set availability<ChevronRightIcon size={16} /></Link> : null}
      {myMatches.length > (matchFirst ? 1 : 0) ? (
        <section aria-labelledby="mine-title">
          <Heading id="mine-title" action={<ViewAll to="/matches" label="View all your matches" />}>Your matches</Heading>
          <Stagger className="flex flex-col gap-3">{myMatches.filter((m) => !(matchFirst && m.id === nextMatch.id)).slice(0, 3).map((m) => <Item key={m.id}><MatchRow m={m} /></Item>)}</Stagger>
        </section>
      ) : null}
      {h ? <TeamsSection teams={looking} looking={!!h.looking_for_team} /> : null}
      <NearbyPlayers />
      <section aria-labelledby="card-title">
        <Heading id="card-title">Your cricket profile</Heading>
        <div className="ph-prompts flex flex-col gap-3">
          {h ? <IdentityCard home={h} /> : q.isError ? <LoadError what="your profile" onRetry={() => void q.refetch()} /> : null}
          {h?.career_prompt ? <CareerInvite userId={user.id} role={h.primary_role} /> : null}
          {h?.starting_rating?.new_questions ? <CareerUpdate userId={user.id} role={h.starting_rating.career.role} rating={h.starting_rating.overall.rating} /> : null}
          <PhotoPrompt />
          <ProfilePrompt />
        </div>
      </section>
    </Page>
  );
}
