/** Player home, under "Games near you": add a profile photo (straight from the card), then how complete the player
 * profile is, with what is still missing. Each card disappears once its job is done. */
import type { S } from "@cm/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useRef, useState } from "react";
import { useNavigate } from "react-router";

import { uploadImage } from "@/components/account-bits";
import { Button, Card, Icon, Muted } from "@/components/ui";
import { api, errorCode, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type Self = S<"PlayerSelfOut">;

export function PhotoPrompt() {
  const { user, reload } = useAuth();
  const file = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const up = useMutation({
    mutationFn: async (f: File) => api("/users/me", { method: "PUT", body: { profile_image: await uploadImage(f) } }),
    onSuccess: () => void reload(),
    onError: (e) => setErr(errorText(e)),
  });
  if (!user || user.profile_image) return null;
  const initials = user.full_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <Card aria-label="Add a profile photo" className="flex items-center gap-4 p-4">
      <span className="relative grid size-14 shrink-0 place-items-center rounded-full bg-accent-soft text-lead font-semibold text-accent-deep">
        {initials}
        <span className="absolute -bottom-0.5 -right-0.5 grid size-6 place-items-center rounded-full bg-accent text-white"><Icon name="photo_camera" size={14} /></span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lead font-semibold">Add a profile photo</span>
        <span className="block text-small text-ink-2">Captains pick faces they recognise.</span>
        {err ? <span role="alert" className="block text-micro text-bad">{err}</span> : null}
      </span>
      <Button size="sm" icon="add_a_photo" loading={up.isPending} onClick={() => { setErr(null); file.current?.click(); }}>Add</Button>
      <input ref={file} type="file" accept="image/*" className="hidden" aria-label="Choose a profile photo"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) up.mutate(f); }} />
    </Card>
  );
}

/** What a captain looks at before picking someone. Photo and home area have their own cards, so they are left out. */
const checks = (p: Self, number?: boolean): Array<{ label: string; done: boolean }> => [
  ...(number === undefined ? [] : [{ label: "WhatsApp number", done: number }]),   // required; listed first
  { label: "playing role", done: !!p.primary_role },
  { label: "batting style", done: !!p.batting_style },
  { label: "bowling style", done: !!p.bowling_style },
  { label: "years playing", done: p.experience_years != null },
  { label: "short bio", done: !!p.bio?.trim() },
  { label: "days you play", done: (p.preferred_days ?? []).length > 0 },
  { label: "formats", done: (p.preferred_formats ?? []).length > 0 },
  { label: "previous teams", done: (p.previous_teams ?? []).length > 0 },
];

export function ProfilePrompt() {
  const nav = useNavigate();
  const user = useAuth((s) => s.user);
  const canAddNumber = !!useQuery({ queryKey: ["auth-options"], queryFn: () => api<S<"AuthOptionsOut">>("/auth/options"), staleTime: 300_000 }).data?.phone_confirm;
  const prof = useQuery({ queryKey: ["player", "me"], queryFn: () => api<Self>("/players/me"), retry: (n, e) => errorCode(e) !== "NOT_FOUND" && n < 2 });
  if (prof.isPending) return null;
  // the number counts wherever the site can confirm one (or it is already confirmed)
  const number = user?.phone_verified ? true : canAddNumber ? false : undefined;
  const list = checks(prof.data ?? ({} as Self), number);
  const done = list.filter((c) => c.done).length;
  if (done === list.length) return null;
  const pct = Math.round((done / list.length) * 100);
  const missing = list.filter((c) => !c.done).map((c) => c.label);
  const go = () => nav("/profile");
  return (
    <Card onClick={go} role="button" tabIndex={0} aria-label="Build your player card"
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }} className="p-4">
      <div className="flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="badge" size={26} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-lead font-semibold">Build your player card</span>
          <span className="block text-small text-ink-2">What captains see before they pick you.</span>
        </span>
        <Icon name="arrow_forward" size={20} className="text-accent-deep" />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Profile complete" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.6, ease: "easeOut" }} />
        </div>
        <span className="text-small font-semibold tabular text-accent-deep">{pct}%</span>
      </div>
      <Muted className="mt-2 text-micro">Still to add: {missing.slice(0, 3).join(", ")}{missing.length > 3 ? ` and ${missing.length - 3} more` : ""}.</Muted>
    </Card>
  );
}
