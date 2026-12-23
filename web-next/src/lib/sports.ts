import { create } from "zustand";

export type SportId = "cricket" | "badminton" | "pickleball";
/** Sports switched on in this build. The others stay in the code (their screens, the API) but are hidden
 *  everywhere: no picker, no mention, and their pages send people home. Add a sport here to bring it back. */
export const ENABLED_SPORTS: SportId[] = ["cricket"];
export const SPORT_ORDER: SportId[] = (["cricket", "badminton", "pickleball"] as SportId[]).filter((s) => ENABLED_SPORTS.includes(s));
/** Only one sport is on: nothing to choose, so the choosing screens skip the question. */
export const SINGLE_SPORT = SPORT_ORDER.length === 1;
export const RACKET_ON = SPORT_ORDER.some((s) => s !== "cricket");
export const SPORTS: Record<SportId, { name: string; tagline: string; icon: string }> = {
  cricket: { name: "Cricket", tagline: "Fill your XI, split the fee, find a ground", icon: "sports_cricket" },
  badminton: { name: "Badminton", tagline: "Find a partner or a doubles four near you", icon: "sports_tennis" },
  pickleball: { name: "Pickleball", tagline: "Courts and players at your level", icon: "sports_baseball" },
};
const KEY = "oneshort.sport";
const read = (): SportId | null => {
  if (SINGLE_SPORT) return SPORT_ORDER[0]; // a sport saved on this device before the others were hidden is ignored
  try { const s = localStorage.getItem(KEY) as SportId | null; return s && SPORT_ORDER.includes(s) ? s : null; } catch { return null; }
};

export const useSport = create<{ sport: SportId | null; choose: (s: SportId) => void }>((set) => ({
  sport: read(),
  choose: (sport) => { if (!SPORT_ORDER.includes(sport)) return; try { localStorage.setItem(KEY, sport); } catch { /* ignore */ } set({ sport }); },
}));

export const isRacket = (s: SportId | null | undefined) => s === "badminton" || s === "pickleball";
