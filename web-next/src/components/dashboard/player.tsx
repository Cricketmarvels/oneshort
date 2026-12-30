/**
 * Player home. In order: an invitation waiting for an answer, the next game, games near you (or, when there are
 * none, the card that asks for availability), what the player owes, then polls, their other matches and teams
 * looking for players. Finding a player for someone else's squad is a small secondary row here, not the headline.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";

import { CareerInvite, CareerUpdate } from "@/components/career-bits";
import { JoinRequestCards } from "@/components/join-requests";
import { type Match, MatchRow } from "@/components/match-bits";
import { useSearchFrom } from "@/components/misc-bits";
import { Item, Page, Reveal, Stagger } from "@/components/motion";
import { useOneShort } from "@/components/one-short";
import { PollPrompts } from "@/components/polls";
import { PhotoPrompt, ProfilePrompt } from "@/components/profile-prompts";
import { ReadyToPlayCard } from "@/components/ready-to-play";
import { Avatar, Skeleton } from "@/components/ui";
import { api, mediaUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { plural, roleLabel, rupees } from "@/lib/format";
import { dayPart, timeWindow } from "@/lib/profile";

import { ArrowIcon, CheckIcon, ClockIcon, PinIcon, SearchIcon, WalletIcon } from "./icons";
import { BallArt, dayTime, FALLBACK_PHOTO, Greeting, HeroSkeleton, LoadError, MainAction, PhotoTop, SectionTitle, SideAction, TextAction } from "./parts";

type Home = S<"HomeOut">;
type Dash = S<"DashboardOut">;
type Opp = S<"OpportunityOut">;
type Invitation = S<"InvitationOut">;
type Fixture = S<"FixtureOut">;
type Slot = S<"AvailabilityOut">;

const OPEN_TO_HELP = ["published", "recruiting", "squad_confirmed"];

/** A captain's invitation that can still be answered. Accepting goes through the server's own place checks. */
function InvitationCard({ inv }: { inv: Invitation }) {
  const qc = useQueryClient();
  const answer = useMutation({
    mutationFn: (yes: boolean) => api(`/invitations/${inv.id}/${yes ? "accept" : "reject"}`, { method: "POST", body: {} }),
    onSettled: () => { for (const k of ["dashboard", "home", "matches", "discovery"]) void qc.invalidateQueries({ queryKey: [k] }); },
  });
  const m = inv.match;
  const facts = [m.per_head_fee_paise > 0 ? `${rupees(m.per_head_fee_paise)} per player` : "No fee", inv.proposed_role ? `as ${roleLabel(String(inv.proposed_role)).toLowerCase()}` : null].filter(Boolean).join(" · ");
  return (
    <section aria-label={`Invitation from ${inv.captain.full_name}`} className="d-card mt-4 p-4">
      <div className="flex items-center gap-3">
        <Avatar src={mediaUrl(m.team_logo) ?? mediaUrl(inv.captain.profile_image)} name={m.team_name} size={44} />
        <div className="min-w-0 flex-1">
          <p className="d-serif text-[0.8125rem] font-semibold uppercase tracking-[0.14em] text-[var(--d-action)]">Invitation</p>
          <p className="truncate text-[1.0625rem] font-semibold">{m.team_name}</p>
        </div>
      </div>
      <p className="d-fact mt-3">{dayTime(m.start_at, m.timezone)}</p>
      <p className="mt-1 flex items-center gap-2 text-[1rem]"><PinIcon size={18} className="shrink-0" /><span className="truncate">{m.venue_name ?? m.area ?? m.city ?? m.title}</span></p>
      <p className="d-sub mt-1">{facts}</p>
      <p className="d-sub mt-1 flex items-center gap-1.5"><ClockIcon size={16} className="shrink-0" />Reply by {dayTime(inv.expires_at, m.timezone)}</p>
      {answer.isError ? <p role="alert" className="mt-2 text-[0.9375rem] text-bad">{(answer.error as Error).message || "That didn't go through. Try again."}</p> : null}
      <div className="mt-3 grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-2.5">
        <MainAction onClick={() => answer.mutate(true)} disabled={answer.isPending}>Accept invitation</MainAction>
        <button type="button" onClick={() => answer.mutate(false)} disabled={answer.isPending} className="d-btn-2 d-press !min-h-[50px] disabled:opacity-55">Decline</button>
      </div>
      <Link to={`/match/${m.id}`} className="d-link d-press mt-1 !min-h-10 !text-[0.9375rem]">Match details<ArrowIcon size={18} /></Link>
    </section>
  );
}

function NextGameCard({ m }: { m: Match }) {
  const note = m.my_invitation_status === "accepted" ? "Awaiting the captain's confirmation" : m.last_reschedule ? "Rescheduled" : null;
  return (
    <section aria-label="Next game" className="d-card mt-4 overflow-hidden">
      <PhotoTop src={m.cover_image} label="Next game" />
      <div className="px-4 pb-2 pt-4">
        <p className="d-fact">{dayTime(m.start_at, m.timezone)}</p>
        <p className="mt-1.5 flex items-center gap-2 text-[1.0625rem]"><PinIcon size={20} className="shrink-0" /><span className="truncate">{m.venue?.name || m.venue?.area || m.team_name}</span></p>
        <p className="d-sub mt-1.5 truncate">{m.title}{note ? ` · ${note}` : ""}</p>
        <Link to={`/match/${m.id}`} aria-label={`View match: ${m.title}`} className="d-link d-press mt-1">View match<ArrowIcon size={20} /></Link>
      </div>
    </section>
  );
}

function NextFixtureCard({ f }: { f: Fixture }) {
  return (
    <section aria-label="Next game" className="d-card mt-4 overflow-hidden">
      <PhotoTop label="Next game" />
      <div className="p-4">
        <p className="d-fact">{dayTime(f.start_at)}</p>
        {f.venue?.name ? <p className="mt-1.5 flex items-center gap-2 text-[1.0625rem]"><PinIcon size={20} className="shrink-0" /><span className="truncate">{f.venue.name}</span></p> : null}
        <p className="d-sub mt-1.5 truncate">{f.home_team.team_name} v {f.away_team.team_name}</p>
        <Link to={`/fixture/${f.id}`} className="d-link d-press mt-1">View game<ArrowIcon size={20} /></Link>
      </div>
    </section>
  );
}

function GameCard({ o }: { o: Opp }) {
  const needs = Object.entries(o.roles_needed ?? {}).filter(([, n]) => (n as number) > 0).map(([r, n]) => `${n} ${roleLabel(r).toLowerCase()}`).join(", ");
  return (
    <Link to={`/match/${o.match_id}`} aria-label={`${o.title}, ${o.team?.team_name ?? ""}`} className="d-card d-press block overflow-hidden">
      <div className="relative aspect-[7/2] bg-[var(--d-track)]">
        <img src={mediaUrl(o.cover_image) ?? FALLBACK_PHOTO} alt="" loading="lazy" decoding="async" className="size-full object-cover object-[50%_62%]" />
        {o.vacancies > 0 ? <span className="absolute right-3 top-3 rounded-full bg-[#fbf7f0] px-2.5 py-0.5 text-[0.8125rem] font-semibold text-[var(--d-action)]">{plural(o.vacancies, "place")} open</span> : null}
      </div>
      <div className="px-4 py-3">
        <p className="truncate text-[1.0625rem] font-bold">{dayTime(o.start_at, o.timezone)}</p>
        <p className="d-sub truncate">{[o.team?.team_name, o.title].filter(Boolean).join(" · ")}</p>
        <p className="d-sub mt-1 truncate">{[`${Math.round(o.approx_distance_km)} km · ${o.area ?? o.city ?? ""}`, o.per_head_fee_paise > 0 ? rupees(o.per_head_fee_paise) : "No fee", needs ? `Needs ${needs}` : null].filter(Boolean).join(" · ")}</p>
      </div>
    </Link>
  );
}

/** Nothing open nearby: ask for availability, or show the availability already shared. */
function NoGamesCard({ place, slot }: { place: string | null; slot?: Slot }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-[var(--d-bronze-line)] bg-[var(--d-cream)] p-4">
      <BallArt className="absolute right-3 top-3 h-[70px] w-[82px]" />
      <h3 className="d-serif mt-8 pr-[92px] text-[1.3125rem] font-semibold leading-tight">{place ? `No open games in ${place}` : "No open games near you"}</h3>
      {slot ? (
        <>
          <p className="mt-1.5 text-[1rem] font-semibold">Available {dayPart(slot.start_at, slot.timezone)}</p>
          <p className="d-sub">{timeWindow(slot.start_at, slot.end_at, slot.timezone)} · Within {slot.max_travel_km} km</p>
        </>
      ) : <p className="d-sub mt-1.5 !text-[1rem]">Let captains know when you can play.</p>}
      <div className="mt-3"><MainAction to="/availability">{slot ? "Update availability" : "Set availability"}</MainAction></div>
    </div>
  );
}

/** What the player owes. "All fees paid" only once the server has said zero. */
function FeesRow({ spend }: { spend: { data?: S<"SpendOut">; isError: boolean; refetch: () => void } }) {
  if (spend.data === undefined) return spend.isError ? <LoadError what="your fees" onRetry={spend.refetch} /> : <Skeleton className="mt-4 h-[62px] !rounded-2xl" />;
  const owed = spend.data.owed_paise;
  return (
    <section aria-label="Your fees" className="d-card mt-4 flex min-h-[62px] items-center gap-3 px-4 py-2">
      {owed > 0 ? <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--d-action)]"><WalletIcon size={18} /></span>
        : <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--d-green)] text-white"><CheckIcon size={18} strokeWidth={2.4} /></span>}
      <p className="min-w-0 flex-1 truncate text-[1.0625rem] font-semibold">{owed > 0 ? <><span className="tabular-nums">{rupees(owed)}</span> outstanding</> : "All fees paid"}</p>
      <TextAction to="/payments">My fees</TextAction>
    </section>
  );
}

export function PlayerDashboard({ openPoll }: { openPoll: (id: string) => void }) {
  const user = useAuth((s) => s.user)!;
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["home"], queryFn: () => api<Home>("/home") });
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => api<Dash>("/dashboard") });
  const from = useSearchFrom();
  const games = useQuery({ queryKey: ["discovery", "teams", "home", from.location ?? "mine"], queryFn: () => api<{ data: Opp[] }>("/discovery/teams", { method: "POST", body: { radius_km: 20, page_size: 6, ...(from.location ? { location: from.location } : {}) } }) });
  const spend = useQuery({ queryKey: ["spend", {}], queryFn: () => api<S<"SpendOut">>("/settlements/me/spend") });
  // matches I'm in the squad for (including ones I created as captain and play in), soonest first
  const mine = useQuery({ queryKey: ["matches", "player", "upcoming"], queryFn: () => api<{ data: Match[] }>("/matches", { query: { role: "player", when: "upcoming" } }) });
  const h = q.data;
  // plus games I have said yes to that the captain has still to confirm, so an accepted invitation does not vanish
  const accepted = ((dash.data?.upcoming_matches ?? []) as Match[]).filter((m) => m.my_invitation_status === "accepted");
  const squadIds = new Set((mine.data?.data ?? []).map((m) => m.id));
  const myMatches = [...(mine.data?.data ?? []), ...accepted.filter((m) => !squadIds.has(m.id))].sort((a, b) => a.start_at.localeCompare(b.start_at));
  const nextMatch = myMatches[0];
  const fixture = ((h?.upcoming ?? []) as Fixture[])[0];
  const matchFirst = nextMatch && (!fixture || nextMatch.start_at <= fixture.start_at);
  const inIds = new Set(myMatches.map((m) => m.id));
  const nearby = (games.data?.data ?? []).filter((o) => !inIds.has(o.match_id));   // don't offer games I'm already in
  // invitations a captain sent me that I can still answer, soonest to expire first
  const invitations = ((dash.data?.pending_invitations ?? []) as Invitation[])
    .filter((i) => i.direction === "invite" && i.can_accept && i.player.id === user.id && new Date(i.expires_at).getTime() > Date.now())
    .sort((a, b) => a.expires_at.localeCompare(b.expires_at));
  const slot = ((dash.data?.availability_next_7_days ?? []) as Slot[]).filter((s) => s.status === "available" && new Date(s.end_at).getTime() > Date.now()).sort((a, b) => a.start_at.localeCompare(b.start_at))[0];
  // a squad of mine, or one I play in, that is still short: I can help fill it
  const oneShortOn = useOneShort().on;
  const hiring = myMatches.find((m) => m.viewer_relation === "manager" && m.composition.vacancies > 0);
  const helping = myMatches.find((m) => m.viewer_relation === "roster" && m.composition.vacancies > 0 && OPEN_TO_HELP.includes(m.match_status));
  const fill = hiring ?? helping;
  const fillTo = hiring ? `/match/${hiring.id}/players${oneShortOn ? "?way=one-short" : ""}` : helping ? `/match/${helping.id}/find` : "/find-players";
  const looking = (h?.teams_looking ?? []) as Array<S<"TeamDiscoverEntry">>;
  const place = from.mine ? (h?.city ?? user.city ?? null) : from.label;
  const heroPending = mine.data === undefined && mine.isPending;
  return (
    <Page>
      <Greeting name={h?.greeting_name ?? user.full_name} />
      {invitations.slice(0, 2).map((i) => <InvitationCard key={i.id} inv={i} />)}
      {heroPending ? <HeroSkeleton /> : matchFirst ? <NextGameCard m={nextMatch} /> : fixture ? <NextFixtureCard f={fixture} /> : null}
      <ReadyToPlayCard />
      <JoinRequestCards />
      <section aria-labelledby="near-title">
        <div className="mb-2 mt-6 flex items-baseline justify-between gap-3"><h2 id="near-title" className="d-h2">Games near you</h2>{nearby.length ? <TextAction to="/quick-match">View all</TextAction> : null}</div>
        {games.data === undefined ? (games.isError ? <LoadError what="games near you" onRetry={() => void games.refetch()} /> : <Skeleton className="h-44 !rounded-2xl" />)
          : nearby.length ? <Stagger className="flex flex-col gap-3">{nearby.slice(0, 3).map((o) => <Item key={o.match_id}><GameCard o={o} /></Item>)}</Stagger>
          : <NoGamesCard place={place} slot={slot} />}
        {nearby.length ? (
          <div className="mt-3"><SideAction to="/availability">{slot ? `Available ${dayPart(slot.start_at, slot.timezone)} · Update` : "Set availability"}</SideAction></div>
        ) : null}
      </section>
      <FeesRow spend={{ data: spend.data, isError: spend.isError, refetch: () => void spend.refetch() }} />
      <Link to={fillTo} aria-label={fill ? `Find a player: ${fill.composition.vacancies} short for ${fill.title}` : "Find a player"} className="d-card d-press mt-4 flex min-h-[62px] items-center gap-3 px-4 py-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--d-action)]"><SearchIcon size={18} /></span>
        <span className="min-w-0 flex-1"><span className="block truncate text-[1.0625rem] font-semibold">Find a player</span>{fill ? <span className="d-sub block truncate">{fill.composition.vacancies} short · {dayTime(fill.start_at, fill.timezone)}</span> : null}</span>
        <ArrowIcon size={20} className="shrink-0 text-[var(--d-action)]" />
      </Link>
      <PollPrompts onOpen={openPoll} />
      {h?.career_prompt ? <CareerInvite userId={user.id} role={h.primary_role} /> : null}
      {h?.starting_rating?.new_questions ? <CareerUpdate userId={user.id} role={h.starting_rating.career.role} rating={h.starting_rating.overall.rating} /> : null}
      {myMatches.length > (matchFirst ? 1 : 0) ? (
        <section aria-label="Your matches">
          <SectionTitle action={<TextAction to="/matches">View all</TextAction>}>Your matches</SectionTitle>
          <Stagger className="flex flex-col gap-3">{myMatches.filter((m) => !(matchFirst && m.id === nextMatch.id)).slice(0, 3).map((m) => <Item key={m.id}><MatchRow m={m} /></Item>)}</Stagger>
        </section>
      ) : null}
      <section className="mt-4 flex flex-col gap-3" aria-label="Your profile">
        <PhotoPrompt />
        <ProfilePrompt />
      </section>
      {looking.length ? (
        <section aria-label="Teams looking for players">
          <SectionTitle>Teams looking for players</SectionTitle>
          <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
            {looking.map((t) => (
              <Reveal key={t.team.id}><button type="button" onClick={() => nav(`/team/${t.team.id}`)} className="d-card d-press w-[70vw] max-w-56 shrink-0 p-4 text-left">
                <Avatar src={mediaUrl(t.team.logo)} name={t.team.team_name} size={44} />
                <span className="mt-3 block truncate text-[1.0625rem] font-semibold">{t.team.team_name}</span>
                <span className="d-sub block truncate">{[t.team.area, `${Math.round(t.distance_km)} km`, plural(t.member_count, "member")].filter(Boolean).join(" · ")}</span>
                {t.open_spots > 0 ? <span className="mt-2 inline-flex rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[0.8125rem] font-semibold text-[var(--d-action)]">{plural(t.open_spots, "open spot")}</span> : null}
              </button></Reveal>
            ))}
          </div>
        </section>
      ) : null}
    </Page>
  );
}
