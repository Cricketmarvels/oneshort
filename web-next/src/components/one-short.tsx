/**
 * "One Short?" on the captain's Find players screen: say what you need once, check what the app understood,
 * tap Find & Invite, then watch the search fill. Nothing is sent until that tap, and the sentence never
 * changes the match: where it differs from the match, the captain is asked and the match details are used.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { BottomBar, FillBar, Fold, RoleStepper, type Match } from "@/components/challenge-bits";
import { Notice } from "@/components/team-bits";
import { Avatar, Button, Card, Chip, Icon, Kicker, Muted, Skeleton, TextArea, cx } from "@/components/ui";
import { ApiError, api, errorCode, errorText, mediaUrl } from "@/lib/api";
import { rupees } from "@/lib/format";
import { useRealtime } from "@/lib/realtime";

type Preview = S<"OneShortPreviewOut">;
type Search = S<"OneShortSearchOut">;
type Role = NonNullable<Preview["role"]>;
type Detail = Preview["role_detail"];

const SAMPLE = "Need 1 fast bowler tomorrow at 7 AM, Sector 150 Noida, ₹650 per player";
const DRAFT_KEY = "one-short-draft";
const RADII = [5, 10, 15, 20] as const;
const MINUTES = [15, 30, 60] as const;
const ROLE_CHOICES: { role: Role; detail: Detail; label: string }[] = [
  { role: "bowler", detail: "fast", label: "Fast bowler" },
  { role: "bowler", detail: "spin", label: "Spinner" },
  { role: "bowler", detail: null, label: "Any bowler" },
  { role: "batsman", detail: null, label: "Batter" },
  { role: "wicketkeeper", detail: null, label: "Keeper" },
  { role: "all_rounder", detail: null, label: "All-rounder" },
];
const UNCLEAR: Record<string, string> = {
  time_am_pm: "Morning or evening? Add AM or PM so the time can be checked against the match.",
  time_exact: "No exact time in the request. Players will be shown the match time.",
  date: "That date doesn't exist. Players will be shown the match date.",
};

/** Is "One Short?" switched on for this site, and may it send invitations? */
export function useOneShort() {
  const o = useQuery({ queryKey: ["auth-options"], queryFn: () => api<S<"AuthOptionsOut">>("/auth/options"), staleTime: 300_000 }).data;
  return { on: !!o?.one_short, dispatch: !!o?.one_short_dispatch };
}

const fullWhen = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz, timeZoneName: "short" }).format(new Date(iso));
const newKey = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function OneShortPanel({ match, onNeedMatch }: { match: Match | null; onNeedMatch: () => void }) {
  const qc = useQueryClient();
  const current = useQuery({ queryKey: ["one-short", "match", match?.id], enabled: !!match, queryFn: () => api<Search | null>(`/matches/${match!.id}/one-short`) });
  const [again, setAgain] = useState(false);   // "Search again" after a finished search
  useEffect(() => setAgain(false), [match?.id]);
  if (match && current.isPending) return <Skeleton className="h-48 rounded-card" />;
  const s = current.data;
  const recent = s && (s.state === "active" || Date.now() - new Date(s.started_at).getTime() < 6 * 3600_000);
  if (match && s && recent && !again) {
    return <SearchStatus first={s} onAgain={() => { setAgain(true); void qc.invalidateQueries({ queryKey: ["one-short", "match", match.id] }); }} />;
  }
  return <Request match={match} onNeedMatch={onNeedMatch} onStarted={(started) => { setAgain(false); qc.setQueryData(["one-short", "match", started.match.id], started); }} />;
}

/* ------------------------------------------------------------------ the request and its review */
function Request({ match, onNeedMatch, onStarted }: { match: Match | null; onNeedMatch: () => void; onStarted: (s: Search) => void }) {
  const { dispatch } = useOneShort();
  const [text, setText] = useState(() => sessionStorage.getItem(DRAFT_KEY) ?? "");
  const [typed, setTyped] = useState(text);                      // debounced copy sent to the server
  const [pick, setPick] = useState<{ role: Role; detail: Detail } | null>(null);   // the captain's correction
  const [count, setCount] = useState<number | null>(null);
  const [radius, setRadius] = useState<(typeof RADII)[number]>(10);
  const [minutes, setMinutes] = useState<(typeof MINUTES)[number]>(30);
  const [agreed, setAgreed] = useState<Record<string, boolean>>({});
  const key = useRef(newKey());

  useEffect(() => { sessionStorage.setItem(DRAFT_KEY, text); const t = window.setTimeout(() => setTyped(text.trim()), 450); return () => window.clearTimeout(t); }, [text]);
  useEffect(() => { setAgreed({}); }, [typed, match?.id]);

  const body = { text: typed || null, match_id: match?.id ?? null, role: pick?.role ?? null, role_detail: pick?.detail ?? null, count, radius_km: radius, expires_minutes: minutes };
  const p = useQuery({
    queryKey: ["one-short", "preview", body], enabled: !!match || !!typed, placeholderData: (prev) => prev, staleTime: 15_000,
    queryFn: () => api<Preview>("/one-short/preview", { method: "POST", body }),
  });
  const d = p.data;
  const start = useMutation({
    mutationFn: () => api<Search>("/one-short/searches", { method: "POST", body: { match_id: match!.id, role: d!.role, role_detail: d!.role_detail, count: d!.count, radius_km: radius, expires_minutes: minutes, idempotency_key: key.current } }),
    onSuccess: (s) => { key.current = newKey(); sessionStorage.removeItem(DRAFT_KEY); onStarted(s); },
    // the same key is kept after a network failure, so a second tap cannot start a second search
    onError: (e) => { if (e instanceof ApiError && e.status > 0) key.current = newKey(); },
  });

  const toTick = (d?.conflicts ?? []).filter((c) => c.confirm);
  const blocked = (d?.conflicts ?? []).filter((c) => c.blocking);
  const ready = !!match && !!d?.match && !!d.role && !blocked.length && toTick.every((c) => agreed[c.field]) && d.eligible > 0 && dispatch && !p.isFetching;
  const why = !match ? "Choose a match above first"
    : !d ? null
    : !d.role ? "Choose the kind of player below"
    : blocked.length ? blocked[0]!.message
    : !toTick.every((c) => agreed[c.field]) ? "Tick the differences below to go on"
    : d.eligible === 0 ? `No one is free within ${radius} km. Try a wider distance.`
    : !dispatch ? "Sending invitations is switched off right now. Use Find manually."
    : null;
  const who = d?.role ? `${d.count} ${(d.role_label ?? "player").toLowerCase()}${d.count === 1 ? "" : "s"}` : null;

  return (
    <div className="flex flex-col gap-6">
      <TextArea label="What do you need?" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={3}
        placeholder={SAMPLE} hint="Write it your way. You'll check everything before anything is sent." className="[&_textarea]:min-h-24" />

      {!match ? (
        <Card className="flex flex-col gap-3 p-4">
          <span className="text-body font-semibold">Which match is this for?</span>
          <Muted className="text-small">Pick one of your matches above, or create it first. Your request stays here.</Muted>
          <Button variant="ghost" icon="add" onClick={onNeedMatch}>Create match</Button>
        </Card>
      ) : null}

      {p.isError ? <Notice tone="bad">Couldn't check that: {errorText(p.error)}</Notice> : null}

      {d && (match || typed) ? (
        <section aria-label="Check the details" className="overflow-hidden rounded-card bg-surface hairline shadow-card">
          <Kicker className="px-4 pt-4">Check the details</Kicker>
          <Row icon="person_search" label="Looking for" value={who ?? "Choose below"} warn={!d.role} />
          {d.match ? (
            <>
              <Row icon="event" label="When" value={fullWhen(d.match.start_at, d.match.timezone)} />
              <Row icon="location_on" label="Where" value={[d.match.ground, d.match.area, d.match.city].filter(Boolean).join(", ")} />
              <Row icon="payments" label="Fee" value={d.match.fee_paise ? `${rupees(d.match.fee_paise)} per player` : "No fee set on this match"} />
              <Row icon="groups" label="Squad" value={`${d.match.confirmed} of ${d.match.capacity} confirmed`} />
            </>
          ) : d.draft.start_at ? <Row icon="event" label="You wrote" value={fullWhen(d.draft.start_at, "Asia/Kolkata")} /> : null}
          {!d.match && d.draft.place ? <Row icon="location_on" label="You wrote" value={[d.draft.place, d.draft.city].filter(Boolean).join(", ")} /> : null}
          {!d.match && d.draft.fee_paise != null ? <Row icon="payments" label="You wrote" value={d.draft.fee_paise ? `${rupees(d.draft.fee_paise)} per player` : "Free"} /> : null}
        </section>
      ) : null}

      {d ? (
        <div className="flex flex-col gap-3">
          {!d.role ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-small font-semibold text-ink-2">What kind of player?</legend>
              <div className="flex flex-wrap gap-2">{ROLE_CHOICES.map((r) => <Chip key={r.label} onClick={() => setPick({ role: r.role, detail: r.detail })}>{r.label}</Chip>)}</div>
            </fieldset>
          ) : null}
          {d.draft.unclear.map((u) => <Notice key={u} tone="warn">{UNCLEAR[u] ?? "Part of the request wasn't clear."}</Notice>)}
          {(d.conflicts ?? []).map((c) => c.confirm ? (
            <label key={c.field} className="flex items-start gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-small text-warn">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]" checked={!!agreed[c.field]} onChange={(e) => setAgreed({ ...agreed, [c.field]: e.target.checked })} aria-label={`Use the match ${c.field}`} />
              <span><span className="block">{c.message}</span><span className="mt-1 block font-semibold">Use the match {c.field}</span></span>
            </label>
          ) : <Notice key={c.field + c.message} tone={c.blocking ? "bad" : "warn"}>{c.message}</Notice>)}
        </div>
      ) : null}

      <Fold icon="tune" title="More settings" summary={`${radius} km · ${minutes} min${d?.role ? ` · ${d.count} needed` : ""} · tap to change`}>
        <div className="flex flex-col gap-4 p-4">
          <div><span className="mb-2 block text-small font-semibold text-ink-2">Look within</span><div className="flex flex-wrap gap-2">{RADII.map((r) => <Chip key={r} on={radius === r} onClick={() => setRadius(r)}>{r} km</Chip>)}</div></div>
          <div><span className="mb-2 block text-small font-semibold text-ink-2">Keep looking for</span><div className="flex flex-wrap gap-2">{MINUTES.map((m) => <Chip key={m} on={minutes === m} onClick={() => setMinutes(m)}>{m} min</Chip>)}</div></div>
          <div><span className="mb-2 block text-small font-semibold text-ink-2">Kind of player</span><div className="flex flex-wrap gap-2">{ROLE_CHOICES.map((r) => <Chip key={r.label} on={d?.role === r.role && (d?.role_detail ?? null) === r.detail} onClick={() => setPick({ role: r.role, detail: r.detail })}>{r.label}</Chip>)}</div></div>
          <RoleStepper label="How many" value={d?.count ?? 1} max={Math.max(1, (d?.match?.capacity ?? 11) - (d?.match?.confirmed ?? 0))} onChange={(n) => setCount(Math.max(1, n))} />
        </div>
      </Fold>

      {d?.match && d.role ? (
        <section aria-label="Who will be asked" className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between"><Kicker>Who will be asked</Kicker><Muted className="text-micro">{d.eligible ? `${d.eligible} free within ${radius} km` : ""}</Muted></div>
          {d.eligible === 0 ? (
            <Card className="p-4"><span className="block text-body font-semibold">No one is free within {radius} km</span><Muted className="text-small">Try a wider distance in More settings, or use Find manually.</Muted></Card>
          ) : (
            <div className="overflow-hidden rounded-card bg-surface hairline">
              {d.candidates.slice(0, 5).map((c, i) => (
                <div key={c.player.id} className={cx("flex items-center gap-3 px-4 py-3", i > 0 && "border-t border-line")}>
                  <Avatar src={mediaUrl(c.player.profile_image)} name={c.player.full_name} size={40} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{c.player.full_name}</span><span className="block truncate text-micro text-muted">{c.reasons.join(" · ")}</span></span>
                </div>
              ))}
              <Muted className="block border-t border-line px-4 py-3 text-micro">Best matches are asked first, five at a time. The first to accept gets the place.</Muted>
            </div>
          )}
        </section>
      ) : null}

      {start.isError ? <Notice tone="bad">{errorCode(start.error) === "SEARCH_ALREADY_ACTIVE" ? "A search is already running for this match." : `Couldn't start: ${errorText(start.error)}`}</Notice> : null}
      <BottomBar>
        {why ? <Muted className="mb-2 block text-center text-micro">{why}</Muted> : null}
        <Button size="lg" full icon="bolt" disabled={!ready} loading={start.isPending} onClick={() => start.mutate()}>Find &amp; Invite</Button>
      </BottomBar>
    </div>
  );
}

function Row({ icon, label, value, warn }: { icon: string; label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex items-start gap-3 border-t border-line px-4 py-3 first:border-t-0">
      <Icon name={icon} size={20} className="mt-0.5 shrink-0 text-accent" />
      <span className="min-w-0 flex-1"><span className="block text-micro text-muted">{label}</span><span className={cx("block text-body font-semibold", warn && "text-warn")}>{value}</span></span>
    </div>
  );
}

/* ------------------------------------------------------------------ live status */
const END_TEXT: Record<string, string> = {
  timeout: "No one took the place in time.",
  cancelled: "You stopped this search.",
  match_changed: "The match details changed, so the search was stopped.",
  match_cancelled: "The match was called off, so the search was stopped.",
  match_closed: "The squad can no longer change, so the search was stopped.",
  filled: "The last place went to someone else, so the search was stopped.",
};

function SearchStatus({ first, onAgain }: { first: Search; onAgain: () => void }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const qk = useMemo(() => ["one-short", "search", first.id], [first.id]);
  const quiet = useRef(0);   // polls in a row with nothing new: slow down, up to 15 s
  const q = useQuery({
    queryKey: qk, initialData: first, initialDataUpdatedAt: 0,
    queryFn: async () => {
      const next = await api<Search>(`/one-short/searches/${first.id}`);
      const prev = qc.getQueryData<Search>(qk);
      quiet.current = prev && prev.invited === next.invited && prev.pending === next.pending && prev.filled === next.filled ? quiet.current + 1 : 0;
      return next;
    },
    // short foreground polling with backoff; stops when the search is over
    refetchInterval: (query) => (query.state.data?.state === "active" ? Math.min(15_000, 3000 + quiet.current * 2000) : false),
    refetchIntervalInBackground: false, retry: 1,
  });
  const s = q.data;
  const active = s.state === "active";
  useRealtime("one_short.updated", useCallback(() => void qc.invalidateQueries({ queryKey: qk }), [qc, qk]));

  // squad and notifications are refreshed the moment someone gets in, and again when the search ends
  const seen = useRef(`${first.filled}:${first.state}`);
  useEffect(() => {
    const now = `${s.filled}:${s.state}`;
    if (now === seen.current) return;
    seen.current = now;
    for (const k of [["roster", s.match.id], ["match", s.match.id], ["my-matches"], ["matches"], ["match-invitations", s.match.id], ["notifications"], ["home"]]) void qc.invalidateQueries({ queryKey: k });
  }, [s.filled, s.state, s.match.id, qc]);

  // the countdown ticks locally between polls
  const [left, setLeft] = useState(s.seconds_left);
  useEffect(() => { setLeft(s.seconds_left); }, [s.seconds_left, q.dataUpdatedAt]);
  useEffect(() => { if (!active) return; const t = window.setInterval(() => setLeft((x) => Math.max(0, x - 1)), 1000); return () => window.clearInterval(t); }, [active]);

  const put = (next: Search) => qc.setQueryData(qk, next);
  const expand = useMutation({ mutationFn: (km: number) => api<Search>(`/one-short/searches/${s.id}/expand`, { method: "POST", body: { radius_km: km } }), onSuccess: put });
  const extend = useMutation({ mutationFn: () => api<Search>(`/one-short/searches/${s.id}/extend`, { method: "POST", body: { minutes: 15 } }), onSuccess: put });
  const cancel = useMutation({ mutationFn: () => api<Search>(`/one-short/searches/${s.id}/cancel`, { method: "POST" }), onSuccess: put });
  const failed = expand.error ?? extend.error ?? cancel.error;
  const offline = q.isError && errorCode(q.error)?.startsWith("NETWORK");
  const what = `${s.requested} ${(s.role_label ?? "player").toLowerCase()}${s.requested === 1 ? "" : "s"}`;
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;

  return (
    <section aria-label="One Short search" className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Kicker>{active ? "Looking now" : s.state === "filled" ? "Done" : "Search ended"}</Kicker>
            <div role="status">
              <h2 className="text-lead font-semibold">
                {s.state === "filled" ? (s.squad_complete ? "Squad complete" : "Requested spots filled")
                  : active ? `Finding ${what}`
                  : s.state === "expired" ? "No one took the place in time"
                  : "Search stopped"}
              </h2>
            </div>
            <Muted className="text-small">{s.match.ground ?? s.match.title} · {s.match.when} · within {s.radius_km} km</Muted>
          </div>
          {active ? <span className="shrink-0 rounded-full bg-accent-soft px-3 py-1 text-small font-semibold tabular text-accent-deep" aria-label={`${mm} left`}>{mm}</span> : null}
        </div>
        <div><FillBar filled={s.filled} total={s.requested} /><Muted className="mt-1 block text-micro">{s.filled} of {s.requested} filled · squad {s.match.confirmed}/{s.match.capacity}</Muted></div>
        <dl className="grid grid-cols-4 gap-2 text-center">
          {([["Free nearby", s.eligible], ["Asked", s.invited], ["Waiting", s.pending], ["Said no", s.declined]] as const).map(([l, v]) => (
            <div key={l} className="rounded-2xl bg-surface-2 px-1 py-2"><dd className="text-lead font-semibold tabular">{v}</dd><dt className="text-micro text-muted">{l}</dt></div>
          ))}
        </dl>
        {s.viewed > 0 ? <Muted className="text-micro">{s.viewed} of {s.invited} opened the invitation</Muted> : null}
      </Card>

      {offline ? <Notice tone="warn">You're offline. This is the last update; it will refresh when you're back.</Notice> : null}
      {s.dispatch_error === "failed" ? <Notice tone="bad">Couldn't ask more players just now. Look wider or add time to try again.</Notice> : null}
      {failed ? <Notice tone="bad">{errorText(failed)}</Notice> : null}

      {s.confirmed_players.length ? (
        <div className="overflow-hidden rounded-card bg-surface hairline">
          {s.confirmed_players.map((u, i) => (
            <div key={u.id} className={cx("flex items-center gap-3 px-4 py-3", i > 0 && "border-t border-line")}>
              <Avatar src={mediaUrl(u.profile_image)} name={u.full_name} size={40} />
              <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{u.full_name}</span><span className="block text-micro text-ok">Confirmed · in the squad</span></span>
              <Icon name="check_circle" filled className="text-ok" />
            </div>
          ))}
        </div>
      ) : null}

      {active ? (
        <>
          {s.invited === 0 ? <Notice tone="warn">No one is free within {s.radius_km} km yet. Look wider to ask more players.</Notice>
            : s.offer_expand ? <Notice tone="warn">No one has taken it yet. Look wider?</Notice> : null}
          <div className="flex flex-wrap gap-2">
            {s.wider_radii_km.map((km) => <Button key={km} variant={s.offer_expand || s.invited === 0 ? "primary" : "ghost"} size="sm" icon="zoom_out_map" loading={expand.isPending && expand.variables === km} onClick={() => expand.mutate(km)}>Look within {km} km</Button>)}
            <Button variant="ghost" size="sm" icon="more_time" loading={extend.isPending} onClick={() => extend.mutate()}>Add 15 min</Button>
            <Button variant="danger" size="sm" icon="close" loading={cancel.isPending} onClick={() => cancel.mutate()}>Stop search</Button>
          </div>
          <Muted className="text-micro">Players who are already confirmed stay in the squad if you stop.</Muted>
        </>
      ) : (
        <>
          {s.state !== "filled" ? <Notice tone="warn">{END_TEXT[s.end_reason ?? ""] ?? "The search has ended."}</Notice> : null}
          <div className="flex flex-wrap gap-2">
            <Button icon="groups" onClick={() => nav(`/match/${s.match.id}`)}>View squad</Button>
            {!s.squad_complete ? <Button variant="ghost" icon="bolt" onClick={onAgain}>Search again</Button> : null}
          </div>
        </>
      )}
    </section>
  );
}
