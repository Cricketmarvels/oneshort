/**
 * Match details (Overview and Squad tabs), against the local stack. Fictional accounts; the stack's message
 * simulator is on, so no WhatsApp, push or email leaves the machine.
 *
 * What is checked: the screen says what the server says (places, maybe count, roles, fee); a "maybe" note is seen
 * only by its player and the captain; players get no captain controls; availability changes land once; and the
 * screens fit a 320px phone.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the local stack");
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });

const API = "http://127.0.0.1:8002/api/v1";
const PW = "E2ePlayr2026!";
type U = { email: string; name: string; role: string; id: string; h: { Authorization: string } };
type Comp = { capacity: number; confirmed_total: number; tentative_total: number; vacancies: number; confirmed: Record<string, number> };

async function user(request: APIRequestContext, name: string, role = "batsman"): Promise<U> {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1992-03-03", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 115", lat: 28.567, lng: 77.399 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  await request.put(`${API}/players/me`, { headers: h, data: { primary_role: role } });
  return { email, name, role, h, id: (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id };
}

/** A captain (batter) and a published match. `join` puts a player in the squad through the invite link. */
async function setUp(request: APIRequestContext, opts: { title?: string; capacity?: number; venue?: string } = {}) {
  const tag = Date.now().toString(36);
  const cap = await user(request, `Skipper ${tag}`);
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Detail XI ${Date.now() % 100000}`, location: { lat: 28.567, lng: 77.399 }, area: "Sector 115", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const team = (await t.json()).data as { id: string; team_name: string };
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + 4 * 86_400_000));
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: {
    team_id: team.id, title: opts.title ?? "Cricket sunday season 5 - 4th match", description: null,
    venue: { name: opts.venue ?? "Greenfield Stadium", address: "Greenfield Stadium, Near Electricity Station, Sector 115, Sorkha, Noida, Uttar Pradesh, 201304, India", area: "Sector 115", city: "Noida" }, location: { lat: 28.567, lng: 77.399 },
    start_at: `${day}T07:15:00+05:30`, end_at: `${day}T10:45:00+05:30`, timezone: "Asia/Kolkata", format: "T20", category: "tournament", squad_capacity: opts.capacity ?? 12,
    required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 }, estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: "batsman", publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const id = (await m.json()).data.id as string;
  const code = (await (await request.post(`${API}/matches/${id}/invite-link`, { headers: cap.h })).json()).data.code as string;
  const join = async (u: U) => request.post(`${API}/join/${code}`, { headers: u.h, data: { proposed_role: u.role } });
  const comp = async (as: U = cap) => (await (await request.get(`${API}/matches/${id}`, { headers: as.h })).json()).data.composition as Comp;
  const maybe = async (u: U, note: string) => expect((await request.post(`${API}/matches/${id}/commitment`, { headers: u.h, data: { commitment: "tentative", commitment_note: note } })).status()).toBe(204);
  return { cap, team, id, join, comp, maybe };
}

async function logIn(page: Page, u: U, view: "captain" | "player" = "player") {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.evaluate((v) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("oneshort.view", v); localStorage.setItem("oneshort.installSnooze", String(Date.now() + 9e9)); }, view);
  await page.goto("/login");
  await page.getByLabel("Email").fill(u.email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((x) => !x.pathname.startsWith("/login"));
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const main = (page: Page) => page.locator("main");

test("Overview: title in two lines, date, short address with directions, host, fee not set, and a maybe player", async ({ page, request }) => {
  const s = await setUp(request);
  const me = await user(request, "Karan Maybe", "all_rounder");
  expect((await s.join(me)).ok()).toBe(true);
  await s.maybe(me, "Urgent work");
  await logIn(page, me);
  await page.goto(`/match/${s.id}`);

  await expect(page.getByRole("heading", { level: 1, name: "Match details" })).toBeVisible();
  const hero = page.getByRole("region", { name: "Cricket sunday season 5 - 4th match" });   // the stored name is unchanged
  await expect(hero.getByRole("heading", { name: "Cricket Sunday" })).toBeVisible();
  await expect(hero).toContainText("Season 5 · Match 4");
  await expect(hero).toContainText("T20 · Tournament");
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Squad (2)" })).toBeVisible();

  const info = page.getByRole("region", { name: "When and where" });
  await expect(info).toContainText("7:15 AM – 10:45 AM");
  await expect(info).toContainText("Greenfield Stadium");
  await expect(info).toContainText("Sector 115, Noida");
  await expect(info).not.toContainText("201304");                                   // the long postal address is tucked away
  await info.getByRole("button", { name: "Full address" }).click();
  await expect(info).toContainText("Near Electricity Station, Sector 115, Sorkha, Noida, Uttar Pradesh, 201304, India");
  await expect(info.getByRole("link", { name: /^Directions to Greenfield Stadium/ })).toHaveAttribute("href", "https://www.google.com/maps/dir/?api=1&destination=28.567,77.399");
  await expect(info).toContainText(`Hosted by ${s.team.team_name}`);
  await expect(main(page)).not.toContainText(/CM-|Match code/);                      // no internal codes for players

  const fee = page.getByRole("link", { name: /^Your match fee/ });
  await expect(fee).toContainText("Amount not set yet");
  await expect(fee).not.toContainText("₹");                                         // never shown as ₹0
  await expect(fee).toHaveAttribute("href", new RegExp(`/fee\\?ledger=${s.id}`));

  const card = page.getByRole("region", { name: "Can you play?" });
  await expect(card.getByRole("heading", { name: "Can you play?" })).toBeVisible();
  await expect(card).toContainText("Maybe");
  await expect(card).toContainText("Your note: Urgent work");
  await expect(main(page)).not.toContainText(/Your spot|Tentative|Withdraw|Manage match|Invite link|Call off/);
  await fits(page);

  // "Yes, I can play": confirmed once, and the place count does not move
  const before = await s.comp();
  await card.getByRole("button", { name: "Yes, I can play" }).click();
  await expect(card.getByRole("heading", { name: "You're playing" })).toBeVisible();
  await expect(card.getByRole("link", { name: /Get directions/ })).toBeVisible();
  const after = await s.comp();
  expect([after.confirmed_total, after.tentative_total, after.vacancies]).toEqual([before.confirmed_total, 0, before.vacancies]);
});

test("Squad: places, maybe count and roles are the server's; badges; no Pays chips; maybe notes stay private", async ({ page, request }) => {
  const s = await setUp(request);
  const bowler = await user(request, "Amit Bowler", "bowler"), keeper = await user(request, "Dev Keeper", "wicketkeeper"), me = await user(request, "Karan Maybe", "all_rounder");
  for (const u of [bowler, keeper, me]) expect((await s.join(u)).ok()).toBe(true);
  await s.maybe(me, "Urgent work");
  const c = await s.comp();
  expect([c.capacity, c.confirmed_total, c.tentative_total, c.vacancies]).toEqual([12, 4, 1, 8]);   // a maybe holds a place

  await logIn(page, bowler);
  await page.goto(`/match/${s.id}?tab=squad`);
  await expect(page.getByRole("tab", { name: "Squad (4)" })).toHaveAttribute("aria-selected", "true");
  const sum = page.getByRole("region", { name: "Squad" });
  await expect(sum.getByRole("heading", { name: "4 of 12 joined" })).toBeVisible();
  await expect(sum).toContainText("8 spots left");
  await expect(sum).toContainText("3 confirmed · 1 maybe");
  await expect(sum.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "4");
  await expect(sum.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "12");
  const roles = sum.getByRole("list", { name: "Players by role" });
  await expect(roles).toContainText("1 Batter");
  await expect(roles).toContainText("1 Bowler");
  await expect(roles).toContainText("1 Keeper");
  await expect(roles).toContainText("1 All-rounder");
  await expect(sum).not.toContainText("/0");                                           // no "2/0"
  await expect(sum).not.toContainText("needed");                                       // the captain asked for no roles

  const list = page.getByRole("list", { name: "Players", exact: true });
  await expect(list.getByRole("listitem")).toHaveCount(4);
  await expect(list.getByRole("button", { name: new RegExp(`^${s.cap.name}, Captain, Batter`) })).toBeVisible();
  await expect(list.getByRole("button", { name: /^Amit Bowler \(You\), Bowler/ })).toBeVisible();
  await expect(list.getByRole("button", { name: /^Karan Maybe, All-rounder, Maybe/ })).toBeVisible();
  await expect(list).not.toContainText(/Pays|Free|Urgent work/);
  await expect(page.getByRole("button", { name: /^Manage / })).toHaveCount(0);        // no captain controls for a player
  await expect(page.getByRole("link", { name: "Find players" })).toHaveAttribute("href", `/match/${s.id}/find`);
  // the phone's back button steps from Squad to Overview on the same match
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(page).toHaveURL(new RegExp(`/match/${s.id}$`));
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Squad (4)" })).toHaveAttribute("aria-selected", "true");
  await fits(page);

  // captain: sees the note, in the player's own sheet
  await logIn(page, s.cap, "captain");
  await page.goto(`/match/${s.id}?tab=squad`);
  await page.getByRole("button", { name: "Manage Karan Maybe" }).click();
  const sheet = page.getByRole("dialog", { name: "Karan Maybe" });
  await expect(sheet).toContainText("Karan's note: Urgent work");
  await expect(sheet).toContainText("Karan shares the match fee.");
  await sheet.getByRole("button", { name: "Remove from squad" }).click();
  await expect(sheet).toContainText("Remove Karan Maybe from the squad?");
  await sheet.getByRole("button", { name: "Keep" }).click();                           // asking first; nothing removed
  expect((await s.comp()).confirmed_total).toBe(4);
});

test("change availability: maybe with a note, then leaving asks first and frees the place", async ({ page, request }) => {
  const s = await setUp(request);
  const me = await user(request, "Leela Leaves", "bowler");
  expect((await s.join(me)).ok()).toBe(true);
  await logIn(page, me);
  await page.goto(`/match/${s.id}`);
  const card = page.getByRole("region", { name: "Can you play?" });
  await expect(card.getByRole("heading", { name: "You're playing" })).toBeVisible();
  await card.getByRole("button", { name: "Change availability" }).click();
  const sheet = page.getByRole("dialog", { name: "Can you make it?" });
  await expect(sheet.getByRole("radio", { name: "Yes, I'll play" })).toHaveAttribute("aria-checked", "true");
  await sheet.getByRole("radio", { name: "I'm not sure yet" }).click();
  await sheet.getByPlaceholder("Waiting for work confirmation").fill("Will know by Friday");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(card).toContainText("Maybe");
  await expect(card).toContainText("Your note: Will know by Friday");
  expect((await s.comp()).tentative_total).toBe(1);

  await card.getByRole("button", { name: "Leave squad" }).click();
  await sheet.getByRole("radio", { name: "I can't play" }).click();
  const leave = page.getByRole("dialog", { name: "Leave this match?" });
  await expect(leave).toContainText("Your place will become available to another player.");
  await leave.getByRole("button", { name: "Keep my spot" }).click();
  expect((await s.comp()).confirmed_total).toBe(2);                                    // still in
  await page.getByRole("dialog").getByRole("radio", { name: "I can't play" }).click();
  await leave.getByRole("button", { name: "Leave match" }).click();
  await expect(page.getByRole("status")).toContainText("You've left this match.");
  const c = await s.comp();
  expect([c.confirmed_total, c.tentative_total, c.vacancies]).toEqual([1, 0, 11]);
  // now an outsider: can ask again, cannot see the player list
  await expect(page.getByRole("button", { name: "Request to join" })).toBeVisible();
  await page.getByRole("tab", { name: /^Squad/ }).click();
  await expect(main(page)).toContainText("The player list is shown to players in this match.");
  await expect(page.getByRole("list", { name: "Players", exact: true })).toHaveCount(0);
});

test("captain: manage match keeps every tool, squad full, last player, and fees on the fee row", async ({ page, request }) => {
  const s = await setUp(request, { capacity: 3, title: "Noida Corporate Premier League Winter Championship Quarter Final", venue: "Shaheed Vijay Singh Pathik Sports Complex Cricket Ground No. 2" });
  const a = await user(request, "Asha One", "bowler"), b = await user(request, "Bina Two", "wicketkeeper"), late = await user(request, "Late Comer");
  expect((await s.join(a)).ok()).toBe(true);
  await logIn(page, s.cap, "captain");
  await page.goto(`/match/${s.id}`);
  // a long name is shown whole, as typed
  await expect(page.getByRole("region", { name: "Noida Corporate Premier League Winter Championship Quarter Final" }).getByRole("heading")).toHaveText("Noida Corporate Premier League Winter Championship Quarter Final");
  await expect(page.getByRole("region", { name: "When and where" })).toContainText("Shaheed Vijay Singh Pathik Sports Complex Cricket Ground No. 2");
  await fits(page);
  const manage = page.getByRole("region", { name: "Manage match" });
  await expect(manage.getByRole("link", { name: "Squad, requests and match time" })).toHaveAttribute("href", `/match/${s.id}/requests`);
  await expect(manage.getByRole("button", { name: "Invite link" })).toBeVisible();
  await expect(manage.getByRole("switch", { name: "Allow players outside your team" })).toHaveAttribute("aria-checked", "false");
  await expect(manage).toContainText("Match code");
  await expect(page.getByRole("link", { name: /^Match fees/ })).toContainText("Not shared with players yet");
  await expect(page.getByRole("region", { name: "Can you play?" })).toHaveCount(0);
  // calling off asks for a reason first
  await manage.getByRole("button", { name: "Call off this match" }).click();
  const off = page.getByRole("dialog", { name: "Call off the match?" });
  // the plain button, or its hold-to-confirm form where that effect is on: either way nothing happens without a reason
  await expect(off.getByRole("button", { name: /^(Call it off|Hold to call off)$/ })).toBeDisabled();
  await off.getByRole("button", { name: "Keep match" }).click();

  await page.getByRole("tab", { name: "Squad (2)" }).click();
  await expect(page.getByRole("region", { name: "Squad" })).toContainText("1 spot left");
  await expect(page.getByRole("link", { name: "Find the last player" })).toHaveAttribute("href", `/match/${s.id}/players`);

  // the last place: one player gets it, the next is refused by the server
  expect((await s.join(b)).ok()).toBe(true);
  const refused = await s.join(late);
  expect(refused.ok()).toBe(false);
  const c = await s.comp();
  expect([c.confirmed_total, c.vacancies]).toEqual([3, 0]);
  await page.reload();
  const sum = page.getByRole("region", { name: "Squad" });
  await expect(sum.getByRole("heading", { name: "3 of 3 joined" })).toBeVisible();
  await expect(sum).toContainText("Squad full");
  await expect(page.getByRole("link", { name: /Find (the last player|players)/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Manage squad" })).toBeVisible();
  // someone outside sees that it is full and gets no join button
  await logIn(page, late);
  await page.goto(`/match/${s.id}`);
  await expect(page.getByRole("region", { name: "Can you play?" })).toContainText("All spots are taken.");
  await expect(page.getByRole("button", { name: /Request to join|Join/ })).toHaveCount(0);
  await expect(page.getByText("Your match fee")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Your match fee/ })).toHaveCount(0);   // no way into the fee screens from outside
  expect((await request.get(`${API}/matches/${s.id}/roster`, { headers: late.h })).status()).toBe(403);
  expect((await request.put(`${API}/matches/${s.id}/roster/${a.id}`, { headers: a.h, data: { status: "removed" } })).ok()).toBe(false);

  // fees shared: each player's row shows their own amount; after paying, "Paid"
  expect((await request.post(`${API}/matches/${s.id}/expenses`, { headers: s.cap.h, data: { label: "Ground", category: "ground", amount_paise: 156_819 } })).ok()).toBe(true);
  const d = (await (await request.post(`${API}/matches/${s.id}/settlements`, { headers: s.cap.h, data: {} })).json()).data;
  expect((await request.post(`${API}/settlements/${d.id}/publish`, { headers: s.cap.h, data: {} })).ok()).toBe(true);
  await logIn(page, a);
  await page.goto(`/match/${s.id}`);
  await expect(page.getByRole("link", { name: /^Your match fee/ })).toContainText("₹522.73 to pay");
  expect((await request.post(`${API}/settlements/${d.id}/payments/${a.id}/mark-paid`, { headers: s.cap.h, data: {} })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole("link", { name: /^Your match fee/ })).toContainText("₹522.73 · Paid");
});

test("an invited player accepts; a wrong link says so plainly; both tabs fit 320px", async ({ page, request }) => {
  const s = await setUp(request);
  const guest = await user(request, "Imran Invited", "all_rounder");
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + 4 * 86_400_000));
  const slot = await request.post(`${API}/availability`, { headers: guest.h, data: { start_at: `${day}T06:15:00+05:30`, end_at: `${day}T12:15:00+05:30`, location: { lat: 28.567, lng: 77.399 }, max_travel_km: 20 } });
  expect(slot.ok(), await slot.text()).toBe(true);
  const inv = await request.post(`${API}/matches/${s.id}/invitations`, { headers: s.cap.h, data: { invites: [{ player_id: guest.id }] } });
  const sent = inv.ok() && (await inv.json()).data[0]?.ok;
  await logIn(page, guest);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`/match/${s.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Match details" })).toBeVisible();
  await fits(page);
  if (sent) {
    const card = page.getByRole("region", { name: "Can you play?" });
    await expect(card.getByRole("heading", { name: "You've been invited" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Decline" })).toBeVisible();
    await card.getByRole("button", { name: "Accept invitation" }).click();
    await expect(page.getByRole("status")).toContainText("You're in.");
    await expect(card).toContainText("Waiting for approval");
  }
  await page.getByRole("tab", { name: /^Squad/ }).click();
  await expect(page.getByRole("region", { name: "Squad" })).toContainText("of 12 joined");
  await fits(page);
  for (const t of await page.getByRole("tab").all()) expect((await t.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(sent, "the invitation should have been created for the invited-player state").toBeTruthy();

  await page.goto("/match/000000000000000000000000");
  await expect(page.getByRole("heading", { name: "This match is no longer available." })).toBeVisible();
  await expect(page.getByRole("link", { name: "All matches" })).toBeVisible();
});

test("Team profile shows the team's next match to people in the team, and not to an outsider", async ({ page, request }) => {
  const s = await setUp(request, { title: "Saturday league game" });
  await logIn(page, s.cap, "captain");
  await page.goto(`/team/${s.team.id}`);
  const next = page.getByRole("region", { name: "Next match" });
  await expect(next).toContainText("Saturday league game");
  await expect(next).toContainText("1 of 12 joined");
  await fits(page);
  await next.getByRole("link", { name: "View match" }).click();
  await expect(page).toHaveURL(new RegExp(`/match/${s.id}$`));

  const outsider = await user(request, "Olly Outsider");
  await logIn(page, outsider);
  await page.goto(`/team/${s.team.id}`);
  await expect(page.getByRole("heading", { name: "Next match" })).toBeVisible();
  await expect(main(page).getByText("Saturday league game")).toHaveCount(0);
  await expect(main(page).getByText("No upcoming matches yet.")).toBeVisible();
});
