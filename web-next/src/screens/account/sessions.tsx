/**
 * Signed-in devices: one row per device session. Signing out one device kills its tokens; "Sign out everywhere" also
 * invalidates access tokens already issued (the server checks issue time), then signs this device out too.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmSheet, Notice, Section } from "@/components/account-bits";
import { Stagger, Item } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Card, Icon, Muted, Skeleton } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { when } from "@/lib/format";

type Session = S<"SessionOut">;

/** Short device label from the stored user agent (display only). */
function device(ua: string): { label: string; icon: string } {
  if (/iphone|ipad|ios/i.test(ua)) return { label: "iPhone or iPad", icon: "mobile" };
  if (/android/i.test(ua)) return { label: "Android phone", icon: "mobile" };
  if (/macintosh|mac os/i.test(ua)) return { label: "Mac browser", icon: "laptop_mac" };
  if (/windows/i.test(ua)) return { label: "Windows browser", icon: "computer" };
  if (/okhttp|expo|playr|oneshort/i.test(ua)) return { label: "OneShort app", icon: "mobile" };
  return { label: ua ? "Browser" : "Unknown device", icon: "devices" };
}

export default function Sessions() {
  const qc = useQueryClient();
  const { signOut } = useAuth();
  const q = useQuery({ queryKey: ["sessions"], queryFn: () => api<Session[]>("/auth/sessions") });
  const [err, setErr] = useState<string | null>(null);
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/auth/sessions/${id}`, { method: "DELETE" }),
    onSuccess: () => { setErr(null); void qc.invalidateQueries({ queryKey: ["sessions"] }); },
    onError: (e) => setErr(`Couldn't sign that device out. ${errorText(e)}`),
  });
  const [confirm, setConfirm] = useState(false);
  const everywhere = useMutation({
    mutationFn: async () => { await api("/auth/logout-all", { method: "POST" }).catch(() => undefined); await signOut(); },
  });

  return (
    <div>
      <Header back title="Signed-in devices" kicker="Security" />
      <div className="space-y-9">
        <Section kicker="Now" title="Where you're signed in">
          {err ? <Notice tone="bad" role="alert">{err}</Notice> : null}
          {q.isPending ? <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-20" /></div> : q.isError ? (
            <Notice tone="bad" role="alert">{errorText(q.error)} <button type="button" className="underline" onClick={() => void q.refetch()}>Try again</button></Notice>
          ) : (
            <Stagger className="space-y-3">
              {[...q.data].sort((a, b) => Number(b.current) - Number(a.current)).map((s) => {
                const d = device(s.user_agent);
                return (
                  <Item key={s.id}>
                    <Card className="flex items-center gap-3 p-4">
                      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name={d.icon} size={22} /></span>
                      <div className="min-w-0 flex-1">
                        <div className="text-body font-semibold">{d.label}{s.current ? <span className="ml-2 rounded-full bg-ok-soft px-2 py-0.5 text-micro text-ok">This device</span> : null}</div>
                        <div className="text-small text-ink-2">Active {when(s.last_used_at, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</div>
                        <div className="text-micro text-muted">Signed in {when(s.started_at, { day: "numeric", month: "short", year: "numeric" })}</div>
                      </div>
                      {!s.current ? <Button size="sm" variant="secondary" loading={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}>Sign out</Button> : null}
                    </Card>
                  </Item>
                );
              })}
            </Stagger>
          )}
        </Section>

        <Section kicker="Lost a phone?" title="Sign out everywhere">
          <Muted>Ends every session immediately, even mid-use, including this one.</Muted>
          <Button variant="danger" size="lg" full icon="logout" onClick={() => setConfirm(true)}>Sign out everywhere</Button>
        </Section>
      </div>
      <ConfirmSheet open={confirm} onClose={() => setConfirm(false)} title="Sign out everywhere?" body="Every device, including this one, is signed out immediately." confirm="Sign out everywhere"
        busy={everywhere.isPending} onConfirm={() => everywhere.mutate()} />
    </div>
  );
}
