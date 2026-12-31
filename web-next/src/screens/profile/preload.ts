/** Fetching the profile screen's code ahead of time (motion trial, shared photo). See ./lazy.tsx. */
import type { ComponentType } from "react";

import type { ProfileView } from "@/lib/profile";

export type ProfileScreenProps = { view: ProfileView };
export const loadProfileScreen = () => import("./index");
let ready: ComponentType<ProfileScreenProps> | null = null;
let asked: Promise<void> | null = null;

/** Fetch the screen's code now (once). */
export function preloadProfileScreen(): Promise<void> {
  asked ??= loadProfileScreen().then((m) => { ready = m.default; }, () => { asked = null; });
  return asked;
}
export const readyProfileScreen = () => ready;
