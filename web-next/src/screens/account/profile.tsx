/** Profile: photo, the details captains see, home area, teams, notification choices, blocked people, account links. */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { ConfirmSheet, LinkRow, Notice, RowList, Section, StickyAction, profileBody, readLocation, uploadImage } from "@/components/account-bits";
import { Reveal } from "@/components/motion";
import { ProfileAvatar, ProfileCover } from "@/components/profile/cover";
import { CropSheet, type CropShape } from "@/components/profile/crop";
import { STYLE_LABEL } from "@/components/player-bits";
import { Header } from "@/components/shell";
import { Crest } from "@/components/team-bits";
import { Avatar, Button, Card, Chip, Divider, Field, Icon, Muted, Skeleton, Switch, TextArea } from "@/components/ui";
import { api, errorCode, errorText, mediaUrl } from "@/lib/api";
import { isCaptain, useAuth } from "@/lib/auth";
import { roleLabel } from "@/lib/format";
import { PLAYING_ROLES, nameError } from "@/lib/validation";

type Self = S<"PlayerSelfOut">;
type Role = S<"PlayingRole">;
type NType = S<"NotificationType">;

const PREF_GROUPS: { label: string; types: NType[] }[] = [
  { label: "Team challenges", types: ["team_challenge", "challenge_accepted", "challenge_counter", "challenge_confirmed", "challenge_rejected", "challenge_cancelled"] },
  { label: "Match results & disputes", types: ["result_submitted", "result_confirmed", "result_disputed"] },
  { label: "Rating & leaderboard changes", types: ["rating_updated"] },
  { label: "Community announcements", types: ["community_announcement", "community_join_request", "community_membership"] },
  { label: "Match reminders", types: ["match_reminder", "match_starting", "match_rescheduled", "match_update", "match_cancelled"] },
  { label: "Invitations & join requests", types: ["player_invitation", "team_invitation", "join_request"] },
];
const BOWLING: S<"BowlingStyle">[] = ["right_arm_fast", "right_arm_medium", "left_arm_fast", "left_arm_medium", "off_spin", "leg_spin", "left_arm_orthodox", "left_arm_wrist_spin", "none"];
const FORMATS: S<"MatchFormat">[] = ["T10", "T20", "ODI", "OTHER"];
const DAYS: { v: S<"Weekday">; l: string }[] = [{ v: "mon", l: "Mon" }, { v: "tue", l: "Tue" }, { v: "wed", l: "Wed" }, { v: "thu", l: "Thu" }, { v: "fri", l: "Fri" }, { v: "sat", l: "Sat" }, { v: "sun", l: "Sun" }];
const TIMES: { v: S<"TimeOfDay">; l: string }[] = [{ v: "morning", l: "Morning" }, { v: "afternoon", l: "Afternoon" }, { v: "evening", l: "Evening" }, { v: "night", l: "Night" }];
const WA_MSG: Record<string, string> = {
  failed: "WhatsApp rejected the message. If you're using the Twilio sandbox, send the join code from your phone first.",
  not_configured: "WhatsApp isn't connected to OneShort yet (no provider set up on the server).",
  opted_out: "Switch on WhatsApp updates first.",
  no_number: "Add a mobile number to your account first.",
};

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

type Draft = {
  name: string; city: string; locality: string; primary: Role; secondary: Role[]; batting: S<"BattingStyle"> | null; bowling: S<"BowlingStyle"> | null;
  years: string; bio: string; previous: string; formats: S<"MatchFormat">[]; days: S<"Weekday">[]; timing: S<"TimeOfDay">[]; discoverable: boolean; cricheroes: string;
};
const draftOf = (u: S<"UserOut"> | null, p: Self | undefined): Draft => ({
  name: u?.full_name ?? "", city: u?.city ?? "", locality: p?.locality ?? "", primary: p?.primary_role ?? "batsman", secondary: p?.secondary_roles ?? [],
  batting: p?.batting_style ?? null, bowling: p?.bowling_style ?? null, years: p?.experience_years != null ? String(p.experience_years) : "", bio: p?.bio ?? "",
  previous: (p?.previous_teams ?? []).join(", "), formats: p?.preferred_formats ?? [], days: p?.preferred_days ?? [], timing: p?.preferred_timing ?? [],
  discoverable: (p?.availability_visibility ?? "discoverable") === "discoverable", cricheroes: p?.cricheroes_profile_url ?? p?.cricheroes_url ?? "",
});

export default function Profile() {
  const nav = useNavigate();
  const { user, reload, signOut } = useAuth();
  const qc = useQueryClient();
  const prof = useQuery({ queryKey: ["player", "me"], queryFn: () => api<Self>("/players/me"), retry: (n, e) => errorCode(e) !== "NOT_FOUND" && n < 2 });
  const teams = useQuery({ queryKey: ["teams", "member"], queryFn: () => api<{ data: S<"TeamOut">[] }>("/teams", { query: { scope: "member" } }) });
  const blocks = useQuery({ queryKey: ["blocks"], queryFn: () => api<S<"BlockedUserOut">[]>("/users/me/blocks") });
  const opts = useQuery({ queryKey: ["auth-options"], queryFn: () => api<S<"AuthOptionsOut">>("/auth/options"), staleTime: 60_000 });
  // a confirmed WhatsApp number is part of a complete profile, wherever the site can confirm one
  const canAddNumber = !!opts.data?.phone_confirm;
  const needsNumber = canAddNumber && !user?.phone_verified;

  const [d, setD] = useState<Draft>(() => draftOf(user, prof.data));
  const loaded = useRef(false);
  const [ready, setReady] = useState(false);
  useEffect(() => { if (!loaded.current && (prof.data || prof.isError)) { loaded.current = true; setReady(true); setD(draftOf(user, prof.data)); } }, [prof.data, prof.isError, user]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const flash = (tone: "ok" | "bad", text: string) => { setMsg({ tone, text }); window.setTimeout(() => setMsg((m) => (m?.text === text ? null : m)), 5000); };

  const nameErr = nameError(d.name);
  const yearsErr = d.years && !/^\d{1,2}$/.test(d.years) ? "Enter whole years, 0–60" : null;
  const save = useMutation({
    mutationFn: async () => {
      const u: Record<string, unknown> = {};
      if (d.name.trim() !== user?.full_name) u.full_name = d.name.trim();
      if ((d.city.trim() || null) !== (user?.city ?? null)) u.city = d.city.trim() || null;
      if (Object.keys(u).length) await api("/users/me", { method: "PUT", body: u });
      const link = d.cricheroes.trim() || null;
      const oldLink = prof.data?.cricheroes_profile_url ?? prof.data?.cricheroes_url ?? null;
      await api("/players/me", {
        method: "PUT",
        body: profileBody(prof.data, {
          primary_role: d.primary, secondary_roles: d.secondary.filter((r) => r !== d.primary), batting_style: d.batting, bowling_style: d.bowling,
          experience_years: d.years ? Number(d.years) : null, bio: d.bio.trim() || null, locality: d.locality.trim() || null,
          previous_teams: d.previous.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20),
          preferred_formats: d.formats, preferred_days: d.days, preferred_timing: d.timing,
          availability_visibility: d.discoverable ? "discoverable" : "private",
          ...(link !== oldLink ? { cricheroes_profile_url: link } : {}),
        }),
      });
    },
    onSuccess: async () => {
      await Promise.all([prof.refetch(), reload()]); loaded.current = false; void qc.invalidateQueries({ queryKey: ["profile"] });
      flash("ok", needsNumber ? "Profile saved. One step left: add your WhatsApp number at the top of this page." : "Profile saved.");
    },
    onError: (e) => flash("bad", errorText(e)),
  });

  // Photographs: pick, frame on this device, then upload
  const fileRef = useRef<HTMLInputElement>(null);
  const picking = useRef<CropShape>("avatar");
  const [crop, setCrop] = useState<{ file: File; shape: CropShape } | null>(null);
  const [cropErr, setCropErr] = useState<string | null>(null);
  const pick = (shape: CropShape) => { picking.current = shape; setCropErr(null); fileRef.current?.click(); };
  const photo = useMutation({
    mutationFn: async (file: File | null) => { const url = file ? await uploadImage(file) : null; await api("/users/me", { method: "PUT", body: { profile_image: url } }); },
    onSuccess: () => { setCrop(null); void reload(); void qc.invalidateQueries({ queryKey: ["profile"] }); },
    onError: (e) => (crop ? setCropErr(errorText(e)) : flash("bad", `Photo: ${errorText(e)}`)),
  });
  const cover = useMutation({
    mutationFn: async (file: File | null) => { const url = file ? await uploadImage(file, "profile_cover") : null; await api("/users/me", { method: "PUT", body: { cover_image: url } }); },
    onSuccess: () => { setCrop(null); void reload(); void qc.invalidateQueries({ queryKey: ["profile"] }); },
    onError: (e) => (crop ? setCropErr(errorText(e)) : flash("bad", `Cover: ${errorText(e)}`)),
  });
  // Sections open one at a time; a completion hint opens the section that holds the missing detail
  const [open, setOpen] = useState<string | null>("personal");
  const openFor = (key: string) => { if (key === "photo") pick("avatar"); else if (key === "cover") pick("cover"); else { setOpen(key === "role" ? "cricket" : key === "cricheroes" ? "links" : "personal"); document.getElementById(`fold-${key === "role" ? "cricket" : key === "cricheroes" ? "links" : "personal"}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); } };
  const mine = useQuery({ enabled: !!user, queryKey: ["profile", user?.id], queryFn: () => api<S<"ProfileOut">>(`/profiles/${user!.id}`) });
  const todo = mine.data?.completion && mine.data.completion.percent < 100 ? mine.data.completion : null;
  // Unsaved changes: say so, and warn before the tab is closed
  const dirty = ready && JSON.stringify(d) !== JSON.stringify(draftOf(user, prof.data));
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  // Home area
  const area = useMutation({
    mutationFn: async () => { const loc = await readLocation(); await api("/players/me", { method: "PUT", body: profileBody(prof.data, { home_location: loc }) }); },
    onSuccess: () => { void prof.refetch(); flash("ok", "Home area updated. Others only ever see an approximate distance."); },
    onError: (e) => flash("bad", errorText(e)),
  });

  // Notifications
  const prefs = user?.notification_prefs;
  const muted = new Set(prefs?.muted_types ?? []);
  const savePrefs = useMutation({
    mutationFn: (next: S<"NotificationPrefs">) => api("/users/me", { method: "PUT", body: { notification_prefs: next } }),
    onSuccess: () => void reload(),
    onError: (e) => flash("bad", `Couldn't save: ${errorText(e)}`),
  });
  const togglePref = (types: NType[], on: boolean) => {
    if (!prefs) return;
    const cur = prefs.muted_types ?? [];
    savePrefs.mutate({ ...prefs, muted_types: on ? cur.filter((t) => !types.includes(t)) : [...new Set([...cur, ...types])] });
  };
  const waOn = prefs?.whatsapp !== false;
  const setWhatsApp = (on: boolean) => {
    if (!prefs) return;
    if (on && !user?.mobile_number) return flash("bad", "Add your mobile number first. WhatsApp messages go to your verified mobile number.");
    setWaTest(null);
    savePrefs.mutate({ ...prefs, whatsapp: on });
  };
  const [waTest, setWaTest] = useState<{ ok: boolean; text: string } | null>(null);
  const simulator = !!opts.data?.whatsapp_simulator;
  const test = useMutation({
    mutationFn: () => api<{ status: string }>("/users/me/whatsapp-test", { method: "POST" }),
    onSuccess: (r) => setWaTest({ ok: r.status === "sent", text: r.status === "sent" ? (simulator ? "Sent to the WhatsApp simulator (test mode). Open it below." : "Sent. Check WhatsApp on your phone.") : (WA_MSG[r.status] ?? r.status) }),
    onError: (e) => setWaTest({ ok: false, text: errorText(e) }),
  });

  const unblock = useMutation({ mutationFn: (id: string) => api(`/users/${id}/block`, { method: "DELETE" }), onSuccess: () => void blocks.refetch(), onError: (e) => flash("bad", errorText(e)) });
  const [confirmOut, setConfirmOut] = useState(false);

  if (!user) return null;
  const captain = isCaptain(user);
  const myTeams = teams.data?.data ?? [];
  const google = user.auth_providers?.includes("google");

  return (
    <div>
      <Header back title="Profile" kicker="You" />

      <Reveal>
        <section aria-label="Photographs" className="profile overflow-hidden rounded-card bg-surface hairline shadow-card">
          <div className="relative">
            <ProfileCover src={user.cover_image} seed={user.id} className="h-[168px]" />
            <div className="absolute right-3 top-3 flex gap-2">
              {user.cover_image ? <button type="button" onClick={() => cover.mutate(null)} disabled={cover.isPending} className="min-h-11 rounded-full bg-surface/90 px-3.5 text-small font-semibold text-ink shadow-card backdrop-blur">Remove</button> : null}
              <button type="button" onClick={() => pick("cover")} disabled={cover.isPending} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface/90 px-3.5 text-small font-semibold text-ink shadow-card backdrop-blur"><Icon name="image" size={18} />{user.cover_image ? "Change cover" : "Add cover"}</button>
            </div>
          </div>
          <div className="-mt-[52px] flex items-end gap-4 px-5">
            <span className="relative">
              <ProfileAvatar src={user.profile_image} name={user.full_name} size={104} />
              <button type="button" aria-label="Change profile photograph" onClick={() => pick("avatar")} disabled={photo.isPending}
                className="absolute -bottom-0.5 -right-0.5 grid size-11 place-items-center rounded-full bg-accent text-on-accent shadow-card ring-4 ring-surface">
                {photo.isPending ? <span className="size-4 rounded-full border-2 border-current border-r-transparent animate-spin" /> : <Icon name="photo_camera" size={20} />}
              </button>
            </span>
            {user.profile_image ? <button type="button" onClick={() => photo.mutate(null)} disabled={photo.isPending} className="mb-1 min-h-11 text-small font-semibold text-accent-deep underline underline-offset-4">Remove photo</button> : null}
          </div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setCrop({ file: f, shape: picking.current }); }} />
          <div className="px-5 pb-5 pt-3">
            <h1 className="text-display">{user.full_name}</h1>
            <Muted>{[prof.data?.locality, user.city].filter(Boolean).join(", ") || "Add your area below"}{prof.data ? ` · ${roleLabel(prof.data.primary_role)}` : ""}</Muted>
            <Button className="mt-3" size="sm" variant="secondary" icon="visibility" onClick={() => nav(`/player/${user.id}`)}>View my profile</Button>
          </div>
        </section>
      </Reveal>
      <CropSheet file={crop?.file ?? null} shape={crop?.shape ?? "avatar"} busy={photo.isPending || cover.isPending} error={cropErr}
        onClose={() => { setCrop(null); setCropErr(null); }} onDone={(f) => (crop?.shape === "cover" ? cover.mutate(f) : photo.mutate(f))} />
      {todo ? (
        <Reveal>
          <section aria-label="Profile completion" className="mt-4 rounded-card bg-accent-soft p-4">
            <div className="flex items-center justify-between gap-3"><span className="text-body font-semibold">Profile {todo.percent}% complete</span><span className="text-micro text-ink-2">{todo.missing.length} left</span></div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${todo.percent}%` }} /></div>
            <ul className="mt-2">
              {todo.missing.slice(0, 3).map((m) => (
                <li key={m.key}><button type="button" onClick={() => (m.to === "/profile" ? openFor(m.key) : nav(m.to))} className="flex min-h-11 w-full items-center gap-2 text-left text-small text-ink"><Icon name="add_circle" size={18} className="text-accent" />{m.label}</button></li>
              ))}
            </ul>
          </section>
        </Reveal>
      ) : null}

      {msg ? <div className="mt-4"><Notice tone={msg.tone} role={msg.tone === "bad" ? "alert" : "status"}>{msg.text}</Notice></div> : null}

      <div className="mt-8 space-y-9">
        <Section kicker="What captains see" title="About you">
          {prof.isPending ? <Skeleton className="h-64" /> : (
            <div className="space-y-3">
              <Fold id="personal" title="Personal details" sub="Name, area and WhatsApp number" open={open} onToggle={setOpen}>
              {user.phone_verified || canAddNumber ? (
                <div className="rounded-2xl bg-surface-2 p-4" role="group" aria-label="WhatsApp number">
                  <div className="flex items-start gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface text-accent-deep hairline"><Icon name={user.phone_verified ? "verified" : "chat"} size={22} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-small font-semibold text-ink-2">WhatsApp number
                      {user.phone_verified ? null : <span className="rounded-full bg-[#784519] px-2 py-0.5 text-micro font-semibold uppercase tracking-wider text-white">Required</span>}
                    </span>
                    <span className="block text-body font-semibold">{user.phone_verified ? user.mobile_number : "Not added yet"}</span>
                    <span className="block text-micro text-muted">{user.phone_verified ? "Confirmed. Reminders and squad updates come here. Captains never see it unless you allow it." : "Your profile is not complete without it. It takes one WhatsApp message."}</span>
                  </span>
                  </div>
                  <Button className="mt-3" full size="sm" variant={user.phone_verified ? "ghost" : "primary"} icon={user.phone_verified ? "edit" : "add"} onClick={() => nav("/add-phone")}>{user.phone_verified ? "Use a different number" : "Add number"}</Button>
                </div>
              ) : null}
              <Field label="Full name" value={d.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" maxLength={60} error={d.name ? nameErr : null} />
              <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
                <Field label="Neighbourhood" hint="Shown publicly, e.g. Sector 50" value={d.locality} onChange={(e) => set("locality", e.target.value)} autoComplete="address-level3" maxLength={80} />
                <Field label="City" value={d.city} onChange={(e) => set("city", e.target.value)} autoComplete="address-level2" maxLength={80} />
              </div>

              </Fold>
              <Fold id="cricket" title="Cricket identity" sub="Role, batting and bowling" open={open} onToggle={setOpen}>
              <fieldset>
                <legend className="text-small font-semibold text-ink-2">Main role</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {PLAYING_ROLES.map((r) => <Chip key={r.id} icon={r.icon} on={d.primary === r.id} onClick={() => setD((x) => ({ ...x, primary: r.id, secondary: x.secondary.filter((s) => s !== r.id) }))}>{r.label}</Chip>)}
                </div>
              </fieldset>
              <fieldset>
                <legend className="text-small font-semibold text-ink-2">Also plays as</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {PLAYING_ROLES.filter((r) => r.id !== d.primary).map((r) => <Chip key={r.id} on={d.secondary.includes(r.id)} onClick={() => set("secondary", toggle(d.secondary, r.id))}>{r.label}</Chip>)}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-small font-semibold text-ink-2">Batting</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(["right_hand", "left_hand"] as const).map((b) => <Chip key={b} on={d.batting === b} onClick={() => set("batting", d.batting === b ? null : b)}>{STYLE_LABEL[b]}</Chip>)}
                </div>
              </fieldset>
              <label className="block">
                <span className="text-small font-semibold text-ink-2">Bowling</span>
                <span className="mt-1.5 flex h-13 items-center rounded-2xl bg-surface px-4 hairline focus-within:shadow-[inset_0_0_0_2px_var(--accent)]">
                  <select value={d.bowling ?? ""} onChange={(e) => set("bowling", (e.target.value || null) as Draft["bowling"])} className="h-full w-full bg-transparent text-body outline-none">
                    <option value="">Not set</option>
                    {BOWLING.map((b) => <option key={b} value={b}>{b === "none" ? "Doesn't bowl" : STYLE_LABEL[b]}</option>)}
                  </select>
                </span>
              </label>
              <Field label="Years playing" type="text" inputMode="numeric" pattern="[0-9]*" value={d.years} onChange={(e) => set("years", e.target.value.replace(/\D/g, "").slice(0, 2))} error={yearsErr} />

              </Fold>
              <Fold id="prefs" title="Playing preferences" sub="Formats, days and time of day" open={open} onToggle={setOpen}>
                <LinkRowInline to="/availability" label="Set the days you can play" />
              <fieldset>
                <legend className="text-small font-semibold text-ink-2">Formats you like</legend>
                <div className="mt-2 flex flex-wrap gap-2">{FORMATS.map((f) => <Chip key={f} on={d.formats.includes(f)} onClick={() => set("formats", toggle(d.formats, f))}>{f === "OTHER" ? "Other" : f}</Chip>)}</div>
              </fieldset>
              <fieldset>
                <legend className="text-small font-semibold text-ink-2">Days you usually play</legend>
                <div className="mt-2 flex flex-wrap gap-2">{DAYS.map((x) => <Chip key={x.v} on={d.days.includes(x.v)} onClick={() => set("days", toggle(d.days, x.v))}>{x.l}</Chip>)}</div>
              </fieldset>
              <fieldset>
                <legend className="text-small font-semibold text-ink-2">Time of day</legend>
                <div className="mt-2 flex flex-wrap gap-2">{TIMES.map((x) => <Chip key={x.v} on={d.timing.includes(x.v)} onClick={() => set("timing", toggle(d.timing, x.v))}>{x.l}</Chip>)}</div>
              </fieldset>

              </Fold>
              <Fold id="links" title="About you and other profiles" sub="A line about you, past teams, CricHeroes" open={open} onToggle={setOpen}>
              <TextArea label="About me" hint="A line or two captains will read." value={d.bio} onChange={(e) => set("bio", e.target.value)} maxLength={500} rows={3} />
              <Field label="Previous teams" hint="Separate with commas" value={d.previous} onChange={(e) => set("previous", e.target.value)} maxLength={400} />
              <Field label="CricHeroes profile link" type="url" inputMode="url" autoComplete="url" placeholder="https://cricheroes.com/player-profile/…" value={d.cricheroes} onChange={(e) => set("cricheroes", e.target.value)} leading="link" />

              </Fold>
              <Fold id="privacy" title="Privacy and visibility" sub="Who can find you" open={open} onToggle={setOpen}>
              <div className="flex items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-body font-semibold">Captains can find me</div>
                  <div className="text-small text-ink-2">Off hides you from player search and your shared availability.</div>
                </div>
                <Switch label="Captains can find me" checked={d.discoverable} onChange={(v) => set("discoverable", v)} />
              </div>
                <p className="text-micro text-ink-2">Your number, email and exact location are never shown on your profile. <button type="button" className="underline" onClick={() => nav("/privacy")}>Privacy and data</button></p>
              </Fold>
            </div>
          )}
          <StickyAction>
            {dirty ? <p className="mb-2 text-center text-micro text-ink-2" role="status">You have changes that are not saved yet.</p> : null}
            <Button size="lg" full icon="check" loading={save.isPending} disabled={!dirty || !!nameErr || !!yearsErr || prof.isPending} onClick={() => save.mutate()}>{dirty ? "Save changes" : "Saved"}</Button>
          </StickyAction>
        </Section>

        <Section kicker="Location" title="Home area">
          <RowList>
            <LinkRow icon="my_location" label={area.isPending ? "Reading your location…" : prof.data?.home_location ? "Update home area from my location" : "Set home area from my location"}
              sub="Used for distances. Others only ever see roughly how far away you are." onClick={() => area.mutate()} disabled={area.isPending} />
          </RowList>
        </Section>

        <Section kicker="Squads" title="My teams" action={captain ? <Button size="sm" variant="ghost" icon="add" onClick={() => nav("/team/new")}>Create</Button> : undefined}>
          {teams.isPending ? <Skeleton className="h-20" /> : myTeams.length ? (
            <RowList>
              {myTeams.map((t) => (
                <button key={t.id} type="button" onClick={() => nav(`/team/${t.id}`)} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2">
                  <Crest team={t} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-semibold">{t.team_name}</span>
                    <span className="block text-small text-ink-2">{t.my_membership === "admin" ? "Co-captain" : t.my_membership === "captain" ? "Captain" : "Member"} · {t.member_count} players</span>
                  </span>
                  <Icon name="chevron_right" size={22} className="text-muted" />
                </button>
              ))}
            </RowList>
          ) : <Muted>{captain ? "You haven't created a team yet." : "You're not in a team yet. Captains can invite you, or ask to join one near you."}</Muted>}
        </Section>

        <Section kicker="Shortcuts">
          <RowList>
            <LinkRow icon="event_available" label="Availability" sub="When you can play" to="/availability" />
            <LinkRow icon="payments" label="My match fees" to="/payments" />
            <LinkRow icon="notifications" label="Notifications" to="/notifications" />
            <LinkRow icon="groups" label="Teams" to="/teams" />
          </RowList>
        </Section>

        <Section kicker="Sign-in" title="Account">
          <RowList>
            <LinkRow icon="location_on" label="Where I play" sub={user.city ?? "Not set"} to="/where-i-play" />
            <LinkRow icon={user.phone_verified ? "verified" : "chat"} label={user.phone_verified ? "WhatsApp number confirmed" : "Add my WhatsApp number"} sub={user.phone_verified ? user.mobile_number ?? "" : "For match reminders and squad updates"} to="/add-phone" />
            {user.email ? <LinkRow icon={user.email_verified ? "mark_email_read" : "mail"} label={user.email_verified ? "Email verified" : "Verify my email"} sub={user.email} to="/verify-email" /> : null}
            <LinkRow icon="devices" label="Signed-in devices" to="/sessions" />
            <LinkRow icon="shield_person" label="Privacy & data" sub="Download your data, make a request, delete your account" to="/privacy" />
          </RowList>
          {google ? <Muted>Signed in with Google{user.has_password ? " and password" : ""}.</Muted> : null}
        </Section>

        {prefs ? (
          <Section kicker="Alerts" title="Notify me about">
            <Card className="p-0">
              {PREF_GROUPS.map((g, i) => {
                const on = !g.types.every((t) => muted.has(t));
                return (
                  <div key={g.label}>
                    {i ? <Divider className="mx-4" /> : null}
                    <div className="flex min-h-14 items-center gap-3 px-4 py-2">
                      <span className="flex-1 text-body">{g.label}</span>
                      <Switch label={g.label} checked={on} onChange={(v) => togglePref(g.types, v)} />
                    </div>
                  </div>
                );
              })}
              <Divider className="mx-4" />
              <div className="space-y-3 px-4 py-4">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-body font-semibold">WhatsApp updates</div>
                    <p className="text-small text-ink-2">On by default: match invitations, time changes and fee reminders on WhatsApp. Players you&apos;ve agreed to play with can message you there once you switch this on yourself.</p>
                  </div>
                  <Switch label="WhatsApp updates" checked={waOn} onChange={setWhatsApp} />
                </div>
                {waOn ? (
                  <div className="space-y-2">
                    {user.mobile_number ? <Muted>Messages go to {user.mobile_number}.</Muted> : null}
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" icon="send" loading={test.isPending} onClick={() => test.mutate()}>Send a test message</Button>
                      {simulator ? <Button size="sm" variant="ghost" onClick={() => nav("/whatsapp-sim")}>Open WhatsApp simulator</Button> : null}
                    </div>
                    {waTest ? <Notice tone={waTest.ok ? "ok" : "warn"} role="status">{waTest.text}</Notice> : null}
                  </div>
                ) : null}
              </div>
            </Card>
          </Section>
        ) : null}

        {blocks.data?.length ? (
          <Section kicker="Safety" title={`Blocked people · ${blocks.data.length}`}>
            <RowList>
              {blocks.data.map((b) => (
                <div key={b.user.id} className="flex min-h-16 items-center gap-3 px-4 py-2.5">
                  <Avatar src={mediaUrl(b.user.profile_image)} name={b.user.full_name} size={40} />
                  <span className="min-w-0 flex-1 truncate text-body font-semibold">{b.user.full_name}</span>
                  <Button size="sm" variant="secondary" loading={unblock.isPending && unblock.variables === b.user.id} onClick={() => unblock.mutate(b.user.id)}>Unblock</Button>
                </div>
              ))}
            </RowList>
            <Muted>Blocked people&apos;s posts are hidden from you. They aren&apos;t notified.</Muted>
          </Section>
        ) : null}

        <Button variant="secondary" size="lg" full icon="logout" onClick={() => setConfirmOut(true)}>Log out</Button>
      </div>

      <ConfirmSheet open={confirmOut} onClose={() => setConfirmOut(false)} title="Log out?" body="You'll need to sign in again on this device." confirm="Log out" onConfirm={() => { setConfirmOut(false); void signOut(); }} />
    </div>
  );
}

/** One section of the profile form. Sections open one at a time so the page is never one long form. */
function Fold({ id, title, sub, open, onToggle, children }: { id: string; title: string; sub: string; open: string | null; onToggle: (id: string | null) => void; children: React.ReactNode }) {
  const on = open === id;
  return (
    <section id={`fold-${id}`} className="scroll-mt-4 overflow-hidden rounded-card bg-surface hairline shadow-card">
      <h3>
        <button type="button" aria-expanded={on} aria-controls={`fold-${id}-body`} onClick={() => onToggle(on ? null : id)} className="flex min-h-16 w-full items-center gap-3 px-5 py-3 text-left">
          <span className="min-w-0 flex-1"><span className="block text-title">{title}</span><span className="block text-small text-ink-2">{sub}</span></span>
          <Icon name="expand_more" size={24} className={`text-muted transition-transform duration-300 ${on ? "rotate-180" : ""}`} />
        </button>
      </h3>
      <div id={`fold-${id}-body`} hidden={!on} className="space-y-5 border-t border-line px-5 pb-5 pt-4">{children}</div>
    </section>
  );
}

function LinkRowInline({ to, label }: { to: string; label: string }) {
  const nav = useNavigate();
  return <button type="button" onClick={() => nav(to)} className="flex min-h-12 w-full items-center gap-3 rounded-2xl bg-surface-2 px-4 text-left text-body font-semibold"><Icon name="event_available" size={20} className="text-accent" /><span className="flex-1">{label}</span><Icon name="chevron_right" size={20} className="text-muted" /></button>;
}
