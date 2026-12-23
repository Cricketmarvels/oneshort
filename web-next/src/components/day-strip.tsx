/** Swipeable row of days (Today, Tmrw, Mon 23 …) in India time, used to pick a day to play. */
import { useMemo } from "react";

import { cx } from "@/components/ui";

/** Calendar date in India, `offset` days from today, as YYYY-MM-DD. */
export function istDay(offset = 0) { const d = new Date(Date.now() + 5.5 * 3600_000); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); }
/** Current hour in India (0–23). */
export const istHour = () => new Date(Date.now() + 5.5 * 3600_000).getUTCHours();
/** Format a YYYY-MM-DD day without the device's timezone shifting it. */
export const dayLabel = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { ...o, timeZone: "UTC" });
/** "Today", "Tomorrow" or "Sat, 21 Dec". */
export const dayName = (iso: string) => (iso === istDay(0) ? "Today" : iso === istDay(1) ? "Tomorrow" : dayLabel(iso, { weekday: "short", day: "numeric", month: "short" }));

export function DayStrip({ value, onChange, days = 21, first = 0 }: { value: string; onChange: (d: string) => void; days?: number; first?: number }) {
  const list = useMemo(() => Array.from({ length: days }, (_, i) => istDay(i + first)), [days, first]);
  const today = istDay(0), tomorrow = istDay(1);
  return (
    <div role="radiogroup" aria-label="Day" className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1">
      {list.map((d) => {
        const on = d === value;
        return (
          <button key={d} type="button" role="radio" aria-checked={on} aria-label={`${d === today ? "Today, " : d === tomorrow ? "Tomorrow, " : ""}${dayLabel(d, { weekday: "long", day: "numeric", month: "long" })}`} onClick={() => onChange(d)}
            className={cx("flex w-[68px] shrink-0 snap-start flex-col items-center rounded-2xl py-2.5 transition-colors", on ? "bg-accent text-on-accent shadow-card" : "bg-surface text-ink hairline")}>
            <span className={cx("text-micro uppercase tracking-wider", on ? "opacity-90" : d === today ? "font-semibold text-accent" : "text-muted")}>{d === today ? "Today" : d === tomorrow ? "Tmrw" : dayLabel(d, { weekday: "short" })}</span>
            <span className="text-title leading-none tabular">{dayLabel(d, { day: "numeric" })}</span>
            <span className={cx("text-micro", on ? "opacity-90" : "text-ink-2")}>{dayLabel(d, { month: "short" })}</span>
          </button>
        );
      })}
    </div>
  );
}
