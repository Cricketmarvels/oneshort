/**
 * Line icons for the profile experience, drawn for OneShort on a 24px grid with one 1.6px round stroke so they sit
 * together optically. The cricket ones (ball, bat, gloves, stumps) have no equivalent in the general icon font.
 */
import type { ReactNode, SVGProps } from "react";

type P = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: number };

function Svg({ size = 24, children, ...rest }: P & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" {...rest}>
      {children}
    </svg>
  );
}

export const BackIcon = (p: P) => <Svg {...p}><path d="M19 12H5" /><path d="m11 6-6 6 6 6" /></Svg>;
export const ChevronIcon = (p: P) => <Svg {...p}><path d="m9 5 7 7-7 7" /></Svg>;
export const ShareIcon = (p: P) => <Svg {...p}><circle cx="17.5" cy="5.5" r="2.5" /><circle cx="6.5" cy="12" r="2.5" /><circle cx="17.5" cy="18.5" r="2.5" /><path d="m8.7 10.7 6.6-3.9" /><path d="m8.7 13.3 6.6 3.9" /></Svg>;
export const PinIcon = (p: P) => <Svg {...p}><path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 1 0-13 0c0 5.4 6.5 11 6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></Svg>;
export const ExternalIcon = (p: P) => <Svg {...p}><path d="M13 5h6v6" /><path d="M19 5 10.5 13.5" /><path d="M17 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V9a1.5 1.5 0 0 1 1.5-1.5H10" /></Svg>;
export const EditIcon = (p: P) => <Svg {...p}><path d="M4.5 19.5h3.2L18.6 8.6a2 2 0 0 0 0-2.8l-.4-.4a2 2 0 0 0-2.8 0L4.5 16.3v3.2Z" /><path d="m13.8 7 3.2 3.2" /></Svg>;
export const CameraIcon = (p: P) => <Svg {...p}><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h1.8l1.2-2h7l1.2 2h1.8A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-9Z" /><circle cx="12" cy="13" r="3.2" /></Svg>;
export const CalendarIcon = (p: P) => <Svg {...p}><rect x="4" y="5.5" width="16" height="14.5" rx="2.5" /><path d="M4 10h16" /><path d="M8.5 3.5v4" /><path d="M15.5 3.5v4" /></Svg>;
export const ClockIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Svg>;
export const CheckIcon = (p: P) => <Svg {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>;
export const InfoIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5" /><path d="M12 7.8v.2" /></Svg>;
export const SwapIcon = (p: P) => <Svg {...p}><path d="M7 7h12" /><path d="m15.5 3.5 3.5 3.5-3.5 3.5" /><path d="M17 17H5" /><path d="m8.5 13.5-3.5 3.5 3.5 3.5" /></Svg>;
export const SendIcon = (p: P) => <Svg {...p}><path d="M20.5 3.5 10 14" /><path d="M20.5 3.5 14 20.5l-4-6.5-6.5-4 17-6.500Z" /></Svg>;
export const SearchIcon = (p: P) => <Svg {...p}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></Svg>;
export const UsersIcon = (p: P) => <Svg {...p}><circle cx="9" cy="8.5" r="3.2" /><path d="M3 19.5c.4-3.3 2.9-5.3 6-5.300s5.6 2 6 5.3" /><path d="M15.5 5.600a3.2 3.2 0 0 1 0 5.8" /><path d="M17.5 14.600c1.9.7 3.2 2.4 3.5 4.9" /></Svg>;
export const DownloadIcon = (p: P) => <Svg {...p}><path d="M12 4v11" /><path d="m7.5 11 4.5 4.5 4.5-4.5" /><path d="M5 19.500h14" /></Svg>;
export const LinkIcon = (p: P) => <Svg {...p}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.700l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.700l1-1" /></Svg>;
export const FlagIcon = (p: P) => <Svg {...p}><path d="M5.5 21V4" /><path d="M5.5 5h11.500l-2 4 2 4H5.5" /></Svg>;
export const PlusIcon = (p: P) => <Svg {...p}><path d="M12 5v14" /><path d="M5 12h14" /></Svg>;

/** A cricket ball: the seam runs across with its stitches either side. */
export const BallIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <g transform="rotate(45 12 12)">
      <path d="M10.2 3.7v16.6M13.8 3.7v16.6" />
      <path d="M10.2 7h3.6M10.2 9.5h3.6M10.2 12h3.6M10.2 14.5h3.6M10.2 17h3.6" strokeWidth={1} />
    </g>
  </Svg>
);
/** A bat leaning across the tile, ball at its toe. */
export const BatIcon = (p: P) => (
  <Svg {...p}>
    <path d="m19.8 4.2-3.6 3.6" />
    <path d="M16.9 7.1 6.4 17.600a1.7 1.7 0 0 1-2.4 0l-.6-.6a1.7 1.7 0 0 1 0-2.400L13.9 4.100a1 1 0 0 1 1.4 0l1.6 1.600a1 1 0 0 1 0 1.400Z" />
    <circle cx="18" cy="17.5" r="2.2" />
  </Svg>
);
/** Wicketkeeping gloves, palm out. */
export const GlovesIcon = (p: P) => (
  <Svg {...p}>
    <path d="M7 13V6.500a1.5 1.5 0 0 1 3 0V5a1.5 1.5 0 0 1 3 0v1.500a1.5 1.5 0 0 1 3 0V13" />
    <path d="M16 10.500a1.5 1.5 0 0 1 3 0V15a5.5 5.5 0 0 1-5.5 5.500h-1A5.5 5.5 0 0 1 7 15v-2" />
    <path d="M8.5 20.200v1.300h9v-1.8" />
  </Svg>
);
/** Bat and ball together: the all-rounder. */
export const AllRounderIcon = (p: P) => (
  <Svg {...p}>
    <path d="m14.5 3.5-2.8 2.8" />
    <path d="M12.4 5.6 4.8 13.200a1.6 1.6 0 0 0 0 2.300l.7.700a1.6 1.6 0 0 0 2.3 0l7.6-7.6" />
    <circle cx="16.5" cy="15.5" r="4.5" />
    <path d="M14 11.800c1.3 2.3 1.3 5.1 0 7.4" strokeWidth={1.2} />
  </Svg>
);
/** Three stumps with bails: a match. */
export const StumpsIcon = (p: P) => <Svg {...p}><path d="M7 7.500V20M12 7.500V20M17 7.500V20" /><path d="M6 5.200h5M13 5.200h5" /><path d="M4.5 20h15" /></Svg>;
/** A shield with a band across: a team. */
export const ShieldIcon = (p: P) => <Svg {...p}><path d="M12 3.2 5 5.700v5.600c0 4.4 2.9 7.9 7 9.5 4.1-1.6 7-5.1 7-9.500V5.700l-7-2.500Z" /><path d="M8.5 11.500h7" /></Svg>;
/** The captain's armband: a C in a ring. */
export const CaptainIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M14.8 9.600a3.4 3.4 0 1 0 0 4.8" /></Svg>;
/** Three bars rising: statistics. */
export const StatsIcon = (p: P) => <Svg {...p}><path d="M6 20v-6M12 20V8M18 20V4" /></Svg>;
/** A rosette tick: verified. */
export const VerifiedIcon = (p: P) => <Svg {...p}><path d="m12 3 2.3 1.7 2.9-.100.8 2.8 2.3 1.7-1 2.7 1 2.7-2.3 1.7-.800 2.8-2.9-.100L12 21l-2.3-1.7-2.9.100-.800-2.8-2.3-1.7 1-2.7-1-2.700L6 7.400l.800-2.8 2.9.100L12 3Z" /><path d="m8.8 12.2 2.2 2.2 4.2-4.4" /></Svg>;
/** An envelope: invitations. */
export const InviteIcon = (p: P) => <Svg {...p}><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="m4.5 7.5 7.5 5.5 7.5-5.5" /></Svg>;

export const ROLE_SVG: Record<string, (p: P) => ReactNode> = { batsman: BatIcon, bowler: BallIcon, wicketkeeper: GlovesIcon, all_rounder: AllRounderIcon };
