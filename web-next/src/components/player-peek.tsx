import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { FormBars, Sheet, styleLabel } from "@/components/player-bits";
import { RatePlayer, RatingSummary } from "@/components/rating-card";
import { Avatar, Button, Card, Chip, Icon, Muted, Skeleton } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { plural, roleLabel } from "@/lib/format";

/** A squad member tapped in a list: who they are (GET /players/{id}) and how they rate (GET /ratings/players/{id}). */
export type PeekPlayer = { id: string; name: string; image?: string | null; role?: string | null };

export function PlayerPeekSheet({ player, onClose }: { player: PeekPlayer | null; onClose: () => void }) {
  const nav = useNavigate();
  const id = player?.id ?? "";
  const rating = useQuery({ queryKey: ["rating", id], queryFn: () => api<S<"PlayerRatingOut">>(`/ratings/players/${id}`), enabled: !!id });
  const pub = useQuery({ queryKey: ["player", id], queryFn: () => api<S<"PlayerPublicOut">>(`/players/${id}`), enabled: !!id });
  const r = rating.data;
  const p = pub.data;
  const place = r?.locality ?? p?.locality ?? r?.user.city ?? p?.city ?? null;
  const roleText = [r?.primary_role ? roleLabel(r.primary_role) : player?.role ? roleLabel(player.role) : null, styleLabel(r?.batting_style), styleLabel(r?.bowling_style)].filter(Boolean).join(" · ");
  return (
    <Sheet open={!!player} onClose={onClose} title="Player">
      {player ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <Avatar src={mediaUrl(r?.user.profile_image ?? player.image)} name={player.name} size={64} />
            <div className="min-w-0 flex-1">
              <div className="text-display leading-tight">{r?.user.full_name ?? player.name}</div>
              {roleText ? <p className="text-small text-ink-2">{roleText}</p> : null}
              {place ? <p className="mt-0.5 inline-flex items-center gap-1 text-small text-muted"><Icon name="pin_drop" size={16} />{place}</p> : null}
            </div>
          </div>

          {rating.isPending ? <Skeleton className="h-40 rounded-card" /> : rating.isError ? <Muted>Couldn't load ratings. {errorText(rating.error)}</Muted> : r ? (
            <>
              <Card className="bg-hero p-4"><RatingSummary card={r.card} rank={r.local_rank ? `#${r.local_rank} in ${r.local_rank_city ?? "the area"}` : null} /></Card>
              {r.can_rate ? <RatePlayer playerId={player.id} name={r.user.full_name} vote={r.my_vote} /> : null}
            </>
          ) : null}

          {p ? (
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-surface-2 p-3">
                <div className="text-micro text-ink-2">Reliability</div>
                <div className="mt-1 text-title tabular-nums">{Math.round(p.reliability_score)}<span className="text-small text-muted">/100</span></div>
                <Muted className="text-micro">{p.stats.attended}/{p.stats.matches_played} attended</Muted>
              </div>
              <div className="rounded-2xl bg-surface-2 p-3">
                <div className="text-micro text-ink-2">Recent form</div>
                {r?.recent_form.length ? <FormBars data={r.recent_form} height={36} className="mt-2" /> : <div className="mt-1 text-title text-muted">—</div>}
              </div>
            </div>
          ) : pub.isPending ? <Skeleton className="h-20 rounded-2xl" /> : null}

          {(r?.bio ?? p?.bio) || p?.experience_years != null || p?.secondary_roles.length || p?.preferred_formats.length ? (
            <div className="flex flex-col gap-2">
              {(r?.bio ?? p?.bio) ? <p className="text-body">{r?.bio ?? p?.bio}</p> : null}
              <div className="flex flex-wrap gap-1.5">
                {p?.experience_years != null ? <Chip icon="history">{plural(p.experience_years, "year")} playing</Chip> : null}
                {p?.secondary_roles.map((x) => <Chip key={x} icon="swap_horiz">{roleLabel(x)}</Chip>)}
                {p?.preferred_formats.map((f) => <Chip key={f} icon="sports_cricket">{f}</Chip>)}
              </div>
            </div>
          ) : null}

          <Button full variant="secondary" trailing="arrow_forward" onClick={() => { onClose(); nav(`/player/${player.id}`); }}>Full profile</Button>
        </div>
      ) : null}
    </Sheet>
  );
}
