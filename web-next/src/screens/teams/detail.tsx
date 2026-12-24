/**
 * Team profile. Header, four tappable figures, then tabs: Overview (next fixture, open positions, join requests),
 * Team players (members, invites, requests), Results (last match, recent results, record, contributions, rivalries).
 * Results and the figures come from the team record (results the captain adds after each match plus confirmed fixtures). Captains and co-captains
 * manage members and edit the team; others can request to join or accept an invitation.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { Header } from "@/components/shell";
import { OUTCOME, TeamRecordSection, useTeamRecord } from "@/components/team-record";
import { Item, Page, Reveal, Stagger } from "@/components/motion";
import { CATEGORIES, CATEGORY_LABEL, Crest, FORMATS, FORMAT_LABEL, FormatChips, Notice, PersonRow, SectionHead, Sheet, memberRoleLabel, place, ratingText } from "@/components/team-bits";
import { Button, Card, Chip, Empty, Field, Icon, Kicker, Muted, Segmented, Skeleton, TextArea, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";
import { plural, roleLabel, rupees, when } from "@/lib/format";

type Dash = S<"TeamDashboardOut">;
type TeamOut = S<"TeamOut">;
type Roster = S<"RosterEntry">;
type Fixture = S<"FixtureOut">;
type Update = S<"TeamUpdateIn">;
type Tab = "overview" | "players" | "results";

export default function TeamScreen() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const reloadMe = useAuth((s) => s.reload);
  const [tab, setTab] = useState<Tab>("overview");
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [focus, setFocus] = useState<Roster | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const dash = useQuery({ queryKey: ["team", id, "dashboard"], queryFn: () => api<Dash>(`/teams/${id}/dashboard`), enabled: !!id });
  const me = useAuth((s) => s.user);
  const myRole = dash.data?.my_membership;
  useEffect(() => { if (myRole === "admin" && me && !isCaptain(me)) void reloadMe(); }, [myRole, me, reloadMe]);
  const team = useQuery({ queryKey: ["team", id], queryFn: () => api<TeamOut>(`/teams/${id}`), enabled: !!id });
  const record = useTeamRecord(id);
  const tabsRef = useRef<HTMLDivElement>(null);
  const go = (to: Tab) => { setTab(to); requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })); };

  const refresh = () => { void qc.invalidateQueries({ queryKey: ["team", id] }); void qc.invalidateQueries({ queryKey: ["teams"] }); };
  const act = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; ok?: string }) => run(),
    onSuccess: (_, v) => { refresh(); void reloadMe(); setFocus(null); if (v.ok) setNote({ tone: "ok", text: v.ok }); },
    onError: (e) => setNote({ tone: "bad", text: errorText(e) }),
  });
  const run = (run: () => Promise<unknown>, ok?: string) => act.mutate({ run, ok });

  if (dash.isPending) {
    return (
      <Page>
        <Header title="Team" back />
        <div className="flex flex-col gap-3 px-5"><Skeleton className="h-44" /><Skeleton className="h-20" /><Skeleton className="h-40" /></div>
      </Page>
    );
  }
  if (dash.isError) {
    return (
      <Page>
        <Header title="Team" back />
        <div className="px-5"><Empty icon="error" title="Couldn't load this team" body={errorText(dash.error)} action={<Button variant="secondary" onClick={() => dash.refetch()}>Try again</Button>} /></div>
      </Page>
    );
  }

  const d = dash.data;
  const t = team.data;
  const cover = mediaUrl(d.team.cover_image);
  const rec = d.record;
  const tally = record.data?.total;
  const results = record.data?.recent ?? [];
  const last = results[0];
  const played = tally?.played ?? rec?.matches ?? d.team.matches ?? 0;
  const winPct = tally?.win_pct ?? rec?.win_pct ?? null;
  const category = CATEGORY_LABEL[t?.category ?? ""];
  const invited = d.roster.filter((m) => m.member_status === "invited");
  const active = d.roster.filter((m) => m.member_status !== "invited");
  const openMatches = (t?.upcoming_matches ?? []).filter((m) => m.vacancies > 0);

  return (
    <Page>
      <Header title={d.can_manage ? "My team" : "Team"} kicker={d.can_manage ? "You manage this team" : CATEGORY_LABEL[t?.category ?? ""] ?? "Profile"} back
        trailing={<button type="button" aria-label="Share team" onClick={() => share(d)} className="grid size-10 place-items-center rounded-full bg-surface hairline text-ink"><Icon name="ios_share" size={20} /></button>} />

      <div className="flex flex-col gap-6 px-5 pb-28">
        {/* Header */}
        <Reveal>
          <header className="relative overflow-hidden rounded-card bg-ink text-bg shadow-card">
            {cover ? <img src={cover} alt="" className="absolute inset-0 size-full object-cover opacity-20" /> : null}
            <div aria-hidden className="absolute inset-0 bg-[radial-gradient(120%_90%_at_100%_0%,rgba(255,255,255,0.14),transparent_60%)]" />
            <div className="relative p-5">
              <div className="flex items-center gap-4">
                <Crest team={d.team} size={68} className="ring-2 ring-white/25" />
                <div className="min-w-0 flex-1">
                  {category ? <p className="text-[10px] font-semibold uppercase leading-4 tracking-[0.18em] opacity-70">{category} team</p> : null}
                  <h2 className="mt-0.5 break-words text-display leading-[1.05] text-bg">{d.team.team_name}</h2>
                  <p className="mt-1 flex items-center gap-1 text-small opacity-80"><Icon name="location_on" size={16} /><span className="truncate">{place(d.team.area, d.team.city)}</span></p>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/15 pt-3">
                <button type="button" onClick={() => nav(`/captain/${d.captain.id}`)} className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left">
                  <Icon name="shield_person" size={18} className="shrink-0 opacity-70" />
                  <span className="min-w-0"><span className="block text-[10px] font-semibold uppercase leading-4 tracking-[0.14em] opacity-60">Captain</span><span className="block truncate text-small font-semibold">{d.captain.full_name}</span></span>
                </button>
                {last ? (
                  <button type="button" onClick={() => go("results")} aria-label={`Last match: ${OUTCOME[last.outcome].label}`} className="flex min-h-9 shrink-0 items-center gap-2 text-right">
                    <span><span className="block text-[10px] font-semibold uppercase leading-4 tracking-[0.14em] opacity-60">Last match</span><span className="block text-small font-semibold">{OUTCOME[last.outcome].label}</span></span>
                    <span className={cx("grid size-8 place-items-center rounded-full text-micro font-semibold", OUTCOME[last.outcome].soft)}>{OUTCOME[last.outcome].short}</span>
                  </button>
                ) : null}
              </div>
              {d.rank_city || d.streak || d.includes_demo_data ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {d.rank_city ? <span className="inline-flex items-center gap-1 rounded-full bg-white/12 px-2.5 py-1 text-micro font-semibold"><Icon name="military_tech" size={16} />#{d.rank_city} in {d.team.city ?? "city"}</span> : null}
                  {d.streak ? <span className="inline-flex items-center gap-1 rounded-full bg-white/12 px-2.5 py-1 text-micro font-semibold"><Icon name="local_fire_department" size={16} />{d.streak}</span> : null}
                  {d.includes_demo_data ? <span className="rounded-full bg-white/12 px-2.5 py-1 text-micro font-semibold">Demo data</span> : null}
                </div>
              ) : null}
            </div>
          </header>
        </Reveal>

        <div className="grid grid-cols-4 gap-2" role="group" aria-label="Team figures">
          <Figure value={ratingText(d.team.rating)} label="Rating" hint="How it works" accent onClick={() => nav("/about-ratings")} />
          <Figure value={played} label="Played" hint="See results" onClick={() => go("results")} />
          <Figure value={winPct != null ? `${Math.round(winPct)}%` : "—"} label="Win rate" hint="See record" onClick={() => go("results")} />
          <Figure value={active.length} label="Players" hint="See players" onClick={() => go("players")} />
        </div>

        {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}

        {/* Membership actions for non-managers */}
        {!d.can_manage ? (
          <div className="flex flex-col gap-2">
            {d.my_membership === "invited" ? (
              <div className="flex gap-2">
                <Button size="lg" full icon="check" loading={act.isPending} onClick={() => run(() => api(`/teams/${id}/membership/accept`, { method: "POST" }), "Welcome to the team!")}>Accept invitation</Button>
                <Button size="lg" variant="secondary" loading={act.isPending} onClick={() => run(() => api(`/teams/${id}/membership/decline`, { method: "POST" }), "Invitation declined.")}>Decline</Button>
              </div>
            ) : null}
            {!d.my_membership ? <Button size="lg" full icon="person_add" loading={act.isPending} onClick={() => run(() => api(`/teams/${id}/join-requests`, { method: "POST" }), "Request sent. The captain will review it.")}>Join team</Button> : null}
            {d.my_membership === "requested" ? <Notice tone="warn">Join request pending. The captain will review it.</Notice> : null}
          </div>
        ) : null}

        {d.description ? <p className="text-body text-ink-2">{d.description}</p> : null}
        {t?.preferred_formats?.length ? <FormatChips formats={t.preferred_formats} /> : null}

        <div ref={tabsRef} className="scroll-mt-20"><Segmented<Tab> value={tab} onChange={setTab} label="Section" options={[{ value: "overview", label: "Overview" }, { value: "players", label: "Team players" }, { value: "results", label: "Results" }]} /></div>

        {tab === "overview" ? (
          <Stagger className="flex flex-col gap-6">
            {d.can_manage ? (
              <Item className="grid grid-cols-3 gap-2">
                <Action icon="calendar_add_on" label="New match" onClick={() => nav(`/match/new?team=${d.team.id}`)} />
                <Action icon="person_search" label="Find players" onClick={() => nav(openMatches[0] ? `/match/${openMatches[0].id}/players` : "/find-players")} />
                <Action icon="edit" label="Edit team" onClick={() => setEditOpen(true)} />
              </Item>
            ) : null}

            {d.can_manage && openMatches.length ? (
              <Item className="flex flex-col gap-3">
                <SectionHead title="Open positions" />
                {openMatches.map((m) => (
                  <Card key={m.id} onClick={() => nav(`/players?match=${m.id}`)} className="flex items-center gap-3 p-4">
                    <div className="grid size-11 place-items-center rounded-full bg-dot/15 text-dot"><Icon name="person_add" size={22} /></div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-body font-semibold">{m.title}</div>
                      <Muted>{when(m.start_at)} · {m.format} · {rupees(m.per_head_fee_paise)} a head</Muted>
                    </div>
                    <Chip tone="dot">{plural(m.vacancies, "spot")}</Chip>
                  </Card>
                ))}
              </Item>
            ) : null}

            {d.can_manage && d.join_requests.length ? (
              <Item className="flex flex-col gap-3">
                <SectionHead title={`Join requests (${d.join_requests.length})`} />
                {d.join_requests.map((m) => (
                  <div key={m.user.id} className="flex flex-col gap-3 rounded-card bg-accent-soft p-4 hairline">
                    <PersonRow user={m.user} sub={<>{m.primary_role ? roleLabel(m.primary_role) : "Player"} · rating {ratingText(m.rating)}</>} onClick={() => nav(`/player/${m.user.id}`)} />
                    <div className="flex gap-2">
                      <Button size="sm" full loading={act.isPending} onClick={() => run(() => api(`/teams/${id}/join-requests/${m.user.id}/approve`, { method: "POST" }), `${m.user.full_name} added to the team.`)}>Approve</Button>
                      <Button size="sm" full variant="secondary" loading={act.isPending} onClick={() => run(() => api(`/teams/${id}/join-requests/${m.user.id}/decline`, { method: "POST" }))}>Decline</Button>
                    </div>
                  </div>
                ))}
              </Item>
            ) : null}

            {d.awaiting_action.filter((f) => f.actions.length).length ? (
              <Item className="flex flex-col gap-3">
                <SectionHead title="Needs action" />
                {d.awaiting_action.filter((f) => f.actions.length).map((f) => <FixtureRow key={f.id} f={f} me={d.team.id} />)}
              </Item>
            ) : null}

            <Item className="flex flex-col gap-3">
              <SectionHead title="Upcoming fixtures" action={d.upcoming.length > 1 ? "All matches" : undefined} onAction={() => nav("/matches")} />
              {d.upcoming.length ? d.upcoming.slice(0, 3).map((f) => <FixtureRow key={f.id} f={f} me={d.team.id} />)
                : <Empty icon="event_upcoming" title="Nothing scheduled" body={d.can_manage ? "Create a match or challenge a team nearby." : "Fixtures appear here once the captain schedules them."}
                  action={d.can_manage ? <Button variant="secondary" icon="calendar_add_on" onClick={() => nav(`/match/new?team=${d.team.id}`)}>Create a match</Button> : undefined} />}
            </Item>

            {d.cricheroes_team_url ? (
              <Item>
                <a href={d.cricheroes_team_url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-card bg-surface hairline p-4">
                  <Icon name="open_in_new" size={22} className="text-accent-deep" />
                  <div className="flex-1"><div className="text-body font-semibold">CricHeroes profile</div><Muted>Scorecards and stats on cricheroes.in</Muted></div>
                </a>
              </Item>
            ) : null}
          </Stagger>
        ) : null}

        {tab === "players" ? (
          <Stagger className="flex flex-col gap-6">
            {d.can_manage ? <Item><Button variant="secondary" full icon="link" onClick={() => setInviteOpen(true)}>Invite by link</Button></Item> : null}
            <Item className="flex flex-col gap-2">
              {active.map((m) => (
                <PersonRow key={m.user.id} user={m.user}
                  sub={<>{memberRoleLabel[m.member_role] ?? m.member_role}{m.primary_role ? ` · ${roleLabel(m.primary_role)}` : ""} · rating {ratingText(m.rating)}</>}
                  trailing={<div className="flex items-center gap-2">
                    {m.available_next_7_days === true ? <span title="Available this week" className="size-2.5 rounded-full bg-ok" /> : m.available_next_7_days === false ? <span title="Unavailable this week" className="size-2.5 rounded-full bg-line" /> : null}
                    {m.member_role === "captain" ? <Icon name="shield" filled size={20} className="text-accent-deep" /> : m.member_role === "admin" || m.member_role === "moderator" ? <Icon name="shield" size={20} className="text-muted" /> : null}
                    <Icon name={d.can_manage && m.member_role !== "captain" ? "more_horiz" : "chevron_right"} size={22} className="text-muted" />
                  </div>}
                  onClick={() => (d.can_manage && m.member_role !== "captain" ? setFocus(m) : nav(`/player/${m.user.id}`))} />
              ))}
            </Item>
            {invited.length ? (
              <Item className="flex flex-col gap-2">
                <SectionHead title={`Invited (${invited.length})`} />
                {invited.map((m) => (
                  <PersonRow key={m.user.id} user={m.user} dim sub="Invitation pending" onClick={() => (d.can_manage ? setFocus(m) : nav(`/player/${m.user.id}`))}
                    trailing={<Icon name={d.can_manage ? "more_horiz" : "chevron_right"} size={22} className="text-muted" />} />
                ))}
              </Item>
            ) : null}
            {d.can_manage && d.join_requests.length ? (
              <Item className="flex flex-col gap-2">
                <SectionHead title={`Requested to join (${d.join_requests.length})`} />
                {d.join_requests.map((m) => (
                  <PersonRow key={m.user.id} user={m.user} sub={m.primary_role ? roleLabel(m.primary_role) : "Player"} onClick={() => nav(`/player/${m.user.id}`)}
                    trailing={<div className="flex gap-1">
                      <Button size="sm" aria-label="Approve" icon="check" onClick={(e) => { e.stopPropagation(); run(() => api(`/teams/${id}/join-requests/${m.user.id}/approve`, { method: "POST" })); }} />
                      <Button size="sm" variant="secondary" aria-label="Decline" icon="close" onClick={(e) => { e.stopPropagation(); run(() => api(`/teams/${id}/join-requests/${m.user.id}/decline`, { method: "POST" })); }} />
                    </div>} />
                ))}
              </Item>
            ) : null}
          </Stagger>
        ) : null}

        {tab === "results" ? (
          <Stagger className="flex flex-col gap-6">
            <Item className="flex flex-col gap-3">
              <SectionHead title="Last match" />
              {last ? (
                <button type="button" disabled={!last.match_id} onClick={() => nav(`/match/${last.match_id}`)} aria-label={`Last match: ${OUTCOME[last.outcome].label}. ${last.title}`} className="flex w-full items-center gap-4 rounded-card bg-surface p-4 text-left shadow-card hairline transition-transform active:scale-[0.985]">
                  <span className={cx("grid size-14 shrink-0 place-items-center rounded-full", OUTCOME[last.outcome].soft)}><Icon name={OUTCOME[last.outcome].icon} size={28} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-title leading-tight">{OUTCOME[last.outcome].label}</div>
                    <div className="truncate text-body">{last.title}</div>
                    <Muted>{when(last.start_at, { weekday: "short", day: "numeric", month: "short" })}</Muted>
                  </div>
                  {last.match_id ? <Icon name="chevron_right" size={22} className="text-muted" /> : null}
                </button>
              ) : record.isPending ? <Skeleton className="h-20" />
                : <Empty icon="scoreboard" title="No results yet" body={d.can_manage ? "After each match, add the result and it shows here." : "Results show here after the captain adds them."} />}
            </Item>
            {results.length > 1 ? (
              <Item className="flex flex-col gap-2">
                <SectionHead title="Earlier results" />
                {results.slice(1).map((r, i) => (
                  <button type="button" key={`${r.match_id ?? r.fixture_id ?? i}`} disabled={!r.match_id} onClick={() => nav(`/match/${r.match_id}`)} className="flex w-full items-center gap-3 rounded-card bg-surface p-3.5 text-left shadow-card hairline transition-transform active:scale-[0.985]">
                    <span className={cx("grid size-9 shrink-0 place-items-center rounded-full text-micro font-semibold", OUTCOME[r.outcome].soft)}>{OUTCOME[r.outcome].short}</span>
                    <div className="min-w-0 flex-1"><div className="truncate text-body font-semibold">{r.title}</div><Muted>{when(r.start_at, { weekday: "short", day: "numeric", month: "short" })}</Muted></div>
                    <span className="text-small text-ink-2">{OUTCOME[r.outcome].label}</span>
                  </button>
                ))}
              </Item>
            ) : null}
            {d.contributions.length ? (
              <Item className="flex flex-col gap-2">
                <SectionHead title="Player contributions" />
                {d.contributions.map((c) => (
                  <PersonRow key={c.user.id} user={c.user} onClick={() => nav(`/player/${c.user.id}`)}
                    sub={<>{plural(c.matches, "match", "matches")} · {c.runs} runs · {plural(c.wickets, "wicket")} · {plural(c.catches, "catch", "catches")}</>}
                    trailing={c.impact != null ? <div className="text-right"><div className="text-title leading-none">{c.impact.toFixed(1)}</div><Muted>impact</Muted></div> : undefined} />
                ))}
              </Item>
            ) : null}
            {d.head_to_head.length ? (
              <Item className="flex flex-col gap-2">
                <SectionHead title="Rivalries" />
                {d.head_to_head.map((h) => (
                  <Card key={h.team_b.id} onClick={() => nav(`/team/${h.team_b.id}`)} className="flex items-center gap-3 p-4">
                    <Crest team={h.team_b} size={44} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-body font-semibold">vs {h.team_b.team_name}</div>
                      <Muted>{plural(h.played, "game")} · won {h.a_wins} · lost {h.b_wins}{h.tied ? ` · tied ${h.tied}` : ""}</Muted>
                    </div>
                  </Card>
                ))}
              </Item>
            ) : null}
          </Stagger>
        ) : null}

        {tab !== "players" ? <TeamRecordSection teamId={d.team.id} teamName={d.team.team_name} /> : null}
      </div>

      {/* Member actions */}
      <Sheet open={!!focus} onClose={() => setFocus(null)} title={focus?.user.full_name}>
        {focus ? (
          <>
            <Button variant="secondary" full icon="person" onClick={() => { setFocus(null); nav(`/player/${focus.user.id}`); }}>View profile</Button>
            {focus.member_status !== "invited" && d.my_membership === "captain" ? (
              focus.member_role === "admin" || focus.member_role === "moderator"
                ? <Button variant="secondary" full icon="remove_moderator" loading={act.isPending} onClick={() => run(() => api(`/teams/${id}/members/${focus.user.id}`, { method: "PUT", body: { member_role: "member" } }), `${focus.user.full_name} is now a member.`)}>Remove as co-captain</Button>
                : <>
                    <Button variant="secondary" full icon="shield_person" loading={act.isPending} onClick={() => run(() => api(`/teams/${id}/members/${focus.user.id}`, { method: "PUT", body: { member_role: "admin" } }), `${focus.user.full_name} is now co-captain. Their captain tools are switched on.`)}>Make co-captain</Button>
                    <p className="text-small text-ink-2">A co-captain manages {d.team.team_name} with you: creating matches, inviting players, splitting fees and adding results. Their Captain hub switches on. You stay captain.</p>
                  </>
            ) : null}
            <Button variant="danger" full icon={focus.member_status === "invited" ? "cancel" : "person_remove"} loading={act.isPending}
              onClick={() => run(() => api(`/teams/${id}/members/${focus.user.id}`, { method: "DELETE" }), focus.member_status === "invited" ? "Invitation cancelled." : `${focus.user.full_name} removed.`)}>
              {focus.member_status === "invited" ? "Cancel invitation" : "Remove from team"}
            </Button>
          </>
        ) : null}
      </Sheet>

      {t ? <InviteSheet open={inviteOpen} onClose={() => setInviteOpen(false)} teamId={id} teamName={t.team_name} /> : null}

      {t ? <EditSheet open={editOpen} onClose={() => setEditOpen(false)} team={t} busy={act.isPending}
        onSave={(body) => { setEditOpen(false); run(() => api(`/teams/${id}`, { method: "PUT", body }), "Team updated."); }} /> : null}
    </Page>
  );
}

function share(d: Dash) {
  const text = `${d.team.team_name} on OneShort · rating ${ratingText(d.team.rating)}`;
  const url = `${location.origin}/team/${d.team.id}`;
  if (navigator.share) void navigator.share({ title: d.team.team_name, text, url }).catch(() => undefined);
  else void navigator.clipboard?.writeText(`${text} ${url}`);
}

/** One of the four figures under the header: a number that opens the part of the page it summarises. */
function Figure({ value, label, hint, accent, onClick }: { value: ReactNode; label: string; hint: string; accent?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`${label}: ${String(value)}. ${hint}`} className="min-w-0 rounded-2xl bg-surface hairline px-1 py-3 text-center shadow-card transition-transform active:scale-[0.97]">
      <span className={cx("block text-title leading-none tabular", accent ? "text-accent-deep" : "text-ink")}>{value}</span>
      <span className="mt-1.5 block truncate text-[10px] font-semibold uppercase leading-4 tracking-[0.1em] text-ink-2">{label}</span>
      <Icon name="expand_more" size={16} className="mx-auto mt-0.5 block text-accent-deep" />
    </button>
  );
}

function Action({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex flex-col items-center gap-2 rounded-card bg-surface hairline p-4 text-center shadow-card active:scale-[0.98]">
      <span className="grid size-11 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name={icon} size={22} /></span>
      <span className="text-small font-semibold">{label}</span>
    </button>
  );
}

function FixtureRow({ f, me }: { f: Fixture; me: string }) {
  const nav = useNavigate();
  const opp = f.home_team.id === me ? f.away_team : f.home_team;
  const won = f.result?.winner_team_id ? f.result.winner_team_id === me : null;
  return (
    <Card onClick={() => nav(`/match/${f.id}`)} className="flex items-center gap-3 p-4">
      <Crest team={opp} size={44} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-body font-semibold">vs {opp.team_name}</div>
        <Muted className="truncate">{when(f.start_at)} · {FORMAT_LABEL[f.format] ?? f.format}{f.venue?.area ? ` · ${f.venue.area}` : ""}</Muted>
      </div>
      {f.status === "completed" && f.result ? <Chip tone={won === null ? "neutral" : won ? "ok" : "bad"}>{won === null ? "Tied" : won ? "Won" : "Lost"}</Chip>
        : f.status === "cancelled" ? <Chip>Cancelled</Chip>
        : f.actions.length ? <Chip tone="dot">{f.actions[0]?.replace(/_/g, " ")}</Chip>
        : <Icon name="chevron_right" size={22} className="text-muted" />}
    </Card>
  );
}

/** The team's invite link: made the first time the sheet opens, then shared. Anyone who opens it can join the team. */
function InviteSheet({ open, onClose, teamId, teamName }: { open: boolean; onClose: () => void; teamId: string; teamName: string }) {
  const qc = useQueryClient();
  const key = ["team", teamId, "invite-link"];
  const link = useQuery({ queryKey: key, queryFn: () => api<S<"TeamInviteLinkOut">>(`/teams/${teamId}/invite-link`, { method: "POST" }), enabled: open, staleTime: 60_000 });
  const off = useMutation({ mutationFn: () => api(`/teams/${teamId}/invite-link`, { method: "DELETE" }), onSuccess: () => { qc.removeQueries({ queryKey: key }); onClose(); } });
  const [copied, setCopied] = useState(false);
  const url = link.data?.url ?? "";
  const text = `Join ${teamName} on OneShort: ${url}`;
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* the link stays on screen to copy by hand */ } };
  const share = () => { if (navigator.share) void navigator.share({ text }).catch(() => {}); else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener"); };
  return (
    <Sheet open={open} onClose={onClose} title="Invite by link">
      <Muted>Share this link in your team's WhatsApp group. Anyone who opens it can join {teamName}. New players sign up first.</Muted>
      {link.isPending ? <Skeleton className="h-14" /> : link.isError ? (
        <div><p role="alert" className="text-small text-bad">{errorText(link.error)}</p><Button className="mt-2" size="sm" variant="secondary" onClick={() => void link.refetch()}>Try again</Button></div>
      ) : (
        <>
          <div className="rounded-2xl bg-surface-2 p-4" role="group" aria-label="Team invite link">
            <div className="break-all text-body font-semibold">{url}</div>
            <div className="mt-1 text-micro text-muted">{link.data.joined === 0 ? "Nobody has joined with this link yet." : `${link.data.joined} joined with this link.`}</div>
          </div>
          <Button full size="lg" icon="share" onClick={share}>Share link</Button>
          <Button full variant="secondary" icon={copied ? "check" : "content_copy"} onClick={() => void copy()}>{copied ? "Copied" : "Copy link"}</Button>
          <Button full variant="ghost" size="sm" icon="link_off" loading={off.isPending} onClick={() => { if (confirm("Turn this link off? People who have not joined yet will need a new link.")) off.mutate(); }}>Turn this link off</Button>
          {off.isError ? <p role="alert" className="text-small text-bad">{errorText(off.error)}</p> : null}
        </>
      )}
    </Sheet>
  );
}

function EditSheet({ open, onClose, team, onSave, busy }: { open: boolean; onClose: () => void; team: TeamOut; onSave: (body: Update) => void; busy: boolean }) {
  const [name, setName] = useState(team.team_name);
  const [description, setDescription] = useState(team.description ?? "");
  const [area, setArea] = useState(team.area ?? "");
  const [city, setCity] = useState(team.city ?? "");
  const [category, setCategory] = useState(team.category);
  const [formats, setFormats] = useState<S<"FixtureFormat">[]>(team.preferred_formats ?? []);
  const [chUrl, setChUrl] = useState(team.cricheroes_team_url ?? "");
  const ready = name.trim().length >= 2 && area.trim().length >= 2 && city.trim().length >= 2;
  return (
    <Sheet open={open} onClose={onClose} title="Edit team">
      <div className="flex max-h-[70vh] flex-col gap-3 overflow-y-auto pr-1">
        <Field label="Team name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        <Field label="Area" value={area} onChange={(e) => setArea(e.target.value)} maxLength={80} />
        <Field label="City" value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} />
        <Kicker>Type</Kicker>
        <div className="flex flex-wrap gap-2">{CATEGORIES.map((c) => <Chip key={c} on={category === c} onClick={() => setCategory(c)}>{CATEGORY_LABEL[c]}</Chip>)}</div>
        <Kicker>Formats</Kicker>
        <div className="flex flex-wrap gap-2">{FORMATS.map((f) => <Chip key={f} on={formats.includes(f)} onClick={() => setFormats((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]))}>{FORMAT_LABEL[f]}</Chip>)}</div>
        <TextArea label="About the team" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={600} />
        <Field label="CricHeroes team link" leading="link" inputMode="url" value={chUrl} onChange={(e) => setChUrl(e.target.value)} placeholder="https://cricheroes.in/team-profile/…" />
      </div>
      <Button full size="lg" disabled={!ready} loading={busy}
        onClick={() => onSave({ team_name: name.trim(), description: description.trim() || null, area: area.trim(), city: city.trim(), category, preferred_formats: formats, cricheroes_team_url: chUrl.trim() || null })}>
        Save changes
      </Button>
    </Sheet>
  );
}
