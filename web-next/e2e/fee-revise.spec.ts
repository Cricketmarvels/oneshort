/**
 * Revising a shared fee split.
 *  - Adding a player's earlier due raises that player's fee only: nobody else's amount moves, and players added
 *    by hand (guests) stay in the split, even when the split was changed elsewhere after this screen was opened.
 *  - "Status quo" throws the revision away and goes back to the split exactly as it was shared.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
type Line = { player: { full_name: string }; amount_paise: number; share_paise: number; prior_paise: number };
type St = { id: string; version: number; settlement_status: string; eligible_players: number; lines: Line[] };

async function sharedSplit(request: APIRequestContext, guests: string[]) {
  const name = `Dues Captain ${Date.now().toString(36)}`;
  const email = `duescap${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1990-02-02", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  expect((await request.post(`${API}/captains/me/enable`, { headers: h })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: h, data: { team_name: `Dues XI ${Date.now() % 100000}`, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const v = (await (await request.get(`${API}/venues`, { headers: h, params: { q: "Sector" } })).json()).data[0];
  const start = new Date(Date.now() + 6 * 86_400_000);
  const title = `Dues test ${Date.now().toString(36)}`;
  const m = await request.post(`${API}/matches`, { headers: h, data: {
    team_id: teamId, title, description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const id = (await m.json()).data.id as string;
  expect((await request.post(`${API}/matches/${id}/expenses`, { headers: h, data: { label: "Ground", category: "ground", amount_paise: 600_000 } })).ok()).toBe(true);
  const share = async (names: string[], reason?: string) => {
    const d = await request.post(`${API}/matches/${id}/settlements`, { headers: h, data: { extra_players: names.map((n) => ({ name: n })), revision_reason: reason ?? null } });
    expect(d.ok(), await d.text()).toBe(true);
    const p = await request.post(`${API}/settlements/${(await d.json()).data.id}/publish`, { headers: h, data: {} });
    expect(p.ok(), await p.text()).toBe(true);
  };
  await share(guests);
  const versions = async () => (await (await request.get(`${API}/matches/${id}/settlements`, { headers: h })).json()).data as St[];
  return { h, id, title, name, email, share, versions };
}

const amounts = (st: St) => Object.fromEntries(st.lines.map((l) => [l.player.full_name, l.amount_paise]));

test("a player's earlier due raises only that player's fee, and Discard changes restores the shared fees", async ({ page, request }) => {
  const s = await sharedSplit(request, ["Abhiram", "Abhay"]);   // captain + two guests: ₹6,000, so ₹2,000 each
  const shared = (await s.versions()).find((v) => v.settlement_status === "published")!;
  expect(amounts(shared)).toEqual({ [s.name]: 200_000, Abhiram: 200_000, Abhay: 200_000 });

  await page.goto("/login");
  await page.getByLabel("Email").fill(s.email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto(`/fee?ledger=${s.id}&title=${encodeURIComponent(s.title)}`);
  await page.getByRole("button", { name: "Edit player shares" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Who's sharing the cost?" })).toBeVisible();

  // one guest still owes ₹500 from before
  await page.getByLabel("Paste list").fill("1. Abhay - 500");
  await page.getByRole("button", { name: "Read list" }).click();
  await expect(page.getByText(/Read 1 line: 1 playing this match/)).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Each player · 3 paying")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Updating the fees…")).toHaveCount(0, { timeout: 15_000 });
  const draft = (await s.versions()).find((v) => v.settlement_status === "draft")!;
  expect(draft.eligible_players).toBe(3);   // both guests are still in
  expect(amounts(draft)).toEqual({ [s.name]: 200_000, Abhiram: 200_000, Abhay: 250_000 });   // only Abhay moved
  await page.getByRole("button", { name: "Discard changes" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "e2e/out/fee-revise-1-draft.png" });

  // Discard changes asks first; "Keep editing" changes nothing
  await page.getByRole("button", { name: "Discard changes" }).click();
  const ask = page.getByRole("dialog", { name: "Discard your changes?" });
  await expect(ask).toContainText("Players will continue to see the last shared fees.");
  await ask.getByRole("button", { name: "Keep editing" }).click();
  await expect(ask).toBeHidden();
  expect((await s.versions()).some((v) => v.settlement_status === "draft")).toBe(true);
  // Discard changes: the revision is gone, the shared fees are untouched
  await page.getByRole("button", { name: "Discard changes" }).click();
  await ask.getByRole("button", { name: "Discard changes" }).click();
  await expect(page.getByText("Changes discarded. Players still see the last shared fees.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/^Each player · /)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Discard changes" })).toHaveCount(0);
  await page.goto(`/fee?ledger=${s.id}&view=edit&step=2`);
  await expect(page.getByLabel("Remove Abhay")).toHaveCount(1);   // still in "Added for this match"; the pasted due row is gone
  await page.screenshot({ path: "e2e/out/fee-revise-2-status-quo.png" });
  const after = await s.versions();
  expect(after.map((v) => v.settlement_status)).toEqual(["published"]);
  expect(amounts(after[0]!)).toEqual(amounts(shared));
});

test("a split changed elsewhere while this screen was open: revising keeps every player it now has", async ({ page, request }) => {
  const s = await sharedSplit(request, ["Abhiram"]);   // captain + one guest: ₹3,000 each
  await page.goto("/login");
  await page.getByLabel("Email").fill(s.email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  const url = `/fee?ledger=${s.id}&title=${encodeURIComponent(s.title)}`;
  await page.goto(url);
  await expect(page.getByRole("button", { name: "Edit player shares" })).toBeVisible({ timeout: 15_000 });   // this screen has now seen the one-guest split

  // meanwhile (say, on the captain's other phone) a second guest is added and the split shared again: ₹2,000 each
  await s.share(["Abhiram", "Abhay"], "Abhay also played");
  // leave the fee screen and come back without reloading the app: it still holds the older copy
  await page.evaluate(() => { history.pushState({}, "", "/me"); window.dispatchEvent(new PopStateEvent("popstate")); });
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByRole("heading", { name: "Match fees" })).toHaveCount(0);   // really left the fee screen
  await page.goBack();
  await expect(page).toHaveURL(/\/fee\?/);
  await expect(page.getByRole("heading", { name: "Match fees" })).toBeVisible();
  await page.getByRole("button", { name: "Edit player shares" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Remove Abhay")).toBeVisible({ timeout: 15_000 });   // the newer split has arrived

  await page.getByLabel("Paste list").fill("Abhiram - 300");
  await page.getByRole("button", { name: "Read list" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Each player · 3 paying")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Updating the fees…")).toHaveCount(0, { timeout: 15_000 });
  const draft = (await s.versions()).find((v) => v.settlement_status === "draft")!;
  expect(amounts(draft)).toEqual({ [s.name]: 200_000, Abhiram: 230_000, Abhay: 200_000 });   // nobody dropped, only Abhiram moved
});
