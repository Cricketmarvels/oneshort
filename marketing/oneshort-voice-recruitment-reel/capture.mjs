/**
 * Captures the real OneShort screens for the voice recruitment reel from the ISOLATED LOCAL STACK (API :8002,
 * web :4174, database cricket_e2e, message simulator). It never talks to UAT or production and sends no real message.
 *
 *   node capture.mjs            full-quality screenshots into shots/
 *   node capture.mjs --explore  quick low-res pass (adds full-page pictures) into out/explore/
 *
 * A headless browser has no microphone, so the phone's speech engine is replaced by a stand-in that hands the app
 * the captain's sentence word by word (the same stand-in the app's own browser tests use). Everything after that,
 * the Listening state, the words appearing, how the sentence is read, the review, the invitations, is the real app.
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
const { DEMO } = await import("./reel.data.js");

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

/** The story happens on a Saturday evening, the match on Sunday. The local copy's "tomorrow" is whatever day it is
 *  run, so the weekday and date on screen are rewritten to the Sunday after the capture. Listed in README. */
function tomorrow7() {
  const ist = new Date(Date.now() + 5.5 * 3_600_000 + 86_400_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 1, 30));
}
const start = tomorrow7();
const sunday = new Date(start); while (sunday.getUTCDay() !== 0) sunday.setUTCDate(sunday.getUTCDate() + 1);   // 01:30 UTC = same IST day
const fmt = (d, o) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...o }).format(d);
const swaps = [];
for (const o of [{ weekday: "short", day: "numeric", month: "short" }, { weekday: "long", day: "numeric", month: "long" }, { weekday: "short" , day: "numeric", month: "long" }, { day: "numeric", month: "short" }, { weekday: "long" }, { weekday: "short" }])
  if (fmt(start, o) !== fmt(sunday, o)) swaps.push([fmt(start, o), fmt(sunday, o)]);

let n = 0;
const taps = {};
async function shot(page, name, opts = {}) {
  await pause(opts.settle ?? 450);
  await page.evaluate(([web, swaps]) => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      let v = t.nodeValue;
      if (v.includes(web)) v = v.replaceAll(web, "https://oneshort.co");
      for (const [a, b] of swaps) if (v.includes(a)) v = v.replaceAll(a, b);
      if (v !== t.nodeValue) t.nodeValue = v;
    }
  }, [WEB, swaps]);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: "disabled" });
  if (EXPLORE && opts.full !== false) await page.screenshot({ path: path.join(SHOTS, `${name}.full.png`), fullPage: true, animations: "disabled" });
  console.log(String(++n).padStart(2, "0"), name);
}
async function mark(page, name, locator) {
  const b = await locator.first().boundingBox();
  if (b) taps[name] = { x: +((b.x + b.width / 2) / VIEW.width).toFixed(4), y: +((b.y + b.height / 2) / VIEW.height).toFixed(4) };
}
const toTop = (page, locator, back = 110) => locator.first().evaluate((el, b) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - b), back);

const api = await pwRequest.newContext();
async function newUser(name, role, at) {
  const email = `${name.replace(/\W/g, ".").toLowerCase()}.${Date.now().toString(36)}@voicereel.example.in`;
  const r = await api.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: DEMO.city, locality: DEMO.area, lat: at.lat, lng: at.lng } } });
  if (!r.ok()) throw new Error(`sign-up ${name}: ${await r.text()}`);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await api.get(`${API}/agreements/current`)).json()).data.version;
  await api.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { name, email, h };
}
const ok = async (r, what) => { if (!r.ok()) throw new Error(`${what}: ${r.status()} ${await r.text()}`); return (await r.json().catch(() => ({}))).data; };

/** Stand-in for the phone's speech engine: __hear("…") = words heard so far, __say("…") = the speaker has finished. */
function fakeSpeech() {
  class Fake {
    lang = ""; interimResults = false; continuous = false; maxAlternatives = 1; onresult = null; onerror = null; onend = null;
    start() { window.__rec = this; window.__lang = this.lang; }
    stop() { this.onend?.(); }
    abort() {}
  }
  window.SpeechRecognition = Fake; window.webkitSpeechRecognition = Fake;
  window.__hear = (text) => window.__rec.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: text } }] });
  window.__say = (text) => { const r = window.__rec; r.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: text } }] }); r.onend?.(); };
}
async function open(browser, email, speech) {
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: EXPLORE ? 1 : 3, isMobile: true, hasTouch: true, serviceWorkers: "block", baseURL: WEB, locale: "en-IN", timezoneId: "Asia/Kolkata" });
  const page = await ctx.newPage();
  if (speech) await page.addInitScript(fakeSpeech);
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/, "New rating questions"]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: /Later|Not now/ }).first().click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}

// ───────────────────────── made-up data ─────────────────────────
console.log(db("clean")); console.log(db("venue"));
const at = DEMO.location;
const cap = await newUser(DEMO.captain, "all_rounder", at);
db("verify", cap.email);
await ok(await api.post(`${API}/captains/me/enable`, { headers: cap.h }), "captain tools");
const team = await ok(await api.post(`${API}/teams`, { headers: cap.h, data: { team_name: DEMO.team, location: at, area: DEMO.area, city: DEMO.city, category: "friendly" } }), "team");
await api.put(`${API}/teams/${team.id}/record`, { headers: cap.h, data: { won: 9, lost: 5, tied: 0, no_result: 1 } });
const match = await ok(await api.post(`${API}/matches`, { headers: cap.h, data: {
  team_id: team.id, title: DEMO.match, description: null, venue: { name: DEMO.ground, address: "Noida-Greater Noida Expressway", area: DEMO.area, city: DEMO.city }, location: at,
  start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
  format: "T20", category: "friendly", squad_capacity: 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
  estimated_expenses_paise: DEMO.feePerPlayer * 11 * 100, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } }), "match");
const link = await ok(await api.post(`${API}/matches/${match.id}/invite-link`, { headers: cap.h }), "invite link");
for (const [name, role] of DEMO.teammates) { const m = await newUser(name, role, at); await ok(await api.post(`${API}/join/${link.code}`, { headers: m.h, data: {} }), `join ${name}`); }
const pacers = [];
for (const name of DEMO.nearby) {
  const u = await newUser(name, "bowler", at); pacers.push(u);
  await ok(await api.put(`${API}/players/me`, { headers: u.h, data: { primary_role: "bowler", bowling_style: "right_arm_fast", home_location: at } }), "bowling style");
  await ok(await api.post(`${API}/availability`, { headers: u.h, data: { start_at: new Date(start.getTime() - 3_600_000).toISOString(), end_at: new Date(start.getTime() + 4 * 3_600_000).toISOString(), status: "available", max_travel_km: 20, location: at } }), "availability");
}
const invites = async () => (await ok(await api.get(`${API}/matches/${match.id}/invitations`, { headers: cap.h }), "invitations")).length;

const BASE = await invites();   // teammates who joined by the link are already on this list
const browser = await chromium.launch();
const page = await open(browser, cap.email, true);
const STAGE = process.env.REEL_STOP ?? "";
try {
  // ───────────────────────── opening OneShort ─────────────────────────
  await page.goto("/"); await pause(1500);
  const hub = page.getByRole("tab", { name: "Captain hub" });
  if (await hub.isVisible().catch(() => false)) { await hub.click(); await pause(800); }
  await page.getByRole("button", { name: /^(Dismiss|Close)/ }).first().click({ timeout: 2500 }).catch(() => {});   // the "joined your squad" toast
  await pause(600);
  await shot(page, "01-home");

  // ───────────────────────── speaking the request, in Hindi ─────────────────────────
  await page.goto(`/match/${match.id}/players?way=one-short`);
  const box = page.getByRole("textbox", { name: "What do you need?" });
  await box.waitFor();
  const langs = page.getByRole("radiogroup", { name: "Language you will speak" });
  const mic = page.getByRole("button", { name: "Speak instead of typing" });
  await mark(page, "hindi", langs.getByRole("radio", { name: "हिंदी" }));
  await mark(page, "english", langs.getByRole("radio", { name: "English" }));
  await mark(page, "mic", mic);
  await mark(page, "box", box);
  await shot(page, "10-find-empty");
  const speak = async (prefix, lang, sentence) => {
    await langs.getByRole("radio", { name: lang }).click();
    await shot(page, `${prefix}-0-language`, { settle: 300 });
    await mic.click();
    await page.getByRole("status").filter({ hasText: "Listening…" }).waitFor();
    await shot(page, `${prefix}-1-listening`, { settle: 300, full: false });
    const words = sentence.split(" ");
    for (let i = 1; i <= words.length; i++) {
      await page.evaluate((t) => window.__hear(t), words.slice(0, i).join(" "));
      await shot(page, `${prefix}-2-heard-${String(i).padStart(2, "0")}`, { settle: 120, full: false });
    }
    await page.evaluate((t) => window.__say(t), sentence);
    await page.getByRole("status").filter({ hasText: "Listening…" }).waitFor({ state: "detached" });
    await shot(page, `${prefix}-3-filled`, { settle: 1200 });
    if ((await box.inputValue()) !== sentence) throw new Error(`${prefix}: the box holds "${await box.inputValue()}"`);
    if ((await invites()) !== BASE) throw new Error("speaking must not invite anyone");
  };
  // English first here, Hindi second, so the request that goes on to the review is the Hindi one the film follows.
  // (In the film the Hindi take is shown first. Either way it is ONE request: the second sentence replaces the first.)
  await speak("30-en", "English", DEMO.english);
  await page.getByRole("button", { name: "Clear" }).click();
  await speak("25-hs", "हिंदी", DEMO.hindiShort);          // the shorter sentence, for the 15-second cut
  await page.getByRole("button", { name: "Clear" }).click();
  await speak("20-hi", "हिंदी", DEMO.hindi);
  if (STAGE === "voice") throw new Error("stop:voice");

  // ───────────────────────── review, then start inviting ─────────────────────────
  const review = page.getByRole("button", { name: "Review request" });
  await review.scrollIntoViewIfNeeded(); await pause(300);
  await mark(page, "review", review);
  await shot(page, "40-review-button");
  await review.click();
  await page.getByRole("heading", { name: "Review request" }).waitFor({ timeout: 15_000 });
  await page.getByRole("region", { name: "Who will be asked" }).waitFor({ timeout: 15_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "41-review-top", { settle: 900 });
  const differs = await page.getByRole("checkbox").count();
  if (differs) console.log(`NOTE: the review asked to confirm ${differs} difference(s) between the sentence and the match`);
  for (const c of await page.getByRole("checkbox").all()) await c.check();
  const go = page.getByRole("button", { name: "Start inviting" });
  await go.scrollIntoViewIfNeeded(); await pause(300);
  await mark(page, "start", go);
  await shot(page, "42-review-start");
  if (STAGE === "review") throw new Error("stop:review");
  if ((await invites()) !== BASE) throw new Error("nothing may be sent before Start inviting");
  await go.click();
  const status = page.getByRole("region", { name: "Auto invite search" });
  await status.getByRole("heading", { name: "Finding players" }).waitFor({ timeout: 15_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "43-finding", { settle: 500 });
  await status.getByText("Invited", { exact: true }).waitFor({ timeout: 20_000 });
  await pause(2500);
  await toTop(page, status, 90);
  await shot(page, "44-invited", { settle: 600 });

  // ───────────────────────── the player nearby ─────────────────────────
  const player = await open(browser, pacers[0].email, false);
  await player.goto("/notifications");
  const note = player.getByText(new RegExp(`${DEMO.team} needs a`)).first();
  await note.waitFor({ timeout: 20_000 });
  await mark(player, "player-note", note);
  await shot(player, "50-player-notification");
  await note.click();
  const accept = player.getByRole("button", { name: "Accept" });
  await accept.waitFor({ timeout: 15_000 });
  await mark(player, "player-accept", accept);
  await shot(player, "51-player-invite", { settle: 800 });
  await accept.click();
  await player.getByText(/You're in the squad/).waitFor({ timeout: 15_000 });
  await shot(player, "52-player-accepted", { settle: 800 });
  await status.getByRole("heading", { name: /Requested spots filled|Squad complete/ }).waitFor({ timeout: 40_000 });   // the captain's screen updates by itself
  await toTop(page, status, 90);
  await mark(page, "view-squad", status.getByRole("button", { name: "View squad" }));
  await shot(page, "60-filled", { settle: 900 });
  await status.getByRole("button", { name: "View squad" }).click();
  await page.waitForURL(new RegExp(`/match/${match.id}`));
  await pause(1500);
  await shot(page, "61-match-top");
  const squadTab = page.getByRole("tab", { name: /Squad/ });
  if (await squadTab.isVisible().catch(() => false)) { await squadTab.click(); await pause(800); }
  await shot(page, "62-squad");
  if ((await invites()) <= BASE) throw new Error("expected the search to have sent invitations");
  await player.context().close();
  console.log("capture complete");
} catch (e) {
  if (!String(e.message).startsWith("stop:")) { await page.screenshot({ path: path.join(SHOTS, "_failed.png") }); console.error("FAILED", e.message.slice(0, 700)); process.exitCode = 1; }
} finally {
  fs.writeFileSync(path.join(SHOTS, "taps.json"), JSON.stringify(taps, null, 1));
  await browser.close(); await api.dispose();
}
