/**
 * Teams. Your teams first (with pending invitations on top), then teams near you looking for players
 * or opponents. Captains get a "Create a team" door; everyone can search by name.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { Header } from "@/components/shell";
import { Item, Page, Stagger } from "@/components/motion";
import { CATEGORY_LABEL, Crest, Notice, SectionHead, TeamRow, place, ratingText, useGeo } from "@/components/team-bits";
import { Button, Chip, Empty, Field, Icon, Muted, Segmented, Skeleton, cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";
import { plural, roleLabel } from "@/lib/format";

type Team = S<"TeamOut">;
type Discover = S<"TeamDiscoverEntry">;
type Tab = "mine" | "nearby";

export default function TeamsScreen() {
  const user = useAuth((s) => s.user)!;
  const captain = isCaptain(user);
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [tab, setTab] = useState<Tab>(sp.get("tab") === "nearby" ? "nearby" : "mine"); // home's "Join team" opens Near you

  return (
    <Page>
      <Header title="Teams" kicker="Squads" trailing={captain ? <Button size="sm" icon="add" onClick={() => nav("/team/new")}>New team</Button> : undefined} />
      <div className="flex flex-col gap-5 px-5 pb-28">
        <Segmented<Tab> value={tab} onChange={setTab} label="Show" options={[{ value: "mine", label: "My teams", icon: "groups" }, { value: "nearby", label: "Near you", icon: "explore" }]} />
        {tab === "mine" ? <MyTeams captain={captain} /> : <Nearby />}
      </div>
    </Page>
  );
}

function MyTeams({ captain }: { captain: boolean }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const teams = useQuery({ queryKey: ["teams", "member", q], queryFn: () => api<{ data: Team[] }>("/teams", { query: { scope: "member", q: q.trim() || undefined } }) });
  const invites = useQuery({ queryKey: ["teams", "invitations"], queryFn: () => api<Team[]>("/teams/invitations") });
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["teams"] });
  const respond = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "accept" | "decline" }) => api(`/teams/${id}/membership/${action}`, { method: "POST" }),
    onSuccess: (_, v) => { refresh(); setNote({ tone: "ok", text: v.action === "accept" ? "Welcome to the team." : "Invitation declined." }); },
    onError: (e) => setNote({ tone: "bad", text: errorText(e) }),
  });

  const list = teams.data?.data ?? [];
  const pending = invites.data ?? [];

  return (
    <>
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
      {pending.length ? (
        <section className="flex flex-col gap-3">
          <SectionHead title={`Invitations (${pending.length})`} />
          <Stagger className="flex flex-col gap-3">
            {pending.map((t) => (
              <Item key={t.id}>
                <div className="rounded-card bg-accent-soft p-4 hairline">
                  <div className="flex items-center gap-3">
                    <Crest team={t} size={48} />
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-title">{t.team_name}</h3>
                      <Muted className="truncate">Captain {t.captain.full_name} · {plural(t.member_count, "member")}</Muted>
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" full loading={respond.isPending && respond.variables?.id === t.id && respond.variables.action === "accept"} onClick={() => respond.mutate({ id: t.id, action: "accept" })}>Accept</Button>
                    <Button size="sm" variant="secondary" full loading={respond.isPending && respond.variables?.id === t.id && respond.variables.action === "decline"} onClick={() => respond.mutate({ id: t.id, action: "decline" })}>Decline</Button>
                    <Button size="sm" variant="ghost" onClick={() => nav(`/team/${t.id}`)} aria-label="View team" icon="chevron_right" />
                  </div>
                </div>
              </Item>
            ))}
          </Stagger>
        </section>
      ) : null}

      <Field label="Search your teams" leading="search" placeholder="Team name" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />

      {teams.isPending ? (
        <div className="flex flex-col gap-3"><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
      ) : teams.isError ? (
        <Notice tone="bad">{errorText(teams.error)}</Notice>
      ) : list.length === 0 ? (
        <Empty icon="groups" title={q ? "No team matches that" : "No teams yet"}
          body={q ? "Try another name." : captain ? "Create a team, or ask a captain to invite you." : "Ask a captain to invite you, or find a team near you looking for players."}
          action={captain ? <Button icon="add" onClick={() => nav("/team/new")}>Create a team</Button> : undefined} />
      ) : (
        <Stagger className="flex flex-col gap-3">
          {list.map((t) => (
            <Item key={t.id}>
              <TeamRow team={t} onClick={() => nav(`/team/${t.id}`)}
                sub={<>{place(t.area, t.city) || CATEGORY_LABEL[t.category] || t.category} · {plural(t.member_count, "member")}</>}
                badge={t.can_manage ? <Chip tone="ok" icon="shield">Yours</Chip> : t.my_membership === "requested" ? <Chip tone="warn">Requested</Chip> : null}
                trailing={<div className="text-right"><div className="text-title leading-none">{t.average_rating != null ? Math.round(t.average_rating) : "—"}</div><Muted>rating</Muted></div>} />
            </Item>
          ))}
        </Stagger>
      )}
    </>
  );
}

function Nearby() {
  const nav = useNavigate();
  const { geo, asked } = useGeo();
  const [radius, setRadius] = useState(20);
  const q = useQuery({
    queryKey: ["teams", "discover", geo?.lat, geo?.lng, radius],
    enabled: asked,
    queryFn: () => api<Discover[]>("/teams/discover", { query: { lat: geo?.lat, lng: geo?.lng, radius_km: radius } }),
  });
  const list = q.data ?? [];

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <Muted>{geo ? `Within ${radius} km of you` : asked ? "Using your profile city. Allow location for distances." : "Finding your location…"}</Muted>
        <div className="flex gap-1">{[10, 20, 50].map((r) => <Chip key={r} on={radius === r} onClick={() => setRadius(r)}>{r} km</Chip>)}</div>
      </div>
      {!asked || q.isPending ? (
        <div className="flex flex-col gap-3"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div>
      ) : q.isError ? (
        <Notice tone="bad">{errorText(q.error)}</Notice>
      ) : list.length === 0 ? (
        <Empty icon="explore_off" title="Nobody nearby yet" body="Widen the radius, or check back as more teams join." />
      ) : (
        <Stagger className="flex flex-col gap-3">
          {list.map((d) => (
            <Item key={d.team.id}>
              <div role="button" tabIndex={0} onClick={() => nav(`/team/${d.team.id}`)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); nav(`/team/${d.team.id}`); } }}
                className="cursor-pointer rounded-card bg-surface hairline shadow-card p-4">
                <div className="flex items-center gap-3">
                  <Crest team={d.team} size={52} />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-title">{d.team.team_name}</h3>
                    <Muted className="truncate">
                      {place(d.team.area, d.team.city)}{d.distance_km != null ? ` · ${d.distance_km < 1 ? "<1" : Math.round(d.distance_km)} km` : ""} · {plural(d.member_count, "member")}
                    </Muted>
                  </div>
                  <div className="text-right">
                    <div className="text-title leading-none">{ratingText(d.team.rating)}</div>
                    <Muted>{d.team.matches} played</Muted>
                  </div>
                </div>
                <div className={cx("mt-3 flex flex-wrap gap-2", !d.open_spots && !d.open_challenge_id && !Object.keys(d.open_roles ?? {}).length && !d.my_membership && "hidden")}>
                  {d.open_spots ? <Chip tone="dot" icon="person_add">{plural(d.open_spots, "open spot")}</Chip> : null}
                  {Object.entries(d.open_roles ?? {}).map(([r, n]) => <Chip key={r}>{n > 1 ? `${n} ` : ""}{roleLabel(r)}</Chip>)}
                  {d.open_challenge_id ? <Chip tone="ok" icon="swords">Open challenge</Chip> : null}
                  {d.my_membership ? <Chip tone="warn">{d.my_membership}</Chip> : null}
                </div>
                {d.next_open_match_at ? <Muted className="mt-2 flex items-center gap-1"><Icon name="event" size={16} /> Next open game {new Date(d.next_open_match_at).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}{d.next_open_match_format ? ` · ${d.next_open_match_format}` : ""}</Muted> : null}
              </div>
            </Item>
          ))}
        </Stagger>
      )}
    </>
  );
}
