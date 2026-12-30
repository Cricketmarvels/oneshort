/**
 * Admin panel. Presence: who opened OneShort, live. Links: a personal link per person (/i/<token>) so people are
 * named before they log in. Alerts: Web Push to this device; WhatsApp alerts are a server setting.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useNavigate } from "react-router";

import { CountUp, Page } from "@/components/motion";
import { Header } from "@/components/shell";
import { Avatar, Button, Card, Chip, Dot, Empty, Field, Icon, Kicker, Muted, Skeleton, cx } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { ago, spent, when } from "@/lib/format";
import { currentSubscription, disablePush, enablePush, pushSupported } from "@/lib/push";
import { useRealtime } from "@/lib/realtime";

import { Overview } from "./admin-overview";

type Event = { id: string; at: string; name: string; kind: "user" | "invite" | "anonymous"; path: string; standalone: boolean; tz: string | null; place?: string | null; active_seconds?: number };
type Stats = { online_now: number; today: number; today_people: number; week: number; week_people: number; alerts: "off" | "whatsapp"; push_subscriptions: number };
type Invite = { id: string; token: string; url: string; name: string; greeting: string | null; user_id: string | null; opens: number; last_opened_at: string | null; created_at: string; revoked_at: string | null };

/** While the admin page is open, the browser's "Add to Home Screen" makes a separate "OneShort Admin" icon that
 *  opens here, instead of the players' app. The page puts the normal app details back when you leave. */
function useAdminHomeScreen() {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const title = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    const before = { href: link?.getAttribute("href") ?? null, title: title?.getAttribute("content") ?? null, doc: document.title };
    const touch = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    const touchBefore = touch?.getAttribute("href") ?? null;
    touch?.setAttribute("href", "/icons/admin-apple-touch-icon.png");
    link?.setAttribute("href", "/admin.webmanifest");
    title?.setAttribute("content", "OS Admin");
    document.title = "OneShort Admin";
    return () => {
      if (before.href) link?.setAttribute("href", before.href);
      if (before.title) title?.setAttribute("content", before.title);
      document.title = before.doc;
      if (touchBefore) touch?.setAttribute("href", touchBefore);
    };
  }, []);
}

export default function Admin() {
  useAdminHomeScreen();
  return (
    <Page>
      <Header title="Admin" kicker="OneShort" back />
      <nav className="mb-5 flex gap-2 overflow-x-auto no-scrollbar">
        {[{ to: "/admin/overview", l: "Overview", i: "dashboard" }, { to: "/admin/presence", l: "Who's here", i: "visibility" }, { to: "/admin/links", l: "Personal links", i: "link" }].map((t) => (
          <NavLink key={t.to} to={t.to} className={({ isActive }) => cx("inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-small font-semibold", isActive ? "bg-ink text-bg" : "bg-surface hairline text-ink-2")}><Icon name={t.i} size={18} />{t.l}</NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="presence" element={<Presence />} />
        <Route path="links" element={<Links />} />
        <Route path="overview" element={<Overview />} />
      </Routes>
    </Page>
  );
}

function Presence() {
  const qc = useQueryClient();
  const stats = useQuery({ queryKey: ["admin", "presence", "stats"], queryFn: () => api<Stats>("/admin/presence/stats"), refetchInterval: 60_000 });
  const recent = useQuery({ queryKey: ["admin", "presence", "recent"], queryFn: () => api<Event[]>("/admin/presence/recent", { query: { limit: 60 } }) });
  const [live, setLive] = useState<Event[]>([]);
  const onOpen = useCallback((p: unknown) => {
    const e = p as Event;
    setLive((l) => [e, ...l.filter((x) => x.id !== e.id)].slice(0, 20)); // a renamed entry replaces its "Someone new" version
    void qc.invalidateQueries({ queryKey: ["admin", "presence", "stats"] });
  }, [qc]);
  useRealtime("presence.opened", onOpen);
  const events = [...live, ...(recent.data ?? []).filter((e) => !live.some((l) => l.id === e.id))];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Here now" value={stats.data?.online_now} icon="radio_button_checked" live />
        <Stat label="Opens today" value={stats.data?.today} sub={stats.data ? `${stats.data.today_people} people` : undefined} icon="today" />
        <Stat label="This week" value={stats.data?.week} sub={stats.data ? `${stats.data.week_people} people` : undefined} icon="date_range" />
        <PushCard subscriptions={stats.data?.push_subscriptions ?? 0} alerts={stats.data?.alerts ?? "off"} />
      </div>
      <Card className="p-0 overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-2"><Kicker>Live feed</Kicker><span className="inline-flex items-center gap-2 text-micro text-ink-2"><Dot /> listening</span></div>
        {recent.isPending ? <div className="flex flex-col gap-2 p-5">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          : events.length === 0 ? <Empty icon="visibility_off" title="Nobody has opened the app yet" body="Opens appear here the moment they happen." />
          : (
            <ul className="divide-y divide-line">
              <AnimatePresence initial={false}>
                {events.map((e) => (
                  <motion.li key={e.id} layout initial={{ opacity: 0, height: 0, backgroundColor: "var(--accent-soft)" }} animate={{ opacity: 1, height: "auto", backgroundColor: "rgba(0,0,0,0)" }} transition={{ duration: 0.6 }} className="flex items-center gap-3 px-5 py-3">
                    <Avatar name={e.name} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-body"><b>{e.name}</b> opened OneShort</div>
                      <div className="text-micro text-muted">{ago(e.at)} · {when(e.at, { hour: "numeric", minute: "2-digit" })} · {e.path}{e.place ? ` · ${e.place}` : ""}{e.active_seconds ? ` · ${spent(e.active_seconds)} on screen` : ""}{e.standalone ? " · installed app" : ""}{e.kind === "invite" ? " · via personal link" : e.kind === "anonymous" ? " · not identified" : ""}</div>
                    </div>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
      </Card>
    </div>
  );
}

function Stat({ label, value, sub, icon, live }: { label: string; value?: number; sub?: string; icon: string; live?: boolean }) {
  return (
    <Card className="flex flex-col gap-1">
      <span className="flex items-center gap-1.5 text-micro text-muted"><Icon name={icon} size={16} className={cx(live && "text-ok")} />{label}</span>
      <span className="text-display tabular">{value === undefined ? <Skeleton className="inline-block h-8 w-12" /> : <CountUp value={value} />}</span>
      {sub ? <span className="text-micro text-ink-2">{sub}</span> : null}
    </Card>
  );
}

function PushCard({ subscriptions, alerts }: { subscriptions: number; alerts: "off" | "whatsapp" }) {
  const [state, setState] = useState<"off" | "on" | "denied" | "unavailable" | "busy">("busy");
  useEffect(() => { void (async () => setState(!pushSupported() ? "unavailable" : (await currentSubscription()) ? "on" : Notification.permission === "denied" ? "denied" : "off"))(); }, []);
  const toggle = async () => {
    setState("busy");
    try { if (state === "on") { await disablePush(); setState("off"); } else setState(await enablePush()); } catch { setState("off"); }
  };
  return (
    <Card className="flex flex-col gap-1">
      <span className="flex items-center gap-1.5 text-micro text-muted"><Icon name="notifications_active" size={16} />Alerts</span>
      <button type="button" disabled={state === "busy" || state === "unavailable" || state === "denied"} onClick={() => void toggle()} className="text-left">
        <span className="text-title">{state === "on" ? "Push on" : state === "busy" ? "…" : state === "denied" ? "Blocked" : state === "unavailable" ? "No push here" : "Turn on push"}</span>
      </button>
      <span className="text-micro text-ink-2">{subscriptions} device{subscriptions === 1 ? "" : "s"} · WhatsApp {alerts === "whatsapp" ? "on" : "off"}</span>
    </Card>
  );
}

function Links() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["admin", "invites"], queryFn: () => api<Invite[]>("/admin/invites") });
  const [name, setName] = useState("");
  const [greeting, setGreeting] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const create = useMutation({ mutationFn: () => api<Invite>("/admin/invites", { method: "POST", body: { name: name.trim(), greeting: greeting.trim() || null } }), onSuccess: () => { setName(""); setGreeting(""); void qc.invalidateQueries({ queryKey: ["admin", "invites"] }); } });
  const bulk = useMutation({ mutationFn: () => api<{ created: number; existing: number }>("/admin/invites/from-accounts", { method: "POST" }), onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "invites"] }) });
  const revoke = useMutation({ mutationFn: (id: string) => api(`/admin/invites/${id}/revoke`, { method: "POST" }), onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "invites"] }) });
  const copy = async (inv: Invite) => { await navigator.clipboard.writeText(inv.url); setCopied(inv.id); setTimeout(() => setCopied(null), 1500); };
  const share = (inv: Invite) => { const text = `${inv.name}, your OneShort invitation: ${inv.url}`; if (navigator.share) void navigator.share({ text }); else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener"); };
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <Kicker>New personal link</Kicker>
        <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 2) create.mutate(); }}>
          <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ayush Sharma" leading="person" />
          <Field label="Greeting (optional)" value={greeting} onChange={(e) => setGreeting(e.target.value)} placeholder="See you Sunday at Sector 137" leading="waving_hand" />
          {create.isError ? <p className="text-small text-bad">{errorText(create.error)}</p> : null}
          <div className="flex gap-2">
            <Button type="submit" loading={create.isPending} disabled={name.trim().length < 2} icon="add_link">Create link</Button>
            <Button type="button" variant="secondary" loading={bulk.isPending} onClick={() => bulk.mutate()} icon="group_add">One for every account</Button>
          </div>
          {bulk.data ? <Muted>Created {bulk.data.created}, {bulk.data.existing} already had one.</Muted> : null}
        </form>
      </Card>
      {q.isPending ? <Skeleton className="h-40" /> : !q.data?.length ? <Empty icon="link_off" title="No personal links yet" body="Create one per person, or one for every account." /> : (
        <ul className="flex flex-col gap-2">
          {q.data.map((inv) => (
            <Card key={inv.id} className="flex items-center gap-3 p-4">
              <Avatar name={inv.name} size={40} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-body font-semibold">{inv.name}</div>
                <div className="truncate text-micro text-muted">{inv.opens} open{inv.opens === 1 ? "" : "s"}{inv.last_opened_at ? ` · last ${ago(inv.last_opened_at)}` : ""}{inv.user_id ? " · linked account" : ""}</div>
              </div>
              <Chip icon={copied === inv.id ? "check" : "content_copy"} onClick={() => void copy(inv)}>{copied === inv.id ? "Copied" : "Copy"}</Chip>
              <Chip icon="share" onClick={() => share(inv)} tone="ok">Send</Chip>
              <button type="button" aria-label="Revoke link" onClick={() => { if (confirm(`Revoke ${inv.name}'s link?`)) revoke.mutate(inv.id); }} className="grid size-9 place-items-center rounded-full text-muted hover:bg-bad-soft hover:text-bad"><Icon name="link_off" size={20} /></button>
            </Card>
          ))}
        </ul>
      )}
      <Muted>Open a link yourself to see how it lands: <button type="button" className="text-accent-deep underline" onClick={() => nav("/welcome")}>front door</button>.</Muted>
    </div>
  );
}
