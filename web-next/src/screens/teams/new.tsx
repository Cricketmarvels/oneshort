/**
 * Create a team (captains). Name, home ground, type, formats, a line about the team. The home ground's
 * coordinates come from the browser; the public area/city text is typed by the captain.
 */
import type { S } from "@cm/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router";

import { Header } from "@/components/shell";
import { Item, Page, Stagger } from "@/components/motion";
import { CATEGORIES, CATEGORY_LABEL, FORMATS, FORMAT_LABEL, Notice } from "@/components/team-bits";
import { Button, Chip, Field, Icon, Kicker, Muted, Switch, TextArea, cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";

type TeamIn = S<"TeamIn">;
type TeamOut = S<"TeamOut">;
type Category = S<"MatchCategory">;
type Format = S<"FixtureFormat">;

type Loc = { status: "asking" | "ok" | "denied" | "unsupported"; lat?: number; lng?: number };

function cricHeroesError(url: string): string | null {
  const u = url.trim();
  if (!u) return null;
  if (!/^https?:\/\/(www\.)?cricheroes\.(in|com)\//i.test(u)) return "Paste a cricheroes.in team link";
  return null;
}

export default function NewTeamScreen() {
  const user = useAuth((s) => s.user)!;
  const reload = useAuth((s) => s.reload);
  const nav = useNavigate();
  const qc = useQueryClient();

  const [name, setName] = useState("");
  const [area, setArea] = useState("");
  const [city, setCity] = useState(user.city ?? "");
  const [category, setCategory] = useState<Category>("friendly");
  const [formats, setFormats] = useState<Format[]>(["T20"]);
  const [description, setDescription] = useState("");
  const [looking, setLooking] = useState(true);
  const [chUrl, setChUrl] = useState("");
  const [loc, setLoc] = useState<Loc>({ status: "asking" });

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) { setLoc({ status: "unsupported" }); return; }
    setLoc({ status: "asking" });
    navigator.geolocation.getCurrentPosition(
      (p) => setLoc({ status: "ok", lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setLoc({ status: "denied" }),
      { timeout: 10_000, maximumAge: 600_000 },
    );
  }, []);
  useEffect(() => { locate(); }, [locate]);

  const create = useMutation({
    mutationFn: () => {
      const body: TeamIn = {
        team_name: name.trim(),
        location: { lat: loc.lat!, lng: loc.lng! },
        area: area.trim(),
        city: city.trim(),
        category,
        looking_for_opponents: looking,
        preferred_formats: formats,
        description: description.trim() || null,
        cricheroes_team_url: chUrl.trim() || null,
      };
      return api<TeamOut>("/teams", { method: "POST", body });
    },
    onSuccess: async (t) => { await reload(); void qc.invalidateQueries({ queryKey: ["teams"] }); nav(`/team/${t.id}`, { replace: true }); },
  });

  if (!isCaptain(user)) return <Navigate to="/teams" replace />;

  const chErr = cricHeroesError(chUrl);
  // the home ground is required: the map point from this phone, plus the area and city players will see
  const missing = [
    ...(name.trim().length >= 2 ? [] : ["team name"]),
    ...(loc.status === "ok" ? [] : [loc.status === "asking" ? "your location (finding it…)" : "your location (allow it above)"]),
    ...(area.trim().length >= 2 ? [] : ["area"]),
    ...(city.trim().length >= 2 ? [] : ["city"]),
  ];
  const ready = name.trim().length >= 2 && area.trim().length >= 2 && city.trim().length >= 2 && loc.status === "ok" && !chErr;

  return (
    <Page>
      <Header title="New team" kicker="Captain" back />
      <form className="flex flex-col gap-6 px-5 pb-28" onSubmit={(e) => { e.preventDefault(); if (ready) create.mutate(); }}>
        <Stagger className="flex flex-col gap-6">
          <Item>
            <Field label="Team name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sector 50 Strikers" maxLength={60} autoFocus required />
          </Item>

          <Item className="flex flex-col gap-3">
            <div className="flex items-center gap-2"><Kicker>Home ground</Kicker><span className="rounded-full bg-[#784519] px-2 py-0.5 text-micro font-semibold uppercase tracking-wider text-white">Required</span></div>
            <div className={cx("flex items-center gap-3 rounded-2xl p-3 hairline", loc.status === "ok" ? "bg-accent-soft" : "bg-surface")}>
              <Icon name={loc.status === "ok" ? "where_to_vote" : loc.status === "asking" ? "my_location" : "location_off"} size={22} className={loc.status === "ok" ? "text-accent-deep" : "text-muted"} />
              <div className="min-w-0 flex-1">
                <div className="text-body font-semibold">
                  {loc.status === "ok" ? "Location captured" : loc.status === "asking" ? "Finding your location…" : loc.status === "denied" ? "Location is off" : "Location not available"}
                </div>
                <Muted>{loc.status === "ok" ? "Used to show your team to players and opponents nearby." : "Create the team from near your home ground so distances are right."}</Muted>
              </div>
              {loc.status === "denied" || loc.status === "unsupported" ? <Button type="button" size="sm" variant="secondary" onClick={locate}>Retry</Button> : null}
            </div>
            <Field label="Area shown publicly" value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Sector 50" maxLength={80} required />
            <Field label="City" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Gurugram" maxLength={80} required />
          </Item>

          <Item className="flex flex-col gap-3">
            <Kicker>Type</Kicker>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => <Chip key={c} on={category === c} onClick={() => setCategory(c)}>{CATEGORY_LABEL[c]}</Chip>)}
            </div>
          </Item>

          <Item className="flex flex-col gap-3">
            <Kicker>Formats you play</Kicker>
            <div className="flex flex-wrap gap-2">
              {FORMATS.map((f) => (
                <Chip key={f} on={formats.includes(f)} onClick={() => setFormats((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]))}>{FORMAT_LABEL[f]}</Chip>
              ))}
            </div>
            <Switch checked={looking} onChange={setLooking} label="Open to challenges from other teams" />
          </Item>

          <Item className="flex flex-col gap-3">
            <TextArea label="About the team (optional)" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Who you are, when you play, what you're looking for." rows={4} maxLength={600} />
            <Field label="CricHeroes team link (optional)" leading="link" value={chUrl} onChange={(e) => setChUrl(e.target.value)} placeholder="https://cricheroes.in/team-profile/…" error={chErr} inputMode="url" />
          </Item>

          {create.isError ? <Item><Notice tone="bad">{errorText(create.error)}</Notice></Item> : null}

          <Item>
            <Button type="submit" size="lg" full icon="groups" disabled={!ready} loading={create.isPending}>Create team</Button>
            {!ready && missing.length ? <p role="status" className="mt-2 text-center text-small text-ink-2">To create the team, add: {missing.join(", ")}.</p> : null}
          </Item>
        </Stagger>
      </form>
    </Page>
  );
}
