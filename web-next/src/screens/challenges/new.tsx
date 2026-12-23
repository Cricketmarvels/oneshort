/**
 * Challenge another team. Step 1 picks the opponent (nearby teams, closest in rating first); step 2 is the
 * proposal: date, time, ground, format, conditions and a note to their captain. Send now or keep as a draft.
 * Query: ?team=<my team id> (falls back to my first team) and ?opponent=<their team id> to skip step 1.
 * Mirrors mobile/src/app/challenge/new.tsx.
 */
import { fmtChange } from "@/lib/format";
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { BottomBar, CaptainOnly, ChipScroll, FIX_FORMATS, ProposalForm, Steps, initialProposal, rating, toProposalIn, usePos, type Challenge, type FixtureFormat } from "@/components/challenge-bits";
import { ErrorBox } from "@/components/money-bits";
import { Item, Page, Stagger } from "@/components/motion";
import { Header } from "@/components/shell";
import { Crest, Notice } from "@/components/team-bits";
import { Button, Card, Chip, Empty, Field, Icon, Muted, Skeleton, TextArea } from "@/components/ui";
import { api, errorText } from "@/lib/api";

type Dashboard = S<"TeamDashboardOut">;
type Discover = S<"TeamDiscoverEntry">;
const RANGE = [{ v: "any", l: "Any rating" }, { v: "similar", l: "Similar ±150" }, { v: "stronger", l: "Stronger" }, { v: "weaker", l: "Weaker" }] as const;
type Range = (typeof RANGE)[number]["v"];

export default function NewChallengeScreen() {
  return <Page><CaptainOnly><NewChallenge /></CaptainOnly></Page>;
}

function NewChallenge() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const preset = params.get("opponent");
  const fromParam = params.get("team");
  const myTeams = useQuery({ queryKey: ["teams", "captain"], enabled: !fromParam, queryFn: () => api<S<"DashboardOut">>("/dashboard") });
  const firstOwn = (myTeams.data?.my_teams ?? [])[0]?.id ?? null;
  const from = fromParam ?? firstOwn;
  const [to, setTo] = useState<string | null>(preset);
  useEffect(() => { setTo(preset); }, [preset]);
  const [proposal, setProposal] = useState(initialProposal());
  const [message, setMessage] = useState("");
  const mine = useQuery({ queryKey: ["team", from, "dashboard"], enabled: !!from, queryFn: () => api<Dashboard>(`/teams/${from}/dashboard`) });
  const target = useQuery({ queryKey: ["team", to, "dashboard"], enabled: !!to, queryFn: () => api<Dashboard>(`/teams/${to}/dashboard`) });
  const send = useMutation({
    mutationFn: (asDraft: boolean) => api<Challenge>("/challenges", { method: "POST", body: { from_team_id: from, to_team_id: to, proposal: toProposalIn(proposal), message: message.trim() || null, send: !asDraft } }),
    onSuccess: (c) => { void qc.invalidateQueries({ queryKey: ["challenges"] }); void qc.invalidateQueries({ queryKey: ["home"] }); nav(`/challenge/${c.id}`, { replace: true }); },
  });

  if (!fromParam && myTeams.isPending) return <><Header title="Challenge a team" back /><Skeleton className="h-40 rounded-card" /></>;
  if (!from) return <><Header title="Challenge a team" back /><Empty icon="shield" title="You need a team first" body="Create your team, then challenge others nearby." action={<Button onClick={() => nav("/team/new")}>Create a team</Button>} /></>;

  const pick = (id: string) => { setTo(id); const p = new URLSearchParams(params); p.set("team", from); p.set("opponent", id); setParams(p, { replace: true }); };
  const body = toProposalIn(proposal);
  const step = !to ? 0 : !proposal.venue ? 1 : 2;

  return (
    <>
      <Header title="Challenge a team" kicker={mine.data?.team.team_name} back />
      <Steps steps={["Opponent", "When & where", "Send"]} current={step} />
      <AnimatePresence mode="wait" initial={false}>
        {!to ? (
          <motion.div key="pick" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="mt-6">
            <PickOpponent from={from} myRating={mine.data?.team.rating?.rating ?? null} onPick={pick} />
          </motion.div>
        ) : (
          <motion.div key="form" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} className="mt-6 flex flex-col gap-8">
            <Card className="flex items-center gap-2 px-3">
              <Side name={mine.data?.team.team_name} logo={mine.data?.team.logo} sub={mine.data?.team.rating ? rating(mine.data.team.rating.rating) : "Unrated"} />
              <span className="text-display italic text-muted">vs</span>
              <Side name={target.data?.team.team_name} logo={target.data?.team.logo} sub={target.data ? `${target.data.team.rating ? rating(target.data.team.rating.rating) : "Unrated"}${target.data.head_to_head.length ? "" : " · first meeting"}` : "…"} />
            </Card>
            {!preset ? <Button variant="ghost" size="sm" icon="swap_horiz" className="-mt-5 self-center" onClick={() => { setTo(null); const p = new URLSearchParams(params); p.delete("opponent"); setParams(p, { replace: true }); }}>Change opponent</Button> : null}
            <ProposalForm value={proposal} onChange={setProposal} />
            <TextArea label="Message to their captain (optional)" value={message} maxLength={200} placeholder="Fancy a game?" onChange={(e) => setMessage(e.target.value)} />
            {send.isError ? <Notice tone="bad">{errorText(send.error)}</Notice> : null}
            <BottomBar>
              <div className="flex flex-col gap-2">
                <Button size="lg" full icon="sports_cricket" disabled={!body} loading={send.isPending && send.variables === false} onClick={() => send.mutate(false)}>Send challenge</Button>
                <Button variant="ghost" full disabled={!body} loading={send.isPending && send.variables === true} onClick={() => send.mutate(true)}>Save as draft</Button>
              </div>
            </BottomBar>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function Side({ name, logo, sub }: { name?: string; logo?: string | null; sub: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5 py-2 text-center">
      {name ? <Crest team={{ team_name: name, logo }} size={64} /> : <Skeleton className="size-16 rounded-full" />}
      <div className="w-full truncate text-body font-semibold">{name ?? "…"}</div>
      <div className="text-micro text-muted tabular">{sub}</div>
    </div>
  );
}

function PickOpponent({ from, myRating, onPick }: { from: string; myRating: number | null; onPick: (id: string) => void }) {
  const nav = useNavigate();
  const { pos, exact } = usePos();
  const [radius, setRadius] = useState(20);
  const [range, setRange] = useState<Range>("any");
  const [fmt, setFmt] = useState<"any" | FixtureFormat>("any");
  const [q, setQ] = useState("");
  const bounds = myRating == null ? {} : range === "similar" ? { min_rating: Math.max(0, myRating - 150), max_rating: myRating + 150 } : range === "stronger" ? { min_rating: myRating } : range === "weaker" ? { max_rating: myRating } : {};
  const res = useQuery({
    queryKey: ["challenge-discover", from, radius, range, fmt, q, pos.lat, pos.lng],
    queryFn: () => api<Discover[]>("/teams/discover", { query: { lat: pos.lat, lng: pos.lng, radius_km: radius, from_team_id: from, format: fmt === "any" ? undefined : fmt, q: q.trim() || undefined, ...bounds } }),
  });
  return (
    <div className="flex flex-col gap-4">
      <div><h2 className="text-display">Who do you want to play?</h2><Muted className="mt-1">{exact ? "Teams near you" : "Teams around Noida"}, closest in rating first.</Muted></div>
      <Field label="Search" leading="search" type="search" inputMode="search" autoComplete="off" value={q} placeholder="Team name" onChange={(e) => setQ(e.target.value)} />
      <ChipScroll>{[5, 10, 20, 50].map((r) => <Chip key={r} on={radius === r} onClick={() => setRadius(r)}>{r} km</Chip>)}</ChipScroll>
      <ChipScroll>{RANGE.map((r) => <Chip key={r.v} on={range === r.v} onClick={() => setRange(r.v)}>{r.l}</Chip>)}</ChipScroll>
      <ChipScroll>
        <Chip on={fmt === "any"} onClick={() => setFmt("any")}>Any format</Chip>
        {FIX_FORMATS.map((f) => <Chip key={f.v} on={fmt === f.v} onClick={() => setFmt(f.v)}>{f.l}</Chip>)}
      </ChipScroll>
      {res.isPending ? <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-card" />)}</div>
        : res.isError ? <ErrorBox error={res.error} onRetry={() => void res.refetch()} />
        : !res.data.length ? <Empty icon="travel_explore" title="No teams match" body="Widen the distance or the rating range." />
        : (
          <Stagger className="flex flex-col gap-3">
            {res.data.map((t) => (
              <Item key={t.team.id}>
                <Card onClick={() => (t.open_challenge_id ? nav(`/challenge/${t.open_challenge_id}`) : onPick(t.team.id))} className="flex flex-col gap-3 p-4" aria-label={`Challenge ${t.team.team_name}`} role="button">
                  <div className="flex items-center gap-3">
                    <Crest team={t.team} size={48} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-lead font-semibold">{t.team.team_name}</div>
                      <div className="truncate text-micro text-muted">~{t.distance_km} km · {t.member_count} players · {t.team.matches} verified</div>
                    </div>
                    <div className="text-right">
                      <div className="text-title tabular">{t.team.rating ? rating(t.team.rating.rating) : "—"}</div>
                      {t.rating_gap != null ? <div className="text-micro text-muted tabular">{t.team.rating ? fmtChange(t.team.rating.rating - t.rating_gap, t.team.rating.rating) : ""}</div> : null}
                    </div>
                    <Icon name="chevron_right" className="text-muted" />
                  </div>
                  {t.open_challenge_id ? <Notice tone="warn">You already have an active challenge with this team. Tap to open it.</Notice> : null}
                </Card>
              </Item>
            ))}
          </Stagger>
        )}
    </div>
  );
}
