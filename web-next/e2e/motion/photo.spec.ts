/**
 * Effect 5, shared photo transition: the tapped photograph travels into the profile's portrait and back.
 * One travelling copy, the photograph's own crop, no page fade under it; and plain navigation whenever there
 * is nothing to travel (no photograph, a direct link, reduced motion, the effect off). Scroll is kept on return.
 */
import { expect, test, type Page } from "@playwright/test";

import { captainWithMatch, freeFor, logIn, motion, newUser } from "./helpers";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");

/** Record every travelling copy that appears, with where it was each frame. */
const watchGhost = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { __ghosts: Array<{ t: number; x: number; y: number; w: number; h: number; r: string }[]>; __max: number };
  w.__ghosts = []; w.__max = 0;
  const tick = () => {
    const all = document.querySelectorAll<HTMLElement>("[data-fx-ghost]");
    w.__max = Math.max(w.__max, all.length);
    for (const g of all) {
      const any = g as HTMLElement & { __log?: { t: number; x: number; y: number; w: number; h: number; r: string }[] };
      if (!any.__log) { any.__log = []; w.__ghosts.push(any.__log); }
      const b = g.getBoundingClientRect();
      any.__log.push({ t: performance.now(), x: b.x, y: b.y, w: b.width, h: b.height, r: getComputedStyle(g).objectFit });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const ghosts = (page: Page) => page.evaluate(() => { const w = window as unknown as { __ghosts: unknown[][]; __max: number }; return { flights: w.__ghosts as Array<{ t: number; x: number; y: number; w: number; h: number; r: string }[]>, max: w.__max }; });
const reset = (page: Page) => page.evaluate(() => { const w = window as unknown as { __ghosts: unknown[]; __max: number }; w.__ghosts = []; w.__max = 0; });

/** A family name of this run's own: leftovers from earlier runs must not look the same in the list. */
const fam = () => `B${Array.from({ length: 5 }, () => "aeioulmnrst"[Math.floor(Math.random() * 11)]).join("")}`;
async function seed(request: Parameters<typeof captainWithMatch>[0]) {
  const F = fam();
  const c = await captainWithMatch(request, { squad: 3 });
  const veer = await newUser(request, `Veer ${F}`, "bowler", c.at, "bowler.jpg");
  await freeFor(request, veer, c.start, c.at);
  for (const [n, f] of [["Samar Pace", "batting-action.jpg"], ["Ishan Swing", "club-ground.jpg"], ["Kabir Seam", "stadium-crowd.jpg"], ["Rehan Spin", "street-india.jpg"], [`Dev ${F}`, undefined], ["Arjun Cutter", "bowler.jpg"]] as const) await freeFor(request, await newUser(request, n, "bowler", c.at, f), c.start, c.at);
  return { ...c, veer, F };
}

test("the photograph travels to the profile portrait and back; scroll is kept on return", async ({ page, request }) => {
  const c = await seed(request);
  await motion(page, "photo");
  await watchGhost(page);
  await logIn(page, c.cap.email);
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  const list = page.getByRole("list", { name: "Available players" });
  await expect(list).toBeVisible();
  const row = list.locator("li").filter({ hasText: `Veer ${c.F}` });
  await row.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 40));
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const src = (await row.locator("img").first().boundingBox())!;
  await page.waitForTimeout(400);          // the profile's code is fetched ahead, as it would be while a person reads the list
  await reset(page);
  await row.locator("button").first().click();
  await page.waitForURL(/\/player\//);
  const hero = page.getByRole("img", { name: `Veer ${c.F}'s photograph` }).first();
  await expect(page.getByRole("heading", { name: `Veer ${c.F}` })).toBeVisible();
  await expect(page.locator("[data-fx-ghost]")).toHaveCount(0);
  await expect(hero).toBeVisible();
  const dst = (await hero.boundingBox())!;
  let g = await ghosts(page);
  expect(g.max, "one travelling copy at a time").toBe(1);
  expect(g.flights.length).toBe(1);
  const f = g.flights[0]!;
  expect(f.length, "it was on screen for several frames").toBeGreaterThan(4);
  // it starts on the tapped photograph and ends on the portrait, growing on the way
  expect(Math.abs(f[0]!.x - src.x)).toBeLessThanOrEqual(6);
  expect(Math.abs(f[0]!.w - src.width)).toBeLessThanOrEqual(6);
  const last = f[f.length - 1]!;
  expect(Math.abs(last.w - dst.width), "ends at the portrait's size").toBeLessThanOrEqual(8);
  expect(Math.abs(last.x - dst.x)).toBeLessThanOrEqual(8);
  expect(Math.abs(last.y - dst.y)).toBeLessThanOrEqual(8);
  for (const s of f) { expect(Math.abs(s.w - s.h), "stays round: the crop is kept").toBeLessThanOrEqual(1); expect(s.r).toBe("cover"); }
  const travel = last.t - f[0]!.t;
  expect(travel, "about 260 ms").toBeGreaterThan(150);
  expect(travel).toBeLessThan(900);
  expect(await page.evaluate(() => window.scrollY), "the profile opens at its top").toBe(0);
  await expect(hero).toBeVisible();

  // and back
  await reset(page);
  await page.goBack();
  await expect(list).toBeVisible();
  await expect(page.locator("[data-fx-ghost]")).toHaveCount(0);
  g = await ghosts(page);
  expect(g.max).toBe(1);
  const b = g.flights[0]!;
  expect(b[0]!.w).toBeGreaterThan(b[b.length - 1]!.w);                      // it shrinks back into the row
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollBefore);
  const again = (await list.locator("li").filter({ hasText: `Veer ${c.F}` }).locator("img").first().boundingBox())!;
  expect(Math.abs(again.y - src.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(b[b.length - 1]!.x - again.x)).toBeLessThanOrEqual(8);
  expect(Math.abs(b[b.length - 1]!.y - again.y)).toBeLessThanOrEqual(8);
});

test("nothing to travel means plain navigation: no photograph, a direct link, reduced motion, the effect off", async ({ page, request, browser }) => {
  const c = await seed(request);
  await motion(page, "photo");
  await watchGhost(page);
  await logIn(page, c.cap.email);
  // a player with no photograph
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  const list = page.getByRole("list", { name: "Available players" });
  await list.locator("li").filter({ hasText: `Dev ${c.F}` }).locator("button").first().click();
  await page.waitForURL(/\/player\//);
  await expect(page.getByRole("heading", { name: `Dev ${c.F}` })).toBeVisible();
  expect((await ghosts(page)).max).toBe(0);
  // a direct link to a profile
  await page.goto(`/player/${c.veer.id}`);
  await expect(page.getByRole("heading", { name: `Veer ${c.F}` })).toBeVisible();
  expect((await ghosts(page)).max).toBe(0);
  // Back from a directly opened profile is ordinary too
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  await expect(list).toBeVisible();

  for (const how of ["reduced", "off"] as const) {
    const ctx = await browser.newContext({ viewport: page.viewportSize()!, serviceWorkers: "block", reducedMotion: how === "reduced" ? "reduce" : "no-preference" });
    const p = await ctx.newPage();
    await motion(p, how === "off" ? "tabs" : "photo");
    await watchGhost(p);
    await logIn(p, c.cap.email);
    await p.goto(`/match/${c.matchId}/players?way=browse`);
    await p.getByRole("list", { name: "Available players" }).locator("li").filter({ hasText: `Veer ${c.F}` }).locator("button").first().click();
    await p.waitForURL(/\/player\//);
    await expect(p.getByRole("heading", { name: `Veer ${c.F}` })).toBeVisible();
    expect((await ghosts(p)).max, how).toBe(0);
    await p.goBack();
    await expect(p.getByRole("list", { name: "Available players" })).toBeVisible();
    expect((await ghosts(p)).max, how).toBe(0);
    await ctx.close();
  }
});
