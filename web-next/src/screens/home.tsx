/**
 * Home. Players: greeting, the next game, games near you, teams looking for players. Captains: the squad that
 * needs filling, money to collect, requests waiting. Both: quick actions as calm paper tiles.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";

import { Wordmark } from "@/components/brand";
import { CareerInvite, CareerUpdate } from "@/components/career-bits";
import { FindPlayerCard, HomeGrid, type Stat, StatCard, WideStatCard } from "@/components/home-cards";
import { InstallCard } from "@/components/install";
import { JoinRequestCards } from "@/components/join-requests";
import { useOneShort } from "@/components/one-short";
import { CaptainPollCard, PollPrompts, PollSheet } from "@/components/polls";
import { badgeText, useUnread } from "@/lib/unread";
import { CaptainPrompts } from "@/components/team-record";
import { PhotoPrompt, ProfilePrompt } from "@/components/profile-prompts";
import { type Match, MatchRow } from "@/components/match-bits";
import { LocationSheet, PlaceLine, useSearchFrom } from "@/components/misc-bits";
import { CountUp, Item, Page, Reveal, Stagger } from "@/components/motion";
import { Avatar, Button, Card, Chip, Icon, Kicker, Muted, Skeleton, Segmented } from "@/components/ui";
import { api, mediaUrl } from "@/lib/api";
import { isAdmin, isCaptain, useAuth } from "@/lib/auth";
import { type HomeView, useView } from "@/lib/view";
import { greeting, plural, roleLabel, rupees, when } from "@/lib/format";

type Home = S<"HomeOut">;
type Opp = S<"OpportunityOut">;
type Dash = S<"DashboardOut">;

export default function HomeScreen() {
  const user = useAuth((s) => s.user)!;
  const { view, setView } = useView();
  const [asking, setAsking] = useState(false);
  const captain = isCaptain(user);
  const shown: HomeView = captain ? view : asking ? "captain" : "player";
  const pick = (v: HomeView) => { if (v === "captain" && !captain) setAsking(true); else { setAsking(false); setView(v); } };
  // a poll opens as a pop-up over home: from its notification link (/poll/<id>) or from a poll card
  const [sp, setSp] = useSearchParams();
  const openPoll = (id: string | null) => setSp((cur) => { const n = new URLSearchParams(cur); if (id) n.set("poll", id); else n.delete("poll"); return n; }, { replace: true });
  // the owner's admin-only login has no player side: its home is the admin page
  if (isAdmin(user) && !user.roles.includes("player")) return <Navigate to="/admin" replace />;
  return (
    <>
      <TopBar />
      <ViewSwitch value={shown} onChange={pick} />
      {!user.city ? <PromptCard to="/where-i-play" icon="location_on" title="Set where you play" sub="So nearby captains and the leaderboard can find you." /> : user.phone_verified ? null : <AddNumberCard />}
      <JoinRequestCards />
      {shown === "player" ? <PlayerHome openPoll={openPoll} /> : captain ? <CaptainHome openPoll={openPoll} /> : <BecomeCaptain onDone={() => { setAsking(false); setView("captain"); }} onCancel={() => setAsking(false)} />}
      <InstallCard /> {/* "Get the app" sits at the bottom of home, after the player's own cards */}
      <PollSheet pollId={sp.get("poll")} onClose={() => openPoll(null)} />
    </>
  );
}

/** One tappable prompt card at the top of home. */
function PromptCard({ to, icon, title, sub }: { to: string; icon: string; title: string; sub: string }) {
  const nav = useNavigate();
  const go = () => nav(to);
  return (
    <Card onClick={go} role="button" tabIndex={0} aria-label={title} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }} className="mt-4 flex items-center gap-4 p-4">
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name={icon} size={24} /></span>
      <span className="min-w-0 flex-1"><span className="block text-title">{title}</span><span className="block text-small text-ink-2">{sub}</span></span>
      <Icon name="arrow_forward" size={20} className="text-accent-deep" />
    </Card>
  );
}

/** Until a number is confirmed: the first card on home, marked Required, opens "Add your WhatsApp number".
 * A confirmed number is part of a complete profile. Hidden only while the site has no way to confirm one. */
function AddNumberCard() {
  const nav = useNavigate();
  const how = useQuery({ queryKey: ["auth-options"], queryFn: () => api<S<"AuthOptionsOut">>("/auth/options"), staleTime: 300_000 }).data?.phone_confirm;
  if (!how) return null;
  const go = () => nav("/add-phone");
  return (
    <Card onClick={go} role="button" tabIndex={0} aria-label="Add your WhatsApp number" onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }} data-required className="mt-4 flex items-center gap-4 border border-[#ab7647] p-4">
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="chat" size={24} /></span>
      <span className="min-w-0 flex-1">
        <span className="mb-1 inline-block rounded-full bg-[#784519] px-2.5 py-0.5 text-micro font-semibold uppercase tracking-wider text-white">Required</span>
        <span className="block text-title">Add your WhatsApp number</span>
        <span className="block text-small text-ink-2">Needed to complete your profile. Match reminders and squad updates come here.</span>
      </span>
      <Icon name="arrow_forward" size={20} className="text-accent-deep" />
    </Card>
  );
}

/** Top-of-home switch between the two sides of the same account. */
function ViewSwitch({ value, onChange }: { value: HomeView; onChange: (v: HomeView) => void }) {
  return (
    <div className="mt-5">
      <Segmented label="Home view" value={value} onChange={onChange}
        options={[{ value: "captain", label: "Captain hub", icon: "shield_person" }, { value: "player", label: "Player", icon: "sports_cricket" }]} />
    </div>
  );
}

/** A player asking for the captain hub: say what it adds, then switch captain tools on for this account. */
function BecomeCaptain({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const reload = useAuth((s) => s.reload);
  const qc = useQueryClient();
  const enable = useMutation({
    mutationFn: () => api("/captains/me/enable", { method: "POST" }),
    onSuccess: async () => { await reload(); void qc.invalidateQueries(); onDone(); },
  });
  const perks: Array<[string, string, string]> = [
    ["shield", "Run a team", "Create your side and invite players"],
    ["add_circle", "Set up matches", "Date, ground, format, share one link"],
    ["person_search", "Fill your XI", "Find available players by role nearby"],
    ["receipt_long", "Split the fee", "Track who paid; payments stay between you"],
  ];
  return (
    <Page>
      <section className="mt-5">
        <Kicker>Captain hub</Kicker>
        <h1 className="text-display mt-1">Lead your own side.</h1>
        <Muted className="mt-2">Captain tools sit alongside your player profile. You can switch back to Player any time.</Muted>
      </section>
      <Card className="mt-6 p-0 overflow-hidden">
        {perks.map(([icon, title, body], i) => (
          <div key={title} className={`flex items-center gap-4 px-4 py-3.5 ${i ? "border-t border-line" : ""}`}>
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name={icon} size={20} /></span>
            <span className="min-w-0"><span className="block text-body font-semibold">{title}</span><span className="block text-micro text-ink-2">{body}</span></span>
          </div>
        ))}
      </Card>
      {enable.isError ? <p role="alert" className="mt-4 text-small text-bad">{(enable.error as Error).message || "Couldn't turn on captain tools. Try again."}</p> : null}
      <div className="mt-6 flex flex-col gap-3">
        <Button size="lg" full icon="shield_person" loading={enable.isPending} onClick={() => enable.mutate()}>Turn on captain tools</Button>
        <Button variant="ghost" full onClick={onCancel}>Stay as player</Button>
      </div>
    </Page>
  );
}

function TopBar() {
  const user = useAuth((s) => s.user)!;
  const nav = useNavigate();
  const unread = useUnread();
  const from = useSearchFrom();
  const [placeOpen, setPlaceOpen] = useState(false);
  return (
    <>
    <div className="flex items-center justify-between pt-2">
      <Wordmark size={20} />
      <div className="flex items-center gap-2">
        <button type="button" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} onClick={() => nav("/notifications")} className="relative grid size-11 place-items-center rounded-full bg-surface hairline text-ink">
          <Icon name={unread ? "notifications_active" : "notifications"} size={22} />
          {unread > 0 ? <span data-testid="bell-count" className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-dot px-1.5 text-[11px] font-bold leading-none text-white ring-2 ring-bg">{badgeText(unread)}</span> : null}
        </button>
        <button type="button" aria-label="Your profile" onClick={() => nav("/me")}><Avatar src={mediaUrl(user.profile_image)} name={user.full_name} size={40} /></button>
      </div>
    </div>
    {/* where home, Find a game and Find a player search from: Noida, Delhi, Gurugram… or the player's own area */}
    <div className="-mt-1"><PlaceLine text={from.label} onClick={() => setPlaceOpen(true)} /></div>
    <LocationSheet open={placeOpen} onClose={() => setPlaceOpen(false)} radius={false} />
    </>
  );
}

const dayLabel = (iso: string) => when(iso, { weekday: "short", day: "numeric", month: "short" });

function GameCard({ o }: { o: Opp }) {
  const nav = useNavigate();
  const needs = Object.entries(o.roles_needed ?? {}).filter(([, n]) => (n as number) > 0).map(([r, n]) => `${n} ${roleLabel(r).toLowerCase()}`).join(", ");
  const cover = mediaUrl(o.cover_image) ?? "/images/club-ground.jpg";
  return (
    <Card onClick={() => nav(`/match/${o.match_id}`)} className="p-0 overflow-hidden">
      <div className="relative h-32"><img src={cover} alt="" className="size-full object-cover" /><div className="absolute inset-0 bg-gradient-to-t from-ink/80 to-transparent" />
        <div className="absolute inset-x-4 bottom-3 flex items-end justify-between gap-3 text-on-accent"><div><div className="kicker opacity-80">{o.format === "OTHER" ? "Practice" : o.format} · {o.team?.team_name}</div><div className="text-title">{o.title}</div></div>
          {o.vacancies > 0 ? <span className="rounded-full bg-dot px-3 py-1 text-micro font-semibold">{o.vacancies} short</span> : null}</div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-small text-ink-2">
        <span className="inline-flex items-center gap-1"><Icon name="event" size={18} />{when(o.start_at)}</span>
        <span className="inline-flex items-center gap-1"><Icon name="near_me" size={18} />{Math.round(o.approx_distance_km)} km · {o.area ?? o.city}</span>
        <span className="inline-flex items-center gap-1"><Icon name="payments" size={18} />{rupees(o.per_head_fee_paise)}</span>
        {needs ? <span className="inline-flex items-center gap-1 text-dot"><Icon name="person_search" size={18} />Needs {needs}</span> : null}
      </div>
    </Card>
  );
}

function PlayerHome({ openPoll }: { openPoll: (id: string) => void }) {
  const user = useAuth((s) => s.user)!;
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["home"], queryFn: () => api<Home>("/home") });
  const from = useSearchFrom();
  const games = useQuery({ queryKey: ["discovery", "teams", "home", from.location ?? "mine"], queryFn: () => api<{ data: Opp[] }>("/discovery/teams", { method: "POST", body: { radius_km: 20, page_size: 6, ...(from.location ? { location: from.location } : {}) } }) });
  const h = q.data;
  const looking = (h?.teams_looking ?? []) as Array<S<"TeamDiscoverEntry">>;
  const spend = useQuery({ queryKey: ["spend", {}], queryFn: () => api<S<"SpendOut">>("/settlements/me/spend") });
  const owed = spend.data?.owed_paise ?? 0;
  const next = ((h?.upcoming ?? []) as Array<S<"FixtureOut">>)[0];
  // matches I'm in the squad for (including ones I created as captain and play in), soonest first
  const mine = useQuery({ queryKey: ["matches", "player", "upcoming"], queryFn: () => api<{ data: Match[] }>("/matches", { query: { role: "player", when: "upcoming" } }) });
  const myMatches = [...(mine.data?.data ?? [])].sort((a, b) => a.start_at.localeCompare(b.start_at));
  const nextMatch = myMatches[0];
  const inIds = new Set(myMatches.map((m) => m.id));
  const upcoming = (games.data?.data ?? []).filter((o) => !inIds.has(o.match_id));   // don't offer games I'm already in
  // matches I run as captain AND play in: the first one still short of players gets the "Find players" card
  const own = myMatches.filter((m) => m.viewer_relation === "manager");
  const hiring = own.find((m) => m.composition.vacancies > 0);
  const hiringShort = hiring?.composition.vacancies ?? 0;
  // a match I'm playing in (not running) that's still short: I can help find players for it
  const helping = myMatches.find((m) => m.viewer_relation === "roster" && m.composition.vacancies > 0 && ["published", "recruiting", "squad_confirmed"].includes(m.match_status));
  const matchFirst = nextMatch && (!next || nextMatch.start_at <= next.start_at);
  const unknown = (...qs: Array<{ isPending: boolean; isError: boolean; data?: unknown }>): Stat["state"] => qs.some((x) => x.data === undefined && x.isPending) ? "loading" : qs.some((x) => x.data === undefined && x.isError) ? "error" : undefined;
  const oneShortOn = useOneShort().on;   // my own short match opens on "One Short?" when the site has it on
  // Find a player: a short squad of mine first, then one I play in, otherwise the open search
  const findTo = hiring ? `/match/${hiring.id}/players${oneShortOn ? "?way=one-short" : ""}` : helping ? `/match/${helping.id}/find` : "/find-players";
  const findLine = hiring ? `${hiringShort} short · players needed for ${dayLabel(hiring.start_at)}` : helping ? `${helping.composition.vacancies} short · help fill ${helping.title}` : undefined;
  const nextGame: Stat = { state: unknown(q, mine), ...(matchFirst ? { label: "Next game", value: dayLabel(nextMatch.start_at), sub: nextMatch.title, action: "Open match", to: `/match/${nextMatch.id}` }
    : next ? { label: "Next game", value: dayLabel(next.start_at), sub: `${next.home_team.team_name} v ${next.away_team.team_name}`, action: "Open game", to: `/fixture/${next.id}` }
      : { label: "Next game", value: "No fixtures", sub: "Join an open game near you", action: "Find a game", to: "/quick-match" }) };
  const openGames: Stat = { state: unknown(games, mine), ...(upcoming.length ? { label: "Open games", value: `${upcoming.length} nearby`, sub: "Teams looking for players", action: "Browse games", to: "/quick-match" }
    : { label: "Open games", value: "0 nearby", sub: "Share when you can play", action: "Set availability", to: "/availability" }) };
  // what I owe, never what my players owe me; "All paid up" only once the server has said zero
  const youOwe: Stat = { state: unknown(spend), label: "You owe", value: rupees(owed), sub: owed > 0 ? "Pay by cash or UPI" : "All paid up", action: "My fees", to: "/payments", alert: owed > 0 };
  return (
    <Page>
      <section className="mt-5">
        <Kicker>{greeting()}</Kicker>
        <h1 className="text-hero mt-1">{(h?.greeting_name ?? user.full_name).split(" ")[0]}.</h1>
        <Muted className="mt-1.5">{h?.locality ? `Playing around ${h.locality}` : h?.city ? `Playing in ${h.city}` : "Set where you play to see games near you."}{h?.rating_card.overall != null ? ` · rated ${h.rating_card.overall.toFixed(1)} / 10` : ""}</Muted>
      </section>
      <HomeGrid>
        <FindPlayerCard to={findTo} line={findLine} />
        <StatCard s={nextGame} />
        <StatCard s={openGames} />
        <WideStatCard s={youOwe} />
      </HomeGrid>
      <PollPrompts onOpen={openPoll} />
      {h?.career_prompt ? <CareerInvite userId={user.id} role={h.primary_role} /> : null}
      {h?.starting_rating?.new_questions ? <CareerUpdate userId={user.id} role={h.starting_rating.career.role} rating={h.starting_rating.overall.rating} /> : null}
      <section className="mt-8">
        <div className="mb-3 flex items-end justify-between"><h2 className="text-title">Games near you</h2><Button variant="ghost" size="sm" onClick={() => nav("/matches")} trailing="arrow_forward">All</Button></div>
        {games.isPending ? <div className="flex flex-col gap-3"><Skeleton className="h-48" /><Skeleton className="h-48" /></div>
          : upcoming.length ? <Stagger className="flex flex-col gap-3">{upcoming.slice(0, 4).map((o) => <Item key={o.match_id}><GameCard o={o} /></Item>)}</Stagger>
          : <Card className="text-center"><Icon name="explore" size={32} className="text-accent" /><p className="text-body mt-2">No open games nearby yet.</p><Muted>Share your availability so captains can find you.</Muted><Button variant="secondary" className="mt-3" onClick={() => nav("/availability")}>Share availability</Button></Card>}
      </section>
      {myMatches.length ? (
        <section className="mt-8">
          <div className="mb-3 flex items-end justify-between"><h2 className="text-title">Your matches</h2><Button variant="ghost" size="sm" onClick={() => nav("/matches")} trailing="arrow_forward">All</Button></div>
          <Stagger className="flex flex-col gap-3">{myMatches.slice(0, 3).map((m) => <Item key={m.id}><MatchRow m={m} /></Item>)}</Stagger>
        </section>
      ) : null}
      <section className="mt-4 flex flex-col gap-3" aria-label="Your profile">
        <PhotoPrompt />
        <ProfilePrompt />
      </section>
      {looking.length ? (
        <section className="mt-8">
          <h2 className="text-title mb-3">Teams looking for players</h2>
          <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
            {looking.map((t) => (
              <Reveal key={t.team.id}><Card onClick={() => nav(`/team/${t.team.id}`)} className="w-[70vw] max-w-56 shrink-0">
                <Avatar src={mediaUrl(t.team.logo)} name={t.team.team_name} size={44} />
                <div className="mt-3 text-title truncate">{t.team.team_name}</div>
                <Muted>{t.team.area ?? ""} · {Math.round(t.distance_km)} km · {plural(t.member_count, "member")}</Muted>
                {t.open_spots > 0 ? <span className="mt-2 inline-flex rounded-full bg-dot-soft px-2.5 py-0.5 text-micro font-semibold text-dot">{plural(t.open_spots, "open spot")}</span> : null}
              </Card></Reveal>
            ))}
          </div>
        </section>
      ) : null}
    </Page>
  );
}

function CaptainHome({ openPoll }: { openPoll: (id: string) => void }) {
  const user = useAuth((s) => s.user)!;
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => api<Dash>("/dashboard") });
  const d = q.data;
  const matches = (d?.upcoming_matches ?? []) as Array<S<"MatchOut">>;
  const nextMatch = matches[0];
  const oneShortOn = useOneShort().on;   // captains land on "One Short?" (type the request) when the site has it on
  const hiringC = matches.find((m) => (m.composition?.vacancies ?? 0) > 0);   // soonest match still short
  // what players owe this captain (finished matches, last 30 days), the same list as Money → To collect
  const dues = useQuery({ queryKey: ["fees-to-collect"], queryFn: () => api<Array<S<"FeeDueOut">>>("/settlements/collect") });
  const due = dues.data ?? [];
  const owed = due.reduce((n, f) => n + f.outstanding_paise, 0);
  const unpaid = due.reduce((n, f) => n + f.pending_count, 0);
  const toSplit = due.find((f) => f.stage !== "collecting");
  const wait = (x: { isPending: boolean; isError: boolean; data?: unknown }): Stat["state"] => x.data !== undefined ? undefined : x.isPending ? "loading" : x.isError ? "error" : undefined;
  const feeLink = (f: S<"FeeDueOut">) => `/fee?ledger=${encodeURIComponent(f.match_id)}&title=${encodeURIComponent(f.title)}`;
  return (
    <Page>
      <CaptainPrompts />
      <section className="mt-6">
        <Kicker>Captain hub</Kicker>
        <h1 className="text-hero mt-1">{(d?.greeting_name ?? user.full_name).split(" ")[0]}.</h1>
        {d && d.pending_invitations_count > 0 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {d.pending_invitations_count > 0 ? <Chip tone="warn" icon="mail" onClick={() => nav("/matches")}>{plural(d.pending_invitations_count, "invite")} waiting</Chip> : null}
          </div>
        ) : null}
      </section>
      <HomeGrid>
        <FindPlayerCard to={oneShortOn ? `/match/${hiringC ? `${hiringC.id}/` : ""}players?way=one-short` : hiringC ? `/match/${hiringC.id}/players` : "/find-players"} line={hiringC ? `${hiringC.composition.vacancies} short · players needed for ${dayLabel(hiringC.start_at)}` : undefined} />
        <StatCard s={{ state: wait(q), ...(nextMatch ? { label: "Next match", value: dayLabel(nextMatch.start_at), sub: nextMatch.venue?.name ?? nextMatch.title, action: "Open match", to: `/match/${nextMatch.id}` }
          : { label: "Next match", value: "No fixtures", sub: "Nothing on your calendar yet", action: "All matches", to: "/matches" }) }} />
        <StatCard s={{ label: "Quick start", value: "New match", sub: "Create it and share the invite link", action: "Create match", to: "/match/new" }} />
        {/* what players owe this captain, never the captain's own dues */}
        <WideStatCard s={{ state: wait(dues), ...(owed > 0 ? { label: "Match fees", value: rupees(owed), sub: `${plural(unpaid, "player")} yet to pay`, action: "Collect fees", to: "/payments", alert: true }
          : toSplit ? { label: "Match fees", value: "Not split", sub: toSplit.title, action: "Split the fee", to: feeLink(toSplit), alert: true }
          : { label: "Match fees", value: "Settled", sub: "No fees outstanding", action: "Fee history", to: "/payments" }) }} />
      </HomeGrid>
      <CaptainPollCard onOpen={openPoll} />
      <section className="mt-8">
        <div className="mb-3 flex items-end justify-between"><h2 className="text-title">Upcoming matches</h2><Button variant="ghost" size="sm" onClick={() => nav("/matches")} trailing="arrow_forward">All</Button></div>
        {q.isPending ? <Skeleton className="h-40" /> : matches.length ? (
          <Stagger className="flex flex-col gap-3">
            {matches.slice(0, 4).map((m) => {
              const short = m.composition?.vacancies ?? 0;
              return (
                <Item key={m.id}><Card onClick={() => nav(`/match/${m.id}`)} className="flex items-center gap-4">
                  <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-deep"><span className="text-micro font-semibold uppercase">{when(m.start_at, { month: "short" })}</span><span className="text-title leading-none">{when(m.start_at, { day: "numeric" })}</span></div>
                  <div className="min-w-0 flex-1"><div className="truncate text-title">{m.title}</div><Muted>{when(m.start_at, { weekday: "short", hour: "numeric", minute: "2-digit" })} · {m.venue?.name ?? m.team_name}</Muted></div>
                  {short > 0 ? <span className="rounded-full bg-dot-soft px-3 py-1 text-micro font-semibold text-dot">{short} short</span> : <Icon name="chevron_right" className="text-muted" />}
                </Card></Item>
              );
            })}
          </Stagger>
        ) : <Card className="text-center"><Icon name="sports_cricket" size={32} className="text-accent" /><p className="text-body mt-2">No matches coming up.</p><Button className="mt-3" onClick={() => nav("/match/new")} icon="add">Create a match</Button></Card>}
      </section>
      {owed > 0 ? (
        <Reveal className="mt-8"><Card className="flex items-center gap-4 bg-hero text-ink">
          <div className="flex-1"><Kicker className="text-muted">Still to collect</Kicker><div className="text-display tabular"><CountUp value={owed / 100} format={(n) => `₹${Math.round(n).toLocaleString("en-IN")}`} /></div></div>
          <Button variant="secondary" onClick={() => nav("/payments")} trailing="arrow_forward">Collect</Button>
        </Card></Reveal>
      ) : null}
    </Page>
  );
}
