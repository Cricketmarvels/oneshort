/**
 * The cards at the top of both home screens (Captain hub and Player), one set of parts for both:
 * `FindPlayerCard` (the full-width first card), `StatCard` (a half-width figure card), `WideStatCard` (the
 * full-width money row) and `HomeGrid` (the two-column grid that holds them).
 * Each card is one navigation target. Nothing here fetches, asks for location or sends anything.
 */
import type { ReactNode } from "react";
import { Link } from "react-router";

import { Item, Stagger } from "@/components/motion";
import { Icon, Skeleton } from "@/components/ui";

/** What one figure card says. `state` is set while its own data is unknown, so no figure is guessed. */
export type Stat = { label: string; value: string; sub: string; action: string; to: string; alert?: boolean; state?: "loading" | "error" };

/** The search range Find a player offers (its Radius tabs run from the first to the last of these). */
const FIND_PLAYER_KM = [5, 10, 15, 20] as const;
const RANGE = `${FIND_PLAYER_KM[0]}–${FIND_PLAYER_KM[FIND_PLAYER_KM.length - 1]}\u00a0km`;

const press = "transition-[transform,background-color] duration-150 active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100";
const label = "flex items-center gap-1.5 text-[0.78rem] font-semibold uppercase leading-tight tracking-[0.16em] text-muted";
const figure = "block text-[1.75rem] font-medium leading-[1.08] tracking-[-0.01em] text-ink tabular [overflow-wrap:anywhere]";
const note = "block text-[1rem] leading-snug text-ink-2";
const action = "flex min-h-11 items-center justify-between gap-2 text-[1.125rem] font-semibold leading-tight text-accent-deep";

/** Two equal columns; one column when the text is too large for two (very narrow screens, 200% text). */
export function HomeGrid({ children }: { children: ReactNode }) {
  // sizes are measured against this box in rem, so larger text (not only a narrower screen) stacks the cards
  return <div className="@container mt-4"><Stagger className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 @max-[17.5rem]:grid-cols-1">{children}</Stagger></div>;
}

/** A small engraved cricket ball in flight. Decoration only. */
function BallArt() {
  return (
    <svg viewBox="10 8 122 104" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true" focusable="false"
      className="pointer-events-none h-[84px] w-[92px] shrink-0 self-center text-[#ab7647] @max-[20rem]:absolute @max-[20rem]:bottom-5 @max-[20rem]:right-4 @max-[20rem]:h-[50px] @max-[20rem]:w-[55px] @max-[17.5rem]:hidden">
      {/* trail */}
      <path d="M92 38 L124 20" strokeWidth="1.2" />
      <path d="M100 52 L129 39" strokeWidth="1.2" opacity="0.75" />
      <path d="M82 27 L106 11" strokeWidth="1.2" opacity="0.55" />
      {/* ball */}
      <circle cx="50" cy="68" r="33" strokeWidth="1.4" />
      {/* seam: two curved lines with stitches across them */}
      <path d="M27 44 C44 56 58 76 62 99" strokeWidth="1.1" />
      <path d="M37 37 C55 50 69 70 73 92" strokeWidth="1.1" />
      <g strokeWidth="0.9" opacity="0.85">
        <path d="M30 51 l-5 3 M36 57 l-5 4 M42 64 l-6 4 M47 72 l-6 3 M51 80 l-6 3 M55 89 l-6 2" />
        <path d="M45 39 l5 -3 M52 46 l5 -4 M58 54 l6 -4 M63 62 l6 -3 M67 71 l6 -3 M70 80 l6 -2" />
      </g>
      {/* engraved shading on the far side */}
      <path d="M22 80 C28 92 38 99 50 101" strokeWidth="0.8" opacity="0.5" />
      <path d="M19 70 C20 76 22 81 25 86" strokeWidth="0.8" opacity="0.35" />
    </svg>
  );
}

/**
 * The first card on both dashboards: Find a player. The whole card is one link; the pill is only its visual cue.
 * `line` replaces the range sentence when there is something more exact to say (a squad that is short).
 */
export function FindPlayerCard({ to, line }: { to: string; line?: string }) {
  const says = line ?? `Available players within ${RANGE}`;
  return (
    <Item className="col-span-full min-w-0">
      <Link to={to} aria-label={`Find a player: ${says}`} data-home-card="find-player"
        className={`relative flex min-h-[176px] items-stretch gap-2 rounded-card border border-[#ab7647] bg-[#fbf1e3] p-5 text-left ${press} focus-visible:outline-offset-4`}>
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <span className="text-[0.8125rem] font-semibold uppercase leading-tight tracking-[0.18em] text-[#784519]">One Short?</span>
          <span role="heading" aria-level={2} className="mt-2 block text-[clamp(2.25rem,9.6vw,2.625rem)] font-medium leading-[1.04] tracking-[-0.015em] text-ink">Find a player</span>
          <span className="mt-2 block text-[1rem] leading-snug text-ink-2">{says}</span>
          <span className="mt-auto pt-4">
            <span className="inline-flex min-h-11 items-center gap-3 rounded-full bg-[#784519] px-5 text-[1.125rem] font-semibold leading-tight text-white">
              Find a player<Icon name="arrow_forward" size={20} />
            </span>
          </span>
        </span>
        <BallArt />
      </Link>
    </Item>
  );
}

function Label({ s }: { s: Stat }) {
  return <span className={label}>{s.alert && !s.state ? <span className="size-1.5 shrink-0 rounded-full bg-dot" /> : null}<span>{s.label}</span></span>;
}

function Figure({ s }: { s: Stat }) {
  if (s.state === "loading") return <><Skeleton className="mt-2 h-8 w-24" /><span data-sub className={`mt-2 ${note}`}>{"\u00a0"}</span></>;
  if (s.state === "error") return <><span data-figure className={`mt-2 ${figure}`}>Not loaded</span><span data-sub className={`mt-2 ${note}`}>Check your connection and try again</span></>;
  return <><span data-figure className={`mt-2 ${figure}`}>{s.value}</span><span data-sub className={`mt-2 ${note}`}>{s.sub}</span></>;
}

const spoken = (s: Stat) => s.state === "loading" ? `${s.label}: loading. ${s.action}` : s.state === "error" ? `${s.label}: not loaded. ${s.action}` : `${s.label}: ${s.value}. ${s.sub}. ${s.action}`;

/** Half-width card: label, figure, one note, then a ruled footer with the action. Footers line up across a row. */
export function StatCard({ s }: { s: Stat }) {
  return (
    <Item className="min-w-0">
      <Link to={s.to} aria-label={spoken(s)} data-home-card="stat" aria-busy={s.state === "loading" || undefined}
        className={`flex h-full min-h-[168px] w-full flex-col rounded-card bg-surface p-4 text-left hairline active:bg-surface-2 ${press}`}>
        <Label s={s} />
        <Figure s={s} />
        <span className={`mt-auto ${action}`}><span className="mt-3 flex w-full items-center justify-between gap-2 border-t border-line pt-2"><span>{s.action}</span><Icon name="arrow_forward" size={18} className="shrink-0 text-accent" /></span></span>
      </Link>
    </Item>
  );
}

/** Full-width compact row: label, figure and note on the left, the action on the right (below when it can't fit). */
export function WideStatCard({ s }: { s: Stat }) {
  return (
    <Item className="col-span-full min-w-0">
      <Link to={s.to} aria-label={spoken(s)} data-home-card="wide" aria-busy={s.state === "loading" || undefined}
        className={`flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-card bg-surface p-4 text-left hairline active:bg-surface-2 ${press}`}>
        <span className="flex min-w-0 flex-col"><Label s={s} /><Figure s={s} /></span>
        <span className={`${action} shrink-0`}><span>{s.action}</span><Icon name="arrow_forward" size={18} className="shrink-0 text-accent" /></span>
      </Link>
    </Item>
  );
}
