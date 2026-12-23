/**
 * Submit (or correct) a fixture result: outcome, who batted first, both innings totals, and a per-player
 * scorecard for each team's active members. The other captain verifies it before it counts.
 * Route /fixture/:id/result. Mirrors mobile/src/app/fixture/result.tsx (which took ?id=).
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { BottomBar, Group, type Fixture } from "@/components/challenge-bits";
import { ErrorBox } from "@/components/money-bits";
import { Page } from "@/components/motion";
import { Header } from "@/components/shell";
import { Notice } from "@/components/team-bits";
import { Avatar, Button, Card, Chip, Icon, Muted, Segmented, Skeleton, Switch, TextArea, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";

type Line = { inXI: boolean; bat: boolean; runs: string; balls: string; fours: string; sixes: string; notOut: boolean; bowl: boolean; overs: string; bRuns: string; wkts: string; maidens: string; c: number; ro: number; st: number };
const blank = (): Line => ({ inXI: false, bat: false, runs: "", balls: "", fours: "", sixes: "", notOut: false, bowl: false, overs: "", bRuns: "", wkts: "", maidens: "", c: 0, ro: 0, st: 0 });
const n = (s: string) => Number(s.replace(/[^\d]/g, "")) || 0;
const ballsFromOvers = (s: string) => { const [o, b] = s.split("."); return n(o ?? "0") * 6 + Math.min(5, n(b ?? "0")); };
type Inn = { runs: string; wkts: string; overs: string };

function Num({ label, value, onChange, decimal }: { label: string; value: string; onChange: (v: string) => void; decimal?: boolean }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-micro text-muted">{label}</span>
      <input aria-label={label} value={value} inputMode={decimal ? "decimal" : "numeric"} autoComplete="off" enterKeyHint="next"
        onChange={(e) => onChange(e.target.value.replace(decimal ? /[^\d.]/g : /\D/g, "").slice(0, 5))}
        className="h-12 w-full rounded-xl bg-surface-2 text-center text-lead font-semibold tabular outline-none hairline focus:shadow-[inset_0_0_0_2px_var(--accent)]" />
    </label>
  );
}

function Counter({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-micro text-muted">{label}</span>
      <div className="flex items-center gap-1">
        <button type="button" aria-label={`Fewer ${label}`} onClick={() => onChange(Math.max(0, value - 1))} className="grid size-11 place-items-center rounded-full bg-surface-2"><Icon name="remove" size={18} /></button>
        <span className="w-6 text-center text-body font-semibold tabular">{value}</span>
        <button type="button" aria-label={`More ${label}`} onClick={() => onChange(value + 1)} className="grid size-11 place-items-center rounded-full bg-surface-2"><Icon name="add" size={18} /></button>
      </div>
    </div>
  );
}

export default function SubmitResultScreen() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const fq = useQuery({ queryKey: ["fixture", id], enabled: !!id, queryFn: () => api<Fixture>(`/fixtures/${id}`) });
  const f = fq.data;
  const members = useQuery({
    queryKey: ["fixture", id, "members"], enabled: !!f,
    queryFn: async () => {
      const [h, a] = await Promise.all([f!.home_team.id, f!.away_team.id].map((t) => api<S<"TeamMemberOut">[]>(`/teams/${t}/members`)));
      return { [f!.home_team.id]: h!.filter((m) => m.status === "active"), [f!.away_team.id]: a!.filter((m) => m.status === "active") } as Record<string, S<"TeamMemberOut">[]>;
    },
  });
  const [type, setType] = useState<"won" | "tied" | "no_result">("won");
  const [winner, setWinner] = useState<string | null>(null);
  const [first, setFirst] = useState<string | null>(null);
  const [inn, setInn] = useState<Record<string, Inn>>({});
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [notes, setNotes] = useState("");
  const [team, setTeam] = useState<string | null>(null);
  const submit = useMutation({
    mutationFn: (body: S<"ResultIn">) => api<Fixture>(`/fixtures/${id}/result`, { method: "POST", body }),
    onSuccess: (fx) => { qc.setQueryData(["fixture", id], fx); void qc.invalidateQueries({ queryKey: ["fixtures"] }); nav(`/fixture/${id}`, { replace: true }); },
  });

  if (fq.isError) return <Page><Header title="Submit result" back /><ErrorBox error={fq.error} onRetry={() => void fq.refetch()} /></Page>;
  if (!f || members.isPending) return <Page><Header title="Submit result" back /><Skeleton className="h-40 rounded-card" /><Skeleton className="mt-4 h-64 rounded-card" /></Page>;

  const teams = [f.home_team, f.away_team];
  const activeTeam = team ?? f.home_team.id;
  const L = (uid: string) => lines[uid] ?? blank();
  const setL = (uid: string, patch: Partial<Line>) => setLines((cur) => ({ ...cur, [uid]: { ...(cur[uid] ?? blank()), ...patch } }));
  const setI = (tid: string, patch: Partial<Inn>) => setInn((cur) => ({ ...cur, [tid]: { ...(cur[tid] ?? { runs: "", wkts: "", overs: "" }), ...patch } }));
  const battingOrder = first ? [first, teams.find((t) => t.id !== first)!.id] : [];
  const build = (): S<"ResultIn"> => ({
    result_type: type,
    winner_team_id: type === "won" ? winner : null,
    innings: battingOrder.filter((t) => inn[t]?.runs).map((t) => ({ batting_team_id: t, runs: n(inn[t]!.runs), wickets: n(inn[t]!.wkts), balls: ballsFromOvers(inn[t]!.overs || String(f.overs)) })),
    players: Object.entries(lines).filter(([, l]) => l.inXI).map(([uid, l]) => {
      const tid = teams.find((t) => (members.data?.[t.id] ?? []).some((m) => m.user.id === uid))!.id;
      return {
        user_id: uid, team_id: tid,
        batting: l.bat ? { runs: n(l.runs), balls: n(l.balls), fours: n(l.fours), sixes: n(l.sixes), out: !l.notOut } : null,
        bowling: l.bowl && ballsFromOvers(l.overs) > 0 ? { balls: ballsFromOvers(l.overs), runs: n(l.bRuns), wickets: n(l.wkts), maidens: n(l.maidens) } : null,
        fielding: { catches: l.c, run_outs: l.ro, stumpings: l.st },
      };
    }),
    notes: notes.trim() || null,
  });
  const ready = (type === "no_result" || (!!first && battingOrder.every((t) => inn[t]?.runs))) && (type !== "won" || !!winner);
  const played = (tid: string) => (members.data?.[tid] ?? []).filter((m) => L(m.user.id).inXI).length;
  const missing = type !== "won" || winner ? (type === "no_result" || first ? (battingOrder.every((t) => inn[t]?.runs) ? null : "Enter runs for both innings") : "Choose who batted first") : "Choose the winner";

  return (
    <Page>
      <Header title="Submit result" kicker={`${f.home_team.team_name} vs ${f.away_team.team_name}`} back />
      <Muted>The other captain verifies this before it counts. Only members of each team can be added to the scorecard.</Muted>

      <div className="mt-8 flex flex-col gap-10">
        <Group title="Result">
          <Segmented label="result-type" value={type} onChange={setType} options={[{ value: "won", label: "Won" }, { value: "tied", label: "Tied" }, { value: "no_result", label: "No result" }]} />
          {type === "won" ? <div className="flex flex-wrap gap-2">{teams.map((t) => <Chip key={t.id} on={winner === t.id} icon="trophy" onClick={() => setWinner(t.id)}>{t.team_name} won</Chip>)}</div> : null}
        </Group>

        <Group title="Batted first">
          <div className="flex flex-wrap gap-2">{teams.map((t) => <Chip key={t.id} on={first === t.id} onClick={() => setFirst(t.id)}>{t.team_name}</Chip>)}</div>
          {battingOrder.map((tid, i) => (
            <Card key={tid} className="flex flex-col gap-3 p-4">
              <div className="kicker text-muted">{i === 0 ? "1st" : "2nd"} innings · {teams.find((t) => t.id === tid)!.team_name}</div>
              <div className="grid grid-cols-3 gap-2">
                <Num label="Runs" value={inn[tid]?.runs ?? ""} onChange={(v) => setI(tid, { runs: v })} />
                <Num label="Wickets" value={inn[tid]?.wkts ?? ""} onChange={(v) => setI(tid, { wkts: v })} />
                <Num label={`Overs (max ${f.overs})`} decimal value={inn[tid]?.overs ?? ""} onChange={(v) => setI(tid, { overs: v })} />
              </div>
            </Card>
          ))}
        </Group>

        <Group title="Scorecard" hint="Switch on everyone who played, then add what they did.">
          <Segmented label="result-team" value={activeTeam} onChange={setTeam} options={teams.map((t) => ({ value: t.id, label: `${t.team_name.length > 14 ? `${t.team_name.slice(0, 13)}…` : t.team_name} · ${played(t.id)}` }))} />
          {!(members.data?.[activeTeam] ?? []).length ? <Muted>No active members in this team.</Muted> : null}
          <div className="flex flex-col gap-3">
            {(members.data?.[activeTeam] ?? []).map((m) => {
              const l = L(m.user.id);
              return (
                <Card key={m.user.id} className={cx("flex flex-col gap-4 p-4 transition-opacity", !l.inXI && "opacity-80")}>
                  <div className="flex items-center gap-3">
                    <Avatar src={mediaUrl(m.user.profile_image)} name={m.user.full_name} size={40} />
                    <span className="min-w-0 flex-1 truncate text-body font-semibold">{m.user.full_name}</span>
                    <span className="text-micro text-muted">Played</span>
                    <Switch checked={l.inXI} onChange={(v) => setL(m.user.id, { inXI: v })} label={`${m.user.full_name} played`} />
                  </div>
                  <AnimatePresence initial={false}>
                    {l.inXI ? (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="flex flex-col gap-4 overflow-hidden">
                        <div className="flex gap-2">
                          <Chip on={l.bat} icon="sports_cricket" onClick={() => setL(m.user.id, { bat: !l.bat })}>Batted</Chip>
                          <Chip on={l.bowl} icon="sports_baseball" onClick={() => setL(m.user.id, { bowl: !l.bowl })}>Bowled</Chip>
                        </div>
                        {l.bat ? (
                          <div className="flex flex-col gap-2">
                            <div className="grid grid-cols-4 gap-2">
                              <Num label="Runs" value={l.runs} onChange={(v) => setL(m.user.id, { runs: v })} />
                              <Num label="Balls" value={l.balls} onChange={(v) => setL(m.user.id, { balls: v })} />
                              <Num label="4s" value={l.fours} onChange={(v) => setL(m.user.id, { fours: v })} />
                              <Num label="6s" value={l.sixes} onChange={(v) => setL(m.user.id, { sixes: v })} />
                            </div>
                            <div><Chip on={l.notOut} onClick={() => setL(m.user.id, { notOut: !l.notOut })}>Not out</Chip></div>
                          </div>
                        ) : null}
                        {l.bowl ? (
                          <div className="grid grid-cols-4 gap-2">
                            <Num label="Overs" decimal value={l.overs} onChange={(v) => setL(m.user.id, { overs: v })} />
                            <Num label="Runs" value={l.bRuns} onChange={(v) => setL(m.user.id, { bRuns: v })} />
                            <Num label="Wkts" value={l.wkts} onChange={(v) => setL(m.user.id, { wkts: v })} />
                            <Num label="Maidens" value={l.maidens} onChange={(v) => setL(m.user.id, { maidens: v })} />
                          </div>
                        ) : null}
                        <div className="grid grid-cols-3 gap-1 border-t border-line pt-3">
                          <Counter label="Catches" value={l.c} onChange={(v) => setL(m.user.id, { c: v })} />
                          <Counter label="Run-outs" value={l.ro} onChange={(v) => setL(m.user.id, { ro: v })} />
                          <Counter label="Stumpings" value={l.st} onChange={(v) => setL(m.user.id, { st: v })} />
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </Card>
              );
            })}
          </div>
        </Group>

        <TextArea label="Notes (optional)" value={notes} maxLength={200} placeholder="e.g. Reduced to 16 overs due to rain" onChange={(e) => setNotes(e.target.value)} />
      </div>

      <BottomBar>
        {submit.isError ? <div className="mb-2"><Notice tone="bad">{errorText(submit.error)}</Notice></div> : null}
        <Button size="lg" full icon="send" disabled={!ready} loading={submit.isPending} onClick={() => submit.mutate(build())}>Submit for verification</Button>
        {!ready && missing ? <p className="mt-1.5 text-center text-micro text-muted">{missing}</p> : null}
      </BottomBar>
    </Page>
  );
}
