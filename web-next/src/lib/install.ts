/**
 * "Add OneShort to your home screen". Browsers that can install with one tap (Chrome / Edge / Samsung Internet on
 * Android, Chrome and Edge on computers) fire `beforeinstallprompt`; we keep that event and fire it from our own
 * button. iPhone and iPad Safari never do, so they get the Share → "Add to Home Screen" steps instead. Apps like
 * WhatsApp and Instagram open links in their own browser, which can't install anything: those visitors are told
 * to open the page in Chrome or Safari first.
 */
import { create } from "zustand";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
export type InstallWay = "installed" | "prompt" | "ios-safari" | "ios-other" | "in-app" | "android-other" | "desktop-other";

const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1);
const isAndroid = /Android/i.test(ua);
const inApp = /Instagram|FBAN|FBAV|FB_IAB|WhatsApp|Line\/|Snapchat|LinkedInApp|Twitter|; wv\)/i.test(ua);
const iosSafari = isIOS && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//i.test(ua);
export const standalone = () =>
  typeof window !== "undefined" && (matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

type State = { event: PromptEvent | null; installed: boolean };
export const useInstallState = create<State>(() => ({ event: null, installed: standalone() }));

/** Called once at start-up (main.tsx), before React, so the browser's one-time event is never missed. */
export function listenForInstall() {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); useInstallState.setState({ event: e as PromptEvent }); });
  window.addEventListener("appinstalled", () => useInstallState.setState({ event: null, installed: true }));
}

export function installWay(s: State): InstallWay {
  if (s.installed || standalone()) return "installed";
  if (s.event) return "prompt";
  if (inApp) return "in-app";
  if (iosSafari) return "ios-safari";
  if (isIOS) return "ios-other";
  if (isAndroid) return "android-other";
  return "desktop-other";
}

export function useInstall() {
  const s = useInstallState();
  return {
    way: installWay(s),
    /** Shows the browser's own install dialog. True when the player said yes. */
    prompt: async () => {
      const e = s.event; if (!e) return false;
      await e.prompt();
      const { outcome } = await e.userChoice;
      useInstallState.setState({ event: null, installed: outcome === "accepted" });
      return outcome === "accepted";
    },
  };
}

// the home-screen card can be put off; it comes back after two weeks
const KEY = "oneshort.installSnooze";
export const installSnoozed = () => { try { return Number(localStorage.getItem(KEY) ?? 0) > Date.now(); } catch { return false; } };
export const snoozeInstall = () => { try { localStorage.setItem(KEY, String(Date.now() + 14 * 86_400_000)); } catch { /* ignore */ } };
