/**
 * Players (/players): the rankings. Your own rating and rank sit on top, then the ranked list for the chosen
 * category and area (GET /players/leaderboard): verified ranks from confirmed matches, and a separate self-rated
 * list (career answers + votes) that is never mixed into them. The search icon finds a player by name.
 *
 * Find a player (/find-players): asks which day you need a player, then lists only players who have shared
 * availability for that day within 5 / 10 / 15 / 20 km (GET /players/nearby?available_on=). Captains get "Invite".
 */
import type { S } from "@cm/shared";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useNavigationType, useSearchParams } from "react-router";

import { Wordmark } from "@/components/brand";
import { ChevronDownIcon, PinIcon, SearchIcon } from "@/components/dashboard/icons";
import { DayStrip, dayName } from "@/components/day-strip";
import { CloseIcon, InfoIcon, SlidersIcon } from "@/components/leaderboard/art";
import { CategoryTabs, EmptyCard, PersonalCard, PersonalPrompt, Podium, RankingList, RankingSkeleton, type Row } from "@/components/leaderboard/parts";
import { useSearchFrom } from "@/components/misc-bits";
import { useOneShort } from "@/components/one-short";
import { Item, Page, Stagger } from "@/components/motion";
import { InviteSheet, ROLE_ICON, RatingPill, Sheet, useGeo } from "@/components/player-bits";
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

/** One line of a ranked list. Rising lists the gain over 30 days; every other board lists the rating out of 10. */
const isGain = (e: Entry) => /^gain/i.test(e.rating_label);
const boardFigure = (e: Entry) => (isGain(e) ? fmtChange(1500, 1500 + e.rating) : fmtRating(e.rating));
const km = (d: number | null | undefined) => (d != null ? `${Math.max(1, Math.round(d))} km` : null);
const fromEntry = (e: Entry): Row => ({ id: e.user.id, name: e.user.full_name, image: e.user.profile_image, role: e.primary_role, rank: e.rank, figure: boardFigure(e),
  sub: [e.primary_role ? roleLabel(e.primary_role) : null, km(e.distance_km) ?? e.locality, plural(e.matches, "match", "matches")].filter(Boolean).join(" · "), movement: e.movement });
const fromEst = (e: Est): Row => ({ id: e.user.id, name: e.user.full_name, image: e.user.profile_image, role: e.primary_role, rank: e.rank, figure: e.score.toFixed(1),
  sub: [e.primary_role ? roleLabel(e.primary_role) : null, km(e.distance_km) ?? e.locality].filter(Boolean).join(" · ") || "Self-rated" });

/** A local board with fewer rated players than this is not a ranking yet. */
const MIN_LOCAL = 5;
const PAGE = 50;
const KEEP = "oneshort.rankings";
type Kept = { category: Category; chosen: Filters | null; list: "verified" | "self" | null; y?: number };
const kept = (): Kept | null => { try { return JSON.parse(sessionStorage.getItem(KEEP) ?? "null") as Kept | null; } catch { return null; } };
const keep = (k: Partial<Kept>) => { try { sessionStorage.setItem(KEEP, JSON.stringify({ ...(kept() ?? { category: "overall", chosen: null, list: null }), ...k })); } catch { /* private mode: nothing is kept */ } };

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

const roundBtn = "d-press relative grid size-11 place-items-center rounded-full border border-[var(--d-line)] bg-white text-[var(--d-ink)]";

export default function RankingsScreen() {
  const user = useAuth((s) => s.user);
  const captain = isCaptain(user);
  const meId = user?.id ?? null;
  const geo = useGeo();
  const nav = useNavigate();
  const back = useNavigationType() === "POP";
  const [start] = useState(kept);
  const [category, setCategoryRaw] = useState<Category>(start?.category ?? "overall");
  const [chosen, setChosenRaw] = useState<Filters | null>(start?.chosen ?? null);
  const [list, setListRaw] = useState<"verified" | "self" | null>(start?.list ?? null);
  const [q, setQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [invite, setInvite] = useState<InvitePick | null>(null);
  const dq = useDebounced(q.trim(), 250);
  const searching = searchOpen && dq.length > 0;
  // the choices survive a visit to a player's profile and back
  const setCategory = (c: Category) => { setCategoryRaw(c); keep({ category: c }); };
  const setChosen = (c: Filters | null) => { setChosenRaw(c); keep({ chosen: c }); };
  const setList = (l: "verified" | "self") => { setListRaw(l); keep({ list: l }); };

  const pos = geo.pos;
  const city = user?.city ?? null;
  const auto: Where = pos ? { kind: "near", km: 20 } : city ? { kind: "city", city } : { kind: "india" };
  const f: Filters = chosen ?? { where: auto, role: "" };
  const board = useInfiniteQuery({
    queryKey: ["leaderboard", category, f, chosen === null, pos?.lat, pos?.lng],
    initialPageParam: { page: 1, india: false },
    queryFn: async ({ pageParam }) => {
      const get = (w: Where) => {
        const loc = w.kind === "near" ? { scope: `${w.km}km`, lat: pos?.lat, lng: pos?.lng } : w.kind === "city" ? { scope: "city", city: w.city, lat: w.lat, lng: w.lng } : { scope: "national" };
        return api<Board>("/players/leaderboard", { query: { ...loc, category, role: f.role || undefined, page: pageParam.page, page_size: PAGE } });
      };
      if (pageParam.india) return { ...(await get({ kind: "india" })), widened: true };
      const first = await get(f.where);
      // too few rated players here to make a ranking (fewer than five): show all of India, unless the player set the filters themselves
      if (pageParam.page === 1 && chosen === null && f.where.kind !== "india" && first.meta.total + first.estimated_total < MIN_LOCAL) {
        const india = await get({ kind: "india" });
        if (india.meta.total + india.estimated_total > first.meta.total + first.estimated_total) return { ...india, widened: true };
      }
      return { ...first, widened: false };
    },
    // both lists are cut in the same fixed order on the server, so a later page never repeats or skips a rank
    getNextPageParam: (last, pages) => (last.meta.has_next || pages.reduce((n, p) => n + (p.estimated ?? []).length, 0) < (last.estimated_total ?? 0)) && (last.data.length || (last.estimated ?? []).length) ? { page: pages.length + 1, india: pages[0]!.widened } : undefined,
    placeholderData: keepPreviousData,
  });
  const home = useQuery({ queryKey: ["home"], queryFn: () => api<S<"HomeOut">>("/home") });

  const pages = board.data?.pages;
  const d = pages?.[0];
  const verified = (pages ?? []).flatMap((p) => p.data).map(fromEntry);
  const self = (pages ?? []).flatMap((p) => p.estimated ?? []).map(fromEst);
  // show the list the viewer is on (a self-rated player lands on the self-rated list), else the one that has players
  const own = d && !d.me && d.estimated_me && self.length ? "self" : "verified";
  const showing = list === "self" && self.length ? "self" : list === "verified" && verified.length ? "verified" : own === "self" ? "self" : verified.length ? "verified" : "self";
  const rows = showing === "verified" ? verified : self;
  const total = d ? (showing === "verified" ? d.meta.total : d.estimated_total) : 0;
  const gain = category === "rising";
  const you = d ? (d.me ? { row: fromEntry(d.me), verified: true, total: d.meta.total, unit: gain ? "in 30 days" : "/ 10" } : d.estimated_me ? { row: fromEst(d.estimated_me), verified: false, total: d.estimated_total, unit: "/ 10" } : null) : null;
  const widened = !!d?.widened;
  const area = widened ? "All of India" : f.where.kind === "india" ? "All of India" : f.where.kind === "city" ? f.where.city : `${pos ? "Near me" : city ?? "My area"} · ${f.where.km} km`;
  const roleName = f.role ? ROLES.find((r) => r.v === f.role)!.l : null;
  const changed = (chosen !== null && JSON.stringify(chosen.where) !== JSON.stringify(auto) ? 1 : 0) + (f.role ? 1 : 0);
  const more = showing === "verified" ? !!pages?.[pages.length - 1]?.meta.has_next : self.length < (d?.estimated_total ?? 0);
  const found = searching ? rows.filter((r) => r.name.toLowerCase().includes(dq.toLowerCase())) : rows;
  const top = !searching && rows.length >= 3 ? rows.slice(0, 3) : [];
  const rest = searching ? found : rows.slice(top.length);
  const open = (r: Row) => nav(r.id === meId ? `/player/${r.id}/rating` : `/player/${r.id}`);
  const wider = () => {
    const w = f.where;
    if (w.kind === "near") { const next = KMS.find((k) => k > w.km); setChosen({ ...f, where: next ? { kind: "near", km: next } : { kind: "india" } }); } else setChosen({ ...f, where: { kind: "india" } });
  };

  // back from a profile: return to the row the player left from
  const ready = !!d;
  useEffect(() => {
    if (!ready) return;
    if (back && start?.y) window.scrollTo(0, start.y);
    let t = 0;
    const onScroll = () => { window.clearTimeout(t); t = window.setTimeout(() => keep({ y: window.scrollY }), 150); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.clearTimeout(t); window.removeEventListener("scroll", onScroll); };
  }, [ready, back, start]);

  return (
    <Page className="dash font-ui">
      <header className="flex items-start justify-between gap-3 pt-2">
        <div className="min-w-0">
          <Wordmark size={24} className="d-serif !gap-2 !text-[var(--d-ink)]" />
          <h1 className="d-h1 mt-2">Rankings</h1>
        </div>
        <div className="flex shrink-0 gap-2.5 pt-1">
          <button type="button" aria-label={searchOpen ? "Close search" : "Search players"} aria-expanded={searchOpen} onClick={() => { setSearchOpen((v) => !v); setQ(""); }} className={roundBtn}>{searchOpen ? <CloseIcon size={22} /> : <SearchIcon size={22} />}</button>
          <button type="button" aria-label={changed ? `Filters, ${changed} on` : "Filters"} aria-haspopup="dialog" onClick={() => setFiltersOpen(true)} className={roundBtn}>
            <SlidersIcon size={22} />
            {changed ? <span data-testid="filter-count" className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--d-action)] px-1.5 text-[11px] font-bold leading-none text-white ring-2 ring-bg">{changed}</span> : null}
          </button>
        </div>
      </header>

      {searchOpen ? (
        <label className="mt-3 flex h-12 items-center gap-2 rounded-full border border-[var(--d-line)] bg-white pl-4 pr-1 focus-within:border-[var(--d-green)]">
          <SearchIcon size={20} className="shrink-0 text-[var(--d-ink-2)]" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players by name" aria-label="Search players by name" enterKeyHint="search" className="h-full min-w-0 flex-1 bg-transparent text-[1rem] outline-none" />
          {q ? <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="grid size-11 shrink-0 place-items-center text-[var(--d-ink-2)]"><CloseIcon size={18} /></button> : null}
        </label>
      ) : (
        <div className="mt-4">
          {!d ? (board.isError ? null : <Skeleton className="h-[112px] !rounded-2xl" />)
            : you ? <PersonalCard you={you} onOpen={() => nav(`/player/${you.row.id}/rating`)} />
            : home.data?.career_prompt ? <PersonalPrompt title="Discover your cricket rating" body="Play one over about your game and see where you stand." action="Complete your assessment" onAction={() => nav("/career")} />
            : home.data ? <PersonalPrompt title="You're not on this list" body={gain ? "Rising lists players whose verified rating went up in the last 30 days." : `This list covers ${area}${roleName ? `, ${roleName.toLowerCase()} only` : ""}. Change the area to see your rank.`}
                action={gain ? "See overall" : "Change area"} onAction={() => (gain ? setCategory("overall") : setFiltersOpen(true))} />
            : null}
        </div>
      )}

      <div className="sticky top-0 z-20 -mx-4 mt-3 bg-bg/95 px-4 pb-2 pt-2 backdrop-blur-md">
        <CategoryTabs value={category} onChange={setCategory} options={CATEGORIES} />
        <div className="mt-2 flex items-center justify-between gap-x-3">
          <button type="button" aria-label={`Area: ${area}. Change`} aria-haspopup="dialog" onClick={() => setFiltersOpen(true)} className="d-press flex h-11 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-[var(--d-line)] bg-white pl-3 pr-2.5 text-[0.9375rem] font-medium">
            <PinIcon size={18} className="shrink-0 text-[var(--d-action)]" /><span className="truncate">{area}</span><ChevronDownIcon size={16} className="shrink-0" />
          </button>
          <button type="button" aria-label="How ratings work" aria-haspopup="dialog" onClick={() => setAboutOpen(true)} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-[0.9375rem] font-semibold text-[var(--d-action)]"><InfoIcon size={20} /><span className="max-[349px]:hidden">How ratings work</span><span className="hidden max-[349px]:inline">Ratings</span></button>
        </div>
      </div>

      {!d ? (board.isError ? <div className="mt-2"><EmptyCard title="Couldn't load the rankings" body={errorText(board.error)}><button type="button" className="d-btn !w-auto" onClick={() => void board.refetch()}>Try again</button><button type="button" className="d-btn-2 px-4" onClick={() => setFiltersOpen(true)}>Change area</button></EmptyCard></div> : <div className="mt-2"><RankingSkeleton /></div>)
        : (
          <div className={cx("mt-1", board.isPlaceholderData && "opacity-60 transition-opacity")}>
            {d.meta.total && d.estimated_total ? (
              <div role="tablist" aria-label="List" className="mb-2 flex gap-1 rounded-full bg-[var(--d-track)] p-1">
                {([["verified", `Verified · ${d.meta.total}`], ["self", `Self-rated · ${d.estimated_total}`]] as const).map(([v, l]) => (
                  <button key={v} type="button" role="tab" aria-selected={showing === v} onClick={() => setList(v)} className={cx("h-9 flex-1 rounded-full text-[0.875rem] font-semibold transition-colors", showing === v ? "bg-white text-[var(--d-ink)]" : "text-[var(--d-ink-2)]")}>{l}</button>
                ))}
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-3 px-0.5">
              <p data-testid="board-summary" className="min-w-0 text-[0.875rem] text-[var(--d-ink-2)]">
                {rows.length === 0 ? area
                  : showing === "verified" ? `${plural(d.meta.total, "verified player")}${d.estimated_total ? "" : " · Confirmed matches only"}`
                  : `${plural(d.estimated_total, "self-rated player")}${d.meta.total ? " · Not verified" : " · No verified matches"}`}
                {roleName ? <> · <span>{roleName}</span></> : null}
                {d.meta.includes_demo_data ? " · includes demo data" : ""}
              </p>
              {changed ? <button type="button" onClick={() => setChosen(null)} className="-my-2 inline-flex min-h-11 shrink-0 items-center text-[0.875rem] font-semibold text-[var(--d-action)]" aria-label="Clear filters">Clear</button> : null}
            </div>

            <div className="mt-3">
              {rows.length === 0 ? (
                <EmptyCard title={gain ? "No rising players here yet" : "No ranked players nearby"} body={gain ? "Rising needs verified matches in the last 30 days." : f.where.kind === "india" ? "Players appear here once they answer the career questions or play verified matches." : "Try a wider area."}>
                  {gain ? <button type="button" className="d-btn !w-auto" onClick={() => setCategory("overall")}>See overall</button>
                    : f.where.kind !== "india" ? <button type="button" className="d-btn !w-auto" onClick={wider}>{f.where.kind === "near" ? "Expand search radius" : "Show all of India"}</button> : null}
                  {home.data?.career_prompt ? <button type="button" className="d-btn-2 px-4" onClick={() => nav("/career")}>Get my rating</button> : null}
                </EmptyCard>
              ) : searching && found.length === 0 ? (
                <EmptyCard title={`No one called “${dq}” on this list`} body={more ? "Only the players loaded so far are searched. Close search and use Show more to load the rest." : "Check the spelling, or try another area."} />
              ) : (
                <>
                  {top.length ? <div className="mb-3"><Podium top={top} meId={meId} onOpen={open} /></div> : null}
                  {rest.length ? <RankingList rows={rest} meId={meId} meNote={showing === "verified" ? "Verified" : "Self-rated"} invite={captain} unit={gain && showing === "verified" ? "Gain · 30 days" : "Rating / 10"}
                    label={showing === "verified" ? "Verified ranks" : "Not yet verified"} onOpen={open} onInvite={(r) => setInvite({ id: r.id, name: r.name, image: r.image, role: r.role })} /> : null}
                  {!searching && more ? <button type="button" disabled={board.isFetchingNextPage} onClick={() => void board.fetchNextPage()} className="d-btn-2 mt-3 w-full">{board.isFetchingNextPage ? "Loading…" : `Show more players (${rows.length} of ${total})`}</button> : null}
                </>
              )}
            </div>
            {searching && dq.length >= 2 ? (
              <section aria-label="More players near you" className="mt-6">
                <h2 className="d-h2">More players near you</h2>
                <p className="d-sub mt-1">Found by name within 20 km, ranked or not.</p>
                <SearchResults q={dq} role="" radius="20" sort="rating" available={false} pos={pos} captain={captain} onInvite={setInvite} />
              </section>
            ) : null}
            {widened ? <p className="mt-3 text-[0.8125rem] text-[var(--d-ink-2)]">Only a few rated players in {whereLabel(f.where)} so far, so this shows all of India. Use Filters for one city.</p> : null}
          </div>
        )}

      <FilterSheet open={filtersOpen} onClose={() => setFiltersOpen(false)} value={f} geo={geo} onApply={(v) => { setChosen(v); setFiltersOpen(false); }} onReset={() => { setChosen(null); setFiltersOpen(false); }} />
      <AboutSheet open={aboutOpen} onClose={() => setAboutOpen(false)} onGuide={() => nav("/about-ratings")} />
      {captain ? <InviteSheet player={invite} onClose={() => setInvite(null)} /> : null}
    </Page>
  );
}

/** How the numbers on this screen are made, from the rules the server actually applies. */
const ABOUT: Array<[string, string]> = [
  ["One rating out of 10", "5.5 is a typical club player. The number blends your own career answers, scores from captains and teammates, and verified matches."],
  ["Self-rated", "From the career questions you answered, plus any scores captains and teammates gave you. A captain counts twice as much as your own numbers; teammates together are capped. It is an estimate, not match performance."],
  ["Verified", "From results the opposing captain confirmed. Batting, bowling, fielding and match impact are rated separately and blended by your playing role, with more credit against stronger teams."],
  ["Batting, Bowling, All-round", "Batting looks at runs, strike rate, share of the team total and boundaries. Bowling looks at wickets and economy. All-round needs both, and rewards being good at both rather than great at one."],
  ["Rising", "Players whose verified rating went up most in the last 30 days."],
  ["Who is listed", "Verified ranks need at least one confirmed match. Self-rated players are listed separately and are never mixed into verified ranks."],
  ["Area", "Only players whose home area is inside the area you choose are ranked, so your rank changes with the area. Distances are approximate."],
  ["Equal ratings", "Ratings are shown to one decimal place but ranked on the exact figure, so two players can show the same number. Verified ranks are ordered by a cautious figure (rating minus twice its uncertainty), then by more confirmed matches. Any tie left is settled in a fixed order that never changes between visits."],
  ["When it changes", "Verified ratings change when a result is confirmed. Self-rated numbers change when you update your answers or someone rates you."],
];
function AboutSheet({ open, onClose, onGuide }: { open: boolean; onClose: () => void; onGuide: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="How ratings work">
      <dl className="font-ui space-y-4 pb-1">
        {ABOUT.map(([h, b]) => <div key={h}><dt className="text-[1rem] font-semibold text-ink">{h}</dt><dd className="mt-0.5 text-[0.9375rem] leading-snug text-ink-2">{b}</dd></div>)}
      </dl>
      <div className="mt-4"><Button variant="secondary" full onClick={onGuide}>Read the full guide</Button></div>
    </Sheet>
  );
}

function FilterSheet({ open, onClose, value, geo, onApply, onReset }: { open: boolean; onClose: () => void; value: Filters; geo: ReturnType<typeof useGeo>; onApply: (f: Filters) => void; onReset: () => void }) {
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
    <Sheet open={open} onClose={onClose} title="Area and filters">
      <div className="space-y-5">
        <section>
          <Kicker>Location</Kicker>
          <div role="radiogroup" aria-label="Location" className="mt-2 space-y-2">
            {option(w.kind === "india", "public", "All of India", "Every rated player", () => setDraft({ ...draft, where: { kind: "india" } }))}
            {option(w.kind === "near", "near_me", "Near me", geo.pos ? "Players who live within a distance of you" : "Players who live within a distance of your home area", () => setDraft({ ...draft, where: { kind: "near", km: w.kind === "near" ? w.km : 20 } }))}
            {w.kind === "near" ? (
              <div className="pl-2">
                <div role="radiogroup" aria-label="Distance" className="flex flex-wrap gap-2">{KMS.map((km) => <Chip key={km} on={w.km === km} onClick={() => setDraft({ ...draft, where: { kind: "near", km } })}>{km} km</Chip>)}</div>
                {geo.pos ? null : geo.state === "denied" ? <Muted className="mt-2 text-small">Location is off for this site, so distance is measured from your home area. You can also pick a city below.</Muted>
                  : <button type="button" onClick={geo.ask} className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-small font-semibold text-accent-deep"><Icon name="my_location" size={18} />{geo.state === "asking" ? "Asking for your location…" : "Use where I am now instead"}</button>}
              </div>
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
          <Button variant="ghost" full onClick={onReset}>Reset filters</Button>
          <Button full disabled={w.kind === "city" && !w.city} onClick={() => onApply(draft)}>Apply filters</Button>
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
