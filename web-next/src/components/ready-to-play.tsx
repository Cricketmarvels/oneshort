/**
 * "Ready to play?": the player's side (a small home card that asks when they are free, and the sheet that publishes
 * it) and the captain's side (players who said they are free, best fit first, each with the reason).
 *
 * Nothing is published until the player presses "I'm available". Counts shown here are the server's own counts;
 * when there is nothing to count, nothing is said. Distances are rounded by the server and no number is ever shown.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { readLocation } from "@/components/account-bits";
import { dayLabel } from "@/components/day-strip";
import { type HomeArea, PlaceSearch, areaLabel } from "@/components/place-search";
import { Sheet } from "@/components/player-bits";
import { Avatar, Switch, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { plural, roleLabel } from "@/lib/format";

type Prompt = S<"PromptOut">;
type Slot = S<"AvailabilityOut">;
type Publish = S<"PublishIn">;
type Published = S<"PublishOut">;
type Found = S<"PlayerResultOut">;
type Band = "early_morning" | "morning" | "afternoon" | "evening" | "night" | "anytime";
type Role = S<"PlayingRole">;

export const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
/** Calendar day in the player's own timezone, `offset` days from today (YYYY-MM-DD). */
const dayIn = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() + offset * 86_400_000));
const hourNow = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false }).format(new Date())) % 24;
const BANDS: Array<{ key: Band; label: string; hours: string; from: number; to: number }> = [
  { key: "early_morning", label: "Early morning", hours: "5–8 AM", from: 5, to: 8 },
  { key: "morning", label: "Morning", hours: "8 AM–12 PM", from: 8, to: 12 },
  { key: "afternoon", label: "Afternoon", hours: "12–4 PM", from: 12, to: 16 },
  { key: "evening", label: "Evening", hours: "4–8 PM", from: 16, to: 20 },
  { key: "night", label: "Night", hours: "8 PM–12 AM", from: 20, to: 24 },
  { key: "anytime", label: "Anytime", hours: "5 AM–12 AM", from: 5, to: 24 },
];
const TRAVEL = [5, 10, 15, 20, 30];
const ROLES: Role[] = ["batsman", "bowler", "all_rounder", "wicketkeeper"];
const HOURS = Array.from({ length: 20 }, (_, i) => i + 5); // 5 … 24
const clock = (h: number) => (h === 24 ? "12 AM" : `${((h + 11) % 12) + 1} ${h < 12 ? "AM" : "PM"}`);
const hhmm = (h: number) => `${String(h).padStart(2, "0")}:00`;
const shortDay = (iso: string) => (iso === dayIn(0) ? "Today" : iso === dayIn(1) ? "Tomorrow" : dayLabel(iso, { weekday: "short", day: "numeric", month: "short" }));
const slotDay = (s: Slot) => new Intl.DateTimeFormat("en-CA", { timeZone: s.timezone || TZ }).format(new Date(s.start_at));
const slotTime = (iso: string, tz: string) => new Intl.DateTimeFormat("en-IN", { timeZone: tz || TZ, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso)).replace(":00", "").toUpperCase();
const slotLine = (s: Slot) => `${shortDay(slotDay(s))} · ${slotTime(s.start_at, s.timezone)}–${slotTime(s.end_at, s.timezone)}`;

export function useReadyToPlay() {
  const o = useQuery({ queryKey: ["auth-options"], queryFn: () => api<S<"AuthOptionsOut">>("/auth/options"), staleTime: 300_000 });
  return !!o.data?.ready_to_play;
}

const chip = (on: boolean, extra?: string) => cx("inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border px-4 text-[0.9375rem] font-semibold transition-colors",
  on ? "border-accent bg-accent text-on-accent" : "border-line bg-surface text-ink", extra);

/* ------------------------------------------------------------------ the sheet */

type Where = { kind: "profile" } | { kind: "here"; lat: number; lng: number } | { kind: "place"; area: HomeArea };
export type SheetStart = { dates: string[]; bands?: string[]; now?: boolean };

export function AvailabilitySheet({ open, onClose, start, defaults }: { open: boolean; onClose: () => void; start: SheetStart; defaults: Prompt["defaults"] }) {
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => dayIn(i)), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dates, setDates] = useState<string[]>([]);
  const [same, setSame] = useState(true);
  const [all, setAll] = useState<Band[]>([]);
  const [each, setEach] = useState<Record<string, Band[]>>({});
  const [custom, setCustom] = useState<{ on: boolean; from: number; to: number }>({ on: false, from: 7, to: 10 });
  const [now, setNow] = useState(false);
  const [km, setKm] = useState(10);
  const [kmCustom, setKmCustom] = useState(false);
  const [where, setWhere] = useState<Where>({ kind: "profile" });
  const [whereNote, setWhereNote] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [more, setMore] = useState(false);
  const [roles, setRoles] = useState<Role[]>([]);
  const [balls, setBalls] = useState<Array<"leather" | "tennis">>([]);
  const [formats, setFormats] = useState<Array<"T10" | "T20" | "ODI">>([]);
  const [pays, setPays] = useState(true);
  const [maxFee, setMaxFee] = useState("");
  const [grounds, setGrounds] = useState("");
  const [newTeam, setNewTeam] = useState(true);
  const [standby, setStandby] = useState(false);
  const [done, setDone] = useState<Published | null>(null);

  // Each time the sheet opens it starts from what was tapped on the card and what the player chose last time.
  useEffect(() => {
    if (!open) return;
    const known = (defaults?.bands ?? []).filter((b): b is Band => BANDS.some((x) => x.key === b));
    const first = (start.bands?.filter((b): b is Band => BANDS.some((x) => x.key === b)) ?? []);
    setDates([...start.dates].sort()); setSame(true); setAll(first.length ? first : known); setEach({});
    setCustom({ on: false, from: 7, to: 10 }); setNow(!!start.now); setDone(null); setMore(false); setWhere({ kind: "profile" }); setWhereNote(null); setPlacing(false);
    const d = defaults?.max_travel_km ?? 10;
    setKm(d); setKmCustom(!TRAVEL.includes(d));
    const p = defaults?.prefs;
    setRoles((p?.roles ?? []) as Role[]); setBalls((p?.ball_types ?? []) as Array<"leather" | "tennis">); setFormats((p?.formats ?? []).filter((f) => f !== "OTHER") as Array<"T10" | "T20" | "ODI">);
    setPays((defaults?.contribution ?? "payee") === "payee"); setMaxFee(p?.max_fee_paise != null ? String(Math.round(p.max_fee_paise / 100)) : "");
    setGrounds((p?.grounds ?? []).join(", ")); setNewTeam(p?.open_to_new_team ?? true); setStandby(p?.standby ?? false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const today = dayIn(0);
  const over = (d: string, b: Band) => d === today && BANDS.find((x) => x.key === b)!.to <= hourNow(); // that time has gone
  const toggle = (list: Band[], b: Band): Band[] => (b === "anytime" ? (list.includes(b) ? [] : ["anytime"]) : list.includes(b) ? list.filter((x) => x !== b) : [...list.filter((x) => x !== "anytime"), b]);
  const bandsFor = (d: string) => (same ? all : each[d] ?? []).filter((b) => !over(d, b));
  const toggleDate = (d: string) => setDates((v) => (v.includes(d) ? v.filter((x) => x !== d) : [...v, d].sort()));
  const customOk = !custom.on || custom.to > custom.from;
  const ready = (now || dates.length > 0) && dates.every((d) => bandsFor(d).length > 0 || (same && custom.on)) && customOk && km >= 1 && km <= 50;

  const save = useMutation({
    mutationFn: () => {
      const body: Publish = {
        confirm: true,
        timezone: TZ,
        now,
        days: dates.map((d) => ({ date: d, bands: bandsFor(d), custom: same && custom.on ? [{ start: hhmm(custom.from), end: custom.to === 24 ? "24:00" : hhmm(custom.to) }] : [] })),
        contribution: pays ? "payee" : "non_payee",
        max_travel_km: km,
        ...(where.kind === "here" ? { location: { lat: where.lat, lng: where.lng }, location_label: "Current location" } : {}),
        ...(where.kind === "place" ? { location: { lat: where.area.lat, lng: where.area.lng }, location_label: areaLabel(where.area) } : {}),
        prefs: {
          roles, ball_types: balls, formats,
          max_fee_paise: pays && maxFee.trim() ? Math.min(1_000_000, Math.max(0, Math.round(Number(maxFee) * 100))) : null,
          grounds: grounds.split(",").map((g) => g.trim()).filter(Boolean).slice(0, 5),
          open_to_new_team: newTeam, standby,
        },
      };
      return api<Published>("/availability/days", { method: "POST", body });
    },
    onSuccess: (r) => { setDone(r); for (const k of ["availability", "dashboard", "discovery"]) void qc.invalidateQueries({ queryKey: [k] }); },
  });

  const locateMe = async () => {
    setWhereNote("Finding you…");
    try { const p = await readLocation(); setWhere({ kind: "here", ...p }); setWhereNote("Using where you are now. Captains only ever see a rounded distance."); }
    catch (e) { setWhere({ kind: "profile" }); setWhereNote((e as Error).message); }
  };

  const label = "mb-2 mt-5 text-[0.8125rem] font-semibold uppercase tracking-[0.08em] text-ink-2";
  const bandChips = (list: Band[], onPick: (b: Band) => void, d?: string) => (
    <div className="flex flex-wrap gap-2">
      {BANDS.map((b) => {
        const gone = d ? over(d, b.key) : dates.length > 0 && dates.every((x) => over(x, b.key));
        return (
          <button key={b.key} type="button" aria-pressed={list.includes(b.key)} disabled={gone} onClick={() => onPick(b.key)}
            className={chip(list.includes(b.key) && !gone, cx("flex-col !items-start !rounded-2xl py-1.5 leading-tight", gone && "opacity-40"))}>
            <span>{b.label}</span><span className={cx("text-[0.75rem] font-medium", list.includes(b.key) && !gone ? "opacity-90" : "text-ink-2")}>{b.hours}</span>
          </button>
        );
      })}
    </div>
  );

  if (done) {
    const n = done.matching_matches;
    return (
      <Sheet open={open} onClose={onClose} title="You're available to play">
        <ul className="space-y-1.5">{done.slots.map((s) => <li key={s.id} className="text-body font-semibold">{slotLine(s)}</li>)}</ul>
        <p className="mt-2 text-small text-ink-2">Captains within {km} km can now find you for these times. Your exact location and number are never shown.</p>
        {(done.skipped ?? []).map((t) => <p key={t} role="status" className="mt-2 rounded-xl bg-warn-soft px-3 py-2 text-small text-warn">{t}</p>)}
        {n ? <p className="mt-3 text-body font-semibold">{plural(n, "open game")} near you {n === 1 ? "fits" : "fit"} these times.</p> : null}
        <div className="mt-5 flex flex-col gap-2.5">
          {n ? <Link to="/quick-match" onClick={onClose} className="flex min-h-13 items-center justify-center rounded-2xl bg-accent px-5 text-body font-semibold text-on-accent">Explore matches</Link> : null}
          <button type="button" onClick={onClose} className={cx("min-h-13 rounded-2xl px-5 text-body font-semibold", n ? "bg-surface-2 text-ink" : "bg-accent text-on-accent")}>Done</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onClose={onClose} title="When can you play?">
      <p className="-mt-2 text-small text-ink-2">Pick your days and times. Nothing is shared until you press the button below.</p>

      <p className={label}>Days</p>
      <div role="group" aria-label="Days" className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
        {days.map((d) => {
          const on = dates.includes(d);
          return (
            <button key={d} type="button" aria-pressed={on} aria-label={dayLabel(d, { weekday: "long", day: "numeric", month: "long" })} onClick={() => toggleDate(d)}
              className={cx("flex w-[62px] shrink-0 flex-col items-center rounded-2xl border py-2 transition-colors", on ? "border-accent bg-accent text-on-accent" : "border-line bg-surface text-ink")}>
              <span className={cx("text-[0.6875rem] font-semibold uppercase tracking-wider", on ? "opacity-90" : "text-ink-2")}>{d === today ? "Today" : dayLabel(d, { weekday: "short" })}</span>
              <span className="text-[1.25rem] font-bold leading-tight tabular-nums">{dayLabel(d, { day: "numeric" })}</span>
              <span className={cx("text-[0.6875rem]", on ? "opacity-90" : "text-ink-2")}>{dayLabel(d, { month: "short" })}</span>
            </button>
          );
        })}
      </div>
      <button type="button" aria-pressed={now} onClick={() => setNow((v) => !v)} className={chip(now, "mt-2.5")}>Free right now · next 3 hours</button>

      <p className={label}>Times</p>
      {same || dates.length < 2 ? (
        <>
          {bandChips(all, (b) => setAll((v) => toggle(v, b)))}
          <button type="button" aria-pressed={custom.on} onClick={() => setCustom((c) => ({ ...c, on: !c.on }))} className={chip(custom.on, "mt-2")}>Custom time</button>
          {custom.on ? (
            <div className="mt-2 flex items-center gap-2">
              <select aria-label="From" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: Number(e.target.value) }))} className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-body">
                {HOURS.slice(0, -1).map((h) => <option key={h} value={h}>{clock(h)}</option>)}
              </select>
              <span className="text-ink-2">to</span>
              <select aria-label="To" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: Number(e.target.value) }))} className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-body">
                {HOURS.slice(1).map((h) => <option key={h} value={h}>{clock(h)}</option>)}
              </select>
            </div>
          ) : null}
          {!customOk ? <p role="alert" className="mt-1 text-small text-bad">The end time must be after the start time.</p> : null}
        </>
      ) : (
        <div className="space-y-3">
          {dates.map((d) => (
            <div key={d}><p className="mb-1.5 text-body font-semibold">{shortDay(d)}</p>{bandChips(each[d] ?? [], (b) => setEach((v) => ({ ...v, [d]: toggle(v[d] ?? [], b) })), d)}</div>
          ))}
        </div>
      )}
      {dates.length > 1 ? (
        <button type="button" onClick={() => { if (same) setEach(Object.fromEntries(dates.map((d) => [d, all]))); setSame((v) => !v); }} className="mt-3 min-h-11 text-[0.9375rem] font-semibold text-accent underline underline-offset-4">
          {same ? "Different times for each day" : "Same times for every day"}
        </button>
      ) : null}

      <p className={label}>How far will you travel?</p>
      <div className="flex flex-wrap gap-2">
        {TRAVEL.map((k) => <button key={k} type="button" aria-pressed={!kmCustom && km === k} onClick={() => { setKm(k); setKmCustom(false); }} className={chip(!kmCustom && km === k)}>{k} km</button>)}
        <button type="button" aria-pressed={kmCustom} onClick={() => setKmCustom(true)} className={chip(kmCustom)}>Other</button>
      </div>
      {kmCustom ? (
        <label className="mt-2 flex items-center gap-2 text-body">
          <input type="number" inputMode="numeric" min={1} max={50} aria-label="Distance in km" value={km} onChange={(e) => setKm(Math.min(50, Math.max(0, Math.round(Number(e.target.value) || 0))))} className="h-12 w-24 rounded-xl border border-line bg-surface px-3" />
          km (up to 50)
        </label>
      ) : null}

      <p className={label}>From where?</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={where.kind === "profile"} onClick={() => { setWhere({ kind: "profile" }); setWhereNote(null); setPlacing(false); }} className={chip(where.kind === "profile")}>{user?.city ? `My area · ${user.city}` : "My area"}</button>
        <button type="button" aria-pressed={where.kind === "here"} onClick={() => { setPlacing(false); void locateMe(); }} className={chip(where.kind === "here")}>Where I am now</button>
        <button type="button" aria-pressed={where.kind === "place" || placing} onClick={() => { setPlacing(true); setWhereNote(null); }} className={chip(where.kind === "place" || placing)}>{where.kind === "place" ? areaLabel(where.area) : "Another area"}</button>
      </div>
      {placing ? <div className="mt-2"><PlaceSearch label="Area or locality" value={where.kind === "place" ? where.area : null} onPick={(a) => { if (a) { setWhere({ kind: "place", area: a }); setPlacing(false); } else setWhere({ kind: "profile" }); }} /></div> : null}
      {whereNote ? <p role="status" className="mt-2 text-small text-ink-2">{whereNote}</p> : null}

      <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="mt-5 flex min-h-12 w-full items-center justify-between border-t border-line pt-3 text-body font-semibold">
        More preferences <span aria-hidden className="text-ink-2">{more ? "−" : "+"}</span>
      </button>
      {more ? (
        <div>
          <p className={cx(label, "!mt-2")}>I can play as</p>
          <div className="flex flex-wrap gap-2">{ROLES.map((r) => <button key={r} type="button" aria-pressed={roles.includes(r)} onClick={() => setRoles((v) => (v.includes(r) ? v.filter((x) => x !== r) : [...v, r]))} className={chip(roles.includes(r))}>{roleLabel(r)}</button>)}</div>
          <p className={label}>Ball</p>
          <div className="flex flex-wrap gap-2">{(["leather", "tennis"] as const).map((b) => <button key={b} type="button" aria-pressed={balls.includes(b)} onClick={() => setBalls((v) => (v.includes(b) ? v.filter((x) => x !== b) : [...v, b]))} className={chip(balls.includes(b))}>{b === "leather" ? "Leather ball" : "Tennis ball"}</button>)}</div>
          <p className={label}>Format</p>
          <div className="flex flex-wrap gap-2">{(["T10", "T20", "ODI"] as const).map((f) => <button key={f} type="button" aria-pressed={formats.includes(f)} onClick={() => setFormats((v) => (v.includes(f) ? v.filter((x) => x !== f) : [...v, f]))} className={chip(formats.includes(f))}>{f === "ODI" ? "One-day" : f}</button>)}</div>
          <p className={label}>Match fee</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={pays} onClick={() => setPays(true)} className={chip(pays)}>I&apos;ll pay my share</button>
            <button type="button" aria-pressed={!pays} onClick={() => setPays(false)} className={chip(!pays)}>Free games only</button>
          </div>
          {pays ? (
            <label className="mt-2 flex items-center gap-2 text-body">Up to ₹
              <input type="number" inputMode="numeric" min={0} aria-label="Most I will pay, in rupees" placeholder="No limit" value={maxFee} onChange={(e) => setMaxFee(e.target.value.replace(/[^\d]/g, "").slice(0, 5))} className="h-12 w-28 rounded-xl border border-line bg-surface px-3" />
            </label>
          ) : null}
          <p className={label}>Grounds I prefer</p>
          <input type="text" aria-label="Grounds I prefer" placeholder="Ground names, separated by commas" maxLength={300} value={grounds} onChange={(e) => setGrounds(e.target.value)} className="h-12 w-full rounded-xl border border-line bg-surface px-3 text-body" />
          <div className="mt-4 space-y-3">
            <div className="flex min-h-11 items-center justify-between gap-3"><span aria-hidden className="text-body">Open to playing for a new team</span><Switch checked={newTeam} onChange={setNewTeam} label="Open to playing for a new team" /></div>
            <div className="flex min-h-11 items-center justify-between gap-3"><span aria-hidden className="text-body">Call me as a stand-by if someone drops out</span><Switch checked={standby} onChange={setStandby} label="Call me as a stand-by if someone drops out" /></div>
          </div>
        </div>
      ) : null}

      {save.isError ? <p role="alert" className="mt-4 rounded-xl bg-bad-soft px-3 py-2 text-small text-bad">Couldn&apos;t share that. {errorText(save.error)}</p> : null}
      <div className="sticky bottom-0 -mx-5 mt-5 bg-surface/95 px-5 pb-1 pt-3 backdrop-blur">
        <button type="button" disabled={!ready || save.isPending} onClick={() => save.mutate()} className="min-h-14 w-full rounded-2xl bg-accent px-5 text-[1.0625rem] font-semibold text-on-accent disabled:opacity-50">
          {save.isPending ? "Sharing…" : "I'm available"}
        </button>
        <p className="mt-2 text-center text-[0.8125rem] text-ink-2">{ready ? "Captains nearby see your name, role and a rounded distance. Never your number." : "Pick at least one day and a time."}</p>
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ player home strip */

const WEEKDAY = (iso: string) => new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
/** Today, tomorrow and the coming Saturday and Sunday, without repeating a day. */
function dayChips(): Array<{ date: string; label: string; name: string }> {
  const out = [{ date: dayIn(0), label: "Today", name: "Today" }, { date: dayIn(1), label: "Tomorrow", name: "Tomorrow" }];
  for (let i = 2; i < 9 && out.length < 4; i++) {
    const d = dayIn(i); const w = WEEKDAY(d);
    if (w === "Saturday" || w === "Sunday") out.push({ date: d, label: `${w.slice(0, 3)} ${Number(d.slice(8))}`, name: w });
  }
  return out;
}

/** What the home screen needs to know about the strip, so nothing below it repeats the availability action. */
export function useAvailabilityPrompt() {
  const on = useReadyToPlay();
  const q = useQuery({ queryKey: ["availability", "prompt"], enabled: on, queryFn: () => api<Prompt>("/availability/prompt", { query: { tz: TZ } }) });
  const p = q.data;
  const active = p?.active ?? [];
  const released = p?.question?.kind === "released";
  // shown: the player is sharing time, was handed time back, or has not asked us to stop asking
  const shown = on && !!p?.enabled && (active.length > 0 || released || (p?.paused ?? []).length > 0 || !p?.snoozed_until);
  return { on, q, shown, pending: on && q.isPending, active };
}

/**
 * "When are you playing next?" One compact strip on the Player home: day chips that open the sheet (nothing is
 * shared until the player presses "I'm available" there), or a one-look summary once time is shared. Reminders and
 * "not this week" sit behind the More button.
 */
export function AvailabilityStrip() {
  const { on, q } = useAvailabilityPrompt();
  const qc = useQueryClient();
  const [sheet, setSheet] = useState<SheetStart | null>(null);
  const [more, setMore] = useState(false);
  const refresh = () => { for (const k of ["availability", "dashboard", "discovery"]) void qc.invalidateQueries({ queryKey: [k] }); };
  const dismiss = useMutation({
    mutationFn: (action: "not_this_week" | "later") => api("/availability/dismiss", { method: "POST", body: { action, prompt_key: q.data?.question?.key ?? null, timezone: TZ } }),
    onSuccess: refresh,
  });
  const pause = useMutation({ mutationFn: (body: { paused: boolean; ids?: string[] }) => api("/availability/pause", { method: "POST", body }), onSuccess: refresh });
  const drop = useMutation({ mutationFn: async (ids: string[]) => { for (const id of ids) await api(`/availability/${id}`, { method: "DELETE" }); }, onSuccess: refresh });
  const chips = useMemo(() => dayChips(), []);
  const raw = q.data;
  if (!on || !raw?.enabled) return null;
  const p = { ...raw, active: raw.active ?? [], paused: raw.paused ?? [] };
  const ask = p.question;
  const busy = dismiss.isPending || pause.isPending || drop.isPending;
  const failed = dismiss.isError || pause.isError || drop.isError;
  const sheetEl = <AvailabilitySheet open={!!sheet} onClose={() => setSheet(null)} start={sheet ?? { dates: [] }} defaults={p.defaults} />;
  // Every state returns through frame(): the sheet keeps one place in the tree, so its "You're available" page is
  // still there when the strip behind it changes from the question to the summary.
  const frame = (strip: ReactNode) => <>{strip}{sheetEl}</>;
  const wrap = "d-card relative mt-4 px-4 py-3.5";
  const error = failed ? <p role="alert" className="mt-2 text-[0.875rem] text-bad">That didn&apos;t go through. Try again.</p> : null;
  const quiet = "d-link d-press !min-h-11 !text-[0.875rem]";

  // A match was called off: the time came back switched off. Ask; never assume.
  if (ask?.kind === "released") {
    const day = ask.options[0]?.dates[0];
    const back = p.paused.filter((s) => s.released);
    // only ever the handed-back slots: an empty list would mean "everything", including time the player switched off
    const ids = (back.some((s) => slotDay(s) === day) ? back.filter((s) => slotDay(s) === day) : back).map((s) => s.id);
    if (!ids.length) return frame(null);
    return frame(
      <section aria-label="Availability" className={wrap}>
        <h2 className="text-[1.0625rem] font-bold leading-tight tracking-[-0.02em]">{ask.title}</h2>
        <p className="d-sub mt-1">{ask.body}</p>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <button type="button" disabled={busy} onClick={() => pause.mutate({ paused: false, ids })} className="d-btn d-press">Yes, I&apos;m free</button>
          <button type="button" disabled={busy} onClick={() => drop.mutate(ids)} className="d-btn-2 d-press">No</button>
        </div>
        {error}
      </section>
    );
  }

  if (p.active.length) {
    const n = p.matching_matches;
    const first = p.active[0]!;
    return frame(
      <section aria-label="Availability" className={wrap}>
        <p className="flex items-center gap-2 text-[0.8125rem] font-semibold text-[var(--d-green)]"><span aria-hidden className="size-2 rounded-full bg-[#1f9d61]" />You&apos;re available to play</p>
        <ul className="mt-1">
          {p.active.slice(0, 2).map((s) => <li key={s.id} className="truncate text-[1.0625rem] font-bold tracking-[-0.02em]">{slotLine(s)}</li>)}
        </ul>
        <p className="d-sub mt-0.5 truncate">{[p.active.length > 2 ? `+${p.active.length - 2} more` : null, `Within ${first.max_travel_km} km`, first.location_label].filter(Boolean).join(" · ")}</p>
        {n ? <p className="mt-2 text-[0.9375rem]"><span className="font-semibold">{plural(n, "open game")}</span> near you {n === 1 ? "fits" : "fit"} your times. <Link to="/quick-match" className="font-semibold text-[var(--d-action)] underline underline-offset-4">Explore matches</Link></p> : null}
        <div className="-mb-2 mt-1 flex flex-wrap gap-x-5">
          <button type="button" onClick={() => setSheet({ dates: [slotDay(first)], bands: first.bands })} className={quiet}>Edit</button>
          <button type="button" onClick={() => setSheet({ dates: [] })} className={quiet}>Add another date</button>
          <button type="button" disabled={busy} onClick={() => pause.mutate({ paused: true })} className={cx(quiet, "!text-[var(--d-ink-2)]")}>Turn off</button>
        </div>
        {error}
      </section>
    );
  }

  if (p.paused.length) {
    return frame(
      <section aria-label="Availability" className={cx(wrap, "flex items-center gap-3 !py-1.5")}>
        <p className="min-w-0 flex-1 truncate text-[0.9375rem] font-semibold">Your availability is off</p>
        <button type="button" disabled={busy} onClick={() => pause.mutate({ paused: false })} className="d-link d-press">Turn on</button>
        {error}
      </section>
    );
  }

  if (p.snoozed_until) return frame(null); // "not this week" or "remind me tomorrow": respected until then
  const h = hourNow();
  return frame(
    <section aria-label="Availability" className={wrap}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-[1.0625rem] font-bold leading-tight tracking-[-0.02em]">When are you playing next?</h2>
          {/* a real count from the server when teams nearby are short; otherwise one plain line */}
          <p className="d-sub mt-0.5">{ask?.kind === "demand" ? ask.title : "Pick a day. Captains nearby see who is free."}</p>
        </div>
        <button type="button" aria-label="More options" aria-expanded={more} onClick={() => setMore((v) => !v)} className="d-press -mr-2 -mt-2 grid size-11 shrink-0 place-items-center rounded-full text-[var(--d-ink-2)]">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
        </button>
      </div>
      <div role="group" aria-label="Days" className="ph-rail ph-chips !pb-1 !pt-3">
        {chips.map((c) => <button key={c.date} type="button" aria-label={c.name} onClick={() => setSheet({ dates: [c.date] })} className="ph-chip d-press">{c.label}</button>)}
        <button type="button" aria-label="Pick dates" onClick={() => setSheet({ dates: [] })} className="ph-chip d-press">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden><rect x="4" y="5.5" width="16" height="14.5" rx="2.5" /><path d="M4 10h16M8.5 3.500v4M15.5 3.500v4" /></svg>Calendar
        </button>
        {h >= 5 && h < 21 ? <button type="button" onClick={() => setSheet({ dates: [], now: true })} className="ph-chip d-press">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" aria-hidden><path d="M13 3 5.500 13.500H11L10 21l8-11h-5.500Z" /></svg>Free now
        </button> : null}
      </div>
      {more ? (
        <div className="-mb-2 mt-1 flex flex-wrap gap-x-5 border-t border-[var(--d-line)] pt-1">
          <button type="button" disabled={busy} onClick={() => dismiss.mutate("later")} className={cx(quiet, "!text-[var(--d-ink-2)]")}>Remind me tomorrow</button>
          <button type="button" disabled={busy} onClick={() => dismiss.mutate("not_this_week")} className={cx(quiet, "!text-[var(--d-ink-2)]")}>Not this week</button>
          <Link to="/availability" className={quiet}>Availability settings</Link>
        </div>
      ) : null}
      {error}
    </section>
  );
}

/* ------------------------------------------------------------------ captain: available players */

type Search = { data: Found[]; meta: { total: number; radius_km: number } };
const when = (p: Found) => {
  if (!p.available_from || !p.available_to) return null;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(p.available_from));
  return `${shortDay(day)} · ${slotTime(p.available_from, TZ)}–${slotTime(p.available_to, TZ)}`;
};

/**
 * Players who said they are free. With a match: free for that match, searched from its ground. Without: free at some
 * point in the coming week near the captain. `compact` shows the top three with no filters (home and match pages).
 */
export function AvailablePlayers({ match, compact = false, canInvite = true, seeAll }: { match?: { id: string; title: string } | null; compact?: boolean; canInvite?: boolean; seeAll?: string }) {
  const on = useReadyToPlay();
  const qc = useQueryClient();
  const [km, setKm] = useState<5 | 10 | 15 | 20>(10);
  const [role, setRole] = useState<Role | "">("");
  const [ball, setBall] = useState<"" | "leather" | "tennis">("");
  const [sent, setSent] = useState<Record<string, "sent" | string>>({});
  const q = useQuery({
    queryKey: ["discovery", "available", match?.id ?? "area", km, role, ball],
    enabled: on,
    queryFn: () => api<Search>("/players/available", { query: { match_id: match?.id, radius_km: km, role: role || undefined, ball_type: ball || undefined, page_size: compact ? 3 : 20 } }),
    retry: false,
  });
  const invite = useMutation({
    mutationFn: (p: Found) => api<S<"InvitationResultItem">[]>(`/matches/${match!.id}/invitations`, { method: "POST", body: { invites: [{ player_id: p.player.id, proposed_role: p.matched_role ?? p.primary_role }] } }),
    onSuccess: (r, p) => {
      const res = r[0];
      setSent((v) => ({ ...v, [p.player.id]: res?.ok ? "sent" : res?.message ?? "Couldn't invite this player." }));
      void qc.invalidateQueries({ queryKey: ["match-invitations", match?.id] });
    },
    onError: (e, p) => setSent((v) => ({ ...v, [p.player.id]: errorText(e) })),
  });
  if (!on) return null;
  const rows = q.data?.data ?? [];
  if (compact && (q.isPending || q.isError || rows.length === 0)) return null; // home stays quiet when there is nobody to show
  const total = q.data?.meta.total ?? 0;
  const sel = "h-11 min-w-0 flex-1 rounded-xl border border-[var(--d-line)] bg-white px-3 text-[0.9375rem]";
  return (
    <section aria-label="Available players near you">
      <div className={cx("mb-2 flex items-baseline justify-between gap-3", compact ? "mt-6" : "mt-1")}>
        <h2 className="d-h2 !text-[1.25rem]">Available players near you</h2>
        {seeAll && total > rows.length ? <Link to={seeAll} className="d-link d-press !min-h-9 !text-[0.9375rem]">See all {total}</Link> : null}
      </div>
      <p className="d-sub -mt-1 mb-2">{match ? `Said they are free for ${match.title}.` : "Said they are free in the next 7 days."} Best fit first.</p>
      {compact ? null : (
        <div className="mb-3 flex gap-2">
          <select aria-label="Distance" value={km} onChange={(e) => setKm(Number(e.target.value) as 5 | 10 | 15 | 20)} className={sel}>{[5, 10, 15, 20].map((k) => <option key={k} value={k}>{k} km</option>)}</select>
          <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as Role | "")} className={sel}><option value="">Any role</option>{ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}</select>
          <select aria-label="Ball" value={ball} onChange={(e) => setBall(e.target.value as "" | "leather" | "tennis")} className={sel}><option value="">Any ball</option><option value="leather">Leather</option><option value="tennis">Tennis</option></select>
        </div>
      )}
      {q.isPending ? <div aria-hidden className="skeleton h-24 !rounded-2xl" />
        : q.isError ? <p role="alert" className="d-card px-4 py-3 text-[0.9375rem]">Couldn&apos;t load available players. {errorText(q.error)} <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Try again</button></p>
        : rows.length === 0 ? <p className="d-card px-4 py-4 text-[0.9688rem] text-[var(--d-ink-2)]">Nobody within {km} km has said they are free {match ? "for this match" : "this week"} yet. Try a wider distance.</p>
        : (
          <ul className="d-card divide-y divide-[var(--d-line)] overflow-hidden">
            {rows.map((p) => {
              const state = sent[p.player.id];
              const tags = [p.available_now ? "Free now" : null, p.standby ? "Stand-by" : null, p.contribution === "non_payee" ? "Plays free" : null, p.availability_status === "tentative" ? "Maybe" : null].filter(Boolean);
              return (
                <li key={p.player.id} className="flex items-start gap-3 px-4 py-3">
                  <Link to={`/player/${p.player.id}`} aria-label={`View ${p.player.full_name}`} className="shrink-0"><Avatar src={mediaUrl(p.player.profile_image)} name={p.player.full_name} size={44} /></Link>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[1.0313rem] font-semibold">{p.player.full_name}</p>
                    <p className="d-sub truncate">{[roleLabel(p.primary_role), when(p)].filter(Boolean).join(" · ")}</p>
                    {p.reason ? <p className="mt-0.5 text-[0.875rem] leading-snug text-[var(--d-ink-2)]">{p.reason}</p> : null}
                    {tags.length ? <p className="mt-1 flex flex-wrap gap-1.5">{tags.map((t) => <span key={t} className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[0.75rem] font-semibold text-[var(--d-action)]">{t}</span>)}</p> : null}
                    {state && state !== "sent" ? <p role="alert" className="mt-1 text-[0.875rem] text-bad">{state}</p> : null}
                  </div>
                  {match && canInvite ? (
                    state === "sent" ? <span role="status" className="mt-1.5 shrink-0 text-[0.9375rem] font-semibold text-[var(--d-green)]">Invited</span>
                      : <button type="button" disabled={invite.isPending && invite.variables?.player.id === p.player.id} onClick={() => invite.mutate(p)} aria-label={`Invite ${p.player.full_name}`} className="d-btn-2 d-press !min-h-10 shrink-0 px-4 !text-[0.9375rem]">Invite</button>
                  ) : <Link to={`/player/${p.player.id}`} className="d-link d-press !min-h-10 shrink-0 !text-[0.9375rem]">View</Link>}
                </li>
              );
            })}
          </ul>
        )}
    </section>
  );
}
