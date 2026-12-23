/**
 * A player joins the captain's scheduled match: the captain gets a card at the bottom of the screen that opens the
 * match when tapped, or goes away (for good) when closed.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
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


async function matchWithJoiner(request: APIRequestContext, capName: string, joinerName: string) {
  const cap = await newUser(request, capName);
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Card XI ${Date.now() % 100000}`, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: cap.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const v = (await (await request.get(`${API}/venues`, { headers: cap.h, params: { q: "Sector" } })).json()).data[0];
  const start = new Date(Date.now() + 5 * 86_400_000);
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: {
    team_id: teamId, title: "Sunday Scheduled", description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;
  const code = (await (await request.post(`${API}/matches/${matchId}/invite-link`, { headers: cap.h })).json()).data.code as string;
  const pl = await newUser(request, joinerName);
  expect((await request.post(`${API}/join/${code}`, { headers: pl.h, data: {} })).ok()).toBe(true);
  return { cap, matchId };
}

test("tapping the joined card opens the match and the card is gone afterwards", async ({ page, request }) => {
  const { cap, matchId } = await matchWithJoiner(request, "Nisha Captain", "Omar Joiner");
  await logIn(page, cap.email);
  await page.goto("/");
  const card = page.getByRole("status", { name: "Player joined" });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText("Omar Joiner joined your squad");
  await expect(card).toContainText("Sunday Scheduled: 2/11 in");
  // it sits at the bottom of the screen, just above the tab bar
  const box = (await card.boundingBox())!;
  expect(box.y + box.height).toBeGreaterThan(720 - 160);
  await page.screenshot({ path: "e2e/out/joined-card.png" });
  await card.getByRole("button", { name: /Omar Joiner joined your squad/ }).click();
  await expect(page).toHaveURL(new RegExp(`/match/${matchId}$`));
  await page.goto("/");
  await expect(page.getByText(/^Captain hub$|^Good /).first()).toBeVisible();
  await expect(card).toHaveCount(0);
});

test("closing the joined card keeps it closed, and the bell still has the news", async ({ page, request }) => {
  const { cap } = await matchWithJoiner(request, "Pooja Captain", "Qasim Joiner");
  await logIn(page, cap.email);
  await page.goto("/");
  const card = page.getByRole("status", { name: "Player joined" });
  await expect(card).toBeVisible({ timeout: 15_000 });
  // forms and detail screens keep their bottom buttons clear: the card is only on the main tab screens
  await page.goto("/match/new");
  await expect(page.getByRole("heading").first()).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.goto("/");
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Notifications, \d+ unread$/ })).toBeVisible({ timeout: 15_000 });
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: /^Notifications, \d+ unread$/ }).click();
  await expect(page.getByText("Qasim Joiner joined your squad")).toBeVisible();
});
