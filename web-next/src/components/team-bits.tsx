/**
 * Small pieces shared by the teams screens: a team card, a crest, rating text, enum labels,
 * a geolocation hook and a lightweight bottom sheet. Nothing here talks to the API.
 */
import { fmtRating } from "@/lib/format";
import type { S } from "@cm/shared";
import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { Avatar, Chip, Icon, Kicker, Muted, cx } from "@/components/ui";
import { mediaUrl } from "@/lib/api";

type TeamCard = S<"TeamCard">;
type RatingBrief = S<"RatingBrief">;

export const CATEGORY_LABEL: Record<string, string> = { corporate: "Corporate", friendly: "Friendly", tournament: "Tournament", practice: "Practice" };
export const FORMAT_LABEL: Record<string, string> = { T10: "T10", T15: "T15", T20: "T20", "30_OVER": "30 overs", "40_OVER": "40 overs", CUSTOM: "Custom" };
export const CATEGORIES = ["friendly", "corporate", "tournament", "practice"] as const;
export const FORMATS = ["T10", "T15", "T20", "30_OVER", "40_OVER", "CUSTOM"] as const;

export const ratingText = (r: RatingBrief | null | undefined) => (r ? `${fmtRating(r.rating)}${r.provisional ? "?" : ""}` : "new");
export const place = (area: string | null | undefined, city: string | null | undefined) => [area, city].filter(Boolean).join(", ");
export const memberStatusLabel: Record<string, string> = { active: "Active", invited: "Invited", requested: "Requested", member: "Member" };
export const memberRoleLabel: Record<string, string> = { captain: "Captain", admin: "Co-captain", moderator: "Co-captain", member: "Member" };

/** Team logo with a lettered fallback on turf green. */
export function Crest({ team, size = 48, className }: { team: { team_name: string; logo?: string | null }; size?: number; className?: string }) {
  const src = mediaUrl(team.logo);
  const initials = team.team_name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
  return src ? (
    <img src={src} alt="" width={size} height={size} className={cx("shrink-0 rounded-2xl object-cover hairline bg-surface-2", className)} style={{ width: size, height: size }} />
  ) : (
    <div aria-hidden className={cx("grid shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-deep font-semibold", className)} style={{ width: size, height: size, fontSize: size * 0.4 }}>{initials}</div>
  );
}

/** One team in a list: crest, name, place, a right-hand slot for a badge. */
export function TeamRow({ team, sub, trailing, onClick, badge }: { team: TeamCard | { id: string; team_name: string; logo?: string | null; area?: string | null; city?: string | null }; sub?: ReactNode; trailing?: ReactNode; onClick?: () => void; badge?: ReactNode }) {
  return (
    <motion.div role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined} onClick={onClick}
      onKeyDown={(e) => { if (onClick && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(); } }}
      whileTap={onClick ? { scale: 0.985 } : undefined}
      className={cx("flex items-center gap-4 rounded-card bg-surface hairline shadow-card p-4", onClick && "cursor-pointer")}>
      <Crest team={team} size={52} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="truncate text-title">{team.team_name}</h3>
          {badge}
        </div>
        <Muted className="truncate">{sub ?? place(team.area, team.city)}</Muted>
      </div>
      {trailing ?? (onClick ? <Icon name="chevron_right" size={22} className="text-muted" /> : null)}
    </motion.div>
  );
}

/** A roster line: avatar, name, role, with optional trailing content. */
export function PersonRow({ user, sub, trailing, onClick, dim }: { user: S<"PublicUserOut">; sub?: ReactNode; trailing?: ReactNode; onClick?: () => void; dim?: boolean }) {
  return (
    <div role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined} onClick={onClick}
      onKeyDown={(e) => { if (onClick && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(); } }}
      className={cx("flex items-center gap-3 rounded-2xl p-3 hairline bg-surface", onClick && "cursor-pointer hover:bg-surface-2", dim && "opacity-70")}>
      <Avatar src={mediaUrl(user.profile_image)} name={user.full_name} size={44} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-body font-semibold">{user.full_name}</div>
        {sub ? <Muted className="truncate">{sub}</Muted> : null}
      </div>
      {trailing}
    </div>
  );
}

export function Stat({ value, label, accent }: { value: ReactNode; label: string; accent?: boolean }) {
  return (
    <div className="min-w-0 flex-1 rounded-2xl bg-surface hairline p-3 text-center">
      <div className={cx("text-display leading-none", accent ? "text-accent-deep" : "text-ink")}>{value}</div>
      <Kicker className="mt-1 truncate">{label}</Kicker>
    </div>
  );
}

export function SectionHead({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <h2 className="text-title">{title}</h2>
      {action && onAction ? <button type="button" onClick={onAction} className="text-small font-semibold text-accent-deep">{action}</button> : null}
    </div>
  );
}

export function FormatChips({ formats }: { formats: readonly string[] }) {
  if (!formats.length) return null;
  return <div className="flex flex-wrap gap-2">{formats.map((f) => <Chip key={f}>{FORMAT_LABEL[f] ?? f}</Chip>)}</div>;
}

export type Geo = { lat: number; lng: number } | null;

/** Browser location, resolved once; null while unknown or denied. */
export function useGeo(enabled = true): { geo: Geo; asked: boolean } {
  const [geo, setGeo] = useState<Geo>(null);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!enabled || !("geolocation" in navigator)) { setAsked(true); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { setGeo({ lat: p.coords.latitude, lng: p.coords.longitude }); setAsked(true); },
      () => setAsked(true),
      { timeout: 8000, maximumAge: 600_000 },
    );
  }, [enabled]);
  return { geo, asked };
}

/** A bottom sheet for one-off actions. Closes on backdrop tap or Escape. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open ? (
        <motion.div key="sheet" className="fixed inset-0 z-50 flex items-end justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-hero/50" onClick={onClose} aria-hidden />
          <motion.div role="dialog" aria-modal="true" aria-label={title}
            initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 34 }}
            className="relative w-full max-w-lg rounded-t-[28px] bg-surface p-5 pb-8 safe-bottom shadow-card">
            <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-line" />
            {title ? <h2 className="mb-4 text-title">{title}</h2> : null}
            <div className="flex flex-col gap-3">{children}</div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/** Inline notice for success and error messages. */
export function Notice({ tone, children }: { tone: "ok" | "bad" | "warn"; children: ReactNode }) {
  const cls = tone === "ok" ? "bg-ok-soft text-ok" : tone === "warn" ? "bg-warn-soft text-warn" : "bg-bad-soft text-bad";
  return <motion.div role="status" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={cx("rounded-2xl px-4 py-3 text-small", cls)}>{children}</motion.div>;
}
