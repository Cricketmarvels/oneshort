/**
 * Line art and icons for Rankings: the cricket pitch on the personal card, the three medals and the laurel.
 * All original, all decoration (hidden from screen readers), all inline SVG so nothing extra is downloaded.
 */
import type { SVGProps } from "react";

type P = { size?: number; className?: string };
const Svg = ({ size = 22, className, children, ...rest }: P & SVGProps<SVGSVGElement>) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={className} {...rest}>{children}</svg>
);
export const SlidersIcon = (p: P) => <Svg {...p}><path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h9M17 17h3" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="15" cy="17" r="2" /></Svg>;
export const InfoIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5" /><path d="M12 7.8v.2" /></Svg>;
export const UserPlusIcon = (p: P) => <Svg {...p}><circle cx="10" cy="8.5" r="3.3" /><path d="M3.8 19c.6-3.1 3.1-5 6.2-5 1.5 0 2.900.5 4 1.300" /><path d="M18 13.500v5M15.500 16h5" /></Svg>;
export const CloseIcon = (p: P) => <Svg {...p}><path d="m6.500 6.500 11 11M17.500 6.500l-11 11" /></Svg>;
export const TrendIcon = ({ up, ...p }: P & { up: boolean }) => <Svg {...p}><path d={up ? "m6 14 6-6 6 6" : "m6 10 6 6 6-6"} /></Svg>;

/** A pitch seen from the side of the ground: crease lines running away, a wicket at each end. Thin gold lines. */
export function PitchArt({ className }: { className?: string }) {
  const wicket = (x: number) => (
    <g>
      <path d={`M${x - 4} 6v15M${x} 6v15M${x + 4} 6v15`} />
      <path d={`M${x - 5} 5.500h10`} />
    </g>
  );
  return (
    <svg viewBox="0 0 320 34" fill="none" stroke="#d9a126" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false" className={className}>
      <path d="M38 31 108 21h104l70 10" opacity="0.9" />
      <path d="M22 31h276" opacity="0.55" />
      <path d="M96 23h128" opacity="0.55" />
      {wicket(112)}
      {wicket(208)}
    </svg>
  );
}

const MEDAL = { 1: ["#d9a126", "#b8860f", "#f3d58a"], 2: ["#92969b", "#777b80", "#d5d8db"], 3: ["#b46b38", "#93532a", "#e3b594"] } as const;
/** Gold, silver or bronze disc with the place on it. Used for the top three only. */
export function Medal({ place, size = 28 }: { place: 1 | 2 | 3; size?: number }) {
  const [fill, edge, shine] = MEDAL[place];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <circle cx="16" cy="16" r="15" fill={fill} stroke={edge} strokeWidth="1" />
      <circle cx="16" cy="16" r="11.500" fill="none" stroke={shine} strokeWidth="0.9" opacity="0.8" />
      <text x="16" y="21.400" textAnchor="middle" fontFamily="var(--font-serif)" fontWeight="700" fontSize="15.500" fill="#fff">{place}</text>
    </svg>
  );
}

/** Two small laurel branches that curve round the gold medal, one each side. */
export function Laurel({ className }: { className?: string }) {
  const side = (flip: boolean) => [112, 142, 172, 202].map((deg) => {
    const t = (deg * Math.PI) / 180;
    const x0 = 38 + 24 * Math.cos(t), y = 20 + 24 * Math.sin(t);
    const x = flip ? 76 - x0 : x0;
    const turn = flip ? -(deg + 90 + 28) : deg + 90 + 28;
    return <ellipse key={`${flip}${deg}`} cx={x} cy={y} rx="4.4" ry="1.7" transform={`rotate(${turn} ${x} ${y})`} />;
  });
  return <svg viewBox="0 -4 76 50" fill="#d9a126" aria-hidden="true" focusable="false" className={className}>{side(false)}{side(true)}</svg>;
}
