/**
 * The two home screens. Both start with one full-width "Find a player" card; below it Captain shows
 * Next match | Quick start and a Match fees row, Player shows Next game | Open games and a You owe row.
 * The captain's fees are what players owe the captain; the player's are what the player owes. Nothing is cut off
 * from 320px to desktop, unknown figures are never guessed, and opening home changes nothing on the server.
 * Synthetic accounts and intercepted responses only. Candidate screenshots go to e2e/out/dashboards/.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const OUT = "e2e/out/dashboards";
type U = { email: string; h: { Authorization: string } };

async function newUser(request: APIRequestContext, name: string, captain = false): Promise<U> {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1992-03-03", email, password: PW, confirm_password: PW, playing_roles: ["all_rounder"], home_area: { city: "Noida", locality: null, lat: 14 + Math.random() * 3, lng: 63 + Math.random() * 3 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  if (captain) expect((await request.post(`${API}/captains/me/enable`, { headers: h })).ok()).toBe(true);
  return { email, h };
}

async function signIn(page: Page, email: string) {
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

/** Answer one API read with the real response, changed by `edit`. */
const patch = (page: Page, path: string, edit: (data: any) => any, delay = 0) =>   // eslint-disable-line @typescript-eslint/no-explicit-any
  page.route(`**/api/v1${path}`, async (route: Route) => {
    const res = await route.fetch();
    const json = await res.json();
    if (delay) await new Promise((r) => setTimeout(r, delay));
    await route.fulfill({ response: res, json: { ...json, data: edit(json.data) } });
  });

const cards = (page: Page) => page.locator("main [data-home-card]");
const card = (page: Page, label: string) => cards(page).filter({ hasText: label });
const settle = async (page: Page) => { await expect(page.locator("main [data-home-card][aria-busy]")).toHaveCount(0, { timeout: 15_000 }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(700); };

/** The shape both dashboards share: one first card, two halves side by side with level footers, one wide row. */
async function shape(page: Page, labels: [string, string, string]) {
  await expect(cards(page)).toHaveCount(4);
  await expect(page.locator("main [data-home-card='find-player']")).toHaveCount(1);
  const kinds = await cards(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.homeCard));
  expect(kinds).toEqual(["find-player", "stat", "stat", "wide"]);
  for (const [i, l] of labels.entries()) await expect(cards(page).nth(i + 1)).toContainText(l, { ignoreCase: true });
  const box = await cards(page).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), w: Math.round(r.width), y: Math.round(r.top), h: Math.round(r.height) }; }));
  const vw = page.viewportSize()!.width;
  if (box[1].y === box[2].y) {   // two columns
    expect(box[1].h).toBe(box[2].h);
    expect(Math.abs(box[1].w - box[2].w)).toBeLessThanOrEqual(1);
    const foot = await page.locator("main [data-home-card='stat'] .border-t").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(foot[0]).toBe(foot[1]);
  }
  expect(box[0].w).toBe(box[3].w);                                   // first card and fee row span the full width
  expect(Math.abs(box[0].x - (vw - box[0].x - box[0].w))).toBeLessThanOrEqual(1);   // same gutter both sides
  expect(box[0].y).toBeLessThan(box[1].y);
  // nothing cut off, nothing wider than the screen
  const cut = await cards(page).evaluateAll((els) => els.flatMap((e) => [...e.querySelectorAll("span")].filter((s) => s.scrollWidth > s.clientWidth + 1 || getComputedStyle(s).textOverflow === "ellipsis").map((s) => s.textContent)));
  expect(cut).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  return box;
}

test("Captain hub: Find a player first, then Next match | Quick start, then Match fees", async ({ page, request }) => {
  const cap = await newUser(request, "Meera Captain", true);
  // pending fees: six players owe this captain ₹6,573 (intercepted; no fee is created)
  await patch(page, "/settlements/collect", () => [{ match_id: "m1", title: "Sunday T20", outstanding_paise: 657_300, pending_count: 6, stage: "collecting" }]);
  const writes: string[] = [];
  page.on("request", (r) => { if (r.method() !== "GET" && /\/api\/v1\/(invitations|matches|settlements|availability|one-short|payments|teams)/.test(r.url())) writes.push(`${r.method()} ${r.url()}`); });
  await signIn(page, cap.email);
  await expect(page.getByRole("tab", { name: "Captain hub" })).toHaveAttribute("aria-selected", "true");
  await settle(page);
  await shape(page, ["Next match", "Quick start", "Match fees"]);

  const find = page.getByRole("link", { name: "Find a player: Available players within 5–20 km" });
  await expect(find).toContainText("One Short?", { ignoreCase: true });
  await expect(find.getByRole("heading", { level: 2, name: "Find a player" })).toBeVisible();
  await expect(page.getByText("Near you", { exact: true })).toHaveCount(0);            // the old tile is gone
  await expect(card(page, "Next match")).toContainText("No fixtures");
  await expect(card(page, "Next match")).toContainText("Nothing on your calendar yet");
  await expect(card(page, "Quick start")).toContainText("New match");
  await expect(card(page, "Quick start")).toContainText("Create it and share the invite link");
  await expect(card(page, "Match fees")).toContainText("₹6,573");
  await expect(card(page, "Match fees")).toContainText("6 players yet to pay");
  await expect(page.locator("main")).not.toContainText("You owe");
  // the name, then the first card, with nothing between them
  const nameBottom = await page.getByRole("heading", { level: 1 }).evaluate((e) => e.getBoundingClientRect().bottom);
  expect((await find.boundingBox())!.y - nameBottom).toBeLessThan(40);
  // the Team poll section follows the fee row
  const poll = page.getByRole("region", { name: "Team poll" });
  expect((await poll.boundingBox())!.y).toBeGreaterThan((await card(page, "Match fees").boundingBox())!.y);
  await page.screenshot({ path: `${OUT}/captain-390.png` });
  await page.screenshot({ path: `${OUT}/captain-390-full.png`, fullPage: true });
  expect(writes, "opening home changed something").toEqual([]);

  for (const [label, action, url] of [["Next match", "All matches", /\/matches$/], ["Quick start", "Create match", /\/match\/new$/], ["Match fees", "Collect fees", /\/payments$/]] as const) {
    await expect(card(page, label)).toContainText(action);
    await card(page, label).click();
    await expect(page).toHaveURL(url);
    await page.goBack();
    await expect(page.getByRole("tab", { name: "Captain hub" })).toHaveAttribute("aria-selected", "true");
  }
  // keyboard: the first card takes focus and Enter opens the search; Back returns to the same role
  await find.focus();
  await expect(find).toBeFocused();
  await page.keyboard.press("Enter");
  // the test stack has "One Short?" switched on, so a captain lands on it (type the request), not the day search
  await expect(page).toHaveURL(/\/match\/players\?way=one-short$/);
  await expect(page.getByText("One Short?").first()).toBeVisible();
  await expect(page.getByText("Find manually")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Captain hub" })).toHaveAttribute("aria-selected", "true");
  await expect(poll.getByRole("button").first()).toBeVisible();
});

test("Captain hub with a fixture and settled fees: the first card names the short squad", async ({ page, request }) => {
  const cap = await newUser(request, "Nikhil Captain", true);
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Dash XI ${Date.now() % 1_000_000}`, location: { lat: 15.1, lng: 64.2 }, area: "Sector 150", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: cap.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const start = new Date(Date.now() + 3 * 86_400_000); start.setUTCHours(2, 0, 0, 0);
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: {
    team_id: teamId, title: "Dashboard T20", description: null, venue: { name: "Riverside Ground With A Rather Long Name", address: "Expressway", area: "Sector 150", city: "Noida" }, location: { lat: 15.1, lng: 64.2 },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 11,
    required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 }, estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;
  await signIn(page, cap.email);
  await settle(page);
  await shape(page, ["Next match", "Quick start", "Match fees"]);
  await expect(card(page, "Next match")).not.toContainText("No fixtures");
  await expect(card(page, "Next match")).toContainText("Riverside Ground With A Rather Long Name");
  await expect(card(page, "Next match")).toContainText("Open match");
  await expect(card(page, "Match fees")).toContainText("Settled");
  await expect(card(page, "Match fees")).not.toContainText("₹");
  const find = page.getByRole("link", { name: /^Find a player: 10 short · players needed for / });
  await page.screenshot({ path: `${OUT}/captain-390-fixture.png` });
  await find.click();
  await expect(page).toHaveURL(new RegExp(`/match/${matchId}/players(\\?way=one-short)?$`));   // the match's own search; on "One Short?" when the site has it on
  await page.goBack();
  await card(page, "Next match").click();
  await expect(page).toHaveURL(new RegExp(`/match/${matchId}$`));
});

test("Player: Find a player first, then Next game | Open games, then You owe", async ({ page, request }) => {
  const p = await newUser(request, "Ravi Player");
  await patch(page, "/home", (d) => ({ ...d, city: "Noida", locality: null, upcoming: [], rating_card: { ...d.rating_card, overall: 4.4 } }));
  await patch(page, "/discovery/teams", () => []);   // the sample: no open games nearby, whatever other tests left behind
  const writes: string[] = [];
  page.on("request", (r) => { if (r.method() !== "GET" && /\/api\/v1\/(invitations|matches|settlements|availability|one-short|payments|captains)/.test(r.url())) writes.push(`${r.method()} ${r.url()}`); });
  await signIn(page, p.email);
  await settle(page);
  await shape(page, ["Next game", "Open games", "You owe"]);
  await expect(page.getByRole("tab", { name: "Player" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ravi.");
  await expect(page.getByText("Playing in Noida · rated 4.4 / 10")).toBeVisible();
  const find = page.getByRole("link", { name: "Find a player: Available players within 5–20 km" });
  await expect(find).toBeVisible();
  await expect(page.getByText("Near you", { exact: true })).toHaveCount(0);
  await expect(card(page, "Next game")).toContainText("No fixtures");
  await expect(card(page, "Next game")).toContainText("Join an open game near you");
  await expect(card(page, "Open games")).toContainText("0 nearby");
  await expect(card(page, "Open games")).toContainText("Share when you can play");
  await expect(card(page, "You owe")).toContainText("₹0");
  await expect(card(page, "You owe")).toContainText("All paid up");
  await expect(page.locator("main")).not.toContainText(/Match fees|Quick start|\bNone\b|—/);
  const near = page.getByRole("heading", { name: "Games near you" });
  expect((await near.boundingBox())!.y).toBeGreaterThan((await card(page, "You owe").boundingBox())!.y);
  await page.screenshot({ path: `${OUT}/player-390.png` });
  await page.screenshot({ path: `${OUT}/player-390-full.png`, fullPage: true });
  expect(writes, "opening home changed something").toEqual([]);

  for (const [label, action, url] of [["Next game", "Find a game", /\/quick-match$/], ["Open games", "Set availability", /\/availability$/], ["You owe", "My fees", /\/payments$/]] as const) {
    await expect(card(page, label)).toContainText(action);
    await card(page, label).click();
    await expect(page).toHaveURL(url);
    await page.goBack();
    await expect(page.getByRole("tab", { name: "Player" })).toHaveAttribute("aria-selected", "true");
  }
  await near.locator("..").getByRole("button", { name: "All" }).click();
  await expect(page).toHaveURL(/\/matches$/);
  await page.goBack();
  await find.click();
  await expect(page).toHaveURL(/\/find-players$/);
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Player" })).toHaveAttribute("aria-selected", "true");   // still a player: no captain tools switched on
  expect((await (await request.get(`${API}/users/me`, { headers: p.h })).json()).data.roles).not.toContain("captain");
});

test("Player: missing rating, a large debt, an open game, and figures that are not guessed while loading", async ({ page, request }) => {
  const host = await newUser(request, "Omar Host", true);
  const p = await newUser(request, "Bartholomew-Maximilian Venkataraghavan");
  // an open game beside the player, run by someone else
  const me = (await (await request.get(`${API}/players/me`, { headers: p.h })).json()).data;
  const at = me.home_location ?? me.location ?? { lat: 15.5, lng: 64.5 };
  const t = await request.post(`${API}/teams`, { headers: host.h, data: { team_name: `Open XI ${Date.now() % 1_000_000}`, location: at, area: "Sector 150", city: "Noida", category: "friendly" } });
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: host.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const start = new Date(Date.now() + 2 * 86_400_000); start.setUTCHours(2, 0, 0, 0);
  const m = await request.post(`${API}/matches`, { headers: host.h, data: {
    team_id: teamId, title: "Open T20", description: null, venue: { name: "Open Ground", address: "Expressway", area: "Sector 150", city: "Noida" }, location: at,
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 11,
    required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 }, estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);

  await patch(page, "/home", (d) => ({ ...d, city: "Noida", locality: null, rating_card: { ...d.rating_card, overall: null } }));
  await patch(page, "/settlements/me/spend*", (d) => ({ ...d, owed_paise: 12_345_678_00 }), 2500);   // slow, and large
  await signIn(page, p.email);
  // while the amount is unknown: no "₹0", no "All paid up"
  const owe = card(page, "You owe");
  await expect(owe).toHaveAttribute("aria-busy", "true");
  await expect(owe).not.toContainText(/₹|All paid up/);
  await settle(page);
  await expect(owe).toContainText("₹1,23,45,678");
  await expect(owe).toContainText("Pay by cash or UPI");
  await expect(owe).not.toContainText("All paid up");
  await expect(page.getByText("Playing in Noida", { exact: true })).toBeVisible();   // no rating: nothing shown, not "0"
  await expect(page.locator("main")).not.toContainText(/rated/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bartholomew-Maximilian.");
  await shape(page, ["Next game", "Open games", "You owe"]);
  const open = card(page, "Open games");
  if (await open.getByText(/[1-9]\d* nearby/).count()) { await expect(open).toContainText("Teams looking for players"); await expect(open).toContainText("Browse games"); }
  else await expect(open).toContainText("Set availability");
  await page.screenshot({ path: `${OUT}/player-390-long.png` });
});

test("a figure that fails to load says so, and is not shown as zero", async ({ page, request }) => {
  const p = await newUser(request, "Sana Player");
  await page.route("**/api/v1/settlements/me/spend*", (r) => r.abort("internetdisconnected"));
  await signIn(page, p.email);
  const owe = card(page, "You owe");
  await expect(owe).toContainText("Not loaded", { timeout: 30_000 });
  await expect(owe).not.toContainText(/₹|All paid up/);
  await expect(owe).toContainText("My fees");
  await expect(card(page, "Next game")).toContainText("No fixtures");   // the rest of home still works
});

test("fast role switching with slow answers never mixes the two sides", async ({ page, request }) => {
  const cap = await newUser(request, "Tara Captain", true);
  await patch(page, "/settlements/collect", () => [{ match_id: "m1", title: "Sunday T20", outstanding_paise: 480_000, pending_count: 3, stage: "collecting" }], 1200);
  await patch(page, "/settlements/me/spend*", (d) => ({ ...d, owed_paise: 25_000 }), 1500);
  await patch(page, "/home", (d) => ({ ...d, rating_card: { ...d.rating_card, overall: 6.2 } }), 900);
  await signIn(page, cap.email);
  const tab = (n: string) => page.getByRole("tab", { name: n, exact: true });
  for (const n of ["Player", "Captain hub", "Player", "Captain hub", "Player", "Captain hub"]) await tab(n).click();
  await expect(tab("Captain hub")).toHaveAttribute("aria-selected", "true");
  await settle(page);
  await expect(card(page, "Match fees")).toContainText("₹4,800");
  await expect(card(page, "Match fees")).toContainText("3 players yet to pay");
  await expect(page.locator("main")).not.toContainText(/You owe|₹250|rated/);
  await expect(page.getByRole("link", { name: "Teams", exact: true })).toBeVisible();
  await tab("Player").click();
  await settle(page);
  await expect(tab("Player")).toHaveAttribute("aria-selected", "true");
  await expect(card(page, "You owe")).toContainText("₹250");
  await expect(page.getByText(/rated 6\.2 \/ 10/)).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/Match fees|₹4,800|Quick start/);
  await expect(page.getByRole("link", { name: "Teams", exact: true })).toHaveCount(0);
  await expect(cards(page)).toHaveCount(4);
});

test("both screens at 320, 390, 430 and desktop, at 200% text, in Cormorant Garamond", async ({ page, request }) => {
  const cap = await newUser(request, "Uma Captain", true);
  await patch(page, "/settlements/collect", () => [{ match_id: "m1", title: "Sunday T20", outstanding_paise: 98_76_543_00, pending_count: 14, stage: "collecting" }]);
  await signIn(page, cap.email);
  for (const [role, labels] of [["Captain hub", ["Next match", "Quick start", "Match fees"]], ["Player", ["Next game", "Open games", "You owe"]]] as const) {
    await page.getByRole("tab", { name: role, exact: true }).click();
    for (const w of [320, 390, 430, 1280]) {
      await page.setViewportSize({ width: w, height: w > 500 ? 900 : 844 });
      await settle(page);
      const box = await shape(page, [...labels] as [string, string, string]);
      if (w < 500) { const g = box[0].x; expect(g).toBeGreaterThanOrEqual(14); expect(g).toBeLessThanOrEqual(16); expect(box[0].h).toBeGreaterThanOrEqual(170); expect(box[0].h).toBeLessThanOrEqual(215); }
      else expect(box[0].w).toBeLessThan(700);   // desktop keeps the app's content width
      // touch targets
      for (const h of await cards(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: `${OUT}/${role === "Player" ? "player" : "captain"}-${w}.png` });
    }
    // every piece of text in the cards, the name and the switch is set in the loaded Cormorant Garamond
    const fonts = await page.evaluate(() => {
      const els = [...document.querySelectorAll("main [data-home-card] span, main h1, main .kicker, [role=tab], main [data-home-card]")].filter((e) => !e.classList.contains("material-symbols-rounded"));
      return { families: [...new Set(els.map((e) => getComputedStyle(e).fontFamily.split(",")[0].replace(/"/g, "").trim()))], loaded: [["400 16px", "Available players"], ["500 28px", "No fixtures"], ["600 18px", "Find a player"], ["500 28px", "₹"]].map(([f, t]) => document.fonts.check(`${f} "Cormorant Garamond"`, t)) };
    });
    expect(fonts.families).toEqual(["Cormorant Garamond"]);
    expect(fonts.loaded).toEqual([true, true, true, true]);   // the last is the rupee sign, at the weight the amounts use
    // 200% text on a phone: cards stack if they must, nothing is clipped, no sideways scroll
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await settle(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    const cut = await cards(page).evaluateAll((els) => els.flatMap((e) => [...e.querySelectorAll("span")].filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent)));
    expect(cut).toEqual([]);
    await page.screenshot({ path: `${OUT}/${role === "Player" ? "player" : "captain"}-390-text200.png`, fullPage: true });
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  }
});
