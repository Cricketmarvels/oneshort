/**
 * Rankings ("Premium Sports Editorial"): the viewer's own card, category pills, the area control, the top-three
 * podium and one compact ranked list. Ranks and ratings are the server's; search and filters never renumber anyone;
 * captains invite from a row. Synthetic accounts in a quiet corner of the map; nothing real is sent.
 * Candidate screenshots go to e2e/out/leaderboard/. Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import fs from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
test.describe.configure({ mode: "serial" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const OUT = "e2e/out/leaderboard";
type U = { email: string; id: string; name: string; h: { Authorization: string } };
/* eslint-disable @typescript-eslint/no-explicit-any */
const base = { lat: 2 + Math.random() * 10, lng: 50 + Math.random() * 10 };   // a random empty spot, far from every other test
const stamp = Date.now().toString(36).slice(-4);

async function newUser(request: APIRequestContext, name: string, role: string, i = 0): Promise<U> {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1992-03-03", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 150", lat: base.lat + i * 0.01, lng: base.lng } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  const id = (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id;
  return { email, id, name, h };
}
const bat = (runs: number, sr: number, m: number) => ({ role: "batsman", matches: m, years_playing: Math.max(1, Math.round(m / 12)), batting: { best_runs: runs, best_balls: Math.round((runs * 100) / sr), strike_rate: sr, fours: m * 2, sixes: Math.round(m / 2) } });
const bowl = (w: number, eco: number, m: number) => ({ role: "bowler", matches: m, years_playing: Math.max(1, Math.round(m / 12)), bowling: { best_wickets: w, best_runs: 18, economy: eco, wickets: Math.round(m * 1.2) } });
const career = async (request: APIRequestContext, u: U, data: unknown) => expect((await request.put(`${API}/players/me/career`, { headers: u.h, data })).ok()).toBe(true);

const KEPT = JSON.stringify({ category: "overall", chosen: { where: { kind: "near", km: 20 }, role: "" }, list: null });
async function openRankings(page: Page, email: string, kept: string | null = KEPT) {
  await page.goto("/login");
  await page.evaluate((k) => { localStorage.setItem("oneshort.installSnooze", String(Date.now() + 9e9)); if (k) sessionStorage.setItem("oneshort.rankings", k); else sessionStorage.removeItem("oneshort.rankings"); }, kept);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/players");
  await expect(page.getByRole("heading", { level: 1, name: "Rankings" })).toBeVisible();
  await expect(page.getByTestId("board-summary")).toBeVisible({ timeout: 20_000 });
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
const list = (page: Page) => page.getByRole("region", { name: "Not yet verified" });
const podium = (page: Page) => page.getByRole("region", { name: "Top three" });

let me: U, player: U, strong: U, twin: U, bowler: U, mid: U, low: U, long: U;
test.beforeAll(async ({ request }) => {
  strong = await newUser(request, `Ishaan Topper ${stamp}`, "batsman", 1); await career(request, strong, bat(96, 148, 85));
  twin = await newUser(request, `Twin Topper ${stamp}`, "batsman", 2); await career(request, twin, bat(96, 148, 85));   // identical answers: an equal score
  bowler = await newUser(request, `Dhruv Bowler ${stamp}`, "bowler", 3); await career(request, bowler, bowl(5, 5.9, 80));
  mid = await newUser(request, `Pranav Middle ${stamp}`, "batsman", 4); await career(request, mid, bat(60, 120, 50));
  long = await newUser(request, `Venkataraghavan Subramaniam-Iyer Chandrasekharan ${stamp}`, "bowler", 5); await career(request, long, bowl(3, 7.2, 36));
  low = await newUser(request, `Kuldeep Lower ${stamp}`, "batsman", 6); await career(request, low, bat(31, 98, 20));
  me = await newUser(request, `Arjun Viewer ${stamp}`, "batsman", 0); await career(request, me, bat(18, 82, 8));
  expect((await request.post(`${API}/captains/me/enable`, { headers: me.h })).ok()).toBe(true);
  const up = await request.post(`${API}/uploads/images`, { headers: strong.h, multipart: { purpose: "profile", file: { name: "p.jpg", mimeType: "image/jpeg", buffer: fs.readFileSync("public/images/bowler.jpg") } } });
  expect(up.ok(), await up.text()).toBe(true);
  expect((await request.put(`${API}/users/me`, { headers: strong.h, data: { profile_image: (await up.json()).data.url } })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: me.h, data: { team_name: `Viewer XI ${stamp}`, location: base, area: "Sector 150", city: "Noida", category: "friendly" } });
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + 4 * 86_400_000));
  const m = await request.post(`${API}/matches`, { headers: me.h, data: { team_id: (await t.json()).data.id, title: `Rank invite ${stamp}`, venue: { name: "Sector 150 Sports Ground", address: "Sector 150", area: "Sector 150", city: "Noida" }, location: base, start_at: `${day}T07:15:00+05:30`, end_at: `${day}T10:45:00+05:30`, timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 11, required_roles: {}, estimated_expenses_paise: 715000, default_contribution_type: "payee", captain_plays: true, publish: true, open_to_outside: false } });
  expect(m.ok(), await m.text()).toBe(true);
  player = await newUser(request, `Plain Player ${stamp}`, "batsman", 7);   // no rating, not a captain
  // everyone shares availability for the match day, so an invitation is allowed
  for (const u of [strong, twin, bowler, mid, long, low]) await request.post(`${API}/availability`, { headers: u.h, data: { start_at: `${day}T06:00:00+05:30`, end_at: `${day}T12:00:00+05:30`, status: "available", max_travel_km: 50, location: base, location_label: "Sector 150" } });
});

test("own card, podium and list: real ranks, equal ratings kept apart, the viewer highlighted", async ({ page }) => {
  await openRankings(page, me.email);
  // the viewer's own standing, never invented
  const card = page.getByRole("button", { name: /^Your rating: / });
  await expect(card).toContainText(me.name);
  await expect(card).toContainText("Rank 7 of 7 · Self-rated");
  await expect(card).toContainText("/ 10");
  await expect(page.getByTestId("board-summary")).toHaveText("7 self-rated players · No verified matches");
  // podium: second, first, third from left to right; two equal ratings hold different places
  const top = podium(page).getByRole("button");
  await expect(top).toHaveCount(3);
  const names = await top.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!));
  expect(names.map((n) => n.match(/^Number (\d)/)![1])).toEqual(["2", "1", "3"]);
  const toppers = names.filter((n) => /Topper/.test(n));
  expect(toppers).toHaveLength(2);
  expect(new Set(toppers.map((n) => n.split(", ").pop()))).toHaveProperty("size", 1);   // same figure shown
  const x = await top.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left));
  expect(x[0]).toBeLessThan(x[1]!); expect(x[1]).toBeLessThan(x[2]!);
  // a real photograph where one was uploaded, initials elsewhere
  await expect(podium(page).getByTestId("player-photo")).toHaveCount(1);
  expect(await podium(page).getByTestId("player-photo").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0 && getComputedStyle(i).objectFit === "cover")).toBe(true);
  await expect(podium(page).getByTestId("player-initials")).toHaveCount(2);
  // the list starts at 4 (podium players are not repeated) and keeps the server's numbers
  const rows = list(page).getByRole("listitem");
  await expect(rows).toHaveCount(4);
  expect(await rows.evaluateAll((els) => els.map((e) => e.querySelector("span")!.textContent))).toEqual(["4", "5", "6", "7"]);
  await expect(list(page)).toContainText("Rating / 10");
  await expect(list(page)).not.toContainText("of 10");
  // the viewer's row: marked, labelled, no invite button
  const mine = list(page).locator("li[data-me]");
  await expect(mine).toHaveCount(1);
  await expect(mine).toContainText(`${me.name} (You)`);
  await expect(mine).toContainText("Self-rated");
  await expect(mine.getByRole("button", { name: /^Invite / })).toHaveCount(0);
  await expect(list(page).getByRole("button", { name: /^Invite / })).toHaveCount(3);
  // a very long name is cut with an ellipsis, not pushed off the screen
  await fits(page);
  const rating = await list(page).locator("li").nth(1).evaluate((li) => { const b = li.querySelector("button")!.getBoundingClientRect(); return b.right <= window.innerWidth; });
  expect(rating).toBe(true);
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/overall-390.png`, fullPage: true });
});

test("categories: pills switch the board, arrow keys work, Rising says what it needs", async ({ page }) => {
  await openRankings(page, me.email);
  const tab = (n: string) => page.getByRole("tab", { name: n, exact: true });
  await expect(page.getByRole("tablist", { name: "Category" }).getByRole("tab")).toHaveText(["Overall", "Batting", "Bowling", "All-round", "Rising"]);
  await expect(tab("Overall")).toHaveAttribute("aria-selected", "true");
  const asked = page.waitForRequest((r) => r.url().includes("/players/leaderboard") && r.url().includes("category=batting"));
  await tab("Batting").click();
  await asked;
  await expect(tab("Batting")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("board-summary")).toContainText(/\d self-rated players?/);
  await expect(page.locator("main")).not.toContainText(bowler.name);   // a bowler has no batting number
  await expect(page.locator("main")).toContainText("20 km");            // the area stays as chosen
  await tab("Batting").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab("Bowling")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("main")).toContainText(bowler.name, { timeout: 15_000 });
  await tab("Rising").click();
  await expect(page.getByText("No rising players here yet")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: /^Your rating: / })).toHaveCount(0);   // no rank is made up for a list the viewer is not on
  await expect(page.getByText("You're not on this list")).toBeVisible();
  await expect(tab("Rising")).toBeInViewport();
  await page.getByRole("button", { name: "See overall" }).first().click();
  await expect(tab("Overall")).toHaveAttribute("aria-selected", "true");
  await expect(podium(page)).toBeVisible({ timeout: 15_000 });
});

test("filters: role, count, empty result with a way out, reset", async ({ page }) => {
  await openRankings(page, me.email);
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Area and filters" });
  await expect(sheet.getByRole("radiogroup", { name: "Distance" }).getByRole("button")).toHaveText(["5 km", "10 km", "20 km", "50 km"]);
  await sheet.getByRole("button", { name: "Bowlers" }).click();
  await sheet.getByRole("button", { name: "Apply filters" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("filter-count")).toBeVisible();
  await expect(page.locator("main")).toContainText(bowler.name, { timeout: 15_000 });
  await expect(page.locator("main")).not.toContainText(mid.name);
  // keepers within the area: nobody. The page says so and offers a wider area; no made-up rows
  await page.getByRole("button", { name: /^Filters/ }).click();
  await sheet.getByRole("button", { name: "Keepers" }).click();
  await sheet.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText("No ranked players nearby")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("listitem")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Expand search radius" })).toBeVisible();
  await page.getByRole("button", { name: /^Filters/ }).click();
  await sheet.getByRole("button", { name: "Reset filters" }).click();
  await expect(page.getByTestId("filter-count")).toHaveCount(0);
});

test("search finds a player on the list without changing their rank", async ({ page }) => {
  await openRankings(page, me.email);
  await page.getByRole("button", { name: "Search players" }).click();
  const box = page.getByLabel("Search players by name");
  await box.fill("kuldeep");
  const rows = list(page).getByRole("listitem");
  await expect(rows).toHaveCount(1, { timeout: 10_000 });
  await expect(rows.first()).toContainText(low.name);
  expect(await rows.first().evaluate((e) => e.querySelector("span")!.textContent)).toBe("6");   // still sixth, not first
  await expect(podium(page)).toHaveCount(0);
  await box.fill("zzzz-nobody");
  await expect(page.getByText(/No one called “zzzz-nobody” on this list/)).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(box).toHaveValue("");
  await page.getByRole("button", { name: "Close search" }).click();
  await expect(podium(page)).toBeVisible();
});

test("How ratings work opens as a sheet and calls self-rated what it is", async ({ page }) => {
  await openRankings(page, me.email);
  await page.getByRole("button", { name: "How ratings work" }).click();
  const sheet = page.getByRole("dialog", { name: "How ratings work" });
  for (const h of ["One rating out of 10", "Self-rated", "Verified", "Equal ratings", "Area", "When it changes"]) await expect(sheet.getByText(h, { exact: true })).toBeVisible();
  await expect(sheet).toContainText("It is an estimate, not match performance.");
  await sheet.getByRole("button", { name: "Read the full guide" }).click();
  await expect(page).toHaveURL(/\/about-ratings$/);
});

test("a captain invites from a row through the existing invite sheet; a second invite is refused, not doubled", async ({ page, request }) => {
  await openRankings(page, me.email);
  const row = list(page).getByRole("listitem").filter({ hasText: mid.name });
  await row.getByRole("button", { name: `Invite ${mid.name}` }).click();
  const sheet = page.getByRole("dialog", { name: "Invite to a match" });
  await expect(sheet).toContainText(mid.name);
  await sheet.getByRole("radio").first().click().catch(async () => { await sheet.getByText(`Rank invite ${stamp}`).click(); });
  const sent = page.waitForResponse((r) => r.request().method() === "POST" && /\/matches\/[^/]+\/invitations$/.test(r.url()));
  await sheet.getByRole("button", { name: "Send invitation" }).click();
  const body = await (await sent).json();
  expect(body.data[0].ok).toBe(true);
  // the server refuses the same invitation twice
  const matches = (await (await request.get(`${API}/matches`, { headers: me.h, params: { role: "captain", when: "upcoming" } })).json()).data as Array<{ id: string }>;
  const again = await (await request.post(`${API}/matches/${matches[0]!.id}/invitations`, { headers: me.h, data: { invites: [{ player_id: mid.id, contribution_type: "payee" }] } })).json();
  expect(again.data[0].ok).toBe(false);
  // nobody can invite themselves, and a plain player cannot invite at all
  const self = await (await request.post(`${API}/matches/${matches[0]!.id}/invitations`, { headers: me.h, data: { invites: [{ player_id: me.id, contribution_type: "payee" }] } })).json();
  expect(self.data?.[0]?.ok ?? false).toBe(false);
  const denied = await request.post(`${API}/matches/${matches[0]!.id}/invitations`, { headers: player.h, data: { invites: [{ player_id: low.id, contribution_type: "payee" }] } });
  expect(denied.status()).toBeGreaterThanOrEqual(400);
});

test("a player who is not a captain sees no invite buttons, and one with no rating is pointed to the assessment", async ({ page }) => {
  await openRankings(page, player.email);
  await expect(podium(page)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Invite / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Your rating: / })).toHaveCount(0);
  await expect(page.getByText("Discover your cricket rating")).toBeVisible();
  await page.getByRole("button", { name: "Complete your assessment" }).click();
  await expect(page).toHaveURL(/\/career/);
});

test("fewer than three players: no podium; a broken photo falls back to initials; a failed load can be retried", async ({ page }) => {
  let mode: "two" | "one" | "fail" | "ok" = "two";
  await page.route("**/api/v1/players/leaderboard*", async (route) => {
    if (mode === "fail") return route.abort("internetdisconnected");
    const res = await route.fetch(); const j = await res.json();
    if (mode === "two" || mode === "one") { j.estimated = j.estimated.slice(0, mode === "two" ? 2 : 1).map((e: any) => ({ ...e, user: { ...e.user, profile_image: "/media/missing-photo.jpg" } })); j.estimated_total = j.estimated.length; j.estimated_me = null; }
    await route.fulfill({ response: res, json: j });
  });
  await openRankings(page, me.email);
  await expect(podium(page)).toHaveCount(0);
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  expect(await list(page).getByRole("listitem").evaluateAll((els) => els.map((e) => e.querySelector("span")!.textContent))).toEqual(["1", "2"]);
  await expect(list(page).getByTestId("player-initials")).toHaveCount(2, { timeout: 15_000 });   // the photo link is dead
  mode = "one";
  await page.getByRole("tab", { name: "Batting", exact: true }).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(1, { timeout: 15_000 });
  await expect(podium(page)).toHaveCount(0);
  mode = "fail";
  await page.getByRole("tab", { name: "Bowling", exact: true }).click();
  await page.reload();
  await expect(page.getByText("Couldn't load the rankings")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("listitem")).toHaveCount(0);
  mode = "ok";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("board-summary")).toBeVisible({ timeout: 20_000 });
});

test("long lists load more in the server's order; newer answers win over slow older ones", async ({ page }) => {
  let slowBatting = false;
  await page.route("**/api/v1/players/leaderboard*", async (route) => {
    const url = new URL(route.request().url());
    if (slowBatting) { if (url.searchParams.get("category") === "batting") await new Promise((r) => setTimeout(r, 2500)); return route.continue(); }
    const res = await route.fetch(); const j = await res.json();
    await route.fulfill({ response: res, json: (url.searchParams.get("page") ?? "1") === "1" ? { ...j, estimated_total: 120 } : j });
  });
  await openRankings(page, me.email);
  const more = page.getByRole("button", { name: /^Show more players \(7 of 120\)$/ });
  await expect(more).toBeVisible();
  const next = page.waitForRequest((r) => r.url().includes("/players/leaderboard") && new URL(r.url()).searchParams.get("page") === "2" && new URL(r.url()).searchParams.get("page_size") === "50");
  await more.click();
  await next;
  await expect(list(page).getByRole("listitem")).toHaveCount(4);   // page two was empty: nothing repeated
  // a slow Batting answer must not replace the Bowling board asked for after it
  slowBatting = true;
  await page.getByRole("tab", { name: "Batting", exact: true }).click();
  await page.getByRole("tab", { name: "Bowling", exact: true }).click();
  await expect(page.locator("main")).toContainText(bowler.name, { timeout: 15_000 });
  await page.waitForTimeout(3200);
  await expect(page.getByRole("tab", { name: "Bowling", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("main")).toContainText(bowler.name);
});

test("the category and place in the list survive a visit to a profile and back", async ({ page }) => {
  await openRankings(page, me.email);
  await page.getByRole("tab", { name: "Batting", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Batting", exact: true })).toHaveAttribute("aria-selected", "true");
  await list(page).getByRole("listitem").first().getByRole("button").first().click();
  await expect(page).toHaveURL(/\/player\/[a-f0-9]{24}$/);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Rankings" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Batting", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("main")).toContainText("20 km");
});

test("320px to desktop and 200% text: nothing wider than the screen, last row clear of the bottom bar, targets big enough", async ({ page }) => {
  await openRankings(page, me.email);
  fs.mkdirSync(OUT, { recursive: true });
  for (const [w, h] of [[320, 568], [360, 800], [375, 812], [390, 844], [393, 852], [412, 915], [430, 932], [768, 1024], [1280, 800]]) {
    await page.setViewportSize({ width: w!, height: h! });
    await page.waitForTimeout(400);
    await fits(page);
    // rating figures and invite buttons stay inside their row and do not overlap
    const bad = await list(page).getByRole("listitem").evaluateAll((els) => els.filter((li) => { const b = [...li.querySelectorAll(":scope > button")].map((x) => x.getBoundingClientRect()); const r = li.getBoundingClientRect(); return b.some((x) => x.right > r.right + 0.5) || (b.length === 2 && b[0]!.right > b[1]!.left + 0.5); }).length);
    expect(bad).toBe(0);
    const small = await page.locator("main").locator("[role=tab], li > button, header button").evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.height < 35.5 || (e.matches("header button, li > button[aria-label^=Invite]") && (r.height < 43.5 || r.width < 43.5)); }).map((e) => e.textContent || e.getAttribute("aria-label")));
    expect(small).toEqual([]);
    // scrolled to the end, the last row sits above the bottom bar
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(250);
    const clear = await page.evaluate(() => { const rows = document.querySelectorAll("main li"); const last = rows[rows.length - 1]!.getBoundingClientRect(); const nav = document.querySelector("nav[aria-label=Main]")!.getBoundingClientRect(); return last.bottom <= nav.top + 0.5; });
    expect(clear).toBe(true);
    await page.screenshot({ path: `${OUT}/list-${w}.png` });
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.waitForTimeout(500);
  await fits(page);
  await page.screenshot({ path: `${OUT}/overall-390-text200.png`, fullPage: true });
});
