/**
 * Shared pieces for the community screens: post cards with polls, the post-options sheet (hide, report,
 * block, remove), community pills, tags, and the scrollable bottom sheet. Mirrors mobile refined.tsx
 * FeedPostCard/ReportBlockSheet and cricket.tsx CommunityFeedItem.
 */
import type { S } from "@cm/shared";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";

import { Avatar, Button, Icon, cx } from "@/components/ui";
import { ago, when } from "@/lib/format";

export type Community = S<"CommunityOut">;
export type Post = S<"PostOut">;
export type Kind = S<"CommunityKind">;
export type PostType = S<"CommunityPostType">;

export const KINDS: { v: Kind; l: string }[] = [
  { v: "locality", l: "Locality" }, { v: "sector", l: "Sector" }, { v: "city", l: "City" }, { v: "interest", l: "Interest" },
  { v: "corporate", l: "Corporate" }, { v: "weekend", l: "Weekend" }, { v: "competitive", l: "Competitive" },
];

/** Same preset areas as the mobile app; "Use my location" replaces the centre with the device position. */
export const PLACES: { label: string; city: string; lat: number; lng: number }[] = [
  { label: "Noida (centre)", city: "Noida", lat: 28.5355, lng: 77.391 },
  { label: "Sector 18, Noida", city: "Noida", lat: 28.5708, lng: 77.3261 },
  { label: "Sector 62, Noida", city: "Noida", lat: 28.627, lng: 77.3649 },
  { label: "Sector 137, Noida", city: "Noida", lat: 28.51, lng: 77.408 },
  { label: "Noida Extension", city: "Noida", lat: 28.606, lng: 77.425 },
  { label: "Greater Noida", city: "Greater Noida", lat: 28.4744, lng: 77.504 },
  { label: "Indirapuram, Ghaziabad", city: "Ghaziabad", lat: 28.646, lng: 77.3695 },
  { label: "Mayur Vihar, Delhi", city: "Delhi", lat: 28.608, lng: 77.293 },
];

export const REPORT_REASONS = ["Spam or scam", "Abusive or hateful", "Harassment", "Fake or misleading", "Something else"] as const;
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Tone = "neutral" | "accent" | "ok" | "warn" | "bad" | "dot";
const TONE: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-2", accent: "bg-accent-soft text-accent-deep", ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", dot: "bg-dot-soft text-dot",
};

/** Small non-interactive label. */
export function Tag({ children, tone = "neutral", icon }: { children: ReactNode; tone?: Tone; icon?: string }) {
  return (
    <span className={cx("inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-micro font-semibold", TONE[tone])}>
      {icon ? <Icon name={icon} size={14} /> : null}{children}
    </span>
  );
}

const LOOKING = /\b(need|needed|looking for|short of|require)\b/i;
export function postChip(p: Pick<Post, "type" | "body">): { label: string; tone: Tone } | null {
  if (p.type === "match") return { label: "Match day", tone: "accent" };
  if (p.type === "tournament") return { label: "Tournament", tone: "accent" };
  if (p.type === "announcement") return { label: "Announcement", tone: "ok" };
  if (p.type === "poll") return { label: "Poll", tone: "accent" };
  if (LOOKING.test(p.body)) return { label: "Looking for players", tone: "dot" };
  return null;
}

/** Poll options: tap to vote once; after voting, bars show each option's share. */
export function Poll({ p, onVote }: { p: Post; onVote?: (i: number) => void }) {
  if (!p.poll) return null;
  const total = p.poll.reduce((a, o) => a + o.votes, 0);
  const voted = p.my_vote != null;
  return (
    <div className="flex flex-col gap-1.5">
      {p.poll.map((o, i) => {
        const share = total ? o.votes / total : 0;
        return (
          <button key={i} type="button" disabled={voted || !onVote} onClick={() => onVote?.(i)} aria-label={`Vote ${o.text}`}
            className={cx("relative min-h-11 overflow-hidden rounded-xl text-left hairline disabled:cursor-default", p.my_vote === i && "shadow-[inset_0_0_0_1.5px_var(--accent)]")}>
            {voted ? <motion.span aria-hidden className="absolute inset-y-0 left-0 bg-accent-soft" initial={{ width: 0 }} animate={{ width: `${Math.round(share * 100)}%` }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} /> : null}
            <span className="relative flex items-center justify-between gap-3 px-3.5 py-2">
              <span className={cx("text-small", p.my_vote === i && "font-semibold text-accent-deep")}>{o.text}</span>
              {voted ? <span className="text-micro text-muted tabular">{Math.round(share * 100)}%</span> : null}
            </span>
          </button>
        );
      })}
      <span className="text-micro text-muted">{total} vote{total === 1 ? "" : "s"}{!voted && !onVote ? " · join to vote" : ""}</span>
    </div>
  );
}

/** Post card for the combined feed (shows where it was posted) and for a community's own discussion tab. */
export function PostCard({ p, inFeed, onMore, onOpen, onShare, onVote }: {
  p: Post; inFeed?: boolean; onMore?: () => void; onOpen?: () => void; onShare?: () => void; onVote?: (i: number) => void;
}) {
  const chip = postChip(p);
  const where = inFeed ? [p.community_name, p.community_area, p.approx_distance_km != null ? `~${p.approx_distance_km} km` : null].filter(Boolean).join(" · ") : "";
  return (
    <article className="rounded-card bg-surface hairline p-4 flex flex-col gap-3">
      <header className="flex items-center gap-3">
        <Avatar src={p.author.profile_image} name={p.author.full_name} size={42} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-body font-semibold">
            {p.author.full_name}{p.author_role && p.author_role !== "member" ? <span className="text-small font-normal text-muted"> · {p.author_role}</span> : null}
          </div>
          <div className="truncate text-micro text-muted">{ago(p.created_at)}{where ? ` · ${where}` : ""}</div>
        </div>
        {onMore ? (
          <button type="button" onClick={onMore} aria-label="Post options: hide, report or block" className="-mr-2 grid size-11 place-items-center rounded-full text-muted hover:bg-surface-2">
            <Icon name="more_horiz" size={22} />
          </button>
        ) : null}
      </header>
      {chip ? <div><Tag tone={chip.tone}>{chip.label}</Tag></div> : null}
      {onOpen ? (
        <button type="button" onClick={onOpen} className="text-left text-body whitespace-pre-line break-words line-clamp-6">{p.body}</button>
      ) : <p className="text-body whitespace-pre-line break-words">{p.body}</p>}
      <Poll p={p} onVote={onVote} />
      {p.report_count ? <p className="text-small text-bad">{p.report_count} report{p.report_count === 1 ? "" : "s"}: review this post</p> : null}
      {onOpen || onShare ? (
        <footer className="flex gap-1 -mx-2">
          {onOpen ? <button type="button" onClick={onOpen} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-small font-semibold text-accent-deep hover:bg-accent-soft/60"><Icon name="forum" size={18} />{p.community_joined === false ? "View community" : "Reply in community"}</button> : null}
          {onShare ? <button type="button" onClick={onShare} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-small font-semibold text-ink-2 hover:bg-surface-2"><Icon name="ios_share" size={18} />Share</button> : null}
        </footer>
      ) : null}
    </article>
  );
}

/** Match / tournament post shown as a dated invitation card. */
export function EventCard({ p }: { p: Post }) {
  const d = new Date(p.event_at ?? p.created_at);
  return (
    <article className="flex items-center gap-4 rounded-card bg-surface hairline p-4">
      <div className="w-12 shrink-0 text-center">
        <div className="kicker text-accent-deep">{d.toLocaleDateString("en-IN", { month: "short", timeZone: "Asia/Kolkata" })}</div>
        <div className="text-display leading-none tabular">{d.toLocaleDateString("en-IN", { day: "2-digit", timeZone: "Asia/Kolkata" })}</div>
      </div>
      <div className="w-px self-stretch bg-line" />
      <div className="min-w-0 flex-1">
        <p className="text-body font-semibold line-clamp-2 break-words">{p.body}</p>
        <p className="text-small text-ink-2">{p.event_at ? when(p.event_at, { weekday: "short", hour: "numeric", minute: "2-digit" }) : `Posted ${when(p.created_at, { day: "numeric", month: "short" })}`} · {p.type === "tournament" ? "Tournament" : "Match"}</p>
        <p className="text-micro text-muted">By {p.author.full_name}</p>
      </div>
    </article>
  );
}

/** Horizontal-scroll community pill (list screen). */
export function CommunityPill({ c, onClick }: { c: Community; onClick: () => void }) {
  const joined = !!c.my_role;
  return (
    <button type="button" onClick={onClick} aria-label={`${c.name}, ${c.member_count} members${joined ? ", joined" : ""}`}
      className="flex w-44 shrink-0 snap-start flex-col gap-3 rounded-card bg-surface p-4 text-left hairline active:scale-[0.985] transition-transform">
      <Avatar name={c.name} size={42} />
      <div className="min-w-0">
        <div className="truncate text-body font-semibold">{c.name}</div>
        <div className="truncate text-micro text-muted">{[c.area ?? c.city, `${c.member_count} members`].filter(Boolean).join(" · ")}</div>
      </div>
      <Tag tone={joined ? "ok" : c.my_status === "pending" ? "warn" : "accent"}>{joined ? "Joined" : c.my_status === "pending" ? "Requested" : c.visibility === "private" ? "Ask to join" : "Join"}</Tag>
    </button>
  );
}

/** Bottom sheet that scrolls when its content is taller than the screen. Closes on backdrop tap or Escape. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open ? (
        <motion.div key="sheet" className="fixed inset-0 z-50 flex items-end justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 veil" onClick={onClose} aria-hidden />
          <motion.div role="dialog" aria-modal="true" aria-label={title}
            initial={{ y: 48 }} animate={{ y: 0 }} exit={{ y: 48 }} transition={{ type: "spring", stiffness: 380, damping: 34 }}
            className="relative flex max-h-[88dvh] w-full max-w-[560px] flex-col rounded-t-sheet bg-surface shadow-card">
            <div className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-line" />
            <div className="flex items-center justify-between gap-3 px-5 pt-3">
              {title ? <h2 className="text-title min-w-0 truncate">{title}</h2> : <span />}
              <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2"><Icon name="close" size={22} /></button>
            </div>
            <div className="flex flex-col gap-3 overflow-y-auto overscroll-contain px-5 pb-[max(env(safe-area-inset-bottom),20px)] pt-3">{children}</div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/** Body of the post-options sheet: hide, report with a reason, block the author, remove (author or moderators). */
export function PostOptions({ post, mine, busy, result, onHide, onReport, onBlock, onRemove }: {
  post: Post; mine: boolean; busy: boolean; result: string | null;
  onHide?: () => void; onReport: (reason: string) => void; onBlock: () => void; onRemove?: () => void;
}) {
  const [reason, setReason] = useState<string | null>(null);
  const first = post.author.full_name.split(" ")[0];
  return (
    <div className="flex flex-col gap-6">
      {result ? <p role="status" className="rounded-2xl bg-ok-soft px-4 py-3 text-small font-semibold text-ok">{result}</p> : null}
      {post.can_remove && onRemove ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-lead font-semibold">{mine ? "Delete my post" : "Remove post"}</h3>
          <p className="text-small text-ink-2">{mine ? "It disappears for everyone." : "You can remove it as a moderator."}</p>
          <Button variant="danger" icon="delete" disabled={busy} onClick={onRemove}>{mine ? "Delete post" : "Remove post"}</Button>
        </section>
      ) : null}
      {onHide ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-lead font-semibold">Hide this post</h3>
          <p className="text-small text-ink-2">Removes it from your feeds only.</p>
          <Button variant="secondary" icon="visibility_off" disabled={busy} onClick={onHide}>Hide post</Button>
        </section>
      ) : null}
      {!mine ? (
        <>
          <section className="flex flex-col gap-2">
            <h3 className="text-lead font-semibold">Report</h3>
            <p className="text-small text-ink-2">Community moderators review reports. Posts reported by several members are hidden until reviewed.</p>
            <div className="flex flex-wrap gap-2">
              {REPORT_REASONS.map((r) => (
                <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)}
                  className={cx("min-h-10 rounded-full px-3.5 text-small font-semibold transition-colors", reason === r ? "bg-accent text-on-accent" : "bg-surface-2 text-ink-2")}>{r}</button>
              ))}
            </div>
            <Button variant="secondary" icon="flag" disabled={!reason || busy} onClick={() => reason && onReport(reason)}>Send report</Button>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-lead font-semibold">Block {post.author.full_name}</h3>
            <p className="text-small text-ink-2">You won't see their posts anywhere. They aren't told. You can unblock from your profile.</p>
            <Button variant="danger" icon="block" disabled={busy} onClick={onBlock}>Block {first}</Button>
          </section>
        </>
      ) : null}
    </div>
  );
}

/** Share via the system sheet, falling back to the clipboard. */
export async function shareText(text: string, url?: string): Promise<"shared" | "copied" | "none"> {
  try {
    if (navigator.share) { await navigator.share({ text, url }); return "shared"; }
    await navigator.clipboard.writeText(url ? `${text}\n${url}` : text);
    return "copied";
  } catch { return "none"; }
}
