/**
 * Line icons for the match screens: the four cricket roles (original drawings) and a few interface icons.
 * Same 24px grid and 1.75px round stroke as the dashboard and fee icons.
 */
import type { ReactNode, SVGProps } from "react";

type P = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: number };

function Svg({ size = 22, children, ...rest }: P & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" {...rest}>
      {children}
    </svg>
  );
}

/** Batter: a cricket bat, blade down to the left. */
export const BatIcon = (p: P) => (
  <Svg {...p}><g transform="rotate(45 12 12)"><rect x="9.6" y="7.6" width="4.8" height="14.4" rx="1.7" /><path d="M12 7.600V1.800" /><path d="M10.900 3.800h2.200" /></g></Svg>
);
/** Bowler: a ball with its seam. */
export const BallIcon = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="8.2" /><path d="M6.600 5.900c3.500 3.500 3.500 8.700 0 12.200" /><path d="M9.200 4.300c3.700 4.400 3.700 11 0 15.400" /><path d="M8.600 8.300l1.500-.6M9.100 11.700l1.600-.2M8.900 15.200l1.600.3" /></Svg>
);
/** Wicketkeeper: a pair of gloves. */
export const GlovesIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3.800 20.500v-3.200l-1.300-4.100a1.200 1.200 0 0 1 2.200-.8l.6 1.400V7.200a1.100 1.100 0 0 1 2.200 0V6a1.100 1.100 0 0 1 2.200 0v1.200a1.100 1.100 0 0 1 2.100 0v9.600l-.9 3.700Z" />
    <path d="M7.500 7.200v4.300M9.700 7.200v4.300M3.800 18h7.300" />
    <path d="M20.200 20.500v-3.200l1.300-4.100a1.200 1.200 0 0 0-2.200-.8l-.6 1.400V7.200a1.100 1.100 0 0 0-2.200 0V6a1.100 1.100 0 0 0-2.100 0" />
    <path d="M16.500 7.200v4.300M20.200 18h-5.800M14.200 20.500h6" />
  </Svg>
);
/** All-rounder: bat and ball together. */
export const AllRounderIcon = (p: P) => (
  <Svg {...p}><g transform="rotate(45 10.500 12)"><rect x="8.4" y="7.4" width="4.200" height="13.200" rx="1.500" /><path d="M10.500 7.400V2.400" /></g><circle cx="18.300" cy="17.300" r="3.200" /><path d="M16.300 15c1.300 1.400 1.300 3.300 0 4.600" /></Svg>
);

export const ShareOutIcon = (p: P) => <Svg {...p}><path d="M12 14.500V3.500" /><path d="m7.800 7.500 4.200-4 4.200 4" /><path d="M6.500 11H6a1.500 1.500 0 0 0-1.500 1.500v6.500A1.500 1.500 0 0 0 6 20.500h12a1.500 1.500 0 0 0 1.500-1.500v-6.500A1.500 1.500 0 0 0 18 11h-.5" /></Svg>;
export const ArrowUpRightIcon = (p: P) => <Svg {...p}><path d="M7 17 17 7" /><path d="M8.500 7H17v8.500" /></Svg>;
export const CalendarPlusIcon = (p: P) => <Svg {...p}><rect x="4" y="5.500" width="16" height="14.500" rx="2.500" /><path d="M4 10h16M8.500 3.500v4M15.500 3.500v4M12 12.800v4.400M9.800 15h4.400" /></Svg>;
export const UserSearchIcon = (p: P) => <Svg {...p}><circle cx="10" cy="8" r="3.500" /><path d="M3.500 19.500c.5-3.300 3-5.300 6.500-5.300 1 0 1.900.2 2.700.5" /><circle cx="17" cy="16.500" r="2.800" /><path d="m19.100 18.600 2 2" /></Svg>;
export const QuestionIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.500" /><path d="M9.700 9.700a2.400 2.400 0 1 1 3.400 2.200c-.7.400-1.100.9-1.100 1.700" /><path d="M12 16.400v.1" /></Svg>;
export const CircleXIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.500" /><path d="m9.300 9.300 5.400 5.400M14.700 9.300l-5.400 5.400" /></Svg>;
export const LockIcon = (p: P) => <Svg {...p}><rect x="5.500" y="10.500" width="13" height="9.500" rx="2" /><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500" /></Svg>;
export const MoreIcon = (p: P) => <Svg {...p}><path d="M12 5.500v.1M12 12v.1M12 18.500v.1" strokeWidth={2.600} /></Svg>;
export const LinkIcon = (p: P) => <Svg {...p}><path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1" /><path d="M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1" /></Svg>;
export const PencilIcon = (p: P) => <Svg {...p}><path d="M4.500 19.500 5.400 16 16 5.400a1.800 1.800 0 0 1 2.600 2.600L8 18.600Z" /><path d="m14.500 7 2.500 2.500" /></Svg>;
