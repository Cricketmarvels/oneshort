/** Career game: which balls make up the over, the answers so far (kept on this device until saved), and the one-line replies. */
import type { S } from "@cm/shared";

export type Role = S<"PlayingRole">;
export type Starting = S<"StartingRatingOut">;
export type Step = "role" | "knock" | "rate" | "average" | "milestones" | "boundaries" | "figures" | "economy" | "wickets" | "catches" | "years" | "matches";
export type Answers = {
  role?: Role; runs?: number; balls?: number; rate?: number; average?: number; fifties?: number; hundreds?: number; fours?: number; sixes?: number;
  bestWickets?: number; bestRuns?: number; economy?: number; wickets?: number; catches?: number; years?: number; matches?: number;
};
export type Draft = { step: number; answers: Answers; bowled: Step[] };

const BAT: Step[] = ["knock", "rate", "average", "milestones", "boundaries"];
const BOWL: Step[] = ["figures", "economy", "wickets"];
export function stepsFor(role?: Role): Step[] {
  const skill = role === "bowler" ? BOWL : role === "all_rounder" ? [...BAT, ...BOWL] : BAT;
  return ["role", ...skill, "catches", "years", "matches"];
}
/** Added after the first players were rated: they are asked just these, and their rating updates. */
export const NEW_STEPS: Step[] = ["average", "milestones", "catches"];
export const newStepsFor = (role?: Role) => stepsFor(role).filter((s) => NEW_STEPS.includes(s));

/** Forget a ball's answer: "Not sure", or a role change that makes it irrelevant. */
export const FIELDS: Record<Step, Array<keyof Answers>> = {
  role: ["role"], knock: ["runs", "balls"], rate: ["rate"], average: ["average"], milestones: ["fifties", "hundreds"], boundaries: ["fours", "sixes"],
  figures: ["bestWickets", "bestRuns"], economy: ["economy"], wickets: ["wickets"], catches: ["catches"], years: ["years"], matches: ["matches"],
};
/** A knock needs its runs and a spell its wickets; balls faced and runs given are extras. Boundaries need either. */
export const answered = (s: Step, a: Answers) => (s === "boundaries" || s === "milestones" ? FIELDS[s].some((k) => a[k] !== undefined) : a[FIELDS[s][0]!] !== undefined);
/** A rating needs at least one batting or bowling number; catches add to it but cannot make one alone. */
export const hasSkill = (a: Answers) => stepsFor(a.role).some((s) => !["role", "catches", "years", "matches"].includes(s) && answered(s, a));

/** What the over summary shows for a ball; a skipped one is a dot ball. */
export function ballMark(s: Step, a: Answers): string {
  if (!answered(s, a)) return "•";
  switch (s) {
    case "role": return { batsman: "Bat", bowler: "Bowl", all_rounder: "All", wicketkeeper: "Keep" }[a.role!];
    case "knock": return String(a.runs);
    case "rate": return String(a.rate);
    case "average": return String(a.average);
    case "milestones": return `${a.fifties ?? 0}/${a.hundreds ?? 0}`;
    case "catches": return String(a.catches);
    case "boundaries": return String((a.fours ?? 0) + (a.sixes ?? 0));
    case "figures": return `${a.bestWickets}${a.bestRuns !== undefined ? `/${a.bestRuns}` : "w"}`;
    case "economy": return a.economy!.toFixed(1);
    case "wickets": return String(a.wickets);
    case "years": return `${a.years}y`;
    case "matches": return String(a.matches);
  }
}

export function toBody(a: Answers): S<"CareerIn"> {
  const steps = stepsFor(a.role);
  const bat = steps.includes("knock");
  const bowl = steps.includes("figures");
  return {
    role: a.role!, matches: Math.max(a.matches!, minMatches(a)), years_playing: a.years!,
    batting: bat ? { best_runs: a.runs ?? null, best_balls: a.runs !== undefined ? a.balls ?? null : null, strike_rate: a.rate ?? null, fours: a.fours ?? null, sixes: a.sixes ?? null, average: a.average ?? null, fifties: a.fifties ?? null, hundreds: a.hundreds ?? null } : null,
    bowling: bowl ? { best_wickets: a.bestWickets ?? null, best_runs: a.bestWickets !== undefined ? a.bestRuns ?? null : null, economy: a.economy ?? null, wickets: a.wickets ?? null } : null,
    catches: a.catches ?? null,
  };
}

export function fromCareer(c: S<"CareerIn">): Answers {
  const raw: Record<string, unknown> = {
    role: c.role, matches: c.matches, years: c.years_playing,
    runs: c.batting?.best_runs, balls: c.batting?.best_balls, rate: c.batting?.strike_rate, fours: c.batting?.fours, sixes: c.batting?.sixes,
    average: c.batting?.average, fifties: c.batting?.fifties, hundreds: c.batting?.hundreds, catches: c.catches,
    bestWickets: c.bowling?.best_wickets, bestRuns: c.bowling?.best_runs, economy: c.bowling?.economy, wickets: c.bowling?.wickets,
  };
  return Object.fromEntries(Object.entries(raw).filter(([, v]) => v != null)) as Answers;
}

/** Fewest matches the counts allow (the server refuses impossible totals, so the dial never offers them). */
export function minMatches(a: Answers) {
  const steps = stepsFor(a.role);
  const boundaryRuns = steps.includes("boundaries") ? 4 * (a.fours ?? 0) + 6 * (a.sixes ?? 0) : 0;
  const wickets = steps.includes("wickets") ? a.wickets ?? 0 : 0;
  const milestones = steps.includes("milestones") ? (a.fifties ?? 0) + (a.hundreds ?? 0) : 0;
  return Math.max(1, Math.ceil(boundaryRuns / 150), Math.ceil(wickets / 10), milestones, Math.ceil((a.catches ?? 0) / 10));
}

const draftKey = (uid: string) => `oneshort.career.${uid}`;
const snoozeKey = (uid: string) => `oneshort.career.snooze.${uid}`;
const DAY = 86_400_000;
export function readDraft(uid: string): Draft | null {
  try { return JSON.parse(localStorage.getItem(draftKey(uid)) ?? "null") as Draft | null; } catch { return null; }
}
export function writeDraft(uid: string, d: Draft | null) {
  try { if (d) localStorage.setItem(draftKey(uid), JSON.stringify(d)); else localStorage.removeItem(draftKey(uid)); } catch { /* private mode */ }
}
/** The dashboard pop-up opens by itself at most once every three days; the card on Home stays until it's done. */
export function inviteDue(uid: string) {
  try { return Date.now() - Number(localStorage.getItem(snoozeKey(uid)) ?? 0) > 3 * DAY; } catch { return false; }
}
/** Same rhythm for "new questions" shown to players who were rated before those questions existed. */
const newKey = (uid: string) => `oneshort.career.new.${uid}`;
export function newDue(uid: string) {
  try { return Date.now() - Number(localStorage.getItem(newKey(uid)) ?? 0) > 3 * DAY; } catch { return false; }
}
export function snoozeNew(uid: string) { try { localStorage.setItem(newKey(uid), String(Date.now())); } catch { /* private mode */ } }
export function snoozeInvite(uid: string) { try { localStorage.setItem(snoozeKey(uid), String(Date.now())); } catch { /* private mode */ } }

const pick = (n: number, table: Array<[number, string]>) => table.find(([max]) => n < max)![1];
const INF = Infinity;
export const say = {
  knock: (runs: number, balls?: number) => runs >= 100 ? `A hundred${balls ? ` off ${balls}` : ""}. Did they let you keep the ball?`
    : runs >= 50 ? (balls && runs / balls >= 1.6 ? "Fifty up, and in a hurry." : "Fifty up. Raise the bat.")
    : pick(runs, [[1, "Everyone has a duck. Nobody admits it."], [20, "A quick cameo."], [35, "Got your eye in."], [50, "So close to the fifty."]]),
  rate: (n: number) => pick(n, [[80, "The wall. Bowlers hate you."], [110, "You build an innings."], [135, "Keeps the scoreboard moving."], [165, "Fielders, spread out."], [INF, "Someone find that ball."]]),
  average: (n: number) => pick(n, [[8, "Short stays, sharp exits."], [16, "You get a start most days."], [26, "The side leans on you."], [40, "Bowlers plan for you."], [INF, "They need a new plan."]]),
  milestones: (f: number, h: number) => h > 0 ? (h === 1 ? "A hundred. Nobody forgets their first." : `${h} hundreds. The scorer knows your name.`)
    : pick(f, [[1, "The first fifty is coming."], [4, "You know the feeling of raising the bat."], [12, "Fifties are a habit."], [INF, "Half-centuries for breakfast."]]),
  catches: (n: number) => pick(n, [[1, "Tap the hands to take one."], [10, "Safe pair of hands."], [40, "They hit it to you at their peril."], [INF, "Bucket hands. Captain's favourite fielder."]]),
  boundaries: (f: number, s: number) => f + s === 0 ? "Tap a shot to send it." : `${(4 * f + 6 * s).toLocaleString("en-IN")} runs without running.`,
  figures: (w: number, r?: number) => pick(w, [[1, "Beat the bat all day, no luck."], [3, "Broke the partnership."], [5, r !== undefined && r / w < 6 ? "Ran through the middle order." : "Wickets when it mattered."], [INF, "Five-for. That's a match ball."]]),
  economy: (n: number) => pick(n, [[5, "Nobody gets you away."], [7, "Captain's first choice at the death."], [8.5, "Tidy in T20."], [10.5, "You buy your wickets."], [INF, "Brave lines, small boundaries."]]),
  wickets: (n: number) => pick(n, [[1, "Tap the stumps to count them."], [25, "The first few are the sweetest."], [100, "Batters know your name."], [INF, "That's a lot of long walks back."]]),
  years: (n: number) => pick(n, [[1, "Fresh guard, first season."], [4, "Still learning, still hungry."], [10, "You've seen a few pitches."], [20, "A proper veteran."], [INF, "You've outlasted the bats."]]),
  matches: (n: number) => pick(n, [[10, "Just getting started."], [50, "A regular on the team sheet."], [150, "Weekends well spent."], [INF, "Does your family know where you live?"]]),
};

export const tier = (r: number) => pick(r, [[1300, "Learning the ropes"], [1440, "On the rise"], [1560, "Solid club player"], [1660, "Match-winner"], [INF, "Star of the side"]]);
