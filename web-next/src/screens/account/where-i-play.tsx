/** Where I play: pick an area or city (Ola Maps search). Feeds nearby search and the leaderboard filters. */
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";

import { Notice } from "@/components/account-bits";
import { Reveal } from "@/components/motion";
import { type HomeArea, PlaceSearch } from "@/components/place-search";
import { Header } from "@/components/shell";
import { Button, Card, Icon } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function WhereIPlay() {
  const nav = useNavigate();
  const { user, reload } = useAuth();
  const [area, setArea] = useState<HomeArea | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api("/users/me/home-area", { method: "PUT", body: area }),
    onSuccess: async () => { await reload(); nav(-1); },
    onError: (e) => setErr(errorText(e)),
  });
  if (!user) return null;
  return (
    <div>
      <Header back kicker="Profile" title="Where you play" sub={user.city ? `Now: ${user.city}` : "So nearby captains and the leaderboard can find you."} />
      <Reveal>
        <Card className="space-y-5">
          <span className="grid size-14 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="location_on" size={28} /></span>
          <PlaceSearch label="Your area or city" value={area} onPick={(a) => { setArea(a); setErr(null); }} autoFocus
            hint="Only the area and city name are shown to others, never the exact point." />
          <Button size="lg" full loading={save.isPending} disabled={!area} onClick={() => save.mutate()}>Save</Button>
          {err ? <Notice tone="bad" role="alert">{err}</Notice> : null}
        </Card>
      </Reveal>
    </div>
  );
}
