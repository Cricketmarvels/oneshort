/**
 * Pieces shared by the challenge, fixture and "find players for a match" screens: the match proposal form
 * (date, time, ground, format), status labels, a step indicator, the captain-only gate, captain match-day tools
 * (change time, notify squad, cancel), chat buttons for an invitation, and the small counters used when
 * asking for players. Mirrors mobile components/proposal.tsx, match-admin.tsx and refined.tsx.
 */
import { fmtRating } from "@/lib/format";
import { formatDateTime, formatTime, type S } from "@cm/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { Roll } from "@/components/fx/roll";
import { ShareBox } from "@/components/money-bits";
import { Notice, useGeo } from "@/components/team-bits";
import { Button, Card, Chip, Empty, Field, Icon, Muted, Switch, TextArea, cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";

export type FixtureFormat = S<"FixtureFormat">;
export type Challenge = S<"ChallengeOut">;
export type Fixture = S<"FixtureOut">;
export type Match = S<"MatchOut">;

/** Fallback when the browser will not share a location: central Noida, as on mobile. */
export const DEFAULT_POS = { lat: 28.5355, lng: 77.391 };
export function usePos() {
  const { geo, asked } = useGeo();
  return { pos: geo ?? DEFAULT_POS, exact: !!geo, asked };
}

export const FIX_FORMATS: { v: FixtureFormat; l: string }[] = [
  { v: "T10", l: "T10" }, { v: "T15", l: "T15" }, { v: "T20", l: "T20" }, { v: "30_OVER", l: "30-over" }, { v: "40_OVER", l: "40-over" }, { v: "CUSTOM", l: "Custom" },
];
export const fixFormatLabel = (f: string) => FIX_FORMATS.find((x) => x.v === f)?.l ?? f;
export const rating = fmtRating;
/** Balls to "12.3" overs. */
export const overs = (balls: number) => `${Math.floor(balls / 6)}${balls % 6 ? `.${balls % 6}` : ""}`;

export const CHALLENGE_LABEL: Record<string, string> = {
  draft: "Draft", pending: "Pending", accepted: "Accepted", counter_proposed: "Counter-proposed", confirmed: "Confirmed",
  rejected: "Declined", cancelled: "Cancelled", completed: "Completed",
};
const CHALLENGE_TONE: Record<string, "neutral" | "ok" | "warn" | "bad" | "dot"> = {
  draft: "neutral", pending: "warn", accepted: "ok", counter_proposed: "warn", confirmed: "ok", rejected: "bad", cancelled: "neutral", completed: "ok",
};
export function ChallengeStatusChip({ status }: { status: string }) {
  return <Chip tone={CHALLENGE_TONE[status] ?? "neutral"}>{CHALLENGE_LABEL[status] ?? status}</Chip>;
}

/** Thin progress steps with labels underneath. */
export function Steps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex gap-1.5" aria-label={`Step ${current + 1} of ${steps.length}`}>
      {steps.map((s, i) => (
        <li key={s} className="flex-1" aria-current={i === current ? "step" : undefined}>
          <div className="h-1 overflow-hidden rounded-full bg-line">
            <motion.div className="h-full bg-accent" initial={false} animate={{ width: i <= current ? "100%" : "0%" }} transition={{ duration: 0.45 }} />
          </div>
          <div className={cx("mt-1.5 text-micro", i <= current ? "text-ink" : "text-muted")}>{s}</div>
        </li>
      ))}
    </ol>
  );
}

/** Only captains can run challenges and fill squads; everyone else gets a friendly explanation. */
export function CaptainOnly({ children }: { children: ReactNode }) {
  const user = useAuth((s) => s.user);
  const nav = useNavigate();
  if (isCaptain(user)) return <>{children}</>;
  return <Empty icon="shield_person" title="For captains" body="Challenges and squad requests are run by team captains. Ask your captain, or switch to captain from your profile." action={<Button variant="secondary" onClick={() => nav("/")}>Back home</Button>} />;
}

/** A section that opens and closes (same pattern as the fee page's "WhatsApp message"): closed, it shows a one-line summary. */
export function Fold({ icon, title, summary, defaultOpen = false, children }: { icon: string; title: string; summary: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = `fold-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section className="rounded-card bg-surface hairline shadow-card">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name={icon} size={22} /></span>
        <span className="min-w-0 flex-1"><span className="block text-lead font-semibold">{title}</span><span className="block truncate text-micro text-ink-2">{summary}</span></span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2 }} className="text-ink-2"><Icon name="expand_more" size={24} /></motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div id={id} key="body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
            <div className="border-t border-line px-4 py-1">{children}</div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}

/** A labelled group inside a form. */
export function Group({ title, hint, children }: { title: ReactNode; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div><h2 className="text-title">{title}</h2>{hint ? <Muted className="mt-0.5">{hint}</Muted> : null}</div>
      {children}
    </section>
  );
}

/** A row of chips that scrolls sideways on narrow phones instead of wrapping into a wall. */
export function ChipScroll({ children }: { children: ReactNode }) {
  return <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 no-scrollbar">{children}</div>;
}

// ------------------------------------------------------------------ proposal
const TIMES = ["06:00", "07:00", "08:00", "09:00", "15:00", "16:00", "17:00", "19:00"];
/** IST calendar date `offsetDays` from today, as YYYY-MM-DD. */
export function istDate(offsetDays: number): string {
  const now = new Date(Date.now() + 5.5 * 3600_000);
  now.setUTCDate(now.getUTCDate() + offsetDays);
  return now.toISOString().slice(0, 10);
}
const dayLabel = (d: string) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const timeLabel = (t: string) => new Date(`2000-01-01T${t}:00+05:30`).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

type VenueIn = S<"ProposalIn">["venue"];
export type ProposalState = { date: string; time: string; venue: VenueIn | null; format: FixtureFormat; overs: string; conditions: string };

export function initialProposal(p?: S<"ProposalOut">): ProposalState {
  if (!p) return { date: istDate(3), time: "07:00", venue: null, format: "T20", overs: "", conditions: "" };
  const ist = new Date(new Date(p.start_at).getTime() + 5.5 * 3600_000).toISOString();
  const v = p.venue as { name: string; area?: string | null; city?: string | null; location?: { lat: number; lng: number } | null };
  return { date: ist.slice(0, 10), time: ist.slice(11, 16), venue: { name: v.name, area: v.area ?? null, city: v.city ?? null, location: v.location ?? null }, format: p.format, overs: p.format === "CUSTOM" ? String(p.overs) : "", conditions: p.conditions ?? "" };
}

export function toProposalIn(s: ProposalState): S<"ProposalIn"> | null {
  if (!s.venue?.name) return null;
  if (s.format === "CUSTOM" && !Number(s.overs)) return null;
  return {
    start_at: `${s.date}T${s.time}:00+05:30`,
    venue: { name: s.venue.name, area: s.venue.area ?? null, city: s.venue.city ?? null, location: s.venue.location ?? null },
    format: s.format,
    overs: s.format === "CUSTOM" ? Number(s.overs) || null : null,
    conditions: s.conditions || null,
  };
}

/** Date, start time, ground, format and conditions, used for new challenges and counter-proposals. */
export function ProposalForm({ value, onChange }: { value: ProposalState; onChange: (v: ProposalState) => void }) {
  const { pos } = usePos();
  const venues = useQuery({ queryKey: ["venues", pos.lat, pos.lng], queryFn: () => api<S<"VenueSearchOut">[]>("/venues", { query: { lat: pos.lat, lng: pos.lng } }) });
  const days = useMemo(() => Array.from({ length: 21 }, (_, i) => istDate(i + 1)), []);
  const [typed, setTyped] = useState("");
  const set = (patch: Partial<ProposalState>) => onChange({ ...value, ...patch });
  const known = (venues.data ?? []).slice(0, 8);
  return (
    <div className="flex flex-col gap-8">
      <Group title="Date">
        <ChipScroll>{days.map((d) => <Chip key={d} on={value.date === d} onClick={() => set({ date: d })}>{dayLabel(d)}</Chip>)}</ChipScroll>
      </Group>
      <Group title="Start time" hint="Indian Standard Time">
        <div className="flex flex-wrap gap-2">
          {TIMES.map((t) => <Chip key={t} on={value.time === t} onClick={() => set({ time: t })}>{timeLabel(t)}</Chip>)}
        </div>
        <Field label="Or pick a time" type="time" value={value.time} onChange={(e) => e.target.value && set({ time: e.target.value })} step={900} />
      </Group>
      <Group title="Ground">
        {venues.isPending ? <div className="skeleton h-24" /> : known.length ? (
          <div className="overflow-hidden rounded-card bg-surface hairline">
            {known.map((v, i) => {
              const on = value.venue?.name === v.name;
              return (
                <button key={v.id ?? v.place_id ?? v.name} type="button" role="radio" aria-checked={on}
                  onClick={() => { setTyped(""); set({ venue: { name: v.name, area: v.area, city: v.city, location: { lat: v.lat, lng: v.lng } } }); }}
                  className={cx("flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors", i > 0 && "border-t border-line", on ? "bg-accent-soft" : "hover:bg-surface-2")}>
                  <Icon name="pin_drop" size={20} className={on ? "text-accent-deep" : "text-muted"} />
                  <span className="min-w-0 flex-1">
                    <span className={cx("block truncate text-body font-semibold", on && "text-accent-deep")}>{v.name}</span>
                    <span className="block truncate text-micro text-muted">{v.area}{v.distance_km != null ? ` · ~${v.distance_km} km` : ""}</span>
                  </span>
                  <Icon name={on ? "check_circle" : "radio_button_unchecked"} size={22} filled={on} className={on ? "text-accent" : "text-line-strong"} />
                </button>
              );
            })}
          </div>
        ) : null}
        <Field label="Or type a ground" leading="edit_location" value={typed} autoComplete="off" placeholder="e.g. DPS school ground, Sector 30"
          onChange={(e) => { setTyped(e.target.value); set({ venue: e.target.value ? { name: e.target.value, area: null, city: null, location: null } : null }); }} />
      </Group>
      <Group title="Format">
        <div className="flex flex-wrap gap-2">{FIX_FORMATS.map((f) => <Chip key={f.v} on={value.format === f.v} onClick={() => set({ format: f.v })}>{f.l}</Chip>)}</div>
        {value.format === "CUSTOM" ? <Field label="Overs per side" inputMode="numeric" value={value.overs} placeholder="e.g. 12" onChange={(e) => set({ overs: e.target.value.replace(/\D/g, "").slice(0, 2) })} /> : null}
      </Group>
      <TextArea label="Match conditions (optional)" value={value.conditions} maxLength={300} placeholder="Ball type, ground fee split, umpires, whites…" onChange={(e) => set({ conditions: e.target.value })} />
      <Muted>Both teams must be free within 4 hours of this time. OneShort checks for clashes before confirming.</Muted>
    </div>
  );
}

// ------------------------------------------------------------------ invitation chat
export function ChatButtons({ invitationId }: { invitationId: string }) {
  const nav = useNavigate();
  const t = useQuery({ queryKey: ["chat", invitationId], queryFn: () => api<{ whatsapp_url: string | null }>(`/invitations/${invitationId}/chat`) });
  const wa = t.data?.whatsapp_url;
  return (
    <div className="flex gap-2">
      <Button variant="secondary" size="sm" full icon="chat_bubble" onClick={() => nav(`/chat/${invitationId}`)}>Chat</Button>
      {wa ? <Button variant="secondary" size="sm" full icon="forum" onClick={() => window.open(wa, "_blank", "noopener")}>WhatsApp</Button> : null}
    </div>
  );
}

// ------------------------------------------------------------------ captain match-day tools
const REASONS = ["Ground unavailable", "Not enough players", "Rain / bad weather", "Other"] as const;
/** Call a match off with a reason everyone sees. There is no undo, so it asks twice. */
export function CancelMatch({ id, squad, onCancelled }: { id: string; squad: number; onCancelled: () => void }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const reason = choice === "Other" ? note.trim() : choice;
  const cancel = useMutation({ mutationFn: () => api(`/matches/${id}/cancel`, { method: "POST", body: { reason } }), onSuccess: onCancelled });
  if (!open) return <Button variant="ghost" full icon="event_busy" onClick={() => setOpen(true)}>Cancel this match</Button>;
  return (
    <Card className="flex flex-col gap-4">
      <div><h3 className="text-title">Why is it off?</h3><Muted>Players see the reason.</Muted></div>
      <div className="flex flex-wrap gap-2">{REASONS.map((r) => <Chip key={r} on={choice === r} onClick={() => { setChoice(r); setSure(false); }}>{r}</Chip>)}</div>
      {choice === "Other" ? <Field label="Reason" value={note} maxLength={120} placeholder="Tell the squad what happened" onChange={(e) => setNote(e.target.value)} /> : null}
      {sure ? <Notice tone="warn">{squad === 1 ? "You are" : `${squad} players are`} in the squad. Everyone is told, invitations are withdrawn, and this can't be undone.</Notice> : null}
      {cancel.isError ? <Notice tone="bad">{errorText(cancel.error)}</Notice> : null}
      <Button variant="danger" full disabled={!reason} loading={cancel.isPending} onClick={() => (sure ? cancel.mutate() : setSure(true))}>{sure ? "Yes, cancel the match" : "Cancel match"}</Button>
      <Button variant="ghost" full onClick={() => { setOpen(false); setChoice(null); setSure(false); }}>Keep match</Button>
    </Card>
  );
}

const DELAY_REASONS = ["Previous match running late", "Rain delay", "Ground not ready", "Other"] as const;
const SHIFTS = [{ l: "+15 min", m: 15 }, { l: "+30 min", m: 30 }, { l: "+45 min", m: 45 }, { l: "+1 hr", m: 60 }, { l: "+2 hr", m: 120 }] as const;
const istParts = (iso: string) => { const d = new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString(); return { date: d.slice(0, 10), time: d.slice(11, 16) }; };
const sameIstDay = (a: string, b: string) => istParts(a).date === istParts(b).date;
const matchLink = (m: Match) => `${location.origin}/match/${m.id}`;
const groundLine = (m: Match) => (m.venue.name ? `\nGround: ${m.venue.name}` : "");
function timeChangeText(m: Match): string {
  const r = m.last_reschedule;
  const was = r ? ` (was ${sameIstDay(r.from_start, m.start_at) ? formatTime(r.from_start, m.timezone) : formatDateTime(r.from_start, m.timezone)})` : "";
  const why = r?.reason ? `\nReason: ${r.reason}` : "";
  return `⏰ Match time changed: ${m.title}\nNew time: ${formatDateTime(m.start_at, m.timezone)}${was}${why}${groundLine(m)}\n${matchLink(m)}`;
}
const squadUpdateText = (m: Match, note: string) => `📢 ${m.title}${note.trim() ? `\n${note.trim()}` : ""}\nStart time: ${formatDateTime(m.start_at, m.timezone)}${groundLine(m)}\n${matchLink(m)}`;

function ChangeMatchTime({ m, onDone }: { m: Match; onDone: () => void }) {
  const start0 = istParts(m.start_at);
  const [open, setOpen] = useState(false);
  const [shift, setShift] = useState<number | "custom" | null>(null);
  const [date, setDate] = useState(start0.date);
  const [time, setTime] = useState(start0.time);
  const [choice, setChoice] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [notify, setNotify] = useState(true);
  const [now, setNow] = useState(0);
  const [done, setDone] = useState<{ text: string; notified: boolean } | null>(null);
  const duration = new Date(m.end_at).getTime() - new Date(m.start_at).getTime();
  const newStart = shift === null ? null : shift === "custom" ? new Date(`${date}T${time}:00+05:30`) : new Date(new Date(m.start_at).getTime() + shift * 60_000);
  const valid = !!newStart && !Number.isNaN(newStart.getTime());
  const unchanged = valid && newStart!.getTime() === new Date(m.start_at).getTime();
  const inPast = valid && newStart!.getTime() < now - 5 * 60_000;
  const reason = choice === "Other" ? note.trim() || null : choice;
  const reset = () => { setOpen(false); setShift(null); setChoice(null); setNote(""); setNotify(true); };
  const save = useMutation({
    mutationFn: () => api<Match>(`/matches/${m.id}`, { method: "PUT", body: { start_at: newStart!.toISOString(), end_at: new Date(newStart!.getTime() + duration).toISOString(), reschedule_reason: reason, notify_squad: notify } }),
    onSuccess: (r) => { setDone({ text: timeChangeText(r), notified: notify }); reset(); onDone(); },
  });
  if (done) {
    return (
      <Card className="flex flex-col gap-3">
        <h3 className="text-title">Match time updated</h3>
        <Notice tone={done.notified ? "ok" : "warn"}>{done.notified ? "Confirmed squad players have been notified." : "Nobody has been told yet. Use “Notify squad”, or send this to your group."}</Notice>
        <ShareBox text={done.text} />
        <Button variant="ghost" full onClick={() => setDone(null)}>Done</Button>
      </Card>
    );
  }
  if (!open) return <Button variant="secondary" full icon="schedule" onClick={() => setOpen(true)}>Change match time</Button>;
  return (
    <Card className="flex flex-col gap-4">
      <div><h3 className="text-title">Change match time</h3><Muted>Now: {formatDateTime(m.start_at, m.timezone)}. The match keeps its length.</Muted></div>
      <div className="kicker text-muted">What happened?</div>
      <div className="flex flex-wrap gap-2">{DELAY_REASONS.map((r) => <Chip key={r} on={choice === r} onClick={() => setChoice(choice === r ? null : r)}>{r}</Chip>)}</div>
      {choice === "Other" ? <Field label="Reason (players see this)" value={note} maxLength={120} placeholder="e.g. Umpire running late" onChange={(e) => setNote(e.target.value)} /> : null}
      <div className="kicker text-muted">New start</div>
      <div className="flex flex-wrap gap-2">
        {SHIFTS.map((x) => <Chip key={x.m} on={shift === x.m} onClick={() => { setNow(Date.now()); setShift(x.m); }}>{x.l}</Chip>)}
        <Chip on={shift === "custom"} onClick={() => { setNow(Date.now()); setShift("custom"); }}>Another day or time</Chip>
      </div>
      {shift === "custom" ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" type="date" value={date} min={istDate(0)} onChange={(e) => { setNow(Date.now()); setDate(e.target.value); }} />
          <Field label="Start" type="time" value={time} step={900} onChange={(e) => { setNow(Date.now()); setTime(e.target.value); }} />
        </div>
      ) : null}
      {valid ? (
        <Notice tone={inPast || unchanged ? "warn" : "ok"}>
          {inPast ? "That time has already passed. Pick a later start." : unchanged ? "That's the current time. Pick a different start."
            : `New time: ${formatDateTime(newStart!.toISOString(), m.timezone)} (was ${formatTime(m.start_at, m.timezone)})`}
        </Notice>
      ) : null}
      <div className="flex items-center gap-3">
        <Switch checked={notify} onChange={setNotify} label="Notify the squad now" />
        <div className="min-w-0 flex-1"><div className="text-body">Notify the squad now</div><div className="text-micro text-muted">{notify ? "Confirmed players get the new time and reason." : "Nobody is told yet."}</div></div>
      </div>
      {save.isError ? <Notice tone="bad">{errorText(save.error)}</Notice> : null}
      <Button full disabled={!valid || inPast || unchanged} loading={save.isPending} onClick={() => save.mutate()}>{notify ? "Update time & notify squad" : "Update time"}</Button>
      <Button variant="ghost" full onClick={reset}>Keep current time</Button>
    </Card>
  );
}

const UPDATE_PRESETS = ["Previous match running late", "Rain delay, we'll start once it clears", "Ground is ready, come on time", "Please reach 15 min early"] as const;
function NotifySquad({ m, onDone }: { m: Match; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const pending = !!m.last_reschedule && !m.last_reschedule.notified;
  const send = useMutation({
    mutationFn: () => api<S<"NotifySquadOut">>(`/matches/${m.id}/notify-squad`, { method: "POST", body: { message: msg.trim() || null } }),
    onSuccess: (r) => { setOpen(false); setMsg(""); onDone(); setSent(r.notified === 0 ? "Nobody is confirmed yet, so no one was notified." : r.notified === 1 ? "1 confirmed player was notified." : `${r.notified} confirmed players were notified.`); },
  });
  if (!open) {
    return (
      <div className="flex flex-col gap-2">
        {pending ? <Notice tone="warn">You changed the time but haven't told the squad yet.</Notice> : null}
        {sent ? <Notice tone="ok">{sent}</Notice> : null}
        <Button variant={pending ? "primary" : "secondary"} full icon="campaign" onClick={() => { setSent(null); setOpen(true); }}>Notify squad</Button>
      </div>
    );
  }
  return (
    <Card className="flex flex-col gap-4">
      <div><h3 className="text-title">Notify squad</h3><Muted>They get your note plus the start time: {formatDateTime(m.start_at, m.timezone)}.</Muted></div>
      <div className="flex flex-wrap gap-2">{UPDATE_PRESETS.map((p) => <Chip key={p} on={msg === p} onClick={() => setMsg(msg === p ? "" : p)}>{p}</Chip>)}</div>
      <Field label="Message (optional)" value={msg} maxLength={140} placeholder="Write your own note" onChange={(e) => setMsg(e.target.value)} />
      {send.isError ? <Notice tone="bad">{errorText(send.error)}</Notice> : null}
      <Button full loading={send.isPending} onClick={() => send.mutate()}>Send to squad</Button>
      <Muted>Or send the same update to your team's WhatsApp group:</Muted>
      <ShareBox text={squadUpdateText(m, msg)} />
      <Button variant="ghost" full onClick={() => { setOpen(false); setMsg(""); }}>Cancel</Button>
    </Card>
  );
}

/** Both captain timing actions together. Hidden once a match has started. */
export function MatchTimeTools({ m, onDone }: { m: Match; onDone: () => void }) {
  if (m.viewer_relation !== "manager" || ["in_progress", "completed", "cancelled"].includes(m.match_status)) return null;
  return <div className="flex flex-col gap-2"><ChangeMatchTime m={m} onDone={onDone} /><NotifySquad m={m} onDone={onDone} /></div>;
}

// ------------------------------------------------------------------ finding players
/** "Bowlers  [-] 2 [+]" row with 44px targets. */
export function RoleStepper({ label, value, onChange, max = 11 }: { label: string; value: number; onChange: (n: number) => void; max?: number }) {
  return (
    <div className="flex min-h-14 items-center gap-3">
      <span className="flex-1 text-body">{label}</span>
      <button type="button" aria-label={`Fewer ${label}`} disabled={value <= 0} onClick={() => onChange(Math.max(0, value - 1))} className="grid size-11 place-items-center rounded-full bg-surface-2 text-ink disabled:opacity-40"><Icon name="remove" size={20} /></button>
      <span className="w-6 text-center text-title tabular" aria-live="polite">{value}</span>
      <button type="button" aria-label={`More ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} className="grid size-11 place-items-center rounded-full bg-accent-soft text-accent-deep disabled:opacity-40"><Icon name="add" size={20} /></button>
    </div>
  );
}

/** Squad fill bar: confirmed of capacity. */
export function FillBar({ filled, total }: { filled: number; total: number }) {
  const pct = total ? Math.min(100, (filled / total) * 100) : 0;
  return (
    <div>
      <div className="flex justify-between text-micro text-ink-2"><span><Roll value={filled} /> of {total} confirmed</span><span>{Math.max(0, total - filled)} open</span></div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2"><motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} /></div>
    </div>
  );
}

/** Concentric rings that pulse while a search runs. */
export function Radar({ title, body }: { title: string; body: string }) {
  const reduce = useReducedMotion();
  return (
    <div className="flex flex-col items-center gap-6 py-16 text-center" role="status" aria-live="polite">
      <div className="relative grid size-44 place-items-center">
        {[0, 1, 2].map((i) => (
          <motion.span key={i} className="absolute inset-0 rounded-full border border-accent/40"
            initial={{ scale: 0.3, opacity: 0.8 }} animate={reduce ? { scale: 0.6 + i * 0.2, opacity: 0.5 } : { scale: 1, opacity: 0 }}
            transition={reduce ? undefined : { duration: 2.4, repeat: Infinity, delay: i * 0.8, ease: "easeOut" }} />
        ))}
        <span className="grid size-16 place-items-center rounded-full bg-accent text-on-accent shadow-card"><Icon name="person_search" size={30} /></span>
      </div>
      <div><h2 className="text-display">{title}</h2><Muted className="mt-1">{body}</Muted></div>
    </div>
  );
}

/** Fixed bottom action bar above the tab bar, for the screen's one primary action. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-[calc(84px+env(safe-area-inset-bottom))] z-20 -mx-4 mt-6 bg-gradient-to-t from-bg via-bg/95 to-bg/0 px-4 pb-3 pt-6">
      {children}
    </div>
  );
}
