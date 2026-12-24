/**
 * Team artwork drawn for OneShort: the shield a team gets until it uploads a logo, the bat-and-stumps drawing for
 * "No results here yet", and a few line icons on the same 24px grid as the other screens. Nothing here is a
 * user upload; uploaded logos are always shown as ordinary images.
 */
import { useState, type ReactNode, type SVGProps } from "react";

import { cx } from "@/components/ui";
import { mediaUrl } from "@/lib/api";

type P = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: number };
function Svg({ size = 22, children, ...rest }: P & { children: ReactNode }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" {...rest}>{children}</svg>;
}
export const ShieldCheckIcon = (p: P) => <Svg {...p}><path d="M12 3 5 5.600v5.600c0 4.400 2.900 7.900 7 9.300 4.100-1.400 7-4.900 7-9.300V5.600Z" /><path d="m8.900 11.900 2.200 2.200 4-4.300" /></Svg>;
export const UserPlusIcon = (p: P) => <Svg {...p}><circle cx="10" cy="8.5" r="3.4" /><path d="M3.500 19.500c.6-3.500 3.200-5.300 6.500-5.300 1.500 0 2.800.4 3.900 1.100" /><path d="M18 14.500v6M15 17.500h6" /></Svg>;
export const CameraIcon = (p: P) => <Svg {...p}><path d="M4 8.500A1.500 1.500 0 0 1 5.500 7h2l1.300-2h6.400l1.300 2h2A1.500 1.500 0 0 1 20 8.500v9a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 17.500Z" /><circle cx="12" cy="13" r="3.300" /></Svg>;
export const InfoIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.500" /><path d="M12 11v5" /><path d="M12 7.800v.2" /></Svg>;
export const ExternalIcon = (p: P) => <Svg {...p}><path d="M10 5H6.500A1.500 1.500 0 0 0 5 6.500v11A1.500 1.500 0 0 0 6.500 19h11a1.500 1.500 0 0 0 1.500-1.500V14" /><path d="M13.500 4.500h6v6" /><path d="m19.500 4.500-8 8" /></Svg>;
export const LeaveIcon = (p: P) => <Svg {...p}><path d="M10 4.500H6.500A1.500 1.500 0 0 0 5 6v12a1.500 1.500 0 0 0 1.500 1.500H10" /><path d="M14.500 8 19 12l-4.500 4" /><path d="M19 12H9.500" /></Svg>;
/** Small ball with a seam, for the "Friendly · T20" line. */
export const SeamBallIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.200" /><path d="M6.300 17.700 17.700 6.300" /><path d="m8.300 13.100 2.600 2.600M10.700 10.700l2.600 2.600M13.100 8.300l2.600 2.600" /></Svg>;

/** Up to two initials: "Runpaisa.com" → R, "Noida Knights" → NK. The same name always gives the same letters. */
export function teamInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  const first = (w: string) => (w.match(/[\p{L}\p{N}]/u)?.[0] ?? "").toUpperCase();
  return (words.length > 1 ? first(words[0]!) + first(words[1]!) : first(words[0] ?? "")) || "T";
}

/** The shield a team wears until it has a logo: ivory, a fine bronze outline, dark green letters. */
export function TeamShield({ name, size = 72, className }: { name: string; size?: number; className?: string }) {
  const letters = teamInitials(name);
  return (
    <svg data-testid="team-shield" width={size} height={size} viewBox="0 0 72 72" aria-hidden focusable="false" className={cx("shrink-0", className)}>
      <path d="M36 3.500 61 11v22.500C61 50.500 50 61.500 36 68.500 22 61.500 11 50.500 11 33.500V11Z" fill="#fbf5ea" stroke="#b8894f" strokeWidth="2.600" strokeLinejoin="round" />
      <path d="M36 9 56 15v18.500c0 13.500-8.600 22.600-20 28.800-11.400-6.200-20-15.300-20-28.800V15Z" fill="none" stroke="#b8894f" strokeOpacity="0.45" strokeWidth="1" strokeLinejoin="round" />
      <text x="36" y={letters.length > 1 ? 43 : 46} textAnchor="middle" fontFamily="var(--font-serif), Georgia, serif" fontWeight="600" fontSize={letters.length > 1 ? 22 : 30} fill="#0f3f2a">{letters}</text>
    </svg>
  );
}

/**
 * A team's badge wherever a team appears. An uploaded logo is shown whole (never cropped) on a light tile;
 * without one, or if it fails to load, the team gets its shield.
 */
export function TeamLogo({ team, size = 48, className }: { team: { team_name: string; logo?: string | null }; size?: number; className?: string }) {
  const url = mediaUrl(team.logo);
  const [broken, setBroken] = useState<string | null>(null);
  if (url && broken !== url) {
    return <img data-testid="team-logo" src={url} alt="" width={size} height={size} decoding="async" onError={() => setBroken(url)}
      className={cx("shrink-0 bg-white object-contain", className)} style={{ width: size, height: size, borderRadius: Math.round(size * 0.22), boxShadow: "inset 0 0 0 1px rgb(0 0 0 / 0.08)" }} />;
  }
  return <TeamShield name={team.team_name} size={size} className={className} />;
}

/** "No results here yet": a bat leaning on the stumps, with a little grass. Decoration only. */
export function BatAndStumps({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 132 96" className={className} fill="none" stroke="#9a5a22" strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      <path d="M6 86h120" strokeOpacity="0.55" />
      <path d="M14 86c2-5 3-7 4-10M20 86c0-4 1-6 3-9M104 86c1-4 3-6 5-8M112 86c0-3 2-6 4-8M58 86c1-3 2-4 3-6" strokeOpacity="0.7" />
      <rect x="40" y="30" width="7" height="56" rx="2.500" />
      <rect x="52" y="30" width="7" height="56" rx="2.500" />
      <rect x="64" y="30" width="7" height="56" rx="2.500" />
      <path d="M41 28.500h11.500M58.500 28.500H70" strokeWidth="2.400" />
      <g transform="rotate(24 96 50)">
        <rect x="88" y="34" width="14" height="50" rx="4" fill="#fbf2e8" />
        <path d="M95 34V12" strokeWidth="3.600" />
        <path d="M92 16h6M92 21h6" />
        <path d="M95 44v32" strokeOpacity="0.45" />
      </g>
    </svg>
  );
}
