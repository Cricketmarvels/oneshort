/**
 * The player side of a profile. Above the fold answers a captain's questions in order: what do they play, are they
 * free, are they near, can I invite them. Further down: their cricket identity, rating (with where it comes from),
 * attendance, the week ahead, teams and recent matches.
 */
import { useState } from "react";
import { useNavigate } from "react-router";

import { InviteSheet } from "@/components/player-bits";
import { Crest } from "@/components/team-bits";
import { cx } from "@/components/ui";
import { isCaptain, useAuth } from "@/lib/auth";
import { plural } from "@/lib/format";
import { BAT, BOWL, FULL_ROLE, RATING_SOURCE, RESULT, dateTile, dayPart, firstName, roleTitle, shortDate, styleLine, timeWindow, travelLine, type Profile } from "@/lib/profile";

import { CalendarIcon, EditIcon, ExternalIcon, InfoIcon, PinIcon, ROLE_SVG, SearchIcon, VerifiedIcon } from "./icons";
import { ActionBar, DateTile, Fact, PrimaryButton, QuietButton, Row, Rule, SectionTitle, TextLink } from "./parts";

const FORMAT: Record<string, string> = { T10: "T10", T20: "T20", ODI: "One-day", OTHER: "Other" };
const MEMBER: Record<string, string> = { captain: "Captain", admin: "Co-captain", moderator: "Co-captain", vice_captain: "Co-captain", member: "Member" };

export function PlayerView({ p }: { p: Profile }) {
  const nav = useNavigate();
  const me = useAuth((s) => s.user);
  const pl = p.player!;
  const who = firstName(p.user.full_name);
  const [invite, setInvite] = useState(false);
  const RoleIcon = (pl.primary_role && ROLE_SVG[pl.primary_role]) || ROLE_SVG.batsman!;
  const title = roleTitle(pl);
  const styles = styleLine(pl);
  const next = pl.availability.next;
  const travel = next ? travelLine(next) : null;
  const viewerIsCaptain = isCaptain(me);
  const src = pl.rating.source ? RATING_SOURCE[pl.rating.source] : null;
  const facts: Array<[string, string]> = [];
  if (pl.primary_role) facts.push(["Primary role", FULL_ROLE[pl.primary_role] ?? pl.primary_role]);
  if (pl.secondary_roles.length) facts.push(["Also plays", pl.secondary_roles.map((r) => FULL_ROLE[r] ?? r).join(", ")]);
  if (pl.batting_style) facts.push(["Batting", BAT[pl.batting_style] ?? pl.batting_style]);
  if (pl.bowling_style) facts.push(["Bowling", pl.bowling_style === "none" ? "Does not bowl" : (BOWL[pl.bowling_style] ?? pl.bowling_style)]);
  if (pl.preferred_formats.length) facts.push(["Formats", pl.preferred_formats.map((f) => FORMAT[f] ?? f).join(", ")]);
  if (pl.experience_years != null) facts.push(["Experience", plural(pl.experience_years, "year")]);

  const primary = p.is_self
    ? (next
      ? <PrimaryButton icon={<SearchIcon size={21} />} onClick={() => nav("/quick-match")}>Find a match</PrimaryButton>
      : <PrimaryButton icon={<CalendarIcon size={21} />} onClick={() => nav("/availability")}>Update availability</PrimaryButton>)
    : viewerIsCaptain
      ? <PrimaryButton onClick={() => setInvite(true)}>Invite to match</PrimaryButton>
      : null;

  return (
    <>
      {/* Playing identity */}
      <Rule className="mt-5" />
      {title ? (
        <Row leading={<span className="grid size-[60px] shrink-0 place-items-center text-ink"><RoleIcon size={44} strokeWidth={1.2} /></span>}
          title={title} sub={styles ?? (pl.secondary_roles.length ? `Also ${pl.secondary_roles.map((r) => (FULL_ROLE[r] ?? r).toLowerCase()).join(", ")}` : undefined)} />
      ) : (
        <Row leading={<span className="grid size-16 shrink-0 place-items-center text-ink-2"><RoleIcon size={46} strokeWidth={1.25} /></span>}
          title={p.is_self ? "Add your playing role" : "Role not added"} sub={p.is_self ? "Captains look for this first" : undefined} onClick={p.is_self ? () => nav("/profile") : undefined} />
      )}
      <Rule />

      {/* Availability */}
      <section className="mt-6" aria-labelledby="p-avail">
        <h2 id="p-avail" className="p-h2 mb-3 text-ink">Availability</h2>
        {next ? (
          <div className="p-card flex items-center gap-4 p-4">
            <DateTile iso={next.start_at} tz={next.timezone} />
            <span aria-hidden className="h-14 w-px bg-line" />
            <div className="min-w-0 flex-1">
              <div className="text-[1.0625rem] font-semibold leading-snug text-ink">{dayPart(next.start_at, next.timezone)}</div>
              <div className="mt-1 text-[0.9375rem] text-ink-2">{timeWindow(next.start_at, next.end_at, next.timezone)}</div>
              {travel ? <div className="mt-1.5 flex items-center gap-1.5 text-[0.9375rem] text-ink"><PinIcon size={18} className="shrink-0" /><span className="min-w-0 truncate">{travel}</span></div> : null}
            </div>
          </div>
        ) : (
          <div className="p-card flex items-center gap-4 p-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-surface-2 text-ink-2"><CalendarIcon size={26} /></span>
            <div className="min-w-0 flex-1">
              <div className="text-[1.0625rem] font-semibold text-ink">{p.is_self ? "No days set" : "Not marked available"}</div>
              <div className="mt-0.5 text-[0.9375rem] text-ink-2">{p.is_self ? "Tell captains when you can play." : viewerIsCaptain ? `You can still invite ${who} to a match.` : `${who} has not shared any free days.`}</div>
            </div>
          </div>
        )}
        {pl.availability.slots.length > 1 ? <WeekAhead slots={pl.availability.slots} tz={next?.timezone} /> : null}
        {p.is_self && next ? <div className="mt-2 text-right"><TextLink to="/availability">Change availability</TextLink></div> : null}
      </section>

      {/* CricHeroes: only when they have given a link */}
      {pl.cricheroes_url ? (
        <a href={pl.cricheroes_url} target="_blank" rel="noopener noreferrer" className="p-card p-press mt-4 flex min-h-16 items-center gap-4 px-4 py-3">
          <ExternalIcon size={26} className="shrink-0 text-ink" />
          <span className="min-w-0 flex-1 text-[1.0625rem] font-semibold text-ink">View CricHeroes profile</span>
          <span aria-hidden className="text-ink"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7" /></svg></span>
          <span className="sr-only">(opens cricheroes.com in a new tab)</span>
        </a>
      ) : null}

      {/* Cricket identity */}
      {facts.length > 1 || pl.bio ? (
        <section className="mt-10">
          <SectionTitle>Cricket identity</SectionTitle>
          <div className="p-card p-4">
            {facts.length ? <div className="grid grid-cols-2 gap-x-4 gap-y-4">{facts.map(([l, v]) => <Fact key={l} label={l} value={v} />)}</div> : null}
            {pl.bio ? <p className={cx("text-[0.9375rem] leading-relaxed text-ink", facts.length > 0 && "mt-4 border-t border-line pt-4")}>{pl.bio}</p> : null}
          </div>
        </section>
      ) : null}

      {/* Rating: always says where the number comes from */}
      <section className="mt-10">
        <SectionTitle action={<TextLink to="/about-ratings"><InfoIcon size={17} className="mr-1.5" />How ratings work</TextLink>}>Rating</SectionTitle>
        {pl.rating.overall != null && src ? (
          <button type="button" onClick={() => nav(`/player/${p.user.id}/rating`)} className="p-card p-press flex w-full items-center gap-4 p-4 text-left" aria-label={`Rating ${pl.rating.overall.toFixed(1)} out of 10, ${src.label}. Open full rating.`}>
            <span className="shrink-0 font-serif text-[3rem] font-semibold leading-none text-ink">{pl.rating.overall.toFixed(1)}<span className="ml-1 font-ui text-[0.9375rem] font-medium text-ink-2">/ 10</span></span>
            <span aria-hidden className="h-12 w-px bg-line" />
            <span className="min-w-0 flex-1">
              <span className={cx("inline-flex items-center gap-1.5 text-[0.9375rem] font-semibold", pl.rating.source === "verified" ? "text-ok" : "text-ink")}>
                {pl.rating.source === "verified" ? <VerifiedIcon size={19} /> : null}{src.label}
              </span>
              <span className="mt-0.5 block text-[0.8125rem] leading-snug text-ink-2">
                {pl.rating.source === "verified" ? `From ${plural(pl.rating.verified_matches, "recorded match", "recorded matches")}.`
                  : pl.rating.source === "assessed" ? `From ${[pl.rating.captains ? plural(pl.rating.captains, "captain") : null, pl.rating.teammates ? plural(pl.rating.teammates, "teammate") : null].filter(Boolean).join(" and ")}. Not match-verified.`
                  : src.note}
              </span>
            </span>
          </button>
        ) : (
          <div className="p-card p-4">
            <div className="text-[1.0625rem] font-semibold text-ink">No rating yet</div>
            <div className="mt-0.5 text-[0.9375rem] text-ink-2">{p.is_self ? "Answer a few questions about your cricket to get a starting rating." : "A rating appears after their first assessment or recorded match."}</div>
            {p.is_self ? <div className="mt-3"><QuietButton onClick={() => nav("/career")}>Get my starting rating</QuietButton></div> : null}
          </div>
        )}
      </section>

      {/* Attendance: shown only once there is enough to mean something */}
      {pl.reliability ? (
        <section className="mt-10">
          <SectionTitle>Attendance</SectionTitle>
          <div className="p-card grid grid-cols-3 gap-3 p-4">
            <Fact label="Turned up" value={<span className="font-serif text-[1.75rem] font-semibold leading-none">{pl.reliability.rate != null ? `${Math.round(pl.reliability.rate * 100)}%` : "–"}</span>} />
            <Fact label="Attended" value={<span className="font-serif text-[1.75rem] font-semibold leading-none">{pl.reliability.attended}</span>} />
            <Fact label="Matches" value={<span className="font-serif text-[1.75rem] font-semibold leading-none">{pl.reliability.marked}</span>} />
          </div>
          <p className="mt-2 px-1 text-[0.8125rem] text-ink-2">From matches where the captain marked who came.</p>
        </section>
      ) : null}

      {/* Teams */}
      {pl.teams.length ? (
        <section className="mt-10">
          <SectionTitle>Teams</SectionTitle>
          <div className="p-card divide-y divide-line px-4">
            {pl.teams.map((t) => (
              <button key={t.id} type="button" onClick={() => nav(`/team/${t.id}`)} className="p-press flex min-h-[68px] w-full items-center gap-3.5 py-3 text-left">
                <Crest team={t} size={44} className="!rounded-xl" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-semibold text-ink">{t.team_name}</span>
                  <span className="block truncate text-[0.875rem] text-ink-2">{[MEMBER[t.member_role] ?? "Member", [t.area, t.city].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Recent matches */}
      {pl.recent_matches.length ? (
        <section className="mt-10">
          <SectionTitle>Recent matches</SectionTitle>
          <ul className="p-card divide-y divide-line px-4">
            {pl.recent_matches.map((m) => {
              const r = m.result ? RESULT[m.result] : null;
              return (
                <li key={m.match_id} className="flex min-h-16 items-center gap-3 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-semibold text-ink">{m.title}</span>
                    <span className="block truncate text-[0.875rem] text-ink-2">{[shortDate(m.start_at), m.team_name].filter(Boolean).join(" · ")}</span>
                  </span>
                  {r ? <span className={cx("rounded-full px-3 py-1 text-[0.8125rem] font-semibold", r.tone === "ok" ? "bg-ok-soft text-ok" : "bg-surface-2 text-ink-2")}>{r.label}</span> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {p.is_self ? <div className="mt-10"><QuietButton icon={<EditIcon size={19} />} onClick={() => nav("/profile")}>Edit profile</QuietButton></div> : null}
      {primary ? <ActionBar>{primary}</ActionBar> : null}
      {viewerIsCaptain && !p.is_self ? <InviteSheet player={invite ? { id: p.user.id, name: p.user.full_name, image: p.user.profile_image, role: pl.primary_role } : null} onClose={() => setInvite(false)} /> : null}
    </>
  );
}

/** The free days coming up, as small date chips under the main card. */
function WeekAhead({ slots, tz }: { slots: Array<{ start_at: string; end_at: string }>; tz?: string | null }) {
  return (
    <ul className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4" aria-label="Other free days">
      {slots.slice(1, 7).map((s) => {
        const d = dateTile(s.start_at, tz);
        return (
          <li key={s.start_at} className="shrink-0 rounded-xl bg-surface px-3 py-2 text-center shadow-[inset_0_0_0_1px_var(--line)]">
            <span className="block text-[0.6875rem] font-semibold tracking-[0.12em] text-accent">{d.weekday}</span>
            <span className="block font-serif text-[1.25rem] font-semibold leading-tight text-ink">{d.day}</span>
            <span className="block text-[0.6875rem] text-ink-2">{dayPart(s.start_at, tz).split(" ").pop()}</span>
          </li>
        );
      })}
    </ul>
  );
}
