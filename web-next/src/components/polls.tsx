/**
 * Team polls: the captain asks the team which day and time to play (2–4 options). Players tick every option they
 * can play, or say they can't make any. Everyone in the team sees who picked what. The poll opens as a sheet on
 * home (the notification link /poll/<id> lands there); the captain shares, chases and closes it from the same sheet.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";

import { Sheet } from "@/components/player-bits";
import { Button, Card, Icon, Kicker, Muted, Skeleton, cx } from "@/components/ui";
import { ApiError, api, errorText } from "@/lib/api";
import { plural, when } from "@/lib/format";

export type Poll = S<"PollOut">;
type Option = Poll["options"][number];

const day = (iso: string) => when(iso, { weekday: "short", day: "numeric", month: "short" });
const time = (o: Option) => `${when(o.start_at, { hour: "numeric", minute: "2-digit" })}${o.end_at ? ` to ${when(o.end_at, { hour: "numeric", minute: "2-digit" })}` : ""}`;
const firstNames = (people: Option["voters"]) => { const n = people.map((p) => p.full_name.split(" ")[0]); return n.length > 4 ? `${n.slice(0, 4).join(", ")} +${n.length - 4}` : n.join(", "); };

/** Open polls of the teams I play for or run. */
export function usePolls() {
  return useQuery({ queryKey: ["polls", "open"], queryFn: () => api<Poll[]>("/polls") });
}

/** The option most players can make (earliest wins a tie); null until someone answers. */
const leading = (p: Poll) => p.options.reduce<Option | null>((best, o) => (o.votes > (best?.votes ?? 0) ? o : best), null);

/** The poll itself: answer it, see everyone's answers, and (captain) share, chase and close it. */
export function PollSheet({ pollId, onClose }: { pollId: string | null; onClose: () => void }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["poll", pollId], queryFn: () => api<Poll>(`/polls/${pollId}`), enabled: !!pollId, retry: false });
  const p = q.data;
  const [draft, setDraft] = useState<{ id: string; picked: string[]; cant: boolean } | null>(null);
  const [closing, setClosing] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  // my answer so far, until I start changing it
  const mine = p && draft?.id === p.id ? draft : p ? { id: p.id, picked: p.options.filter((o) => o.mine).map((o) => o.id), cant: p.my_vote === "cant_play" } : null;
  const done = (poll: Poll) => { qc.setQueryData(["poll", poll.id], poll); void qc.invalidateQueries({ queryKey: ["polls"] }); setDraft(null); };
  const vote = useMutation({ mutationFn: () => api<Poll>(`/polls/${p!.id}/vote`, { method: "PUT", body: { option_ids: mine!.cant ? [] : mine!.picked } }), onSuccess: done });
  const close = useMutation({ mutationFn: () => api<Poll>(`/polls/${p!.id}/close`, { method: "POST", body: { chosen_option_id: chosen } }), onSuccess: (poll) => { done(poll); setClosing(false); } });
  const open = p?.status === "open";
  const most = p ? Math.max(1, ...p.options.map((o) => o.votes)) : 1;
  const decided = p?.options.find((o) => o.id === p.chosen_option_id) ?? null;
  const toggle = (id: string) => { if (!p || !mine || !open) return; setDraft({ id: p.id, cant: false, picked: mine.picked.includes(id) ? mine.picked.filter((x) => x !== id) : [...mine.picked, id] }); };
  const changed = !!p && !!draft && draft.id === p.id;
  const canSend = !!mine && (mine.cant || mine.picked.length > 0) && (changed || p?.my_vote == null);
  const shut = () => { setClosing(false); setDraft(null); onClose(); };

  return (
    <Sheet open={!!pollId} onClose={shut} title="Team poll">
      {q.isPending ? <div className="space-y-3 pb-2"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-20 rounded-2xl" /><Skeleton className="h-20 rounded-2xl" /></div>
        : q.isError ? (
          <div className="pb-4 text-center">
            <Icon name="lock" size={32} className="text-muted" />
            <p className="mt-2 text-body font-semibold">{q.error instanceof ApiError && q.error.code === "NOT_TEAM_MEMBER" ? "This poll is for another team" : "Couldn't open this poll"}</p>
            <Muted className="mt-1 text-small">{q.error instanceof ApiError && q.error.code === "NOT_TEAM_MEMBER" ? "Only that team's players can see and answer it." : errorText(q.error)}</Muted>
          </div>
        ) : p && mine ? (
          <div className="flex flex-col gap-4 pb-2">
            <div>
              <Kicker>{p.team_name}</Kicker>
              <h3 className="mt-1 text-display leading-tight">{p.question}</h3>
              <Muted className="mt-1 text-small">Asked by {p.created_by.full_name.split(" ")[0]} · {p.voted_count} of {plural(p.member_count, "player")} answered</Muted>
            </div>

            {!open ? (
              <div role="status" className="flex items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-accent-deep">
                <Icon name={decided ? "event_available" : "lock"} size={22} />
                <span className="text-body font-semibold">{decided ? `Decided: ${decided.label}` : "This poll is closed"}</span>
              </div>
            ) : closing ? null : <p className="text-small text-ink-2">Tick every option you can play.</p>}

            {closing ? (
              <div role="radiogroup" aria-label="Which option will the team play?" className="flex flex-col gap-2">
                <p className="text-small text-ink-2">Which one will the team play? The team is told what you pick.</p>
                {[...p.options.map((o) => ({ id: o.id as string | null, title: o.label, sub: plural(o.votes, "player") })), { id: null, title: "No decision yet", sub: "Just close the poll" }].map((o) => (
                  <button key={o.id ?? "none"} type="button" role="radio" aria-checked={chosen === o.id} onClick={() => setChosen(o.id)}
                    className={cx("flex min-h-14 items-center gap-3 rounded-2xl px-4 py-2.5 text-left", chosen === o.id ? "bg-accent-soft shadow-[inset_0_0_0_1.5px_var(--accent)]" : "bg-surface hairline")}>
                    <Icon name={chosen === o.id ? "radio_button_checked" : "radio_button_unchecked"} size={22} className={chosen === o.id ? "text-accent-deep" : "text-muted"} />
                    <span className="min-w-0 flex-1"><span className="block text-body font-semibold">{o.title}</span><span className="block text-micro text-ink-2">{o.sub}</span></span>
                  </button>
                ))}
                {close.isError ? <p role="alert" className="text-small text-bad">{errorText(close.error)}</p> : null}
                <div className="mt-1 flex gap-2">
                  <Button variant="ghost" full onClick={() => setClosing(false)}>Back</Button>
                  <Button full loading={close.isPending} onClick={() => close.mutate()}>Close poll</Button>
                </div>
              </div>
            ) : (
              <>
                <div role="group" aria-label="Options" className="flex flex-col gap-2">
                  {p.options.map((o) => {
                    const on = mine.picked.includes(o.id) && !mine.cant;
                    const win = !open && p.chosen_option_id === o.id;
                    return (
                      <button key={o.id} type="button" role="checkbox" aria-checked={on} aria-label={`${o.label}, ${plural(o.votes, "player")}`} disabled={!open} onClick={() => toggle(o.id)}
                        className={cx("relative overflow-hidden rounded-2xl px-4 py-3 text-left transition-colors", on || win ? "bg-accent-soft shadow-[inset_0_0_0_1.5px_var(--accent)]" : "bg-surface hairline")}>
                        <span className="flex items-center gap-3">
                          {open ? <Icon name={on ? "check_box" : "check_box_outline_blank"} filled={on} size={24} className={on ? "text-accent-deep" : "text-muted"} /> : null}
                          <span className="min-w-0 flex-1"><span className="block text-lead font-semibold leading-tight">{day(o.start_at)}</span><span className="block text-small text-ink-2">{time(o)}</span></span>
                          <span className="text-right"><span className="block text-title tabular leading-none">{o.votes}</span><span className="block text-micro text-ink-2">can play</span></span>
                        </span>
                        <span aria-hidden className="mt-2.5 block h-1.5 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(100 * o.votes) / most}%` }} /></span>
                        {o.voters.length ? <span className="mt-1.5 block truncate text-micro text-ink-2">{firstNames(o.voters)}</span> : null}
                      </button>
                    );
                  })}
                  <button type="button" role="checkbox" aria-checked={mine.cant} disabled={!open} onClick={() => open && setDraft({ id: p.id, picked: [], cant: !mine.cant })}
                    className={cx("flex min-h-12 items-center gap-3 rounded-2xl px-4 py-2.5 text-left", mine.cant ? "bg-dot-soft shadow-[inset_0_0_0_1.5px_var(--dot)]" : "bg-surface hairline")}>
                    {open ? <Icon name={mine.cant ? "check_box" : "check_box_outline_blank"} filled={mine.cant} size={24} className={mine.cant ? "text-dot" : "text-muted"} /> : <Icon name="event_busy" size={22} className="text-muted" />}
                    <span className="min-w-0 flex-1"><span className="block text-body font-semibold">Can't make any of these</span>{p.cant_play.length ? <span className="block truncate text-micro text-ink-2">{firstNames(p.cant_play)}</span> : null}</span>
                    <span className="text-title tabular leading-none">{p.cant_play.length}</span>
                  </button>
                </div>

                {vote.isError ? <p role="alert" className="text-small text-bad">{errorText(vote.error)}</p> : null}
                {open ? <Button size="lg" full disabled={!canSend} loading={vote.isPending} onClick={() => vote.mutate()}>{p.my_vote == null ? "Send my answer" : changed ? "Update my answer" : "Answer sent"}</Button> : null}

                {p.can_manage ? (
                  <div className="flex flex-col gap-3 border-t border-line pt-4">
                    {open && p.not_voted.length ? <p className="text-small text-ink-2"><span className="font-semibold text-ink">Yet to answer ({p.not_voted.length}):</span> {firstNames(p.not_voted)}</p> : null}
                    {open ? (
                      <div className="flex gap-2">
                        <Button variant="secondary" full icon="share" onClick={() => window.open(p.whatsapp_url, "_blank", "noopener")}>Share on WhatsApp</Button>
                        <Button variant="ghost" full onClick={() => { setChosen(leading(p)?.id ?? null); setClosing(true); }}>Close poll</Button>
                      </div>
                    ) : <Button full icon="add" onClick={() => { shut(); nav("/match/new"); }}>Create the match</Button>}
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}
    </Sheet>
  );
}

/** Captain hub: the team poll card. Lists open polls with the leading option; otherwise invites a first poll. */
export function CaptainPollCard({ onOpen }: { onOpen: (id: string) => void }) {
  const nav = useNavigate();
  const polls = usePolls();
  const mine = (polls.data ?? []).filter((p) => p.can_manage);
  return (
    <section className="mt-8" aria-label="Team poll">
      <div className="mb-3 flex items-end justify-between"><h2 className="text-title">Team poll</h2>{mine.length ? <Button variant="ghost" size="sm" icon="add" onClick={() => nav("/poll/new")}>New poll</Button> : null}</div>
      {polls.isPending ? <Skeleton className="h-28 rounded-card" /> : mine.length ? (
        <div className="flex flex-col gap-3">
          {mine.map((p) => {
            const top = leading(p);
            return (
              <Card key={p.id} onClick={() => onOpen(p.id)} role="button" aria-label={`Poll: ${p.question}, ${p.team_name}`} className="p-4">
                <div className="flex items-start gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="ballot" size={22} /></span>
                  <div className="min-w-0 flex-1">
                    <Kicker>{p.team_name}</Kicker>
                    <div className="truncate text-lead font-semibold">{p.question}</div>
                    <Muted className="text-small">{top ? `Leading: ${top.label} · ${plural(top.votes, "player")}` : "No answers yet"}</Muted>
                  </div>
                  <span className="text-right"><span className="block text-title tabular leading-none">{p.voted_count}/{p.member_count}</span><span className="block text-micro text-ink-2">answered</span></span>
                </div>
                <span aria-hidden className="mt-3 block h-1.5 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-accent" style={{ width: `${(100 * p.voted_count) / Math.max(1, p.member_count)}%` }} /></span>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="p-4">
          <div className="flex items-center gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="ballot" size={24} /></span>
            <span className="min-w-0 flex-1"><span className="block text-lead font-semibold">Ask your team when to play</span><span className="block text-small text-ink-2">Offer two or more days and times. Players vote from a notification.</span></span>
          </div>
          <Button full variant="secondary" icon="add" className="mt-3" onClick={() => nav("/poll/new")}>Create a poll</Button>
        </Card>
      )}
    </section>
  );
}

/** Player home: one card per open poll I haven't answered. */
export function PollPrompts({ onOpen }: { onOpen: (id: string) => void }) {
  const polls = usePolls();
  const waiting = (polls.data ?? []).filter((p) => p.my_vote == null);
  if (!waiting.length) return null;
  return (
    <div className="mt-4 flex flex-col gap-3">
      {waiting.map((p) => (
        <Card key={p.id} onClick={() => onOpen(p.id)} role="button" aria-label={`Poll: ${p.question}, ${p.team_name}`} className="flex items-center gap-4 p-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-dot-soft text-dot"><Icon name="ballot" size={24} /></span>
          <span className="min-w-0 flex-1"><span className="block text-micro font-semibold uppercase tracking-wider text-muted">Poll · {p.team_name}</span><span className="block truncate text-lead font-semibold">{p.question}</span><span className="block truncate text-small text-ink-2">{p.options.map((o) => day(o.start_at)).join(" or ")}</span></span>
          <span className="text-small font-semibold text-accent-deep">Answer</span>
        </Card>
      ))}
    </div>
  );
}
