import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { Item, Page, Stagger } from "@/components/motion";
import { InstallButton } from "@/components/install";
import { Header } from "@/components/shell";
import { Avatar, Button, Card, Icon, Kicker, Muted } from "@/components/ui";
import { api, mediaUrl } from "@/lib/api";
import { isAdmin, isCaptain, useAuth } from "@/lib/auth";
import { roleLabel } from "@/lib/format";
import { useView } from "@/lib/view";

type Link = { icon: string; title: string; sub?: string; to: string };

/** One printed card per group, rows divided by hairlines: compact on a phone, calm like the reference invitation. */
function Group({ title, links }: { title: string; links: Link[] }) {
  const nav = useNavigate();
  return (
    <Item>
      <Kicker className="mb-2 mt-6 px-1">{title}</Kicker>
      <Card className="p-0 overflow-hidden">
        {links.map((l, i) => (
          <button key={l.to} type="button" onClick={() => nav(l.to)}
            className={`flex min-h-14 w-full items-center gap-4 px-4 py-3 text-left active:bg-surface-2 ${i ? "border-t border-line" : ""}`}>
            <Icon name={l.icon} size={22} className="text-accent" />
            <span className="min-w-0 flex-1">
              <span className="block text-body">{l.title}</span>
              {l.sub ? <span className="block text-micro text-ink-2">{l.sub}</span> : null}
            </span>
            <Icon name="chevron_right" size={20} className="text-muted" />
          </button>
        ))}
      </Card>
    </Item>
  );
}

export default function Me() {
  const nav = useNavigate();
  const { user, signOut } = useAuth();
  const view = useView((x) => x.view);
  const rating = useQuery({ enabled: !!user, queryKey: ["rating", user?.id], queryFn: () => api<S<"PlayerRatingOut">>(`/ratings/players/${user!.id}`) });
  if (!user) return null;
  const captain = isCaptain(user);
  const overall = rating.data?.card.overall;
  return (
    <Page>
      <Header title="You" kicker="Profile" />
      <Card className="flex items-center gap-4" onClick={() => nav(`/${captain && view === "captain" ? "captain" : "player"}/${user.id}`)}>
        <Avatar src={mediaUrl(user.profile_image)} name={user.full_name} size={64} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-title">{user.full_name}</div>
          <Muted>{[captain ? "Captain" : "Player", ...(user.playing_roles ?? []).map(roleLabel)].join(" · ")}</Muted>
          {overall ? <Muted>Rated {overall.toFixed(1)} / 10{rating.data?.local_rank ? ` · #${rating.data.local_rank} ${rating.data.local_rank_city ?? "nearby"}` : ""}</Muted> : null}
        </div>
        <Icon name="chevron_right" className="text-muted" />
      </Card>
      <Stagger>
        <Group title="Your game" links={[
          { icon: "history", title: "Games & history", to: "/games" },
          { icon: "event_available", title: "Availability", sub: "When you can play, and whether you pay", to: "/availability" },
          { icon: "sports_cricket", title: "My career numbers", sub: "Play an over, get your starting rating", to: "/career" },
          { icon: "leaderboard", title: "Leaderboard", to: "/players" },
          { icon: "compare_arrows", title: "Compare players", to: "/compare" },
          { icon: "help", title: "How ratings work", to: "/about-ratings" },
        ]} />
        <Group title="Teams & money" links={[
          { icon: "shield", title: "My teams", to: "/teams" },
          ...(captain ? [{ icon: "swords", title: "Challenge a team", to: "/challenge/new" }] : []),
          { icon: "forum", title: "Communities", to: "/community" },
          { icon: "receipt_long", title: "Fees", sub: "What you owe, what you've spent", to: "/payments" },
        ]} />
        <Group title="Account" links={[
          { icon: "edit", title: "Edit profile", to: "/profile" },
          { icon: "notifications", title: "Notifications", to: "/notifications" },
          { icon: "password", title: "Change password", sub: "Needs your current password", to: "/change-password" },
          { icon: "lock", title: "Privacy & data", sub: "Consents, blocked people, export, delete", to: "/privacy" },
          { icon: "devices", title: "Signed-in devices", to: "/sessions" },
          ...(isAdmin(user) ? [{ icon: "admin_panel_settings", title: "Admin", sub: "Players, matches, fees and who's here", to: "/admin" }] : []),
        ]} />
      </Stagger>
      <InstallButton className="mt-6" label="Install the app on this phone" />
      <Button variant="ghost" className="mt-6 text-bad" full icon="logout" onClick={() => void signOut().then(() => nav("/welcome"))}>Log out</Button>
      <p className="mt-4 text-center text-micro text-muted">OneShort · <button type="button" className="underline" onClick={() => nav("/legal/terms")}>Terms</button> · <button type="button" className="underline" onClick={() => nav("/legal/privacy")}>Privacy</button></p>
    </Page>
  );
}
