/**
 * Notifications people notice: the bell shows how many are unread; a player joining by squad link tells the captain
 * "X joined your squad"; a player tapping "Paid by UPI" tells the captain, who opens the fee page from the
 * notification and confirms it. Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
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

test("captain sees the count, 'joined your squad' and 'says they paid', and confirms the payment", async ({ browser, request }) => {
  const cap = await newUser(request, "Vikas Captain");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Bell XI ${Date.now() % 100000}`, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly", looking_for_opponents: true, preferred_formats: [], description: null, cricheroes_team_url: null } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: cap.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const v = (await (await request.get(`${API}/venues`, { headers: cap.h, params: { q: "Sector" } })).json()).data[0];
  const start = new Date(Date.now() + 4 * 86_400_000);
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: {
    team_id: teamId, title: "Saturday T20", description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;
  const code = (await (await request.post(`${API}/matches/${matchId}/invite-link`, { headers: cap.h })).json()).data.code as string;

  // a player joins with the squad link
  const pl = await newUser(request, "Rohan Joiner");
  await request.put(`${API}/players/me`, { headers: pl.h, data: { primary_role: "batsman" } });
  const j = await request.post(`${API}/join/${code}`, { headers: pl.h, data: {} });
  expect(j.ok(), await j.text()).toBe(true);

  // captain: the bell shows the number, and the message says who joined
  const capCtx = await browser.newContext({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const cp = await capCtx.newPage();
  await logIn(cp, cap.email);
  await cp.goto("/");
  const bell = cp.getByRole("button", { name: /^Notifications, \d+ unread$/ });
  await expect(bell).toBeVisible({ timeout: 15_000 });
  await expect(cp.getByTestId("bell-count")).toHaveText(/^\d+$/);
  await cp.screenshot({ path: "e2e/out/notif-1-bell.png" });
  await bell.click();
  const joined = cp.getByRole("button", { name: /Rohan Joiner joined your squad/ }).or(cp.getByText("Rohan Joiner joined your squad"));
  await expect(joined.first()).toBeVisible();
  await expect(cp.getByText(/Saturday T20: 2\/11 in · 9 spots left/)).toBeVisible();
  await expect(cp.getByText(/wants to join your squad/)).toHaveCount(0);   // no confusing "join request"
  await cp.screenshot({ path: "e2e/out/notif-2-list.png" });

  // captain splits ₹2,200 between the two of them
  await request.post(`${API}/matches/${matchId}/expenses`, { headers: cap.h, data: { label: "Ground", category: "ground", amount_paise: 220_000 } });
  const d = await request.post(`${API}/matches/${matchId}/settlements`, { headers: cap.h, data: {} });
  expect(d.ok(), await d.text()).toBe(true);
  expect((await request.post(`${API}/settlements/${(await d.json()).data.id}/publish`, { headers: cap.h })).ok()).toBe(true);

  // player: "Paid by UPI" on the fee page
  const plCtx = await browser.newContext({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const pp = await plCtx.newPage();
  await logIn(pp, pl.email);
  await pp.goto(`/fee?ledger=${matchId}`);
  await pp.getByRole("button", { name: "I've paid" }).click();
  await pp.getByRole("dialog").getByRole("radio", { name: "UPI" }).click();
  await pp.getByRole("dialog").getByRole("button", { name: "I've paid" }).click();
  await expect(pp.getByText("Waiting for your captain to confirm")).toBeVisible({ timeout: 10_000 });
  await pp.screenshot({ path: "e2e/out/notif-3-player-paid.png" });

  // captain: notification → fee page → "Says paid" → mark paid
  await cp.goto("/notifications");
  const paid = cp.getByText("Rohan Joiner says they paid ₹1,100");
  await expect(paid).toBeVisible({ timeout: 10_000 });
  await expect(cp.getByText(/Saturday T20 by UPI\. Tap to check and mark it paid\./)).toBeVisible();
  await paid.click();
  await expect(cp).toHaveURL(new RegExp(`/fee\\?ledger=${matchId}`));
  await expect(cp.getByText(/1 player says they've paid/)).toBeVisible({ timeout: 10_000 });
  await cp.getByRole("button", { name: "Check", exact: true }).click();
  const row = cp.getByRole("button", { name: /^Rohan Joiner/ });
  await expect(row).toContainText("Says they paid");
  await cp.screenshot({ path: "e2e/out/notif-4-captain-fee.png" });
  await row.click();
  await cp.getByRole("button", { name: "Mark as paid" }).click();
  await cp.getByRole("dialog", { name: "Confirm payment" }).getByRole("button", { name: /^Confirm/ }).click();
  await expect(cp.getByText(/Rohan Joiner/).first()).toBeVisible();
  await cp.getByRole("tab", { name: /^Paid \(/ }).click();
  await expect(cp.getByRole("button", { name: /^Rohan Joiner/ })).toBeVisible({ timeout: 10_000 });

  // player is told, and their bell counts it
  await pp.goto("/");
  await expect(pp.getByRole("button", { name: /^Notifications, \d+ unread$/ })).toBeVisible({ timeout: 15_000 });
  await pp.goto("/notifications");
  await expect(pp.getByText("Payment recorded")).toBeVisible();
  // reading everything clears the number
  await pp.getByRole("button", { name: "Mark all read" }).click();
  await pp.goto("/");
  await expect(pp.getByRole("button", { name: "Notifications", exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(pp.getByTestId("bell-count")).toHaveCount(0);
  await capCtx.close(); await plCtx.close();
});
