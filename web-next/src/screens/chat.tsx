/**
 * Captain ↔ player chat for an accepted match invitation. The backend publishes no realtime chat event, so the
 * thread polls every 4 s while open. WhatsApp link only if the other person opted in. Full-screen layout that
 * follows the on-screen keyboard (visualViewport) so the composer always stays visible.
 * Mirrors mobile/src/app/chat/[id].tsx.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { BackButton } from "@/components/shell";
import { Avatar, Button, Empty, Icon, Skeleton, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { when } from "@/lib/format";

type Thread = S<"ChatThreadOut">;

/** Height and top offset of the visible viewport, so a fixed layout can sit above the mobile keyboard. */
function useViewport() {
  const [vp, setVp] = useState<{ h: number; top: number } | null>(null);
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return;
    const on = () => setVp({ h: v.height, top: v.offsetTop });
    on();
    v.addEventListener("resize", on);
    v.addEventListener("scroll", on);
    return () => { v.removeEventListener("resize", on); v.removeEventListener("scroll", on); };
  }, []);
  return vp;
}

const dayKey = (iso: string) => new Date(iso).toDateString();

export default function Chat() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const vp = useViewport();
  const q = useQuery({ queryKey: ["chat", id], queryFn: () => api<Thread>(`/invitations/${id}/chat`), refetchInterval: 4000, refetchIntervalInBackground: false });
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const count = q.data?.messages.length ?? 0;

  useLayoutEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [count, vp?.h]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [text]);

  const send = useMutation({
    mutationFn: (body: string) => api(`/invitations/${id}/chat`, { method: "POST", body: { body } }),
    onSuccess: () => { setText(""); void qc.invalidateQueries({ queryKey: ["chat", id] }); box.current?.focus(); },
  });
  const submit = () => { const b = text.trim(); if (b && !send.isPending) send.mutate(b); };
  const t = q.data;

  return (
    <div className="fixed inset-x-0 top-0 z-40 flex justify-center bg-bg" style={{ height: vp ? vp.h : "100dvh", transform: vp ? `translateY(${vp.top}px)` : undefined }}>
      <div className="flex h-full w-full max-w-[560px] flex-col">
        <header className="safe-top flex shrink-0 items-center gap-3 border-b border-line bg-bg/95 px-4 pb-3 backdrop-blur">
          <BackButton />
          <div className="min-w-0 flex-1">
            <div className="kicker text-muted">Chat</div>
            <h1 className="truncate text-title">{t?.other.full_name ?? "Chat"}</h1>
          </div>
          {t?.whatsapp_url ? (
            <a href={t.whatsapp_url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ok-soft px-3.5 text-small font-semibold text-ok">
              <Icon name="chat" size={18} />WhatsApp
            </a>
          ) : null}
        </header>

        {q.isPending ? (
          <div className="flex flex-col gap-3 p-4"><Skeleton className="h-16 rounded-card" /><Skeleton className="ml-auto h-10 w-2/3 rounded-2xl" /><Skeleton className="h-10 w-1/2 rounded-2xl" /></div>
        ) : q.isError ? (
          <div className="p-4"><Empty icon="cloud_off" title="Couldn't open this chat" body={errorText(q.error)} action={<Button variant="secondary" onClick={() => void q.refetch()}>Try again</Button>} /></div>
        ) : t ? (
          <>
            <button type="button" onClick={() => nav(`/match/${t.match_id}`)} aria-label={`Open ${t.match_title}`}
              className="mx-4 mt-3 flex shrink-0 items-center gap-3 rounded-card bg-surface p-3 text-left hairline active:scale-[0.99] transition-transform">
              <Avatar src={mediaUrl(t.other.profile_image)} name={t.other.full_name} size={38} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-small font-semibold">{t.match_title}</span>
                <span className="block truncate text-micro text-muted">{when(t.match_start_at)}</span>
              </span>
              <Icon name="chevron_right" size={20} className="text-muted" />
            </button>

            <div ref={list} role="log" aria-live="polite" className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
              {!t.messages.length ? (
                <Empty icon="forum" title="Say hello" body={`Agree arrival time, kit and anything else with ${t.other.full_name.split(" ")[0]}.`} />
              ) : (
                <div className="flex flex-col gap-2">
                  {t.messages.map((m, i) => {
                    const prev = t.messages[i - 1];
                    const newDay = !prev || dayKey(prev.created_at) !== dayKey(m.created_at);
                    return (
                      <div key={m.id} className="flex flex-col">
                        {newDay ? <div className="my-3 self-center rounded-full bg-surface-2 px-3 py-1 text-micro text-muted">{when(m.created_at, { weekday: "short", day: "numeric", month: "short" })}</div> : null}
                        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}
                          className={cx("flex max-w-[80%] flex-col gap-0.5", m.mine ? "self-end items-end" : "self-start items-start")}>
                          <div className={cx("rounded-[20px] px-4 py-2.5 text-body whitespace-pre-line break-words", m.mine ? "rounded-br-md bg-accent text-on-accent" : "rounded-bl-md bg-surface hairline")}>{m.body}</div>
                          <span className="px-1 text-[0.75rem] text-muted">{when(m.created_at, { hour: "numeric", minute: "2-digit" })}</span>
                        </motion.div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {t.can_send ? (
              <div className="shrink-0 border-t border-line bg-bg px-4 pt-2 pb-[max(env(safe-area-inset-bottom),12px)]">
                {t.waiting ? <p className="pb-1.5 text-micro text-muted">The request to join hasn't been answered yet. You can still talk it over here.</p> : null}
                {send.isError ? <p role="alert" className="pb-1.5 text-small text-bad">Not sent: {errorText(send.error)}</p> : null}
                <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
                  <textarea ref={box} aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={1000} placeholder="Message"
                    enterKeyHint="send"
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
                    className="min-h-11 max-h-[132px] flex-1 resize-none rounded-[22px] bg-surface px-4 py-2.5 text-body hairline outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]" />
                  <button type="submit" aria-label="Send" disabled={!text.trim() || send.isPending}
                    className={cx("grid size-11 shrink-0 place-items-center rounded-full transition-colors", text.trim() ? "bg-accent text-on-accent" : "bg-surface-2 text-muted")}>
                    <Icon name="send" size={20} />
                  </button>
                </form>
              </div>
            ) : (
              <div className="shrink-0 px-4 pt-2 pb-[max(env(safe-area-inset-bottom),12px)]">
                <p className="rounded-2xl bg-surface-2 px-4 py-3 text-small text-ink-2">This chat is closed because the request is no longer active.</p>
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
