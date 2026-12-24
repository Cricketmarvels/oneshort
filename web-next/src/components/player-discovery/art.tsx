/**
 * Line icons and the empty-state drawing for Find players. Same stroke weight and 24px grid as the rest of the
 * redesigned screens; the cricket role icons themselves are the shared ones from components/matches/art.
 */
import type { ReactNode, SVGProps } from "react";

import { AllRounderIcon, BallIcon, BatIcon, GlovesIcon } from "@/components/matches/art";

type P = SVGProps<SVGSVGElement> & { size?: number };
const Svg = ({ size = 24, children, ...p }: P & { children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...p}>{children}</svg>
);

export const BoltIcon = (p: P) => <Svg {...p}><path d="M13.2 3 5.5 13.2h5.3L10 21l8.5-11h-5.6L13.2 3Z" /></Svg>;
export const PlayerSearchIcon = (p: P) => <Svg {...p}><circle cx="9.5" cy="8" r="3.4" /><path d="M3.5 19.5c.5-3.3 2.8-5.2 6-5.2 1 0 1.900.2 2.700.5" /><circle cx="16.6" cy="16.2" r="2.7" /><path d="m18.600 18.200 2 2" /></Svg>;
export const HelpIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M9.6 9.6a2.4 2.4 0 1 1 3.500 2.100c-.7.4-1.100.9-1.100 1.700" /><path d="M12 16.600v.1" /></Svg>;
export const CloseSmallIcon = (p: P) => <Svg {...p}><path d="m7 7 10 10M17 7 7 17" /></Svg>;
export const MinusIcon = (p: P) => <Svg {...p}><path d="M6 12h12" /></Svg>;
export const TeamIcon = (p: P) => <Svg {...p}><circle cx="12" cy="8" r="2.800" /><path d="M7.200 18.500c.4-2.700 2.200-4.300 4.800-4.300s4.400 1.600 4.800 4.300" /><circle cx="5.300" cy="10" r="2" /><path d="M2.500 17c.2-1.700 1.200-2.800 2.800-3" /><circle cx="18.700" cy="10" r="2" /><path d="M21.500 17c-.2-1.700-1.200-2.800-2.800-3" /></Svg>;
export const ChevronRightSmallIcon = (p: P) => <Svg {...p}><path d="m9.500 6 6 6-6 6" /></Svg>;

/** One icon per cricket role, used by the role filter and the role chips. */
export const ROLE_ART: Record<string, (p: { size?: number }) => ReactNode> = { batsman: BatIcon, bowler: BallIcon, wicketkeeper: GlovesIcon, all_rounder: AllRounderIcon };

/** Stumps, bat and ball inside a dotted search circle with a map pin: nobody found in this area. */
export function CricketSearchIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 200" className={className} fill="none" stroke="#874713" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {/* the search radius */}
      <path d="M178 46a88 88 0 1 0 22 52" strokeWidth="1.6" strokeDasharray="5 8" opacity="0.75" />
      {/* map pin */}
      <path d="M193 62s13-11.500 13-22.500a13 13 0 0 0-26 0C180 50.500 193 62 193 62Z" strokeWidth="2.2" fill="#fbf2e8" />
      <circle cx="193" cy="39.500" r="4.600" strokeWidth="2.200" />
      {/* ground line */}
      <path d="M52 170h136" strokeWidth="2" />
      <path d="M32 170h8M200 170h8" strokeWidth="2" opacity="0.5" />
      {/* three stumps and bails */}
      <g strokeWidth="2.200" fill="#fbf2e8">
        <rect x="86" y="74" width="9" height="96" rx="2.500" />
        <rect x="100" y="74" width="9" height="96" rx="2.500" />
        <rect x="114" y="74" width="9" height="96" rx="2.500" />
      </g>
      <path d="M87 70h20M103 70h20" strokeWidth="2.600" />
      {/* bat, leaning on the stumps */}
      <g transform="rotate(24 150 120)" strokeWidth="2.200">
        <rect x="145" y="50" width="8" height="34" rx="3" fill="#e9c9a6" />
        <path d="M139 84h20l1.500 74a6 6 0 0 1-6 6h-11a6 6 0 0 1-6-6l1.500-74Z" fill="#fbf2e8" />
        <path d="M149 96v56" strokeWidth="1.400" opacity="0.55" />
      </g>
      {/* ball with a seam */}
      <circle cx="176" cy="157" r="12.500" strokeWidth="2.200" fill="#fbf2e8" />
      <path d="M167 148.500 185 165.500M170.500 146 187.500 162" strokeWidth="1.400" />
    </svg>
  );
}
