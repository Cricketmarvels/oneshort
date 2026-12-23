/**
 * Where to go once sign-up, terms and profile setup are done. A squad link opened while signed out stores
 * itself here so the new player lands back on it instead of on Home.
 */
const KEY = "oneshort.returnTo";
const safe = (p: string | null) => (p && p.startsWith("/") && !p.startsWith("//") ? p : null);

export function setReturnTo(path: string) { try { sessionStorage.setItem(KEY, path); } catch { /* ignore */ } }
export function peekReturnTo(): string | null { try { return safe(sessionStorage.getItem(KEY)); } catch { return null; } }
export function takeReturnTo(fallback = "/"): string {
  const p = peekReturnTo();
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
  return p ?? fallback;
}
