/** A captain's invite link: see the match, pick a role, add yourself to the squad (sign up first if new). */
import type { S } from "@cm/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { Wordmark } from "@/components/brand";
import { Page } from "@/components/motion";
import { Button, Card, Chip, Icon, Kicker, Muted, Skeleton } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { plural, when } from "@/lib/format";
import { setReturnTo, takeReturnTo } from "@/lib/return-to";
import { PLAYING_ROLES, type PlayingRoleId } from "@/lib/validation";

export default function Join() {
  const { code = "" } = useParams();
  const nav = useNavigate();
  const { user, reload } = useAuth();
  const q = useQuery({ queryKey: ["join", code], queryFn: () => api<S<"JoinPreviewOut">>(`/join/${code}`) });
  // Start from the player's own main role, so most people only tap once.
  const [role, setRole] = useState<PlayingRoleId | null>(null);
  const mainRole = (user?.playing_roles?.[0] as PlayingRoleId | undefined) ?? null;
  useEffect(() => { if (mainRole) setRole((r) => r ?? mainRole); }, [mainRole]);
  const join = useMutation({
    mutationFn: () => api<S<"JoinResultOut">>(`/join/${code}`, { method: "POST", body: { proposed_role: role } }),
    onSuccess: async () => { await reload(); void q.refetch(); },
  });
  const m = q.data;
  // Signed out (or not finished signing up): come back to this link afterwards instead of landing on Home.
  const ready = !!user && user.agreement.satisfied && !!user.registration_completed_at;
  useEffect(() => { if (!ready) setReturnTo(`/join/${code}`); else takeReturnTo(); }, [ready, code]);
  const already = join.data?.status === "already_in" || (!join.isSuccess && m?.viewer === "in_squad");
  const mine = m?.viewer === "captain";
  return (
    <Page className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-5 safe-top pb-8 paper">
      <div className="pt-3"><Wordmark size={22} /></div>
      {q.isPending ? <Skeleton className="mt-8 h-64" /> : q.isError ? (
        <Card className="mt-8 text-center"><Icon name="link_off" size={32} className="text-muted" /><h1 className="text-title mt-2">This invite has expired</h1><Muted>Ask your captain for a new link.</Muted><Button className="mt-4" variant="secondary" onClick={() => nav("/")}>Open OneShort</Button></Card>
      ) : m ? (
        <>
          <div className="mt-8"><Kicker className="text-dot">You're invited</Kicker><h1 className="text-display mt-1">{m.team_name}</h1><p className="text-lead text-ink-2 mt-1">{m.match_title}</p></div>
          <Card className="mt-6 flex flex-col gap-3">
            <Row icon="event" text={when(m.start_at)} />
            <Row icon="place" text={[m.area, m.city].filter(Boolean).join(", ") || "Venue shared after you join"} />
            <Row icon="sports_cricket" text={`${m.format} · ${m.confirmed} of ${m.capacity} in the squad`} />
            <Row icon="person" text={`Captain ${m.captain_name}`} />
            {m.status === "open" && m.spots_left > 0 ? <span className="inline-flex w-fit rounded-full bg-dot-soft px-3 py-1 text-micro font-semibold text-dot">{plural(m.spots_left, "spot")} left</span> : <span className="inline-flex w-fit rounded-full bg-surface-2 px-3 py-1 text-micro font-semibold text-ink-2">Squad full</span>}
          </Card>
          {already || mine ? (
            <Card className="mt-5 text-center">
              <Icon name={mine ? "shield_person" : "how_to_reg"} size={36} className="text-accent" />
              <h2 className="text-title mt-2">{mine ? "This is your match" : "You've already joined"}</h2>
              <Muted>{mine ? "Share this link with your group so players can join." : `You're in the ${m.team_name} squad for this match.`}</Muted>
              <div className="mt-4 flex flex-col gap-2">
                <Button full onClick={() => nav("/", { replace: true })} icon="home">Go to home</Button>
                <Button full variant="secondary" onClick={() => nav(`/match/${m.match_id}`)}>Open the match</Button>
              </div>
            </Card>
          ) : join.isSuccess ? (
            <Card className="mt-5 bg-ok-soft text-center"><Icon name="check_circle" size={36} className="text-ok" /><h2 className="text-title mt-2">You're in the squad!</h2><Muted>The captain has been told. See the match for the venue and fee.</Muted><div className="mt-4 flex flex-col gap-2"><Button full onClick={() => nav(`/match/${m.match_id}`)}>Open the match</Button><Button full variant="secondary" icon="home" onClick={() => nav("/", { replace: true })}>Go to home</Button></div></Card>
          ) : user && !ready ? (
            <div className="mt-5 flex flex-col gap-3">
              <Muted>Finish setting up your account, then you'll come straight back here to join.</Muted>
              <Button size="lg" full onClick={() => nav(user.agreement.satisfied ? "/register" : "/agreement")} trailing="arrow_forward">Continue</Button>
            </div>
          ) : user ? (
            <div className="mt-5 flex flex-col gap-4">
              <div><span className="text-small font-semibold text-ink-2">I'll play as <span className="font-normal text-muted">(optional)</span></span><div className="mt-2 flex flex-wrap gap-2">{PLAYING_ROLES.map((r) => <Chip key={r.id} icon={r.icon} on={role === r.id} onClick={() => setRole(role === r.id ? null : r.id)}>{r.label}</Chip>)}</div></div>
              {join.isError ? <p className="text-small text-bad">{errorText(join.error)}</p> : null}
              <Button size="lg" full loading={join.isPending} disabled={m.spots_left <= 0 || m.status !== "open"} onClick={() => join.mutate()}>{m.status === "open" && m.spots_left > 0 ? "Add me to the squad" : "Squad is full"}</Button>
            </div>
          ) : (
            <div className="mt-5 flex flex-col gap-3">
              <Button size="lg" full onClick={() => nav("/signup", { state: { from: `/join/${code}` } })}>Create account & continue</Button>
              <Button size="lg" full variant="secondary" onClick={() => nav("/login", { state: { from: `/join/${code}` } })}>I have an account</Button>
            </div>
          )}
        </>
      ) : null}
    </Page>
  );
}

function Row({ icon, text }: { icon: string; text: string }) {
  return <div className="flex items-center gap-3 text-body"><Icon name={icon} size={22} className="text-accent-deep" />{text}</div>;
}
