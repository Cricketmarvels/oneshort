/** Terms of Use + Privacy Notice consent: two separate, unticked confirmations (DPDP Act 2023). */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";

import { Item, Page, Stagger } from "@/components/motion";
import { Button, Card, Skeleton, Switch } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { takeReturnTo } from "@/lib/return-to";

export default function Agreement() {
  const nav = useNavigate();
  const reload = useAuth((s) => s.reload);
  const q = useQuery({ queryKey: ["agreement"], queryFn: () => api<S<"AgreementOut">>("/agreements/current") });
  const [ok, setOk] = useState(false);
  const [priv, setPriv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const accept = async () => {
    if (!q.data) return;
    setBusy(true); setErr(null);
    try {
      await api("/agreements/acceptance", { method: "POST", body: { version: q.data.version, accepted: true, privacy_acknowledged: priv } });
      const u = await reload();
      nav(u?.registration_completed_at ? takeReturnTo() : "/register", { replace: true });
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <Page className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-5 safe-top paper">
      <div className="pt-6">
        <div className="kicker text-muted">Before you start</div>
        <h1 className="text-display mt-2">{q.data?.title ?? "Terms of Use"}</h1>
        {q.data ? <p className="text-small text-ink-2 mt-2">Version {q.data.version}{q.data.effective_date ? ` · effective ${q.data.effective_date}` : ""}</p> : null}
      </div>
      <div className="mt-6 flex-1 pb-56">
        {q.isPending ? <div className="flex flex-col gap-3"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-24" /><Skeleton className="h-6 w-1/2" /><Skeleton className="h-24" /></div>
          : q.isError ? <Card><p className="text-body text-bad">{errorText(q.error)}</p><Button variant="secondary" className="mt-3" onClick={() => void q.refetch()}>Try again</Button></Card>
          : (
            <Stagger className="flex flex-col gap-3">
              {q.data.sections.map((s) => (
                <Item key={s.heading}><Card><h3 className="text-title">{s.heading}</h3><p className="text-body text-ink-2 mt-1 whitespace-pre-line">{s.body}</p></Card></Item>
              ))}
            </Stagger>
          )}
      </div>
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[560px] flex-col gap-4 px-5 pt-4 safe-bottom">
          <label className="flex items-center gap-3">
            <Switch id="consent-terms" label="I agree to the Platform User Agreement" checked={ok} onChange={setOk} />
            <span className="text-body">I have read and agree to the OneShort Terms of Use.</span>
          </label>
          <label className="flex items-center gap-3">
            <Switch id="consent-privacy" label="I consent under the Privacy Notice" checked={priv} onChange={setPriv} />
            <span className="text-body">I have read the Privacy Notice and consent to OneShort using my data as it describes. <button type="button" className="text-accent-deep underline" onClick={() => nav("/legal/privacy")}>Read the Privacy Notice</button></span>
          </label>
          {err ? <p role="alert" className="text-small text-bad">{err}</p> : null}
          <Button size="lg" full disabled={!ok || !priv} loading={busy} onClick={() => void accept()}>Accept and continue</Button>
        </div>
      </div>
    </Page>
  );
}
