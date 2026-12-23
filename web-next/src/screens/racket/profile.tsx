/**
 * Badminton / pickleball profile: level, usual times, availability, formats, optional gender (filters only),
 * a short bio and whether to appear in Find a Player. Saved with the current search point as home location.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { AVAIL, GENDERS, LEVELS, Loading, Notice, Pill, RFORMATS, TIMES, racketSport, useLocation, type RacketSport } from "@/components/misc-bits";
import { Page, Reveal } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Card, Kicker, Switch, TextArea } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { SPORTS, useSport } from "@/lib/sports";

type Profile = S<"RacketProfileOut">;

export default function RacketProfileScreen() {
  const [params] = useSearchParams();
  const current = useSport((s) => s.sport);
  const sport = racketSport(params.get("sport"), current);
  const q = useQuery({ queryKey: ["racket", sport, "profile"], queryFn: () => api<Profile | null>(`/racket/${sport}/profile/me`) });
  return (
    <Page>
      <Header back kicker={SPORTS[sport].name} title="Your profile" sub={`Tell nearby ${SPORTS[sport].name.toLowerCase()} players how and when you play.`} />
      {q.isPending ? <Loading rows={4} h="h-20" /> : q.isError ? <Notice tone="bad">{errorText(q.error)}</Notice> : <Form key={sport} sport={sport} initial={q.data ?? null} />}
    </Page>
  );
}

function Form({ sport, initial }: { sport: RacketSport; initial: Profile | null }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { lat, lng, label: place } = useLocation();
  const [level, setLevel] = useState<string>(initial?.level ?? "");
  const [times, setTimes] = useState<string[]>(initial?.preferred_times ?? []);
  const [avail, setAvail] = useState<string[]>(initial?.availability ?? []);
  const [formats, setFormats] = useState<string[]>(initial?.formats ?? []);
  const [gender, setGender] = useState<string>(initial?.gender ?? "undisclosed");
  const [bio, setBio] = useState(initial?.bio ?? "");
  const [visible, setVisible] = useState(initial?.discoverable ?? true);
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const save = useMutation({
    mutationFn: () => api<Profile>(`/racket/${sport}/profile/me`, { method: "PUT", body: { level, preferred_times: times, availability: avail, formats, gender, bio: bio.trim() || null, discoverable: visible, home_location: { lat, lng }, locality: place } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["racket"] }); if (window.history.length > 1) nav(-1); else nav("/"); },
  });
  const group = (title: string, list: readonly { v: string; l: string }[], sel: (v: string) => boolean, on: (v: string) => void) => (
    <section className="flex flex-col gap-2.5">
      <Kicker>{title}</Kicker>
      <div className="flex flex-wrap gap-2">{list.map((o) => <Pill key={o.v} on={sel(o.v)} onClick={() => on(o.v)}>{o.l}</Pill>)}</div>
    </section>
  );
  return (
    <Reveal className="flex flex-col gap-7 pb-6">
      {group("Playing level", LEVELS, (v) => level === v, setLevel)}
      {group("Preferred time", TIMES, (v) => times.includes(v), (v) => toggle(times, setTimes, v))}
      {group("Availability", AVAIL, (v) => avail.includes(v), (v) => toggle(avail, setAvail, v))}
      {group("Formats you play", RFORMATS, (v) => formats.includes(v), (v) => toggle(formats, setFormats, v))}
      {group("Gender (optional, used only for filters)", [...GENDERS, { v: "undisclosed", l: "Prefer not to say" }], (v) => gender === v, setGender)}
      <TextArea label="About you (optional)" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={200} placeholder="e.g. Play doubles most evenings, happy to rally" hint={`${bio.length}/200`} />
      <Card className="flex items-center gap-4 p-4">
        <div className="min-w-0 flex-1">
          <div className="text-lead font-semibold">Show me in Find a Player</div>
          <p className="text-small text-ink-2">Others see your approximate distance from {place}, never your exact location.</p>
        </div>
        <Switch checked={visible} onChange={setVisible} label="Show me in Find a Player" />
      </Card>
      {save.isError ? <Notice tone="bad">{errorText(save.error)}</Notice> : null}
      <Button size="lg" full disabled={!level} loading={save.isPending} onClick={() => save.mutate()}>Save profile</Button>
      {!level ? <p className="-mt-4 text-center text-micro text-muted">Pick your playing level to save.</p> : null}
    </Reveal>
  );
}
