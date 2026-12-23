/**
 * Under the OneShort logo on home: where searches run from. Defaults to the player's own area; pick a city (Noida,
 * Delhi, Gurugram…), search any other place, or go back to "Where I play". Find a game and Find a player follow it.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

test("player picks Delhi under the logo, Find a game follows it, and Where I play goes back", async ({ page, request }) => {
  await page.route("**/api/v1/venues/places**", (r) => r.fulfill({ json: { data: [{ label: "Sector 29, Gurugram", detail: "Gurugram, Haryana", city: "Gurugram", locality: "Sector 29", lat: 28.468, lng: 77.064 }] } }));
  const email = `place${Date.now()}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: "Place Picker", date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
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

  // under the logo: the player's own area, and it sits below the logo row
  const place = page.getByRole("button", { name: "Noida", exact: true });
  await expect(place).toBeVisible();
  expect((await place.boundingBox())!.y).toBeGreaterThan((await page.getByRole("button", { name: "Your profile" }).boundingBox())!.y);

  const homeGames = page.waitForRequest((q) => q.url().endsWith("/discovery/teams") && q.postDataJSON()?.location?.lat === 28.6315);
  await place.click();
  const sheet = page.getByRole("dialog", { name: "Where are you playing?" });
  for (const c of ["Noida", "Delhi", "Gurugram", "Ghaziabad", "Greater Noida", "Faridabad"]) await expect(sheet.getByRole("group", { name: "City" }).getByRole("button", { name: c, exact: true })).toBeVisible();
  await page.screenshot({ path: "e2e/out/home-place-sheet.png" });
  await sheet.getByRole("group", { name: "City" }).getByRole("button", { name: "Delhi", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("button", { name: "Delhi", exact: true })).toBeVisible();
  await homeGames; // home's open games now search around Delhi
  await page.screenshot({ path: "e2e/out/home-place-delhi.png" });

  await page.goto("/quick-match?day=any");
  await expect(page.getByRole("button", { name: "Delhi · 10 km" })).toBeVisible();

  // any other place by search
  await page.getByRole("button", { name: "Delhi · 10 km" }).click();
  await sheet.getByPlaceholder("Search a city or area").fill("Sector 29");
  await sheet.getByText("Sector 29, Gurugram").first().click();
  await expect(page.getByRole("button", { name: "Sector 29, Gurugram · 10 km" })).toBeVisible();

  // back to where I play
  await page.getByRole("button", { name: "Sector 29, Gurugram · 10 km" }).click();
  await sheet.getByRole("button", { name: /Where I play/ }).click();
  await expect(page.getByRole("button", { name: "Noida · 10 km" })).toBeVisible();
});
