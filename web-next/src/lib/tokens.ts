/** Session tokens: the access token lives in memory, the refresh token in localStorage (same-origin PWA). */
const KEY = "oneshort.refresh";
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage blocked: session is per load */ } };

export const tokens = {
  access: null as string | null,
  setAccess(t: string | null) { this.access = t; },
  getRefresh() { return read(KEY); },
  setRefresh(t: string | null) { write(KEY, t); },
  clear() { this.access = null; write(KEY, null); },
};
