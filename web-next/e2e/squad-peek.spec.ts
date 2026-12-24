/**
 * Tapping a player in the match squad opens a pop-up with their profile and ratings, with a way through to the
 * full profile. Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

async function auth(request: APIRequestContext, email: string) {
  const r = await request.post(`${API}/auth/login`, { data: { email, password: PW } });
  return { Authorization: `Bearer ${(await r.json()).data.access_token}` };
}

test("captain taps a squad player and sees their profile and ratings", async ({ page, request }) => {
  const h = await auth(request, "rahul.menon@example.in");
  const teamId = (await (await request.get(`${API}/dashboard`, { headers: h })).json()).data.my_teams[0].id as string;
  const v = (await (await request.get(`${API}/venues`, { headers: h, params: { q: "Sector" } })).json()).data[0];
  const start = new Date(Date.now() + (5 + Math.floor(Math.random() * 170)) * 86_400_000); start.setUTCHours(13, 0, 0, 0);
  const m = await request.post(`${API}/matches`, { headers: h, data: {
    team_id: teamId, title: `Peek test ${Date.now().toString(36)}`, description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;
  const link = (await (await request.post(`${API}/matches/${matchId}/invite-link`, { headers: h })).json()).data;
  const j = await request.post(`${API}/join/${link.code}`, { headers: await auth(request, "imran.khan@example.in"), data: { proposed_role: "bowler" } });
  expect(j.ok(), await j.text()).toBe(true);

  await request.delete(`${API}/ratings/players/${(await (await request.get(`${API}/users/me`, { headers: await auth(request, "imran.khan@example.in") })).json()).data.id}/vote`, { headers: h });
  await page.goto("/login");
  await page.getByLabel("Email").fill("rahul.menon@example.in");
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("tab", { name: "Captain hub", exact: true })).toBeVisible({ timeout: 15_000 });
  await page.goto(`/match/${matchId}`);
  await page.getByRole("tab", { name: /^Squad \(\d+\)$/ }).click();

  await page.getByRole("button", { name: /^Imran Khan.*View profile$/ }).click();
  const sheet = page.getByRole("dialog", { name: "Player" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Imran Khan")).toBeVisible();
  await expect(sheet.getByText("Rating", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(sheet.getByText("/ 10")).toBeVisible();
  await expect(sheet.getByText("Batting")).toBeVisible();
  await expect(sheet.getByText("Reliability")).toBeVisible();
  await page.waitForTimeout(700);
  await page.screenshot({ path: "e2e/out/squad-peek.png" });

  // the captain rates the player out of 10 and the rating answers
  const before = await sheet.getByText(/^\d\.\d$/).first().textContent();
  await sheet.getByRole("button", { name: "Rate Imran's game" }).click();
  const rate = page.getByRole("dialog", { name: "Rate Imran" });
  await expect(rate.getByRole("button", { name: "Save rating" })).toBeDisabled();   // nothing assumed
  await rate.getByRole("slider", { name: "Batting" }).fill("10");
  await rate.getByRole("slider", { name: "Fielding" }).fill("9");
  await page.waitForTimeout(500);
  await page.screenshot({ path: "e2e/out/rate-1-form.png" });
  await rate.getByRole("button", { name: "Save rating" }).click();
  await expect(rate.getByText("Their rating out of 10 now")).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "e2e/out/rate-2-done.png" });
  await rate.getByRole("button", { name: "Done" }).click();
  await expect(sheet.getByRole("button", { name: "Change my rating" })).toBeVisible();
  await expect(sheet.getByText("1 captain")).toBeVisible();
  expect(await sheet.getByText(/^\d\.\d$/).first().textContent()).not.toBe(before);
  await page.waitForTimeout(700);
  await page.screenshot({ path: "e2e/out/rate-3-after.png" });

  await sheet.getByRole("button", { name: "Full profile" }).click();
  await expect(page).toHaveURL(/\/player\/[a-f0-9]{24}$/);
});
