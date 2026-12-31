/**
 * Squad and requests for one match (captains): who has joined, the request board (waiting / accepted / declined
 * invitations and join requests, confirm a spot, chat, close or reopen the request), the match time tools and
 * calling the match off. Route /match/:id/requests. Finding new players is the Find players screen.
 */
import { formatDateTime, type S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { CancelMatch, CaptainOnly, ChatButtons, FillBar, Group, MatchTimeTools, type Match } from "@/components/challenge-bits";
import { Roll } from "@/components/fx/roll";
import { ErrorBox } from "@/components/money-bits";
import { Page } from "@/components/motion";
import { Header } from "@/components/shell";
import { Notice } from "@/components/team-bits";
import { Avatar, Button, Card, Chip, Empty, Icon, Kicker, Muted, Skeleton, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { roleLabel } from "@/lib/format";

type Invitation = S<"InvitationOut">;

export default function MatchRequestsScreen() {
  return <Page><CaptainOnly><Requests /></CaptainOnly></Page>;
}

function Requests() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const one = useQuery({ queryKey: ["match", id], enabled: !!id, queryFn: () => api<Match>(`/matches/${id}`) });
  const match = one.data && one.data.viewer_relation === "manager" ? one.data : null;
  const refresh = () => { for (const k of [["my-matches"], ["match", id], ["matches"]]) void qc.invalidateQueries({ queryKey: k }); };
  const canFill = !!match && ["published", "recruiting", "squad_confirmed"].includes(match.match_status) && match.composition.vacancies > 0;
  const addTeam = !!match && match.composition.vacancies > 0 && !["completed", "cancelled"].includes(match.match_status);
  return (
    <>
      <Header title="Squad and requests" kicker={match?.title ?? "Your match"} back />
      {one.isLoading ? <div className="space-y-3"><Skeleton className="h-24 rounded-card" /><Skeleton className="h-40 rounded-card" /></div>
        : one.isError ? <Empty icon="error" title="Couldn't open this match" body={errorText(one.error)} action={<Button variant="secondary" onClick={() => void one.refetch()}>Try again</Button>} />
        : !match ? <Empty icon="lock" title="Only the captain can manage this squad" body="Ask the captain or co-captain of this match." action={<Button variant="secondary" onClick={() => nav(`/match/${id}`)}>Open match</Button>} />
        : (
          <div className="flex flex-col gap-10">
            {canFill || addTeam ? (
              <div className="flex flex-col gap-3">
                {canFill ? <Button full icon="person_search" onClick={() => nav(`/match/${match.id}/players`)}>{match.composition.vacancies === 1 ? "Find the last player" : "Find players"}</Button> : null}
                {addTeam ? <Button variant="secondary" full icon="group_add" onClick={() => nav(`/match/${match.id}/team`)}>Add from your team</Button> : null}
              </div>
            ) : null}
            <MatchTimeTools m={match} onDone={refresh} />
            <SquadSoFar match={match} />
            <RegularsFirst matchId={match.id} />
            <RequestBoard match={match} onCancelled={() => { refresh(); nav("/matches", { replace: true }); }} />
          </div>
        )}
    </>
  );
}

function SquadSoFar({ match }: { match: Match }) {
  const nav = useNavigate();
  const r = useQuery({ queryKey: ["roster", match.id], queryFn: () => api<S<"RosterOut">>(`/matches/${match.id}/roster`) });
  const rows = r.data?.active ?? [];
  return (
    <Group title={<>In the squad · <Roll value={match.composition.confirmed_total} />/{match.composition.capacity}</>}>
      {r.isPending ? <Skeleton className="h-24 rounded-card" /> : r.isError ? <ErrorBox error={r.error} onRetry={() => void r.refetch()} /> : !rows.length ? <Muted>Nobody has joined yet.</Muted> : (
        <div className="overflow-hidden rounded-card bg-surface hairline">
          {rows.slice(0, 8).map((e, i) => (
            <div key={e.player.id} className={cx("flex min-h-12 items-center gap-3 px-4 py-2.5", i > 0 && "border-t border-line")}>
              <Avatar src={mediaUrl(e.player.profile_image)} name={e.player.full_name} size={32} />
              <span className="min-w-0 flex-1 truncate text-body">{e.player.full_name}{e.is_captain ? " (C)" : ""}</span>
              {e.commitment === "tentative" ? <Chip tone="warn">Tentative</Chip> : e.assigned_role ? <span className="text-micro text-muted">{roleLabel(e.assigned_role)}</span> : null}
            </div>
          ))}
          {rows.length > 8 ? <button type="button" onClick={() => nav(`/match/${match.id}`)} className="min-h-12 w-full border-t border-line px-4 text-left text-small font-semibold text-accent-deep">+{rows.length - 8} more</button> : null}
        </div>
      )}
    </Group>
  );
}

const STATUS: Record<string, { label: string; tone: "neutral" | "ok" | "warn" | "bad" | "dot" }> = {
  pending: { label: "Waiting", tone: "warn" }, accepted: { label: "Accepted", tone: "dot" }, confirmed: { label: "Confirmed", tone: "ok" },
  rejected: { label: "Declined", tone: "bad" }, expired: { label: "Expired", tone: "neutral" }, cancelled: { label: "Withdrawn", tone: "neutral" },
};

function RequestBoard({ match, onCancelled }: { match: Match; onCancelled: () => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const invs = useQuery({ queryKey: ["match-invitations", match.id], queryFn: () => api<Invitation[]>(`/matches/${match.id}/invitations`), refetchInterval: 15_000 });
  const m = useQuery({ queryKey: ["match", match.id], queryFn: () => api<Match>(`/matches/${match.id}`), initialData: match });
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const refresh = () => { for (const k of [["match-invitations", match.id], ["match", match.id], ["my-matches"]]) void qc.invalidateQueries({ queryKey: k }); };
  const confirm = useMutation({ mutationFn: (iid: string) => api(`/invitations/${iid}/confirm`, { method: "POST" }), onSuccess: () => { setMsg({ tone: "ok", text: "Spot confirmed." }); refresh(); }, onError: (e) => setMsg({ tone: "bad", text: errorText(e) }) });
  const move = useMutation({
    mutationFn: (to: string) => api(`/matches/${match.id}/transition`, { method: "POST", body: { to } }),
    onSuccess: (_r, to) => { setMsg({ tone: "ok", text: to === "squad_confirmed" ? "Request closed: squad confirmed. No new invitations or join requests." : "Request reopened. You can invite players again." }); refresh(); },
    onError: (e) => setMsg({ tone: "bad", text: errorText(e) }),
  });
  const cur = m.data ?? match;
  const rows = (invs.data ?? []).filter((i) => i.direction === "invite" || i.invitation_status !== "cancelled");
  const counts = rows.reduce<Record<string, number>>((a, i) => ({ ...a, [i.invitation_status]: (a[i.invitation_status] ?? 0) + 1 }), {});
  const closed = cur.match_status === "squad_confirmed";
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <Kicker>Your request board</Kicker>
        <Button variant="ghost" size="sm" trailing="chevron_right" onClick={() => nav(`/match/${match.id}`)}>Match page</Button>
      </div>
      <Card className="flex flex-col gap-4">
        <div>
          <h3 className="truncate text-title">{cur.title}</h3>
          <Muted>{formatDateTime(cur.start_at, cur.timezone)} · {closed ? "Closed (squad confirmed)" : "Open for players"}</Muted>
        </div>
        <FillBar filled={cur.composition.confirmed_total} total={cur.composition.capacity} />
        <div className="flex flex-wrap gap-2">{(["pending", "accepted", "confirmed", "rejected"] as const).map((s) => <Chip key={s} tone={STATUS[s]!.tone}>{STATUS[s]!.label} {counts[s] ?? 0}</Chip>)}</div>
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        {invs.isPending ? <Skeleton className="h-16 rounded-2xl" /> : invs.isError ? <ErrorBox error={invs.error} onRetry={() => void invs.refetch()} /> : !rows.length ? (
          <Muted>No requests yet. Use Find players to invite someone. You can chat with them straight away.</Muted>
        ) : rows.map((i) => {
          const st = STATUS[i.invitation_status] ?? { label: i.invitation_status, tone: "neutral" as const };
          return (
            <div key={i.id} className="flex flex-col gap-2.5 border-t border-line pt-3">
              <div className="flex items-center gap-3">
                <Avatar src={mediaUrl(i.player.profile_image)} name={i.player.full_name} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold">{i.player.full_name}</span>
                  <span className="block truncate text-micro text-muted">{i.proposed_role ? roleLabel(i.proposed_role) : "Any role"} · {i.direction === "request" ? "asked to join" : "invited"}</span>
                </span>
                <Chip tone={st.tone}>{st.label}</Chip>
              </div>
              {i.invitation_status === "accepted" ? <Button size="sm" full icon="how_to_reg" loading={confirm.isPending && confirm.variables === i.id} onClick={() => confirm.mutate(i.id)}>Confirm spot</Button> : null}
              {i.can_chat ? <ChatButtons invitationId={i.id} /> : null}
            </div>
          );
        })}
        {cur.allowed_transitions.includes("squad_confirmed") ? (
          <Button variant="secondary" full icon="lock" loading={move.isPending} onClick={() => move.mutate("squad_confirmed")}>Close request · squad is confirmed</Button>
        ) : closed && cur.allowed_transitions.includes("recruiting") ? (
          <Button variant="secondary" full icon="lock_open" loading={move.isPending} onClick={() => move.mutate("recruiting")}>Reopen request</Button>
        ) : null}
        {cur.allowed_transitions.includes("cancelled") ? <CancelMatch id={match.id} squad={cur.composition.confirmed_total} onCancelled={onCancelled} /> : null}
      </Card>
    </section>
  );
}

function RegularsFirst({ matchId }: { matchId: string }) {
  const l = useQuery({ queryKey: ["invite-link", matchId], queryFn: () => api<S<"InviteLinkOut">>(`/matches/${matchId}/invite-link`, { method: "POST" }), refetchInterval: 20_000 });
  if (!l.data) return null;
  const url = l.data.url ?? `${location.origin}${l.data.path}`;
  return (
    <a href={`https://wa.me/?text=${encodeURIComponent(`${l.data.message}\n${url}`)}`} target="_blank" rel="noopener"
      className="flex min-h-14 items-center gap-3 rounded-card bg-accent-soft px-4 py-3 text-accent-deep">
      <Icon name="share" size={22} />
      <span className="flex-1"><span className="block text-body font-semibold">Ask your regulars first</span><span className="block text-micro">Share the squad link on WhatsApp</span></span>
      <Icon name="chevron_right" size={22} />
    </a>
  );
}
