/**
 * Team record: the won / lost / tie / no-result chart at the bottom of a team page, the form where a captain types
 * the team's record before OneShort, and the after-match pop-ups (how did we do? → split the fee?).
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { Sheet } from "@/components/player-bits";
import { Button, Card, Icon, Kicker, Muted, cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { when } from "@/lib/format";

type Record_ = S<"TeamRecordOut">;
type Tally = S<"Tally">;
type Awaiting = S<"AwaitingResultOut">;
export type Outcome = "won" | "lost" | "tied" | "no_result";

export const OUTCOME: Record<Outcome, { label: string; short: string; color: string; soft: string; icon: string }> = {
  won: { label: "Won", short: "W", color: "var(--ok)", soft: "bg-ok-soft text-ok", icon: "emoji_events" },
  lost: { label: "Lost", short: "L", color: "var(--dot)", soft: "bg-dot-soft text-dot", icon: "trending_down" },
  tied: { label: "Tie / Draw", short: "T", color: "var(--accent)", soft: "bg-accent-soft text-accent-deep", icon: "drag_handle" },
  no_result: { label: "No result", short: "NR", color: "var(--line-strong)", soft: "bg-surface-2 text-ink-2", icon: "cloud" },
};
const ORDER: Outcome[] = ["won", "lost", "tied", "no_result"];

export const useTeamRecord = (teamId: string) =>
  useQuery({ queryKey: ["team", teamId, "record"], queryFn: () => api<Record_>(`/teams/${teamId}/record`), enabled: !!teamId });

/** Donut of the four outcomes with the total in the middle. */
function Donut({ t, size = 128 }: { t: Tally; size?: number }) {
  const r = 54, w = 18, c = 2 * Math.PI * r;
  let at = 0;
  const parts = ORDER.map((k) => ({ k, n: t[k] })).filter((p) => p.n > 0);
  return (
    <svg viewBox="0 0 150 150" width={size} height={size} role="img" aria-label={`${t.played} played: ${t.won} won, ${t.lost} lost, ${t.tied} tied or drawn, ${t.no_result} no result`} className="shrink-0">
      <circle cx="75" cy="75" r={r} fill="none" stroke="var(--surface-2)" strokeWidth={w} />
      {parts.map(({ k, n }) => {
        const len = (n / t.played) * c;
        const gap = parts.length > 1 ? Math.min(3, len / 3) : 0;
        const el = (
          <motion.circle key={k} cx="75" cy="75" r={r} fill="none" stroke={OUTCOME[k].color} strokeWidth={w} strokeLinecap="butt"
            transform={`rotate(${-90 + (at / c) * 360} 75 75)`}
            initial={{ strokeDasharray: `0 ${c}` }} animate={{ strokeDasharray: `${Math.max(0, len - gap)} ${c}` }} transition={{ duration: 0.8, ease: "easeOut" }} />
        );
        at += len;
        return el;
      })}
      <text x="75" y="74" textAnchor="middle" className="fill-ink" style={{ fontSize: 34, fontWeight: 600 }}>{t.played}</text>
      <text x="75" y="96" textAnchor="middle" className="fill-[var(--muted)]" style={{ fontSize: 13, letterSpacing: 1.5 }}>PLAYED</text>
    </svg>
  );
}

/** Bottom of the team page: the chart, the legend, recent form and the captain's controls. */
export function TeamRecordSection({ teamId, teamName }: { teamId: string; teamName: string }) {
  const rec = useTeamRecord(teamId);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<Awaiting | null>(null);
  const waiting = useAwaiting(!!rec.data?.awaiting);
  const firstHere = (waiting.data ?? []).find((w) => w.team_id === teamId);
  if (rec.isPending || !rec.data) return null;
  const d = rec.data, t = d.total;
  return (
    <section aria-label="Team record" className="flex flex-col gap-3">
      <div className="flex items-end justify-between">
        <h2 className="text-title">Team record</h2>
        {d.can_manage ? <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(true)}>{d.before ? "Edit" : "Add"}</Button> : null}
      </div>
      <Card className="p-5">
        {t.played ? (
          <>
            <div className="flex items-center gap-4">
              <Donut t={t} />
              <ul className="min-w-0 flex-1 space-y-2.5">
                {ORDER.map((k) => (
                  <li key={k} className="flex items-center gap-2.5">
                    <span className="size-3 shrink-0 rounded-full" style={{ background: OUTCOME[k].color }} />
                    <span className="flex-1 whitespace-nowrap text-small text-ink-2">{OUTCOME[k].label}</span>
                    <span className="tabular text-body font-semibold">{t[k]}</span>
                  </li>
                ))}
              </ul>
            </div>
            {t.win_pct != null ? (
              <div className="mt-5">
                <div className="flex items-baseline justify-between"><Kicker>Win rate</Kicker><span className="tabular text-lead font-semibold">{Math.round(t.win_pct)}%</span></div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-2"><motion.div className="h-full rounded-full bg-ok" initial={{ width: 0 }} animate={{ width: `${t.win_pct}%` }} transition={{ duration: 0.8, ease: "easeOut" }} /></div>
                <Muted className="mt-1.5 text-micro">Out of matches with a result. {d.before ? `${d.before.played} before OneShort · ${d.on_oneshort.played} on OneShort` : `${d.on_oneshort.played} on OneShort`}</Muted>
              </div>
            ) : null}
            {d.recent.length ? (
              <div className="mt-5 flex flex-wrap items-center gap-2" aria-label="Recent form">
                <Kicker className="mr-1">Form</Kicker>
                {d.recent.slice(0, 6).map((r, i) => <span key={i} title={`${r.title} · ${when(r.start_at, { day: "numeric", month: "short" })}`} className={cx("grid h-8 min-w-8 place-items-center rounded-full px-1.5 text-micro font-semibold", OUTCOME[r.outcome].soft)}>{OUTCOME[r.outcome].short}</span>)}
              </div>
            ) : null}
          </>
        ) : (
          <div className="py-2 text-center">
            <Icon name="donut_large" size={32} className="text-accent" />
            <p className="mt-2 text-body">No results yet</p>
            <Muted>{d.can_manage ? `Add ${teamName}'s record from before OneShort, and results are added after every match.` : "Results show here after matches."}</Muted>
            {d.can_manage ? <Button className="mt-3" variant="secondary" icon="add" onClick={() => setEditing(true)}>Add team record</Button> : null}
          </div>
        )}
        {d.can_manage && d.awaiting ? (
          <button type="button" onClick={() => setAsking(firstHere ?? null)} disabled={!firstHere} className="mt-4 flex w-full items-center gap-3 rounded-2xl bg-dot-soft px-4 py-3 text-left">
            <Icon name="scoreboard" size={20} className="text-dot" />
            <span className="flex-1 text-small font-semibold text-dot">{d.awaiting === 1 ? "1 match needs a result" : `${d.awaiting} matches need a result`}</span>
            <Icon name="arrow_forward" size={18} className="text-dot" />
          </button>
        ) : null}
      </Card>
      <RecordSheet open={editing} onClose={() => setEditing(false)} teamId={teamId} teamName={teamName} start={d.before} />
      {asking ? <ResultFlow key={asking.match_id} match={asking} onDone={() => setAsking(null)} /> : null}
    </section>
  );
}

// ---------- earlier record form ----------
function Counter({ label, color, value, onChange }: { label: string; color: string; value: number; onChange: (n: number) => void }) {
  const id = `rec-${label.replace(/\W/g, "")}`;
  return (
    <div className="flex items-center gap-3">
      <span className="size-3 shrink-0 rounded-full" style={{ background: color }} />
      <label htmlFor={id} className="flex-1 text-body">{label}</label>
      <button type="button" aria-label={`Fewer ${label}`} onClick={() => onChange(Math.max(0, value - 1))} className="grid size-10 place-items-center rounded-full bg-surface-2 active:scale-95"><Icon name="remove" size={20} /></button>
      <input id={id} inputMode="numeric" pattern="[0-9]*" value={String(value)} onChange={(e) => onChange(Math.min(5000, Number(e.target.value.replace(/\D/g, "") || 0)))}
        className="h-11 w-16 rounded-xl bg-surface text-center text-lead font-semibold tabular hairline outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]" />
      <button type="button" aria-label={`More ${label}`} onClick={() => onChange(Math.min(5000, value + 1))} className="grid size-10 place-items-center rounded-full bg-surface-2 active:scale-95"><Icon name="add" size={20} /></button>
    </div>
  );
}

export function RecordForm({ teamId, start, onSaved, onLater, laterLabel = "Later" }: { teamId: string; start?: Tally | null; onSaved: () => void; onLater?: () => void; laterLabel?: string }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ won: start?.won ?? 0, lost: start?.lost ?? 0, tied: start?.tied ?? 0, no_result: start?.no_result ?? 0 });
  const played = v.won + v.lost + v.tied + v.no_result;
  const save = useMutation({
    mutationFn: () => api<Record_>(`/teams/${teamId}/record`, { method: "PUT", body: v }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["team", teamId] }); void qc.invalidateQueries({ queryKey: ["teams"] }); onSaved(); },
  });
  return (
    <div className="space-y-4">
      {ORDER.map((k) => <Counter key={k} label={OUTCOME[k].label} color={OUTCOME[k].color} value={v[k]} onChange={(n) => setV((o) => ({ ...o, [k]: n }))} />)}
      <div className="flex items-center justify-between rounded-2xl bg-surface-2 px-4 py-3">
        <span className="text-body text-ink-2">Matches played</span>
        <span className="tabular text-title" aria-live="polite">{played}</span>
      </div>
      {save.isError ? <p role="alert" className="text-small text-bad">{errorText(save.error)}</p> : null}
      <Button full size="lg" icon="check" loading={save.isPending} onClick={() => save.mutate()}>Save team record</Button>
      {onLater ? <Button full variant="ghost" onClick={onLater}>{laterLabel}</Button> : null}
    </div>
  );
}

export function RecordSheet({ open, onClose, teamId, teamName, start }: { open: boolean; onClose: () => void; teamId: string; teamName: string; start?: Tally | null }) {
  return (
    <Sheet open={open} onClose={onClose} title={`${teamName}'s record`}>
      <Muted className="mb-4">How has {teamName} done before OneShort? Matches you play here are added on top automatically.</Muted>
      {open ? <RecordForm teamId={teamId} start={start} onSaved={onClose} /> : null}
    </Sheet>
  );
}

// ---------- after a match ----------
export const useAwaiting = (enabled = true) =>
  useQuery({ queryKey: ["matches", "awaiting-result"], queryFn: () => api<Awaiting[]>("/matches/awaiting-result"), enabled, staleTime: 60_000 });

const snoozeKey = (k: string) => `oneshort.snooze.${k}`;
export const snoozed = (k: string) => { try { return Number(localStorage.getItem(snoozeKey(k)) ?? 0) > Date.now(); } catch { return false; } };
export const snooze = (k: string, hours: number) => { try { localStorage.setItem(snoozeKey(k), String(Date.now() + hours * 3_600_000)); } catch { /* ignore */ } };

/** "How did SFCC do?" then, unless the fee is already shared, "Split the match fee?". */
export function ResultFlow({ match, onDone }: { match: Awaiting; onDone: () => void }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [step, setStep] = useState<"result" | "fee" | null>("result");
  const [picked, setPicked] = useState<Outcome | null>(null);
  const save = useMutation({
    mutationFn: (outcome: Outcome) => api<S<"MatchResultOut">>(`/matches/${match.match_id}/result`, { method: "PUT", body: { outcome } }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["matches", "awaiting-result"] });
      void qc.invalidateQueries({ queryKey: ["team", match.team_id] });
      if (r.fee_split === "published") { setStep(null); onDone(); } else setStep("fee");
    },
  });
  const later = () => { snooze(`result.${match.match_id}`, 12); setStep(null); onDone(); };
  const day = when(match.start_at, { weekday: "short", day: "numeric", month: "short" });
  return (
    <>
      <Sheet open={step === "result"} onClose={later} title="Add the match result">
        <div className="space-y-4 pb-1">
          <div className="text-center">
            <span className="mx-auto grid size-16 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="scoreboard" size={32} /></span>
            <p className="mt-3 text-display">How did {match.team_name} do?</p>
            <Muted>{match.title} · {day}</Muted>
          </div>
          <div className="grid grid-cols-2 gap-3" role="group" aria-label="Result">
            {ORDER.map((k) => (
              <button key={k} type="button" disabled={save.isPending} onClick={() => { setPicked(k); save.mutate(k); }}
                className={cx("flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-2xl p-3 hairline transition active:scale-[0.98] disabled:opacity-60", picked === k ? "shadow-[inset_0_0_0_2px_var(--accent)]" : "", OUTCOME[k].soft)}>
                <Icon name={OUTCOME[k].icon} size={28} />
                <span className="text-body font-semibold">{OUTCOME[k].label}</span>
              </button>
            ))}
          </div>
          {save.isError ? <p role="alert" className="text-small text-bad">{errorText(save.error)}</p> : null}
          <Muted className="text-center text-micro">It goes on {match.team_name}&apos;s team record.</Muted>
          <Button full variant="ghost" onClick={later}>Later</Button>
        </div>
      </Sheet>
      <Sheet open={step === "fee"} onClose={() => { setStep(null); onDone(); }} title="Split the match fee">
        <div className="flex flex-col items-center gap-3 pb-1 text-center">
          <span className={cx("grid size-16 place-items-center rounded-full", picked ? OUTCOME[picked].soft : "bg-accent-soft")}><Icon name={picked ? OUTCOME[picked].icon : "check"} size={30} /></span>
          <p className="text-title">Result saved{picked ? `: ${OUTCOME[picked].label}` : ""}</p>
          <p className="text-display">Divide the fee now?</p>
          <Muted className="max-w-xs">Share the ground, balls and umpire costs among the squad. Everyone sees what they owe.</Muted>
          <Button full size="lg" icon="call_split" onClick={() => { setStep(null); onDone(); nav(`/fee?ledger=${match.match_id}&title=${encodeURIComponent(match.title)}`); }}>Split the fee</Button>
          <Button full variant="ghost" onClick={() => { setStep(null); onDone(); }}>Not now</Button>
        </div>
      </Sheet>
    </>
  );
}

/** Captain home: the after-match pop-up first; otherwise, once, the "finish your team profile" pop-up. */
export function CaptainPrompts() {
  const waiting = useAwaiting();
  const teams = useQuery({ queryKey: ["teams", "mine"], queryFn: () => api<{ data: S<"TeamOut">[] }>("/teams", { query: { scope: "mine" } }) });
  const [done, setDone] = useState<Set<string>>(new Set());
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState<Awaiting | null>(null);
  const [shown, setShown] = useState(false);   // one pop-up per visit to home; the rest wait on the team page
  const busy = !!useSearchParams()[0].get("poll");   // a poll opened from a link comes first
  useEffect(() => { if (busy) return; const t = setTimeout(() => setReady(true), 900); return () => clearTimeout(t); }, [busy]);
  const next = (waiting.data ?? []).find((w) => !snoozed(`result.${w.match_id}`) && !done.has(w.match_id));
  useEffect(() => { if (ready && !shown && !active && next) { setActive(next); setShown(true); } }, [ready, shown, active, next]);
  const team = !shown && !active && !next ? (teams.data?.data ?? []).find((t) => t.can_manage && !t.record_set && !snoozed(`record.${t.id}`) && !done.has(t.id)) : undefined;
  const close = (id: string) => setDone((s) => new Set(s).add(id));
  if (!ready) return null;
  if (active) return <ResultFlow key={active.match_id} match={active} onDone={() => { close(active.match_id); setActive(null); }} />;
  if (!team || shown) return null;
  return (
    <Sheet open onClose={() => { snooze(`record.${team.id}`, 72); close(team.id); setShown(true); }} title={`Finish ${team.team_name}'s team profile`}>
      <div className="mb-4 text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="donut_large" size={32} /></span>
        <p className="mt-3 text-display">Finish {team.team_name}&apos;s profile</p>
        <Muted>How has the team done so far? Players and rival captains see this on your team page.</Muted>
      </div>
      <RecordForm teamId={team.id} onSaved={() => { close(team.id); setShown(true); }} onLater={() => { snooze(`record.${team.id}`, 72); close(team.id); setShown(true); }} />
    </Sheet>
  );
}
