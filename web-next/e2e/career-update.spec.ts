/**
 * A player who got their rating before average, fifties, hundreds and catches were asked: home tells them there are
 * new questions, they answer only those, and the rating updates. Their earlier answers are kept.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const BACKEND = new URL("../../backend", import.meta.url).pathname;
const type = async (page: Page, what: string, v: number) => { const f = page.getByRole("textbox", { name: `Type ${what}` }); await f.fill(String(v)); await f.press("Enter"); };

/** Makes the saved career look like one from before the new questions (the API always stamps the current set). */
function rateAsBefore(email: string) {
  const py = `from pymongo import MongoClient
from app.core.config import get_settings
db = MongoClient(get_settings().mongodb_uri)["cricket_e2e"]
u = db.users.find_one({"email": "${email}"})
assert db.player_profiles.update_one({"user_id": u["_id"]}, {"$unset": {"career.questions": ""}}).modified_count == 1`;
  execFileSync("uv", ["run", "-q", "python", "-c", py], { cwd: BACKEND });
}

test("an already-rated player is asked only the new questions and the rating updates", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const email = `early${Date.now()}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: "Early Rater", date_of_birth: "1993-04-04", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  const c = await request.put(`${API}/players/me/career`, { headers: h, data: { role: "batsman", matches: 60, years_playing: 6, batting: { best_runs: 87, best_balls: 42, strike_rate: 138, fours: 140, sixes: 45 } } });
  expect(c.ok(), await c.text()).toBe(true);
  const before = (await c.json()).data.overall.rating as number;
  rateAsBefore(email);

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();

  // home: a pop-up says what is new; "Later" leaves a card behind
  const popup = page.getByRole("dialog", { name: "New rating questions" });
  await expect(popup).toBeVisible({ timeout: 15_000 });
  for (const q of ["Batting average", "50s and 100s", "Catches taken"]) await expect(popup.getByText(q)).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "e2e/out/career-new-1-popup.png" });
  await popup.getByRole("button", { name: "Later" }).click();
  await expect(popup).toHaveCount(0);
  const card = page.getByRole("button", { name: "Update your rating" });
  await expect(card).toContainText("3 new questions");
  await page.screenshot({ path: "e2e/out/career-new-2-card.png" });
  await card.click();

  // only the three new balls; nothing already answered is asked again
  await expect(page).toHaveURL(/\/career\?new=1$/);
  await expect(page.getByText("New ball 1 of 3")).toBeVisible();
  await expect(page.getByRole("heading", { name: "What's your batting average?" })).toBeVisible();
  await type(page, "average", 36);
  await page.getByRole("button", { name: "Next ball" }).click();
  await expect(page.getByRole("heading", { name: "How many fifties and hundreds?" })).toBeVisible();
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Add a fifty" }).click();
  await type(page, "fifties", 11);
  await page.waitForTimeout(400);
  await page.screenshot({ path: "e2e/out/career-new-3-milestones.png" });
  await page.getByRole("button", { name: "Next ball" }).click();
  await expect(page.getByRole("heading", { name: "How many catches have you taken?" })).toBeVisible();
  await page.getByRole("button", { name: "Add a catch" }).click();
  await type(page, "catches", 34);
  await page.getByRole("button", { name: "Update my rating", exact: true }).click();
  await expect(page.getByText("Your starting rating")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Fielding", { exact: true }).first()).toBeVisible();

  // saved: the rating went up, the old answers are still there, and there is nothing more to ask
  const after = (await (await request.get(`${API}/home`, { headers: h })).json()).data.starting_rating;
  expect(after.overall.rating).toBeGreaterThan(before);
  expect(after.new_questions).toBe(false);
  expect(after.career.batting).toMatchObject({ best_runs: 87, best_balls: 42, strike_rate: 138, fours: 140, sixes: 45, average: 36, fifties: 11 });
  expect(after.career.catches).toBe(34);
  expect(after.career.matches).toBe(60);
  await page.getByRole("button", { name: "Back to home" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Hi, / })).toBeVisible();   // the rating now lives on the profile, not beside the name
  await expect(page.getByRole("button", { name: "Find your rating out of 10" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Update your rating" })).toHaveCount(0);
  await expect(popup).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("leaderboard: a city with only a few rated players shows all of India, so other players appear", async ({ page, request }) => {
  const stamp = Date.now().toString(36);
  const email = `lone${stamp}@example.in`;
  // a made-up city nobody else is in: its own board would list this player alone
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: `Lone Ranger ${stamp}`, date_of_birth: "1993-04-04", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: `Solo Town ${stamp}`, locality: null, lat: 23.5, lng: 80.2 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  expect((await request.put(`${API}/players/me/career`, { headers: h, data: { role: "batsman", matches: 40, years_playing: 4, batting: { best_runs: 70, strike_rate: 130 } } })).ok()).toBe(true);

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/players");
  await expect(page.getByRole("button", { name: /^Your rating: / })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("All of India", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Only a few rated players in Solo Town/)).toBeVisible();
  // other players are ranked alongside: more than one row, and a "#n of N" with N above 1
  await expect(page.getByRole("button", { name: /^Your rating: .* of ([2-9]|\d{2,})\. / })).toBeVisible();
  await page.screenshot({ path: "e2e/out/leaderboard-widened.png", fullPage: true });

  // choosing the city in Filters is respected: no widening behind the player's back
  await page.getByRole("button", { name: "Filters" }).click();
  const sheet = page.getByRole("dialog", { name: "Area and filters" });
  await sheet.getByRole("radio", { name: /My city|Solo Town/ }).first().click();
  await sheet.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText(/Only a few rated players/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Your rating: .* of 1\. / })).toBeVisible();
});
