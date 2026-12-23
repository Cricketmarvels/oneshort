/**
 * One challenge between two teams: who's playing whom, the current proposal, where it stands, and what this
 * captain can do now (send, accept, confirm, counter-propose, decline, cancel). History lists every proposal.
 * Mirrors mobile/src/app/challenge/[id].tsx.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { CHALLENGE_LABEL, ChallengeStatusChip, ProposalForm, fixFormatLabel, initialProposal, rating, toProposalIn, type Challenge } from "@/components/challenge-bits";
import { ErrorBox, Prompt, Sheet } from "@/components/money-bits";
import { Item, Page, Stagger } from "@/components/motion";
import { Header } from "@/components/shell";
import { Crest, Notice } from "@/components/team-bits";
import { Button, Card, Icon, Kicker, Muted, Skeleton, TextArea, cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { when } from "@/lib/format";

const STEPS = ["pending", "accepted", "confirmed", "completed"];

export default function ChallengeDetailScreen() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["challenge", id], enabled: !!id, queryFn: () => api<Challenge>(`/challenges/${id}`) });
  const [counterOpen, setCounterOpen] = useState(false);
  const [proposal, setProposal] = useState(initialProposal());
  const [message, setMessage] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [flash, setFlash] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const run = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: unknown }) => api<Challenge>(`/challenges/${id}/${action}`, { method: "POST", body: body ?? {} }),
    onSuccess: (c) => {
      qc.setQueryData(["challenge", id], c);
      for (const k of ["challenges", "home", "fixtures", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
      setCounterOpen(false);
      setFlash(c.status === "confirmed" && c.fixture_id ? { tone: "ok", text: "Match confirmed. It's in both teams' fixtures." } : null);
    },
    onError: (e) => setFlash({ tone: "bad", text: errorText(e) }),
  });

  if (q.isPending) return <Page><Header title="Challenge" back /><Skeleton className="h-48 rounded-card" /><Skeleton className="mt-4 h-36 rounded-card" /></Page>;
  if (q.isError) return <Page><Header title="Challenge" back /><ErrorBox error={q.error} onRetry={() => void q.refetch()} /></Page>;

  const c = q.data;
  const can = (a: string) => (c.actions as string[]).includes(a);
  const p = c.proposal;
  const dead = c.status === "rejected" || c.status === "cancelled";
  const step = c.status === "counter_proposed" ? 0 : STEPS.indexOf(c.status);
  const myTurn = c.actions.some((a) => a !== "cancel");
  const teamName = (tid: string) => (tid === c.from_team.id ? c.from_team.team_name : c.to_team.team_name);
  const busy = (a: string) => run.isPending && run.variables?.action === a;

  return (
    <Page>
      <Header title={c.my_side === "to" ? "Incoming challenge" : c.my_side === "from" ? "Your challenge" : "Challenge"} kicker="Team challenge" back trailing={<div className="mt-2"><ChallengeStatusChip status={c.status} /></div>} />

      <Card className="flex flex-col gap-5 overflow-hidden">
        <div className="flex items-center">
          {[c.from_team, c.to_team].map((t, i) => (
            <div key={t.id} className="contents">
              {i === 1 ? <span className="px-1 text-display italic text-muted">vs</span> : null}
              <button type="button" onClick={() => nav(`/team/${t.id}`)} className="flex min-h-11 min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
                <Crest team={t} size={60} />
                <span className="w-full truncate text-body font-semibold">{t.team_name}</span>
                <span className="text-micro text-muted tabular">{t.rating ? rating(t.rating.rating) : "Unrated"}</span>
              </button>
            </div>
          ))}
        </div>
        <ol className="flex gap-1.5" aria-label="Progress">
          {STEPS.map((s, i) => {
            const done = i <= step && !dead;
            return (
              <li key={s} className="flex-1">
                <div className="h-1 overflow-hidden rounded-full bg-line"><motion.div className="h-full bg-accent" initial={{ width: 0 }} animate={{ width: done ? "100%" : "0%" }} transition={{ duration: 0.5, delay: i * 0.12 }} /></div>
                <div className={cx("mt-1.5 text-micro", done ? "text-ink" : "text-muted")}>{CHALLENGE_LABEL[s]}</div>
              </li>
            );
          })}
        </ol>
      </Card>

      <section className="mt-8">
        <Kicker className="mb-3">{c.status === "counter_proposed" ? "Latest proposal · counter" : "Proposal"}</Kicker>
        <Card className="flex flex-col gap-3">
          <Line icon="calendar_month">{when(p.start_at)}</Line>
          <Line icon="pin_drop">{p.venue.name}{p.venue.area ? `, ${p.venue.area}` : ""}</Line>
          <Line icon="trophy">{fixFormatLabel(p.format)} · {p.overs} overs a side</Line>
          {p.conditions ? <Muted className="border-t border-line pt-3">{p.conditions}</Muted> : null}
        </Card>
      </section>

      <div className="mt-6 flex flex-col gap-2">
        {flash ? <Notice tone={flash.tone}>{flash.text}</Notice> : null}
        {myTurn ? (
          <>
            {can("accept") ? <Button size="lg" full icon="handshake" loading={busy("accept")} onClick={() => run.mutate({ action: "accept" })}>Accept proposal</Button> : null}
            {can("confirm") ? <Button size="lg" full icon="check_circle" loading={busy("confirm")} onClick={() => run.mutate({ action: "confirm" })}>Confirm schedule</Button> : null}
            {can("send") ? <Button size="lg" full icon="send" loading={busy("send")} onClick={() => run.mutate({ action: "send" })}>Send challenge</Button> : null}
            {can("counter") ? <Button variant="secondary" full icon="edit_calendar" onClick={() => { setProposal(initialProposal(p)); setMessage(""); setCounterOpen(true); }}>Propose different details</Button> : null}
            {can("reject") ? <Button variant="ghost" full onClick={() => setRejecting(true)}>Decline</Button> : null}
          </>
        ) : c.awaiting_team_id && !dead ? (
          <div className="rounded-card bg-accent-soft px-4 py-3 text-small text-accent-deep">
            Waiting for {teamName(c.awaiting_team_id)} to {c.status === "accepted" ? "confirm the schedule" : "respond"}.
          </div>
        ) : null}
        {c.fixture_id ? <Button variant="secondary" full icon="scoreboard" onClick={() => nav(`/fixture/${c.fixture_id}`)}>Open match</Button> : null}
        {can("cancel") ? <Button variant="ghost" full onClick={() => setCancelling(true)}>{c.status === "draft" ? "Delete draft" : "Cancel challenge"}</Button> : null}
      </div>

      {c.history.length ? (
        <section className="mt-10">
          <Kicker className="mb-3">History</Kicker>
          <Stagger className="flex flex-col gap-3">
            {c.history.slice().reverse().map((h, i, arr) => (
              <Item key={i}>
                <Card className="flex flex-col gap-1.5 p-4">
                  <div className="flex items-center gap-2">
                    <Icon name="forum" size={18} className="text-muted" />
                    <span className="min-w-0 flex-1 truncate text-small font-semibold">{h.by_user?.full_name ?? "Captain"} · {teamName(h.by_team_id)}</span>
                    <span className="text-micro text-muted">{when(h.at, { day: "numeric", month: "short" })}</span>
                  </div>
                  <Muted>{i === arr.length - 1 ? "Proposed" : "Counter-proposed"}: {when(h.proposal.start_at)} · {fixFormatLabel(h.proposal.format)} · {h.proposal.venue.name}</Muted>
                  {h.message ? <p className="text-body italic">“{h.message}”</p> : null}
                </Card>
              </Item>
            ))}
          </Stagger>
        </section>
      ) : null}

      <Sheet open={counterOpen} onClose={() => setCounterOpen(false)} title="Counter-proposal">
        <div className="-mx-5 max-h-[70dvh] overflow-y-auto px-5 pb-2">
          <ProposalForm value={proposal} onChange={setProposal} />
          <TextArea className="mt-6" label="Message (optional)" value={message} maxLength={200} placeholder="Can we do Sunday instead?" onChange={(e) => setMessage(e.target.value)} />
        </div>
        <Button size="lg" full className="mt-4" disabled={!toProposalIn(proposal)} loading={busy("counter-propose")}
          onClick={() => run.mutate({ action: "counter-propose", body: { proposal: toProposalIn(proposal), message: message.trim() || null } })}>Send counter-proposal</Button>
      </Sheet>
      <Prompt open={rejecting} onClose={() => setRejecting(false)} title="Decline challenge" body="Optional: tell them why." placeholder="We're booked that weekend" confirm="Decline" minLength={0}
        onSubmit={(m) => { setRejecting(false); run.mutate({ action: "reject", body: { message: m || null } }); }} />
      <Sheet open={cancelling} onClose={() => setCancelling(false)} title={c.status === "confirmed" ? "Cancel this match?" : c.status === "draft" ? "Delete this draft?" : "Cancel challenge?"}>
        {c.status === "confirmed" ? <Muted>The fixture is removed from both teams' schedules and the other captain is notified.</Muted> : null}
        <div className="mt-4 flex gap-2">
          <Button variant="ghost" onClick={() => setCancelling(false)}>Keep</Button>
          <Button variant="danger" full loading={busy("cancel")} onClick={() => { setCancelling(false); run.mutate({ action: "cancel" }); }}>Yes, cancel</Button>
        </div>
      </Sheet>
    </Page>
  );
}

function Line({ icon, children }: { icon: string; children: React.ReactNode }) {
  return <div className="flex items-start gap-3"><Icon name={icon} size={22} className="mt-0.5 text-accent-deep" /><span className="min-w-0 flex-1 text-body">{children}</span></div>;
}
