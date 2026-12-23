/**
 * Matches. Upcoming or past; captains switch between the matches they run and the ones they play in.
 * Each card: date leaf, title, host team, venue, spots short, fee and status.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";

import { type Match, MatchRow } from "@/components/match-bits";
import { Item, Page, Reveal, Stagger } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Empty, Segmented, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";
import { useView } from "@/lib/view";

type When = "upcoming" | "past";
type Role = "captain" | "player";

export default function MatchesScreen() {
  const user = useAuth((s) => s.user)!;
  const captain = isCaptain(user);
  const nav = useNavigate();
  const [when, setWhen] = useState<When>("upcoming");
  const view = useView((s) => s.view);
  const [role, setRole] = useState<Role>(captain && view === "captain" ? "captain" : "player");
  const q = useQuery({
    queryKey: ["matches", role, when],
    queryFn: () => api<{ data: Match[] }>("/matches", { query: { role, when } }),
  });
  const items = q.data?.data ?? [];

  return (
    <Page>
      <Header title="Matches" kicker={when === "upcoming" ? "What's coming up" : "What you've played"}
        trailing={captain ? <Button size="sm" icon="add" onClick={() => nav("/match/new")}>New match</Button> : undefined} />
      <div className="flex flex-col gap-3">
        <Segmented label="when" value={when} onChange={setWhen} options={[{ value: "upcoming", label: "Upcoming", icon: "event_upcoming" }, { value: "past", label: "Past", icon: "history" }]} />
        {captain ? <Segmented label="role" value={role} onChange={setRole} options={[{ value: "captain", label: "I run" }, { value: "player", label: "I play" }]} /> : null}
      </div>

      <div className="mt-5">
        {q.isPending ? (
          <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-card" />)}</div>
        ) : q.isError ? (
          <Empty icon="cloud_off" title="Couldn't load matches" body="Check your connection and try again." action={<Button variant="secondary" onClick={() => q.refetch()}>Retry</Button>} />
        ) : items.length === 0 ? (
          <Reveal>
            {when === "past" ? <Empty icon="history" title="Nothing played yet" body="Matches you've played will show up here with results and fees." />
              : role === "captain" ? <Empty icon="sports_cricket" title="No match on the calendar" body="Set one up and share the link. Your squad gets the time, venue and fee in one place." action={<Button icon="add" onClick={() => nav("/match/new")}>Create a match</Button>} />
              : <Empty icon="person_search" title="You're not in a match yet" body="Find a team near you that needs players, or wait for a captain's invite." action={<Button variant="secondary" icon="search" onClick={() => nav("/quick-match")}>Find a game</Button>} />}
          </Reveal>
        ) : (
          <Stagger className="flex flex-col gap-3">
            {items.map((m) => <Item key={m.id}><MatchRow m={m} /></Item>)}
          </Stagger>
        )}
      </div>
    </Page>
  );
}
