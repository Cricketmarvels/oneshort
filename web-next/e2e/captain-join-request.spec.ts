/**
 * A co-captain sets up a match. The team captain runs that match too, but is not in its squad: from the Player
 * home "Games for you" card they ask for a place, the co-captain approves it from their home, and the team
 * captain is then in the squad. Nobody approves their own request.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const CTX = { baseURL: process.env.BASE_URL, viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true };

async function newUser(request: APIRequestContext, name: string) {
  const email = `${name.split(" ")[0].toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, h, id: (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id as string };
}

async function logIn(page: Page, email: string) {
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/, "New rating questions"]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: "Later" }).click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

test("team captain asks to join a co-captain's match from home; the co-captain approves", async ({ browser, request }) => {
  const cap = await newUser(request, "Meera Mainlead");
  const vc = await newUser(request, "Dev Deputy");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const teamName = `Two Caps XI ${Date.now() % 100000}`;
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: teamName, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  expect((await request.post(`${API}/teams/${teamId}/members`, { headers: cap.h, data: { user_id: vc.id } })).ok()).toBe(true);
  expect((await request.post(`${API}/teams/${teamId}/membership/accept`, { headers: vc.h })).ok()).toBe(true);
  expect((await request.put(`${API}/teams/${teamId}/members/${vc.id}`, { headers: cap.h, data: { member_role: "admin" } })).ok()).toBe(true);

  // the co-captain sets the match up, so only the co-captain is in its squad
  const title = `Deputy's Game ${Date.now() % 100000}`;
  // soon, so it leads the home rail (nearest first, then soonest) whatever other open games the database holds
  const start = new Date(Date.now() + 20 * 3_600_000);
  const m = await request.post(`${API}/matches`, { headers: vc.h, data: { team_id: teamId, title, venue: { name: "Sector 50 Ground", address: "Sector 50", area: "Sector 50", city: "Noida" }, location: { lat: 28.57, lng: 77.36 }, start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), format: "T20", category: "friendly", squad_capacity: 11, required_roles: {}, estimated_expenses_paise: 0, captain_plays: true, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;

  // Team captain, Player side: the game is offered, and asking now works
  const capCtx = await browser.newContext(CTX);
  const page = await capCtx.newPage();
  await logIn(page, cap.email);
  await page.goto("/");
  await page.getByRole("tab", { name: "Player", exact: true }).click();
  const games = page.getByRole("region", { name: "Games for you" });
  const card = games.getByRole("article", { name: new RegExp(title) });
  await expect(card).toBeVisible({ timeout: 30_000 });
  const asked = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/matches/${matchId}/join-requests`));
  await card.getByRole("button", { name: `Request to join ${title}` }).click();
  expect((await asked).status()).toBe(201);
  await expect(card.getByRole("status")).toHaveText("Requested");
  await expect(page.getByText("You manage this match")).toHaveCount(0);
  await page.screenshot({ path: "e2e/out/captain-join-1-home-requested.png" });

  // their own request is not something they approve: no card on their home, and the match page says who does
  await expect(page.getByRole("group", { name: "Request from Meera Mainlead" })).toHaveCount(0);
  await card.getByRole("link", { name: new RegExp(`^Details: ${title}`) }).click();
  await page.waitForURL(`**/match/${matchId}`);
  await expect(page.getByText("Waiting for Dev to approve your place. You'll be notified.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Manage match" })).toBeVisible();   // still runs the rest of the match
  await page.screenshot({ path: "e2e/out/captain-join-2-match-waiting.png", fullPage: true });

  // withdraw and ask again from the match page
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.getByText("Request withdrawn.")).toBeVisible();
  await expect(page.getByText("You're not in the squad yet. Dev set this match up and approves your place.")).toBeVisible();
  await page.screenshot({ path: "e2e/out/captain-join-3-match-ask.png", fullPage: true });
  await page.getByRole("button", { name: "Request to join", exact: true }).click();
  await expect(page.getByText("Waiting for Dev to approve your place. You'll be notified.")).toBeVisible();

  // Co-captain: the card is on their home; approving puts the team captain in the squad
  const vcCtx = await browser.newContext(CTX);
  const p2 = await vcCtx.newPage();
  await logIn(p2, vc.email);
  await p2.goto("/");
  const req = p2.getByRole("region", { name: "Join requests" }).getByRole("group", { name: "Request from Meera Mainlead" });
  await expect(req).toBeVisible({ timeout: 30_000 });
  await req.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await p2.screenshot({ path: "e2e/out/captain-join-4-cocaptain-card.png" });
  await req.getByRole("button", { name: "Approve" }).click();
  await expect(req.getByRole("status")).toContainText("Meera is in the squad");
  await vcCtx.close();

  await page.reload();
  await expect(page.getByText("Waiting for Dev to approve your place. You'll be notified.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Request to join", exact: true })).toHaveCount(0);
  const roster = (await (await request.get(`${API}/matches/${matchId}/roster`, { headers: cap.h })).json()).data;
  expect((roster.active as any[]).map((e) => e.player.id)).toEqual(expect.arrayContaining([cap.id, vc.id]));
  await page.screenshot({ path: "e2e/out/captain-join-5-in-squad.png", fullPage: true });
  await capCtx.close();
});
