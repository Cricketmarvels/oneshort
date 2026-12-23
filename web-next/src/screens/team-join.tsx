/** A team's invite link (/t/<code>): see the team, then join it. New players sign up first and come back here. */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router";

import { Wordmark } from "@/components/brand";
import { Page } from "@/components/motion";
import { Avatar, Button, Card, Icon, Kicker, Muted, Skeleton } from "@/components/ui";
import { api, errorCode, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { plural } from "@/lib/format";
import { setReturnTo, takeReturnTo } from "@/lib/return-to";

export default function TeamJoin() {
  const { code = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const ready = !!user && user.agreement.satisfied && !!user.registration_completed_at;
  const q = useQuery({ queryKey: ["team-link", code], queryFn: () => api<S<"TeamLinkPreviewOut">>(`/team-links/${code}`), retry: (n, e) => errorCode(e) !== "TEAM_LINK_NOT_FOUND" && n < 2 });
  const join = useMutation({
    mutationFn: () => api<S<"TeamLinkJoinOut">>(`/team-links/${code}/join`, { method: "POST" }),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ["teams"] }); void qc.invalidateQueries({ queryKey: ["team", r.team_id] }); },
  });
  // signed out, or sign-up not finished: come back to this link afterwards instead of landing on Home
  useEffect(() => { if (!ready) setReturnTo(`/t/${code}`); else takeReturnTo(); }, [ready, code]);
  const t = q.data;
  const done = join.data;
  const place = t ? [t.area, t.city].filter(Boolean).join(", ") : "";

  return (
    <Page className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-5 safe-top pb-8 paper">
      <div className="pt-3"><Wordmark size={22} /></div>
      {q.isPending ? <Skeleton className="mt-8 h-64" /> : q.isError || !t ? (
        <Card className="mt-8 text-center">
          <Icon name="link_off" size={32} className="text-muted" />
          <h1 className="mt-2 text-title">This team link does not work</h1>
          <Muted>Ask the captain to send you a new one.</Muted>
          <Button className="mt-4" variant="secondary" onClick={() => nav("/")}>Open OneShort</Button>
        </Card>
      ) : (
        <>
          <div className="mt-8"><Kicker className="text-dot">{done ? "You're in" : "You're invited to join"}</Kicker><h1 className="mt-1 text-display">{t.team_name}</h1></div>
          <Card className="mt-6 flex items-center gap-4">
            <Avatar name={t.team_name} size={56} />
            <div className="min-w-0 flex-1">
              {place ? <div className="flex items-center gap-1.5 text-body"><Icon name="place" size={18} className="shrink-0 text-muted" /><span className="truncate">{place}</span></div> : null}
              {t.captain_name ? <div className="mt-1 flex items-center gap-1.5 text-body"><Icon name="shield_person" size={18} className="shrink-0 text-muted" /><span className="truncate">Captain {t.captain_name}</span></div> : null}
              <div className="mt-1 flex items-center gap-1.5 text-small text-ink-2"><Icon name="group" size={18} className="shrink-0 text-muted" />{plural(t.member_count, "player")} in the team</div>
            </div>
          </Card>

          <div className="mt-6 flex flex-col gap-3">
            {done ? (
              <>
                <p role="status" className="flex items-center gap-2 text-body"><Icon name="check_circle" size={22} className="text-ok" />{done.status === "joined" ? `You have joined ${done.team_name}. The captain has been told.` : `You are already in ${done.team_name}.`}</p>
                <Button size="lg" full icon="groups" onClick={() => nav(`/team/${done.team_id}`, { replace: true })}>Open the team</Button>
              </>
            ) : t.state === "closed" ? (
              <>
                <p role="alert" className="text-body text-ink-2">The captain has turned this link off. Ask for a new one.</p>
                <Button variant="secondary" full onClick={() => nav("/")}>Open OneShort</Button>
              </>
            ) : ready ? (
              <>
                <Button size="lg" full icon="group_add" loading={join.isPending} onClick={() => join.mutate()}>Join {t.team_name}</Button>
                {join.isError ? <p role="alert" className="text-small text-bad">{errorText(join.error)}</p> : null}
                <Muted className="text-center text-small">You will see the team's matches, polls and fees.</Muted>
              </>
            ) : user ? (
              <>
                <Button size="lg" full onClick={() => nav(user.agreement.satisfied ? "/register" : "/agreement")}>Finish setting up, then join</Button>
                <Muted className="text-center text-small">One more step, then you come straight back here.</Muted>
              </>
            ) : (
              <>
                <Button size="lg" full icon="person_add" onClick={() => nav("/signup")}>Create an account to join</Button>
                <Button size="lg" full variant="secondary" onClick={() => nav("/login")}>I already have an account</Button>
                <Muted className="text-center text-small">It takes a minute. You come straight back to this team.</Muted>
              </>
            )}
          </div>
        </>
      )}
    </Page>
  );
}
