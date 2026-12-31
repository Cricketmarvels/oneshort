/**
 * The motion-trial specs (e2e/motion): Chromium and WebKit, at 360 px, 390 px and desktop width, against the
 * isolated local stack only. Run: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174 npx playwright test -c playwright.motion.config.ts
 */
import { defineConfig } from "@playwright/test";

const phone = (browserName: "chromium" | "webkit", width: number, height: number) => ({ browserName, viewport: { width, height }, isMobile: browserName === "chromium", hasTouch: true, serviceWorkers: "block" as const });
export default defineConfig({
  testDir: "./e2e/motion",
  timeout: 90_000,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: process.env.BASE_URL ?? "http://127.0.0.1:4174", trace: "retain-on-failure" },
  projects: [
    { name: "chromium-360", use: phone("chromium", 360, 720) },
    { name: "chromium-390", use: phone("chromium", 390, 844) },
    { name: "chromium-desktop", use: { browserName: "chromium", viewport: { width: 1280, height: 800 }, serviceWorkers: "block" } },
    { name: "webkit-360", use: phone("webkit", 360, 720) },
    { name: "webkit-390", use: phone("webkit", 390, 844) },
    { name: "webkit-desktop", use: { browserName: "webkit", viewport: { width: 1280, height: 800 }, serviceWorkers: "block" } },
  ],
});
