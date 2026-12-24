/**
 * Captures the real Captain hub and Player home from the local isolated stack (synthetic accounts only).
 * Run from web-next:  node ../design/dashboard/src/capture.mjs   (stack: web :4174, api :8002; old build on :4175 if OLD=1)
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const require = createRequire(process.cwd() + "/");
const { chromium, request: pwRequest } = require("@playwright/test");
const OUT = path.resolve(process.cwd(), "../design/dashboard");
const NEW = "http://127.0.0.1:4174", OLD = "http://127.0.0.1:4175", API = "http://127.0.0.1:8002/api/v1", PW = "E2ePlayr2026!";
const ok = async (r, what) => { if (!r.ok()) throw new Error(`${what}: ${r.status()} ${await r.text()}`); return (await r.json().catch(() => ({}))).data; };
const api = await pwRequest.newContext();
// a quiet corner of the map for each run, so other test data does not show up as "games near you"
const base = { lat: 26.2 + Math.random() * 0.5, lng: 73.0 + Math.random() * 0.5 };
const at = (dx = 0) => ({ lat: base.lat + dx, lng: base.lng });

async function newUser(name, role = "batsman", where = at()) {
  const email = `${name.split(" ")[0].toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const d = await ok(await api.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 150", ...where } } }), "register");
  const h = { Authorization: `Bearer ${d.access_token}` };
  const cur = (await ok(await api.get(`${API}/agreements/current`), "agreement")).version;
  await api.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, name, h, id: (await ok(await api.get(`${API}/users/me`, { headers: h }), "me")).id };
}
const photo = async (u, file) => {
  const up = await ok(await api.post(`${API}/uploads/images`, { headers: u.h, multipart: { purpose: "profile", file: { name: "p.jpg", mimeType: "image/jpeg", buffer: fs.readFileSync(file) } } }), "upload");
  await ok(await api.put(`${API}/users/me`, { headers: u.h, data: { profile_image: up.url } }), "set photo");
};
function sunday(weeks = 0) {
  const d = new Date(Date.now() + 2 * 86_400_000);
  while (new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "Asia/Kolkata" }).format(d) !== "Sun") d.setTime(d.getTime() + 86_400_000);
  d.setTime(d.getTime() + weeks * 7 * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
}
async function captain(name) {
  const c = await newUser(name);
  await ok(await api.post(`${API}/captains/me/enable`, { headers: c.h }), "captain on");
  c.team = await ok(await api.post(`${API}/teams`, { headers: c.h, data: { team_name: `${name.split(" ")[1]} XI`, location: at(), area: "Sector 150", city: "Noida", category: "friendly" } }), "team");
  return c;
}
const match = (c, title, day, extra = {}) => api.post(`${API}/matches`, { headers: c.h, data: { team_id: c.team.id, title, venue: { name: "Sector 150 Sports Ground", address: "Sector 150", area: "Sector 150", city: "Noida" }, location: at(), start_at: `${day}T07:15:00+05:30`, end_at: `${day}T10:45:00+05:30`, timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 11, required_roles: {}, estimated_expenses_paise: 715000, default_contribution_type: "payee", captain_plays: true, publish: true, open_to_outside: false, ...extra } });
const free_on = (p, day, where = at()) => api.post(`${API}/availability`, { headers: p.h, data: { start_at: `${day}T06:00:00+05:30`, end_at: `${day}T12:00:00+05:30`, status: "available", max_travel_km: 10, location: where, location_label: "Sector 150" } });
/** The captain invites, the player accepts, the captain confirms: one more confirmed place. */
async function confirm(c, m, p) {
  await ok(await free_on(p, sunday(0)), "free");
  const r = await ok(await api.post(`${API}/matches/${m.id}/invitations`, { headers: c.h, data: { invites: [{ player_id: p.id, contribution_type: "payee" }] } }), "invite");
  if (!r[0]?.ok) throw new Error(`invite refused: ${JSON.stringify(r[0])}`);
  const id = r[0].invitation_id;
  await ok(await api.post(`${API}/invitations/${id}/accept`, { headers: p.h, data: {} }), "accept");
  const c2 = await api.post(`${API}/invitations/${id}/confirm`, { headers: c.h, data: {} });
  if (!c2.ok() && c2.status() !== 409) throw new Error(`confirm: ${c2.status()} ${await c2.text()}`);
  return id;
}

const PORTRAIT = process.env.PORTRAIT;   // an optional synthetic or licensed portrait for the avatar shots
// 1. the reference state: a captain 7 short of 11, who also plays
const cap = await captain("Arjun Mehra");
const m1 = await ok(await match(cap, "Cricket Sunday Season 5 · Match 4", sunday(0)), "match");
const squad = [];
for (const n of ["Kabir Singh", "Rohan Verma", "Imran Sheikh"]) { const p = await newUser(n, "bowler"); await confirm(cap, m1, p); squad.push(p); }
await ok(await match(cap, "Sector 150 friendly", sunday(1)), "match 2");
if (PORTRAIT) await photo(cap, PORTRAIT);
// 2. one short, full squad (a 6-a-side), no match
const capOne = await captain("Dev Malhotra");
const six = await ok(await match(capOne, "Six-a-side evening", sunday(0), { squad_capacity: 6 }), "six");
const sixers = []; for (const n of ["Aman Gill", "Vikram Rao", "Sahil Jain", "Nikhil Bose"]) { const p = await newUser(n); await confirm(capOne, six, p); sixers.push(p); }
const capFull = await captain("Neil Dsouza");
const full = await ok(await match(capFull, "Sunday six", sunday(0), { squad_capacity: 6 }), "full");
for (const n of ["Tarun Mehta", "Yash Goel", "Parth Shah", "Kunal Roy", "Zaid Khan"]) { const p = await newUser(n); await confirm(capFull, full, p); }
const capNone = await captain("Farhan Qureshi");
// 3. players: invited (not answered), nothing nearby, a game nearby, availability shared
const invited = await newUser("Ishaan Kapoor", "bowler");
await ok(await free_on(invited, sunday(0)), "free");
await ok(await api.post(`${API}/matches/${m1.id}/invitations`, { headers: cap.h, data: { invites: [{ player_id: invited.id, contribution_type: "payee", proposed_role: "bowler" }] } }), "invite only");
const far = { lat: base.lat + 3, lng: base.lng + 3 };
const lonely = await newUser("Meera Nair", "batsman", far);
const free = await newUser("Aditya Rao", "all_rounder", far);
await ok(await api.post(`${API}/availability`, { headers: free.h, data: { start_at: `${sunday(0)}T06:00:00+05:30`, end_at: `${sunday(0)}T11:00:00+05:30`, status: "available", max_travel_km: 10, location: far, location_label: "Sector 150" } }), "availability");
const seeker = await newUser("Rahul Bhatia", "bowler");
const capOpen = await captain("Sameer Joshi");
await ok(await match(capOpen, "Open Sunday T20", sunday(0), { open_to_outside: true, required_roles: { bowler: 1 } }), "open match");

const browser = await chromium.launch();
async function session(baseUrl, user, view, { width = 390, height = 844, scale = 3, fees = false, numberOk = false, quiet = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: scale, baseURL: baseUrl, serviceWorkers: "block" });
  const page = await ctx.newPage();
  // Synthetic fixtures for states that need a finished, split match or a confirmed number: only the reply is changed.
  const swap = (glob, fn) => page.route(glob, async (r) => { const res = await r.fetch(); const j = await res.json(); j.data = fn(j.data); await r.fulfill({ response: res, json: j }); });
  if (fees) await swap("**/api/v1/settlements/collect*", () => [{ match_id: "fixture", title: "Cricket Sunday Season 5 · Match 3", outstanding_paise: 608_700, pending_count: 5, stage: "collecting" }]);
  if (numberOk) await swap("**/api/v1/auth/options*", (d) => ({ ...d, phone_confirm: null }));
  if (quiet) await swap("**/api/v1/discovery/teams*", (d) => (Array.isArray(d) ? [] : { ...d, items: [], total: 0 }));
  await page.goto("/login");
  await page.evaluate((v) => { localStorage.setItem("oneshort.view", v); localStorage.setItem("oneshort.installSnooze", String(Date.now() + 9e9)); }, view);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}
const report = [];
async function snap(page, file, { full = false, tab } = {}) {
  if (tab) await page.getByRole("tab", { name: tab }).click();
  await page.getByRole("heading", { level: 1 }).first().waitFor();
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1500);
  // the app's own one-per-visit pop-ups (rating game, team record) are put off, as a person would
  for (let i = 0; i < 4; i++) {
    const later = page.getByRole("dialog").getByRole("button", { name: /^(Later|Not now)$/ }).first();
    if (!(await later.isVisible().catch(() => false))) break;
    await later.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(900);
  }
  for (let i = 0; i < 4; i++) {
    const x = page.getByRole("status", { name: "Player joined" }).getByRole("button", { name: "Close" }).first();
    if (!(await x.isVisible().catch(() => false))) break;
    await x.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(600);
  }
  await page.waitForTimeout(500);
  report.push({ file, width: page.viewportSize().width, fits: await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth) });
  fs.mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
  await page.screenshot({ path: path.join(OUT, file), fullPage: full });
}
const shot = async (user, view, file, o = {}) => { const p = await session(o.base ?? NEW, user, view, o); await snap(p, file, o); if (!o.keep) await p.context().close(); return p; };

const REF = { fees: true, numberOk: true, quiet: true };   // the state the approved picture shows
await shot(cap, "captain", "captain-home.png", REF);
await shot(cap, "captain", "captain-home-full.png", { ...REF, full: true });
await shot(squad[0], "player", "player-home.png", REF);
await shot(squad[0], "player", "player-home-full.png", { ...REF, full: true });
await shot(cap, "captain", "captain-new-account.png", { full: true });
await shot(capOne, "captain", "captain-one-short.png");
await shot(capFull, "captain", "captain-full-squad.png");
await shot(capNone, "captain", "captain-no-match.png");
await shot(invited, "player", "player-invitation.png");
await shot(seeker, "player", "player-nearby-games.png", { full: true });
await shot(lonely, "player", "player-empty-state.png");
await shot(free, "player", "player-availability.png");
{ const p = await session(NEW, cap, "captain", REF); await snap(p, "captain-home-photo.png"); await p.screenshot({ path: path.join(OUT, "profile-avatar.png"), clip: { x: 0, y: 0, width: 390, height: 150 } }); await p.context().close(); }
for (const [w, h] of [[320, 568], [360, 800], [375, 812], [393, 852], [412, 915], [430, 932], [768, 1024], [1280, 800]]) {
  await shot(cap, "captain", `responsive/captain-${w}.png`, { ...REF, width: w, height: h, scale: 2 });
  await shot(squad[0], "player", `responsive/player-${w}.png`, { ...REF, width: w, height: h, scale: 2 });
}
if (process.env.OLD) {
  await shot(cap, "captain", "before/captain-home.png", { base: OLD });
  await shot(squad[0], "player", "before/player-home.png", { base: OLD });
  const uri = (f) => `data:image/png;base64,${fs.readFileSync(path.join(OUT, f)).toString("base64")}`;
  const html = (title, a, b) => `<body style="margin:0;background:#FAF7F3;font:600 30px system-ui;color:#241B17"><div style="display:flex;gap:60px;padding:50px 60px"><figure style="margin:0"><figcaption style="margin-bottom:20px">Today — ${title}</figcaption><img src="${uri(a)}" width="585" style="border:1px solid #E2DED8;border-radius:28px"></figure><figure style="margin:0"><figcaption style="margin-bottom:20px;color:#874713">New — ${title}</figcaption><img src="${uri(b)}" width="585" style="border:1px solid #E2DED8;border-radius:28px"></figure></div></body>`;
  const pg = await (await browser.newContext({ viewport: { width: 1350, height: 1440 } })).newPage();
  for (const [t, a, b, o] of [["Captain hub", "before/captain-home.png", "captain-home.png", "compare-captain.png"], ["Player home", "before/player-home.png", "player-home.png", "compare-player.png"]]) { await pg.setContent(html(t, a, b)); await pg.waitForTimeout(500); await pg.screenshot({ path: path.join(OUT, o), fullPage: true }); }
}
await browser.close();
console.log(JSON.stringify(report.filter((r) => !r.fits)), `${report.length} captures, ${report.filter((r) => r.fits).length} without sideways scroll`);
