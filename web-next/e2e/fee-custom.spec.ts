/**
 * Split a match fee with a different fee for some players: the captain waives one person and types ₹250 for
 * another before splitting; the rest share what is left, and it survives a reload.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

test("captain waives one player and sets an amount for another", async ({ page, request }) => {
  const r = await request.post(`${API}/auth/login`, { data: { email: "rahul.menon@example.in", password: PW } });
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const old = (await (await request.get(`${API}/matches`, { headers: h, params: { role: "captain", when: "upcoming", page_size: 100 } })).json()).data as Array<{ id: string; title: string }>;
  for (const o of old.filter((x) => /^Fee test /.test(x.title))) await request.post(`${API}/matches/${o.id}/cancel`, { headers: h, data: { reason: "e2e cleanup" } });
  const teamId = (await (await request.get(`${API}/dashboard`, { headers: h })).json()).data.my_teams[0].id as string;
  const v = (await (await request.get(`${API}/venues`, { headers: h, params: { q: "Sector" } })).json()).data[0];
  const start = new Date(Date.now() + (5 + Math.floor(Math.random() * 100)) * 86_400_000); start.setUTCHours(11, 0, 0, 0);
  const title = `Fee test ${Date.now().toString(36)}`;
  const m = await request.post(`${API}/matches`, { headers: h, data: {
    team_id: teamId, title, description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const id = (await m.json()).data.id as string;
  const e = await request.post(`${API}/matches/${id}/expenses`, { headers: h, data: { label: "Ground", category: "ground", amount_paise: 150_000 } });
  expect(e.ok(), await e.text()).toBe(true);

  await page.goto("/login");
  await page.getByLabel("Email").fill("rahul.menon@example.in");
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto(`/fee?ledger=${id}&title=${encodeURIComponent(title)}&view=edit&step=2`);
  await expect(page.getByRole("heading", { name: "Who's sharing the cost?" })).toBeVisible({ timeout: 15_000 });
  // step 3 ("Check the fees") shows what each player pays; look, then come back to step 2
  const check = async (paying: number) => {
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText(`Each player · ${paying} paying`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Updating the fees…")).toHaveCount(0, { timeout: 15_000 });
  };
  const back = () => page.getByText("Back", { exact: true }).click();

  // two guests join the captain: three people, ₹1,500, so ₹500 each to begin with
  for (const name of ["Waived Guest", "Half Guest"]) {
    await page.getByRole("button", { name: "Add player" }).first().click();
    await page.getByLabel("Player name").fill(name);
    await page.getByRole("button", { name: `Add “${name}”` }).click();
    await page.getByRole("button", { name: "Done" }).click();
  }
  await check(3);
  await back();

  await page.getByRole("button", { name: "Set different amounts" }).click();
  await expect(page.getByText(/Leave blank to split equally \(now ₹500 each\)/)).toBeVisible();
  await page.getByLabel("Fee for Waived Guest").fill("0");
  await page.getByLabel("Fee for Half Guest").fill("250");
  await expect(page.getByText("Plays free", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Pays ₹250", { exact: true })).toBeVisible();

  // the preview recalculates by itself: the captain now carries the rest (₹1,250)
  await check(2);
  await expect(page.getByText("Own amount")).toBeVisible();
  await expect(page.getByText("₹1,250").first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: "e2e/out/fee-custom.png" });
  await back();

  const st = (await (await request.get(`${API}/matches/${id}/settlements`, { headers: h })).json()).data[0];
  const by = Object.fromEntries(st.lines.map((l: { player: { full_name: string }; amount_paise: number; exempt: boolean; adjusted: boolean }) => [l.player.full_name, l]));
  expect(by["Waived Guest"].amount_paise).toBe(0); expect(by["Waived Guest"].exempt).toBe(true);
  expect(by["Half Guest"].amount_paise).toBe(25_000); expect(by["Half Guest"].adjusted).toBe(true);
  expect(st.lines.reduce((a: number, l: { amount_paise: number }) => a + l.amount_paise, 0)).toBe(150_000);

  // reopening the page keeps both choices, and the waived guest is still in the split
  await page.reload();
  await expect(page.getByLabel("Fee for Waived Guest")).toHaveValue("0", { timeout: 15_000 });
  await expect(page.getByLabel("Fee for Half Guest")).toHaveValue("250");
  // clearing the box puts the player back on the equal share
  await page.getByLabel("Fee for Waived Guest").fill("");
  await check(3);
  await back();
  // an amount bigger than the whole fee is refused with a plain message
  await page.getByLabel("Fee for Half Guest").fill("5000");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(/add up to more than the total fee/)).toBeVisible({ timeout: 15_000 });
  await request.post(`${API}/matches/${id}/cancel`, { headers: h, data: { reason: "e2e cleanup" } });
});
