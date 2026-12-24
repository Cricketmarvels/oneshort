/**
 * Full rating and stats (/player/:id/rating); the profile itself is screens/profile. GET /ratings/players/{id} (ratings, trend, form, disciplines, achievements,
 * teams) plus GET /players/{id} (bio, styles, preferences, reliability). Captains can invite to a match;
 * anyone can block or report. Rating history (GET /ratings/players/{id}/history) sits in a collapsible section.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { Item, Page, Reveal, Stagger } from "@/components/motion";
import { FormBars, InviteSheet, Meter, RatingPill, Sheet, Sparkline, styleLabel } from "@/components/player-bits";
import { StartingRatingCard } from "@/components/career-bits";
import { RatePlayer, RatingSummary } from "@/components/rating-card";
import { Header } from "@/components/shell";
import { Avatar, Button, Card, Chip, Divider, Empty, Icon, Kicker, Muted, Skeleton, TextArea, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";
import { fmtChange, fmtRating, fmtSpread, plural, roleLabel, toTen, when } from "@/lib/format";

type Rating = S<"PlayerRatingOut">;
type Pub = S<"PlayerPublicOut">;
type Hist = S<"RatingHistoryOut">;
type Disc = S<"DisciplineOut">;
type Blocked = S<"BlockedUserOut">;
type ReportCategory = S<"ReportCategory">;

const REPORT_REASONS: Array<{ v: ReportCategory; l: string }> = [
  { v: "repeated_no_shows", l: "Repeated no-shows" }, { v: "unsportsmanlike", l: "Unsportsmanlike" }, { v: "abusive_language", l: "Abusive language" },
  { v: "harassment", l: "Harassment" }, { v: "threatening_behaviour", l: "Threatening behaviour" }, { v: "physical_misconduct", l: "Physical misconduct" },
  { v: "financial_misconduct", l: "Money issues" }, { v: "other", l: "Something else" },
];
const DAY: Record<string, string> = { monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun" };
const pretty = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export default function PlayerDetailScreen() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const user = useAuth((s) => s.user);
  const captain = isCaptain(user);
  const mine = user?.id === id;
  const [invite, setInvite] = useState(false);
  const [report, setReport] = useState(false);
  const [more, setMore] = useState(false);
  const rating = useQuery({ queryKey: ["rating", id], queryFn: () => api<Rating>(`/ratings/players/${id}`), enabled: !!id });
  const pub = useQuery({ queryKey: ["player", id], queryFn: () => api<Pub>(`/players/${id}`), enabled: !!id });

  if (rating.isPending) return <Page><Header title="Player" back /><div className="mt-4 space-y-3"><Skeleton className="h-40 rounded-card" /><Skeleton className="h-24 rounded-card" /><Skeleton className="h-56 rounded-card" /></div></Page>;
  if (rating.isError) return <Page><Header title="Player" back /><Empty icon="person_off" title="Couldn't load this player" body={errorText(rating.error)} action={<Button variant="secondary" onClick={() => rating.refetch()}>Try again</Button>} /></Page>;

  const r = rating.data;
  const p = pub.data;
  const name = r.user.full_name;
  const first = name.split(" ")[0] ?? name;
  const unrated = r.verified_matches === 0;
  const place = r.locality ?? p?.locality ?? r.user.city ?? p?.city ?? null;

  return (
    <Page>
      <Header title={name} kicker="Rating and stats" back
        trailing={!mine ? <button type="button" aria-label="More" aria-expanded={more} onClick={() => setMore(true)} className="grid size-10 place-items-center rounded-full bg-surface hairline text-ink"><Icon name="more_horiz" size={22} /></button> : null} />

      {/* Hero */}
      <Reveal className="mt-4">
        <Card className="relative overflow-hidden bg-hero p-5 text-ink">
          <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 size-44 rounded-full bg-accent/10 blur-2xl" />
          <div className="flex items-start gap-4">
            <Avatar src={mediaUrl(r.user.profile_image)} name={name} size={72} className="ring-2 ring-surface" />
            <div className="min-w-0 flex-1">
              <h1 className="text-display leading-tight">{name}</h1>
              <p className="mt-1 text-small opacity-80">{[r.primary_role ? roleLabel(r.primary_role) : null, styleLabel(r.batting_style), styleLabel(r.bowling_style)].filter(Boolean).join(" · ")}</p>
              {place ? <p className="mt-0.5 inline-flex items-center gap-1 text-small opacity-80"><Icon name="pin_drop" size={16} />{place}</p> : null}
            </div>
          </div>
          <div className="mt-5"><RatingSummary card={r.card} rank={r.local_rank ? `#${r.local_rank} in ${r.local_rank_city ?? "your area"}` : null} /></div>
          {r.trend.length > 1 ? <div className="mt-4"><Sparkline data={r.trend} width={280} height={44} /></div> : null}
          {r.includes_demo_data ? <p className="mt-3 text-micro opacity-70">Includes demo data.</p> : null}
        </Card>
      </Reveal>

      {r.starting_rating ? <Reveal className="mt-3"><StartingRatingCard s={r.starting_rating} verified={!unrated} onEdit={mine ? () => nav("/career") : undefined} /></Reveal>
        : mine && r.primary_role ? <Reveal className="mt-3"><Button full icon="sports_cricket" onClick={() => nav("/career")}>Get my starting rating</Button></Reveal> : null}

      {r.can_rate ? <Reveal className="mt-3"><RatePlayer playerId={id} name={name} vote={r.my_vote} /></Reveal> : null}

      {/* Actions */}
      {!mine ? (
        <Reveal delay={0.05} className="mt-3 flex gap-2">
          {captain ? <Button full icon="person_add" onClick={() => setInvite(true)}>Invite to a match</Button> : null}
          {p?.cricheroes_profile_url ? <Button full={!captain} variant="secondary" icon="open_in_new" onClick={() => window.open(p.cricheroes_profile_url!, "_blank", "noopener")}>CricHeroes</Button> : null}
          {!captain && !p?.cricheroes_profile_url ? <Button full variant="secondary" icon="groups" onClick={() => nav("/teams")}>Find a team together</Button> : null}
        </Reveal>
      ) : null}

      {/* Summary */}
      {r.summary.length ? (
        <Stagger className="mt-4 space-y-1.5">
          {r.summary.map((s, i) => <Item key={i}><p className="flex items-start gap-2 text-body"><Icon name="auto_awesome" size={18} className="mt-1 shrink-0 text-accent" />{s}</p></Item>)}
        </Stagger>
      ) : null}

      {/* Disciplines */}
      <Reveal delay={0.08} className="mt-5">
        <Kicker>From verified matches</Kicker>
        <Card className="mt-2 space-y-4">
          <DisciplineRow label="Batting" icon="sports_cricket" d={r.batting} />
          <DisciplineRow label="Bowling" icon="sports_baseball" d={r.bowling} />
          <DisciplineRow label="Fielding" icon="front_hand" d={r.fielding} />
          <DisciplineRow label="Impact" icon="bolt" d={r.impact} />
          {r.all_rounder_rating != null || r.consistency != null ? (
            <>
              <Divider />
              <div className="grid grid-cols-2 gap-3">
                {r.all_rounder_rating != null ? <Stat label="All-rounder" value={fmtRating(r.all_rounder_rating)} /> : null}
                {r.consistency != null ? <Stat label="Consistency" value={`${Math.round(r.consistency * 100)}%`} /> : null}
              </div>
            </>
          ) : null}
        </Card>
      </Reveal>

      {/* Form + reliability */}
      <Reveal delay={0.1} className="mt-5 grid grid-cols-2 gap-3">
        <Card>
          <Kicker>Recent form</Kicker>
          <div className="mt-3"><FormBars data={r.recent_form} /></div>
          <Muted className="mt-2 text-micro">Last {Math.min(10, r.recent_form.length) || "few"} matches, performance per game.</Muted>
        </Card>
        <Card>
          <Kicker>Reliability</Kicker>
          {p ? (
            <>
              <div className="mt-3 text-display tabular-nums leading-none">{Math.round(p.reliability_score)}<span className="text-small text-ink-2">/100</span></div>
              <Meter value={p.reliability_score / 100} tone={p.reliability_score >= 70 ? "accent" : "dot"} className="mt-2" />
              <Muted className="mt-2 text-micro">{p.stats.attended}/{p.stats.matches_played} attended{p.stats.no_shows ? ` · ${plural(p.stats.no_shows, "no-show")}` : ""}{p.stats.response_rate != null ? ` · replies ${Math.round(p.stats.response_rate * 100)}%` : ""}</Muted>
            </>
          ) : r.attendance ? (
            <>
              <div className="mt-3 text-display tabular-nums leading-none">{r.attendance.rate != null ? `${Math.round(r.attendance.rate * 100)}%` : "—"}</div>
              <Muted className="mt-2 text-micro">{r.attendance.attended}/{r.attendance.marked} attended</Muted>
            </>
          ) : <Skeleton className="mt-3 h-16 rounded-xl" />}
        </Card>
      </Reveal>

      {/* About */}
      {(r.bio ?? p?.bio) || p?.preferred_formats.length || p?.preferred_days.length || p?.experience_years != null ? (
        <Reveal delay={0.12} className="mt-5">
          <Kicker>About {first}</Kicker>
          <Card className="mt-2 space-y-3">
            {(r.bio ?? p?.bio) ? <p className="text-body">{r.bio ?? p?.bio}</p> : null}
            <div className="flex flex-wrap gap-1.5">
              {p?.experience_years != null ? <Chip icon="history">{plural(p.experience_years, "year")} playing</Chip> : null}
              {p?.secondary_roles.map((x) => <Chip key={x} icon="swap_horiz">{roleLabel(x)}</Chip>)}
              {p?.preferred_formats.map((f) => <Chip key={f} icon="sports_cricket">{f}</Chip>)}
              {p?.preferred_timing.map((t) => <Chip key={t} icon="schedule">{pretty(t)}</Chip>)}
            </div>
            {p?.preferred_days.length ? <Muted className="text-small">Plays {p.preferred_days.map((d) => DAY[d] ?? pretty(d)).join(", ")}</Muted> : null}
            {p?.previous_teams.length ? <Muted className="text-small">Previously with {p.previous_teams.join(", ")}</Muted> : null}
            {p?.member_since ? <Muted className="text-micro">On OneShort since {when(p.member_since, { month: "short", year: "numeric" })}</Muted> : null}
          </Card>
        </Reveal>
      ) : null}

      {/* CricHeroes */}
      {r.cricheroes_stats ? (
        <Reveal delay={0.12} className="mt-5">
          <div className="flex items-center justify-between"><Kicker>CricHeroes career</Kicker>{r.cricheroes_stats.self_reported ? <span className="text-micro text-ink-2">Self-reported</span> : null}</div>
          <Card className="mt-2 grid grid-cols-3 gap-y-4">
            <Stat label="Matches" value={num(r.cricheroes_stats.matches)} />
            <Stat label="Runs" value={num(r.cricheroes_stats.runs)} />
            <Stat label="Best" value={r.cricheroes_stats.highest_score ?? "—"} />
            <Stat label="Average" value={dec(r.cricheroes_stats.batting_average)} />
            <Stat label="Strike rate" value={dec(r.cricheroes_stats.strike_rate)} />
            <Stat label="Wickets" value={num(r.cricheroes_stats.wickets)} />
            <Stat label="Best bowling" value={r.cricheroes_stats.best_bowling ?? "—"} />
            <Stat label="Economy" value={dec(r.cricheroes_stats.economy)} />
            <Stat label="Catches" value={num(r.cricheroes_stats.catches)} />
          </Card>
        </Reveal>
      ) : null}

      {/* Achievements */}
      {r.achievements?.length ? (
        <Reveal delay={0.14} className="mt-5">
          <Kicker>Achievements</Kicker>
          <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            {(r.achievements ?? []).map((a) => (
              <div key={a.id} className={cx("w-36 shrink-0 rounded-card p-3 hairline", a.earned ? "bg-accent-soft" : "bg-surface")} title={a.description}>
                <span className={cx("grid size-9 place-items-center rounded-full", a.earned ? "bg-accent text-on-accent" : "bg-surface-2 text-ink-2")}><Icon name={a.earned ? "workspace_premium" : "lock"} size={20} filled={a.earned} /></span>
                <div className="mt-2 text-small font-semibold leading-tight">{a.title}</div>
                <Muted className="mt-0.5 line-clamp-2 text-micro">{a.description}</Muted>
                {!a.earned && a.target > 0 ? <Meter value={a.progress / a.target} tone="ink" className="mt-2 h-1.5" /> : null}
              </div>
            ))}
          </div>
        </Reveal>
      ) : null}

      {/* Teams */}
      {r.teams.length ? (
        <Reveal delay={0.14} className="mt-5">
          <Kicker>Teams</Kicker>
          <Stagger className="mt-2 space-y-2">
            {r.teams.map((t) => (
              <Item key={t.id}>
                <Card onClick={() => nav(`/team/${t.id}`)} className="flex items-center gap-3 px-3 py-2.5">
                  <Avatar src={mediaUrl(t.logo)} name={t.team_name} size={40} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{t.team_name}</span><span className="block truncate text-small text-ink-2">{[t.area ?? t.city, plural(t.matches, "match", "matches")].filter(Boolean).join(" · ")}</span></span>
                  {t.rating ? <RatingPill rating={t.rating.rating} provisional={t.rating.provisional} /> : null}
                  <Icon name="chevron_right" size={22} className="text-muted" />
                </Card>
              </Item>
            ))}
          </Stagger>
        </Reveal>
      ) : null}

      {/* History */}
      <History id={id} count={r.verified_matches} />

      <Muted className="mt-6 text-micro">{r.methodology}</Muted>

      {!mine ? <MoreSheet open={more} onClose={() => setMore(false)} id={id} name={first} onReport={() => { setMore(false); setReport(true); }} /> : null}
      {!mine ? <ReportSheet open={report} onClose={() => setReport(false)} id={id} name={first} /> : null}
      {captain && !mine ? <InviteSheet player={invite ? { id, name, image: r.user.profile_image, role: r.primary_role } : null} onClose={() => setInvite(false)} /> : null}
    </Page>
  );
}

const num = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("en-IN"));
const dec = (n: number | null | undefined) => (n == null ? "—" : n.toFixed(1));

function Stat({ label, value }: { label: string; value: string }) {
  return <div><div className="text-micro text-ink-2">{label}</div><div className="text-title tabular-nums">{value}</div></div>;
}

function DisciplineRow({ label, icon, d }: { label: string; icon: string; d: Disc }) {
  const has = d.matches > 0;
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2"><Icon name={icon} size={20} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between"><span className="text-body font-semibold">{label}</span><span className={cx("text-title tabular-nums", !has && "text-ink-2")}>{has ? fmtRating(d.rating) : "—"}</span></div>
        <Meter value={has ? toTen(d.rating) / 10 : 0} tone={has ? "accent" : "ink"} className="mt-1.5" />
        <Muted className="mt-1 text-micro">{has ? `${plural(d.matches, "match", "matches")} · ${fmtSpread(d.rating, d.rd)} · ${Math.round(d.confidence * 100)}% confidence` : "No verified data yet"}</Muted>
      </div>
    </div>
  );
}

function History({ id, count }: { id: string; count: number }) {
  const [open, setOpen] = useState(false);
  const hist = useQuery({ queryKey: ["rating", id, "history"], queryFn: () => api<{ data: Hist[] }>(`/ratings/players/${id}/history`, { query: { page_size: 12 } }), enabled: open });
  return (
    <section className="mt-5">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between rounded-card bg-surface px-4 py-3 hairline">
        <span className="text-left"><Kicker>Rating history</Kicker><span className="block text-body font-semibold">{count ? `How the rating moved over ${plural(count, "match", "matches")}` : "Moves after each verified match"}</span></span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} className="grid size-9 place-items-center rounded-full bg-surface-2 text-ink-2"><Icon name="expand_more" size={22} /></motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div key="h" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            {hist.isPending ? <div className="mt-2 space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-card" />)}</div>
              : hist.isError ? <p role="alert" className="mt-2 text-small text-bad">{errorText(hist.error)}</p>
              : hist.data.data.length === 0 ? <Muted className="mt-3 text-small">Nothing yet. The rating moves after the first verified match.</Muted>
              : (
                <ol className="mt-2 space-y-2">
                  {hist.data.data.map((h) => {
                    const before = numIn(h.before), after = numIn(h.after), delta = before != null && after != null ? after - before : null;
                    const won = /^(w|won)/i.test(h.result);
                    return (
                      <li key={h.fixture_id} className="rounded-card bg-surface px-4 py-3 hairline">
                        <div className="flex items-center gap-3">
                          <span className={cx("grid size-9 shrink-0 place-items-center rounded-full text-micro font-semibold", won ? "bg-ok-soft text-ok" : "bg-surface-2 text-ink-2")}>{h.result.slice(0, 1).toUpperCase() || "·"}</span>
                          <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{h.opponent ? `vs ${h.opponent.team_name}` : pretty(h.result)}</span><span className="block text-small text-ink-2">{when(h.at, { day: "numeric", month: "short", year: "numeric" })} · {h.format}{h.is_demo ? " · demo" : ""}</span></span>
                          {delta != null ? <span className={cx("text-title tabular-nums", delta >= 0 ? "text-accent-deep" : "text-dot")}>{fmtChange(before!, after!)}</span> : null}
                        </div>
                        {h.reasons.length ? <ul className="mt-2 space-y-0.5 pl-12">{h.reasons.slice(0, 3).map((x, i) => <li key={i} className="text-small text-ink-2">· {x}</li>)}</ul> : null}
                      </li>
                    );
                  })}
                </ol>
              )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}

/** before/after come back as loose objects; pull the overall number out if it is there. */
function numIn(o: unknown): number | null {
  if (typeof o === "number") return o;
  if (o && typeof o === "object") {
    const rec = o as Record<string, unknown>;
    for (const k of ["overall", "rating", "value"]) {
      const v = rec[k];
      if (typeof v === "number") return v;
      if (v && typeof v === "object" && typeof (v as Record<string, unknown>).rating === "number") return (v as Record<string, number>).rating!;
    }
  }
  return null;
}

export function MoreSheet({ open, onClose, id, name, onReport }: { open: boolean; onClose: () => void; id: string; name: string; onReport: () => void }) {
  const qc = useQueryClient();
  const blocks = useQuery({ queryKey: ["me", "blocks"], queryFn: () => api<Blocked[]>("/users/me/blocks"), enabled: open });
  const blocked = !!blocks.data?.some((b) => b.user.id === id);
  const toggle = useMutation({
    mutationFn: () => api<unknown>(`/users/${id}/block`, { method: blocked ? "DELETE" : "POST" }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["me", "blocks"] }); onClose(); },
  });
  return (
    <Sheet open={open} onClose={onClose} title={name}>
      <div className="space-y-2">
        <button type="button" onClick={() => { void navigator.clipboard?.writeText(window.location.href); onClose(); }} className="flex w-full items-center gap-3 rounded-card bg-surface px-4 py-3 text-left hairline"><Icon name="link" size={22} className="text-ink-2" /><span className="text-body">Copy link to profile</span></button>
        <button type="button" onClick={onReport} className="flex w-full items-center gap-3 rounded-card bg-surface px-4 py-3 text-left hairline"><Icon name="flag" size={22} className="text-ink-2" /><span className="text-body">Report {name}</span></button>
        <button type="button" disabled={toggle.isPending || blocks.isPending} onClick={() => toggle.mutate()} className="flex w-full items-center gap-3 rounded-card bg-surface px-4 py-3 text-left hairline disabled:opacity-60">
          <Icon name={blocked ? "lock_open" : "block"} size={22} className={blocked ? "text-ink-2" : "text-bad"} />
          <span className="flex-1"><span className={cx("block text-body", !blocked && "text-bad")}>{blocked ? `Unblock ${name}` : `Block ${name}`}</span><Muted className="text-micro">{blocked ? "They can invite and message you again." : "They won't be able to invite or message you."}</Muted></span>
        </button>
        {toggle.isError ? <p role="alert" className="text-small text-bad">{errorText(toggle.error)}</p> : null}
      </div>
    </Sheet>
  );
}

export function ReportSheet({ open, onClose, id, name }: { open: boolean; onClose: () => void; id: string; name: string }) {
  const [cat, setCat] = useState<ReportCategory | null>(null);
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const send = useMutation({
    mutationFn: () => api<unknown>("/reports", { method: "POST", body: { target_user_id: id, category: cat, description: text.trim(), evidence_urls: [] } }),
    onSuccess: () => setSent(true),
  });
  const close = () => { onClose(); setTimeout(() => { setSent(false); setCat(null); setText(""); send.reset(); }, 300); };
  const tooShort = text.trim().length < 20;
  return (
    <Sheet open={open} onClose={close} title={sent ? "Thanks, we've got it" : `Report ${name}`}>
      {sent ? (
        <div className="rise flex flex-col items-center gap-3 py-6 text-center">
          <span className="grid size-14 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="verified_user" size={30} /></span>
          <p className="text-body">An admin will review this. You can also block {name} so they can't contact you.</p>
          <Button variant="secondary" onClick={close}>Done</Button>
        </div>
      ) : (
        <>
          <Muted className="text-small">What happened? Reports are private and reviewed by an admin.</Muted>
          <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Reason">
            {REPORT_REASONS.map((o) => <Chip key={o.v} on={cat === o.v} onClick={() => setCat(o.v)}>{o.l}</Chip>)}
          </div>
          <TextArea className="mt-4" label="Details" rows={4} value={text} onChange={(e) => setText(e.target.value)} hint={tooShort ? "At least 20 characters, so an admin can act on it." : undefined} placeholder="Which match, what was said or done, when." />
          {send.isError ? <p role="alert" className="mt-2 text-small text-bad">{errorText(send.error)}</p> : null}
          <Button full variant="danger" className="mt-4" icon="flag" disabled={!cat || tooShort} loading={send.isPending} onClick={() => send.mutate()}>Send report</Button>
        </>
      )}
    </Sheet>
  );
}
