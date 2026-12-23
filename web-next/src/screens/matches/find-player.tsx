/**
 * Find a player — for a player who is in a match's squad and wants to help fill it (less work for the captain).
 * Shows available players near the ground; "Ask to play" sends a request from you. The captain is told and still
 * confirms who plays. Limits (server): only while the squad is short, and no more waiting requests than open spots.
 * Captains and co-captains are sent to their full Find players screen instead.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";

import { Item, Page, Stagger } from "@/components/motion";
import { Header } from "@/components/shell";
import { Avatar, Button, Card, Empty, Icon, Muted, Segmented, Skeleton, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { roleLabel } from "@/lib/format";

type Match = S<"MatchOut">;
type Result = S<"PlayerResultOut">;
type SearchOut = { data: Result[]; meta: { total: number } };
const OPEN = ["published", "recruiting", "squad_confirmed"];
const RADII = ["5", "10", "15", "20"] as const;

export default function FindPlayerForMatch() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const m = useQuery({ queryKey: ["match", id], queryFn: () => api<Match>(`/matches/${id}`), enabled: !!id });
  const [radius, setRadius] = useState<(typeof RADII)[number]>("10");
  const match = m.data;
  const spots = match?.composition.vacancies ?? 0;
  const canLook = !!match && match.viewer_relation === "roster" && OPEN.includes(match.match_status) && spots > 0;
  const res = useQuery({
    queryKey: ["help-find", id, radius],
    enabled: canLook,
    queryFn: () => api<SearchOut>("/discovery/players", { method: "POST", body: { match_id: id, radius_km: Number(radius), include_tentative: true, page_size: 30 } }),
  });
  const [asked, setAsked] = useState<Record<string, true>>({});
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const ask = useMutation({
    mutationFn: (p: Result) => api<S<"InvitationResultItem">[]>(`/matches/${id}/invitations`, { method: "POST", body: { invites: [{ player_id: p.player.id }] } }),
    onSuccess: (r, p) => {
      const one = r[0];
      if (one?.ok) {
        setAsked((a) => ({ ...a, [p.player.id]: true }));
        setNote({ ok: true, text: `Request sent to ${p.player.full_name}. ${match?.captain.full_name ?? "The captain"} has been told and confirms who plays.` });
      } else setNote({ ok: false, text: one?.message ?? "Couldn't send that request." });
    },
    onError: (e) => setNote({ ok: false, text: errorText(e) }),
  });

  if (match && match.viewer_relation === "manager") return <Navigate to={`/match/${id}/players`} replace />;

  return (
    <Page>
      <Header back kicker={match?.title ?? "Your match"} title="Find a player" sub="Help fill your squad. The captain sees every request and confirms who plays." />
      {m.isPending ? <div className="mt-6 space-y-3"><Skeleton className="h-24" /><Skeleton className="h-20" /></div>
        : m.isError ? <Empty icon="error" title="Couldn't open this match" body={errorText(m.error)} />
        : !canLook ? (
          <Empty icon={spots > 0 ? "lock" : "task_alt"}
            title={match?.viewer_relation !== "roster" ? "Only players in this squad can do this" : spots > 0 ? "This match isn't taking players" : "The squad is full"}
            body={spots > 0 ? "Ask the captain if you know someone who wants to play." : "Nobody else is needed for this match."}
            action={<Button variant="secondary" onClick={() => nav(`/match/${id}`)}>Open match</Button>} />
        ) : (
          <div className="mt-2 flex flex-col gap-5">
            <Card className="flex items-center gap-3 p-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="group_add" size={22} /></span>
              <div className="min-w-0">
                <div className="text-body font-semibold">{spots} spot{spots === 1 ? "" : "s"} open</div>
                <Muted className="text-small">You can have up to {Math.min(spots, 5)} request{Math.min(spots, 5) === 1 ? "" : "s"} waiting. {match!.captain.full_name} gets told about each one.</Muted>
              </div>
            </Card>
            <Segmented label="Distance" value={radius} onChange={setRadius} options={RADII.map((r) => ({ value: r, label: `${r} km` }))} />
            {note ? <p role={note.ok ? "status" : "alert"} className={cx("rounded-2xl px-4 py-3 text-small", note.ok ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad")}>{note.text}</p> : null}
            {res.isPending ? <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
              : res.isError ? <Empty icon="search_off" title="Search didn't go through" body={errorText(res.error)} action={<Button variant="secondary" onClick={() => void res.refetch()}>Try again</Button>} />
              : !res.data.data.length ? <Empty icon="person_search" title="Nobody free nearby yet" body={`No one within ${radius} km has said they're free for this time. Try a wider distance, or share the match link in your group.`} />
              : (
                <Stagger className="flex flex-col gap-2">
                  {res.data.data.map((p) => {
                    const done = !!asked[p.player.id];
                    return (
                      <Item key={p.player.id}>
                        <Card className="flex items-center gap-3 p-4">
                          <Avatar src={mediaUrl(p.player.profile_image)} name={p.player.full_name} size={46} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-body font-semibold">{p.player.full_name}</div>
                            <div className="truncate text-micro text-ink-2">{roleLabel(p.primary_role)} · {p.availability_status === "available" ? "Available" : "Maybe"} · ~{p.approx_distance_km} km</div>
                            <div className="text-micro text-muted">{p.average_rating != null && p.rating_count >= 3 ? `Rated ${p.average_rating.toFixed(1)}` : "Not rated yet"}{p.matches_played ? ` · ${p.matches_played} matches` : ""}</div>
                          </div>
                          <Button size="sm" variant={done ? "ghost" : "secondary"} icon={done ? "check" : "send"} disabled={done}
                            loading={ask.isPending && ask.variables?.player.id === p.player.id} onClick={() => { setNote(null); ask.mutate(p); }}
                            aria-label={done ? `Asked ${p.player.full_name}` : `Ask ${p.player.full_name} to play`}>
                            {done ? "Asked" : "Ask"}
                          </Button>
                        </Card>
                      </Item>
                    );
                  })}
                </Stagger>
              )}
          </div>
        )}
    </Page>
  );
}
