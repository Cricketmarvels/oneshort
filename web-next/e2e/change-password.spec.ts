/**
 * Change password from Me: a wrong current password is refused (the player stays signed in), a weak or
 * mismatched new one is caught on the form, then the change works and only the new password logs in.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const NEW = "Fresher#Pass2027";
const API = "http://127.0.0.1:8002/api/v1";

test("player changes their password from Me", async ({ page, request }) => {
  const email = `pw${Date.now()}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: "Password Tester", date_of_birth: "1995-06-15", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: null, lat: 28.54, lng: 77.38 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/me");
  await page.getByRole("button", { name: /Change password/ }).click();
  await expect(page.getByRole("heading", { name: "Change password" })).toBeVisible();

  // form checks before anything is sent
  await page.getByLabel("Current password").fill(PW);
  await page.getByLabel(/^New password/).fill("weakpass");
  await page.getByLabel("Confirm new password").fill("weakpass");
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByText("Add an uppercase letter (A-Z)")).toBeVisible();
  await page.getByLabel(/^New password/).fill(NEW);
  await page.getByLabel("Confirm new password").fill(NEW + "x");
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByText("The two new passwords don't match")).toBeVisible();

  // wrong current password: told so, still signed in
  await page.getByLabel("Current password").fill("NotMine#2026");
  await page.getByLabel("Confirm new password").fill(NEW);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByText("Your current password is not right.")).toBeVisible({ timeout: 10_000 });
  await expect(page).toHaveURL(/\/change-password$/);

  await page.getByLabel("Current password").fill(PW);
  await page.screenshot({ path: "e2e/out/change-password.png" });
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible({ timeout: 10_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  expect((await request.post(`${API}/auth/login`, { data: { email, password: PW } })).status()).toBe(401);
  expect((await request.post(`${API}/auth/login`, { data: { email, password: NEW } })).ok()).toBe(true);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page).toHaveURL(/\/me$/);
});
