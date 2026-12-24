/**
 * Captain makes a team member co-captain: the member is told, their Captain hub switches on, and the team page
 * shows them the manager tools. Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const CTX = { baseURL: process.env.BASE_URL, viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true };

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
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: "Later" }).click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

test("captain makes a member co-captain and the member gets the captain tools", async ({ browser, request }) => {
  const cap = await newUser(request, "Vikram Lead");
  const mate = await newUser(request, "Sana Deputy");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const teamName = `Deputy XI ${Date.now() % 100000}`;
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: teamName, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  expect((await request.post(`${API}/teams/${teamId}/members`, { headers: cap.h, data: { user_id: mate.id } })).ok()).toBe(true);
  expect((await request.post(`${API}/teams/${teamId}/membership/accept`, { headers: mate.h })).ok()).toBe(true);
  expect((await (await request.get(`${API}/users/me`, { headers: mate.h })).json()).data.roles).not.toContain("captain");

  // Captain: Team players → Sana → Make co-captain.
  const capCtx = await browser.newContext(CTX);
  const page = await capCtx.newPage();
  await logIn(page, cap.email);
  await page.goto(`/team/${teamId}`);
  await page.getByRole("tab", { name: /^Players/ }).click();
  await page.getByRole("button", { name: "Manage Sana Deputy" }).click();
  await expect(page.getByText(/A co-captain manages .* with you/)).toBeVisible();
  await page.screenshot({ path: "e2e/out/cocap-1-sheet.png" });
  await page.getByRole("button", { name: "Make co-captain" }).click();
  await expect(page.getByText("Sana Deputy is now co-captain. Their captain tools are switched on.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Sana Deputy, Co-captain/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Co-captain: Sana Deputy/ })).toBeVisible();   // and under the captain at the top
  await capCtx.close();

  // Co-captain: told, captain hub on, manages the team.
  const mateCtx = await browser.newContext(CTX);
  const p2 = await mateCtx.newPage();
  await logIn(p2, mate.email);
  await expect(p2.getByRole("tab", { name: "Captain hub" })).toBeVisible({ timeout: 15_000 });
  await p2.goto("/notifications");
  await p2.getByText(`You're now co-captain of ${teamName}`).click();
  await p2.waitForURL(`**/team/${teamId}`);
  await expect(p2.getByRole("group", { name: "Manage team" })).toBeVisible();
  await expect(p2.getByRole("link", { name: "New match" })).toBeVisible();
  await p2.screenshot({ path: "e2e/out/cocap-2-member-manages.png" });
  // Only the captain changes roles: the co-captain's sheet on the captain has no role buttons.
  await p2.getByRole("tab", { name: /^Players/ }).click();
  await expect(p2.getByRole("button", { name: "Invite players" })).toBeVisible();
  await expect(p2.getByRole("button", { name: /^Manage / })).toHaveCount(0);   // nobody but the captain and themself in the team
  await expect(p2.getByRole("button", { name: "Make co-captain" })).toHaveCount(0);
  await mateCtx.close();
});
