/**
 * Captures the real Rankings screen from the local isolated stack (synthetic accounts only).
 * Run from web-next:  node ../design/leaderboard/src/capture.mjs   (stack: web :4174, api :8002; old build on :4175 if OLD=1)
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const require = createRequire(process.cwd() + "/");
const { chromium, request: pwRequest } = require("@playwright/test");
const OUT = path.resolve(process.cwd(), "../design/leaderboard");
const NEW = "http://127.0.0.1:4174", OLD = "http://127.0.0.1:4175", API = "http://127.0.0.1:8002/api/v1", PW = "E2ePlayr2026!";
const ok = async (r, what) => { if (!r.ok()) throw new Error(`${what}: ${r.status()} ${await r.text()}`); return (await r.json().catch(() => ({}))).data; };
const api = await pwRequest.newContext();
// a quiet corner of the map for each run, so only these players are within 20 km
const base = { lat: -20 + Math.random() * 15, lng: 55 + Math.random() * 20 };
const near = (i) => ({ lat: base.lat + (i % 5) * 0.011, lng: base.lng + (i % 3) * 0.013 });

async function newUser(name, role, i) {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const d = await ok(await api.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 150", ...near(i) } } }), "register");
  const h = { Authorization: `Bearer ${d.access_token}` };
  const cur = (await ok(await api.get(`${API}/agreements/current`), "agreement")).version;
  await api.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, name, h, id: (await ok(await api.get(`${API}/users/me`, { headers: h }), "me")).id };
}
// licensed photographs already in the app, cropped square, stand in for uploaded profile photos
const TMP = fs.mkdtempSync("/tmp/lb-");
const crop = (src, n) => { const f = path.join(TMP, `p${n}.jpg`); fs.copyFileSync(path.resolve("public/images", src), f); execFileSync("sips", ["-c", "640", "640", f], { stdio: "ignore" }); return f; };
const photo = async (u, file) => {
  const up = await ok(await api.post(`${API}/uploads/images`, { headers: u.h, multipart: { purpose: "profile", file: { name: "p.jpg", mimeType: "image/jpeg", buffer: fs.readFileSync(file) } } }), "upload");
  await ok(await api.put(`${API}/users/me`, { headers: u.h, data: { profile_image: up.url } }), "set photo");
};
const bat = (runs, sr, m) => ({ role: "batsman", matches: m, years_playing: Math.max(1, Math.round(m / 12)), batting: { best_runs: runs, best_balls: Math.round((runs * 100) / sr), strike_rate: sr, fours: m * 2, sixes: Math.round(m / 2) } });
const bowl = (w, eco, m) => ({ role: "bowler", matches: m, years_playing: Math.max(1, Math.round(m / 12)), bowling: { best_wickets: w, best_runs: 18, economy: eco, wickets: Math.round(m * 1.2) } });
const both = (runs, sr, w, eco, m) => ({ ...bat(runs, sr, m), ...bowl(w, eco, m), role: "all_rounder" });
const PLAYERS = [
  ["Aarav Srivastava", "all_rounder", both(88, 142, 4, 6.4, 90), null],
  ["Ishaan Tyagi", "batsman", bat(96, 148, 85), "batting-action.jpg"],
  ["Dhruv Verma", "bowler", bowl(5, 5.9, 80), null],
  ["Pranav Joshi", "batsman", bat(74, 132, 70), "club-ground.jpg"],
  ["Aman Bhatt", "all_rounder", both(62, 126, 3, 7.0, 60), "stadium-crowd.jpg"],
  ["Nikhil Sengar", "all_rounder", both(55, 120, 3, 7.3, 48), null],
  ["Anshul Mahindru", "all_rounder", both(48, 116, 2, 7.6, 40), null],
  ["Mukul Singhania", "bowler", bowl(3, 7.2, 36), null],
  ["Abhimanyu Rathore", "all_rounder", both(35, 104, 2, 8.2, 24), null],
  ["Kuldeep Ahlawat", "batsman", bat(31, 98, 20), null],
  ["Abhishek Tomar", "bowler", bowl(2, 8.6, 14), null],
];
const players = [];
for (const [i, [name, role, career, pic]] of PLAYERS.entries()) {
  const u = await newUser(name, role, i);
  await ok(await api.put(`${API}/players/me/career`, { headers: u.h, data: career }), `career ${name}`);
  if (pic) await photo(u, crop(pic, i));
  players.push(u);
}
// the viewer: a captain with a modest self-rating, an upcoming match (so Invite has somewhere to invite to) and a photo
const me = await newUser("Arjun Mehra", "batsman", 2);
await ok(await api.put(`${API}/players/me/career`, { headers: me.h, data: bat(18, 82, 8) }), "career me");
await photo(me, crop("bowler.jpg", 99));
await ok(await api.post(`${API}/captains/me/enable`, { headers: me.h }), "captain on");
const team = await ok(await api.post(`${API}/teams`, { headers: me.h, data: { team_name: "Mehra XI", location: near(2), area: "Sector 150", city: "Noida", category: "friendly" } }), "team");
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + 4 * 86_400_000));
await ok(await api.post(`${API}/matches`, { headers: me.h, data: { team_id: team.id, title: "Cricket Sunday Season 5 · Match 4", venue: { name: "Sector 150 Sports Ground", address: "Sector 150", area: "Sector 150", city: "Noida" }, location: near(2), start_at: `${day}T07:15:00+05:30`, end_at: `${day}T10:45:00+05:30`, timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 11, required_roles: {}, estimated_expenses_paise: 715000, default_contribution_type: "payee", captain_plays: true, publish: true, open_to_outside: false } }), "match");
const newbie = await newUser("Meera Nair", "batsman", 3);   // no rating yet

const browser = await chromium.launch();
const KEPT = (o = {}) => JSON.stringify({ category: "overall", chosen: { where: { kind: "near", km: 20 }, role: "" }, list: null, ...o });
async function session(baseUrl, user, { width = 390, height = 844, scale = 3, kept = KEPT() } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: scale, baseURL: baseUrl, serviceWorkers: "block" });
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.evaluate((k) => { localStorage.setItem("oneshort.view", "captain"); localStorage.setItem("oneshort.installSnooze", String(Date.now() + 9e9)); if (k) sessionStorage.setItem("oneshort.rankings", k); }, kept);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/players");   // straight to Rankings: home's one-per-visit pop-ups never open
  await page.getByRole("heading", { name: "Rankings" }).waitFor();
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1500);
  return page;
}
const report = [];
async function snap(page, file, { full = false } = {}) {
  await page.waitForTimeout(700);
  report.push({ file, width: page.viewportSize().width, fits: await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth) });
  fs.mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
  await page.screenshot({ path: path.join(OUT, file), fullPage: full });
}

{
  const p = await session(NEW, me);
  await snap(p, "01-overall.png");
  await snap(p, "01-overall-full.png", { full: true });
  await p.evaluate(() => window.scrollTo(0, 560)); await snap(p, "02-ranked-list.png");
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await snap(p, "12-current-user.png");
  await p.evaluate(() => window.scrollTo(0, 0));
  for (const [tab, file] of [["Batting", "03-batting.png"], ["Bowling", "04-bowling.png"], ["All-round", "05-all-round.png"], ["Rising", "06-rising.png"]]) {
    await p.getByRole("tab", { name: tab, exact: true }).click(); await p.waitForLoadState("networkidle").catch(() => {}); await p.waitForTimeout(900); await snap(p, file);
  }
  await p.getByRole("tab", { name: "Overall", exact: true }).click(); await p.waitForTimeout(900);
  await p.getByRole("button", { name: /^Filters/ }).click(); await p.waitForTimeout(700); await snap(p, "07-filters.png");
  await p.getByRole("dialog").getByRole("button", { name: "Close" }).click(); await p.waitForTimeout(600);
  await p.getByRole("button", { name: "Search players" }).click(); await p.getByLabel("Search players by name").fill("an"); await p.waitForTimeout(1500); await snap(p, "08-search.png");
  await p.getByRole("button", { name: "Close search" }).click(); await p.waitForTimeout(500);
  await p.getByRole("button", { name: "How ratings work" }).click(); await p.waitForTimeout(700); await snap(p, "09-rating-explanation.png");
  await p.getByRole("dialog").getByRole("button", { name: "Close" }).click(); await p.waitForTimeout(600);
  await p.evaluate(() => window.scrollTo(0, 560)); await p.waitForTimeout(300);
  await p.getByRole("button", { name: /^Invite / }).first().click(); await p.waitForTimeout(1200); await snap(p, "10-invite-player.png");
  await p.context().close();
}
{ const p = await session(NEW, me, { kept: KEPT({ chosen: { where: { kind: "near", km: 5 }, role: "wicketkeeper" } }) }); await snap(p, "11-empty-state.png"); await p.context().close(); }
{ const p = await session(NEW, newbie); await snap(p, "13-no-rating.png"); await p.context().close(); }
for (const [w, h] of [[320, 568], [360, 800], [375, 812], [393, 852], [412, 915], [430, 932], [768, 1024], [1280, 800]]) {
  const p = await session(NEW, me, { width: w, height: h, scale: 2 }); await snap(p, `responsive/overall-${w}.png`);
  await p.evaluate(() => window.scrollTo(0, 560)); await snap(p, `responsive/list-${w}.png`); await p.context().close();
}
if (process.env.OLD) {
  const p = await session(OLD, me, { kept: null });
  // the old screen has no saved filters: choose the same area by hand
  await snap(p, "before/overall.png"); await snap(p, "before/overall-full.png", { full: true }); await p.context().close();
  const uri = (f) => `data:image/png;base64,${fs.readFileSync(path.join(OUT, f)).toString("base64")}`;
  const html = `<body style="margin:0;background:#FAF7F3;font:600 30px system-ui;color:#241B17"><div style="display:flex;gap:60px;padding:50px 60px"><figure style="margin:0"><figcaption style="margin-bottom:20px">Today — Rankings</figcaption><img src="${uri("before/overall.png")}" width="585" style="border:1px solid #E2DED8;border-radius:28px"></figure><figure style="margin:0"><figcaption style="margin-bottom:20px;color:#874713">New — Rankings</figcaption><img src="${uri("01-overall.png")}" width="585" style="border:1px solid #E2DED8;border-radius:28px"></figure></div></body>`;
  const pg = await (await browser.newContext({ viewport: { width: 1350, height: 1440 } })).newPage();
  await pg.setContent(html); await pg.waitForTimeout(500); await pg.screenshot({ path: path.join(OUT, "compare-rankings.png"), fullPage: true });
}
await browser.close();
console.log(JSON.stringify(report.filter((r) => !r.fits)), `${report.length} captures, ${report.filter((r) => r.fits).length} without sideways scroll`);
