import type { S, UserMe } from "@cm/shared";
import { create } from "zustand";

import { api, refresh, setSessionExpiredHandler } from "./api";
import { forgetCache, restoreFor } from "./query-client";
import { tokens } from "./tokens";

type AuthState = {
  user: UserMe | null;
  ready: boolean;
  boot: () => Promise<void>;
  signIn: (t: S<"TokenOut">) => Promise<void>;
  reload: () => Promise<UserMe | null>;
  signOut: () => Promise<void>;
};

export const useAuth = create<AuthState>((set, get) => ({
  user: null,
  ready: false,
  boot: async () => {
    try {
      const t = await refresh();
      // the refresh answer already carries the user: open the app now and fetch the full profile alongside
      if (t) { tokens.setAccess(t.access_token); restoreFor(t.user.id); set({ user: t.user as UserMe }); void get().reload(); }
    } catch { /* offline: keep the saved session, the next request retries */ }
    set({ ready: true });
  },
  signIn: async (t) => {
    tokens.setAccess(t.access_token);
    tokens.setRefresh(t.refresh_token);
    forgetCache(); // never show one account's saved screens to another
    restoreFor(t.user.id);
    set({ user: t.user as UserMe });
    void get().reload();
  },
  reload: async () => {
    try { const u = await api<UserMe>("/users/me"); set({ user: u }); return u; } catch { return get().user; }
  },
  signOut: async () => {
    const rt = tokens.getRefresh();
    tokens.clear();
    forgetCache();
    forgetDrafts();
    set({ user: null });
    if (rt) void fetch(`${import.meta.env.VITE_API_URL ?? "/api/v1"}/auth/logout`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: rt }) }).catch(() => undefined);
  },
}));

/** An unsent Find players request and the list position belong to the person who was signed in. */
function forgetDrafts() { try { for (const k of ["one-short-draft", "oneshort.findplayers.y"]) sessionStorage.removeItem(k); } catch { /* private mode */ } }

setSessionExpiredHandler(() => { tokens.clear(); forgetCache(); forgetDrafts(); useAuth.setState({ user: null }); });

export const isCaptain = (u: UserMe | null) => !!u?.roles.includes("captain");
export const isAdmin = (u: UserMe | null) => !!u?.roles.includes("admin");
