/**
 * Players (/players): the rankings. Your own rating and rank sit on top, then the ranked list for the chosen
 * category and area (GET /players/leaderboard): verified ranks from confirmed matches, and a separate self-rated
 * list (career answers + votes) that is never mixed into them. The search icon finds a player by name.
 *
 * Find a player (/find-players): asks which day you need a player, then lists only players who have shared
 * availability for that day within 5 / 10 / 15 / 20 km (GET /players/nearby?available_on=). Captains get "Invite".
 */
import type { S } from "@cm/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { DayStrip, dayName } from "@/components/day-strip";
import { useSearchFrom } from "@/components/misc-bits";
import { useOneShort } from "@/components/one-short";
import { Item, Page, Reveal, Stagger } from "@/components/motion";
import { InviteSheet, Movement, ROLE_ICON, RatingPill, Sheet, useGeo } from "@/components/player-bits";
import { PlaceSearch } from "@/components/place-search";
import { Header } from "@/components/shell";
import { Avatar, Button, Card, Chip, Empty, Icon, Kicker, Muted, Segmented, Skeleton, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";
import { fmtChange, fmtRating, plural, roleLabel, when } from "@/lib/format";

type Nearby = S<"NearbyPlayerOut">;
type Board = S<"PlayerLeaderboardOut">;
type Entry = S<"PlayerLeaderboardEntry">;
type Est = S<"EstimatedLeaderboardEntry">;
type Where = { kind: "india" } | { kind: "near"; km: 5 | 10 | 20 | 50 } | { kind: "city"; city: string; lat?: number; lng?: number };
type BoardRole = "" | "batsman" | "bowler" | "wicketkeeper" | "all_rounder";
type Filters = { where: Where; role: BoardRole };
const KMS = [5, 10, 20, 50] as const;
const whereLabel = (w: Where) => (w.kind === "india" ? "All of India" : w.kind === "near" ? `Within ${w.km} km` : w.city);
type Radius = "5" | "10" | "15" | "20";
type Category = "overall" | "batting" | "bowling" | "all_rounder" | "rising";

const ROLES = [
  { v: "", l: "All roles", icon: "groups" },
  { v: "batsman", l: "Batters", icon: ROLE_ICON.batsman! },
  { v: "bowler", l: "Bowlers", icon: ROLE_ICON.bowler! },
  { v: "wicketkeeper", l: "Keepers", icon: ROLE_ICON.wicketkeeper! },
  { v: "all_rounder", l: "All-rounders", icon: ROLE_ICON.all_rounder! },
] as const;
const CATEGORIES: Array<{ value: Category; label: string }> = [
  { value: "overall", label: "Overall" }, { value: "batting", label: "Batting" }, { value: "bowling", label: "Bowling" }, { value: "all_rounder", label: "All-round" }, { value: "rising", label: "Rising" },
];
type InvitePick = { id: string; name: string; image?: string | null; role?: string | null };

export function FindNearbyScreen() {
  return <FindForDay />;
}

/** Find a player: pick the day first; only players who shared availability for that day are listed. */
function FindForDay() {
  const captain = isCaptain(useAuth((s) => s.user));
  const geo = useGeo();
  const from = useSearchFrom(); // the place picked under the logo on home
  const point = geo.pos ?? from.location ?? null;
  const [params, setParams] = useSearchParams();
  const day = params.get("day");
  const [askDay, setAskDay] = useState(!day);
  const [role, setRole] = useState<(typeof ROLES)[number]["v"]>("");
  const [radius, setRadius] = useState<Radius>("10");
  const [sort, setSort] = useState<"distance" | "rating">("distance");
  const [invite, setInvite] = useState<InvitePick | null>(null);
  const nav = useNavigate();
  const oneShort = useOneShort().on && captain;
  const pick = (d: string) => { setParams((cur) => { const n = new URLSearchParams(cur); n.set("day", d); return n; }, { replace: true }); setAskDay(false); };
  return (
    <Page>
      <Header back title="Find a player" kicker="Near you" sub={geo.pos ? `Within ${radius} km of you` : from.mine ? `Within ${radius} km of your area · tap Near me to use where you are` : `Within ${radius} km of ${from.label}`}
        trailing={geo.pos ? null : <Button size="sm" variant="ghost" icon="my_location" loading={geo.state === "asking"} onClick={geo.ask}>Near me</Button>} />
      {oneShort ? (
        <button type="button" onClick={() => nav("/match/players?way=one-short")} className="mt-4 flex min-h-14 w-full items-center gap-3 rounded-2xl border border-[#ab7647] bg-[#fbf1e3] px-4 py-2 text-left">
          <Icon name="bolt" size={22} className="text-[#784519]" />
          <span className="min-w-0 flex-1"><span className="block text-micro uppercase tracking-wider text-[#784519]">One Short?</span><span className="block text-body font-semibold">Type what you need and we find and invite</span></span>
          <Icon name="chevron_right" size={20} className="text-[#784519]" />
        </button>
      ) : null}
      <button type="button" onClick={() => setAskDay(true)} className="mt-4 flex min-h-12 w-full items-center gap-3 rounded-2xl bg-surface px-4 text-left hairline">
        <Icon name="calendar_month" size={22} className="text-accent-deep" />
        <span className="min-w-0 flex-1"><span className="block text-micro uppercase tracking-wider text-muted">Day you need a player</span><span className="block text-body font-semibold">{day ? dayName(day) : "Choose a day"}</span></span>
        <span className="text-small font-semibold text-accent-deep">Change</span>
      </button>
      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {ROLES.map((r) => <Chip key={r.v} icon={r.icon} on={role === r.v} onClick={() => setRole(r.v)}>{r.l}</Chip>)}
      </div>
      <div className="mt-3 flex flex-col gap-3">
        <Segmented label="Radius" value={radius} onChange={setRadius} options={[{ value: "5", label: "5 km" }, { value: "10", label: "10 km" }, { value: "15", label: "15 km" }, { value: "20", label: "20 km" }]} />
        <Segmented label="Sort" value={sort} onChange={setSort} options={[{ value: "distance", label: "Nearest", icon: "near_me" }, { value: "rating", label: "Top rated", icon: "military_tech" }]} />
      </div>
      {day ? <SearchResults q="" role={role} radius={radius} sort={sort} available={false} day={day} pos={point} captain={captain} onInvite={setInvite} onWider={radius === "20" ? undefined : () => setRadius("20")} />
        : <Empty icon="calendar_month" title="Which day do you need a player?" body="Pick a day and we'll show players who have said they're free then." action={<Button onClick={() => setAskDay(true)}>Choose a day</Button>} />}
      <Sheet open={askDay} onClose={() => setAskDay(false)} title="Which day do you need a player?">
        <div className="flex flex-col gap-3 pb-2">
          <DayStrip value={day ?? ""} onChange={pick} days={14} />
          <Muted className="text-small">Only players who shared availability for that day are shown.</Muted>
        </div>
      </Sheet>
      {captain ? <InviteSheet player={invite} onClose={() => setInvite(null)} /> : null}
    </Page>
  );
}

export default function RankingsScreen() {
  const user = useAuth((s) => s.user);
  const captain = isCaptain(user);
  const geo = useGeo();
  const [q, setQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [radius, setRadius] = useState<Radius>("10");
  const [category, setCategory] = useState<Category>("overall");
  const [invite, setInvite] = useState<InvitePick | null>(null);
  const dq = useDeferredValue(q.trim());
  const searching = searchOpen && dq.length > 0;
  return (
    <Page>
      <Header title="Rankings" kicker="Leaderboard"
        trailing={<button type="button" aria-label={searchOpen ? "Close search" : "Search players"} aria-expanded={searchOpen} onClick={() => { setSearchOpen((v) => !v); setQ(""); }} className="grid size-11 place-items-center rounded-full bg-surface hairline text-ink"><Icon name={searchOpen ? "close" : "search"} size={22} /></button>} />
      {searchOpen ? (
        <Reveal>
          <label className="flex h-13 items-center gap-2 rounded-full bg-surface px-4 hairline transition-shadow focus-within:shadow-[inset_0_0_0_2px_var(--accent)]">
            <Icon name="search" size={22} className="text-muted" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players by name" aria-label="Search players by name" enterKeyHint="search" className="h-full min-w-0 flex-1 bg-transparent text-body outline-none" />
          </label>
        </Reveal>
      ) : null}
      {searching ? (
        <>
          <div className="mt-3"><Segmented label="Radius" value={radius} onChange={setRadius} options={[{ value: "5", label: "5 km" }, { value: "10", label: "10 km" }, { value: "15", label: "15 km" }, { value: "20", label: "20 km" }]} /></div>
          <SearchResults q={dq} role="" radius={radius} sort="rating" available={false} pos={geo.pos} captain={captain} onInvite={setInvite} />
        </>
      ) : (
        <Leaderboard category={category} setCategory={setCategory} geo={geo} city={user?.city ?? null} captain={captain} meId={user?.id ?? null} onInvite={setInvite} />
      )}
      {captain ? <InviteSheet player={invite} onClose={() => setInvite(null)} /> : null}
    </Page>
  );
}

/** One line of a ranked list, whichever list it comes from. */
type Row = { id: string; name: string; image?: string | null; role?: string | null; rank: number; figure: string; unit: string; meta: string; movement?: number | null };
/** Rising Stars lists the gain over 30 days; every other board lists the rating. */
const boardFigure = (e: Entry) => (/^gain/i.test(e.rating_label) ? fmtChange(1500, 1500 + e.rating) : fmtRating(e.rating));
const km = (d: number | null | undefined) => (d != null ? `${Math.round(d)} km` : null);
const fromEntry = (e: Entry): Row => ({ id: e.user.id, name: e.user.full_name, image: e.user.profile_image, role: e.primary_role, rank: e.rank, figure: boardFigure(e), unit: /^gain/i.test(e.rating_label) ? "in 30 days" : "rating",
  meta: [e.primary_role ? roleLabel(e.primary_role) : null, e.locality, km(e.distance_km), plural(e.matches, "match", "matches")].filter(Boolean).join(" · "), movement: e.movement });
const fromEst = (e: Est): Row => ({ id: e.user.id, name: e.user.full_name, image: e.user.profile_image, role: e.primary_role, rank: e.rank, figure: e.score.toFixed(1), unit: "of 10",
  meta: [e.primary_role ? roleLabel(e.primary_role) : null, e.locality, km(e.distance_km), e.captains + e.teammates ? plural(e.captains + e.teammates, "vote") : null].filter(Boolean).join(" · ") });

/** A local board with fewer rated players than this is not a ranking yet. */
const MIN_LOCAL = 5;

function Leaderboard({ category, setCategory, geo, city, captain, meId, onInvite }: { category: Category; setCategory: (c: Category) => void; geo: ReturnType<typeof useGeo>; city: string | null; captain: boolean; meId: string | null; onInvite: (p: InvitePick) => void }) {
  const nav = useNavigate();
  const pos = geo.pos;
  const auto: Where = pos ? { kind: "near", km: 20 } : city ? { kind: "city", city } : { kind: "india" };
  const [chosen, setChosen] = useState<Filters | null>(null);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<"verified" | "self" | null>(null);
  const f: Filters = chosen ?? { where: auto, role: "" };
  const board = useQuery({
    queryKey: ["leaderboard", category, f, chosen === null, pos?.lat, pos?.lng],
    queryFn: async () => {
      const get = (w: Where) => {
        const loc = w.kind === "near" ? { scope: `${w.km}km`, lat: pos?.lat, lng: pos?.lng } : w.kind === "city" ? { scope: "city", city: w.city, lat: w.lat, lng: w.lng } : { scope: "national" };
        return api<Board>("/players/leaderboard", { query: { ...loc, category, role: f.role || undefined, page_size: 30 } });
      };
      const first = await get(f.where);
      // too few rated players here to make a ranking (fewer than five): show all of India, unless the player set the filters themselves
      if (chosen === null && f.where.kind !== "india" && first.meta.total + first.estimated_total < MIN_LOCAL) {
        const india = await get({ kind: "india" });
        if (india.meta.total + india.estimated_total > first.meta.total + first.estimated_total) return { ...india, widened: true };
      }
      return { ...first, widened: false };
    },
    placeholderData: keepPreviousData,
  });
  const active = [board.data?.widened ? "All of India" : whereLabel(f.where), f.role ? ROLES.find((r) => r.v === f.role)!.l : null].filter(Boolean) as string[];
  const changed = chosen !== null && (chosen.role !== "" || JSON.stringify(chosen.where) !== JSON.stringify(auto));
  const d = board.data;
  const verified = (d?.data ?? []).map(fromEntry);
  const self = (d?.estimated ?? []).map(fromEst);
  // show the list that has players: verified first, self-rated when no one is verified here yet
  // until a list is picked: the one the viewer is on (a self-rated player lands on the self-rated list), else verified
  const own = d && !d.me && d.estimated_me && self.length ? "self" : "verified";
  const showing = list === "self" && self.length ? "self" : list === "verified" && verified.length ? "verified" : own === "self" ? "self" : verified.length ? "verified" : "self";
  const rows = showing === "verified" ? verified : self;
  const mine: Row | null = d ? (showing === "verified" ? (d.me ? fromEntry(d.me) : null) : d.estimated_me ? fromEst(d.estimated_me) : null) : null;
  const you: { row: Row; verified: boolean; total: number } | null = d ? (d.me ? { row: fromEntry(d.me), verified: true, total: d.meta.total } : d.estimated_me ? { row: fromEst(d.estimated_me), verified: false, total: d.estimated_total } : null) : null;
  const top = rows.length >= 3 ? rows.slice(0, 3) : [];
  const rest = rows.slice(top.length);
  return (
    <div>
      {board.isPending ? <Skeleton className="h-[104px] rounded-card" /> : you ? (
        <button type="button" onClick={() => nav(`/player/${you.row.id}/rating`)} aria-label={`Your rating: ${you.row.figure} ${you.row.unit}, number ${you.row.rank} of ${you.total}`} className="relative block w-full overflow-hidden rounded-card bg-ink p-4 text-left text-bg shadow-card transition-transform active:scale-[0.985]">
          <div aria-hidden className="pointer-events-none absolute -right-8 -top-10 size-36 rounded-full bg-dot/25 blur-2xl" />
          <div className="relative flex items-center gap-3">
            <Avatar src={mediaUrl(you.row.image)} name={you.row.name} size={52} className="ring-2 ring-bg/30" />
            <div className="min-w-0 flex-1">
              <div className="text-micro font-semibold uppercase tracking-[0.16em] opacity-70">Your rating</div>
              <div className="truncate text-lead font-semibold">{you.row.name}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-micro">
                <span className="rounded-full bg-bg/15 px-2 py-0.5 font-semibold">#{you.row.rank} of {you.total}</span>
                <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold", you.verified ? "bg-ok text-white" : "bg-bg/15")}>{you.verified ? <Icon name="verified" size={13} filled /> : null}{you.verified ? "Verified" : "Self-rated"}</span>
              </div>
            </div>
            <div className="text-right"><div className="text-hero leading-none tabular-nums">{you.row.figure}</div><div className="text-micro opacity-70">{you.row.unit}</div></div>
          </div>
        </button>
      ) : d ? (
        <Card className="flex items-center gap-4 p-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="leaderboard" size={24} /></span>
          <span className="min-w-0 flex-1"><span className="block text-lead font-semibold">See where you stand</span><span className="block text-small text-ink-2">Play one over to get your rating.</span></span>
          <Button size="sm" onClick={() => nav("/career")}>Get my rating</Button>
        </Card>
      ) : null}

      <div className="mt-4"><Segmented label="Category" value={category} onChange={setCategory} options={CATEGORIES} /></div>
      <div className="mt-3 flex items-center gap-2">
        <Button size="sm" variant="secondary" icon="tune" onClick={() => setOpen(true)} aria-label="Filters">Filters</Button>
        <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {active.map((a) => <span key={a} className="shrink-0 rounded-full bg-accent-soft px-3 py-1 text-micro font-semibold text-accent-deep">{a}</span>)}
        </div>
        {changed ? <button type="button" className="shrink-0 text-small font-semibold text-ink-2" onClick={() => setChosen(null)}>Clear</button> : null}
      </div>
      <FilterSheet open={open} onClose={() => setOpen(false)} value={f} geo={geo} onApply={(v) => { setChosen(v); setOpen(false); }} />

      {board.isPending ? <div className="mt-4 space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[64px] rounded-card" />)}</div>
        : board.isError ? <Empty icon="cloud_off" title="Couldn't load the leaderboard" body={errorText(board.error)} action={<Button variant="secondary" onClick={() => board.refetch()}>Try again</Button>} />
        : d ? (
          <div className={cx("mt-4", board.isPlaceholderData && "opacity-60 transition-opacity")}>
            <div className="flex items-center justify-between gap-3">
              <Kicker>{d.meta.scope_label}</Kicker>
              <button type="button" onClick={() => nav("/about-ratings")} className="inline-flex min-h-9 items-center gap-1 text-micro font-semibold text-accent-deep"><Icon name="info" size={16} />How ratings work</button>
            </div>
            {verified.length && self.length ? (
              <div className="mt-2"><Segmented label="List" value={showing} onChange={setList} options={[{ value: "verified", label: `Verified · ${d.meta.total}`, icon: "verified" }, { value: "self", label: `Self-rated · ${d.estimated_total}` }]} /></div>
            ) : rows.length ? <Muted className="mt-1 text-small">{showing === "verified" ? plural(d.meta.total, "verified player") : `${plural(d.estimated_total, "self-rated player")} · no verified matches here yet`}{d.meta.includes_demo_data ? " · includes demo data" : ""}</Muted> : null}

            {rows.length === 0 ? (
              <Empty icon="leaderboard" title="No ratings here yet" body={category === "rising" ? "Rising stars need verified matches. Play a game to get on this board." : "Players appear here once they answer the career questions or play verified matches."} action={<Button variant="secondary" onClick={() => nav("/career")}>Get my rating</Button>} />
            ) : (
              <section aria-label={showing === "verified" ? "Verified ranks" : "Not yet verified"}>
                {top.length ? (
                  <div className="mt-4 grid grid-cols-3 items-end gap-2">
                    {[top[1]!, top[0]!, top[2]!].map((r) => (
                      <Card key={r.id} onClick={() => nav(`/player/${r.id}`)} className={cx("flex flex-col items-center gap-1 px-2 text-center", r.rank === 1 ? "bg-gradient-to-b from-accent-soft to-surface pb-4 pt-5" : "py-3")}>
                        <span className={cx("grid place-items-center rounded-full font-bold tabular-nums", r.rank === 1 ? "size-8 bg-accent text-body text-on-accent" : "size-7 bg-surface-2 text-small text-ink-2")}>{r.rank}</span>
                        <Avatar src={mediaUrl(r.image)} name={r.name} size={r.rank === 1 ? 60 : 48} />
                        <span className="line-clamp-1 text-small font-semibold leading-tight">{r.name}{r.id === meId ? <span className="ml-1 text-micro text-accent-deep">you</span> : null}</span>
                        <span className={cx("tabular-nums leading-none text-accent-deep", r.rank === 1 ? "text-display" : "text-title")}>{r.figure}</span>
                        <span className="text-micro text-ink-2">{r.unit}</span>
                      </Card>
                    ))}
                  </div>
                ) : null}
                <Stagger className="mt-3 space-y-2">
                  {rest.map((r) => <Item key={r.id}><RankRow r={r} mine={r.id === meId} captain={captain} onInvite={onInvite} /></Item>)}
                </Stagger>
                {mine && !rows.some((r) => r.id === mine.id) ? <div className="mt-4"><Kicker>You</Kicker><div className="mt-2"><RankRow r={mine} mine captain={false} onInvite={onInvite} /></div></div> : null}
              </section>
            )}
            {d.widened ? <Muted className="mt-3 text-micro">Only a few rated players in {whereLabel(f.where)} so far, so this shows all of India. Use Filters for one city.</Muted> : null}
          </div>
        ) : null}
    </div>
  );
}

function RankRow({ r, mine, captain, onInvite }: { r: Row; mine: boolean; captain: boolean; onInvite: (p: InvitePick) => void }) {
  const nav = useNavigate();
  return (
    <Card onClick={() => nav(`/player/${r.id}`)} className={cx("flex items-center gap-3 px-3 py-2.5", mine && "shadow-[inset_0_0_0_2px_var(--accent)]")}>
      <span className="w-6 text-center text-body font-bold tabular-nums text-ink-2">{r.rank}</span>
      <Avatar src={mediaUrl(r.image)} name={r.name} size={40} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold">{r.name}{mine ? <span className="ml-1.5 text-micro text-accent-deep">you</span> : null}</span>
        <span className="block truncate text-small text-ink-2">{r.meta}</span>
      </span>
      <span className="flex flex-col items-end">
        <span className="text-title font-semibold tabular-nums leading-none">{r.figure}</span>
        {r.movement ? <Movement n={r.movement} /> : <span className="text-micro text-ink-2">{r.unit}</span>}
      </span>
      {captain && !mine ? <button type="button" aria-label={`Invite ${r.name}`} onClick={(ev) => { ev.stopPropagation(); onInvite({ id: r.id, name: r.name, image: r.image, role: r.role }); }} className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="person_add" size={20} /></button> : null}
    </Card>
  );
}

function FilterSheet({ open, onClose, value, geo, onApply }: { open: boolean; onClose: () => void; value: Filters; geo: ReturnType<typeof useGeo>; onApply: (f: Filters) => void }) {
  const [draft, setDraft] = useState<Filters>(value);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) { setWasOpen(open); if (open) setDraft(value); }
  const w = draft.where;
  const option = (on: boolean, icon: string, title: string, sub: string, pick: () => void) => (
    <button type="button" role="radio" aria-checked={on} onClick={pick} className={cx("flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left hairline", on ? "bg-accent-soft" : "bg-surface")}>
      <Icon name={icon} size={22} className={on ? "text-accent-deep" : "text-ink-2"} />
      <span className="min-w-0 flex-1"><span className="block text-body font-semibold">{title}</span><span className="block text-small text-ink-2">{sub}</span></span>
      <Icon name={on ? "radio_button_checked" : "radio_button_unchecked"} size={22} className={on ? "text-accent-deep" : "text-muted"} />
    </button>
  );
  return (
    <Sheet open={open} onClose={onClose} title="Filter leaderboard">
      <div className="space-y-5">
        <section>
          <Kicker>Location</Kicker>
          <div role="radiogroup" aria-label="Location" className="mt-2 space-y-2">
            {option(w.kind === "india", "public", "All of India", "Every rated player", () => setDraft({ ...draft, where: { kind: "india" } }))}
            {option(w.kind === "near", "near_me", "Near me", geo.pos ? "Players who live within a distance of you" : "Uses your phone's location", () => { if (!geo.pos) geo.ask(); setDraft({ ...draft, where: { kind: "near", km: w.kind === "near" ? w.km : 20 } }); })}
            {w.kind === "near" ? (
              geo.pos ? <div className="flex flex-wrap gap-2 pl-2">{KMS.map((km) => <Chip key={km} on={w.km === km} onClick={() => setDraft({ ...draft, where: { kind: "near", km } })}>{km} km</Chip>)}</div>
                : <Muted className="pl-2 text-small">{geo.state === "asking" ? "Asking for your location…" : "Allow location to use this, or pick a city instead."}</Muted>
            ) : null}
            {option(w.kind === "city", "location_city", "A city or area", w.kind === "city" ? w.city : "Search any city in India", () => setDraft({ ...draft, where: w.kind === "city" ? w : { kind: "city", city: "" } }))}
            {w.kind === "city" ? (
              <div className="pl-2">
                <PlaceSearch label="City or area" value={w.city && w.lat != null ? { city: w.city, locality: null, lat: w.lat, lng: w.lng! } : null}
                  onPick={(a) => setDraft({ ...draft, where: a ? { kind: "city", city: a.city, lat: a.lat, lng: a.lng } : { kind: "city", city: "" } })} placeholder="e.g. Noida, Gurugram, Indirapuram" />
              </div>
            ) : null}
          </div>
        </section>
        <section>
          <Kicker>Role</Kicker>
          <div className="mt-2 flex flex-wrap gap-2">
            {ROLES.map((r) => <Chip key={r.v} icon={r.icon} on={draft.role === r.v} onClick={() => setDraft({ ...draft, role: r.v as BoardRole })}>{r.l}</Chip>)}
          </div>
        </section>
        <div className="flex gap-2 pt-1">
          <Button variant="ghost" full onClick={() => setDraft({ where: { kind: "india" }, role: "" })}>Reset</Button>
          <Button full disabled={(w.kind === "city" && !w.city) || (w.kind === "near" && !geo.pos)} onClick={() => onApply(draft)}>Show players</Button>
        </div>
      </div>
    </Sheet>
  );
}

function SearchResults({ q, role, radius, sort, available, day, pos, captain, onInvite, onWider }: { q: string; role: string; radius: Radius; sort: "distance" | "rating"; available: boolean; day?: string; pos: { lat: number; lng: number } | null; captain: boolean; onInvite: (p: InvitePick) => void; onWider?: () => void }) {
  const res = useQuery({
    queryKey: ["players", "nearby", q, role, radius, sort, available, day ?? null, pos?.lat, pos?.lng],
    queryFn: () => api<Nearby[]>("/players/nearby", { query: { q: q || undefined, role: role || undefined, radius_km: Number(radius), sort, available: available || undefined, available_on: day, lat: pos?.lat, lng: pos?.lng } }),
    placeholderData: keepPreviousData,
  });
  if (res.isPending) return <div className="mt-4 space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[84px] rounded-card" />)}</div>;
  if (res.isError) return <Empty icon="cloud_off" title="Search didn't go through" body={errorText(res.error)} action={<Button variant="secondary" onClick={() => res.refetch()}>Try again</Button>} />;
  const list = res.data;
  if (list.length === 0 && day) return <Empty icon="event_busy" title={`No one free on ${dayName(day)} within ${radius} km`} body="Only players who shared availability for that day are listed. Try a wider distance or another day." action={onWider ? <Button onClick={onWider}>Search within 20 km</Button> : undefined} />;
  if (list.length === 0) return <Empty icon="person_search" title={q ? `No one called “${q}” nearby` : "No players match"} body={pos ? `Try a wider radius or a different role.` : "Allow location, or search by name instead."} />;
  return (
    <div className={cx("mt-4", res.isPlaceholderData && "opacity-60 transition-opacity")}>
      <Muted className="text-small">{plural(list.length, "player")} {day ? `free on ${dayName(day)} ` : ""}within {radius} km{pos ? "" : " of your area"}</Muted>
      <Stagger className="mt-2 space-y-2">
        {list.map((p) => <Item key={p.user.id}><PlayerCard p={p} captain={captain} onInvite={onInvite} /></Item>)}
      </Stagger>
    </div>
  );
}

function PlayerCard({ p, captain, onInvite }: { p: Nearby; captain: boolean; onInvite: (p: InvitePick) => void }) {
  const nav = useNavigate();
  const rated = p.verified_matches > 0 && p.rating;
  const meta = [p.primary_role ? roleLabel(p.primary_role) : null, p.distance_km != null && Number.isFinite(p.distance_km) ? `~${Math.max(1, Math.round(p.distance_km))} km` : null, p.locality].filter(Boolean).join(" · ");
  return (
    <Card onClick={() => nav(`/player/${p.user.id}`)} className="flex items-center gap-3 px-3 py-3">
      <Avatar src={mediaUrl(p.user.profile_image)} name={p.user.full_name} size={48} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5"><span className="truncate text-body font-semibold">{p.user.full_name}</span>{p.has_cricheroes ? <Icon name="verified" size={16} filled className="shrink-0 text-accent" /> : null}</span>
        <span className="block truncate text-small text-ink-2">{meta}</span>
        <span className="mt-1 flex flex-wrap items-center gap-1.5">
          {rated ? <RatingPill rating={p.rating!.rating} provisional={p.rating!.provisional} /> : <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-micro text-ink-2">{p.verified_matches ? "Rating pending" : "New"}</span>}
          {p.free_start_at && p.free_end_at ? <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2.5 py-0.5 text-micro font-semibold text-ok"><Icon name="event_available" size={14} />Free {when(p.free_start_at, { hour: "numeric", minute: "2-digit" })} to {when(p.free_end_at, { hour: "numeric", minute: "2-digit" })}</span>
            : p.available_this_week ? <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2.5 py-0.5 text-micro text-ok"><Icon name="event_available" size={14} />Free this week</span> : null}
          {p.teams.length ? <span className="truncate text-micro text-ink-2">{p.teams.slice(0, 2).join(", ")}</span> : null}
        </span>
      </span>
      {captain ? <Button size="sm" variant="secondary" icon="person_add" onClick={(ev) => { ev.stopPropagation(); onInvite({ id: p.user.id, name: p.user.full_name, image: p.user.profile_image, role: p.primary_role }); }}>Invite</Button> : <Icon name="chevron_right" size={22} className="text-muted" />}
    </Card>
  );
}
