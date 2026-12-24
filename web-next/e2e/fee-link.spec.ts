/**
 * The fee link shared in the team WhatsApp group: opened while signed out, it goes through log-in and lands on
 * the fee page (not Home). The ready-to-paste group message there is a closed section that opens and closes.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

test("fee link survives log-in and the group message opens and closes", async ({ page, request }) => {
  const r = await request.post(`${API}/auth/login`, { data: { email: "rahul.menon@example.in", password: PW } });
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const teamId = (await (await request.get(`${API}/dashboard`, { headers: h })).json()).data.my_teams[0].id as string;
  const v = (await (await request.get(`${API}/venues`, { headers: h, params: { q: "Sector" } })).json()).data[0];
  const start = new Date(Date.now() + (5 + Math.floor(Math.random() * 100)) * 86_400_000); start.setUTCHours(11, 0, 0, 0);
  const title = `Fee link ${Date.now().toString(36)}`;
  const m = await request.post(`${API}/matches`, { headers: h, data: {
    team_id: teamId, title, description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const id = (await m.json()).data.id as string;
  expect((await request.post(`${API}/matches/${id}/expenses`, { headers: h, data: { label: "Ground", category: "ground", amount_paise: 120_000 } })).ok()).toBe(true);
  const d = await request.post(`${API}/matches/${id}/settlements`, { headers: h, data: { extra_players: [{ name: "Link Guest" }] } });
  expect(d.ok(), await d.text()).toBe(true);
  expect((await request.post(`${API}/settlements/${(await d.json()).data.id}/publish`, { headers: h })).ok()).toBe(true);

  // signed out: the link sends the visitor to sign in, and after log-in straight back to the fee page
  await page.goto(`/fee?ledger=${id}`);
  await page.waitForURL((u) => !u.pathname.startsWith("/fee"));
  if (!page.url().includes("/login")) await page.goto("/login");
  await page.getByLabel("Email").fill("rahul.menon@example.in");
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => u.pathname === "/fee" && u.search.includes(id), { timeout: 15_000 });

  // the group message is closed: the dashboard comes first
  const open = page.getByRole("button", { name: "Preview WhatsApp message" });
  await expect(open).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Track it on OneShort/)).toHaveCount(0);
  await expect(page.getByTestId("fee-summary")).toContainText("Still to collect");
  await open.click();
  const sheet = page.getByRole("dialog", { name: "Preview WhatsApp message" });
  await expect(sheet.getByText(/Track it on OneShort/)).toBeVisible({ timeout: 15_000 });
  await expect(sheet).toContainText("Link Guest");
  await page.waitForTimeout(400);
  await page.screenshot({ path: "e2e/out/fee-link-open.png" });
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText(/Track it on OneShort/)).toHaveCount(0);
  await page.getByRole("button", { name: /View payments/ }).click();
  await expect(page.getByRole("button", { name: /^Link Guest/ })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // the link is used up once the captain has arrived: logging in again later goes to Home as usual
  expect(await page.evaluate(() => sessionStorage.getItem("oneshort.returnTo"))).toBeNull();
  await request.post(`${API}/matches/${id}/cancel`, { headers: h, data: { reason: "e2e cleanup" } });
});
