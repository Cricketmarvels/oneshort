/**
 * "X joined your squad": a card that slides up at the bottom of the main screens when a player joins (or accepts an
 * invite to) one of the captain's scheduled matches. Tap it to open the match; the cross closes it. It is the same
 * news as the bell notification, so opening it marks that notification read, and a closed card never comes back.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { Icon } from "@/components/ui";
import { api } from "@/lib/api";
import { useUnread } from "@/lib/unread";

type N = S<"NotificationOut">;
const TYPES = new Set(["squad_joined", "invitation_accepted"]);
const FRESH_MS = 24 * 3600_000; // older news stays in the bell only
const KEY = "oneshort.joined.closed";
const closedIds = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]; } catch { return []; } };
const remember = (id: string) => { try { localStorage.setItem(KEY, JSON.stringify([...closedIds(), id].slice(-50))); } catch { /* private mode: it may show again */ } };

/** `show`: only on the main tab screens, where it sits just above the tab bar. Forms and detail screens keep their bottom buttons clear. */
export function JoinedToast({ show }: { show: boolean }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const unread = useUnread();
  const [closed, setClosed] = useState<string[]>(closedIds);
  const q = useQuery({
    queryKey: ["notifications", "joined", unread],
    queryFn: () => api<{ data: N[] }>("/notifications", { query: { unread_only: true, page_size: 20 } }),
    enabled: unread > 0,
  });
  const read = useMutation({ mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: "POST" }), onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications"] }) });
  const n = show && unread > 0 ? (q.data?.data ?? []).find((x) => TYPES.has(x.type) && !x.read && !closed.includes(x.id) && Date.now() - +new Date(x.created_at) < FRESH_MS) : undefined;
  const dismiss = (id: string) => { remember(id); setClosed((c) => [...c, id]); };
  const matchId = n ? (n.data as Record<string, string>).match_id : undefined;
  return (
    <AnimatePresence>
      {n ? (
        <motion.div key={n.id} initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ type: "spring", stiffness: 420, damping: 36 }}
          className={"pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-30 flex justify-center px-3"}>
          <div role="status" aria-label="Player joined" className="pointer-events-auto flex w-full max-w-[536px] items-center gap-1 rounded-2xl bg-ink text-bg shadow-card">
            <button type="button" onClick={() => { read.mutate(n.id); dismiss(n.id); if (matchId) nav(`/match/${matchId}`); }} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-dot text-white"><Icon name="person_add" size={20} /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{n.title}</span><span className="block truncate text-small opacity-80">{n.body}</span></span>
              <Icon name="chevron_right" size={22} className="shrink-0 opacity-70" />
            </button>
            <button type="button" aria-label="Close" onClick={() => dismiss(n.id)} className="mr-1 grid size-11 shrink-0 place-items-center rounded-full opacity-80 active:bg-white/10"><Icon name="close" size={20} /></button>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
