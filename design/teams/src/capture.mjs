/**
 * Captures the real Team profile from the local isolated stack. Fictional teams and accounts only; the message
 * simulator is on, so nothing is sent to anyone.
 * Run from web-next:  node ../design/teams/src/capture.mjs   (stack: web :4174, api :8002; old build on :4175 if OLD=1)
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const require = createRequire(process.cwd() + "/");
const { chromium, request: pwRequest } = require("@playwright/test");
const OUT = path.resolve(process.cwd(), "../design/teams");
const NEW = "http://127.0.0.1:4174", OLD = "http://127.0.0.1:4175", API = "http://127.0.0.1:8002/api/v1", PW = "E2ePlayr2026!";
const BACKEND = path.resolve(process.cwd(), "../backend");
const ok = async (r, what) => { if (!r.ok()) throw new Error(`${what}: ${r.status()} ${await r.text()}`); return (await r.json().catch(() => ({}))).data; };
const api = await pwRequest.newContext();
const at = { lat: 28.6092, lng: 77.4370 };

async function newUser(name, role) {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const d = await ok(await api.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 115", ...at } } }), "register");
  const h = { Authorization: `Bearer ${d.access_token}` };
  const cur = (await ok(await api.get(`${API}/agreements/current`), "agreement")).version;
  await api.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  await api.put(`${API}/players/me`, { headers: h, data: { primary_role: role } });
  return { email, name, role, h, id: (await ok(await api.get(`${API}/users/me`, { headers: h }), "me")).id };
}
const TMP = fs.mkdtempSync("/tmp/team-");
const crop = (src, n, w = 640, hgt = 640) => { const f = path.join(TMP, `p${n}.jpg`); fs.copyFileSync(path.resolve("public/images", src), f); execFileSync("sips", ["-c", String(hgt), String(w), f], { stdio: "ignore" }); return f; };
const upload = async (u, file, purpose, mime = "image/jpeg") => (await ok(await api.post(`${API}/uploads/images`, { headers: u.h, multipart: { purpose, file: { name: path.basename(file), mimeType: mime, buffer: fs.readFileSync(file) } } }), "upload")).url;
const photo = async (u, file) => ok(await api.put(`${API}/users/me`, { headers: u.h, data: { profile_image: await upload(u, file, "profile") } }), "set photo");
function py(code) { execFileSync("uv", ["run", "-q", "python", "-c", `from datetime import datetime, timedelta, timezone as tz\nfrom bson import ObjectId\nfrom pymongo import MongoClient\nfrom app.core.config import get_settings\ndb = MongoClient(get_settings().mongodb_uri)["cricket_e2e"]\n${code}`], { cwd: BACKEND, env: { ...process.env, MONGODB_URI: "mongodb://127.0.0.1:27018/?replicaSet=rs0" } }); }

const browser = await chromium.launch();
// a fictional club badge, drawn here, to show an uploaded logo
const logoFile = path.join(TMP, "logo.png");
{
  const p = await browser.newPage({ viewport: { width: 400, height: 400 }, deviceScaleFactor: 2 });
  await p.setContent(`<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400"><circle cx="200" cy="200" r="186" fill="#0f3f2a" stroke="#c9a15a" stroke-width="12"/><circle cx="200" cy="200" r="150" fill="none" stroke="#c9a15a" stroke-width="3"/><text x="200" y="232" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="112" fill="#f6e9cf">GN</text><text x="200" y="292" text-anchor="middle" font-family="Georgia,serif" font-size="30" letter-spacing="6" fill="#c9a15a">NOMADS</text></svg></body>`);
  await p.screenshot({ path: logoFile, omitBackground: true }); await p.close();
}

const cap = await newUser("Prakash Jain", "batsman");
await photo(cap, crop("batting-action.jpg", 1));
await ok(await api.post(`${API}/captains/me/enable`, { headers: cap.h }), "captain on");
const mk = async (owner, name, extra = {}) => ok(await api.post(`${API}/teams`, { headers: owner.h, data: { team_name: name, location: at, area: "greater noida west", city: "greater noida west", category: "friendly", preferred_formats: ["T20"], ...extra } }), "team");
const team = await mk(cap, "Greater Noida Nomads");
await ok(await api.put(`${API}/teams/${team.id}/record`, { headers: cap.h, data: { won: 48, lost: 54, tied: 0, no_result: 0 } }), "record");
const code = (await ok(await api.post(`${API}/teams/${team.id}/invite-link`, { headers: cap.h }), "team link")).code;
const joinTeam = async (u) => ok(await api.post(`${API}/team-links/${code}/join`, { headers: u.h }), `join team ${u.name}`);
const amit = await newUser("Amit Bhasin", "bowler"), vivek = await newUser("Vivek", "bowler"), tarun = await newUser("Tarun Bhatnagar", "batsman"), dev = await newUser("Dev Anand", "wicketkeeper"), me = await newUser("Karan Mehta", "all_rounder");
await photo(me, crop("bowler.jpg", 2));
for (const u of [amit, vivek, tarun, dev, me]) await joinTeam(u);

async function match(t, title, { capacity = 12, days = 3, venue = "Greenfield Stadium", outside = false } = {}) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + days * 86_400_000));
  const m = await ok(await api.post(`${API}/matches`, { headers: cap.h, data: { team_id: t.id, title, description: null, venue: { name: venue, address: `${venue}, Sorkha, Noida`, area: "Sorkha", city: "Noida" }, location: at,
    start_at: `${day}T07:15:00+05:30`, end_at: `${day}T10:45:00+05:30`, timezone: "Asia/Kolkata", format: "T20", category: "tournament", squad_capacity: capacity,
    required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 }, estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: "batsman", publish: true, open_to_outside: outside } }), "match");
  return m;
}
const joinMatch = async (m, u) => { const c = (await ok(await api.post(`${API}/matches/${m.id}/invite-link`, { headers: cap.h }), "link")).code; await ok(await api.post(`${API}/join/${c}`, { headers: u.h, data: { proposed_role: u.role } }), `join ${u.name}`); };
const main = await match(team, "Cricket sunday season 5 - 4th match", { outside: true });
for (const u of [amit, vivek, tarun, me]) await joinMatch(main, u);
await match(team, "Midweek practice", { days: 6, capacity: 14, venue: "Sector 76 Nets" });
// someone outside asks to join the team
const asker = await newUser("Rehan Qureshi", "all_rounder");
await ok(await api.post(`${API}/teams/${team.id}/join-requests`, { headers: asker.h }), "ask to join");
const outsider = await newUser("Olly Outsider", "batsman");

// second team: nothing added yet (no logo, no cover, no record, no match), long name
const bare = await mk(cap, "Shaheed Vijay Singh Pathik Sports Club Seniors", { area: "Knowledge Park II", city: "Greater Noida", preferred_formats: [] });
// third team: results recorded on OneShort, a logo and a cover photograph, a co-captain
const club = await mk(cap, "Sector 76 Strikers", { area: "Sector 76", city: "Noida", preferred_formats: ["T20", "30_OVER", "T10"], description: "Weekend cricket in Noida since 2019. New players welcome." });
const clubCode = (await ok(await api.post(`${API}/teams/${club.id}/invite-link`, { headers: cap.h }), "club link")).code;
for (const u of [amit, tarun]) await ok(await api.post(`${API}/team-links/${clubCode}/join`, { headers: u.h }), "join club");
await ok(await api.put(`${API}/teams/${club.id}/members/${amit.id}`, { headers: cap.h, data: { member_role: "admin" } }), "co-captain");
await ok(await api.put(`${API}/teams/${club.id}`, { headers: cap.h, data: { logo: await upload(cap, logoFile, "team_logo", "image/png"), cover_image: await upload(cap, crop("stadium-crowd.jpg", 9, 1600, 700), "team_cover") } }), "club pictures");
await ok(await api.put(`${API}/teams/${club.id}/record`, { headers: cap.h, data: { won: 10, lost: 7, tied: 1, no_result: 1 } }), "club record");
const outcomes = ["won", "lost", "won", "won", "no_result", "tied"];
for (let i = 0; i < outcomes.length; i++) {
  const m = await match(club, ["Sunday league round 6", "Corporate cup semi-final", "Sunday league round 5", "Friendly v Riverside CC", "Sunday league round 4", "Night T20 opener"][i], { days: 2 + i, venue: "Sector 76 Ground" });
  py(`end = datetime.now(tz.utc) - timedelta(days=${i * 6 + 1})\ndb.matches.update_one({"_id": ObjectId("${m.id}")}, {"$set": {"start_at": end - timedelta(hours=3), "end_at": end, "match_status": "recruiting"}})`);
  await ok(await api.put(`${API}/matches/${m.id}/result`, { headers: cap.h, data: { outcome: outcomes[i] } }), "result");
}

async function session(baseUrl, user, { width = 390, height = 844, view = "player" } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, baseURL: baseUrl, serviceWorkers: "block" });
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.evaluate((v) => { localStorage.setItem("oneshort.view", v); localStorage.setItem("oneshort.installSnooze", String(Date.now() + 9e9)); for (const k of ["result", "record"]) localStorage.setItem(`oneshort.snoozeAll.${k}`, "1"); }, view);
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
  await page.waitForTimeout(600);
  const file = path.join(OUT, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const vp = page.viewportSize();
  if (full) { const h = await page.evaluate(() => document.documentElement.scrollHeight); await page.setViewportSize({ width: vp.width, height: Math.max(vp.height, h) }); await page.waitForTimeout(200); }
  await page.screenshot({ path: file });
  if (full) await page.setViewportSize(vp);
  results.push({ name, sideways: await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) });
};
const open = async (page, t, tab) => { await page.goto(`/team/${t.id}${tab ? `?tab=${tab}` : ""}`); await page.getByRole("tablist", { name: "Team profile" }).waitFor(); await page.locator(".skeleton").first().waitFor({ state: "detached" }).catch(() => {}); };

if (process.env.OLD) {
  const { ctx, page } = await session(OLD, cap, { view: "captain" });
  await page.goto(`/team/${team.id}`); await page.getByRole("tab", { name: "Overview" }).waitFor(); await shot(page, "before/team-overview.png");
  await page.getByRole("tab", { name: "Results" }).click(); await shot(page, "before/team-results.png");
  await page.getByRole("tab", { name: /players/i }).click(); await shot(page, "before/team-players.png");
  await ctx.close();
} else {
  { // a member's view: the reference screens
    const { ctx, page } = await session(NEW, me);
    await open(page, team); await shot(page, "01-overview.png"); await shot(page, "05-member-view.png");
    await open(page, team, "players"); await shot(page, "02-players.png");
    await open(page, team, "results"); await shot(page, "03-results.png"); await shot(page, "12-no-results.png");
    await open(page, club, "results"); await shot(page, "13-match-history.png");
    await page.getByRole("button", { name: "Share team" }).click(); await page.getByRole("dialog", { name: "Share team profile" }).waitFor(); await shot(page, "07b-share-team.png", { full: false });
    for (const w of [320, 360, 375, 390, 393, 412, 430, 768, 1280]) {
      await page.setViewportSize({ width: w, height: w >= 768 ? 1000 : 844 });
      for (const tab of ["", "players", "results"]) { await open(page, team, tab); await shot(page, `responsive/${tab || "overview"}-${w}.png`); }
    }
    await ctx.close();
  }
  { // captain
    const { ctx, page } = await session(NEW, cap, { view: "captain" });
    await open(page, team); await shot(page, "04-captain-view.png");
    await open(page, team, "players"); await shot(page, "08-join-requests.png");
    await page.getByRole("button", { name: "Invite players" }).click(); await page.getByRole("group", { name: "Team invite link" }).waitFor(); await shot(page, "07-invite-players.png", { full: false });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Manage Amit Bhasin" }).click(); await page.getByRole("button", { name: "Make co-captain" }).waitFor(); await shot(page, "14-member-management.png", { full: false });
    await page.getByRole("button", { name: "Remove from team" }).click(); await page.getByRole("button", { name: "Remove player" }).waitFor(); await shot(page, "14b-remove-player.png", { full: false });
    await page.keyboard.press("Escape");
    await open(page, team); await page.getByRole("button", { name: "Edit team" }).click(); await page.getByRole("dialog", { name: "Edit team" }).waitFor(); await shot(page, "09-edit-team.png", { full: false });
    await page.keyboard.press("Escape");
    await open(page, bare); await shot(page, "10-no-team-logo.png"); await shot(page, "11-no-upcoming-matches.png");
    await open(page, bare, "results"); await shot(page, "12b-no-record-yet.png");
    await open(page, club); await shot(page, "04b-captain-logo-and-cover.png");
    await ctx.close();
  }
  { // someone outside the team, and someone whose request is waiting
    const a = await session(NEW, outsider); await open(a.page, team); await shot(a.page, "06-public-view.png");
    await open(a.page, team, "players"); await shot(a.page, "06b-public-players.png"); await a.ctx.close();
    const b = await session(NEW, asker); await open(b.page, team); await shot(b.page, "06c-request-pending.png"); await b.ctx.close();
  }
}
await browser.close();
console.log(JSON.stringify({ team: team.id, club: club.id, cap: cap.email, shots: results.length, sideways: results.filter((r) => r.sideways > 0) }));
