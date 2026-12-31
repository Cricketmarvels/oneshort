/**
 * /motion-trial: the switches for the UAT motion trial, on screen. Each of the nine effects can be turned off
 * and on for this device, to compare before and after. The page does not exist on production: there it sends
 * the visitor home, and nothing it stores is read.
 */
import { Link, Navigate } from "react-router";

import { Switch } from "@/components/ui";
import { EFFECTS, SITE, TRIAL, canChoose, currentChoice, setChoice, useFlags, type Effect } from "@/lib/motion-trial";

const ABOUT: Record<Effect, { name: string; what: string; where: string; to?: string }> = {
  skeleton: { name: "Skeleton handoff", what: "Loading placeholders shaped like the real card; the card fades in over them.", where: "Home (next match, Games for you) and Find players results", to: "/" },
  tabs: { name: "Tab pill guide", what: "The green highlight slides between tabs and role filters.", where: "Find players: Auto invite / Browse players, and the role filter", to: "/find-players?way=browse" },
  button: { name: "Button to progress", what: "Send invite → Sending… → Invited, and Accept invitation → Accepted, in the same button.", where: "Find players → Invite, and an invitation on a match page", to: "/find-players?way=browse" },
  roll: { name: "Number roll", what: "Squad counts roll digit by digit when they change.", where: "Match page → Squad, home next-match card, Find players match card", to: "/matches" },
  photo: { name: "Shared photo transition", what: "A tapped player photo travels to the profile portrait and back.", where: "Find players → tap a player who has a photo", to: "/find-players?way=browse" },
  recede: { name: "Stack recede", what: "The page steps back slightly while a filter sheet is open.", where: "Find players → Date, Place or Sort", to: "/find-players?way=browse" },
  detents: { name: "Haptic detents", what: "The Place sheet rests at compact, medium or expanded, with a light buzz on Android.", where: "Find players → Place → drag or tap the handle", to: "/find-players?way=browse" },
  tilt: { name: "Velocity tilt", what: "A photo leans as you drag it in the photo viewer (the viewer is part of the trial).", where: "Any profile with a photo → tap the portrait", to: "/me" },
  hold: { name: "Hold to confirm", what: "Calling off a match needs a 900 ms hold, or two plain steps.", where: "A match you run → Call off this match", to: "/matches" },
};

export default function MotionTrialScreen() {
  const flags = useFlags();
  if (!canChoose(SITE)) return <Navigate to="/" replace />;
  const anyOn = EFFECTS.some((e) => flags[e]);
  const mine = currentChoice();
  const set = (e: Effect, on: boolean) => {
    const next = EFFECTS.filter((x) => (x === e ? on : flags[x]));
    setChoice(next.length ? next.join(",") : "off");
  };
  const pill = "inline-flex min-h-11 items-center rounded-full border border-line-strong bg-surface px-4 text-[0.9375rem] font-semibold text-ink";
  return (
    <div className="min-h-dvh paper">
      <main className="font-ui mx-auto w-full max-w-[560px] px-4 pb-12 safe-top">
        <header className="flex items-center justify-between pt-3">
          <Link to="/" className="inline-flex min-h-11 items-center text-[1rem] font-semibold text-accent-deep">← Home</Link>
          <span className="rounded-full bg-accent-soft px-3 py-1 text-[0.8125rem] font-semibold text-accent-deep">{SITE === "uat" ? "Test site" : "This computer"}</span>
        </header>
        <h1 className="font-serif mt-3 text-[2rem] font-semibold leading-tight text-ink">Motion trial</h1>
        <p className="mt-1.5 text-[1rem] leading-snug text-ink-2">Nine small interaction effects. Switch any of them off to see the app as it was. Your choice is kept on this device only.</p>
        <p role="status" className="mt-3 rounded-2xl bg-surface px-4 py-3 text-[0.9375rem] text-ink hairline">
          {anyOn ? `${EFFECTS.filter((e) => flags[e]).length} of ${EFFECTS.length} effects are on.` : SITE === "uat" && !TRIAL.enabled ? "The trial is switched off for everyone." : "All effects are off: this is the app as it was."}
          {mine ? " You have changed the switches on this device." : ""}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={pill} onClick={() => setChoice("on")}>All on</button>
          <button type="button" className={pill} onClick={() => setChoice("off")}>All off</button>
          {mine ? <button type="button" className={pill} onClick={() => setChoice(null)}>Back to the trial's own settings</button> : null}
        </div>
        <ul aria-label="Effects" className="mt-4 overflow-hidden rounded-2xl bg-surface hairline">
          {EFFECTS.map((e, i) => (
            <li key={e} className={i ? "border-t border-line" : undefined}>
              <div className="flex items-start gap-3 px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[1.0625rem] font-semibold text-ink">{i + 1}. {ABOUT[e].name}</p>
                  <p className="mt-0.5 text-[0.9375rem] leading-snug text-ink-2">{ABOUT[e].what}</p>
                  <p className="mt-1 text-[0.875rem] leading-snug text-ink-2">Where: {ABOUT[e].to ? <Link to={ABOUT[e].to!} className="font-semibold text-accent-deep underline underline-offset-4">{ABOUT[e].where}</Link> : ABOUT[e].where}</p>
                </div>
                <Switch checked={flags[e]} onChange={(v) => set(e, v)} label={ABOUT[e].name} />
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[0.875rem] leading-snug text-ink-2">With reduced motion switched on in the phone's settings, nothing slides, rolls or tilts: states change at once.</p>
      </main>
    </div>
  );
}
