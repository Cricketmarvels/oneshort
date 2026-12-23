/**
 * Add my WhatsApp number. Two ways, chosen by the site (GET /auth/options → phone_confirm):
 *  - a 6-digit code is sent to the number I type, and I enter it;
 *  - "message": I get a short code here and send it to OneShort on WhatsApp. The number is the phone the
 *    message came from, so nothing is typed and no code is texted. The screen checks every few seconds.
 * Saved only once confirmed.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";

import { Notice } from "@/components/account-bits";
import { Reveal } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Card, Field, Icon, Muted } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { mobileError, normalizeMobile } from "@/lib/validation";

type Sent = S<"PhoneCodeOut">;
const WHERE: Record<Sent["channel"], string> = { whatsapp: "Check WhatsApp on that phone.", sms: "Check your text messages.", test: "" };
type Ask = S<"PhoneMessageOut">;
type AskState = S<"PhoneMessageStatusOut">;

export const usePhoneConfirm = () => useQuery({ queryKey: ["auth-options"], queryFn: () => api<S<"AuthOptionsOut">>("/auth/options"), staleTime: 300_000 }).data?.phone_confirm ?? null;

export default function AddPhone() {
  const nav = useNavigate();
  const { user, reload } = useAuth();
  const how = usePhoneConfirm();
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState<Sent | null>(null);
  const [changing, setChanging] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => {
      const bad = mobileError(mobile); if (bad) throw new Error(bad);
      return api<Sent>("/auth/phone/start", { method: "POST", body: { mobile_number: normalizeMobile(mobile) } });
    },
    onSuccess: (r) => { setSent(r); setErr(null); setCode(""); },
    onError: (e) => setErr(errorText(e)),
  });
  const confirm = useMutation({
    mutationFn: () => api("/auth/phone/confirm", { method: "POST", body: { code } }),
    onSuccess: async () => { await reload(); setSent(null); setChanging(false); setMobile(""); setErr(null); },
    onError: (e) => setErr(errorText(e)),
  });
  // "message" way: get a code, send it to OneShort on WhatsApp, wait for it to arrive
  const [ask, setAsk] = useState<Ask | null>(null);
  const begin = useMutation({
    mutationFn: () => api<Ask>("/auth/phone/message/start", { method: "POST" }),
    onSuccess: (r) => { setAsk(r); setErr(null); },
    onError: (e) => setErr(errorText(e)),
  });
  const arrived = useQuery({
    queryKey: ["phone-message-status", ask?.code], enabled: !!ask, refetchInterval: 3000, refetchIntervalInBackground: false,
    queryFn: () => api<AskState>("/auth/phone/message/status"),
  }).data?.state;
  useEffect(() => {
    if (!ask || !arrived || arrived === "waiting") return;
    if (arrived === "confirmed") void reload().then(() => { setAsk(null); setChanging(false); setErr(null); });
    else {
      setAsk(null);
      setErr(arrived === "taken" ? "This number is already on another OneShort account. Sign in to that account instead." : "That code ran out of time. Tap Confirm on WhatsApp to get a new one.");
    }
  }, [arrived]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!user) return null;
  const done = user.phone_verified && !!user.mobile_number && !changing;

  return (
    <div>
      <Header back kicker="Account" title={done ? "Number confirmed" : "Add your WhatsApp number"} sub={done ? user.mobile_number ?? "" : "Get match reminders and squad updates on WhatsApp."} />
      <Reveal>
        <Card className="space-y-5">
          <span className="grid size-14 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name={done ? "verified" : "chat"} size={28} /></span>
          {done ? (
            <>
              <Notice tone="ok" role="status">Your number is confirmed. Reminders and squad updates will come to it on WhatsApp.</Notice>
              <Button size="lg" full onClick={() => nav("/")}>Done</Button>
              <Button variant="ghost" size="sm" full onClick={() => setChanging(true)}>Use a different number</Button>
            </>
          ) : how === null ? (
            <Notice tone="warn">Confirming a number by text isn&apos;t switched on yet. Please check back soon.</Notice>
          ) : how === "message" ? (
            ask ? (
              <div className="space-y-4">
                <Muted>WhatsApp will open with a short message to OneShort. Just press send, then come back here.</Muted>
                <p className="rounded-2xl bg-surface py-4 text-center text-[26px] tracking-[0.2em] tabular hairline" aria-label={`Your code is ${ask.code}`}>{ask.code}</p>
                <a href={ask.link} target="_blank" rel="noopener" className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-accent px-5 text-body font-semibold text-white">
                  <Icon name="chat" size={22} />Open WhatsApp and send
                </a>
                <p role="status" className="flex items-center justify-center gap-2 text-small text-muted"><Icon name="progress_activity" size={18} className="animate-spin" />Waiting for your message. This page updates by itself.</p>
                <Button type="button" variant="ghost" size="sm" full loading={begin.isPending} onClick={() => begin.mutate()}>Get a new code</Button>
              </div>
            ) : (
              <div className="space-y-4">
                <Muted>Send OneShort one WhatsApp message from your phone and your number is confirmed. Nothing to type.</Muted>
                <Button size="lg" full icon="chat" loading={begin.isPending} onClick={() => begin.mutate()}>Confirm on WhatsApp</Button>
              </div>
            )
          ) : !sent ? (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
              <Field label="WhatsApp number" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={mobile} onChange={(e) => { setMobile(e.target.value); setErr(null); }} leading="smartphone" autoFocus
                hint="We'll text a 6-digit code to check the number is yours." />
              <Button type="submit" size="lg" full icon="send" loading={send.isPending} disabled={!mobile.trim()}>Send code</Button>
            </form>
          ) : (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) confirm.mutate(); }}>
              <Muted>We sent a 6-digit code to the number ending {sent.number_last4}.</Muted>
              <label className="block">
                <span className="text-small font-semibold text-ink-2">6-digit code</span>
                <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" autoFocus
                  aria-describedby="phone-code-hint" className="mt-1.5 h-16 w-full rounded-2xl bg-surface text-center text-[28px] tracking-[0.5em] tabular hairline outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]" />
                <span id="phone-code-hint" className="mt-1 block text-micro text-muted">{sent.dev_otp ? `Test site: your code is ${sent.dev_otp}` : WHERE[sent.channel]}</span>
              </label>
              <Button type="submit" size="lg" full loading={confirm.isPending} disabled={code.length !== 6}>Confirm number</Button>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" full loading={send.isPending} onClick={() => send.mutate()}>Resend code</Button>
                <Button type="button" variant="ghost" size="sm" full onClick={() => { setSent(null); setErr(null); }}>Change number</Button>
              </div>
            </form>
          )}
          {err ? <Notice tone="bad" role="alert">{err}</Notice> : null}
        </Card>
      </Reveal>
    </div>
  );
}
