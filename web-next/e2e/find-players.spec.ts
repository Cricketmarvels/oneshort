/**
 * Find players (Auto invite + Browse players), the parts the other specs do not cover: the order of the screen,
 * choosing a match (one, several, none, full, failed to load), what is kept when tabs and matches change, several
 * kinds of player in one request, asking for more than the squad can take, a failed player list, and what the
 * player list gives away. Fictional accounts on the isolated e2e stack only; the message simulator is on.
 * E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
type At = { lat: number; lng: number };
type U = { email: string; h: { Authorization: string }; name: string; id: string };
const spot = (): At => ({ lat: -30 + Math.random() * 20, lng: 85 + Math.random() * 10 });   // a place of its own
function tomorrow7() {
  const ist = new Date(Date.now() + 5.5 * 3_600_000 + 86_400_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 1, 30));
}

async function newUser(request: APIRequestContext, name: string, role: string, at: At): Promise<U> {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 150", lat: at.lat, lng: at.lng } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, h, name, id: (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id };
}
const freeFor = async (request: APIRequestContext, u: U, start: Date, at: At) =>
  expect((await request.post(`${API}/availability`, { headers: u.h, data: { start_at: new Date(start.getTime() - 3_600_000).toISOString(), end_at: new Date(start.getTime() + 4 * 3_600_000).toISOString(), status: "available", max_travel_km: 20, location: at } })).ok()).toBe(true);

async function captain(request: APIRequestContext, name: string) {
  const at = spot();
  const cap = await newUser(request, name, "all_rounder", at);
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Finder XI ${Date.now() % 1_000_000}`, location: at, area: "Sector 150", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: cap.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const match = async (title: string, capacity: number, days = 0) => {
    const start = new Date(tomorrow7().getTime() + days * 86_400_000);
    const m = await request.post(`${API}/matches`, { headers: cap.h, data: {
      team_id: teamId, title, description: null, venue: { name: "Sector 150 Sports Ground", address: "Expressway", area: "Sector 150", city: "Noida" }, location: at,
      start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
      format: "T20", category: "friendly", squad_capacity: capacity, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
      estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
    expect(m.ok(), await m.text()).toBe(true);
    return { id: (await m.json()).data.id as string, start };
  };
  return { cap, at, match };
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
const need = (page: Page) => page.getByRole("textbox", { name: "What do you need?" });
const top = async (page: Page, l: ReturnType<Page["locator"]>) => (await l.boundingBox())!.y;
const invitesFor = async (request: APIRequestContext, cap: U, matchId: string) =>
  ((await (await request.get(`${API}/matches/${matchId}/invitations`, { headers: cap.h })).json()).data as unknown[]).length;

test("the screen is in the approved order, and nothing typed is lost between tabs and matches", async ({ page, request }) => {
  const { cap, match } = await captain(request, "Order Captain");
  const first = await match("Saturday T20", 12);
  const second = await match("Sunday friendly", 14, 1);
  await logIn(page, cap.email);
  await page.goto("/match/players?way=one-short");

  // order: tabs, the question, the box, the role buttons, the match, the two settings, the note, the button
  const parts = [page.getByRole("tablist", { name: "Find players" }), page.getByRole("heading", { name: "What do you need?" }), need(page), page.getByRole("group", { name: "Add players by role" }),
    page.getByRole("heading", { name: "Your match" }), page.getByRole("region", { name: "Selected match" }), page.getByRole("button", { name: "Search within: 10 km. Change" }), page.getByRole("button", { name: "Search for: 30 min. Change" }),
    page.getByText("Check the details before anyone is invited."), page.getByRole("button", { name: "Review request" })];
  const ys: number[] = [];
  for (const l of parts) { await expect(l).toBeVisible(); ys.push(await top(page, l)); }
  expect(ys).toEqual([...ys].sort((a, b) => a - b));
  await expect(page.getByText(/near you|fill your squad/i)).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector("#need-text")!).fontSize)).toMatch(/^(16|17|18)/);   // no zoom on focus on iPhones
  expect(await page.getByRole("button", { name: "Review request" }).evaluate((b) => getComputedStyle(b).position)).not.toMatch(/fixed|sticky/);

  // several matches: the soonest is suggested, and the captain can change it without losing the request
  const card = page.getByRole("region", { name: "Selected match" });
  await expect(card).toContainText("Saturday T20");
  await expect(card).toContainText("1 of 12 joined");
  await expect(card.getByRole("progressbar", { name: "Squad filled" })).toHaveAttribute("aria-valuetext", /1 of 12/);
  await need(page).fill("Need 2 batters and 1 keeper");
  await page.getByRole("button", { name: "Search within: 10 km. Change" }).click();
  await page.getByRole("dialog", { name: "Search within" }).getByRole("radio", { name: "20 km" }).click();
  await page.getByRole("button", { name: "Change", exact: true }).click();
  const choose = page.getByRole("dialog", { name: "Choose a match" });
  await expect(choose).toContainText("11 spots left");
  await choose.getByRole("radio", { name: /Sunday friendly/ }).click();
  await expect(page).toHaveURL(new RegExp(`/match/${second.id}/players`));
  await expect(card).toContainText("Sunday friendly");
  await expect(card).toContainText("13 spots left");
  await expect(need(page)).toHaveValue("Need 2 batters and 1 keeper");
  await expect(page.getByRole("button", { name: "Search within: 20 km. Change" })).toBeVisible();
  const roles = page.getByRole("group", { name: "Add players by role" });
  await expect(roles.getByRole("group", { name: "2 batters" })).toBeVisible();
  await expect(roles.getByRole("group", { name: "1 keeper" })).toBeVisible();

  // a role button adds to the sentence instead of replacing it
  await roles.getByRole("button", { name: "Add a bowler" }).click();
  await expect(need(page)).toHaveValue(/2 batters, 1 keeper and 1 bowler|2 batters and 1 keeper and 1 bowler|2 batters, 1 bowler and 1 keeper/);
  const written = await need(page).inputValue();

  // tabs: the request survives a visit to Browse players, and the filters there survive the way back
  await page.getByRole("tab", { name: "Browse players" }).click();
  await page.getByRole("radio", { name: "Bowlers" }).click();
  await expect(page).toHaveURL(/role=bowler/);
  await page.getByRole("tab", { name: "Auto invite" }).click();
  await expect(need(page)).toHaveValue(written);
  await expect(page.getByRole("button", { name: "Search within: 20 km. Change" })).toBeVisible();
  await page.getByRole("tab", { name: "Browse players" }).click();
  await expect(page.getByRole("radio", { name: "Bowlers" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(/auto invite/i)).toHaveCount(1);   // only the tab: no second Auto invite card in this tab

  // the help sheet
  await page.getByRole("button", { name: "How it works" }).click();
  const help = page.getByRole("dialog", { name: "How it works" });
  await expect(help).toContainText("Tell us who you need. We'll look for suitable players and invite them after you review the request.");
  await expect(help).toContainText("See who's available and choose whom to invite.");
  expect(await invitesFor(request, cap, first.id) + await invitesFor(request, cap, second.id)).toBe(0);
});

test("no match, a full squad and a failed load each say so, and nothing can be started", async ({ page, request }) => {
  const { cap, match } = await captain(request, "Empty Captain");
  await logIn(page, cap.email);
  // matches fail to load: an error with a retry, not a skeleton that never ends and not "no matches"
  await page.route("**/api/v1/matches?**", (r) => r.abort());
  await page.goto("/match/players?way=one-short");
  await expect(page.getByText("We couldn't load your matches.")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  await expect(need(page)).toBeEditable();   // the request can still be written
  await page.unroute("**/api/v1/matches?**");
  await page.getByRole("button", { name: "Try again" }).click();

  // no match yet
  await expect(page.getByText("No upcoming match")).toBeVisible();
  await expect(page.getByText("Create a match to start inviting players.")).toBeVisible();
  await need(page).fill("Need 1 keeper");
  await page.getByRole("button", { name: "Review request" }).click();
  await expect(page.getByRole("alert")).toHaveText("Create a match to start inviting players.");
  await page.getByRole("button", { name: "Create match" }).click();
  await expect(page).toHaveURL(/\/match\/new\?then=one-short/);
  await page.goBack();
  await expect(need(page)).toHaveValue("Need 1 keeper");   // kept while a match is created

  // a full squad
  const m = await match("Two a side", 2);
  const mate = await newUser(request, "Squad Mate", "bowler", spot());
  const code = (await (await request.post(`${API}/matches/${m.id}/invite-link`, { headers: cap.h })).json()).data.code as string;
  expect((await request.post(`${API}/join/${code}`, { headers: mate.h, data: { proposed_role: "bowler" } })).ok()).toBe(true);
  await page.goto(`/match/${m.id}/players?way=one-short`);
  await expect(page.getByText("This squad is full.")).toBeVisible();
  await page.getByRole("button", { name: "Review request" }).click();
  await expect(page.getByRole("alert")).toHaveText("This squad is full. Choose another match.");
  const direct = await request.post(`${API}/one-short/searches`, { headers: cap.h, data: { match_id: m.id, needs: [{ role: "bowler", count: 1 }], radius_km: 10, expires_minutes: 30, idempotency_key: `e2e-${Date.now()}-${Math.random()}` } });
  expect(direct.ok()).toBe(false);   // the server refuses too, whatever the screen does
  expect(await direct.text()).toContain("SQUAD_FULL");
});

test("two kinds of player in one request: each is filled separately and the squad is never overbooked", async ({ page, request }) => {
  const { cap, at, match } = await captain(request, "Multi Captain");
  const m = await match("Three short", 4);   // captain + 3 places
  const pace = await newUser(request, "Vikram Pacer", "bowler", at);
  await request.put(`${API}/players/me`, { headers: pace.h, data: { primary_role: "bowler", bowling_style: "right_arm_fast", home_location: at } });
  const keeper = await newUser(request, "Wasim Gloves", "wicketkeeper", at);
  for (const u of [pace, keeper]) await freeFor(request, u, m.start, at);
  await logIn(page, cap.email);
  await page.goto(`/match/${m.id}/players?way=one-short`);

  // more than the squad can take: refused in words, not quietly cut down
  await need(page).fill("Need 3 fast bowlers and 2 keepers");
  await page.getByRole("button", { name: "Review request" }).click();
  await expect(page.getByRole("alert")).toHaveText("Your squad has only 3 spots left. Please request 3 players or fewer.");
  await expect(page.getByRole("heading", { name: "Review request" })).toHaveCount(0);
  const over = await request.post(`${API}/one-short/searches`, { headers: cap.h, data: { match_id: m.id, needs: [{ role: "bowler", count: 3 }, { role: "wicketkeeper", count: 2 }], radius_km: 10, expires_minutes: 30, idempotency_key: `e2e-${Date.now()}-${Math.random()}` } });
  expect(over.ok()).toBe(false);
  expect(await over.text()).toContain("TOO_MANY_REQUESTED");

  await need(page).fill("I need 1 fast bowler and 1 keeper.");
  await page.getByRole("button", { name: "Review request" }).click();
  const wanted = page.getByRole("region", { name: "Players needed" });
  await expect(wanted).toContainText("1 Fast bowler");
  await expect(wanted).toContainText("1 Wicketkeeper");   // both kinds are still there
  const who = page.getByRole("region", { name: "Who will be asked" });
  await expect(who).toContainText("Vikram Pacer");
  await expect(who).toContainText("Wasim Gloves");
  // a double tap starts one search
  const go = page.getByRole("button", { name: "Start inviting" });
  await go.dblclick();
  const status = page.getByRole("region", { name: "Auto invite search" });
  await expect(status.getByRole("heading", { name: "Finding players" })).toBeVisible();
  await expect(status).toContainText("0 of 2 filled · squad 1/4");
  await expect.poll(() => invitesFor(request, cap, m.id)).toBe(2);   // one search, one invite each: the second tap started nothing
  await expect(status.getByText("Invited", { exact: true }).locator("..")).toContainText("2", { timeout: 15_000 });
  const invite = async (u: U) => ((await (await request.get(`${API}/notifications`, { headers: u.h })).json()).data as Array<{ type: string; data: { invitation_id: string } }>).find((n) => n.type === "one_short_invite")!.data.invitation_id;

  // the keeper accepts: the search goes on for the bowler
  expect((await request.post(`${API}/one-short/invitations/${await invite(keeper)}/accept`, { headers: keeper.h })).ok()).toBe(true);
  await expect(status.getByText("Still looking for a fast bowler.")).toBeVisible({ timeout: 25_000 });
  await expect(status.getByRole("heading", { name: "Finding players" })).toBeVisible();
  await expect(status).toContainText("1 of 2 filled · squad 2/4");
  // leaving and coming back finds the same search, still running
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(status.getByRole("heading", { name: "Finding players" })).toBeVisible();
  expect((await request.post(`${API}/one-short/invitations/${await invite(pace)}/accept`, { headers: pace.h })).ok()).toBe(true);
  await expect(status.getByRole("heading", { name: "Requested spots filled" })).toBeVisible({ timeout: 25_000 });
  await expect(status).toContainText("2 of 2 filled · squad 3/4");
  await status.getByRole("button", { name: "View squad" }).click();
  await expect(page).toHaveURL(new RegExp(`/match/${m.id}\\?tab=squad$`));
});

test("Browse players: an invite is confirmed first, a failed list says so, and the list gives nothing private away", async ({ page, request }) => {
  const { cap, at, match } = await captain(request, "Browse Captain");
  const m = await match("Browse match", 11);
  const bowler = await newUser(request, "Yusuf Spinner", "bowler", at);
  await freeFor(request, bowler, m.start, at);
  await logIn(page, cap.email);

  // what the list sends to the phone: no phone number, e-mail address or map point for anyone
  const seen: string[] = [];
  page.on("response", async (r) => { if (r.url().includes("/players/nearby")) seen.push(await r.text().catch(() => "")); });
  await page.goto(`/match/${m.id}/players?way=browse`);
  const list = page.getByRole("list", { name: "Available players" });
  const row = list.getByRole("listitem").filter({ hasText: "Yusuf Spinner" });
  await expect(row).toContainText("About 0.5 km away");
  await expect(row).toContainText(/Free \d/);
  expect(seen.length).toBeGreaterThan(0);
  for (const body of seen) {
    expect(body).not.toContain(bowler.email);
    expect(body).not.toMatch(/"(phone|phone_number|whatsapp|whatsapp_number|email|home_location|location|lat|lng|coordinates)"\s*:/);
  }

  // Invite asks first; Cancel sends nothing
  await row.getByRole("button", { name: "Invite Yusuf Spinner" }).click();
  const ask = page.getByRole("dialog", { name: "Invite Yusuf to play?" });
  await expect(ask).toContainText("Browse match");
  await expect(ask).toContainText("Sector 150 Sports Ground");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toBeHidden();
  expect(await invitesFor(request, cap, m.id)).toBe(0);
  await row.getByRole("button", { name: "Invite Yusuf Spinner" }).click();
  await ask.getByRole("button", { name: "Send invite" }).dblclick();   // a double tap sends one invite
  await expect(page.getByRole("dialog", { name: "Invite sent" })).toBeVisible();
  await page.getByRole("dialog", { name: "Invite sent" }).getByRole("button", { name: "Done" }).click();
  await expect(row).toContainText("Invited");
  await expect(row.getByRole("button", { name: /^Invite / })).toHaveCount(0);
  expect(await invitesFor(request, cap, m.id)).toBe(1);

  // sort and role are real filters
  await page.getByRole("button", { name: /^Sort:/ }).click();
  await page.getByRole("dialog", { name: "Sort by" }).getByRole("radio", { name: /Top rated/ }).click();
  await expect(page).toHaveURL(/sort=rating/);
  await page.getByRole("radio", { name: "Keepers" }).click();
  await expect(page.getByRole("heading", { name: "No keepers available nearby" })).toBeVisible();
  await expect(list).toHaveCount(0);   // never a made-up player

  // the list fails to load: an error with a retry that works
  await page.route("**/api/v1/players/nearby**", (r) => r.abort());
  await page.getByRole("radio", { name: "All-rounders" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "We couldn't load players" })).toBeVisible({ timeout: 30_000 });
  await page.unroute("**/api/v1/players/nearby**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "No all-rounders available nearby" })).toBeVisible();

  // someone who is not the captain of this match cannot use it to invite or start a search
  const stranger = await newUser(request, "Zed Stranger", "batsman", at);
  expect((await request.post(`${API}/matches/${m.id}/invitations`, { headers: stranger.h, data: { invites: [{ player_id: bowler.id, proposed_role: "bowler" }] } })).status()).toBe(403);
  expect((await request.post(`${API}/one-short/searches`, { headers: stranger.h, data: { match_id: m.id, needs: [{ role: "bowler", count: 1 }], radius_km: 10, expires_minutes: 30, idempotency_key: `e2e-${Date.now()}-${Math.random()}` } })).status()).toBeGreaterThanOrEqual(403);
});

test("fits small phones, a tablet and a desktop without scrolling sideways; tabs work from the keyboard", async ({ page, request }) => {
  const { cap, match } = await captain(request, "Sizes Captain");
  const m = await match("Sizes match", 12);
  await logIn(page, cap.email);
  for (const size of [{ width: 320, height: 568 }, { width: 430, height: 932 }, { width: 768, height: 1024 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    for (const way of ["one-short", "browse"]) {
      await page.goto(`/match/${m.id}/players?way=${way}`);
      await expect(page.getByRole("tablist", { name: "Find players" })).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${way} at ${size.width}`).toBeLessThanOrEqual(1);
    }
    // every role filter is whole, nothing cut off at the edge
    for (const name of ["All", "Batters", "Bowlers", "Keepers", "All-rounders"]) {
      const b = (await page.getByRole("radio", { name, exact: true }).locator("span").last().boundingBox())!;
      expect(b.x + b.width, `${name} at ${size.width}`).toBeLessThanOrEqual(size.width - 8);
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/match/${m.id}/players?way=one-short`);
  await page.getByRole("tab", { name: "Auto invite" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Browse players" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Auto invite" })).toHaveAttribute("aria-selected", "true");
});

/** A stand-in for the phone's speech engine: `window.__say("…")` plays back a sentence as if it had been spoken. */
async function fakeSpeech(page: Page) {
  await page.addInitScript(() => {
    class Fake {
      lang = ""; interimResults = false; continuous = false; maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null; onerror: ((e: unknown) => void) | null = null; onend: (() => void) | null = null;
      start() { (window as unknown as { __rec: Fake }).__rec = this; (window as unknown as { __lang: string }).__lang = this.lang; }
      stop() { this.onend?.(); }
      abort() { /* nothing to release */ }
    }
    const w = window as unknown as Record<string, unknown>;
    w.SpeechRecognition = Fake; w.webkitSpeechRecognition = Fake;
    w.__say = (text: string) => { const r = w.__rec as Fake; r.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: text } }] }); r.onend?.(); };
    w.__fail = (error: string) => { const r = w.__rec as Fake; r.onerror?.({ error }); r.onend?.(); };
  });
}
const say = (page: Page, text: string) => page.evaluate((t) => (window as unknown as { __say: (s: string) => void }).__say(t), text);

test("speaking fills the message box, in English and Hindi, and starts nothing by itself", async ({ page, request }) => {
  const { cap, at, match } = await captain(request, "Voice Captain");
  const m = await match("Voice match", 12);
  const pace = await newUser(request, "Omar Quick", "bowler", at);
  await request.put(`${API}/players/me`, { headers: pace.h, data: { primary_role: "bowler", bowling_style: "right_arm_fast", home_location: at } });
  await freeFor(request, pace, m.start, at);
  await fakeSpeech(page);
  await logIn(page, cap.email);
  await page.goto(`/match/${m.id}/players?way=one-short`);

  const mic = page.getByRole("button", { name: "Speak instead of typing" });
  await mic.click();
  await expect(page.getByRole("status").filter({ hasText: "Listening…" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop listening" })).toHaveAttribute("aria-pressed", "true");
  await say(page, "need one fast bowler and one keeper");
  await expect(need(page)).toHaveValue("need one fast bowler and one keeper");
  await expect(page.getByRole("status").filter({ hasText: "Listening…" })).toHaveCount(0);
  const roles = page.getByRole("group", { name: "Add players by role" });
  await expect(roles.getByRole("group", { name: "1 bowler" })).toBeVisible();   // read by the same rules as typing
  await expect(roles.getByRole("group", { name: "1 keeper" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Review request" })).toHaveCount(0);   // still on the request
  expect(await invitesFor(request, cap, m.id)).toBe(0);                                  // and nobody was invited

  // Hindi: the phone is asked to listen in Hindi, and what comes back in Hindi script is understood
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByRole("radiogroup", { name: "Language you will speak" }).getByRole("radio", { name: "हिंदी" }).click();
  await mic.click();
  expect(await page.evaluate(() => (window as unknown as { __lang: string }).__lang)).toBe("hi-IN");
  await say(page, "कल सुबह एक फास्ट बॉलर चाहिए");
  await expect(need(page)).toHaveValue("कल सुबह एक फास्ट बॉलर चाहिए");
  await expect(roles.getByRole("group", { name: "1 bowler" })).toBeVisible();
  await page.getByRole("button", { name: "Review request" }).click();
  await expect(page.getByRole("region", { name: "Players needed" })).toContainText("1 Fast bowler");
  await expect(page.getByRole("region", { name: "Who will be asked" })).toContainText("Omar Quick");
  await expect(page.getByText("We read \"kal\" as tomorrow.")).toBeVisible();
  expect(await invitesFor(request, cap, m.id)).toBe(0);   // only Start inviting sends anything
  await page.getByRole("button", { name: "Edit request" }).click();

  // the microphone being refused is said in words, and typing still works
  await mic.click();
  await page.evaluate(() => (window as unknown as { __fail: (s: string) => void }).__fail("not-allowed"));
  await expect(page.getByRole("alert").filter({ hasText: "The microphone is switched off for OneShort." })).toBeVisible();
  await expect(need(page)).toBeEditable();
});

test("speaking in Browse players sets the filters; without speech support there is no microphone", async ({ page, request, browser }) => {
  const { cap, at, match } = await captain(request, "Speak Captain");
  const m = await match("Speak match", 12);
  const bowler = await newUser(request, "Parth Bowler", "bowler", at);
  await freeFor(request, bowler, m.start, at);
  await fakeSpeech(page);
  await logIn(page, cap.email);
  await page.goto(`/match/${m.id}/players?way=browse`);
  await page.getByRole("button", { name: "Speak instead of typing" }).click();
  await say(page, "bowlers tomorrow within 15 km");
  await expect(page.getByRole("radio", { name: "Bowlers" })).toHaveAttribute("aria-checked", "true");
  await expect(page).toHaveURL(/role=bowler/);
  await expect(page).toHaveURL(/km=15/);
  await expect(page.getByRole("status").filter({ hasText: "We heard “bowlers tomorrow within 15 km”. Showing bowlers" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Available players" }).getByText("Parth Bowler")).toBeVisible();
  expect(await invitesFor(request, cap, m.id)).toBe(0);
  // something that is not a search: said plainly, filters untouched
  await page.getByRole("button", { name: "Speak instead of typing" }).click();
  await say(page, "hello there how are you");
  await expect(page.getByRole("status").filter({ hasText: "We couldn't turn that into a search." })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Bowlers" })).toHaveAttribute("aria-checked", "true");

  // a consenting player's WhatsApp button (the answer is edited here: test accounts have no phone number)
  await page.route("**/api/v1/players/nearby**", async (route) => {
    const res = await route.fetch(); const json = await res.json();
    for (const p of json.data) if (p.user.full_name === "Parth Bowler") p.whatsapp_url = "https://wa.me/447700900123?text=Hi%20Parth";
    await route.fulfill({ response: res, json });
  });
  await page.reload();
  const wa = page.getByRole("link", { name: "Message Parth Bowler on WhatsApp" });
  await expect(wa).toHaveAttribute("href", "https://wa.me/447700900123?text=Hi%20Parth");
  await expect(wa).toHaveAttribute("target", "_blank");
  await expect(wa).toHaveText("WhatsApp Parth");
  await expect(page.getByText("447700900123")).toHaveCount(0);   // the number is never written on the screen
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  // a browser that cannot listen: no microphone anywhere, nothing that looks like one
  const ctx = await browser.newContext({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block", baseURL: process.env.BASE_URL });
  await ctx.addInitScript(() => { delete (window as unknown as Record<string, unknown>).SpeechRecognition; delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition; });
  const plain = await ctx.newPage();
  await logIn(plain, cap.email);
  for (const way of ["one-short", "browse"]) {
    await plain.goto(`/match/${m.id}/players?way=${way}`);
    await expect(plain.getByRole("tablist", { name: "Find players" })).toBeVisible();
    await expect(plain.getByRole("button", { name: "Speak instead of typing" })).toHaveCount(0);
    await expect(plain.getByRole("radiogroup", { name: "Language you will speak" })).toHaveCount(0);
  }
  await ctx.close();
});
