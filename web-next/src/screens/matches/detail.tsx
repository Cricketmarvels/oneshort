/**
 * Match detail. Plain header card with time, venue and squad count for everyone. Captains: invite link with WhatsApp
 * share, status moves, fee split, roster management and cancel. Players: request to join, confirm or go
 * tentative, withdraw. Mirrors mobile/src/app/match/[id].tsx.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { type Match, Meta, STATUS_LABEL, StatusChip, TRANSITION_LABEL, formatLabel, isOpen, isOver, timeRange } from "@/components/match-bits";
import { Page, Reveal, Stagger, Item } from "@/components/motion";
import { type PeekPlayer, PlayerPeekSheet } from "@/components/player-peek";
import { BackButton } from "@/components/shell";
import { Avatar, Button, Card, Chip, Divider, Empty, Icon, Kicker, Muted, Skeleton, Switch, TextArea, cx } from "@/components/ui";
import { API_URL, api, errorText, mediaUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { plural, roleLabel, rupees, when } from "@/lib/format";

type Roster = S<"RosterOut">;
type Invite = S<"InviteLinkOut">;

export default function MatchDetailScreen() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["match", id], queryFn: () => api<Match>(`/matches/${id}`), enabled: !!id });
  const m = q.data;
  const manager = m?.viewer_relation === "manager";
  const inSquad = !!m && ["roster", "manager"].includes(m.viewer_relation);
  const roster = useQuery({ queryKey: ["roster", id], enabled: inSquad, queryFn: () => api<Roster>(`/matches/${id}/roster`) });
  const refreshAll = () => { void qc.invalidateQueries({ queryKey: ["match", id] }); void qc.invalidateQueries({ queryKey: ["roster", id] }); void qc.invalidateQueries({ queryKey: ["matches"] }); };
  const [flash, setFlash] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [peek, setPeek] = useState<PeekPlayer | null>(null);
  const fail = (e: unknown) => setFlash({ tone: "bad", text: errorText(e) });

  const join = useMutation({
    mutationFn: (note: string | null) => api(`/matches/${id}/join-requests`, { method: "POST", body: note ? { commitment: "tentative", commitment_note: note } : {} }),
    onSuccess: () => { setFlash({ tone: "ok", text: "Request sent. The captain confirms spots and you'll be notified." }); refreshAll(); }, onError: fail,
  });
  const answer = useMutation({
    mutationFn: (a: { yes: boolean; note?: string | null }) => api(`/invitations/${m!.my_invitation_id}/${a.yes ? "accept" : "reject"}`, { method: "POST", body: a.yes ? (a.note ? { commitment: "tentative", commitment_note: a.note } : {}) : {} }),
    onSuccess: (_r, a) => { setFlash({ tone: "ok", text: a.yes ? "You're in. The captain confirms your spot and you'll be notified." : "Declined. The captain has been told." }); refreshAll(); }, onError: fail,
  });
  const commit = useMutation({
    mutationFn: (note: string | null) => api(`/matches/${id}/commitment`, { method: "POST", body: note ? { commitment: "tentative", commitment_note: note } : { commitment: "confirmed" } }),
    onSuccess: () => { setFlash(null); refreshAll(); }, onError: fail,
  });
  const withdraw = useMutation({
    mutationFn: () => api(`/matches/${id}/withdraw`, { method: "POST", body: {} }),
    onSuccess: () => { qc.removeQueries({ queryKey: ["roster", id] }); refreshAll(); }, onError: fail,
  });
  const remove = useMutation({
    mutationFn: (playerId: string) => api(`/matches/${id}/roster/${playerId}`, { method: "PUT", body: { status: "removed" } }),
    onSuccess: refreshAll, onError: fail,
  });
  const transition = useMutation({
    mutationFn: (to: string) => api(`/matches/${id}/transition`, { method: "POST", body: { to, allow_short_squad: true } }),
    onSuccess: refreshAll, onError: fail,
  });
  const outside = useMutation({
    mutationFn: (on: boolean) => api(`/matches/${id}`, { method: "PUT", body: { open_to_outside: on } }),
    onSuccess: refreshAll, onError: fail,
  });
  const cancel = useMutation({
    mutationFn: (reason: string) => api(`/matches/${id}/cancel`, { method: "POST", body: { reason } }),
    onSuccess: () => { refreshAll(); nav("/matches"); }, onError: fail,
  });

  if (q.isPending) return <Page><div className="flex gap-3 pt-2"><BackButton /><Skeleton className="h-10 flex-1 rounded-full" /></div><Skeleton className="mt-5 h-56 rounded-card" /><Skeleton className="mt-4 h-8 w-2/3" /><Skeleton className="mt-6 h-32 rounded-card" /></Page>;
  if (q.isError || !m) return <Page><div className="pt-2"><BackButton to="/matches" /></div><Empty icon="search_off" title="Match not found" body="It may have been removed, or the link is wrong." action={<Button variant="secondary" onClick={() => nav("/matches")}>All matches</Button>} /></Page>;

  const over = isOver(m.match_status);
  const open = isOpen(m.match_status);
  const lookingFor = Object.entries(m.composition.required as Record<string, number>).map(([r, n]) => [r, n - ((m.composition.confirmed as Record<string, number>)[r] ?? 0)] as const).filter(([, n]) => n > 0);
  const mine = roster.data?.active.find((e) => e.player.id === user?.id);
  const moves = m.allowed_transitions.filter((t) => t !== "cancelled" && TRANSITION_LABEL[t]);
  const share = async () => {
    const text = `${m.title} · ${when(m.start_at)} at ${m.venue.name ?? m.venue.area ?? "the ground"}`;
    const url = location.href;
    try { if (navigator.share) await navigator.share({ title: m.title, text, url }); else { await navigator.clipboard.writeText(`${text}\n${url}`); setFlash({ tone: "ok", text: "Copied to clipboard." }); } } catch { /* user dismissed */ }
  };

  return (
    <Page>
      <div className="flex items-center justify-between pt-2">
        <BackButton to="/matches" />
        <Button variant="ghost" size="sm" icon="ios_share" onClick={() => void share()} aria-label="Share match">Share</Button>
      </div>

      <Reveal className="mt-4">
        <Card className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="kicker">{formatLabel(m.format)} · {m.category}</div>
            <StatusChip status={m.match_status} />
          </div>
          <h1 className="text-display">{m.title}</h1>
          <Divider />
          <div className="flex flex-col gap-1">
            <Meta icon="event">{when(m.start_at, { weekday: "long", day: "numeric", month: "long" })} · {timeRange(m.start_at, m.end_at, m.timezone)}</Meta>
            <Meta icon="groups">Hosted by {m.team_name} · {m.match_code}</Meta>
            {m.last_reschedule && !over ? <Meta icon="update" className="text-warn">Time changed. Was {when(m.last_reschedule.from_start)}{m.last_reschedule.reason ? ` · ${m.last_reschedule.reason}` : ""}</Meta> : null}
            {m.match_status === "cancelled" ? <Meta icon="block" className="text-bad">Called off{m.cancelled_reason ? `: ${m.cancelled_reason}` : ""}.</Meta> : null}
          </div>
        </Card>
      </Reveal>

      <AnimatePresence>{flash ? (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="status"
          className={cx("mt-4 flex items-start gap-2 rounded-2xl px-4 py-3 text-small", flash.tone === "ok" ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad")}>
          <Icon name={flash.tone === "ok" ? "check_circle" : "error"} size={20} /><span className="flex-1">{flash.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setFlash(null)}><Icon name="close" size={18} /></button>
        </motion.div>
      ) : null}</AnimatePresence>

      <Stagger className="mt-6 flex flex-col gap-4">
        {/* Squad count + join / request */}
        <Item>
          <Card className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              {m.match_status === "completed" ? (
                <div><Kicker>Squad</Kicker><div className="text-title">{plural(m.composition.played_total || m.composition.confirmed_total, "player")} played</div>
                  {m.composition.extras?.length ? <Muted>{m.composition.confirmed_total} in the squad · {m.composition.extras.length} added on the fee split</Muted> : null}</div>
              ) : <div><Kicker>Squad</Kicker><div className="text-title">{m.composition.confirmed_total} / {m.composition.capacity} joined</div></div>}
              {m.composition.vacancies > 0 && !over ? <Chip tone="dot">{plural(m.composition.vacancies, "spot")} left</Chip> : !over ? <Chip tone="ok">Squad full</Chip> : null}
            </div>
            {lookingFor.length ? <div className="flex flex-wrap gap-2">{lookingFor.map(([r, n]) => <Chip key={r} icon="person_search">{n} {roleLabel(r).toLowerCase()}{n === 1 ? "" : "s"}</Chip>)}</div> : null}
            {!manager && m.viewer_relation === "public" && open && m.composition.vacancies > 0 ? (
              m.my_invitation_status === "pending" ? <Muted>Request sent. The captain confirms spots and you'll be notified.</Muted>
                : <CommitChoice title="Request to join" busy={join.isPending} onConfirmed={() => join.mutate(null)} onTentative={(n) => join.mutate(n)} />
            ) : null}
            {m.viewer_relation === "invitee" && m.my_invitation_id ? (
              <div className="flex flex-col gap-3 border-t border-line pt-4">
                {m.my_invitation_direction === "invite" && m.my_invitation_status === "pending" ? (
                  <>
                    <div><div className="text-body font-semibold">{m.captain.full_name} asked you to play</div><Muted>Say yes or no, or message them first.</Muted></div>
                    <CommitChoice title="Accept" busy={answer.isPending} onConfirmed={() => answer.mutate({ yes: true })} onTentative={(n) => answer.mutate({ yes: true, note: n })} />
                    <Button variant="ghost" full disabled={answer.isPending} onClick={() => answer.mutate({ yes: false })}>Decline</Button>
                  </>
                ) : <Muted>{m.my_invitation_direction === "invite" ? "You said yes. The captain confirms your spot." : "Request sent. The captain confirms spots and you'll be notified."}</Muted>}
                <Button variant="secondary" full icon="chat_bubble" onClick={() => nav(`/chat/${m.my_invitation_id}`)}>Message {m.captain.full_name.split(" ")[0]}</Button>
              </div>
            ) : null}
            {!manager && !inSquad && m.viewer_relation !== "invitee" ? <Muted>A request is not a confirmed spot until the captain accepts it.</Muted> : null}
          </Card>
        </Item>

        {/* Captain: invite link */}
        {manager && open ? <Item><InviteCard matchId={m.id} title={m.title} /></Item> : null}

        {/* Captain: show this match's open places to players outside the team */}
        {manager && open ? (
          <Item>
            <Card className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <label htmlFor="look-outside" className="text-title">Look for players from outside</label>
                <Muted className="mt-0.5">{m.open_to_outside ? "On. Players nearby see your team under \"Teams looking for players\" while this match has open spots." : "Off. Only your team and the players you invite see this match's open spots."}</Muted>
              </div>
              <Switch id="look-outside" label="Look for players from outside" checked={!!m.open_to_outside} onChange={(v) => { if (!outside.isPending) outside.mutate(v); }} />
            </Card>
          </Item>
        ) : null}

        {/* Captain: status moves */}
        {manager && moves.length && !over ? (
          <Item>
            <Card className="flex flex-col gap-3">
              <Kicker>Status · {STATUS_LABEL[m.match_status]}</Kicker>
              <div className="flex flex-wrap gap-2">{moves.map((t) => <Button key={t} size="sm" variant="secondary" loading={transition.isPending && transition.variables === t} onClick={() => transition.mutate(t)}>{TRANSITION_LABEL[t]}</Button>)}</div>
            </Card>
          </Item>
        ) : null}

        {/* Venue */}
        <Item>
          <Card className="flex items-start gap-3">
            <Icon name="pin_drop" size={22} className="mt-0.5 text-accent" />
            <div className="min-w-0 flex-1">
              <div className="text-body font-semibold">{m.venue.name ?? [m.venue.area, m.venue.city].filter(Boolean).join(", ")}</div>
              <Muted>{m.venue.restricted ? "Exact venue is shared once you're in the squad" : [m.venue.address, m.venue.area, m.venue.city].filter(Boolean).join(", ")}</Muted>
            </div>
            {!m.venue.restricted && m.venue.lat != null ? <a className="shrink-0" href={`https://www.google.com/maps/search/?api=1&query=${m.venue.lat},${m.venue.lng}`} target="_blank" rel="noreferrer"><Button size="sm" variant="ghost" icon="map">Map</Button></a> : null}
          </Card>
        </Item>

        {/* Fee */}
        <Item>
          <Card className="flex flex-col gap-3">
            <div className="flex items-center gap-2"><Icon name="payments" size={22} className="text-accent" /><span className="text-title">Match fee</span></div>
            <Muted>
              {m.per_head_fee_paise ? `${rupees(m.per_head_fee_paise)} suggested per player (estimate set by the captain).` : "No fee estimate yet."}
              {m.my_contribution_type ? ` You're ${m.my_contribution_type === "payee" ? "paying" : "playing free"}.` : ""}
            </Muted>
            {manager ? <Button variant="secondary" icon="call_split" onClick={() => nav(`/fee?ledger=${m.id}&title=${encodeURIComponent(m.title)}`)}>Split match fee</Button>
              : m.viewer_relation === "roster" ? <Button variant="secondary" icon="receipt_long" onClick={() => nav(`/fee?ledger=${m.id}&title=${encodeURIComponent(m.title)}`)}>View fee split</Button> : null}
          </Card>
        </Item>

        {/* Roster */}
        <Item>
          <Card className="flex flex-col gap-3">
            <Kicker>{m.match_status === "completed" ? `Who played · ${m.composition.played_total || m.composition.confirmed_total}` : `Squad · ${m.composition.confirmed_total}/${m.composition.capacity}`}</Kicker>
            <div className="flex flex-col">
              {Object.entries(m.composition.required as Record<string, number>).map(([role, need]) => (
                <div key={role} className="flex justify-between py-1 text-small"><span>{roleLabel(role)}</span><span className="font-semibold">{(m.composition.confirmed as Record<string, number>)[role] ?? 0}/{need}</span></div>
              ))}
            </div>
            {inSquad ? (
              roster.isPending ? <Skeleton className="h-24 rounded-2xl" /> : roster.data?.active.length ? (
                <><Divider />
                  <ul className="flex flex-col">
                    {roster.data.active.map((e) => (
                      <li key={e.player.id} className="flex items-center gap-3 py-1">
                        <button type="button" aria-label={`View ${e.player.full_name}'s profile`} onClick={() => setPeek({ id: e.player.id, name: e.player.full_name, image: e.player.profile_image, role: e.assigned_role })}
                          className="-mx-2 flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 py-1 text-left transition-colors active:bg-surface-2 hover:bg-surface-2">
                          <Avatar src={mediaUrl(e.player.profile_image)} name={e.player.full_name} size={36} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-small font-semibold">{e.player.full_name}{e.is_captain ? " (C)" : ""}</div>
                            <div className="text-micro text-muted">{[e.assigned_role ? roleLabel(e.assigned_role) : null, e.commitment === "tentative" ? `Tentative${e.commitment_note ? `: ${e.commitment_note}` : ""}` : null].filter(Boolean).join(" · ")}</div>
                          </div>
                          <Icon name="chevron_right" size={18} className="shrink-0 text-muted" />
                        </button>
                        <Chip tone={e.contribution_type === "payee" ? "neutral" : "dot"}>{e.contribution_type === "payee" ? "Pays" : "Free"}</Chip>
                        {manager && !e.is_captain && !over ? <Button size="sm" variant="ghost" aria-label={`Remove ${e.player.full_name}`} icon="person_remove" loading={remove.isPending && remove.variables === e.player.id} onClick={() => { if (confirm(`Remove ${e.player.full_name} from the squad?`)) remove.mutate(e.player.id); }} /> : null}
                      </li>
                    ))}
                    {(m.composition.extras ?? []).map((name, i) => (
                      <li key={`extra-${i}`} className="flex items-center gap-2 border-t border-line/60 py-1.5">
                        <div className="-mx-2 flex min-h-12 min-w-0 flex-1 items-center gap-3 px-2 py-1">
                          <Avatar name={name} size={36} />
                          <div className="min-w-0 flex-1"><div className="truncate text-small font-semibold">{name}</div><div className="text-micro text-muted">Added on the fee split</div></div>
                        </div>
                        <Chip tone="neutral">Guest</Chip>
                      </li>
                    ))}
                  </ul></>
              ) : <Muted>Nobody has joined yet.</Muted>
            ) : <Meta icon="lock">The squad list is visible to players in the match.</Meta>}
          </Card>
        </Item>

        {/* Player: my spot */}
        {m.viewer_relation === "roster" && !over ? (
          <Item>
            <Card className="flex flex-col gap-3">
              <div className="text-title">Your spot</div>
              <Muted>{mine?.commitment === "tentative" ? `You're tentative${mine.commitment_note ? `: ${mine.commitment_note}` : ""}` : "You're confirmed for this match."}</Muted>
              {m.composition.vacancies > 0 && ["published", "recruiting", "squad_confirmed"].includes(m.match_status)
                ? <Button variant="secondary" icon="person_search" onClick={() => nav(`/match/${m.id}/find`)}>Find a player · {m.composition.vacancies} short</Button> : null}
              {mine?.commitment === "tentative" ? <Button loading={commit.isPending} icon="check" onClick={() => commit.mutate(null)}>I'm confirmed now</Button>
                : <TentativeToggle busy={commit.isPending} onTentative={(n) => commit.mutate(n)} />}
              <Button variant="ghost" loading={withdraw.isPending} onClick={() => { if (confirm("Withdraw from this squad? The captain will be told.")) withdraw.mutate(); }}>Withdraw from squad</Button>
            </Card>
          </Item>
        ) : null}

        {/* Captain: cancel */}
        {manager && m.allowed_transitions.includes("cancelled") ? <Item><CancelCard squad={m.composition.confirmed_total} busy={cancel.isPending} onCancel={(r) => cancel.mutate(r)} /></Item> : null}
      </Stagger>
      <PlayerPeekSheet player={peek} onClose={() => setPeek(null)} />
    </Page>
  );
}

/** Confirmed or tentative (with a note) in one control. */
function CommitChoice({ title, busy, onConfirmed, onTentative }: { title: string; busy: boolean; onConfirmed: () => void; onTentative: (note: string) => void }) {
  const [tent, setTent] = useState(false);
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-col gap-2">
      {!tent ? (
        <div className="flex gap-2">
          <Button full loading={busy} icon="check" onClick={onConfirmed}>{title}</Button>
          <Button variant="secondary" onClick={() => setTent(true)}>Maybe</Button>
        </div>
      ) : (
        <>
          <TextArea label="Why tentative?" placeholder="e.g. Depends on work, will confirm by Friday" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2">
            <Button full loading={busy} onClick={() => onTentative(note.trim() || "Tentative")}>Send as tentative</Button>
            <Button variant="ghost" onClick={() => setTent(false)}>Back</Button>
          </div>
        </>
      )}
    </div>
  );
}

function TentativeToggle({ busy, onTentative }: { busy: boolean; onTentative: (note: string) => void }) {
  const [on, setOn] = useState(false);
  if (!on) return <Button variant="secondary" onClick={() => setOn(true)}>Change to tentative</Button>;
  return <CommitChoice title="Stay confirmed" busy={busy} onConfirmed={() => setOn(false)} onTentative={onTentative} />;
}

/** Invite link for the squad: create or rotate, copy, share to WhatsApp. */
function InviteCard({ matchId, title }: { matchId: string; title: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["invite-link", matchId], queryFn: () => api<Invite>(`/matches/${matchId}/invite-link`, { method: "POST" }) });
  const rotate = useMutation({ mutationFn: () => api<Invite>(`/matches/${matchId}/invite-link`, { method: "POST", query: { rotate: true } }), onSuccess: (d) => qc.setQueryData(["invite-link", matchId], d) });
  const [copied, setCopied] = useState(false);
  const link = q.data ? (q.data.url ?? `${location.origin}${q.data.path}`) : null;
  // The server writes the message without the link (it may not know the public address); always add it here.
  // Location as a tappable map link first, then the join link. (The map link's page carries the match picture too,
  // because chat apps preview the first link in a message.)
  const where = q.data?.location && q.data.map_path ? `📍 ${q.data.location}\n${q.data.url ? q.data.url.slice(0, -q.data.path.length) : location.origin}${q.data.map_path}\n\n` : "";
  const message = q.data ? `${where}${q.data.message || title}\n${link}` : "";
  const copy = async () => { if (!link) return; await navigator.clipboard.writeText(message); setCopied(true); setTimeout(() => setCopied(false), 1800); };
  // The match picture. Chat apps also show it above the message on their own, from the link's preview.
  const picture = q.data ? `${API_URL}/join/${q.data.code}/card.png?v=${q.data.joined.length}-${q.data.uses}` : null;
  const [note, setNote] = useState<string | null>(null);
  const withPicture = useMutation({
    mutationFn: async () => {
      const blob = await (await fetch(`${picture!}&layout=list`)).blob();   // the tall one: a row per player, with photos
      const file = new File([blob], "oneshort-match.png", { type: "image/png" });
      if (!navigator.canShare?.({ files: [file] })) throw new Error("no-share");
      // some apps (WhatsApp on iPhone) drop the caption when a picture is attached, so keep the message on the clipboard too
      await navigator.clipboard.writeText(message).catch(() => undefined);
      await navigator.share({ files: [file], text: message });
    },
    onSuccess: () => setNote("Message copied too. If the picture arrives without its text, paste it as the caption."),
    onError: (e) => { if ((e as Error).name !== "AbortError") setNote((e as Error).message === "no-share" ? "This browser can't attach the picture. Use WhatsApp below: the picture shows above the message from the link." : "Couldn't share the picture. Use WhatsApp below instead."); },
  });
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between"><Kicker>Invite link</Kicker>{q.data ? <Muted>{q.data.joined.length} joined · {q.data.uses}/{q.data.max_uses} uses</Muted> : null}</div>
      {q.isPending ? <Skeleton className="h-12 rounded-2xl" /> : q.isError ? <Muted>{errorText(q.error)}</Muted> : (
        <>
          {picture ? <img src={picture} alt={`Match picture for ${title}`} width={1200} height={630} loading="lazy" className="aspect-[1200/630] w-full rounded-2xl bg-surface-2 hairline" /> : null}
          <Button full icon="ios_share" loading={withPicture.isPending} onClick={() => withPicture.mutate()}>Share with picture</Button>
          {note ? <Muted>{note}</Muted> : null}
          <div className="truncate rounded-2xl bg-surface-2 px-4 py-3 text-small text-ink-2">{link}</div>
          <div className="grid grid-cols-2 gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><Button full variant="secondary" icon="chat">WhatsApp</Button></a>
            <Button variant="secondary" icon={copied ? "check" : "content_copy"} onClick={() => void copy()}>{copied ? "Copied" : "Copy"}</Button>
          </div>
          <div className="flex items-center justify-between">
            <Muted>Expires {when(q.data.expires_at)}</Muted>
            <Button size="sm" variant="ghost" icon="autorenew" loading={rotate.isPending} onClick={() => { if (confirm("Make a new link? The old one stops working.")) rotate.mutate(); }}>New link</Button>
          </div>
        </>
      )}
    </Card>
  );
}

function CancelCard({ squad, busy, onCancel }: { squad: number; busy: boolean; onCancel: (reason: string) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <Button variant="ghost" icon="event_busy" onClick={() => setOpen(true)}>Call off this match</Button>;
  return (
    <Card className="flex flex-col gap-3">
      <div className="text-title">Call off the match?</div>
      <Muted>{squad > 0 ? `${plural(squad, "player")} will be told, and any fee split is closed.` : "It disappears from everyone's upcoming matches."}</Muted>
      <TextArea label="Reason" placeholder="e.g. Ground waterlogged" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex gap-2">
        <Button full variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={() => onCancel(reason.trim())}>Call it off</Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>Keep</Button>
      </div>
    </Card>
  );
}
