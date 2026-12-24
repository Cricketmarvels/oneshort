/**
 * Captures the real Match details screen from the local isolated stack. Fictional accounts only; the message
 * simulator is on, so nothing is sent to anyone.
 * Run from web-next:  node ../design/matches/src/capture.mjs   (stack: web :4174, api :8002; old build on :4175 if OLD=1)
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const require = createRequire(process.cwd() + "/");
const { chromium, request: pwRequest } = require("@playwright/test");
const OUT = path.resolve(process.cwd(), "../design/matches");
const NEW = "http://127.0.0.1:4174", OLD = "http://127.0.0.1:4175", API = "http://127.0.0.1:8002/api/v1", PW = "E2ePlayr2026!";
const ok = async (r, what) => { if (!r.ok()) throw new Error(`${what}: ${r.status()} ${await r.text()}`); return (await r.json().catch(() => ({}))).data; };
const soft = async (p, what) => { try { return await p; } catch (e) { console.log(`skipped ${what}: ${String(e.message).slice(0, 160)}`); return null; } };
const api = await pwRequest.newContext();
const at = { lat: 28.5672, lng: 77.3995 };

async function newUser(name, role) {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const d = await ok(await api.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 115", ...at } } }), "register");
  const h = { Authorization: `Bearer ${d.access_token}` };
  const cur = (await ok(await api.get(`${API}/agreements/current`), "agreement")).version;
  await api.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  await api.put(`${API}/players/me`, { headers: h, data: { primary_role: role } });
  return { email, name, role, h, id: (await ok(await api.get(`${API}/users/me`, { headers: h }), "me")).id };
}
const TMP = fs.mkdtempSync("/tmp/match-");
const crop = (src, n) => { const f = path.join(TMP, `p${n}.jpg`); fs.copyFileSync(path.resolve("public/images", src), f); execFileSync("sips", ["-c", "640", "640", f], { stdio: "ignore" }); return f; };
const photo = async (u, file) => {
  const up = await ok(await api.post(`${API}/uploads/images`, { headers: u.h, multipart: { purpose: "profile", file: { name: "p.jpg", mimeType: "image/jpeg", buffer: fs.readFileSync(file) } } }), "upload");
  await ok(await api.put(`${API}/users/me`, { headers: u.h, data: { profile_image: up.url } }), "set photo");
};

const cap = await newUser("Rohit Saxena", "batsman");
await photo(cap, crop("batting-action.jpg", 1));
await ok(await api.post(`${API}/captains/me/enable`, { headers: cap.h }), "captain on");
const team = await ok(await api.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Sunrise XI ${Date.now() % 1000}`, location: at, area: "Sector 115", city: "Noida", category: "friendly" } }), "team");

async function match(title, { capacity = 12, days = 3, venue = "Greenfield Stadium", category = "tournament", address = "Greenfield Stadium, Near Electricity Station, Sector 115, Sorkha, Noida, Uttar Pradesh, 201304, India" } = {}) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + days * 86_400_000));
  return ok(await api.post(`${API}/matches`, { headers: cap.h, data: { team_id: team.id, title, description: null, venue: { name: venue, address, area: "Sector 115", city: "Noida" }, location: at,
    start_at: `${day}T07:15:00+05:30`, end_at: `${day}T10:45:00+05:30`, timezone: "Asia/Kolkata", format: "T20", category, squad_capacity: capacity,
    required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 }, estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: "batsman", publish: true } }), "match");
}
const joinBy = async (m, u) => {
  const code = (await ok(await api.post(`${API}/matches/${m.id}/invite-link`, { headers: cap.h }), "link")).code;
  await ok(await api.post(`${API}/join/${code}`, { headers: u.h, data: { proposed_role: u.role } }), `join ${u.name}`);
};

const amit = await newUser("Amit Bhasin", "bowler"), vivek = await newUser("Vivek", "bowler"), tarun = await newUser("Tarun Bhatnagar", "batsman"), me = await newUser("Karan Mehta", "all_rounder");
await photo(me, crop("bowler.jpg", 2));
const main = await match("Cricket sunday season 5 - 4th match");
for (const u of [amit, vivek, tarun, me]) await joinBy(main, u);
await ok(await api.post(`${API}/matches/${main.id}/commitment`, { headers: me.h, data: { commitment: "tentative", commitment_note: "Urgent work" } }), "maybe");

// a full five-a-side squad with fees shared, then played
const five = await match("Friday night five-a-side", { capacity: 5, days: 5, category: "friendly", venue: "Sector 76 Nets", address: "Sector 76, Noida" });
const extra = await newUser("Dev Wicketkeeper", "wicketkeeper");
for (const u of [amit, vivek, tarun, extra]) await soft(joinBy(five, u), `full squad join ${u.name}`);
// a long match name and a long ground name, with the app's own picture
const long = await match("Noida Corporate Premier League Winter Championship Quarter Final", { days: 8, venue: "Shaheed Vijay Singh Pathik Sports Complex Cricket Ground No. 2", address: "Shaheed Vijay Singh Pathik Sports Complex, Knowledge Park II, Greater Noida", category: "corporate" });
// someone the captain invites
const guest = await newUser("Imran Invited", "all_rounder");
const start = new Date(main.start_at);
await soft(api.post(`${API}/availability`, { headers: guest.h, data: { start_at: new Date(start.getTime() - 3_600_000).toISOString(), end_at: new Date(start.getTime() + 5 * 3_600_000).toISOString(), location: at, max_travel_km: 20 } }).then((r) => ok(r, "slot")), "availability slot");
const invited = await soft(api.post(`${API}/matches/${main.id}/invitations`, { headers: cap.h, data: { invites: [{ player_id: guest.id }] } }).then((r) => ok(r, "invite")), "invite");

const browser = await chromium.launch();
async function session(baseUrl, user, { width = 390, height = 844, view = "player" } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, baseURL: baseUrl, serviceWorkers: "block" });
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
const shot = async (page, name, { full = true } = {}) => {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  const file = path.join(OUT, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const vp = page.viewportSize();
  if (full) { const h = await page.evaluate(() => document.documentElement.scrollHeight); await page.setViewportSize({ width: vp.width, height: Math.max(vp.height, h) }); await page.waitForTimeout(150); }
  await page.screenshot({ path: file });
  if (full) await page.setViewportSize(vp);
  results.push({ name, sideways: await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) });
};
const open = async (page, m, tab) => { await page.goto(`/match/${m.id}${tab ? "?tab=squad" : ""}`); await page.getByRole("heading", { level: 1, name: "Match details" }).waitFor(); await page.getByRole("tablist", { name: "Match details" }).waitFor(); };

{
  const { ctx, page } = await session(NEW, me);
  await open(page, main); await page.getByRole("button", { name: "Yes, I can play" }).waitFor();
  await shot(page, "01-overview.png"); await shot(page, "03-tentative-player.png");
  await page.getByRole("tab", { name: /^Squad/ }).click(); await page.getByRole("list", { name: "Players", exact: true }).waitFor();
  await shot(page, "02-squad.png");
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("button", { name: "Change availability" }).click();
  await page.getByRole("dialog", { name: "Can you make it?" }).waitFor();
  await shot(page, "09-change-availability.png", { full: false });
  await page.getByRole("radio", { name: "I can't play" }).click();
  await shot(page, "09b-leave-match.png", { full: false });
  await page.getByRole("button", { name: "Keep my spot" }).click();
  await page.keyboard.press("Escape");
  for (const w of [320, 360, 375, 393, 412, 430, 768, 1280]) {
    await page.setViewportSize({ width: w, height: w >= 768 ? 1024 : w === 320 ? 568 : 852 });
    await open(page, main); await page.getByRole("button", { name: "Yes, I can play" }).waitFor(); await shot(page, `responsive/overview-${w}.png`);
    await open(page, main, true); await page.getByRole("list", { name: "Players", exact: true }).waitFor(); await shot(page, `responsive/squad-${w}.png`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, long); await shot(page, "12-no-ground-image.png");
  await ctx.close();
}
{
  const { ctx, page } = await session(NEW, amit);
  await open(page, main); await page.getByRole("heading", { name: "You're playing" }).waitFor();
  await shot(page, "04-confirmed-player.png");
  await page.getByRole("button", { name: "Share match" }).click(); await page.getByRole("dialog", { name: "Share match" }).waitFor();
  await shot(page, "10b-share-match-player.png", { full: false });
  await ctx.close();
}
if (invited?.[0]?.ok) {
  const { ctx, page } = await session(NEW, guest);
  await open(page, main); await page.getByRole("heading", { name: "You've been invited" }).waitFor();
  await shot(page, "05-invited-player.png");
  await ctx.close();
} else console.log("skipped 05-invited-player: invitation was not accepted by the server", JSON.stringify(invited)?.slice(0, 200));
{
  const { ctx, page } = await session(NEW, cap, { view: "captain" });
  await open(page, main); await page.getByRole("region", { name: "Manage match" }).waitFor();
  await shot(page, "06-captain-overview.png");
  await page.getByRole("button", { name: "Share match" }).click(); await page.getByRole("button", { name: "Share with picture" }).waitFor(); await page.waitForTimeout(1200);
  await shot(page, "10-share-match.png", { full: false });
  await page.keyboard.press("Escape");
  await open(page, main, true); await page.getByRole("list", { name: "Players", exact: true }).waitFor();
  await shot(page, "07-captain-squad.png");
  await page.getByRole("button", { name: "Manage Karan Mehta" }).click(); await page.getByRole("dialog", { name: "Karan Mehta" }).waitFor();
  await shot(page, "07b-manage-player.png", { full: false });
  await page.keyboard.press("Escape");
  await open(page, five, true); await page.getByRole("list", { name: "Players", exact: true }).waitFor();
  await shot(page, "08-full-squad.png");
  await ctx.close();
}
// fees shared on the five-a-side match: the player's fee row
{
  await ok(await api.post(`${API}/matches/${five.id}/expenses`, { headers: cap.h, data: { label: "Turf", category: "ground", amount_paise: 261_365 } }), "expense");
  const d = await ok(await api.post(`${API}/matches/${five.id}/settlements`, { headers: cap.h, data: {} }), "draft");
  await ok(await api.post(`${API}/settlements/${d.id}/publish`, { headers: cap.h, data: {} }), "publish");
  const { ctx, page } = await session(NEW, amit);
  await open(page, five); await page.getByRole("link", { name: /^Your match fee/ }).waitFor();
  await shot(page, "11-match-fees.png");
  // played: only if the server lets the captain move the match on from here
  let status = "";
  for (const to of ["squad_confirmed", "scheduled", "in_progress", "completed"]) { const r = await api.post(`${API}/matches/${five.id}/transition`, { headers: cap.h, data: { to, allow_short_squad: true } }); status = r.ok() ? to : status; }
  if (status === "completed") { await open(page, five); await shot(page, "14-completed-match.png"); await open(page, five, true); await shot(page, "14b-completed-squad.png"); }
  else console.log(`skipped 14-completed-match: the match can't be marked played before it starts (reached "${status || "no change"}")`);
  await ctx.close();
}
if (process.env.OLD) {
  const { ctx, page } = await session(OLD, me);
  await page.goto(`/match/${main.id}`); await page.getByText("Your spot").waitFor();
  await shot(page, "before/match-player.png");
  await ctx.close();
  const c = await session(OLD, cap, { view: "captain" });
  await c.page.goto(`/match/${main.id}`); await c.page.getByText("Invite link").waitFor(); await c.page.waitForTimeout(1200);
  await shot(c.page, "before/match-captain.png");
  await c.ctx.close();
}
await browser.close();
console.log(JSON.stringify(results.filter((r) => r.sideways > 0)), `${results.length} captures, ${results.filter((r) => r.sideways <= 0).length} without sideways scroll`);
