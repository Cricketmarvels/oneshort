/**
 * Before-and-after recordings of the motion trial, one clip per effect plus the captain → player → captain story.
 * By hand only:  RECORD=1 E2E_STACK=1 BASE_URL=http://127.0.0.1:4174 npx playwright test -c playwright.motion.config.ts record.spec.ts --project=chromium-390 --workers=1
 * then           node e2e/motion/stitch.mjs
 *
 * Everything is made up and local: fictional people, the repository's own sample photographs, the isolated e2e
 * database and the message simulator. Each scene is filmed twice from the same starting data, once with the
 * trial off ("before", the app as it is in production) and once with it on ("after").
 *
 * Two things in the films are not the app: a grey dot that shows where the screen is touched, and, in the scenes
 * that say so, a network delay added so that a loading state lasts long enough to be seen.
 */
import fs from "node:fs";
import path from "node:path";

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

import { API, captainWithMatch, freeFor, invitesFor, logIn, motion, newUser } from "./helpers";

test.skip(!process.env.RECORD, "by hand only");
test.describe.configure({ mode: "serial" });

const OUT = process.env.RECORD_OUT ?? path.resolve("../design/motion/recordings/raw");
const SIZE = { width: 390, height: 844 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Mode = "before" | "after";
type Seeded = Awaited<ReturnType<typeof seed>>;

/** The touch dot. Drawn by the recording, not by the app. */
const DOT = () => {
  const make = () => {
    const dot = document.createElement("div");
    dot.setAttribute("aria-hidden", "true");
    dot.style.cssText = "position:fixed;z-index:2147483647;left:0;top:0;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;background:rgba(30,30,30,.26);border:2px solid rgba(255,255,255,.9);box-shadow:0 0 0 1px rgba(0,0,0,.28);pointer-events:none;opacity:0;transition:opacity .22s;transform:translate(-100px,-100px)";
    document.documentElement.append(dot);
    let down = false, hide = 0;
    const place = (e: PointerEvent) => { dot.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; };
    window.addEventListener("pointerdown", (e) => { down = true; window.clearTimeout(hide); dot.style.opacity = "1"; place(e); }, true);
    window.addEventListener("pointermove", (e) => { if (down) place(e); }, true);
    const up = () => { down = false; hide = window.setTimeout(() => { dot.style.opacity = "0"; }, 260); };
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
  };
  if (document.documentElement) make(); else document.addEventListener("DOMContentLoaded", make);
};

/** People and a match for one take. `squad` counts the captain. */
async function seed(request: Parameters<typeof captainWithMatch>[0], squad: number) {
  const c = await captainWithMatch(request, { name: "Kabir Anand", squad, title: "Sunday game, Sector 150" });
  const people: Record<string, Awaited<ReturnType<typeof newUser>>> = {};
  for (const [n, r, f] of [["Veer Bowler", "bowler", "bowler.jpg"], ["Samar Pace", "bowler", "batting-action.jpg"], ["Ishan Swing", "bowler", "street-india.jpg"], ["Tarun Bat", "batsman", "club-ground.jpg"], ["Dev Keeper", "wicketkeeper", undefined], ["Arnav Round", "all_rounder", "stadium-crowd.jpg"]] as const) {
    const p = await newUser(request, n, r, c.at, f);
    await freeFor(request, p, c.start, c.at);
    people[n] = p;
  }
  return { ...c, people };
}
const invite = async (request: Parameters<typeof captainWithMatch>[0], c: Seeded, who: string, accept: boolean) => {
  const p = c.people[who]!;
  const r = await request.post(`${API}/matches/${c.matchId}/invitations`, { headers: c.cap.h, data: { invites: [{ player_id: p.id, proposed_role: "bowler" }] } });
  expect(r.ok(), await r.text()).toBe(true);
  if (accept) { const inv = (await invitesFor(request, c.cap, c.matchId)).find((i) => i.player.id === p.id)!; expect((await request.post(`${API}/invitations/${inv.id}/accept`, { headers: p.h, data: {} })).ok()).toBe(true); }
};

/** A signed-in, filmed page. Signing in happens off camera; the film starts on a blank page. */
async function camera(browser: Browser, email: string, mode: Mode, effects: string, name: string, cold = false) {
  const off = await browser.newContext({ viewport: SIZE, serviceWorkers: "block" });
  const p0 = await off.newPage();
  await logIn(p0, email);
  await p0.goto("/");
  await p0.waitForTimeout(2500);                       // any once-only prompt is answered here, off camera
  const state = await off.storageState();
  await off.close();
  // a cold start: the screens the app saved on the device are removed, as on a first visit
  if (cold) for (const o of state.origins) o.localStorage = o.localStorage.filter((kv) => kv.name !== "oneshort.cache.v1");
  const ctx = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 2, serviceWorkers: "block", storageState: state, recordVideo: { dir: path.join(OUT, "tmp"), size: SIZE } });
  const born = Date.now();
  const page = await ctx.newPage();
  await motion(page, mode === "after" ? effects : "off");
  await page.addInitScript(DOT);
  for (const title of ["Find your rating out of 10", "Add the match result", /team profile$/, "New rating questions"]) {
    const d = page.getByRole("dialog", { name: title });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: /Later|Not now/ }).first().click());
  }
  let from = 0;
  return {
    page, ctx,
    /** The film proper starts now. */
    action: () => { from = (Date.now() - born) / 1000; },
    cut: async () => {
      const to = (Date.now() - born) / 1000;
      const video = page.video()!;
      await ctx.close();
      fs.mkdirSync(OUT, { recursive: true });
      const file = path.join(OUT, `${name}.${mode}.webm`);
      fs.copyFileSync(await video.path(), file);
      fs.writeFileSync(path.join(OUT, `${name}.${mode}.json`), JSON.stringify({ from: Math.max(0, from - 0.15), to }));
    },
  };
}

const tap = async (page: Page, target: ReturnType<Page["locator"]>, pause = 900) => { await target.scrollIntoViewIfNeeded(); await page.waitForTimeout(150); await target.click(); await page.waitForTimeout(pause); };
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, ms = 320, hold = 60) {
  const steps = Math.max(6, Math.round(ms / 16));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.waitForTimeout(hold);
  for (let i = 1; i <= steps; i += 1) { const k = i / steps, e = 1 - (1 - k) * (1 - k); await page.mouse.move(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e); await page.waitForTimeout(ms / steps); }
  await page.waitForTimeout(hold);
  await page.mouse.up();
}
const slow = (ctx: BrowserContext, glob: string, ms: number, method?: string) => ctx.route(glob, async (r) => { if (!method || r.request().method() === method) await wait(ms); await r.continue(); });
const list = (page: Page) => page.getByRole("list", { name: "Available players" });

/** Film one scene twice, from the same starting data. */
function scene(name: string, effects: string, squad: number, run: (o: { page: Page; ctx: BrowserContext; c: Seeded; mode: Mode; browser: Browser; request: Parameters<typeof captainWithMatch>[0]; action: () => void }) => Promise<void>, prepare?: (request: Parameters<typeof captainWithMatch>[0], c: Seeded) => Promise<void>, who: (c: Seeded) => string = (c) => c.cap.email, cold = false) {
  for (const mode of ["before", "after"] as const) {
    test(`${name} (${mode})`, async ({ browser, request }) => {
      test.setTimeout(180_000);
      const c = await seed(request, squad);
      if (prepare) await prepare(request, c);
      const cam = await camera(browser, who(c), mode, effects, name, cold);
      try { await run({ page: cam.page, ctx: cam.ctx, c, mode, browser, request, action: cam.action }); await cam.page.waitForTimeout(900); }
      finally { await cam.cut(); }
    });
  }
}

/* 1. Skeleton handoff. A first visit (nothing saved on the device), with the network slowed by 1.4 s so the
   loading state can be seen. */
scene("1-skeleton-handoff", "skeleton", 9, async ({ page, ctx, c, action }) => {
  await slow(ctx, "**/api/v1/dashboard", 1400);
  await slow(ctx, "**/api/v1/players/nearby*", 1400);
  action();
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Next match" })).toBeVisible();
  await page.waitForTimeout(1600);
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  const sort = page.getByRole("button", { name: /^Sort:/ });
  await sort.waitFor();
  await sort.evaluate((el) => el.scrollIntoView({ block: "start" }));       // the list sits below the fold
  await page.evaluate(() => window.scrollBy(0, -90));
  await expect(list(page)).toBeVisible();
  await page.waitForTimeout(1800);
}, undefined, undefined, true);

/* 2. Tab pill guide. */
scene("2-tab-pill", "tabs", 9, async ({ page, c, action }) => {
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  await expect(list(page)).toBeVisible();
  await page.waitForTimeout(600);
  action();
  await page.waitForTimeout(500);
  await tap(page, page.getByRole("tab", { name: "Auto invite" }), 1000);
  await tap(page, page.getByRole("tab", { name: "Browse players" }), 1000);
  for (const r of ["Bowlers", "Keepers", "All-rounders", "Batters", "All"]) await tap(page, page.getByRole("radio", { name: r, exact: true }), 800);
  // quick taps one after another
  for (const r of ["Bowlers", "All-rounders", "Batters"]) { await page.getByRole("radio", { name: r, exact: true }).click(); await page.waitForTimeout(140); }
  await page.waitForTimeout(1200);
  await page.goto(`/match/${c.matchId}`);
  await expect(page.getByRole("tablist", { name: "Match details" })).toBeVisible();
  await page.waitForTimeout(800);
  await tap(page, page.getByRole("tab", { name: /^Squad/ }), 1100);
  await tap(page, page.getByRole("tab", { name: "Overview" }), 1100);
});

/* 3. Button to progress: the captain's invite. The reply is slowed by 1.1 s so "Sending…" can be seen. */
scene("3a-invite-button", "button", 10, async ({ page, ctx, c, action }) => {
  await slow(ctx, "**/api/v1/matches/*/invitations", 1100, "POST");
  await page.goto(`/match/${c.matchId}/players?way=browse&role=bowler`);
  await expect(list(page)).toBeVisible();
  await page.waitForTimeout(600);
  action();
  await page.waitForTimeout(500);
  await tap(page, list(page).getByRole("button", { name: "Invite Veer Bowler" }), 1300);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Send invite" }).click();
  await page.waitForTimeout(3000);
  await tap(page, dialog.getByRole("button", { name: "Done" }), 1200);
  // a second invite that fails on the way: nothing is claimed, the squad count does not move
  await ctx.route("**/api/v1/matches/*/invitations", async (r) => { if (r.request().method() === "POST") { await wait(900); await r.abort("failed"); } else await r.continue(); });
  await tap(page, list(page).getByRole("button", { name: "Invite Samar Pace" }), 1200);
  await page.getByRole("dialog").getByRole("button", { name: "Send invite" }).click();
  await page.waitForTimeout(3200);
});

/* 3. Button to progress: the player's answer. The reply is slowed by 1.1 s. */
scene("3b-accept-button", "button", 10, async ({ page, ctx, c, action }) => {
  await slow(ctx, "**/api/v1/invitations/*/accept", 1100);
  await page.goto(`/match/${c.matchId}`);
  const card = page.getByRole("region", { name: "Can you play?" });
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  action();
  await page.waitForTimeout(600);
  await card.getByRole("button", { name: /Accept invitation/ }).click();
  await page.waitForTimeout(3600);
}, (request, c) => invite(request, c, "Veer Bowler", false), (c) => c.people["Veer Bowler"]!.email);

/* 4. Number roll: 9 → 10 → 11 as the captain confirms two accepted invites. */
scene("4-number-roll", "roll", 9, async ({ page, c, action }) => {
  await page.goto(`/match/${c.matchId}/requests`);
  await expect(page.getByRole("button", { name: "Confirm spot" }).first()).toBeVisible();
  await page.getByText("Your request board").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.evaluate(() => window.scrollBy(0, -70));
  await page.waitForTimeout(800);
  action();
  await page.waitForTimeout(1100);
  await page.getByRole("button", { name: "Confirm spot" }).first().click();
  await page.waitForTimeout(2600);
  await page.getByRole("button", { name: "Confirm spot" }).first().click();
  await page.waitForTimeout(2800);
}, async (request, c) => { await invite(request, c, "Veer Bowler", true); await invite(request, c, "Samar Pace", true); });

/* 5. Shared photo transition. */
scene("5-shared-photo", "photo", 9, async ({ page, c, action }) => {
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  await expect(list(page)).toBeVisible();
  await page.waitForTimeout(1200);
  action();
  await page.waitForTimeout(500);
  for (const who of ["Veer Bowler", "Arnav Round"]) {
    const row = list(page).locator("li").filter({ hasText: who });
    await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(700);
    await row.locator("button").first().click({ position: { x: 26, y: 26 } });
    await page.waitForURL(/\/player\//);
    await page.waitForTimeout(1900);
    await page.goBack();
    await expect(list(page)).toBeVisible();
    await page.waitForTimeout(1500);
  }
});

/* 6. Stack recede. */
scene("6-stack-recede", "recede", 9, async ({ page, c, action }) => {
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  await expect(list(page)).toBeVisible();
  await page.waitForTimeout(800);
  action();
  await page.waitForTimeout(500);
  await tap(page, page.getByRole("button", { name: /^Date:/ }), 1700);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1300);
  await tap(page, page.getByRole("button", { name: /^Sort:/ }), 1700);
  await tap(page, page.getByRole("dialog").getByRole("radio").nth(1), 1500);
  await tap(page, page.getByRole("button", { name: /^Place:/ }), 1700);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1200);
});

/* 7. Haptic detents. Vibration cannot be filmed; the sheet's heights can. */
scene("7-sheet-detents", "detents", 9, async ({ page, c, mode, action }) => {
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  await expect(list(page)).toBeVisible();
  await page.waitForTimeout(800);
  action();
  await page.waitForTimeout(500);
  await tap(page, page.getByRole("button", { name: /^Place:/ }), 1600);
  if (mode === "before") { await page.waitForTimeout(5200); await page.keyboard.press("Escape"); await page.waitForTimeout(900); return; }
  const handle = page.getByRole("slider", { name: "Sheet height" });
  const at = async () => { const b = (await handle.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  await handle.click(); await page.waitForTimeout(1300);            // medium → expanded
  await handle.click(); await page.waitForTimeout(1300);            // expanded → compact
  let p = await at();
  await drag(page, p, { x: p.x, y: p.y - 230 }, 420, 140);          // dragged up, placed at medium
  await page.waitForTimeout(1300);
  p = await at();
  await drag(page, p, { x: p.x, y: p.y - 60 }, 160, 0);             // a flick up → expanded
  await page.waitForTimeout(1300);
  p = await at();
  await drag(page, p, { x: p.x, y: p.y + 300 }, 420, 160);          // back down, placed at compact
  await page.waitForTimeout(1300);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(900);
});

/* 8. Velocity tilt. Before the trial there is no photograph viewer: tapping the portrait does nothing. */
scene("8-velocity-tilt", "tilt", 9, async ({ page, c, mode, action }) => {
  await page.goto(`/player/${c.people["Veer Bowler"]!.id}`);
  await expect(page.getByRole("heading", { name: "Veer Bowler" })).toBeVisible();
  await page.waitForTimeout(1000);
  action();
  await page.waitForTimeout(600);
  const portrait = page.getByRole("img", { name: "Veer Bowler's photograph" }).first();
  await portrait.click();
  await page.waitForTimeout(1300);
  if (mode === "before") { await portrait.click(); await page.waitForTimeout(3500); return; }
  const photo = page.locator(".fx-viewer-photo");
  const b = (await photo.boundingBox())!;
  const mid = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await drag(page, mid, { x: mid.x + 70, y: mid.y }, 240, 20);
  await page.waitForTimeout(900);
  await drag(page, mid, { x: mid.x - 80, y: mid.y }, 200, 20);
  await page.waitForTimeout(900);
  // a slow drag barely leans; a quick one leans more
  await drag(page, mid, { x: mid.x + 60, y: mid.y }, 900, 20);
  await page.waitForTimeout(900);
  await drag(page, mid, { x: mid.x + 60, y: mid.y }, 110, 0);
  await page.waitForTimeout(1100);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800);
});

/* 9. Hold to confirm, on "Call off the match". */
scene("9-hold-to-confirm", "hold", 5, async ({ page, c, mode, action }) => {
  await page.goto(`/match/${c.matchId}`);
  const open = page.getByRole("button", { name: "Call off this match" });
  await expect(open).toBeVisible();
  await open.scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  action();
  await page.waitForTimeout(500);
  await tap(page, open, 1300);
  const sheet = page.getByRole("dialog", { name: "Call off the match?" });
  await sheet.getByRole("textbox").pressSequentially("Ground waterlogged", { delay: 35 });
  await page.waitForTimeout(700);
  if (mode === "before") { await tap(page, sheet.getByRole("button", { name: "Call it off", exact: true }), 2600); return; }
  const hold = sheet.locator("button.fx-hold");
  const b = (await hold.boundingBox())!;
  const mid = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.down(); await page.waitForTimeout(450); await page.mouse.up();      // let go early: nothing happens
  await page.waitForTimeout(1500);
  await page.mouse.down(); await page.waitForTimeout(1250); await page.mouse.up();     // the full hold
  await page.waitForTimeout(2600);
});

/* The story: the captain filters bowlers, opens a profile, invites one player; the player accepts in a session
   of their own; the captain confirms the spot and sees 10 of 11 become 11 of 11. Three films per take. */
for (const mode of ["before", "after"] as const) {
  test(`story (${mode})`, async ({ browser, request }) => {
    test.setTimeout(300_000);
    const c = await seed(request, 10);
    const ALL = "on";
    // part 1: the captain
    let cam = await camera(browser, c.cap.email, mode, ALL, "story-1-captain-invites");
    try {
      const { page, ctx } = cam;
      await slow(ctx, "**/api/v1/matches/*/invitations", 700, "POST");
      await page.goto(`/match/${c.matchId}/players?way=browse`);
      await expect(list(page)).toBeVisible();
      await page.waitForTimeout(900);
      cam.action();
      await page.waitForTimeout(700);
      await tap(page, page.getByRole("radio", { name: "Bowlers", exact: true }), 1400);
      const row = list(page).locator("li").filter({ hasText: "Veer Bowler" });
      await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(700);
      await row.locator("button").first().click({ position: { x: 26, y: 26 } });
      await page.waitForURL(/\/player\//);
      await page.waitForTimeout(2200);
      await page.goBack();
      await expect(list(page)).toBeVisible();
      await page.waitForTimeout(1300);
      await tap(page, list(page).getByRole("button", { name: "Invite Veer Bowler" }), 1300);
      await page.getByRole("dialog").getByRole("button", { name: "Send invite" }).click();
      await page.waitForTimeout(2600);
      await tap(page, page.getByRole("dialog").getByRole("button", { name: "Done" }), 1300);
      // a failed invite: the count on the match card does not move
      await ctx.route("**/api/v1/matches/*/invitations", async (r) => { if (r.request().method() === "POST") { await wait(800); await r.abort("failed"); } else await r.continue(); });
      await tap(page, list(page).getByRole("button", { name: "Invite Samar Pace" }), 1200);
      await page.getByRole("dialog").getByRole("button", { name: "Send invite" }).click();
      await page.waitForTimeout(2800);
      await tap(page, page.getByRole("dialog").getByRole("button", { name: "Cancel" }), 900);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
      await page.waitForTimeout(1600);
    } finally { await cam.cut(); }

    // part 2: the player, in a session of their own
    cam = await camera(browser, c.people["Veer Bowler"]!.email, mode, ALL, "story-2-player-accepts");
    try {
      const { page, ctx } = cam;
      await slow(ctx, "**/api/v1/invitations/*/accept", 700);
      await page.goto(`/match/${c.matchId}`);
      const card = page.getByRole("region", { name: "Can you play?" });
      await expect(card).toBeVisible();
      await page.waitForTimeout(700);
      cam.action();
      await card.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1100);
      await card.getByRole("button", { name: /Accept invitation/ }).click();
      await page.waitForTimeout(3200);
    } finally { await cam.cut(); }

    // part 3: the captain confirms the spot
    cam = await camera(browser, c.cap.email, mode, ALL, "story-3-captain-sees-11");
    try {
      const { page } = cam;
      await page.goto(`/match/${c.matchId}/requests`);
      await expect(page.getByRole("button", { name: "Confirm spot" }).first()).toBeVisible();
      await page.getByText("Your request board").evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.evaluate(() => window.scrollBy(0, -70));
      await page.waitForTimeout(800);
      cam.action();
      await page.waitForTimeout(1200);
      await page.getByRole("button", { name: "Confirm spot" }).first().click();
      await page.waitForTimeout(2600);
      await page.goto(`/match/${c.matchId}?tab=squad`);
      await expect(page.getByRole("heading", { name: /11 of 11 joined/ })).toBeVisible();
      await page.waitForTimeout(2200);
    } finally { await cam.cut(); }
    const m = (await (await request.get(`${API}/matches/${c.matchId}`, { headers: c.cap.h })).json()).data;
    expect(m.composition.confirmed_total).toBe(11);
    expect((await invitesFor(request, c.cap, c.matchId)).filter((i) => i.player.id === c.people["Samar Pace"]!.id).length, "the failed invite left nothing behind").toBe(0);
  });
}
