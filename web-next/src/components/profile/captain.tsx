/**
 * The captain side of a profile: their team, the next match and its open place, then (further down) their record,
 * teams and fixtures. One main action, chosen from what the viewer can actually do.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";

import { Crest } from "@/components/team-bits";
import { api, errorText } from "@/lib/api";
import { plural } from "@/lib/format";
import { RESULT, firstName, longDate, matchMeta, needLine, shortDate, type CaptainPart, type MatchBrief, type Profile, type ProfileTeam } from "@/lib/profile";

import { BallIcon, CheckIcon, EditIcon, PlusIcon, SearchIcon, StumpsIcon, UsersIcon } from "./icons";
import { ActionBar, DateTile, Fact, PrimaryButton, QuietButton, Row, Rule, SectionTitle, SquadSegments, TextLink } from "./parts";

const FORMAT: Record<string, string> = { T10: "T10", T15: "T15", T20: "T20", ODI: "One-day", "30_OVER": "30 overs", "40_OVER": "40 overs", OTHER: "Other", CUSTOM: "Custom" };
const teamPlace = (t: ProfileTeam) => [t.area, t.city].filter(Boolean).join(", ");
const teamLine = (t: ProfileTeam) => [plural(t.member_count, "player"), t.formats[0] ? (FORMAT[t.formats[0]] ?? t.formats[0]) : teamPlace(t) || null].filter(Boolean).join(" · ");

export function NextMatchCard({ m, onOpen }: { m: MatchBrief; onOpen?: () => void }) {
  const need = needLine(m);
  const full = m.confirmed >= m.capacity;
  return (
    <div>
      <div className="p-card p-press overflow-hidden" role={onOpen ? "button" : undefined} tabIndex={onOpen ? 0 : undefined} onClick={onOpen}
        onKeyDown={(e) => { if (onOpen && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onOpen(); } }}
        aria-label={onOpen ? `Open ${m.title}, ${longDate(m.start_at, m.timezone)}` : undefined}>
        <div className="flex items-center gap-4 p-4">
          <DateTile iso={m.start_at} tz={m.timezone} />
          <span aria-hidden className="h-14 w-px bg-line" />
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 text-[1.0625rem] font-semibold leading-snug text-ink">{m.ground ?? m.title}</div>
            <div className="mt-1 text-[0.9375rem] text-ink-2">{matchMeta(m)}</div>
            {m.locality && m.locality !== m.ground ? <div className="mt-0.5 truncate text-[0.8125rem] text-ink-2">{m.locality}</div> : null}
          </div>
        </div>
        <div className="flex items-center gap-4 border-t border-line px-4 py-3.5">
          <div className="min-w-0 flex-1"><SquadSegments capacity={m.capacity} confirmed={m.confirmed} /></div>
          <span aria-hidden className="h-9 w-px bg-line" />
          <div className="shrink-0 text-[0.875rem] leading-tight text-ink"><span className="block font-medium tabular-nums">{m.confirmed} of {m.capacity}</span><span className="block text-ink-2">confirmed</span></div>
        </div>
      </div>
      <p className="mt-3.5 flex items-center gap-2.5 px-1 text-[0.9375rem] font-medium text-ink">
        {full ? <><CheckIcon size={22} className="text-ok" />Squad complete</> : <><BallIcon size={24} className="text-ink" />{need}</>}
      </p>
    </div>
  );
}

/** What the viewer can do next, in priority order. Exactly one primary action comes back. */
function useCaptainAction(p: Profile, c: CaptainPart) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [sent, setSent] = useState<"match" | "team" | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["profile", p.user.id] });
  const joinMatch = useMutation({
    mutationFn: (id: string) => api<unknown>(`/matches/${id}/join-requests`, { method: "POST", body: { commitment: "confirmed" } }),
    onSuccess: () => { setSent("match"); refresh(); },
  });
  const joinTeam = useMutation({
    mutationFn: (id: string) => api<unknown>(`/teams/${id}/join-requests`, { method: "POST" }),
    onSuccess: () => { setSent("team"); refresh(); },
  });
  const m = c.next_match;
  const error = joinMatch.isError ? errorText(joinMatch.error) : joinTeam.isError ? errorText(joinTeam.error) : null;
  const who = firstName(p.user.full_name);

  if (p.is_self) {
    if (m && m.confirmed < m.capacity) return { error, primary: <PrimaryButton icon={<SearchIcon size={21} />} onClick={() => nav(`/match/${m.id}/find`)}>Find a player</PrimaryButton>, note: null };
    if (m) return { error, primary: <PrimaryButton icon={<UsersIcon size={21} />} onClick={() => nav(`/match/${m.id}/requests`)}>Manage squad</PrimaryButton>, note: null };
    if (c.teams.length) return { error, primary: <PrimaryButton icon={<PlusIcon size={21} />} onClick={() => nav("/match/new")}>Create a match</PrimaryButton>, note: null };
    return { error, primary: <PrimaryButton icon={<PlusIcon size={21} />} onClick={() => nav("/team/new")}>Create your team</PrimaryButton>, note: null };
  }
  if (m) {
    if (sent === "match" || m.viewer_state === "requested") return { error, primary: <PrimaryButton tone="done" disabled icon={<CheckIcon size={21} />}>Request sent</PrimaryButton>, note: `${who} will see it and can add you to the squad.` };
    if (m.viewer_state === "can_request") return { error, primary: <PrimaryButton loading={joinMatch.isPending} onClick={() => joinMatch.mutate(m.id)}>Request to join match</PrimaryButton>, note: null };
    if (m.viewer_state === "invited") return { error, primary: <PrimaryButton onClick={() => nav(`/match/${m.id}`)}>View your invitation</PrimaryButton>, note: `${who} has invited you to this match.` };
    if (m.viewer_state === "in_squad") return { error, primary: <PrimaryButton onClick={() => nav(`/match/${m.id}`)}>View match</PrimaryButton>, note: "You are in the squad." };
    if (m.viewer_state === "manager") return { error, primary: <PrimaryButton onClick={() => nav(`/match/${m.id}/requests`)}>Manage squad</PrimaryButton>, note: null };
  }
  const team = c.teams.find((t) => !t.my_membership) ?? null;
  const pending = c.teams.find((t) => t.my_membership === "requested");
  if (sent === "team" || (pending && !team)) return { error, primary: <PrimaryButton tone="done" disabled icon={<CheckIcon size={21} />}>Request sent</PrimaryButton>, note: `${who} will see your request to join the team.` };
  if (team) return { error, primary: <PrimaryButton loading={joinTeam.isPending} onClick={() => joinTeam.mutate(team.id)}>Request to join team</PrimaryButton>, note: c.teams.length > 1 ? team.team_name : null };
  if (c.upcoming.length) return { error, primary: <PrimaryButton onClick={() => nav(`/match/${c.upcoming[0]!.id}`)}>View upcoming matches</PrimaryButton>, note: null };
  if (c.teams[0]) return { error, primary: <PrimaryButton onClick={() => nav(`/team/${c.teams[0]!.id}`)}>View team</PrimaryButton>, note: null };
  return { error, primary: null, note: null };
}

export function CaptainView({ p }: { p: Profile }) {
  const nav = useNavigate();
  const c = p.captain!;
  const who = firstName(p.user.full_name);
  const lead = c.teams[0] ?? null;
  const action = useCaptainAction(p, c);
  const later = c.next_match ? c.upcoming.filter((m) => m.id !== c.next_match!.id) : c.upcoming;
  const decided = c.record.won + c.record.lost;

  return (
    <>
      {/* Team identity */}
      <Rule className="mt-5" />
      {lead ? (
        <Row to={`/team/${lead.id}`} label={`Open ${lead.team_name}`} leading={<Crest team={lead} size={60} className="!rounded-2xl font-serif" />} title={lead.team_name} sub={teamLine(lead)} />
      ) : (
        <Row leading={<span className="grid size-16 place-items-center rounded-2xl bg-accent-soft text-accent-deep"><UsersIcon size={28} /></span>}
          title="No team yet" sub={p.is_self ? "Create a team to schedule matches" : `${who} has not set up a team`} onClick={p.is_self ? () => nav("/team/new") : undefined} />
      )}
      <Rule />
      {c.teams.length > 1 ? <p className="mt-2.5 text-[0.875rem] text-ink-2">and <a href="#p-teams" className="font-semibold text-accent-deep underline decoration-accent/40 underline-offset-4">{plural(c.teams.length - 1, "more team")}</a></p> : null}

      {/* Next match */}
      <section className="mt-6" aria-labelledby="p-next">
        <h2 id="p-next" className="p-h2 mb-3 text-ink">Next match</h2>
        {c.next_match ? <NextMatchCard m={c.next_match} onOpen={() => nav(`/match/${c.next_match!.id}`)} /> : (
          <div className="p-card flex items-center gap-4 p-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-deep"><StumpsIcon size={26} /></span>
            <div className="min-w-0 flex-1">
              <div className="text-[1.0625rem] font-semibold text-ink">{p.is_self ? "Nothing scheduled" : "No open match right now"}</div>
              <div className="mt-0.5 text-[0.9375rem] text-ink-2">{p.is_self ? "Schedule a match and your squad shows here." : lead ? `Ask to join ${lead.team_name} to hear about the next one.` : `${who} has not scheduled a match.`}</div>
            </div>
          </div>
        )}
      </section>


      {/* Captaincy overview: only what the record can back */}
      {c.record.organised > 0 ? (
        <section className="mt-10">
          <SectionTitle>Captaincy</SectionTitle>
          <div className="p-card grid grid-cols-3 gap-3 p-4">
            <Fact label="Organised" value={<span className="font-serif text-[1.75rem] font-semibold leading-none">{c.record.organised}</span>} />
            <Fact label="Completed" value={<span className="font-serif text-[1.75rem] font-semibold leading-none">{c.record.completed}</span>} />
            <Fact label={c.record.win_rate != null ? "Won" : "Wins"} value={<span className="font-serif text-[1.75rem] font-semibold leading-none">{c.record.win_rate != null ? `${Math.round(c.record.win_rate * 100)}%` : c.record.won}</span>} />
          </div>
          {decided > 0 ? <p className="mt-2 px-1 text-[0.8125rem] text-ink-2">{c.record.won} won, {c.record.lost} lost from results recorded on OneShort.</p> : null}
        </section>
      ) : null}

      {/* Teams */}
      {c.teams.length > 1 ? (
        <section className="mt-10 scroll-mt-20" id="p-teams">
          <SectionTitle>Teams</SectionTitle>
          <div className="p-card divide-y divide-line px-4">
            {c.teams.map((t) => (
              <button key={t.id} type="button" onClick={() => nav(`/team/${t.id}`)} className="p-press flex min-h-[68px] w-full items-center gap-3.5 py-3 text-left">
                <Crest team={t} size={44} className="!rounded-xl" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-semibold text-ink">{t.team_name}</span>
                  <span className="block truncate text-[0.875rem] text-ink-2">{[t.role === "captain" ? "Captain" : "Co-captain", plural(t.member_count, "player"), teamPlace(t)].filter(Boolean).join(" · ")}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* More fixtures */}
      {later.length ? (
        <section className="mt-10">
          <SectionTitle>Upcoming matches</SectionTitle>
          <div className="space-y-2.5">
            {later.map((m) => (
              <button key={m.id} type="button" onClick={() => nav(`/match/${m.id}`)} className="p-card p-press flex w-full items-center gap-3.5 p-3 text-left">
                <DateTile iso={m.start_at} tz={m.timezone} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-semibold text-ink">{m.ground ?? m.title}</span>
                  <span className="block truncate text-[0.875rem] text-ink-2">{[matchMeta(m), `${m.confirmed} of ${m.capacity}`].join(" · ")}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Results */}
      {c.recent.length ? (
        <section className="mt-10">
          <SectionTitle action={lead ? <TextLink to={`/team/${lead.id}`}>Team record</TextLink> : undefined}>Recent matches</SectionTitle>
          <ul className="p-card divide-y divide-line px-4">
            {c.recent.map((m) => {
              const r = m.result ? RESULT[m.result] : null;
              return (
                <li key={m.match_id} className="flex min-h-16 items-center gap-3 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-semibold text-ink">{m.opponent ? `vs ${m.opponent}` : m.title}</span>
                    <span className="block truncate text-[0.875rem] text-ink-2">{[shortDate(m.start_at), m.team_name, m.margin].filter(Boolean).join(" · ")}</span>
                  </span>
                  {r ? <span className={r.tone === "ok" ? "rounded-full bg-ok-soft px-3 py-1 text-[0.8125rem] font-semibold text-ok" : r.tone === "bad" ? "rounded-full bg-surface-2 px-3 py-1 text-[0.8125rem] font-semibold text-ink" : "rounded-full bg-surface-2 px-3 py-1 text-[0.8125rem] font-semibold text-ink-2"}>{r.label}</span>
                    : <span className="text-[0.8125rem] text-ink-2">No result</span>}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {p.is_self ? <div className="mt-10"><QuietButton icon={<EditIcon size={19} />} onClick={() => nav("/profile")}>Edit profile</QuietButton></div> : null}
      {/* Last in the page so it stays pinned above the tab bar the whole way down */}
      {action.primary ? (
        <ActionBar note={action.error ? <span role="alert" className="text-bad">{action.error}</span> : action.note}>
          {action.primary}
        </ActionBar>
      ) : null}
    </>
  );
}
