/** Create account with email: name, date of birth, email, password, playing roles → POST /auth/register/email. */
import type { S } from "@cm/shared";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { peekReturnTo } from "@/lib/return-to";


import { Wordmark } from "@/components/brand";
import { Page } from "@/components/motion";
import { BackButton } from "@/components/shell";
import { type HomeArea, PlaceSearch } from "@/components/place-search";
import { Button, Chip, Field, Icon } from "@/components/ui";
import { api, errorCode, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useSport } from "@/lib/sports";
import { confirmError, dobError, emailError, nameError, passwordError, PLAYING_ROLES, type PlayingRoleId, rolesError } from "@/lib/validation";

type Errs = Partial<Record<"name" | "dob" | "email" | "password" | "confirm" | "roles" | "area" | "form", string>>;

export default function Signup() {
  const nav = useNavigate();
  const { user, signIn } = useAuth();
  const sport = useSport((s) => s.sport) ?? "cricket";
  const cricket = sport === "cricket";
  const [f, setF] = useState({ name: "", dob: "", email: "", password: "", confirm: "" });
  const [roles, setRoles] = useState<PlayingRoleId[]>([]);
  const [area, setArea] = useState<HomeArea | null>(null);
  const [skipArea, setSkipArea] = useState(false);
  const [err, setErr] = useState<Errs>({});
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={peekReturnTo() ?? "/"} replace />;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setF((p) => ({ ...p, [k]: e.target.value })); if (err[k] || err.form) setErr((p) => ({ ...p, [k]: undefined, form: undefined })); };
  const check = () => {
    const e: Errs = { name: nameError(f.name) ?? undefined, dob: dobError(f.dob || null) ?? undefined, email: emailError(f.email) ?? undefined, password: passwordError(f.password) ?? undefined, confirm: confirmError(f.password, f.confirm) ?? undefined, roles: cricket ? rolesError(roles) ?? undefined : undefined, area: !area && !skipArea ? "Pick where you play, or skip for now" : undefined };
    setErr(e);
    return !Object.values(e).some(Boolean);
  };
  const submit = async () => {
    if (!check()) return;
    setBusy(true);
    try {
      const t = await api<S<"TokenOut">>("/auth/register/email", { method: "POST", body: { full_name: f.name.trim(), date_of_birth: f.dob, email: f.email.trim().toLowerCase(), password: f.password, confirm_password: f.confirm, playing_roles: cricket ? roles : ["batsman"], sport, ...(area ? { home_area: area } : {}) } });
      await signIn(t);
    } catch (e) {
      if (errorCode(e) === "ACCOUNT_EXISTS") setErr({ email: "This email already has an account. Log in instead." });
      else setErr({ form: errorText(e) });
    } finally { setBusy(false); }
  };
  return (
    <Page className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-5 safe-top pb-8 paper">
      <div className="flex h-12 items-center"><BackButton to="/welcome" /></div>
      <div className="mt-4"><Wordmark size={22} /></div>
      <div className="mt-8">
        <h1 className="text-display">Create your account</h1>
        <p className="text-small text-ink-2 mt-2">Takes a minute. Captains see your name and roles; your date of birth stays private.</p>
      </div>
      <form className="mt-7 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
        <Field label="Player name" autoComplete="name" autoCapitalize="words" value={f.name} onChange={set("name")} error={err.name} leading="person" />
        <Field label="Date of birth" type="date" autoComplete="bday" value={f.dob} onChange={set("dob")} error={err.dob} hint="Never shown to other players." leading="cake" max={new Date().toISOString().slice(0, 10)} />
        <Field label="Email" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" value={f.email} onChange={set("email")} error={err.email} leading="mail" />
        <Field label="Set password" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} error={err.password} hint="At least 8 characters, with an uppercase letter, a lowercase letter, a number and a special character." leading="lock" />
        <Field label="Confirm password" type="password" autoComplete="new-password" value={f.confirm} onChange={set("confirm")} error={err.confirm} leading="lock" />
        {cricket ? (
          <div>
            <span className="text-small font-semibold text-ink-2">What you play</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {PLAYING_ROLES.map((r) => <Chip key={r.id} icon={r.icon} on={roles.includes(r.id)} onClick={() => { setRoles((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p, r.id])); setErr((p) => ({ ...p, roles: undefined })); }}>{r.label}</Chip>)}
            </div>
            {err.roles ? <p role="alert" className="mt-1 text-small text-bad">{err.roles}</p> : <p className="mt-1 text-micro text-muted">Pick everything you can do; the first one is your main role.</p>}
          </div>
        ) : null}
        {skipArea && !area ? (
          <p className="text-small text-ink-2">Where you play: skipped. <button type="button" className="font-semibold text-accent-deep" onClick={() => setSkipArea(false)}>Add it</button></p>
        ) : (
          <div>
            <PlaceSearch label="Where do you play?" value={area} onPick={(a) => { setArea(a); setErr((p) => ({ ...p, area: undefined })); }} error={err.area}
              hint="Your area or city, so nearby captains and the leaderboard can find you. Only the area name is shown." />
            {!area ? <button type="button" className="mt-1 text-small text-ink-2 underline" onClick={() => { setSkipArea(true); setErr((p) => ({ ...p, area: undefined })); }}>Skip for now</button> : null}
          </div>
        )}
        {err.form ? <p role="alert" className="flex items-center gap-2 rounded-2xl bg-bad-soft px-4 py-3 text-small text-bad"><Icon name="error" size={20} />{err.form}</p> : null}
        <Button type="submit" size="lg" full loading={busy}>Create account</Button>
      </form>
      <p className="mt-6 text-center text-micro text-muted">
        By continuing you agree to the OneShort <button type="button" className="underline" onClick={() => nav("/legal/terms")}>Terms of Use</button> and <button type="button" className="underline" onClick={() => nav("/legal/privacy")}>Privacy Notice</button>.
      </p>
      <button type="button" className="mt-3 text-center text-small text-ink-2" onClick={() => nav("/login")}>Already have an account? <b className="text-accent-deep">Log in</b></button>
    </Page>
  );
}
