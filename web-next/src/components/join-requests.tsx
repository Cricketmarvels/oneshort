/**
 * Home: players asking to join one of my matches or teams. One card per request with Approve and Reject; the
 * card leaves the list as soon as it is answered. Approving a match request also puts the player in the team.
 * Shown on both home sides, only to people who manage a match or team with an open request.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router";

import { Avatar, Button, Card, Icon, Kicker } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { roleLabel, when } from "@/lib/format";
import { useRealtime } from "@/lib/realtime";

type Req = S<"IncomingRequestOut">;
const KEY = ["requests", "incoming"];

export function JoinRequestCards() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: () => api<Req[]>("/requests/incoming"), refetchInterval: 60_000 });
  const refresh = useCallback(() => void qc.invalidateQueries({ queryKey: KEY }), [qc]);
  useRealtime("invitation.updated", refresh);
  useRealtime("notification.created", refresh);
  const items = q.data ?? [];
  if (!items.length) return null;
  return (
    <section className="mt-4" aria-label="Join requests">
      <div className="mb-2 flex items-baseline justify-between">
        <Kicker className="text-dot">Join requests</Kicker>
        <span className="text-micro text-ink-2">{items.length} waiting</span>
      </div>
      <div className="flex flex-col gap-3">
        <AnimatePresence initial={false}>
          {items.map((r) => <RequestCard key={`${r.kind}-${r.id}`} r={r} />)}
        </AnimatePresence>
      </div>
    </section>
  );
}

function RequestCard({ r }: { r: Req }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [done, setDone] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: (verb: "approve" | "reject") => api<S<"AnswerOut">>(`/requests/incoming/${r.kind}/${r.id}/${verb}`, { method: "POST" }),
    onSuccess: (a) => {
      setDone(a.status === "approved" ? (r.kind === "match" ? `${first(r.player_name)} is in the squad${a.added_to_team ? ` and in ${r.team_name}` : ""}.` : `${first(r.player_name)} is in ${r.team_name}.`) : `Request from ${first(r.player_name)} rejected.`);
      // the card shows its result for a moment, then the list drops it
      setTimeout(() => {
        qc.setQueryData<Req[]>(KEY, (old) => (old ?? []).filter((x) => !(x.kind === r.kind && x.id === r.id)));
        void qc.invalidateQueries({ queryKey: KEY });
        void qc.invalidateQueries({ queryKey: ["dashboard"] });
        if (r.match_id) void qc.invalidateQueries({ queryKey: ["match", r.match_id] });
        void qc.invalidateQueries({ queryKey: ["team", r.team_id] });
      }, 1400);
    },
    onError: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
  const where = r.kind === "match"
    ? [r.match_title, r.match_start_at ? when(r.match_start_at) : null].filter(Boolean).join(" · ")
    : r.team_name;
  const left = r.squad_capacity != null && r.squad_confirmed != null ? r.squad_capacity - r.squad_confirmed : null;
  return (
    <motion.div layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0, marginTop: 0 }} transition={{ duration: 0.25 }}>
      <Card className="p-4" role="group" aria-label={`Request from ${r.player_name}`}>
        <div className="flex items-start gap-3">
          <button type="button" onClick={() => nav(`/player/${r.player_id}`)} aria-label={`Open ${r.player_name}'s profile`} className="shrink-0"><Avatar src={mediaUrl(r.player_image)} name={r.player_name} size={48} /></button>
          <div className="min-w-0 flex-1">
            <div className="text-body"><b>{r.player_name}</b> wants to join {r.kind === "match" ? "your squad" : "your team"}</div>
            <div className="mt-0.5 flex items-center gap-1 text-small text-ink-2">
              <Icon name={r.kind === "match" ? "sports_cricket" : "groups"} size={16} className="shrink-0 text-muted" />
              <span className="truncate">{where}</span>
            </div>
            <div className="mt-0.5 text-micro text-muted">
              {[r.player_role ? roleLabel(r.player_role) : null, r.player_city, r.kind === "match" ? (r.in_team ? `in ${r.team_name}` : `new to ${r.team_name}`) : null, left != null ? (left > 0 ? `${left} place${left === 1 ? "" : "s"} left` : "squad full") : null].filter(Boolean).join(" · ")}
            </div>
            {r.tentative_note ? <div className="mt-1 text-micro text-warn">Not sure yet: {r.tentative_note}</div> : null}
            {r.message ? <div className="mt-1 text-small italic text-ink-2">“{r.message}”</div> : null}
          </div>
        </div>
        {done ? (
          <p role="status" className="mt-3 flex items-center gap-2 text-small font-semibold text-ok"><Icon name="check_circle" size={18} />{done}</p>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button variant="secondary" icon="close" disabled={act.isPending} loading={act.isPending && act.variables === "reject"} onClick={() => act.mutate("reject")}>Reject</Button>
              <Button icon="check" disabled={act.isPending || left === 0} loading={act.isPending && act.variables === "approve"} onClick={() => act.mutate("approve")}>Approve</Button>
            </div>
            {r.kind === "match" && !r.in_team ? <p className="mt-2 text-micro text-muted">Approve adds {first(r.player_name)} to this match and to {r.team_name}.</p> : null}
            {act.isError ? <p role="alert" className="mt-2 text-small text-bad">{errorText(act.error)}</p> : null}
          </>
        )}
      </Card>
    </motion.div>
  );
}

const first = (name: string) => name.split(" ")[0];
