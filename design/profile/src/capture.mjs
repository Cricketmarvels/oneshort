/**
 * Captures the real profile screens from the local isolated stack (synthetic accounts only).
 * Run from web-next:  node ../design/profile/src/capture.mjs   (stack: web :4174, api :8002; old build on :4175 if OLD=1)
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const require = createRequire(process.cwd() + "/");
const { chromium, request: pwRequest } = require("@playwright/test");
const OUT = path.resolve(process.cwd(), "../design/profile");
const NEW = "http://127.0.0.1:4174", OLD = "http://127.0.0.1:4175", API = "http://127.0.0.1:8002/api/v1", PW = "E2ePlayr2026!";
const IMG = path.resolve(process.cwd(), "public/images");
const ok = async (r, what) => { if (!r.ok()) throw new Error(`${what}: ${r.status()} ${await r.text()}`); return (await r.json().catch(() => ({}))).data; };

const api = await pwRequest.newContext();
async function newUser(name, role) {
  const email = `${name.split(" ")[0].toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const d = await ok(await api.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 150", lat: 28.57, lng: 77.36 } } }), "register");
  const h = { Authorization: `Bearer ${d.access_token}` };
  const cur = (await ok(await api.get(`${API}/agreements/current`), "agreement")).version;
  await api.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, name, h, id: (await ok(await api.get(`${API}/users/me`, { headers: h }), "me")).id };
}
async function cover(u, file) {
  const up = await ok(await api.post(`${API}/uploads/images`, { headers: u.h, multipart: { purpose: "profile_cover", file: { name: file, mimeType: "image/jpeg", buffer: fs.readFileSync(file) } } }), "upload");
  await ok(await api.put(`${API}/users/me`, { headers: u.h, data: { cover_image: up.url } }), "set cover");
}
function sunday(weeks = 0) {
  const d = new Date(Date.now() + 2 * 86_400_000);
  while (new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "Asia/Kolkata" }).format(d) !== "Sun") d.setTime(d.getTime() + 86_400_000);
  d.setTime(d.getTime() + weeks * 7 * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
}
const cap = await newUser("Arjun Mehra", "batsman"), bowler = await newUser("Kabir Singh", "bowler");
await ok(await api.post(`${API}/captains/me/enable`, { headers: cap.h }), "captain");
const team = await ok(await api.post(`${API}/teams`, { headers: cap.h, data: { team_name: "Noida Knights", location: { lat: 28.57, lng: 77.36 }, area: "Sector 150", city: "Noida", category: "friendly" } }), "team");
const mk = (title, day, extra = {}) => api.post(`${API}/matches`, { headers: cap.h, data: { team_id: team.id, title, venue: { name: "Sector 150 Sports Ground", address: "Sector 150", area: "Sector 150", city: "Noida" }, location: { lat: 28.57, lng: 77.36 }, start_at: `${day}T07:00:00+05:30`, end_at: `${day}T10:30:00+05:30`, timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: 11, required_roles: { bowler: 1 }, estimated_expenses_paise: 715000, default_contribution_type: "payee", captain_plays: true, publish: true, open_to_outside: true, ...extra } });
await ok(await mk("Sunday T20", sunday(0)), "match 1");
await ok(await mk("Sector 150 friendly", sunday(1), { required_roles: {} }), "match 2");
await ok(await api.put(`${API}/players/me`, { headers: bowler.h, data: { primary_role: "bowler", secondary_roles: [], batting_style: "right_hand", bowling_style: "right_arm_fast", experience_years: 6, preferred_formats: ["T20"], preferred_days: ["sun"], preferred_timing: ["morning"], previous_teams: [], bio: "New-ball bowler. Happy to fill in for a Sunday morning game around Noida.", locality: "Sector 150", availability_visibility: "discoverable", home_location: { lat: 28.57, lng: 77.36 }, cricheroes_profile_url: "https://cricheroes.com/player-profile/1234567/kabir-singh" } }), "player profile");
await ok(await api.post(`${API}/availability`, { headers: bowler.h, data: { start_at: `${sunday(0)}T06:00:00+05:30`, end_at: `${sunday(0)}T11:00:00+05:30`, status: "available", max_travel_km: 10, location: { lat: 28.57, lng: 77.36 }, location_label: "Sector 150" } }), "availability");
// a licensed photo from web-next/public/images, cropped to the cover shape the in-app crop tool produces
await cover(cap, process.env.COVER ?? path.join(IMG, "club-ground.jpg"));

const browser = await chromium.launch();
async function session(base, user, { width = 390, height = 844, scale = 3, mobile = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: scale, baseURL: base, serviceWorkers: "block" });
  const page = await ctx.newPage();
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/, "New rating questions"]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: "Later" }).click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}
const report = [];
async function snap(page, url, file, { full = false, wait } = {}) {
  await page.goto(url);
  if (wait) await wait(page); else await page.getByRole("heading", { level: 1 }).first().waitFor();
  await page.waitForTimeout(900);
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  report.push({ file, width: page.viewportSize().width, fits });
  await page.screenshot({ path: path.join(OUT, file), fullPage: full });
}

// the new screens
const asBowler = await session(NEW, bowler), asCap = await session(NEW, cap);
await snap(asBowler, `/captain/${cap.id}`, "final-captain-public.png");
await snap(asBowler, `/captain/${cap.id}`, "final-captain-public-full.png", { full: true });
await snap(asCap, `/captain/${cap.id}`, "final-captain-own.png");
await snap(asCap, `/player/${bowler.id}`, "final-player-public.png");
await snap(asCap, `/player/${bowler.id}`, "final-player-public-full.png", { full: true });
await snap(asBowler, `/player/${bowler.id}`, "final-player-own.png");
await snap(asBowler, "/profile", "edit-profile.png", { wait: (p) => p.getByRole("button", { name: /Saved|Save changes/ }).waitFor() });
await asBowler.getByRole("button", { name: /Cricket identity/ }).click();
await asBowler.getByRole("button", { name: /Cricket identity/ }).scrollIntoViewIfNeeded();
await asBowler.evaluate(() => window.scrollBy(0, 260));
await asBowler.waitForTimeout(600);
await asBowler.screenshot({ path: path.join(OUT, "edit-profile-section.png") });
await snap(asBowler, "/availability", "availability.png", { wait: (p) => p.waitForTimeout(2500) });
await asBowler.goto(`/player/${bowler.id}`);
await asBowler.getByRole("button", { name: "Share this profile" }).click();
await asBowler.getByRole("dialog", { name: "Share your card" }).getByRole("img", { name: /Your OneShort card/ }).waitFor();
await asBowler.waitForTimeout(900);
await asBowler.screenshot({ path: path.join(OUT, "share-player-card.png") });

// other widths
fs.mkdirSync(path.join(OUT, "responsive"), { recursive: true });
for (const [w, h, mobile] of [[320, 640, true], [360, 780, true], [430, 932, true], [768, 1024, false], [1280, 800, false]]) {
  const p = await session(NEW, bowler, { width: w, height: h, scale: 2, mobile });
  await snap(p, `/captain/${cap.id}`, `responsive/captain-${w}.png`);
  await snap(p, `/player/${bowler.id}`, `responsive/player-${w}.png`);
  await snap(p, "/profile", `responsive/edit-${w}.png`, { wait: (pg) => pg.getByRole("button", { name: /Saved|Save changes/ }).waitFor() });
  await p.context().close();
}

// the screens as they are live today, for the comparison
if (process.env.OLD) {
  fs.mkdirSync(path.join(OUT, "before"), { recursive: true });
  const oB = await session(OLD, bowler), oC = await session(OLD, cap);
  await snap(oB, `/player/${cap.id}`, "before/captain-seen-by-player.png");
  await snap(oC, `/player/${bowler.id}`, "before/player-seen-by-captain.png");
  await snap(oB, "/profile", "before/edit-profile.png", { wait: (p) => p.waitForTimeout(2500) });
  const uri = (f) => `data:image/png;base64,${fs.readFileSync(path.join(OUT, f)).toString("base64")}`;
  const html = (title, a, b) => `<body style="margin:0;background:#FAF8F2;font:600 30px system-ui;color:#30231C"><div style="display:flex;gap:60px;padding:50px 60px"><figure style="margin:0"><figcaption style="margin-bottom:20px">Today — ${title}</figcaption><img src="${uri(a)}" width="585" style="border:1px solid #E8DED2;border-radius:28px"></figure><figure style="margin:0"><figcaption style="margin-bottom:20px;color:#875326">New — ${title}</figcaption><img src="${uri(b)}" width="585" style="border:1px solid #E8DED2;border-radius:28px"></figure></div></body>`;
  const c = await browser.newContext({ viewport: { width: 1350, height: 1440 } }); const pg = await c.newPage();
  for (const [title, a, b, out] of [["Edit profile", "before/edit-profile.png", "edit-profile.png", "compare-edit-profile.png"], ["Captain, seen by a player", "before/captain-seen-by-player.png", "final-captain-public.png", "compare-captain.png"], ["Player, seen by a captain", "before/player-seen-by-captain.png", "final-player-public.png", "compare-player.png"]]) {
    await pg.setContent(html(title, a, b)); await pg.waitForTimeout(500); await pg.screenshot({ path: path.join(OUT, out), fullPage: true });
  }
}
await browser.close();
console.log(JSON.stringify(report.filter((r) => !r.fits)), `${report.length} captures, ${report.filter((r) => r.fits).length} without sideways scroll`);
