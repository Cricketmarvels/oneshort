/**
 * Your games: Upcoming / Past. Team fixtures (with results to submit or verify), pickup matches you run or play in,
 * active team challenges and a link to your match fees. A fixture's "more" sheet offers details, result and fee split.
 */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { DateBlock, StatusChip, formatLabel, type Match } from "@/components/match-bits";
import { Badge, Failed, LinkRow, Loading, Notice, PlaceLine, LocationSheet, useLocation } from "@/components/misc-bits";
import { Item, Page, Stagger } from "@/components/motion";
import { Sheet } from "@/components/player-bits";
import { Header } from "@/components/shell";
import { Avatar, Button, Card, Empty, Icon, Kicker, Segmented } from "@/components/ui";
import { api, mediaUrl } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";
import { when } from "@/lib/format";

type Fixture = S<"FixtureOut">;
type Challenge = S<"ChallengeOut">;
type Home = S<"HomeOut">;
type Tab = "upcoming" | "past";

const CH_LABEL: Record<Challenge["status"], string> = { draft: "Draft", pending: "Waiting for reply", accepted: "Accepted", counter_proposed: "New proposal", confirmed: "Confirmed", rejected: "Declined", cancelled: "Cancelled", completed: "Played" };
const fixtureFormat = (f: Fixture["format"], overs: number) => (f === "CUSTOM" ? `${overs} overs` : f.replace("_OVER", " overs"));

export default function GamesScreen() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const p = params.get("tab");
  const tab: Tab = p === "past" || p === "results" ? "past" : "upcoming";
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  const { label, radius } = useLocation();
  const [locOpen, setLocOpen] = useState(false);
  const [focus, setFocus] = useState<Fixture | null>(null);
  const captain = isCaptain(useAuth((s) => s.user));
  const home = useQuery({ queryKey: ["home"], queryFn: () => api<Home>("/home") });
  const myTeam = home.data?.managed_team_ids[0];
  const challenge = () => nav(myTeam ? `/challenge/new?from=${myTeam}` : captain ? "/team/new" : "/teams");
  const go = (to: string) => { setFocus(null); nav(to); };
  return (
    <Page>
      <Header title="Your games" kicker="Fixtures, pickup games and challenges"
        trailing={<Button size="sm" variant="secondary" icon={myTeam ? "swords" : "add"} onClick={challenge} aria-label={myTeam ? "Challenge a team" : "Create a team"}>{myTeam ? "Challenge" : "Team"}</Button>} />
      <PlaceLine text={`${label} · ${radius} km`} onClick={() => setLocOpen(true)} />
      <div className="mt-2 mb-5"><Segmented label="games" value={tab} onChange={setTab} options={[{ value: "upcoming", label: "Upcoming", icon: "event_upcoming" }, { value: "past", label: "Past", icon: "history" }]} /></div>
      {tab === "upcoming" ? <Upcoming onChallenge={challenge} onMore={setFocus} /> : <Past onMore={setFocus} />}
      <Sheet open={!!focus} onClose={() => setFocus(null)} title={focus ? `${focus.home_team.team_name} vs ${focus.away_team.team_name}` : ""}>
        {focus ? (
          <div className="flex flex-col gap-3 pb-2">
            <Button full onClick={() => go(`/fixture/${focus.id}`)}>View match details</Button>
            {focus.actions.includes("submit_result") ? <Button full variant="secondary" icon="trophy" onClick={() => go(`/fixture/${focus.id}`)}>Submit result</Button> : null}
            {focus.actions.includes("verify") ? <Button full variant="secondary" icon="verified" onClick={() => go(`/fixture/${focus.id}`)}>Verify result</Button> : null}
            {focus.my_team_id ? <Button full variant="secondary" icon="receipt_long" onClick={() => go(`/fee?${new URLSearchParams({ fixture: focus.id, team: focus.my_team_id!, title: `${focus.home_team.team_name} vs ${focus.away_team.team_name}` })}`)}>Match fee · split and track</Button> : null}
          </div>
        ) : null}
      </Sheet>
      <LocationSheet open={locOpen} onClose={() => setLocOpen(false)} />
    </Page>
  );
}

function FixtureCard({ f, onMore, highlight }: { f: Fixture; onMore: () => void; highlight?: boolean }) {
  const nav = useNavigate();
  const won = f.result?.winner_team_id;
  const need = f.actions.includes("submit_result") ? "Submit result" : f.actions.includes("verify") ? "Verify result" : null;
  return (
    <Card onClick={() => nav(`/fixture/${f.id}`)} className={highlight ? "flex gap-4 p-4 shadow-[inset_0_0_0_2px_var(--accent)]" : "flex gap-4 p-4"}>
      <DateBlock iso={f.start_at} />
      <div className="min-w-0 flex-1">
        <div className="kicker text-muted">{fixtureFormat(f.format, f.overs)}{f.is_demo ? " · sample" : ""}</div>
        <div className="flex items-center gap-2">
          <Avatar src={mediaUrl(f.home_team.logo)} name={f.home_team.team_name} size={26} />
          <span className={won === f.home_team.id ? "truncate text-body font-semibold" : "truncate text-body"}>{f.home_team.team_name}</span>
        </div>
        <div className="mt-1 flex items-center gap-2">
          <Avatar src={mediaUrl(f.away_team.logo)} name={f.away_team.team_name} size={26} />
          <span className={won === f.away_team.id ? "truncate text-body font-semibold" : "truncate text-body"}>{f.away_team.team_name}</span>
        </div>
        <p className="mt-1 truncate text-small text-muted">{when(f.start_at, { hour: "numeric", minute: "2-digit" })} · {f.venue.name}{f.venue.area ? `, ${f.venue.area}` : ""}</p>
        {f.result ? <p className="mt-1 text-small text-ink-2">{f.result.summary}</p> : null}
        <div className="mt-2 flex flex-wrap gap-2">
          {need ? <Badge tone="warn">{need}</Badge> : f.status === "cancelled" ? <Badge tone="bad">Cancelled</Badge> : f.result?.status === "confirmed" ? <Badge tone="ok">Verified</Badge> : f.result ? <Badge>Result {f.result.status}</Badge> : <Badge tone="accent">Scheduled</Badge>}
        </div>
      </div>
      <button type="button" aria-label="More options" onClick={(e) => { e.stopPropagation(); onMore(); }} className="-mr-2 -mt-1 grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2"><Icon name="more_horiz" size={22} /></button>
    </Card>
  );
}

function PickupCard({ m, highlight }: { m: Match; highlight?: boolean }) {
  const nav = useNavigate();
  const c = m.composition;
  const open = c.capacity - c.confirmed_total;
  return (
    <Card onClick={() => nav(`/match/${m.id}`)} className={highlight ? "flex gap-4 p-4 shadow-[inset_0_0_0_2px_var(--accent)]" : "flex gap-4 p-4"}>
      <DateBlock iso={m.start_at} tz={m.timezone} />
      <div className="min-w-0 flex-1">
        <div className="kicker text-muted">{formatLabel(m.format)} · {m.team_name}</div>
        <div className="truncate text-title">{m.title}</div>
        <p className="truncate text-small text-muted">{when(m.start_at, { hour: "numeric", minute: "2-digit" })} · {m.venue.name ?? m.venue.area}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {m.match_status === "recruiting" && open > 0 ? <Badge tone="ok">{open} spot{open === 1 ? "" : "s"} open</Badge> : <StatusChip status={m.match_status} />}
          <span className="text-micro text-muted">{c.confirmed_total} of {c.capacity} confirmed</span>
        </div>
      </div>
    </Card>
  );
}

function ChallengeRow({ c }: { c: Challenge }) {
  const nav = useNavigate();
  const mine = c.my_side === "from" ? c.from_team : c.to_team;
  const other = c.my_side === "from" ? c.to_team : c.from_team;
  const yourMove = c.awaiting_team_id === mine.id;
  return (
    <button type="button" onClick={() => nav(`/challenge/${c.id}`)} className="flex w-full min-h-16 items-center gap-3 border-b border-line px-4 py-3 text-left last:border-0 hover:bg-surface-2">
      <Avatar src={mediaUrl(other.logo)} name={other.team_name} size={40} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold">{c.my_side === "from" ? `You challenged ${other.team_name}` : `${other.team_name} challenged you`}</span>
        <span className="block truncate text-small text-muted">{when(c.proposal.start_at)} · {c.proposal.venue.name}</span>
      </span>
      <Badge tone={yourMove ? "warn" : "neutral"}>{yourMove ? "Your move" : CH_LABEL[c.status]}</Badge>
    </button>
  );
}

function Upcoming({ onChallenge, onMore }: { onChallenge: () => void; onMore: (f: Fixture) => void }) {
  const nav = useNavigate();
  const up = useQuery({ queryKey: ["fixtures", "upcoming"], queryFn: () => api<Fixture[]>("/fixtures", { query: { when: "upcoming" } }) });
  const aw = useQuery({ queryKey: ["fixtures", "awaiting"], queryFn: () => api<Fixture[]>("/fixtures", { query: { when: "awaiting" } }) });
  const pickup = useQuery({ queryKey: ["matches", "all", "upcoming"], queryFn: () => api<{ data: Match[] }>("/matches", { query: { when: "upcoming", role: "all" } }) });
  const ch = useQuery({ queryKey: ["challenges", "all", "active"], queryFn: () => api<Challenge[]>("/challenges", { query: { box: "all", status: "active" } }) });
  if (up.isPending || aw.isPending) return <Loading rows={3} h="h-32" />;
  if (up.isError) return <Failed error={up.error} onRetry={() => void up.refetch()} />;
  const awaiting = (aw.data ?? []).filter((f) => f.actions.length);
  const games = [...awaiting, ...up.data.filter((f) => !awaiting.some((a) => a.id === f.id))];
  const pick = pickup.data?.data ?? [];
  const challenges = ch.data ?? [];
  return (
    <div className="flex flex-col gap-7 pb-6">
      {games.length || pick.length ? (
        <Stagger className="flex flex-col gap-3">
          {awaiting.length ? <Item><Notice>Results count for rankings only after the opposing captain verifies them.</Notice></Item> : null}
          {games.map((f, i) => <Item key={f.id}><FixtureCard f={f} highlight={i === 0} onMore={() => onMore(f)} /></Item>)}
          {pick.map((m, i) => <Item key={m.id}><PickupCard m={m} highlight={!games.length && i === 0} /></Item>)}
        </Stagger>
      ) : (
        <Empty icon="event_upcoming" title="No upcoming games" body="Find a game to get started, or challenge a nearby team." action={<Button onClick={() => nav("/quick-match")}>Find a game</Button>} />
      )}
      {challenges.length ? (
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between"><Kicker>Team challenges</Kicker><button type="button" onClick={onChallenge} className="min-h-11 text-small font-semibold text-accent-deep">New challenge</button></div>
          <Card className="overflow-hidden p-0">{challenges.map((c) => <ChallengeRow key={c.id} c={c} />)}</Card>
        </section>
      ) : null}
      <section className="flex flex-col gap-2">
        <Kicker>Contributions</Kicker>
        <LinkRow icon="receipt_long" title="My match fees" sub="Shares captains have split with you" onClick={() => nav("/payments")} />
      </section>
      {!challenges.length ? <Button variant="secondary" full icon="swords" onClick={onChallenge}>Challenge a team</Button> : null}
    </div>
  );
}

function Past({ onMore }: { onMore: (f: Fixture) => void }) {
  const q = useQuery({ queryKey: ["fixtures", "past"], queryFn: () => api<Fixture[]>("/fixtures", { query: { when: "past" } }) });
  const pickup = useQuery({ queryKey: ["matches", "all", "past"], queryFn: () => api<{ data: Match[] }>("/matches", { query: { when: "past", role: "all" } }) });
  if (q.isPending) return <Loading rows={4} h="h-32" />;
  if (q.isError) return <Failed error={q.error} onRetry={() => void q.refetch()} />;
  const pick = pickup.data?.data ?? [];
  if (!q.data.length && !pick.length) return <Empty icon="trophy" title="No past games yet" body="Verified results appear here and update everyone's ratings." />;
  return (
    <Stagger className="flex flex-col gap-3 pb-6">
      {q.data.map((f) => <Item key={f.id}><FixtureCard f={f} onMore={() => onMore(f)} /></Item>)}
      {pick.map((m) => <Item key={m.id}><PickupCard m={m} /></Item>)}
    </Stagger>
  );
}

