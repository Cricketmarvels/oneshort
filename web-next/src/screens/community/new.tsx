/** Create a community: name, type, where, about, guidelines, private switch. Mirrors mobile/src/app/community/new.tsx. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";

import { type Community, type Kind, KINDS, PLACES } from "@/components/community-bits";
import { Page, Reveal } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Card, Chip, Field, Icon, Kicker, Muted, Switch, TextArea } from "@/components/ui";
import { api, errorText } from "@/lib/api";

type Where = { label: string; city: string; lat: number; lng: number };

export default function NewCommunity() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [guidelines, setGuidelines] = useState("Be on time. Respect umpires, grounds and each other. Settle match fees promptly. No abuse or spam.");
  const [kind, setKind] = useState<Kind>("locality");
  const [isPrivate, setPrivate] = useState(false);
  const [place, setPlace] = useState<Where>(PLACES[0]!);
  const [area, setArea] = useState("");
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locate = () => {
    if (!("geolocation" in navigator)) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocating(false); setPlace({ label: "My location", city: place.city, lat: p.coords.latitude, lng: p.coords.longitude }); },
      () => setLocating(false),
      { timeout: 8000, maximumAge: 600_000 },
    );
  };

  const create = useMutation({
    mutationFn: () => api<Community>("/communities", { method: "POST", body: {
      name: name.trim(), description: description.trim() || null, kind, visibility: isPrivate ? "private" : "public", city: place.city,
      area: area.trim() || (place.label === "My location" ? null : place.label.split(",")[0]),
      location: { lat: place.lat, lng: place.lng }, guidelines: guidelines.trim() || null,
    } }),
    onSuccess: (c) => { void qc.invalidateQueries({ queryKey: ["communities"] }); nav(`/community/${c.id}`, { replace: true }); },
    onError: (e) => setError(errorText(e)),
  });

  return (
    <Page>
      <Header back kicker="Community" title="Start a community" sub="A home for your sector, society, office or weekend crew." />
      <form className="flex flex-col gap-7" onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 3) create.mutate(); }}>
        <Reveal><Field label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sector 137 Cricket" maxLength={60} leading="diversity_3" autoComplete="off" /></Reveal>

        <Reveal delay={0.04}>
          <Kicker className="mb-3">Type</Kicker>
          <div className="flex flex-wrap gap-2">{KINDS.map((k) => <Chip key={k.v} on={kind === k.v} onClick={() => setKind(k.v)}>{k.l}</Chip>)}</div>
        </Reveal>

        <Reveal delay={0.08}>
          <Kicker className="mb-3">Where</Kicker>
          <div className="flex flex-wrap gap-2">
            <Chip icon="my_location" on={place.label === "My location"} onClick={locate}>{locating ? "Locating…" : "My location"}</Chip>
            {PLACES.map((p) => <Chip key={p.label} on={place.label === p.label} onClick={() => setPlace(p)}>{p.label}</Chip>)}
          </div>
          <Field className="mt-4" label="Area shown publicly (optional)" value={area} onChange={(e) => setArea(e.target.value)} placeholder={place.label === "My location" ? "e.g. Sector 50" : place.label.split(",")[0]} maxLength={60} />
          <p className="mt-1.5 text-micro text-muted">The exact location is used for discovery only and is never shown.</p>
        </Reveal>

        <Reveal delay={0.12}><TextArea label="About" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Who is this for? When do you play?" rows={3} maxLength={2000} /></Reveal>
        <Reveal delay={0.14}><TextArea label="Community guidelines" value={guidelines} onChange={(e) => setGuidelines(e.target.value)} rows={3} maxLength={2000} hint="Members accept these when they join." /></Reveal>

        <Reveal delay={0.16}>
          <Card className="flex items-center gap-4 p-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="lock" size={22} /></span>
            <div className="min-w-0 flex-1">
              <div className="text-body font-semibold">Private community</div>
              <Muted>Anyone can find it, but only approved members see the feed and members.</Muted>
            </div>
            <Switch checked={isPrivate} onChange={setPrivate} label="Private community" />
          </Card>
        </Reveal>

        {error ? <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-small text-bad">Couldn't create community: {error}</p> : null}
        <div className="flex flex-col gap-2 pb-4">
          <Button type="submit" size="lg" full disabled={name.trim().length < 3} loading={create.isPending}>Create community</Button>
          <Muted className="text-center text-muted">You'll be the owner. You can appoint admins and moderators to help run it.</Muted>
        </div>
      </form>
    </Page>
  );
}
