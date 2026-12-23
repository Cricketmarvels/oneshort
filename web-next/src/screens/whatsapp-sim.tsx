/**
 * WhatsApp simulator (TEST MODE). Shows every WhatsApp message OneShort would have sent to a number, exactly as
 * worded, so flows can be tested without a provider. Signed in: your own number. Signed out: needs the simulator key.
 * Production safety lives on the server: the inbox endpoints 404 unless WHATSAPP_PROVIDER=simulator, which the backend
 * refuses to start with in production. This screen also checks /auth/options and stays closed when the simulator is off.
 */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { Failed, Loading, Notice } from "@/components/misc-bits";
import { Page } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Empty, Field, Icon, Kicker } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type Msg = { id: string; to_last4: string; kind: string; body: string; code: string | null; created_at: string };
const KIND: Record<string, string> = { otp: "Login code", notify: "Notification", invite: "Match invitation" };
const KEY = "oneshort.simkey";
/** Login screens can read this once to prefill a code picked here. */
export const SIM_CODE_KEY = "oneshort.simcode";
const readKey = () => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };

export default function WhatsAppSimScreen() {
  const nav = useNavigate();
  const user = useAuth((s) => s.user);
  const [params] = useSearchParams();
  const [phone, setPhone] = useState(params.get("phone") ?? "");
  const [key, setKey] = useState(readKey);
  const [copied, setCopied] = useState<string | null>(null);
  const mine = !!user && !params.get("phone");
  const opts = useQuery({ queryKey: ["auth-options"], queryFn: () => api<S<"AuthOptionsOut">>("/auth/options"), staleTime: 300_000 });
  const on = opts.data?.whatsapp_simulator === true;
  const q = useQuery({
    queryKey: ["wa-sim", mine ? "me" : phone, key],
    enabled: on && (mine || (phone.replace(/\D/g, "").length >= 10 && key.length > 0)),
    refetchInterval: 3000,
    queryFn: () => (mine ? api<Msg[]>("/whatsapp/simulator/me") : api<Msg[]>("/whatsapp/simulator/inbox", { query: { phone }, headers: { "x-simulator-key": key } })),
  });
  const copy = async (code: string) => { try { await navigator.clipboard.writeText(code); setCopied(code); } catch { setCopied(null); } };
  const use = (code: string) => { try { sessionStorage.setItem(SIM_CODE_KEY, code); } catch { /* ignore */ } if (window.history.length > 1) nav(-1); else nav("/login"); };
  const msgs = [...(q.data ?? [])].reverse();

  if (opts.isPending) return <Page><Header back title="WhatsApp test inbox" /><Loading rows={2} /></Page>;
  if (!on) return (
    <Page>
      <Header back title="WhatsApp test inbox" />
      <Empty icon="block" title="Test inbox is off" body="This server sends real WhatsApp messages, so there is nothing to show here." />
    </Page>
  );
  return (
    <Page>
      <Header back kicker="Test mode" title="WhatsApp test inbox" />
      <div className="flex flex-col gap-4 pb-6">
        <Notice tone="warn">These messages were NOT sent to real WhatsApp. They show what OneShort would send.</Notice>
        {!mine ? (
          <div className="flex flex-col gap-3">
            <Field label="Phone number" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" />
            <Field label="Simulator key" type="password" autoComplete="off" value={key} onChange={(e) => { setKey(e.target.value); try { localStorage.setItem(KEY, e.target.value); } catch { /* ignore */ } }} placeholder="From the developer" />
          </div>
        ) : null}
        {mine || (phone && key) ? (
          q.isPending ? <Loading rows={3} /> : q.isError ? <Failed error={q.error} onRetry={() => void q.refetch()} /> : !msgs.length ? (
            <Empty icon="chat" title="No messages yet" body="Ask for a code on WhatsApp or trigger a notification. It appears here within a few seconds." />
          ) : (
            <div className="flex flex-col gap-3 rounded-card bg-surface-2 p-3">
              {msgs.map((m) => (
                <div key={m.id} className="flex max-w-[90%] flex-col gap-1 self-start">
                  <div className="flex flex-col gap-2 rounded-2xl rounded-tl-md bg-surface p-3.5 shadow-card">
                    <Kicker className="text-accent-deep">OneShort · {KIND[m.kind] ?? m.kind}</Kicker>
                    <p className="whitespace-pre-wrap text-body select-text">{m.body}</p>
                    {m.code ? (
                      <div className="flex flex-col gap-2">
                        <div className="rounded-xl bg-accent-soft py-2 text-center text-display tabular tracking-[0.3em] select-all">{m.code}</div>
                        <div className="flex gap-2">
                          <Button size="sm" variant="secondary" className="flex-1" icon={copied === m.code ? "check" : "content_copy"} onClick={() => void copy(m.code!)}>{copied === m.code ? "Copied" : "Copy code"}</Button>
                          {!user ? <Button size="sm" className="flex-1" onClick={() => use(m.code!)}>Use this code</Button> : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <span className="flex items-center gap-1 pl-1 text-micro text-muted">
                    to ••{m.to_last4} · {new Date(m.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                    <Icon name="done_all" size={14} className="text-accent" />
                  </span>
                </div>
              ))}
            </div>
          )
        ) : <Notice>Enter the phone number and the simulator key to see that number's simulated WhatsApp messages.</Notice>}
      </div>
    </Page>
  );
}
