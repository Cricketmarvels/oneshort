/**
 * Match details: one match, two tabs.
 *   Overview  when, where (with directions), who hosts, your fee, and "Can you play?"
 *   Squad     how full the squad is, who is in it by role, the players, and Find players
 * /match/:id, and /match/:id?tab=squad for the second tab (so the phone's back button steps between them).
 *
 * Captains (and co-captains) also get "Manage match" on Overview: invite link, the outside-players switch, status
 * moves, the squad and requests screen, and calling the match off. Every count, permission and fee shown here is
 * the server's; a "maybe" holds a place exactly like a confirmed player (see docs/MATCH_ATTENDANCE_RULES.md).
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { CheckIcon, MailIcon, UsersIcon } from "@/components/dashboard/icons";
import { AvailablePlayers } from "@/components/ready-to-play";
import { ChevronRightIcon, CircleCheckIcon, CopyIcon, MessageIcon } from "@/components/fees/art";
import { HoldToConfirm } from "@/components/fx/hold";
import { ProgressButton } from "@/components/fx/progress-button";
import { type Match, STATUS_LABEL, TRANSITION_LABEL, isOpen, isOver } from "@/components/match-bits";
import { ArrowUpRightIcon, CalendarPlusIcon, CircleXIcon, LinkIcon, LockIcon, MoreIcon, QuestionIcon, ShareOutIcon, UserSearchIcon } from "@/components/matches/art";
import {
  type Entry, type FeeRecord, type FeeSummary, type Tab, FeeRow, Flash, GuestRow, HeroBanner, InfoCard, MatchHeader, MatchSkeleton, Pill, SquadRow, SquadSummary, Tabs,
  calendarFile, directionsUrl, feeLine, friendly, matchWhen, roleName, shortPlace,
} from "@/components/matches/parts";
import { Sheet } from "@/components/money-bits";
import { Page } from "@/components/motion";
import { useOneShort } from "@/components/one-short";
import { type PeekPlayer, PlayerPeekSheet } from "@/components/player-peek";
import { Switch, cx } from "@/components/ui";
import { API_URL, api, errorCode, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { when } from "@/lib/format";
import { useFx } from "@/lib/motion-trial";

type Roster = S<"RosterOut">;
type Invite = S<"InviteLinkOut">;
type Dash = S<"CaptainDashboardOut">;
type Note = { tone: "ok" | "bad"; text: string } | null;
const FILLABLE = ["published", "recruiting", "squad_confirmed"];

export default function MatchDetailScreen() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const nav = useNavigate();
  const user = useAuth((s) => s.user);
  const [sp, setSp] = useSearchParams();
  const tab: Tab = sp.get("tab") === "squad" ? "squad" : "overview";
  const setTab = (t: Tab) => { const next = new URLSearchParams(sp); if (t === "squad") next.set("tab", "squad"); else next.delete("tab"); setSp(next); };
  const [now] = useState(() => Date.now());

  const q = useQuery({ queryKey: ["match", id], queryFn: () => api<Match>(`/matches/${id}`), enabled: !!id });
  const m = q.data;
  const manager = m?.viewer_relation === "manager";
  const inSquad = !!m && (m.viewer_relation === "roster" || manager);
  const roster = useQuery({ queryKey: ["roster", id], enabled: inSquad, queryFn: () => api<Roster>(`/matches/${id}/roster`) });
  // fees: the same two requests the fee screen makes, so opening it afterwards needs nothing new
  const versions = useQuery({ queryKey: ["fee", id, "settlements"], enabled: inSquad, retry: false, queryFn: () => api<S<"SettlementOut">[]>(`/matches/${id}/settlements`) });
  const shared = versions.data?.find((v) => v.settlement_status === "published");
  const dash = useQuery({ queryKey: ["fee", shared?.id, "dash"], enabled: !!shared, retry: false, queryFn: () => api<Dash>(`/settlements/${shared!.id}/payments`) });
  const os = useOneShort();
  const search = useQuery({ queryKey: ["one-short", "match", id], enabled: !!manager && os.on, retry: false, queryFn: () => api<S<"OneShortSearchOut"> | null>(`/matches/${id}/one-short`) });
  const requests = useQuery({ queryKey: ["requests", "incoming"], enabled: !!manager, retry: false, queryFn: () => api<S<"IncomingRequestOut">[]>("/requests/incoming") });

  const [flash, setFlash] = useState<Note>(null);
  const [peek, setPeek] = useState<PeekPlayer | null>(null);
  const [sheet, setSheet] = useState<null | "availability" | "share" | "calloff" | "maybe-join" | "maybe-accept">(null);
  const [managing, setManaging] = useState<Entry | null>(null);
  const refreshAll = () => { void qc.invalidateQueries({ queryKey: ["match", id] }); void qc.invalidateQueries({ queryKey: ["roster", id] }); void qc.invalidateQueries({ queryKey: ["matches"] }); };
  const fail = (e: unknown) => { setSheet(null); setManaging(null); setFlash({ tone: "bad", text: friendly(e) }); refreshAll(); };
  const done = (text: string | null) => { setSheet(null); setManaging(null); setFlash(text ? { tone: "ok", text } : null); refreshAll(); };

  const join = useMutation({
    mutationFn: (note: string | null) => api(`/matches/${id}/join-requests`, { method: "POST", body: note ? { commitment: "tentative", commitment_note: note } : {} }),
    onSuccess: () => done("Request sent. The captain confirms spots and you'll be notified."), onError: fail,
  });
  // motion trial: "Accept invitation" tells the story of its own request (Accepting… then Accepted)
  const progress = useFx("button");
  const answering = useRef(false);   // two taps in the same instant send one answer
  const [checking, setChecking] = useState(false);
  const answered = (yes: boolean) => (yes ? "You're in. The captain confirms your spot and you'll be notified." : "Declined. The captain has been told.");
  const answer = useMutation({
    mutationFn: (a: { yes: boolean; note?: string | null }) => api(`/invitations/${m!.my_invitation_id}/${a.yes ? "accept" : "reject"}`, { method: "POST", body: a.yes && a.note ? { commitment: "tentative", commitment_note: a.note } : {} }),
    onSuccess: (_r, a) => done(answered(a.yes)),
    onError: async (e, a) => {
      // The request timed out, so the answer may or may not have reached the server. Look before offering a retry.
      if (progress && errorCode(e) === "NETWORK_TIMEOUT") {
        setChecking(true);
        await qc.refetchQueries({ queryKey: ["match", id] }).catch(() => undefined);
        setChecking(false);
        const fresh = qc.getQueryData<Match>(["match", id]);
        if (fresh?.my_invitation_status && fresh.my_invitation_status !== "pending") { done(answered(a.yes)); return; }
      }
      fail(e);
    },
  });
  const accepting = answer.isPending && answer.variables?.yes === true;
  const accepted = answer.isSuccess && answer.variables?.yes === true;
  const takeBack = useMutation({
    mutationFn: () => api(`/invitations/${m!.my_invitation_id}/cancel`, { method: "POST", body: {} }),
    onSuccess: () => done("Request withdrawn."), onError: fail,
  });
  const commit = useMutation({
    mutationFn: (note: string | null) => api(`/matches/${id}/commitment`, { method: "POST", body: note ? { commitment: "tentative", commitment_note: note } : { commitment: "confirmed" } }),
    onSuccess: (_r, note) => done(note ? "Saved as maybe. Your captain has been told." : "You're playing. Your captain has been told."), onError: fail,
  });
  const withdraw = useMutation({
    mutationFn: () => api(`/matches/${id}/withdraw`, { method: "POST", body: {} }),
    onSuccess: () => { qc.removeQueries({ queryKey: ["roster", id] }); done("You've left this match. The captain has been told."); }, onError: fail,
  });
  const remove = useMutation({
    mutationFn: (playerId: string) => api(`/matches/${id}/roster/${playerId}`, { method: "PUT", body: { status: "removed" } }),
    onSuccess: () => done("Removed from the squad. They have been told."), onError: fail,
  });
  const transition = useMutation({
    mutationFn: (to: string) => api(`/matches/${id}/transition`, { method: "POST", body: { to, allow_short_squad: true } }),
    onSuccess: () => done(null), onError: fail,
  });
  const outside = useMutation({
    mutationFn: (on: boolean) => api(`/matches/${id}`, { method: "PUT", body: { open_to_outside: on } }),
    onSuccess: () => done(null), onError: fail,
  });
  const cancel = useMutation({
    mutationFn: (reason: string) => api(`/matches/${id}/cancel`, { method: "POST", body: { reason } }),
    onSuccess: () => { refreshAll(); nav("/matches"); }, onError: fail,
  });

  const frame = (body: ReactNode, onShare?: () => void) => <Page className="dash font-ui flex flex-col gap-4 pb-10"><MatchHeader onShare={onShare} />{body}</Page>;
  if (q.isPending) return frame(<MatchSkeleton />);
  if (q.isError || !m) {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    return frame(
      <div className="d-card flex flex-col items-center gap-2 px-5 py-9 text-center">
        <h2 className="d-h2">{offline ? "You're offline" : "This match is no longer available."}</h2>
        <p className="d-sub">{offline ? "Connect to the internet and try again." : "It may have been removed, or the link is wrong."}</p>
        <div className="mt-2 flex gap-2.5">{offline ? <button type="button" className="d-btn-2 px-5" onClick={() => void q.refetch()}>Try again</button> : null}<Link to="/matches" className="d-btn-2 px-5">All matches</Link></div>
      </div>,
    );
  }

  const over = isOver(m.match_status);
  const open = isOpen(m.match_status);
  // A captain of the team who did not set this match up runs it, and still asks its captain for a place.
  const myAsk = manager && !!m.my_invitation_id && (m.my_invitation_status === "pending" || m.my_invitation_status === "accepted");
  const askPlace = manager && !!m.can_request_place;
  const setUpBy = m.captain.full_name.split(" ")[0];
  const c = m.composition;
  const w = matchWhen(m);
  const mine = roster.data?.active.find((e) => e.player.id === user?.id);
  const record: FeeRecord | null = dash.data?.records.find((r) => r.player.id === user?.id) ?? null;
  const summary: FeeSummary | null = dash.data?.summary ?? null;
  const fee = feeLine({ relation: m.viewer_relation, perHead: m.per_head_fee_paise, mine: m.my_contribution_type, shared: !!shared && !dash.isError, record, summary, draft: !!versions.data?.some((v) => v.settlement_status === "draft") });
  const feeTo = inSquad ? `/fee?ledger=${m.id}&title=${encodeURIComponent(m.title)}` : undefined;
  const dir = directionsUrl(m.venue);
  const moves = m.allowed_transitions.filter((t) => t !== "cancelled" && TRANSITION_LABEL[t]);
  const waiting = (requests.data ?? []).filter((r) => r.match_id === m.id).length;
  const searching = search.data?.state === "active";
  const canFill = c.vacancies > 0 && FILLABLE.includes(m.match_status);
  const squadCount = m.match_status === "completed" ? c.played_total || c.confirmed_total : c.confirmed_total;
  const downloadCalendar = () => {
    const url = URL.createObjectURL(new Blob([calendarFile(m, location.href.split("?")[0]!)], { type: "text/calendar" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "oneshort-match.ics" });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return frame(
    <>
      <HeroBanner m={m} />
      <Tabs value={tab} onChange={setTab} squadCount={squadCount} />
      {flash ? <Flash tone={flash.tone} onClose={() => setFlash(null)}>{flash.text}</Flash> : null}

      {tab === "overview" ? (
        <div id="match-panel-overview" role="tabpanel" aria-labelledby="match-tab-overview" className="flex flex-col gap-4">
          <InfoCard m={m} now={now} teamTo={`/team/${m.team_id}`} onCalendar={inSquad ? downloadCalendar : undefined} />
          <FeeRow label={fee.label} line={versions.isPending && inSquad ? "Checking…" : fee.line} tone={fee.tone} to={feeTo} />

          {/* Can you play? One card, by who is looking */}
          {m.viewer_relation === "roster" && !over ? (
            <section aria-label="Can you play?" className="d-card flex flex-col gap-3 p-4">
              {roster.isPending ? <div className="h-28 animate-pulse rounded-[12px] bg-[#ece6dd] motion-reduce:animate-none" /> : mine?.commitment === "tentative" ? (
                <>
                  <div className="flex items-center justify-between gap-3"><h2 className="d-h2">Can you play?</h2><Pill tone="warn">Maybe</Pill></div>
                  {mine.commitment_note ? <p className="d-sub">Your note: {mine.commitment_note}</p> : null}
                  <button type="button" className="d-btn d-press" disabled={commit.isPending} onClick={() => commit.mutate(null)}><CheckIcon size={22} />{commit.isPending ? "Saving…" : "Yes, I can play"}</button>
                  <div className="flex flex-wrap items-center justify-center gap-x-6">
                    <button type="button" className="min-h-11 text-[0.9688rem] font-semibold text-[var(--d-ink-2)]" onClick={() => setSheet("availability")}>Change availability</button>
                    <button type="button" className="min-h-11 text-[0.9688rem] text-[var(--d-ink-2)]" onClick={() => setSheet("availability")}>Leave squad</button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2.5 text-[#165c32]"><CircleCheckIcon size={26} /><h2 className="d-h2 text-[var(--d-ink)]">You're playing</h2></div>
                  <p className="d-sub">{w.long} · {w.start}</p>
                  {dir ? <a href={dir} target="_blank" rel="noreferrer" className="d-btn d-press">Get directions<ArrowUpRightIcon size={20} /></a> : null}
                  <button type="button" className="min-h-11 self-center text-[0.9688rem] font-semibold text-[var(--d-ink-2)]" onClick={() => setSheet("availability")}>Change availability</button>
                </>
              )}
            </section>
          ) : null}

          {(m.viewer_relation === "invitee" || myAsk) && m.my_invitation_id && !over ? (
            <section aria-label="Can you play?" className="d-card flex flex-col gap-3 p-4">
              {m.my_invitation_direction === "invite" && m.my_invitation_status === "pending" ? (
                <>
                  <div className="flex items-center justify-between gap-3"><h2 className="d-h2">You've been invited</h2><Pill tone="warn">Invited</Pill></div>
                  <p className="d-sub">{m.captain.full_name} asked you to play.</p>
                  {progress ? (
                    <ProgressButton className="d-btn d-press" phase={accepting ? "busy" : accepted ? "done" : "idle"} disabled={answer.isPending && !accepting}
                      idle={<><CheckIcon size={22} />Accept invitation</>} busy={checking ? "Checking…" : "Accepting…"} done="Accepted"
                      say={accepted ? "Invitation accepted" : checking ? "Checking whether your answer went" : "Accepting the invitation"}
                      onClick={() => { if (answering.current || answer.isPending) return; answering.current = true; answer.mutate({ yes: true }, { onSettled: () => { answering.current = false; } }); }} />
                  ) : <button type="button" className="d-btn d-press" disabled={answer.isPending} onClick={() => answer.mutate({ yes: true })}><CheckIcon size={22} />Accept invitation</button>}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button type="button" className="d-btn-2" disabled={answer.isPending || accepted} onClick={() => setSheet("maybe-accept")}>Maybe</button>
                    <button type="button" className="d-btn-2" disabled={answer.isPending || accepted} onClick={() => answer.mutate({ yes: false })}>Decline</button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3"><h2 className="d-h2">Can you play?</h2><Pill tone="warn">Waiting for approval</Pill></div>
                  <p className="d-sub">{m.my_invitation_direction === "invite" ? "You said yes. The captain confirms your spot." : myAsk ? `Waiting for ${setUpBy} to approve your place. You'll be notified.` : "Waiting for captain's approval. You'll be notified."}</p>
                </>
              )}
              {myAsk && m.my_invitation_direction === "request" ? <button type="button" className="d-btn-2" disabled={takeBack.isPending} onClick={() => takeBack.mutate()}>{takeBack.isPending ? "Withdrawing…" : "Withdraw request"}</button> : null}
              <button type="button" className="d-btn-2" onClick={() => nav(`/chat/${m.my_invitation_id}`)}><MessageIcon size={20} />Message {m.captain.full_name.split(" ")[0]}</button>
            </section>
          ) : null}

          {(m.viewer_relation === "public" || askPlace) && !over ? (
            <section aria-label="Can you play?" className="d-card flex flex-col gap-3 p-4">
              <h2 className="d-h2">Can you play?</h2>
              {m.my_invitation_status === "pending" ? <p className="d-sub">Waiting for captain's approval. You'll be notified.</p>
                : !open ? <p className="d-sub">This match isn't accepting new players.</p>
                : c.vacancies === 0 ? <p className="d-sub">All spots are taken.</p>
                : (
                  <>
                    <div className="grid grid-cols-[1fr_auto] gap-2.5">
                      <button type="button" className="d-btn d-press" disabled={join.isPending} onClick={() => join.mutate(null)}>{join.isPending ? "Sending…" : "Request to join"}</button>
                      <button type="button" className="d-btn-2 px-5" disabled={join.isPending} onClick={() => setSheet("maybe-join")}>Maybe</button>
                    </div>
                    <p className="d-sub">{askPlace ? `You're not in the squad yet. ${setUpBy} set this match up and approves your place.` : "A request is not a confirmed spot until the captain accepts it."}</p>
                  </>
                )}
            </section>
          ) : null}

          {over && inSquad && m.match_status === "completed" ? <Link to={feeTo!} className="d-btn d-press">{manager ? (shared ? "View payments" : "Split match fees") : "View match fees"}</Link> : null}

          {manager ? (
            <section aria-label="Manage match" className="d-card divide-y divide-[var(--d-line)] px-4">
              <div className="flex items-center justify-between gap-3 py-3.5"><h2 className="d-h2">Manage match</h2><Pill tone={m.match_status === "cancelled" ? "neutral" : "ok"}>{STATUS_LABEL[m.match_status]}</Pill></div>
              {waiting > 0 ? <ManageLink to={`/match/${m.id}/requests`} icon={<MailIcon size={24} />} label={`Review ${waiting} ${waiting === 1 ? "request" : "requests"}`} strong /> : null}
              {!over && c.vacancies > 0 ? <ManageLink to={`/match/${m.id}/team`} icon={<UsersIcon size={24} />} label="Add from your team" /> : null}
              {!over ? <ManageLink to={`/match/${m.id}/requests`} icon={<UserSearchIcon size={24} />} label="Squad, requests and match time" /> : null}
              {open ? <ManageButton icon={<LinkIcon size={24} />} label="Invite link" onClick={() => setSheet("share")} /> : null}
              {open ? (
                <div className="flex items-center gap-3 py-3.5">
                  <div className="min-w-0 flex-1">
                    <label htmlFor="look-outside" className="text-[1.0625rem] font-semibold">Allow players outside your team</label>
                    <p className="d-sub mt-0.5">{m.open_to_outside ? "On. Players nearby see your team under \"Teams looking for players\" while this match has open spots, and can ask to join." : "Off. Only your team and the players you invite see this match's open spots."}</p>
                  </div>
                  <Switch id="look-outside" label="Allow players outside your team" checked={!!m.open_to_outside} onChange={(v) => { if (!outside.isPending) outside.mutate(v); }} />
                </div>
              ) : null}
              {moves.length && !over ? (
                <div className="flex flex-col gap-2.5 py-3.5">
                  <p className="text-[0.9375rem] text-[var(--d-ink-2)]">Move this match on</p>
                  <div className="flex flex-wrap gap-2">{moves.map((t) => <button key={t} type="button" className="d-btn-2 px-4 text-[0.9688rem]" disabled={transition.isPending} onClick={() => transition.mutate(t)}>{transition.isPending && transition.variables === t ? "Saving…" : TRANSITION_LABEL[t]}</button>)}</div>
                </div>
              ) : null}
              <p className="flex items-center justify-between gap-3 py-3 text-[0.9063rem] text-[var(--d-ink-2)]"><span>Match code</span><span className="select-all font-semibold tabular-nums text-[var(--d-ink)]">{m.match_code}</span></p>
              {m.allowed_transitions.includes("cancelled") ? <ManageButton icon={<CircleXIcon size={24} />} label="Call off this match" danger onClick={() => setSheet("calloff")} /> : null}
            </section>
          ) : null}
        </div>
      ) : (
        <div id="match-panel-squad" role="tabpanel" aria-labelledby="match-tab-squad" className="flex flex-col gap-4">
          <SquadSummary m={m} />
          {inSquad ? (
            roster.isPending ? <div className="h-40 animate-pulse rounded-[16px] bg-[#ece6dd] motion-reduce:animate-none" />
              : roster.isError ? <Flash tone="bad">We couldn't load the squad. <button type="button" className="font-semibold underline" onClick={() => void roster.refetch()}>Try again</button></Flash>
              : roster.data.active.length || c.extras?.length ? (
                <ul aria-label="Players" className="d-card divide-y divide-[var(--d-line)] px-4">
                  {roster.data.active.map((e) => (
                    <SquadRow key={e.player.id} e={e} you={e.player.id === user?.id} onOpen={() => setPeek({ id: e.player.id, name: e.player.full_name, image: e.player.profile_image, role: e.assigned_role })}
                      action={manager && !over ? <button type="button" aria-label={`Manage ${e.player.full_name}`} onClick={() => setManaging(e)} className="d-press grid size-11 shrink-0 place-items-center rounded-full text-[var(--d-ink)]"><MoreIcon size={22} /></button> : undefined} />
                  ))}
                  {(c.extras ?? []).map((name, i) => <GuestRow key={`extra-${i}`} name={name} />)}
                </ul>
              ) : <div className="d-card px-5 py-8 text-center"><p className="d-h2">Nobody has joined yet</p><p className="d-sub mt-1">{manager ? "Add players from your team or find players nearby." : "Players show here once the captain confirms them."}</p></div>
          ) : <p className="d-card flex items-center gap-3 px-4 py-4 text-[0.9688rem] text-[var(--d-ink-2)]"><LockIcon size={22} className="shrink-0" />The player list is shown to players in this match.</p>}

          {manager && !over ? (
            searching ? <Link to={`/match/${m.id}/players`} className="d-btn d-press"><UserSearchIcon size={22} />View search progress</Link>
              : waiting > 0 ? <Link to={`/match/${m.id}/requests`} className="d-btn d-press"><MailIcon size={22} />Review {waiting === 1 ? "request" : "requests"}</Link>
              : canFill ? <Link to={`/match/${m.id}/players`} className="d-btn d-press"><UserSearchIcon size={22} />{c.vacancies === 1 ? "Find the last player" : "Find players"}</Link>
              : <Link to={`/match/${m.id}/requests`} className="d-btn-2 d-press">Manage squad</Link>
          ) : null}
          {manager && !over && c.vacancies > 0 ? <Link to={`/match/${m.id}/team`} className="d-btn-2 d-press"><UsersIcon size={22} />Add from your team</Link> : null}
          {manager && !over && canFill ? <AvailablePlayers compact match={{ id: m.id, title: m.title }} seeAll={`/match/${m.id}/players?way=browse`} /> : null}
          {m.viewer_relation === "roster" && canFill ? (
            <>
              <Link to={`/match/${m.id}/find`} className="d-btn d-press"><UserSearchIcon size={22} />{c.vacancies === 1 ? "Find the last player" : "Find players"}</Link>
              <p className="d-sub text-center">Help fill the squad. The captain confirms who plays.</p>
            </>
          ) : null}
        </div>
      )}

      <AvailabilitySheet open={sheet === "availability"} onClose={() => setSheet(null)} entry={mine} busy={commit.isPending || withdraw.isPending}
        onYes={() => (mine?.commitment === "tentative" ? commit.mutate(null) : setSheet(null))} onMaybe={(n) => commit.mutate(n)} onLeave={() => withdraw.mutate()} />
      <MaybeSheet open={sheet === "maybe-join"} onClose={() => setSheet(null)} busy={join.isPending} confirm="Send request as maybe" onSend={(n) => join.mutate(n)} />
      <MaybeSheet open={sheet === "maybe-accept"} onClose={() => setSheet(null)} busy={answer.isPending} confirm="Accept as maybe" onSend={(n) => answer.mutate({ yes: true, note: n })} />
      <Sheet open={sheet === "share"} onClose={() => setSheet(null)} title="Share match">
        {sheet === "share" ? (manager && open ? <InviteBox matchId={m.id} title={m.title} /> : <ShareBox m={m} />) : null}
      </Sheet>
      <CallOffSheet open={sheet === "calloff"} onClose={() => setSheet(null)} squad={c.confirmed_total} busy={cancel.isPending} onCancel={(r) => cancel.mutate(r)} what={{ title: m.title, when: `${matchWhen(m).long}, ${matchWhen(m).start}`, where: shortPlace(m.venue) }} />
      <ManagePlayerSheet entry={managing} onClose={() => setManaging(null)} busy={remove.isPending} onRemove={(e) => remove.mutate(e.player.id)}
        onProfile={(e) => { setManaging(null); setPeek({ id: e.player.id, name: e.player.full_name, image: e.player.profile_image, role: e.assigned_role }); }} feeTo={feeTo} />
      <PlayerPeekSheet player={peek} onClose={() => setPeek(null)} />
    </>,
    () => setSheet("share"),
  );
}

const rowCls = "d-press flex min-h-[56px] w-full items-center gap-3.5 py-2 text-left text-[1.0625rem] font-semibold";
function ManageLink({ to, icon, label, strong }: { to: string; icon: ReactNode; label: string; strong?: boolean }) {
  return <Link to={to} className={cx(rowCls, strong ? "text-[var(--d-action)]" : "text-[var(--d-ink)]")}><span className="shrink-0">{icon}</span><span className="min-w-0 flex-1">{label}</span><ChevronRightIcon size={20} className="shrink-0" /></Link>;
}
function ManageButton({ icon, label, onClick, danger }: { icon: ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return <button type="button" onClick={onClick} className={cx(rowCls, danger ? "text-[#b42318]" : "text-[var(--d-ink)]")}><span className="shrink-0">{icon}</span><span className="min-w-0 flex-1">{label}</span><ChevronRightIcon size={20} className="shrink-0" /></button>;
}

const optionCls = (on: boolean) => cx("flex min-h-[56px] w-full items-center gap-3.5 rounded-[12px] border px-4 text-left text-[1.0625rem] font-semibold", on ? "border-[var(--d-green)] bg-[#e4f3e7] text-[#093d28]" : "border-[var(--d-line)] bg-white text-[var(--d-ink)]");
const noteCls = "min-h-[76px] w-full rounded-[12px] border border-[var(--d-line)] bg-white px-3.5 py-3 text-[1rem] outline-none focus:border-[var(--d-green)]";

/** "Can you make it?": yes, not sure (with a note for the captain), or can't play (asks before giving the place up). */
function AvailabilitySheet({ open, onClose, entry, busy, onYes, onMaybe, onLeave }: { open: boolean; onClose: () => void; entry?: Entry; busy: boolean; onYes: () => void; onMaybe: (note: string) => void; onLeave: () => void }) {
  const current = entry?.commitment === "tentative" ? "maybe" : "yes";
  const [pick, setPick] = useState<"yes" | "maybe" | "no" | null>(null);
  const [note, setNote] = useState("");
  const [was, setWas] = useState(false);
  if (open !== was) { setWas(open); if (open) { setPick(null); setNote(entry?.commitment === "tentative" ? entry.commitment_note ?? "" : ""); } }
  const choice = pick ?? current;
  return (
    <Sheet open={open} onClose={busy ? () => undefined : onClose} title={pick === "no" ? "Leave this match?" : "Can you make it?"}>
      {pick === "no" ? (
        <div className="dash font-ui flex flex-col gap-4">
          <p className="text-[1rem]">Your place will become available to another player. Your captain will be told.</p>
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" className="d-btn-2" disabled={busy} onClick={() => setPick(null)}>Keep my spot</button>
            <button type="button" className="d-btn !bg-[#b42318]" disabled={busy} onClick={onLeave}>{busy ? "Leaving…" : "Leave match"}</button>
          </div>
        </div>
      ) : (
        <div className="dash font-ui flex flex-col gap-3">
          <div role="radiogroup" aria-label="Can you make it?" className="flex flex-col gap-2.5">
            <button type="button" role="radio" aria-checked={choice === "yes"} className={optionCls(choice === "yes")} onClick={() => setPick("yes")}><CircleCheckIcon size={24} />Yes, I'll play</button>
            <button type="button" role="radio" aria-checked={choice === "maybe"} className={optionCls(choice === "maybe")} onClick={() => setPick("maybe")}><QuestionIcon size={24} />I'm not sure yet</button>
            <button type="button" role="radio" aria-checked={false} className={optionCls(false)} onClick={() => setPick("no")}><CircleXIcon size={24} />I can't play</button>
          </div>
          {choice === "maybe" ? (
            <label className="block"><span className="mb-1.5 block text-[0.9375rem] font-semibold">Note for your captain <span className="font-normal text-[var(--d-ink-2)]">(optional)</span></span>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={2} placeholder="Waiting for work confirmation" className={noteCls} />
              <span className="d-sub mt-1 block">Only you and your captain see this.</span></label>
          ) : null}
          <button type="button" className="d-btn d-press mt-1" disabled={busy} onClick={() => (choice === "maybe" ? onMaybe(note.trim() || "Not sure yet") : onYes())}>{busy ? "Saving…" : "Save"}</button>
        </div>
      )}
    </Sheet>
  );
}

function MaybeSheet({ open, onClose, busy, confirm, onSend }: { open: boolean; onClose: () => void; busy: boolean; confirm: string; onSend: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <Sheet open={open} onClose={busy ? () => undefined : onClose} title="Not sure yet?">
      <div className="dash font-ui flex flex-col gap-3">
        <p className="d-sub">Tell the captain what it depends on, or when you'll know.</p>
        <textarea aria-label="Note for the captain" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={2} placeholder="Waiting for work confirmation" className={noteCls} />
        <div className="grid grid-cols-[auto_1fr] gap-2.5"><button type="button" className="d-btn-2 px-5" disabled={busy} onClick={onClose}>Back</button><button type="button" className="d-btn" disabled={busy} onClick={() => onSend(note.trim() || "Not sure yet")}>{busy ? "Sending…" : confirm}</button></div>
      </div>
    </Sheet>
  );
}

/** Captain's choices for one squad player. Payment details stay on the fee screens. */
function ManagePlayerSheet({ entry, onClose, busy, onRemove, onProfile, feeTo }: { entry: Entry | null; onClose: () => void; busy: boolean; onRemove: (e: Entry) => void; onProfile: (e: Entry) => void; feeTo?: string }) {
  const [sure, setSure] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  if ((entry?.player.id ?? null) !== key) { setKey(entry?.player.id ?? null); setSure(false); }
  const first = entry?.player.full_name.split(" ")[0] ?? "";
  return (
    <Sheet open={!!entry} onClose={busy ? () => undefined : onClose} title={entry?.player.full_name}>
      {entry ? (
        <div className="dash font-ui flex flex-col gap-3">
          <p className="d-sub">{[roleName(entry.assigned_role), entry.is_captain ? "Captain" : entry.is_co_captain ? "Co-captain" : null, entry.commitment === "tentative" ? "Maybe" : "Confirmed"].filter(Boolean).join(" · ")}</p>
          {entry.commitment === "tentative" && entry.commitment_note ? <p className="rounded-[12px] bg-[#fff0c8] px-3.5 py-3 text-[0.9375rem] text-[#895511]">{first}'s note: {entry.commitment_note}</p> : null}
          <p className="d-sub">{entry.contribution_type === "payee" ? `${first} shares the match fee.` : `${first} plays free.`}{feeTo ? <> <Link to={`${feeTo}&view=edit&step=2`} className="font-semibold text-[var(--d-action)] underline underline-offset-2">Edit player shares</Link></> : null}</p>
          <button type="button" className="d-btn-2" onClick={() => onProfile(entry)}>View profile</button>
          {entry.is_captain ? null : sure ? (
            <>
              <p className="text-[1rem]">Remove {entry.player.full_name} from the squad? They will be told, and the place opens up.</p>
              <div className="grid grid-cols-2 gap-2.5"><button type="button" className="d-btn-2" disabled={busy} onClick={() => setSure(false)}>Keep</button><button type="button" className="d-btn !bg-[#b42318]" disabled={busy} onClick={() => onRemove(entry)}>{busy ? "Removing…" : "Remove"}</button></div>
            </>
          ) : <button type="button" className="min-h-11 text-[1rem] font-semibold text-[#b42318]" onClick={() => setSure(true)}>Remove from squad</button>}
        </div>
      ) : null}
    </Sheet>
  );
}

function CallOffSheet({ open, onClose, squad, busy, onCancel, what }: { open: boolean; onClose: () => void; squad: number; busy: boolean; onCancel: (reason: string) => void; what: { title: string; when: string; where: string | null } }) {
  const [reason, setReason] = useState("");
  const hold = useFx("hold");   // motion trial: the red button is held for 900 ms; two plain steps stay available
  // every opening starts at the first step, even one that comes while the sheet is still sliding away
  const [seen, setSeen] = useState({ open, n: 0 });
  if (seen.open !== open) setSeen({ open, n: seen.n + (open ? 1 : 0) });
  return (
    <Sheet open={open} onClose={busy ? () => undefined : onClose} title="Call off the match?">
      <div className="dash font-ui flex flex-col gap-3">
        {hold ? <p data-testid="calloff-what" className="rounded-[12px] border border-[var(--d-line)] px-3.5 py-2.5 text-[1rem]"><span className="block font-semibold">{what.title}</span><span className="block text-[0.9375rem] text-[var(--d-ink-2)]">{[what.when, what.where].filter(Boolean).join(" · ")}</span></p> : null}
        <p className="text-[1rem]">{squad > 0 ? `${squad} ${squad === 1 ? "player" : "players"} will be told, and any shared fees are closed.` : "It disappears from everyone's upcoming matches."} This can't be undone.</p>
        <label className="block"><span className="mb-1.5 block text-[0.9375rem] font-semibold">Reason</span>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} rows={2} placeholder="e.g. Ground waterlogged" className={noteCls} /></label>
        {hold ? (
          <HoldToConfirm key={seen.n} action="Call it off" holdLabel="Hold to call off" yesLabel="Yes, call it off" busyLabel="Calling off…" backLabel="Keep match"
            question={`Call off ${what.title} on ${what.when}?`} busy={busy} disabled={reason.trim().length < 3}
            onConfirm={() => onCancel(reason.trim())} onBack={onClose} className="d-btn !bg-[#b42318]" secondaryClassName="d-btn-2" />
        ) : <div className="grid grid-cols-2 gap-2.5"><button type="button" className="d-btn-2" disabled={busy} onClick={onClose}>Keep match</button><button type="button" className="d-btn !bg-[#b42318]" disabled={busy || reason.trim().length < 3} onClick={() => onCancel(reason.trim())}>{busy ? "Calling off…" : "Call it off"}</button></div>}
      </div>
    </Sheet>
  );
}

function useCopied() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (what: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 1800); } catch { setCopied("failed"); } };
  return { copied, copy };
}

/** Sharing for players: the page's own address, which only opens for people who can already see this match. */
function ShareBox({ m }: { m: Match }) {
  const { copied, copy } = useCopied();
  const w = matchWhen(m);
  const url = location.href.split("?")[0]!;
  const ground = m.venue.restricted ? shortPlace(m.venue) : [m.venue.name, shortPlace(m.venue)].filter(Boolean).join("\n");
  const spots = m.composition.vacancies > 0 && !isOver(m.match_status) ? `${m.composition.vacancies} ${m.composition.vacancies === 1 ? "spot" : "spots"} available` : null;
  const details = [m.title, "", w.long, w.time, ground ? `\n${ground}` : null, spots ? `\n${spots}` : null].filter((x) => x !== null).join("\n");
  const message = `${details}\n\nOpen on OneShort:\n${url}`;
  const canShare = typeof navigator !== "undefined" && !!navigator.share;
  return (
    <div className="dash font-ui flex flex-col gap-2.5">
      <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-[12px] bg-[var(--d-cream)] px-3.5 py-3 font-ui text-[0.9375rem] text-[var(--d-ink)]">{message}</pre>
      <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" className="d-btn d-press"><MessageIcon size={20} />Share on WhatsApp</a>
      {canShare ? <button type="button" className="d-btn-2" onClick={() => void navigator.share({ title: m.title, text: details, url }).catch(() => undefined)}><ShareOutIcon size={20} />Share using phone</button> : null}
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" className="d-btn-2" onClick={() => void copy("link", url)}><CopyIcon size={18} />{copied === "link" ? "Copied" : "Copy match link"}</button>
        <button type="button" className="d-btn-2" onClick={() => void copy("details", details)}><CopyIcon size={18} />{copied === "details" ? "Copied" : "Copy details"}</button>
      </div>
      {!isOver(m.match_status) ? <button type="button" className="d-link self-center" onClick={() => { const u = URL.createObjectURL(new Blob([calendarFile(m, url)], { type: "text/calendar" })); const a = Object.assign(document.createElement("a"), { href: u, download: "oneshort-match.ics" }); document.body.append(a); a.click(); a.remove(); }}><CalendarPlusIcon size={20} />Add to calendar</button> : null}
      <p className="d-sub text-center">People need a OneShort account to open this link. To bring in new players, ask your captain for the invite link.</p>
    </div>
  );
}

/** Captain's invite link: picture, WhatsApp, copy, and a new link when the old one should stop working. */
function InviteBox({ matchId, title }: { matchId: string; title: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["invite-link", matchId], queryFn: () => api<Invite>(`/matches/${matchId}/invite-link`, { method: "POST" }) });
  const rotate = useMutation({ mutationFn: () => api<Invite>(`/matches/${matchId}/invite-link`, { method: "POST", query: { rotate: true } }), onSuccess: (d) => { qc.setQueryData(["invite-link", matchId], d); setAsk(false); } });
  const { copied, copy } = useCopied();
  const [ask, setAsk] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const link = q.data ? (q.data.url ?? `${location.origin}${q.data.path}`) : null;
  // The server writes the message without the link (it may not know the public address); always add it here.
  // Location as a tappable map link first, then the join link.
  const where = q.data?.location && q.data.map_path ? `📍 ${q.data.location}\n${q.data.url ? q.data.url.slice(0, -q.data.path.length) : location.origin}${q.data.map_path}\n\n` : "";
  const message = q.data ? `${where}${q.data.message || title}\n${link}` : "";
  const picture = q.data ? `${API_URL}/join/${q.data.code}/card.png?v=${q.data.joined.length}-${q.data.uses}` : null;
  const withPicture = useMutation({
    mutationFn: async () => {
      const blob = await (await fetch(`${picture!}&layout=list`)).blob();
      const file = new File([blob], "oneshort-match.png", { type: "image/png" });
      if (!navigator.canShare?.({ files: [file] })) throw new Error("no-share");
      await navigator.clipboard.writeText(message).catch(() => undefined);   // some apps drop the caption when a picture is attached
      await navigator.share({ files: [file], text: message });
    },
    onSuccess: () => setNote("Message copied too. If the picture arrives without its text, paste it as the caption."),
    onError: (e) => { if ((e as Error).name !== "AbortError") setNote((e as Error).message === "no-share" ? "This browser can't attach the picture. Use WhatsApp below: the picture shows above the message from the link." : "Couldn't share the picture. Use WhatsApp below instead."); },
  });
  if (q.isPending) return <div className="h-48 animate-pulse rounded-[12px] bg-[#ece6dd] motion-reduce:animate-none" />;
  if (q.isError) return <Flash tone="bad">{friendly(q.error, "We couldn't make the invite link. Please try again.") || errorText(q.error)}</Flash>;
  return (
    <div className="dash font-ui flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3"><p className="text-[1.0625rem] font-semibold">Invite link</p><p className="d-sub">{q.data.joined.length} joined · {q.data.uses}/{q.data.max_uses} uses</p></div>
      {picture ? <img src={picture} alt={`Match picture for ${title}`} width={1200} height={630} loading="lazy" className="aspect-[1200/630] w-full rounded-[12px] border border-[var(--d-line)] bg-[#ece6dd]" /> : null}
      <button type="button" className="d-btn d-press" disabled={withPicture.isPending} onClick={() => withPicture.mutate()}><ShareOutIcon size={20} />{withPicture.isPending ? "Opening…" : "Share with picture"}</button>
      {note ? <p className="d-sub">{note}</p> : null}
      <p className="truncate rounded-[12px] bg-[var(--d-cream)] px-3.5 py-3 text-[0.9375rem] text-[var(--d-ink-2)]">{link}</p>
      <div className="grid grid-cols-2 gap-2.5">
        <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" className="d-btn-2"><MessageIcon size={20} />WhatsApp</a>
        <button type="button" className="d-btn-2" onClick={() => void copy("msg", message)}><CopyIcon size={18} />{copied === "msg" ? "Copied" : "Copy"}</button>
      </div>
      {ask ? (
        <div className="flex flex-col gap-2 rounded-[12px] border border-[var(--d-line)] p-3">
          <p className="text-[0.9688rem]">Make a new link? The old one stops working.</p>
          <div className="grid grid-cols-2 gap-2.5"><button type="button" className="d-btn-2" onClick={() => setAsk(false)}>Keep link</button><button type="button" className="d-btn" disabled={rotate.isPending} onClick={() => rotate.mutate()}>{rotate.isPending ? "Making…" : "Make new link"}</button></div>
        </div>
      ) : <div className="flex items-center justify-between gap-3"><p className="d-sub">Expires {when(q.data.expires_at)}</p><button type="button" className="d-link" onClick={() => setAsk(true)}>New link</button></div>}
    </div>
  );
}
