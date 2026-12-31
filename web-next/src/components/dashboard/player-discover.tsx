/**
 * The discovery half of the Player home: the compact header, the search field, the four quick actions, "Games for
 * you", teams looking for players, players nearby and the player's own cricket card.
 *
 * Everything shown comes from the server: open games (POST /discovery/teams), teams (GET /home), players
 * (GET /players/nearby) and the rating card. Distances are the server's rounded figures; nobody's exact place or
 * contact details reach this screen. A section with nothing real to show is not drawn.
 */
import type { S } from "@cm/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link, useNavigate } from "react-router";

import { Block, Handoff, Line } from "@/components/fx/handoff";
import { type Format, formatLabel } from "@/components/match-bits";
import { LocationSheet, useSearchFrom, useToast } from "@/components/misc-bits";
import { styleLabel } from "@/components/player-bits";
import { Avatar, Skeleton, cx } from "@/components/ui";
import { api, errorCode, errorText, mediaUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { plural, roleLabel, rupees } from "@/lib/format";
import { badgeText, useUnread } from "@/lib/unread";

import { ArrowIcon, BadgeCheckIcon, BatBallIcon, BellIcon, BookmarkIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, PinIcon, RadarIcon, SearchIcon, ShareIcon, StumpsIcon, TeamIcon } from "./icons";
import { clockTime, firstName, LoadError, UserAvatar } from "./parts";

type Home = S<"HomeOut">;
type Opp = S<"OpportunityOut">;
type TeamEntry = S<"TeamDiscoverEntry">;
type Nearby = S<"NearbyPlayerOut">;
type Self = S<"PlayerSelfOut">;

export const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
export const dayKey = (d: Date | string | number, tz: string = TZ) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(d));
const weekday = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(new Date(iso));
/** "Today · 5:30 PM", "Tomorrow · 6:30 AM", otherwise "Sat, 2 Jan · 6:30 AM", in the match's own time zone. */
export function friendlyDay(iso: string, tz?: string | null) {
  const zone = tz || "Asia/Kolkata";
  const day = dayKey(iso, zone);
  const name = day === dayKey(Date.now(), zone) ? "Today" : day === dayKey(Date.now() + 86_400_000, zone) ? "Tomorrow"
    : new Intl.DateTimeFormat("en-IN", { timeZone: zone, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
  return `${name} · ${clockTime(iso, zone)}`;
}
const km = (n: number) => (n < 1 ? "Under 1 km" : `About ${Math.round(n)} km`);

/* ------------------------------------------------------------------ header */

/** The person's own photo, their name and where they play; notifications on the right. */
export function PlayerHeader() {
  const user = useAuth((s) => s.user)!;
  const nav = useNavigate();
  const unread = useUnread();
  const from = useSearchFrom();
  const [placeOpen, setPlaceOpen] = useState(false);
  return (
    <header className="flex items-center gap-3 pt-2">
      <button type="button" aria-label="Your profile" onClick={() => nav("/me")} className="d-press shrink-0 rounded-full"><UserAvatar src={user.profile_image} name={user.full_name} size={46} /></button>
      <div className="min-w-0 flex-1">
        <h1 className="d-h1 truncate">Hi, {firstName(user.full_name)}</h1>
        {/* where home, Find a game and Find a player search from */}
        <button type="button" onClick={() => setPlaceOpen(true)} aria-haspopup="dialog" className="-mb-2 -mt-1 flex min-h-9 max-w-full items-center gap-1 text-[0.875rem] text-[var(--d-ink-2)]">
          <PinIcon size={15} className="shrink-0" /><span className="truncate">{from.label}</span><ChevronDownIcon size={14} className="shrink-0" />
        </button>
      </div>
      <button type="button" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} onClick={() => nav("/notifications")}
        className="d-press relative grid size-11 shrink-0 place-items-center rounded-full bg-white text-[var(--d-ink)] shadow-[0_0_0_1px_rgb(36_27_23/0.06),0_1px_2px_rgb(36_27_23/0.05)]">
        <BellIcon size={22} />
        {unread > 0 ? <span data-testid="bell-count" className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--d-warm)] px-1.5 text-[11px] font-bold leading-none text-white ring-2 ring-bg">{badgeText(unread)}</span> : null}
      </button>
      <LocationSheet open={placeOpen} onClose={() => setPlaceOpen(false)} radius={false} />
    </header>
  );
}

/** One field for everything: it opens the search screen with what was typed (GET /search, POST /search/smart). */
export function SearchBar() {
  const nav = useNavigate();
  const [text, setText] = useState("");
  const label = "Search matches, teams, players or grounds";
  return (
    <form role="search" onSubmit={(e) => { e.preventDefault(); const v = text.trim(); nav(v ? `/search?q=${encodeURIComponent(v)}` : "/search"); }}
      className="mt-3 flex h-12 items-center gap-2.5 rounded-2xl bg-white pl-3.5 pr-1.5 shadow-[0_0_0_1px_rgb(36_27_23/0.07),0_1px_2px_rgb(36_27_23/0.04)] focus-within:shadow-[0_0_0_2px_var(--d-green)]">
      <SearchIcon size={20} className="shrink-0 text-[var(--d-ink-2)]" />
      <input type="search" value={text} onChange={(e) => setText(e.target.value)} aria-label={label} placeholder={label} enterKeyHint="search" autoComplete="off"
        className="h-full min-w-0 flex-1 text-ellipsis bg-transparent text-[1rem] outline-none placeholder:text-[0.9063rem] placeholder:text-[#8a837b]" />
      {text.trim() ? <button type="submit" aria-label="Search" className="d-press grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--d-green)] text-white"><ArrowIcon size={18} /></button> : null}
    </form>
  );
}

const ACTIONS: Array<{ to: string; label: string; icon: ReactNode }> = [
  { to: "/quick-match", label: "Find match", icon: <BatBallIcon size={24} /> },
  { to: "/teams?tab=nearby", label: "Join team", icon: <TeamIcon size={24} /> },
  { to: "/players", label: "Nearby players", icon: <RadarIcon size={24} /> },
  { to: "/grounds", label: "Find grounds", icon: <StumpsIcon size={24} /> },
];

export function QuickActions() {
  return (
    <nav aria-label="Quick actions" className="mt-4 grid grid-cols-4 gap-1.5">
      {ACTIONS.map((a) => (
        <Link key={a.to} to={a.to} className="d-press flex min-w-0 flex-col items-center gap-1.5 rounded-2xl pb-1 text-center">
          <span className="grid size-[54px] place-items-center rounded-[18px] bg-white text-[var(--d-green)] shadow-[0_0_0_1px_rgb(36_27_23/0.05),0_6px_16px_-10px_rgb(16_71_47/0.45)]">{a.icon}</span>
          <span className="max-w-full text-[0.7188rem] font-semibold leading-tight tracking-[-0.02em]">{a.label}</span>
        </Link>
      ))}
    </nav>
  );
}

export function Heading({ id, children, action, sub }: { id?: string; children: ReactNode; action?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-2 mt-7">
      <div className="flex min-h-8 items-center justify-between gap-3"><h2 id={id} className="d-h2">{children}</h2>{action}</div>
      {sub ? <p className="d-sub -mt-0.5">{sub}</p> : null}
    </div>
  );
}
export function ViewAll({ to, label }: { to: string; label: string }) {
  return <Link to={to} aria-label={label} className="d-press -my-2 inline-flex min-h-11 shrink-0 items-center gap-0.5 text-[0.875rem] font-semibold text-[var(--d-action)]">View all<ChevronRightIcon size={16} /></Link>;
}

/* ------------------------------------------------------------------ games for you */

type Filter = "for_you" | "today" | "weekend" | "nearby" | "urgent" | "saved";
const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "for_you", label: "For you" }, { key: "today", label: "Today" }, { key: "weekend", label: "Weekend" }, { key: "nearby", label: "Nearby" }, { key: "urgent", label: "Urgent" },
];
const NEAR_KM = 5;
const SOON_MS = 48 * 3_600_000;
const passes: Record<Filter, (o: Opp) => boolean> = {
  for_you: () => true,
  today: (o) => dayKey(o.start_at) === dayKey(Date.now()),
  weekend: (o) => ["Sat", "Sun"].includes(weekday(o.start_at)) && new Date(o.start_at).getTime() - Date.now() < 8 * 86_400_000,
  nearby: (o) => o.approx_distance_km <= NEAR_KM,
  urgent: (o) => new Date(o.start_at).getTime() - Date.now() < SOON_MS,
  saved: (o) => !!o.saved,
};
const needsOf = (o: Opp) => Object.entries(o.roles_needed ?? {}).filter(([, n]) => (n as number) > 0).map(([r]) => r);

/** The card's outer shape, shared by the real card and its loading placeholder. */
const GAME_CARD = "d-card flex w-[84vw] max-w-[318px] flex-col p-3.5";

/** Motion trial: "Games for you" while it loads, laid out as the real thing: the filter chips, then cards with the
 *  team badge, two lines, day, place, tags and the two buttons. */
function GamesSkeleton() {
  return (
    <div>
      <div className="ph-rail ph-chips !overflow-hidden !pb-2 !pt-0.5">{[84, 72, 110, 86].map((w, i) => <Block key={i} className="h-10 !rounded-full" style={{ width: w }} />)}</div>
      <div className="ph-rail !overflow-hidden">
        {[0, 1].map((i) => (
          <div key={i} className={GAME_CARD}>
            <div className="flex items-center gap-3">
              <Block className="size-[42px] shrink-0 !rounded-xl" />
              <div className="min-w-0 flex-1"><Line className="text-[0.9688rem] font-bold tracking-[-0.015em]" w="58%" /><Line className="d-sub !text-[0.8125rem]" w="78%" /></div>
              <span className="-mr-2 -mt-1 size-11 shrink-0" />
            </div>
            <Line className="mt-2.5 text-[1.0313rem] font-bold tracking-[-0.02em]" w="52%" />
            <Line className="d-sub mt-0.5" w="68%" />
            <div className="mt-2.5 flex flex-wrap gap-1.5">{[44, 104, 112, 96].map((w, j) => <span key={j} className="ph-tag !bg-transparent !p-0"><Block className="!rounded-md" style={{ width: w, height: "1.6875em" }} /></span>)}</div>
            <div className="mt-3 flex gap-2 pt-0.5"><Block className="min-h-[46px] flex-1 !rounded-xl" /><Block className="min-h-[46px] w-[78px] !rounded-[11px]" /></div>
          </div>
        ))}
      </div>
    </div>
  );
}

function GameCard({ o, myRole, busy, onJoin, onSave }: { o: Opp; myRole: string | null; busy: boolean; onJoin: () => void; onSave: () => void }) {
  const needs = needsOf(o);
  const mine = !!myRole && needs.includes(myRole);
  const team = o.team?.team_name ?? "Team";
  const asked = o.my_status === "pending" || o.my_status === "accepted";
  return (
    <article aria-label={`${o.title}, ${team}`} className={GAME_CARD}>
      <div className="flex items-center gap-3">
        <Avatar src={mediaUrl(o.team?.logo)} name={team} size={42} className="!rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.9688rem] font-bold tracking-[-0.015em]">{team}</p>
          <p className="d-sub truncate !text-[0.8125rem]">{o.title}</p>
        </div>
        <button type="button" aria-pressed={!!o.saved} aria-label={o.saved ? `Remove ${o.title} from saved` : `Save ${o.title}`} onClick={onSave}
          className={cx("d-press -mr-2 -mt-1 grid size-11 shrink-0 place-items-center rounded-full", o.saved ? "text-[var(--d-green)]" : "text-[var(--d-ink-2)]")}><BookmarkIcon size={21} filled={!!o.saved} /></button>
      </div>
      <p className="mt-2.5 text-[1.0313rem] font-bold tracking-[-0.02em]">{friendlyDay(o.start_at, o.timezone)}</p>
      <p className="d-sub mt-0.5 flex items-center gap-1.5"><PinIcon size={15} className="shrink-0" /><span className="truncate">{[o.venue_name ?? o.area ?? o.city, km(o.approx_distance_km)].filter(Boolean).join(" · ")}</span></p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <span className="ph-tag">{formatLabel(o.format as Format)}</span>
        {needs.length ? <span className="ph-tag" data-tone={mine ? "green" : undefined}>Needs {needs.map((r) => roleLabel(r).toLowerCase()).join(", ")}</span> : null}
        <span className="ph-tag">{o.per_head_fee_paise > 0 ? `${rupees(o.per_head_fee_paise)} per player` : "No fee"}</span>
        <span className="ph-tag" data-tone={o.vacancies <= 2 ? "warm" : undefined}>{o.vacancies <= 2 ? `${plural(o.vacancies, "place")} left` : `${o.vacancies} places open`}</span>
      </div>
      <div className="mt-3 flex gap-2 pt-0.5">
        {asked ? <span role="status" className="flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-soft)] text-[0.9375rem] font-semibold text-[var(--d-green)]"><CheckIcon size={18} strokeWidth={2.2} />Requested</span>
          : <button type="button" disabled={busy} onClick={onJoin} aria-label={`Request to join ${o.title}`} className="d-btn d-press !w-auto flex-1">Request to join</button>}
        <Link to={`/match/${o.match_id}`} aria-label={`Details: ${o.title}, ${team}`} className="d-btn-2 d-press !px-4">Details</Link>
      </div>
    </article>
  );
}

function EmptyGames({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="d-card flex items-start gap-3.5 p-4">
      <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[var(--accent-soft)] text-[var(--d-green)]"><BatBallIcon size={22} /></span>
      <div className="min-w-0 flex-1">
        <h3 className="text-[1rem] font-bold leading-snug tracking-[-0.015em]">{title}</h3>
        {body ? <p className="d-sub mt-0.5">{body}</p> : null}
        {children ? <div className="mt-2.5 flex flex-wrap gap-2">{children}</div> : null}
      </div>
    </div>
  );
}
const pill = "ph-chip d-press !min-h-11";

/**
 * Open games near the player, one fetch, filtered on the device. "For you" puts games that need the player's own
 * role first. `exclude` are games the player is already in. `ready` is false until the player's role is known, so the
 * cards are not drawn in one order and then shuffled. Availability is never offered here: it has its own strip.
 */
export function GamesForYou({ myRole, ready, exclude, place }: { myRole: string | null; ready: boolean; exclude: Set<string>; place: string | null }) {
  const from = useSearchFrom();
  const qc = useQueryClient();
  const { toast, node } = useToast();
  const [radius, setRadius] = useState<20 | 50>(20);
  const [filter, setFilter] = useState<Filter>("for_you");
  const key = ["discovery", "teams", "home", from.location ?? "mine", radius];
  const games = useQuery({
    queryKey: key, placeholderData: keepPreviousData,
    queryFn: () => api<{ data: Opp[] }>("/discovery/teams", { method: "POST", body: { radius_km: radius, page_size: 24, ...(from.location ? { location: from.location } : {}) } }),
  });
  const join = useMutation({
    mutationFn: (id: string) => api(`/matches/${id}/join-requests`, { method: "POST", body: {} }),
    onSuccess: () => { toast("Request sent. The captain will confirm your place."); for (const k of ["discovery", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] }); },
    onError: (e) => toast(errorText(e), "bad"),
  });
  const save = useMutation({
    mutationFn: (v: { id: string; on: boolean }) => api(`/matches/${v.id}/save`, { method: v.on ? "PUT" : "DELETE" }),
    onMutate: (v) => { qc.setQueryData<{ data: Opp[] }>(key, (old) => (old ? { ...old, data: old.data.map((o) => (o.match_id === v.id ? { ...o, saved: v.on } : o)) } : old)); },
    onError: (e) => { toast(errorText(e), "bad"); void qc.invalidateQueries({ queryKey: ["discovery"] }); },
  });
  const all = (games.data?.data ?? []).filter((o) => !exclude.has(o.match_id));
  const anySaved = all.some((o) => o.saved);
  const shownFilter: Filter = filter === "saved" && !anySaved ? "for_you" : filter;
  const list = all.filter(passes[shownFilter]);
  // "For you": games asking for my role first; the server's order (nearest, then soonest) is kept inside each group
  const ordered = shownFilter === "for_you" && myRole ? [...list].sort((a, b) => Number(needsOf(b).includes(myRole)) - Number(needsOf(a).includes(myRole))) : list;
  const where = place ?? "you";
  const showAll = <button type="button" onClick={() => setFilter("for_you")} className={pill}>Show all games</button>;
  const teams = <Link to="/teams?tab=nearby" className={pill}>Explore teams</Link>;
  return (
    <section aria-labelledby="games-title">
      <Heading id="games-title" action={all.length ? <ViewAll to="/quick-match" label="View all games" /> : null}>Games for you</Heading>
      {(games.data === undefined || !ready) && games.isError ? <LoadError what="games near you" onRetry={() => void games.refetch()} /> : (
        <Handoff ready={games.data !== undefined && ready} label="Loading games for you" before={<Skeleton className="h-[212px] !rounded-2xl" />} skeleton={<GamesSkeleton />}>
          {all.length ? (
            <div role="group" aria-label="Show" className="ph-rail ph-chips !pb-2 !pt-0.5">
              {FILTERS.map((f) => <button key={f.key} type="button" aria-pressed={shownFilter === f.key} onClick={() => setFilter(f.key)} className="ph-chip d-press">{f.label}</button>)}
              {anySaved ? <button type="button" aria-pressed={shownFilter === "saved"} onClick={() => setFilter("saved")} className="ph-chip d-press"><BookmarkIcon size={15} filled={shownFilter === "saved"} />Saved</button> : null}
            </div>
          ) : null}
          {ordered.length ? (
            <div key={shownFilter} className="ph-rail" aria-busy={games.isFetching}>
              {ordered.slice(0, 8).map((o) => <GameCard key={o.match_id} o={o} myRole={myRole} busy={join.isPending} onJoin={() => join.mutate(o.match_id)} onSave={() => save.mutate({ id: o.match_id, on: !o.saved })} />)}
              {all.length > 8 ? <Link to="/quick-match" className="d-card d-press grid w-32 place-items-center p-4 text-center text-[0.9375rem] font-semibold text-[var(--d-action)]"><span>View all<br />games</span></Link> : null}
            </div>
          ) : !all.length ? (
            <EmptyGames title={radius === 50 ? `No open games within 50 km of ${where}` : `No open games near ${where} yet`}
              body={radius === 50 ? "New games show here as soon as a captain opens one." : "Nothing open within 20 km right now."}>
              {radius === 20 ? <button type="button" disabled={games.isFetching} onClick={() => setRadius(50)} className={pill}>Search up to 50 km</button> : null}
              {teams}
            </EmptyGames>
          ) : shownFilter === "today" ? (
            <EmptyGames title="No games today" body="Nothing open near you for today.">
              {all.some(passes.weekend) ? <button type="button" onClick={() => setFilter("weekend")} className={pill}>See the weekend</button> : null}{showAll}
            </EmptyGames>
          ) : shownFilter === "weekend" ? <EmptyGames title="Nothing open this weekend yet">{showAll}{teams}</EmptyGames>
            : shownFilter === "nearby" ? <EmptyGames title={`Nothing within ${NEAR_KM} km`} body={`There are open games a little further out, up to ${radius} km.`}>{showAll}</EmptyGames>
            : <EmptyGames title="Nothing starting in the next two days">{showAll}</EmptyGames>}
        </Handoff>
      )}
      {node}
    </section>
  );
}

/* ------------------------------------------------------------------ teams */

/** Teams with open places nearby, and the player's own "I want a regular team" switch (shown to captains). */
export function TeamsSection({ teams, looking }: { teams: TeamEntry[]; looking: boolean }) {
  const qc = useQueryClient();
  const { toast, node } = useToast();
  const [wants, setWants] = useState<boolean | null>(null);
  const on = wants ?? looking;
  const ask = useMutation({
    mutationFn: (id: string) => api(`/teams/${id}/join-requests`, { method: "POST" }),
    onSuccess: () => { toast("Request sent to the captain."); void qc.invalidateQueries({ queryKey: ["home"] }); },
    onError: (e) => toast(errorText(e), "bad"),
  });
  const flag = useMutation({
    mutationFn: (v: boolean) => api("/players/me/looking-for-team", { method: "PUT", body: { on: v } }),
    onMutate: (v) => setWants(v),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["home"] }),
    onError: (e) => { setWants(null); toast(errorCode(e) === "PLAYER_PROFILE_MISSING" ? "Finish your player profile first." : errorText(e), "bad"); },
  });
  return (
    <section aria-labelledby="teams-title">
      <Heading id="teams-title" action={<ViewAll to="/teams?tab=nearby" label="View all teams" />}>{teams.length ? "Teams looking for players" : "Join a team"}</Heading>
      {teams.length ? (
        <div className="ph-rail">
          {teams.map((t) => {
            const roles = Object.entries(t.open_roles ?? {}).filter(([, n]) => (n as number) > 0).map(([r]) => roleLabel(r).toLowerCase());
            const state = t.my_membership;
            return (
              <article key={t.team.id} aria-label={t.team.team_name} className="d-card flex w-[68vw] max-w-[248px] flex-col p-3.5">
                <Link to={`/team/${t.team.id}`} className="d-press flex items-center gap-3">
                  <Avatar src={mediaUrl(t.team.logo)} name={t.team.team_name} size={44} className="!rounded-xl" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.9688rem] font-bold tracking-[-0.015em]">{t.team.team_name}</span>
                    <span className="d-sub block truncate !text-[0.8125rem]">{[t.team.area ?? t.team.city, km(t.distance_km)].filter(Boolean).join(" · ")}</span>
                  </span>
                </Link>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {t.open_spots > 0 ? <span className="ph-tag" data-tone="green">{plural(t.open_spots, "open place")}</span> : null}
                  {roles.length ? <span className="ph-tag">Needs {roles.join(", ")}</span> : null}
                  <span className="ph-tag">{plural(t.member_count, "member")}</span>
                </div>
                {t.next_open_match_at ? <p className="d-sub mt-2 truncate !text-[0.8125rem]">Next game {friendlyDay(t.next_open_match_at)}</p> : null}
                <div className="mt-auto pt-3">
                  {state === "member" ? <Link to={`/team/${t.team.id}`} className="d-btn-2 d-press">Your team</Link>
                    : state === "requested" ? <span role="status" className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-soft)] text-[0.9375rem] font-semibold text-[var(--d-green)]"><CheckIcon size={18} strokeWidth={2.2} />Requested</span>
                    : state === "invited" ? <Link to="/teams" className="d-btn d-press">See invitation</Link>
                    : <button type="button" disabled={ask.isPending} onClick={() => ask.mutate(t.team.id)} aria-label={`Ask to join ${t.team.team_name}`} className="d-btn-2 d-press w-full">Ask to join</button>}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
      <button type="button" role="switch" aria-checked={on} disabled={flag.isPending} onClick={() => flag.mutate(!on)} className={cx("d-card d-press flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-left", teams.length ? "mt-1" : "")}>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.9375rem] font-semibold">Looking for a regular team</span>
          <span className="d-sub block !text-[0.8125rem]">{on ? "On. Captains browsing players see it on your card." : "Switch on and captains browsing players will see it."}</span>
        </span>
        <span aria-hidden className={cx("relative h-7 w-12 shrink-0 rounded-full transition-colors", on ? "bg-[var(--d-green)]" : "bg-[#d3d0c9]")}><span className={cx("absolute top-0.5 size-6 rounded-full bg-white shadow transition-transform", on ? "translate-x-[22px]" : "translate-x-0.5")} /></span>
      </button>
      {node}
    </section>
  );
}

/* ------------------------------------------------------------------ players nearby */

const ROLE_CHIPS: Array<{ v: string; l: string }> = [{ v: "", l: "All" }, { v: "batsman", l: "Batters" }, { v: "bowler", l: "Bowlers" }, { v: "all_rounder", l: "All-rounders" }, { v: "wicketkeeper", l: "Keepers" }];

/** Players who live nearby. Rounded distance only: no map point, no number, no way to message from here. */
export function NearbyPlayers() {
  const me = useAuth((s) => s.user)!.id;
  const from = useSearchFrom();
  const [role, setRole] = useState("");
  const q = useQuery({
    queryKey: ["players", "nearby", "home", from.location ?? "mine"], staleTime: 300_000, retry: false,
    queryFn: () => api<Nearby[]>("/players/nearby", { query: { radius_km: 20, sort: "distance", lat: from.location?.lat, lng: from.location?.lng } }),
  });
  const everyone = (q.data ?? []).filter((p) => p.user.id !== me);
  if (!everyone.length) return null; // nobody nearby yet (or no place set): nothing to show, so nothing is drawn
  const list = everyone.filter((p) => !role || p.primary_role === role || (p.secondary_roles ?? []).includes(role));
  return (
    <section aria-labelledby="near-players-title">
      <Heading id="near-players-title" action={<ViewAll to="/players" label="View all players" />}>Players near you</Heading>
      <div role="group" aria-label="Role" className="ph-rail ph-chips !pb-2 !pt-0.5">
        {ROLE_CHIPS.map((r) => <button key={r.v} type="button" aria-pressed={role === r.v} onClick={() => setRole(r.v)} className="ph-chip d-press">{r.l}</button>)}
      </div>
      {list.length ? (
        <div className="ph-rail">
          {list.slice(0, 12).map((p) => (
            <Link key={p.user.id} to={`/player/${p.user.id}`} className="d-card d-press flex w-[136px] flex-col items-center px-2.5 py-3.5 text-center">
              <Avatar src={mediaUrl(p.user.profile_image)} name={p.user.full_name} size={56} />
              <span className="mt-2 block max-w-full truncate text-[0.9063rem] font-bold tracking-[-0.015em]">{p.user.full_name}</span>
              <span className="d-sub block max-w-full truncate !text-[0.8125rem]">{p.primary_role ? roleLabel(p.primary_role) : "Player"}</span>
              <span className="d-sub block !text-[0.8125rem]">{km(p.distance_km)}</span>
              {p.available_this_week ? <span className="ph-tag mt-1.5" data-tone="green">Free this week</span> : null}
            </Link>
          ))}
        </div>
      ) : <p className="d-sub px-0.5 pb-2">No {ROLE_CHIPS.find((r) => r.v === role)?.l.toLowerCase()} within 20 km yet.</p>}
    </section>
  );
}

/* ------------------------------------------------------------------ the player's own card */

/**
 * The player's cricket identity in one look. The rating says where it comes from: "Verified" only when verified
 * matches stand behind it; numbers the player typed in themselves are always labelled "Self-rated".
 */
export function IdentityCard({ home }: { home: Home }) {
  const user = useAuth((s) => s.user)!;
  const { toast, node } = useToast();
  const prof = useQuery({ queryKey: ["player", "me"], queryFn: () => api<Self>("/players/me"), retry: (n, e) => errorCode(e) !== "NOT_FOUND" && n < 2 }).data;
  const card = home.rating_card;
  if (card?.overall == null && !home.verified_matches) return null; // nothing to show yet: the prompts below build it
  const verified = (card?.verified_matches ?? home.verified_matches) > 0;
  const voters = (card?.captains ?? 0) + (card?.teammates ?? 0);
  const source = verified ? `Verified · ${plural(card?.verified_matches ?? home.verified_matches, "match", "matches")}` : voters > 0 ? `Rated by ${plural(voters, "captain or teammate", "captains and teammates")}` : "Self-rated · not verified";
  const facts = [home.primary_role ? roleLabel(home.primary_role) : null, styleLabel(prof?.batting_style), styleLabel(prof?.bowling_style)].filter(Boolean).join(" · ");
  const url = `${window.location.origin}/player/${user.id}`;
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: `${user.full_name} on OneShort`, url });
      else { await navigator.clipboard.writeText(url); toast("Profile link copied."); }
    } catch { /* the share sheet was closed */ }
  };
  return (
    <section aria-label="Your cricket card" className="d-card p-4">
      <div className="flex items-center gap-3.5">
        <UserAvatar src={user.profile_image} name={user.full_name} size={52} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[1.0313rem] font-bold tracking-[-0.02em]">{user.full_name}</p>
          {facts ? <p className="d-sub truncate">{facts}</p> : null}
          {home.rank_city && home.city ? <p className="d-sub truncate !text-[0.8125rem]">No. {home.rank_city} in {home.city}</p> : null}
        </div>
        {card?.overall != null ? (
          <div className="shrink-0 text-right">
            <p className="text-[1.625rem] font-bold leading-none tracking-[-0.03em] tabular-nums">{card.overall.toFixed(1)}<span className="text-[0.8125rem] font-semibold text-[var(--d-ink-2)]"> / 10</span></p>
          </div>
        ) : null}
      </div>
      <p className="mt-3 flex items-center gap-1.5"><span className="ph-tag" data-tone={verified ? "green" : undefined}>{verified ? <BadgeCheckIcon size={14} /> : null}{source}</span></p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Link to={`/player/${user.id}`} className="d-btn-2 d-press">View profile</Link>
        <button type="button" onClick={() => void share()} className="d-btn-2 d-press"><ShareIcon size={18} />Share</button>
      </div>
      {node}
    </section>
  );
}
