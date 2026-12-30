/**
 * Share availability (player). A player says when they can play and whether they'll pay their share; captains filling
 * a squad find them. One slot = day + time window + (available / tentative / not free) + (pays / plays free).
 */
import { formatDateTime, timeRange, type S } from "@cm/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";

import { Link } from "react-router";

import { Notice, Section, StickyAction, readLocation } from "@/components/account-bits";
import { DayStrip, istDay, istHour } from "@/components/day-strip";
import { AvailabilitySheet, type SheetStart, useReadyToPlay } from "@/components/ready-to-play";
import { Header } from "@/components/shell";
import { Button, Card, Empty, Icon, Segmented, Skeleton, cx } from "@/components/ui";
import { ApiError, api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type Slot = S<"AvailabilityOut">;
type Status = S<"AvailabilityStatus">;
type Pays = S<"ContributionType">;

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
const HOURS = Array.from({ length: 18 }, (_, i) => `${String(i + 5).padStart(2, "0")}:00`); // 05:00 … 22:00
const hourOf = (t: string) => Number(t.split(":")[0]);
const timeLabel = (t: string) => { const h = hourOf(t); return `${((h + 11) % 12) + 1} ${h < 12 ? "AM" : "PM"}`; };
/** Start times still ahead today: the current hour counts, so at 6:40 PM a 6 PM–9 PM slot is fine (it hasn't ended). */
const todayStarts = () => HOURS.filter((t) => hourOf(t) >= istHour());

// Today is offered while there is still a start time left (until 10 PM).
const DateStrip = ({ value, onChange }: { value: string; onChange: (d: string) => void }) => <DayStrip value={value} onChange={onChange} first={todayStarts().length ? 0 : 1} />;

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { v: string; l: string }[] }) {
  return (
    <label className="block min-w-0 flex-1">
      <span className="text-small font-semibold text-ink-2">{label}</span>
      <span className="mt-1.5 flex h-13 items-center gap-2 rounded-2xl bg-surface px-4 hairline focus-within:shadow-[inset_0_0_0_2px_var(--accent)]">
        <Icon name="schedule" size={20} className="text-muted" />
        <select value={value} onChange={(e) => onChange(e.target.value)} className="h-full w-full min-w-0 bg-transparent text-body outline-none">
          {options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
        </select>
      </span>
    </label>
  );
}

export default function Availability() {
  const mine = useQuery({ queryKey: ["availability"], queryFn: () => api<Slot[]>("/availability/me") });
  const [date, setDate] = useState(() => istDay(todayStarts().length ? 0 : 1));
  const [start, setStart] = useState(() => { const t = todayStarts(); return t.length && !t.includes("07:00") ? t[0] : "07:00"; });
  const [end, setEnd] = useState(() => `${String(Math.min(23, hourOf(start) + 4)).padStart(2, "0")}:00`);
  const [status, setStatus] = useState<Status>("available");
  const [pays, setPays] = useState<Pays>("payee");
  const [repeat, setRepeat] = useState<"once" | "weekly">("once");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // The end list only offers times after the start, up to 8 hours later (the API caps a slot at 16 h anyway).
  const ends = useMemo(() => HOURS.filter((t) => hourOf(t) > hourOf(start) && hourOf(t) <= hourOf(start) + 8).concat(hourOf(start) + 8 >= 23 ? ["23:00"] : []), [start]);
  const pickStart = (t: string) => { setStart(t); if (hourOf(end) <= hourOf(t)) setEnd(`${String(Math.min(23, hourOf(t) + 4)).padStart(2, "0")}:00`); };
  const isToday = date === istDay(0);
  const starts = isToday ? todayStarts() : HOURS; // no start times that have already gone by
  const pickDate = (d: string) => {
    setDate(d); setMsg(null);
    const ok = d === istDay(0) ? todayStarts() : HOURS;
    if (ok.length && !ok.includes(start)) pickStart(ok[0]);
  };

  const free = status !== "unavailable";
  const add = useMutation({
    mutationFn: async () => {
      const body = {
        start_at: new Date(`${date}T${start}:00+05:30`).toISOString(),
        end_at: new Date(`${date}T${end}:00+05:30`).toISOString(),
        status,
        contribution: free ? pays : "payee",
        timezone: TZ,
        repeat_weeks: repeat === "weekly" ? 3 : 0,
      };
      try {
        return await api("/availability", { method: "POST", body });
      } catch (e) {
        // No area on the profile and no city we know: ask the phone once, then try again with that point.
        if (!(e instanceof ApiError && e.code === "LOCATION_REQUIRED")) throw e;
        const location = await readLocation().catch(() => { throw new Error("We need your area to show you to captains nearby. Allow location, or add your city in Profile."); });
        return api("/availability", { method: "POST", body: { ...body, location } });
      }
    },
    onSuccess: () => { setMsg({ ok: true, text: free ? "Shared. Captains nearby can now see you." : "Marked as not free." }); void mine.refetch(); },
    onError: (e) => setMsg({ ok: false, text: `Couldn't share that. ${errorText(e)}` }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/availability/${id}`, { method: "DELETE" }),
    onSuccess: () => void mine.refetch(),
    onError: (e) => setMsg({ ok: false, text: `Couldn't remove it. ${errorText(e)}` }),
  });

  const ready = useReadyToPlay();
  const [sheet, setSheet] = useState<SheetStart | null>(null);
  const pause = useMutation({
    mutationFn: (paused: boolean) => api("/availability/pause", { method: "POST", body: { paused } }),
    onSuccess: (_r, paused) => { setMsg({ ok: true, text: paused ? "Switched off. Captains can't find you until you switch it back on." : "Switched back on." }); void mine.refetch(); },
    onError: (e) => setMsg({ ok: false, text: `Couldn't change that. ${errorText(e)}` }),
  });
  const live = (mine.data ?? []).some((a) => a.status === "available" || a.status === "tentative");
  const off = (mine.data ?? []).some((a) => a.status === "paused");
  const dayOf = (a: Slot) => new Intl.DateTimeFormat("en-CA", { timeZone: a.timezone }).format(new Date(a.start_at));
  const upcoming = [...(mine.data ?? [])].sort((a, b) => a.start_at.localeCompare(b.start_at)); // the API only returns slots that haven't ended

  return (
    <div>
      <Header back kicker="Availability" title="When can you play?" sub="Captains filling a squad near you see this. Your exact location is never shown." />

      <div className="space-y-8">
        <Section kicker="Day">
          <DateStrip value={date} onChange={pickDate} />
        </Section>

        <Section kicker="Time">
          <div className="flex gap-3">
            <Select label="From" value={start} onChange={pickStart} options={starts.map((t) => ({ v: t, l: timeLabel(t) }))} />
            <Select label="To" value={end} onChange={setEnd} options={ends.map((t) => ({ v: t, l: timeLabel(t) }))} />
          </div>
        </Section>

        <Section kicker="Status">
          <Segmented label="status" value={status} onChange={setStatus} options={[{ value: "available", label: "Available" }, { value: "tentative", label: "Maybe" }, { value: "unavailable", label: "Not free" }]} />
          <AnimatePresence mode="wait" initial={false}>
            {free ? (
              <motion.div key="fee" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="space-y-2 pt-2">
                <div className="kicker text-muted">Match fee</div>
                <Segmented label="fee" value={pays} onChange={setPays} options={[{ value: "payee", label: "I'll pay my share" }, { value: "non_payee", label: "Playing free" }]} />
                {pays === "non_payee" ? <p className="text-small text-ink-2">Captains see &ldquo;plays free&rdquo; before they invite you, so the split is settled upfront.</p> : null}
              </motion.div>
            ) : (
              <motion.div key="busy" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="pt-2">
                <Notice>Captains won&apos;t invite you for this window.</Notice>
              </motion.div>
            )}
          </AnimatePresence>
        </Section>

        <Section kicker="Repeat">
          <Segmented label="repeat" value={repeat} onChange={setRepeat} options={[{ value: "once", label: "Just this day" }, { value: "weekly", label: "Weekly · 4 wks" }]} />
        </Section>

        <WhatsAppContact />

        {msg ? <Notice tone={msg.ok ? "ok" : "bad"} role={msg.ok ? "status" : "alert"}>{msg.text}</Notice> : null}
        <StickyAction>
          <Button size="lg" full icon="event_available" loading={add.isPending} onClick={() => add.mutate()}>{free ? "Share availability" : "Mark as not free"}</Button>
        </StickyAction>

        <Section kicker="Shared" title={upcoming.length ? `Your slots · ${upcoming.length}` : "Your slots"}>
          {ready ? (
            <div className="mb-3 flex flex-wrap gap-2">
              <Button variant="secondary" icon="date_range" onClick={() => setSheet({ dates: [] })}>Add several days</Button>
              {live ? <Button variant="secondary" loading={pause.isPending} onClick={() => pause.mutate(true)}>Switch off for now</Button> : null}
              {off ? <Button variant="secondary" loading={pause.isPending} onClick={() => pause.mutate(false)}>Switch back on</Button> : null}
            </div>
          ) : null}
          {mine.isPending ? <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-20" /></div> : mine.isError ? (
            <Notice tone="bad" role="alert">{errorText(mine.error)} <button type="button" className="underline" onClick={() => void mine.refetch()}>Try again</button></Notice>
          ) : !upcoming.length ? (
            <Empty icon="event_available" title="Nothing shared yet" body="Pick a day and time above. Captains only see players who've shared a slot." />
          ) : (
            <motion.ul layout className="space-y-3">
              <AnimatePresence initial={false}>
                {upcoming.map((a) => (
                  <motion.li key={a.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -24 }}>
                    <SlotRow slot={a} removing={remove.isPending && remove.variables === a.id} onRemove={() => remove.mutate(a.id)} onEdit={ready && a.status !== "booked" && a.status !== "unavailable" ? () => setSheet({ dates: [dayOf(a)], bands: a.bands }) : undefined} />
                  </motion.li>
                ))}
              </AnimatePresence>
            </motion.ul>
          )}
        </Section>
      </div>
      {ready ? <AvailabilitySheet open={!!sheet} onClose={() => { setSheet(null); void mine.refetch(); }} start={sheet ?? { dates: [] }} defaults={null} /> : null}
    </div>
  );
}

function SlotRow({ slot, onRemove, removing, onEdit }: { slot: Slot; onRemove: () => void; removing: boolean; onEdit?: () => void }) {
  const booked = slot.status === "booked";
  const busy = slot.status === "unavailable" || slot.status === "paused";
  const tag = booked ? { l: "Match booked", c: "bg-accent-soft text-accent-deep" }
    : slot.status === "paused" ? { l: slot.released ? "Off · match called off" : "Switched off", c: "bg-surface-2 text-ink-2" }
    : busy ? { l: "Not free", c: "bg-surface-2 text-ink-2" } : slot.status === "tentative" ? { l: "Maybe", c: "bg-warn-soft text-warn" } : { l: "Available", c: "bg-ok-soft text-ok" };
  return (
    <Card className={cx("flex items-center gap-3 p-4", busy && "opacity-75")}>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="truncate text-body font-semibold">{formatDateTime(slot.start_at, slot.timezone, { weekday: "short", day: "numeric", month: "short", hour: undefined, minute: undefined })}</div>
        <div className="text-small text-ink-2 tabular">{timeRange(slot.start_at, slot.end_at, slot.timezone)}</div>
        <div className="flex flex-wrap gap-1.5">
          <span className={cx("rounded-full px-2.5 py-0.5 text-micro font-semibold", tag.c)}>{tag.l}</span>
          {busy || booked ? null : <span className={cx("rounded-full px-2.5 py-0.5 text-micro font-semibold", slot.contribution === "non_payee" ? "bg-dot-soft text-dot" : "bg-accent-soft text-accent-deep")}>{slot.contribution === "non_payee" ? "Plays free" : "Pays share"}</span>}
        </div>
      </div>
      {booked && slot.booked_match_id ? <Link to={`/match/${slot.booked_match_id}`} className="shrink-0 text-small font-semibold text-accent underline">View match</Link> : null}
      {onEdit ? <button type="button" aria-label="Edit this day" onClick={onEdit} className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-accent"><Icon name="edit" size={20} /></button> : null}
      {booked ? null : <button type="button" aria-label="Remove this slot" disabled={removing} onClick={onRemove}
        className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-bad disabled:opacity-50">
        {removing ? <span className="size-4 rounded-full border-2 border-current border-r-transparent animate-spin" /> : <Icon name="delete" size={20} />}
      </button>}
    </Card>
  );
}

/** "Can captains contact you on WhatsApp?" Saved straight away; separate from WhatsApp match updates. */
function WhatsAppContact() {
  const { user, reload } = useAuth();
  const prefs = user?.notification_prefs;
  const current = prefs ? (prefs.whatsapp_contact ?? prefs.whatsapp === true) : false;
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const save = useMutation({
    mutationFn: (yes: boolean) => api("/users/me", { method: "PUT", body: { notification_prefs: { ...prefs, whatsapp_contact: yes } } }),
    onSuccess: async (_r, yes) => {
      await reload();
      setNote({ ok: true, text: yes ? "Captains looking for players can now message you on WhatsApp." : "Captains won't see a WhatsApp button for you. They can still send a request in OneShort." });
    },
    onError: (e) => setNote({ ok: false, text: `Couldn't save. ${errorText(e)}` }),
  });
  if (!prefs) return null;
  const value = save.isPending && save.variables !== undefined ? save.variables : current;
  return (
    <Section kicker="WhatsApp" title="Get contacted on WhatsApp?">
      <Segmented label="WhatsApp contact" value={value ? "yes" : "no"} onChange={(v) => { setNote(null); save.mutate(v === "yes"); }}
        options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]} />
      <p className="pt-2 text-small text-ink-2">
        {value ? "Captains who find you get a WhatsApp button. Your number itself is never shown." : "Captains reach you only through OneShort requests."}
      </p>
      {value && !user?.mobile_number ? (
        <p className="pt-1 text-small text-warn">Add your mobile number so WhatsApp can reach you. <Link to="/add-phone" className="font-semibold underline">Add number</Link></p>
      ) : null}
      {note ? <p role={note.ok ? "status" : "alert"} className={cx("pt-1 text-small", note.ok ? "text-ok" : "text-bad")}>{note.text}</p> : null}
    </Section>
  );
}
