/**
 * Pieces shared by the smaller screens (racket sports, grounds, quick match, search, games, onboarding, create):
 * where the player is searching from, a location picker sheet, list rows, notices, loading and error states.
 * Coordinates stay on the device and only go out as query parameters; the server never returns anyone's coordinates.
 */
import { DEFAULT_CITY, DEFAULT_LOCATION } from "@cm/shared";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import { create } from "zustand";

import { areaLabel, PlaceSearch } from "@/components/place-search";
import { Sheet } from "@/components/player-bits";
import { Button, Empty, Icon, Skeleton, cx } from "@/components/ui";
import { errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";

// ---------------------------------------------------------------- location
export const PLACES: { label: string; city: string; lat: number; lng: number }[] = [
  { label: "Noida (centre)", city: "Noida", ...DEFAULT_LOCATION },
  { label: "Sector 18, Noida", city: "Noida", lat: 28.5708, lng: 77.3261 },
  { label: "Sector 62, Noida", city: "Noida", lat: 28.627, lng: 77.3649 },
  { label: "Sector 137, Noida", city: "Noida", lat: 28.51, lng: 77.408 },
  { label: "Noida Extension", city: "Noida", lat: 28.606, lng: 77.425 },
  { label: "Greater Noida", city: "Greater Noida", lat: 28.4744, lng: 77.504 },
  { label: "Indirapuram, Ghaziabad", city: "Ghaziabad", lat: 28.646, lng: 77.3695 },
  { label: "Mayur Vihar, Delhi", city: "Delhi", lat: 28.608, lng: 77.293 },
];
/** Cities offered at the top of the picker (city centres); any other place can be searched. */
export const CITIES: { label: string; city: string; lat: number; lng: number }[] = [
  { label: "Noida", city: "Noida", ...DEFAULT_LOCATION },
  { label: "Delhi", city: "Delhi", lat: 28.6315, lng: 77.2167 },
  { label: "Gurugram", city: "Gurugram", lat: 28.4595, lng: 77.0266 },
  { label: "Ghaziabad", city: "Ghaziabad", lat: 28.6692, lng: 77.4538 },
  { label: "Greater Noida", city: "Greater Noida", lat: 28.4744, lng: 77.504 },
  { label: "Faridabad", city: "Faridabad", lat: 28.4089, lng: 77.3178 },
];
export const RADII = ["5", "10", "20", "50"] as const;
export type Radius = (typeof RADII)[number];
type Place = { label: string; city: string; lat: number; lng: number };

function nearestPlace(lat: number, lng: number): string | null {
  let best: { label: string; km: number } | null = null;
  for (const p of PLACES.slice(1)) {
    const dx = (p.lng - lng) * 111.32 * Math.cos((lat * Math.PI) / 180), dy = (p.lat - lat) * 110.57;
    const km = Math.sqrt(dx * dx + dy * dy);
    if (!best || km < best.km) best = { label: p.label, km };
  }
  return best && best.km <= 6 ? `Near ${best.label}` : null;
}

type LocState = {
  lat: number; lng: number; label: string; city: string; source: "default" | "device" | "manual"; radius: Radius;
  setRadius: (r: Radius) => void;
  pick: (p: Place) => void;
  /** Back to where the player plays (their profile area, worked out on the server). */
  reset: () => void;
  /** true once the device position is in use, otherwise a reason to show. */
  useDevice: () => Promise<true | string>;
};
const KEY = "oneshort.place";
type Saved = Pick<LocState, "lat" | "lng" | "label" | "city" | "source" | "radius">;
const saved = (): Partial<Saved> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>; } catch { return {}; } };
const persist = (s: LocState) => { try { localStorage.setItem(KEY, JSON.stringify({ lat: s.lat, lng: s.lng, label: s.label, city: s.city, source: s.source, radius: s.radius })); } catch { /* private mode */ } };

export const useLocation = create<LocState>((set, get) => ({
  ...DEFAULT_LOCATION, label: `${DEFAULT_CITY} (centre)`, city: DEFAULT_CITY, source: "default", radius: "10",
  ...saved(),
  setRadius: (radius) => { set({ radius }); persist(get()); },
  pick: (p) => { set({ lat: p.lat, lng: p.lng, label: p.label, city: p.city, source: "manual" }); persist(get()); },
  reset: () => { set({ ...DEFAULT_LOCATION, label: `${DEFAULT_CITY} (centre)`, city: DEFAULT_CITY, source: "default" }); persist(get()); },
  useDevice: () => new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve("This browser can't share a location. Pick an area instead.");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const lat = +p.coords.latitude.toFixed(5), lng = +p.coords.longitude.toFixed(5);
        set({ lat, lng, label: nearestPlace(lat, lng) ?? "Current location", source: "device" });
        persist(get());
        resolve(true);
      },
      (e) => resolve(e.code === e.PERMISSION_DENIED ? "Location is blocked for this site. Allow it in the browser, or pick an area." : "Couldn't read your location. Pick an area instead."),
      { maximumAge: 300_000, timeout: 10_000 },
    );
  }),
}));

/** Where searches run from: the picked place, or (never picked / "Where I play") the player's own area on the server. */
export function useSearchFrom() {
  const loc = useLocation();
  const myCity = useAuth((st) => st.user?.city ?? null);
  const mine = loc.source === "default";
  return { mine, location: mine ? undefined : { lat: loc.lat, lng: loc.lng }, label: mine ? (myCity ?? "Your area") : loc.label };
}

/** "Sector 62, Noida · 10 km" line that opens the picker. */
export function PlaceLine({ text, onClick }: { text: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex min-h-11 items-center gap-1.5 text-small font-semibold text-accent-deep">
      <Icon name="pin_drop" size={18} /><span className="truncate">{text}</span><Icon name="expand_more" size={18} />
    </button>
  );
}

export function LocationSheet({ open, onClose, radius = true }: { open: boolean; onClose: () => void; radius?: boolean }) {
  const loc = useLocation();
  const myCity = useAuth((st) => st.user?.city ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const device = async () => { setBusy(true); setErr(null); const r = await loc.useDevice(); setBusy(false); if (r === true) onClose(); else setErr(r); };
  const choose = (p: Place) => { loc.pick(p); onClose(); };
  const isOn = (label: string) => loc.source === "manual" && loc.label === label;
  return (
    <Sheet open={open} onClose={onClose} title="Where are you playing?">
      <div className="flex flex-col gap-4 pb-2">
        <button type="button" onClick={() => { loc.reset(); onClose(); }} aria-pressed={loc.source === "default"}
          className={cx("flex min-h-12 items-center gap-3 rounded-2xl px-4 py-3 text-left", loc.source === "default" ? "bg-accent-soft" : "bg-surface hairline")}>
          <Icon name="home_pin" size={22} className="text-accent-deep" />
          <span className="min-w-0 flex-1"><span className="block text-body font-semibold">Where I play</span><span className="block text-small text-ink-2">{myCity ?? "Your profile area"}</span></span>
          {loc.source === "default" ? <Icon name="check" size={20} className="text-accent-deep" /> : null}
        </button>
        <Button variant="secondary" icon="my_location" full loading={busy} onClick={() => void device()}>Use my current location</Button>
        {err ? <Notice tone="warn">{err}</Notice> : null}
        <div className="kicker text-muted">City</div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="City">
          {CITIES.map((c) => <Pill key={c.label} on={isOn(c.label)} onClick={() => choose(c)}>{c.label}</Pill>)}
        </div>
        <PlaceSearch label="Another city or area" value={null} placeholder="Search a city or area"
          onPick={(a) => { if (a) choose({ label: areaLabel(a), city: a.city, lat: a.lat, lng: a.lng }); }} />
        <div className="kicker text-muted">Areas</div>
        <div className="flex flex-col">
          {PLACES.slice(1).filter((p) => !CITIES.some((c) => c.label === p.label)).map((p) => (
            <button key={p.label} type="button" onClick={() => choose(p)}
              className="flex min-h-12 items-center justify-between gap-3 border-b border-line py-2 text-left text-body last:border-0">
              <span>{p.label}</span>{isOn(p.label) ? <Icon name="check" size={20} className="text-accent-deep" /> : null}
            </button>
          ))}
        </div>
        {radius ? (
          <>
            <div className="kicker text-muted">Distance</div>
            <div className="flex flex-wrap gap-2">
              {RADII.map((r) => <Pill key={r} on={loc.radius === r} onClick={() => loc.setRadius(r)}>{r} km</Pill>)}
            </div>
          </>
        ) : null}
        <p className="text-micro text-muted">Only the area name is shown to others. Your exact position never leaves this device except as a search point.</p>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- small UI
/** Selectable pill with a 44px hit area. */
export function Pill({ on, onClick, children, icon }: { on?: boolean; onClick: () => void; children: ReactNode; icon?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cx("inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-small font-semibold transition-colors", on ? "bg-accent text-on-accent" : "bg-surface text-ink-2 hairline hover:bg-surface-2")}>
      {icon ? <Icon name={icon} size={17} /> : null}{children}
    </button>
  );
}

/** Horizontally scrolling row of pills that bleeds to the screen edge without causing page scroll. */
export function PillRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-0.5", className)}>{children}</div>;
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "ok" | "warn" | "bad" | "accent"; children: ReactNode }) {
  const t = { neutral: "bg-surface-2 text-ink-2", ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", accent: "bg-accent-soft text-accent-deep" }[tone];
  return <span className={cx("inline-flex items-center rounded-full px-2.5 py-0.5 text-micro font-semibold whitespace-nowrap", t)}>{children}</span>;
}

export function Notice({ tone = "info", children, className }: { tone?: "info" | "warn" | "ok" | "bad"; children: ReactNode; className?: string }) {
  const t = { info: "bg-surface-2 text-ink-2", warn: "bg-warn-soft text-warn", ok: "bg-ok-soft text-ok", bad: "bg-bad-soft text-bad" }[tone];
  const icon = { info: "info", warn: "error", ok: "check_circle", bad: "error" }[tone];
  return <div role={tone === "bad" || tone === "warn" ? "alert" : "note"} className={cx("flex items-start gap-2.5 rounded-2xl px-4 py-3 text-small", t, className)}><Icon name={icon} size={19} className="mt-0.5" /><div className="min-w-0 flex-1">{children}</div></div>;
}

/** Tappable row with a leading icon tile, title, subtitle and chevron. */
export function LinkRow({ icon, title, sub, onClick, trailing, className }: { icon: string; title: string; sub?: string; onClick: () => void; trailing?: ReactNode; className?: string }) {
  return (
    <motion.button type="button" whileTap={{ scale: 0.985 }} onClick={onClick}
      className={cx("flex w-full min-h-16 items-center gap-4 rounded-card bg-surface p-4 text-left hairline shadow-card", className)}>
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-deep"><Icon name={icon} size={24} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-lead font-semibold leading-tight">{title}</span>
        {sub ? <span className="mt-0.5 block text-small text-ink-2">{sub}</span> : null}
      </span>
      {trailing ?? <Icon name="chevron_right" size={22} className="text-muted" />}
    </motion.button>
  );
}

export function Loading({ rows = 3, h = "h-24" }: { rows?: number; h?: string }) {
  return <div className="flex flex-col gap-3">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={cx(h, "rounded-card")} />)}</div>;
}

export function Failed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return <Empty icon="cloud_off" title="Couldn't load this" body={errorText(error)} action={<Button variant="secondary" icon="refresh" onClick={onRetry}>Try again</Button>} />;
}

/** Short-lived message at the bottom of the screen, above the tab bar. */
export function useToast() {
  const [msg, setMsg] = useState<{ text: string; tone: "ok" | "bad" } | null>(null);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 3600); return () => clearTimeout(t); }, [msg]);
  const node = (
    <AnimatePresence>
      {msg ? (
        <motion.div key={msg.text} role="status" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }}
          className="pointer-events-none fixed inset-x-0 bottom-[calc(96px+env(safe-area-inset-bottom))] z-50 flex justify-center px-4">
          <div className={cx("max-w-[520px] rounded-2xl px-4 py-3 text-small font-semibold shadow-card", msg.tone === "ok" ? "bg-ink text-bg" : "bg-bad text-bg")}>{msg.text}</div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
  return { toast: (text: string, tone: "ok" | "bad" = "ok") => setMsg({ text, tone }), node };
}

export function useDebounced<V>(value: V, ms: number): V {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export const mapsUrl = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

// ---------------------------------------------------------------- CricHeroes link check (same rules as the app and the server)
const EXAMPLE = { player: "https://cricheroes.com/player-profile/1234567/your-name", team: "https://cricheroes.com/team-profile/1234567/your-team" };
const HOSTS = new Set(["cricheroes.com", "www.cricheroes.com"]);
const SHARE_HOSTS = new Set(["chshare.link", "www.chshare.link"]);
const SHARE_PATH = /^\/(team|player)\/[A-Za-z0-9_-]{3,64}\/?$/;
const PATH = { player: /^\/player-profile\/(\d{1,12})(?:\/[A-Za-z0-9._~%-]{1,120})?(?:\/[a-z-]{1,20})?\/?$/, team: /^\/team-profile\/(\d{1,12})(?:\/[A-Za-z0-9._~%-]{1,120})?(?:\/[a-z-]{1,20})?\/?$/ };
type CHKind = "player" | "team";

/** null when valid (or empty), else a friendly message. */
export function cricHeroesError(raw: string, kind: CHKind): string | null {
  const v = raw.trim();
  if (!v) return null;
  const withScheme = /^(www\.)?(cricheroes\.com|chshare\.link)\//i.test(v) ? `https://${v}` : v;
  let u: URL;
  try { u = new URL(withScheme); } catch { return `That isn't a valid link. Use e.g. ${EXAMPLE[kind]}`; }
  if (u.protocol !== "https:") return "Only secure https:// CricHeroes links are accepted";
  if (SHARE_HOSTS.has(u.hostname.toLowerCase())) {
    const m = SHARE_PATH.exec(u.pathname);
    if (!m) return "That CricHeroes share link doesn't look right. Use Share → copy link on CricHeroes.";
    return m[1] === kind ? null : `That's a CricHeroes ${m[1]} link. Paste your ${kind} link instead`;
  }
  if (!HOSTS.has(u.hostname.toLowerCase()) || u.username || u.password || (u.port && u.port !== "443")) return "Only links on cricheroes.com are accepted";
  const other: CHKind = kind === "player" ? "team" : "player";
  if (!PATH[kind].test(u.pathname)) return PATH[other].test(u.pathname) ? `That's a CricHeroes ${other} profile. Paste your ${kind} profile link` : `That isn't a CricHeroes ${kind} profile link, e.g. ${EXAMPLE[kind]}`;
  return null;
}

// ---------------------------------------------------------------- racket sports (badminton, pickleball)
export type RacketSport = "badminton" | "pickleball";
export const LEVELS = [{ v: "beginner", l: "Beginner" }, { v: "intermediate", l: "Intermediate" }, { v: "advanced", l: "Advanced" }, { v: "professional", l: "Professional" }] as const;
export const TIMES = [{ v: "morning", l: "Morning" }, { v: "afternoon", l: "Afternoon" }, { v: "evening", l: "Evening" }, { v: "night", l: "Night" }] as const;
export const AVAIL = [{ v: "today", l: "Available today" }, { v: "weekdays", l: "Weekdays" }, { v: "weekends", l: "Weekends" }] as const;
export const RFORMATS = [{ v: "singles", l: "Singles" }, { v: "doubles", l: "Doubles" }, { v: "mixed", l: "Mixed doubles" }] as const;
export const GENDERS = [{ v: "female", l: "Women" }, { v: "male", l: "Men" }] as const;
export const optLabel = (list: readonly { v: string; l: string }[], v: string) => list.find((x) => x.v === v)?.l ?? v;
export const optLabels = (list: readonly { v: string; l: string }[], vs: readonly string[]) => vs.map((v) => optLabel(list, v)).join(", ") || "Not set";
/** The racket sport in the URL (?sport=) if valid, else the chosen sport if it is a racket sport, else badminton. */
export function racketSport(param: string | null, current: string | null): RacketSport {
  if (param === "badminton" || param === "pickleball") return param;
  if (current === "badminton" || current === "pickleball") return current;
  return "badminton";
}
