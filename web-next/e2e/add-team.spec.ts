/**
 * Add from your team: the captain opens a match, ticks team players who are not in the squad yet and adds them;
 * each one gets a place at once and is told. A player who marked "not available" cannot be ticked, and the
 * captain cannot tick more players than there are places.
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

test("captain adds team players to the squad from the match; they are told; unavailable and extra players are held back", async ({ browser, request }) => {
  const cap = await newUser(request, "Kiran Skipper");
  const asha = await newUser(request, "Asha Ready");
  const bala = await newUser(request, "Bala Regular");
  const chetan = await newUser(request, "Chetan Away");
  const dipa = await newUser(request, "Dipa Spare");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const teamName = `Regulars XI ${Date.now() % 100000}`;
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: teamName, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  for (const p of [asha, bala, chetan, dipa]) {
    expect((await request.post(`${API}/teams/${teamId}/members`, { headers: cap.h, data: { user_id: p.id } })).ok()).toBe(true);
    expect((await request.post(`${API}/teams/${teamId}/membership/accept`, { headers: p.h })).ok()).toBe(true);
  }
  const start = new Date(Date.now() + 4 * 86_400_000);
  const end = new Date(start.getTime() + 3 * 3_600_000);
  const slot = (status: string) => ({ start_at: start.toISOString(), end_at: end.toISOString(), status, max_travel_km: 20 });
  expect((await request.post(`${API}/availability`, { headers: asha.h, data: slot("available") })).ok()).toBe(true);
  expect((await request.post(`${API}/availability`, { headers: chetan.h, data: slot("unavailable") })).ok()).toBe(true);
  // three places, one of them the captain's: two left for four team players
  const title = `Regulars Game ${Date.now() % 100000}`;
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: { team_id: teamId, title, venue: { name: "Sector 50 Ground", address: "Sector 50", area: "Sector 50", city: "Noida" }, location: { lat: 28.57, lng: 77.36 }, start_at: start.toISOString(), end_at: end.toISOString(), format: "T20", category: "friendly", squad_capacity: 3, required_roles: {}, estimated_expenses_paise: 0, captain_plays: true, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;

  const capCtx = await browser.newContext(CTX);
  const page = await capCtx.newPage();
  await logIn(page, cap.email);
  await page.goto(`/match/${matchId}`);
  await page.getByRole("region", { name: "Manage match" }).getByRole("link", { name: "Add from your team" }).click();
  await page.waitForURL(`**/match/${matchId}/team`);
  await expect(page.getByRole("heading", { name: "Add from your team" })).toBeVisible();
  await expect(page.getByText("2 places left in the squad.")).toBeVisible();
  const list = page.getByRole("region", { name: "Team players" });
  await expect(list.getByRole("listitem")).toHaveCount(4);   // the captain is already in and is not listed
  // the player who marked free comes first; the one who marked "not available" is last and cannot be ticked
  await expect(list.getByRole("listitem").first()).toContainText("Asha Ready");
  await expect(list.getByRole("listitem").first()).toContainText("Free");
  await expect(list.getByRole("listitem").last()).toContainText("Chetan Away");
  await expect(list.getByRole("listitem").last()).toContainText("Marked not available at this time");
  await expect(list.getByRole("checkbox", { name: /^Chetan Away/ })).toBeDisabled();
  const addBtn = page.getByRole("button", { name: /to the squad$|Tick players to add/ });
  await expect(addBtn).toBeDisabled();
  await expect(addBtn).toHaveText("Tick players to add");
  await page.screenshot({ path: "e2e/out/add-team-1-list.png", fullPage: true });

  await list.getByText("Asha Ready").click();
  await expect(addBtn).toHaveText("Add 1 player to the squad");
  await list.getByText("Bala Regular").click();
  await expect(addBtn).toHaveText("Add 2 players to the squad");
  await expect(page.getByText("That fills the squad.")).toBeVisible();
  await expect(list.getByRole("checkbox", { name: /^Dipa Spare/ })).toBeDisabled();   // no third place to give
  await page.screenshot({ path: "e2e/out/add-team-2-ticked.png" });
  const sent = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/matches/${matchId}/team-players`));
  await addBtn.click();
  expect((await sent).status()).toBe(200);
  await expect(page.getByRole("status")).toContainText("Asha and Bala are in the squad and have been told.");
  await expect(page.getByText("The squad is full.")).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(addBtn).toHaveCount(0);
  await page.screenshot({ path: "e2e/out/add-team-3-added.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // the squad shows them, and a full squad no longer offers the action
  await page.goto(`/match/${matchId}?tab=squad`);
  await expect(page.getByRole("button", { name: /^Asha Ready/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Bala Regular/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add from your team" })).toHaveCount(0);
  const roster = (await (await request.get(`${API}/matches/${matchId}/roster`, { headers: cap.h })).json()).data;
  expect((roster.active as any[]).map((e) => e.player.id).sort()).toEqual([cap.id, asha.id, bala.id].sort());
  await capCtx.close();

  // an added player is told and is in the squad; a player who was not added hears nothing
  const pCtx = await browser.newContext(CTX);
  const p2 = await pCtx.newPage();
  await logIn(p2, asha.email);
  await p2.goto("/notifications");
  await expect(p2.getByText(`You're in: ${title}`)).toBeVisible();
  await expect(p2.getByText(/Kiran Skipper added you to the squad\. .* at Sector 50 Ground\./)).toBeVisible();
  await p2.screenshot({ path: "e2e/out/add-team-4-player-told.png" });
  await p2.getByText(`You're in: ${title}`).click();
  await p2.waitForURL(`**/match/${matchId}`);
  await expect(p2.getByRole("heading", { name: "You're playing" })).toBeVisible();
  await pCtx.close();
  const spare = (await (await request.get(`${API}/notifications`, { headers: dipa.h })).json()).data as any[];
  expect(spare.some((n) => n.type === "match_confirmed")).toBe(false);
});

test("a captain who is not in the squad finds their own name first and adds themselves", async ({ browser, request }) => {
  const cap = await newUser(request, "Meera Mainlead");
  const vc = await newUser(request, "Dev Deputy");
  const mate = await newUser(request, "Farid Friend");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Own Name XI ${Date.now() % 100000}`, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  for (const p of [vc, mate]) {
    expect((await request.post(`${API}/teams/${teamId}/members`, { headers: cap.h, data: { user_id: p.id } })).ok()).toBe(true);
    expect((await request.post(`${API}/teams/${teamId}/membership/accept`, { headers: p.h })).ok()).toBe(true);
  }
  expect((await request.put(`${API}/teams/${teamId}/members/${vc.id}`, { headers: cap.h, data: { member_role: "admin" } })).ok()).toBe(true);
  // the co-captain sets the match up: the team captain runs it too, but is not in its squad
  const start = new Date(Date.now() + 5 * 86_400_000);
  const m = await request.post(`${API}/matches`, { headers: vc.h, data: { team_id: teamId, title: `Deputy's Fixture ${Date.now() % 100000}`, venue: { name: "Sector 50 Ground", address: "Sector 50", area: "Sector 50", city: "Noida" }, location: { lat: 28.57, lng: 77.36 }, start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), format: "T20", category: "friendly", squad_capacity: 11, required_roles: {}, estimated_expenses_paise: 0, captain_plays: true, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;

  const ctx = await browser.newContext(CTX);
  const page = await ctx.newPage();
  await logIn(page, cap.email);
  await page.goto(`/match/${matchId}/team`);
  const list = page.getByRole("region", { name: "Team players" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("listitem").first()).toContainText("Meera Mainlead (You)");
  await page.screenshot({ path: "e2e/out/add-team-5-own-name.png", fullPage: true });
  await list.getByText("Meera Mainlead (You)").click();
  await list.getByText("Farid Friend").click();
  await page.getByRole("button", { name: "Add 2 players to the squad" }).click();
  await expect(page.getByRole("status")).toContainText("You and Farid are in the squad. Farid has been told.");
  await expect(list.getByRole("listitem")).toHaveCount(0);
  await page.screenshot({ path: "e2e/out/add-team-6-own-name-added.png", fullPage: true });
  const roster = (await (await request.get(`${API}/matches/${matchId}/roster`, { headers: cap.h })).json()).data;
  expect((roster.active as any[]).map((e) => e.player.id).sort()).toEqual([cap.id, vc.id, mate.id].sort());
  // in the squad now: the match page no longer asks them to request a place
  await page.goto(`/match/${matchId}`);
  await expect(page.getByRole("region", { name: "Manage match" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Request to join", exact: true })).toHaveCount(0);
  await ctx.close();
  const own = (await (await request.get(`${API}/notifications`, { headers: cap.h })).json()).data as any[];
  expect(own.some((n) => n.type === "match_confirmed")).toBe(false);   // nobody is told about a place they gave themselves
});
