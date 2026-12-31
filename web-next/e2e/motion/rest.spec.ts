/**
 * At rest, the trial changes nothing that can be seen: the same screens, with the same data, are photographed
 * with the trial off and with it on, and compared. (Motion only shows while something is changing.) Run with
 * reduced motion so no entrance animation is caught half way, as the UAT regression does.
 */
import fs from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { captainWithMatch, freeFor, logIn, motion, newUser } from "./helpers";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");

async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await expect(page.locator(".skeleton, .animate-pulse")).toHaveCount(0, { timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);                                         // a once-only prompt may open here: it is put off, then the screen is at rest
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(600);
}

test("the main screens look the same at rest with the trial on as with it off", async ({ browser, request }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-390", "one size is enough: the UAT regression's own");
  test.setTimeout(180_000);
  const c = await captainWithMatch(request, { squad: 9 });
  for (const [n, r, f] of [["Veer Bowler", "bowler", "bowler.jpg"], ["Samar Pace", "bowler", undefined], ["Tarun Bat", "batsman", "club-ground.jpg"]] as const) await freeFor(request, await newUser(request, n, r, c.at, f), c.start, c.at);
  const player = await newUser(request, "Nikhil Home", "batsman", c.at);
  const screens: Array<[string, string, string]> = [
    ["captain-home", c.cap.email, "/"],
    ["find-players", c.cap.email, `/match/${c.matchId}/players?way=browse`],
    ["match-overview", c.cap.email, `/match/${c.matchId}`],
    ["match-squad", c.cap.email, `/match/${c.matchId}?tab=squad`],
    ["requests", c.cap.email, `/match/${c.matchId}/requests`],
    ["player-home", player.email, "/"],
    ["match-as-player", player.email, `/match/${c.matchId}`],
  ];
  const shots: Record<string, Buffer> = {};
  for (const mode of ["off", "on"] as const) {
    for (const who of [c.cap.email, player.email]) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce", timezoneId: "Asia/Kolkata", locale: "en-IN" });
      const page = await ctx.newPage();
      await motion(page, mode);
      await logIn(page, who);
      for (const [name, email, url] of screens) {
        if (email !== who) continue;
        await page.goto(url);
        await settle(page);
        shots[`${name}.${mode}`] = await page.screenshot({ animations: "disabled", caret: "hide", scale: "css", mask: [page.locator("time, [data-testid=bell-count]"), page.getByText(/^Good (morning|afternoon|evening|night)/i)], maskColor: "#d9cfc0" });
      }
      await ctx.close();
    }
  }
  const report: string[] = [];
  for (const [name] of screens) {
    const file = testInfo.snapshotPath(`${name}.png`);
    fs.mkdirSync(file.replace(/\/[^/]+$/, ""), { recursive: true });
    fs.writeFileSync(file, shots[`${name}.off`]!);                      // the original is the reference
    let ok = true;
    try { expect(shots[`${name}.on`]!).toMatchSnapshot(`${name}.png`, { maxDiffPixelRatio: 0.004 }); } catch (e) { ok = false; if (process.env.REST_KEEP) { fs.writeFileSync(`${process.env.REST_KEEP}/${name}.off.png`, shots[`${name}.off`]!); fs.writeFileSync(`${process.env.REST_KEEP}/${name}.on.png`, shots[`${name}.on`]!); } report.push(`${name}: ${String(e).split("\n").find((l) => /pixels/.test(l)) ?? "differs"}`); }
    if (ok) report.push(`${name}: same`);
    fs.rmSync(file);
  }
  console.log("REST " + report.join(" | "));
  expect(report.filter((r) => !r.endsWith("same"))).toEqual([]);
});
