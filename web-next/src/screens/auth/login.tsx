/**
 * Log in: email + password, or a code to the mobile number. Forgot password resets with a code to the phone
 * (or the email when email codes are enabled). Development builds show the code on screen.
 */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";

import { Wordmark } from "@/components/brand";
import { Page } from "@/components/motion";
import { BackButton } from "@/components/shell";
import { Button, Field, Segmented } from "@/components/ui";
import { api, errorCode, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { SINGLE_SPORT, SPORTS, useSport } from "@/lib/sports";
import { mobileError, normalizeMobile, passwordError } from "@/lib/validation";
import { peekReturnTo } from "@/lib/return-to";

type Mode = "email" | "phone";
type Step = "form" | "code" | "reset" | "reset-code";

export default function Login() {
  const nav = useNavigate();
  const loc = useLocation();
  const { user, signIn } = useAuth();
  const sport = useSport((s) => s.sport) ?? "cricket";
  const opts = useQuery({ queryKey: ["auth-options"], queryFn: () => api<S<"AuthOptionsOut">>("/auth/options"), staleTime: 60_000 });
  const [mode, setMode] = useState<Mode>("email");
  // the owner can hide mobile login for a while; until the answer arrives only email is shown, so it never flashes
  const mobileOff = opts.data?.mobile_login !== true;
  const [step, setStep] = useState<Step>("form");
  // A code picked in the test WhatsApp inbox (/whatsapp-sim, off in production) comes back through sessionStorage.
  const [f, setF] = useState(() => {
    let code = ""; try { code = sessionStorage.getItem("oneshort.simcode") ?? ""; sessionStorage.removeItem("oneshort.simcode"); } catch { /* ignore */ }
    return { email: "", password: "", mobile: "", code, newPassword: "", confirm: "" };
  });
  const [dev, setDev] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={(loc.state as { from?: string } | null)?.from ?? peekReturnTo() ?? "/"} replace />;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setF((p) => ({ ...p, [k]: e.target.value })); if (err) setErr(null); };
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(errorText(e)); } finally { setBusy(false); } };

  const emailLogin = () => run(async () => {
    const t = await api<S<"TokenOut">>("/auth/login", { method: "POST", body: { email: f.email.trim(), password: f.password } });
    await signIn(t);
  });
  const sendCode = (purpose: "login" | "reset_password") => run(async () => {
    const me = mobileError(f.mobile); if (me) throw new Error(me);
    const r = await api<S<"OtpSentOut">>("/auth/send-otp", { method: "POST", body: { mobile_number: normalizeMobile(f.mobile), purpose, channel: "sms" } });
    setDev((r as { dev_otp?: string | null }).dev_otp ?? null);
    setStep(purpose === "login" ? "code" : "reset-code");
  });
  const verify = () => run(async () => {
    const t = await api<S<"TokenOut">>("/auth/verify-otp", { method: "POST", body: { mobile_number: normalizeMobile(f.mobile), code: f.code, purpose: "login" } });
    await signIn(t);
  });
  const reset = () => run(async () => {
    { const pe = passwordError(f.newPassword); if (pe) throw new Error(pe); }
    if (f.newPassword !== f.confirm) throw new Error("Passwords don't match");
    await api("/auth/reset-password", { method: "POST", body: { mobile_number: normalizeMobile(f.mobile), code: f.code, new_password: f.newPassword } });
    setStep("form"); setMode("phone"); setErr(null);
  });

  return (
    <Page className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-5 safe-top pb-8 paper">
      <div className="flex h-12 items-center"><BackButton to={step === "form" ? "/welcome" : undefined} /></div>
      <div className="mt-4"><Wordmark size={22} /></div>
      <div className="mt-8">
        <h1 className="text-display">{step === "form" ? "Welcome back" : step === "code" ? "Check your messages" : step === "reset" ? "Reset your password" : "Set a new password"}</h1>
        {SINGLE_SPORT ? null : <p className="text-small text-ink-2 mt-2">Playing <b className="text-ink">{SPORTS[sport].name}</b> · <button type="button" className="text-accent-deep underline-offset-4 hover:underline" onClick={() => nav("/welcome")}>Change</button></p>}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={`${mode}-${step}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3 }} className="mt-7 flex flex-col gap-4">
          {step === "form" ? (
            <>
              {mobileOff ? null : <Segmented label="Log in with" value={mode} onChange={(m) => { setMode(m); setErr(null); }} options={[{ value: "email", label: "Email", icon: "mail" }, { value: "phone", label: "Mobile", icon: "smartphone" }]} />}
              {mode === "email" || mobileOff ? (
                <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void emailLogin(); }}>
                  <Field label="Email" type="email" autoComplete="username" inputMode="email" value={f.email} onChange={set("email")} leading="mail" />
                  <Field label="Password" type="password" autoComplete="current-password" value={f.password} onChange={set("password")} error={err} leading="lock" />
                  <Button type="submit" size="lg" full loading={busy}>Log in</Button>
                  <div className="flex justify-between">
                    <Button type="button" variant="ghost" size="sm" onClick={() => { setStep("reset"); setErr(null); }}>Forgot password?</Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => nav("/signup")}>New here? Create an account</Button>
                  </div>
                </form>
              ) : (
                <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void sendCode("login"); }}>
                  <Field label="Mobile number" type="tel" inputMode="tel" autoComplete="tel" placeholder="+91 98765 43210" value={f.mobile} onChange={set("mobile")} error={err} leading="smartphone" autoFocus />
                  <Button type="submit" size="lg" full loading={busy}>Send code</Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => nav("/signup")}>New here? Create an account</Button>
                </form>
              )}
            </>
          ) : step === "code" || step === "reset-code" ? (
            <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void (step === "code" ? verify() : reset()); }}>
              <p className="text-body text-ink-2">We sent a 6-digit code to <b className="text-ink">{normalizeMobile(f.mobile)}</b>.</p>
              <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={f.code} onChange={set("code")} error={step === "code" ? err : null} autoFocus />
              {dev ? <p className="text-small text-warn">Development mode: your code is <button type="button" className="font-bold underline" onClick={() => setF((p) => ({ ...p, code: dev }))}>{dev}</button></p> : null}
              {step === "reset-code" ? (
                <>
                  <Field label="New password" type="password" autoComplete="new-password" value={f.newPassword} onChange={set("newPassword")} hint="At least 8 characters, with an uppercase letter, a lowercase letter, a number and a special character." />
                  <Field label="Confirm new password" type="password" autoComplete="new-password" value={f.confirm} onChange={set("confirm")} error={err} />
                </>
              ) : null}
              <Button type="submit" size="lg" full loading={busy} disabled={f.code.length !== 6}>{step === "code" ? "Verify" : "Set new password"}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => void sendCode(step === "code" ? "login" : "reset_password")}>Resend code</Button>
            </form>
          ) : (
            <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void sendCode("reset_password"); }}>
              <p className="text-body text-ink-2">Enter the mobile number on your account. We'll send a code to set a new password.</p>
              <Field label="Mobile number" type="tel" inputMode="tel" autoComplete="tel" placeholder="+91 98765 43210" value={f.mobile} onChange={set("mobile")} error={err} leading="smartphone" autoFocus />
              <Button type="submit" size="lg" full loading={busy}>Send reset code</Button>
            </form>
          )}
        </motion.div>
      </AnimatePresence>
      <div className="flex-1" />
      <p className="mt-8 text-center text-micro text-muted">
        By continuing you agree to the OneShort <button type="button" className="underline" onClick={() => nav("/legal/terms")}>Terms of Use</button> and <button type="button" className="underline" onClick={() => nav("/legal/privacy")}>Privacy Notice</button>.
        {opts.data && errorCode(null) === null ? null : null}
      </p>
    </Page>
  );
}
