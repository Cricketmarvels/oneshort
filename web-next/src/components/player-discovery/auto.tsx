/**
 * Auto invite: the captain writes who is needed, checks what the app understood, and only then starts the search
 * (the "One Short?" engine on the server). Three steps on one tab:
 *   1. the request: sentence, role buttons, the match, how far and how long to look;
 *   2. Review request: everything that will be used, with any difference from the match to tick;
 *   3. the running search, read from the server, never simulated.
 * Nothing is sent before "Start inviting". The sentence never changes the match.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { ArrowIcon, CheckIcon, ClockIcon, PinIcon, PlusIcon } from "@/components/dashboard/icons";
import { PlayerAvatar } from "@/components/leaderboard/parts";
import { CloseSmallIcon, MinusIcon, ROLE_ART } from "@/components/player-discovery/art";
import { useVoice } from "@/components/player-discovery/voice";
import { Notice, OptionSheet, PrefRow, RADII, SectionHead, SelectedMatchCard, groundName, linkBtn, spotsLeft, type Km, type Match } from "@/components/player-discovery/parts";
import { Skeleton, cx } from "@/components/ui";
import { ApiError, api, errorCode, errorText } from "@/lib/api";
import { rupees } from "@/lib/format";
import { useRealtime } from "@/lib/realtime";

type NeedOut = S<"OneShortNeedOut">;
type Preview = S<"OneShortPreviewOut"> & { needs: NeedOut[] };
type Search = S<"OneShortSearchOut"> & { needs: NeedOut[] };
type Role = S<"OneShortNeedIn">["role"];
type Need = { role: Role; role_detail: "fast" | "spin" | null; count: number };

const DRAFT_KEY = "one-short-draft";
const MINUTES = [15, 30, 45, 60] as const;
const CHIPS: Array<{ role: Role; one: string; many: string }> = [
  { role: "batsman", one: "Batter", many: "Batters" }, { role: "bowler", one: "Bowler", many: "Bowlers" },
  { role: "wicketkeeper", one: "Keeper", many: "Keepers" }, { role: "all_rounder", one: "All-rounder", many: "All-rounders" },
];
const EXAMPLES = ["Need 1 fast bowler and 1 keeper.", "Need 2 batters for Sunday morning.", "Looking for a wicketkeeper tomorrow.", "Need 1 all-rounder within 10 km."];
const UNCLEAR: Record<string, string> = {
  time_am_pm: "Morning or evening? Add AM or PM if you want the time checked against the match.",
  date: "That date doesn't exist. Players will be shown the match date.",
  kal: "We read \"kal\" as tomorrow.",
  parso: "We read \"parso\" as the day after tomorrow.",
  bowling_arm: "Left-arm or right-arm isn't used in the search yet, so any arm will be invited.",
};
const END_TEXT: Record<string, string> = {
  timeout: "Nobody took the place in time.",
  cancelled: "You stopped this search.",
  match_changed: "The match details changed, so the search was stopped.",
  match_cancelled: "The match was called off, so the search was stopped.",
  match_closed: "The squad can no longer change, so the search was stopped.",
  filled: "The last spot was taken another way, so the search was stopped.",
};

const newKey = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const sameNeeds = (a: Need[], b: Need[]) => a.length === b.length && a.every((n, i) => n.role === b[i]!.role && (n.role_detail ?? null) === (b[i]!.role_detail ?? null) && n.count === b[i]!.count);
const toNeeds = (list: Preview["needs"] | undefined): Need[] => (list ?? []).map((n) => ({ role: n.role, role_detail: n.role_detail ?? null, count: n.count }));
const needLine = (n: { label: string; count: number }) => `${n.count} ${n.label}${n.count === 1 ? "" : "s"}`;

type Draft = { text: string; needs: Need[] | null; radius: Km; minutes: (typeof MINUTES)[number]; radiusSet: boolean };
function loadDraft(): Draft {
  const fresh: Draft = { text: "", needs: null, radius: 10, minutes: 30, radiusSet: false };
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return fresh;
    if (!raw.startsWith("{")) return { ...fresh, text: raw };   // drafts saved before this screen were the bare sentence
    return { ...fresh, ...(JSON.parse(raw) as Partial<Draft>) };
  } catch { return fresh; }
}

/** `matchId` is the match the page is about even when nobody can be added to it (a full squad still shows its finished search). */
export type MatchSlot = { match: Match | null; matchId: string | null; node: ReactNode; change?: () => void; suggested: boolean; state: "ready" | "loading" | "error" | "none" | "full" | "closed" };

export function AutoInvite({ slot, step, setStep, dispatch, onBrowse }: { slot: MatchSlot; step: "form" | "review"; setStep: (s: "form" | "review") => void; dispatch: boolean; onBrowse: () => void }) {
  const qc = useQueryClient();
  const mid = slot.matchId;
  const current = useQuery({ queryKey: ["one-short", "match", mid], enabled: !!mid, queryFn: () => api<Search | null>(`/matches/${mid}/one-short`) });
  const [again, setAgain] = useState(false);   // "Search again" after a finished search
  useEffect(() => setAgain(false), [mid]);
  const s = current.data;
  const recent = s && (s.state === "active" || Date.now() - new Date(s.started_at).getTime() < 6 * 3600_000);
  if (mid && s && recent && !again) {
    return <RecruitmentProgress first={s} onAgain={() => { setAgain(true); setStep("form"); void qc.invalidateQueries({ queryKey: ["one-short", "match", mid] }); }} />;
  }
  return <Request slot={slot} step={step} setStep={setStep} dispatch={dispatch} onBrowse={onBrowse} checking={!!mid && current.isLoading}
    onStarted={(started) => { setAgain(false); setStep("form"); qc.setQueryData(["one-short", "match", started.match.id], started); }} />;
}

/* ------------------------------------------------------------------ the request and its review */
function Request({ slot, step, setStep, dispatch, onBrowse, onStarted, checking }: { slot: MatchSlot; step: "form" | "review"; setStep: (s: "form" | "review") => void; dispatch: boolean; onBrowse: () => void; onStarted: (s: Search) => void; checking: boolean }) {
  const qc = useQueryClient();
  const match = slot.match;
  const [draft] = useState(loadDraft);
  const [text, setText] = useState(draft.text);
  const [typed, setTyped] = useState(draft.text.trim());        // debounced copy sent to the server
  const [override, setOverride] = useState<Need[] | null>(draft.needs);   // set by the role buttons; null = read the sentence
  const [radius, setRadiusRaw] = useState<Km>(draft.radius);
  const [radiusSet, setRadiusSet] = useState(draft.radiusSet);  // the captain chose a distance themselves
  const [minutes, setMinutes] = useState(draft.minutes);
  const [agreed, setAgreed] = useState<Record<string, boolean>>({});
  const [sheet, setSheet] = useState<"radius" | "minutes" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [checkingNow, setCheckingNow] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  // spoken words land in the box like typed ones; they are checked and reviewed the same way and start nothing
  const voice = useVoice((said) => { setText((cur) => `${cur.trim() ? `${cur.trim()} ` : ""}${said}`.slice(0, 300)); setProblem(null); });
  const key = useRef(newKey());
  const [hint] = useState(() => EXAMPLES[Math.floor(Math.random() * EXAMPLES.length)]!);
  const setRadius = (km: Km) => { setRadiusRaw(km); setRadiusSet(true); };

  useEffect(() => { const t = window.setTimeout(() => setTyped(text.trim()), 450); return () => window.clearTimeout(t); }, [text]);
  useEffect(() => { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ text, needs: override, radius, minutes, radiusSet } satisfies Draft)); } catch { /* private mode: the draft lives only on this screen */ } }, [text, override, radius, minutes, radiusSet]);
  useEffect(() => { setAgreed({}); }, [typed, match?.id]);
  useEffect(() => { setProblem(null); }, [text, override, match?.id, radius]);
  // the box grows with the sentence instead of scrolling inside itself
  useEffect(() => { const el = box.current; if (!el) return; el.style.height = "auto"; el.style.height = `${Math.max(92, el.scrollHeight + 2)}px`; }, [text, step]);

  const bodyFor = (sentence: string) => ({ text: sentence || null, match_id: match?.id ?? null, needs: override, radius_km: radius, expires_minutes: minutes });
  const body = bodyFor(typed);
  const fetchPreview = (b: ReturnType<typeof bodyFor>) => api<Preview>("/one-short/preview", { method: "POST", body: b });
  const p = useQuery({ queryKey: ["one-short", "preview", body], enabled: !!match || !!typed || override !== null, placeholderData: (prev) => prev, staleTime: 15_000, queryFn: () => fetchPreview(body) });
  const d = p.data;

  // a role button changed the list: once the server has written it back into the sentence, the sentence is the request again
  useEffect(() => {
    if (!d || p.isPlaceholderData || override === null || d.text_with_needs == null || !sameNeeds(toNeeds(d.needs), override)) return;
    setText(d.text_with_needs); setTyped(d.text_with_needs.trim()); setOverride(null);
  }, [d, p.isPlaceholderData, override]);
  // "within 15 km" in the sentence sets the distance, unless the captain already chose one
  const said = d?.draft.radius_km ?? null;
  useEffect(() => { if (said && !radiusSet && (RADII as readonly number[]).includes(said) && said !== radius) setRadiusRaw(said as Km); }, [said, radiusSet, radius]);

  const needs: Need[] = override ?? toNeeds(d?.needs);
  const total = needs.reduce((n, x) => n + x.count, 0);
  const countOf = (role: Role) => needs.filter((n) => n.role === role).reduce((n, x) => n + x.count, 0);
  const bump = (role: Role, by: 1 | -1) => {
    const next = needs.map((n) => ({ ...n }));
    if (by === 1) {
      if (total >= 11) return;
      const hit = next.find((n) => n.role === role);
      if (hit) hit.count += 1; else next.push({ role, role_detail: null, count: 1 });
    } else {
      const i = next.map((n) => n.role).lastIndexOf(role);
      if (i < 0) return;
      if (next[i]!.count > 1) next[i]!.count -= 1; else next.splice(i, 1);
    }
    setOverride(next);
  };

  const sending = useRef(false);   // two taps in the same instant send one request
  const start = useMutation({
    mutationFn: () => api<Search>("/one-short/searches", { method: "POST", body: { match_id: match!.id, needs: toNeeds(d!.needs), radius_km: radius, expires_minutes: minutes, idempotency_key: key.current } }),
    onSuccess: (s) => { key.current = newKey(); try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* nothing kept */ } onStarted(s); },
    // the same key is kept after a network failure, so a second tap cannot start a second search
    onError: (e) => { if (e instanceof ApiError && e.status > 0) key.current = newKey(); void qc.invalidateQueries({ queryKey: ["one-short", "preview"] }); },
  });

  /** Review request: check everything with the server, show one message if something is missing, send nothing. */
  const review = async () => {
    setProblem(null);
    const sentence = text.trim();
    if (!sentence && !needs.length) { setProblem("Tell us who you need."); box.current?.focus(); return; }
    if (!match) { setProblem(slot.state === "none" ? "Create a match to start inviting players." : slot.state === "full" ? "This squad is full. Choose another match." : slot.state === "error" ? "We couldn't load your matches. Please try again." : "Choose a match to continue."); document.getElementById("your-match")?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
    setCheckingNow(true);
    let fresh: Preview;
    try {
      const b = bodyFor(sentence);
      fresh = await qc.fetchQuery({ queryKey: ["one-short", "preview", b], queryFn: () => fetchPreview(b), staleTime: 0 });
      void qc.invalidateQueries({ queryKey: ["match", match.id] });   // the squad count on the card is rechecked too
    } catch (e) { setProblem(errorCode(e)?.startsWith("NETWORK") ? "You're offline. Check your connection and try again." : `We couldn't check that. ${errorText(e)}`); setCheckingNow(false); return; }
    setCheckingNow(false);
    setTyped(sentence);
    if (!fresh.needs.length) { setProblem("We couldn't understand the playing role. Tap a role below, or write it another way."); return; }
    const stop = fresh.conflicts.find((c) => c.blocking);
    if (stop) { setProblem(stop.message); return; }
    if (!dispatch) { setProblem("Auto invite is switched off right now. Use Browse players to invite someone yourself."); return; }
    setStep("review");
    window.scrollTo({ top: 0 });
  };

  const unsupportedKm = said && !(RADII as readonly number[]).includes(said) ? said : null;

  if (step === "review" && d && match) {
    const toTick = d.conflicts.filter((c) => c.confirm);
    const blocked = d.conflicts.filter((c) => c.blocking);
    const notes = d.draft.unclear.filter((u) => UNCLEAR[u]);
    const wider = RADII.filter((km) => km > radius);
    const ready = !!d.match && d.needs.length > 0 && !blocked.length && toTick.every((c) => agreed[c.field]) && d.eligible > 0 && dispatch && !p.isFetching && !p.isPlaceholderData;
    const why = blocked.length ? blocked[0]!.message : !toTick.every((c) => agreed[c.field]) ? "Tick the differences above to go on." : d.eligible === 0 ? null : null;
    return (
      <div className="flex flex-col gap-4">
        <SelectedMatchCard m={match} />

        <section aria-label="Players needed" className="d-card px-4 py-3.5">
          <h2 className="text-[0.8125rem] font-semibold uppercase tracking-[0.08em] text-[var(--d-ink-2)]">Players needed</h2>
          <ul className="mt-1">
            {d.needs.map((n) => {
              const Art = ROLE_ART[n.role];
              return (
                <li key={`${n.role}-${n.role_detail}`} className="flex items-center gap-3 py-2">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--d-cream)] text-[var(--d-action)]">{Art ? <Art size={22} /> : null}</span>
                  <span className="min-w-0 flex-1 text-[1.0625rem] font-semibold">{n.count} {n.label}{n.count === 1 ? "" : "s"}</span>
                  <span className={cx("shrink-0 text-[0.875rem]", n.eligible ? "text-[#165c32]" : "text-[#895511]")}>{n.eligible ? `${n.eligible} free nearby` : "No one free yet"}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-label="Search" className="d-card px-4 py-1">
          <div className="flex items-center gap-3 py-3"><PinIcon size={22} className="shrink-0" /><span className="text-[1.0625rem]">Within {radius} km of the ground</span></div>
          <div className="flex items-center gap-3 border-t border-[var(--d-line)] py-3"><ClockIcon size={22} className="shrink-0" /><span className="text-[1.0625rem]">For {d.expires_minutes} {d.expires_minutes === 1 ? "minute" : "minutes"}{d.expires_minutes < minutes ? " (until the match starts)" : ""}</span></div>
          {d.match?.fee_paise ? <div className="flex items-center justify-between gap-3 border-t border-[var(--d-line)] py-3"><span className="text-[1.0625rem]">Match fee</span><span className="text-[1.0625rem] font-semibold">{rupees(d.match.fee_paise)} per player</span></div> : null}
        </section>

        {toTick.length || notes.length || unsupportedKm ? (
          <div className="flex flex-col gap-2">
            {toTick.map((c) => (
              <label key={c.field} className="flex items-start gap-3 rounded-[12px] bg-[#fff0c8] px-3.5 py-3 text-[0.9375rem] leading-snug text-[#895511]">
                <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[#10472f]" checked={!!agreed[c.field]} onChange={(e) => setAgreed({ ...agreed, [c.field]: e.target.checked })} aria-label={`Use the match ${c.field}`} />
                <span><span className="block">{c.message}</span><span className="mt-1 block font-semibold">Use the match {c.field}</span></span>
              </label>
            ))}
            {notes.map((u) => <Notice key={u} tone="info">{UNCLEAR[u]}</Notice>)}
            {unsupportedKm ? <Notice tone="info">We can search within 5, 10, 15 or 20 km. Using {radius} km instead of {unsupportedKm} km.</Notice> : null}
          </div>
        ) : null}

        {d.eligible > 0 ? (
          <section aria-label="Who will be asked" className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3"><h2 className="d-serif text-[1.25rem] font-semibold">Who will be asked first</h2><span className="shrink-0 text-[0.875rem] text-[var(--d-ink-2)]">{d.eligible} free within {radius} km</span></div>
            <div className="d-card overflow-hidden">
              {d.candidates.slice(0, 5).map((c, i) => (
                <div key={c.player.id} className={cx("flex items-center gap-3 px-3.5 py-2.5", i > 0 && "border-t border-[var(--d-line)]")}>
                  <PlayerAvatar src={c.player.profile_image} name={c.player.full_name} size={40} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[1rem] font-semibold">{c.player.full_name}</span><span className="block truncate text-[0.8125rem] text-[var(--d-ink-2)]">{c.reasons.join(" · ")}</span></span>
                </div>
              ))}
            </div>
          </section>
        ) : !blocked.length ? (
          <div role="alert" className="d-card flex flex-col gap-1 p-4">
            <p className="text-[1.0625rem] font-semibold">No one is free within {radius} km</p>
            <p className="d-sub">Nobody who plays {d.needs.length === 1 ? `as a ${d.needs[0]!.label.toLowerCase()}` : "these roles"} has shared availability for this match time.{wider.length ? " Try a wider search." : " Try Browse players for another day."}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {wider.map((km) => <button key={km} type="button" className="d-btn-2 px-4" onClick={() => setRadius(km)}>Search within {km} km</button>)}
              <button type="button" className="d-btn-2 px-4" onClick={onBrowse}>Browse players</button>
            </div>
          </div>
        ) : null}

        <p className="d-sub px-0.5">We'll invite suitable players in small groups. The search stops when the required spots are filled.</p>
        {start.isError ? <Notice tone="bad" role="alert">{errorCode(start.error) === "SEARCH_ALREADY_ACTIVE" ? "A search is already running for this match." : errorCode(start.error) === "SQUAD_FULL" || errorCode(start.error) === "TOO_MANY_REQUESTED" ? errorText(start.error) : `We couldn't start the search. ${errorText(start.error)}`}</Notice> : null}
        {why ? <p className="px-0.5 text-[0.9375rem] font-medium text-[#895511]">{why}</p> : null}
        <div className="flex flex-col gap-2">
          <button type="button" className="d-btn d-press" disabled={!ready || start.isPending} aria-busy={start.isPending} onClick={() => { if (sending.current) return; sending.current = true; start.mutate(undefined, { onSettled: () => { sending.current = false; } }); }}>{start.isPending ? "Starting…" : <>Start inviting <ArrowIcon size={20} /></>}</button>
          <button type="button" className="d-btn-2" onClick={() => setStep("form")}>Edit request</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="need-head" className="flex flex-col gap-3">
        <SectionHead id="need-head">What do you need?</SectionHead>
        <div className="relative">
          <textarea ref={box} id="need-text" aria-labelledby="need-head" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={2} placeholder={hint} enterKeyHint="done"
            className="block min-h-[92px] w-full resize-none rounded-[14px] border border-[var(--d-line)] bg-white py-3 pl-3.5 pr-11 text-[1.0625rem] leading-snug text-[var(--d-ink)] outline-none placeholder:text-[#8d867f] focus:border-[var(--d-green)] focus:shadow-[0_0_0_3px_rgb(16_71_47/0.12)]" />
          {text ? <button type="button" aria-label="Clear" onClick={() => { setText(""); setTyped(""); setOverride(null); box.current?.focus(); }} className="absolute right-1 top-1 grid size-10 place-items-center rounded-full text-[var(--d-ink-2)]"><CloseSmallIcon size={18} /></button> : null}
          {voice.button("absolute bottom-1 right-1")}
        </div>
        {voice.can ? (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">{voice.status ?? <p className="text-[0.875rem] leading-snug text-[var(--d-ink-2)]">Or tap the microphone and say it.</p>}</div>
            {voice.language}
          </div>
        ) : null}
        <div role="group" aria-label="Add players by role" className="flex flex-wrap gap-2">
          {CHIPS.map((c) => {
            const n = countOf(c.role);
            if (!n) return <button key={c.role} type="button" aria-label={`Add ${/^[aeiou]/i.test(c.one) ? "an" : "a"} ${c.one.toLowerCase()}`} onClick={() => bump(c.role, 1)} className="d-press inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-[#e6d8c6] bg-[var(--d-cream)] px-4 text-[1rem] font-semibold text-[var(--d-action)]"><PlusIcon size={16} />{c.one}</button>;
            return (
              <span key={c.role} role="group" aria-label={`${n} ${(n === 1 ? c.one : c.many).toLowerCase()}`} className="inline-flex h-11 shrink-0 items-center rounded-full border border-[var(--d-green)] bg-[#f1f7f3] text-[1rem] font-semibold text-[var(--d-green)]">
                <button type="button" aria-label={`One ${c.one.toLowerCase()} fewer`} onClick={() => bump(c.role, -1)} className="grid h-11 w-10 place-items-center rounded-l-full"><MinusIcon size={16} /></button>
                <span className="px-0.5 tabular-nums">{n} {n === 1 ? c.one : c.many}</span>
                <button type="button" aria-label={`One more ${c.one.toLowerCase()}`} onClick={() => bump(c.role, 1)} className="grid h-11 w-10 place-items-center rounded-r-full"><PlusIcon size={16} /></button>
              </span>
            );
          })}
        </div>
        {override !== null && d && !p.isFetching && d.text_with_needs == null ? (
          <p className="text-[0.875rem] text-[var(--d-ink-2)]">Players set with the buttons{needs.length ? `: ${d.needs.map(needLine).join(", ")}` : ""}. Your message is kept as written. <button type="button" className="font-semibold text-[var(--d-action)] underline" onClick={() => setOverride(null)}>Use my message instead</button></p>
        ) : null}
      </section>

      <section id="your-match" aria-labelledby="match-head" className="flex flex-col gap-3">
        <SectionHead id="match-head" action={slot.change ? <button type="button" aria-haspopup="dialog" className={linkBtn} onClick={slot.change}>Change</button> : null}>Your match</SectionHead>
        {slot.node}
      </section>

      <section aria-label="Search settings" className="d-card">
        <PrefRow first icon={<PinIcon size={22} />} label="Search within" value={`${radius} km`} onClick={() => setSheet("radius")} />
        <PrefRow icon={<ClockIcon size={22} />} label="Search for" value={`${minutes} min`} onClick={() => setSheet("minutes")} />
      </section>

      <div className="flex flex-col gap-3">
        {problem ? <Notice tone="warn" role="alert">{problem}</Notice> : <p className="d-sub px-0.5">Check the details before anyone is invited.</p>}
        <button type="button" className="d-btn d-press !min-h-[52px]" disabled={checkingNow || checking} aria-busy={checkingNow} onClick={() => void review()}>{checkingNow ? "Checking…" : <>Review request <ArrowIcon size={20} /></>}</button>
      </div>

      <OptionSheet open={sheet === "radius"} onClose={() => setSheet(null)} title="Search within" note="How far away should we look for players? Distance is measured from the match ground."
        value={radius} options={RADII.map((km) => ({ value: km, label: `${km} km` }))} onPick={setRadius} />
      <OptionSheet open={sheet === "minutes"} onClose={() => setSheet(null)} title="Search for" note="How long should we keep looking? The search always stops when the match starts."
        value={minutes} options={MINUTES.map((m) => ({ value: m, label: `${m} minutes` }))} onPick={setMinutes} />
    </div>
  );
}

/* ------------------------------------------------------------------ the running search */
function RecruitmentProgress({ first, onAgain }: { first: Search; onAgain: () => void }) {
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
    // short foreground polling with backoff; stops when the search is over. The search itself runs on the server.
    refetchInterval: (query) => (query.state.data?.state === "active" ? Math.min(15_000, 3000 + quiet.current * 2000) : false),
    refetchIntervalInBackground: false, retry: 1,
  });
  const s = q.data;
  const active = s.state === "active";
  // a double tap on "Start inviting" must not land on a button of this screen (Stop search sits where that button was)
  const [armed, setArmed] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setArmed(true), 700); return () => window.clearTimeout(t); }, []);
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
  const what = s.summary ?? `${s.requested} ${(s.role_label ?? "player").toLowerCase()}${s.requested === 1 ? "" : "s"}`;
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  const open = s.needs.filter((n) => n.filled < n.count);
  const missing = open.map((n) => (n.count - n.filled === 1 ? `a ${n.label.toLowerCase()}` : `${n.count - n.filled} ${n.label.toLowerCase()}s`)).join(" and ");
  const heading = s.state === "filled" ? (s.squad_complete ? "Squad complete" : "Requested spots filled") : active ? "Finding players" : s.state === "expired" ? "Search ended" : "Search stopped";
  const update = s.state === "filled" ? (s.squad_complete ? "Your squad is complete." : `${s.filled === 1 ? "One player has" : `${s.filled} players have`} joined your squad.`)
    : !active ? (s.state === "expired" ? "Your search has ended." : END_TEXT[s.end_reason ?? ""] ?? "The search has ended.")
    : s.filled > 0 ? `${s.filled === 1 ? "One player has" : `${s.filled} players have`} joined your squad. Still looking for ${missing}.`
    : s.invited > 0 ? `We've invited ${s.invited} nearby ${s.invited === 1 ? "player" : "players"}.`
    : `No one is free within ${s.radius_km} km yet.`;
  const pct = s.requested > 0 ? Math.round((s.filled / s.requested) * 100) : 0;

  return (
    <section aria-label="Auto invite search" className={cx("flex flex-col gap-4", !armed && "pointer-events-none")}>
      <div className="d-card flex flex-col gap-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div role="status"><h2 className="d-serif text-[1.625rem] font-semibold leading-tight">{heading}</h2></div>
            <p className="d-sub mt-1">{active ? `Looking for ${what}.` : `You asked for ${what}.`}</p>
          </div>
          {active ? <span className="shrink-0 rounded-full bg-[#f1f7f3] px-3 py-1 text-[0.9375rem] font-semibold tabular-nums text-[var(--d-green)]" aria-label={`${mm} left`}>{mm}</span> : null}
        </div>
        <div>
          <div role="progressbar" aria-label="Requested spots filled" aria-valuemin={0} aria-valuemax={s.requested} aria-valuenow={s.filled} aria-valuetext={`${s.filled} of ${s.requested} filled`} className="h-[9px] overflow-hidden rounded-full bg-[#e8e3dc]">
            <div className="h-full rounded-full bg-[var(--d-green)] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1.5 text-[0.875rem] text-[var(--d-ink-2)]">{s.filled} of {s.requested} filled · squad {s.match.confirmed}/{s.match.capacity}</p>
        </div>
        <dl className="grid grid-cols-4 gap-2 text-center">
          {([["Invited", s.invited], ["Waiting", s.pending], ["Confirmed", s.filled], ["Said no", s.declined]] as const).map(([l, v]) => (
            <div key={l} className="rounded-[12px] bg-[var(--d-cream)] px-1 py-2"><dd className="d-serif text-[1.375rem] font-semibold leading-tight tabular-nums">{v}</dd><dt className="text-[0.8125rem] text-[var(--d-ink-2)]">{l}</dt></div>
          ))}
        </dl>
        {s.needs.length > 1 ? (
          <ul aria-label="By role" className="-my-1">
            {s.needs.map((n) => (
              <li key={`${n.role}-${n.role_detail}`} className="flex items-center justify-between gap-3 py-1 text-[0.9375rem]">
                <span>{n.label}</span>
                <span className={cx("inline-flex items-center gap-1 font-semibold", n.filled >= n.count ? "text-[#165c32]" : "text-[var(--d-ink-2)]")}>{n.filled >= n.count ? <CheckIcon size={16} /> : null}{n.filled} of {n.count}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <p aria-live="polite" className="text-[0.9375rem] font-medium">{update}</p>
        <p className="-mt-3 text-[0.8125rem] text-[var(--d-ink-2)]">{groundName({ venue: { name: s.match.ground, area: s.match.area } } as Pick<Match, "venue">)} · {s.match.when} · within {s.radius_km} km{s.viewed > 0 ? ` · ${s.viewed} opened the invite` : ""}</p>
      </div>

      {offline ? <Notice tone="warn">You're offline. This is the last update; it will refresh when you're back.</Notice> : null}
      {s.dispatch_error === "failed" ? <Notice tone="bad">We couldn't invite more players just now. Search a wider area or add time to try again.</Notice> : null}
      {failed ? <Notice tone="bad" role="alert">{errorText(failed)}</Notice> : null}

      {s.confirmed_players.length ? (
        <div className="d-card overflow-hidden">
          {s.confirmed_players.map((u, i) => (
            <div key={u.id} className={cx("flex items-center gap-3 px-3.5 py-2.5", i > 0 && "border-t border-[var(--d-line)]")}>
              <PlayerAvatar src={u.profile_image} name={u.full_name} size={40} />
              <span className="min-w-0 flex-1"><span className="block truncate text-[1rem] font-semibold">{u.full_name}</span><span className="block text-[0.8125rem] text-[#165c32]">Confirmed · in the squad</span></span>
              <CheckIcon size={20} className="shrink-0 text-[#165c32]" />
            </div>
          ))}
        </div>
      ) : null}

      {active ? (
        <>
          {s.offer_expand && s.invited > 0 ? <Notice tone="warn">Nobody has taken it yet. Try a wider area.</Notice> : null}
          <div className="flex flex-col gap-2">
            {s.wider_radii_km.length ? (
              <div role="group" aria-label="Search a wider area" className="flex gap-2">
                {s.wider_radii_km.map((km) => <button key={km} type="button" disabled={expand.isPending} onClick={() => expand.mutate(km)} className={cx("min-w-0 flex-1", s.offer_expand || s.invited === 0 ? "d-btn !min-h-[46px] !text-[0.9688rem]" : "d-btn-2")}>{expand.isPending && expand.variables === km ? "Searching…" : `Search within ${km} km`}</button>)}
              </div>
            ) : null}
            <div className="flex gap-2">
              <button type="button" className="d-btn-2 flex-1" disabled={extend.isPending} onClick={() => extend.mutate()}>{extend.isPending ? "Adding…" : "Add 15 minutes"}</button>
              <button type="button" className="d-btn-2 flex-1 !border-[#e7b4ae] !text-[#b42318]" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{cancel.isPending ? "Stopping…" : "Stop search"}</button>
            </div>
          </div>
          <p className="d-sub px-0.5">The search keeps running if you leave this page. Players who are already confirmed stay in the squad if you stop.</p>
          <div className="flex gap-2">
            <Link to={`/match/${s.match.id}?tab=squad`} className="d-btn-2 flex-1">View squad</Link>
            <Link to={`/match/${s.match.id}`} className="d-btn-2 flex-1">Return to match</Link>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <button type="button" className="d-btn d-press" onClick={() => nav(`/match/${s.match.id}?tab=squad`)}>View squad</button>
          {!s.squad_complete ? <button type="button" className="d-btn-2" onClick={onAgain}>Search again</button> : null}
        </div>
      )}
    </section>
  );
}

/** The loading state of the whole tab, before the match and any running search are known. */
export function AutoSkeleton() {
  return <div aria-busy className="flex flex-col gap-4"><Skeleton className="h-[92px] !rounded-2xl" /><Skeleton className="h-11 !rounded-full" /><Skeleton className="h-[150px] !rounded-2xl" /></div>;
}
export { spotsLeft };
