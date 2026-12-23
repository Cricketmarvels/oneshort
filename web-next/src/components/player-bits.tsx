/**
 * Shared pieces for the Players area: inline SVG sparkline and bars, rating pills, style labels, a tiny
 * geolocation hook, a bottom sheet, and the captain's "invite to match" picker (POST /matches/{id}/invitations).
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useEffect, useState } from "react";

import { Avatar, Button, Icon, Kicker, Muted, Skeleton, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { fmtRating, roleLabel, when } from "@/lib/format";

type MatchOut = S<"MatchOut">;

export const STYLE_LABEL: Record<string, string> = {
  right_hand: "Right-hand bat", left_hand: "Left-hand bat", right_arm_fast: "Right-arm fast", right_arm_medium: "Right-arm medium",
  left_arm_fast: "Left-arm fast", left_arm_medium: "Left-arm medium", off_spin: "Off spin", leg_spin: "Leg spin",
  left_arm_orthodox: "Left-arm orthodox", left_arm_wrist_spin: "Left-arm wrist spin",
};
export const styleLabel = (s: string | null | undefined) => (s ? (STYLE_LABEL[s] ?? s.replace(/_/g, " ")) : null);
export const ROLE_ICON: Record<string, string> = { batsman: "sports_cricket", bowler: "sports_baseball", wicketkeeper: "front_hand", all_rounder: "all_inclusive" };

/** Browser position, asked for once; null until granted. */
export function useGeo() {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [state, setState] = useState<"idle" | "asking" | "ok" | "denied">("idle");
  const ask = () => {
    if (!("geolocation" in navigator)) return setState("denied");
    setState("asking");
    navigator.geolocation.getCurrentPosition(
      (p) => { setPos({ lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }); setState("ok"); },
      () => setState("denied"),
      { maximumAge: 300_000, timeout: 8000 },
    );
  };
  useEffect(() => {
    if (!("permissions" in navigator)) return;
    navigator.permissions.query({ name: "geolocation" }).then((r) => { if (r.state === "granted") ask(); }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { pos, state, ask };
}

/** Plain inline SVG sparkline with a soft area fill; draws itself in. */
export function Sparkline({ data, width = 120, height = 36, stroke = "var(--accent)", className }: { data: number[]; width?: number; height?: number; stroke?: string; className?: string }) {
  const pts = data.filter((n) => Number.isFinite(n));
  if (pts.length < 2) return <span className={cx("inline-block", className)} style={{ width, height }} aria-hidden />;
  const min = Math.min(...pts), max = Math.max(...pts), span = max - min || 1;
  const pad = 3;
  const xy = pts.map((v, i) => [pad + (i / (pts.length - 1)) * (width - pad * 2), height - pad - ((v - min) / span) * (height - pad * 2)] as const);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${xy[xy.length - 1]![0].toFixed(1)},${height} L${xy[0]![0].toFixed(1)},${height} Z`;
  const up = pts[pts.length - 1]! >= pts[0]!;
  const last = xy[xy.length - 1]!;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cx("overflow-visible", className)} role="img" aria-label={`Rating ${fmtRating(pts[0])} to ${fmtRating(pts[pts.length - 1])}`}>
      <path d={area} fill={stroke} opacity={0.1} />
      <motion.path d={line} fill="none" stroke={up ? stroke : "var(--dot)"} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
      <circle cx={last[0]} cy={last[1]} r={2.6} fill={up ? stroke : "var(--dot)"} />
    </svg>
  );
}

/** Recent-form bars: one bar per match, scaled to the best. */
export function FormBars({ data, height = 44, className }: { data: number[]; height?: number; className?: string }) {
  const pts = data.filter((n) => Number.isFinite(n)).slice(-10);
  if (!pts.length) return <Muted className="text-small">No recent matches yet.</Muted>;
  const max = Math.max(...pts.map(Math.abs), 1);
  const w = 14, gap = 6, width = pts.length * (w + gap) - gap;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} role="img" aria-label="Recent form">
      {pts.map((v, i) => {
        const h = Math.max(3, (Math.abs(v) / max) * (height - 4));
        return <motion.rect key={i} x={i * (w + gap)} width={w} rx={4} fill={v >= 0 ? "var(--accent)" : "var(--dot)"} initial={{ y: height, height: 0 }} animate={{ y: height - h, height: h }} transition={{ delay: i * 0.04, duration: 0.5, ease: [0.22, 1, 0.36, 1] }} />;
      })}
    </svg>
  );
}

/** Horizontal meter: 0..1, with an animated fill. */
export function Meter({ value, tone = "accent", className }: { value: number; tone?: "accent" | "ink" | "dot"; className?: string }) {
  const pct = Math.min(100, Math.max(0, value * 100));
  const fill = { accent: "bg-accent", ink: "bg-ink", dot: "bg-dot" }[tone];
  return (
    <div className={cx("h-2 w-full overflow-hidden rounded-full bg-surface-2", className)} role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <motion.div className={cx("h-full rounded-full", fill)} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} />
    </div>
  );
}

export function RatingPill({ rating, provisional, label, className }: { rating: number | null | undefined; provisional?: boolean; label?: string; className?: string }) {
  if (rating == null) return <span className={cx("rounded-full bg-surface-2 px-2.5 py-0.5 text-micro text-ink-2", className)}>Unrated</span>;
  return (
    <span className={cx("inline-flex items-baseline gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-accent-deep", className)} title={provisional ? "Provisional: few verified matches" : undefined}>
      <span className="text-small font-semibold tabular-nums">{fmtRating(rating)}</span>
      {provisional ? <span className="text-micro">±</span> : null}
      {label ? <span className="text-micro">{label}</span> : null}
    </span>
  );
}

export function Movement({ n }: { n: number | null | undefined }) {
  if (!n) return <span className="text-micro text-ink-2">·</span>;
  return <span className={cx("inline-flex items-center text-micro font-semibold", n > 0 ? "text-ok" : "text-dot")}><Icon name={n > 0 ? "arrow_drop_up" : "arrow_drop_down"} size={18} />{Math.abs(n)}</span>;
}

/** Bottom sheet with a scrim; children scroll inside. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open ? (
        <motion.div key="scrim" className="fixed inset-0 z-40 flex items-end justify-center bg-hero/50 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-modal aria-label={title} onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[560px] max-h-[86dvh] overflow-y-auto rounded-t-[28px] bg-surface px-5 pb-[max(env(safe-area-inset-bottom),20px)] pt-3 shadow-card"
            initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", stiffness: 380, damping: 38 }}>
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line" />
            <div className="mb-4 flex items-center justify-between"><h2 className="text-title">{title}</h2><button type="button" aria-label="Close" onClick={onClose} className="grid size-9 place-items-center rounded-full bg-surface-2 text-ink-2"><Icon name="close" size={20} /></button></div>
            {children}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/** Captain picks one of their upcoming matches and invites the player (POST /matches/{id}/invitations). */
export function InviteSheet({ player, onClose }: { player: { id: string; name: string; image?: string | null; role?: string | null } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const matches = useQuery({
    queryKey: ["matches", "captain", "upcoming", "invite"],
    queryFn: () => api<{ data: MatchOut[] }>("/matches", { query: { role: "captain", when: "upcoming", page_size: 20 } }),
    enabled: !!player,
  });
  const send = useMutation({
    mutationFn: (matchId: string) => api<unknown>(`/matches/${matchId}/invitations`, { method: "POST", body: { invites: [{ player_id: player!.id, proposed_role: (player?.role as S<"PlayingRole"> | undefined) ?? null }] } }),
    onSuccess: (_d, matchId) => { setDone(matchId); void qc.invalidateQueries({ queryKey: ["match", matchId] }); },
  });
  useEffect(() => { if (!player) { setPicked(null); setDone(null); send.reset(); } // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);
  const list = (matches.data?.data ?? []).filter((m) => m.match_status !== "cancelled");
  return (
    <Sheet open={!!player} onClose={onClose} title={done ? "Invitation sent" : "Invite to a match"}>
      {player ? (
        <div className="mb-4 flex items-center gap-3"><Avatar src={mediaUrl(player.image)} name={player.name} size={40} /><div><div className="text-body font-semibold">{player.name}</div>{player.role ? <Muted className="text-small">{roleLabel(player.role)}</Muted> : null}</div></div>
      ) : null}
      {done ? (
        <div className="rise flex flex-col items-center gap-3 py-6 text-center">
          <span className="grid size-14 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="mark_email_read" size={30} /></span>
          <p className="text-body">{player?.name.split(" ")[0]} will see your invitation and can accept it in the app.</p>
          <Button variant="secondary" onClick={onClose}>Done</Button>
        </div>
      ) : matches.isPending ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-card" />)}</div>
      ) : list.length === 0 ? (
        <div className="py-6 text-center"><Kicker>No upcoming matches</Kicker><p className="text-body mt-2">Create a match first, then invite players to it.</p></div>
      ) : (
        <>
          <div className="space-y-2" role="radiogroup" aria-label="Match">
            {list.map((m) => {
              const on = picked === m.id;
              const short = Math.max(0, m.composition?.vacancies ?? 0);
              return (
                <button key={m.id} type="button" role="radio" aria-checked={on} onClick={() => setPicked(m.id)}
                  className={cx("flex w-full items-center gap-3 rounded-card px-4 py-3 text-left hairline transition-colors", on ? "bg-accent-soft" : "bg-surface")}>
                  <span className={cx("grid size-5 shrink-0 place-items-center rounded-full border-2", on ? "border-accent bg-accent text-on-accent" : "border-line")}>{on ? <Icon name="check" size={14} /> : null}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{m.title}</span><span className="block text-small text-ink-2">{when(m.start_at)} · {m.team_name}</span></span>
                  {short > 0 ? <span className="rounded-full bg-dot px-2.5 py-0.5 text-micro font-semibold text-on-accent">{short} short</span> : null}
                </button>
              );
            })}
          </div>
          {send.isError ? <p role="alert" className="mt-3 text-small text-bad">{errorText(send.error)}</p> : null}
          <Button full className="mt-4" icon="send" disabled={!picked} loading={send.isPending} onClick={() => picked && send.mutate(picked)}>Send invitation</Button>
        </>
      )}
    </Sheet>
  );
}
