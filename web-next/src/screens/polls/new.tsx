/**
 * Captain: ask a team which day and time to play. Two to four options, each a day and a start time (India time).
 * Sending it notifies every player in the team and opens the poll, ready to share on WhatsApp.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";

import { BottomBar, CaptainOnly } from "@/components/challenge-bits";
import { DayStrip, dayName, istDay } from "@/components/day-strip";
import { Page } from "@/components/motion";
import type { Poll } from "@/components/polls";
import { Header } from "@/components/shell";
import { Button, Card, Chip, Empty, Field, Icon, Skeleton } from "@/components/ui";
import { api, errorText } from "@/lib/api";

type Team = S<"TeamOut">;
type Draft = { key: number; day: string; time: string };
const HOURS = Array.from({ length: 18 }, (_, i) => `${String(i + 5).padStart(2, "0")}:00`); // 05:00 … 22:00
const timeLabel = (t: string) => { const h = Number(t.split(":")[0]); return `${((h + 11) % 12) + 1}:00 ${h < 12 ? "AM" : "PM"}`; };
/** The next Saturday and Sunday (India time): the usual question. */
function weekend(): [string, string] {
  for (let i = 1; i <= 7; i++) if (new Date(`${istDay(i)}T00:00:00Z`).getUTCDay() === 6) return [istDay(i), istDay(i + 1)];
  return [istDay(1), istDay(2)];
}

export default function NewPollScreen() {
  return <Page><CaptainOnly><NewPoll /></CaptainOnly></Page>;
}

function NewPoll() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const teams = useQuery({ queryKey: ["teams", "mine"], queryFn: () => api<{ data: Team[] }>("/teams", { query: { scope: "mine" } }) });
  const list = teams.data?.data ?? [];
  const [teamId, setTeamId] = useState<string | null>(null);
  const team = list.find((t) => t.id === teamId) ?? list[0] ?? null;
  const [question, setQuestion] = useState("When should we play?");
  const [sat, sun] = weekend();
  const [options, setOptions] = useState<Draft[]>([{ key: 1, day: sat, time: "07:00" }, { key: 2, day: sun, time: "07:00" }]);
  const set = (key: number, patch: Partial<Draft>) => setOptions((cur) => cur.map((o) => (o.key === key ? { ...o, ...patch } : o)));
  const startOf = (o: Draft) => new Date(`${o.day}T${o.time}:00+05:30`);
  const past = options.some((o) => startOf(o).getTime() <= Date.now());
  const same = new Set(options.map((o) => `${o.day} ${o.time}`)).size !== options.length;
  const problem = question.trim().length < 3 ? "Write the question first." : past ? "One option has already passed. Pick a later time." : same ? "Two options are the same day and time." : null;
  const send = useMutation({
    mutationFn: () => api<Poll>(`/teams/${team!.id}/polls`, { method: "POST", body: { question: question.trim(), options: options.map((o) => ({ start_at: startOf(o).toISOString() })) } }),
    onSuccess: (p) => { void qc.invalidateQueries({ queryKey: ["polls"] }); nav(`/?poll=${p.id}`, { replace: true }); },
  });

  if (teams.isPending) return <><Header back kicker="Team poll" title="Ask your team" /><Skeleton className="mt-4 h-40 rounded-card" /></>;
  if (!team) return <><Header back kicker="Team poll" title="Ask your team" /><Empty icon="groups" title="Create your team first" body="A poll goes to the players of one of your teams." action={<Button onClick={() => nav("/team/new")}>Create a team</Button>} /></>;
  return (
    <>
      <Header back kicker="Team poll" title="Ask your team" sub="Players get a notification with a link and tick the days they can play." />
      <div className="mt-4 flex flex-col gap-6">
        {list.length > 1 ? (
          <section>
            <h2 className="text-title">Team</h2>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Team">{list.map((t) => <Chip key={t.id} on={t.id === team.id} onClick={() => setTeamId(t.id)}>{t.team_name}</Chip>)}</div>
          </section>
        ) : null}
        <Field label="Question" value={question} maxLength={120} onChange={(e) => setQuestion(e.target.value)} />
        {options.map((o, i) => (
          <Card key={o.key} aria-label={`Option ${i + 1}`} role="group" className="flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between">
              <span><span className="block text-micro font-semibold uppercase tracking-wider text-muted">Option {i + 1}</span><span className="block text-lead font-semibold">{dayName(o.day)}, {timeLabel(o.time)}</span></span>
              {options.length > 2 ? <button type="button" aria-label={`Remove option ${i + 1}`} onClick={() => setOptions((cur) => cur.filter((x) => x.key !== o.key))} className="grid size-10 place-items-center rounded-full bg-surface-2 text-ink-2"><Icon name="close" size={20} /></button> : null}
            </div>
            <DayStrip value={o.day} onChange={(d) => set(o.key, { day: d })} days={21} />
            <label className="block">
              <span className="text-small font-semibold text-ink-2">Start time</span>
              <span className="mt-1.5 flex h-13 items-center gap-2 rounded-2xl bg-surface px-4 hairline focus-within:shadow-[inset_0_0_0_2px_var(--accent)]">
                <Icon name="schedule" size={20} className="text-muted" />
                <select aria-label={`Option ${i + 1} start time`} value={o.time} onChange={(e) => set(o.key, { time: e.target.value })} className="h-full w-full min-w-0 bg-transparent text-body outline-none">
                  {HOURS.map((t) => <option key={t} value={t}>{timeLabel(t)}</option>)}
                </select>
              </span>
            </label>
          </Card>
        ))}
        {options.length < 4 ? <Button variant="secondary" icon="add" onClick={() => setOptions((cur) => [...cur, { key: Math.max(...cur.map((x) => x.key)) + 1, day: cur[cur.length - 1]!.day, time: "16:00" }])}>Add another option</Button> : null}
        {problem ? <p role="alert" className="text-small text-bad">{problem}</p> : send.isError ? <p role="alert" className="text-small text-bad">{errorText(send.error)}</p> : null}
      </div>
      <BottomBar>
        <Button size="lg" full icon="send" disabled={!!problem} loading={send.isPending} onClick={() => send.mutate()}>Send poll to {team.team_name}</Button>
      </BottomBar>
    </>
  );
}
