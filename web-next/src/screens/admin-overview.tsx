/**
 * Admin → Overview: the owner's one-screen summary. What needs attention first, then four headline figures, then
 * growth, players, matches, money, One Short? and messages, and the newest players and next matches.
 * Every figure comes from /admin/dashboard; nothing is guessed while it loads.
 */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { CountUp } from "@/components/motion";
import { Avatar, Button, Card, Icon, Kicker, Muted, Skeleton, cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { ago, plural, rupees, spent, when } from "@/lib/format";

type Dash = S<"AdminDashboard">;
type Days = Dash["people"]["signups"];
type Mod = { open_reports: number; investigating_reports: number; suspended_users: number; restricted_users: number };
type Presence = { online_now: number };

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** This week against the week before, as "+4 vs last week". Neutral when equal. */
function Trend({ now, before }: { now: number; before: number }) {
  const d = now - before;
  return (
    <span className={cx("inline-flex items-center gap-0.5 text-micro font-semibold", d > 0 ? "text-ok" : d < 0 ? "text-bad" : "text-muted")}>
      <Icon name={d > 0 ? "trending_up" : d < 0 ? "trending_down" : "trending_flat"} size={14} />
      {d > 0 ? `+${d}` : d} vs last week
    </span>
  );
}

function Tile({ label, icon, value, children, live }: { label: string; icon: string; value: ReactNode; children?: ReactNode; live?: boolean }) {
  return (
    <Card className="flex min-w-0 flex-col gap-1 p-4">
      <span className="flex items-center gap-1.5 text-micro font-semibold uppercase tracking-wider text-muted"><Icon name={icon} size={16} className={cx(live && "text-ok")} />{label}</span>
      <span className="text-display tabular leading-none">{value}</span>
      <span className="flex min-h-5 flex-wrap items-center gap-x-2 text-micro text-ink-2">{children}</span>
    </Card>
  );
}

/** Fourteen days as bars. One colour; today is darker. The total and both ends of the range are written out. */
function DayBars({ title, days, unit }: { title: string; days: Days; unit: string }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  const total = days.reduce((n, d) => n + d.count, 0);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-small font-semibold">{title}</span>
        <span className="text-micro text-ink-2"><b className="tabular text-ink">{total.toLocaleString("en-IN")}</b> in 14 days</span>
      </div>
      <div className="mt-2 flex h-16 items-end gap-1" role="img" aria-label={`${title}: ${days.map((d) => `${dayLabel(d.day)} ${d.count}`).join(", ")}`}>
        {days.map((d, i) => (
          <div key={d.day} title={`${dayLabel(d.day)}: ${d.count} ${unit}`} className="flex h-full flex-1 items-end">
            <div className={cx("w-full rounded-t-sm", i === days.length - 1 ? "bg-accent-deep" : "bg-accent/55")} style={{ height: `${d.count === 0 ? 3 : Math.max(8, (d.count / max) * 100)}%`, opacity: d.count === 0 ? 0.35 : 1 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-micro text-muted"><span>{dayLabel(days[0].day)}</span><span>busiest day {max === 1 && total === 0 ? 0 : max}</span><span>Today</span></div>
    </div>
  );
}

function Meter({ label, part, whole, hint }: { label: string; part: number; whole: number; hint?: string }) {
  const p = pct(part, whole);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-small"><span>{label}</span><span className="tabular text-ink-2"><b className="text-ink">{part.toLocaleString("en-IN")}</b> of {whole.toLocaleString("en-IN")} · {p}%</span></div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label={label} aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-accent" style={{ width: `${p}%` }} /></div>
      {hint ? <Muted className="mt-1 text-micro">{hint}</Muted> : null}
    </div>
  );
}

function Fact({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-micro text-muted">{label}</div>
      <div className="text-title tabular leading-tight">{value}</div>
      {sub ? <div className="text-micro text-ink-2">{sub}</div> : null}
    </div>
  );
}

function Block({ kicker, title, children, aside }: { kicker: string; title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <Card className="p-5" aria-label={title} role="region">
      <div className="mb-4 flex items-end justify-between gap-3"><div><Kicker>{kicker}</Kicker><h2 className="text-title leading-tight">{title}</h2></div>{aside}</div>
      {children}
    </Card>
  );
}

type UsageRow = Dash["usage"]["top_opens"][number];

/** A short ranked list of players; each row opens that player's profile. */
function UsageList({ title, rows, value, empty, onOpen }: { title: string; rows: UsageRow[]; value: (r: UsageRow) => string; empty: string; onOpen: (id: string) => void }) {
  return (
    <div className="mt-4 border-t border-line pt-3">
      <div className="text-micro text-muted">{title}</div>
      {rows.length === 0 ? <Muted className="mt-1 text-small">{empty}</Muted> : (
        <ol className="mt-1 divide-y divide-line" aria-label={title}>
          {rows.map((r, i) => (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r.id)} className="flex w-full items-center gap-3 py-2 text-left">
                <span className="w-4 shrink-0 text-micro tabular text-muted">{i + 1}</span>
                <Avatar name={r.name} size={32} />
                <span className="min-w-0 flex-1"><span className="block truncate text-small font-semibold">{r.name}</span><span className="block truncate text-micro text-muted">last opened {ago(r.last_at)}</span></span>
                <span className="shrink-0 text-right text-small tabular">{value(r)}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const WA_LABEL: Record<string, string> = { sent: "Sent", delivered: "Delivered", read: "Read", failed: "Failed" };

export function Overview() {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["admin", "dashboard"], queryFn: () => api<Dash>("/admin/dashboard"), refetchInterval: 120_000 });
  const mod = useQuery({ queryKey: ["admin", "stats"], queryFn: () => api<Mod>("/admin/stats") }).data;
  const here = useQuery({ queryKey: ["admin", "presence", "stats"], queryFn: () => api<Presence>("/admin/presence/stats"), refetchInterval: 60_000 }).data;

  if (q.isPending) return <div className="flex flex-col gap-4" aria-busy="true"><Skeleton className="h-28" /><Skeleton className="h-44" /><Skeleton className="h-56" /><Skeleton className="h-44" /></div>;
  if (q.isError || !q.data) return <Card className="p-5"><p role="alert" className="text-body text-bad">Could not load the summary. {errorText(q.error)}</p><Button className="mt-3" size="sm" icon="refresh" onClick={() => void q.refetch()}>Try again</Button></Card>;
  const d = q.data;
  const p = d.people, a = d.activity, u = d.usage, m = d.matches, f = d.money, o = d.one_short, g = d.messages;

  const attention: Array<{ icon: string; text: string; to?: string }> = [
    ...(mod?.open_reports ? [{ icon: "flag", text: `${mod.open_reports} open misconduct report${mod.open_reports === 1 ? "" : "s"} to review` }] : []),
    ...(f.claims_waiting ? [{ icon: "payments", text: `${f.claims_waiting} player${f.claims_waiting === 1 ? " says" : "s say"} "I've paid" and a captain has not confirmed` }] : []),
    ...(f.disputed_paise ? [{ icon: "report", text: `${rupees(f.disputed_paise)} of fees are disputed` }] : []),
    ...(m.short_now ? [{ icon: "group_add", text: `${m.short_now} upcoming match${m.short_now === 1 ? " is" : "es are"} short by ${m.places_open.toLocaleString("en-IN")} place${m.places_open === 1 ? "" : "s"}` }] : []),
    ...(p.total - p.with_number > 0 ? [{ icon: "chat", text: `${p.total - p.with_number} of ${p.total} players have no WhatsApp number yet` }] : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Muted className="text-micro">Updated {when(d.generated_at, { hour: "numeric", minute: "2-digit" })} · refreshes every 2 minutes</Muted>
        <Button size="sm" variant="ghost" icon="refresh" loading={q.isFetching} onClick={() => void q.refetch()}>Refresh</Button>
      </div>

      <Card className="p-5" role="region" aria-label="Needs attention">
        <Kicker>Needs attention</Kicker>
        {attention.length === 0 ? <p className="mt-2 flex items-center gap-2 text-body"><Icon name="check_circle" size={20} className="text-ok" />Nothing is waiting on you.</p> : (
          <ul className="mt-2 flex flex-col gap-2">
            {attention.map((x) => <li key={x.text} className="flex items-start gap-2.5 text-body"><Icon name={x.icon} size={20} className="mt-0.5 shrink-0 text-dot" /><span>{x.text}</span></li>)}
          </ul>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <Tile label="Players" icon="group" value={<CountUp value={p.total} />}><span>+{p.new_7d} this week</span><Trend now={p.new_7d} before={p.new_prev_7d} /></Tile>
        <Tile label="Here now" icon="radio_button_checked" live value={here ? <CountUp value={here.online_now} /> : "…"}><span>{p.active_7d} signed-in players active this week</span></Tile>
        <Tile label="Matches ahead" icon="sports_cricket" value={<CountUp value={m.upcoming} />}><span>{m.next_7d} in the next 7 days</span></Tile>
        <Tile label="Fees to collect" icon="payments" value={<CountUp value={f.pending_paise + f.disputed_paise} format={(n) => rupees(n)} />}><span>{f.pending_players} unpaid share{f.pending_players === 1 ? "" : "s"}</span></Tile>
      </div>

      <Block kicker="Growth" title="Last 14 days">
        <div className="flex flex-col gap-5">
          <DayBars title="New players" days={p.signups} unit="new players" />
          <DayBars title="App opens" days={a.opens} unit="opens" />
          <div className="grid grid-cols-3 gap-3 border-t border-line pt-4">
            <Fact label="New today" value={p.new_today} />
            <Fact label="Opens today" value={a.opens_today} />
            <Fact label="Opens this week" value={a.opens_7d.toLocaleString("en-IN")} sub={<Trend now={a.opens_7d} before={a.opens_prev_7d} />} />
          </div>
        </div>
      </Block>

      <Block kicker="Usage" title="Who is using it" aside={<span className="shrink-0 text-micro text-muted">Last {u.days} days</span>}>
        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
          <Fact label="Opens" value={u.opens.toLocaleString("en-IN")} sub={`${u.located.toLocaleString("en-IN")} with a known place`} />
          <Fact label="Time in the app" value={spent(u.seconds)} sub={`signed-in players · ${plural(u.timed, "timed open")}`} />
        </div>
        <div className="mt-4 border-t border-line pt-3">
          <div className="text-micro text-muted">Where it was opened</div>
          {u.places.length === 0 ? <Muted className="mt-1 text-small">No place recorded yet.</Muted> : (
            <ul className="mt-1.5 flex flex-wrap gap-2" aria-label="Where it was opened">{u.places.map((c) => <li key={c.name} className="rounded-full bg-surface-2 px-3 py-1 text-small">{c.name} <b className="tabular">{c.count}</b></li>)}</ul>
          )}
        </div>
        <UsageList title="Most opens" rows={u.top_opens} empty="No signed-in player has opened the app in this period." onOpen={(id) => nav(`/player/${id}`)} value={(r) => `${plural(r.opens, "open")} · ${plural(r.days, "day")}`} />
        <UsageList title="Most time in the app" rows={u.top_time} empty="No time recorded yet." onOpen={(id) => nav(`/player/${id}`)} value={(r) => spent(r.seconds)} />
        <Muted className="mt-3 text-micro">Your own admin and guest logins are left out. The city comes from the internet connection, so it is approximate and never an exact spot. Time counts only while the app is on screen. Opens from before this was switched on have no place and no time.</Muted>
      </Block>

      <Block kicker="Players" title="How complete are they?">
        <div className="flex flex-col gap-4">
          <Meter label="WhatsApp number confirmed" part={p.with_number} whole={p.total} hint="Only these players can get WhatsApp reminders." />
          <Meter label="Profile photo added" part={p.with_photo} whole={p.total} />
          <Meter label="Captain tools on" part={p.captains} whole={p.total} />
          <Meter label="Opened the app this week" part={p.active_7d} whole={p.total} />
          <Meter label="Opens from the installed app" part={a.installed_7d} whole={a.opens_7d} hint="Share of this week's opens that came from the home-screen app." />
          {p.cities.length ? (
            <div><div className="text-micro text-muted">Where they play</div>
              <div className="mt-1.5 flex flex-wrap gap-2">{p.cities.map((c) => <span key={c.name} className="rounded-full bg-surface-2 px-3 py-1 text-small">{c.name} <b className="tabular">{c.count}</b></span>)}</div>
            </div>
          ) : null}
        </div>
      </Block>

      <Block kicker="Matches" title="Fixtures and teams">
        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
          <Fact label="Coming up" value={m.upcoming} sub={`${m.next_7d} in the next 7 days`} />
          <Fact label="Short of players" value={m.short_now} sub={`${m.places_open.toLocaleString("en-IN")} place${m.places_open === 1 ? "" : "s"} open`} />
          <Fact label="Created this week" value={m.created_7d} sub={<Trend now={m.created_7d} before={m.created_prev_7d} />} />
          <Fact label="Teams" value={m.teams} sub={`+${m.teams_new_7d} this week`} />
          <Fact label="Played, last 30 days" value={m.completed_30d} />
          <Fact label="Cancelled, last 30 days" value={m.cancelled_30d} />
        </div>
      </Block>

      <Block kicker="Money" title="Match fees">
        <div className="flex h-3 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`Collected ${rupees(f.paid_paise)}, to collect ${rupees(f.pending_paise)}, disputed ${rupees(f.disputed_paise)}`}>
          <div className="bg-ok" style={{ width: `${pct(f.paid_paise, f.billed_paise)}%` }} />
          <div className="bg-accent/50" style={{ width: `${pct(f.pending_paise, f.billed_paise)}%` }} />
          <div className="bg-bad" style={{ width: `${pct(f.disputed_paise, f.billed_paise)}%` }} />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4">
          <Fact label="Asked for" value={rupees(f.billed_paise)} sub={f.earlier_dues_paise ? `includes ${rupees(f.earlier_dues_paise)} dues from earlier matches` : undefined} />
          <Fact label="Collected" value={rupees(f.paid_paise)} sub={<span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-ok" />{pct(f.paid_paise, f.billed_paise)}% of asked</span>} />
          <Fact label="Still to collect" value={rupees(f.pending_paise)} sub={<span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-accent/50" />{f.pending_players} unpaid share{f.pending_players === 1 ? "" : "s"}</span>} />
          <Fact label="Disputed" value={rupees(f.disputed_paise)} sub={<span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-bad" />{f.claims_waiting} "I've paid" waiting</span>} />
        </div>
        <Muted className="mt-3 text-micro">From the {f.splits} fee split{f.splits === 1 ? "" : "s"} captains have shared and not replaced. Drafts and older versions of a revised split are left out. Captains collect fees themselves by UPI or cash; OneShort records them and holds no money.</Muted>
      </Block>

      <Block kicker="One Short?" title="Find and invite">
        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
          <Fact label="Searches this week" value={o.searches_7d} sub={`${o.searches_total} in all`} />
          <Fact label="Running now" value={o.running_now} />
          <Fact label="Places filled" value={`${o.filled_total} of ${o.searches_total}`} sub={`${pct(o.filled_total, o.searches_total)}% of searches found a player`} />
          <Fact label="Invitations this week" value={o.invitations_7d} />
        </div>
      </Block>

      <Block kicker="Messages" title="Alerts sent this week">
        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
          <Fact label="In-app alerts" value={g.notifications_7d.toLocaleString("en-IN")} sub={`${pct(g.notifications_read_7d, g.notifications_7d)}% opened`} />
          <Fact label="Phones with push on" value={g.push_devices} />
        </div>
        <div className="mt-4 border-t border-line pt-3">
          <div className="text-micro text-muted">WhatsApp delivery reports</div>
          {g.whatsapp_7d.length === 0 ? <Muted className="mt-1 text-small">No WhatsApp delivery reports this week.</Muted> : (
            <div className="mt-1.5 flex flex-wrap gap-2">{g.whatsapp_7d.map((w) => <span key={w.name} className={cx("rounded-full px-3 py-1 text-small", w.name === "failed" ? "bg-bad-soft text-bad" : "bg-surface-2")}>{WA_LABEL[w.name] ?? w.name} <b className="tabular">{w.count}</b></span>)}</div>
          )}
        </div>
      </Block>

      <Block kicker="People" title="Newest players">
        {d.recent_signups.length === 0 ? <Muted>No players yet.</Muted> : (
          <ul className="-my-1 divide-y divide-line">
            {d.recent_signups.map((u) => (
              <li key={u.id}>
                <button type="button" onClick={() => nav(`/player/${u.id}`)} className="flex w-full items-center gap-3 py-2.5 text-left">
                  <Avatar name={u.name} size={38} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{u.name}</span><span className="block truncate text-micro text-muted">{u.city ?? "No city"} · joined {ago(u.created_at)}{u.captain ? " · captain" : ""}</span></span>
                  <span className={cx("shrink-0 rounded-full px-2.5 py-0.5 text-micro font-semibold", u.has_number ? "bg-ok-soft text-ok" : "bg-surface-2 text-ink-2")}>{u.has_number ? "Number ✓" : "No number"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block kicker="Fixtures" title="Next matches">
        {d.upcoming_matches.length === 0 ? <Muted>No match is scheduled.</Muted> : (
          <ul className="-my-1 divide-y divide-line">
            {d.upcoming_matches.map((x) => {
              const short = x.capacity - x.confirmed;
              return (
                <li key={x.id}>
                  <button type="button" onClick={() => nav(`/match/${x.id}`)} className="flex w-full items-center gap-3 py-2.5 text-left">
                    <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{x.title}</span><span className="block truncate text-micro text-muted">{when(x.start_at)}{x.ground ? ` · ${x.ground}` : ""}</span></span>
                    <span className={cx("shrink-0 rounded-full px-2.5 py-0.5 text-micro font-semibold tabular", short > 0 ? "bg-dot-soft text-dot" : "bg-ok-soft text-ok")}>{x.confirmed}/{x.capacity}{short > 0 ? ` · ${short} short` : " · full"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Block>

      <Block kicker="Safety" title="Moderation">
        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
          <Fact label="Open reports" value={mod?.open_reports ?? "…"} />
          <Fact label="Being investigated" value={mod?.investigating_reports ?? "…"} />
          <Fact label="Suspended accounts" value={mod?.suspended_users ?? "…"} />
          <Fact label="Restricted accounts" value={mod?.restricted_users ?? "…"} />
        </div>
      </Block>
    </div>
  );
}
