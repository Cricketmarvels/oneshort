/**
 * Captain hub. One photo card for the next match the captain runs (date, ground, real squad places, the one action
 * that fits its state, then Create match and Share invite), one card for money owed to the captain, one for the
 * team poll, then the other matches coming up. Every figure comes from the server; nothing is worked out here
 * except which button to show.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import { AvailablePlayers } from "@/components/ready-to-play";
import { Handoff } from "@/components/fx/handoff";
import { JoinRequestCards } from "@/components/join-requests";
import { type Match } from "@/components/match-bits";
import { useToast } from "@/components/misc-bits";
import { Page } from "@/components/motion";
import { useOneShort } from "@/components/one-short";
import { CaptainPollCard } from "@/components/polls";
import { Sheet } from "@/components/team-bits";
import { CaptainPrompts, ResultFlow, useAwaiting } from "@/components/team-record";
import { Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { plural, rupees } from "@/lib/format";

import { ArrowIcon, CalendarIcon, CheckIcon, MailIcon, PinIcon, SearchIcon, ShareIcon } from "./icons";
import { dayTime, Greeting, HeroSkeleton, LoadError, MainAction, NextMatchSkeleton, PhotoTop, SectionTitle, SideAction, SquadProgress, TextAction } from "./parts";

type Dash = S<"DashboardOut">;
type Due = S<"FeeDueOut">;
type Invite = S<"InviteLinkOut">;
type Search = S<"OneShortSearchOut">;

/** Statuses in which a captain may still add players. */
const RECRUITING = new Set(["published", "recruiting", "squad_confirmed", "scheduled"]);
const feeLink = (f: Due) => `/fee?ledger=${encodeURIComponent(f.match_id)}&title=${encodeURIComponent(f.title)}`;

/** The one button for the next match, from its real state. */
export function matchAction(m: Match, opts: { oneShortOn: boolean; searching: boolean; now?: number }): { label: string; to: string; kind: "find" | "search" | "squad" | "view" } {
  const now = opts.now ?? Date.now();
  const live = m.match_status === "in_progress" || (new Date(m.start_at).getTime() <= now && now < new Date(m.end_at).getTime());
  if (live) return { label: "View match", to: `/match/${m.id}`, kind: "view" };
  const short = m.composition?.vacancies ?? 0;
  if (short > 0 && RECRUITING.has(m.match_status)) {
    const to = `/match/${m.id}/players${opts.oneShortOn ? "?way=one-short" : ""}`;
    if (opts.searching) return { label: "View search progress", to, kind: "search" };
    return { label: short === 1 ? "Find the last player" : "Find players", to, kind: "find" };
  }
  if (short === 0 && m.match_status !== "draft") return { label: "Manage squad", to: `/match/${m.id}`, kind: "squad" };
  return { label: "View match", to: `/match/${m.id}`, kind: "view" };
}

/** Share the match's existing invite link: the phone's share sheet, or the clipboard where there is none. */
function useShareInvite() {
  const { toast, node } = useToast();
  const share = useMutation({
    mutationFn: async (m: Match) => {
      const d = await api<Invite>(`/matches/${m.id}/invite-link`, { method: "POST" });
      const link = d.url ?? `${location.origin}${d.path}`;
      const text = d.message || m.title;
      if (navigator.share) { try { await navigator.share({ title: m.title, text, url: link }); } catch (e) { if ((e as Error).name !== "AbortError") throw e; } return "shared"; }
      await navigator.clipboard.writeText(`${text}\n${link}`);
      return "copied";
    },
    onSuccess: (how) => { if (how === "copied") toast("Invite link copied", "ok"); },
    onError: () => toast("Couldn't get the invite link. Try again.", "bad"),
  });
  return { share, node };
}

function NextMatchCard({ m, others }: { m: Match; others: Match[] }) {
  const oneShortOn = useOneShort().on;
  const short = m.composition?.vacancies ?? 0;
  // an automatic search in progress for this match changes the button to "View search progress"
  const search = useQuery({ queryKey: ["one-short", "match", m.id], enabled: oneShortOn && short > 0, queryFn: () => api<Search | null>(`/matches/${m.id}/one-short`), staleTime: 30_000 });
  const act = matchAction(m, { oneShortOn, searching: search.data?.state === "active" });
  const { share, node: shareNote } = useShareInvite();
  const [pick, setPick] = useState(false);
  const shareable = [m, ...others].filter((x) => RECRUITING.has(x.match_status));
  const ground = m.venue?.name || m.venue?.area || m.title;
  return (
    <section aria-label="Next match" className="d-card mt-4 overflow-hidden">
      <PhotoTop src={m.cover_image} label="Next match" />
      <div className="p-4">
        <p className="d-fact">{dayTime(m.start_at, m.timezone)}</p>
        <Link to={`/match/${m.id}`} aria-label={`Open match: ${m.title}`} className="d-press mt-1.5 flex min-h-9 items-center gap-2 text-[1.0625rem] text-[var(--d-ink)]">
          <PinIcon size={20} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{ground}</span><ArrowIcon size={20} className="shrink-0" />
        </Link>
        <SquadProgress confirmed={m.composition?.confirmed_total ?? 0} capacity={m.composition?.capacity ?? m.squad_capacity} closed={!RECRUITING.has(m.match_status)} />
        <div className="mt-4"><MainAction to={act.to} icon={act.kind === "search" ? <SearchIcon size={20} /> : undefined}>{act.label}</MainAction></div>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <SideAction to="/match/new" icon={<CalendarIcon size={20} />}>Create match</SideAction>
          {shareable.length ? <SideAction icon={<ShareIcon size={20} />} disabled={share.isPending} onClick={() => (shareable.length > 1 ? setPick(true) : share.mutate(shareable[0]!))}>Share invite</SideAction>
            : <SideAction to="/find-players" icon={<SearchIcon size={20} />}>Find a player</SideAction>}
        </div>
      </div>
      <Sheet open={pick} onClose={() => setPick(false)} title="Share which match?">
        <ul className="font-ui flex flex-col gap-2 pb-1">
          {shareable.map((x) => (
            <li key={x.id}><button type="button" onClick={() => { setPick(false); share.mutate(x); }} className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-line px-3 py-2 text-left">
              <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-ink">{dayTime(x.start_at, x.timezone)}</span><span className="block truncate text-[0.875rem] text-ink-2">{x.venue?.name ?? x.title}</span></span>
              <ShareIcon size={20} className="shrink-0 text-accent" />
            </button></li>
          ))}
        </ul>
      </Sheet>
      {shareNote}
    </section>
  );
}

/** No match coming up: the same card, with the action that moves things on. */
function NoMatchCard({ toSplit }: { toSplit?: Due }) {
  const awaiting = useAwaiting().data?.[0];
  const [result, setResult] = useState(false);
  return (
    <section aria-label="Next match" className="d-card mt-4 overflow-hidden">
      <PhotoTop label="Next match" />
      <div className="p-4">
        <p className="d-fact">{awaiting ? "How did the last match go?" : "No match planned"}</p>
        <p className="d-sub mt-1">{awaiting ? `${awaiting.title} · ${awaiting.team_name}` : toSplit ? `${toSplit.title}: the fee is not split yet.` : "Set the date and ground, then share one link."}</p>
        <div className="mt-4">
          {awaiting ? <MainAction onClick={() => setResult(true)}>Record result</MainAction>
            : toSplit ? <MainAction to={feeLink(toSplit)}>Split match fees</MainAction>
            : <MainAction to="/match/new">Create a match</MainAction>}
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          {awaiting || toSplit ? <SideAction to="/match/new" icon={<CalendarIcon size={20} />}>Create match</SideAction> : <SideAction to="/matches" icon={<CalendarIcon size={20} />}>All matches</SideAction>}
          <SideAction to="/find-players" icon={<SearchIcon size={20} />}>Find a player</SideAction>
        </div>
      </div>
      {awaiting && result ? <ResultFlow match={awaiting} onDone={() => setResult(false)} /> : null}
    </section>
  );
}

/** What players owe this captain, from the server's own list (the same as Money → To collect). */
function FeesCard({ dues }: { dues: { data?: Due[]; isPending: boolean; isError: boolean; refetch: () => void } }) {
  if (dues.data === undefined) {
    return dues.isError ? <LoadError what="match fees" onRetry={dues.refetch} />
      : <section aria-label="Match fees" aria-busy="true" className="d-card mt-4 p-4"><h2 className="d-h2">Match fees</h2><Skeleton className="mt-2 h-6 w-1/2" /><Skeleton className="mt-2 h-4 w-2/5" /></section>;
  }
  const owed = dues.data.reduce((n, f) => n + f.outstanding_paise, 0);
  const unpaid = dues.data.reduce((n, f) => n + f.pending_count, 0);
  const toSplit = dues.data.find((f) => f.stage !== "collecting");
  return (
    <section aria-label="Match fees" className="d-card mt-4 p-4">
      <h2 className="d-h2">Match fees</h2>
      <div className="mt-1 flex items-center justify-between gap-3">
        {owed > 0 ? <div className="min-w-0"><p className="text-[1.1875rem] font-semibold leading-tight"><b className="font-bold tabular-nums">{rupees(owed)}</b> outstanding</p><p className="d-sub mt-0.5">{plural(unpaid, "player")} yet to pay</p></div>
          : toSplit ? <div className="min-w-0"><p className="text-[1.25rem] font-bold leading-tight">Not split yet</p><p className="d-sub mt-0.5 truncate">{toSplit.title}</p></div>
          : <p className="flex items-center gap-2 text-[1.0625rem] font-semibold"><span className="grid size-7 place-items-center rounded-full bg-[var(--d-green)] text-white"><CheckIcon size={16} strokeWidth={2.4} /></span>All fees collected</p>}
        {owed > 0 ? <TextAction to="/payments" label="Collect match fees">Collect</TextAction>
          : toSplit ? <TextAction to={feeLink(toSplit)}>Split the fee</TextAction>
          : <TextAction to="/payments">Fee history</TextAction>}
      </div>
    </section>
  );
}

function OtherMatches({ matches }: { matches: Match[] }) {
  if (!matches.length) return null;
  return (
    <section aria-label="Upcoming matches">
      <SectionTitle action={<TextAction to="/matches">View all</TextAction>}>Upcoming matches</SectionTitle>
      <ul className="d-card divide-y divide-[var(--d-line)] overflow-hidden">
        {matches.slice(0, 3).map((m) => {
          const short = m.composition?.vacancies ?? 0;
          return (
            <li key={m.id}><Link to={`/match/${m.id}`} className="d-press flex min-h-16 items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[1rem] font-semibold">{dayTime(m.start_at, m.timezone)}</span>
                <span className="d-sub block truncate">{[m.venue?.name, m.title].filter(Boolean).join(" · ")}</span>
              </span>
              <span className={`shrink-0 text-[0.875rem] font-medium ${short > 0 ? "text-[var(--d-action)]" : "text-[var(--d-green)]"}`}>{short > 0 ? `${short} needed` : "Squad complete"}</span>
              <ArrowIcon size={18} className="shrink-0 text-[var(--d-ink-2)]" />
            </Link></li>
          );
        })}
      </ul>
    </section>
  );
}

export function CaptainDashboard({ openPoll }: { openPoll: (id: string) => void }) {
  const user = useAuth((s) => s.user)!;
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => api<Dash>("/dashboard") });
  const d = q.data;
  // the hub is about the matches this captain runs; ones they only play in are on the Player side
  const run = ((d?.upcoming_matches ?? []) as Match[]).filter((m) => m.viewer_relation === "manager");
  const next = run[0];
  const short = run.find((m) => (m.composition?.vacancies ?? 0) > 0);   // the soonest match of mine still missing someone
  const dues = useQuery({ queryKey: ["fees-to-collect"], queryFn: () => api<Due[]>("/settlements/collect") });
  const toSplit = dues.data?.find((f) => f.stage !== "collecting");
  return (
    <Page>
      <CaptainPrompts />
      <Greeting name={d?.greeting_name ?? user.full_name} />
      {d && d.pending_invitations_count > 0 ? (
        <button type="button" onClick={() => nav("/matches")} className="d-card d-press mt-3 flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left">
          <MailIcon size={20} className="shrink-0 text-[var(--d-action)]" /><span className="min-w-0 flex-1 truncate text-[0.9688rem] font-semibold">{plural(d.pending_invitations_count, "invite")} waiting</span><ArrowIcon size={18} className="shrink-0 text-[var(--d-action)]" />
        </button>
      ) : null}
      {d === undefined && q.isError ? <LoadError what="your matches" onRetry={() => void q.refetch()} /> : (
        <Handoff ready={d !== undefined} label="Loading your next match" before={<HeroSkeleton />} skeleton={<NextMatchSkeleton />}>
          {next ? <NextMatchCard m={next} others={run.slice(1)} /> : <NoMatchCard toSplit={toSplit} />}
        </Handoff>
      )}
      <JoinRequestCards />
      <AvailablePlayers compact match={short ? { id: short.id, title: short.title } : null} seeAll={short ? `/match/${short.id}/players?way=browse` : "/find-players?way=browse"} />
      <FeesCard dues={{ data: dues.data, isPending: dues.isPending, isError: dues.isError, refetch: () => void dues.refetch() }} />
      <CaptainPollCard onOpen={openPoll} />
      <OtherMatches matches={run.slice(1)} />
    </Page>
  );
}
