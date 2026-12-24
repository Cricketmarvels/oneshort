/**
 * The Captain and Player profiles (/captain/:id, /player/:id): what another person sees, what the owner sees, the
 * one main action for each, and that nothing private is on the page. Synthetic accounts only.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174. Set SHOTS=<dir> to keep screenshots.
 */
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const shot = async (page: Page, name: string, full = false) => { if (process.env.SHOTS) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: full }); } };

async function newUser(request: APIRequestContext, name: string, role = "batsman") {
  const email = `${name.split(" ")[0]!.toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 150", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, name, h, id: (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id as string };
}

async function logIn(page: Page, email: string) {
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/, "New rating questions"]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: "Later" }).click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

const phone = (browser: Browser) => browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, baseURL: process.env.BASE_URL, serviceWorkers: "block" });

/** Next Sunday 7:00 AM IST, at least two days out. */
function nextSunday() {
  const d = new Date(Date.now() + 2 * 86_400_000);
  while (new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "Asia/Kolkata" }).format(d) !== "Sun") d.setTime(d.getTime() + 86_400_000);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
  return { day, start: `${day}T07:00:00+05:30`, end: `${day}T10:30:00+05:30` };
}

test("a player sees a captain's team and next match and asks to join; the captain invites a player", async ({ request, browser }) => {
  const cap = await newUser(request, "Arjun Mehra");
  const bowler = await newUser(request, "Kabir Singh", "bowler");
  const sun = nextSunday();
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const teamName = `Noida Knights ${Date.now() % 10000}`;
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: teamName, location: { lat: 28.57, lng: 77.36 }, area: "Sector 150", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: { team_id: (await t.json()).data.id, title: "Sunday T20", venue: { name: "Sector 150 Sports Ground", address: "Sector 150", area: "Sector 150", city: "Noida" }, location: { lat: 28.57, lng: 77.36 }, start_at: sun.start, end_at: sun.end, timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 11, required_roles: { bowler: 1 }, estimated_expenses_paise: 715000, default_contribution_type: "payee", captain_plays: true, publish: true, open_to_outside: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const match = (await m.json()).data;
  // the bowler: style, a free Sunday morning and a CricHeroes link
  expect((await request.put(`${API}/players/me`, { headers: bowler.h, data: { primary_role: "bowler", secondary_roles: [], batting_style: "right_hand", bowling_style: "right_arm_fast", experience_years: 6, preferred_formats: ["T20"], preferred_days: ["sun"], preferred_timing: ["morning"], previous_teams: [], bio: null, locality: "Sector 150", availability_visibility: "discoverable", home_location: { lat: 28.57, lng: 77.36 }, cricheroes_profile_url: "https://cricheroes.com/player-profile/1234567/kabir-singh" } })).ok()).toBe(true);
  const slot = await request.post(`${API}/availability`, { headers: bowler.h, data: { start_at: `${sun.day}T06:00:00+05:30`, end_at: `${sun.day}T11:00:00+05:30`, status: "available", max_travel_km: 10, location: { lat: 28.57, lng: 77.36 }, location_label: "Sector 150" } });
  expect(slot.ok(), await slot.text()).toBe(true);

  // 1. the player opens the captain's profile
  const pctx = await phone(browser);
  const player = await pctx.newPage();
  await logIn(player, bowler.email);
  await player.goto(`/captain/${cap.id}`);
  await expect(player.getByRole("heading", { level: 1, name: "Arjun Mehra" })).toBeVisible();
  await expect(player.getByText("Captain", { exact: true })).toBeVisible();
  await expect(player.getByText("Recruiting")).toBeVisible();
  await expect(player.getByRole("link", { name: `Open ${teamName}` })).toBeVisible();
  await expect(player.getByRole("heading", { name: "Next match" })).toBeVisible();
  await expect(player.getByRole("img", { name: "1 of 11 places confirmed" })).toBeVisible();
  await expect(player.getByText("Need 1 bowler")).toBeVisible();
  // nothing private on the page
  const text = await player.locator("main").innerText();
  expect(text).not.toContain(cap.email);
  expect(text).not.toMatch(/28\.57|77\.36/);
  await shot(player, "final-captain-public");
  const ask = player.getByRole("button", { name: "Request to join match" });
  await ask.click();
  await expect(player.getByRole("button", { name: "Request sent" })).toBeDisabled();
  await player.reload();
  await expect(player.getByRole("button", { name: "Request sent" })).toBeDisabled();   // asking twice is not offered

  // 2. the captain opens the player's profile and invites them
  const cctx = await phone(browser);
  const captain = await cctx.newPage();
  await logIn(captain, cap.email);
  await captain.goto(`/player/${bowler.id}`);
  await expect(captain.getByRole("heading", { level: 1, name: "Kabir Singh" })).toBeVisible();
  await expect(captain.getByText("Available Sunday")).toBeVisible();
  await expect(captain.getByText("Fast bowler")).toBeVisible();
  await expect(captain.getByText("Right-arm fast · Right-hand bat")).toBeVisible();
  await expect(captain.getByText("Sunday morning")).toBeVisible();
  await expect(captain.getByText("Within 10 km of Sector 150")).toBeVisible();
  await expect(captain.getByRole("link", { name: /View CricHeroes profile/ })).toHaveAttribute("href", /^https:\/\/cricheroes\.com\//);
  await expect(captain.locator("main")).not.toContainText(bowler.email);
  await shot(captain, "final-player-public");
  await captain.getByRole("button", { name: "Invite to match" }).click();
  const sheet = captain.getByRole("dialog", { name: "Invite to a match" });
  await expect(sheet.getByRole("radio", { name: /Sunday T20/ })).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();

  // 3. each sees their own profile with their own main action
  await captain.goto(`/captain/${cap.id}`);
  await expect(captain.getByRole("button", { name: "Find a player" })).toBeVisible();
  await expect(captain.getByText(/Profile \d+% complete/)).toBeVisible();
  await shot(captain, "final-captain-own");
  await captain.getByRole("button", { name: "Player profile" }).click();   // one account, two sides
  await expect(captain).toHaveURL(new RegExp(`/player/${cap.id}$`));
  await expect(captain.getByText("Player", { exact: true })).toBeVisible();
  await player.goto(`/player/${bowler.id}`);
  await expect(player.getByRole("button", { name: "Find a match" })).toBeVisible();
  await expect(player.getByRole("button", { name: "Edit profile" })).toBeVisible();
  await shot(player, "final-player-own");
  await shot(player, "final-player-own-full", true);

  // 4. the owner's share card is made on the phone and can be previewed in three shapes
  await player.getByRole("button", { name: "Share this profile" }).click();
  const share = player.getByRole("dialog", { name: "Share your card" });
  await expect(share.getByRole("img", { name: /Your OneShort card: Kabir Singh/ })).toBeVisible();
  await shot(player, "share-player-card");
  await share.getByRole("radio", { name: /Story/ }).click();
  await expect(share.getByRole("img", { name: /Your OneShort card/ })).toBeVisible();
  await expect(share.getByText(/Never your number, email or exact location/)).toBeVisible();

  // 5. no sideways scroll on a small phone
  await player.setViewportSize({ width: 320, height: 640 });
  await player.goto(`/captain/${cap.id}`);
  await expect(player.getByRole("heading", { level: 1, name: "Arjun Mehra" })).toBeVisible();
  expect(await player.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(match.id).toBeTruthy();
  await pctx.close(); await cctx.close();
});

test("a profile that does not exist says so, and a blocked person cannot open the profile", async ({ request, browser }) => {
  const a = await newUser(request, "Blocker Bose");
  const b = await newUser(request, "Blocked Bhat");
  expect((await request.post(`${API}/users/${b.id}/block`, { headers: a.h })).ok()).toBe(true);
  const ctx = await phone(browser);
  const page = await ctx.newPage();
  await logIn(page, b.email);
  await page.goto(`/player/${a.id}`);
  await expect(page.getByRole("heading", { name: "This profile isn't available" })).toBeVisible();
  await page.goto("/player/0123456789abcdef01234567");
  await expect(page.getByRole("heading", { name: "This profile isn't available" })).toBeVisible();
  await ctx.close();
});
