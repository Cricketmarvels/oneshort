/**
 * Match fees, Player payments and My match fee, against the local stack. Fictional accounts and amounts; the stack's
 * message simulator is on, so no WhatsApp, push or email leaves the machine.
 *
 * What is checked: every figure on screen is the server's; a part payment, a full payment and a correction each land
 * once; a player sees only their own fee (the page and the server replies both); reminders skip players who are
 * paid or waiting; the screens fit a 320px phone.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the local stack");
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });

const API = "http://127.0.0.1:8002/api/v1";
const PW = "E2ePlayr2026!";
type U = { email: string; name: string; id: string; h: { Authorization: string } };
type Summary = Record<string, number> & { remind_next_at: string | null };
type Rec = { player: { id: string; full_name: string }; amount_paise: number; balance_paise: number; credited_paise: number; status: string; receipts: { amount_paise: number; taken_back_at: string | null }[] };
type Dash = { summary: Summary | null; records: Rec[]; viewer_is_manager: boolean; settlement: { lines: unknown[] } };

const rs = (paise: number) => `₹${new Intl.NumberFormat("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(paise / 100)}`;

async function user(request: APIRequestContext, name: string): Promise<U> {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1992-03-03", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, name, h, id: (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id };
}

/** A captain, three players with the app and one guest: ₹3,000 between five, ₹600 each. One player also owes ₹400 from before. */
async function sharedMatch(request: APIRequestContext, opts: { share?: boolean } = {}) {
  const tag = Date.now().toString(36);
  const cap = await user(request, `Fee Captain ${tag}`);
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  await request.put(`${API}/users/me`, { headers: cap.h, data: { fee_upi_id: "feecaptain@okaxis" } });
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Fee XI ${Date.now() % 100000}`, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const start = new Date(Date.now() + 6 * 86_400_000);
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: {
    team_id: (await t.json()).data.id, title: `Fee test ${tag}`, description: null, venue: { name: "Sector 50 Ground", address: "Sector 50", area: "Sector 50", city: "Noida" }, location: { lat: 28.57, lng: 77.36 },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 11,
    required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 }, estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const id = (await m.json()).data.id as string;
  if (opts.share === false) return { cap, id, players: [] as U[], sid: "", dash: async () => ({}) as Dash };
  expect((await request.post(`${API}/matches/${id}/expenses`, { headers: cap.h, data: { label: "Ground", category: "ground", amount_paise: 300_000 } })).ok()).toBe(true);
  const players = [await user(request, `Asha Owes ${tag}`), await user(request, `Bina Player ${tag}`), await user(request, `Chirag Player ${tag}`)];
  const d = await request.post(`${API}/matches/${id}/settlements`, { headers: cap.h, data: {
    extra_players: [...players.map((p) => ({ name: p.name, user_id: p.id })), { name: "Gopal Guest" }], upi_id: "feecaptain@okaxis",
    manual_dues: [{ player_id: players[0]!.id, amount_paise: 40_000, note: "Previous dues" }] } });
  expect(d.ok(), await d.text()).toBe(true);
  const sid = (await d.json()).data.id as string;
  expect((await request.post(`${API}/settlements/${sid}/publish`, { headers: cap.h, data: {} })).ok()).toBe(true);
  const dash = async (as: U = cap) => (await (await request.get(`${API}/settlements/${sid}/payments`, { headers: as.h })).json()).data as Dash;
  return { cap, id, players, sid, dash };
}

async function logIn(page: Page, u: U, view: "captain" | "player" = "captain") {
  await page.goto("/login");
  await page.evaluate((v) => { localStorage.setItem("oneshort.view", v); localStorage.setItem("oneshort.installSnooze", String(Date.now() + 9e9)); }, view);
  await page.getByLabel("Email").fill(u.email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((x) => !x.pathname.startsWith("/login"));
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("Match fees shows the server's figures, with this match and earlier dues kept apart", async ({ page, request }) => {
  const s = await sharedMatch(request);
  const sum = (await s.dash()).summary!;
  // the server's own identities, to the paisa
  expect(sum.match_cost_paise).toBe(300_000);
  expect(sum.earlier_payable_paise).toBe(40_000);
  expect(sum.outstanding_paise).toBe(sum.match_outstanding_paise + sum.earlier_outstanding_paise);
  expect(sum.match_received_paise + sum.match_outstanding_paise).toBe(sum.match_payable_paise);

  await logIn(page, s.cap);
  await page.goto(`/fee?ledger=${s.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Match fees" })).toBeVisible();
  const card = page.getByTestId("fee-summary");
  await expect(card).toContainText("Still to collect");
  await expect(card).toContainText(rs(sum.outstanding_paise));          // ₹3,400: five shares and one earlier due
  await expect(card).toContainText("5 players · Includes earlier dues");
  await card.getByRole("button", { name: "See breakdown" }).click();
  const bd = page.getByTestId("fee-breakdown");
  await expect(bd).toContainText(`This match remaining${rs(300_000)}`);
  await expect(bd).toContainText(`Earlier unpaid fees${rs(40_000)}`);
  await expect(bd).toContainText(`Total still to collect${rs(340_000)}`);
  const match = page.getByTestId("this-match");
  await expect(match).toContainText(`Match cost${rs(300_000)}`);
  await expect(match).toContainText("Marked as paid₹0");
  await expect(match).toContainText("5 players");
  await expect(match).not.toContainText("%");                           // no progress figure mixing two scopes
  await expect(page.getByRole("region", { name: "Your share" })).toContainText("₹600");
  await expect(page.getByRole("region", { name: "Your share" })).toContainText("Unpaid");
  await expect(page.locator("main")).not.toContainText(/Match expenses|Revise split|Status quo|Outstanding|Participants/);
  await fits(page);
});

test("Player payments: part payment, full payment, correction, each recorded once", async ({ page, request }) => {
  const s = await sharedMatch(request);
  const [asha, bina] = s.players as [U, U, U];
  await logIn(page, s.cap);
  await page.goto(`/fee?ledger=${s.id}`);
  await page.getByRole("button", { name: /View payments/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Player payments" })).toBeVisible();

  // Unpaid is chosen first, and the counts are the server's
  await expect(page.getByRole("tab", { name: "Unpaid (5)" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Paid (0)" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "All (5)" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Gopal Guest/ })).toContainText("Guest");
  await expect(page.locator("main")).not.toContainText("Pending");

  // the biggest amount first; opening the row shows where it comes from
  const row = page.getByRole("button", { name: new RegExp(`^${asha.name}`) });
  await expect(row).toContainText("₹1,000");
  await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
  const main = page.locator("main");
  await expect(main).toContainText("This match₹600");
  await expect(main).toContainText("Earlier dues");
  await expect(main).toContainText("Total₹1,000");

  // part payment: ₹400 of ₹1,000
  await page.getByRole("button", { name: "Mark as paid" }).click();
  const sheet = page.getByRole("dialog", { name: "Confirm payment" });
  await expect(sheet).toContainText("Only confirm after you receive the money.");
  const amount = sheet.getByLabel("Amount received in rupees");
  await expect(amount).toHaveValue("1000");
  await amount.fill("0");
  await expect(sheet.getByRole("button", { name: /^Confirm/ })).toBeDisabled();
  await amount.fill("5000");
  await expect(sheet).toContainText("That is more than the ₹1,000 still to pay.");
  await expect(sheet.getByRole("button", { name: /^Confirm/ })).toBeDisabled();
  await amount.fill("400");
  await expect(sheet).toContainText("Remaining after payment: ₹600");
  await sheet.getByRole("radio", { name: "Cash" }).click();
  await sheet.getByRole("button", { name: "Confirm amount received" }).click();
  await expect(sheet).toBeHidden();
  await expect(row).toContainText("₹600");
  await expect(row).toContainText("Partly paid");
  await expect(page.getByRole("tab", { name: "Unpaid (5)" })).toBeVisible();        // a part-paid player is still unpaid
  let rec = (await s.dash()).records.find((r) => r.player.id === asha.id)!;
  expect([rec.credited_paise, rec.balance_paise, rec.status, rec.receipts.length]).toEqual([40_000, 60_000, "pending", 1]);

  // the rest in full
  await page.getByRole("button", { name: "Mark as paid" }).click();
  await expect(amount).toHaveValue("600");
  await sheet.getByRole("button", { name: "Confirm payment" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("tab", { name: "Unpaid (4)" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Paid (1)" })).toBeVisible();
  rec = (await s.dash()).records.find((r) => r.player.id === asha.id)!;
  expect([rec.status, rec.balance_paise, rec.receipts.length]).toEqual(["paid", 0, 2]);
  const sum = (await s.dash()).summary!;
  expect(sum.received_paise).toBe(100_000);
  expect([sum.match_received_paise, sum.earlier_received_paise]).toEqual([60_000, 40_000]);
  expect(sum.outstanding_paise).toBe(240_000);

  // a payment marked by mistake: needs a reason, and the history is kept
  await page.getByRole("button", { name: new RegExp(`^${bina.name}`) }).click();
  await page.getByRole("button", { name: "Mark as paid" }).click();
  await sheet.getByRole("button", { name: "Confirm payment" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("tab", { name: "Paid (2)" }).click();
  await page.getByRole("button", { name: new RegExp(`^${bina.name}`) }).click();
  await page.getByRole("button", { name: "Correct payment" }).click();
  const fix = page.getByRole("dialog", { name: "Correct payment" });
  await expect(fix.getByRole("button", { name: "Correct payment" })).toBeDisabled();
  await fix.getByPlaceholder(/Marked the wrong player/).fill("Marked the wrong player");
  await fix.getByRole("button", { name: "Correct payment" }).click();
  await expect(fix).toBeHidden();
  await expect(page.getByRole("tab", { name: "Paid (1)" })).toBeVisible();
  rec = (await s.dash()).records.find((r) => r.player.id === bina.id)!;
  expect([rec.status, rec.balance_paise, rec.receipts.length, !!rec.receipts[0]!.taken_back_at]).toEqual(["pending", 60_000, 1, true]);
  await fits(page);
});

test("reminders: confirmation first, paid and waiting players left out, then paused", async ({ page, request }) => {
  const s = await sharedMatch(request);
  const [asha, bina, chirag] = s.players as [U, U, U];
  // Bina says she has paid; Chirag is marked paid. Only Asha is left to remind in the app (the guest has no app).
  expect((await request.post(`${API}/settlements/${s.sid}/payments/me/paid`, { headers: bina.h, data: { method: "upi" } })).ok()).toBe(true);
  expect((await request.post(`${API}/settlements/${s.sid}/payments/${chirag.id}/mark-paid`, { headers: s.cap.h, data: {} })).ok()).toBe(true);
  expect((await s.dash()).summary!.remindable_count).toBe(1);

  await logIn(page, s.cap);
  await page.goto(`/fee?ledger=${s.id}&view=payments`);
  await expect(page.getByRole("tab", { name: "Says paid (1)" })).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(`^${bina.name}`) })).toContainText("Says they paid");
  await page.getByRole("button", { name: "Remind 1 player" }).click();
  const sheet = page.getByRole("dialog", { name: "Send payment reminders?" });
  await sheet.getByRole("button", { name: "View players" }).click();
  await expect(sheet).toContainText(asha.name);
  await expect(sheet).not.toContainText(bina.name);
  await expect(sheet).not.toContainText(chirag.name);
  await expect(sheet).toContainText("Not reminded: 1 player who said they paid.");
  await expect(sheet).toContainText("Gopal Guest is a guest without the app.");
  await sheet.getByRole("button", { name: "Send reminders" }).click();
  await expect(page.getByText(/1 reminder queued/)).toBeVisible();          // queued, never "delivered"
  await expect(page.locator("main")).not.toContainText(/delivered/i);
  await expect(page.getByRole("button", { name: /^Remind/ })).toBeDisabled();   // paused for an hour
  // the UPI row opens the captain's own ID
  await page.getByRole("button", { name: /Your UPI ID/ }).click();
  await expect(page.getByRole("dialog", { name: "Your UPI ID" })).toContainText("feecaptain@okaxis");
});

test("Share unpaid list on WhatsApp: only the players who still owe, in plain words", async ({ page, request }) => {
  const s = await sharedMatch(request);
  const [asha, bina, chirag] = s.players as [U, U, U];
  // Chirag has paid. Bina says she has paid, which the captain has not confirmed yet.
  expect((await request.post(`${API}/settlements/${s.sid}/payments/${chirag.id}/mark-paid`, { headers: s.cap.h, data: {} })).ok()).toBe(true);
  expect((await request.post(`${API}/settlements/${s.sid}/payments/me/paid`, { headers: bina.h, data: { method: "upi" } })).ok()).toBe(true);

  await logIn(page, s.cap);
  await page.goto(`/fee?ledger=${s.id}`);
  await page.getByRole("button", { name: "Share unpaid list on WhatsApp" }).click();
  const sheet = page.getByRole("dialog", { name: "Unpaid players only" });
  await expect(sheet).toContainText("Match fee: payment pending");
  await expect(sheet).toContainText("Yet to pay (4):");
  await expect(sheet).toContainText(`${asha.name}: ₹1,000`);                       // her share plus her earlier dues
  await expect(sheet).toContainText(`${bina.name}: ₹600 (says paid, to be confirmed)`);
  await expect(sheet).toContainText("Gopal Guest: ₹600");
  await expect(sheet).toContainText("Total pending: ₹2,800");
  await expect(sheet).toContainText("UPI ID: feecaptain@okaxis");
  await expect(sheet).toContainText("Please pay and reply here once done. Thank you.");
  await expect(sheet).not.toContainText(chirag.name);                                 // paid: not named at all
  await expect(sheet).not.toContainText("Expenses");
  await expect(sheet).toContainText("Nobody who has paid is named.");
  await expect(sheet.getByRole("button", { name: "Copy" })).toBeVisible();
  // the WhatsApp button opens WhatsApp with exactly this text; the app itself sends nothing
  await page.evaluate(() => { (window as unknown as { opened: string[] }).opened = []; window.open = (u) => { (window as unknown as { opened: string[] }).opened.push(String(u)); return null; }; });
  await sheet.getByRole("button", { name: "WhatsApp" }).click();
  const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatch(/^https:\/\/wa\.me\/\?text=/);
  const sent = decodeURIComponent(opened[0]!.split("text=")[1]!);
  expect(sent.startsWith("*Match fee: payment pending*")).toBe(true);
  expect(sent).not.toContain(chirag.name);
  expect(sent).not.toMatch(/\p{Extended_Pictographic}/u);                            // sober: no emoji
  await fits(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: "e2e/out/fee-unpaid-message.png" });

  // the same message from Player payments
  await page.goto(`/fee?ledger=${s.id}&view=payments`);
  await page.getByRole("button", { name: "Share unpaid list on WhatsApp" }).click();
  await expect(page.getByRole("dialog", { name: "Unpaid players only" })).toContainText(`${asha.name}: ₹1,000`);

  // once everyone has paid, there is nothing to share and the option is gone from both screens
  const left = (await s.dash()).records.filter((r) => r.balance_paise > 0);
  for (const r of left) expect((await request.post(`${API}/settlements/${s.sid}/payments/${r.player.id}/mark-paid`, { headers: s.cap.h, data: {} })).ok()).toBe(true);
  await page.goto(`/fee?ledger=${s.id}`);
  await expect(page.getByTestId("fee-summary")).toContainText("All fees collected");
  await expect(page.getByRole("button", { name: "Share unpaid list on WhatsApp" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Preview WhatsApp message" })).toBeVisible();   // the full message stays
  await page.goto(`/fee?ledger=${s.id}&view=payments`);
  await expect(page.getByRole("tab", { name: /^Paid/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share unpaid list on WhatsApp" })).toHaveCount(0);
});

test("a player sees only their own fee, on screen and in what the server sends", async ({ page, request }) => {
  const s = await sharedMatch(request);
  const [asha, bina] = s.players as [U, U, U];
  const mine = await s.dash(asha);
  expect(mine.summary).toBeNull();
  expect(mine.records.map((r) => r.player.id)).toEqual([asha.id]);
  expect(mine.settlement.lines).toHaveLength(1);
  expect((await request.get(`${API}/settlements/${s.sid}/share`, { headers: asha.h })).status()).toBe(403);
  expect((await request.post(`${API}/settlements/${s.sid}/payments/${bina.id}/mark-paid`, { headers: asha.h, data: {} })).status()).toBe(403);

  const bodies: string[] = [];
  page.on("response", (r) => { if (r.url().includes("/api/v1/") && /settlements|payments|expenses/.test(r.url())) void r.text().then((t) => bodies.push(t)).catch(() => undefined); });
  await logIn(page, asha, "player");
  await page.goto(`/fee?ledger=${s.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "My match fee" })).toBeVisible();
  const card = page.getByTestId("my-fee");
  await expect(card).toContainText("You need to pay");
  await expect(card).toContainText("₹1,000");
  const why = page.getByRole("region", { name: "Why this amount" });
  await expect(why).toContainText("This match₹600");
  await expect(why).toContainText("Earlier dues₹400");
  await expect(why).toContainText("Total₹1,000");
  await expect(page.getByRole("region", { name: "Pay your captain" })).toContainText("feecaptain@okaxis");
  await expect(page.locator("main")).not.toContainText(/Edit player shares|View payments|Remind|Mark as paid|Player payments/);
  await expect(page.locator("main")).not.toContainText(bina.name);
  await page.goto(`/fee?ledger=${s.id}&view=payments`);                     // the captain's address shows a player their own page
  await expect(page.getByRole("heading", { level: 1, name: "My match fee" })).toBeVisible();
  await page.goto(`/fee?ledger=${s.id}&view=edit`);
  await expect(page.getByRole("heading", { level: 1, name: "My match fee" })).toBeVisible();
  expect(bodies.length).toBeGreaterThan(0);
  for (const b of bodies) { expect(b).not.toContain(bina.name); expect(b).not.toContain("Gopal Guest"); }

  // "I've paid" tells the captain; it does not mark the fee as paid
  await page.getByRole("button", { name: "I've paid" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "I've paid" }).click();
  await expect(card).toContainText("Waiting for your captain to confirm");
  await expect(page.getByRole("button", { name: "I've paid" })).toHaveCount(0);
  const rec = (await s.dash()).records.find((r) => r.player.id === asha.id)!;
  expect([rec.status, rec.balance_paise]).toEqual(["pending", 100_000]);
  await page.setViewportSize({ width: 320, height: 568 });
  await fits(page);
});

test("all paid, and fees not shared yet", async ({ page, request }) => {
  const s = await sharedMatch(request);
  for (const r of (await s.dash()).records) expect((await request.post(`${API}/settlements/${s.sid}/payments/${r.player.id}/mark-paid`, { headers: s.cap.h, data: {} })).ok()).toBe(true);
  await logIn(page, s.cap);
  await page.goto(`/fee?ledger=${s.id}`);
  const card = page.getByTestId("fee-summary");
  await expect(card).toContainText("All fees collected");
  await expect(card).toContainText("₹3,400");
  await expect(card).toContainText("received from 5 players");
  await page.getByRole("button", { name: /View payments/ }).click();
  await expect(page.getByRole("tab", { name: "All (5)" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: /^Remind/ })).toHaveCount(0);

  const fresh = await sharedMatch(request, { share: false });
  await page.context().clearCookies();
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await logIn(page, fresh.cap);
  await page.goto(`/fee?ledger=${fresh.id}`);
  await expect(page.getByTestId("fee-summary")).toContainText("Match fees not shared yet");
  await expect(page.getByRole("button", { name: /View payments/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Calculate and share fees" }).click();
  await expect(page.getByRole("heading", { name: "What did the match cost?" })).toBeVisible();
  await expect(page.getByText("Step 1 of 3")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();      // nothing to share without a cost
});

test("the two captain screens fit a 320px phone", async ({ page, request }) => {
  const s = await sharedMatch(request);
  await logIn(page, s.cap);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`/fee?ledger=${s.id}`);
  await expect(page.getByTestId("fee-summary")).toContainText("₹3,400");            // the amount is whole, not cut off
  await fits(page);
  await page.goto(`/fee?ledger=${s.id}&view=payments`);
  await page.getByRole("button", { name: /^Asha Owes/ }).click();
  await expect(page.locator("main")).toContainText("Total₹1,000");
  await fits(page);
  for (const b of await page.getByRole("button", { name: "Mark as paid" }).all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
