/**
 * Find a court / Book a court (?book=1) for badminton and pickleball. Data: GET /racket/{sport}/courts.
 * Online booking isn't live, so a court opens a sheet with the address, a call button and a Maps link.
 */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { Badge, Failed, Loading, LocationSheet, Notice, Pill, PillRow, PlaceLine, RADII, mapsUrl, racketSport, useDebounced, useLocation, type Radius } from "@/components/misc-bits";
import { Item, Page, Stagger } from "@/components/motion";
import { Sheet } from "@/components/player-bits";
import { Header } from "@/components/shell";
import { Button, Card, Empty, Field, Icon } from "@/components/ui";
import { api } from "@/lib/api";
import { SPORTS, useSport } from "@/lib/sports";

type Court = S<"CourtOut">;

export default function CourtsScreen() {
  const [params] = useSearchParams();
  const booking = !!params.get("book");
  const current = useSport((s) => s.sport);
  const sport = racketSport(params.get("sport"), current);
  const nav = useNavigate();
  const { lat, lng, label: place } = useLocation();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 250);
  const [indoor, setIndoor] = useState<"" | "true" | "false">("");
  const [radius, setRadius] = useState<Radius>("20");
  const [focus, setFocus] = useState<Court | null>(null);
  const [locOpen, setLocOpen] = useState(false);
  const res = useQuery({
    queryKey: ["racket", sport, "courts", lat, lng, radius, q, indoor],
    queryFn: () => api<Court[]>(`/racket/${sport}/courts`, { query: { lat, lng, radius_km: radius, q: q || undefined, indoor: indoor || undefined } }),
  });
  const n = res.data?.length ?? 0;
  const count = (c: Court) => c.courts[sport] ?? 0;
  return (
    <Page>
      <Header back kicker={`${SPORTS[sport].name} courts near you`} title={booking ? "Book a court" : "Find a court"} />
      <div className="flex flex-col gap-4">
        {booking ? <Notice>Pick a court to book. Online booking isn't live yet, so you'll contact the venue directly to confirm a slot.</Notice> : null}
        <Field label="Search" leading="search" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Court name or area" />
        <PlaceLine text={`${place} · ${radius} km`} onClick={() => setLocOpen(true)} />
        <PillRow>
          {RADII.map((r) => <Pill key={r} on={radius === r} onClick={() => setRadius(r)}>{r} km</Pill>)}
          <Pill on={indoor === "true"} onClick={() => setIndoor(indoor === "true" ? "" : "true")}>Indoor</Pill>
          <Pill on={indoor === "false"} onClick={() => setIndoor(indoor === "false" ? "" : "false")}>Outdoor</Pill>
        </PillRow>
        {res.data ? <p className="text-small text-muted">{n} {SPORTS[sport].name.toLowerCase()} court{n === 1 ? "" : "s"} · nearest first</p> : null}
        {res.isPending ? <Loading rows={4} /> : res.isError ? <Failed error={res.error} onRetry={() => void res.refetch()} /> : !n ? (
          <Empty icon="sports_tennis" title="No courts found" body="Try a wider radius or another area." action={<Button variant="secondary" onClick={() => setLocOpen(true)}>Change area</Button>} />
        ) : (
          <Stagger className="flex flex-col gap-3 pb-4">
            {res.data.map((c) => (
              <Item key={c.id}>
                <Card onClick={() => setFocus(c)} className="flex items-center gap-4 p-4" aria-label={`${c.name}, ${c.area}`}>
                  <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-deep"><Icon name="sports_tennis" size={28} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-lead font-semibold">{c.name}</div>
                    <div className="flex items-center gap-1 text-small text-ink-2"><Icon name="pin_drop" size={15} /><span className="truncate">{c.area}{c.distance_km != null ? ` · ~${c.distance_km} km` : ""}</span></div>
                    <div className="text-small text-muted">{count(c)} court{count(c) === 1 ? "" : "s"} · {c.indoor ? "Indoor" : "Outdoor"}{c.amenities.length ? ` · ${c.amenities.slice(0, 2).join(", ")}` : ""}</div>
                    {c.is_demo ? <div className="mt-1"><Badge>Sample listing</Badge></div> : null}
                  </div>
                  <Icon name="chevron_right" size={22} className="text-muted" />
                </Card>
              </Item>
            ))}
          </Stagger>
        )}
      </div>
      <Sheet open={!!focus} onClose={() => setFocus(null)} title={focus?.name ?? ""}>
        {focus ? (
          <div className="flex flex-col gap-4 pb-2">
            <div>
              <p className="text-body">{focus.address}</p>
              <p className="text-small text-muted">{focus.area}, {focus.city}{focus.distance_km != null ? ` · ~${focus.distance_km} km away` : ""}</p>
              <p className="text-small text-muted">{count(focus)} {SPORTS[sport].name.toLowerCase()} court{count(focus) === 1 ? "" : "s"} · {focus.indoor ? "Indoor" : "Outdoor"}{focus.amenities.length ? ` · ${focus.amenities.join(", ")}` : ""}</p>
            </div>
            <Notice>{focus.is_demo ? "Sample listing: details aren't verified with the venue. " : ""}Online booking isn't available yet. Slots and prices aren't listed, so contact the venue to book.</Notice>
            {focus.phone ? <a href={`tel:${focus.phone}`} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent font-semibold text-on-accent shadow-card"><Icon name="call" size={20} />Call {focus.phone}</a> : null}
            <a href={mapsUrl(`${focus.name}, ${focus.address}`)} target="_blank" rel="noopener noreferrer"
              className={focus.phone ? "inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-surface font-semibold text-ink hairline" : "inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent font-semibold text-on-accent shadow-card"}>
              <Icon name="map" size={20} />Open in Maps
            </a>
            <Button variant="ghost" full icon="person_search" onClick={() => { setFocus(null); nav("/players"); }}>Find a partner to play here</Button>
          </div>
        ) : null}
      </Sheet>
      <LocationSheet open={locOpen} onClose={() => setLocOpen(false)} radius={false} />
    </Page>
  );
}
