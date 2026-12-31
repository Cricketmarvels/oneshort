/**
 * The landscape at the top of a profile. An uploaded photograph when the person has one; otherwise OneShort's own
 * artwork of a club ground (tree line, sight screen, mown outfield), drawn per person so two profiles without a
 * photograph do not look identical. No stock photograph is ever shown as if it were theirs.
 */
import { useLayoutEffect, useRef, useState } from "react";

import { cx } from "@/components/ui";
import { mediaUrl } from "@/lib/api";
import { claimMorph, registerHero } from "@/lib/photo-morph";

function seedOf(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10_000) / 10_000; };
}

const SKIES = [
  { top: "#d9e6ec", low: "#f3efe2", sun: "#fff6dc" }, // clear morning
  { top: "#e9e2d2", low: "#f7eedd", sun: "#ffeccb" }, // warm early light
  { top: "#d3e2e4", low: "#eef1e4", sun: "#fbf7e6" }, // soft overcast
];
const LEAVES = ["#56744a", "#64835a", "#7a9668", "#4d6a45", "#8aa474"];

/** Original ground artwork. Purely decorative. */
export function GroundArt({ seed, className }: { seed: string; className?: string }) {
  const rnd = seedOf(seed || "oneshort");
  const sky = SKIES[Math.floor(rnd() * SKIES.length)]!;
  const horizon = 118;
  const trees: Array<{ x: number; r: number; c: string; y: number }> = [];
  for (let x = -14; x < 410;) {
    const r = 17 + rnd() * 20;
    trees.push({ x, r, c: LEAVES[Math.floor(rnd() * LEAVES.length)]!, y: horizon - r * (0.72 + rnd() * 0.3) });
    x += r * (0.82 + rnd() * 0.7);
  }
  const screenX = 190 + Math.floor(rnd() * 120);
  const id = `g${Math.floor(rnd() * 1e6)}`;
  return (
    <svg viewBox="0 0 390 210" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden focusable="false">
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={sky.top} /><stop offset="1" stopColor={sky.low} /></linearGradient>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#a8bd7c" /><stop offset="1" stopColor="#86a45f" /></linearGradient>
        <radialGradient id={`${id}l`} cx="0.18" cy="0.1" r="0.9"><stop offset="0" stopColor={sky.sun} stopOpacity="0.85" /><stop offset="0.55" stopColor={sky.sun} stopOpacity="0" /></radialGradient>
        <linearGradient id={`${id}v`} x1="0" y1="0" x2="0" y2="1"><stop offset="0.55" stopColor="#30231c" stopOpacity="0" /><stop offset="1" stopColor="#30231c" stopOpacity="0.14" /></linearGradient>
      </defs>
      <rect width="390" height="210" fill={`url(#${id}s)`} />
      <rect width="390" height="210" fill={`url(#${id}l)`} />
      {/* far tree line, hazier */}
      <g opacity="0.5">{trees.map((t, i) => <ellipse key={`b${i}`} cx={t.x + 14} cy={t.y + 6} rx={t.r * 1.05} ry={t.r * 0.82} fill="#8ea583" />)}</g>
      {/* near trees with trunks */}
      {trees.map((t, i) => (
        <g key={i}>
          <rect x={t.x - 1.2} y={t.y + t.r * 0.5} width="2.4" height={horizon - t.y - t.r * 0.5 + 2} fill="#5b4a3a" opacity="0.55" />
          <ellipse cx={t.x} cy={t.y} rx={t.r} ry={t.r * 0.86} fill={t.c} />
          <ellipse cx={t.x - t.r * 0.28} cy={t.y - t.r * 0.26} rx={t.r * 0.55} ry={t.r * 0.42} fill="#ffffff" opacity="0.09" />
        </g>
      ))}
      {/* outfield, mown in bands */}
      <rect y={horizon} width="390" height={210 - horizon} fill={`url(#${id}f)`} />
      {[0, 1, 2, 3, 4].map((i) => <rect key={i} y={horizon + 6 + i * i * 3.6 + i * 9} width="390" height={5 + i * 3.4} fill="#ffffff" opacity="0.07" />)}
      {/* long morning shadows from the trees */}
      {trees.filter((_, i) => i % 2 === 0).map((t, i) => <ellipse key={`s${i}`} cx={t.x + 26} cy={horizon + 9} rx={t.r * 1.5} ry="5" fill="#2f4a2b" opacity="0.16" />)}
      {/* sight screen */}
      <g>
        <rect x={screenX + 3} y={horizon - 31} width="46" height="34" fill="#2f4a2b" opacity="0.12" />
        <rect x={screenX} y={horizon - 34} width="46" height="34" rx="1" fill="#fbfaf6" />
        <path d={`M${screenX + 4} ${horizon} v4 M${screenX + 42} ${horizon} v4`} stroke="#8d8577" strokeWidth="1.6" />
        {[1, 2, 3].map((i) => <path key={i} d={`M${screenX} ${horizon - 34 + i * 8.5} h46`} stroke="#e4dfd3" strokeWidth="0.7" />)}
      </g>
      {/* the pitch, a pale strip with stumps at the far end */}
      <path d="M150 210 L182 139 L208 139 L246 210 Z" fill="#d9cba3" opacity="0.72" />
      <path d="M190.500 139 v-7 M195 139 v-7 M199.500 139 v-7" stroke="#f6f2e6" strokeWidth="1.1" strokeLinecap="round" />
      <rect width="390" height="210" fill={`url(#${id}v)`} />
    </svg>
  );
}

/** Photograph or artwork, edge to edge. The photograph fades in over the artwork so nothing jumps. */
export function ProfileCover({ src, seed, className }: { src?: string | null; seed: string; className?: string }) {
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");
  const url = mediaUrl(src);
  return (
    <div className={cx("relative overflow-hidden bg-surface-2", className)}>
      <GroundArt seed={seed} className="absolute inset-0 size-full" />
      {url && state !== "failed" ? (
        <img src={url} alt="" decoding="async" fetchPriority="high" onLoad={() => setState("ok")} onError={() => setState("failed")}
          className={cx("absolute inset-0 size-full object-cover transition-opacity duration-500", state === "ok" ? "opacity-100" : "opacity-0")} />
      ) : null}
    </div>
  );
}

/** Circular portrait with an ivory ring; initials when there is no photograph (or it fails to load). */
export function ProfileAvatar({ src, name, size = 100, className, morphId }: { src?: string | null; name: string; size?: number; className?: string; morphId?: string }) {
  const [failed, setFailed] = useState(false);
  const url = mediaUrl(src);
  // motion trial, shared photo: a photograph tapped in a list lands here, and leaves from here on the way back
  const box = useRef<HTMLSpanElement>(null);
  const shown = !!url && !failed;
  useLayoutEffect(() => {
    const el = box.current;
    if (!morphId || !el) return;
    const img = el.querySelector("img");
    const undo = claimMorph(morphId, "in", img, { final: true });
    const off = img ? registerHero(morphId, el) : () => undefined;
    return () => { undo(); off(); };
  }, [morphId, shown]);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
  return (
    <span ref={box} className={cx("relative block shrink-0 rounded-full bg-bg p-1 shadow-[0_6px_18px_-10px_rgb(48_35_28/0.5)]", className)} style={{ width: size, height: size }}>
      {url && !failed ? (
        <img src={url} alt={`${name}'s photograph`} width={size - 8} height={size - 8} decoding="async" onError={() => setFailed(true)} className="p-fade size-full rounded-full object-cover" />
      ) : (
        <span role="img" aria-label={name} className="grid size-full place-items-center rounded-full bg-accent-soft font-serif font-semibold text-accent-deep" style={{ fontSize: size * 0.36 }}>{initials}</span>
      )}
    </span>
  );
}
