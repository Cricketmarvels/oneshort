/**
 * Captures the real OneShort screens for the captain reel from the ISOLATED LOCAL STACK (API :8002, web :4174,
 * database cricket_e2e, WhatsApp simulator). It never talks to UAT or production and sends no real message.
 *
 *   node capture.mjs            full-quality screenshots into shots/
 *   node capture.mjs --explore  quick low-res pass (adds full-page pictures) for checking a changed screen
 *
 * Everything shown is made up: the team, the players, the ground entry and the amounts (see reel.config.js).
 */
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLATFORM = path.resolve(HERE, "../..");
const require = createRequire(path.join(PLATFORM, "web-next/"));
const { chromium, request: pwRequest } = require("@playwright/test");
const { DEMO } = await import("./reel.config.js");

const WEB = process.env.REEL_WEB ?? "http://127.0.0.1:4174";
const API = process.env.REEL_API ?? "http://127.0.0.1:8002/api/v1";
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(WEB) || !/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error("capture.mjs runs against the local stack only");
const EXPLORE = process.argv.includes("--explore");
const SHOTS = path.join(HERE, EXPLORE ? "out/explore" : "shots");
fs.mkdirSync(SHOTS, { recursive: true });
const PW = "ReelDemo-2026!x";                       // local synthetic accounts only
const VIEW = { width: 390, height: 844 };
const db = (...a) => execFileSync("uv", ["run", "-q", "python", path.join(HERE, "demo_db.py"), ...a], { cwd: path.join(PLATFORM, "backend") }).toString().trim();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

let n = 0;
async function shot(page, name, opts = {}) {
  await pause(opts.settle ?? 450);
  await page.evaluate(([web, swap]) => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      if (t.nodeValue.includes(web)) t.nodeValue = t.nodeValue.replaceAll(web, "https://oneshort.co");
      if (swap && t.nodeValue.includes(swap[0])) t.nodeValue = t.nodeValue.replaceAll(swap[0], swap[1]);
    }
  }, [WEB, swapDate]);
  const file = path.join(SHOTS, `${name}.png`);
  await page.screenshot({ path: file, animations: "disabled" });
  if (EXPLORE && opts.full !== false) await page.screenshot({ path: path.join(SHOTS, `${name}.full.png`), fullPage: true, animations: "disabled" });
  console.log(String(++n).padStart(2, "0"), name);
}
/** Where an element sits on the screen (0..1), so the reel can draw the tap in the right place. */
const taps = {};
let swapDate = null;   // [shown, wanted] once the demo match has been moved into the past
async function mark(page, name, locator) {
  const b = await locator.first().boundingBox();
  if (b) taps[name] = { x: +((b.x + b.width / 2) / VIEW.width).toFixed(4), y: +((b.y + b.height / 2) / VIEW.height).toFixed(4) };
}

const api = await pwRequest.newContext();
async function newUser(name, role, at) {
  const email = `${name.replace(/\W/g, ".").toLowerCase()}.${Date.now().toString(36)}@reel.example.in`;
  const r = await api.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: DEMO.city, locality: DEMO.area, lat: at.lat, lng: at.lng } } });
  if (!r.ok()) throw new Error(`sign-up ${name}: ${await r.text()}`);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await api.get(`${API}/agreements/current`)).json()).data.version;
  await api.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { name, email, h };
}
const ok = async (r, what) => { if (!r.ok()) throw new Error(`${what}: ${r.status()} ${await r.text()}`); return (await r.json().catch(() => ({}))).data; };

/** Next Sunday, 7:00 AM India time. */
function nextSunday7() {
  const ist = new Date(Date.now() + 5.5 * 3_600_000);
  const add = ((7 - ist.getUTCDay()) % 7) || 7;
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + add, 1, 30));
}

async function open(browser, email) {
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: EXPLORE ? 1 : 3, isMobile: true, hasTouch: true, serviceWorkers: "block", baseURL: WEB, locale: "en-IN", timezoneId: "Asia/Kolkata", permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}
/** Home shows at most one pop-up per visit; close whichever came up so the screen underneath is clean. */
async function closePopups(page, keep) {
  for (let i = 0; i < 3; i++) {
    const d = page.getByRole("dialog").first();
    if (!(await d.waitFor({ state: "visible", timeout: 2200 }).then(() => true, () => false))) return;
    const label = (await d.getAttribute("aria-label")) ?? (await d.innerText()).slice(0, 40);
    if (keep && keep.test(label)) return;
    await d.getByRole("button", { name: /Later|Not now|Close/ }).first().click();
    await pause(500);
  }
}

// ───────────────────────── demo data ─────────────────────────
console.log(db("clean")); console.log(db("venue"));
const at = DEMO.location;
const cap = await newUser(DEMO.captain, "all_rounder", at);
db("verify", cap.email);
await ok(await api.post(`${API}/captains/me/enable`, { headers: cap.h }), "captain tools");
const team = await ok(await api.post(`${API}/teams`, { headers: cap.h, data: { team_name: DEMO.team, location: at, area: DEMO.area, city: DEMO.city, category: "friendly" } }), "team");
await api.put(`${API}/teams/${team.id}/record`, { headers: cap.h, data: DEMO.record });
const mates = [];
for (const [name, role] of DEMO.teammates) mates.push(await newUser(name, role, at));
const start = nextSunday7();
const pacers = [];
for (const [name, role] of DEMO.nearby) {
  const u = await newUser(name, role, at); pacers.push(u);
  await ok(await api.post(`${API}/availability`, { headers: u.h, data: { start_at: new Date(start.getTime() - 3_600_000).toISOString(), end_at: new Date(start.getTime() + 4 * 3_600_000).toISOString(), status: "available", max_travel_km: 20, location: at } }), "availability");
}

const browser = await chromium.launch();
const page = await open(browser, cap.email);
await page.route("**/api/v1/venues?*", async (route) => {
  const res = await route.fetch(); const json = await res.json();
  await route.fulfill({ response: res, json: { ...json, data: (json.data ?? []).filter((v) => v.id) } });
});
const STAGE = process.env.REEL_STOP ?? "";
try {
  // ───────────────────────── scene 2: create the match ─────────────────────────
  await page.goto("/"); await closePopups(page);
  const hub = page.getByRole("tab", { name: "Captain hub" });
  if (await hub.isVisible().catch(() => false)) { await hub.click(); await closePopups(page); }
  await shot(page, "01-home");
  await page.goto("/match/new");
  await page.getByRole("button", { name: "T20", exact: true }).click();
  await mark(page, "format-next", page.getByRole("button", { name: /Next: Venue/ }));
  await shot(page, "02-new-format");
  await page.getByRole("button", { name: /Next: Venue/ }).click();
  await page.getByLabel("Search grounds").fill("Sector 150");
  const ground = page.getByRole("radio", { name: new RegExp(DEMO.ground) });
  await ground.waitFor({ timeout: 15_000 });
  await mark(page, "venue-pick", ground);
  await shot(page, "03-new-venue-search");
  await ground.click();
  await mark(page, "venue-next", page.getByRole("button", { name: /Next: Date/ }));
  await shot(page, "04-new-venue-picked");
  await page.getByRole("button", { name: /Next: Date/ }).click();
  await page.getByLabel("Date").fill(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(start));
  await page.getByLabel("Start time").fill("07:00");
  await page.getByLabel("Title (optional)").fill(DEMO.match);
  await mark(page, "date-next", page.getByRole("button", { name: /Next: Review/ }));
  await shot(page, "05-new-date");
  await page.getByRole("button", { name: /Next: Review/ }).click();
  await mark(page, "create", page.getByRole("button", { name: /Create match/ }));
  await shot(page, "06-new-review");
  await page.getByRole("button", { name: /Create match/ }).click();
  await page.waitForURL(/\/match\/[0-9a-f]{24}$/, { timeout: 15_000 });
  const matchId = page.url().split("/").pop();
  // the wizard leaves the fee for later; the captain's estimate (₹700 a head) is set on the match, as in the app's match settings
  const total = DEMO.expenses.reduce((a, e) => a + e[2], 0) * 100;
  await ok(await api.put(`${API}/matches/${matchId}`, { headers: cap.h, data: { estimated_expenses_paise: total } }), "fee estimate");
  await page.reload();
  await page.getByText("Invite link").waitFor({ timeout: 15_000 });
  await shot(page, "07-match-created");
  if (STAGE === "create") throw new Error("stop:create");

  // ───────────────────────── scene 3: build the XI ─────────────────────────
  const top = async (text, back = 110) => { await page.getByText(text, { exact: false }).first().scrollIntoViewIfNeeded(); await page.evaluate((b) => window.scrollBy(0, -b), back); await pause(250); };
  await page.getByText("Invite link").first().evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 120));
  await mark(page, "share-whatsapp", page.getByRole("link", { name: "WhatsApp" }));
  await mark(page, "share-picture", page.getByRole("button", { name: /Share with picture/ }));
  await shot(page, "08-invite-link");
  const link = await ok(await api.post(`${API}/matches/${matchId}/invite-link`, { headers: cap.h }), "invite link");
  const squadShot = async (count) => {
    await page.reload(); await page.getByText(`${count} / 11 joined`).waitFor({ timeout: 15_000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByText("Squad", { exact: true }).first().evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 150));
    await shot(page, `09-squad-${String(count).padStart(2, "0")}`);
  };
  await squadShot(1);
  let joined = 1;
  for (const m of mates) {
    await ok(await api.post(`${API}/join/${link.code}`, { headers: m.h, data: {} }), `join ${m.name}`);
    joined++;
    if ([4, 7, 10].includes(joined)) await squadShot(joined);
  }
  await page.goto(`/team/${team.id}`); await closePopups(page);
  await shot(page, "10-team");
  const players = page.getByRole("tab", { name: /Team players/ });
  if (await players.isVisible().catch(() => false)) { await players.click(); await pause(500); await shot(page, "10-team-players"); }
  if (STAGE === "squad") throw new Error("stop:squad");

  // ───────────────────────── scene 4: One Short? ─────────────────────────
  await page.goto(`/match/${matchId}/players?way=one-short`);
  const box = page.getByLabel("What do you need?");
  await box.waitFor();
  await shot(page, "11-os-00");
  const words = DEMO.ask.split(" "); const cuts = words.map((_, i) => i + 1);   // one picture per word, so the reel can show it being typed
  for (let i = 0; i < cuts.length; i++) {
    await box.fill(words.slice(0, cuts[i]).join(" "));
    if (i === cuts.length - 1) await page.getByRole("region", { name: "Check the details" }).waitFor({ timeout: 15_000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, `11-os-${String(i + 1).padStart(2, "0")}`, { settle: i === cuts.length - 1 ? 1200 : 250 });
  }
  const who = page.getByRole("region", { name: "Who will be asked" });
  await who.waitFor({ timeout: 15_000 });
  for (const c of await page.getByRole("checkbox").all()) await c.check();   // only if the sentence and the match disagree
  await page.getByRole("region", { name: "Check the details" }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 110));
  await shot(page, "12-os-check");
  await who.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 110));
  await mark(page, "find-invite", page.getByRole("button", { name: "Find & Invite" }));
  await shot(page, "13-os-who");
  await page.getByRole("button", { name: "Find & Invite" }).click();
  const status = page.getByRole("region", { name: "One Short search" });
  await status.getByRole("heading", { name: /Finding 1/ }).waitFor({ timeout: 15_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "14-os-searching", { settle: 900 });

  const player = await open(browser, pacers[0].email);
  await player.goto("/notifications");
  const note = player.getByText(new RegExp(`${DEMO.team} needs a`)).first();
  await note.waitFor({ timeout: 15_000 });
  await mark(player, "player-note", note);
  await shot(player, "15-player-notification");
  await note.click();
  await player.getByRole("heading", { name: `${DEMO.team} needs you` }).waitFor({ timeout: 15_000 });
  await mark(player, "player-accept", player.getByRole("button", { name: "Accept" }));
  await shot(player, "16-player-invite");
  await player.getByRole("button", { name: "Accept" }).click();
  await player.getByText("You're in the squad. See you at the ground.").waitFor({ timeout: 15_000 });
  await shot(player, "17-player-accepted");
  await status.getByRole("heading", { name: "Squad complete" }).waitFor({ timeout: 30_000 });   // the captain's screen updates by itself
  await page.evaluate(() => window.scrollTo(0, 0));
  await mark(page, "view-squad", status.getByRole("button", { name: "View squad" }));
  await shot(page, "18-os-filled", { settle: 900 });
  await status.getByRole("button", { name: "View squad" }).click();
  await page.waitForURL(new RegExp(`/match/${matchId}$`));
  await page.getByText("11 / 11 joined").waitFor({ timeout: 15_000 });
  await page.getByText("Squad", { exact: true }).first().evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 150));
  await shot(page, "19-squad-11");
  await player.context().close();
  if (STAGE === "oneshort") throw new Error("stop:oneshort");

  // ───────────────────────── scene 5: after the match, the result ─────────────────────────
  const moved = db("endmatch", matchId); console.log(moved);
  const dm = (d) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(d);
  swapDate = [dm(new Date(moved.split(" ").pop() + "T01:30:00Z")), dm(start)];
  await page.goto("/"); await closePopups(page, /match result/i);
  const ask = page.getByRole("dialog", { name: "Add the match result" });
  await ask.waitFor({ timeout: 15_000 });
  await mark(page, "result-won", ask.getByRole("button", { name: "Won" }));
  await shot(page, "20-result-ask", { settle: 700 });
  await ask.getByRole("button", { name: "Won" }).click();
  const fee = page.getByRole("dialog", { name: "Split the match fee" });
  await fee.waitFor({ timeout: 15_000 });
  await mark(page, "split-fee", fee.getByRole("button", { name: "Split the fee" }));
  await shot(page, "21-result-saved", { settle: 700 });
  await fee.getByRole("button", { name: "Split the fee" }).click();
  await page.waitForURL(/\/fee\?ledger=/);
  await page.getByText("1 · Expenses").waitFor({ timeout: 15_000 });
  await shot(page, "22-fee-start");
  if (STAGE === "fee") throw new Error("stop:fee");

  // ───────────────────────── scene 6: expenses, split, share, track ─────────────────────────
  const CAT = { ground: "Ground", balls: "Balls", umpire: "Umpire" };
  const exp = page.getByText("1 · Expenses").first();
  const toExp = () => exp.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 110));
  await toExp();
  await shot(page, "23-exp-0");
  for (const [i, [label, cat, rupees]] of DEMO.expenses.entries()) {
    await page.getByRole("button", { name: CAT[cat], exact: true }).click();
    await page.getByLabel("Description (optional)").fill(label);
    await page.getByLabel("Amount (₹)").fill(String(rupees));
    await toExp();
    await mark(page, `exp-add-${i + 1}`, page.getByRole("button", { name: "Add expense" }));
    await shot(page, `23-exp-${i + 1}-typed`, { settle: 250 });
    await page.getByRole("button", { name: "Add expense" }).click();
    await page.getByRole("button", { name: `Remove ${label}` }).waitFor({ timeout: 15_000 });
    await toExp();
    await shot(page, `23-exp-${i + 1}-added`);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "24-fee-total");
  await page.getByText(/^2 · Who.s paying/).first().evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 110));
  await shot(page, "25-who-shares");
  const calc = page.getByRole("button", { name: "Calculate split" });
  await calc.scrollIntoViewIfNeeded();
  await mark(page, "calculate", calc);
  await shot(page, "26-calculate");
  await calc.click();
  const preview = page.getByText(/Preview · 11 paying/);
  await preview.waitFor({ timeout: 20_000 });
  await preview.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 130));
  await shot(page, "27-preview", { settle: 800 });
  const share = page.getByRole("button", { name: "Share with players", exact: true });
  await share.scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 160));
  await mark(page, "share-players", share);
  await shot(page, "28-share-button");
  const msg = page.getByRole("button", { name: /WhatsApp message/ });
  await msg.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 110));
  await page.getByText(/MATCH FEE/).first().waitFor({ timeout: 15_000 });
  await shot(page, "28-message", { settle: 700 });
  await share.click();
  await pause(1500);
  await shot(page, "29-shared");
  if (STAGE === "shared") throw new Error("stop:shared");

  // players say they have paid; the captain confirms some. Nothing moves money: it is a record only.
  const st = (await ok(await api.get(`${API}/matches/${matchId}/settlements`, { headers: cap.h }), "settlements")).find((x) => (x.settlement_status ?? x.status) === "published");
  const squad = [...mates, pacers[0]];
  for (const u of squad.slice(0, 7)) await ok(await api.post(`${API}/settlements/${st.id}/payments/me/paid`, { headers: u.h, data: { method: "upi" } }), `claim ${u.name}`);
  const ids = Object.fromEntries(st.lines.map((l) => [l.player.full_name, l.player.id]));
  for (const u of squad.slice(0, 4)) await ok(await api.post(`${API}/settlements/${st.id}/payments/${ids[u.name]}/mark-paid`, { headers: cap.h, data: { method: "upi" } }), `confirm ${u.name}`);
  await page.reload();
  await page.getByRole("tab", { name: /Collect payments/ }).or(page.getByRole("button", { name: /Collect payments/ })).first().click();
  await page.getByText("Collected", { exact: true }).waitFor({ timeout: 15_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "30-collect-top", { settle: 1300 });
  await page.getByText("Collected", { exact: true }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 120));
  await shot(page, "31-collect", { settle: 600 });
  await page.getByText(/say they.ve paid/).first().evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 130));
  await shot(page, "32-collect-list");
  await page.evaluate(() => window.scrollBy(0, 560));
  await shot(page, "33-collect-list-2");
  console.log("capture complete");
} catch (e) {
  if (!String(e.message).startsWith("stop:")) { await page.screenshot({ path: path.join(SHOTS, "_failed.png") }); console.error("FAILED", e.message.slice(0, 600)); process.exitCode = 1; }
} finally {
  fs.writeFileSync(path.join(SHOTS, "taps.json"), JSON.stringify(taps, null, 1));
  await browser.close(); await api.dispose();
}
