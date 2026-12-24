/**
 * Line icons for the home dashboards: one 24px grid, one 1.75px round stroke, colour from the text. The general
 * ones follow the usual outline shapes; the bat-and-ball is drawn for OneShort.
 */
import type { ReactNode, SVGProps } from "react";

type P = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: number };

function Svg({ size = 24, children, ...rest }: P & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" {...rest}>
      {children}
    </svg>
  );
}

export const BellIcon = (p: P) => <Svg {...p}><path d="M6 10a6 6 0 0 1 12 0c0 4.5 1.6 6 2 6.5H4c.4-.5 2-2 2-6.5Z" /><path d="M10 19.5a2.1 2.1 0 0 0 4 0" /></Svg>;
export const PinIcon = (p: P) => <Svg {...p}><path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 0 0-13 0c0 5.4 6.5 11 6.5 11Z" /><circle cx="12" cy="10" r="2.4" /></Svg>;
export const ChevronDownIcon = (p: P) => <Svg {...p}><path d="m6 9.5 6 6 6-6" /></Svg>;
export const ArrowIcon = (p: P) => <Svg {...p}><path d="M4.5 12h15" /><path d="m13.5 6 6 6-6 6" /></Svg>;
export const PlusIcon = (p: P) => <Svg {...p}><path d="M12 5v14" /><path d="M5 12h14" /></Svg>;
export const ShieldIcon = (p: P) => <Svg {...p}><path d="M12 3 5 5.6v5.6c0 4.4 2.9 7.9 7 9.3 4.1-1.4 7-4.9 7-9.3V5.6Z" /><circle cx="12" cy="10.4" r="2.1" /><path d="M8.6 16.100a3.6 3.6 0 0 1 6.8 0" /></Svg>;
/** A bat leaning left to right with the ball above its shoulder. */
export const BatBallIcon = (p: P) => (
  <Svg {...p}>
    <g transform="rotate(-45 12 12)"><rect x="9.7" y="8.6" width="4.6" height="12.4" rx="1.6" /><path d="M12 8.6V2.6" /></g>
    <circle cx="18.6" cy="6" r="2" />
  </Svg>
);
export const CalendarIcon = (p: P) => <Svg {...p}><rect x="4" y="5.5" width="16" height="14.5" rx="2.5" /><path d="M4 10h16" /><path d="M8.5 3.500v4M15.5 3.500v4" /></Svg>;
export const ShareIcon = (p: P) => <Svg {...p}><circle cx="17.5" cy="5.5" r="2.4" /><circle cx="6.5" cy="12" r="2.4" /><circle cx="17.5" cy="18.5" r="2.4" /><path d="m8.6 10.8 6.8-4.100M8.6 13.200l6.8 4.1" /></Svg>;
export const PollIcon = (p: P) => <Svg {...p}><rect x="4" y="11" width="4.5" height="9" rx="1" /><rect x="9.75" y="4" width="4.5" height="16" rx="1" /><rect x="15.5" y="8" width="4.5" height="12" rx="1" /></Svg>;
export const CoinsIcon = (p: P) => <Svg {...p}><ellipse cx="12" cy="6.5" rx="7" ry="3" /><path d="M5 6.500v5.500c0 1.7 3.1 3 7 3s7-1.3 7-3V6.5" /><path d="M5 12v5.500c0 1.7 3.1 3 7 3s7-1.3 7-3V12" /></Svg>;
export const WalletIcon = (p: P) => <Svg {...p}><path d="M4 7.500A2.5 2.5 0 0 1 6.5 5H17a1.5 1.5 0 0 1 1.5 1.500V8" /><path d="M4 7.500V17a2.5 2.5 0 0 0 2.5 2.500h12A1.5 1.5 0 0 0 20 18V9.500A1.5 1.5 0 0 0 18.5 8h-12A2.5 2.5 0 0 1 4 7.500Z" /><circle cx="16" cy="13.7" r="1.1" /></Svg>;
export const CheckIcon = (p: P) => <Svg {...p}><path d="m5.5 12.5 4.2 4.200L18.5 8" /></Svg>;
export const SearchIcon = (p: P) => <Svg {...p}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></Svg>;
export const MailIcon = (p: P) => <Svg {...p}><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="m4.5 7.5 7.5 5.5 7.5-5.5" /></Svg>;
export const ClockIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.500V12l3 2" /></Svg>;
export const UsersIcon = (p: P) => <Svg {...p}><circle cx="9" cy="8.5" r="3.2" /><path d="M3 19.500c.5-3.3 2.9-5 6-5s5.5 1.7 6 5" /><path d="M15.5 5.600a3.2 3.2 0 0 1 0 5.8" /><path d="M17.5 14.800c2 .600 3.2 2.2 3.5 4.7" /></Svg>;
