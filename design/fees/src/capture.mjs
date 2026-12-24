/**
 * Captures the real match-fee screens from the local isolated stack. Fictional accounts and amounts only; the
 * message simulator is on, so nothing is sent to anyone.
 * Run from web-next:  node ../design/fees/src/capture.mjs   (stack: web :4174, api :8002; old build on :4175 if OLD=1)
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const require = createRequire(process.cwd() + "/");
const { chromium, request: pwRequest } = require("@playwright/test");
const OUT = path.resolve(process.cwd(), "../design/fees");
const NEW = "http://127.0.0.1:4174", OLD = "http://127.0.0.1:4175", API = "http://127.0.0.1:8002/api/v1", PW = "E2ePlayr2026!";
const ok = async (r, what) => { if (!r.ok()) throw new Error(`${what}: ${r.status()} ${await r.text()}`); return (await r.json().catch(() => ({}))).data; };
const api = await pwRequest.newContext();
const at = { lat: 28.4744, lng: 77.5040 };

async function newUser(name) {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const d = await ok(await api.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 150", ...at } } }), "register");
  const h = { Authorization: `Bearer ${d.access_token}` };
  const cur = (await ok(await api.get(`${API}/agreements/current`), "agreement")).version;
  await api.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, name, h, id: (await ok(await api.get(`${API}/users/me`, { headers: h }), "me")).id };
}
const TMP = fs.mkdtempSync("/tmp/fees-");
const crop = (src, n) => { const f = path.join(TMP, `p${n}.jpg`); fs.copyFileSync(path.resolve("public/images", src), f); execFileSync("sips", ["-c", "640", "640", f], { stdio: "ignore" }); return f; };
const photo = async (u, file) => {
  const up = await ok(await api.post(`${API}/uploads/images`, { headers: u.h, multipart: { purpose: "profile", file: { name: "p.jpg", mimeType: "image/jpeg", buffer: fs.readFileSync(file) } } }), "upload");
  await ok(await api.put(`${API}/users/me`, { headers: u.h, data: { profile_image: up.url } }), "set photo");
};

const cap = await newUser("Arjun Mehra");
await photo(cap, crop("bowler.jpg", 99));
await ok(await api.post(`${API}/captains/me/enable`, { headers: cap.h }), "captain on");
await ok(await api.put(`${API}/users/me`, { headers: cap.h, data: { fee_upi_id: "arjunmehra@okaxis" } }), "upi");
const team = await ok(await api.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Mehra XI ${Date.now() % 10000}`, location: at, area: "Sector 150", city: "Noida", category: "friendly" } }), "team");
const NAMES = ["Pranav Joshi", "Nikhil Sengar", "Aman Bhatt", "Ishaan Tyagi", "Dhruv Verma", "Aarav Srivastava", "Mukul Singhania", "Kuldeep Ahlawat", "Anshul Mahindru", "Abhishek Tomar"];
const PICS = { "Pranav Joshi": "club-ground.jpg", "Ishaan Tyagi": "batting-action.jpg", "Aman Bhatt": "stadium-crowd.jpg" };
const players = [];
for (const [i, n] of NAMES.entries()) { const u = await newUser(n); if (PICS[n]) await photo(u, crop(PICS[n], i)); players.push(u); }

async function match(title, venue, daysAhead, hour = "14:00") {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + daysAhead * 86_400_000));
  const [hh, mm] = hour.split(":").map(Number);
  const end = `${String(hh + 3).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  return ok(await api.post(`${API}/matches`, { headers: cap.h, data: { team_id: team.id, title, description: null, venue: { name: venue, address: "Sector 150", area: "Sector 150", city: "Noida" }, location: at,
    start_at: `${day}T${hour}:00+05:30`, end_at: `${day}T${end}:00+05:30`, timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 12,
    required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 }, estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } }), "match");
}
const expense = (m, label, category, amount) => api.post(`${API}/matches/${m.id}/expenses`, { headers: cap.h, data: { label, category, amount_paise: amount } }).then((r) => ok(r, "expense"));
const everyone = (extra = []) => [...players.map((p) => ({ name: p.name, user_id: p.id })), ...extra];
const draft = async (m, body) => ok(await api.post(`${API}/matches/${m.id}/settlements`, { headers: cap.h, data: body }), "draft");
const publish = async (d) => ok(await api.post(`${API}/settlements/${d.id}/publish`, { headers: cap.h, data: {} }), "publish");
const paid = (st, pid, body = {}) => api.post(`${API}/settlements/${st.id}/payments/${pid}/mark-paid`, { headers: cap.h, data: body }).then((r) => ok(r, "paid"));

// --- an earlier match, so one player's earlier dues are real records with a date and a name
const earlier = await match("Sunday cricket", "Sector 150 Sports Ground", 2, "07:00");
await expense(earlier, "Ground", "ground", 302_800);
const e1 = await publish(await draft(earlier, { extra_players: [players[0]].map((p) => ({ name: p.name, user_id: p.id })) }));   // captain + Pranav: 1,514 each
await paid(e1, cap.id);
const dues = await ok(await api.get(`${API}/matches/${earlier.id}/settlements`, { headers: cap.h }), "v");

// --- the main match: 6,000 between 12, one on their own amount, earlier dues on two unpaid players
const main = await match("Weekend T20", "The Oval Cricket Ground", 5);
await expense(main, "Ground booking", "ground", 500_000);
await expense(main, "Cricket balls", "balls", 50_000);
await expense(main, "Refreshments", "refreshments", 30_000);
await expense(main, "Other", "other", 20_000);
const prev = await ok(await api.get(`${API}/matches/${main.id}/previous-dues`, { headers: cap.h }), "previous dues");
const carry = prev.flatMap((d) => d.items.map((i) => i.record_id));
const st = await publish(await draft(main, {
  extra_players: everyone([{ name: "Rohan Guest" }]), upi_id: "arjunmehra@okaxis", carry_record_ids: carry,
  adjustments: [{ player_id: players[9].id, amount_paise: 25_000 }],
  manual_dues: [{ player_id: players[1].id, amount_paise: 195_900, note: "Previous dues" }],
}));
const byId = Object.fromEntries(st.lines.map((l) => [l.player.id, l]));
// paid: the captain, the 250 player and five more; nobody with earlier dues
for (const u of [cap, players[9], players[3], players[4], players[5], players[6], players[7]]) await paid(st, u.id, { method: u === cap ? "upi" : "cash" });
void dues; void byId;

// --- a third match where everybody has paid
const done = await match("Friday nets game", "Greenfield Turf", 7, "18:00");
await expense(done, "Turf", "ground", 240_000);
const st3 = await publish(await draft(done, { extra_players: players.slice(0, 5).map((p) => ({ name: p.name, user_id: p.id })) }));
for (const l of st3.lines) await paid(st3, l.player.id);

// --- a fourth with nothing shared yet
const fresh = await match("Next Sunday", "The Oval Cricket Ground", 9, "07:00");

const browser = await chromium.launch();
async function session(baseUrl, user, { width = 390, height = 844, scale = 3, view = "captain" } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: scale, baseURL: baseUrl, serviceWorkers: "block" });
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.evaluate((v) => { localStorage.setItem("oneshort.view", v); localStorage.setItem("oneshort.installSnooze", String(Date.now() + 9e9)); }, view);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return { ctx, page };
}
const results = [];
const settle = async (page) => { await page.waitForLoadState("networkidle").catch(() => {}); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(450); };
const shot = async (page, name, { full = false } = {}) => {
  await settle(page);
  const file = path.join(OUT, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (full) {   // grow the window to the page instead of stitching, so the bottom bar sits at the bottom
    const vp = page.viewportSize();
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: vp.width, height: Math.max(vp.height, h) });
    await page.waitForTimeout(150);
    await page.screenshot({ path: file });
    await page.setViewportSize(vp);
  } else await page.screenshot({ path: file });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  results.push({ name, sideways: wide });
};
const fee = (m, extra = "") => `/fee?ledger=${m.id}${extra}`;

{
  const { ctx, page } = await session(NEW, cap);
  await page.goto(fee(main));
  await page.getByRole("heading", { level: 1, name: "Match fees" }).waitFor();
  await shot(page, "01-match-fees.png", { full: true });
  await page.getByRole("button", { name: "See breakdown" }).click();
  await shot(page, "01b-breakdown.png");
  await page.getByRole("button", { name: /View payments/ }).click();
  await page.getByRole("heading", { level: 1, name: "Player payments" }).waitFor();
  await shot(page, "02-player-payments.png", { full: true });
  await page.getByRole("button", { name: /^Pranav Joshi/ }).click();
  await page.getByRole("button", { name: /Earlier dues/ }).click();
  await shot(page, "03-expanded-payment.png", { full: true });
  await page.getByRole("button", { name: "Mark as paid" }).click();
  await page.getByRole("dialog", { name: "Confirm payment" }).waitFor();
  await shot(page, "04-mark-as-paid.png");
  await page.getByLabel("Amount received in rupees").fill("500");
  await page.getByRole("radio", { name: "Cash" }).click();
  await shot(page, "05-partial-payment.png");
  await page.getByRole("button", { name: "Confirm amount received" }).click();
  await page.getByText(/₹500 recorded for Pranav Joshi/).waitFor();
  await shot(page, "05b-partly-paid.png", { full: true });
  // correction of a payment marked by mistake
  await page.getByRole("tab", { name: /^Paid/ }).click();
  await page.getByRole("button", { name: /^Ishaan Tyagi/ }).click();
  await page.getByRole("button", { name: "Correct payment" }).click();
  await page.getByRole("dialog", { name: "Correct payment" }).getByPlaceholder(/Marked the wrong player/).fill("Marked the wrong player");
  await shot(page, "06-payment-correction.png");
  await page.getByRole("dialog", { name: "Correct payment" }).getByRole("button", { name: "Keep it" }).click();
  await page.getByRole("tab", { name: /^Unpaid/ }).click();
  await page.getByRole("button", { name: /^Remind \d+ players?$/ }).click();
  await page.getByRole("button", { name: "View players" }).click();
  await shot(page, "07-payment-reminder.png");
  await page.getByRole("dialog", { name: "Send payment reminders?" }).getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: /^Nikhil Sengar/ }).click();
  await page.getByRole("button", { name: "Preview message" }).click();
  await page.getByRole("dialog", { name: "Preview WhatsApp message" }).getByRole("button", { name: /WhatsApp/ }).waitFor();
  await shot(page, "08-whatsapp-preview.png");
  await page.getByRole("dialog", { name: "Preview WhatsApp message" }).getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: /Your UPI ID/ }).click();
  await shot(page, "08b-upi-id.png");
  await page.getByRole("dialog", { name: "Your UPI ID" }).getByRole("button", { name: "Done" }).click();
  // edit player shares, three steps (nothing is shared from here)
  await page.goto(fee(main, "&view=edit&step=1"));
  await page.getByRole("heading", { name: "What did the match cost?" }).waitFor();
  await shot(page, "09-edit-expenses.png", { full: true });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("heading", { name: "Who's sharing the cost?" }).waitFor();
  await shot(page, "10-edit-player-shares.png", { full: true });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("heading", { name: "Check the fees" }).waitFor();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByTestId("fee-review").waitFor();
  await shot(page, "11-review-and-share.png", { full: true });
  await page.getByRole("button", { name: "Discard changes" }).click();
  await shot(page, "11b-discard-changes.png");
  await page.getByRole("dialog", { name: "Discard your changes?" }).getByRole("button", { name: "Discard changes" }).click();
  await page.getByText(/Changes discarded/).waitFor();
  await page.goto(fee(done));
  await page.getByText("All fees collected").waitFor();
  await shot(page, "14-all-paid.png", { full: true });
  await page.goto(fee(fresh));
  await page.getByText("Match fees not shared yet").waitFor();
  await shot(page, "15-not-shared.png", { full: true });
  for (const w of [320, 360, 375, 393, 412, 430, 768, 1280]) {
    await page.setViewportSize({ width: w, height: w >= 768 ? 1024 : w === 320 ? 568 : 852 });
    await page.goto(fee(main));
    await page.getByRole("heading", { level: 1, name: "Match fees" }).waitFor();
    await shot(page, `responsive/fees-${w}.png`, { full: true });
    await page.goto(fee(main, "&view=payments"));
    await page.getByRole("heading", { level: 1, name: "Player payments" }).waitFor();
    await page.getByRole("button", { name: /^Pranav Joshi/ }).click();
    await shot(page, `responsive/payments-${w}.png`, { full: true });
  }
  await ctx.close();
}
{
  // the player's side: Pranav owes this match + an earlier one, and has paid 500 of it
  const { ctx, page } = await session(NEW, players[0], { view: "player" });
  await page.goto(fee(main));
  await page.getByRole("heading", { level: 1, name: "My match fee" }).waitFor();
  await page.getByRole("button", { name: /Earlier dues/ }).click();
  await shot(page, "12-player-view.png", { full: true });
  await page.getByRole("button", { name: "I've paid" }).click();
  await shot(page, "13-payment-claim.png");
  await page.getByRole("dialog").getByRole("button", { name: "I've paid" }).click();
  await page.getByText("Waiting for your captain to confirm").waitFor();
  await shot(page, "13b-waiting-for-captain.png", { full: true });
  for (const w of [320, 360, 430]) {
    await page.setViewportSize({ width: w, height: w === 320 ? 568 : 852 });
    await page.goto(fee(main));
    await page.getByRole("heading", { level: 1, name: "My match fee" }).waitFor();
    await shot(page, `responsive/player-${w}.png`, { full: true });
  }
  await ctx.close();
}
{
  // a player who has paid
  const { ctx, page } = await session(NEW, players[3], { view: "player" });
  await page.goto(fee(main));
  await page.getByText("You're all paid up!").waitFor();
  await shot(page, "12b-player-paid.png", { full: true });
  await ctx.close();
}
if (process.env.OLD) {
  const { ctx, page } = await session(OLD, cap);
  await page.goto(fee(main));
  await page.getByRole("heading", { name: "Match expenses" }).waitFor();
  await shot(page, "before/match-expenses.png", { full: true });
  await page.getByRole("tab", { name: "Revise split" }).click();
  await shot(page, "before/revise-split.png", { full: true });
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(results.filter((r) => r.sideways > 0)), `${results.length} captures, ${results.filter((r) => r.sideways <= 0).length} without sideways scroll`);
