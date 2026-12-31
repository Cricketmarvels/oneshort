/**
 * Add from your team (captains): /match/:id/team.
 *
 * The match's own team, minus whoever is already in the squad. The captain ticks the players who said they are
 * playing and adds them in one go; each takes a squad place at once and is told (in the app, and on WhatsApp when
 * they have a confirmed number). What the app already knows about that day is shown beside each name: asked to
 * join, said yes to an invitation, ticked the day in the team poll, marked free. A captain who is not in the
 * squad yet finds their own name first, marked "(You)", and adds themselves the same way. Every row, hint,
 * "can't add" reason and the places left are the server's.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { CheckIcon } from "@/components/dashboard/icons";
import { BackIcon } from "@/components/fees/art";
import { PlayerAvatar } from "@/components/leaderboard/parts";
import { Flash, Pill, roleName } from "@/components/matches/parts";
import { Page } from "@/components/motion";
import { cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type Players = S<"TeamPlayersOut">;
type Row = S<"TeamPlayerOut">;
type Added = S<"TeamAddOut">;
type Match = S<"MatchOut">;

/** What the app knows about this player and the match day, most telling first. */
function hint(p: Row): { text: string; tone: "ok" | "warn" | "neutral" } | null {
  if (!p.can_add) return null;
  if (p.asked === "asked") return { text: "Asked to join", tone: "ok" };
  if (p.asked === "said_yes") return { text: "Said yes", tone: "ok" };
  if (p.poll_answer === "yes") return { text: "Yes in poll", tone: "ok" };
  if (p.availability_state === "available") return { text: "Free", tone: "ok" };
  if (p.availability_state === "tentative") return { text: "Maybe", tone: "warn" };
  if (p.asked === "invited") return { text: "Invited", tone: "neutral" };
  if (p.poll_answer === "no") return { text: "Not in poll", tone: "neutral" };
  return null;
}

const names = (list: string[]) => (list.length <= 2 ? list.join(" and ") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);

export default function AddTeamScreen() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const match = useQuery({ queryKey: ["match", id], enabled: !!id, queryFn: () => api<Match>(`/matches/${id}`) });
  const q = useQuery({ queryKey: ["team-players", id], enabled: !!id, retry: false, queryFn: () => api<Players>(`/matches/${id}/team-players`) });
  const meId = useAuth((st) => st.user?.id) ?? "";
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<Added | null>(null);
  const add = useMutation({
    mutationFn: (ids: string[]) => api<Added>(`/matches/${id}/team-players`, { method: "POST", body: { player_ids: ids } }),
    onSuccess: (out) => {
      setDone(out);
      setPicked(new Set());
      for (const k of [["team-players", id], ["match", id], ["roster", id], ["matches"], ["my-matches"], ["dashboard"], ["requests", "incoming"], ["match-invitations", id]]) void qc.invalidateQueries({ queryKey: k });
    },
  });

  const back = () => (window.history.state?.idx > 0 ? nav(-1) : nav(`/match/${id}`));
  const frame = (body: ReactNode) => (
    <Page className="dash font-ui flex flex-col gap-4 pb-10">
      <header className="grid grid-cols-[44px_1fr_44px] items-center pt-1">
        <button type="button" aria-label="Back" onClick={back} className="d-press grid size-11 shrink-0 place-items-center rounded-full text-[var(--d-ink)]"><BackIcon size={24} /></button>
        <h1 className="d-serif text-center text-[1.625rem] font-semibold leading-tight">Add from your team</h1>
        <span />
      </header>
      {body}
    </Page>
  );
  if (q.isPending) return frame(<div aria-busy aria-label="Loading your team" className="flex flex-col gap-4"><div className="h-24 animate-pulse rounded-[16px] bg-[#ece6dd] motion-reduce:animate-none" /><div className="h-72 animate-pulse rounded-[16px] bg-[#ece6dd] motion-reduce:animate-none" /></div>);
  if (q.isError || !q.data) {
    return frame(
      <div className="d-card flex flex-col items-center gap-2 px-5 py-9 text-center">
        <h2 className="d-h2">Couldn't open your team</h2>
        <p className="d-sub">{errorText(q.error)}</p>
        <div className="mt-2 flex gap-2.5"><button type="button" className="d-btn-2 px-5" onClick={() => void q.refetch()}>Try again</button><Link to={`/match/${id}`} className="d-btn-2 px-5">Open match</Link></div>
      </div>,
    );
  }

  const { players, places_left: left, open } = q.data;
  const can = open && left > 0;
  const full = picked.size >= left;
  const toggle = (pid: string) => setPicked((old) => { const next = new Set(old); if (next.has(pid)) next.delete(pid); else if (next.size < left) next.add(pid); return next; });
  // the captain's own name reads "You"; nobody is "told" about a place they gave themselves
  const mine = players.find((p) => p.you)?.player.id ?? meId;
  const added = done?.results.filter((r) => r.ok) ?? [];
  const self = added.some((r) => r.player_id === mine);
  const others = added.filter((r) => r.player_id !== mine).map((r) => r.name.split(" ")[0]!);
  const ok = [...(self ? ["You"] : []), ...others];
  const told = others.length ? `${self ? ` ${names(others)}` : " and"} ${others.length === 1 ? "has" : "have"} been told.` : "";
  const failed = done?.results.filter((r) => !r.ok) ?? [];

  return frame(
    <>
      {done && ok.length ? <Flash tone="ok" onClose={() => setDone(null)}>{names(ok)} {ok.length === 1 && !self ? "is" : "are"} in the squad{self ? "." : ""}{told}</Flash> : null}
      {failed.length ? (
        <Flash tone="bad" onClose={() => setDone(null)}>
          <span className="block font-semibold">{failed.length === 1 ? "1 player was not added" : `${failed.length} players were not added`}</span>
          {failed.map((r) => <span key={r.player_id} className="block">{r.name}: {r.message}</span>)}
        </Flash>
      ) : null}
      {add.isError ? <Flash tone="bad">{errorText(add.error)}</Flash> : null}

      <section aria-label="This match" className="d-card flex flex-col gap-1 p-4">
        <h2 className="text-[1.0625rem] font-semibold leading-tight [overflow-wrap:anywhere]">{match.data?.title ?? "Your match"}</h2>
        <p className="d-sub">{!open ? "This squad can no longer change." : left === 0 ? "The squad is full." : `${left} ${left === 1 ? "place" : "places"} left in the squad.`}</p>
        {can && players.length ? <p className="d-sub">Tick the players who are playing. Each one gets a place straight away and is told in OneShort, and on WhatsApp if they have added their number.</p> : null}
      </section>

      {players.length ? (
        <section aria-label="Team players">
          <ul className="d-card divide-y divide-[var(--d-line)] px-4">
            {players.map((p) => {
              const on = picked.has(p.player.id);
              const off = !can || !p.can_add || (full && !on);
              const h = hint(p);
              const role = roleName(p.primary_role);
              return (
                <li key={p.player.id}>
                  <label className={cx("flex min-h-[64px] items-center gap-3.5 py-2", off ? "opacity-60" : "cursor-pointer")}>
                    <input type="checkbox" className="peer sr-only" checked={on} disabled={off} onChange={() => toggle(p.player.id)} aria-label={`${p.player.full_name}${p.you ? " (You)" : ""}${role ? `, ${role}` : ""}${h ? `, ${h.text}` : ""}${p.why_not ? `. ${p.why_not}` : ""}`} />
                    <span aria-hidden className={cx("grid size-7 shrink-0 place-items-center rounded-lg border-2 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--d-action)]", on ? "border-[var(--d-green)] bg-[var(--d-green)] text-white" : "border-[#cfc7ba] bg-white text-transparent")}><CheckIcon size={18} strokeWidth={2.6} /></span>
                    <PlayerAvatar src={p.player.profile_image} name={p.player.full_name} size={44} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[1.0625rem] font-semibold leading-tight [overflow-wrap:anywhere]">{p.player.full_name}{p.you ? " (You)" : ""}</span>
                      <span className="d-sub block">{p.why_not ?? role ?? "Player"}</span>
                    </span>
                    {h ? <Pill tone={h.tone}>{h.text}</Pill> : null}
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="d-sub mt-3 px-1">Free: marked free at this time. Yes in poll: ticked this day in your team poll. A player who marked "not available" can't be added until they change it.</p>
        </section>
      ) : (
        <div className="d-card flex flex-col items-center gap-2 px-5 py-9 text-center">
          <h2 className="d-h2">Everyone is in</h2>
          <p className="d-sub">Every player of this team is already in the squad. Invite more players to the team, or find players nearby.</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2.5"><Link to={`/match/${id}/players`} className="d-btn-2 px-5">Find players</Link><Link to={`/match/${id}?tab=squad`} className="d-btn-2 px-5">View squad</Link></div>
        </div>
      )}

      {players.length && can ? (
        <div className="sticky bottom-[calc(84px+env(safe-area-inset-bottom))] z-20 -mx-4 bg-gradient-to-t from-bg via-bg/95 to-bg/0 px-4 pb-2 pt-5">
          <button type="button" className="d-btn d-press" disabled={!picked.size || add.isPending} onClick={() => add.mutate([...picked])}>
            {add.isPending ? "Adding…" : picked.size ? `Add ${picked.size} ${picked.size === 1 ? "player" : "players"} to the squad` : "Tick players to add"}
          </button>
          {full && picked.size ? <p className="d-sub mt-1.5 text-center">That fills the squad.</p> : null}
        </div>
      ) : null}
    </>,
  );
}
