/**
 * Captures the real Find players screen from the local isolated stack. Fictional teams and accounts only; the
 * message simulator is on, so nothing is sent to anyone.
 * Run from web-next:  node ../design/discovery/src/capture.mjs   (stack: web :4174, api :8002; old build on :4175 if OLD=1)
 * ONLY=01,06 limits the pictures taken (the data is always made fresh).
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const require = createRequire(process.cwd() + "/");
const { chromium, request: pwRequest } = require("@playwright/test");
const OUT = path.resolve(process.cwd(), "../design/discovery");
const NEW = "http://127.0.0.1:4174", OLD = "http://127.0.0.1:4175", API = "http://127.0.0.1:8002/api/v1", PW = "E2ePlayr2026!";
const only = (process.env.ONLY ?? "").split(",").filter(Boolean);
const want = (name) => !only.length || only.some((o) => name.includes(o));
const ok = async (r, what) => { if (!r.ok()) throw new Error(`${what}: ${r.status()} ${await r.text()}`); return (await r.json().catch(() => ({}))).data; };
const api = await pwRequest.newContext();
// a place of its own, so players from other test runs are never in range
const at = { lat: 19 + Math.random() * 8, lng: 73 + Math.random() * 8 };
const off = (km) => ({ lat: at.lat + km / 111.2, lng: at.lng });

async function newUser(name, role, { style, km = 0 } = {}) {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const home = off(km);
  const d = await ok(await api.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 150", ...home } } }), "register");
  const h = { Authorization: `Bearer ${d.access_token}` };
  const cur = (await ok(await api.get(`${API}/agreements/current`), "agreement")).version;
  await api.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  await ok(await api.put(`${API}/players/me`, { headers: h, data: { primary_role: role, home_location: home, locality: "Sector 150", ...(style ? (role === "batsman" ? { batting_style: style } : { bowling_style: style }) : {}) } }), "profile");
  return { email, name, role, h, home, id: (await ok(await api.get(`${API}/users/me`, { headers: h }), "me")).id };
}
const TMP = fs.mkdtempSync("/tmp/disc-");
const crop = (src, n, w = 640, hgt = 640) => { const f = path.join(TMP, `p${n}.jpg`); fs.copyFileSync(path.resolve("public/images", src), f); execFileSync("sips", ["-c", String(hgt), String(w), f], { stdio: "ignore" }); return f; };
const upload = async (u, file, purpose) => (await ok(await api.post(`${API}/uploads/images`, { headers: u.h, multipart: { purpose, file: { name: path.basename(file), mimeType: "image/jpeg", buffer: fs.readFileSync(file) } } }), "upload")).url;
const photo = async (u, file) => ok(await api.put(`${API}/users/me`, { headers: u.h, data: { profile_image: await upload(u, file, "profile") } }), "set photo");

// the coming Sunday (or today week, if today is Sunday) at 7:15 AM India time
const ist = new Date(Date.now() + 5.5 * 3600_000);
const ahead = ((7 - ist.getUTCDay()) % 7) || 7;
const dayOf = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + n * 86_400_000));
const SUNDAY = dayOf(ahead);

const cap = await newUser("Prakash Jain", "batsman");
await photo(cap, crop("batting-action.jpg", 1));
await ok(await api.post(`${API}/captains/me/enable`, { headers: cap.h }), "captain on");
const mkTeam = async (owner, name) => { const t = await ok(await api.post(`${API}/teams`, { headers: owner.h, data: { team_name: name, location: at, area: "Sector 150", city: "Noida", category: "friendly", preferred_formats: ["T20"] } }), "team"); await api.put(`${API}/teams/${t.id}/record`, { headers: owner.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } }); return t; };
const team = await mkTeam(cap, "Greater Noida Nomads");
async function match(owner, t, title, { capacity = 12, day = SUNDAY, venue = "DevBhoomi Stadium", fee = 650 } = {}) {
  return ok(await api.post(`${API}/matches`, { headers: owner.h, data: { team_id: t.id, title, description: null, venue: { name: venue, address: `${venue}, Sector 150, Noida`, area: "Sector 150", city: "Noida" }, location: at,
    start_at: `${day}T07:15:00+05:30`, end_at: `${day}T10:45:00+05:30`, timezone: "Asia/Kolkata", format: "T20", category: "friendly", squad_capacity: capacity,
    required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 }, estimated_expenses_paise: fee * capacity * 100, default_contribution_type: "payee", captain_plays: true, captain_role: "batsman", publish: true } }), "match");
}
const joinMatch = async (owner, m, u) => { const c = (await ok(await api.post(`${API}/matches/${m.id}/invite-link`, { headers: owner.h }), "link")).code; await ok(await api.post(`${API}/join/${c}`, { headers: u.h, data: { proposed_role: u.role } }), `join ${u.name}`); };
const main = await match(cap, team, "Cricket Sunday");
for (const [n, r] of [["Amit Bhasin", "bowler"], ["Vivek Tomar", "batsman"], ["Tarun Bhatnagar", "batsman"], ["Karan Mehta", "all_rounder"]]) await joinMatch(cap, main, await newUser(n, r, { km: 30 }));
const second = await match(cap, team, "Midweek practice", { day: dayOf(ahead + 3), capacity: 14, venue: "Sector 76 Nets", fee: 0 });

// players who have said they are free on Sunday morning, at different distances
const free = async (u, { day = SUNDAY, status = "available", from = "06:00", to = "11:30" } = {}) => ok(await api.post(`${API}/availability`, { headers: u.h, data: { start_at: `${day}T${from}:00+05:30`, end_at: `${day}T${to}:00+05:30`, status, max_travel_km: 25, location: u.home } }), `slot ${u.name}`);
const rahul = await newUser("Rahul Sharma", "bowler", { style: "right_arm_fast", km: 3.2 }); await photo(rahul, crop("bowler.jpg", 2)); await free(rahul);
const sanjay = await newUser("Sanjay Rawat", "wicketkeeper", { km: 4.6 }); await free(sanjay);
const imran = await newUser("Imran Qadri", "bowler", { style: "left_arm_fast", km: 6.1 }); await free(imran);
const arjun = await newUser("Arjun Menon", "batsman", { style: "left_hand", km: 1.4 }); await photo(arjun, crop("batting-action.jpg", 3, 520, 520)); await free(arjun, { from: "06:30", to: "12:00" });
const deepak = await newUser("Deepak Nair", "all_rounder", { style: "off_spin", km: 7.8 }); await free(deepak);
const naveen = await newUser("Naveen Kohli", "wicketkeeper", { km: 8.9 }); await free(naveen);
const farhan = await newUser("Farhan Ali", "bowler", { style: "leg_spin", km: 5.2 }); await free(farhan, { status: "tentative", from: "07:00", to: "10:00" });
const wide = await newUser("Gaurav Sethi", "bowler", { style: "right_arm_medium", km: 16.5 }); await free(wide);

// a captain with a team and no match yet, and a captain whose only squad is full
const noMatch = await newUser("Meena Rao", "all_rounder"); await ok(await api.post(`${API}/captains/me/enable`, { headers: noMatch.h }), "captain on"); await mkTeam(noMatch, "Sector 150 Sixers");
const fullCap = await newUser("Ishaan Verma", "batsman"); await ok(await api.post(`${API}/captains/me/enable`, { headers: fullCap.h }), "captain on");
const fullTeam = await mkTeam(fullCap, "Expressway Eleven"); const fullMatch = await match(fullCap, fullTeam, "Evening sixes", { capacity: 2, venue: "Expressway Turf" });
await joinMatch(fullCap, fullMatch, await newUser("Rohit Bisht", "bowler", { km: 30 }));
// someone who is not a captain
const plain = await newUser("Kabir Anand", "batsman");

const browser = await chromium.launch();
async function session(baseUrl, user, { width = 390, height = 844, view = "captain" } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: width < 700, hasTouch: true, deviceScaleFactor: width < 700 ? 3 : 2, baseURL: baseUrl, serviceWorkers: "block" });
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
  if (!want(name)) return;
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  const file = path.join(OUT, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const vp = page.viewportSize();
  if (full) { const h = await page.evaluate(() => document.documentElement.scrollHeight); await page.setViewportSize({ width: vp.width, height: Math.max(vp.height, h) }); await page.waitForTimeout(250); }
  await page.screenshot({ path: file });
  if (full) await page.setViewportSize(vp);
  results.push({ name, sideways: await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) });
};
const settle = async (page) => { await page.waitForLoadState("networkidle").catch(() => {}); await page.locator("[aria-busy=true]").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {}); };
const SENTENCE = "I need 1 fast bowler and 1 keeper.";

if (process.env.OLD) {
  const { ctx, page } = await session(OLD, cap);
  await page.goto(`/match/players?way=one-short`); await page.waitForTimeout(2500); await shot(page, "before/auto-no-match-chosen.png");
  await page.goto(`/match/${main.id}/players?way=one-short`); await page.getByLabel("What do you need?").fill("Need 1 fast bowler"); await page.waitForTimeout(2500); await shot(page, "before/one-short.png"); await shot(page, "before/one-short-viewport.png", { full: false });
  await page.goto(`/match/${main.id}/players`); await page.waitForTimeout(2000); await shot(page, "before/find-manually.png");
  await page.goto(`/find-players?day=${SUNDAY}`); await page.waitForTimeout(2500); await shot(page, "before/find-a-player.png");
  await page.goto(`/find-players?day=${dayOf(ahead + 5)}`); await page.waitForTimeout(2500); await shot(page, "before/no-one-free.png");
  await page.setViewportSize({ width: 320, height: 568 }); await page.goto(`/find-players?day=${SUNDAY}`); await page.waitForTimeout(2500); await shot(page, "before/find-a-player-320.png", { full: false });
  await ctx.close();
} else {
  const { ctx, page } = await session(NEW, cap);
  const auto = async (id = main.id) => { await page.goto(`/match/${id}/players?way=one-short`); await page.getByRole("tablist", { name: "Find players" }).waitFor(); await settle(page); };
  const browse = async (q = "") => { await page.goto(`/match/${main.id}/players?way=browse${q}`); await page.getByRole("radiogroup", { name: "Playing role" }).waitFor(); await settle(page); };

  // ---- Auto invite
  await auto(); await page.getByRole("textbox", { name: "What do you need?" }).fill(SENTENCE); await page.getByRole("region", { name: "Selected match" }).waitFor(); await page.waitForTimeout(900);
  await shot(page, "01-auto-invite.png"); await shot(page, "01b-auto-invite-first-screen.png", { full: false });
  // the role buttons, with a sentence that carries a time and a fee
  await page.getByRole("textbox", { name: "What do you need?" }).fill("Need 1 batter after 7 AM, fee ₹650."); await page.waitForTimeout(900);
  await page.getByRole("button", { name: "Add a bowler" }).click(); await page.waitForTimeout(900); await page.getByRole("button", { name: "One more bowler" }).click(); await page.waitForTimeout(1200);
  await page.getByRole("textbox", { name: "What do you need?" }).focus(); await shot(page, "03-search-input.png", { full: false });
  await page.getByRole("button", { name: "Search within: 10 km. Change" }).click(); await page.getByRole("dialog", { name: "Search within" }).waitFor(); await shot(page, "03b-search-distance.png", { full: false }); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Search for: 30 min. Change" }).click(); await page.getByRole("dialog", { name: "Search for" }).waitFor(); await shot(page, "03c-search-time.png", { full: false }); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "How it works" }).click(); await page.getByRole("dialog", { name: "How it works" }).waitFor(); await shot(page, "03d-how-it-works.png", { full: false }); await page.keyboard.press("Escape");
  // choosing between matches
  await page.goto(`/match/players?way=one-short`); await page.getByRole("region", { name: "Selected match" }).waitFor(); await settle(page);
  await page.getByRole("button", { name: "Change", exact: true }).click(); await page.getByRole("dialog", { name: "Choose a match" }).waitFor(); await shot(page, "04-match-selection.png", { full: false }); await page.keyboard.press("Escape");
  // a sentence that disagrees with the match, in Hinglish
  await auto(); await page.getByRole("textbox", { name: "What do you need?" }).fill("Kal shaam 5 baje ek fast bowler chahiye, ₹500"); await page.waitForTimeout(900);
  await page.getByRole("button", { name: /Review request/ }).click(); await page.getByRole("region", { name: "Players needed" }).waitFor(); await shot(page, "06b-review-differences.png");
  // asking for more than the squad can take
  await auto(); await page.getByRole("textbox", { name: "What do you need?" }).fill("Need 6 batters and 3 bowlers"); await page.waitForTimeout(900);
  await page.getByRole("button", { name: /Review request/ }).click(); await page.getByRole("alert").first().waitFor(); await shot(page, "06c-too-many-players.png", { full: false });
  // nothing typed
  await auto(); await page.getByRole("textbox", { name: "What do you need?" }).fill(""); await page.getByRole("button", { name: /Review request/ }).click(); await page.getByRole("alert").first().waitFor(); await shot(page, "06d-nothing-typed.png", { full: false });

  // ---- Browse players
  await browse(); await page.getByRole("list", { name: "Available players" }).waitFor(); await shot(page, "02-browse-players.png", { full: false }); await shot(page, "09-player-results.png");
  await page.getByRole("button", { name: "Invite Rahul Sharma" }).click(); await page.getByRole("dialog", { name: "Invite Rahul to play?" }).waitFor(); await shot(page, "11-player-invitation.png", { full: false }); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Place:/ }).click(); await page.getByRole("dialog", { name: "Where to look" }).waitFor(); await shot(page, "12-location-filter.png", { full: false }); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Date:/ }).click(); await page.getByRole("dialog", { name: "Select date" }).waitFor(); await shot(page, "12b-date-filter.png", { full: false }); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Sort:/ }).click(); await page.getByRole("dialog", { name: "Sort by" }).waitFor(); await shot(page, "12c-sort.png", { full: false }); await page.keyboard.press("Escape");
  await browse("&role=bowler"); await page.getByRole("list", { name: "Available players" }).waitFor(); await shot(page, "13-role-filter.png", { full: false });
  await browse(`&day=${dayOf(ahead + 5)}`); await page.getByRole("heading", { name: "No players found" }).waitFor(); await shot(page, "10-no-players-found.png"); await shot(page, "10b-no-players-found-first-screen.png", { full: false });
  await browse(`&day=${dayOf(ahead + 5)}&role=wicketkeeper&km=20`); await page.getByRole("heading", { name: "No keepers available nearby" }).waitFor(); await shot(page, "10c-no-keepers-widest.png");
  // the list cannot be loaded
  await page.route("**/api/v1/players/nearby**", (r) => r.abort());
  await browse(); await page.getByRole("alert").first().waitFor({ timeout: 30000 }); await shot(page, "14-search-error.png", { full: false });
  await page.unroute("**/api/v1/players/nearby**");
  // the matches cannot be loaded
  await page.route("**/api/v1/matches?**", (r) => r.abort());
  await page.goto(`/match/players?way=one-short`); await page.getByText("We couldn't load your matches.").waitFor({ timeout: 30000 }); await shot(page, "14b-matches-error.png", { full: false });
  await page.unroute("**/api/v1/matches?**");

  // ---- sizes (before any search is started)
  for (const w of [320, 360, 375, 390, 393, 412, 430, 768, 1280]) {
    if (!want("responsive")) break;
    await page.setViewportSize({ width: w, height: w === 320 ? 568 : w >= 768 ? 1000 : 844 });
    await auto(); await page.getByRole("textbox", { name: "What do you need?" }).fill(SENTENCE); await page.waitForTimeout(900); await shot(page, `responsive/auto-${w}.png`);
    await browse(); await shot(page, `responsive/browse-${w}.png`);
    await browse(`&day=${dayOf(ahead + 5)}`); await shot(page, `responsive/empty-${w}.png`);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  // ---- the review, then a real search on the local stack
  await auto(); await page.getByRole("textbox", { name: "What do you need?" }).fill(SENTENCE); await page.waitForTimeout(900);
  await page.getByRole("button", { name: /Review request/ }).click(); await page.getByRole("region", { name: "Who will be asked" }).waitFor(); await shot(page, "06-review-request.png");
  if (want("07") || want("08")) {
    await page.getByRole("button", { name: /Start inviting/ }).click(); await page.getByRole("heading", { name: "Finding players" }).waitFor(); await page.waitForTimeout(800); await shot(page, "07-active-search.png");
    const invite = async (u) => (await ok(await api.get(`${API}/notifications`, { headers: u.h }), "notes")).find((n) => n.type === "one_short_invite").data.invitation_id;
    await ok(await api.post(`${API}/one-short/invitations/${await invite(sanjay)}/accept`, { headers: sanjay.h }), "keeper accepts");
    await page.getByText("Still looking for a fast bowler.").waitFor({ timeout: 30000 }); await shot(page, "07b-one-joined.png");
    await ok(await api.post(`${API}/one-short/invitations/${await invite(rahul)}/accept`, { headers: rahul.h }), "bowler accepts");
    await page.getByRole("heading", { name: "Requested spots filled" }).waitFor({ timeout: 30000 }); await shot(page, "08-search-completed.png");
  }
  await ctx.close();

  if (want("15") || want("16")) { // speaking (a stand-in plays the sentence back) and the WhatsApp button
    const v = await session(NEW, cap);
    await v.ctx.addInitScript(() => {
      class Fake { lang = ""; onresult = null; onerror = null; onend = null; start() { window.__rec = this; } stop() { this.onend?.(); } abort() {} }
      window.SpeechRecognition = Fake; window.webkitSpeechRecognition = Fake;
      window.__hear = (text, final) => { window.__rec.onresult?.({ resultIndex: 0, results: [{ isFinal: final, 0: { transcript: text } }] }); if (final) window.__rec.onend?.(); };
    });
    const p = v.page;
    await p.goto(`/match/${second.id}/players?way=one-short`); await p.getByRole("tablist", { name: "Find players" }).waitFor(); await settle(p);
    await shot(p, "15-voice-ready.png", { full: false });
    await p.getByRole("button", { name: "Speak instead of typing" }).click(); await p.evaluate(() => window.__hear("need one fast bowler and", false)); await shot(p, "15b-voice-listening.png", { full: false });
    await p.evaluate(() => window.__hear("need one fast bowler and one keeper", true)); await p.waitForTimeout(900); await shot(p, "15c-voice-understood.png", { full: false });
    await p.getByRole("button", { name: "Clear" }).click(); await p.getByRole("radio", { name: "हिंदी" }).click(); await p.getByRole("button", { name: "Speak instead of typing" }).click();
    await p.evaluate(() => window.__hear("कल सुबह एक फास्ट बॉलर चाहिए", true)); await p.waitForTimeout(900); await shot(p, "15d-voice-hindi.png", { full: false });
    // the WhatsApp button: local test accounts have no phone number, so the answer is given one fictional link here
    await p.route("**/api/v1/players/nearby**", async (route) => { const res = await route.fetch(); const json = await res.json(); for (const x of json.data) if (["Rahul Sharma", "Sanjay Rawat"].includes(x.user.full_name)) x.whatsapp_url = "https://wa.me/447700900123?text=Hi"; await route.fulfill({ response: res, json }); });
    await p.goto(`/match/${main.id}/players?way=browse`); await p.getByRole("list", { name: "Available players" }).waitFor(); await settle(p);
    await shot(p, "16-whatsapp-button.png", { full: false });
    await p.getByRole("button", { name: "Speak instead of typing" }).click(); await p.evaluate(() => window.__hear("keepers on Sunday within 15 km", true)); await p.getByRole("status").filter({ hasText: "We heard" }).waitFor(); await shot(p, "15e-voice-browse.png", { full: false });
    for (const w of [320, 430]) { await p.setViewportSize({ width: w, height: w === 320 ? 568 : 932 }); await p.waitForTimeout(300); await shot(p, `responsive/voice-browse-${w}.png`, { full: false }); await p.goto(`/match/${second.id}/players?way=one-short`); await settle(p); await shot(p, `responsive/voice-auto-${w}.png`, { full: false }); await p.goto(`/match/${main.id}/players?way=browse`); await settle(p); }
    await v.ctx.close();
  }

  { // no match yet, a full squad, and someone who is not a captain
    const a = await session(NEW, noMatch);
    await a.page.goto("/match/players?way=one-short"); await a.page.getByText("No upcoming match").waitFor(); await a.page.getByRole("textbox", { name: "What do you need?" }).fill("Need 2 batters for Sunday morning."); await a.page.waitForTimeout(900); await shot(a.page, "05-no-eligible-match.png", { full: false }); await a.ctx.close();
    const b = await session(NEW, fullCap);
    await b.page.goto(`/match/${fullMatch.id}/players?way=one-short`); await b.page.getByText("This squad is full.").waitFor(); await shot(b.page, "05b-squad-full.png", { full: false }); await b.ctx.close();
    const c = await session(NEW, plain, { view: "player" });
    await c.page.goto(`/find-players?day=${SUNDAY}`); await c.page.getByRole("radiogroup", { name: "Playing role" }).waitFor(); await settle(c.page); await shot(c.page, "09b-player-view.png", { full: false }); await c.ctx.close();
  }
}
await browser.close();
console.table(results);
const bad = results.filter((r) => r.sideways > 1);
if (bad.length) { console.error("scrolls sideways:", bad.map((b) => b.name).join(", ")); process.exitCode = 1; }
