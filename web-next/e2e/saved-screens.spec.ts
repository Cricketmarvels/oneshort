/**
 * Faster opens: screens are kept on the device so a reopen shows them at once, but only for the account that saw
 * them. Logging out wipes them, and reopening still asks the server (no stale screens).
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const KEY = "oneshort.cache.v1";

async function newUser(request: APIRequestContext, name: string) {
  const email = `${name.split(" ")[0].toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, id: (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id as string };
}

async function logIn(page: Page, email: string) {
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: "Later" }).click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

const saved = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null") as { uid: string; state: { queries: { queryKey: unknown[] }[] } } | null, KEY);

test("home is kept for a quick reopen, refreshed on open, and wiped on log out", async ({ page, request }) => {
  const u = await newUser(request, "Cache Keeper");
  await logIn(page, u.email);
  await expect(page.getByRole("heading", { name: "Games for you" })).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => (await saved(page))?.uid, { timeout: 5_000 }).toBe(u.id);
  expect((await saved(page))!.state.queries.some((q) => q.queryKey[0] === "home")).toBe(true);

  // reopening asks the server for home again even though a saved copy exists
  const asked = page.waitForRequest((r) => r.url().endsWith("/api/v1/home"));
  await page.reload();
  await asked;
  await expect(page.getByRole("heading", { name: "Games for you" })).toBeVisible();

  await page.goto("/me");
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL(/\/welcome/);
  expect(await saved(page)).toBeNull();
});
