/**
 * Find a game: the player is asked which day they want to play, then sees games starting that day whose captain
 * still needs players, within 5/10/15/20 km of where they play. Isolated e2e stack: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

async function newUser(request: APIRequestContext, name: string) {
  const email = `${name.split(" ")[0].toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, h };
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


const istDay = (offset: number) => { const d = new Date(Date.now() + 5.5 * 3600_000); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };

test("player picks a day and a distance and finds a game that needs players", async ({ page, request }) => {
  const cap = await newUser(request, "Gita Host");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Game Day XI ${Date.now() % 100000}`, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: cap.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const v = (await (await request.get(`${API}/venues`, { headers: cap.h, params: { q: "Sector" } })).json()).data[0];
  const title = `Open Game ${Date.now().toString(36)}`;
  const start = new Date(`${istDay(11)}T21:00:00+05:30`); // night game: runs past midnight, still that day's game
  const end = new Date(start.getTime() + 4 * 3_600_000);
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: {
    team_id: teamId, title, description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: end.toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 6, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);

  const player = await newUser(request, "Kabir Seeker");
  await logIn(page, player.email);
  await page.goto("/quick-match");

  const sheet = page.getByRole("dialog", { name: "Which day do you want to play?" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("radio").nth(11).click();
  await expect(sheet).toBeHidden();
  for (const km of ["5 km", "10 km", "15 km", "20 km"]) await expect(page.getByRole("button", { name: km, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "20 km", exact: true }).click();
  await expect(page.getByRole("button", { name: "20 km", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(title)).toBeVisible();
  await expect(page.getByText(/Needs 0/)).toHaveCount(0);
  await expect(page.getByText(/5 spots open/).first()).toBeVisible();
  await page.screenshot({ path: "e2e/out/find-game-1-results.png" });

  // the next day has no game: a clear "nothing that day" with a way forward
  await page.getByRole("button", { name: /Day you want to play/ }).click();
  await sheet.getByRole("radio").nth(12).click();
  await expect(page.getByText(title)).toHaveCount(0);
  await expect(page.getByText(/No games on .* within 20 km/)).toBeVisible();

  await page.getByRole("button", { name: /Day you want to play/ }).click();
  await sheet.getByRole("button", { name: "Any day" }).click();
  await expect(page.getByText(/\d+ games? coming up/)).toBeVisible();   // every day's games (the list is long on a used test database)
  await page.getByRole("button", { name: /Day you want to play/ }).click();
  await sheet.getByRole("radio").nth(11).click();
  await page.getByText(title).click();
  await expect(page).toHaveURL(/\/match\//);
});
