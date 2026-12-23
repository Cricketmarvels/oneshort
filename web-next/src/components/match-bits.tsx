/**
 * Small pieces shared by the match screens: status labels and tones, cover image with fallback,
 * the calendar date block used on list cards, and a few predicates on match state.
 */
import type { S } from "@cm/shared";

import { useNavigate } from "react-router";

import { Card, Chip, Icon, cx } from "@/components/ui";
import { mediaUrl } from "@/lib/api";
import { rupees } from "@/lib/format";

export type Match = S<"MatchOut">;
export type MatchStatus = S<"MatchStatus">;
export type Format = S<"MatchFormat">;
export type Category = S<"MatchCategory">;

export const STATUS_LABEL: Record<MatchStatus, string> = {
  draft: "Draft", published: "Open", recruiting: "Recruiting", squad_confirmed: "Squad set", scheduled: "Scheduled",
  in_progress: "Live", completed: "Played", cancelled: "Called off",
};
const STATUS_TONE: Record<MatchStatus, "neutral" | "ok" | "warn" | "bad" | "dot"> = {
  draft: "neutral", published: "ok", recruiting: "warn", squad_confirmed: "ok", scheduled: "ok", in_progress: "dot", completed: "neutral", cancelled: "bad",
};
export const TRANSITION_LABEL: Record<string, string> = {
  published: "Open for players", recruiting: "Start recruiting", squad_confirmed: "Confirm squad", scheduled: "Mark scheduled", in_progress: "Start match", completed: "Mark played",
};
export const FORMATS: Array<{ v: Format; l: string; hours: number }> = [
  { v: "T10", l: "T10", hours: 2 }, { v: "T20", l: "T20", hours: 3.5 }, { v: "ODI", l: "One day", hours: 7 }, { v: "OTHER", l: "Practice", hours: 2 },
];
export const CATEGORIES: Array<{ v: Category; l: string }> = [
  { v: "friendly", l: "Friendly" }, { v: "corporate", l: "Corporate" }, { v: "tournament", l: "Tournament" }, { v: "practice", l: "Practice" },
];

export const formatLabel = (f: Format) => (f === "OTHER" ? "Practice" : f);
export const isOpen = (s: MatchStatus) => s === "published" || s === "recruiting";
export const isOver = (s: MatchStatus) => s === "completed" || s === "cancelled";

export function StatusChip({ status }: { status: MatchStatus }) {
  return <Chip tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Chip>;
}

/** Cover photo with a stock-ground fallback and a dark veil so text stays legible on top. */
export function Cover({ src, className, children }: { src?: string | null; className?: string; children?: React.ReactNode }) {
  const url = mediaUrl(src) ?? "/images/club-ground.jpg";
  return (
    <div className={cx("relative overflow-hidden rounded-card bg-hero", className)}>
      <img src={url} alt="" className="size-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/30 to-transparent" />
      {children}
    </div>
  );
}

/** Calendar-leaf date: weekday, big day number, month. */
export function DateBlock({ iso, tz = "Asia/Kolkata", className }: { iso: string; tz?: string; className?: string }) {
  const d = new Date(iso);
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: tz, ...o }).format(d);
  return (
    <div className={cx("flex w-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-accent-soft py-2 text-accent-deep", className)}>
      <span className="text-micro uppercase tracking-wide">{part({ weekday: "short" })}</span>
      <span className="text-title leading-none">{part({ day: "numeric" })}</span>
      <span className="text-micro">{part({ month: "short" })}</span>
    </div>
  );
}

export function timeRange(start: string, end: string, tz = "Asia/Kolkata") {
  const f = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  return `${f(start)} – ${f(end)}`;
}

export function Meta({ icon, children, className }: { icon: string; children: React.ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 text-small text-ink-2", className)}><Icon name={icon} size={18} />{children}</span>;
}

/** One match as a list row: date leaf, title, host team, time, venue, fee, status and spots short. */
export function MatchRow({ m }: { m: Match }) {
  const nav = useNavigate();
  const short = m.composition.vacancies;
  return (
    <Card onClick={() => nav(`/match/${m.id}`)} className="flex gap-4 p-4">
      <DateBlock iso={m.start_at} tz={m.timezone} />
      <div className="min-w-0 flex-1">
        <div className="kicker text-muted">{formatLabel(m.format)} · {m.team_name}</div>
        <h2 className="text-title truncate">{m.title}</h2>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
          <Meta icon="schedule">{timeRange(m.start_at, m.end_at, m.timezone)}</Meta>
          <Meta icon="pin_drop"><span className="truncate">{m.venue.name ?? [m.venue.area, m.venue.city].filter(Boolean).join(", ")}</span></Meta>
          {m.per_head_fee_paise ? <Meta icon="payments">{rupees(m.per_head_fee_paise)}</Meta> : null}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <StatusChip status={m.match_status} />
          {short > 0 && !["completed", "cancelled"].includes(m.match_status) ? <span className="rounded-full bg-dot px-3 py-1 text-micro font-semibold text-on-accent">{short} short</span>
            : <span className="text-micro text-muted">{m.composition.confirmed_total}/{m.composition.capacity} players</span>}
        </div>
      </div>
    </Card>
  );
}
