/**
 * A player's "One Short?" invitation: who needs them, when, where, the fee, and Accept / Decline.
 * Route /one-short/invite/:id (linked from the notification; opens after login if signed out).
 * Opening the screen never accepts. Accepting takes the place at once, if it is still free.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router";

import { Page } from "@/components/motion";
import { Header } from "@/components/shell";
import { Notice } from "@/components/team-bits";
import { Button, Card, Empty, Icon, Kicker, Muted, Skeleton } from "@/components/ui";
import { ApiError, api, errorText } from "@/lib/api";
import { rupees } from "@/lib/format";

type Invite = S<"OneShortInviteOut">;

const fullWhen = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: tz }).format(new Date(iso));

export default function OneShortInvite() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const qk = ["one-short", "invite", id];
  const q = useQuery({
    queryKey: qk, queryFn: () => api<Invite>(`/one-short/invitations/${id}`), retry: false,
    refetchInterval: (query) => (query.state.data?.status === "pending" ? 10_000 : false), refetchIntervalInBackground: false,
  });
  const done = (inv: Invite) => {
    qc.setQueryData(qk, inv);
    for (const k of [["matches"], ["my-matches"], ["home"], ["notifications"], ["match", inv.match_id], ["roster", inv.match_id]]) void qc.invalidateQueries({ queryKey: k });
  };
  const accept = useMutation({ mutationFn: () => api<Invite>(`/one-short/invitations/${id}/accept`, { method: "POST" }), onSuccess: done, onError: () => void qc.invalidateQueries({ queryKey: qk }) });
  const decline = useMutation({ mutationFn: () => api<Invite>(`/one-short/invitations/${id}/decline`, { method: "POST" }), onSuccess: done });

  if (q.isPending) return <Page><Header title="Invitation" back /><Skeleton className="h-72 rounded-card" /></Page>;
  if (q.isError) {
    const gone = q.error instanceof ApiError && q.error.status === 404;
    return (
      <Page>
        <Header title="Invitation" back />
        <Empty icon={gone ? "link_off" : "wifi_off"} title={gone ? "This invitation isn't available" : "Couldn't open the invitation"}
          body={gone ? "It may have been sent to a different account, or the link is out of date." : errorText(q.error)}
          action={<Button onClick={() => (gone ? nav("/", { replace: true }) : void q.refetch())}>{gone ? "Go home" : "Try again"}</Button>} />
      </Page>
    );
  }
  const inv = q.data;
  const pending = inv.status === "pending";
  const lost = accept.error instanceof ApiError ? accept.error.message : null;
  return (
    <Page>
      <Header title={inv.team_name ? `${inv.team_name} needs you` : "A team needs you"} kicker="One Short?" back />
      <div className="flex flex-col gap-4">
        <Card className="flex flex-col gap-4 p-5">
          <div>
            <Kicker>{inv.role_label ?? "Player"} wanted</Kicker>
            <h2 className="text-lead font-semibold">{inv.match_title}</h2>
          </div>
          <dl className="flex flex-col gap-3">
            <Line icon="event" label="When" value={inv.start_at ? fullWhen(inv.start_at, inv.timezone) : "To be confirmed"} />
            <Line icon="location_on" label="Ground" value={[inv.ground, inv.area, inv.city].filter(Boolean).join(", ") || "To be confirmed"} sub={inv.approx_distance_km != null ? `About ${inv.approx_distance_km} km from you` : undefined} />
            <Line icon="payments" label="Fee" value={inv.fee_paise ? `${rupees(inv.fee_paise)} per player` : "No fee set"} sub="Paid to the captain. Nothing is charged here." />
            <Line icon="groups" label="Squad" value={`${inv.squad_confirmed} of ${inv.squad_capacity} confirmed`} sub={pending ? `${inv.positions_left} place${inv.positions_left === 1 ? "" : "s"} left · first to accept gets it` : undefined} />
          </dl>
        </Card>

        {pending && inv.time_to_confirm ? <Notice tone="warn">You said you're free that day. Accepting confirms you can make this exact time.</Notice> : null}
        {inv.status === "accepted" ? <Notice tone="ok">You're in the squad. See you at the ground.</Notice> : null}
        {!pending && inv.status !== "accepted" ? <div role="status"><Notice tone={inv.status === "declined" ? "warn" : "bad"}>{inv.message ?? "This invitation is closed."}</Notice></div> : null}
        {pending && lost ? <Notice tone="bad">{lost}</Notice> : null}
        {decline.isError ? <Notice tone="bad">{errorText(decline.error)}</Notice> : null}

        {pending ? (
          <div className="flex gap-2">
            <Button variant="ghost" full loading={decline.isPending} disabled={accept.isPending} onClick={() => decline.mutate()}>Decline</Button>
            <Button full icon="check" loading={accept.isPending} disabled={decline.isPending} onClick={() => accept.mutate()}>Accept</Button>
          </div>
        ) : inv.status === "accepted" ? (
          <Button full icon="sports_cricket" onClick={() => nav(`/match/${inv.match_id}`)}>View match</Button>
        ) : (
          <Button variant="ghost" full onClick={() => nav("/games")}>Find another game</Button>
        )}
      </div>
    </Page>
  );
}

function Line({ icon, label, value, sub }: { icon: string; label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-start gap-3">
      <Icon name={icon} size={20} className="mt-0.5 shrink-0 text-accent" />
      <div className="min-w-0"><dt className="text-micro text-muted">{label}</dt><dd className="text-body font-semibold">{value}</dd>{sub ? <Muted className="block text-micro">{sub}</Muted> : null}</div>
    </div>
  );
}
