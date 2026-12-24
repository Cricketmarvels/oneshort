/**
 * Find a player, send a request and chat straight away; the player sees the request on the match page, reads the
 * message, replies and accepts. Also: the home "Next match" card opens the match, only "Find players" fills it.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

async function auth(request: APIRequestContext, email: string) {
  const r = await request.post(`${API}/auth/login`, { data: { email, password: PW } });
  return { Authorization: `Bearer ${(await r.json()).data.access_token}` };
}
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
}

test("captain finds a player, sends a request and chats; the player replies and accepts", async ({ page, request, browser }) => {
  test.setTimeout(90_000);
  const h = await auth(request, "rahul.menon@example.in");
  const hi = await auth(request, "imran.khan@example.in");
  const old = (await (await request.get(`${API}/matches`, { headers: h, params: { role: "captain", when: "upcoming", page_size: 50 } })).json()).data as Array<{ id: string; title: string }>;
  for (const o of old.filter((x) => /^(Captain plays|Join test|Peek test|Chat test|Share test) /.test(x.title))) await request.post(`${API}/matches/${o.id}/cancel`, { headers: h, data: { reason: "e2e cleanup" } });
  const teamId = (await (await request.get(`${API}/dashboard`, { headers: h })).json()).data.my_teams[0].id as string;
  const v = (await (await request.get(`${API}/venues`, { headers: h, params: { q: "Sector" } })).json()).data[0];
  const start = new Date(Date.now() + (5 + Math.floor(Math.random() * 105))   /* availability can be declared at most 120 days ahead */ * 86_400_000); start.setUTCHours(13, 0, 0, 0);
  const m = await request.post(`${API}/matches`, { headers: h, data: {
    team_id: teamId, title: `Chat test ${Date.now().toString(36)}`, description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;
  // Imran says he is free then, near the ground (clearing a slot an earlier run left on the same day)
  const winStart = start.getTime() - 3_600_000, winEnd = start.getTime() + 4 * 3_600_000;
  const mine = (await (await request.get(`${API}/availability/me`, { headers: hi })).json()).data as Array<{ id: string; start_at: string; end_at: string }>;
  for (const o of mine.filter((x) => Date.parse(x.start_at) < winEnd && Date.parse(x.end_at) > winStart)) await request.delete(`${API}/availability/${o.id}`, { headers: hi });
  const slot = await request.post(`${API}/availability`, { headers: hi, data: { start_at: new Date(start.getTime() - 3_600_000).toISOString(), end_at: new Date(start.getTime() + 4 * 3_600_000).toISOString(), status: "available", max_travel_km: 30, location: { lat: v.lat, lng: v.lng } } });
  expect(slot.ok(), await slot.text()).toBe(true);

  await login(page, "rahul.menon@example.in");
  await expect(page.getByRole("tab", { name: "Captain hub", exact: true })).toBeVisible({ timeout: 15_000 });
  // the two cards no longer do the same thing
  const nextCard = page.getByRole("region", { name: "Next match" });
  await expect(nextCard.getByRole("link", { name: /^Open match:/ })).toBeVisible();
  await expect(nextCard.getByRole("link", { name: /^(Find players|Find the last player|View search progress|Manage squad|View match)$/ })).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "e2e/out/find-1-home.png" });

  await page.goto(`/match/${matchId}/players?way=browse`);
  const row = page.getByRole("list", { name: "Available players" }).getByRole("listitem").filter({ hasText: "Imran Khan" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.getByRole("button", { name: "Invite Imran Khan" }).click();
  const ask = page.getByRole("dialog", { name: "Invite Imran to play?" });
  await expect(ask).toContainText(/Chat test/);
  await page.waitForTimeout(400);
  await page.screenshot({ path: "e2e/out/find-2-picked.png" });
  await ask.getByRole("button", { name: "Send invite" }).click();
  await page.getByRole("dialog", { name: "Invite sent" }).getByRole("link", { name: "Message Imran" }).click();
  await expect(page).toHaveURL(/\/chat\/[a-f0-9]{24}$/, { timeout: 10_000 });
  await expect(page.getByText("hasn't been answered yet")).toBeVisible();
  await page.getByLabel("Message").fill("Hi Imran, can you bowl for us?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Hi Imran, can you bowl for us?")).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "e2e/out/find-3-chat.png" });

  // the player's side
  const ctx = await browser.newContext({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, baseURL: process.env.BASE_URL, serviceWorkers: "block" });
  const p2 = await ctx.newPage();
  await login(p2, "imran.khan@example.in");
  await p2.goto(`/match/${matchId}`);
  await expect(p2.getByText("Rahul Menon asked you to play")).toBeVisible({ timeout: 15_000 });
  await p2.waitForTimeout(600);
  await p2.screenshot({ path: "e2e/out/find-4-asked.png" });
  await p2.getByRole("button", { name: "Message Rahul" }).click();
  await expect(p2.getByText("Hi Imran, can you bowl for us?")).toBeVisible();
  await p2.getByLabel("Message").fill("Yes, I'm in.");
  await p2.getByRole("button", { name: "Send" }).click();
  await expect(p2.getByText("Yes, I'm in.")).toBeVisible();
  await p2.goto(`/match/${matchId}`);
  await p2.getByRole("button", { name: /^(Accept|I'm in|Confirm)/ }).first().click();
  await expect(p2.getByText(/You're in\. The captain confirms your spot/)).toBeVisible({ timeout: 10_000 });
  await expect(p2.getByText("asked you to play")).toHaveCount(0);
  await ctx.close();

  // the captain sees the reply and the accepted request with a chat button
  await expect(page.getByText("Yes, I'm in.")).toBeVisible({ timeout: 10_000 });
  await page.goto(`/match/${matchId}/players?way=browse`);
  await expect(page.getByRole("list", { name: "Available players" }).getByRole("listitem").filter({ hasText: "Imran Khan" })).toContainText("Accepted");   // not offered a second invite
  await page.getByRole("link", { name: /^Squad and requests/ }).click();
  await expect(page).toHaveURL(new RegExp(`/match/${matchId}/requests$`));
  await expect(page.getByText("Accepted 1")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Chat", exact: true })).toBeVisible();
  await page.getByText("Your request board").scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "e2e/out/find-5-board.png" });
});
