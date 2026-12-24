/**
 * A captain who plays in their own match sees it on the Player side too: home lists it under "Your matches",
 * "Next game" points at a match, and the Matches tab opens on "I play" with the match in it.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

test("captain's own match shows on the player side", async ({ page, request }) => {
  const r = await request.post(`${API}/auth/login`, { data: { email: "rahul.menon@example.in", password: PW } });
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  // cancel matches left behind by earlier test runs, so this one lands on the first page of the list
  const old = (await (await request.get(`${API}/matches`, { headers: h, params: { role: "captain", when: "upcoming", page_size: 100 } })).json()).data as Array<{ id: string; title: string }>;
  for (const o of old.filter((x) => /^(Captain plays|Join test|Peek test|Chat test|Share test) /.test(x.title))) await request.post(`${API}/matches/${o.id}/cancel`, { headers: h, data: { reason: "e2e cleanup" } });
  const teamId = (await (await request.get(`${API}/dashboard`, { headers: h })).json()).data.my_teams[0].id as string;
  const v = (await (await request.get(`${API}/venues`, { headers: h, params: { q: "Sector" } })).json()).data[0];
  const start = new Date(Date.now() + (5 + Math.floor(Math.random() * 170)) * 86_400_000); start.setUTCHours(11, 0, 0, 0);
  const title = `Captain plays ${Date.now().toString(36)}`;
  const m = await request.post(`${API}/matches`, { headers: h, data: {
    team_id: teamId, title, description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);

  await page.goto("/login");
  await page.getByLabel("Email").fill("rahul.menon@example.in");
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  // Captain hub: "Find players" replaces "My teams" and points at a match that's short
  await expect(page.getByText("My teams", { exact: true })).toHaveCount(0);
  const findC = page.getByRole("region", { name: "Next match" }).getByRole("link", { name: /^Find (players|the last player)$/ });
  await expect(findC).toBeVisible({ timeout: 15_000 });
  // the seeded captain may have an old match with no result: put that pop-up off first, so it cannot open mid-test
  await page.getByRole("dialog", { name: "Add the match result" }).getByRole("button", { name: "Later" }).click({ timeout: 3000 }).catch(() => undefined);
  await expect(page.getByRole("dialog", { name: "Add the match result" })).toHaveCount(0);
  await page.waitForTimeout(600);
  await page.screenshot({ path: "e2e/out/cards-captain.png" });
  await findC.click();
  await expect(page).toHaveURL(/\/match\/[a-f0-9]{24}\/players(\?way=one-short)?$/);
  // the card opens Auto invite on the test stack; "How many" is now the role buttons under the message box
  const roles = page.getByRole("group", { name: "Add players by role" });
  await expect(roles.getByRole("button", { name: "Add a bowler" })).toBeVisible();
  await roles.getByRole("button", { name: "Add a bowler" }).click();
  await roles.getByRole("button", { name: "One more bowler" }).click();
  await expect(roles.getByRole("group", { name: "2 bowlers" })).toBeVisible();
  await page.screenshot({ path: "e2e/out/how-many-open.png" });
  await roles.getByRole("button", { name: "One bowler fewer" }).click();
  await roles.getByRole("button", { name: "One bowler fewer" }).click();
  await expect(roles.getByRole("button", { name: "Add a bowler" })).toBeVisible();
  await page.getByRole("tab", { name: "Browse players" }).click();
  await expect(page.getByRole("radiogroup", { name: "Playing role" })).toBeVisible();
  await page.goBack();
  await page.getByRole("tab", { name: "Player", exact: true }).click();
  await page.getByRole("dialog", { name: "Find your rating out of 10" }).getByRole("button", { name: "Later" }).click();
  // Player side: "Find players" replaces "Your rating", for the match he runs and plays in
  await expect(page.getByText("Your rating", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Find a player: \d+ short/ })).toBeVisible({ timeout: 15_000 });

  await expect(page.getByRole("heading", { name: "Your matches" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Next game" }).getByRole("link", { name: /^View match/ })).toBeVisible();          // Next game card points at a match
  await page.waitForTimeout(600);
  await page.screenshot({ path: "e2e/out/player-your-matches.png", fullPage: true });

  await page.getByRole("link", { name: "Matches" }).first().click();
  await expect(page.getByRole("tab", { name: "I play" })).toHaveAttribute("aria-selected", "true");
  await page.getByText(title).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await page.waitForTimeout(600);   // let the page transition finish before the screenshot
  await page.screenshot({ path: "e2e/out/player-match-detail.png" });
});
