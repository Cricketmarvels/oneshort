/**
 * Player home, under "Games near you": an "Add a profile photo" card (adds the photo right there, then goes away)
 * and a "Build your player card" card with a progress bar that opens the profile editor.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const PHOTO = new URL("../public/icons/icon-192.png", import.meta.url).pathname;

test("new player adds a photo and is pointed to the rest of the profile", async ({ page, request }) => {
  const email = `prompt${Date.now()}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: "Prompt Tester", date_of_birth: "1995-06-15", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: null, lat: 28.54, lng: 77.38 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/");
  // new players get the "play one over" pop-up once; put it off
  const later = page.getByRole("button", { name: "Later" });
  if (await later.waitFor({ state: "visible", timeout: 4_000 }).then(() => true, () => false)) await later.click();

  const games = page.getByRole("heading", { name: "Games near you" });
  const photo = page.getByLabel("Add a profile photo");
  const profile = page.getByRole("button", { name: "Build your player card" });
  await expect(games).toBeVisible({ timeout: 15_000 });
  await expect(photo).toBeVisible({ timeout: 15_000 });
  await expect(profile).toBeVisible();
  // order: games, then photo, then profile
  const y = async (l: typeof games) => (await l.boundingBox())!.y;
  expect(await y(photo)).toBeGreaterThan(await y(games));
  expect(await y(profile)).toBeGreaterThan(await y(photo));
  await expect(profile.getByRole("progressbar", { name: "Profile complete" })).toHaveAttribute("aria-valuenow", /^\d+$/);
  await expect(profile).toContainText("Still to add:");
  await photo.scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  await page.screenshot({ path: "e2e/out/profile-prompts.png" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // the photo goes up straight from the card, and the card goes away
  await page.getByLabel("Choose a profile photo").setInputFiles(PHOTO);
  await expect(photo).toHaveCount(0, { timeout: 15_000 });
  const me = (await (await request.get(`${API}/users/me`, { headers: h })).json()).data;
  expect(me.profile_image).toBeTruthy();

  await profile.click();
  await expect(page).toHaveURL(/\/profile$/);
});
