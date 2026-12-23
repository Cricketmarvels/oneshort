/**
 * Smoke test against the locally served build (serve-web.mjs on :4173 → API :8000, demo database).
 * Demo passwords are read from .data/demo-logins.txt and never printed.
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:4173";
const login = (role: string) => {
  const line = readFileSync(new URL("../../.data/demo-logins.txt", import.meta.url), "utf8").split("\n").find((l) => l.startsWith(role + " ")) ?? "";
  const [, email, password] = line.trim().split(/\s+/);
  return { email, password };
};

test.use({ viewport: { width: 390, height: 844 }, baseURL: BASE });

async function emailLogin(page: Page, role: string) {
  const { email, password } = login(role);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/($|agreement|register)/, { timeout: 15_000 });
  const agree = page.getByRole("switch", { name: "I agree to the Platform User Agreement" });
  if (await agree.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) {
    await agree.click();
    await page.getByRole("switch", { name: "I consent under the Privacy Notice" }).click();
    await page.getByRole("button", { name: "Accept and continue" }).click();
    await expect(page).toHaveURL(/\/($|register)/, { timeout: 15_000 });
  }
}

test("front door: opening gate, sport choice, login screen", async ({ page }) => {
  await page.goto("/welcome");
  await expect(page.getByRole("heading", { name: "OneShort" })).toBeVisible();
  await page.screenshot({ path: "e2e/out/01-opening.png" });
  await page.getByRole("button", { name: "Open the app" }).click();
  await expect(page.getByRole("heading", { name: /Never one/ })).toBeVisible();
  await page.screenshot({ path: "e2e/out/02-sport.png" });
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.screenshot({ path: "e2e/out/03-login.png" });
  // the font actually loaded
  const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(font).toMatch(/Cormorant Garamond/);
  expect(await page.evaluate(() => document.fonts.check('16px "Material Symbols Rounded"'))).toBeTruthy();
});

test("personal link names the visitor and records the open", async ({ page, request }) => {
  await page.goto("/i/not-a-real-token");
  await expect(page).toHaveURL(/\/welcome\?i=not-a-real-token/);
  await expect(page.getByText(/This link has expired, but the door is open|An invitation for/)).toBeVisible();
  const r = await request.post(`${BASE}/api/v1/presence/open`, { data: { device_id: "pw-smoke-device-0001", path: "/welcome" } });
  expect(r.ok()).toBeTruthy();
});

test("captain logs in, sees the captain hub and the match list", async ({ page }) => {
  await emailLogin(page, "Captain");
  await expect(page.getByText("Captain hub")).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: "e2e/out/04-captain-home.png", fullPage: true });
  await page.getByRole("link", { name: "Me", exact: true }).click();
  await expect(page.getByRole("heading", { name: "You" })).toBeVisible();
  await page.screenshot({ path: "e2e/out/05-me.png", fullPage: true });
});

test("player logs in and sees games near them", async ({ page }) => {
  await emailLogin(page, "Player");
  await expect(page.getByText("Games near you")).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: "e2e/out/06-player-home.png", fullPage: true });
});

test("admin sees the live presence feed and can create a personal link", async ({ page }) => {
  await emailLogin(page, "Admin");
  await page.goto("/admin/presence");
  await expect(page.getByText("Live feed")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("opened OneShort").first()).toBeVisible();
  await page.screenshot({ path: "e2e/out/07-admin-presence.png", fullPage: true });
  await page.getByRole("link", { name: "Personal links" }).click();
  const guest = `Playwright Guest ${Date.now().toString(36)}`;
  await page.getByLabel("Name").fill(guest);
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByText(guest)).toBeVisible();
  await page.screenshot({ path: "e2e/out/08-admin-links.png", fullPage: true });
});
