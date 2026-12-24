/**
 * Career game: the pop-up on the player home, a batter's over, resuming a half-played over, skipping balls, an
 * all-rounder's longer over, and the starting rating showing (labelled) on the profile.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
test.describe.configure({ mode: "serial" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const shot = async (page: Page, name: string) => { await page.waitForTimeout(700); await page.screenshot({ path: `e2e/out/career-${name}.png`, fullPage: true }); };
const type = async (page: Page, what: string, v: number) => { const f = page.getByRole("textbox", { name: `Type ${what}` }); await f.fill(String(v)); await f.press("Enter"); };
const nextBall = (page: Page) => page.getByRole("button", { name: "Next ball" }).click();

test.beforeEach(async ({ page, request }) => {
  const r = await request.post(`${API}/auth/login`, { data: { email: "kiran.tyagi@example.in", password: PW } });
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  expect((await request.delete(`${API}/players/me/career`, { headers: h })).status()).toBe(204);
  await page.goto("/login");
  await page.evaluate(() => localStorage.setItem("oneshort.view", "player"));
  await page.reload();
  await page.getByLabel("Email").fill("kiran.tyagi@example.in");
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
});

test("batter: pop-up, over, resume, rating, profile", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const popup = page.getByRole("dialog", { name: "Find your rating out of 10" });
  await expect(popup).toBeVisible({ timeout: 15_000 });
  await shot(page, "0-popup");
  await popup.getByRole("button", { name: "Let's play" }).click();

  await expect(page.getByRole("heading", { name: "How do you win matches?" })).toBeVisible();
  await shot(page, "1-role");
  await page.getByRole("button", { name: /With the bat/ }).click();

  await expect(page.getByRole("button", { name: "Next ball" })).toBeDisabled();   // nothing is assumed
  await type(page, "runs", 87);
  await type(page, "balls faced", 42);
  await shot(page, "2-knock");
  await nextBall(page);

  await type(page, "strike rate", 138);
  await shot(page, "3-rate");
  await nextBall(page);

  // batting average, then fifties and hundreds
  await expect(page.getByRole("heading", { name: "What's your batting average?" })).toBeVisible();
  await type(page, "average", 34);
  await shot(page, "3a-average");
  await nextBall(page);
  await expect(page.getByRole("heading", { name: "How many fifties and hundreds?" })).toBeVisible();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Add a fifty" }).click();
  await page.getByRole("button", { name: "Add a hundred" }).click();
  await type(page, "fifties", 9);
  await shot(page, "3b-milestones");
  await nextBall(page);

  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Hit a six" }).click();
  await page.getByRole("button", { name: "Hit a four" }).click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: "e2e/out/career-4-boundaries.png", fullPage: true });
  await type(page, "fours", 140);
  await type(page, "sixes", 45);
  await nextBall(page);

  await expect(page.getByRole("heading", { name: "How many catches have you taken?" })).toBeVisible();
  await page.getByRole("button", { name: "Add a catch" }).click();
  await type(page, "catches", 31);
  await shot(page, "4a-catches");
  await nextBall(page);

  // leave half way: the over is kept and Home offers to finish it
  await expect(page.getByRole("heading", { name: "How long have you been playing?" })).toBeVisible();
  await page.getByRole("button", { name: "Save & exit" }).click();
  await expect(page.getByText("Finish your over")).toBeVisible();
  await expect(popup).toHaveCount(0);   // asked once, not again
  await shot(page, "5-home-card");
  await page.getByRole("button", { name: "Find your rating out of 10" }).click();
  await expect(page.getByRole("heading", { name: "How long have you been playing?" })).toBeVisible();

  await type(page, "years", 6);
  await shot(page, "6-years");
  await nextBall(page);
  await type(page, "matches", 60);
  await shot(page, "7-matches");
  await page.getByRole("button", { name: "Get my rating" }).click();
  await expect(page.getByText("Your starting rating")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/^\d\.\d$/).first()).toBeVisible();   // out of 10, not points
  await page.waitForTimeout(1500);
  await shot(page, "8-reveal");

  await page.getByRole("button", { name: "See my rating and stats" }).click();
  await expect(page.getByText("From own numbers", { exact: true })).toBeVisible();
  await expect(page.getByText("87 (42)")).toBeVisible();
  await expect(page.getByText("9 / 1", { exact: true })).toBeVisible();   // fifties / hundreds
  await expect(page.getByText("Fielding", { exact: true }).first()).toBeVisible();   // catches give a fielding figure
  await expect(page.getByText(/New questions/)).toHaveCount(0);   // just answered: nothing new to ask
  await shot(page, "9-profile");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: /^Hi, / })).toBeVisible();   // the rating now lives on the profile, not beside the name
  await expect(page.getByRole("button", { name: "Find your rating out of 10" })).toHaveCount(0);
  await expect(page.getByText("Finish your over")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("all-rounder: twelve balls, skips are dot balls, three ratings", async ({ page }) => {
  await page.getByRole("dialog", { name: "Find your rating out of 10" }).getByRole("button", { name: "Let's play" }).click();
  await page.getByRole("button", { name: /With both/ }).click();
  await expect(page.getByText("Ball 2 of 12")).toBeVisible();
  await page.getByRole("slider", { name: "Runs" }).fill("64");
  await expect(page.getByText("(?)")).toBeVisible();   // balls not given, so not assumed
  await nextBall(page);
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Not sure, skip it" }).click();   // rate, average, fifties, boundaries
  await page.getByRole("button", { name: "4 wickets" }).click();
  await shot(page, "a-figures");
  await nextBall(page);
  await type(page, "economy", 7.2);
  await shot(page, "b-economy");
  await nextBall(page);
  await type(page, "wickets", 80);
  await shot(page, "c-wickets");
  await nextBall(page);
  await page.getByRole("button", { name: "Not sure, skip it" }).click();   // catches
  await type(page, "years", 8);
  await nextBall(page);
  await type(page, "matches", 70);
  await page.getByRole("button", { name: "Get my rating" }).click();
  await expect(page.getByText("Your starting rating")).toBeVisible({ timeout: 10_000 });
  for (const label of ["Batting", "Bowling", "All-rounder"]) await expect(page.getByText(label, { exact: true })).toBeVisible();
  await expect(page.getByText(/best-innings strike rate|Runs per wicket/)).toHaveCount(0);
  await page.waitForTimeout(1500);
  await shot(page, "d-reveal");
});

test("all dot balls gives no rating and says why", async ({ page }) => {
  await page.getByRole("dialog", { name: "Find your rating out of 10" }).getByRole("button", { name: "Let's play" }).click();
  await page.getByRole("button", { name: /With the ball/ }).click();
  for (let i = 0; i < 4; i++) { await page.getByRole("button", { name: "Not sure, skip it" }).click(); await expect(page.getByText(`Ball ${i + 3} of 7`)).toBeVisible(); }   // three bowling balls and catches
  await type(page, "years", 2);
  await nextBall(page);
  await type(page, "matches", 10);
  await expect(page.getByRole("alert")).toContainText("All dot balls");
  await expect(page.getByRole("button", { name: "Get my rating" })).toBeDisabled();
});

test("no verified matches: the starting rating leads until matches are verified", async ({ page, request }) => {
  const r = await request.post(`${API}/auth/login`, { data: { email: "kiran.tyagi@example.in", password: PW } });
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  // stand in for a new player: the same screen with the verified side empty
  await page.route("**/api/v1/home*", async (route) => {
    const res = await route.fetch(); const body = await res.json();
    body.data.rating = null; body.data.verified_matches = 0;
    await route.fulfill({ response: res, json: body });
  });
  const put = await request.put(`${API}/players/me/career`, { headers: h, data: { role: "bowler", matches: 40, years_playing: 4, bowling: { best_wickets: 4, best_runs: 19, economy: 7.1, wickets: 52 } } });
  expect(put.ok(), await put.text()).toBe(true);
  const home = page.waitForResponse((x) => x.url().endsWith("/api/v1/home"), { timeout: 15_000 });
  await page.goto("/");
  await home;
  await expect(page.getByRole("heading", { level: 1, name: /^Hi, / })).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: "Find your rating out of 10" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Find your rating out of 10" })).toHaveCount(0);
});
