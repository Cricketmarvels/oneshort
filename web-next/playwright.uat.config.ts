/**
 * UAT regression: runs against the deployed UAT site after every UAT deploy (scripts/uat-regression.sh).
 * Read-only: it signs in as the guest and looks; it never creates or changes data on UAT.
 *
 * Screenshots are compared with baselines the owner approved (e2e-uat/baselines). New screenshots go to
 * e2e-uat/pending and only become baselines when the owner approves them (scripts/uat-regression.sh --approve).
 */
import { defineConfig } from "@playwright/test";

const capture = process.env.UAT_CAPTURE === "1"; // --baseline: write candidates to pending/, never to baselines/

export default defineConfig({
  testDir: "./e2e-uat",
  timeout: 60_000,
  retries: 1, // the network to UAT can hiccup; a real regression fails twice
  workers: 1,
  reporter: [["list"], ["html", { outputFolder: "e2e-uat/report", open: "never" }]],
  outputDir: "e2e-uat/results",
  snapshotPathTemplate: `e2e-uat/${capture ? "pending" : "baselines"}/{arg}{ext}`,
  updateSnapshots: capture ? "all" : "none",
  expect: {
    timeout: 15_000,
    toHaveScreenshot: { animations: "disabled", caret: "hide", scale: "css", maxDiffPixelRatio: 0.02 },
  },
  use: {
    baseURL: process.env.UAT_URL ?? "https://oneshort-uat.vercel.app",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    timezoneId: "Asia/Kolkata",
    locale: "en-IN",
    contextOptions: { reducedMotion: "reduce" },
    serviceWorkers: "block", // the offline cache would otherwise answer some navigations with stale pages
  },
  projects: [{ name: "phone", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } }],
});
