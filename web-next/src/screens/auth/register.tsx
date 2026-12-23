/**
 * Complete profile for accounts whose sign-up isn't finished (phone or Google sign-ups): details → Player or
 * Captain → roles and photo → POST /users/me/registration.
 */
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { Page } from "@/components/motion";
import { type HomeArea, PlaceSearch } from "@/components/place-search";
import { Button, Chip, Field, Icon, Kicker, cx } from "@/components/ui";
import { api, errorCode, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useSport } from "@/lib/sports";
import { dobError, emailError, nameError, PLAYING_ROLES, type PlayingRoleId, rolesError } from "@/lib/validation";
import { takeReturnTo } from "@/lib/return-to";

type PlayAs = "player" | "captain";

export default function Register() {
  const nav = useNavigate();
  const { user, reload, signOut } = useAuth();
  const sport = useSport((s) => s.sport) ?? user?.preferred_sport ?? "cricket";
  const cricket = sport === "cricket";
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [f, setF] = useState({ name: user?.full_name === "OneShort player" ? "" : (user?.full_name ?? ""), dob: user?.date_of_birth ?? "", email: user?.email ?? "" });
  const [playAs, setPlayAs] = useState<PlayAs>("player");
  const [roles, setRoles] = useState<PlayingRoleId[]>((user?.playing_roles ?? []) as PlayingRoleId[]);
  const [area, setArea] = useState<HomeArea | null>(null);
  const [err, setErr] = useState<{ field: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const emailFixed = !!user?.email_verified && !!user.email;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setF((p) => ({ ...p, [k]: e.target.value })); setErr(null); };

  const next = () => {
    setErr(null);
    if (step === 1) {
      const n = nameError(f.name); if (n) return setErr({ field: "name", text: n });
      const d = dobError(f.dob || null); if (d) return setErr({ field: "dob", text: d });
      const e = emailError(f.email); if (e) return setErr({ field: "email", text: e });
      return setStep(2);
    }
    if (step === 2) return setStep(3);
    void submit();
  };
  const submit = async () => {
    if (cricket && playAs !== "captain") { const r = rolesError(roles); if (r) return setErr({ field: "roles", text: r }); }
    setBusy(true);
    try {
      await api("/users/me/registration", { method: "POST", body: { full_name: f.name.trim(), email: f.email.trim(), play_as: playAs, sport, date_of_birth: f.dob, ...(area ? { home_area: area } : {}), ...(cricket && roles.length && playAs !== "captain" ? { playing_roles: roles } : {}) } });
      await reload();
      nav(takeReturnTo(playAs === "captain" ? "/teams" : "/"), { replace: true });
    } catch (e) {
      const code = errorCode(e);
      if (code === "EMAIL_IN_USE") { setStep(1); setErr({ field: "email", text: "This email is already used by another account" }); }
      else if (code === "REGISTRATION_COMPLETE") { await reload(); nav(takeReturnTo(), { replace: true }); }
      else setErr({ field: "form", text: errorText(e) });
    } finally { setBusy(false); }
  };
  const e = (field: string) => (err?.field === field ? err.text : null);

  return (
    <Page className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-5 safe-top pb-8 paper">
      <div className="flex h-12 items-center justify-between">
        <Button variant="ghost" size="sm" icon="arrow_back" onClick={() => (step > 1 ? setStep((s) => (s - 1) as 1 | 2) : void signOut())}>{step > 1 ? "Back" : "Sign out"}</Button>
        <Kicker>Step {step} of 3</Kicker>
      </div>
      <div className="mt-2 flex gap-1.5">{[1, 2, 3].map((i) => <motion.span key={i} className="h-1 flex-1 rounded-full bg-line" animate={{ backgroundColor: i <= step ? "var(--accent)" : "var(--line)" }} />)}</div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.3 }} className="mt-8 flex flex-col gap-4">
          {step === 1 ? (
            <>
              <div><h1 className="text-display">Your details</h1><p className="text-small text-ink-2 mt-2">Captains and players see your name. Your date of birth stays private.</p></div>
              <Field label="Player name" autoComplete="name" autoCapitalize="words" value={f.name} onChange={set("name")} error={e("name")} autoFocus leading="person" />
              <Field label="Date of birth" type="date" value={f.dob} onChange={set("dob")} error={e("dob")} leading="cake" max={new Date().toISOString().slice(0, 10)} />
              <Field label="Email" type="email" inputMode="email" autoComplete="email" value={f.email} onChange={set("email")} error={e("email")} disabled={emailFixed} hint={emailFixed ? "Verified. Change it later in Settings." : "For match updates and receipts."} leading="mail" />
              <PlaceSearch label="Where do you play? (optional)" value={area} onPick={setArea} hint="Your area or city, so nearby captains and the leaderboard can find you." />
            </>
          ) : step === 2 ? (
            <div role="radiogroup" aria-label="How will you use OneShort?" className="flex flex-col gap-3">
              <div><h1 className="text-display">How will you use OneShort?</h1><p className="text-small text-ink-2 mt-2">You can do both later from Home.</p></div>
              {([
                { v: "player" as const, icon: "sports_cricket", t: "Player", b: "Find matches and teams near you" },
                { v: "captain" as const, icon: "shield", t: "Captain", b: "Run a team, find players and opponents" },
              ]).map((o) => {
                const on = playAs === o.v;
                return (
                  <button key={o.v} type="button" role="radio" aria-checked={on} onClick={() => setPlayAs(o.v)} className={cx("flex items-center gap-4 rounded-card p-4 text-left hairline transition-colors", on ? "bg-surface shadow-card" : "bg-surface/60")}>
                    <span className={cx("grid size-13 place-items-center rounded-full", on ? "bg-accent text-on-accent" : "bg-accent-soft text-accent-deep")}><Icon name={o.icon} size={26} /></span>
                    <span className="flex-1"><span className="block text-title">{o.t}</span><span className="block text-small text-ink-2">{o.b}</span></span>
                    <span className={cx("grid size-7 place-items-center rounded-full", on ? "bg-accent text-on-accent" : "hairline")}>{on ? <Icon name="check" size={18} /> : null}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              <div><h1 className="text-display">Your profile</h1><p className="text-small text-ink-2 mt-2">{playAs === "captain" ? "Next you'll create your team and invite players." : "This is what captains see when picking players."}</p></div>
              {cricket && playAs !== "captain" ? (
                <div>
                  <span className="text-small font-semibold text-ink-2">What you play</span>
                  <div className="mt-2 flex flex-wrap gap-2">{PLAYING_ROLES.map((r) => <Chip key={r.id} icon={r.icon} on={roles.includes(r.id)} onClick={() => { setRoles((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p, r.id])); setErr(null); }}>{r.label}</Chip>)}</div>
                  {e("roles") ? <p role="alert" className="mt-1 text-small text-bad">{e("roles")}</p> : null}
                </div>
              ) : <p className="text-body text-ink-2">A photo can be added later from your profile.</p>}
            </>
          )}
          {e("form") ? <p role="alert" className="text-small text-bad">{e("form")}</p> : null}
        </motion.div>
      </AnimatePresence>
      <div className="flex-1" />
      <Button size="lg" full loading={busy} onClick={next} trailing={step < 3 ? "arrow_forward" : undefined} className="mt-8">{step === 3 ? "Finish" : "Continue"}</Button>
    </Page>
  );
}
