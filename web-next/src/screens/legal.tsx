import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router";

import { Item, Page, Stagger } from "@/components/motion";
import { BackButton } from "@/components/shell";
import { Button, Card, Kicker, Muted, Skeleton } from "@/components/ui";
import { api, errorText } from "@/lib/api";

export default function Legal() {
  const { doc = "terms" } = useParams();
  const nav = useNavigate();
  const kind = doc === "privacy" ? "privacy" : "terms";
  const q = useQuery({ queryKey: ["legal", kind], queryFn: () => api<S<"LegalDocOut">>(`/legal/${kind}`), staleTime: Infinity });
  const d = q.data as (S<"LegalDocOut"> & { sections?: Array<{ heading: string; body: string }>; title?: string; version?: number; effective_date?: string | null }) | undefined;
  return (
    <Page className="mx-auto w-full max-w-[560px] px-5 safe-top pb-16 paper min-h-dvh">
      <div className="flex h-12 items-center"><BackButton /></div>
      <Kicker className="mt-4">OneShort</Kicker>
      <h1 className="text-display mt-1">{d?.title ?? (kind === "privacy" ? "Privacy Notice" : "Terms of Use")}</h1>
      {d?.version ? <Muted className="mt-1">Version {d.version}{d.effective_date ? ` · effective ${d.effective_date}` : ""}</Muted> : null}
      <div className="mt-6">
        {q.isPending ? <div className="flex flex-col gap-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
          : q.isError ? <Card><p className="text-bad">{errorText(q.error)}</p></Card>
          : <Stagger className="flex flex-col gap-3">{(d?.sections ?? []).map((s) => <Item key={s.heading}><Card><h3 className="text-title">{s.heading}</h3><p className="text-body text-ink-2 mt-1 whitespace-pre-line">{s.body}</p></Card></Item>)}</Stagger>}
      </div>
      <Button variant="secondary" className="mt-6" onClick={() => nav(kind === "privacy" ? "/legal/terms" : "/legal/privacy")}>{kind === "privacy" ? "Read the Terms of Use" : "Read the Privacy Notice"}</Button>
    </Page>
  );
}
