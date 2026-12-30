/**
 * Find a player: a squad player (not the captain) sees the home card, searches near the ground, asks someone,
 * and the captain is told. Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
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

test("a squad player finds and asks a player for their match; the captain is told", async ({ page, request }) => {
  const cap = await newUser(request, "Ravi Skipper");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Helper XI ${Date.now() % 100000}`, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: cap.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const v = (await (await request.get(`${API}/venues`, { headers: cap.h, params: { q: "Sector" } })).json()).data[0];
  const start = new Date(Date.now() + 9 * 86_400_000 + Math.floor(Math.random() * 6) * 3_600_000);
  const end = new Date(start.getTime() + 3 * 3_600_000);
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: {
    team_id: teamId, title: "Sunday Helpers", description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: end.toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 4, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;
  const code = (await (await request.post(`${API}/matches/${matchId}/invite-link`, { headers: cap.h })).json()).data.code as string;

  // a squad player (joined by link) and two free players near the ground
  const mate = await newUser(request, "Meera Mate");
  await request.put(`${API}/players/me`, { headers: mate.h, data: { primary_role: "batsman" } });
  expect((await request.post(`${API}/join/${code}`, { headers: mate.h, data: {} })).ok()).toBe(true);
  const slot = { start_at: new Date(start.getTime() - 3_600_000).toISOString(), end_at: new Date(end.getTime() + 3_600_000).toISOString(), location: { lat: v.lat, lng: v.lng }, max_travel_km: 20 };
  const tag = Date.now().toString(36).slice(-4);  // earlier runs leave players with the same names nearby
  const farhan = `Farhan ${tag}`;
  for (const name of [farhan, `Gauri ${tag}`]) {
    const f = await newUser(request, name);
    await request.put(`${API}/players/me`, { headers: f.h, data: { primary_role: "bowler" } });
    const s = await request.post(`${API}/availability`, { headers: f.h, data: slot });
    expect(s.ok(), await s.text()).toBe(true);
  }

  // Meera: home card -> Find a player -> Ask Farhan
  await logIn(page, mate.email);
  const card = page.getByRole("link", { name: /^Find a player: \d+ short for / });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: "e2e/out/helper-1-home-card.png" });
  await page.goto(`/match/${matchId}/find`);
  await expect(page.getByRole("heading", { name: "Find a player" })).toBeVisible();
  await expect(page.getByText("2 spots open")).toBeVisible();
  await expect(page.getByText(farhan, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: `Ask ${farhan} to play` }).click();
  await expect(page.getByText(`Request sent to ${farhan}. Ravi Skipper has been told and confirms who plays.`)).toBeVisible();
  await expect(page.getByRole("button", { name: `Asked ${farhan}` })).toBeDisabled();
  await page.screenshot({ path: "e2e/out/helper-2-asked.png" });

  // the captain was told
  const notes = (await (await request.get(`${API}/notifications`, { headers: cap.h })).json()).data as Array<{ type: string; title: string }>;
  expect(notes.some((n) => n.type === "teammate_invited" && n.title === `Meera Mate invited ${farhan}`)).toBe(true);
});

test("Find players lists only players who shared availability for the chosen day, within 5–20 km", async ({ page, request }) => {
  const stamp = Date.now().toString(36);
  const p = await newUser(request, "Kiran Looker");
  const free = await newUser(request, `Free Friend ${stamp}`);
  const busy = await newUser(request, `Busy Friend ${stamp}`);
  const istDay = (offset: number) => { const d = new Date(Date.now() + 5.5 * 3600_000); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
  // one is free tomorrow (7–10 AM), the other only on day 5
  for (const [u, off] of [[free, 1], [busy, 5]] as const) {
    const slot = await request.post(`${API}/availability`, { headers: u.h, data: { start_at: `${istDay(off)}T07:00:00+05:30`, end_at: `${istDay(off)}T10:00:00+05:30`, location: { lat: 28.57, lng: 77.36 }, max_travel_km: 20 } });
    expect(slot.ok(), await slot.text()).toBe(true);
  }
  await logIn(page, p.email);
  // a new player gets the "play one over" pop-up 0.9 s after home opens; let it show first (the handler above puts
  // it off), so the tap below is not racing it now that the card sits near the top of home
  await page.getByRole("dialog", { name: "Find your rating out of 10" }).waitFor({ state: "visible", timeout: 3_000 }).catch(() => undefined);
  const card = page.getByRole("link", { name: "Find a player", exact: true });
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await page.waitForURL("**/find-players");
  await expect(page.getByRole("heading", { name: "Find players" })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Category" })).toHaveCount(0); // the leaderboard's tabs are not shown
  await expect(page.getByRole("tablist", { name: "Find players" })).toHaveCount(0); // a player has no Auto invite
  await expect(page.getByRole("textbox", { name: "What do you need?" })).toHaveCount(0);

  // the day: tomorrow
  const sheet = page.getByRole("dialog", { name: "Select date" });
  await page.getByRole("button", { name: /^Date:/ }).click();
  await sheet.getByRole("radio", { name: /^Tomorrow/ }).click();
  await expect(sheet).toBeHidden();
  const list = page.getByRole("list", { name: "Available players" });
  await expect(list.getByText(`Free Friend ${stamp}`)).toBeVisible();
  await expect(list.getByText(/Free 7:00 am to 10:00 am/i).first()).toBeVisible();
  await expect(list.getByText(`Busy Friend ${stamp}`)).toHaveCount(0);   // free on another day: not listed
  await expect(list.getByRole("button", { name: /^Invite / })).toHaveCount(0);   // only captains invite
  // the four distances
  await page.getByRole("button", { name: /^Place:/ }).click();
  const place = page.getByRole("dialog", { name: "Where to look" });
  const radius = place.getByRole("radiogroup", { name: "Distance" });
  for (const km of ["5 km", "10 km", "15 km", "20 km"]) await expect(radius.getByRole("radio", { name: km, exact: true })).toBeVisible();
  await expect(radius.getByRole("radio", { name: "10 km", exact: true })).toHaveAttribute("aria-checked", "true");
  await place.getByRole("button", { name: "Show players" }).click();
  await page.screenshot({ path: "e2e/out/helper-3-find-nearby.png" });

  // another day: the other player, not the first
  await page.goto(`/find-players?day=${istDay(5)}`);
  await expect(list.getByText(`Busy Friend ${stamp}`)).toBeVisible();
  await expect(list.getByText(`Free Friend ${stamp}`)).toHaveCount(0);

  // a day and a kind of player nobody shared: says so, with a way forward
  await page.goto(`/find-players?day=${istDay(5)}&role=wicketkeeper&km=5`);
  await expect(page.getByRole("heading", { name: "No keepers available nearby" })).toBeVisible();
  await page.getByRole("button", { name: "Search within 20 km" }).click();
  await expect(page).toHaveURL(/km=20/);
  await expect(page.getByRole("button", { name: /Search within \d+ km/ })).toHaveCount(0);   // no wider search is offered past the widest
  await page.getByRole("button", { name: "Show all roles" }).click();
  await expect(list.getByText(`Busy Friend ${stamp}`)).toBeVisible();
});
