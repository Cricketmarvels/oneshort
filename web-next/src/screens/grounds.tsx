/**
 * Find a cricket ground. Data: GET /venues (name, address, area, city, distance). There is no booking, price or
 * slot data, so nothing here claims a ground is bookable: details open in Google Maps with a note to contact it.
 * Opened from search with ?focus=&name=&address=… the ground's details show straight away.
 */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { Failed, Loading, LocationSheet, Notice, PlaceLine, mapsUrl, useDebounced, useLocation } from "@/components/misc-bits";
import { Item, Page, Stagger } from "@/components/motion";
import { Sheet } from "@/components/player-bits";
import { Header } from "@/components/shell";
import { Button, Card, Empty, Field, Icon } from "@/components/ui";
import { api } from "@/lib/api";

type Ground = S<"VenueSearchOut">;
type Home = S<"HomeOut">;
const gid = (g: Ground) => g.id ?? g.place_id ?? g.name;

export default function GroundsScreen() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { lat, lng, label } = useLocation();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 250);
  const [focus, setFocus] = useState<Ground | null>(null);
  const [locOpen, setLocOpen] = useState(false);
  const res = useQuery({ queryKey: ["grounds", lat, lng, q], queryFn: () => api<Ground[]>("/venues", { query: { lat, lng, q: q || undefined } }) });
  const home = useQuery({ queryKey: ["home"], queryFn: () => api<Home>("/home") });
  const myTeam = home.data?.managed_team_ids[0];

  const focusId = params.get("focus");
  useEffect(() => {
    const name = params.get("name");
    if (!focusId || !name) return;
    const fromList = res.data?.find((g) => gid(g) === focusId);
    setFocus(fromList ?? { id: focusId, name, address: params.get("address") ?? "", area: params.get("area") ?? "", city: params.get("city") ?? "", lat: Number(params.get("lat")) || 0, lng: Number(params.get("lng")) || 0, distance_km: null, source: "oneshort" });
  }, [focusId, params, res.data]);

  const n = res.data?.length ?? 0;
  return (
    <Page>
      <Header back kicker="Cricket grounds" title="Find a ground" />
      <div className="flex flex-col gap-4">
        <Field label="Search" leading="search" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ground name or area" />
        <PlaceLine text={`${label} · within 50 km`} onClick={() => setLocOpen(true)} />
        {res.data ? <p className="text-small text-muted">{n} ground{n === 1 ? "" : "s"} · nearest first · prices and slots aren't listed</p> : null}
        {res.isPending ? <Loading rows={4} h="h-40" /> : res.isError ? <Failed error={res.error} onRetry={() => void res.refetch()} /> : !n ? (
          <Empty icon="stadium" title="No grounds found" body={q ? "Try another name or area." : "Try searching a nearby area."} />
        ) : (
          <Stagger className="flex flex-col gap-3 pb-4">
            {res.data.map((g) => (
              <Item key={gid(g)}>
                <Card onClick={() => setFocus(g)} className="overflow-hidden p-0" aria-label={`${g.name}, ${g.area}`}>
                  <div className="relative h-28 bg-surface-2">
                    <img src="/images/club-ground.jpg" alt="" loading="lazy" className="h-full w-full object-cover opacity-80" />
                    <span className="absolute left-3 top-3 grid size-10 place-items-center rounded-full bg-surface/90 text-accent-deep"><Icon name="stadium" size={22} /></span>
                  </div>
                  <div className="p-4">
                    <div className="text-title">{g.name}</div>
                    <p className="mt-1 text-small text-ink-2">Cricket ground{g.distance_km != null ? ` · ~${g.distance_km} km` : ""} · {[g.area, g.city].filter(Boolean).join(", ")}</p>
                    <div className="mt-2 inline-flex items-center gap-1 text-small font-semibold text-accent-deep">Contact venue<Icon name="chevron_right" size={18} /></div>
                  </div>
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
              {focus.address ? <p className="text-body">{focus.address}</p> : null}
              <p className="text-small text-muted">{[focus.area, focus.city].filter(Boolean).join(", ")}{focus.distance_km != null ? ` · ~${focus.distance_km} km away` : ""}</p>
            </div>
            <Notice>Booking isn't available in OneShort. Slots, prices and facilities aren't listed. Contact the venue directly; Maps shows its phone number and hours where the venue has published them.</Notice>
            <a href={mapsUrl(`${focus.name}, ${focus.address}`)} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent font-semibold text-on-accent shadow-card">
              <Icon name="map" size={20} />Contact venue (opens Maps)
            </a>
            {myTeam ? <Button variant="secondary" full icon="swords" onClick={() => { setFocus(null); nav(`/challenge/new?from=${myTeam}`); }}>Challenge a team to play here</Button> : null}
          </div>
        ) : null}
      </Sheet>
      <LocationSheet open={locOpen} onClose={() => setLocOpen(false)} radius={false} />
    </Page>
  );
}
