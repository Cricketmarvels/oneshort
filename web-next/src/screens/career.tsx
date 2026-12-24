/**
 * Career game (/career). The player's profile as one over of cricket: every question is a card that pops up,
 * every answer is a ball in the over, "Not sure" is a dot ball. Then the third umpire checks it and the
 * rating is revealed. PUT /players/me/career does the rating; nothing is estimated in the browser.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { CountUp } from "@/components/motion";
import { Button, Icon, Kicker, Muted, cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { type Answers, type Draft, FIELDS, type Role, type Starting, type Step, answered, ballMark, fromCareer, hasSkill, minMatches, newStepsFor, readDraft, say, stepsFor, tier, toBody, writeDraft } from "@/lib/career";
import { fmtRating, toTen } from "@/lib/format";
import type { S } from "@cm/shared";

const ASK: Record<Step, string> = {
  role: "How do you win matches?", knock: "Your best T20 knock?", rate: "How fast do you score?", average: "What's your batting average?",
  milestones: "How many fifties and hundreds?", boundaries: "How many have you hit?", catches: "How many catches have you taken?",
  figures: "Your best spell?", economy: "How tight do you bowl?", wickets: "How many have you sent back?",
  years: "How long have you been playing?", matches: "How many matches, roughly?",
};
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export default function CareerScreen() {
  const user = useAuth((s) => s.user)!;
  const nav = useNavigate();
  const qc = useQueryClient();
  const reduce = useReducedMotion();
  const saved = qc.getQueryData<S<"HomeOut">>(["home"])?.starting_rating ?? qc.getQueryData<S<"PlayerRatingOut">>(["rating", user.id])?.starting_rating;
  // "?new=1": a player who is already rated answers only the questions added since, and the rating updates
  const [sp] = useSearchParams();
  const [fresh] = useState(() => sp.get("new") === "1" && !!saved);
  const [d, setD] = useState<Draft>(() => {
    const kept = fresh ? null : readDraft(user.id);
    if (kept) return kept;
    return { step: 0, bowled: [], answers: saved ? fromCareer(saved.career) : {} };
  });
  const a = d.answers;
  const steps = fresh ? newStepsFor(a.role) : stepsFor(a.role);
  const at = Math.min(d.step, steps.length - 1);
  const step = steps[at]!;
  const last = at === steps.length - 1;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); }, [step]);
  useEffect(() => { if (d.bowled.length && !fresh) writeDraft(user.id, d); }, [d, user.id, fresh]);

  const save = useMutation({
    // The check takes a beat on purpose: the reveal is the reward.
    mutationFn: async (body: S<"CareerIn">) => (await Promise.all([api<Starting>("/players/me/career", { method: "PUT", body }), new Promise((r) => setTimeout(r, reduce ? 0 : 1600))]))[0],
    onSuccess: () => {
      writeDraft(user.id, null);
      for (const key of [["home"], ["rating", user.id], ["player", user.id]]) void qc.invalidateQueries({ queryKey: key });
      void useAuth.getState().reload();
    },
  });

  const set = (patch: Partial<Answers>) => setD((p) => ({ ...p, answers: { ...p.answers, ...patch } }));
  const next = (skip = false, patch: Partial<Answers> = {}) => {
    const answers: Answers = { ...a, ...patch };
    if (skip) for (const k of FIELDS[step]) delete answers[k];
    const left = stepsFor(answers.role);
    const bowled = [...d.bowled.filter((s) => s !== step && left.includes(s)), step];
    setD({ answers, bowled, step: last ? at : at + 1 });
    if (last && hasSkill(answers)) save.mutate(toBody(answers));
  };
  const leave = () => nav("/", { replace: true });

  if (save.isPending) return <Stage><Checking /></Stage>;
  if (save.isSuccess) return <Stage><Reveal r={save.data} onDone={leave} onProfile={() => nav(`/player/${user.id}/rating`, { replace: true })} /></Stage>;

  const optional = !["role", "years", "matches"].includes(step);
  const skipLabel = fresh && last ? "Not sure, update my rating" : "Not sure, skip it";
  const noSkill = last && !hasSkill(a);
  const ready = answered(step, a) && !noSkill;
  return (
    <Stage>
      <header className="flex items-center justify-between gap-2">
        <button type="button" aria-label={at ? "Previous ball" : "Close"} onClick={() => (at ? setD({ ...d, step: at - 1 }) : leave())} className="grid size-11 place-items-center rounded-full bg-surface hairline"><Icon name={at ? "arrow_back" : "close"} size={22} /></button>
        <Kicker>{fresh ? "New ball" : "Ball"} {at + 1} of {steps.length}</Kicker>
        <Button variant="ghost" size="sm" className="px-2" onClick={leave}>Save & exit</Button>
      </header>

      <ol aria-label="This over" className="mt-4 flex justify-center gap-[5px]">
        {steps.map((s, i) => {
          const done = d.bowled.includes(s) && i !== at;
          return (
            <li key={s} className={cx("relative shrink-0", steps.length > 6 ? "size-[31px]" : "size-[34px]")}>
              <span className={cx("absolute inset-0 rounded-full", i === at ? "shadow-[inset_0_0_0_2px_var(--dot)]" : "shadow-[inset_0_0_0_1.5px_var(--line-strong)]")} />
              {done ? (
                <motion.span initial={reduce ? false : { y: -60, scale: 0.6, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 420, damping: 18 }}
                  className={cx("absolute inset-0 grid place-items-center rounded-full font-bold tabular leading-none", ballMark(s, a).length > 3 ? "text-[11px]" : "text-[13px]", answered(s, a) ? "bg-dot text-on-accent" : "bg-surface-2 text-ink-2")}>{ballMark(s, a)}</motion.span>
              ) : null}
            </li>
          );
        })}
      </ol>

      <div className="relative mt-4 flex flex-1 flex-col">
        {at < steps.length - 1 ? <div aria-hidden className="absolute inset-x-5 -bottom-2 h-16 rounded-card bg-surface-2 hairline" /> : null}
        <AnimatePresence mode="wait" initial={false}>
          <motion.section key={step} aria-labelledby="ask" className="relative flex min-h-[400px] flex-1 flex-col rounded-card bg-surface p-5 hairline shadow-card"
            initial={reduce ? false : { opacity: 0, y: 46, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }} exit={reduce ? undefined : { opacity: 0, x: -90, rotate: -5, transition: { duration: 0.18 } }}
            transition={{ type: "spring", stiffness: 340, damping: 26 }}>
            <h1 id="ask" ref={heading} tabIndex={-1} className="text-center text-display outline-none">{ASK[step]}</h1>
            <div className="flex flex-1 flex-col justify-center pt-3">
              {step === "role" ? <RolePick value={a.role} onPick={(role) => next(false, { role })} /> : <Play step={step} a={a} set={set} />}
            </div>
          </motion.section>
        </AnimatePresence>
      </div>

      {step !== "role" ? (
        <footer className="mt-4 flex flex-col gap-1">
          {save.isError ? <p role="alert" className="mb-2 text-center text-small text-bad">{errorText(save.error)}</p> : null}
          {noSkill ? <p role="alert" className="mb-2 text-center text-small text-bad">All dot balls so far. Go back and play at least one shot to get a rating.</p> : null}
          <Button size="lg" full disabled={!ready} onClick={() => next()}>{last ? (fresh ? "Update my rating" : "Get my rating") : "Next ball"}</Button>
          {optional ? <Button variant="ghost" full onClick={() => next(true)}>{skipLabel}</Button> : null}
        </footer>
      ) : null}
    </Stage>
  );
}

function Stage({ children }: { children: ReactNode }) {
  return <main className="min-h-dvh paper"><div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col px-4 safe-top safe-bottom">{children}</div></main>;
}

/* ------------------------------------------------------------------ balls */

function RolePick({ value, onPick }: { value?: Role; onPick: (r: Role) => void }) {
  const roles: Array<[Role, string, string, string]> = [
    ["batsman", "sports_cricket", "With the bat", "Batter"], ["bowler", "sports_baseball", "With the ball", "Bowler"],
    ["all_rounder", "all_inclusive", "With both", "All-rounder"], ["wicketkeeper", "front_hand", "Bat and gloves", "Keeper"],
  ];
  return (
    <div className="grid grid-cols-2 gap-3">
      {roles.map(([id, icon, title, sub]) => (
        <motion.button key={id} type="button" whileTap={{ scale: 0.95 }} onClick={() => onPick(id)} aria-pressed={value === id}
          className={cx("flex min-h-36 flex-col items-center justify-center gap-2 rounded-card p-3 text-center", value === id ? "bg-dot-soft shadow-[inset_0_0_0_2px_var(--dot)]" : "bg-surface-2")}>
          <Icon name={icon} size={34} className="text-dot" /><span className="text-lead font-semibold leading-tight">{title}</span><span className="text-small text-ink-2">{sub}</span>
        </motion.button>
      ))}
    </div>
  );
}

function Play({ step, a, set }: { step: Exclude<Step, "role">; a: Answers; set: (p: Partial<Answers>) => void }) {
  switch (step) {
    case "knock": {
      // Only what the player sets counts: balls stay a question mark until they touch them.
      const runs = a.runs ?? 30, on = a.runs !== undefined, floor = Math.max(1, Math.ceil(runs / 6)), balls = Math.max(floor, a.balls ?? 25);
      return (
        <>
          <Score on={on}>{runs}<span className="text-display text-ink-2"> ({a.balls ?? "?"})</span></Score>
          <Reply on={on} hint="Slide to your score.">{say.knock(runs, a.balls)}</Reply>
          <Dial label="Runs" value={runs} max={200} on={on} onChange={(r) => set({ runs: r, ...(a.balls !== undefined ? { balls: Math.max(a.balls, Math.ceil(r / 6)) } : {}) })} />
          <Dial label="Balls faced" value={balls} min={floor} max={120} on={a.balls !== undefined} onChange={(b) => set({ balls: b })} />
        </>
      );
    }
    case "rate": {
      const own = a.runs && a.balls ? Math.round((100 * a.runs) / a.balls) : null;
      const v = a.rate ?? 110, on = a.rate !== undefined;
      return (
        <>
          <Gauge t={(v - 40) / 210} on={on}>{v}</Gauge>
          <Reply on={on} hint={own ? `That best knock came at ${own}. What's your usual?` : "Runs per 100 balls, on a usual day."}>{say.rate(v)}</Reply>
          <Dial label="Strike rate" value={v} min={40} max={250} on={on} onChange={(rate) => set({ rate })} />
        </>
      );
    }
    case "average": {
      const v = a.average ?? 16, on = a.average !== undefined;
      return (
        <>
          <Gauge t={v / 70} on={on}>{v}</Gauge>
          <Reply on={on} hint="Runs per time out. Your scoring app shows it.">{say.average(v)}</Reply>
          <Dial label="Average" value={v} max={120} on={on} onChange={(average) => set({ average })} />
        </>
      );
    }
    case "milestones": return <Milestones a={a} set={set} />;
    case "catches": {
      const v = a.catches ?? 0, on = a.catches !== undefined;
      return (
        <>
          <Score on={on}>{v}</Score>
          <Reply on={on} hint="In the field or behind the stumps.">{say.catches(v)}</Reply>
          <motion.button type="button" whileTap={{ scale: 0.9 }} aria-label="Add a catch" onClick={() => set({ catches: Math.min(2000, v + 1) })} className="mx-auto mb-4 grid size-24 place-items-center rounded-full bg-dot-soft text-dot">
            <motion.span key={v} initial={on ? { y: -18, scale: 0.8 } : false} animate={{ y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 12 }}><Icon name="front_hand" size={52} /></motion.span>
          </motion.button>
          <Dial label="Catches" value={v} max={1000} log on={on} onChange={(catches) => set({ catches })} />
        </>
      );
    }
    case "boundaries": return <Boundaries a={a} set={set} />;
    case "figures": {
      const w = a.bestWickets ?? 0, r = a.bestRuns ?? 20, on = a.bestWickets !== undefined;
      const put = (bestWickets: number) => set({ bestWickets, ...(a.wickets !== undefined && a.wickets < bestWickets ? { wickets: bestWickets } : {}) });
      return (
        <>
          <Score on={on}>{w}<span className="text-display text-ink-2"> for {a.bestRuns ?? "?"}</span></Score>
          <Reply on={on} hint="Tap the stumps for wickets.">{say.figures(w, a.bestRuns)}</Reply>
          <div role="group" aria-label="Wickets" className="mb-5 grid grid-cols-5 gap-2">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <motion.button key={n} type="button" whileTap={{ scale: 0.88 }} aria-label={`${n} ${n === 1 ? "wicket" : "wickets"}`} aria-pressed={on && w === n} onClick={() => put(w === n ? n - 1 : n)}
                className={cx("grid h-13 place-items-center rounded-2xl transition-colors", n <= w ? "bg-dot-soft text-dot" : "bg-surface-2 text-muted")}><Stumps down={n <= w} size={30} /></motion.button>
            ))}
          </div>
          <Dial label="Runs given" value={r} max={80} on={a.bestRuns !== undefined} onChange={(bestRuns) => set({ bestRuns })} />
        </>
      );
    }
    case "economy": {
      const v = a.economy ?? 8, on = a.economy !== undefined;
      return (
        <>
          <Gauge t={(v - 2) / 14} on={on}>{v.toFixed(1)}</Gauge>
          <Reply on={on} hint="Runs you give away per over.">{say.economy(v)}</Reply>
          <Dial label="Economy" value={v} min={2} max={16} step={0.1} on={on} onChange={(economy) => set({ economy })} />
        </>
      );
    }
    case "wickets": {
      const floor = a.bestWickets ?? 0, v = a.wickets ?? floor, on = a.wickets !== undefined;
      return (
        <>
          <Score on={on}>{v}</Score>
          <Reply on={on} hint="All of them, as far as you remember.">{say.wickets(v)}</Reply>
          <motion.button type="button" whileTap={{ scale: 0.9, rotate: 4 }} aria-label="Add a wicket" onClick={() => set({ wickets: Math.min(2000, v + 1) })} className="mx-auto mb-4 grid size-24 place-items-center rounded-full bg-dot-soft text-dot">
            <motion.span key={v} initial={on ? { rotate: -14 } : false} animate={{ rotate: 0 }} transition={{ type: "spring", stiffness: 500, damping: 9 }}><Stumps down={on && v > floor} size={54} /></motion.span>
          </motion.button>
          <Dial label="Wickets" value={v} min={floor} max={2000} log on={on} onChange={(wickets) => set({ wickets })} />
        </>
      );
    }
    case "years": {
      const v = a.years ?? 3, on = a.years !== undefined;
      const since = new Date().getFullYear() - v;
      return (
        <>
          <Score on={on}>{v}<span className="text-display text-ink-2"> {v === 1 ? "year" : "years"}</span></Score>
          <Reply on={on} hint="Gully cricket counts.">{`Since ${since}. ${say.years(v)}`}</Reply>
          <Dial label="Years" value={v} max={50} on={on} onChange={(years) => set({ years })} />
        </>
      );
    }
    case "matches": {
      const floor = minMatches(a), v = Math.max(floor, a.matches ?? 20), on = a.matches !== undefined;
      return (
        <>
          <Score on={on}>{v}</Score>
          <Reply on={on} hint="A good guess is fine.">{say.matches(v)}</Reply>
          <Dial label="Matches" value={v} min={floor} max={1000} log on={on} onChange={(matches) => set({ matches })} />
        </>
      );
    }
  }
}

/** Fifties and hundreds: tap to raise the bat, or set the count. A hundred is not also counted as a fifty. */
function Milestones({ a, set }: { a: Answers; set: (p: Partial<Answers>) => void }) {
  const f = a.fifties ?? 0, h = a.hundreds ?? 0, on = a.fifties !== undefined || a.hundreds !== undefined;
  return (
    <>
      <Reply on={on} hint="Tap to add one. 50 to 99 is a fifty.">{say.milestones(f, h)}</Reply>
      <div className="grid grid-cols-2 gap-3">
        {([["Fifties", "50s", f, 500, (n: number) => set({ fifties: n, hundreds: h })], ["Hundreds", "100s", h, 200, (n: number) => set({ hundreds: n, fifties: f })]] as const).map(([label, short, v, max, put]) => (
          <div key={label}>
            <motion.button type="button" whileTap={{ scale: 0.93 }} aria-label={`Add a ${label === "Fifties" ? "fifty" : "hundred"}`} onClick={() => put(Math.min(max, v + 1))} className="mb-2 w-full rounded-2xl bg-dot-soft py-4 text-dot">
              <span className={cx("block text-hero tabular leading-none", !on && "opacity-45")}>{v}</span><span className="text-small font-semibold">{short}</span>
            </motion.button>
            <Dial label={label} value={v} max={max} log compact on={on} onChange={put} />
          </div>
        ))}
      </div>
    </>
  );
}

/** Tap FOUR or SIX and the ball leaves the bat; a four runs along the ground, a six clears the rope. */
function Boundaries({ a, set }: { a: Answers; set: (p: Partial<Answers>) => void }) {
  const reduce = useReducedMotion();
  const f = a.fours ?? 0, s = a.sixes ?? 0, on = a.fours !== undefined || a.sixes !== undefined;
  const [shot, setShot] = useState<{ n: number; six: boolean; x: number; y: number } | null>(null);
  const hit = (six: boolean) => {
    const n = (shot?.n ?? 0) + 1;
    const angle = n * 2.4;   // golden angle: shots spread all round the ground
    const r = six ? 1.22 : 1;
    setShot({ n, six, x: 130 * r * Math.cos(angle), y: 66 * r * Math.sin(angle) });
    set(six ? { sixes: s + 1, fours: f } : { fours: f + 1, sixes: s });
  };
  return (
    <>
      <svg viewBox="-165 -90 330 180" aria-hidden className="mx-auto w-full max-w-[230px]">
        <ellipse rx="130" ry="66" fill="var(--ok-soft)" stroke="var(--surface)" strokeWidth="6" /><ellipse rx="130" ry="66" fill="none" stroke="var(--ok)" strokeWidth="1.5" strokeDasharray="5 4" />
        <ellipse rx="66" ry="34" fill="none" stroke="var(--ok)" strokeOpacity=".4" />
        <rect x="-6" y="-19" width="12" height="38" rx="2" fill="var(--warn-soft)" stroke="var(--warn)" strokeOpacity=".35" />
        {shot && !reduce ? (
          <motion.g key={shot.n} initial={{ x: 0, y: 0, scale: 1, opacity: 1 }} animate={{ x: shot.x, y: shot.six ? [0, shot.y / 2 - 46, shot.y] : shot.y, scale: shot.six ? [1, 2, 1] : 1, opacity: [1, 1, 0] }} transition={{ duration: shot.six ? 0.85 : 0.6, ease: "easeOut", opacity: { duration: 1.1, times: [0, 0.8, 1] } }}>
            <circle r="5" fill="var(--dot)" /><text y="-11" textAnchor="middle" fontSize="20" fontWeight="700" fill="var(--dot)">{shot.six ? 6 : 4}</text>
          </motion.g>
        ) : null}
      </svg>
      <Reply on={on} hint="Tap a shot to send it.">{say.boundaries(f, s)}</Reply>
      <div className="grid grid-cols-2 gap-3">
        {([["Fours", f, false, (n: number) => set({ fours: n, sixes: s })], ["Sixes", s, true, (n: number) => set({ sixes: n, fours: f })]] as const).map(([label, v, six, put]) => (
          <div key={label}>
            <motion.button type="button" whileTap={{ scale: 0.93 }} aria-label={`Hit a ${six ? "six" : "four"}`} onClick={() => hit(six)} className="mb-2 w-full rounded-2xl bg-dot-soft py-2 text-dot">
              <span className={cx("block text-hero tabular leading-none", !on && "opacity-45")}>{v}</span><span className="text-small font-semibold">{label}</span>
            </motion.button>
            <Dial label={label} value={v} max={2000} log compact on={on} onChange={put} />
          </div>
        ))}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ controls */

function Score({ children, on }: { children: ReactNode; on: boolean }) {
  return <div className={cx("text-center text-[4.4rem] font-medium leading-none tabular transition-opacity", !on && "opacity-35")}>{children}</div>;
}

function Reply({ children, on, hint }: { children: ReactNode; on: boolean; hint: string }) {
  return <p aria-live="polite" className="mb-2 mt-1 flex min-h-12 items-center justify-center text-center text-body italic text-ink-2">{on ? children : hint}</p>;
}

function Gauge({ t, on, children }: { t: number; on: boolean; children: ReactNode }) {
  const deg = -90 + 180 * clamp(t, 0, 1);
  return (
    <div className="relative mx-auto w-full max-w-[250px]">
      <svg viewBox="0 0 200 108" aria-hidden className="w-full">
        <path d="M14 100 A86 86 0 0 1 186 100" fill="none" stroke="var(--surface-2)" strokeWidth="13" strokeLinecap="round" />
        <path d="M14 100 A86 86 0 0 1 186 100" fill="none" stroke="var(--dot)" strokeWidth="13" strokeLinecap="round" pathLength="100" strokeDasharray={`${on ? Math.max(0.1, 100 * clamp(t, 0, 1)) : 0.1} 200`} opacity={on ? 1 : 0} />
        <g style={{ transform: `rotate(${on ? deg : -90}deg)`, transformOrigin: "100px 100px", transition: "transform .25s var(--ease-out-soft)" }}><line x1="100" y1="32" x2="100" y2="19" stroke="var(--ink)" strokeWidth="4" strokeLinecap="round" /></g>
      </svg>
      <div className={cx("absolute inset-x-0 bottom-0 text-center text-[3.6rem] font-medium leading-none tabular", !on && "opacity-35")}>{children}</div>
    </div>
  );
}

function Stumps({ down, size }: { down: boolean; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round">
      {down ? <><path d="M10 35 L5 13M20 35 V11M30 35 L36 14" /><path d="M9 6 L15 3M25 4 L31 8" strokeWidth="2.6" /></> : <><path d="M11 35 V11M20 35 V11M29 35 V11" /><path d="M11 7 H19M21 7 H29" strokeWidth="2.6" /></>}
    </svg>
  );
}

/** Slider with plus/minus and a typed value. `log` spreads small counts out so 12 is as easy to reach as 1,200. */
function Dial({ label, value, onChange, on, min = 0, max, step = 1, log, compact }: { label: string; value: number; onChange: (n: number) => void; on: boolean; min?: number; max: number; step?: number; log?: boolean; compact?: boolean }) {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const tidy = (n: number) => Number(clamp(n, min, max).toFixed(step < 1 ? 1 : 0));
  const span = Math.log(max - min + 1);
  const pos = log ? (1000 * Math.log(value - min + 1)) / span : value;
  const fromPos = (p: number) => {
    if (!log) return tidy(p);
    const n = min + Math.exp((p / 1000) * span) - 1;
    const grid = n > 500 ? 50 : n > 100 ? 10 : n > 40 ? 5 : 1;
    return tidy(Math.round(n / grid) * grid);
  };
  const bump = (by: number) => onChange(tidy(value + by));
  const roundButton = "grid size-11 shrink-0 place-items-center rounded-full bg-surface-2 text-ink active:bg-accent-soft";
  return (
    <div className="mb-2">
      <div className={cx("flex items-center", compact ? "justify-center gap-2" : "gap-3")}>
        <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} onClick={() => bump(-step)} className={roundButton}><Icon name="remove" size={20} /></button>
        {compact ? null : <label htmlFor={id} className="flex-1 text-center text-small font-semibold text-ink-2">{label}</label>}
        <input aria-label={`Type ${label.toLowerCase()}`} inputMode={step < 1 ? "decimal" : "numeric"} value={typed ?? String(value)} onFocus={(e) => { setTyped(String(value)); e.target.select(); }}
          onChange={(e) => { const t = e.target.value.replace(step < 1 ? /[^\d.]/g : /\D/g, ""); setTyped(t); }}
          onBlur={() => { if (typed && Number.isFinite(Number(typed)) && Number(typed) !== value) onChange(tidy(Number(typed))); setTyped(null); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          className={cx("h-11 rounded-xl text-center text-body font-semibold tabular hairline", compact ? "w-20" : "w-16", !on && "text-muted")} />
        {compact ? null : <button type="button" aria-label={`More ${label.toLowerCase()}`} onClick={() => bump(step)} className={roundButton}><Icon name="add" size={20} /></button>}
      </div>
      <input id={id} type="range" aria-label={label} aria-valuetext={String(value)} min={log ? 0 : min} max={log ? 1000 : max} step={log ? 1 : step} value={pos}
        onChange={(e) => onChange(fromPos(Number(e.target.value)))} onPointerUp={() => { if (!on) onChange(value); }} className="ball-range mt-1 w-full" style={{ "--fill": `${((pos - (log ? 0 : min)) / ((log ? 1000 : max) - (log ? 0 : min))) * 100}%` } as React.CSSProperties} />
    </div>
  );
}

/* ------------------------------------------------------------------ the verdict */

function Checking() {
  const reduce = useReducedMotion();
  return (
    <div role="status" className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
      <motion.span animate={reduce ? undefined : { rotate: 360 }} transition={{ repeat: Infinity, duration: 1.1, ease: "linear" }} className="grid size-24 place-items-center rounded-full bg-dot text-on-accent"><Icon name="sports_baseball" size={56} /></motion.span>
      <p className="text-display">Going upstairs…</p>
      <Muted>The third umpire is checking your numbers.</Muted>
    </div>
  );
}

function Reveal({ r, onDone, onProfile }: { r: Starting; onDone: () => void; onProfile: () => void }) {
  const reduce = useReducedMotion();
  const rows = [["Batting", r.batting?.rating], ["Bowling", r.bowling?.rating], ["Fielding", r.fielding?.rating], ["All-rounder", r.all_rounder]].filter((x): x is [string, number] => x[1] != null);
  return (
    <div className="flex flex-1 flex-col justify-center py-6">
      <div className="relative [perspective:1200px]">
        {reduce ? null : Array.from({ length: 14 }, (_, i) => (
          <motion.span key={i} aria-hidden className={cx("absolute left-1/2 top-1/3 size-2.5 rounded-full", i % 3 ? "bg-dot" : "bg-accent")} initial={{ x: 0, y: 0, opacity: 0 }}
            animate={{ x: 190 * Math.cos(i * 0.45), y: 250 * Math.sin(i * 0.45) - 30, opacity: [0, 1, 0] }} transition={{ delay: 0.55, duration: 1.2, ease: "easeOut" }} />
        ))}
        <motion.section aria-labelledby="verdict" initial={reduce ? false : { rotateY: 90, scale: 0.9 }} animate={{ rotateY: 0, scale: 1 }} transition={{ type: "spring", stiffness: 120, damping: 14 }} className="relative rounded-card bg-surface p-6 text-center hairline shadow-card">
          <Kicker>Your starting rating</Kicker>
          <div className="mt-2 text-[5.4rem] font-medium leading-none tabular"><CountUp value={r.overall.rating} format={(n) => (n < 900 ? "1.0" : fmtRating(n))} /><span className="text-display text-ink-2"> / 10</span></div>
          <h1 id="verdict" className="mt-1 text-title text-dot">{tier(r.overall.rating)}</h1>
          <dl className="mt-5 space-y-3 border-t border-line pt-4 text-left">
            {rows.map(([label, v], i) => (
              <div key={label}>
                <div className="flex items-baseline justify-between"><dt className="text-body">{label}</dt><dd className="text-title tabular">{fmtRating(v)}</dd></div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2"><motion.div className="h-full rounded-full bg-dot" initial={reduce ? false : { width: 0 }} animate={{ width: `${toTen(v) * 10}%` }} transition={{ delay: 0.5 + i * 0.15, duration: 0.8 }} /></div>
              </div>
            ))}
          </dl>
          <ul className="mt-5 space-y-1.5 text-left text-small text-ink-2">{r.reasons.map((x) => <li key={x} className="flex gap-2"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-dot" />{x}</li>)}</ul>
        </motion.section>
      </div>
      <Muted className="mt-4 text-center">5.5 is a typical club player. Your rating moves from here as captains and teammates rate you and your matches are verified. Leaderboards count verified matches only.</Muted>
      <div className="mt-5 flex flex-col gap-1"><Button size="lg" full onClick={onProfile}>See my rating and stats</Button><Button variant="ghost" full onClick={onDone}>Back to home</Button></div>
    </div>
  );
}
