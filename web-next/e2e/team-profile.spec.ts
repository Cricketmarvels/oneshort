/**
 * Team profile (Overview, Players, Results), against the local stack. Fictional teams and accounts; the stack's
 * message simulator is on, so no WhatsApp, push or email leaves the machine.
 *
 * What is checked: the page says what the server says (active members, the match's own places, the record);
 * people see only the choices their place in the team allows; joining, approving, removing and leaving keep the
 * player count right; and the screens fit a 320px phone.
 */
import { readFileSync } from "node:fs";

import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the local stack");
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });

const API = "http://127.0.0.1:8002/api/v1";
const PW = "E2ePlayr2026!";
type U = { email: string; name: string; role: string; id: string; h: { Authorization: string } };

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

/** A captain and a team; `join` adds a member through the team's invite link. */
async function setUp(request: APIRequestContext, data: Record<string, unknown> = {}) {
  const tag = Date.now().toString(36);
  const cap = await user(request, `Skipper ${tag}`);
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const name = (data.team_name as string) ?? `Profile XI ${Date.now() % 100000}`;
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: name, location: { lat: 28.567, lng: 77.399 }, area: "greater noida west", city: "greater noida west", category: "friendly", preferred_formats: ["T20"], ...data } });
  expect(t.ok(), await t.text()).toBe(true);
  const id = (await t.json()).data.id as string;
  const code = (await (await request.post(`${API}/teams/${id}/invite-link`, { headers: cap.h })).json()).data.code as string;
  const join = async (u: U) => expect((await request.post(`${API}/team-links/${code}/join`, { headers: u.h })).ok()).toBe(true);
  const activeCount = async () => ((await (await request.get(`${API}/teams/${id}/dashboard`, { headers: cap.h })).json()).data.roster as Array<{ member_status: string }>).filter((m) => m.member_status === "active").length;
  const match = async (title: string, capacity = 12, days = 4) => {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + days * 86_400_000));
    const m = await request.post(`${API}/matches`, { headers: cap.h, data: { team_id: id, title, description: null, venue: { name: "Greenfield Stadium", address: "Greenfield Stadium, Sorkha, Noida", area: "Sorkha", city: "Noida" }, location: { lat: 28.567, lng: 77.399 },
      start_at: `${day}T07:15:00+05:30`, end_at: `${day}T10:45:00+05:30`, timezone: "Asia/Kolkata", format: "T20", category: "tournament", squad_capacity: capacity, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 }, estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: "batsman", publish: true } });
    expect(m.ok(), await m.text()).toBe(true);
    const mid = (await m.json()).data.id as string;
    const mcode = (await (await request.post(`${API}/matches/${mid}/invite-link`, { headers: cap.h })).json()).data.code as string;
    return { id: mid, seat: async (u: U) => expect((await request.post(`${API}/join/${mcode}`, { headers: u.h, data: { proposed_role: u.role } })).ok()).toBe(true) };
  };
  return { cap, id, name, code, join, activeCount, match };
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
const tab = (page: Page, name: RegExp | string) => page.getByRole("tab", { name });

test("member: team identity, the next match's own places, the record strip, and tabs that follow the back button", async ({ page, request }) => {
  const s = await setUp(request, { team_name: "Noida Knights" });
  expect((await request.put(`${API}/teams/${s.id}/record`, { headers: s.cap.h, data: { won: 48, lost: 54, tied: 0, no_result: 0 } })).ok()).toBe(true);
  const mates = [await user(request, "Amit Bhasin", "bowler"), await user(request, "Vivek", "bowler"), await user(request, "Tarun Bhatnagar"), await user(request, "Dev Anand", "wicketkeeper")];
  const me = await user(request, "Karan Mehta", "all_rounder");
  for (const u of [...mates, me]) await s.join(u);
  const asker = await user(request, "Rehan Waiting");                       // a request is not a member
  expect((await request.post(`${API}/teams/${s.id}/join-requests`, { headers: asker.h })).status()).toBe(204);
  const m = await s.match("Cricket sunday season 5 - 4th match");
  for (const u of [mates[0]!, mates[1]!, mates[2]!, me]) await m.seat(u);    // 5 of 12 in the match; 6 in the team
  expect(await s.activeCount()).toBe(6);

  await logIn(page, me);
  await page.goto(`/team/${s.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Team profile" })).toBeVisible();
  const hero = page.getByRole("region", { name: "Noida Knights" });
  await expect(hero.getByRole("heading", { level: 2, name: "Noida Knights" })).toBeVisible();
  await expect(hero).toContainText("Greater Noida West");                    // typed "greater noida west" twice: shown once, tidied
  expect((await hero.innerText()).match(/Greater Noida West/gi)).toHaveLength(1);
  await expect(hero).toContainText("Friendly · T20");
  await expect(hero.getByTestId("team-shield")).toContainText("NK");         // no logo yet: the shield with the team's initials
  await expect(page.getByRole("link", { name: new RegExp(`^Captain: ${s.cap.name}`) })).toBeVisible();
  await expect(tab(page, "Players (6)")).toBeVisible();                      // active members only, not the waiting request

  const next = page.getByRole("region", { name: "Next match" });
  await expect(next.getByRole("heading", { name: "Cricket Sunday" })).toBeVisible();
  await expect(next).toContainText("Season 5 · Match 4");
  await expect(next).toContainText("7:15 AM");
  await expect(next).toContainText("Greenfield Stadium, Sorkha");
  await expect(next).toContainText("5 of 12 joined");
  await expect(next).toContainText("7 spots left");
  await expect(next.getByRole("progressbar", { name: "Match squad filled" })).toHaveAttribute("aria-valuenow", "5");
  await expect(page.getByRole("group", { name: "102 matches, 48 wins, 47% win rate" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Manage team" })).toHaveCount(0);       // a member gets no captain tools
  await expect(page.getByRole("button", { name: /Ask to join/ })).toHaveCount(0);
  await expect(page.getByText(/CricHeroes/)).toHaveCount(0);                 // no link added: nothing to show a member
  await fits(page);

  // tabs live in the address, so the phone's back button steps between them
  await page.getByRole("button", { name: "See results" }).click();
  await expect(page).toHaveURL(/\?tab=results$/);
  const rec = page.getByRole("region", { name: "Team record" });
  await expect(rec.getByRole("img", { name: "102 played: 48 won, 54 lost, 0 tied or drawn, 0 no result" })).toBeVisible();
  await expect(rec).toContainText("47%");
  await expect(rec).toContainText(/Before OneShort\s*102/);
  await expect(rec).toContainText(/On OneShort\s*0/);
  await expect(page.getByRole("heading", { name: "No results here yet" })).toBeVisible();
  await expect(page.getByText("Your first OneShort result will appear here.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Recent form" })).toHaveCount(0);       // totals are never turned into a W/L run
  await expect(page.getByRole("button", { name: /Edit record|Add record/ })).toHaveCount(0);
  await tab(page, "Players (6)").click();
  await expect(page).toHaveURL(/\?tab=players$/);
  const roles = page.getByRole("list", { name: "Players by role" });
  await expect(roles).toContainText("2 Batters");
  await expect(roles).toContainText("2 Bowlers");
  await expect(roles).toContainText("1 Keeper");
  await expect(roles).toContainText("1 All-rounder");
  const list = page.getByRole("list", { name: "Players", exact: true });
  await expect(list.getByRole("listitem")).toHaveCount(6);
  await expect(list.getByRole("button", { name: new RegExp(`^${s.cap.name}, Captain, Batter`) })).toBeVisible();
  await expect(list.getByRole("button", { name: /^Karan Mehta \(You\), All-rounder/ })).toBeVisible();
  await expect(list).not.toContainText("Rehan Waiting");
  await expect(page.getByRole("button", { name: /^Manage / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Invite players" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Join requests" })).toHaveCount(0);
  await page.goBack();
  await expect(tab(page, "Results")).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(tab(page, "Overview")).toHaveAttribute("aria-selected", "true");

  // sharing the page is not an invitation
  await page.getByRole("button", { name: "Share team" }).click();
  const share = page.getByRole("dialog", { name: "Share team profile" });
  const wa = decodeURIComponent((await share.getByRole("link", { name: "Share on WhatsApp" }).getAttribute("href"))!);
  expect(wa).toContain(`/team/${s.id}`);
  expect(wa).not.toContain("/t/");
  expect(wa).not.toContain(s.code);
  await expect(share).toContainText("It does not add anyone to the team");
  await page.keyboard.press("Escape");

  // leaving asks first, and the count follows
  await page.goto(`/team/${s.id}?tab=players`);
  await page.getByRole("button", { name: "Leave team" }).click();
  const leave = page.getByRole("dialog", { name: "Leave this team?" });
  await leave.getByRole("button", { name: "Stay in team" }).click();
  await expect(leave).toBeHidden();
  expect(await s.activeCount()).toBe(6);
  await page.getByRole("button", { name: "Leave team" }).click();
  await leave.getByRole("button", { name: "Leave team" }).click();
  await expect(page.getByRole("status")).toContainText("You left Noida Knights.");
  await expect(tab(page, "Players (5)")).toBeVisible();
  expect(await s.activeCount()).toBe(5);
  await expect(page.getByRole("button", { name: /Ask to join/ })).toBeVisible();
});

test("captain: join requests, managing a member, the invite link, and editing the team with a logo", async ({ page, request }) => {
  const s = await setUp(request);
  const mate = await user(request, "Amit Bhasin", "bowler");
  await s.join(mate);
  const asker = await user(request, "Rehan Qureshi", "all_rounder");
  expect((await request.post(`${API}/teams/${s.id}/join-requests`, { headers: asker.h })).status()).toBe(204);

  await logIn(page, s.cap, "captain");
  await page.goto(`/team/${s.id}`);
  await expect(page.getByRole("group", { name: "Manage team" }).getByRole("link", { name: "New match" })).toHaveAttribute("href", `/match/new?team=${s.id}`);
  await expect(page.getByText("No matches scheduled yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Create a match" })).toBeVisible();
  await expect(page.getByText("No matches played yet.")).toBeVisible();          // never "0%" or "NaN"
  await expect(page.locator("main")).not.toContainText(/NaN|Infinity/);
  await expect(page.getByRole("button", { name: "Add CricHeroes profile" })).toBeVisible();
  await page.getByRole("button", { name: /1 player wants to join/ }).click();
  await expect(tab(page, "Players (2)")).toHaveAttribute("aria-selected", "true");

  // approve: the player joins once and the count moves by one
  const reqs = page.getByRole("region", { name: "Join requests" });
  await expect(reqs).toContainText("Rehan Qureshi");
  await expect(reqs).toContainText("All-rounder");
  await reqs.getByRole("button", { name: "Approve Rehan Qureshi" }).click();
  await expect(page.getByRole("status")).toContainText("Rehan Qureshi added to the team.");
  await expect(tab(page, "Players (3)")).toBeVisible();
  await expect(page.getByRole("region", { name: "Join requests" })).toHaveCount(0);
  expect(await s.activeCount()).toBe(3);
  expect((await request.post(`${API}/teams/${s.id}/join-requests/${asker.id}/approve`, { headers: s.cap.h })).ok()).toBe(false);   // nothing left to approve
  expect(await s.activeCount()).toBe(3);

  // manage a member: removing asks first; Cancel changes nothing
  await expect(page.getByRole("button", { name: `Manage ${s.cap.name}` })).toHaveCount(0);   // not the captain themself
  await page.getByRole("button", { name: "Manage Amit Bhasin" }).click();
  const sheet = page.getByRole("dialog", { name: "Amit Bhasin" });
  await expect(sheet.getByRole("button", { name: "Make co-captain" })).toBeVisible();
  await sheet.getByRole("button", { name: "Remove from team" }).click();
  await expect(sheet).toContainText("Remove Amit from the team?");
  await expect(sheet).toContainText("Past matches, results and fees stay as they are.");
  await sheet.getByRole("button", { name: "Cancel" }).click();
  expect(await s.activeCount()).toBe(3);
  await sheet.getByRole("button", { name: "Remove from team" }).click();
  await sheet.getByRole("button", { name: "Remove player" }).click();
  await expect(page.getByRole("status")).toContainText("Amit Bhasin removed from the team.");
  await expect(tab(page, "Players (2)")).toBeVisible();
  expect(await s.activeCount()).toBe(2);

  // invite link: says what it does; turning it off asks first and the old link stops working
  await page.getByRole("button", { name: "Invite players" }).click();
  const inv = page.getByRole("dialog", { name: "Invite players" });
  await expect(inv.getByRole("group", { name: "Team invite link" })).toContainText(`/t/${s.code}`);
  await inv.getByRole("button", { name: "Turn off invite link" }).click();
  await inv.getByRole("button", { name: "Keep link" }).click();
  expect((await request.get(`${API}/team-links/${s.code}`)).ok()).toBe(true);
  await inv.getByRole("button", { name: "Turn off invite link" }).click();
  await inv.getByRole("button", { name: "Turn off", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Invite link turned off.");
  const late = await user(request, "Late Larry");
  expect((await request.post(`${API}/team-links/${s.code}/join`, { headers: late.h })).ok()).toBe(false);
  expect(await s.activeCount()).toBe(2);

  // edit: Save waits for a change and a name; a logo replaces the shield; closing with changes asks first
  await tab(page, "Overview").click();
  await expect(page.getByRole("region", { name: s.name }).getByTestId("team-shield")).toBeVisible();
  await page.getByRole("button", { name: "Edit team" }).click();
  const edit = page.getByRole("dialog", { name: "Edit team" });
  await expect(edit.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await edit.getByLabel("Team name").fill("A");
  await expect(edit.getByRole("alert")).toContainText("Enter the team name.");
  await expect(edit.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await edit.getByLabel("Team name").fill("Sector 76 Strikers");
  await page.keyboard.press("Escape");
  await expect(edit).toContainText("Discard your changes?");
  await edit.getByRole("button", { name: "Keep editing" }).click();
  const picture = readFileSync(new URL("../public/images/bowler.jpg", import.meta.url));
  await edit.getByLabel("Team logo file").setInputFiles({ name: "logo.jpg", mimeType: "image/jpeg", buffer: picture });
  await expect(edit.getByRole("button", { name: "Change logo" })).toBeVisible({ timeout: 15_000 });
  await edit.getByLabel("Team logo file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a picture") });
  await expect(edit.getByRole("alert")).toContainText("Choose a JPEG, PNG or WebP picture");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toContainText("Team updated.");
  const hero = page.getByRole("region", { name: "Sector 76 Strikers" });
  await expect(hero.getByTestId("team-logo")).toBeVisible();
  await expect(hero.getByTestId("team-shield")).toHaveCount(0);
  expect(await hero.getByTestId("team-logo").evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
});

test("outsider and pending player: one clear way in, no private lists, and only matches opened to outside players", async ({ page, request }) => {
  const s = await setUp(request, { team_name: "Shaheed Vijay Singh Pathik Sports Club Seniors", area: "Knowledge Park II", city: "Greater Noida", preferred_formats: ["T20", "30_OVER", "T10"] });
  const mate = await user(request, "Mona Member", "bowler");
  await s.join(mate);
  const waiting = await user(request, "Wasim Waiting");
  expect((await request.post(`${API}/teams/${s.id}/join-requests`, { headers: waiting.h })).status()).toBe(204);
  const m = await s.match("Saturday league game", 2);
  await m.seat(mate);                                                             // 2 of 2: squad full
  const out = await user(request, "Olly Outsider");

  await logIn(page, out);
  await page.goto(`/team/${s.id}`);
  const hero = page.getByRole("region", { name: "Shaheed Vijay Singh Pathik Sports Club Seniors" });
  await expect(hero).toContainText("Knowledge Park II, Greater Noida");
  await expect(hero).toContainText("Friendly · T20, 30 overs +1");
  await expect(page.getByText("No upcoming matches yet.")).toBeVisible();          // the match is not open to outside players
  await expect(page.locator("main")).not.toContainText("Saturday league game");
  await expect(page.getByRole("group", { name: "Manage team" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit team" })).toHaveCount(0);
  await tab(page, "Players (2)").click();
  await expect(page.getByRole("list", { name: "Players", exact: true })).not.toContainText("Wasim Waiting");
  await expect(page.getByRole("button", { name: /^Manage |Invite players|Leave team/ })).toHaveCount(0);
  for (const w of [320, 390]) { await page.setViewportSize({ width: w, height: 800 }); for (const t of ["", "?tab=players", "?tab=results"]) { await page.goto(`/team/${s.id}${t}`); await expect(page.getByRole("tablist", { name: "Team profile" })).toBeVisible(); await fits(page); } }
  expect((await page.getByRole("tab", { name: "Results" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // the captain opens the match to outside players: now it shows, without the ground's name, and says it is full
  expect((await request.put(`${API}/matches/${m.id}`, { headers: s.cap.h, data: { open_to_outside: true } })).ok()).toBe(true);
  await page.goto(`/team/${s.id}`);
  const next = page.getByRole("region", { name: "Next match" });
  await expect(next).toContainText("Saturday league game");
  await expect(next).toContainText("Squad full");
  await expect(next).toContainText("All spots are taken for this match.");
  await expect(next).toContainText("Sorkha");
  await expect(next).not.toContainText("Greenfield Stadium");

  // ask once; after that the page says where the request is
  await page.getByRole("button", { name: "Ask to join this team" }).click();
  await expect(page.getByText("Your request is with the captain.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Ask to join/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Your request is with the captain.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Ask to join/ })).toHaveCount(0);
  await expect(tab(page, "Players (2)")).toBeVisible();                            // still two: a request is not a member

  // a team that does not exist says so plainly
  await page.goto("/team/000000000000000000000000");
  await expect(page.getByRole("alert")).toContainText("This team is no longer available.");
});
