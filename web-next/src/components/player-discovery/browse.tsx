/**
 * Browse players: who has said they are free on a chosen day, within a distance of a chosen place, filtered by
 * cricket role and sorted nearest or top rated (GET /players/nearby?available_on=). The captain picks whom to
 * invite; nothing is sent until "Send invite" in the confirmation sheet. Filters live in the address bar, so
 * they survive a visit to a player's profile and back.
 */
import type { S } from "@cm/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AvailablePlayers } from "@/components/ready-to-play";
import { Link, useNavigate, useNavigationType, useSearchParams } from "react-router";

import { CalendarIcon, CheckIcon, ChevronDownIcon, PinIcon, PlusIcon } from "@/components/dashboard/icons";
import { DayStrip, dayLabel, dayName, istDay } from "@/components/day-strip";
import { useDetents } from "@/components/fx/detents";
import { Handoff } from "@/components/fx/handoff";
import { TabPill } from "@/components/fx/pill";
import { ProgressButton } from "@/components/fx/progress-button";
import { PlayerAvatar } from "@/components/leaderboard/parts";
import { CITIES, useLocation } from "@/components/misc-bits";
import { Sheet } from "@/components/money-bits";
import { CricketSearchIllustration, ROLE_ART, TeamIcon } from "@/components/player-discovery/art";
import { WhatsAppIcon, useVoice } from "@/components/player-discovery/voice";
import { DiscoveryErrorState, DiscoverySkeleton, Notice, OptionSheet, PlayerRowsSkeleton, RADII, groundName, matchDay, matchLongWhen, spotsLeft, type Km, type Match } from "@/components/player-discovery/parts";
import { areaLabel, PlaceSearch } from "@/components/place-search";
import { styleLabel } from "@/components/player-bits";
import { cx } from "@/components/ui";
import { api, errorCode, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtRating, when } from "@/lib/format";
import { useFx } from "@/lib/motion-trial";
import { claimMorph, startMorph } from "@/lib/photo-morph";
import { preloadProfileScreen } from "@/screens/profile/preload";

type Nearby = S<"NearbyPlayerOut">;
type Invitation = S<"InvitationOut">;
type RoleFilter = "" | "batsman" | "bowler" | "wicketkeeper" | "all_rounder";
type Sort = "distance" | "rating";
type From = "ground" | "area";

const ROLES: Array<{ v: RoleFilter; l: string; many: string }> = [
  { v: "", l: "All", many: "players" }, { v: "batsman", l: "Batters", many: "batters" }, { v: "bowler", l: "Bowlers", many: "bowlers" },
  { v: "wicketkeeper", l: "Keepers", many: "keepers" }, { v: "all_rounder", l: "All-rounders", many: "all-rounders" },
];
const ROLE_ONE: Record<string, string> = { batsman: "Batter", bowler: "Bowler", wicketkeeper: "Wicketkeeper", all_rounder: "All-rounder" };
const SORTS: Array<{ value: Sort; label: string; sub: string }> = [
  { value: "distance", label: "Nearest", sub: "Closest to the search place first" },
  { value: "rating", label: "Top rated", sub: "Verified match ratings first; unrated players after" },
];
const KEEP_Y = "oneshort.findplayers.y";
const isDay = (d: string | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
const clock = (iso: string) => when(iso, { hour: "numeric", minute: "2-digit" });
/** "today", "tomorrow" or "Sunday". */
const dayWord = (iso: string) => (iso === istDay(0) ? "today" : iso === istDay(1) ? "tomorrow" : dayLabel(iso, { weekday: "long" }));

/** A player's primary role with the style that goes with it: "Bowler · Right-arm fast". */
function roleLine(p: Nearby): string {
  const role = p.primary_role ? ROLE_ONE[p.primary_role] ?? p.primary_role.replace(/_/g, " ") : null;
  const style = p.primary_role === "batsman" ? styleLabel(p.batting_style) : p.primary_role === "wicketkeeper" ? styleLabel(p.batting_style) : styleLabel(p.bowling_style) ?? styleLabel(p.batting_style);
  return [role, style].filter(Boolean).join(" · ") || "Role not set";
}

const INVITE_STATE: Record<string, string> = { pending: "Invited", accepted: "Accepted", confirmed: "Joined", rejected: "Declined", expired: "Expired" };

export function BrowsePlayers({ match, matches, captain, onPickMatch, onCreateMatch }: { match: Match | null; matches: Match[]; captain: boolean; onPickMatch: (m: Match) => void; onCreateMatch: () => void }) {
  const nav = useNavigate();
  const back = useNavigationType() === "POP";
  const [sp, setSp] = useSearchParams();
  const loc = useLocation();
  const myCity = useAuth((s) => s.user?.city ?? null);
  const set = (k: string, v: string | null) => setSp((cur) => { const n = new URLSearchParams(cur); if (v == null || v === "") n.delete(k); else n.set(k, v); return n; }, { replace: true });

  const ground = match && match.venue.lat != null && match.venue.lng != null ? { lat: match.venue.lat, lng: match.venue.lng } : null;
  const day = isDay(sp.get("day")) ? sp.get("day")! : match ? matchDay(match) : istDay(0);
  const role = (ROLES.some((r) => r.v === sp.get("role")) ? sp.get("role") : "") as RoleFilter;
  const km = ((RADII as readonly number[]).includes(Number(sp.get("km"))) ? Number(sp.get("km")) : 10) as Km;
  const sort: Sort = sp.get("sort") === "rating" ? "rating" : "distance";
  const from: From = ground && sp.get("from") !== "area" ? "ground" : "area";
  const point = from === "ground" ? ground : loc.source === "default" ? null : { lat: loc.lat, lng: loc.lng };   // null = the player's own area, worked out on the server
  const place = from === "ground" ? (match!.venue.area ?? match!.venue.city ?? groundName(match!)) : loc.source === "default" ? (myCity ?? "My area") : loc.label.replace(/^Near /, "");

  const [sheet, setSheet] = useState<"day" | "place" | "sort" | null>(null);
  // speaking sets the same filters the buttons set: the kind of player, the day and the distance. It invites nobody.
  const [heardNote, setHeardNote] = useState<{ said: string; used: string[] } | null>(null);
  const reading = useMutation({
    mutationFn: (said: string) => api<S<"OneShortDraftOut">>("/one-short/read", { method: "POST", body: { text: said.slice(0, 300) } }),
    onSuccess: (d, said) => {
      const used: string[] = [];
      const kinds = [...new Set((d.needs ?? []).map((n) => n.role))];
      const first = kinds[0];
      setSp((cur) => {
        const n = new URLSearchParams(cur);
        if (kinds.length === 1 && first && ROLES.some((r) => r.v === first)) n.set("role", first);
        if (isDay(d.date ?? null) && d.date! >= istDay(0)) n.set("day", d.date!);
        if (d.radius_km && (RADII as readonly number[]).includes(d.radius_km)) { if (d.radius_km === 10) n.delete("km"); else n.set("km", String(d.radius_km)); }
        return n;
      }, { replace: true });
      if (kinds.length === 1 && first) { const r = ROLES.find((x) => x.v === first); if (r) used.push(r.many); }
      if (isDay(d.date ?? null) && d.date! >= istDay(0)) used.push(dayName(d.date!));
      if (d.radius_km && (RADII as readonly number[]).includes(d.radius_km)) used.push(`within ${d.radius_km} km`);
      setHeardNote({ said, used });
    },
    onError: (_e, said) => setHeardNote({ said, used: [] }),
  });
  const voice = useVoice((said) => { setHeardNote(null); reading.mutate(said); });
  const [invite, setInvite] = useState<Nearby | null>(null);
  // motion trial, shared photo: have the profile screen's code ready, so a tapped photograph has somewhere to land
  const photoFx = useFx("photo");
  useEffect(() => { if (photoFx) void preloadProfileScreen(); }, [photoFx]);
  const res = useQuery({
    queryKey: ["players", "browse", day, role, km, sort, point?.lat ?? null, point?.lng ?? null, captain && match ? match.id : null],
    queryFn: ({ signal }) => api<Nearby[]>("/players/nearby", { signal, query: { role: role || undefined, radius_km: km, sort, available_on: day, lat: point?.lat, lng: point?.lng, for_match: captain && match ? match.id : undefined } }),
    placeholderData: keepPreviousData, staleTime: 30_000,
  });
  // who has already been asked for the chosen match, so the same player is not invited twice by mistake
  const invs = useQuery({ queryKey: ["match-invitations", match?.id], enabled: captain && !!match, queryFn: () => api<Invitation[]>(`/matches/${match!.id}/invitations`), staleTime: 15_000 });
  const stateOf = (id: string) => { const i = (invs.data ?? []).find((x) => x.player.id === id && x.invitation_status !== "cancelled"); return i ? INVITE_STATE[i.invitation_status] ?? null : null; };

  // back from a profile: return to the row the captain left from
  const ready = !!res.data;
  useEffect(() => {
    if (!ready) return;
    if (back) { const y = Number(sessionStorage.getItem(KEEP_Y) ?? 0); if (y) window.scrollTo(0, y); }
    let t = 0;
    const onScroll = () => { window.clearTimeout(t); t = window.setTimeout(() => { try { sessionStorage.setItem(KEEP_Y, String(window.scrollY)); } catch { /* private mode */ } }, 150); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.clearTimeout(t); window.removeEventListener("scroll", onScroll); };
  }, [ready, back]);

  const list = res.data ?? [];
  const roleMany = ROLES.find((r) => r.v === role)!.many;
  const widest = RADII[RADII.length - 1]!;
  const noPlace = res.isError && errorCode(res.error) === "LOCATION_REQUIRED";

  return (
    <div className="flex flex-col gap-4">
      {captain ? <AvailablePlayers match={match ? { id: match.id, title: match.title } : null} /> : null}
      <section aria-label="Date and place" className="d-card">
        <button type="button" aria-haspopup="dialog" aria-label={`Date: ${dayName(day)}. Change`} onClick={() => setSheet("day")} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
          <CalendarIcon size={22} className="shrink-0" /><span className="min-w-0 flex-1 truncate text-[1.0625rem] font-medium">{dayLabel(day, { weekday: "short", day: "numeric", month: "short" })}{day === istDay(0) ? " · Today" : day === istDay(1) ? " · Tomorrow" : ""}</span><ChevronDownIcon size={18} className="shrink-0" />
        </button>
        <button type="button" aria-haspopup="dialog" aria-label={`Place: ${place}, within ${km} km. Change`} onClick={() => setSheet("place")} className="flex min-h-14 w-full items-center gap-3 border-t border-[var(--d-line)] px-4 text-left">
          <PinIcon size={22} className="shrink-0" /><span className="min-w-0 flex-1 truncate text-[1.0625rem] font-medium">{place} · {km} km</span><ChevronDownIcon size={18} className="shrink-0" />
        </button>
        {voice.can ? (
          <div className="flex min-h-14 items-center gap-2 border-t border-[var(--d-line)] py-1 pl-4 pr-2">
            <div className="min-w-0 flex-1">{voice.status ?? <p className="text-[0.9375rem] leading-snug text-[var(--d-ink-2)]">{reading.isPending ? "Reading what you said…" : "Or speak your search"}</p>}</div>
            {voice.language}
            {voice.button()}
          </div>
        ) : null}
      </section>
      {heardNote ? <Notice tone={heardNote.used.length ? "info" : "warn"} role="status">We heard “{heardNote.said}”. {heardNote.used.length ? `Showing ${heardNote.used.join(", ")}.` : "We couldn't turn that into a search. Try “bowlers on Sunday within 10 km”, or use the filters."}</Notice> : null}

      <CricketRoleFilters value={role} onChange={(r) => set("role", r)} />

      <div className="flex items-center justify-between gap-3">
        <h2 className="d-serif min-w-0 text-[1.5rem] font-semibold leading-tight" aria-live="polite">{list.length && !res.isError ? `${list.length} available ${list.length === 1 ? roleMany.replace(/s$/, "") : roleMany}` : "Available players"}</h2>
        <button type="button" aria-haspopup="dialog" aria-label={`Sort: ${sort === "rating" ? "Top rated" : "Nearest"}. Change`} onClick={() => setSheet("sort")} className="inline-flex min-h-11 shrink-0 items-center gap-1 text-[1rem] font-semibold text-[var(--d-action)]">{sort === "rating" ? "Top rated" : "Nearest"}<ChevronDownIcon size={18} /></button>
      </div>

      {noPlace ? <DiscoveryErrorState title="Where should we look?" body="Choose a place to search from, or add your home area to your profile."><button type="button" className="d-btn !w-auto px-5" onClick={() => setSheet("place")}>Choose a place</button></DiscoveryErrorState>
        : res.isError ? <DiscoveryErrorState title="We couldn't load players" body={errorCode(res.error)?.startsWith("NETWORK") ? "You're offline. Check your connection and try again." : errorText(res.error)} onRetry={() => void res.refetch()} />
        : (
          <Handoff ready={!res.isPending} label="Loading players" before={<DiscoverySkeleton />} skeleton={<PlayerRowsSkeleton action={captain} />}>
            {list.length === 0 ? (
              <PlayerDiscoveryEmptyState
                title={role ? `No ${roleMany} available nearby` : "No players found"}
                body={role ? `No ${roleMany} have marked themselves available within ${km} km for ${dayWord(day)}. Try a wider search or choose another day.` : `No one has marked themselves available within ${km} km for this date.`}
                primary={km < widest ? { label: `Search within ${widest} km`, onClick: () => set("km", String(widest)) } : { label: "Choose another date", onClick: () => setSheet("day") }}
                links={[
                  ...(km < widest ? [{ label: "Choose another date", onClick: () => setSheet("day") }] : []),
                  ...(role ? [{ label: "Show all roles", onClick: () => set("role", null) }] : []),
                  ...(km >= widest ? [{ label: "Change location", onClick: () => setSheet("place") }] : []),
                ]} />
            ) : (
              <ul aria-label="Available players" className={cx("d-card overflow-hidden", res.isPlaceholderData && "opacity-60 transition-opacity")}>
                {list.map((p, i) => (
                  <PlayerDiscoveryRow key={p.user.id} p={p} first={i === 0} onOpen={() => nav(`/player/${p.user.id}`)}
                    action={!captain ? null : stateOf(p.user.id) ? <span className="shrink-0 text-[0.875rem] font-semibold text-[var(--d-ink-2)]">{stateOf(p.user.id)}</span>
                      : <button type="button" aria-label={`Invite ${p.user.full_name}`} onClick={() => setInvite(p)} className="d-btn-2 d-press !min-h-[40px] shrink-0 px-4 !text-[0.9375rem] !text-[var(--d-action)]">Invite</button>} />
                ))}
              </ul>
            )}
          </Handoff>
        )}
      {list.length && !res.isError ? <p className="px-0.5 text-[0.8125rem] leading-snug text-[var(--d-ink-2)]">Only players who shared availability for {dayWord(day)} are listed. Distances are approximate.</p> : null}

      <DateSheet open={sheet === "day"} onClose={() => setSheet(null)} value={day} matchDay={match ? matchDay(match) : null} onPick={(d) => { set("day", d); setSheet(null); }} />
      <PlaceSheet open={sheet === "place"} onClose={() => setSheet(null)} ground={ground ? groundName(match!) : null} from={from} km={km} myCity={myCity}
        onFrom={(f) => set("from", f === "area" && ground ? "area" : null)} onKm={(k) => set("km", k === 10 ? null : String(k))} />
      <OptionSheet recede open={sheet === "sort"} onClose={() => setSheet(null)} title="Sort by" value={sort} options={SORTS} onPick={(v) => set("sort", v === "rating" ? "rating" : null)} />
      {captain ? <PlayerInviteSheet player={invite} match={match} matches={matches} onClose={() => setInvite(null)} onPickMatch={onPickMatch} onCreateMatch={onCreateMatch} /> : null}
    </div>
  );
}

// ------------------------------------------------------------------ role filter
/** All / Batters / Bowlers / Keepers / All-rounders: five equal cells, icon above the word. */
export function CricketRoleFilters({ value, onChange }: { value: RoleFilter; onChange: (r: RoleFilter) => void }) {
  const pill = useFx("tabs");   // motion trial: the green background slides to the chosen role
  return (
    <div role="radiogroup" aria-label="Playing role" className={cx("grid grid-cols-[0.8fr_1fr_1fr_1fr_1.32fr] overflow-hidden rounded-[14px] border border-[var(--d-line)] bg-white p-1", pill && "fx-pill-host")}>
      {pill ? <TabPill active={value || "all"} selector='[aria-checked="true"]' className="rounded-[10px]" /> : null}
      {ROLES.map((r, i) => {
        const on = value === r.v;
        const Art = r.v ? ROLE_ART[r.v] : null;
        return (
          <button key={r.v} type="button" role="radio" aria-checked={on} aria-label={r.l} onClick={() => onChange(r.v)}
            className={cx("relative flex min-h-[62px] min-w-0 flex-col items-center justify-center gap-1 rounded-[10px] px-0.5 transition-colors duration-200 motion-reduce:transition-none", on ? (pill ? "text-white" : "bg-[var(--d-green)] text-white") : "text-[var(--d-ink)]")}>
            {i > 0 && !on && value !== ROLES[i - 1]!.v ? <span aria-hidden className="absolute -left-px top-3 bottom-3 w-px bg-[var(--d-line)]" /> : null}
            {Art ? <Art size={22} /> : <TeamIcon size={22} />}
            <span className="max-w-full whitespace-nowrap text-[0.8125rem] font-medium leading-none max-[389px]:text-[0.6875rem] max-[339px]:text-[0.625rem]">{r.l}</span>
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ one player
export function PlayerDiscoveryRow({ p, first, onOpen, action }: { p: Nearby; first: boolean; onOpen: () => void; action: ReactNode }) {
  const verified = p.verified_matches > 0 && p.rating;
  const maybe = p.free_status === "tentative";
  const free = p.free_start_at && p.free_end_at ? `${maybe ? "Maybe free" : "Free"} ${clock(p.free_start_at)} to ${clock(p.free_end_at)}` : null;
  const far = Number.isFinite(p.distance_km) ? `About ${Math.max(0.5, p.distance_km)} km away` : null;
  // motion trial, shared photo: on the way back from this player's profile, the photograph lands here
  const open = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => claimMorph(p.user.id, "out", open.current?.querySelector("img") ?? null, { final: true }), [p.user.id]);
  return (
    <li className={cx("px-3.5 py-3", !first && "border-t border-[var(--d-line)]")}>
      <div className="flex items-center gap-3">
      <button ref={open} type="button" onClick={(e) => { startMorph(p.user.id, e.currentTarget.querySelector("img"), "in"); onOpen(); }} aria-label={`${p.user.full_name}, ${roleLine(p)}. Open profile`} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <PlayerAvatar src={p.user.profile_image} name={p.user.full_name} size={48} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2"><span className="truncate text-[1.0625rem] font-semibold">{p.user.full_name}</span>
            {verified ? <span title="Rating from verified matches" className="shrink-0 rounded-full bg-[#e4f3e7] px-2 py-px text-[0.75rem] font-semibold text-[#165c32]">{fmtRating(p.rating!.rating)} verified</span> : null}</span>
          <span className="block truncate text-[0.9375rem] text-[var(--d-ink)]">{roleLine(p)}</span>
          <span className="mt-0.5 flex flex-col gap-0.5 text-[0.8125rem] text-[var(--d-ink-2)]">
            {far ? <span>{far}</span> : null}
            {p.looking_for_team ? <span>Wants a regular team</span> : null}
            {free ? <span className={cx("inline-flex items-center gap-1.5 font-medium", maybe ? "text-[#895511]" : "text-[#165c32]")}><span aria-hidden className={cx("size-1.5 shrink-0 rounded-full", maybe ? "bg-[#c98a1b]" : "bg-[#1f8a4c]")} />{free}</span> : null}
          </span>
        </span>
      </button>
      {action}
      </div>
      {p.whatsapp_url ? (
        <a href={p.whatsapp_url} target="_blank" rel="noopener noreferrer" aria-label={`Message ${p.user.full_name} on WhatsApp`}
          className="ml-[60px] mt-1.5 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#bfe3c9] bg-[#f0f9f2] px-3 text-[0.875rem] font-semibold text-[#165c32]">
          <WhatsAppIcon size={17} />WhatsApp {p.user.full_name.split(" ")[0]}
        </a>
      ) : null}
    </li>
  );
}

// ------------------------------------------------------------------ nobody found
export function PlayerDiscoveryEmptyState({ title, body, primary, links }: { title: string; body: string; primary: { label: string; onClick: () => void }; links: Array<{ label: string; onClick: () => void }> }) {
  return (
    <section aria-label={title} className="d-card flex flex-col items-center px-5 pb-6 pt-5 text-center">
      <div className="w-full rounded-[18px] bg-[var(--d-cream)] py-3"><CricketSearchIllustration className="mx-auto h-[150px] w-auto" /></div>
      <h3 className="d-serif mt-4 text-[1.625rem] font-semibold leading-tight">{title}</h3>
      <p className="d-sub mt-1.5 max-w-[30ch]">{body}</p>
      <button type="button" className="d-btn d-press mt-5" onClick={primary.onClick}>{primary.label}</button>
      {links.length ? <div className="mt-2 flex flex-wrap items-center justify-center gap-x-5">{links.map((l) => <button key={l.label} type="button" onClick={l.onClick} className="inline-flex min-h-11 items-center text-[1rem] font-semibold text-[var(--d-green)] underline underline-offset-4">{l.label}</button>)}</div> : null}
    </section>
  );
}

// ------------------------------------------------------------------ sheets
function DateSheet({ open, onClose, value, matchDay: md, onPick }: { open: boolean; onClose: () => void; value: string; matchDay: string | null; onPick: (d: string) => void }) {
  const [more, setMore] = useState(false);
  useEffect(() => { if (!open) setMore(false); }, [open]);
  // Today, Tomorrow, the coming Saturday and Sunday, and the match day: each date once
  const quick: Array<{ d: string; l: string }> = [];
  const add = (d: string, l: string) => { if (!quick.some((q) => q.d === d)) quick.push({ d, l }); };
  if (md && md >= istDay(0)) add(md, "Match day");
  add(istDay(0), "Today"); add(istDay(1), "Tomorrow");
  for (let i = 0; i < 7; i++) { const d = istDay(i); const wd = dayLabel(d, { weekday: "long" }); if (wd === "Saturday" || wd === "Sunday") add(d, wd); }
  return (
    <Sheet recede open={open} onClose={onClose} title="Select date">
      <div role="radiogroup" aria-label="Date" className="font-ui overflow-hidden rounded-[14px] border border-[var(--d-line)]">
        {quick.map((q, i) => {
          const on = q.d === value;
          return (
            <button key={q.d} type="button" role="radio" aria-checked={on} onClick={() => onPick(q.d)} className={cx("flex min-h-[52px] w-full items-center gap-3 px-4 text-left", i > 0 && "border-t border-[var(--d-line)]", on && "bg-[#f1f7f3]")}>
              <span className={cx("min-w-0 flex-1 text-[1.0625rem]", on ? "font-semibold text-[var(--d-green)]" : "font-medium")}>{q.l}</span>
              <span className="shrink-0 text-[0.9375rem] text-[var(--d-ink-2)]">{dayLabel(q.d, { weekday: "short", day: "numeric", month: "short" })}</span>
              {on ? <CheckIcon size={20} className="shrink-0 text-[var(--d-green)]" /> : null}
            </button>
          );
        })}
      </div>
      {more ? <div className="mt-4"><DayStrip value={value} onChange={onPick} days={21} /></div>
        : <button type="button" className="d-btn-2 font-ui mt-4 w-full" aria-expanded={false} onClick={() => setMore(true)}>Choose another date</button>}
      <p className="font-ui mt-3 text-[0.8125rem] text-[var(--d-ink-2)]">Only players who shared availability for that day are shown.</p>
    </Sheet>
  );
}

function PlaceSheet({ open, onClose, ground, from, km, myCity, onFrom, onKm }: { open: boolean; onClose: () => void; ground: string | null; from: From; km: Km; myCity: string | null; onFrom: (f: From) => void; onKm: (k: Km) => void }) {
  const loc = useLocation();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!open) setErr(null); }, [open]);
  const device = async () => { setBusy(true); setErr(null); const r = await loc.useDevice(); setBusy(false); if (r === true) onFrom("area"); else setErr(r); };
  const row = (on: boolean, title: string, sub: string, pick: () => void, busyNow = false) => (
    <button type="button" role="radio" aria-checked={on} disabled={busyNow} onClick={pick} className={cx("flex min-h-[56px] w-full items-center gap-3 rounded-[14px] border px-4 py-2 text-left", on ? "border-[var(--d-green)] bg-[#f1f7f3]" : "border-[var(--d-line)] bg-white")}>
      <span className="min-w-0 flex-1"><span className="block text-[1.0625rem] font-semibold">{title}</span><span className="block truncate text-[0.875rem] text-[var(--d-ink-2)]">{sub}</span></span>
      {on ? <CheckIcon size={20} className="shrink-0 text-[var(--d-green)]" /> : null}
    </button>
  );
  const area = from === "area";
  // motion trial: with "detents" on, this sheet can rest at compact, medium (its usual height) or expanded
  const det = useDetents(open, onClose);
  const body = (
      <>
        <div role="radiogroup" aria-label="Search from" className="space-y-2">
          {ground ? row(from === "ground", "The match ground", ground, () => onFrom("ground")) : null}
          {row(area && loc.source === "default", "Where I play", myCity ?? "Your profile area", () => { loc.reset(); onFrom("area"); })}
          {row(area && loc.source === "device", busy ? "Finding where you are…" : "Where I am now", loc.source === "device" ? loc.label : "Uses this phone's location once", () => void device(), busy)}
          {area && loc.source === "manual" ? row(true, loc.label, "Chosen place", () => undefined) : null}
        </div>
        {err ? <Notice tone="warn" role="alert">{err}</Notice> : null}
        <div>
          <p className="mb-2 text-[0.8125rem] font-semibold uppercase tracking-[0.08em] text-[var(--d-ink-2)]">Or a city or area</p>
          <div className="mb-2 flex flex-wrap gap-2">{CITIES.map((c) => <button key={c.label} type="button" onClick={() => { loc.pick(c); onFrom("area"); }} className={cx("h-10 rounded-full border px-3.5 text-[0.9375rem] font-medium", area && loc.source === "manual" && loc.label === c.label ? "border-[var(--d-green)] bg-[var(--d-green)] text-white" : "border-[var(--d-line)] bg-white")}>{c.label}</button>)}</div>
          <PlaceSearch label="Another city or area" value={null} placeholder="Search a city or area" onPick={(a) => { if (a) { loc.pick({ label: areaLabel(a), city: a.city, lat: a.lat, lng: a.lng }); onFrom("area"); } }} />
        </div>
        <div>
          <p className="mb-2 text-[0.8125rem] font-semibold uppercase tracking-[0.08em] text-[var(--d-ink-2)]">Distance</p>
          <div role="radiogroup" aria-label="Distance" className="grid grid-cols-4 gap-2">{RADII.map((k) => <button key={k} type="button" role="radio" aria-checked={km === k} onClick={() => onKm(k)} className={cx("h-11 rounded-[12px] border text-[1rem] font-semibold", km === k ? "border-[var(--d-green)] bg-[var(--d-green)] text-white" : "border-[var(--d-line)] bg-white")}>{k} km</button>)}</div>
        </div>
        <p className="text-[0.8125rem] leading-snug text-[var(--d-ink-2)]">Distance is approximate, measured from this place to each player's home area or the place they said they are free. Nobody's exact location is shown.</p>
        <button type="button" className="d-btn" onClick={onClose}>Show players</button>
      </>
  );
  return (
    <Sheet recede open={open} onClose={onClose} title="Where to look" handle={det.on ? det.handle : undefined}>
      {det.on
        ? <div ref={det.scroller} className="font-ui overflow-y-auto overscroll-contain"><div ref={det.content} className="space-y-4 pb-1">{body}</div></div>
        : <div className="font-ui max-h-[70dvh] space-y-4 overflow-y-auto pb-1">{body}</div>}
    </Sheet>
  );
}

const INVITE_ERRORS: Record<string, string> = {
  SQUAD_FULL: "This squad is full.", MATCH_FULL: "This squad is full.", ALREADY_INVITED: "This player has already been invited to this match.", INVITATION_EXISTS: "This player has already been invited to this match.",
  ALREADY_IN_SQUAD: "This player is already in the squad.", PLAYER_UNAVAILABLE: "This player is not available for this match.", MATCH_NOT_RECRUITING: "This match isn't taking players right now.",
  FORBIDDEN: "Only the captain or co-captain can invite players to this match.", NETWORK_ERROR: "You're offline. Check your connection and try again.", NETWORK_TIMEOUT: "That took too long. Check your connection and try again.",
};

/** "Invite Rahul to play?": the match is shown in full before anything is sent. */
export function PlayerInviteSheet({ player, match, matches, onClose, onPickMatch, onCreateMatch }: { player: Nearby | null; match: Match | null; matches: Match[]; onClose: () => void; onPickMatch: (m: Match) => void; onCreateMatch: () => void }) {
  const qc = useQueryClient();
  const [picking, setPicking] = useState(false);
  const [sent, setSent] = useState<{ invitationId: string | null } | null>(null);
  const [fail, setFail] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const progress = useFx("button");   // motion trial: Send invite → Sending… → Invited, in the same button
  const sending = useRef(false);   // two taps in the same instant send one invite
  const open = matches.filter((m) => spotsLeft(m) > 0);
  const send = useMutation({
    mutationFn: () => api<S<"InvitationResultItem">[]>(`/matches/${match!.id}/invitations`, { method: "POST", body: { invites: [{ player_id: player!.user.id, proposed_role: (player!.primary_role as S<"PlayingRole"> | null) ?? null }] } }),
    onSuccess: (r) => {
      const one = r[0];
      if (one?.ok) { setSent({ invitationId: one.invitation_id ?? null }); void qc.invalidateQueries({ queryKey: ["match-invitations", match!.id] }); void qc.invalidateQueries({ queryKey: ["match", match!.id] }); }
      else setFail(one?.message ?? "We couldn't send that invite.");
    },
    onError: async (e) => {
      // The request timed out, so we do not know whether the invite went. Ask the server before offering a retry,
      // so one tap can never become two invites.
      if (progress && errorCode(e) === "NETWORK_TIMEOUT" && match && player) {
        setChecking(true);
        try {
          const now = await qc.fetchQuery({ queryKey: ["match-invitations", match.id], queryFn: () => api<Invitation[]>(`/matches/${match.id}/invitations`), staleTime: 0 });
          const went = now.find((x) => x.player.id === player.user.id && x.invitation_status !== "cancelled");
          if (went) { setSent({ invitationId: went.id }); void qc.invalidateQueries({ queryKey: ["match", match.id] }); return; }
        } catch { /* still unreachable: say so below and leave the button ready to try again */ } finally { setChecking(false); }
      }
      setFail(INVITE_ERRORS[errorCode(e) ?? ""] ?? errorText(e));
    },
  });
  useEffect(() => { if (!player) { setPicking(false); setSent(null); setFail(null); setChecking(false); send.reset(); } // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);
  const first = player?.user.full_name.split(" ")[0] ?? "";
  const full = !!match && spotsLeft(match) === 0;
  return (
    <Sheet open={!!player} onClose={onClose} title={sent ? "Invite sent" : `Invite ${first} to play?`}>
      {!player ? null : sent && !progress ? (
        <div className="font-ui flex flex-col items-center gap-3 pb-1 pt-2 text-center">
          <span className="grid size-14 place-items-center rounded-full bg-[#e4f3e7] text-[#165c32]"><CheckIcon size={28} /></span>
          <p className="text-[1rem]" role="status">{first} will see your invite in the app and can accept or decline it.</p>
          <div className="mt-1 flex w-full gap-2">
            {sent.invitationId ? <Link to={`/chat/${sent.invitationId}`} className="d-btn-2 flex-1">Message {first}</Link> : null}
            <button type="button" className="d-btn !min-h-[46px] flex-1" onClick={onClose}>Done</button>
          </div>
        </div>
      ) : !sent && (!match || picking) ? (
        open.length ? (
          <div className="font-ui">
            <p className="-mt-2 mb-3 text-[0.9375rem] text-[var(--d-ink-2)]">Which match is this for?</p>
            <div role="radiogroup" aria-label="Your matches" className="max-h-[50dvh] space-y-2 overflow-y-auto">
              {open.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={m.id === match?.id} onClick={() => { onPickMatch(m); setPicking(false); setFail(null); }} className={cx("w-full rounded-[14px] border p-3 text-left", m.id === match?.id ? "border-[var(--d-green)] bg-[#f1f7f3]" : "border-[var(--d-line)] bg-white")}>
                  <span className="block truncate text-[1.0625rem] font-semibold">{m.title}</span>
                  <span className="block truncate text-[0.875rem] text-[var(--d-ink-2)]">{matchLongWhen(m)} · {groundName(m)}</span>
                  <span className="block text-[0.875rem] font-semibold text-[var(--d-action)]">{spotsLeft(m)} {spotsLeft(m) === 1 ? "spot" : "spots"} left</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="font-ui flex flex-col items-start gap-1 pb-1">
            <p className="text-[1.0625rem] font-semibold">No upcoming match</p>
            <p className="d-sub">Create a match to start inviting players.</p>
            <button type="button" className="d-btn-2 mt-2 px-4" onClick={onCreateMatch}><PlusIcon size={18} />Create match</button>
          </div>
        )
      ) : !match ? null : (
        <div className="font-ui">
          <div className="flex items-center gap-3"><PlayerAvatar src={player.user.profile_image} name={player.user.full_name} size={44} /><div className="min-w-0"><p className="truncate text-[1.0625rem] font-semibold">{player.user.full_name}</p><p className="truncate text-[0.875rem] text-[var(--d-ink-2)]">{roleLine(player)}</p></div></div>
          <div className="mt-3 rounded-[14px] border border-[var(--d-line)] p-3.5">
            <p className="d-serif truncate text-[1.1875rem] font-semibold">{match.title}</p>
            <p className="mt-1 text-[0.9375rem]">{matchLongWhen(match)}</p>
            <p className="text-[0.9375rem]">{groundName(match)}</p>
            {!sent && (open.length > 1 || full) ? <button type="button" className="mt-1 inline-flex min-h-11 items-center text-[0.9375rem] font-semibold text-[var(--d-action)]" onClick={() => setPicking(true)}>Change match</button> : null}
          </div>
          {full && !sent ? <div className="mt-3"><Notice tone="warn">This squad is full. Choose another match to invite {first}.</Notice></div> : null}
          {fail && !sent ? <div className="mt-3"><Notice tone="bad" role="alert">{fail}</Notice></div> : null}
          {sent ? <p className="mt-3 text-[0.9375rem] leading-snug text-[var(--d-ink-2)]">{first} will see your invite in the app and can accept or decline it.</p> : null}
          {/* Above the buttons: the sheet grows upward, so the button that was pressed stays exactly where it was. */}
          {sent?.invitationId ? <Link to={`/chat/${sent.invitationId}`} className="d-btn-2 mt-3 w-full">Message {first}</Link> : null}
          <div className="mt-4 flex gap-2">
            <button type="button" className="d-btn-2 flex-1" onClick={onClose}>{sent ? "Done" : "Cancel"}</button>
            {progress ? (
              <ProgressButton className="d-btn !min-h-[46px] flex-1" phase={sent ? "done" : send.isPending ? "busy" : "idle"} disabled={full}
                idle="Send invite" busy={checking ? "Checking…" : "Sending…"} done="Invited"
                say={sent ? `Invite sent to ${first}` : checking ? "Checking whether the invite went" : `Sending the invite to ${first}`}
                onClick={() => { if (send.isPending || sending.current) return; sending.current = true; setFail(null); send.mutate(undefined, { onSettled: () => { sending.current = false; } }); }} />
            ) : (
              <button type="button" className="d-btn !min-h-[46px] flex-1" disabled={send.isPending || full} aria-busy={send.isPending} onClick={() => { if (send.isPending || sending.current) return; sending.current = true; setFail(null); send.mutate(undefined, { onSettled: () => { sending.current = false; } }); }}>{send.isPending ? "Sending…" : "Send invite"}</button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
