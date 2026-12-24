/**
 * Team profile: one team, three tabs on one address.
 *   Overview  the next match (with that match's own places), the team record in one strip, CricHeroes
 *   Players   who is in the team by role, the members, join requests and the invite link (captains)
 *   Results   win rate and the record, where the numbers come from, recent form and recorded results
 * /team/:id, /team/:id?tab=players and /team/:id?tab=results, so the phone's back button steps between tabs.
 *
 * What each person may do is decided by the server; this screen only shows the choices the server allows.
 * Team size is the number of active members. A match's "5 of 12 joined" belongs to that match and is never
 * worked out from the team's size. See docs/TEAM_MEMBERSHIP_RULES.md and docs/TEAM_STATISTICS_METHODOLOGY.md.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { uploadImage } from "@/components/account-bits";
import { ArrowIcon, CalendarIcon, PlusIcon } from "@/components/dashboard/icons";
import { ChevronRightIcon, CopyIcon, MessageIcon } from "@/components/fees/art";
import { PlayerAvatar } from "@/components/leaderboard/parts";
import { ArrowUpRightIcon, LinkIcon, PencilIcon, ShareOutIcon, UserSearchIcon } from "@/components/matches/art";
import { Flash, roleName } from "@/components/matches/parts";
import { Sheet } from "@/components/money-bits";
import { Page } from "@/components/motion";
import { CropSheet } from "@/components/profile/crop";
import { CATEGORIES, CATEGORY_LABEL, FORMATS, FORMAT_LABEL, ratingText } from "@/components/team-bits";
import { RecordSheet, ResultFlow, useAwaiting, useTeamRecord } from "@/components/team-record";
import { CameraIcon, ExternalIcon, InfoIcon, LeaveIcon, TeamLogo, UserPlusIcon } from "@/components/teams/art";
import {
  type Dash, type Member, type Tab, type TeamOut, CaptainCard, Heading, HistoryRows, MatchRow, NextMatchCard, NoResults, RecentForm, RecordCard, RecordStrip, ResultRow,
  TABS, TeamHeader, TeamHero, TeamPlayerRow, TeamRoles, TeamSkeleton, TeamTabs, linkCls, people, shortDay, teamKind, teamPlace,
} from "@/components/teams/parts";
import { cx } from "@/components/ui";
import { ApiError, api, errorText, mediaUrl } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";

type Fixture = S<"FixtureOut">;
type Update = S<"TeamUpdateIn">;
type Note = { tone: "ok" | "bad"; text: string } | null;
type SheetName = null | "share" | "invite" | "edit" | "record" | "leave";

/** Plain words for what can go wrong on this screen. Anything else falls back to the server's own sentence. */
const ERRORS: Record<string, string> = {
  TEAM_NOT_FOUND: "This team is no longer available.",
  ALREADY_MEMBER: "You're already part of this team.",
  CAPTAIN_CANNOT_LEAVE: "The captain can't leave the team.",
  NOT_TEAM_MANAGER: "Only the captain or a co-captain can do that.",
  NETWORK: "We couldn't reach OneShort. Check your connection and try again.",
};
const plain = (e: unknown) => (e instanceof ApiError && ERRORS[e.code] ? ERRORS[e.code]! : errorText(e));

export default function TeamScreen() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const me = useAuth((s) => s.user);
  const reloadMe = useAuth((s) => s.reload);
  const [sp, setSp] = useSearchParams();
  const raw = sp.get("tab");
  const tab: Tab = TABS.includes(raw as Tab) ? (raw as Tab) : "overview";
  const setTab = (t: Tab) => { const next = new URLSearchParams(sp); if (t === "overview") next.delete("tab"); else next.set("tab", t); setSp(next); };

  const dash = useQuery({ queryKey: ["team", id, "dashboard"], queryFn: () => api<Dash>(`/teams/${id}/dashboard`), enabled: !!id });
  const team = useQuery({ queryKey: ["team", id], queryFn: () => api<TeamOut>(`/teams/${id}`), enabled: !!id });
  const record = useTeamRecord(id);
  const waiting = useAwaiting(!!record.data?.awaiting);
  const myRole = dash.data?.my_membership;
  // a new co-captain's captain tools switch on as soon as they open the team
  useEffect(() => { if (myRole === "admin" && me && !isCaptain(me)) void reloadMe(); }, [myRole, me, reloadMe]);

  const [flash, setFlash] = useState<Note>(null);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [focus, setFocus] = useState<Member | null>(null);
  const [asking, setAsking] = useState<S<"AwaitingResultOut"> | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["team", id] }); void qc.invalidateQueries({ queryKey: ["teams"] }); };
  const act = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; ok?: string; then?: () => void }) => run(),
    onSuccess: (_, v) => { refresh(); void reloadMe(); setFocus(null); setSheet(null); setFlash(v.ok ? { tone: "ok", text: v.ok } : null); v.then?.(); },
    onError: (e) => { setFocus(null); setSheet(null); setFlash({ tone: "bad", text: plain(e) }); refresh(); },
  });
  const run = (fn: () => Promise<unknown>, ok?: string, then?: () => void) => act.mutate({ run: fn, ok, then });

  const frame = (body: ReactNode, onShare?: () => void) => <Page className="dash font-ui flex flex-col gap-4 pb-10"><TeamHeader onShare={onShare} />{body}</Page>;
  if (dash.isPending) return frame(<TeamSkeleton />);
  if (dash.isError) {
    const gone = dash.error instanceof ApiError && dash.error.status === 404;
    return frame(
      <div role="alert" className="d-card flex flex-col items-start gap-3 p-4">
        <h2 className="d-serif text-[1.375rem] font-semibold">{gone ? "This team is no longer available." : "We couldn't load the team. Please try again."}</h2>
        {gone ? <Link to="/teams" className="d-btn d-press">See teams</Link> : <button type="button" className="d-btn d-press" onClick={() => void dash.refetch()}>Try again</button>}
      </div>,
    );
  }

  const d = dash.data;
  const t = team.data;
  const manages = d.can_manage;
  const active = d.roster.filter((m) => m.member_status === "active");
  const invited = d.roster.filter((m) => m.member_status === "invited");
  const coCaptains = active.filter((m) => m.member_role === "admin" || m.member_role === "moderator");
  const inTeam = manages || ["captain", "admin", "moderator", "member"].includes(d.my_membership ?? "");
  const matches = t?.upcoming_matches ?? [];   // people in the team: all scheduled; others: only matches opened to outside players
  const next = matches[0];
  const rec = record.data;
  const total = rec?.total;
  const results = rec?.recent ?? [];
  const firstWaiting = (waiting.data ?? []).find((w) => w.team_id === id);
  const kind = teamKind(t?.category, t?.preferred_formats);
  const needsAction = d.awaiting_action.filter((f) => f.actions.length);

  return frame(
    <>
      <TeamHero team={d.team} kind={kind} />
      <CaptainCard captain={d.captain} coCaptains={coCaptains} />
      {flash ? <Flash tone={flash.tone} onClose={() => setFlash(null)}>{flash.text}</Flash> : null}

      {/* joining: one clear state for people who are not in the team yet */}
      {!manages && d.my_membership === "invited" ? (
        <section aria-label="Team invitation" className="d-card flex flex-col gap-3 p-4">
          <p className="text-[1.0625rem] font-semibold">{d.captain.full_name} invited you to {d.team.team_name}.</p>
          <div className="grid grid-cols-[1fr_auto] gap-2.5">
            <button type="button" className="d-btn d-press" disabled={act.isPending} onClick={() => run(() => api(`/teams/${id}/membership/accept`, { method: "POST" }), "Welcome to the team!")}>Accept invitation</button>
            <button type="button" className="d-btn-2 px-5" disabled={act.isPending} onClick={() => run(() => api(`/teams/${id}/membership/decline`, { method: "POST" }), "Invitation declined.")}>Decline</button>
          </div>
        </section>
      ) : null}
      {!manages && !d.my_membership ? <button type="button" className="d-btn d-press" disabled={act.isPending} onClick={() => run(() => api(`/teams/${id}/join-requests`, { method: "POST" }), "Request sent. Your request is with the captain.")}><UserPlusIcon size={20} />{act.isPending ? "Sending…" : "Ask to join this team"}</button> : null}
      {d.my_membership === "requested" ? <p role="status" className="rounded-[12px] bg-[#fff0c8] px-4 py-3 text-[1rem] font-semibold text-[#895511]">Your request is with the captain.</p> : null}

      <TeamTabs value={tab} onChange={setTab} players={active.length} />

      {tab === "overview" ? (
        <div id="team-panel-overview" role="tabpanel" aria-labelledby="team-tab-overview" className="flex flex-col gap-5">
          {manages ? (
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Manage team">
              <Link to={`/match/new?team=${d.team.id}`} className="d-btn-2 d-press !min-h-[64px] flex-col !gap-1 whitespace-nowrap !px-1 !text-[0.875rem]"><CalendarIcon size={20} />New match</Link>
              <Link to={next && next.vacancies > 0 ? `/match/${next.id}/players` : "/find-players"} className="d-btn-2 d-press !min-h-[64px] flex-col !gap-1 whitespace-nowrap !px-1 !text-[0.875rem]"><UserSearchIcon size={20} />Find players</Link>
              <button type="button" className="d-btn-2 d-press !min-h-[64px] flex-col !gap-1 whitespace-nowrap !px-1 !text-[0.875rem]" onClick={() => setSheet("edit")}><PencilIcon size={20} />Edit team</button>
            </div>
          ) : null}

          {manages && d.join_requests.length ? (
            <button type="button" onClick={() => setTab("players")} className="d-press flex min-h-[52px] items-center gap-3 rounded-[12px] bg-[#fff0c8] px-4 text-left text-[1rem] font-semibold text-[#895511]">
              <UserPlusIcon size={20} /><span className="flex-1">{d.join_requests.length === 1 ? "1 player wants to join" : `${d.join_requests.length} players want to join`}</span><span className="underline underline-offset-2">Review</span>
            </button>
          ) : null}

          {needsAction.length ? (
            <section className="flex flex-col gap-2.5"><Heading>Needs action</Heading><ul className="d-card divide-y divide-[var(--d-line)] px-4">{needsAction.map((f) => <FixtureRow key={f.id} f={f} me={d.team.id} />)}</ul></section>
          ) : null}

          <section className="flex flex-col gap-2.5">
            {next ? (
              <>
                <Heading action={matches.length + d.upcoming.length > 1 ? <Link to="/matches" className={linkCls}>All matches<ArrowIcon size={18} /></Link> : null}>Next match</Heading>
                <NextMatchCard m={next}>
                  {manages && next.vacancies > 0 ? <Link to={`/match/${next.id}/players`} className="d-btn-2 d-press"><UserSearchIcon size={18} />Find players for this match</Link> : null}
                  {!inTeam ? <p className="d-sub text-center">{next.vacancies > 0 ? "This team is looking for players. Open the match to ask for a spot." : "All spots are taken for this match."}</p> : null}
                </NextMatchCard>
                {matches.length > 1 || d.upcoming.length ? (
                  <ul aria-label="More matches" className="d-card divide-y divide-[var(--d-line)] px-4">
                    {matches.slice(1).map((m) => <MatchRow key={m.id} m={m} />)}
                    {d.upcoming.slice(0, 3).map((f) => <FixtureRow key={f.id} f={f} me={d.team.id} />)}
                  </ul>
                ) : null}
              </>
            ) : d.upcoming.length ? (
              <>
                <Heading>Upcoming fixtures</Heading>
                <ul className="d-card divide-y divide-[var(--d-line)] px-4">{d.upcoming.slice(0, 3).map((f) => <FixtureRow key={f.id} f={f} me={d.team.id} />)}</ul>
              </>
            ) : (
              <>
                <Heading>Next match</Heading>
                <div className="d-card flex flex-col items-start gap-3 p-4">
                  <p className="text-[1.0625rem]">{manages ? "No matches scheduled yet." : "No upcoming matches yet."}</p>
                  {manages ? <Link to={`/match/new?team=${d.team.id}`} className="d-btn d-press"><PlusIcon size={20} />Create a match</Link> : null}
                </div>
              </>
            )}
          </section>

          <section aria-label="Team record" className="flex flex-col gap-2.5">
            <Heading action={total?.played ? <button type="button" className={linkCls} onClick={() => setTab("results")}>See results<ArrowIcon size={18} /></button> : null}>Team record</Heading>
            {record.isPending ? <div className="skeleton h-[92px] animate-pulse rounded-[16px] bg-[#ece6dd] motion-reduce:animate-none" />
              : total?.played ? <RecordStrip t={total} />
              : (
                <div className="d-card flex flex-col items-start gap-3 p-4">
                  <p className="text-[1.0625rem]">No matches played yet.</p>
                  {rec?.can_manage ? <button type="button" className="d-btn-2 d-press px-4" onClick={() => setSheet("record")}><PlusIcon size={18} />Add the team's record so far</button> : null}
                </div>
              )}
            {manages && rec?.awaiting ? <AwaitingButton n={rec.awaiting} disabled={!firstWaiting} onClick={() => setAsking(firstWaiting ?? null)} /> : null}
          </section>

          {d.team.rating || d.rank_city || d.streak ? (
            <Link to="/about-ratings" className="d-card d-press flex min-h-[56px] items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1 text-[1rem]">
                {d.team.rating ? <>Team rating <b className="font-semibold">{ratingText(d.team.rating)}</b></> : "Team standing"}
                {d.rank_city ? <span className="d-sub"> · #{d.rank_city} in {d.team.city ? teamPlace(null, d.team.city) : "the city"}</span> : null}
                {d.streak ? <span className="d-sub"> · streak {d.streak}</span> : null}
              </span>
              <span className="shrink-0 text-[0.9375rem] font-semibold text-[var(--d-action)]">How ratings work</span>
            </Link>
          ) : null}
          {d.includes_demo_data ? <p className="d-sub">Some results on this team are demo data.</p> : null}

          {d.description ? <section className="flex flex-col gap-1.5"><Heading>About</Heading><p className="whitespace-pre-line text-[1rem] text-[var(--d-ink-2)] [overflow-wrap:anywhere]">{d.description}</p></section> : null}

          {d.cricheroes_team_url ? (
            <a href={d.cricheroes_team_url} target="_blank" rel="noreferrer noopener" className="d-card d-press flex min-h-[56px] items-center gap-3 px-4 text-[1.0625rem]">
              <ExternalIcon size={22} className="shrink-0" /><span className="flex-1">View team on CricHeroes</span><ArrowUpRightIcon size={18} className="shrink-0" /><span className="sr-only">Opens cricheroes.com in a new tab</span>
            </a>
          ) : manages ? (
            <button type="button" onClick={() => setSheet("edit")} className="d-card d-press flex min-h-[56px] items-center gap-3 px-4 text-left text-[1.0625rem] text-[var(--d-action)]"><LinkIcon size={22} className="shrink-0" /><span className="flex-1 font-semibold">Add CricHeroes profile</span></button>
          ) : null}
        </div>
      ) : null}

      {tab === "players" ? (
        <div id="team-panel-players" role="tabpanel" aria-labelledby="team-tab-players" className="flex flex-col gap-5">
          {manages ? <button type="button" className="d-btn d-press" onClick={() => setSheet("invite")}><UserPlusIcon size={20} />Invite players</button> : null}

          {manages && d.join_requests.length ? (
            <section aria-label="Join requests" className="flex flex-col gap-2.5">
              <Heading>Join requests ({d.join_requests.length})</Heading>
              <ul className="flex flex-col gap-2.5">
                {d.join_requests.map((m) => (
                  <li key={m.user.id} className="d-card flex flex-col gap-3 p-4">
                    <button type="button" onClick={() => nav(`/player/${m.user.id}`)} aria-label={`${m.user.full_name}. View profile`} className="flex items-center gap-3.5 text-left">
                      <PlayerAvatar src={m.user.profile_image} name={m.user.full_name} size={44} />
                      <span className="min-w-0 flex-1"><span className="block text-[1.0625rem] font-semibold leading-tight [overflow-wrap:anywhere]">{m.user.full_name}</span><span className="d-sub block">{[roleName(m.primary_role) ?? "Player", m.user.city ? teamPlace(null, m.user.city) : null].filter(Boolean).join(" · ")}</span></span>
                      <ChevronRightIcon size={20} className="shrink-0" />
                    </button>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button type="button" className="d-btn d-press !min-h-[46px]" disabled={act.isPending} aria-label={`Approve ${m.user.full_name}`} onClick={() => run(() => api(`/teams/${id}/join-requests/${m.user.id}/approve`, { method: "POST" }), `${m.user.full_name} added to the team.`)}>Approve</button>
                      <button type="button" className="d-btn-2 d-press" disabled={act.isPending} aria-label={`Decline ${m.user.full_name}`} onClick={() => run(() => api(`/teams/${id}/join-requests/${m.user.id}/decline`, { method: "POST" }), "Request declined.")}>Decline</button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-label="Team players" className="d-card px-4 pb-1 pt-4">
            <h2 className="d-serif text-[1.625rem] font-semibold leading-tight">{people(active.length)}</h2>
            <p className="d-sub mt-1">{active.length === 1 ? (manages ? "Invite players to build your team." : "Only the captain so far.") : "Everyone in the team. Each match has its own squad."}</p>
            <TeamRoles members={active} />
          </section>

          <ul aria-label="Players" className="d-card divide-y divide-[var(--d-line)] px-4">
            {active.map((m) => (
              <TeamPlayerRow key={m.user.id} m={m} you={m.user.id === me?.id} onOpen={() => nav(m.member_role === "captain" ? `/captain/${m.user.id}` : `/player/${m.user.id}`)}
                onManage={manages && m.member_role !== "captain" && m.user.id !== me?.id ? () => setFocus(m) : undefined} />
            ))}
          </ul>

          {invited.length ? (
            <section className="flex flex-col gap-2.5">
              <Heading>Invited ({invited.length})</Heading>
              <ul aria-label="Invited players" className="d-card divide-y divide-[var(--d-line)] px-4">
                {invited.map((m) => <TeamPlayerRow key={m.user.id} m={m} you={false} note="Hasn't answered yet" onOpen={() => nav(`/player/${m.user.id}`)} onManage={manages ? () => setFocus(m) : undefined} />)}
              </ul>
            </section>
          ) : null}

          {inTeam && d.my_membership && d.my_membership !== "captain" ? <button type="button" className="mx-auto flex min-h-11 items-center gap-2 text-[1rem] font-semibold text-[#b42318]" onClick={() => setSheet("leave")}><LeaveIcon size={18} />Leave team</button> : null}
        </div>
      ) : null}

      {tab === "results" ? (
        <div id="team-panel-results" role="tabpanel" aria-labelledby="team-tab-results" className="flex flex-col gap-5">
          <section aria-label="Team record" className="flex flex-col gap-2.5">
            <Heading action={rec?.can_manage ? <button type="button" className={linkCls} onClick={() => setSheet("record")}><PencilIcon size={16} />{rec.before ? "Edit record" : "Add record"}</button> : null}>Team record</Heading>
            {record.isPending ? <div className="skeleton h-64 animate-pulse rounded-[16px] bg-[#ece6dd] motion-reduce:animate-none" />
              : record.isError ? <div role="alert" className="d-card flex flex-col items-start gap-3 p-4"><p className="text-[1.0625rem]">We couldn't load the team record.</p><button type="button" className="d-btn-2 px-5" onClick={() => void record.refetch()}>Try again</button></div>
              : total?.played ? <RecordCard t={total}><HistoryRows before={rec!.before} here={rec!.on_oneshort} /></RecordCard>
              : <div className="d-card p-4"><p className="text-[1.0625rem]">No matches played yet.</p>{rec?.can_manage ? <p className="d-sub mt-1">Add {d.team.team_name}'s record from before OneShort. Results you record here are added on top.</p> : null}</div>}
            {manages && rec?.awaiting ? <AwaitingButton n={rec.awaiting} disabled={!firstWaiting} onClick={() => setAsking(firstWaiting ?? null)} /> : null}
          </section>

          {results.length ? <RecentForm results={results} /> : null}

          {results.length ? (
            <section className="flex flex-col gap-2.5">
              <Heading>Results on OneShort</Heading>
              <ul aria-label="Results" className="d-card divide-y divide-[var(--d-line)] px-4">
                {results.map((r, i) => <ResultRow key={r.match_id ?? r.fixture_id ?? i} r={r} onOpen={r.match_id ? () => nav(`/match/${r.match_id}`) : undefined} />)}
              </ul>
              {rec && rec.on_oneshort.played > results.length ? <p className="d-sub">Showing the latest {results.length} of {rec.on_oneshort.played} results.</p> : null}
            </section>
          ) : rec ? (
            <NoResults title="No results here yet" body={total?.played ? "Your first OneShort result will appear here." : "Your first match result will appear here."} />
          ) : null}

          {d.contributions.length ? (
            <section className="flex flex-col gap-2.5">
              <Heading>Player contributions</Heading>
              <ul className="d-card divide-y divide-[var(--d-line)] px-4">
                {d.contributions.map((c) => (
                  <li key={c.user.id}><Link to={`/player/${c.user.id}`} className="d-press flex min-h-[64px] items-center gap-3.5 py-2">
                    <PlayerAvatar src={c.user.profile_image} name={c.user.full_name} size={44} />
                    <span className="min-w-0 flex-1"><span className="block text-[1.0625rem] font-semibold leading-tight [overflow-wrap:anywhere]">{c.user.full_name}</span><span className="d-sub block">{c.matches} {c.matches === 1 ? "match" : "matches"} · {c.runs} runs · {c.wickets} {c.wickets === 1 ? "wicket" : "wickets"} · {c.catches} {c.catches === 1 ? "catch" : "catches"}</span></span>
                    {c.impact != null ? <span className="shrink-0 text-right"><span className="d-serif block text-[1.25rem] font-semibold leading-none">{c.impact.toFixed(1)}</span><span className="d-sub block !text-[0.8125rem]">impact</span></span> : null}
                  </Link></li>
                ))}
              </ul>
            </section>
          ) : null}

          {d.head_to_head.length ? (
            <section className="flex flex-col gap-2.5">
              <Heading>Rivalries</Heading>
              <ul className="d-card divide-y divide-[var(--d-line)] px-4">
                {d.head_to_head.map((h) => (
                  <li key={h.team_b.id}><Link to={`/team/${h.team_b.id}`} className="d-press flex min-h-[64px] items-center gap-3.5 py-2">
                    <TeamLogo team={h.team_b} size={42} />
                    <span className="min-w-0 flex-1"><span className="block text-[1.0625rem] font-semibold leading-tight [overflow-wrap:anywhere]">vs {h.team_b.team_name}</span><span className="d-sub block">{h.played} {h.played === 1 ? "game" : "games"} · won {h.a_wins} · lost {h.b_wins}{h.tied ? ` · tied ${h.tied}` : ""}</span></span>
                    <ChevronRightIcon size={20} className="shrink-0" />
                  </Link></li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      <MemberSheet focus={focus} onClose={() => setFocus(null)} busy={act.isPending} teamName={d.team.team_name} captain={d.my_membership === "captain"}
        onProfile={(m) => { setFocus(null); nav(`/player/${m.user.id}`); }}
        onRole={(m, role) => run(() => api(`/teams/${id}/members/${m.user.id}`, { method: "PUT", body: { member_role: role } }), role === "admin" ? `${m.user.full_name} is now co-captain. Their captain tools are switched on.` : `${m.user.full_name} is now a member.`)}
        onRemove={(m) => run(() => api(`/teams/${id}/members/${m.user.id}`, { method: "DELETE" }), m.member_status === "invited" ? "Invitation cancelled." : `${m.user.full_name} removed from the team.`)} />

      <Sheet open={sheet === "share"} onClose={() => setSheet(null)} title="Share team profile">{sheet === "share" ? <ShareBox d={d} kind={kind} players={active.length} /> : null}</Sheet>
      <Sheet open={sheet === "invite"} onClose={() => setSheet(null)} title="Invite players">{sheet === "invite" ? <InviteBox teamId={id} teamName={d.team.team_name} onOff={() => { setSheet(null); setFlash({ tone: "ok", text: "Invite link turned off." }); }} /> : null}</Sheet>
      <Sheet open={sheet === "leave"} onClose={act.isPending ? () => undefined : () => setSheet(null)} title="Leave this team?">
        <div className="dash font-ui flex flex-col gap-4">
          <p className="text-[1rem]">You will no longer be a member of {d.team.team_name}. Matches you have already played and fees you have paid stay as they are.</p>
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" className="d-btn-2" disabled={act.isPending} onClick={() => setSheet(null)}>Stay in team</button>
            <button type="button" className="d-btn !bg-[#b42318]" disabled={act.isPending} onClick={() => run(() => api(`/teams/${id}/members/${me!.id}`, { method: "DELETE" }), `You left ${d.team.team_name}.`, () => setTab("overview"))}>{act.isPending ? "Leaving…" : "Leave team"}</button>
          </div>
        </div>
      </Sheet>
      {t ? <EditSheet key={sheet === "edit" ? "open" : "closed"} open={sheet === "edit"} onClose={() => setSheet(null)} team={t} busy={act.isPending} onSave={(body) => run(() => api(`/teams/${id}`, { method: "PUT", body }), "Team updated.")} /> : null}
      <RecordSheet open={sheet === "record"} onClose={() => setSheet(null)} teamId={id} teamName={d.team.team_name} start={rec?.before} />
      {asking ? <ResultFlow key={asking.match_id} match={asking} onDone={() => setAsking(null)} /> : null}
    </>,
    () => setSheet("share"),
  );
}

function AwaitingButton({ n, disabled, onClick }: { n: number; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="d-press flex min-h-[52px] items-center gap-3 rounded-[12px] bg-[#fff0c8] px-4 text-left text-[1rem] font-semibold text-[#895511]">
      <span className="flex-1">{n === 1 ? "1 match needs a result" : `${n} matches need a result`}</span><span className="underline underline-offset-2">Record match result</span>
    </button>
  );
}

/** A team-against-team fixture, in one line. */
function FixtureRow({ f, me }: { f: Fixture; me: string }) {
  const opp = f.home_team.id === me ? f.away_team : f.home_team;
  const won = f.result?.winner_team_id ? f.result.winner_team_id === me : null;
  const state = f.status === "completed" && f.result ? (won === null ? "Tied" : won ? "Won" : "Lost") : f.status === "cancelled" ? "Cancelled" : f.actions.length ? (f.actions[0] ?? "").replace(/_/g, " ") : null;
  return (
    <li><Link to={`/match/${f.id}`} className="d-press flex min-h-[64px] items-center gap-3.5 py-2">
      <TeamLogo team={opp} size={42} />
      <span className="min-w-0 flex-1"><span className="block text-[1.0625rem] font-semibold leading-tight [overflow-wrap:anywhere]">vs {opp.team_name}</span>
        <span className="d-sub block">{shortDay(f.start_at)} · {FORMAT_LABEL[f.format] ?? f.format}{f.venue?.area ? ` · ${f.venue.area}` : ""}</span></span>
      {state ? <span className="shrink-0 rounded-full bg-[#f4efe8] px-3 py-1 text-[0.875rem] font-semibold first-letter:uppercase">{state}</span> : <ChevronRightIcon size={20} className="shrink-0" />}
    </Link></li>
  );
}

/** What a captain can do with one member. Only the captain changes roles; removing asks first. */
function MemberSheet({ focus, onClose, busy, teamName, captain, onProfile, onRole, onRemove }: { focus: Member | null; onClose: () => void; busy: boolean; teamName: string; captain: boolean; onProfile: (m: Member) => void; onRole: (m: Member, role: "admin" | "member") => void; onRemove: (m: Member) => void }) {
  const [sure, setSure] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  if ((focus?.user.id ?? null) !== key) { setKey(focus?.user.id ?? null); setSure(false); }
  const first = focus?.user.full_name.split(/\s+/)[0] ?? "";
  const pending = focus?.member_status === "invited";
  const co = focus?.member_role === "admin" || focus?.member_role === "moderator";
  return (
    <Sheet open={!!focus} onClose={busy ? () => undefined : onClose} title={focus?.user.full_name}>
      {focus ? (
        <div className="dash font-ui flex flex-col gap-3">
          <p className="d-sub">{[pending ? "Invited, hasn't answered yet" : co ? "Co-captain" : "Member", roleName(focus.primary_role)].filter(Boolean).join(" · ")}</p>
          <button type="button" className="d-btn-2" onClick={() => onProfile(focus)}>View profile</button>
          {!pending && captain ? (
            co ? <button type="button" className="d-btn-2" disabled={busy} onClick={() => onRole(focus, "member")}>Remove as co-captain</button>
              : <>
                  <button type="button" className="d-btn-2" disabled={busy} onClick={() => onRole(focus, "admin")}>Make co-captain</button>
                  <p className="d-sub">A co-captain manages {teamName} with you: creating matches, inviting players, splitting fees and adding results. Their Captain hub switches on. You stay captain.</p>
                </>
          ) : null}
          {sure ? (
            <>
              <p className="text-[1rem]">{pending ? `Cancel the invitation to ${focus.user.full_name}?` : `Remove ${first} from the team? ${first} will no longer be a member of ${teamName}. Past matches, results and fees stay as they are.`}</p>
              <div className="grid grid-cols-2 gap-2.5"><button type="button" className="d-btn-2" disabled={busy} onClick={() => setSure(false)}>Cancel</button><button type="button" className="d-btn !bg-[#b42318]" disabled={busy} onClick={() => onRemove(focus)}>{busy ? "Removing…" : pending ? "Cancel invitation" : "Remove player"}</button></div>
            </>
          ) : <button type="button" className="min-h-11 text-[1rem] font-semibold text-[#b42318]" onClick={() => setSure(true)}>{pending ? "Cancel invitation" : "Remove from team"}</button>}
        </div>
      ) : null}
    </Sheet>
  );
}

function useCopied() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (what: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 1800); } catch { setCopied("failed"); } };
  return { copied, copy };
}

/** Sharing the team's page. This link only shows the team; it never adds anyone to it. */
function ShareBox({ d, kind, players }: { d: Dash; kind: string; players: number }) {
  const { copied, copy } = useCopied();
  const url = `${location.origin}/team/${d.team.id}`;
  const details = [d.team.team_name, [teamPlace(d.team.area, d.team.city), kind].filter(Boolean).join(" · "), `Captain: ${d.captain.full_name} · ${people(players)}`].filter(Boolean).join("\n");
  const message = `${details}\n\nSee the team on OneShort:\n${url}`;
  const canShare = typeof navigator !== "undefined" && !!navigator.share;
  return (
    <div className="dash font-ui flex flex-col gap-2.5">
      <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-[12px] bg-[var(--d-cream)] px-3.5 py-3 font-ui text-[0.9375rem] text-[var(--d-ink)]">{message}</pre>
      <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer noopener" className="d-btn d-press"><MessageIcon size={20} />Share on WhatsApp</a>
      {canShare ? <button type="button" className="d-btn-2" onClick={() => void navigator.share({ title: d.team.team_name, text: details, url }).catch(() => undefined)}><ShareOutIcon size={20} />Share using phone</button> : null}
      <button type="button" className="d-btn-2" onClick={() => void copy("link", url)}><CopyIcon size={18} />{copied === "link" ? "Copied" : copied === "failed" ? "Couldn't copy" : "Copy team link"}</button>
      <p className="d-sub text-center">This link shows the team profile to people with a OneShort account. It does not add anyone to the team{d.can_manage ? ": for that, use Invite players." : "."}</p>
    </div>
  );
}

/** The team's invite link. Anyone who opens it and signs in joins the team straight away, so it says so. */
function InviteBox({ teamId, teamName, onOff }: { teamId: string; teamName: string; onOff: () => void }) {
  const qc = useQueryClient();
  const key = ["team", teamId, "invite-link"];
  const link = useQuery({ queryKey: key, queryFn: () => api<S<"TeamInviteLinkOut">>(`/teams/${teamId}/invite-link`, { method: "POST" }), staleTime: 60_000 });
  const off = useMutation({ mutationFn: () => api(`/teams/${teamId}/invite-link`, { method: "DELETE" }), onSuccess: () => { qc.removeQueries({ queryKey: key }); onOff(); } });
  const { copied, copy } = useCopied();
  const [ask, setAsk] = useState(false);
  const url = link.data?.url ?? "";
  const text = `Join ${teamName} on OneShort: ${url}`;
  const canShare = typeof navigator !== "undefined" && !!navigator.share;
  if (link.isPending) return <div aria-busy className="skeleton h-40 animate-pulse rounded-[12px] bg-[#ece6dd] motion-reduce:animate-none" />;
  if (link.isError) return <div className="dash font-ui flex flex-col items-start gap-3"><p role="alert" className="text-[1rem]">{plain(link.error)}</p><button type="button" className="d-btn-2 px-5" onClick={() => void link.refetch()}>Try again</button></div>;
  return (
    <div className="dash font-ui flex flex-col gap-2.5">
      <p className="text-[1rem]">Share this link with players you want in {teamName}. Anyone who opens it joins the team straight away, so share it only with people you want. New players sign up first.</p>
      <div className="rounded-[12px] bg-[var(--d-cream)] px-3.5 py-3" role="group" aria-label="Team invite link">
        <div className="break-all text-[1rem] font-semibold">{url}</div>
        <div className="d-sub mt-1 !text-[0.875rem]">{link.data.joined === 0 ? "Nobody has joined with this link yet." : `${link.data.joined} joined with this link.`}</div>
      </div>
      <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer noopener" className="d-btn d-press"><MessageIcon size={20} />Share on WhatsApp</a>
      <div className={cx("grid gap-2.5", canShare ? "grid-cols-2" : "grid-cols-1")}>
        <button type="button" className="d-btn-2" onClick={() => void copy("link", url)}><CopyIcon size={18} />{copied === "link" ? "Copied" : copied === "failed" ? "Couldn't copy" : "Copy invite link"}</button>
        {canShare ? <button type="button" className="d-btn-2" onClick={() => void navigator.share({ text }).catch(() => undefined)}><ShareOutIcon size={18} />Share using phone</button> : null}
      </div>
      {ask ? (
        <div className="mt-1 flex flex-col gap-2.5 rounded-[12px] border border-[var(--d-line)] p-3.5">
          <p className="text-[1rem]">Turn off this invite link? It stops working for everyone who has not joined yet. You can make a new link any time.</p>
          <div className="grid grid-cols-2 gap-2.5"><button type="button" className="d-btn-2" disabled={off.isPending} onClick={() => setAsk(false)}>Keep link</button><button type="button" className="d-btn !bg-[#b42318]" disabled={off.isPending} onClick={() => off.mutate()}>{off.isPending ? "Turning off…" : "Turn off"}</button></div>
        </div>
      ) : <button type="button" className="min-h-11 self-center text-[1rem] font-semibold text-[#b42318]" onClick={() => setAsk(true)}>Turn off invite link</button>}
      {off.isError ? <p role="alert" className="text-[0.9375rem] text-[#b42318]">{plain(off.error)}</p> : null}
    </div>
  );
}

const fieldCls = "h-12 w-full rounded-[12px] border border-[var(--d-line)] bg-white px-3.5 text-[1rem] outline-none focus:border-[var(--d-green)]";
const chipCls = (on: boolean) => cx("min-h-10 rounded-full border px-4 text-[0.9375rem] font-semibold", on ? "border-[var(--d-green)] bg-[var(--d-green)] text-white" : "border-[var(--d-line)] bg-white text-[var(--d-ink)]");

/** Edit the team: logo and cover photograph, name, place, type and formats, about, CricHeroes link. */
function EditSheet({ open, onClose, team, onSave, busy }: { open: boolean; onClose: () => void; team: TeamOut; onSave: (body: Update) => void; busy: boolean }) {
  const [name, setName] = useState(team.team_name);
  const [description, setDescription] = useState(team.description ?? "");
  const [area, setArea] = useState(team.area ?? "");
  const [city, setCity] = useState(team.city ?? "");
  const [category, setCategory] = useState(team.category);
  const [formats, setFormats] = useState<S<"FixtureFormat">[]>(team.preferred_formats ?? []);
  const [chUrl, setChUrl] = useState(team.cricheroes_team_url ?? "");
  const [logo, setLogo] = useState<string | null>(team.logo ?? null);
  const [cover, setCover] = useState<string | null>(team.cover_image ?? null);
  const [pick, setPick] = useState<File | null>(null);
  const [uploading, setUploading] = useState<null | "logo" | "cover">(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const logoIn = useRef<HTMLInputElement>(null);
  const coverIn = useRef<HTMLInputElement>(null);

  const body: Update = {};
  if (name.trim() !== team.team_name) body.team_name = name.trim();
  if ((description.trim() || null) !== (team.description ?? null)) body.description = description.trim() || null;
  if (area.trim() !== (team.area ?? "")) body.area = area.trim();
  if (city.trim() !== (team.city ?? "")) body.city = city.trim();
  if (category !== team.category) body.category = category;
  if (formats.join() !== (team.preferred_formats ?? []).join()) body.preferred_formats = formats;
  if ((chUrl.trim() || null) !== (team.cricheroes_team_url ?? null)) body.cricheroes_team_url = chUrl.trim() || null;
  if (logo !== (team.logo ?? null)) body.logo = logo;
  if (cover !== (team.cover_image ?? null)) body.cover_image = cover;
  const dirty = Object.keys(body).length > 0;
  const missing = name.trim().length < 2 ? "Enter the team name." : area.trim().length < 2 ? "Enter the team's area." : city.trim().length < 2 ? "Enter the team's city." : null;
  const close = () => { if (dirty && !leaving) setLeaving(true); else onClose(); };

  const sendLogo = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { setProblem("Choose a JPEG, PNG or WebP picture for the logo."); return; }
    if (file.size > 5 * 1024 * 1024) { setProblem("That logo is too large. Choose one under 5 MB."); return; }
    setUploading("logo");
    try { setLogo(await uploadImage(file, "team_logo")); } catch (e) { setProblem(plain(e)); } finally { setUploading(null); }
  };
  const sendCover = async (file: File) => {
    setUploading("cover"); setProblem(null);
    try { setCover(await uploadImage(file, "team_cover")); setPick(null); } catch (e) { setProblem(plain(e)); } finally { setUploading(null); }
  };
  const coverUrl = mediaUrl(cover);

  return (
    <>
      <Sheet open={open && !pick} onClose={busy ? () => undefined : close} title="Edit team">
        <div className="dash font-ui flex flex-col gap-3">
          <div className="flex max-h-[62vh] flex-col gap-3.5 overflow-y-auto pr-1">
            <fieldset className="flex flex-col gap-2.5">
              <legend className="mb-1.5 text-[0.9375rem] font-semibold">Logo and cover photograph</legend>
              <div className="flex items-center gap-3.5">
                <TeamLogo team={{ team_name: name || team.team_name, logo }} size={64} />
                <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                  <button type="button" className="d-btn-2 px-3.5" disabled={!!uploading} onClick={() => logoIn.current?.click()}><CameraIcon size={18} />{uploading === "logo" ? "Uploading…" : logo ? "Change logo" : "Add logo"}</button>
                  {logo ? <button type="button" className="min-h-11 px-2 text-[0.9375rem] font-semibold text-[#b42318]" onClick={() => setLogo(null)}>Remove</button> : null}
                </div>
                <input ref={logoIn} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Team logo file" onChange={(e) => { void sendLogo(e.target.files?.[0]); e.target.value = ""; }} />
              </div>
              <div className="flex items-center gap-3.5">
                <span className="grid h-[64px] w-[116px] shrink-0 place-items-center overflow-hidden rounded-[10px] border border-[var(--d-line)] bg-[#f4efe8] text-[0.8125rem] text-[var(--d-ink-2)]">{coverUrl ? <img src={coverUrl} alt="" className="size-full object-cover" /> : "No photo yet"}</span>
                <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                  <button type="button" className="d-btn-2 px-3.5" disabled={!!uploading} onClick={() => coverIn.current?.click()}><CameraIcon size={18} />{cover ? "Change cover" : "Add cover"}</button>
                  {cover ? <button type="button" className="min-h-11 px-2 text-[0.9375rem] font-semibold text-[#b42318]" onClick={() => setCover(null)}>Remove</button> : null}
                </div>
                <input ref={coverIn} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Team cover photograph file" onChange={(e) => { setPick(e.target.files?.[0] ?? null); e.target.value = ""; }} />
              </div>
              <p className="d-sub !text-[0.875rem]">A team photograph or your ground works best as the cover. Until you add one, OneShort shows a drawn ground.</p>
            </fieldset>
            <label className="block"><span className="mb-1.5 block text-[0.9375rem] font-semibold">Team name</span><input className={fieldCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block"><span className="mb-1.5 block text-[0.9375rem] font-semibold">Area</span><input className={fieldCls} value={area} onChange={(e) => setArea(e.target.value)} maxLength={80} /></label>
              <label className="block"><span className="mb-1.5 block text-[0.9375rem] font-semibold">City</span><input className={fieldCls} value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} /></label>
            </div>
            <div role="group" aria-label="Team type"><span className="mb-1.5 block text-[0.9375rem] font-semibold">Team type</span><div className="flex flex-wrap gap-2">{CATEGORIES.map((c) => <button type="button" key={c} aria-pressed={category === c} className={chipCls(category === c)} onClick={() => setCategory(c)}>{CATEGORY_LABEL[c]}</button>)}</div></div>
            <div role="group" aria-label="Formats"><span className="mb-1.5 block text-[0.9375rem] font-semibold">Formats you play</span><div className="flex flex-wrap gap-2">{FORMATS.map((f) => <button type="button" key={f} aria-pressed={formats.includes(f)} className={chipCls(formats.includes(f))} onClick={() => setFormats((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]))}>{FORMAT_LABEL[f]}</button>)}</div></div>
            <label className="block"><span className="mb-1.5 block text-[0.9375rem] font-semibold">About the team</span><textarea className={cx(fieldCls, "h-auto min-h-[88px] py-3")} value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={600} /></label>
            <label className="block"><span className="mb-1.5 block text-[0.9375rem] font-semibold">CricHeroes team link</span><input className={fieldCls} inputMode="url" value={chUrl} onChange={(e) => setChUrl(e.target.value)} placeholder="https://cricheroes.com/team-profile/…" /></label>
          </div>
          {problem ? <p role="alert" className="text-[0.9375rem] font-semibold text-[#b42318]">{problem}</p> : null}
          {missing ? <p role="alert" className="flex items-center gap-2 text-[0.9375rem] text-[#895511]"><InfoIcon size={18} />{missing}</p> : null}
          {leaving ? (
            <div className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--d-line)] p-3.5">
              <p className="text-[1rem]">Discard your changes?</p>
              <div className="grid grid-cols-2 gap-2.5"><button type="button" className="d-btn-2" onClick={() => setLeaving(false)}>Keep editing</button><button type="button" className="d-btn !bg-[#b42318]" onClick={onClose}>Discard changes</button></div>
            </div>
          ) : <button type="button" className="d-btn d-press" disabled={!dirty || !!missing || busy || !!uploading} onClick={() => onSave(body)}>{busy ? "Saving…" : "Save changes"}</button>}
        </div>
      </Sheet>
      <CropSheet file={pick} shape="cover" onClose={() => setPick(null)} onDone={(f) => void sendCover(f)} busy={uploading === "cover"} error={problem} />
    </>
  );
}
