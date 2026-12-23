/**
 * Find a game: asks which day you want to play, then lists games starting that day whose captain still needs
 * players, within 5, 10, 15 or 20 km. Searches from where you play (your profile area) unless you pick another area.
 * Shows only host-supplied facts; the per-head amount is labelled "est." and a request is never shown as a reserved slot.
 */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { DayStrip, dayName } from "@/components/day-strip";
import { DateBlock, formatLabel } from "@/components/match-bits";
import { Badge, Failed, Loading, LocationSheet, Pill, PillRow, PlaceLine, useSearchFrom } from "@/components/misc-bits";
import { Item, Page, Reveal, Stagger } from "@/components/motion";
import { Sheet } from "@/components/player-bits";
import { Header } from "@/components/shell";
import { Button, Card, Empty, Icon } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";
import { roleLabel, rupees, when as fmt } from "@/lib/format";

type Opp = S<"OpportunityOut">;
const KMS = [5, 10, 15, 20] as const;
type Km = (typeof KMS)[number];

/** Games starting on `day` (India time); today only from now on. "any" = every upcoming game. */
function windowFor(day: string): { start_at?: string; starts_before?: string } {
  if (day === "any") return {};
  const start = new Date(`${day}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 24 * 3600_000);
  return { start_at: new Date(Math.max(start.getTime(), Date.now())).toISOString(), starts_before: end.toISOString() };
}

export default function QuickMatchScreen() {
  const nav = useNavigate();
  const captain = isCaptain(useAuth((s) => s.user));
  const from = useSearchFrom(); // the place picked under the logo, or the player's own area
  const [params, setParams] = useSearchParams();
  const day = params.get("day");
  const km = (KMS as readonly number[]).includes(Number(params.get("km"))) ? (Number(params.get("km")) as Km) : 10;
  const set = (p: { day?: string; km?: Km }) => setParams((cur) => { const n = new URLSearchParams(cur); if (p.day) n.set("day", p.day); if (p.km) n.set("km", String(p.km)); return n; }, { replace: true });
  const [askDay, setAskDay] = useState(!day);
  const [locOpen, setLocOpen] = useState(false);
  const q = useQuery({
    enabled: !!day,
    queryKey: ["find-game", day, km, from.location ?? "mine"],
    queryFn: () => api<{ data: Opp[] }>("/discovery/teams", { method: "POST", body: { radius_km: km, page_size: 50, ...(from.location ? { location: from.location } : {}), ...windowFor(day ?? "any") } }),
  });
  const rows = (q.data?.data ?? []).filter((o) => o.vacancies > 0).sort((a, b) => +new Date(a.start_at) - +new Date(b.start_at) || a.approx_distance_km - b.approx_distance_km);
  const needPlace = q.error instanceof ApiError && q.error.code === "LOCATION_REQUIRED";
  const dayText = day === "any" ? "any day" : day ? dayName(day) : "";
  return (
    <Page>
      <Header back kicker="Find a game" title="Games that need players" />
      <Reveal>
        <div className="relative mb-5 overflow-hidden rounded-card hairline">
          <img src="/images/street-india.jpg" alt="" className="h-32 w-full object-cover" />
          <div className="absolute inset-0 bg-ink/45" />
          <div className="absolute inset-x-0 bottom-0 p-4 text-bg">
            <div className="text-title leading-tight">Your next game could be around the corner</div>
            <div className="text-small opacity-90">Captains short of players, within {km} km</div>
          </div>
        </div>
      </Reveal>
      <div className="flex flex-col gap-3">
        <button type="button" onClick={() => setAskDay(true)} className="flex min-h-12 items-center gap-3 rounded-2xl bg-surface px-4 text-left hairline">
          <Icon name="calendar_month" size={22} className="text-accent-deep" />
          <span className="min-w-0 flex-1"><span className="block text-micro uppercase tracking-wider text-muted">Day you want to play</span><span className="block text-body font-semibold">{day ? (day === "any" ? "Any day" : dayName(day)) : "Choose a day"}</span></span>
          <span className="text-small font-semibold text-accent-deep">Change</span>
        </button>
        <PlaceLine text={`${from.label} · ${km} km`} onClick={() => setLocOpen(true)} />
        <PillRow>
          {KMS.map((r) => <Pill key={r} on={km === r} onClick={() => set({ km: r })}>{r} km</Pill>)}
        </PillRow>
        {!day ? (
          <Empty icon="calendar_month" title="Which day do you want to play?" body="Pick a day and we'll show games near you that still need players." action={<Button onClick={() => setAskDay(true)}>Choose a day</Button>} />
        ) : q.isPending ? <Loading rows={4} /> : needPlace ? (
          <Empty icon="pin_drop" title="Where do you play?" body="Pick your area so we can find games near you." action={<Button onClick={() => setLocOpen(true)}>Pick an area</Button>} />
        ) : q.isError ? <Failed error={q.error} onRetry={() => void q.refetch()} /> : !rows.length ? (
          <Empty icon="travel_explore" title={`No games ${day === "any" ? "coming up" : `on ${dayText}`} within ${km} km`}
            body={captain ? "Try a wider distance or another day, or start your own match and invite players." : "Try a wider distance or another day. Sharing your availability lets captains find you."}
            action={
              <div className="flex flex-col items-center gap-2">
                {km < 20 ? <Button onClick={() => set({ km: 20 })}>Search within 20 km</Button> : null}
                <Button variant="secondary" onClick={() => nav(captain ? "/match/new" : "/availability")}>{captain ? "Create a match" : "Share availability"}</Button>
              </div>
            } />
        ) : (
          <>
            <p className="text-small text-muted">{rows.length} game{rows.length === 1 ? "" : "s"} {day === "any" ? "coming up" : `on ${dayText}`} · soonest first · requests are confirmed by the captain</p>
            <Stagger className="flex flex-col gap-3 pb-4">
              {rows.map((o) => {
                const needs = Object.entries(o.roles_needed).filter(([, n]) => n > 0).map(([r, n]) => `${n} ${roleLabel(r).toLowerCase()}${n === 1 ? "" : "s"}`).join(", ");
                return (
                  <Item key={o.match_id}>
                    <Card onClick={() => nav(`/match/${o.match_id}`)} className="flex gap-4 p-4">
                      <DateBlock iso={o.start_at} tz={o.timezone} />
                      <div className="min-w-0 flex-1">
                        <div className="kicker text-muted">{formatLabel(o.format)} · {o.team.team_name}</div>
                        <div className="truncate text-title">{o.title}</div>
                        <p className="text-small text-ink-2">{fmt(o.start_at, { weekday: "short", hour: "numeric", minute: "2-digit" })} · {o.area ?? o.city ?? "Venue TBC"} · ~{o.approx_distance_km} km</p>
                        {needs ? <p className="text-small text-muted">Needs {needs}</p> : null}
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-dot px-3 py-1 text-micro font-semibold text-bg">{o.vacancies} spot{o.vacancies === 1 ? "" : "s"} open</span>
                          {o.per_head_fee_paise ? <Badge>{rupees(o.per_head_fee_paise)} est.</Badge> : null}
                          {o.my_status ? <Badge tone="accent">{o.my_status.charAt(0).toUpperCase() + o.my_status.slice(1)}</Badge>
                            : <span className="ml-auto inline-flex items-center gap-0.5 text-small font-semibold text-accent-deep">Request to join<Icon name="chevron_right" size={18} /></span>}
                        </div>
                      </div>
                    </Card>
                  </Item>
                );
              })}
            </Stagger>
          </>
        )}
      </div>
      <Sheet open={askDay} onClose={() => setAskDay(false)} title="Which day do you want to play?">
        <div className="flex flex-col gap-4 pb-2">
          <DayStrip value={day && day !== "any" ? day : ""} onChange={(d) => { set({ day: d }); setAskDay(false); }} days={14} />
          <Button variant="secondary" full onClick={() => { set({ day: "any" }); setAskDay(false); }}>Any day</Button>
        </div>
      </Sheet>
      <LocationSheet open={locOpen} onClose={() => setLocOpen(false)} radius={false} />
    </Page>
  );
}
