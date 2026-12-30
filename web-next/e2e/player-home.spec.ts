/**
 * Player home, the discovery layout. A player opens home and can: search, jump to the four finders, say when they
 * are free, see real open games (filter, save, ask to join), answer an invitation, see the match being played today
 * first, find teams, and say they want a regular team. Nothing owed means no fees row. Nothing here is made up:
 * every name, distance, fee and count on screen is the server's, and no number or map point is ever shown.
 * Synthetic accounts only. Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import fs from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", timezoneId: "Asia/Kolkata" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const OUT = "e2e/out/player-home";
type U = { email: string; id: string; h: { Authorization: string }; where: { lat: number; lng: number } };
/* eslint-disable @typescript-eslint/no-explicit-any */

const spot = () => ({ lat: -30 - Math.random() * 12, lng: 70 + Math.random() * 20 }); // open sea: nobody else's games are near
async function newUser(request: APIRequestContext, name: string, role: string, where: { lat: number; lng: number }, captain = false): Promise<U> {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1993-04-04", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 150", lat: where.lat, lng: where.lng } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  if (captain) expect((await request.post(`${API}/captains/me/enable`, { headers: h })).ok()).toBe(true);
  const id = (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id;
  return { email, id, h, where };
}
async function newMatch(request: APIRequestContext, c: U, team: string, title: string, startMs: number, bowlers = 1) {
  const t = await request.post(`${API}/teams`, { headers: c.h, data: { team_name: team, location: c.where, area: "Sector 150", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: c.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const m = await request.post(`${API}/matches`, { headers: c.h, data: { team_id: teamId, title, description: null, venue: { name: "Sector 150 Sports Ground", address: "Expressway", area: "Sector 150", city: "Noida" }, location: c.where,
    start_at: new Date(startMs).toISOString(), end_at: new Date(startMs + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 11,
    required_roles: { batsman: 0, bowler: bowlers, wicketkeeper: 0, all_rounder: 0 }, estimated_expenses_paise: 330_000, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  return { ...((await m.json()).data as { id: string; per_head_fee_paise: number }), teamId };
}
async function logIn(page: Page, email: string) {
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/, "New rating questions"]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: /Later|Not now/ }).first().click());
  }
  await page.goto("/login");
  await page.evaluate(() => localStorage.setItem("oneshort.installSnooze", String(Date.now() + 9e9)));
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await expect(page.getByRole("heading", { name: "Games for you" })).toBeVisible({ timeout: 30_000 });
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
const games = (page: Page) => page.getByRole("region", { name: "Games for you" });
const days = (n: number, hour: number) => { const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + n * 86_400_000)); return new Date(`${d}T${String(hour).padStart(2, "0")}:00:00+05:30`).getTime(); };

test("header, search and the four quick actions all lead somewhere real", async ({ page, request }) => {
  const p = await newUser(request, "Sana Finder", "batsman", spot());
  await logIn(page, p.email);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hi, Sana");
  await expect(page.getByRole("button", { name: "Noida", exact: true })).toBeVisible();          // where she plays, and it opens the picker
  await expect(page.getByRole("button", { name: /^Notifications/ })).toBeVisible();
  await expect(page.getByTestId("bell-count")).toHaveCount(0);                                    // no unread, so no number
  await expect(page.getByRole("tab", { name: "Captain hub" })).toBeVisible();                     // the Captain hub is one tap away
  const actions = page.getByRole("navigation", { name: "Quick actions" });
  for (const [name, href] of [["Find match", "/quick-match"], ["Join team", "/teams?tab=nearby"], ["Nearby players", "/players"], ["Find grounds", "/grounds"]] as const)
    await expect(actions.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  await expect(actions.getByRole("link")).toHaveCount(4);
  // "Find a player" sits above the games, under the availability strip
  const y = async (l: ReturnType<Page["getByRole"]>) => (await l.boundingBox())!.y;
  const find = page.getByRole("link", { name: "Find a player", exact: true });
  await expect(find).toContainText("Help a captain who is one short");
  await expect(find).toHaveAttribute("href", "/find-players");
  expect(await y(find)).toBeLessThan(await y(page.getByRole("heading", { name: "Games for you" })));
  expect(await y(find)).toBeGreaterThan(await y(page.getByRole("region", { name: "Availability" })));
  // no emoji anywhere on the screen
  expect(await page.locator("main, body").first().innerText()).not.toMatch(/\p{Extended_Pictographic}/u);
  fs.mkdirSync(OUT, { recursive: true });
  for (const w of [320, 360, 390, 430]) { await page.setViewportSize({ width: w, height: 800 }); await page.waitForTimeout(250); await fits(page); await page.screenshot({ path: `${OUT}/new-player-${w}.png` }); }
  await page.setViewportSize({ width: 390, height: 844 });

  await actions.getByRole("link", { name: "Join team" }).click();
  await expect(page.getByRole("heading", { name: "Teams" })).toBeVisible();
  await expect(page.getByText("My teams")).toBeVisible();
  await page.goBack();
  const search = page.getByRole("searchbox", { name: "Search matches, teams, players or grounds" });
  await search.fill("Sector 150");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=Sector(\+|%20)150$/);
});

test("games for you: real cards, filters, save a game, ask to join", async ({ page, request }) => {
  const at = spot();
  const cap = await newUser(request, "Kabir Skipper", "all_rounder", { lat: at.lat + 0.02, lng: at.lng + 0.01 }, true);
  const p = await newUser(request, "Rohan Seamer", "bowler", at);
  const far = await newMatch(request, cap, "Yamuna Kings", "Midweek T20", days(4, 7), 0);          // needs nobody in particular
  const mine = await newMatch(request, cap, "Sector 150 Strikers", "Weekend League Game", days(5, 7), 1); // needs a bowler: her role
  await logIn(page, p.email);
  const cards = games(page).getByRole("article");
  await expect(cards).toHaveCount(2);
  // "For you": the game that needs a bowler comes first, though the other one is sooner
  await expect(cards.first()).toContainText("Sector 150 Strikers");
  const card = games(page).getByRole("article", { name: /Weekend League Game/ });
  await expect(card).toContainText("Sector 150 Sports Ground");
  await expect(card).toContainText(/About \d+ km|Under 1 km/);
  await expect(card).toContainText("T20");
  await expect(card).toContainText("Needs bowler");
  await expect(card).toContainText(`₹${Math.round(mine.per_head_fee_paise / 100).toLocaleString("en-IN")} per player`);
  await expect(card).toContainText("10 places open");
  const shown = await page.locator("main").innerText();
  expect(shown).not.toMatch(/\+?\d{10}/);                         // no phone number
  expect(shown).not.toContain(String(cap.where.lat).slice(0, 6)); // no coordinates
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/games-390.png` });

  // filters work on what was fetched; an empty one says so and offers the way back
  await games(page).getByRole("button", { name: "Today", exact: true }).click();
  await expect(games(page)).toContainText("No games today");
  await expect(cards).toHaveCount(0);
  await games(page).getByRole("button", { name: "Show all games" }).click();
  await expect(cards).toHaveCount(2);
  await games(page).getByRole("button", { name: "Nearby", exact: true }).click();
  await expect(cards).toHaveCount(2);                              // both within 5 km

  // save: the bookmark is kept on the account, and a Saved filter appears
  await expect(games(page).getByRole("button", { name: "Saved", exact: true })).toHaveCount(0);
  const saved = page.waitForResponse((r) => r.request().method() === "PUT" && r.url().endsWith(`/matches/${far.id}/save`));
  await games(page).getByRole("button", { name: "Save Midweek T20" }).click();
  expect((await saved).status()).toBe(204);
  await page.reload();
  await expect(games(page).getByRole("button", { name: "Remove Midweek T20 from saved" })).toHaveAttribute("aria-pressed", "true");
  await games(page).getByRole("button", { name: "Saved", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await games(page).getByRole("button", { name: "Remove Midweek T20 from saved" }).click();
  await expect(games(page).getByRole("button", { name: "Saved", exact: true })).toHaveCount(0);   // nothing saved: back to For you
  await expect(cards).toHaveCount(2);

  // ask to join: a real request reaches the captain, and the card says so after a reload too
  const asked = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/matches/${mine.id}/join-requests`));
  await games(page).getByRole("button", { name: "Request to join Weekend League Game" }).click();
  expect((await asked).status()).toBe(201);
  await expect(card.getByRole("status")).toHaveText("Requested");
  await page.reload();
  await expect(games(page).getByRole("article", { name: /Weekend League Game/ }).getByRole("status")).toHaveText("Requested");
  const inbox = (await (await request.get(`${API}/matches/${mine.id}/invitations`, { headers: cap.h })).json()).data as any[];
  expect(inbox.filter((i) => i.direction === "request" && i.player.id === p.id)).toHaveLength(1);
  await expect(games(page).getByRole("link", { name: "View all games" })).toHaveAttribute("href", "/quick-match");
});

test("match day comes first, then the invitation; fees only when owed", async ({ page, request }) => {
  const at = spot();
  const cap = await newUser(request, "Dev Skipper", "all_rounder", { lat: at.lat + 0.02, lng: at.lng + 0.01 }, true);
  const p = await newUser(request, "Aarav Quick", "bowler", at);
  const soonAt = Date.now() + 40 * 60_000;
  for (const [from, to] of [[Date.now() + 5 * 60_000, soonAt + 4 * 3_600_000], [days(3, 6), days(3, 12)]] as const) {
    const a = await request.post(`${API}/availability`, { headers: p.h, data: { start_at: new Date(from).toISOString(), end_at: new Date(to).toISOString(), status: "available", max_travel_km: 50, location: at, location_label: "Sector 150" } });
    expect(a.ok(), await a.text()).toBe(true);
  }
  const soon = await newMatch(request, cap, "Noida Night Riders", "Floodlit T20", soonAt);
  const later = await newMatch(request, cap, "Yamuna Kings", "Saturday League Game", days(3, 7));
  const invite = async (matchId: string) => { const r = await request.post(`${API}/matches/${matchId}/invitations`, { headers: cap.h, data: { invites: [{ player_id: p.id, contribution_type: "payee" }] } }); const row = (await r.json()).data[0]; expect(row.ok, JSON.stringify(row)).toBe(true); return row.invitation_id as string; };
  const first = await invite(soon.id);
  expect((await request.post(`${API}/invitations/${first}/accept`, { headers: p.h, data: {} })).ok()).toBe(true);
  expect((await request.post(`${API}/invitations/${first}/confirm`, { headers: cap.h, data: {} })).ok()).toBe(true);
  await invite(later.id);

  await logIn(page, p.email);
  const next = page.getByRole("region", { name: "Next game" });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(soonAt)) === new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  await expect(next).toContainText(today ? "Match day" : "Next game", { ignoreCase: true });
  await expect(next).toContainText("Noida Night Riders");
  await expect(next).toContainText(/Starts in \d+ min/);
  await expect(next).toContainText("Sector 150 Sports Ground");
  await expect(next).toContainText("2 of 11 in");
  await expect(next.getByRole("link", { name: /^View match/ })).toHaveAttribute("href", `/match/${soon.id}`);
  await expect(next.getByRole("link", { name: "Squad" })).toHaveAttribute("href", `/match/${soon.id}?tab=squad`);
  await expect(next.getByRole("link", { name: "Directions" })).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\//);
  const inv = page.getByRole("region", { name: "Invitation from Dev Skipper" });
  await expect(inv.getByRole("button", { name: "Accept invitation" })).toBeVisible();
  await expect(inv.getByRole("button", { name: "Decline" })).toBeVisible();
  await expect(inv.getByRole("link", { name: "Match details" })).toHaveAttribute("href", `/match/${later.id}`);
  await expect(inv.getByRole("link", { name: "Team profile" })).toHaveAttribute("href", `/team/${later.teamId}`);
  // order down the screen: the match being played, the invitation, then discovery
  const y = async (l: ReturnType<Page["getByRole"]>) => (await l.boundingBox())!.y;
  if (today) expect(await y(next)).toBeLessThan(await y(inv));
  expect(await y(inv)).toBeLessThan(await y(page.getByRole("navigation", { name: "Quick actions" })));
  expect(await y(page.getByRole("navigation", { name: "Quick actions" }))).toBeLessThan(await y(page.getByRole("heading", { name: "Games for you" })));
  // the game she is already in is not offered again under "Games for you"
  await expect(games(page).getByRole("article", { name: /Floodlit T20/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Your fees" })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("All fees paid");
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/match-day-390.png` });
  for (const w of [320, 360, 430]) { await page.setViewportSize({ width: w, height: 800 }); await page.waitForTimeout(250); await fits(page); }
});

test("teams looking for players, asking to join one, and 'looking for a regular team'", async ({ page, request }) => {
  const at = spot();
  const cap = await newUser(request, "Isha Skipper", "all_rounder", { lat: at.lat + 0.01, lng: at.lng + 0.01 }, true);
  const p = await newUser(request, "Neil Opener", "batsman", at);
  const m = await newMatch(request, cap, "Expressway Royals", "Sunday T20", days(4, 7));
  expect((await request.put(`${API}/matches/${m.id}`, { headers: cap.h, data: { open_to_outside: true } })).ok()).toBe(true);
  await logIn(page, p.email);
  const teams = page.getByRole("region", { name: "Teams looking for players" });
  const team = teams.getByRole("article", { name: "Expressway Royals" });
  await expect(team).toContainText("Sector 150");
  await expect(team).toContainText(/About \d+ km|Under 1 km/);
  await expect(team).toContainText("10 open places");
  await expect(team.getByRole("link", { name: /Expressway Royals/ })).toHaveAttribute("href", `/team/${m.teamId}`);
  const asked = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/teams/${m.teamId}/join-requests`));
  await team.getByRole("button", { name: "Ask to join Expressway Royals" }).click();
  expect((await asked).status()).toBe(204);
  await expect(team.getByRole("status")).toHaveText("Requested");

  const sw = teams.getByRole("switch", { name: /Looking for a regular team/ });
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => (await (await request.get(`${API}/home`, { headers: p.h })).json()).data.looking_for_team).toBe(true);
  await page.reload();
  await expect(page.getByRole("switch", { name: /Looking for a regular team/ })).toHaveAttribute("aria-checked", "true");
  // the captain sees it on the player's row, with a rounded distance and nothing private
  const row = ((await (await request.get(`${API}/players/nearby`, { headers: cap.h, params: { radius_km: 5 } })).json()).data as any[]).find((x) => x.user.id === p.id);
  expect(row.looking_for_team).toBe(true);
  expect(JSON.stringify(row)).not.toMatch(/"(lat|lng|mobile_number|email)"/);
  // players nearby, on the player's own home: a name, a role and a rounded distance
  const near = page.getByRole("region", { name: "Players near you" });
  await expect(near.getByRole("link", { name: /Isha Skipper/ })).toHaveAttribute("href", `/player/${cap.id}`);
  await near.getByRole("button", { name: "Keepers" }).click();
  await expect(near).toContainText("No keepers within 20 km yet.");
  await fits(page);
});
