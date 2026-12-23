/**
 * Privacy & data (DPDP Act 2023): read the notice, download your data, make a request (access, correction, erasure,
 * withdraw consent, nominate, grievance) and follow its status and deadline, or delete the account.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmSheet, LinkRow, Notice, RowList, Section } from "@/components/account-bits";
import { Reveal } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Card, Chip, Field, Muted, Skeleton, TextArea, cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { when } from "@/lib/format";

type Req = S<"PrivacyRequestOut">;
type Kind = Req["type"];
const KINDS: { v: Kind; l: string; hint: string }[] = [
  { v: "access", l: "Get my data", hint: "Ask for a summary of the personal data we hold and who we share it with." },
  { v: "correction", l: "Correct my data", hint: "Tell us what is wrong and what it should say." },
  { v: "erasure", l: "Erase some data", hint: "Tell us what you want erased. To erase everything, delete your account below." },
  { v: "withdraw_consent", l: "Withdraw consent", hint: "Tell us which use of your data you no longer agree to." },
  { v: "nomination", l: "Nominate someone", hint: "Someone who can exercise your rights if you die or become unable to." },
  { v: "grievance", l: "Raise a grievance", hint: "Tell us what went wrong with how we handled your data." },
];
const STATUS: Record<Req["status"], { l: string; tone: string }> = {
  open: { l: "Received", tone: "bg-warn-soft text-warn" },
  in_progress: { l: "In progress", tone: "bg-warn-soft text-warn" },
  resolved: { l: "Resolved", tone: "bg-ok-soft text-ok" },
  rejected: { l: "Declined", tone: "bg-bad-soft text-bad" },
  closed: { l: "Closed", tone: "bg-surface-2 text-ink-2" },
};
const DAY = { day: "numeric", month: "short", year: "numeric" } as const;

export default function Privacy() {
  const qc = useQueryClient();
  const { signOut } = useAuth();
  const mine = useQuery({ queryKey: ["privacy-requests"], queryFn: () => api<Req[]>("/privacy/requests/me") });
  const [kind, setKind] = useState<Kind>("access");
  const [details, setDetails] = useState("");
  const [nominee, setNominee] = useState({ name: "", contact: "" });
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const send = useMutation({
    mutationFn: () => api<Req>("/privacy/requests", { method: "POST", body: { type: kind, details, ...(kind === "nomination" ? { nominee_name: nominee.name, nominee_contact: nominee.contact } : {}) } }),
    onSuccess: (r) => {
      setDetails(""); setNominee({ name: "", contact: "" });
      setNotice({ ok: true, text: `Request ${r.reference} received. We'll reply by ${when(r.respond_by, DAY)}.` });
      void qc.invalidateQueries({ queryKey: ["privacy-requests"] });
    },
    onError: (e) => setNotice({ ok: false, text: errorText(e) }),
  });

  const [exportErr, setExportErr] = useState<string | null>(null);
  const download = useMutation({
    mutationFn: () => api<Record<string, unknown>>("/users/me/export"),
    onSuccess: (data) => {
      setExportErr(null);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url; a.download = "oneshort-my-data.json"; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    onError: (e) => setExportErr(errorText(e)),
  });

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteErr, setDeleteErr] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api("/users/me", { method: "DELETE", body: { confirm: "DELETE" } }),
    onSuccess: async () => { setConfirmDelete(false); await signOut(); },
    onError: (e) => { setConfirmDelete(false); setDeleteErr(errorText(e)); },
  });

  const k = KINDS.find((x) => x.v === kind)!;
  const ready = details.trim().length >= 10 && (kind !== "nomination" || (nominee.name.trim() && nominee.contact.trim()));

  return (
    <div>
      <Header back title="Privacy & data" kicker="Your rights" sub="Under India's Digital Personal Data Protection Act." />

      <div className="space-y-9">
        <Reveal>
          <RowList>
            <LinkRow icon="policy" label="Privacy Notice" sub="What we collect, why, and your rights" to="/legal/privacy" />
            <LinkRow icon="gavel" label="Terms of Use" to="/legal/terms" />
            <LinkRow icon="download" label={download.isPending ? "Preparing your data…" : "Download my data"} sub="A copy of your account, profile, matches and records" onClick={() => download.mutate()} disabled={download.isPending} />
          </RowList>
          {exportErr ? <div className="mt-3"><Notice tone="bad" role="alert">Couldn&apos;t prepare your data. {exportErr}</Notice></div> : null}
        </Reveal>

        <Section kicker="Ask us" title="Make a request">
          <Card className="space-y-5">
            <div role="radiogroup" aria-label="Request type" className="flex flex-wrap gap-2">
              {KINDS.map((x) => <Chip key={x.v} on={kind === x.v} onClick={() => { setKind(x.v); setNotice(null); }}>{x.l}</Chip>)}
            </div>
            <Muted>{k.hint}</Muted>
            {kind === "nomination" ? (
              <div className="space-y-4">
                <Field label="Nominee's full name" value={nominee.name} onChange={(e) => setNominee((n) => ({ ...n, name: e.target.value }))} maxLength={120} autoComplete="off" />
                <Field label="Nominee's phone or email" value={nominee.contact} onChange={(e) => setNominee((n) => ({ ...n, contact: e.target.value }))} maxLength={120} autoComplete="off" inputMode="email" />
              </div>
            ) : null}
            <TextArea label="Details" hint={`At least 10 characters · ${details.trim().length}/2000`} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} rows={4} />
            {notice ? <Notice tone={notice.ok ? "accent" : "bad"} role={notice.ok ? "status" : "alert"}>{notice.text}</Notice> : null}
            <Button size="lg" full icon="send" disabled={!ready} loading={send.isPending} onClick={() => send.mutate()}>Send request</Button>
            <p className="text-micro text-muted">We reply within 30 days, and always within the 90 days the DPDP Rules allow.</p>
          </Card>
        </Section>

        <Section kicker="History" title="Your requests">
          {mine.isPending ? <Skeleton className="h-24" /> : mine.isError ? (
            <Notice tone="bad" role="alert">{errorText(mine.error)} <button type="button" className="underline" onClick={() => void mine.refetch()}>Try again</button></Notice>
          ) : !mine.data.length ? <Muted>No requests yet.</Muted> : (
            <div className="space-y-3">
              {mine.data.map((r) => (
                <Card key={r.id} className="space-y-1.5 p-4">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-body font-semibold">{KINDS.find((x) => x.v === r.type)?.l}</div>
                      <div className="text-micro text-muted tabular">{r.reference}</div>
                    </div>
                    <span className={cx("shrink-0 rounded-full px-3 py-1 text-micro font-semibold", STATUS[r.status].tone)}>{STATUS[r.status].l}</span>
                  </div>
                  <p className="text-small text-ink-2">Sent {when(r.created_at, { day: "numeric", month: "short" })} · reply by {when(r.respond_by, { day: "numeric", month: "short" })}</p>
                  {r.resolution ? <p className="text-small text-ink">{r.resolution}</p> : null}
                </Card>
              ))}
            </div>
          )}
        </Section>

        <Section kicker="Leave OneShort" title="Delete account">
          <Muted>Erases your personal data now and signs you out on all devices.</Muted>
          {deleteErr ? <Notice tone="bad" role="alert">{deleteErr}</Notice> : null}
          <Button variant="danger" size="lg" full icon="delete_forever" onClick={() => { setDeleteErr(null); setConfirmDelete(true); }}>Delete my account</Button>
        </Section>
      </div>

      <ConfirmSheet open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete your account?" busy={del.isPending} confirm="Delete" onConfirm={() => del.mutate()}
        body={<>We erase your profile, photos, posts and messages straight away. Ratings and fee records stay as &ldquo;Deleted player&rdquo;. <strong className="text-ink">This can&apos;t be undone.</strong></>} />
    </div>
  );
}
