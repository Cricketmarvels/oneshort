/** Shared pieces for the account, privacy, availability and rating screens. */
import type { S } from "@cm/shared";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { api } from "@/lib/api";

import { Sheet } from "./player-bits";
import { Button, Icon, Kicker, cx } from "./ui";

/** A titled block of a page: small-caps kicker over a serif title, optional action on the right. */
export function Section({ kicker, title, action, children, className }: { kicker?: string; title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("space-y-3", className)}>
      {kicker || title || action ? (
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            {kicker ? <Kicker>{kicker}</Kicker> : null}
            {title ? <h2 className="text-title mt-0.5">{title}</h2> : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** One tappable row inside a card list (≥56px tall). Pass `to` for navigation or `onClick` for an action. */
export function LinkRow({ icon, label, sub, to, onClick, tone = "ink", trailing, disabled }: {
  icon?: string; label: string; sub?: string; to?: string; onClick?: () => void; tone?: "ink" | "bad"; trailing?: ReactNode; disabled?: boolean;
}) {
  const inner = (
    <>
      {icon ? <span className={cx("grid size-10 shrink-0 place-items-center rounded-full", tone === "bad" ? "bg-bad-soft text-bad" : "bg-surface-2 text-ink")}><Icon name={icon} size={20} /></span> : null}
      <span className="min-w-0 flex-1">
        <span className={cx("block text-body font-semibold", tone === "bad" ? "text-bad" : "text-ink")}>{label}</span>
        {sub ? <span className="block text-small text-ink-2">{sub}</span> : null}
      </span>
      {trailing ?? <Icon name="chevron_right" size={22} className="text-muted" />}
    </>
  );
  const cls = "flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-2 active:bg-surface-2 disabled:opacity-50";
  return to ? <Link to={to} className={cls}>{inner}</Link> : <button type="button" onClick={onClick} disabled={disabled} className={cls}>{inner}</button>;
}

/** Paper card that holds LinkRows separated by hairlines. */
export function RowList({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("overflow-hidden rounded-card bg-surface hairline shadow-card divide-y divide-line", className)}>{children}</div>;
}

export function Notice({ tone = "accent", children, role }: { tone?: "accent" | "ok" | "warn" | "bad"; children: ReactNode; role?: "alert" | "status" }) {
  const T = { accent: "bg-accent-soft text-accent-deep", ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad" }[tone];
  return <div role={role} className={cx("rounded-2xl px-4 py-3 text-small", T)}>{children}</div>;
}

/** Bottom bar that keeps the main action in thumb reach above the tab bar. */
export function StickyAction({ children }: { children: ReactNode }) {
  return <div className="sticky bottom-[calc(88px+env(safe-area-inset-bottom))] z-10 -mx-4 mt-6 bg-bg/95 px-4 py-3 backdrop-blur">{children}</div>;
}

/** Confirmation sheet for destructive actions. */
export function ConfirmSheet({ open, title, body, confirm, onConfirm, onClose, busy }: {
  open: boolean; title: string; body: ReactNode; confirm: string; onConfirm: () => void; onClose: () => void; busy?: boolean;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="space-y-5">
        <div className="text-body text-ink-2">{body}</div>
        <div className="grid gap-2">
          <Button variant="danger" size="lg" full loading={busy} onClick={onConfirm}>{confirm}</Button>
          <Button variant="secondary" size="lg" full onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </Sheet>
  );
}

/** Upload one image; the server resizes it and strips metadata. */
export async function uploadImage(file: File, purpose: "profile" | "profile_cover" | "team_logo" | "team_cover" = "profile") {
  const form = new FormData();
  form.append("file", file);
  form.append("purpose", purpose);
  return (await api<S<"UploadOut">>("/uploads/images", { method: "POST", form })).url;
}

type Self = S<"PlayerSelfOut">;
type ProfileIn = S<"PlayerProfileIn">;

/**
 * PUT /players/me replaces every profile field it is sent, so always send the whole profile with the change applied.
 * The CricHeroes link is only touched when `patch` contains it.
 */
export function profileBody(p: Self | undefined, patch: Partial<ProfileIn> = {}): ProfileIn {
  const base: ProfileIn = {
    primary_role: p?.primary_role ?? "batsman",
    secondary_roles: p?.secondary_roles ?? [],
    batting_style: p?.batting_style ?? null,
    bowling_style: p?.bowling_style ?? null,
    experience_years: p?.experience_years ?? null,
    preferred_formats: p?.preferred_formats ?? [],
    preferred_days: p?.preferred_days ?? [],
    preferred_timing: p?.preferred_timing ?? [],
    previous_teams: p?.previous_teams ?? [],
    bio: p?.bio ?? null,
    locality: p?.locality ?? null,
    availability_visibility: p?.availability_visibility ?? "discoverable",
  };
  if (p?.home_location) base.home_location = { lat: p.home_location.lat, lng: p.home_location.lng } as ProfileIn["home_location"];
  return { ...base, ...patch };
}

/** One-shot browser location, rounded to ~1 m. */
export function readLocation(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("This browser can't share a location."));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? "Location is blocked. Allow it in your browser settings and try again." : "Couldn't read your location. Try again outdoors or with Wi-Fi on.")),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}
