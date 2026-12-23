/** Career game pieces shown outside the game: the dashboard pop-up and card, and the starting rating on a profile. */
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { Sheet } from "@/components/player-bits";
import { Button, Card, Icon, Kicker, Muted } from "@/components/ui";
import { type Role, type Starting, inviteDue, newDue, newStepsFor, readDraft, snoozeInvite, snoozeNew, stepsFor } from "@/lib/career";
import { fmtRating } from "@/lib/format";

function OverDots({ total, done }: { total: number; done: number }) {
  return <div aria-hidden className="flex gap-1.5">{Array.from({ length: total }, (_, i) => <span key={i} className={`size-3 rounded-full ${i < done ? "bg-dot" : "bg-surface shadow-[inset_0_0_0_1.5px_var(--line-strong)]"}`} />)}</div>;
}

/** Home: opens once as a pop-up, then waits as a card until the player has a rating. */
export function CareerInvite({ userId, role }: { userId: string; role: string | null }) {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const draft = readDraft(userId);
  const total = stepsFor(draft?.answers.role ?? (role as Role | null) ?? undefined).length;
  const done = draft?.bowled.length ?? 0;
  // a poll opened from a link or notification comes first: this waits until it is closed
  const busy = !!useSearchParams()[0].get("poll");
  useEffect(() => {
    if (busy || !inviteDue(userId)) return;
    const t = setTimeout(() => setOpen(true), 900);
    return () => clearTimeout(t);
  }, [userId, busy]);
  const close = () => { snoozeInvite(userId); setOpen(false); };
  const play = () => { snoozeInvite(userId); nav("/career"); };
  return (
    <>
      <Card onClick={play} role="button" tabIndex={0} aria-label="Find your rating out of 10" onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); play(); } }} className="mt-6 flex items-center gap-4 p-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-dot-soft text-dot"><Icon name="sports_cricket" size={26} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-title">{done ? "Finish your over" : "Find your rating out of 10"}</span>
          <span className="mb-2 block text-small text-ink-2">{done ? `${total - done} to go, then your rating` : "Face one over. Two minutes, twelve balls."}</span>
          <OverDots total={total} done={done} />
        </span>
        <Icon name="arrow_forward" size={20} className="text-accent-deep" />
      </Card>
      <Sheet open={open} onClose={close} title="Find your rating out of 10">
        <div className="flex flex-col items-center gap-3 pb-1 text-center">
          <span className="grid size-20 place-items-center rounded-full bg-dot-soft text-dot"><Icon name="sports_cricket" size={40} /></span>
          <p className="text-display">How good are you, really?</p>
          <Muted className="max-w-xs">One short over about your game: your best day, your big hits, your years. Bowl it out and see your rating.</Muted>
          <div className="my-2"><OverDots total={total} done={done} /></div>
          <Button full size="lg" onClick={play}>{done ? "Carry on" : "Let's play"}</Button>
          <Button full variant="ghost" onClick={close}>Later</Button>
        </div>
      </Sheet>
    </>
  );
}

const NEW_ICONS: Record<string, [string, string]> = { average: ["avg_pace", "Batting average"], milestones: ["military_tech", "50s and 100s"], catches: ["front_hand", "Catches taken"] };

/** Home, for a player rated before average, fifties, hundreds and catches were asked: a pop-up once, then a card until answered. */
export function CareerUpdate({ userId, role, rating }: { userId: string; role: string | null; rating: number }) {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const steps = newStepsFor((role as Role | null) ?? undefined);
  const busy = !!useSearchParams()[0].get("poll");
  useEffect(() => {
    if (busy || !newDue(userId)) return;
    const t = setTimeout(() => setOpen(true), 900);
    return () => clearTimeout(t);
  }, [userId, busy]);
  const close = () => { snoozeNew(userId); setOpen(false); };
  const play = () => { snoozeNew(userId); nav("/career?new=1"); };
  const n = steps.length;
  return (
    <>
      <Card onClick={play} role="button" tabIndex={0} aria-label="Update your rating" onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); play(); } }} className="mt-6 flex items-center gap-4 p-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-dot-soft text-dot"><Icon name="trending_up" size={26} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-title">Update your rating</span>
          <span className="block text-small text-ink-2">{n} new {n === 1 ? "question" : "questions"} · under a minute</span>
        </span>
        <span className="rounded-full bg-dot px-2 py-0.5 text-micro font-semibold text-white">New</span>
      </Card>
      <Sheet open={open} onClose={close} title="New rating questions">
        <div className="flex flex-col items-center gap-3 pb-1 text-center">
          <div className="text-[3.4rem] font-medium leading-none tabular">{fmtRating(rating)}<span className="text-lead text-ink-2"> / 10</span></div>
          <p className="text-display leading-tight">Your rating can say more.</p>
          <ul className="my-1 flex w-full flex-col gap-2 text-left">
            {steps.map((s) => (
              <li key={s} className="flex items-center gap-3 rounded-2xl bg-surface-2 px-4 py-2.5">
                <Icon name={NEW_ICONS[s]?.[0] ?? "add"} size={22} className="text-dot" /><span className="text-body font-semibold">{NEW_ICONS[s]?.[1] ?? s}</span>
              </li>
            ))}
          </ul>
          <Muted className="max-w-xs">{n} quick {n === 1 ? "question" : "questions"}. Your other answers stay as they are.</Muted>
          <Button full size="lg" onClick={play}>Answer and update</Button>
          <Button full variant="ghost" onClick={close}>Later</Button>
        </div>
      </Sheet>
    </>
  );
}

/** Estimated ratings from the player's own numbers. Always labelled, never mixed with verified ones. */
export function StartingRatingCard({ s, verified, onEdit }: { s: Starting; verified: boolean; onEdit?: () => void }) {
  const rows = [["Batting", s.batting?.rating], ["Bowling", s.bowling?.rating], ["Fielding", s.fielding?.rating], ["All-rounder", s.all_rounder]].filter((r): r is [string, number] => r[1] != null);
  const c = s.career;
  const facts = [
    c.batting?.best_runs != null ? ["Best score", `${c.batting.best_runs}${c.batting.best_balls ? ` (${c.batting.best_balls})` : ""}`] : null,
    c.batting?.strike_rate != null ? ["Strike rate", String(Math.round(c.batting.strike_rate))] : null,
    c.batting?.average != null ? ["Average", String(c.batting.average)] : null,
    c.batting?.fifties != null || c.batting?.hundreds != null ? ["50s / 100s", `${c.batting?.fifties ?? 0} / ${c.batting?.hundreds ?? 0}`] : null,
    c.catches != null ? ["Catches", String(c.catches)] : null,
    c.batting?.fours != null || c.batting?.sixes != null ? ["Fours / sixes", `${c.batting?.fours ?? 0} / ${c.batting?.sixes ?? 0}`] : null,
    c.bowling?.best_wickets != null ? ["Best bowling", `${c.bowling.best_wickets}${c.bowling.best_runs != null ? `/${c.bowling.best_runs}` : ""}`] : null,
    c.bowling?.economy != null ? ["Economy", c.bowling.economy.toFixed(1)] : null,
    c.bowling?.wickets != null ? ["Wickets", String(c.bowling.wickets)] : null,
    ["Matches", String(c.matches)],
  ].filter((f): f is [string, string] => !!f);
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div><Kicker>From own numbers</Kicker><div className="mt-1 text-hero tabular leading-none">{fmtRating(s.overall.rating)}<span className="text-lead text-ink-2"> / 10</span></div></div>
        {onEdit ? <Button size="sm" variant="ghost" onClick={onEdit}>Update</Button> : null}
      </div>
      <Muted className="mt-1">Self-reported, one part of the rating above.{verified ? "" : " No verified matches yet."}</Muted>
      {onEdit && s.new_questions ? (
        <Link to="/career?new=1" className="mt-3 flex min-h-11 items-center gap-2 rounded-2xl bg-dot-soft px-4 py-2 text-small font-semibold text-dot">
          <Icon name="trending_up" size={20} /><span className="flex-1">New questions: average, 50s and 100s, catches</span><Icon name="arrow_forward" size={18} />
        </Link>
      ) : null}
      <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-2 border-t border-line pt-3">
        {[...rows.map(([l, v]) => [l, fmtRating(v)] as const), ...facts].map(([l, v]) => <div key={l} className="min-w-0"><dt className="truncate text-micro text-ink-2">{l}</dt><dd className="text-lead font-semibold tabular">{v}</dd></div>)}
      </dl>
    </Card>
  );
}
