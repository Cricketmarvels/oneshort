/**
 * Squad invite link, end to end on a phone: a signed-out player opens the captain's link, logs in, lands back on
 * the link, joins with one tap, and opening the link again says they've already joined. The captain opening
 * their own link is told it's their match. Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

async function token(request: APIRequestContext, email: string) {
  const r = await request.post(`${API}/auth/login`, { data: { email, password: PW } });
  return { Authorization: `Bearer ${(await r.json()).data.access_token}` };
}

async function freshLink(request: APIRequestContext) {
  const h = await token(request, "rahul.menon@example.in");
  const dash = (await (await request.get(`${API}/dashboard`, { headers: h })).json()).data;
  const teamId = dash.my_teams[0].id as string;
  const venues = (await (await request.get(`${API}/venues`, { headers: h, params: { q: "Sector" } })).json()).data;
  // a different day each run, so the player is never double-booked by an earlier run's match
  const start = new Date(Date.now() + (5 + Math.floor(Math.random() * 170)) * 86_400_000); start.setUTCHours(2, 0, 0, 0);
  const end = new Date(start.getTime() + 3.5 * 3_600_000);
  const v = venues[0];
  const m = await request.post(`${API}/matches`, { headers: h, data: {
    team_id: teamId, title: `Join test ${Date.now().toString(36)}`, description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: end.toISOString(), timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 11,
    required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 }, estimated_expenses_paise: 0, default_contribution_type: "payee",
    captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;
  const link = (await (await request.post(`${API}/matches/${matchId}/invite-link`, { headers: h })).json()).data;
  return { code: link.code as string, path: link.path as string };
}

async function login(page: Page, email: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
}

test("player joins from the link once, then sees 'already joined' and can go home", async ({ page, request }) => {
  const { path } = await freshLink(request);
  await page.goto(path);
  await expect(page.getByText("You're invited")).toBeVisible();
  await page.getByRole("button", { name: "I have an account" }).click();
  await login(page, "imran.khan@example.in");
  await expect(page).toHaveURL(new RegExp(`${path}$`), { timeout: 15_000 });   // back on the link, not Home

  const add = page.getByRole("button", { name: "Add me to the squad" });
  await expect(add).toBeEnabled();                                             // main role is preselected
  await add.click();
  await expect(page.getByText("You're in the squad!")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/validation failed/i)).toHaveCount(0);
  await page.screenshot({ path: "e2e/out/join-1-joined.png" });

  await page.goto(path);
  await expect(page.getByText("You've already joined")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Add me to the squad" })).toHaveCount(0);
  await page.screenshot({ path: "e2e/out/join-2-already.png" });
  await page.getByRole("button", { name: "Go to home" }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:4174\/$/);
});

test("captain opening their own link is told it's their match", async ({ page, request }) => {
  const { path } = await freshLink(request);
  await page.goto("/login");
  await login(page, "rahul.menon@example.in");
  await page.waitForURL(/\/$/);
  await page.goto(path);
  await expect(page.getByText("This is your match")).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: "e2e/out/join-3-captain.png" });
});
