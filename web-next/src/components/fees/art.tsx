/**
 * Line icons and artwork for the match-fee screens. Same 24px grid and 1.75px round stroke as the dashboard icons.
 * The stumps drawing is original and decorative.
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

export const BackIcon = (p: P) => <Svg {...p}><path d="M19.5 12h-15" /><path d="m10.5 6-6 6 6 6" /></Svg>;
export const ChevronRightIcon = (p: P) => <Svg {...p}><path d="m9.5 6 6 6-6 6" /></Svg>;
export const ChevronIcon = ({ up, ...p }: P & { up?: boolean }) => <Svg {...p}><path d={up ? "m6 14.5 6-6 6 6" : "m6 9.5 6 6 6-6"} /></Svg>;
export const MessageIcon = (p: P) => <Svg {...p}><path d="M5.5 5h13A1.5 1.500 0 0 1 20 6.500v8A1.500 1.500 0 0 1 18.500 16H10l-4.500 3.500V16A1.500 1.500 0 0 1 4 14.500v-8A1.500 1.500 0 0 1 5.500 5Z" /><path d="M8 9.500h8M8 12.500h5" /></Svg>;
export const CircleCheckIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="m8.300 12.300 2.500 2.500 4.900-5.300" /></Svg>;
export const CopyIcon = (p: P) => <Svg {...p}><rect x="8.5" y="8.500" width="11" height="11" rx="2" /><path d="M5.500 15.500h-.5a1.500 1.500 0 0 1-1.500-1.500V5A1.500 1.500 0 0 1 5 3.500h9A1.500 1.500 0 0 1 15.500 5v.5" /></Svg>;
export const HistoryIcon = (p: P) => <Svg {...p}><path d="M4 12a8 8 0 1 0 2.500-5.800" /><path d="M4 4.500v4h4" /><path d="M12 8v4.300l2.800 1.700" /></Svg>;
export const ReceiptIcon = (p: P) => <Svg {...p}><path d="M6 3.500h12v17l-2.400-1.500-2.400 1.500-2.400-1.500-2.400 1.500L6 20.500Z" /><path d="M9 8.500h6M9 12h6" /></Svg>;
export const AlertIcon = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.500" /><path d="M12 7.800v5" /><path d="M12 16.200v.1" /></Svg>;

/** Three stumps and bails over a crease, drawn in a thin gold line. Sits on the green summary card. */
export function StumpsArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 150 120" fill="none" stroke="#d9a126" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" className={className}>
      <g strokeWidth={1.4}>
        <path d="M63 22v70M75 22v70M87 22v70" />
        <path d="M66.500 22v70M78.500 22v70M90.500 22v70" opacity={0.55} />
        <path d="M61.500 19.500h15.500M77.500 19.500h14.500" strokeWidth={2.200} />
      </g>
      <g strokeWidth={1.100} opacity={0.75}>
        <path d="M30 92h92" />
        <path d="M30 92 6 116M122 92l24 24" />
        <path d="M50 92 38 116M102 92l12 24" opacity={0.6} />
      </g>
    </svg>
  );
}
