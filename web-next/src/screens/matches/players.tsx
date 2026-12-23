/**
 * Captain "find players" for a match: say how many of each role you need and how far to look, watch the
 * radar while the server matches declared availability, pick players grouped by role, and invite them.
 * Below, the live request board shows who's waiting, accepted or declined; confirm spots, chat, close or
 * reopen the request, change the match time, or call it off. "Day & time" searches without a match.
 * Route /match/:id/players. Mirrors mobile/src/app/match/players.tsx (which took ?match=).
 */
import { formatDateTime, type S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { BottomBar, CancelMatch, CaptainOnly, ChatButtons, ChipScroll, FillBar, Fold, Group, MatchTimeTools, Radar, RoleStepper, usePos, type Match } from "@/components/challenge-bits";
import { ErrorBox } from "@/components/money-bits";
import { OneShortPanel, useOneShort } from "@/components/one-short";
import { Item, Page, Stagger } from "@/components/motion";
import { Header } from "@/components/shell";
import { Notice } from "@/components/team-bits";
import { Avatar, Button, Card, Chip, Empty, Icon, Kicker, Muted, Segmented, Skeleton, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { roleLabel } from "@/lib/format";

type Result = S<"PlayerResultOut">;
type SearchOut = { data: Result[]; meta: S<"PlayerSearchMeta"> };
type Invitation = S<"InvitationOut">;
type Role = Result["primary_role"];

const ROLES: { v: Role; l: string }[] = [{ v: "batsman", l: "Batters" }, { v: "bowler", l: "Bowlers" }, { v: "all_rounder", l: "All-rounders" }, { v: "wicketkeeper", l: "Wicketkeeper" }];
const WINDOWS = [
  { v: "morning", l: "Morning", sub: "7–11 AM", s: [7, 0], e: [11, 0] },
  { v: "afternoon", l: "Afternoon", sub: "12–4 PM", s: [12, 0], e: [16, 0] },
  { v: "evening", l: "Evening", sub: "4:30–8 PM", s: [16, 30], e: [20, 0] },
  { v: "night", l: "Night", sub: "8 PM–12 AM", s: [20, 0], e: [24, 0] },
] as const;
const RADII = [5, 10, 20] as const;
const OPEN = ["published", "recruiting", "squad_confirmed"];

function nextDays(n = 7) {
  const base = new Date(); base.setHours(0, 0, 0, 0);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(base); d.setDate(base.getDate() + i);
    return { key: d.toISOString(), label: i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" }), date: d };
  });
}
function at(day: Date, [h, m]: readonly [number, number]) { const d = new Date(day); d.setHours(h, m, 0, 0); return d; }

export default function MatchPlayersScreen() {
  return <Page><CaptainOnly><FindPlayers /></CaptainOnly></Page>;
}

function FindPlayers() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { pos, exact } = usePos();
  const matches = useQuery({ queryKey: ["my-matches"], queryFn: () => api<{ data: Match[] }>("/matches", { query: { role: "captain", when: "upcoming" } }) });
  const one = useQuery({ queryKey: ["match", id], enabled: !!id, queryFn: () => api<Match>(`/matches/${id}`) });
  const open = (matches.data?.data ?? []).filter((m) => m.viewer_relation === "manager" && OPEN.includes(m.match_status));
  const match = one.data && one.data.viewer_relation === "manager" && OPEN.includes(one.data.match_status) ? one.data : null;

  // "One Short?" sits beside the manual search when the site has it switched on; manual stays the default
  const oneShort = useOneShort();
  const [sp, setSp] = useSearchParams();
  const way: "auto" | "manual" = oneShort.on && sp.get("way") === "one-short" ? "auto" : "manual";
  const setWay = (w: "auto" | "manual") => setSp(w === "auto" ? { way: "one-short" } : {}, { replace: true });
  const [mode0, setMode] = useState<"match" | "window">("match");
  const mode = way === "auto" ? "match" : mode0;   // "One Short?" always works from a real match
  const days = useMemo(() => nextDays(), []);
  const [day, setDay] = useState((days.find((d) => d.date.getDay() === 6) ?? days[0]!).key);
  const [win, setWin] = useState<(typeof WINDOWS)[number]["v"]>("morning");
  const [counts, setCounts] = useState<Record<Role, number>>({ batsman: 0, bowler: 1, all_rounder: 0, wicketkeeper: 0 });
  const [radius, setRadius] = useState<(typeof RADII)[number]>(10);
  const [minRating, setMinRating] = useState<number | null>(null);
  const [stage, setStage] = useState<"form" | "searching" | "results">("form");
  const [picked, setPicked] = useState<Record<string, Role | null>>({});
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [result, setResult] = useState<SearchOut | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const playsFree = useMemo(() => new Set((result?.data ?? []).filter((p) => p.contribution === "non_payee").map((p) => p.player.id)), [result]);

  const useMatch = mode === "match" && !!match;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const role_counts = Object.fromEntries(Object.entries(counts).filter(([, k]) => k > 0));
  const w = WINDOWS.find((x) => x.v === win)!;
  const dayDate = days.find((d) => d.key === day)!.date;

  const search = async () => {
    setErr(null); setNotice(null); setPicked({}); setStage("searching");
    window.scrollTo({ top: 0, behavior: "smooth" });
    const body = useMatch
      ? { match_id: match!.id, radius_km: radius, role_counts, min_rating: minRating, page_size: 50 }
      : { start_at: at(dayDate, w.s).toISOString(), end_at: at(dayDate, w.e).toISOString(), location: { lat: pos.lat, lng: pos.lng }, radius_km: radius, role_counts, min_rating: minRating, page_size: 50 };
    const started = Date.now();
    try {
      const r = await api<SearchOut>("/discovery/players", { method: "POST", body });
      await new Promise((ok) => setTimeout(ok, Math.max(0, 1400 - (Date.now() - started))));
      setResult(r); setStage("results");
    } catch (e) { setErr(e); setStage("form"); }
  };

  const invite = useMutation({
    mutationFn: () => api<S<"InvitationResultItem">[]>(`/matches/${match!.id}/invitations`, { method: "POST", body: { invites: Object.entries(picked).map(([player_id, role]) => ({ player_id, contribution_type: playsFree.has(player_id) ? "non_payee" : "payee", ...(role ? { proposed_role: role } : {}) })) } }),
    onSuccess: (r) => {
      const sent = r.filter((x) => x.ok).length;
      const only = r.length === 1 && r[0]!.ok ? r[0]!.invitation_id : null;
      if (only) { void qc.invalidateQueries({ queryKey: ["match-invitations", match!.id] }); nav(`/chat/${only}`); return; }   // one player: straight into the chat
      setNotice({ tone: "ok", text: `${sent} invitation${sent === 1 ? "" : "s"} sent${sent < r.length ? ` · ${r.length - sent} couldn't be sent` : ""}. You can message each player from the request board below.` });
      setPicked({});
      setResult((cur) => cur && { ...cur, data: cur.data.filter((p) => !r.some((x) => x.ok && x.player_id === p.player.id)) });
      void qc.invalidateQueries({ queryKey: ["match-invitations", match!.id] });
    },
    onError: (e) => setNotice({ tone: "bad", text: `Couldn't send invitations: ${errorText(e)}` }),
  });

  const groups = useMemo(() => {
    const data = result?.data ?? [];
    const wanted = Object.keys(role_counts) as Role[];
    if (!wanted.length) return [{ role: null as Role | null, need: 0, rows: data }];
    return wanted.map((role) => ({ role, need: counts[role], rows: data.filter((p) => p.matched_role === role) }));
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => { for (const k of [["my-matches"], ["match", id], ["matches"]]) void qc.invalidateQueries({ queryKey: k }); };

  return (
    <>
      <Header title="Find players" kicker={match?.title ?? "Fill your squad"} back />
      <AnimatePresence mode="wait" initial={false}>
        {stage === "searching" ? (
          <motion.div key="radar" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Radar title="Looking for players…" body={`${total ? `${total} needed · ` : ""}within ${radius} km of ${useMatch ? match!.venue.name ?? "the ground" : exact ? "you" : "Noida"}`} />
          </motion.div>
        ) : stage === "results" && result ? (
          <motion.div key="results" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <Results groups={groups} meta={result.meta} picked={picked} setPicked={setPicked} canInvite={useMatch} onEdit={() => setStage("form")}
              onInvite={() => invite.mutate()} inviting={invite.isPending} notice={notice} radius={radius} />
          </motion.div>
        ) : (
          <motion.div key="form" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex flex-col gap-10">
            {oneShort.on ? (
              <Segmented label="find-way" value={way} onChange={setWay} options={[{ value: "auto", label: "One Short?", icon: "bolt" }, { value: "manual", label: "Find manually", icon: "person_search" }]} />
            ) : null}
            <Group title={way === "auto" ? "For which match" : "When"}>
              {way === "manual" ? <Segmented label="find-mode" value={mode} onChange={setMode} options={[{ value: "match", label: "My match" }, { value: "window", label: "Day & time" }]} /> : null}
              {mode === "match" ? (
                one.isPending || matches.isPending ? <Skeleton className="h-20 rounded-card" /> : !open.length && !match ? (
                  <Empty icon="event" title="No open matches yet" body="Create a match first, or search by day and time." action={<Button onClick={() => nav(way === "auto" ? "/match/new?then=one-short" : "/match/new")}>Create match</Button>} />
                ) : (
                  <div className="overflow-hidden rounded-card bg-surface hairline">
                    {(match && !open.some((m) => m.id === match.id) ? [match, ...open] : open).map((m, i) => {
                      const on = m.id === match?.id;
                      return (
                        <button key={m.id} type="button" role="radio" aria-checked={on} onClick={() => nav(`/match/${m.id}/players${way === "auto" ? "?way=one-short" : ""}`, { replace: true })}
                          className={cx("flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left", i > 0 && "border-t border-line", on ? "bg-accent-soft" : "hover:bg-surface-2")}>
                          <span className="min-w-0 flex-1">
                            <span className={cx("block truncate text-body font-semibold", on && "text-accent-deep")}>{m.venue.name ?? m.title}</span>
                            <span className="block truncate text-micro text-muted">{formatDateTime(m.start_at, m.timezone)} · {m.composition.vacancies} open</span>
                          </span>
                          {m.venue.lat != null && m.venue.lng != null ? (
                            <a href={`https://www.google.com/maps/search/?api=1&query=${m.venue.lat},${m.venue.lng}`} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}
                              aria-label={`Open ${m.venue.name ?? "the ground"} in Maps`} className="grid size-11 place-items-center rounded-full bg-surface text-accent-deep hairline"><Icon name="map" size={20} /></a>
                          ) : null}
                          <Icon name={on ? "check_circle" : "radio_button_unchecked"} filled={on} className={on ? "text-accent" : "text-line-strong"} />
                        </button>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="flex flex-col gap-3">
                  <ChipScroll>{days.map((d) => <Chip key={d.key} on={d.key === day} onClick={() => setDay(d.key)}>{d.label}</Chip>)}</ChipScroll>
                  <div className="grid grid-cols-2 gap-2">
                    {WINDOWS.map((x) => {
                      const on = x.v === win;
                      return (
                        <button key={x.v} type="button" role="radio" aria-checked={on} onClick={() => setWin(x.v)}
                          className={cx("min-h-16 rounded-2xl px-4 py-3 text-left transition-colors", on ? "bg-accent-soft shadow-[inset_0_0_0_1.5px_var(--accent)]" : "bg-surface hairline")}>
                          <span className={cx("block text-body font-semibold", on && "text-accent-deep")}>{x.l}</span>
                          <span className="block text-micro text-muted">{x.sub}</span>
                        </button>
                      );
                    })}
                  </div>
                  <span className="inline-flex items-center gap-1 text-small text-muted"><Icon name="near_me" size={18} />{exact ? "Around your location" : "Around Noida (allow location for better results)"}</span>
                </div>
              )}
            </Group>

            {way === "auto" ? <OneShortPanel match={match} onNeedMatch={() => nav("/match/new?then=one-short")} /> : null}
            {way === "auto" ? null : useMatch ? (
              <>
                <MatchTimeTools m={match!} onDone={refresh} />
                <SquadSoFar match={match!} />
                <RegularsFirst matchId={match!.id} />
              </>
            ) : null}

            {way === "manual" ? (
              <>
            <Fold icon="groups" title="How many" summary={total ? `${ROLES.filter((r) => counts[r.v] > 0).map((r) => `${counts[r.v]} ${(counts[r.v] === 1 ? r.l.replace(/s$/, "") : r.l).toLowerCase()}`).join(", ")} · tap to change` : "Any role · tap to choose"}>
              {ROLES.map((r, i) => <div key={r.v} className={cx(i > 0 && "border-t border-line")}><RoleStepper label={r.l} value={counts[r.v]} onChange={(k) => setCounts({ ...counts, [r.v]: k })} /></div>)}
            </Fold>

            <Group title="Within">
              <div className="flex flex-wrap gap-2">
                {RADII.map((r) => <Chip key={r} on={radius === r} onClick={() => setRadius(r)}>{r} km</Chip>)}
                {([null, 4] as const).map((r) => <Chip key={String(r)} on={minRating === r} icon={r ? "star" : undefined} onClick={() => setMinRating(r)}>{r ? `${r}+ stars` : "Any rating"}</Chip>)}
              </div>
            </Group>

            {err ? <ErrorBox error={err} onRetry={() => void search()} /> : null}
            <BottomBar>
              <Button size="lg" full icon="person_search" disabled={mode === "match" && !match} onClick={() => void search()}>{total ? `Find ${total} player${total === 1 ? "" : "s"}` : "Find available players"}</Button>
            </BottomBar>
              </>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      {useMatch && stage !== "searching" ? <RequestBoard match={match!} onCancelled={() => { refresh(); nav("/matches", { replace: true }); }} /> : null}
    </>
  );
}

function SquadSoFar({ match }: { match: Match }) {
  const nav = useNavigate();
  const r = useQuery({ queryKey: ["roster", match.id], queryFn: () => api<S<"RosterOut">>(`/matches/${match.id}/roster`) });
  const rows = r.data?.active ?? [];
  return (
    <Group title={`In the squad · ${match.composition.confirmed_total}/${match.composition.capacity}`}>
      {r.isPending ? <Skeleton className="h-24 rounded-card" /> : r.isError ? <ErrorBox error={r.error} onRetry={() => void r.refetch()} /> : !rows.length ? <Muted>Nobody has joined yet.</Muted> : (
        <div className="overflow-hidden rounded-card bg-surface hairline">
          {rows.slice(0, 8).map((e, i) => (
            <div key={e.player.id} className={cx("flex min-h-12 items-center gap-3 px-4 py-2.5", i > 0 && "border-t border-line")}>
              <Avatar src={mediaUrl(e.player.profile_image)} name={e.player.full_name} size={32} />
              <span className="min-w-0 flex-1 truncate text-body">{e.player.full_name}{e.is_captain ? " (C)" : ""}</span>
              {e.commitment === "tentative" ? <Chip tone="warn">Tentative</Chip> : e.assigned_role ? <span className="text-micro text-muted">{roleLabel(e.assigned_role)}</span> : null}
            </div>
          ))}
          {rows.length > 8 ? <button type="button" onClick={() => nav(`/match/${match.id}`)} className="min-h-12 w-full border-t border-line px-4 text-left text-small font-semibold text-accent-deep">+{rows.length - 8} more</button> : null}
        </div>
      )}
    </Group>
  );
}

function RecordLine({ p }: { p: Result }) {
  const bits: string[] = [];
  if (p.matches_played) bits.push(`${p.matches_played} match${p.matches_played === 1 ? "" : "es"}`);
  if (p.experience_years) bits.push(`${p.experience_years} yr exp`);
  bits.push(`~${p.approx_distance_km} km`);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-micro">
      {p.average_rating != null && p.rating_count >= 3
        ? <span className="inline-flex items-center gap-0.5 text-ink"><Icon name="star" size={14} filled className="text-dot" />{p.average_rating.toFixed(1)}<span className="text-muted">({p.rating_count})</span></span>
        : <span className="text-muted">Not rated yet</span>}
      {p.rating_count >= 3 || p.matches_played >= 3 ? <span className="inline-flex items-center gap-0.5 text-ok"><Icon name="verified_user" size={14} />{Math.round(p.reliability_score)}% reliable</span> : null}
      <span className="text-muted">{bits.join(" · ")}</span>
    </div>
  );
}

function Results({ groups, meta, picked, setPicked, canInvite, onEdit, onInvite, inviting, notice, radius }: {
  groups: { role: Role | null; need: number; rows: Result[] }[]; meta: S<"PlayerSearchMeta">; picked: Record<string, Role | null>; setPicked: (p: Record<string, Role | null>) => void;
  canInvite: boolean; onEdit: () => void; onInvite: () => void; inviting: boolean; notice: { tone: "ok" | "bad"; text: string } | null; radius: number;
}) {
  const nav = useNavigate();
  const count = Object.keys(picked).length;
  return (
    <div className="flex flex-col gap-8">
      <div>
        <div className="flex items-center justify-between gap-3">
          <Chip tone={meta.total ? "ok" : "neutral"}>{meta.total} available · {radius} km</Chip>
          <Button variant="ghost" size="sm" icon="tune" onClick={onEdit}>Edit request</Button>
        </div>
        <h2 className="mt-3 text-display">{meta.total ? "Players ready to play" : "No one free yet"}</h2>
        <Muted className="mt-1">Ranked by role fit, distance, reliability and history with your team. Distances are approximate.</Muted>
      </div>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      {!meta.total ? <Empty icon="person_off" title="Nobody's availability matches" body="Try a wider radius, another time window, or fewer role requirements." action={<Button variant="secondary" onClick={onEdit}>Edit request</Button>} /> : null}
      {meta.total ? groups.map((g) => (
        <section key={g.role ?? "all"} className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-title">{g.role ? roleLabel(g.role) : "Available players"}</h3>
            {g.role ? <Chip tone={g.rows.length >= g.need ? "ok" : g.rows.length ? "warn" : "neutral"}>Need {g.need} · {g.rows.length} found</Chip> : null}
          </div>
          {!g.rows.length ? <Muted>No available {g.role ? roleLabel(g.role).toLowerCase() : "players"} in range for this time.</Muted> : null}
          <Stagger className="flex flex-col gap-2">
            {g.rows.map((p) => {
              const on = p.player.id in picked;
              return (
                <Item key={p.player.id}>
                  <button type="button" role="checkbox" aria-checked={on} aria-label={`${p.player.full_name}, ${roleLabel(p.primary_role)}`}
                    onClick={() => { const next = { ...picked }; if (on) delete next[p.player.id]; else next[p.player.id] = g.role ?? null; setPicked(next); }}
                    className={cx("flex w-full items-center gap-3 rounded-card p-4 text-left transition-colors", on ? "bg-accent-soft shadow-[inset_0_0_0_1.5px_var(--accent)]" : "bg-surface hairline")}>
                    <Avatar src={mediaUrl(p.player.profile_image)} name={p.player.full_name} size={46} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-body font-semibold">{p.player.full_name}</span>
                        {p.is_team_member ? <span className="kicker shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[0.65rem] text-ink-2">Team</span> : null}
                        {p.contribution === "non_payee" ? <span className="kicker shrink-0 rounded-full bg-dot-soft px-2 py-0.5 text-[0.65rem] text-dot">Plays free</span> : null}
                      </span>
                      <span className="truncate text-micro text-ink-2">{roleLabel(p.primary_role)}{p.role_match === "secondary" && g.role ? ` · also ${roleLabel(g.role).toLowerCase()}` : ""} · {p.availability_status === "available" ? "Available" : "Tentative"}</span>
                      <RecordLine p={p} />
                    </span>
                    <Icon name={on ? "check_circle" : "radio_button_unchecked"} size={26} filled={on} className={on ? "text-accent" : "text-line-strong"} />
                  </button>
                  {p.whatsapp_url ? (
                    <a href={p.whatsapp_url} target="_blank" rel="noopener" aria-label={`Message ${p.player.full_name} on WhatsApp`}
                      className="ml-auto mt-1 flex w-fit items-center gap-1.5 rounded-full px-3 py-1.5 text-small font-semibold text-ok hover:bg-ok-soft">
                      <Icon name="chat" size={18} /> WhatsApp {p.player.full_name.split(" ")[0]}
                    </a>
                  ) : null}
                </Item>
              );
            })}
          </Stagger>
        </section>
      )) : null}
      {meta.total ? (
        canInvite ? (
          <BottomBar><Button size="lg" full icon={count === 1 ? "chat_bubble" : "send"} disabled={!count} loading={inviting} onClick={onInvite}>{count === 1 ? "Send request and chat" : count ? `Send ${count} requests` : "Select a player to send a request"}</Button></BottomBar>
        ) : (
          <>
            <Notice tone="warn">Invitations are sent for a match. Create a match for this time, then invite these players from here.</Notice>
            <Button variant="secondary" full icon="add" onClick={() => nav("/match/new")}>Create a match</Button>
          </>
        )
      ) : null}
    </div>
  );
}

const STATUS: Record<string, { label: string; tone: "neutral" | "ok" | "warn" | "bad" | "dot" }> = {
  pending: { label: "Waiting", tone: "warn" }, accepted: { label: "Accepted", tone: "dot" }, confirmed: { label: "Confirmed", tone: "ok" },
  rejected: { label: "Declined", tone: "bad" }, expired: { label: "Expired", tone: "neutral" }, cancelled: { label: "Withdrawn", tone: "neutral" },
};

function RequestBoard({ match, onCancelled }: { match: Match; onCancelled: () => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const invs = useQuery({ queryKey: ["match-invitations", match.id], queryFn: () => api<Invitation[]>(`/matches/${match.id}/invitations`), refetchInterval: 15_000 });
  const m = useQuery({ queryKey: ["match", match.id], queryFn: () => api<Match>(`/matches/${match.id}`), initialData: match });
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const refresh = () => { for (const k of [["match-invitations", match.id], ["match", match.id], ["my-matches"]]) void qc.invalidateQueries({ queryKey: k }); };
  const confirm = useMutation({ mutationFn: (iid: string) => api(`/invitations/${iid}/confirm`, { method: "POST" }), onSuccess: () => { setMsg({ tone: "ok", text: "Spot confirmed." }); refresh(); }, onError: (e) => setMsg({ tone: "bad", text: errorText(e) }) });
  const move = useMutation({
    mutationFn: (to: string) => api(`/matches/${match.id}/transition`, { method: "POST", body: { to } }),
    onSuccess: (_r, to) => { setMsg({ tone: "ok", text: to === "squad_confirmed" ? "Request closed: squad confirmed. No new invitations or join requests." : "Request reopened. You can invite players again." }); refresh(); },
    onError: (e) => setMsg({ tone: "bad", text: errorText(e) }),
  });
  const cur = m.data ?? match;
  const rows = (invs.data ?? []).filter((i) => i.direction === "invite" || i.invitation_status !== "cancelled");
  const counts = rows.reduce<Record<string, number>>((a, i) => ({ ...a, [i.invitation_status]: (a[i.invitation_status] ?? 0) + 1 }), {});
  const closed = cur.match_status === "squad_confirmed";
  return (
    <section className="mt-12 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <Kicker>Your request board</Kicker>
        <Button variant="ghost" size="sm" trailing="chevron_right" onClick={() => nav(`/match/${match.id}`)}>Match page</Button>
      </div>
      <Card className="flex flex-col gap-4">
        <div>
          <h3 className="truncate text-title">{cur.title}</h3>
          <Muted>{formatDateTime(cur.start_at, cur.timezone)} · {closed ? "Closed (squad confirmed)" : "Open for players"}</Muted>
        </div>
        <FillBar filled={cur.composition.confirmed_total} total={cur.composition.capacity} />
        <div className="flex flex-wrap gap-2">{(["pending", "accepted", "confirmed", "rejected"] as const).map((s) => <Chip key={s} tone={STATUS[s]!.tone}>{STATUS[s]!.label} {counts[s] ?? 0}</Chip>)}</div>
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        {invs.isPending ? <Skeleton className="h-16 rounded-2xl" /> : invs.isError ? <ErrorBox error={invs.error} onRetry={() => void invs.refetch()} /> : !rows.length ? (
          <Muted>No requests yet. Search above, pick a player and send a request. You can chat with them straight away.</Muted>
        ) : rows.map((i) => {
          const st = STATUS[i.invitation_status] ?? { label: i.invitation_status, tone: "neutral" as const };
          return (
            <div key={i.id} className="flex flex-col gap-2.5 border-t border-line pt-3">
              <div className="flex items-center gap-3">
                <Avatar src={mediaUrl(i.player.profile_image)} name={i.player.full_name} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold">{i.player.full_name}</span>
                  <span className="block truncate text-micro text-muted">{i.proposed_role ? roleLabel(i.proposed_role) : "Any role"} · {i.direction === "request" ? "asked to join" : "invited"}</span>
                </span>
                <Chip tone={st.tone}>{st.label}</Chip>
              </div>
              {i.invitation_status === "accepted" ? <Button size="sm" full icon="how_to_reg" loading={confirm.isPending && confirm.variables === i.id} onClick={() => confirm.mutate(i.id)}>Confirm spot</Button> : null}
              {i.can_chat ? <ChatButtons invitationId={i.id} /> : null}
            </div>
          );
        })}
        {cur.allowed_transitions.includes("squad_confirmed") ? (
          <Button variant="secondary" full icon="lock" loading={move.isPending} onClick={() => move.mutate("squad_confirmed")}>Close request · squad is confirmed</Button>
        ) : closed && cur.allowed_transitions.includes("recruiting") ? (
          <Button variant="secondary" full icon="lock_open" loading={move.isPending} onClick={() => move.mutate("recruiting")}>Reopen request</Button>
        ) : null}
        {cur.allowed_transitions.includes("cancelled") ? <CancelMatch id={match.id} squad={cur.composition.confirmed_total} onCancelled={onCancelled} /> : null}
      </Card>
    </section>
  );
}

function RegularsFirst({ matchId }: { matchId: string }) {
  const l = useQuery({ queryKey: ["invite-link", matchId], queryFn: () => api<S<"InviteLinkOut">>(`/matches/${matchId}/invite-link`, { method: "POST" }), refetchInterval: 20_000 });
  if (!l.data) return null;
  const url = l.data.url ?? `${location.origin}${l.data.path}`;
  return (
    <a href={`https://wa.me/?text=${encodeURIComponent(`${l.data.message}\n${url}`)}`} target="_blank" rel="noopener"
      className="flex min-h-14 items-center gap-3 rounded-card bg-accent-soft px-4 py-3 text-accent-deep">
      <Icon name="share" size={22} />
      <span className="flex-1"><span className="block text-body font-semibold">Ask your regulars first</span><span className="block text-micro">Share the squad link on WhatsApp</span></span>
      <Icon name="chevron_right" size={22} />
    </a>
  );
}
