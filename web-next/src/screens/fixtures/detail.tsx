/**
 * Match centre for a fixture between two teams: score, scorecard, summary and top performers. Captains submit,
 * verify or dispute the result here, open the shared expenses, or cancel. Mirrors mobile/src/app/fixture/[id].tsx.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { fixFormatLabel, overs, type Fixture } from "@/components/challenge-bits";
import { ErrorBox, Prompt, Sheet } from "@/components/money-bits";
import { Item, Page, Stagger } from "@/components/motion";
import { Header } from "@/components/shell";
import { Crest, Notice } from "@/components/team-bits";
import { Avatar, Button, Card, Chip, Empty, Icon, Kicker, Muted, Segmented, Skeleton } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { when } from "@/lib/format";

type Tab = "scorecard" | "summary" | "stats";

export default function FixtureDetailScreen() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fixture", id], enabled: !!id, queryFn: () => api<Fixture>(`/fixtures/${id}`) });
  const [tab, setTab] = useState<Tab>("scorecard");
  const [verifying, setVerifying] = useState(false);
  const [disputing, setDisputing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [flash, setFlash] = useState<{ tone: "ok" | "bad" | "warn"; text: string } | null>(null);
  const run = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: unknown }) => api<Fixture>(`/fixtures/${id}/${action}`, { method: "POST", body: body ?? {} }),
    onSuccess: (f, v) => {
      qc.setQueryData(["fixture", id], f);
      for (const k of ["fixtures", "home", "lb", "rating", "team", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
      setFlash(v.action === "verify" ? { tone: "ok", text: "Result confirmed. Ratings and leaderboards have been updated." }
        : v.action === "dispute" ? { tone: "warn", text: "Result disputed. It won't affect ratings until it's corrected or an admin resolves it." }
        : v.action === "cancel" ? { tone: "ok", text: "Match cancelled. Both teams have been told." } : null);
    },
    onError: (e) => setFlash({ tone: "bad", text: errorText(e) }),
  });

  if (q.isPending) return <Page><Header title="Match centre" back /><Skeleton className="h-60 rounded-card" /><Skeleton className="mt-4 h-40 rounded-card" /></Page>;
  if (q.isError) return <Page><Header title="Match centre" back /><ErrorBox error={q.error} onRetry={() => void q.refetch()} /></Page>;

  const f = q.data;
  const r = f.result;
  const name = (tid: string) => (tid === f.home_team.id ? f.home_team.team_name : f.away_team.team_name);
  const main = r?.innings.length ? r.innings[r.innings.length - 1] : undefined;
  const status = !r ? (f.status === "cancelled" ? "Cancelled" : "Scheduled") : r.status === "confirmed" ? "Result" : r.status === "submitted" ? "Awaiting verification" : r.status === "disputed" ? "Disputed" : "Voided";
  const all = r?.players ?? [];
  const topBat = all.filter((p) => p.batting).sort((x, y) => y.batting!.runs - x.batting!.runs).slice(0, 3);
  const topBowl = all.filter((p) => p.bowling && p.bowling.balls).sort((x, y) => y.bowling!.wickets - x.bowling!.wickets || x.bowling!.runs - y.bowling!.runs).slice(0, 3);
  const has = (a: string) => (f.actions as string[]).includes(a);
  const title = `${f.home_team.team_name} vs ${f.away_team.team_name}`;
  const share = async () => {
    const text = `${title}${r ? ` — ${r.summary}` : ""} · OneShort`;
    try { if (navigator.share) await navigator.share({ title, text, url: location.href }); else { await navigator.clipboard.writeText(`${text}\n${location.href}`); setFlash({ tone: "ok", text: "Copied to clipboard." }); } } catch { /* dismissed */ }
  };
  const primary = (
    <div className="flex flex-col gap-2">
      {has("verify") ? <Button size="lg" full icon="verified" onClick={() => setVerifying(true)}>Verify result</Button> : null}
      {has("dispute") ? <Button variant="secondary" full icon="report" onClick={() => setDisputing(true)}>Dispute result</Button> : null}
      {has("submit_result") ? <Button size="lg" full icon="scoreboard" onClick={() => nav(`/fixture/${f.id}/result`)}>{r?.status === "disputed" ? "Submit corrected result" : "Submit result & scorecard"}</Button> : null}
    </div>
  );
  const primaryOnTop = has("verify") || has("submit_result");

  return (
    <Page>
      <Header title="Match centre" kicker={f.code} back trailing={<button type="button" aria-label="Share match" onClick={() => void share()} className="mt-1 grid size-11 place-items-center rounded-full bg-surface hairline text-ink"><Icon name="ios_share" size={22} /></button>} />

      <Card className="relative overflow-hidden p-0">
        <div className="flex justify-center gap-2 pt-5">
          <Chip>{fixFormatLabel(f.format)} · {f.overs} overs</Chip>
          {f.is_demo ? <Chip tone="dot">Demo</Chip> : null}
        </div>
        <div className="flex items-center gap-2 px-4 py-5">
          <TeamSide id={f.home_team.id} name={f.home_team.team_name} logo={f.home_team.logo} onOpen={(tid) => nav(`/team/${tid}`)} />
          <div className="flex flex-1 flex-col items-center gap-1 text-center">
            {main ? (
              <>
                <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="text-hero tabular leading-none">{main.runs}/{main.wickets}</motion.div>
                <div className="text-small text-muted tabular">({overs(main.balls)} ov)</div>
              </>
            ) : <div className="text-display tabular">{when(f.start_at, { hour: "numeric", minute: "2-digit" })}</div>}
            <Chip tone={r?.status === "confirmed" ? "ok" : r?.status === "disputed" ? "warn" : f.status === "cancelled" ? "bad" : "neutral"}>{status}</Chip>
          </div>
          <TeamSide id={f.away_team.id} name={f.away_team.team_name} logo={f.away_team.logo} onOpen={(tid) => nav(`/team/${tid}`)} />
        </div>
        <div className="border-t border-line bg-surface-2 px-4 py-3 text-center">
          <div className="truncate text-body font-semibold">{title}</div>
          <div className="truncate text-micro text-muted">{f.venue.name} · {when(f.start_at, { weekday: "short", day: "numeric", month: "short" })}</div>
        </div>
      </Card>

      <div className="mt-5 flex flex-col gap-4">
        {flash ? <Notice tone={flash.tone}>{flash.text}</Notice> : null}
        {primaryOnTop ? primary : null}
        <Segmented label="fixture-tabs" value={tab} onChange={setTab} options={[{ value: "scorecard", label: "Scorecard" }, { value: "summary", label: "Summary" }, { value: "stats", label: "Stats" }]} />

        {tab === "scorecard" ? (
          <div className="flex flex-col gap-4">
            {!r || !r.players.length ? (
              <Empty icon="scoreboard" title={r ? "No scorecard was submitted" : "No score yet"} body={r ? r.summary : "The scorecard appears here once a captain submits the result."} />
            ) : r.innings.map((i) => {
              const bat = r.players.filter((p) => p.team_id === i.batting_team_id && p.batting);
              const bowl = r.players.filter((p) => p.team_id !== i.batting_team_id && p.bowling && p.bowling.balls);
              return (
                <Card key={i.batting_team_id} className="overflow-hidden p-0">
                  <div className="flex items-center justify-between gap-3 bg-surface-2 px-4 py-3">
                    <h3 className="min-w-0 truncate text-title">{name(i.batting_team_id)}</h3>
                    <span className="shrink-0 text-lead font-semibold tabular">{i.runs}/{i.wickets} <span className="text-small text-muted">({overs(i.balls)})</span></span>
                  </div>
                  {bat.map((p) => (
                    <button key={p.user.id} type="button" onClick={() => nav(`/player/${p.user.id}`)} className="flex min-h-12 w-full items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-left hover:bg-surface-2">
                      <span className="min-w-0 truncate text-body">{p.user.full_name}{p.batting!.out ? "" : "*"}</span>
                      <span className="shrink-0 text-body font-semibold tabular">{p.batting!.runs} <span className="text-small font-normal text-muted">({p.batting!.balls})</span></span>
                    </button>
                  ))}
                  {bowl.length ? <div className="kicker border-t border-line px-4 pb-1 pt-3 text-muted">Bowling</div> : null}
                  {bowl.map((p) => (
                    <div key={p.user.id} className="flex min-h-12 items-center justify-between gap-3 border-t border-line px-4 py-2.5">
                      <span className="min-w-0 truncate text-body">{p.user.full_name}</span>
                      <span className="shrink-0 text-body font-semibold tabular">{p.bowling!.wickets}/{p.bowling!.runs} <span className="text-small font-normal text-muted">({overs(p.bowling!.balls)})</span></span>
                    </div>
                  ))}
                </Card>
              );
            })}
            {r?.status === "confirmed" ? (
              <div className="flex items-center gap-3 rounded-card bg-ok-soft px-4 py-3 text-ok">
                <Icon name="verified" size={28} filled />
                <div><div className="text-body font-semibold">Result confirmed</div><div className="text-small">By {r.verified_by?.full_name ?? "the opposing captain"}</div></div>
              </div>
            ) : r?.status === "submitted" ? (
              <Notice tone="warn">Submitted by {r.submitted_by?.full_name ?? "a captain"} for {name(r.submitted_team_id)}. It becomes official, and updates ratings, once the other captain verifies it.</Notice>
            ) : r?.status === "disputed" ? (
              <Notice tone="warn">Disputed: “{r.dispute_reason}”. Ratings are unchanged until a corrected scorecard is accepted or an admin resolves it.</Notice>
            ) : null}
          </div>
        ) : tab === "summary" ? (
          <div className="flex flex-col gap-4">
            {r ? (
              <Card>
                <h3 className="text-title">{r.summary}</h3>
                {r.status === "confirmed" ? <Muted className="mt-1">{r.ratings_applied ? "Team and player ratings were updated from this scorecard." : "No ratings change for a no-result."}</Muted> : null}
              </Card>
            ) : null}
            <Card className="p-0">
              {[["calendar_month", when(f.start_at)], ["pin_drop", `${f.venue.name}${f.venue.area ? `, ${f.venue.area}` : ""}`], ["tag", `${fixFormatLabel(f.format)} · ${f.overs} overs · ${f.code}`], ...(f.conditions ? [["description", f.conditions]] : [])].map(([icon, text], k) => (
                <div key={k} className="flex min-h-12 items-start gap-3 border-t border-line px-4 py-3 first:border-t-0">
                  <Icon name={icon!} size={22} className="mt-0.5 text-accent-deep" /><span className="min-w-0 flex-1 text-body">{text}</span>
                </div>
              ))}
            </Card>
            {!primaryOnTop ? primary : null}
            {f.my_team_id && f.status !== "cancelled" ? (
              <Button variant="secondary" full icon="account_balance_wallet" onClick={() => nav(`/fee?fixture=${f.id}&team=${f.my_team_id}&title=${encodeURIComponent(title)}`)}>Match expenses · split & track</Button>
            ) : null}
            {has("cancel") ? <Button variant="danger" full icon="event_busy" onClick={() => setCancelling(true)}>Cancel match</Button> : null}
            {f.status === "scheduled" && !r && !has("submit_result") && f.my_team_id ? <Muted>Either captain can submit the result once the match has started.</Muted> : null}
            {r?.notes ? <Muted>Notes: {r.notes}</Muted> : null}
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {!topBat.length && !topBowl.length ? <Empty icon="leaderboard" title="No stats yet" body="Player stats come from the submitted scorecard." /> : null}
            {[{ title: "Top batters", rows: topBat, stat: (p: (typeof all)[number]) => <>{p.batting!.runs}<span className="text-small font-normal text-muted"> ({p.batting!.balls})</span></> },
              { title: "Top bowlers", rows: topBowl, stat: (p: (typeof all)[number]) => <>{p.bowling!.wickets}/{p.bowling!.runs}<span className="text-small font-normal text-muted"> ({overs(p.bowling!.balls)})</span></> }]
              .filter((g) => g.rows.length).map((g) => (
                <section key={g.title}>
                  <Kicker className="mb-3">{g.title}</Kicker>
                  <Stagger className="overflow-hidden rounded-card bg-surface hairline">
                    {g.rows.map((p) => (
                      <Item key={p.user.id}>
                        <button type="button" onClick={() => nav(`/player/${p.user.id}`)} className="flex min-h-16 w-full items-center gap-3 border-t border-line px-4 py-3 text-left first:border-t-0">
                          <Avatar src={mediaUrl(p.user.profile_image)} name={p.user.full_name} size={40} />
                          <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{p.user.full_name}</span><span className="block truncate text-micro text-muted">{name(p.team_id)}</span></span>
                          <span className="shrink-0 text-lead font-semibold tabular">{g.stat(p)}</span>
                        </button>
                      </Item>
                    ))}
                  </Stagger>
                </section>
              ))}
          </div>
        )}
      </div>

      <Sheet open={verifying} onClose={() => setVerifying(false)} title="Verify this result?">
        <Muted>Only verify if the score and scorecard are accurate. Verified results update team and player ratings and can only be reversed by a OneShort admin.</Muted>
        <div className="mt-4 flex gap-2">
          <Button variant="ghost" onClick={() => setVerifying(false)}>Not yet</Button>
          <Button full loading={run.isPending} onClick={() => { setVerifying(false); run.mutate({ action: "verify" }); }}>Yes, it's correct</Button>
        </div>
      </Sheet>
      <Prompt open={disputing} onClose={() => setDisputing(false)} title="Dispute result" body="Explain what's wrong. The other captain can then submit a corrected result, or an admin will review it." placeholder="e.g. We scored 141/9, not 150/9" minLength={5} confirm="Dispute"
        onSubmit={(reason) => { setDisputing(false); run.mutate({ action: "dispute", body: { reason } }); }} />
      <Sheet open={cancelling} onClose={() => setCancelling(false)} title="Cancel this match?">
        <Muted>Both teams are notified.</Muted>
        <div className="mt-4 flex gap-2">
          <Button variant="ghost" onClick={() => setCancelling(false)}>Keep</Button>
          <Button variant="danger" full loading={run.isPending} onClick={() => { setCancelling(false); run.mutate({ action: "cancel" }); }}>Cancel match</Button>
        </div>
      </Sheet>
    </Page>
  );
}

function TeamSide({ id, name, logo, onOpen }: { id: string; name: string; logo?: string | null; onOpen: (id: string) => void }) {
  return (
    <button type="button" aria-label={name} onClick={() => onOpen(id)} className="flex w-[30%] min-w-0 shrink-0 flex-col items-center gap-1.5">
      <Crest team={{ team_name: name, logo }} size={60} />
      <span className="w-full truncate text-center text-small font-semibold">{name}</span>
    </button>
  );
}
