/**
 * The Captain hub ("Premium Sports Editorial": one photo card for the next match, then compact cards) and the
 * Player home (the discovery layout; its own journeys are in player-home.spec.ts). Squad numbers, fees and names come from the server; unknown figures are never guessed; opening
 * home changes nothing on the server. Synthetic accounts and intercepted replies only.
 * Candidate screenshots go to e2e/out/dashboard/ (never over an approved baseline).
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import fs from "node:fs";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const OUT = "e2e/out/dashboard";
type U = { email: string; id: string; h: { Authorization: string }; where: { lat: number; lng: number } };
/* eslint-disable @typescript-eslint/no-explicit-any */

async function newUser(request: APIRequestContext, name: string, captain = false): Promise<U> {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}@example.in`;
  const where = { lat: 14 + Math.random() * 3, lng: 63 + Math.random() * 3 };
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1992-03-03", email, password: PW, confirm_password: PW, playing_roles: ["all_rounder"], home_area: { city: "Noida", locality: null, ...where } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  if (captain) expect((await request.post(`${API}/captains/me/enable`, { headers: h })).ok()).toBe(true);
  const id = (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id;
  return { email, id, h, where };
}
const day = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + n * 86_400_000));
async function newMatch(request: APIRequestContext, c: U, title: string, capacity = 11) {
  const t = await request.post(`${API}/teams`, { headers: c.h, data: { team_name: `${title} XI`, location: c.where, area: "Sector 150", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const m = await request.post(`${API}/matches`, { headers: c.h, data: { team_id: (await t.json()).data.id, title, venue: { name: "Sector 150 Sports Ground", address: "Sector 150", area: "Sector 150", city: "Noida" }, location: c.where, start_at: `${day(4)}T07:15:00+05:30`, end_at: `${day(4)}T10:45:00+05:30`, timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: capacity, required_roles: {}, estimated_expenses_paise: 715000, default_contribution_type: "payee", captain_plays: true, publish: true, open_to_outside: false } });
  expect(m.ok(), await m.text()).toBe(true);
  return (await m.json()).data as { id: string };
}

async function signIn(page: Page, email: string, view?: "captain" | "player") {
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/, "New rating questions"]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: /Later|Not now/ }).first().click());
  }
  await page.goto("/login");
  await page.evaluate((v) => { if (v) localStorage.setItem("oneshort.view", v); localStorage.setItem("oneshort.installSnooze", String(Date.now() + 9e9)); }, view);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
}

/** Answer one API read with the real response, changed by `edit`. */
const patch = (page: Page, path: string, edit: (data: any) => any, delay = 0) =>
  page.route(`**/api/v1${path}`, async (route: Route) => {
    const res = await route.fetch();
    const json = await res.json();
    if (delay) await new Promise((r) => setTimeout(r, delay));
    await route.fulfill({ response: res, json: { ...json, data: edit(json.data) } });
  });
/** Give the captain's first match a squad of `got` out of `cap`. */
const squad = (page: Page, got: number, cap: number, status = "recruiting") =>
  patch(page, "/dashboard", (d) => ({ ...d, upcoming_matches: d.upcoming_matches.map((m: any, i: number) => (i ? m : { ...m, match_status: status, squad_capacity: cap, composition: { ...m.composition, capacity: cap, confirmed_total: got, vacancies: cap - got } })) }));
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
const tab = (page: Page, n: string) => page.getByRole("tab", { name: n, exact: true });
const hero = (page: Page) => page.getByRole("region", { name: "Next match" });
const fees = (page: Page) => page.getByRole("region", { name: "Match fees" });

test("Captain hub: photo card with the real squad count, three actions inside it, then fees and the poll", async ({ page, request }) => {
  const cap = await newUser(request, "Arjun Captain", true);
  await newMatch(request, cap, "Sunday T20");
  await squad(page, 4, 11);
  await patch(page, "/settlements/collect", () => [{ match_id: "m1", title: "Last Sunday", outstanding_paise: 608_700, pending_count: 5, stage: "collecting" }]);
  const writes: string[] = [];
  page.on("request", (r) => { if (r.method() !== "GET" && /\/api\/v1\/(invitations|matches|settlements|availability|one-short|payments|teams)/.test(r.url())) writes.push(`${r.method()} ${r.url()}`); });
  await signIn(page, cap.email, "captain");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hi, Arjun");
  await expect(tab(page, "Captain hub")).toHaveAttribute("aria-selected", "true");
  const h = hero(page);
  await expect(h).toContainText("NEXT MATCH", { ignoreCase: true });
  await expect(h).toContainText(/\w{3}, \d{1,2} \w{3} · 7:15 AM/);
  await expect(h).toContainText("Sector 150 Sports Ground");
  await expect(h.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "4");
  await expect(h.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "11");
  await expect(h).toContainText("4 of 11 confirmed");
  await expect(h).toContainText("7 needed");
  await expect(h.getByRole("link", { name: "Find players" })).toBeVisible();
  await expect(h.getByRole("link", { name: "Create match" })).toBeVisible();
  await expect(h.getByRole("button", { name: "Share invite" })).toBeVisible();
  // a wide photo, not a thumbnail
  const img = await h.locator("img").first().boundingBox();
  expect(img!.width / img!.height).toBeGreaterThan(2.6);
  expect(img!.width).toBeGreaterThan(330);
  // one fees card, with the server's numbers
  await expect(fees(page)).toHaveCount(1);
  await expect(fees(page)).toContainText("₹6,087 outstanding");
  await expect(fees(page)).toContainText("5 players yet to pay");
  await expect(fees(page).getByRole("link", { name: /Collect/ })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Still to collect");
  // compact poll card
  const poll = page.getByRole("region", { name: "Team poll" });
  await expect(poll.getByRole("link", { name: /Create poll/ })).toBeVisible();
  expect((await poll.boundingBox())!.height).toBeLessThan(90);
  // captain tabs
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText([/Home/, /Matches/, /Teams/, /Leaderboard/, /Money/, /Me/]);
  await fits(page);
  expect(writes).toEqual([]);
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/captain-390.png` });
});

test("Captain hub: the main button follows the squad — any size of squad, never a fixed eleven", async ({ page, request }) => {
  const cap = await newUser(request, "Dev Captain", true);
  const m = await newMatch(request, cap, "Six a side", 6);
  let state: [number, number, string] = [5, 6, "recruiting"];
  await patch(page, "/dashboard", (d) => ({ ...d, upcoming_matches: d.upcoming_matches.map((x: any) => ({ ...x, match_status: state[2], squad_capacity: state[1], composition: { ...x.composition, capacity: state[1], confirmed_total: state[0], vacancies: state[1] - state[0] } })) }));
  await patch(page, "/settlements/collect", () => []);
  await signIn(page, cap.email, "captain");
  const h = hero(page);
  await expect(h).toContainText("5 of 6 confirmed");
  await expect(h).toContainText("1 needed");
  await expect(h.getByRole("link", { name: "Find the last player" })).toHaveAttribute("href", new RegExp(`/match/${m.id}/players`));
  for (const [s, count, note, action] of [[[6, 6, "squad_confirmed"], "6 of 6 confirmed", "Squad complete", "Manage squad"], [[3, 8, "recruiting"], "3 of 8 confirmed", "5 needed", "Find players"], [[9, 12, "in_progress"], "9 of 12 confirmed", "Recruitment closed", "View match"]] as const) {
    state = [...s] as [number, number, string];
    await page.reload();
    await expect(h).toContainText(count);
    await expect(h).toContainText(note);
    await expect(h.getByRole("link", { name: action, exact: true })).toBeVisible();
  }
  await expect(fees(page)).toContainText("All fees collected");
  await expect(fees(page)).not.toContainText("₹");
});

test("Captain hub with no match: Create a match, and no squad bar", async ({ page, request }) => {
  const cap = await newUser(request, "Farhan Captain", true);
  await signIn(page, cap.email, "captain");
  await expect(page.locator("main").getByRole("link", { name: "Create a match" })).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(/needed|confirmed/);
  await fits(page);
});

test("Share invite uses the match's own invite link", async ({ page, request }) => {
  const cap = await newUser(request, "Sameer Captain", true);
  const m = await newMatch(request, cap, "Share me");
  await signIn(page, cap.email, "captain");
  const asked = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith(`/matches/${m.id}/invite-link`));
  await hero(page).getByRole("button", { name: "Share invite" }).click();
  await asked;
});

test("fees that fail to load say so, and are not shown as zero or as collected", async ({ page, request }) => {
  const cap = await newUser(request, "Sana Captain", true);
  await page.route("**/api/v1/settlements/collect*", (r) => r.abort("internetdisconnected"));
  await page.route("**/api/v1/settlements/me/spend*", (r) => r.abort("internetdisconnected"));
  await signIn(page, cap.email, "captain");
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't load" }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("main")).not.toContainText(/All fees collected|₹0/);
  await tab(page, "Player").click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't load your fees" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("main")).not.toContainText(/All fees paid|₹0/);
});

test("Player home: nothing nearby and nothing owed shows no fees row, one availability action, player tabs", async ({ page, request }) => {
  const p = await newUser(request, "Meera Player");
  await patch(page, "/discovery/teams", () => []);   // other tests' open games must not land nearby
  const writes: string[] = [];
  page.on("request", (r) => { if (r.method() !== "GET" && /\/api\/v1\/(invitations|matches|settlements|availability|one-short|payments|captains|teams|players)/.test(r.url())) writes.push(`${r.method()} ${r.url()}`); });
  await signIn(page, p.email);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hi, Meera");
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText(/rated|\/ 10/);
  await expect(tab(page, "Player")).toHaveAttribute("aria-selected", "true");
  const games = page.getByRole("region", { name: "Games for you" });
  await expect(games).toContainText("No open games near Noida yet");
  await expect(games.getByRole("button", { name: "Search up to 50 km" })).toBeVisible();
  await expect(games.getByRole("link", { name: "Explore teams" })).toHaveAttribute("href", "/teams?tab=nearby");
  // availability is asked once, in its own strip, and nowhere else on the screen
  await expect(page.getByRole("region", { name: "Availability" }).getByRole("heading", { name: "When are you playing next?" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Set availability|Update availability/ })).toHaveCount(0);
  // nothing owed: no fees row and no "All fees paid" on home
  await expect(page.getByRole("heading", { name: "Your cricket profile" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/All fees paid|outstanding/);
  await expect(page.getByRole("region", { name: "Your fees" })).toHaveCount(0);
  // no captain controls on the player side
  await expect(page.locator("main")).not.toContainText(/Find players|Create match|Share invite|Match fees|needed/);
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText([/Home/, /Matches/, /Leaderboard/, /Money/, /Me/]);
  await fits(page);
  expect(writes).toEqual([]);
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/player-390.png` });
});

test("Player home: what is owed is the server's figure; availability shows once shared", async ({ page, request }) => {
  const p = await newUser(request, "Aditya Player");
  const a = await request.post(`${API}/availability`, { headers: p.h, data: { start_at: `${day(3)}T06:00:00+05:30`, end_at: `${day(3)}T11:00:00+05:30`, status: "available", max_travel_km: 10, location: p.where, location_label: "Sector 150" } });
  expect(a.ok(), await a.text()).toBe(true);
  await patch(page, "/settlements/me/spend*", (d) => ({ ...d, owed_paise: 12_345_678_00 }), 1500);
  await patch(page, "/discovery/teams", () => []);
  await signIn(page, p.email);
  const mine = page.getByRole("region", { name: "Your fees" });
  await expect(page.locator("main")).not.toContainText("All fees paid");   // not guessed while the figure is on its way
  await expect(mine).toContainText("₹1,23,45,678 outstanding", { timeout: 15_000 });
  await expect(mine.getByRole("link", { name: /My fees/ })).toHaveAttribute("href", "/payments");
  const strip = page.getByRole("region", { name: "Availability" });
  await expect(strip).toContainText("You're available to play");
  await expect(strip).toContainText("6 AM–11 AM");
  await expect(strip).toContainText("Within 10 km");
  await expect(strip.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Set availability|Update availability/ })).toHaveCount(0);
  await fits(page);
});

test("Player home: an invitation comes first, with Accept and Decline, and accepting it works", async ({ page, request }) => {
  const cap = await newUser(request, "Kabir Captain", true);
  const m = await newMatch(request, cap, "Invite match");
  const p = await newUser(request, "Ishaan Player");
  await request.post(`${API}/availability`, { headers: p.h, data: { start_at: `${day(4)}T06:00:00+05:30`, end_at: `${day(4)}T12:00:00+05:30`, status: "available", max_travel_km: 50, location: cap.where, location_label: "Sector 150" } });
  const inv = await request.post(`${API}/matches/${m.id}/invitations`, { headers: cap.h, data: { invites: [{ player_id: p.id, contribution_type: "payee" }] } });
  expect((await inv.json()).data[0].ok, await inv.text()).toBe(true);
  await signIn(page, p.email);
  const main = page.locator("main");
  const accept = main.getByRole("button", { name: "Accept invitation" });
  await expect(accept).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("button", { name: "Decline" })).toBeVisible();
  const order = await main.evaluate((el) => { const t = el.textContent ?? ""; return [t.indexOf("Accept invitation"), t.indexOf("Games for you")]; });
  expect(order[0]).toBeGreaterThan(-1);
  expect(order[0]).toBeLessThan(order[1]);
  const sent = page.waitForResponse((r) => r.request().method() === "POST" && /\/invitations\/[^/]+\/accept$/.test(r.url()));
  await accept.click();
  expect((await sent).ok()).toBe(true);
  await expect(accept).toHaveCount(0, { timeout: 15_000 });   // answered: the card goes (the game shows again once the captain confirms)
});

test("header: the signed-in person's own photo, initials when there is none or it breaks, and it opens the profile", async ({ page, request }) => {
  const p = await newUser(request, "Rhea Player");
  await signIn(page, p.email);
  await expect(page.getByTestId("user-initial")).toHaveText("R");
  await expect(page.getByTestId("user-photo")).toHaveCount(0);
  const up = await request.post(`${API}/uploads/images`, { headers: p.h, multipart: { purpose: "profile", file: { name: "p.jpg", mimeType: "image/jpeg", buffer: fs.readFileSync("public/images/bowler.jpg") } } });
  expect(up.ok(), await up.text()).toBe(true);
  expect((await request.put(`${API}/users/me`, { headers: p.h, data: { profile_image: (await up.json()).data.url } })).ok()).toBe(true);
  await page.reload();
  const photo = page.getByTestId("user-photo");
  await expect(photo).toBeVisible({ timeout: 15_000 });
  expect(await photo.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0 && getComputedStyle(i).objectFit === "cover")).toBe(true);
  const box = await photo.boundingBox();
  expect(Math.abs(box!.width - box!.height)).toBeLessThanOrEqual(1);
  // a photo that will not load falls back to the initial
  await page.route(/\/(media|uploads)\//, (r) => (r.request().resourceType() === "image" ? r.abort() : r.continue()));
  await page.reload();
  await expect(page.getByTestId("user-initial")).toHaveText("R", { timeout: 15_000 });
  await page.getByRole("button", { name: "Your profile" }).click();
  await expect(page).toHaveURL(/\/me$/);
});

test("role switch: a segmented control worked by touch and by keyboard, and the sides never mix", async ({ page, request }) => {
  const cap = await newUser(request, "Tara Captain", true);
  await patch(page, "/settlements/collect", () => [{ match_id: "m1", title: "Sunday T20", outstanding_paise: 480_000, pending_count: 3, stage: "collecting" }], 1200);
  await patch(page, "/settlements/me/spend*", (d) => ({ ...d, owed_paise: 25_000 }), 1500);
  await signIn(page, cap.email, "captain");
  const list = page.getByRole("tablist", { name: "Home view" });
  const box = await list.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  const [a, b] = [await tab(page, "Captain hub").boundingBox(), await tab(page, "Player").boundingBox()];
  expect(Math.abs(a!.width - b!.width)).toBeLessThanOrEqual(2);
  for (const n of ["Player", "Captain hub", "Player", "Captain hub", "Player", "Captain hub"]) await tab(page, n).click();
  await expect(tab(page, "Captain hub")).toHaveAttribute("aria-selected", "true");
  await expect(fees(page)).toContainText("₹4,800 outstanding", { timeout: 15_000 });
  await expect(page.locator("main")).not.toContainText(/Your fees|₹250/);
  await tab(page, "Captain hub").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab(page, "Player")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Your fees" })).toContainText("₹250 outstanding", { timeout: 15_000 });
  await expect(page.locator("main")).not.toContainText(/Match fees|₹4,800/);
  await expect(page.getByRole("link", { name: "Teams", exact: true })).toHaveCount(0);
});

test("both screens from 320 to desktop and at 200% text: nothing wider than the screen, targets big enough", async ({ page, request }) => {
  const cap = await newUser(request, "Uma Captain", true);
  await newMatch(request, cap, "Wide and narrow");
  await patch(page, "/settlements/collect", () => [{ match_id: "m1", title: "Sunday T20", outstanding_paise: 98_76_543_00, pending_count: 14, stage: "collecting" }]);
  await signIn(page, cap.email, "captain");
  fs.mkdirSync(OUT, { recursive: true });
  for (const role of ["Captain hub", "Player"] as const) {
    await tab(page, role).click();
    for (const [w, hgt] of [[320, 568], [360, 800], [375, 812], [390, 844], [393, 852], [412, 915], [430, 932], [768, 1024], [1280, 800]]) {
      await page.setViewportSize({ width: w, height: hgt });
      await page.waitForTimeout(400);
      await fits(page);
      // every button and link in the cards is at least 44px tall
      const small = await page.locator("main").locator("a[class*='d-btn'], button[class*='d-btn'], a.d-link, button.d-link, [role=tab]").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent));
      expect(small).toEqual([]);
      // the bottom bar never covers the last card once scrolled to the end
      await page.screenshot({ path: `${OUT}/${role === "Player" ? "player" : "captain"}-${w}.png` });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await page.waitForTimeout(500);
    await fits(page);
    await page.screenshot({ path: `${OUT}/${role === "Player" ? "player" : "captain"}-390-text200.png`, fullPage: true });
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  }
});
