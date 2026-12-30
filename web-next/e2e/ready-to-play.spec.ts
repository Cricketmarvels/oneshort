/**
 * "Ready to play?" end to end: the home card asks, the player picks days and times in the sheet and presses
 * "I'm available", the captain sees them under "Available players near you" and invites, the confirmed place books
 * the time, a called-off match asks before switching the time back on, and "Not this week" is remembered.
 * Fictional accounts on the isolated e2e stack only (local database, message simulator).
 * E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", timezoneId: "Asia/Kolkata" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const SHOTS = "e2e/out/ready";
type At = { lat: number; lng: number };
type U = { email: string; h: { Authorization: string }; name: string; id: string };
const spot = (): At => ({ lat: -30 + Math.random() * 20, lng: 85 + Math.random() * 10 }); // a place of its own
const near = (a: At): At => ({ lat: a.lat + 0.02, lng: a.lng + 0.01 }); // about 2.5 km away

async function newUser(request: APIRequestContext, name: string, role: string, at: At): Promise<U> {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 150", lat: at.lat, lng: at.lng } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, h, name, id: (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id };
}

async function logIn(page: Page, email: string) {
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/, "New rating questions"]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: /Later|Not now/ }).first().click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

const prompt = async (request: APIRequestContext, u: U) => (await (await request.get(`${API}/availability/prompt?tz=Asia/Kolkata`, { headers: u.h })).json()).data;
const slots = async (request: APIRequestContext, u: U) => (await (await request.get(`${API}/availability/me`, { headers: u.h })).json()).data as Array<{ status: string; start_at: string; end_at: string; released: boolean }>;
const card = (page: Page) => page.getByRole("region", { name: "Availability" });
/** 9 AM India time on a YYYY-MM-DD day. */
const nineAm = (day: string) => new Date(`${day}T09:00:00+05:30`);

test("player says when they are free, the captain finds and invites them, and the booking follows the match", async ({ page, request, browser }) => {
  test.setTimeout(120_000);
  const home = spot();
  const player = await newUser(request, "Arnav Ready", "bowler", home);
  const day: string = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + 86_400_000)); // tomorrow

  // 1. The strip is on the home screen, small, asking one question, with a chip for each coming day.
  await logIn(page, player.email);
  await expect(card(page).getByRole("heading", { name: "When are you playing next?" })).toBeVisible();
  for (const name of ["Today", "Tomorrow", "Pick dates"]) await expect(card(page).getByRole("button", { name, exact: true })).toHaveCount(1);
  expect((await card(page).boundingBox())!.height).toBeLessThan(200); // a strip, not a banner
  await expect(page.getByRole("dialog")).toHaveCount(0); // nothing pops up by itself
  await page.screenshot({ path: `${SHOTS}-1-home-card-390.png` });
  await page.setViewportSize({ width: 360, height: 720 });
  await page.screenshot({ path: `${SHOTS}-1-home-card-360.png` });
  await page.setViewportSize({ width: 390, height: 844 });

  // 2. A chip opens the sheet with that day picked. Nothing is shared yet.
  await card(page).getByRole("button", { name: "Tomorrow", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "When can you play?" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("group", { name: "Days" }).locator('[aria-pressed="true"]')).toHaveCount(1);
  expect(await slots(request, player)).toEqual([]);
  const go = sheet.getByRole("button", { name: "I'm available" });
  await expect(go).toBeDisabled(); // no time picked yet
  await sheet.getByRole("button", { name: /^Morning/ }).click();
  await sheet.getByRole("button", { name: /^Afternoon/ }).click();
  await sheet.getByRole("button", { name: "15 km" }).click();
  await sheet.evaluate((el) => el.scrollTo(0, 0));
  await page.waitForTimeout(400); // let the chip colours settle before the picture
  await page.screenshot({ path: `${SHOTS}-2-sheet-390.png` });
  await page.setViewportSize({ width: 360, height: 720 });
  await page.screenshot({ path: `${SHOTS}-2-sheet-360.png` });
  await page.setViewportSize({ width: 430, height: 932 });
  await page.screenshot({ path: `${SHOTS}-2-sheet-430.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await sheet.getByRole("button", { name: /More preferences/ }).click();
  await sheet.getByRole("button", { name: "Tennis ball" }).click();
  await sheet.getByRole("switch", { name: /stand-by/ }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}-2-sheet-preferences-390.png` });
  expect(await slots(request, player)).toEqual([]); // still nothing shared
  await go.click();

  // 3. Shared: the sheet says so, then the home card shows it.
  const done = page.getByRole("dialog", { name: "You're available to play" });
  await expect(done).toContainText("8 AM–4 PM");
  await expect(done).toContainText("within 15 km");
  await page.screenshot({ path: `${SHOTS}-3-shared-390.png` });
  await done.getByRole("button", { name: "Done" }).click();
  await expect(card(page)).toContainText("You're available to play");
  await expect(card(page)).toContainText("8 AM–4 PM");
  await expect(card(page)).toContainText("Within 15 km");
  await expect(card(page)).not.toContainText("open game"); // no games nearby yet, so no count is claimed
  const mine = await slots(request, player);
  expect(mine.map((s) => s.status)).toEqual(["available"]);
  expect(mine[0]!.start_at.slice(0, 16)).toBe(new Date(`${day}T08:00:00+05:30`).toISOString().slice(0, 16));
  await page.reload();
  await expect(card(page)).toContainText("You're available to play"); // it is saved, not just on screen
  await page.screenshot({ path: `${SHOTS}-4-home-available-390.png` });

  // 4. A captain nearby with a place open that morning sees the player, with the reason, and invites them.
  const cap = await newUser(request, "Kabir Captain", "all_rounder", near(home));
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Ready XI ${Date.now() % 1_000_000}`, location: near(home), area: "Sector 150", city: "Noida", category: "friendly" } });
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: cap.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const start = nineAm(day);
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: {
    team_id: teamId, title: "Weekend T20", description: null, venue: { name: "Sector 150 Sports Ground", address: "Expressway", area: "Sector 150", city: "Noida" }, location: near(home),
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 12, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;

  // the player's card now counts that one real game
  await page.reload();
  await expect(card(page)).toContainText("1 open game near you fits your times");
  await expect(card(page).getByRole("link", { name: "Explore matches" })).toHaveAttribute("href", "/quick-match");
  await page.screenshot({ path: `${SHOTS}-5-home-matching-game-390.png` });

  const capCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", timezoneId: "Asia/Kolkata" });
  const capPage = await capCtx.newPage();
  await logIn(capPage, cap.email);
  const hub = capPage.getByRole("tab", { name: "Captain hub" });
  if (await hub.getAttribute("aria-selected") !== "true") await hub.click();
  const list = capPage.getByRole("region", { name: "Available players near you" });
  await expect(list).toContainText("Arnav Ready");
  await expect(list).toContainText("Said they are free for Weekend T20");
  await expect(list).toContainText(/About \d+(\.5)? km away · free for the whole match · said so today · new to OneShort/);
  await expect(list).toContainText("Stand-by");
  const shown = await list.innerText();
  expect(shown).not.toMatch(/\+?\d{10}/); // no phone number
  expect(shown).not.toContain(String(home.lat).slice(0, 6)); // no coordinates
  await list.scrollIntoViewIfNeeded();
  await capPage.screenshot({ path: `${SHOTS}-6-captain-home-390.png` });
  await capPage.screenshot({ path: `${SHOTS}-6-captain-home-full-390.png`, fullPage: true });

  // the same list, with filters, on Find players and on the match page
  await capPage.goto(`/match/${matchId}/players?way=browse`);
  const browse = capPage.getByRole("region", { name: "Available players near you" });
  await expect(browse).toContainText("Arnav Ready");
  await browse.getByLabel("Role").selectOption("wicketkeeper");
  await expect(browse).toContainText("Nobody within 10 km has said they are free for this match yet");
  await browse.getByLabel("Role").selectOption("bowler");
  await expect(browse).toContainText("Plays as bowler");
  await browse.getByLabel("Ball").selectOption("leather");
  await expect(browse).not.toContainText("Arnav Ready"); // the player asked for tennis ball only
  await browse.getByLabel("Ball").selectOption("");
  await capPage.screenshot({ path: `${SHOTS}-7-find-players-390.png` });
  await capPage.goto(`/match/${matchId}?tab=squad`);
  await expect(capPage.getByRole("region", { name: "Available players near you" })).toContainText("Arnav Ready");
  await capPage.getByRole("region", { name: "Available players near you" }).scrollIntoViewIfNeeded();
  await capPage.screenshot({ path: `${SHOTS}-7-match-squad-390.png` });

  await capPage.goto("/");
  const row = capPage.getByRole("region", { name: "Available players near you" });
  await row.getByRole("button", { name: "Invite Arnav Ready" }).click();
  await expect(row.getByRole("status")).toHaveText("Invited");
  expect((await slots(request, player)).map((s) => s.status)).toEqual(["available"]); // an invitation books nothing

  // 5. The player accepts on their home screen; the captain confirms; only the match hours are booked.
  await page.reload();
  await page.getByRole("button", { name: "Accept invitation" }).click();
  const inbox = (await (await request.get(`${API}/invitations/me?box=received`, { headers: player.h })).json()).data as Array<{ id: string; invitation_status: string }>;
  await expect.poll(async () => ((await (await request.get(`${API}/invitations/me?box=received`, { headers: player.h })).json()).data[0].invitation_status)).toBe("accepted");
  expect((await request.post(`${API}/invitations/${inbox[0]!.id}/confirm`, { headers: cap.h })).ok()).toBe(true);
  expect((await slots(request, player)).map((s) => s.status)).toEqual(["available", "booked", "available"]); // 8–9, 9–12, 12–4
  await page.goto("/availability");
  await expect(page.getByText("Match booked")).toBeVisible();
  await expect(page.getByRole("link", { name: "View match" })).toHaveAttribute("href", `/match/${matchId}`);
  await page.screenshot({ path: `${SHOTS}-8-my-availability-390.png`, fullPage: true });
  // the captain no longer sees them for that match (they are in it)
  await capPage.reload();
  await expect(capPage.getByRole("region", { name: "Available players near you" })).toHaveCount(0);

  // 6. The match is called off. The time comes back switched off and the card asks first.
  expect((await request.post(`${API}/matches/${matchId}/cancel`, { headers: cap.h, data: { reason: "Ground unavailable" } })).ok()).toBe(true);
  expect((await slots(request, player)).find((s) => s.released)?.status).toBe("paused");
  await page.goto("/");
  await expect(card(page).getByRole("heading", { name: /^Still free / })).toBeVisible();
  await expect(card(page)).toContainText("Your match was called off");
  await page.screenshot({ path: `${SHOTS}-9-match-called-off-390.png` });
  await card(page).getByRole("button", { name: "Yes, I'm free" }).click();
  await expect(card(page)).toContainText("You're available to play");
  expect((await slots(request, player)).every((s) => s.status === "available")).toBe(true);

  // 7. Turn off, and back on.
  await card(page).getByRole("button", { name: "Turn off" }).click();
  await expect.poll(async () => (await slots(request, player)).every((s) => s.status === "paused")).toBe(true);
  await capCtx.close();
});

test("'Not this week' is remembered, and the old Set availability screen still works beside it", async ({ page, request }) => {
  const player = await newUser(request, "Dev Later", "batsman", spot());
  await logIn(page, player.email);
  await expect(card(page).getByRole("heading", { name: "When are you playing next?" })).toBeVisible();
  // the reminder and "not this week" are one tap away, not on the face of the strip
  await expect(card(page).getByRole("button", { name: "Not this week" })).toHaveCount(0);
  await card(page).getByRole("button", { name: "More options" }).click();
  for (const name of ["Remind me tomorrow", "Not this week"]) await expect(card(page).getByRole("button", { name })).toBeVisible();
  await expect(card(page).getByRole("link", { name: "Availability settings" })).toHaveAttribute("href", "/availability");
  // the strip is the only availability action on the screen while it is showing
  await expect(page.getByRole("link", { name: "Set availability" })).toHaveCount(0);
  await card(page).getByRole("button", { name: "Not this week" }).click();
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Games for you" })).toBeVisible();
  await expect(card(page)).toHaveCount(0); // stored on the account, not in this browser
  expect((await prompt(request, player)).question).toBeNull();
  // one quiet way back, and the existing screen is untouched
  await expect(page.getByRole("link", { name: "Set availability" })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Set availability" })).toHaveAttribute("href", "/availability");
  await page.goto("/availability");
  await expect(page.getByRole("button", { name: "Share availability" })).toBeVisible();
  await page.getByRole("button", { name: "Add several days" }).click();
  await expect(page.getByRole("dialog", { name: "When can you play?" })).toBeVisible();
});
