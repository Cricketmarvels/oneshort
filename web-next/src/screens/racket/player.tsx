/** One racket-sport player: level, times, availability, formats, distance, and the play request action. */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useParams, useSearchParams } from "react-router";

import { AVAIL, Badge, Failed, LEVELS, Loading, Notice, RFORMATS, TIMES, optLabel, optLabels, racketSport, useLocation, useToast } from "@/components/misc-bits";
import { Page, Reveal } from "@/components/motion";
import { Header } from "@/components/shell";
import { Avatar, Button, Card, Field, Kicker } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { SPORTS, useSport } from "@/lib/sports";

type Nearby = S<"NearbyRacketPlayerOut">;

export default function RacketPlayerScreen() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const current = useSport((s) => s.sport);
  const sport = racketSport(params.get("sport"), current);
  const { lat, lng } = useLocation();
  const qc = useQueryClient();
  const [msg, setMsg] = useState("");
  const { toast, node } = useToast();
  const q = useQuery({ queryKey: ["racket", sport, "player", id, lat, lng], queryFn: () => api<Nearby>(`/racket/${sport}/players/${id}`, { query: { lat, lng } }) });
  const send = useMutation({
    mutationFn: () => api(`/racket/${sport}/requests`, { method: "POST", body: { to_user_id: id, message: msg.trim() || null } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["racket"] }); toast("Play request sent. They'll be notified and can accept or decline."); },
    onError: (e) => toast(errorText(e), "bad"),
  });
  if (q.isPending) return <Page><Header back title="Player" /><Loading rows={3} /></Page>;
  if (q.isError) return <Page><Header back title="Player" /><Failed error={q.error} onRetry={() => void q.refetch()} /></Page>;
  const p = q.data;
  const facts: [string, string][] = [
    ["Preferred time", optLabels(TIMES, p.preferred_times)],
    ["Availability", optLabels(AVAIL, p.availability)],
    ["Formats", optLabels(RFORMATS, p.formats)],
    ["Area", p.locality ?? p.user.city ?? "Not set"],
  ];
  return (
    <Page>
      <Header back kicker={`${SPORTS[sport].name} player`} title={p.user.full_name} />
      <Reveal className="flex flex-col gap-5 pb-6">
        <Card className="flex flex-col items-center gap-2 py-7 text-center">
          <Avatar src={mediaUrl(p.user.profile_image)} name={p.user.full_name} size={104} />
          <h2 className="mt-2 text-display">{p.user.full_name}</h2>
          <p className="text-body text-ink-2">{optLabel(LEVELS, p.level)} · about {p.distance_km} km away</p>
          {p.available_today ? <Badge tone="ok">Available today</Badge> : null}
        </Card>
        <div className="grid grid-cols-2 gap-3">
          <Card className="p-4 text-center"><div className="text-display tabular">{p.rating != null ? p.rating.toFixed(1) : "New"}</div><Kicker className="mt-1">Player rating</Kicker></Card>
          <Card className="p-4 text-center"><div className="text-display tabular">{p.matches_played}</div><Kicker className="mt-1">Matches played</Kicker></Card>
        </div>
        <Card className="flex flex-col divide-y divide-line p-0">
          {facts.map(([k, v]) => (
            <div key={k} className="flex items-start justify-between gap-4 px-5 py-3.5">
              <span className="text-small text-muted">{k}</span><span className="text-small font-semibold text-right">{v}</span>
            </div>
          ))}
        </Card>
        {p.request_status === "pending" ? <Notice tone="warn">Play request sent. Waiting for a reply.</Notice>
          : p.request_status === "accepted" ? <Notice tone="ok">Connected. Agree the time and court together.</Notice>
          : (
            <div className="flex flex-col gap-3">
              <Field label="Message (optional)" value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={200} placeholder="e.g. Doubles on Saturday evening?" />
              <Button size="lg" full icon="send" loading={send.isPending} onClick={() => send.mutate()}>Send play request</Button>
            </div>
          )}
        <p className="text-micro text-muted">Ratings for {SPORTS[sport].name.toLowerCase()} start once verified matches are recorded. OneShort never shares exact locations or phone numbers.</p>
      </Reveal>
      {node}
    </Page>
  );
}
