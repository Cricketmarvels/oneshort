/**
 * "Allow players outside your team" (was "Look for players from outside"): a per-match switch on the captain's match page. While it is on (and the match
 * has open spots) players nearby see the team under "Teams looking for players" on their home; off hides it.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

async function newUser(request: APIRequestContext, name: string) {
  const email = `${name.split(" ")[0].toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, h, id: (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id as string };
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

test("captain switches Allow players outside your team on and off; the player's home follows", async ({ page, request, browser }) => {
  const cap = await newUser(request, "Omar Outside");
  const p = await newUser(request, "Pia Passerby");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const teamName = `Outside XI ${Date.now() % 100000}`;
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: teamName, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const start = new Date(Date.now() + 3 * 86_400_000);
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: { team_id: (await t.json()).data.id, title: "Sunday T20", venue: { name: "Sector 50 Ground", address: "Sector 50", area: "Sector 50", city: "Noida" }, location: { lat: 28.57, lng: 77.36 }, start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 11, required_roles: {}, estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const match = (await m.json()).data;
  expect(match.open_to_outside).toBe(false);   // off unless the captain says so

  const ctx = await browser.newContext({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, baseURL: process.env.BASE_URL, serviceWorkers: "block" });
  const player = await ctx.newPage();
  await logIn(player, p.email);
  await player.goto("/");
  // the team's own card under "Teams looking for players" (its open game is listed under "Games for you" either way)
  const teamCard = player.getByRole("article", { name: teamName, exact: true });
  await expect(player.getByRole("heading", { name: "Games for you" })).toBeVisible();
  await expect(teamCard).toHaveCount(0);

  await logIn(page, cap.email);
  await page.goto(`/match/${match.id}`);
  const sw = page.getByRole("switch", { name: "Allow players outside your team" });
  await expect(sw).toHaveAttribute("aria-checked", "false");
  if (process.env.SHOTS) await sw.scrollIntoViewIfNeeded().then(() => page.screenshot({ path: `${process.env.SHOTS}/outside-off.png` }));
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(/^On\. Players nearby see your team/)).toBeVisible();
  if (process.env.SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/outside-on.png` }); }

  await player.reload();
  await expect(player.getByRole("heading", { name: "Teams looking for players" })).toBeVisible();
  await expect(teamCard).toBeVisible();
  if (process.env.SHOTS) { await teamCard.scrollIntoViewIfNeeded(); await player.screenshot({ path: `${process.env.SHOTS}/outside-player-home.png` }); }

  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await player.reload();
  await expect(player.getByRole("heading", { name: "Games for you" })).toBeVisible();
  await expect(teamCard).toHaveCount(0);
  await ctx.close();
});
