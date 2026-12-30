export const rupees = (paise: number | null | undefined) => `₹${Math.round((paise ?? 0) / 100).toLocaleString("en-IN")}`;

/** Ratings are kept in points (1500 = typical club player) and shown out of 10. Mirrors backend rating_engine/card.py. */
export const toTen = (points: number) => 1 + 9 / (1 + Math.exp(-(points - 1500) / 200));
export const fmtRating = (points: number | null | undefined) => (points == null ? "—" : toTen(points).toFixed(1));
/** Uncertainty (RD, in points) around a rating, on the same out-of-10 scale. */
export const fmtSpread = (points: number, rd: number) => `±${((toTen(points + rd) - toTen(points - rd)) / 2).toFixed(1)}`;
/** Change between two ratings, signed. */
export const fmtChange = (from: number, to: number) => { const d = Math.round((toTen(to) - toTen(from)) * 10) / 10; return `${d > 0 ? "+" : ""}${d.toFixed(1).replace("-0.0", "0.0")}`; };

export function when(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-IN", opts).format(new Date(iso));
}

export function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  if (s < 7 * 86_400) return `${Math.round(s / 86_400)} d ago`;
  return when(iso, { day: "numeric", month: "short" });
}

export function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export const ROLE_LABEL: Record<string, string> = { batsman: "Batter", bowler: "Bowler", all_rounder: "All-rounder", wicketkeeper: "Keeper" };
export const roleLabel = (r: string) => ROLE_LABEL[r] ?? r.replace(/_/g, " ");
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Time the app was on screen: "under 1 min", "12 min", "1 h 5 min". */
export function spent(seconds: number) {
  if (seconds <= 0) return "0 min";
  if (seconds < 60) return "under 1 min";
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
