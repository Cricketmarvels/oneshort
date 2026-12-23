/**
 * "One Short?" in Find players, in real browsers: the captain writes one sentence, checks it, taps Find & Invite;
 * a player opens the notification and accepts; the captain's screen updates by itself; other invitations close.
 * Also: declining, nobody in range, the manual search beside it, and the screen with the feature switched off.
 * Isolated e2e stack only (feature switched on there): E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const SAMPLE = "Need 1 fast bowler tomorrow at 7 AM, Sector 150 Noida, ₹650 per player";
type U = { email: string; h: { Authorization: string }; name: string };

/** A place of its own, far from the seeded players and from every other test. */
const spot = () => ({ lat: 12 + Math.random() * 6, lng: 62 + Math.random() * 4 });
/** Tomorrow, 7:00 AM India time. */
function tomorrow7() {
  const ist = new Date(Date.now() + 5.5 * 3_600_000 + 86_400_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 1, 30));
}

async function newUser(request: APIRequestContext, name: string, role: string, at: { lat: number; lng: number }): Promise<U> {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 150", lat: at.lat, lng: at.lng } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, h, name };
}

async function freeFor(request: APIRequestContext, u: U, start: Date, at: { lat: number; lng: number }) {
  const r = await request.post(`${API}/availability`, { headers: u.h, data: { start_at: new Date(start.getTime() - 3_600_000).toISOString(), end_at: new Date(start.getTime() + 4 * 3_600_000).toISOString(), status: "available", max_travel_km: 20, location: at } });
  expect(r.ok(), await r.text()).toBe(true);
}

async function captainWithMatch(request: APIRequestContext, name: string, capacity: number) {
  const at = spot();
  const cap = await newUser(request, name, "all_rounder", at);
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const teamName = `Short XI ${Date.now() % 1_000_000}`;
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: teamName, location: at, area: "Sector 150", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: cap.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const start = tomorrow7();
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: {
    team_id: teamId, title: "Sunday T20", description: null,
    venue: { name: "Sector 150 Sports Ground", address: "Expressway", area: "Sector 150", city: "Noida" }, location: at,
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: capacity, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 650 * capacity * 100, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  return { cap, at, start, teamName, matchId: (await m.json()).data.id as string };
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

async function session(browser: Browser, email: string) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block", baseURL: process.env.BASE_URL });
  const page = await ctx.newPage();
  await logIn(page, email);
  return page;
}

const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
const invitesFor = async (request: APIRequestContext, cap: U, matchId: string) =>
  ((await (await request.get(`${API}/matches/${matchId}/invitations`, { headers: cap.h })).json()).data as unknown[]).length;

test("captain writes one sentence, a player accepts, and the squad completes without a refresh", async ({ page, request, browser }) => {
  const { cap, at, start, teamName, matchId } = await captainWithMatch(request, "Asha Captain", 2);   // captain + one place
  const pace = await newUser(request, "Bilal Pacer", "bowler", at);
  const also = await newUser(request, "Chetan Seamer", "bowler", at);
  for (const p of [pace, also]) await freeFor(request, p, start, at);

  await logIn(page, cap.email);
  await page.goto(`/match/${matchId}/players`);
  const ways = page.getByRole("tablist", { name: "find-way" });
  await expect(ways.getByRole("tab", { name: "Find manually" })).toHaveAttribute("aria-selected", "true");   // manual stays the default
  await ways.getByRole("tab", { name: "One Short?" }).click();
  await page.getByLabel("What do you need?").fill(SAMPLE);

  const check = page.getByRole("region", { name: "Check the details" });
  await expect(check).toContainText("1 fast bowler");
  const day = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(start);
  await expect(check).toContainText(day);          // tomorrow's real date, in full
  await expect(check).toContainText(/7:00\s?am/i);
  await expect(check).toContainText("Sector 150 Sports Ground, Sector 150, Noida");
  await expect(check).toContainText("₹650 per player");
  const who = page.getByRole("region", { name: "Who will be asked" });
  await expect(who).toContainText("Bilal Pacer");
  await expect(who).toContainText("Fast bowler · 0.5 km away");
  await expect(page.getByRole("checkbox")).toHaveCount(0);   // the sentence agrees with the match: nothing to tick
  await noSideScroll(page);
  await page.screenshot({ path: "e2e/out/one-short-review-phone.png", fullPage: true });
  // viewport-sized pictures for the project document (a full-page capture draws the fixed bars mid-page)
  await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: "e2e/out/doc-one-short-1-request.png" });
  await page.getByText("Who will be asked").scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -330)); await page.screenshot({ path: "e2e/out/doc-one-short-2-who.png" });
  expect(await invitesFor(request, cap, matchId)).toBe(0);   // reviewing sends nothing

  await page.getByRole("button", { name: "Find & Invite" }).click();
  const status = page.getByRole("region", { name: "One Short search" });
  await expect(status.getByRole("heading", { name: "Finding 1 fast bowler" })).toBeVisible();
  await expect(status).toContainText("0 of 1 filled · squad 1/2");
  expect(await invitesFor(request, cap, matchId)).toBe(2);
  await page.screenshot({ path: "e2e/out/one-short-looking-phone.png", fullPage: true });
  await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: "e2e/out/doc-one-short-3-searching.png" });

  // the player: bell -> notification -> review screen -> Accept
  const player = await session(browser, pace.email);
  await player.goto("/notifications");
  await player.getByText(`${teamName} needs a fast bowler`).click();
  await expect(player).toHaveURL(/\/one-short\/invite\/[0-9a-f]{24}$/);
  await expect(player.getByRole("heading", { name: `${teamName} needs you` })).toBeVisible();
  await expect(player.getByText("Fast bowler wanted")).toBeVisible();
  await expect(player.getByText("Sector 150 Sports Ground, Sector 150, Noida")).toBeVisible();
  await expect(player.getByText("About 0.5 km from you")).toBeVisible();
  await expect(player.getByText("₹650 per player")).toBeVisible();
  await expect(player.getByText("1 place left · first to accept gets it")).toBeVisible();
  await noSideScroll(player);
  await player.screenshot({ path: "e2e/out/one-short-invite-phone.png", fullPage: true });
  expect((await (await request.get(`${API}/matches/${matchId}`, { headers: cap.h })).json()).data.composition.confirmed_total).toBe(1);   // opening it accepted nothing
  await player.getByRole("button", { name: "Accept" }).click();
  await expect(player.getByText("You're in the squad. See you at the ground.")).toBeVisible();
  await expect(player.getByRole("button", { name: "View match" })).toBeVisible();

  // the captain's screen, untouched since the tap: it finds out by itself
  await expect(status.getByRole("heading", { name: "Squad complete" })).toBeVisible({ timeout: 25_000 });
  await expect(status).toContainText("Bilal Pacer");
  await expect(status).toContainText("1 of 1 filled · squad 2/2");
  await page.screenshot({ path: "e2e/out/one-short-done-phone.png", fullPage: true });
  await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: "e2e/out/doc-one-short-5-filled.png" });
  await status.getByRole("button", { name: "View squad" }).click();
  await expect(page).toHaveURL(new RegExp(`/match/${matchId}$`));
  await expect(page.getByText("Bilal Pacer").first()).toBeVisible();   // squad cache was refreshed, no reload

  // the other invited player opens the link signed out: log in first, then see that it is closed
  const other = await browser.newContext({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block", baseURL: process.env.BASE_URL });
  const late = await other.newPage();
  const note = (await (await request.get(`${API}/notifications`, { headers: also.h })).json()).data.find((n: { type: string }) => n.type === "one_short_invite");
  await late.goto(`/one-short/invite/${note.data.invitation_id}`);
  await expect(late).toHaveURL(/\/welcome|\/start|\/login/);
  await logIn(late, also.email);
  await expect(late).toHaveURL(new RegExp(`/one-short/invite/${note.data.invitation_id}$`));
  await expect(late.getByText("This spot has been filled.")).toBeVisible();
  await expect(late.getByRole("button", { name: "Accept" })).toHaveCount(0);
  await expect(late.getByRole("button", { name: "Find another game" })).toBeVisible();
});

test("nobody nearby, a decline, and stopping the search", async ({ page, request, browser }) => {
  const { cap, at, start, teamName, matchId } = await captainWithMatch(request, "Dev Captain", 11);
  await logIn(page, cap.email);
  await page.goto(`/match/${matchId}/players?way=one-short`);
  await page.getByLabel("What do you need?").fill("need a keeper");
  await expect(page.getByRole("region", { name: "Check the details" })).toContainText("1 wicketkeeper");
  await expect(page.getByText("No one is free within 10 km", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Find & Invite" })).toBeDisabled();

  // an unclear request stays editable: the captain chooses the kind of player
  await page.getByLabel("What do you need?").fill("someone tomorrow at 9 pm, ₹100 each");
  await page.getByRole("group", { name: "What kind of player?" }).getByRole("button", { name: "Any bowler" }).click();
  await expect(page.getByRole("region", { name: "Check the details" })).toContainText("1 bowler");
  // the sentence disagrees with the match on time and fee: each must be ticked, and the match is what players see
  const bowler = await newUser(request, "Eshan Bowler", "bowler", at);
  await freeFor(request, bowler, start, at);
  await page.getByRole("button", { name: /More settings/ }).click();
  await page.getByRole("button", { name: "15 km", exact: true }).click();   // settings changes re-check the list
  await expect(page.getByRole("region", { name: "Who will be asked" })).toContainText("Eshan Bowler");
  const go = page.getByRole("button", { name: "Find & Invite" });
  await expect(go).toBeDisabled();
  await expect(page.getByText("Players will be shown the match time.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Use the match time" }).check();
  await expect(go).toBeDisabled();
  await page.getByRole("checkbox", { name: "Use the match fee" }).check();
  await expect(go).toBeEnabled();
  await go.click();
  const status = page.getByRole("region", { name: "One Short search" });
  await expect(status.getByRole("heading", { name: "Finding 1 bowler" })).toBeVisible();
  await expect(status).toContainText("within 15 km");

  const player = await session(browser, bowler.email);
  await player.goto("/notifications");
  await player.getByText(`${teamName} needs a bowler`).click();
  await expect(player.getByText("₹650 per player")).toBeVisible();   // the match fee, not the ₹100 in the sentence
  await player.getByRole("button", { name: "Decline" }).click();
  await expect(player.getByText("You declined this invitation.")).toBeVisible();
  await expect(player.getByRole("button", { name: "Accept" })).toHaveCount(0);

  await expect(status.getByText("Said no").locator("..")).toContainText("1", { timeout: 25_000 });   // no refresh
  await status.getByRole("button", { name: "Stop search" }).click();
  await expect(status.getByRole("heading", { name: "Search stopped" })).toBeVisible();
  await expect(status.getByText("You stopped this search.")).toBeVisible();
  expect((await (await request.get(`${API}/matches/${matchId}`, { headers: cap.h })).json()).data.composition.confirmed_total).toBe(1);
  await status.getByRole("button", { name: "Search again" }).click();
  await expect(page.getByLabel("What do you need?")).toBeVisible();
});

test("manual search still works beside it, on a phone and on a desktop", async ({ page, request }) => {
  const { cap, at, start, matchId } = await captainWithMatch(request, "Farah Captain", 11);
  const bowler = await newUser(request, "Gopal Bowler", "bowler", at);
  await freeFor(request, bowler, start, at);
  await logIn(page, cap.email);
  for (const size of [{ width: 360, height: 720 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    await page.goto(`/match/${matchId}/players`);
    await expect(page.getByRole("tablist", { name: "find-way" })).toBeVisible();
    await page.getByRole("button", { name: /^Find (1 player|available players)$/ }).click();
    await expect(page.getByText("Gopal Bowler").first()).toBeVisible({ timeout: 20_000 });
    await noSideScroll(page);
    await page.goto(`/match/${matchId}/players?way=one-short`);
    await page.getByLabel("What do you need?").fill("need a bowler");
    await expect(page.getByRole("region", { name: "Who will be asked" })).toContainText("Gopal Bowler");
    await noSideScroll(page);
    await page.screenshot({ path: `e2e/out/one-short-review-${size.width}.png`, fullPage: true });
  }
  expect(await invitesFor(request, cap, matchId)).toBe(0);
});

test("with the feature switched off the screen is the manual search, unchanged", async ({ page, request }) => {
  const { cap, at, start, matchId } = await captainWithMatch(request, "Hari Captain", 11);
  const bowler = await newUser(request, "Imran Bowler", "bowler", at);
  await freeFor(request, bowler, start, at);
  await page.route("**/api/v1/auth/options", async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    await route.fulfill({ response: res, json: { ...json, data: { ...json.data, one_short: false, one_short_dispatch: false } } });
  });
  await logIn(page, cap.email);
  await page.goto(`/match/${matchId}/players?way=one-short`);
  await expect(page.getByRole("button", { name: /^Find (1 player|available players)$/ })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "find-way" })).toHaveCount(0);
  await expect(page.getByLabel("What do you need?")).toHaveCount(0);
  await page.getByRole("button", { name: /^Find (1 player|available players)$/ }).click();
  await expect(page.getByText("Imran Bowler").first()).toBeVisible({ timeout: 20_000 });
});
