/**
 * Create a match: format → venue → date & time → review, then POST /matches and open the match.
 * Same payload as mobile/src/app/match/new.tsx. Venue search hits GET /venues (nearby if the browser
 * shares a location); a map suggestion is stored as a ground via POST /venues/resolve on pick.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { CATEGORIES, type Category, FORMATS, type Format, type Match } from "@/components/match-bits";
import { Page } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Card, Chip, Empty, Field, Icon, Kicker, Muted, Skeleton, Switch, cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { when } from "@/lib/format";

type Venue = S<"VenueSearchOut">;
type Team = S<"TeamOut">;
const STEPS = ["Format", "Venue", "When", "Review"];

/** Today in IST plus `plusDays`, as yyyy-mm-dd for the date input. */
function istDate(plusDays: number) {
  const d = new Date(Date.now() + plusDays * 86_400_000 + 5.5 * 3_600_000);
  return d.toISOString().slice(0, 10);
}

function useBrowserLocation() {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    if (!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition((p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude }), () => setPos(null), { maximumAge: 600_000, timeout: 8000 });
  }, []);
  return pos;
}

export default function NewMatchScreen() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const teams = useQuery({ queryKey: ["dashboard"], queryFn: () => api<S<"DashboardOut">>("/dashboard") });
  const managed = (teams.data?.my_teams ?? []).filter((t: Team) => t.can_manage);
  const [teamId, setTeamId] = useState<string | null>(params.get("team"));
  const team = managed.find((t) => t.id === (teamId ?? managed[0]?.id)) ?? managed[0];
  const pos = useBrowserLocation();

  const [step, setStep] = useState(0);
  const [format, setFormat] = useState<Format>("T20");
  const [category, setCategory] = useState<Category>("friendly");
  const [squad, setSquad] = useState(11);
  const [outside, setOutside] = useState(false);
  const [venue, setVenue] = useState<Venue | null>(null);
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [resolving, setResolving] = useState(false);
  const [date, setDate] = useState(istDate(3));
  const [time, setTime] = useState("07:00");
  const [title, setTitle] = useState("");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const venues = useQuery({
    queryKey: ["grounds", dq, pos?.lat, pos?.lng],
    queryFn: () => api<Venue[]>("/venues", { query: { lat: pos?.lat, lng: pos?.lng, q: dq || undefined } }),
    placeholderData: (prev) => prev, enabled: step === 1,
  });
  const pick = async (v: Venue) => {
    setErr(null); setVenue(v);
    if (v.id) return;
    setResolving(true);
    try { setVenue(await api<Venue>("/venues/resolve", { method: "POST", body: { name: v.name, address: v.address, area: v.area, city: v.city, lat: v.lat, lng: v.lng, source: v.source, place_id: v.place_id } })); }
    catch (e) { setVenue(null); setErr(errorText(e)); }
    finally { setResolving(false); }
  };
  const picked = (v: Venue) => !!venue && (v.place_id ? venue.place_id === v.place_id : !!v.id && venue.id === v.id);

  const hours = FORMATS.find((f) => f.v === format)!.hours;
  const startIso = `${date}T${time}:00+05:30`;
  const defaultTitle = `${format === "OTHER" ? "Practice" : format} match at ${venue?.name ?? "the ground"}`;
  const create = useMutation({
    mutationFn: () => {
      const start = new Date(startIso);
      const body: S<"MatchIn"> = {
        team_id: team!.id, title: title.trim() || defaultTitle, description: null,
        venue: { venue_id: venue!.id, name: venue!.name, address: venue!.address, area: venue!.area, city: venue!.city },
        location: { lat: venue!.lat, lng: venue!.lng }, start_at: start.toISOString(), end_at: new Date(start.getTime() + hours * 3_600_000).toISOString(),
        timezone: "Asia/Kolkata", format, category, squad_capacity: squad, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
        estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true, open_to_outside: outside,
      };
      return api<Match>("/matches", { method: "POST", body });
    },
    // came here from "One Short?" to create the match first: go back to the request, which was kept
    onSuccess: (m) => nav(new URLSearchParams(location.search).get("then") === "one-short" ? `/match/${m.id}/players?way=one-short` : `/match/${m.id}`, { replace: true }),
    onError: (e) => setErr(errorText(e)),
  });

  if (teams.isPending) return <Page><Header title="Create a match" back /><Skeleton className="h-40 rounded-card" /></Page>;
  if (!team) return <Page><Header title="Create a match" back /><Empty icon="groups" title="Create a team first" body="Matches are organised by a team captain." action={<Button icon="add" onClick={() => nav("/team/new", { replace: true })}>Create a team</Button>} /></Page>;

  const future = new Date(startIso).getTime() > Date.now();
  const canNext = step === 0 ? true : step === 1 ? !!venue?.id && !resolving : step === 2 ? !!date && !!time && future : true;
  const nextLabel = ["Next: Venue", "Next: Date & time", "Next: Review", "Create match"][step]!;
  const next = () => { setErr(null); if (step < 3) setStep(step + 1); else create.mutate(); };

  return (
    <Page className="pb-32">
      <Header title="Create a match" kicker={team.team_name} back />
      <ol className="mb-6 flex items-center gap-2" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 flex-col gap-1.5">
            <div className={cx("h-1 rounded-full transition-colors", i <= step ? "bg-accent" : "bg-line")} />
            <span className={cx("text-micro", i === step ? "text-ink font-semibold" : "text-muted")} aria-current={i === step ? "step" : undefined}>{s}</span>
          </li>
        ))}
      </ol>

      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -18 }} transition={{ duration: 0.28 }} className="flex flex-col gap-5">
          {step === 0 ? (
            <>
              <h2 className="text-display">Choose a format</h2>
              <div className="flex flex-wrap gap-2">{FORMATS.map((f) => <Chip key={f.v} on={format === f.v} onClick={() => setFormat(f.v)}>{f.l}</Chip>)}</div>
              <Kicker>Match type</Kicker>
              <div className="flex flex-wrap gap-2">{CATEGORIES.map((c) => <Chip key={c.v} on={category === c.v} onClick={() => setCategory(c.v)}>{c.l}</Chip>)}</div>
              <Card className="flex items-center justify-between">
                <div><div className="text-body font-semibold">Player slots</div><Muted>Including you</Muted></div>
                <div className="flex items-center gap-3">
                  <Button size="sm" variant="secondary" icon="remove" aria-label="Fewer slots" disabled={squad <= 2} onClick={() => setSquad(squad - 1)} />
                  <span className="w-8 text-center text-title tabular-nums" aria-live="polite">{squad}</span>
                  <Button size="sm" variant="secondary" icon="add" aria-label="More slots" disabled={squad >= 22} onClick={() => setSquad(squad + 1)} />
                </div>
              </Card>
              <Card className="flex items-center justify-between gap-3">
                <div className="min-w-0"><label htmlFor="new-look-outside" className="text-body font-semibold">Look for players from outside</label><Muted>Players nearby see your team as looking while spots are open. You can switch it off later.</Muted></div>
                <Switch id="new-look-outside" label="Look for players from outside" checked={outside} onChange={setOutside} />
              </Card>
              {managed.length > 1 ? (
                <>
                  <Kicker>Team</Kicker>
                  <div className="flex flex-wrap gap-2">{managed.map((t) => <Chip key={t.id} on={t.id === team.id} onClick={() => setTeamId(t.id)}>{t.team_name}</Chip>)}</div>
                </>
              ) : null}
            </>
          ) : step === 1 ? (
            <>
              <h2 className="text-display">Select a venue</h2>
              <Field label="Search grounds" leading="search" placeholder="Name, area or city" value={q} onChange={(e) => setQ(e.target.value)} autoFocus
                hint={pos ? "Nearest grounds first." : "Allow location to see grounds near you."} />
              {venues.isPending ? <div className="flex flex-col gap-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-2xl" />)}</div>
                : !venues.data?.length ? <Empty icon="location_off" title={dq ? `No ground matches "${dq}"` : "No grounds found"} body={dq ? "Try the area name, or clear the search." : "Type a ground, area or city to search."} />
                : (
                  <ul role="radiogroup" aria-label="Grounds" className="overflow-hidden rounded-card bg-surface hairline">
                    {venues.data.map((v, i) => {
                      const on = picked(v);
                      const fromMap = v.source !== "oneshort";
                      const first = fromMap && (i === 0 || venues.data![i - 1]?.source === "oneshort");
                      return (
                        <li key={v.place_id ?? v.id ?? `${v.name}-${i}`}>
                          {first ? <div className="bg-surface-2 px-4 pb-1 pt-3 text-micro text-muted">From the map</div> : null}
                          <button type="button" role="radio" aria-checked={on} onClick={() => void pick(v)}
                            className={cx("flex w-full items-center gap-3 px-4 py-3 text-left transition-colors", i && !first ? "border-t border-line" : "", on ? "bg-accent-soft" : "hover:bg-surface-2")}>
                            <Icon name={fromMap ? "explore" : "stadium"} size={20} className={on ? "text-accent-deep" : "text-muted"} />
                            <span className="min-w-0 flex-1">
                              <span className={cx("block truncate text-body", on ? "text-accent-deep font-semibold" : "")}>{v.name}</span>
                              <span className="block truncate text-micro text-muted">{v.area}, {v.city}{v.distance_km != null ? ` · ~${Math.round(v.distance_km)} km` : ""}</span>
                            </span>
                            {on ? <Icon name={resolving ? "progress_activity" : "check_circle"} size={22} filled className={cx("text-accent", resolving && "animate-spin")} /> : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
            </>
          ) : step === 2 ? (
            <>
              <h2 className="text-display">Date & time</h2>
              <Field label="Date" type="date" leading="event" value={date} min={istDate(0)} onChange={(e) => setDate(e.target.value)} />
              <Field label="Start time" type="time" leading="schedule" value={time} onChange={(e) => setTime(e.target.value)} hint={`${hours} hour${hours === 1 ? "" : "s"} for a ${format === "OTHER" ? "practice" : format} game · India time`}
                error={date && time && !future ? "Pick a time in the future" : null} />
              <Field label="Title (optional)" leading="title" placeholder={defaultTitle} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
            </>
          ) : (
            <>
              <h2 className="text-display">Review</h2>
              <Card className="flex flex-col divide-y divide-line">
                {[
                  ["Match", title.trim() || defaultTitle], ["Team", team.team_name], ["Format", `${FORMATS.find((f) => f.v === format)!.l} · ${CATEGORIES.find((c) => c.v === category)!.l}`],
                  ["Players", `${squad} slots`], ["Venue", venue ? `${venue.name}, ${venue.area}` : "—"], ["When", when(startIso, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })],
                ].map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5 text-small first:pt-0 last:pb-0"><span className="text-muted">{k}</span><span className="text-right font-semibold">{v}</span></div>)}
              </Card>
              <Muted>The match opens for players straight away. You can set the fee split and roles after creating it.</Muted>
            </>
          )}
        </motion.div>
      </AnimatePresence>

      {err ? <p role="alert" className="mt-4 rounded-2xl bg-bad-soft px-4 py-3 text-small text-bad">{err}</p> : null}

      <div className="fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-xl gap-2 bg-bg/90 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        {step > 0 ? <Button variant="secondary" icon="arrow_back" aria-label="Previous step" onClick={() => { setErr(null); setStep(step - 1); }} /> : null}
        <Button full size="lg" disabled={!canNext} loading={create.isPending} trailing={step < 3 ? "arrow_forward" : undefined} onClick={next}>{nextLabel}</Button>
      </div>
    </Page>
  );
}
