/**
 * The profile screen, loaded on demand as before, with one addition for the motion trial: its code can be
 * fetched ahead of time (./preload.ts). React shows its loading screen for at least 300 ms the first time a
 * lazily loaded screen is opened, which leaves a travelling photograph nowhere to land; a screen that was
 * fetched ahead is drawn at once. Nothing fetches it ahead unless the shared-photo effect is on, so without the
 * trial this is exactly React.lazy.
 */
import { lazy, useState, type ComponentType } from "react";

import { loadProfileScreen, readyProfileScreen, type ProfileScreenProps } from "./preload";

const Lazy = lazy(loadProfileScreen);

export function ProfileScreenLazy(props: ProfileScreenProps) {
  const [Screen] = useState<ComponentType<ProfileScreenProps>>(() => readyProfileScreen() ?? Lazy);   // decided once per visit, so the screen never swaps under the reader
  return <Screen {...props} />;
}
