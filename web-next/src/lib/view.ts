/**
 * Which home a captain sees: the captain hub or the player side. Remembered on this device. Accounts without the
 * captain role always land on the player side until they turn captain tools on.
 */
import { create } from "zustand";

export type HomeView = "captain" | "player";
const KEY = "oneshort.view";
const read = (): HomeView => { try { return localStorage.getItem(KEY) === "player" ? "player" : "captain"; } catch { return "captain"; } };

export const useView = create<{ view: HomeView; setView: (v: HomeView) => void }>((set) => ({
  view: read(),
  setView: (view) => { try { localStorage.setItem(KEY, view); } catch { /* ignore */ } set({ view }); },
}));
