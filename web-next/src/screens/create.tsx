/** Create: one place to start a match, team, challenge, post or fee split. Captains see team tools; players see play tools. */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { LinkRow } from "@/components/misc-bits";
import { Item, Page, Stagger } from "@/components/motion";
import { Header } from "@/components/shell";
import { Kicker } from "@/components/ui";
import { api } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";

type Home = S<"HomeOut">;
type Entry = { icon: string; title: string; sub: string; to: string };

export default function CreateScreen() {
  const nav = useNavigate();
  const captain = isCaptain(useAuth((s) => s.user));
  const home = useQuery({ queryKey: ["home"], queryFn: () => api<Home>("/home") });
  const team = home.data?.managed_team_ids[0];
  const play: Entry[] = captain
    ? [
        { icon: "calendar_add_on", title: "Create a match", sub: "Date, venue, format, squad size and a fee estimate", to: team ? `/match/new?team=${team}` : "/match/new" },
        { icon: "person_search", title: "Find players for a match", sub: "Pick roles and a time; only available players show up", to: "/match/players" },
        ...(team ? [{ icon: "swords", title: "Challenge a team", sub: "Propose a date, venue and format", to: `/challenge/new?from=${team}` }] : []),
        { icon: "shield", title: team ? "Create another team" : "Create a team", sub: "You become the captain", to: "/team/new" },
      ]
    : [
        { icon: "event_available", title: "Share when you can play", sub: "Captains filling a squad near you see your slot", to: "/availability" },
        { icon: "travel_explore", title: "Find a game", sub: "Open games near you that still need players", to: "/quick-match" },
        { icon: "groups", title: "Find a team", sub: "Teams near you with open spots", to: "/teams" },
      ];
  const community: Entry[] = [
    { icon: "forum", title: "Post in your community", sub: "Match moments, player requests, announcements", to: "/community" },
    { icon: "diversity_3", title: "Start a community", sub: "For your sector, society or office", to: "/community/new" },
    { icon: "receipt_long", title: "Split a match fee", sub: "Track who has paid; payments happen outside OneShort", to: "/payments" },
  ];
  return (
    <Page>
      <Header title="Create" kicker="Start something" sub={captain ? "Organise your next game." : "Start something with your local players."} />
      <Stagger className="flex flex-col gap-3">
        <Item><Kicker>{captain ? "For your team" : "Play"}</Kicker></Item>
        {play.map((e) => <Item key={e.title}><LinkRow icon={e.icon} title={e.title} sub={e.sub} onClick={() => nav(e.to)} /></Item>)}
        <Item><Kicker className="mt-4">Community and fees</Kicker></Item>
        {community.map((e) => <Item key={e.title}><LinkRow icon={e.icon} title={e.title} sub={e.sub} onClick={() => nav(e.to)} /></Item>)}
      </Stagger>
      <p className="mt-6 pb-6 text-small text-muted">{captain ? "Matches and teams are saved to your account. " : ""}A join request isn't a confirmed spot until the captain accepts.</p>
    </Page>
  );
}
