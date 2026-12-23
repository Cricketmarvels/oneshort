/** A player's rating out of 10: the figure, what it is built from, and the sheet a captain or teammate rates them with. */
import type { S } from "@cm/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import { Meter, Sheet } from "@/components/player-bits";
import { Button, Icon, Kicker, Muted, cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { plural } from "@/lib/format";

type RatingCard = S<"RatingCardOut">;
type Vote = S<"SkillVoteIn">;
export const score = (n: number | null | undefined) => (n == null ? "—" : n.toFixed(1));

function sources(c: RatingCard) {
  const from = [c.own_numbers ? "own numbers" : null, c.captains ? plural(c.captains, "captain") : null, c.teammates ? plural(c.teammates, "teammate") : null, c.verified_matches ? plural(c.verified_matches, "verified match", "verified matches") : null].filter(Boolean);
  return from.length ? `From ${from.join(", ")}` : "No ratings yet";
}

export function RatingSummary({ card, rank }: { card: RatingCard; rank?: string | null }) {
  const rows: Array<[string, number | null]> = [["Batting", card.batting], ["Bowling", card.bowling], ["Fielding", card.fielding], ["All-rounder", card.all_rounder]];
  const shown = rows.filter(([, v]) => v != null);
  return (
    <div>
      <Kicker>{card.overall == null ? "Not rated yet" : "Rating"}</Kicker>
      <div className="mt-1 flex items-baseline gap-1.5"><span className="text-hero tabular leading-none">{score(card.overall)}</span>{card.overall != null ? <span className="text-lead text-ink-2">/ 10</span> : null}</div>
      <p className="mt-1 text-small text-ink-2">{sources(card)}{rank ? ` · ${rank}` : ""}</p>
      {shown.length ? (
        <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-3">
          {shown.map(([label, v]) => <div key={label}><div className="flex items-baseline justify-between"><dt className="text-small text-ink-2">{label}</dt><dd className="text-lead font-semibold tabular">{score(v)}</dd></div><Meter value={v! / 10} tone="dot" className="mt-1" /></div>)}
        </dl>
      ) : null}
    </div>
  );
}

const SKILLS: Array<[keyof Vote, string, string]> = [["batting", "Batting", "sports_cricket"], ["bowling", "Bowling", "sports_baseball"], ["fielding", "Fielding", "front_hand"]];
const WORD = ["", "Just starting", "Learning", "Finding their feet", "Steady", "Holds their own", "Good club player", "Strong", "Match-winner", "Star", "Best I've seen"];

/** Rate button plus its sheet. Skills left alone are sent as "haven't seen", never as a default score. */
export function RatePlayer({ playerId, name, vote }: { playerId: string; name: string; vote?: Vote | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button full variant="secondary" icon="star" onClick={() => setOpen(true)}>{vote ? "Change my rating" : `Rate ${name.split(" ")[0]}'s game`}</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Rate ${name.split(" ")[0]}`}><RateForm playerId={playerId} vote={vote} onDone={() => setOpen(false)} /></Sheet>
    </>
  );
}

function RateForm({ playerId, vote, onDone }: { playerId: string; vote?: Vote | null; onDone: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState<Vote>(vote ?? {});
  const given = SKILLS.filter(([k]) => v[k] != null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["rating", playerId] }); void qc.invalidateQueries({ queryKey: ["compare"] }); };
  const save = useMutation({ mutationFn: () => api<RatingCard>(`/ratings/players/${playerId}/vote`, { method: "PUT", body: Object.fromEntries(given.map(([k]) => [k, v[k]])) }), onSuccess: refresh });
  const drop = useMutation({ mutationFn: () => api<RatingCard>(`/ratings/players/${playerId}/vote`, { method: "DELETE" }), onSuccess: () => { refresh(); onDone(); } });
  if (save.isSuccess) return (
    <div role="status" className="flex flex-col items-center gap-2 pb-1 text-center">
      <span className="text-[4.4rem] font-medium leading-none tabular">{score(save.data.overall)}</span>
      <p className="text-title text-dot">Their rating out of 10 now</p>
      <Muted>Your scores are in. They're told they were rated, not by whom.</Muted>
      <Button full className="mt-3" onClick={onDone}>Done</Button>
    </div>
  );
  return (
    <div className="flex flex-col gap-5">
      <Muted>Rate only what you've seen them do. They won't see your scores.</Muted>
      {SKILLS.map(([k, label, icon]) => <Skill key={k} label={label} icon={icon} value={v[k] ?? null} onChange={(n) => setV((p) => ({ ...p, [k]: n }))} />)}
      {save.isError || drop.isError ? <p role="alert" className="text-small text-bad">{errorText(save.error ?? drop.error)}</p> : null}
      <div className="flex flex-col gap-1">
        <Button full size="lg" disabled={!given.length} loading={save.isPending} onClick={() => save.mutate()}>Save rating</Button>
        {vote ? <Button full variant="ghost" loading={drop.isPending} onClick={() => drop.mutate()}>Take back my rating</Button> : null}
      </div>
    </div>
  );
}

function Skill({ label, icon, value, onChange }: { label: string; icon: string; value: number | null; onChange: (n: number | null) => void }) {
  const id = useId();
  const at = value ?? 5;
  return (
    <div>
      <div className="flex min-h-11 items-center gap-2">
        <Icon name={icon} size={22} className="text-dot" />
        <label htmlFor={id} className="text-body font-semibold">{label}</label>
        <span className="flex-1 truncate text-right text-small italic text-ink-2">{value == null ? "Haven't seen" : WORD[value]}</span>
        <span className={cx("w-9 text-right text-title tabular", value == null && "text-muted")}>{value ?? "—"}</span>
        {value != null ? <button type="button" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => onChange(null)} className="-mr-2 grid size-11 place-items-center text-muted"><Icon name="close" size={18} /></button> : null}
      </div>
      <input id={id} type="range" min={1} max={10} step={1} value={at} aria-valuetext={value == null ? "Not rated" : `${value} out of 10`} onChange={(e) => onChange(Number(e.target.value))} onPointerUp={() => { if (value == null) onChange(at); }}
        className={cx("ball-range w-full", value == null && "opacity-50")} style={{ "--fill": value == null ? "0%" : `${((value - 1) / 9) * 100}%` } as React.CSSProperties} />
    </div>
  );
}
