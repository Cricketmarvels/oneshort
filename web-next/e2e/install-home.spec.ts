/** Home: the "Get the app" card sits at the bottom, after the player's own cards. Isolated e2e stack only. */
import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

test("Get the app is the last card on home", async ({ page, request }) => {
  const email = `bottom${Date.now()}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: "Bottom Card", date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: "Later" }).click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));

  const card = page.getByLabel("Install OneShort");
  await expect(card).toBeVisible();
  await expect(page.getByRole("heading", { name: "Games for you" })).toBeVisible();
  // nothing on home comes after it, and it is below the Player/Captain switch and the home cards
  expect(await card.evaluate((el) => el.nextElementSibling === null)).toBe(true);
  const cardTop = (await card.boundingBox())!.y;
  expect((await page.getByRole("heading", { name: "Games for you" }).boundingBox())!.y).toBeLessThan(cardTop);
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "e2e/out/install-bottom.png" });
});
