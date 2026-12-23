/** Verify the email on my account: a 6-digit code is emailed; once proven, the address can recover the password. */
import type { S } from "@cm/shared";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";

import { Notice } from "@/components/account-bits";
import { Reveal } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Card, Icon, Muted } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function VerifyEmail() {
  const nav = useNavigate();
  const { user, reload } = useAuth();
  const [code, setCode] = useState("");
  const [sent, setSent] = useState<S<"OtpSentOut"> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => api<S<"OtpSentOut">>("/auth/email-verify/start", { method: "POST" }),
    onSuccess: (r) => { setSent(r); setErr(null); setCode(""); },
    onError: (e) => setErr(errorText(e)),
  });
  const verify = useMutation({
    mutationFn: () => api("/auth/email-verify", { method: "POST", body: { code } }),
    onSuccess: async () => { await reload(); nav(-1); },
    onError: (e) => setErr(errorText(e)),
  });
  if (!user) return null;
  const verified = user.email_verified;

  return (
    <div>
      <Header back kicker="Account" title={verified ? "Email verified" : "Verify your email"} sub={user.email ?? "No email on your account yet."} />
      <Reveal>
        <Card className="space-y-5">
          <span className="grid size-14 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name={verified ? "mark_email_read" : "mail"} size={28} /></span>
          {verified ? (
            <Notice tone="ok">This address is verified and can be used to reset your password.</Notice>
          ) : !sent ? (
            <>
              <Muted>We&apos;ll email a 6-digit code. Once verified, this address can be used to reset your password.</Muted>
              <Button size="lg" full icon="send" loading={send.isPending} disabled={!user.email} onClick={() => send.mutate()}>Send code</Button>
            </>
          ) : (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) verify.mutate(); }}>
              <label className="block">
                <span className="text-small font-semibold text-ink-2">6-digit code</span>
                <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" autoFocus
                  aria-describedby="code-hint" className="mt-1.5 h-16 w-full rounded-2xl bg-surface text-center text-[28px] tracking-[0.5em] tabular hairline outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]" />
                <span id="code-hint" className="mt-1 block text-micro text-muted">{sent.dev_otp ? `Test mode: your code is ${sent.dev_otp}` : "Check your inbox and spam folder."}</span>
              </label>
              <Button type="submit" size="lg" full loading={verify.isPending} disabled={code.length !== 6}>Verify</Button>
              <Button type="button" variant="ghost" size="sm" full loading={send.isPending} onClick={() => send.mutate()}>Resend code</Button>
            </form>
          )}
          {err ? <Notice tone="bad" role="alert">{err}</Notice> : null}
        </Card>
      </Reveal>
    </div>
  );
}
