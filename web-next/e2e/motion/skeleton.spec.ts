/**
 * Effect 1, skeleton handoff. Cold load, saved data, a quick answer, an error and its retry; that the placeholder
 * is hidden from assistive technology; and that the real card lands exactly where the placeholder stood.
 */
import { expect, test, type Page } from "@playwright/test";

import { captainWithMatch, freeFor, logIn, motion, newUser } from "./helpers";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Remember every handoff phase the page passes through. */
const watchPhases = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { __phases: string[] };
  w.__phases = [];
  new MutationObserver(() => { for (const el of document.querySelectorAll("[data-handoff]")) { const p = el.getAttribute("data-handoff")!; if (w.__phases[w.__phases.length - 1] !== p) w.__phases.push(p); } }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-handoff"] });
});
const phases = (page: Page) => page.evaluate(() => (window as unknown as { __phases: string[] }).__phases);
const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

async function seed(request: Parameters<typeof captainWithMatch>[0]) {
  const c = await captainWithMatch(request, { squad: 2 });
  for (const [n, r] of [["Veer Bowler", "bowler"], ["Samar Pace", "bowler"], ["Tarun Bat", "batsman"]] as const) await freeFor(request, await newUser(request, n, r, c.at), c.start, c.at);
  return c;
}

test("Find players: a slow first load shows row-shaped placeholders, and the rows take their place without a jump", async ({ page, request }) => {
  const c = await seed(request);
  await motion(page, "skeleton");
  await watchPhases(page);
  await logIn(page, c.cap.email);
  await page.route("**/api/v1/players/nearby*", async (r) => { await wait(1100); await r.continue(); });
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  const region = page.locator("[data-handoff]");
  await expect(region).toHaveAttribute("data-handoff", "skeleton");
  await expect(region).toHaveAttribute("aria-busy", "true");
  await expect(region).toHaveAttribute("aria-label", "Loading players");
  await expect(region.locator("> div[aria-hidden=true]")).toHaveCount(1);                       // the placeholders are not read out
  await expect(page.getByRole("list", { name: "Available players" })).toHaveCount(0);
  const ghostCard = await box(page, "[data-handoff] > div[aria-hidden] > div");
  const ghostPhoto = await box(page, "[data-handoff] .skeleton.size-12");
  const ghostRow2 = await box(page, "[data-handoff] > div[aria-hidden] > div > div:nth-child(2)");

  const list = page.getByRole("list", { name: "Available players" });
  await expect(list).toBeVisible();
  await expect(region).toHaveAttribute("data-handoff", "content");
  await expect(region).not.toHaveAttribute("aria-busy", "true");
  await expect(region.locator(".skeleton")).toHaveCount(0);
  const card = (await list.boundingBox())!;
  const photo = (await list.locator("li").first().locator("img, [data-testid=player-initials]").first().boundingBox())!;
  const row2 = (await list.locator("li").nth(1).boundingBox())!;
  for (const [a, b, what] of [[card.x, ghostCard.x, "card left"], [card.y, ghostCard.y, "card top"], [card.width, ghostCard.width, "card width"], [photo.x, ghostPhoto.x, "photo left"], [photo.width, ghostPhoto.width, "photo size"], [photo.height, ghostPhoto.height, "photo size"]] as const) expect(Math.abs(a - b), what).toBeLessThanOrEqual(1);
  expect(Math.abs(photo.y - ghostPhoto.y), "photo top").toBeLessThanOrEqual(12);
  expect(Math.abs(row2.y - ghostRow2.y), "second row top").toBeLessThanOrEqual(24);
  expect(await phases(page)).toEqual(["wait", "skeleton", "fade", "content"]);
});

test("saved data and quick answers never show a placeholder; a change of filter keeps the list on screen", async ({ page, request }) => {
  const c = await seed(request);
  await motion(page, "skeleton");
  await watchPhases(page);
  await logIn(page, c.cap.email);
  // a quick answer: served at once
  const quick = await request.get(`${process.env.E2E_API ?? "http://127.0.0.1:8002/api/v1"}/players/nearby`, { headers: c.cap.h, params: { radius_km: 10, sort: "distance", available_on: new Date(c.start.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10), for_match: c.matchId } });
  const body = await quick.text();
  let served = 0;
  await page.route("**/api/v1/players/nearby*", async (r) => { served += 1; if (served === 1) await r.fulfill({ status: 200, contentType: "application/json", body }); else await r.continue(); });
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  const list = page.getByRole("list", { name: "Available players" });
  await expect(list).toBeVisible();
  expect(await phases(page)).not.toContain("skeleton");
  expect(await phases(page)).not.toContain("fade");

  // a change of filter refreshes in the background: the rows stay, no placeholder
  await page.evaluate(() => { (window as unknown as { __phases: string[] }).__phases = []; });
  await page.getByRole("radio", { name: "Bowlers" }).click();
  await expect(page.getByRole("heading", { name: "2 available bowlers" })).toBeVisible();
  expect((await phases(page)).filter((p) => p !== "content")).toEqual([]);
  await expect(page.getByRole("list", { name: "Available players" })).toBeVisible();

  // saved data: leave for the match page and come back inside the app
  await page.getByRole("link", { name: /Squad and requests/ }).click();
  await page.waitForURL(/\/requests/);
  await page.evaluate(() => { (window as unknown as { __phases: string[] }).__phases = []; });
  await page.goBack();
  await expect(list).toBeVisible();
  expect((await phases(page)).filter((p) => p !== "content")).toEqual([]);
});

test("an error is its own state, and Try again goes through the placeholder to the list", async ({ page, request }) => {
  const c = await seed(request);
  await motion(page, "skeleton");
  await logIn(page, c.cap.email);
  let fail = true;
  await page.route("**/api/v1/players/nearby*", async (r) => { if (fail) await r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "Try again shortly." } }) }); else { await wait(700); await r.continue(); } });
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  await expect(page.getByRole("alert").filter({ hasText: "We couldn't load players" })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("[data-handoff]")).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("[data-handoff]")).toHaveAttribute("data-handoff", "skeleton");
  await expect(page.getByRole("list", { name: "Available players" })).toBeVisible();
  await expect(page.locator("[data-handoff] .skeleton")).toHaveCount(0);
});

test("nobody available is its own state: no placeholder is left behind", async ({ page, request }) => {
  const c = await captainWithMatch(request, { squad: 2 });
  await motion(page, "skeleton");
  await logIn(page, c.cap.email);
  await page.route("**/api/v1/players/nearby*", async (r) => { await wait(500); await r.continue(); });
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  await expect(page.getByRole("heading", { name: "No players found" })).toBeVisible();
  await expect(page.locator("[data-handoff] .skeleton")).toHaveCount(0);
});

test("home: the captain's next match and a player's Games for you arrive where their placeholders stood", async ({ page, request, browser }) => {
  const c = await seed(request);
  await motion(page, "skeleton");
  await logIn(page, c.cap.email);
  await page.route("**/api/v1/dashboard", async (r) => { await wait(1000); await r.continue(); });
  await page.goto("/");
  const slot = page.locator("[data-handoff]").filter({ has: page.locator(".aspect-\\[3\\/1\\]") });
  await expect(slot).toHaveAttribute("data-handoff", "skeleton");
  const ghost = (await slot.locator("> div[aria-hidden] > div").boundingBox())!;
  const ghostBtn = (await slot.locator(".skeleton.h-\\[50px\\]").boundingBox())!;
  const next = page.getByRole("region", { name: "Next match" });
  await expect(next).toBeVisible();
  await expect(slot.locator(".skeleton")).toHaveCount(0);
  const real = (await next.boundingBox())!;
  expect(Math.abs(real.x - ghost.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(real.y - ghost.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(real.width - ghost.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(real.height - ghost.height), "card height").toBeLessThanOrEqual(12);
  const mainBtn = (await next.locator(".d-btn").first().boundingBox())!;
  expect(Math.abs(mainBtn.y - ghostBtn.y), "main button top").toBeLessThanOrEqual(10);
  expect(Math.abs(mainBtn.height - ghostBtn.height)).toBeLessThanOrEqual(1);

  // a player nearby sees the captain's open game under "Games for you"
  const player = await newUser(request, "Nikhil Home", "batsman", c.at);
  const ctx = await browser.newContext({ viewport: page.viewportSize()!, serviceWorkers: "block" });
  const p2 = await ctx.newPage();
  await motion(p2, "skeleton");
  await logIn(p2, player.email);
  await p2.route("**/api/v1/discovery/teams", async (r) => { await wait(1000); await r.continue(); });
  await p2.goto("/");
  const games = p2.locator("section[aria-labelledby=games-title] [data-handoff]");
  await expect(games).toHaveAttribute("data-handoff", "skeleton");
  await expect(games).toHaveAttribute("aria-busy", "true");
  const gCard = (await games.locator("> div[aria-hidden] .d-card").first().boundingBox())!;
  const card = p2.getByRole("article").first();
  await expect(card).toBeVisible();
  await expect(games.locator(".skeleton")).toHaveCount(0);
  const rCard = (await card.boundingBox())!;
  expect(Math.abs(rCard.x - gCard.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(rCard.y - gCard.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(rCard.width - gCard.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(rCard.height - gCard.height), "game card height").toBeLessThanOrEqual(30);
  await ctx.close();
});
