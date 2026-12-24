/**
 * Pieces of the Rankings screen ("Premium Sports Editorial", same language as the home dashboards): the personal
 * rating card, category pills, the top-three podium and the compact ranked list. Each piece draws what it is given;
 * ranks, ratings and names always come from the server.
 */
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { ArrowIcon } from "@/components/dashboard/icons";
import { Skeleton, cx } from "@/components/ui";
import { mediaUrl } from "@/lib/api";

import { Laurel, Medal, PitchArt, TrendIcon, UserPlusIcon } from "./art";

/** One line of a ranked list, whichever list it comes from. */
export type Row = { id: string; name: string; image?: string | null; role?: string | null; rank: number; figure: string; sub: string; movement?: number | null };

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

/**
 * A player's own uploaded photograph, round. Initials on a warm neutral when there is none or it will not load.
 * The size is fixed before the image arrives, so rows never jump.
 */
export function PlayerAvatar({ src, name, size = 42, eager = false, className }: { src?: string | null; name: string; size?: number; eager?: boolean; className?: string }) {
  const url = mediaUrl(src);
  const [broken, setBroken] = useState<string | null>(null);
  const box = { width: size, height: size };
  if (url && broken !== url) {
    return <img src={url} alt="" width={size} height={size} loading={eager ? "eager" : "lazy"} decoding="async" onError={() => setBroken(url)} data-testid="player-photo"
      className={cx("shrink-0 rounded-full bg-[#efe8de] object-cover object-center", className)} style={box} />;
  }
  return <span aria-hidden data-testid="player-initials" className={cx("d-serif grid shrink-0 place-items-center rounded-full bg-[#efe8de] font-semibold text-[#3d3631]", className)} style={{ ...box, fontSize: size * 0.38 }}>{initials(name)}</span>;
}

/** The viewer's own standing: photograph, name, rank in this list and the rating, on forest green. */
export function PersonalCard({ you, onOpen }: { you: { row: Row; verified: boolean; total: number; unit: string }; onOpen: () => void }) {
  const kind = you.verified ? "Verified" : "Self-rated";
  return (
    <button type="button" onClick={onOpen} aria-label={`Your rating: ${you.row.figure} ${you.unit}. Rank ${you.row.rank} of ${you.total}. ${kind}. Open your rating`}
      className="d-press relative block w-full overflow-hidden rounded-2xl bg-[var(--d-green)] px-4 pb-9 pt-4 text-left text-white">
      <span className="relative z-10 flex items-center gap-3.5">
        <PlayerAvatar src={you.row.image} name={you.row.name} size={58} eager className="ring-2 ring-white/45" />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words text-[1.125rem] font-semibold leading-tight">{you.row.name}</span>
          <span className="mt-1 block text-[0.875rem] leading-snug text-white/85">Rank {you.row.rank} of {you.total} · {kind}</span>
        </span>
        <span aria-hidden className="h-14 w-px shrink-0 bg-[#d9a126]/55" />
        <span className="shrink-0 text-right">
          <span className="d-serif block text-[2.875rem] font-semibold leading-[0.9] tabular-nums">{you.row.figure}</span>
          <span className="mt-1 block text-[0.875rem] text-white/85">{you.unit}</span>
        </span>
      </span>
      <PitchArt className="pointer-events-none absolute inset-x-6 bottom-1.5 h-[30px] w-[calc(100%-3rem)] opacity-80" />
    </button>
  );
}

/** No rank to show in this list: say why, and offer the one thing that helps. Never an invented rank. */
export function PersonalPrompt({ title, body, action, onAction }: { title: string; body: string; action: string; onAction: () => void }) {
  return (
    <section aria-label="Your rating" className="relative overflow-hidden rounded-2xl bg-[var(--d-green)] px-4 pb-9 pt-4 text-white">
      <h2 className="d-serif relative z-10 text-[1.375rem] font-semibold leading-tight !text-white">{title}</h2>
      <p className="relative z-10 mt-1 text-[0.9375rem] leading-snug text-white/85">{body}</p>
      <button type="button" onClick={onAction} className="relative z-10 mt-2 inline-flex min-h-11 items-center gap-1.5 text-[1rem] font-semibold text-[#f3d58a]">{action}<ArrowIcon size={20} /></button>
      <PitchArt className="pointer-events-none absolute inset-x-6 bottom-1.5 h-[30px] w-[calc(100%-3rem)] opacity-60" />
    </section>
  );
}

/** Compact pills that scroll sideways on a narrow phone. A tab list: arrow keys move between categories. */
export function CategoryTabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }> }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [value]);
  const onKey = (e: KeyboardEvent) => {
    const i = options.findIndex((o) => o.value === value);
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? options.length - 1 : -1;
    if (next < 0 || next >= options.length) return;
    e.preventDefault();
    onChange(options[next]!.value);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>("[aria-selected=true]")?.focus());
  };
  return (
    <div ref={ref} role="tablist" aria-label="Category" onKeyDown={onKey} className="no-scrollbar -mx-4 flex gap-[5px] overflow-x-auto px-4 py-0.5">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => onChange(o.value)}
            className={cx("h-11 shrink-0 rounded-full border px-[10px] text-[0.8125rem] min-[400px]:px-3 min-[400px]:text-[0.875rem] transition-colors duration-200 motion-reduce:transition-none",
              on ? "border-[var(--d-green)] bg-[var(--d-green)] font-semibold text-white" : "border-[var(--d-line)] bg-white font-medium text-[var(--d-ink)]")}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function PodiumPlayer({ r, me, onOpen }: { r: Row; me: boolean; onOpen: (r: Row) => void }) {
  const first = r.rank === 1;
  const place = Math.min(3, Math.max(1, r.rank)) as 1 | 2 | 3;
  return (
    <button type="button" onClick={() => onOpen(r)} aria-label={`Number ${r.rank}: ${r.name}${me ? " (you)" : ""}, ${r.figure}`}
      className={cx("d-press flex min-w-0 flex-col items-center rounded-xl px-1.5 pb-3 text-center", first ? "bg-[#fbf1e4] pt-3" : "pt-1")}>
      <span className="relative grid h-8 w-full place-items-center">
        {first ? <Laurel className="absolute left-1/2 top-1/2 h-[46px] w-[70px] -translate-x-1/2 -translate-y-1/2" /> : null}
        <span className="relative"><Medal place={place} size={first ? 30 : 26} /></span>
      </span>
      <PlayerAvatar src={r.image} name={r.name} size={first ? 72 : 56} eager className={cx(first ? "mt-3 ring-2 ring-white" : "mt-1.5")} />
      <span className="mt-2 line-clamp-2 min-h-[2.5em] w-full break-words text-[0.9375rem] font-semibold leading-tight">{r.name}{me ? <span className="font-medium text-[var(--d-ink-2)]"> (You)</span> : null}</span>
      <span className={cx("d-serif mt-1 font-semibold leading-none tabular-nums text-[var(--d-green)]", first ? "text-[2rem]" : "text-[1.75rem]")}>{r.figure}</span>
    </button>
  );
}

/** Second, first, third, in one card. Shown only when at least three players are ranked. */
export function Podium({ top, meId, onOpen }: { top: Row[]; meId: string | null; onOpen: (r: Row) => void }) {
  return (
    <section aria-label="Top three" className="d-card grid grid-cols-3 items-end gap-1 p-2">
      {[top[1]!, top[0]!, top[2]!].map((r) => <PodiumPlayer key={r.id} r={r} me={r.id === meId} onOpen={onOpen} />)}
    </section>
  );
}

/** A small up or down arrow with the number of places moved since the last verified result. */
function Move({ n }: { n: number }) {
  return <span className={cx("inline-flex items-center text-[0.75rem] font-semibold tabular-nums", n > 0 ? "text-[var(--d-green)]" : "text-[#9a4d10]")}><TrendIcon up={n > 0} size={14} /><span className="sr-only">{n > 0 ? "up" : "down"} </span>{Math.abs(n)}</span>;
}

function RankRow({ r, me, meNote, invite, onOpen, onInvite }: { r: Row; me: boolean; meNote: string; invite: boolean; onOpen: (r: Row) => void; onInvite: (r: Row) => void }) {
  return (
    <li data-me={me || undefined} className={cx("flex min-h-[66px] items-center", me ? "mx-1 my-1 rounded-xl bg-[#e4f3e7] pl-2 pr-1" : "px-3")}>
      <button type="button" onClick={() => onOpen(r)} className="flex min-h-[66px] min-w-0 flex-1 items-center gap-2 text-left min-[360px]:gap-3" aria-label={`Number ${r.rank}: ${r.name}${me ? " (you)" : ""}, ${r.figure}. ${me ? meNote : r.sub}`}>
        <span className="w-7 shrink-0 text-center text-[1.0625rem] font-semibold tabular-nums text-[var(--d-ink)]">{r.rank}</span>
        <PlayerAvatar src={r.image} name={r.name} size={42} className="max-[359px]:!size-9" />
        <span className="min-w-0 flex-1">
          <span className="lb-name text-[0.96875rem] font-semibold leading-tight">{r.name}{me ? " (You)" : ""}</span>
          <span className="mt-0.5 block truncate text-[0.84375rem] text-[var(--d-ink-2)]">{me ? meNote : r.sub}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end pl-1 pr-2">
          <span className="text-[1.3125rem] font-bold leading-none tabular-nums text-[var(--d-green)]">{r.figure}</span>
          {r.movement ? <Move n={r.movement} /> : null}
        </span>
      </button>
      {invite ? (
        me ? <span aria-hidden className="w-11 shrink-0" /> : (
          <button type="button" aria-label={`Invite ${r.name}`} onClick={() => onInvite(r)} className="d-press grid size-11 shrink-0 place-items-center">
            <span className="grid h-[34px] w-[40px] place-items-center rounded-[10px] border border-[var(--d-action)]/70 bg-white text-[var(--d-action)]"><UserPlusIcon size={20} /></span>
          </button>
        )
      ) : null}
    </li>
  );
}

/** Everyone below the podium, in one card with thin dividers. The scale is named once, in the header. */
export function RankingList({ rows, meId, meNote, invite, unit, label, onOpen, onInvite }: { rows: Row[]; meId: string | null; meNote: string; invite: boolean; unit: string; label: string; onOpen: (r: Row) => void; onInvite: (r: Row) => void }) {
  return (
    <section aria-label={label} className="d-card overflow-hidden">
      <div aria-hidden className="flex h-11 items-center gap-3 border-b border-[#e8e1d9] px-3 text-[0.84375rem] font-semibold text-[var(--d-ink-2)]">
        <span className="w-7 shrink-0 text-center">Rank</span>
        <span className="min-w-0 flex-1 pl-[44px] min-[360px]:pl-[54px]">Player</span>
        <span className={cx("shrink-0", invite && "pr-11")}>{unit}</span>
      </div>
      <ol className="[&>li+li:not([data-me])]:border-t [&>li+li]:border-[#e8e1d9] [&>li[data-me]+li]:border-t-0">
        {rows.map((r) => <RankRow key={r.id} r={r} me={r.id === meId} meNote={meNote} invite={invite} onOpen={onOpen} onInvite={onInvite} />)}
      </ol>
    </section>
  );
}

/** Loading shapes the same size as the real card, podium and rows. */
export function RankingSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading rankings">
      <Skeleton className="h-[232px] !rounded-2xl" />
      <div className="mt-4 space-y-px overflow-hidden rounded-2xl">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[66px] !rounded-none" />)}</div>
    </div>
  );
}

export function EmptyCard({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-[var(--d-bronze-line)] bg-[var(--d-cream)] p-4">
      <h3 className="d-serif text-[1.3125rem] font-semibold leading-tight">{title}</h3>
      <p className="d-sub mt-1.5">{body}</p>
      {children ? <div className="mt-3 flex flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}
