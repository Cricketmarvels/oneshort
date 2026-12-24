/**
 * Find players: one screen, two tabs.
 *   Auto invite     the captain describes who is needed, reviews the request, and the server invites players
 *   Browse players  who is free on a day near a place; the captain chooses whom to invite
 * Routes: /match/players and /match/:id/players (captains; Auto invite first when it is switched on) and
 * /find-players (everyone; Browse players first). ?way=one-short opens Auto invite, ?way=browse the list, and
 * ?step=review the review step, so links from home, match details and notifications keep working.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";

import { CaptainOnly } from "@/components/challenge-bits";
import { Page } from "@/components/motion";
import { useOneShort } from "@/components/one-short";
import { ChevronRightSmallIcon } from "@/components/player-discovery/art";
import { AutoInvite, AutoSkeleton, type MatchSlot } from "@/components/player-discovery/auto";
import { BrowsePlayers } from "@/components/player-discovery/browse";
import { DiscoveryModeTabs, FindPlayersHeader, HowItWorksSheet, MatchSelectionSheet, MatchSlotState, OPEN_STATUSES, SelectedMatchCard, spotsLeft, type Match, type Mode } from "@/components/player-discovery/parts";
import { api } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";

export default function FindPlayersScreen() {
  const captain = isCaptain(useAuth((s) => s.user));
  const forMatch = useLocation().pathname.startsWith("/match/");
  return <Page className="dash font-ui">{forMatch && !captain ? <CaptainOnly><span /></CaptainOnly> : <FindPlayers captain={captain} forMatch={forMatch} />}</Page>;
}

function FindPlayers({ captain, forMatch }: { captain: boolean; forMatch: boolean }) {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const os = useOneShort();
  const hasAuto = os.on && captain;
  const way = sp.get("way");
  const mode: Mode = !hasAuto ? "browse" : way === "one-short" ? "auto" : way === "browse" ? "browse" : forMatch ? "auto" : "browse";
  const step = mode === "auto" && sp.get("step") === "review" ? "review" : "form";
  const [help, setHelp] = useState(false);
  const [choosing, setChoosing] = useState(false);

  const setMode = (m: Mode) => setSp((cur) => { const n = new URLSearchParams(cur); n.set("way", m === "auto" ? "one-short" : "browse"); n.delete("step"); return n; }, { replace: true });
  // the review step is its own history entry, so the phone's back button returns to the request
  const setStep = (to: "form" | "review") => {
    if (to === step) return;
    if (to === "review") setSp((cur) => { const n = new URLSearchParams(cur); n.set("way", "one-short"); n.set("step", "review"); return n; });
    else if (window.history.state?.idx > 0) nav(-1);
    else setSp((cur) => { const n = new URLSearchParams(cur); n.delete("step"); return n; }, { replace: true });
  };

  // the captain's upcoming matches, and the one this page was opened for
  const mine = useQuery({ queryKey: ["my-matches"], enabled: captain, queryFn: () => api<{ data: Match[] }>("/matches", { query: { role: "captain", when: "upcoming" } }) });
  const one = useQuery({ queryKey: ["match", id], enabled: !!id && captain, queryFn: () => api<Match>(`/matches/${id}`) });
  const usable = (m: Match) => m.viewer_relation === "manager" && OPEN_STATUSES.includes(m.match_status) && new Date(m.start_at).getTime() > Date.now();
  const open = (mine.data?.data ?? []).filter(usable).sort((a, b) => a.start_at.localeCompare(b.start_at));
  const withSpots = open.filter((m) => spotsLeft(m) > 0);
  const others = open.some((m) => m.id !== id && spotsLeft(m) > 0);

  const pick = (m: Match) => nav({ pathname: `/match/${m.id}/players`, search: sp.toString() ? `?${sp.toString()}` : "" }, { replace: true });
  const create = () => nav("/match/new?then=one-short");
  const retry = () => { void mine.refetch(); if (id) void one.refetch(); };

  let state: MatchSlot["state"]; let match: Match | null = null; let suggested = false;
  if (id) {
    // isLoading, not isPending: a query that is switched off must never look like it is still loading
    if (one.isLoading) state = "loading";
    else if (one.isError || !one.data) state = "error";
    else if (!usable(one.data)) state = "closed";
    else if (spotsLeft(one.data) === 0) state = "full";
    else { state = "ready"; match = one.data; }
  } else if (mine.isLoading) state = "loading";
  else if (mine.isError) state = "error";
  else if (!open.length) state = "none";
  else if (!withSpots.length) state = "full";
  else { state = "ready"; match = withSpots[0]!; suggested = withSpots.length > 1; }
  const canChange = state === "ready" ? (id ? others : withSpots.length > 1) : false;
  const slot: MatchSlot = {
    match, matchId: id && one.data?.viewer_relation === "manager" ? id : match?.id ?? null, state, suggested, change: canChange ? () => setChoosing(true) : undefined,
    node: match ? <SelectedMatchCard m={match} suggested={suggested} /> : <MatchSlotState state={state as Exclude<MatchSlot["state"], "ready">} onRetry={retry} onCreate={create} onChoose={() => setChoosing(true)} others={others} />,
  };
  const manageId = id || match?.id;
  const waiting = captain && !os.loaded;   // until the site says whether Auto invite is on, neither tab is drawn

  return (
    <>
      <FindPlayersHeader title={step === "review" ? "Review request" : "Find players"} onBack={step === "review" ? () => setStep("form") : undefined} onHelp={step === "review" ? undefined : () => setHelp(true)} />
      {hasAuto && step === "form" ? <div className="mt-3"><DiscoveryModeTabs value={mode} onChange={setMode} /></div> : null}
      <div id={`find-panel-${mode}`} role={hasAuto ? "tabpanel" : undefined} aria-labelledby={hasAuto && step === "form" ? `find-tab-${mode}` : undefined} className="mt-5">
        {waiting ? <AutoSkeleton />
          : mode === "auto" ? <AutoInvite slot={slot} step={step} setStep={setStep} dispatch={os.dispatch} onBrowse={() => setMode("browse")} />
          : <BrowsePlayers match={match} matches={withSpots} captain={captain} onPickMatch={pick} onCreateMatch={create} />}
      </div>
      {captain && manageId && step === "form" ? (
        <Link to={`/match/${manageId}/requests`} className="d-card d-press mt-5 flex min-h-14 items-center gap-3 px-4 py-2.5">
          <span className="min-w-0 flex-1"><span className="block text-[1.0625rem] font-semibold">Squad and requests</span><span className="block text-[0.875rem] text-[var(--d-ink-2)]">Who has joined, replies to your invites, match time</span></span>
          <ChevronRightSmallIcon size={20} className="shrink-0 text-[var(--d-ink-2)]" />
        </Link>
      ) : null}
      <HowItWorksSheet open={help} onClose={() => setHelp(false)} auto={hasAuto} />
      <MatchSelectionSheet open={choosing} onClose={() => setChoosing(false)} matches={open} selectedId={match?.id ?? (id || null)} onPick={pick} onCreate={create} />
    </>
  );
}
