import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { Item, Page, Stagger } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Card, Empty, Icon, Muted, Skeleton, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { ago } from "@/lib/format";
import { useAuth } from "@/lib/auth";

type N = S<"NotificationOut">;
/** Icon for each kind of notification. */
const iconFor = (t: string) =>
  t.startsWith("one_short") ? "bolt"
  : t === "squad_joined" ? "person_add"
  : t === "teammate_invited" ? "group_add"
  : t === "payment_claimed" ? "price_check"
  : t === "payment_marked_paid" ? "paid"
  : t === "payment_reminder" ? "notifications_active"
  : t === "payment_dispute" ? "report"
  : t.startsWith("payment") || t.startsWith("settlement") || t === "fee_discussion" ? "payments"
  : t === "join_request" ? "how_to_reg"
  : t.startsWith("invitation") || t === "player_invitation" ? "mail"
  : t === "match_reminder" ? "alarm"
  : t === "match_starting" ? "directions_run"
  : t === "match_cancelled" ? "event_busy"
  : t.startsWith("match") || t.startsWith("player_") ? "sports_cricket"
  : t === "team_poll" ? "ballot"
  : t === "team_role" ? "shield_person"
  : t.startsWith("team") ? "groups"
  : t.startsWith("rating") ? "star"
  : t.startsWith("challenge") || t.startsWith("result") ? "swords"
  : t === "chat_message" ? "chat"
  : t.startsWith("community") ? "forum"
  : "notifications";
const FEE = /^(payment_|settlement_|fee_)/;
/** Where tapping a notification goes: fee news opens that match's fee page, everything else its match, team or chat. */
const target = (n: N) => {
  const d = n.data as Record<string, string>;
  if (n.type === "chat_message" && d.invitation_id) return `/chat/${d.invitation_id}`;
  if (n.type === "team_poll" && d.poll_id) return `/poll/${d.poll_id}`;
  if (n.type === "one_short_invite" && d.invitation_id) return `/one-short/invite/${d.invitation_id}`;   // review screen; opening never accepts
  if (n.type === "player_available" && d.match_id) return `/match/${d.match_id}/players?way=browse`;   // the list of free players for that match
  if (n.type.startsWith("one_short") && d.match_id) return `/match/${d.match_id}/players?way=one-short`;
  if (FEE.test(n.type) && (d.ledger || d.match_id)) return `/fee?ledger=${d.ledger || d.match_id}`;
  if (d.match_id) return `/match/${d.match_id}`;
  if (d.fixture_id) return `/fixture/${d.fixture_id}`;
  if (d.player_id) return `/player/${d.player_id}`;
  if (d.team_id) return `/team/${d.team_id}`;
  if (d.settlement_id || d.ledger_id) return "/payments";
  return null;
};

export default function Notifications() {
  const reloadMe = useAuth((st) => st.reload); // a co-captain role switches captain tools on: refresh them
  const qc = useQueryClient();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["notifications"], queryFn: () => api<{ data: N[]; meta: { unread?: number } }>("/notifications", { query: { page_size: 50 } }) });
  const invalidate = () => void qc.invalidateQueries({ queryKey: ["notifications"] });
  const read = useMutation({ mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: "POST" }), onSuccess: invalidate });
  const readAll = useMutation({ mutationFn: () => api("/notifications/read-all", { method: "POST" }), onSuccess: invalidate });
  const items = q.data?.data ?? [];
  return (
    <Page>
      <Header title="Notifications" back trailing={items.some((n) => !n.read) ? <Button variant="ghost" size="sm" loading={readAll.isPending} onClick={() => readAll.mutate()}>Mark all read</Button> : undefined} />
      {q.isPending ? <div className="flex flex-col gap-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}</div>
        : items.length === 0 ? <Empty icon="notifications_off" title="All quiet" body="Invites, fee updates and match changes show up here." />
        : (
          <Stagger className="flex flex-col gap-2">
            {items.map((n) => (
              <Item key={n.id}>
                <Card onClick={() => { if (!n.read) read.mutate(n.id); if (n.type === "team_role") void reloadMe(); const t = target(n); if (t) nav(t); }} className={cx("flex items-start gap-3 p-4", !n.read && "bg-accent-soft/40")}>
                  <span className={cx("mt-0.5 grid size-10 shrink-0 place-items-center rounded-full", n.read ? "bg-surface-2 text-ink-2" : "bg-accent text-on-accent")}><Icon name={iconFor(n.type)} size={20} /></span>
                  <span className="min-w-0 flex-1"><span className="block text-body font-semibold">{n.title}</span><span className="block text-small text-ink-2">{n.body}</span><Muted className="mt-1 text-micro">{ago(n.created_at)}</Muted></span>
                  {!n.read ? <span className="mt-2 size-2.5 shrink-0 rounded-full bg-dot" /> : null}
                </Card>
              </Item>
            ))}
          </Stagger>
        )}
    </Page>
  );
}
