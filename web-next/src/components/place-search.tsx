/** Find a city or area with Ola Maps (GET /venues/places, no sign-in needed) and pick one. */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useId, useState } from "react";

import { Icon, cx } from "@/components/ui";
import { api } from "@/lib/api";

export type HomeArea = S<"HomeAreaIn">;
type Loc = S<"LocationOut">;

export const areaLabel = (a: Pick<HomeArea, "city" | "locality">) => (a.locality ? `${a.locality}, ${a.city}` : a.city);

export function PlaceSearch({ label, value, onPick, error, hint, placeholder = "Type your area or city", autoFocus }: {
  label: string; value: HomeArea | null; onPick: (a: HomeArea | null) => void; error?: string | null; hint?: string; placeholder?: string; autoFocus?: boolean;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q.trim());
  const res = useQuery({
    queryKey: ["places", dq.toLowerCase()],
    queryFn: () => api<Loc[]>("/venues/places", { query: { q: dq } }),
    enabled: dq.length >= 3 && !value,
    staleTime: 3_600_000,
  });
  if (value) {
    return (
      <div>
        <span className="text-small font-semibold text-ink-2">{label}</span>
        <div className="mt-1.5 flex items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3">
          <Icon name="location_on" size={22} className="text-accent-deep" />
          <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink" data-testid="picked-place">{areaLabel(value)}</span>
          <button type="button" onClick={() => { onPick(null); setQ(""); }} className="text-small font-semibold text-accent-deep">Change</button>
        </div>
      </div>
    );
  }
  const list = res.data ?? [];
  return (
    <div>
      <label htmlFor={id} className="text-small font-semibold text-ink-2">{label}</label>
      <div className={cx("mt-1.5 flex h-13 items-center gap-2 rounded-2xl bg-surface px-4 hairline focus-within:shadow-[inset_0_0_0_2px_var(--accent)]", error && "shadow-[inset_0_0_0_2px_var(--bad)]")}>
        <Icon name="search" size={22} className="text-muted" />
        <input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} autoComplete="off" autoFocus={autoFocus} enterKeyHint="search"
          role="combobox" aria-expanded={list.length > 0} aria-controls={`${id}-list`} aria-invalid={!!error} className="h-full min-w-0 flex-1 bg-transparent text-body outline-none" />
        {res.isFetching ? <Icon name="progress_activity" size={20} className="animate-spin text-muted" /> : null}
      </div>
      {list.length ? (
        <ul id={`${id}-list`} role="listbox" aria-label="Places" className="mt-2 overflow-hidden rounded-2xl bg-surface hairline">
          {list.map((p, i) => (
            <li key={`${p.label}-${p.lat}-${i}`} role="option" aria-selected={false} className={cx(i > 0 && "border-t border-line")}>
              <button type="button" onClick={() => onPick({ city: p.city, locality: p.locality, lat: p.lat, lng: p.lng })} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-surface-2">
                <Icon name="location_on" size={20} className="mt-0.5 text-accent-deep" />
                <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{p.label}</span><span className="block truncate text-small text-ink-2">{p.detail}</span></span>
              </button>
            </li>
          ))}
        </ul>
      ) : dq.length >= 3 && res.isSuccess ? <p className="mt-1 text-micro text-muted">No places found. Try the city name.</p> : null}
      {error ? <p role="alert" className="mt-1 text-small text-bad">{error}</p> : hint ? <p className="mt-1 text-micro text-muted">{hint}</p> : null}
    </div>
  );
}
