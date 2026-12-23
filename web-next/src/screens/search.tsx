/**
 * Search. Two engines behind one box:
 *  - while typing: GET /search, instant prefix results for players (with CricHeroes badge), teams and grounds
 *  - on submit (or "Ask OneShort"): POST /search/smart, plain-language requests like "play on Saturday morning"
 * A query that reads like a sentence (3+ words, or day/time words) goes straight to the smart engine on submit.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { Badge, Failed, Loading, useDebounced, useLocation, useToast } from "@/components/misc-bits";
import { Page, Reveal } from "@/components/motion";
import { Header } from "@/components/shell";
import { Avatar, Button, Card, Empty, Icon, Kicker } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { roleLabel, when } from "@/lib/format";

type Result = S<"SearchResultOut">;
type Unified = S<"UnifiedSearchOut">;
const KIND_LABEL: Record<string, string> = { match: "Open game", fixture: "Your fixture", player: "Player", team: "Team", community: "Community" };
const SENTENCE = /\b(play|game|match|want|need|looking|saturday|sunday|monday|tuesday|wednesday|thursday|friday|weekend|morning|evening|afternoon|tonight|tomorrow|today|near|within|km)\b/i;
const looksLikeRequest = (q: string) => q.trim().split(/\s+/).length >= 3 || SENTENCE.test(q);
const km = (d: number | null | undefined) => (d != null ? ` · ~${d} km` : "");
const PATH: Record<Result["kind"], string> = { match: "/match/", fixture: "/fixture/", player: "/player/", team: "/team/", community: "/community/" };

function Row({ left, title, sub, badge, onClick }: { left: ReactNode; title: string; sub: string; badge?: string | null; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full min-h-16 items-center gap-3 border-b border-line px-4 py-3 text-left last:border-0 hover:bg-surface-2">
      {left}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2"><span className="truncate text-body font-semibold">{title}</span>{badge ? <Badge tone="accent">{badge}</Badge> : null}</span>
        <span className="block truncate text-small text-muted">{sub}</span>
      </span>
      <Icon name="chevron_right" size={20} className="text-muted" />
    </button>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section className="flex flex-col gap-2"><Kicker>{title}</Kicker><Card className="overflow-hidden p-0">{children}</Card></section>;
}

function Instant({ d, q }: { d: Unified; q: string }) {
  const nav = useNavigate();
  if (!d.players.length && !d.teams.length && !d.grounds.length) return <Empty icon="search" title={`Nothing called “${q}”`} body="Check the spelling, or describe what you want and ask OneShort instead." />;
  return (
    <div className="flex flex-col gap-5">
      {d.players.length ? <Group title="Players">{d.players.map((p) => (
        <Row key={p.id} left={<Avatar src={mediaUrl(p.image)} name={p.name} size={44} />} title={p.name} badge={p.has_cricheroes ? "CricHeroes" : null}
          sub={[p.role ? roleLabel(p.role) : null, p.area ?? p.city, p.verified_matches ? `${p.verified_matches} verified match${p.verified_matches === 1 ? "" : "es"}` : null].filter(Boolean).join(" · ") + km(p.distance_km)}
          onClick={() => nav(`/player/${p.id}`)} />
      ))}</Group> : null}
      {d.teams.length ? <Group title="Teams">{d.teams.map((t) => (
        <Row key={t.id} left={<Avatar src={mediaUrl(t.logo)} name={t.name} size={44} />} title={t.name} badge={t.looking_for_opponents ? "Open to challenges" : null}
          sub={[t.area ?? t.city, `${t.member_count} member${t.member_count === 1 ? "" : "s"}`].filter(Boolean).join(" · ") + km(t.distance_km)}
          onClick={() => nav(`/team/${t.id}`)} />
      ))}</Group> : null}
      {d.grounds.length ? <Group title="Grounds">{d.grounds.map((g) => (
        <Row key={g.id} left={<span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-deep"><Icon name="stadium" size={22} /></span>}
          title={g.name} sub={[g.area, g.city].filter(Boolean).join(", ") + km(g.distance_km)}
          onClick={() => nav(`/grounds?${new URLSearchParams({ focus: g.id, name: g.name, address: g.address ?? "", area: g.area ?? "", city: g.city ?? "", lat: String(g.lat ?? ""), lng: String(g.lng ?? "") })}`)} />
      ))}</Group> : null}
    </div>
  );
}

export default function SearchScreen() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const initial = params.get("q") ?? "";
  const { lat, lng, radius, label } = useLocation();
  const [text, setText] = useState(initial);
  const [ask, setAsk] = useState(initial && looksLikeRequest(initial) ? initial : "");
  const input = useRef<HTMLInputElement>(null);
  const { toast, node } = useToast();
  useEffect(() => { if (!initial) input.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const typed = useDebounced(text.trim(), 250);
  const instant = useQuery({
    queryKey: ["search", typed, lat, lng], enabled: typed.length >= 2 && !ask, staleTime: 20_000, placeholderData: (prev) => prev,
    queryFn: () => api<Unified>("/search", { query: { q: typed, lat, lng, limit: 8 } }),
  });
  const smart = useQuery({
    queryKey: ["smart-search", ask, lat, lng, radius], enabled: ask.trim().length >= 2, staleTime: 60_000,
    queryFn: () => api<S<"SearchOut">>("/search/smart", { method: "POST", body: { query: ask, lat, lng, radius_km: Number(radius) } }),
  });
  const join = useMutation({
    mutationFn: (id: string) => api(`/matches/${id}/join-requests`, { method: "POST", body: {} }),
    onSuccess: () => toast("Request sent. The captain will confirm your spot."),
    onError: (e) => toast(errorText(e), "bad"),
  });
  const submit = () => { const v = text.trim(); if (!v) return; setParams({ q: v }, { replace: true }); setAsk(looksLikeRequest(v) ? v : ""); };
  const d = smart.data;
  return (
    <Page>
      <Header back title="Search" />
      <form role="search" onSubmit={(e) => { e.preventDefault(); submit(); }} className="sticky top-0 z-10 -mx-4 bg-bg/95 px-4 pb-3 pt-1 backdrop-blur">
        <label className="flex h-13 items-center gap-2 rounded-full bg-surface px-4 hairline shadow-card focus-within:shadow-[inset_0_0_0_2px_var(--accent)]">
          <Icon name="search" size={22} className="text-muted" />
          <input ref={input} type="search" enterKeyHint="search" aria-label="Search players, teams, grounds or describe a game" value={text}
            onChange={(e) => { setText(e.target.value); if (ask) setAsk(""); }} placeholder="Player, team, ground… or “game Saturday morning”"
            className="h-full min-w-0 flex-1 text-body outline-none" />
          {text ? <button type="button" aria-label="Clear" onClick={() => { setText(""); setAsk(""); input.current?.focus(); }} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2"><Icon name="close" size={20} /></button> : null}
        </label>
      </form>

      <div className="flex flex-col gap-5 pb-6">
        {!text.trim() ? (
          <p className="text-small text-muted">Type a player, team or ground name. Or describe what you want: a day, a time, a role, a format or a distance.</p>
        ) : ask ? null : (
          <>
            {typed.length >= 2 && !looksLikeRequest(typed) ? null : (
              <button type="button" onClick={() => setAsk(text.trim())} className="flex min-h-14 items-center gap-3 rounded-card bg-accent-soft px-4 text-left text-accent-deep">
                <Icon name="auto_awesome" size={22} /><span className="min-w-0 flex-1 truncate text-body font-semibold">Ask OneShort: “{text.trim()}”</span><Icon name="chevron_right" size={20} />
              </button>
            )}
            {typed.length < 2 ? null : instant.isPending ? <Loading rows={3} h="h-16" /> : instant.isError ? <Failed error={instant.error} onRetry={() => void instant.refetch()} /> : instant.data ? <Instant d={instant.data} q={typed} /> : null}
            {typed.length >= 2 && !looksLikeRequest(typed) ? (
              <button type="button" onClick={() => setAsk(text.trim())} className="inline-flex min-h-11 items-center gap-2 self-start text-small font-semibold text-accent-deep">
                <Icon name="auto_awesome" size={18} />Not a name? Ask OneShort for “{text.trim()}”
              </button>
            ) : null}
          </>
        )}

        {ask ? (
          smart.isPending ? <Loading rows={3} /> : smart.isError ? <Failed error={smart.error} onRetry={() => void smart.refetch()} /> : d ? (
            <Reveal className="flex flex-col gap-4">
              <div>
                <Kicker className="text-accent-deep">Looking for</Kicker>
                <h2 className="mt-1 text-title">{d.intent.summary}</h2>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-small text-ink-2">
                  {d.window_label ? <span className="inline-flex items-center gap-1"><Icon name="calendar_month" size={16} />{d.window_label}</span> : null}
                  <span className="inline-flex items-center gap-1"><Icon name="pin_drop" size={16} />{label} · within {d.intent.max_distance_km ?? radius} km</span>
                </div>
              </div>
              {d.results.length ? (
                <>
                  <p className="text-small text-muted">{d.engine === "claude" ? "Best options picked by AI from current listings near you" : "Best matches from current listings near you"}</p>
                  <div className="flex flex-col gap-3">
                    {d.results.map((r, i) => (
                      <Card key={`${r.kind}${r.id}`} onClick={() => nav(PATH[r.kind] + r.id)} className="flex flex-col gap-2.5 p-4">
                        <div className="flex items-center gap-3">
                          <Avatar name={r.image_name ?? r.title} size={44} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-lead font-semibold">{r.title}</div>
                            <div className="truncate text-small text-muted">{i === 0 ? <span className="text-accent-deep">Best match · </span> : null}{KIND_LABEL[r.kind]} · {r.subtitle}</div>
                          </div>
                          <Icon name="chevron_right" size={20} className="text-muted" />
                        </div>
                        <p className="text-small text-ink-2">{r.reason}</p>
                        {r.when && r.kind !== "player" ? <p className="text-small text-muted">{when(r.when)}</p> : null}
                        {r.kind === "match" ? (
                          <Button size="sm" className="self-start" loading={join.isPending && join.variables === r.id} onClick={(e) => { e.stopPropagation(); join.mutate(r.id); }}>Request to join</Button>
                        ) : null}
                      </Card>
                    ))}
                  </div>
                </>
              ) : <Empty icon="search_off" title="Nothing matched right now" body={d.note ?? "Try a different day, a wider distance, or fewer details."} />}
              {d.note && d.results.length ? <p className="text-small text-muted">{d.note}</p> : null}
            </Reveal>
          ) : null
        ) : null}
      </div>
      {node}
    </Page>
  );
}
