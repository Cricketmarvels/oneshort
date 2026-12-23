/**
 * Progressive onboarding, shown once after sign-up:
 *   1 · How will you play? Player / Captain / Both (a preference; captain tools still need the captain role)
 *   2 · Name and area (manual area always available; no location permission needed)
 *   3 · Sport profile: main role, usual days and times, a short bio and an optional CricHeroes profile link
 */
import { useMutation } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { Notice, PLACES, Pill, cricHeroesError, useLocation } from "@/components/misc-bits";
import { Page } from "@/components/motion";
import { Button, Field, Icon, Kicker, TextArea, cx } from "@/components/ui";
import { api, errorCode, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type PlayAs = "player" | "captain" | "both";
const ROLES = [["batsman", "Batter"], ["bowler", "Bowler"], ["all_rounder", "All-rounder"], ["wicketkeeper", "Wicketkeeper"]] as const;
const DAYS = [["sat", "Sat"], ["sun", "Sun"], ["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"]] as const;
const TIMES = [["morning", "Morning"], ["afternoon", "Afternoon"], ["evening", "Evening"], ["night", "Night"]] as const;
const DONE_KEY = "oneshort.onboarded";

export default function OnboardingScreen() {
  const nav = useNavigate();
  const { user, reload } = useAuth();
  const loc = useLocation();
  const [step, setStep] = useState(1);
  const [playAs, setPlayAs] = useState<PlayAs>("player");
  const [name, setName] = useState(user?.full_name && user.full_name !== "OneShort player" ? user.full_name : "");
  const [area, setArea] = useState(PLACES.find((p) => p.label === loc.label) ?? null);
  const [role, setRole] = useState<string | null>(null);
  const [days, setDays] = useState<string[]>(["sat", "sun"]);
  const [times, setTimes] = useState<string[]>([]);
  const [chUrl, setChUrl] = useState("");
  const [bio, setBio] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const chErr = chUrl.trim() ? cricHeroesError(chUrl, "player") : null;

  const finish = () => {
    try { localStorage.setItem(DONE_KEY, user?.id ?? "1"); } catch { /* private mode */ }
    nav(playAs !== "player" ? "/teams" : "/", { replace: true });
  };
  const saveName = useMutation({
    mutationFn: async () => {
      if (name.trim().length < 2) throw new Error("Enter your name");
      await api("/users/me", { method: "PUT", body: { full_name: name.trim(), ...(area ? { city: area.city } : {}) } });
      if (area) loc.pick(area);
      await reload();
    },
    onSuccess: () => { setErr(null); setStep(3); },
    onError: (e) => setErr(errorText(e)),
  });
  const saveProfile = useMutation({
    mutationFn: async () => {
      await api("/players/me", { method: "PUT", body: {
        primary_role: role, preferred_days: days, preferred_timing: times,
        ...(bio.trim() ? { bio: bio.trim() } : {}),
        ...(area ? { locality: area.label.split(",")[0], home_location: { lat: area.lat, lng: area.lng } } : {}),
      } });
      if (chUrl.trim()) {
        try { await api("/players/me/cricheroes", { method: "PUT", body: { profile_url: chUrl.trim() } }); }
        catch (e) { throw new Error(errorCode(e) === "PLAYER_PROFILE_REQUIRED" ? "Finish your player profile first, then add your CricHeroes link." : errorText(e)); }
      }
      await reload();
    },
    onSuccess: finish,
    onError: (e) => setErr(errorText(e)),
  });
  const toggle = (list: string[], v: string, set: (x: string[]) => void) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const choice = (v: PlayAs, icon: string, title: string, body: string) => (
    <button key={v} type="button" role="radio" aria-checked={playAs === v} onClick={() => setPlayAs(v)}
      className={cx("flex w-full min-h-20 items-center gap-4 rounded-card bg-surface p-4 text-left transition-shadow", playAs === v ? "shadow-[inset_0_0_0_2px_var(--accent)]" : "hairline")}>
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name={icon} size={26} /></span>
      <span className="min-w-0 flex-1"><span className="block text-lead font-semibold">{title}</span><span className="block text-small text-ink-2">{body}</span></span>
      <Icon name={playAs === v ? "radio_button_checked" : "radio_button_unchecked"} size={24} className={playAs === v ? "text-accent-deep" : "text-muted"} />
    </button>
  );

  return (
    <Page className="flex min-h-dvh flex-col px-4 safe-top">
      <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col">
        <div className="flex items-center gap-3 pt-6">
          <Kicker>Step {step} of 3</Kicker>
          <div className="flex flex-1 gap-1.5">{[1, 2, 3].map((i) => <span key={i} className={cx("h-1 flex-1 rounded-full transition-colors", i <= step ? "bg-accent" : "bg-line")} />)}</div>
        </div>
        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.3 }} className="flex flex-col gap-6 pb-44 pt-6">
            {step === 1 ? (
              <>
                <div><h1 className="text-display">Your role</h1><p className="mt-1 text-body text-ink-2">How do you want to use OneShort?</p></div>
                <div role="radiogroup" aria-label="How will you play" className="flex flex-col gap-3">
                  {choice("player", "sports_cricket", "Player", "Find games, join teams and play regularly")}
                  {choice("captain", "shield", "Captain", "Create teams, manage squads and organise matches")}
                  {choice("both", "groups", "Both", "Play for others and run your own team")}
                </div>
                <p className="text-small text-muted">One account either way.</p>
              </>
            ) : step === 2 ? (
              <>
                <div><h1 className="text-display">About you</h1><p className="mt-1 text-body text-ink-2">A few details so nearby players and teams can find you.</p></div>
                <Field label="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
                <section className="flex flex-col gap-2.5">
                  <Kicker>Your area</Kicker>
                  <p className="text-small text-ink-2">Used to show players and games near you. Only the area name is public, never your exact location.</p>
                  <div className="flex flex-wrap gap-2">{PLACES.map((p) => <Pill key={p.label} on={area?.label === p.label} onClick={() => setArea(p)}>{p.label}</Pill>)}</div>
                </section>
              </>
            ) : (
              <>
                <div><h1 className="text-display">How you play</h1><p className="mt-1 text-body text-ink-2">Captains use this to find you for matches.</p></div>
                <section className="flex flex-col gap-2.5">
                  <Kicker>Your main role</Kicker>
                  <div className="flex flex-wrap gap-2">{ROLES.map(([v, l]) => <Pill key={v} on={role === v} onClick={() => setRole(v)}>{l}</Pill>)}</div>
                </section>
                <section className="flex flex-col gap-2.5">
                  <Kicker>When do you usually play?</Kicker>
                  <div className="flex flex-wrap gap-2">{DAYS.map(([v, l]) => <Pill key={v} on={days.includes(v)} onClick={() => toggle(days, v, setDays)}>{l}</Pill>)}</div>
                  <div className="flex flex-wrap gap-2">{TIMES.map(([v, l]) => <Pill key={v} on={times.includes(v)} onClick={() => toggle(times, v, setTimes)}>{l}</Pill>)}</div>
                  <p className="text-small text-muted">Captains only find you for matches when you add availability slots. You can do that next from your profile.</p>
                </section>
                <TextArea label="About you (optional)" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={280} placeholder="e.g. Opening bat, part-time off-spin. Weekend T20s for 6 years." hint={`${bio.length}/280 · shown on your profile`} />
                <div className="flex flex-col gap-3 rounded-card bg-surface p-4 hairline">
                  <div className="text-lead font-semibold">Your CricHeroes profile</div>
                  <p className="text-small text-ink-2">Captains and players can open it from your OneShort profile.</p>
                  <Field label="CricHeroes player profile (optional)" type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" value={chUrl} onChange={(e) => setChUrl(e.target.value)}
                    placeholder="Paste your CricHeroes profile link" error={chErr} hint="On CricHeroes open your profile, then Share, then copy link." />
                </div>
              </>
            )}
            {err ? <Notice tone="warn">{err}</Notice> : null}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),16px)] backdrop-blur">
        <div className="mx-auto flex max-w-[560px] flex-col gap-1">
          {step === 1 ? (
            <><Button size="lg" full onClick={() => setStep(2)}>Continue</Button><Button variant="ghost" full onClick={finish}>Skip for now</Button></>
          ) : step === 2 ? (
            <><Button size="lg" full loading={saveName.isPending} onClick={() => saveName.mutate()}>Continue</Button><Button variant="ghost" full onClick={() => setStep(1)}>Back</Button></>
          ) : (
            <><Button size="lg" full disabled={!role || !!chErr} loading={saveProfile.isPending} onClick={() => saveProfile.mutate()}>{playAs === "player" ? "Finish" : "Finish and create your team"}</Button><Button variant="ghost" full onClick={finish}>Skip for now</Button></>
          )}
        </div>
      </div>
    </Page>
  );
}
