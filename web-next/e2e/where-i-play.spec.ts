/**
 * Where you play: asked at sign-up (Ola place search, stubbed here), then used by the leaderboard Filters panel
 * (location + role). A player without a location sees a "Set where you play" card on home.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const PLACES = [
  { label: "Indirapuram", detail: "Indirapuram, Ghaziabad, Uttar Pradesh", city: "Ghaziabad", locality: "Indirapuram", lat: 28.646, lng: 77.37 },
  { label: "Noida", detail: "Noida, Uttar Pradesh, India", city: "Noida", locality: null, lat: 28.541, lng: 77.385 },
];
const stubPlaces = (page: Page) => page.route("**/api/v1/venues/places**", (r) => r.fulfill({ json: { data: PLACES } }));

test("sign-up asks where you play, and the leaderboard filters by city and role", async ({ page, request }) => {
  await stubPlaces(page);
  const stamp = Date.now().toString(36);
  const email = `where${stamp}@example.in`;
  await page.goto("/signup");
  await page.getByLabel("Player name").fill(`Where Tester ${stamp}`);
  await page.getByLabel("Date of birth").fill("1996-04-12");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Set password").fill(PW);
  await page.getByLabel("Confirm password").fill(PW);
  await page.getByRole("button", { name: "Batter" }).first().click();
  // not picked yet: the form asks for it
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Pick where you play, or skip for now")).toBeVisible();
  await page.getByRole("combobox", { name: "Where do you play?" }).fill("Indira");
  await page.getByRole("option", { name: /Indirapuram/ }).click();
  await expect(page.getByTestId("picked-place")).toHaveText("Indirapuram, Ghaziabad");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/signup"));

  const login = await request.post(`${API}/auth/login`, { data: { email, password: PW } });
  const h = { Authorization: `Bearer ${(await login.json()).data.access_token}` };
  expect((await (await request.get(`${API}/users/me`, { headers: h })).json()).data.city).toBe("Ghaziabad");
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  await request.put(`${API}/players/me/career`, { headers: h, data: { role: "batsman", matches: 30, years_playing: 3, batting: { best_runs: 61, best_balls: 40, strike_rate: 125, fours: 50, sixes: 12 } } });

  // leaderboard: default is my city; filters move it to a searched city and a role
  await page.goto("/players");
  await expect(page.getByText("Ghaziabad", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Not yet verified" }).getByText(`Where Tester ${stamp}`)).toBeVisible();
  await page.getByRole("button", { name: "Filters" }).click();
  const sheet = page.getByRole("dialog", { name: "Area and filters" });
  await sheet.getByRole("radio", { name: /A city or area/ }).click();
  await sheet.getByRole("combobox", { name: "City or area" }).fill("Noida");
  await sheet.getByRole("option", { name: /^Noida/ }).click();
  await sheet.getByRole("button", { name: "Bowlers" }).click();
  await sheet.getByRole("button", { name: "Apply filters" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText("Noida", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Bowlers", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(`Where Tester ${stamp}`)).toHaveCount(0);   // a batter in Ghaziabad is filtered out
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByRole("region", { name: "Not yet verified" }).getByText(`Where Tester ${stamp}`)).toBeVisible();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
});

test("player without a location gets the home prompt and can set it", async ({ page, request }) => {
  await stubPlaces(page);
  const stamp = Date.now().toString(36);
  const email = `nowhere${stamp}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: "No Where", date_of_birth: "1993-01-05", email, password: PW, confirm_password: PW, playing_roles: ["bowler"] } });
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/");
  await page.getByRole("button", { name: "Set where you play" }).click();
  await page.getByRole("combobox", { name: "Your area or city" }).fill("Noida");
  await page.getByRole("option", { name: /^Noida/ }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.city).toBe("Noida");
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Set where you play" })).toHaveCount(0);
});
