const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const nameError = (v: string) => (v.trim().length < 2 ? "Enter your full name" : v.trim().length > 60 ? "That name is too long" : null);
export const emailError = (v: string) => (EMAIL_RE.test(v.trim()) ? null : "Enter a valid email address");
export const passwordError = (v: string) => (v.length < 8 ? "Use at least 8 characters" : !/[A-Z]/.test(v) ? "Add an uppercase letter (A-Z)" : !/[a-z]/.test(v) ? "Add a lowercase letter (a-z)" : !/\d/.test(v) ? "Add a number" : !/[^A-Za-z0-9\s]/.test(v) ? "Add a special character, like @ or #" : null);
export const confirmError = (p: string, c: string) => (p === c ? null : "Passwords don't match");
export const rolesError = (r: string[]) => (r.length ? null : "Pick at least one role");

export function dobError(iso: string | null) {
  if (!iso) return "Enter your date of birth";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Enter a valid date";
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  if (age < 18) return "You must be 18 or older to use OneShort";
  if (age > 100) return "Check the year";
  return null;
}

/** Indian numbers typed any way → E.164; other countries pass through with a leading +. */
export function normalizeMobile(v: string) {
  const digits = v.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  const d = digits.replace(/^0+/, "");
  return d.length === 10 ? `+91${d}` : `+${d}`;
}
export const mobileError = (v: string) => (/^\+\d{10,15}$/.test(normalizeMobile(v)) ? null : "Enter a valid mobile number");

export const PLAYING_ROLES = [
  { id: "batsman", label: "Batter", icon: "sports_cricket" },
  { id: "bowler", label: "Bowler", icon: "sports_baseball" },
  { id: "all_rounder", label: "All-rounder", icon: "all_inclusive" },
  { id: "wicketkeeper", label: "Keeper", icon: "front_hand" },
] as const;
export type PlayingRoleId = (typeof PLAYING_ROLES)[number]["id"];
