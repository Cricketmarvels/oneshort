/**
 * The profile experience (/player/:id and /captain/:id) reads one composed record: GET /profiles/{id}.
 * Everything here turns that record into the short lines the screens show. Nothing is invented: a line with no data
 * behind it is left out.
 */
import type { S } from "@cm/shared";

import { plural, roleLabel, rupees } from "./format";

export type Profile = S<"ProfileOut">;
export type PlayerPart = NonNullable<Profile["player"]>;
export type CaptainPart = NonNullable<Profile["captain"]>;
export type MatchBrief = CaptainPart["upcoming"][number];
export type ProfileTeam = CaptainPart["teams"][number];
export type ProfileView = "player" | "captain";

export const profilePath = (id: string, view: ProfileView = "player") => `/${view}/${id}`;

/** Which side to show: the one asked for if the account has it, otherwise the one it has. */
export function resolveView(p: Profile, asked: ProfileView): ProfileView {
  if (asked === "captain") return p.captain ? "captain" : "player";
  return p.player ? "player" : p.captain ? "captain" : "player";
}

const inZone = (iso: string, tz: string | null | undefined, o: Intl.DateTimeFormatOptions) => {
  try { return new Intl.DateTimeFormat("en-IN", { ...o, timeZone: tz || undefined }).format(new Date(iso)); }
  catch { return new Intl.DateTimeFormat("en-IN", o).format(new Date(iso)); }
};

/** The two lines of the bronze date tile: SUN / 27. */
export const dateTile = (iso: string, tz?: string | null) => ({
  weekday: inZone(iso, tz, { weekday: "short" }).toUpperCase(),
  day: inZone(iso, tz, { day: "numeric" }),
  month: inZone(iso, tz, { month: "short" }),
});

export const clock = (iso: string, tz?: string | null) => inZone(iso, tz, { hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?(am|pm)/i, (m) => ` ${m.trim().toUpperCase()}`);
export const longDate = (iso: string, tz?: string | null) => inZone(iso, tz, { weekday: "long", day: "numeric", month: "long" });
export const shortDate = (iso: string, tz?: string | null) => inZone(iso, tz, { day: "numeric", month: "short" });

const ymd = (d: Date, tz?: string | null) => inZone(d.toISOString(), tz, { year: "numeric", month: "2-digit", day: "2-digit" });

/** "Sunday morning", "This evening", "Tomorrow afternoon". */
export function dayPart(iso: string, tz?: string | null, now = new Date()) {
  const hour = Number(inZone(iso, tz, { hour: "numeric", hour12: false }).replace(/\D/g, "")) % 24;
  const part = hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";
  const day = ymd(new Date(iso), tz);
  if (day === ymd(now, tz)) return part === "night" ? "Tonight" : `This ${part}`;
  if (day === ymd(new Date(now.getTime() + 86_400_000), tz)) return `Tomorrow ${part}`;
  return `${inZone(iso, tz, { weekday: "long" })} ${part}`;
}

export const timeWindow = (start: string, end: string, tz?: string | null) => `${clock(start, tz)} – ${clock(end, tz)}`;

export function travelLine(next: NonNullable<PlayerPart["availability"]["next"]>) {
  const km = next.max_travel_km;
  if (next.location_label && km) return `Within ${km} km of ${next.location_label}`;
  if (next.location_label) return `Around ${next.location_label}`;
  return km ? `Travels up to ${km} km` : null;
}

const ROLE_NEED: Record<string, [string, string]> = { batsman: ["batter", "batters"], bowler: ["bowler", "bowlers"], wicketkeeper: ["keeper", "keepers"], all_rounder: ["all-rounder", "all-rounders"] };

/** "Need 1 bowler", "Need 1 bowler and 2 batters", or the open places when the captain named no roles. */
export function needLine(m: MatchBrief) {
  const open = Math.max(0, m.capacity - m.confirmed);
  if (open === 0) return null;
  const parts = m.needs.filter((n) => n.count > 0).map((n) => `${n.count} ${(ROLE_NEED[n.role] ?? [roleLabel(n.role).toLowerCase(), `${roleLabel(n.role).toLowerCase()}s`])[n.count === 1 ? 0 : 1]}`);
  if (!parts.length) return `Need ${plural(open, "more player")}`;
  return `Need ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0]}`;
}

export const matchMeta = (m: MatchBrief) => [clock(m.start_at, m.timezone), m.fee_per_player_paise != null && m.fee_per_player_paise > 0 ? `${rupees(m.fee_per_player_paise)} per player` : null].filter(Boolean).join(" · ");

export const CAPTAIN_STATUS: Record<CaptainPart["status"], { label: string; on: boolean }> = {
  recruiting: { label: "Recruiting", on: true },
  squad_complete: { label: "Squad complete", on: false },
  not_recruiting: { label: "Not recruiting", on: false },
};

export const RATING_SOURCE: Record<string, { label: string; note: string }> = {
  verified: { label: "Verified", note: "From matches recorded on OneShort." },
  assessed: { label: "OneShort assessment", note: "From captains and teammates who have played with them." },
  self: { label: "Self-assessed", note: "From the player's own career answers. Not verified." },
};

export const RESULT: Record<string, { label: string; tone: "ok" | "bad" | "muted" }> = {
  won: { label: "Won", tone: "ok" }, lost: { label: "Lost", tone: "bad" }, tie: { label: "Tied", tone: "muted" }, no_result: { label: "No result", tone: "muted" },
};

export const FULL_ROLE: Record<string, string> = { batsman: "Batter", bowler: "Bowler", wicketkeeper: "Wicketkeeper", all_rounder: "All-rounder" };
export const BOWL: Record<string, string> = {
  right_arm_fast: "Right-arm fast", right_arm_medium: "Right-arm medium", left_arm_fast: "Left-arm fast", left_arm_medium: "Left-arm medium",
  off_spin: "Off spin", leg_spin: "Leg spin", left_arm_orthodox: "Left-arm orthodox", left_arm_wrist_spin: "Left-arm wrist spin",
};
export const BAT: Record<string, string> = { right_hand: "Right-hand bat", left_hand: "Left-hand bat" };

/** "Fast bowler", "Off spinner", "Batter": the role as a cricketer would say it. */
export function roleTitle(p: PlayerPart) {
  if (!p.primary_role) return null;
  if (p.primary_role === "bowler" && p.bowling_style) {
    if (/fast/.test(p.bowling_style)) return "Fast bowler";
    if (/medium/.test(p.bowling_style)) return "Medium pacer";
    if (p.bowling_style === "off_spin") return "Off spinner";
    if (p.bowling_style === "leg_spin") return "Leg spinner";
    if (/orthodox|wrist/.test(p.bowling_style)) return "Left-arm spinner";
  }
  return FULL_ROLE[p.primary_role] ?? roleLabel(p.primary_role);
}

export function styleLine(p: PlayerPart) {
  const bowl = p.bowling_style && p.bowling_style !== "none" ? BOWL[p.bowling_style] : null;
  const bat = p.batting_style ? BAT[p.batting_style] : null;
  return (p.primary_role === "bowler" ? [bowl, bat] : [bat, bowl]).filter(Boolean).join(" · ") || null;
}

export const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? full;
