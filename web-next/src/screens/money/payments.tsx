/**
 * Money. Figures first, words second: a dark summary card with the amount and a ring, then bars and charts.
 * For a player: what do I owe and to whom; what has cricket cost me (by team, by month); the individual fee
 * records to pay or dispute. For a captain there is a second tab: finished matches whose fee still needs splitting
 * or collecting. Captains mark payments; OneShort never moves money.
 */
import { formatPaise, type S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { CountUp, Item, Page, Stagger } from "@/components/motion";
import { Badge, ErrorBox, Money, PLAYER_STATUS, Row } from "@/components/money-bits";
import { Header } from "@/components/shell";
import { Avatar, Card, Chip, Empty, Icon, Muted, Segmented, Skeleton, cx } from "@/components/ui";
import { api, mediaUrl } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";
import { when } from "@/lib/format";

type Spend = S<"SpendOut">;
type Period = "month" | "year" | "all";
type Filter = "all" | "pending" | "paid" | "disputed";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Series colours for teams: turf green first, then the eleventh-dot orange, then quieter tones. */
const SERIES = ["#7e6a50", "#b8613c", "#4f7a5a", "#8f6a22", "#5c6f86", "#a3433f", "#8a7aa0", "#8b867d"];
const seriesColor = (i: number) => SERIES[((i % SERIES.length) + SERIES.length) % SERIES.length]!;
const feeLink = (ledger: string, title: string) => `/fee?ledger=${encodeURIComponent(ledger)}&title=${encodeURIComponent(title)}`;

export default function Money_() {
  const user = useAuth((s) => s.user);
  const captain = isCaptain(user);
  const [tab, setTab] = useState<"collect" | "mine">(captain ? "collect" : "mine");
  return (
    <Page className="pb-6">
      <Header title="Money" kicker="Fees" />
      {captain ? <div className="mb-6"><Segmented label="Money" value={tab} onChange={setTab} options={[{ value: "collect", label: "To collect", icon: "receipt_long" }, { value: "mine", label: "My fees", icon: "account_balance_wallet" }]} /></div> : null}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.3 }}>
          {captain && tab === "collect" ? <ToCollect /> : <MyFees />}
        </motion.div>
      </AnimatePresence>
    </Page>
  );
}

// ---------------------------------------------------------------- captain
function ToCollect() {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["fees-to-collect"], queryFn: () => api<S<"FeeDueOut">[]>("/settlements/collect") });
  if (q.isPending) return <div className="flex flex-col gap-3"><Skeleton className="h-28" /><Skeleton className="h-28" /></div>;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const items = q.data;
  const outstanding = items.reduce((a, f) => a + f.outstanding_paise, 0);
  const collected = items.reduce((a, f) => a + f.collected_paise, 0);
  const total = items.reduce((a, f) => a + f.total_paise, 0);
  const pending = items.reduce((a, f) => a + f.pending_count, 0);
  const paid = items.reduce((a, f) => a + f.paid_count, 0);
  const STAGE: Record<S<"FeeDueOut">["stage"], [string, "warn" | "neutral" | "ok"]> = { not_split: ["Not split yet", "neutral"], draft: ["Draft — not shared", "warn"], collecting: ["Collecting", "ok"] };
  return (
    <div className="flex flex-col gap-5">
      <Summary label="Still to collect" paise={outstanding} ring={total ? collected / total : null} ringLabel="collected"
        pill={outstanding ? { text: `${pending} to pay`, tone: "warn" } : { text: "All settled", tone: "ok" }}
        stats={[["Matches", String(items.length)], ["Collected", formatPaise(collected)], ["Paid", String(paid)]]} />
      {!items.length ? <Empty icon="task_alt" title="All settled" body="Finished matches show here until everyone has paid." /> : (
        <Stagger className="flex flex-col gap-3">
          {items.map((f) => {
            const pct = f.total_paise ? Math.min(100, Math.round((f.collected_paise / f.total_paise) * 100)) : 0;
            const [label, tone] = STAGE[f.stage];
            return (
              <Item key={f.match_id}>
                <Card onClick={() => nav(feeLink(f.match_id, f.title))} className="flex flex-col gap-3" role="link" aria-label={`${f.title}, ${label}`}>
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-title">{f.title}</p>
                      <Muted>{when(f.start_at, { weekday: "short", day: "numeric", month: "short" })} · {f.squad_size} players</Muted>
                    </div>
                    <Badge tone={tone}>{label}</Badge>
                  </div>
                  {f.stage === "collecting" ? (
                    <>
                      <div className="h-2 overflow-hidden rounded-full bg-surface-2"><motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} /></div>
                      <div className="flex items-center justify-between text-small text-ink-2"><span className="tabular">{pct}% · {f.paid_count} of {f.paid_count + f.pending_count} paid</span><Money paise={f.outstanding_paise} className="text-ink" /> </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between text-small text-ink-2"><span>{f.total_paise ? `${formatPaise(f.total_paise)} in expenses` : "Add the expenses to start"}</span><span className="inline-flex items-center gap-1 font-semibold text-accent-deep">{f.stage === "draft" ? "Share the split" : "Split the fee"}<Icon name="arrow_forward" size={18} /></span></div>
                  )}
                </Card>
              </Item>
            );
          })}
        </Stagger>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- player
function MyFees() {
  const nav = useNavigate();
  const now = new Date();
  const [period, setPeriod] = useState<Period>("year");
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [team, setTeam] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  const params = period === "all" ? {} : period === "year" ? { year } : { year, month };
  const spend = useQuery({ queryKey: ["spend", params], queryFn: () => api<Spend>("/settlements/me/spend", { query: params }), placeholderData: (prev) => prev });
  const fees = useQuery({ queryKey: ["payments", filter], queryFn: () => api<S<"PlayerDashboardOut">>("/settlements/me", { query: { status: filter === "all" ? undefined : filter } }), placeholderData: (prev) => prev });
  const refresh = () => { void spend.refetch(); void fees.refetch(); };

  if (spend.isPending || fees.isPending) return <div className="flex flex-col gap-3"><Skeleton className="h-44" /><Skeleton className="h-12" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>;
  if (spend.isError) return <ErrorBox error={spend.error} onRetry={refresh} />;
  if (fees.isError) return <ErrorBox error={fees.error} onRetry={refresh} />;

  const sp = spend.data;
  const years = sp.years.length ? sp.years : [now.getFullYear()];
  const teamIds = sp.teams.map((t) => t.team_id);
  const periodLabel = period === "all" ? "all time" : period === "year" ? String(year) : `${MONTHS[month - 1]} ${year}`;
  const records = (fees.data.records ?? []).filter((r) => !team || r.team_id === team);
  const teamName = team ? sp.teams.find((t) => t.team_id === team)?.team_name : null;
  // nothing at all yet: one short empty state, not a page of empty sections
  const nothing = !sp.teams.length && !sp.years.length && filter === "all" && !(fees.data.records ?? []).length;

  return (
    <div className="flex flex-col gap-7">
      {/* What I owe is never filtered by period: a debt from last season is still a debt. */}
      <Summary label="You owe" paise={sp.owed_paise} ring={sp.paid_paise + sp.owed_paise ? sp.paid_paise / (sp.paid_paise + sp.owed_paise) : null} ringLabel="paid"
        pill={sp.owed_paise ? { text: `${fees.data.pending_count} to pay`, tone: "warn" } : { text: "All paid up", tone: "ok" }}
        stats={[[`Spent · ${periodLabel}`, formatPaise(sp.paid_paise)], ["Matches", String(sp.matches)], ["Teams", String(sp.teams.length)]]} />

      {nothing ? <Empty icon="account_balance_wallet" title="No match fees yet" body="Fees a captain shares with you show here." /> : <>
      <div className="flex flex-col gap-3">
        <Segmented label="Period" value={period} onChange={setPeriod} options={[{ value: "month", label: "Month" }, { value: "year", label: "Year" }, { value: "all", label: "All time" }]} />
        {period !== "all" && years.length > 1 ? <div className="no-scrollbar flex gap-1.5 overflow-x-auto">{years.map((y) => <Chip key={y} on={year === y} onClick={() => setYear(y)}>{String(y)}</Chip>)}</div> : null}
        {period === "month" ? <div className="no-scrollbar flex gap-1.5 overflow-x-auto">{MONTHS.map((l, i) => <Chip key={l} on={month === i + 1} onClick={() => setMonth(i + 1)}>{l}</Chip>)}</div> : null}
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex items-end justify-between"><h2 className="text-title">By team</h2>{team ? <button type="button" className="text-small font-semibold text-accent-deep" onClick={() => setTeam(null)}>Show all</button> : null}</div>
        {!sp.teams.length ? <Muted>No fees in {periodLabel}.</Muted> : (
          <Stagger className="flex flex-col gap-2">
            {sp.teams.map((t, i) => {
              const on = team === t.team_id;
              return (
                <Item key={t.team_id}>
                  <Card onClick={() => setTeam(on ? null : t.team_id)} className={cx("flex items-center gap-3 p-4", on && "bg-accent-soft shadow-[inset_0_0_0_1.5px_var(--accent)]")} aria-pressed={on} role="button" aria-label={`${t.team_name}: owe ${formatPaise(t.owed_paise)}, spent ${formatPaise(t.paid_paise)}`}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="flex min-w-0 items-center gap-2 text-lead font-semibold"><span className="size-2.5 shrink-0 rounded-full" style={{ background: seriesColor(i) }} /><span className="truncate">{t.team_name}</span></p>
                        <span className={cx("shrink-0 tabular text-lead font-semibold", t.owed_paise ? "text-bad" : "text-ok")}>{t.owed_paise ? formatPaise(t.owed_paise) : "Settled"}</span>
                      </div>
                      <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                        <motion.span className="h-full" style={{ background: seriesColor(i) }} initial={{ width: 0 }} animate={{ width: `${share(t.paid_paise, t.owed_paise)}%` }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} />
                        {t.owed_paise ? <span className="h-full flex-1 bg-bad/30" /> : null}
                      </div>
                      <div className="mt-1.5 flex justify-between text-micro text-ink-2"><span className="tabular">{formatPaise(t.paid_paise)} paid</span><span className="tabular">{t.matches} match{t.matches === 1 ? "" : "es"}</span></div>
                    </div>
                  </Card>
                </Item>
              );
            })}
          </Stagger>
        )}
      </section>

      {sp.months.length ? (
        <Card className="flex flex-col gap-4" aria-label={`Spend by month, ${periodLabel}`}>
          <h3 className="text-title">Spend by month</h3>
          <SpendBars months={sp.months} teams={teamIds} />
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {sp.teams.filter((t) => t.paid_paise > 0).map((t) => (
              <span key={t.team_id} className="inline-flex items-center gap-1.5 text-small text-ink-2"><span className="size-2.5 rounded-sm" style={{ background: seriesColor(teamIds.indexOf(t.team_id)) }} />{t.team_name}</span>
            ))}
          </div>
        </Card>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-title">{teamName ? `Fees · ${teamName}` : "Your fees"}</h2>
        <div className="flex flex-wrap gap-1.5">
          {([["all", "All"], ["pending", "To pay"], ["paid", "Paid"], ["disputed", "Disputed"]] as const).map(([v, l]) => <Chip key={v} on={filter === v} onClick={() => setFilter(v)}>{l}</Chip>)}
        </div>
        {!records.length ? (
          <Muted>Nothing here.</Muted>
        ) : (
          <Card className={cx("py-1", fees.isFetching && "opacity-70")}>
            {records.map((r, i) => (
              <Row key={r.id} first={i === 0} onClick={() => nav(feeLink(r.match_id, r.match_title))} label={`${r.match_title}, ${formatPaise(r.amount_paise)}`}>
                <Avatar src={mediaUrl(r.captain.profile_image)} name={r.captain.full_name} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold">{r.match_title}</span>
                  <Muted className="truncate">{r.team_name} · {when(r.match_start_at, { day: "numeric", month: "short" })}</Muted>
                  {r.carried_to_match_title ? <Muted className="line-clamp-2">Added to the {r.carried_to_match_title} fee</Muted>
                    : r.carried_paise ? <Muted>Includes {formatPaise(r.carried_paise)} unpaid from earlier matches</Muted> : null}
                </span>
                <span className="flex flex-col items-end gap-1">
                  <Money paise={r.amount_paise} />
                  <Badge tone={PLAYER_STATUS[r.status]?.[0] ?? "neutral"}>{PLAYER_STATUS[r.status]?.[1] ?? r.status}</Badge>
                </span>
                <Icon name="chevron_right" size={20} className="text-muted" />
              </Row>
            ))}
          </Card>
        )}
      </section>
      </>}
    </div>
  );
}

/** Share of a team's fees already paid, as a bar width. */
const share = (paid: number, owed: number) => (paid + owed ? Math.round((100 * paid) / (paid + owed)) : 0);

/** The dark card at the top of each Money tab: the amount, a ring for progress, three figures underneath. */
function Summary({ label, paise, ring, ringLabel, pill, stats }: { label: string; paise: number; ring: number | null; ringLabel: string; pill: { text: string; tone: "ok" | "warn" }; stats: Array<[string, string]> }) {
  const pct = ring == null ? null : Math.round(100 * Math.min(1, Math.max(0, ring)));
  const r = 30, c = 2 * Math.PI * r;
  return (
    <section aria-label={label} className="relative overflow-hidden rounded-card bg-ink p-5 text-bg shadow-card">
      <div aria-hidden className="pointer-events-none absolute -right-10 -top-12 size-40 rounded-full bg-dot/25 blur-2xl" />
      <div className="relative flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase leading-4 tracking-[0.16em] opacity-70">{label}</p>
          <CountUp value={paise} format={(n) => formatPaise(Math.round(n))} className="block text-hero leading-none tabular text-bg" />
          <span className={cx("mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-micro font-semibold", pill.tone === "ok" ? "bg-ok text-white" : "bg-dot text-white")}><Icon name={pill.tone === "ok" ? "check_circle" : "schedule"} size={14} />{pill.text}</span>
        </div>
        <svg viewBox="0 0 76 76" width="84" height="84" role="img" aria-label={pct == null ? `Nothing ${ringLabel} yet` : `${pct}% ${ringLabel}`} className="shrink-0">
          <circle cx="38" cy="38" r={r} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="8" />
          {pct ? <motion.circle cx="38" cy="38" r={r} fill="none" stroke="var(--ok)" strokeWidth="8" strokeLinecap="round" transform="rotate(-90 38 38)" initial={{ strokeDasharray: `0 ${c}` }} animate={{ strokeDasharray: `${(pct / 100) * c} ${c}` }} transition={{ duration: 0.9, ease: "easeOut" }} /> : null}
          <text x="38" y="38" textAnchor="middle" fill="currentColor" style={{ fontSize: 17, fontWeight: 600 }}>{pct == null ? "—" : `${pct}%`}</text>
          <text x="38" y="50" textAnchor="middle" fill="currentColor" opacity="0.7" style={{ fontSize: 8, letterSpacing: 1 }}>{ringLabel.toUpperCase()}</text>
        </svg>
      </div>
      <dl className="relative mt-4 grid grid-cols-3 gap-2 border-t border-white/15 pt-3">
        {stats.map(([l, v]) => <div key={l} className="min-w-0"><dt className="truncate text-[10px] font-semibold uppercase leading-4 tracking-[0.1em] opacity-60">{l}</dt><dd className="truncate text-lead font-semibold tabular">{v}</dd></div>)}
      </dl>
    </section>
  );
}

/** Stacked bars, one per month, segments by team. Pure CSS so it inherits the theme and needs no chart library. */
function SpendBars({ months, teams }: { months: S<"MonthSpendOut">[]; teams: string[] }) {
  const max = Math.max(1, ...months.map((m) => m.paid_paise));
  return (
    <div className="flex h-40 items-end gap-2" role="img" aria-label={months.map((m) => `${m.month}: ${formatPaise(m.paid_paise)}`).join("; ")}>
      {months.map((m, mi) => {
        const [y, mo] = m.month.split("-");
        return (
          <div key={m.month} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
            <span className="tabular text-micro text-ink-2">{formatPaise(m.paid_paise)}</span>
            <motion.div className="flex w-full max-w-10 flex-col-reverse overflow-hidden rounded-lg" initial={{ height: 0 }} animate={{ height: `${Math.max(3, (m.paid_paise / max) * 100)}%` }} transition={{ duration: 0.7, delay: mi * 0.05, ease: [0.22, 1, 0.36, 1] }}>
              {m.by_team.map((t) => <span key={t.team_id} title={formatPaise(t.paid_paise)} style={{ flex: t.paid_paise, background: seriesColor(Math.max(0, teams.indexOf(t.team_id))) }} />)}
            </motion.div>
            <span className="text-micro text-muted">{MONTHS[Number(mo) - 1]}{months.length <= 6 ? ` ${y!.slice(2)}` : ""}</span>
          </div>
        );
      })}
    </div>
  );
}
