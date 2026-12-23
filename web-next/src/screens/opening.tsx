/**
 * The front of the invitation, after the reference: a paper card that settles onto a paper table while dots drift
 * past. A personal link (/i/<token>) names the person it was sent to; anyone else is simply welcomed.
 */
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { Navigate, useNavigate, useSearchParams } from "react-router";

import { DriftField, Mark } from "@/components/brand";
import { InstallButton } from "@/components/install";
import { Page } from "@/components/motion";
import { Button } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { inviteToken, resolveInvite } from "@/lib/presence";
import { SPORT_ORDER, SPORTS } from "@/lib/sports";

const ease = [0.22, 1, 0.36, 1] as const;

export default function Opening() {
  const user = useAuth((s) => s.user);
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const token = sp.get("i") ?? inviteToken();
  const invite = useQuery({ queryKey: ["invite", token], queryFn: () => resolveInvite(token!), enabled: !!token, staleTime: Infinity });
  if (user) return <Navigate to="/" replace />;
  const name = invite.data?.name ?? null;
  return (
    <Page className="relative min-h-dvh overflow-hidden paper">
      <DriftField />
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[480px] flex-col justify-between px-5 pt-[max(env(safe-area-inset-top),28px)] pb-[max(env(safe-area-inset-bottom),24px)]">
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2, duration: 0.9 }} className="kicker text-center text-muted">
          {SPORT_ORDER.map((s) => SPORTS[s].name).join(" · ")}
        </motion.p>

        <motion.section initial={{ opacity: 0, y: 28, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.9, ease }}
          className="relative my-6 rounded-sheet bg-surface px-6 py-10 text-center shadow-card hairline">
          {/* Printed inner border, like a card stock frame */}
          <div aria-hidden className="pointer-events-none absolute inset-2.5 rounded-[20px] border border-line" />
          <div className="relative flex flex-col items-center">
            <Mark size={84} animate className="text-ink" />
            <motion.div initial={{ clipPath: "inset(0 50% 0 50%)" }} animate={{ clipPath: "inset(0 0% 0 0%)" }} transition={{ delay: 0.5, duration: 0.9, ease }} className="mt-6 h-px w-24 bg-line-strong" />
            <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6, duration: 0.8, ease }} className="mt-6 text-hero">OneShort</motion.h1>
            <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.95, duration: 0.8 }} className="mt-2 text-lead italic text-ink-2">Your game, one tap away.</motion.p>

            {token ? (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.2, duration: 0.7, ease }} className="mt-8 w-full border-t border-line pt-6">
                {invite.isLoading ? <p className="text-body text-muted">Opening your invitation…</p>
                  : name ? (<><p className="kicker text-muted">An invitation for</p><p className="mt-2 text-display">{name}</p>{invite.data?.greeting ? <p className="mt-2 text-body italic text-ink-2">{invite.data.greeting}</p> : null}</>)
                  : <p className="text-body text-ink-2">This link has expired, but the door is open.</p>}
              </motion.div>
            ) : (
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.2, duration: 0.8 }} className="mt-8 max-w-[18rem] text-body text-ink-2">
                Find a game, fill your eleven, split the fee. Never one short again.
              </motion.p>
            )}
          </div>
        </motion.section>

        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.4, duration: 0.7, ease }} className="flex flex-col gap-3">
          <Button size="lg" full onClick={() => nav("/start")} trailing="arrow_forward">Open the app</Button>
          <button type="button" onClick={() => nav("/login")} className="min-h-11 text-small text-ink-2 underline-offset-4 hover:underline">I already have an account</button>
          <InstallButton label="Add to home screen" />
        </motion.div>
      </div>
    </Page>
  );
}
