/**
 * Leaderboard shows players rated from their career answers in a separate "Not yet verified" list, with an area
 * switch; a player with no location or city gets the India-wide board instead of an error.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

test("career-rated player appears in the not-yet-verified list", async ({ page, request }) => {
  const stamp = Date.now().toString(36);
  const email = `board${stamp}@example.in`;
  const name = `Board Tester ${stamp}`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-03-10", email, password: PW, confirm_password: PW, playing_roles: ["batsman"] } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  const c = await request.put(`${API}/players/me/career`, { headers: h, data: { role: "batsman", matches: 50, years_playing: 5, batting: { best_runs: 74, best_balls: 48, strike_rate: 128, fours: 90, sixes: 20 } } });
  expect(c.ok(), await c.text()).toBe(true);
  const card = (await (await request.get(`${API}/home`, { headers: h })).json()).data.rating_card.overall as number;

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/players");

  // the player's own standing comes first: rating, rank and whether it is verified, before any list
  await expect(page.getByRole("heading", { name: "Rankings" })).toBeVisible();
  const mine = page.getByRole("button", { name: /^Your rating: / });
  await expect(mine).toBeVisible();
  await expect(mine).toContainText(card.toFixed(1));
  await expect(mine).toContainText("Self-rated");
  await expect(mine).toContainText(/Rank \d+ of \d+/);
  expect((await mine.boundingBox())!.y).toBeLessThan(200);
  await page.screenshot({ path: "e2e/out/rankings-self.png", fullPage: true });
  const section = page.getByRole("region", { name: "Not yet verified" });
  await expect(section).toBeVisible();
  // a new player can sit below the first 50 on a busy board: keep loading until their own row is there
  const more = page.getByRole("button", { name: /^Show more players/ });
  for (let i = 0; i < 20 && !(await section.getByText(name).count()) && (await more.count()); i++) {
    const loaded = await section.getByRole("listitem").count();
    await more.click();
    await expect.poll(() => section.getByRole("listitem").count()).toBeGreaterThan(loaded);
  }
  await expect(section.getByText(name).first()).toBeVisible();
  await expect(section.getByText(card.toFixed(1)).first()).toBeVisible();   // same number as the rating card
  await expect(page.getByRole("button", { name: /^Area: All of India/ })).toBeVisible();   // no location or city: India-wide board
  await expect(page.getByRole("tablist", { name: "Area" })).toHaveCount(0);   // only one area to choose, so no switch
  await expect(page.getByText("Couldn't load the leaderboard")).toHaveCount(0);

  // Rising needs verified matches: the self-rated list is not shown there
  await page.getByRole("tab", { name: "Rising" }).click();
  await expect(section).toHaveCount(0);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
});
