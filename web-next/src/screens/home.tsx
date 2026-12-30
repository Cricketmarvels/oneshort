/**
 * Home: the header, the Captain hub / Player switch, anything the account still has to do (where you play, the
 * WhatsApp number), then the dashboard for the chosen side (components/dashboard). Both sides share one account.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";

import { CaptainDashboard } from "@/components/dashboard/captain";
import { ArrowIcon, PinIcon } from "@/components/dashboard/icons";
import { DashHeader, RoleSwitch } from "@/components/dashboard/parts";
import { PlayerDashboard } from "@/components/dashboard/player";
import { PlayerHeader } from "@/components/dashboard/player-discover";
import { InstallCard } from "@/components/install";
import { Page } from "@/components/motion";
import { PollSheet } from "@/components/polls";
import { Button, Card, Icon, Kicker, Muted } from "@/components/ui";
import { api } from "@/lib/api";
import { isAdmin, isCaptain, useAuth } from "@/lib/auth";
import { type HomeView, useView } from "@/lib/view";

export default function HomeScreen() {
  const user = useAuth((s) => s.user)!;
  const { view, setView } = useView();
  const [asking, setAsking] = useState(false);
  const captain = isCaptain(user);
  const shown: HomeView = captain ? view : asking ? "captain" : "player";
  const pick = (v: HomeView) => { if (v === "captain" && !captain) setAsking(true); else { setAsking(false); setView(v); } };
  // a poll opens as a pop-up over home: from its notification link (/poll/<id>) or from a poll card
  const [sp, setSp] = useSearchParams();
  const openPoll = (id: string | null) => setSp((cur) => { const n = new URLSearchParams(cur); if (id) n.set("poll", id); else n.delete("poll"); return n; }, { replace: true });
  // the owner's admin-only login has no player side: its home is the admin page
  if (isAdmin(user) && !user.roles.includes("player")) return <Navigate to="/admin" replace />;
  const notice = !user.city ? <WherePrompt /> : user.phone_verified ? null : <AddNumberCard />;
  // The Player side has its own look (.ph): a compact header, green as the action colour. The Captain hub is unchanged.
  if (shown === "player") {
    return (
      <div className="dash ph font-ui">
        <PlayerHeader />
        <RoleSwitch value={shown} onChange={pick} />
        <PlayerDashboard openPoll={openPoll} notice={notice} />
        <InstallCard />
        <PollSheet pollId={sp.get("poll")} onClose={() => openPoll(null)} />
      </div>
    );
  }
  return (
    <div className="dash font-ui">
      <DashHeader />
      <RoleSwitch value={shown} onChange={pick} />
      {notice}
      {captain ? <CaptainDashboard openPoll={openPoll} /> : <BecomeCaptain onDone={() => { setAsking(false); setView("captain"); }} onCancel={() => setAsking(false)} />}
      <InstallCard /> {/* "Get the app" sits at the bottom of home, after the player's own cards */}
      <PollSheet pollId={sp.get("poll")} onClose={() => openPoll(null)} />
    </div>
  );
}

/** No place yet: one compact row that opens "Where I play". */
function WherePrompt() {
  return (
    <Link to="/where-i-play" role="button" aria-label="Set where you play" className="d-card d-press mt-3 flex min-h-14 items-center gap-3 px-4 py-2">
      <PinIcon size={20} className="shrink-0 text-[var(--d-action)]" />
      <span className="min-w-0 flex-1"><span className="block text-[1rem] font-semibold">Set where you play</span><span className="d-sub block !text-[0.875rem]">So nearby captains and the leaderboard can find you.</span></span>
      <ArrowIcon size={20} className="shrink-0 text-[var(--d-action)]" />
    </Link>
  );
}

/** Until a number is confirmed: a compact row under the switch, marked Required, that opens "Add your WhatsApp
 * number". A confirmed number is part of a complete profile. Hidden only while the site has no way to confirm one. */
function AddNumberCard() {
  const how = useQuery({ queryKey: ["auth-options"], queryFn: () => api<S<"AuthOptionsOut">>("/auth/options"), staleTime: 300_000 }).data?.phone_confirm;
  if (!how) return null;
  return (
    <Link to="/add-phone" role="button" aria-label="Add your WhatsApp number" data-required className="d-card d-press mt-3 flex min-h-[52px] items-center gap-3 !border-[var(--d-bronze-line)] px-3.5 py-1.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--d-action)]"><Icon name="chat" size={20} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.9375rem] font-semibold leading-tight">Add your WhatsApp number</span>
        <span className="block truncate text-[0.8125rem] leading-snug text-[var(--d-ink-2)]"><span className="font-semibold text-[var(--d-action)]">Required</span> · completes your profile</span>
      </span>
      <ArrowIcon size={20} className="shrink-0 text-[var(--d-action)]" />
    </Link>
  );
}

/** A player asking for the captain hub: say what it adds, then switch captain tools on for this account. */
function BecomeCaptain({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const reload = useAuth((s) => s.reload);
  const qc = useQueryClient();
  const enable = useMutation({
    mutationFn: () => api("/captains/me/enable", { method: "POST" }),
    onSuccess: async () => { await reload(); void qc.invalidateQueries(); onDone(); },
  });
  const perks: Array<[string, string, string]> = [
    ["shield", "Run a team", "Create your side and invite players"],
    ["add_circle", "Set up matches", "Date, ground, format, share one link"],
    ["person_search", "Fill your XI", "Find available players by role nearby"],
    ["receipt_long", "Split the fee", "Track who paid; payments stay between you"],
  ];
  return (
    <Page>
      <section className="mt-5 font-serif">
        <Kicker>Captain hub</Kicker>
        <h1 className="d-h1 mt-1">Lead your own side.</h1>
        <Muted className="mt-2">Captain tools sit alongside your player profile. You can switch back to Player any time.</Muted>
      </section>
      <Card className="mt-6 p-0 overflow-hidden">
        {perks.map(([icon, title, body], i) => (
          <div key={title} className={`flex items-center gap-4 px-4 py-3.5 ${i ? "border-t border-line" : ""}`}>
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name={icon} size={20} /></span>
            <span className="min-w-0"><span className="block text-body font-semibold">{title}</span><span className="block text-micro text-ink-2">{body}</span></span>
          </div>
        ))}
      </Card>
      {enable.isError ? <p role="alert" className="mt-4 text-small text-bad">{(enable.error as Error).message || "Couldn't turn on captain tools. Try again."}</p> : null}
      <div className="mt-6 flex flex-col gap-3">
        <Button size="lg" full icon="shield_person" loading={enable.isPending} onClick={() => enable.mutate()}>Turn on captain tools</Button>
        <Button variant="ghost" full onClick={onCancel}>Stay as player</Button>
      </div>
    </Page>
  );
}
