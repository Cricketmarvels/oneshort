/**
 * Effect 8, velocity tilt: only the photograph in the viewer leans, by how fast it is dragged sideways, never
 * past 3 degrees, and it comes upright when let go or interrupted. Vertical moves, taps and edge navigation
 * keep working; list rows never move.
 */
import fs from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { API, captainWithMatch, freeFor, logIn, motion, newUser } from "./helpers";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");

/** Remember every lean the photograph shows, frame by frame. */
const watchTilt = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __tilts: number[]; __stop?: boolean };
  w.__tilts = []; w.__stop = false;
  const tick = () => { const el = document.querySelector<HTMLElement>(".fx-viewer-photo"); if (el) w.__tilts.push(Number(el.dataset.tilt ?? 0)); if (!w.__stop) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
const tilts = (page: Page) => page.evaluate(() => (window as unknown as { __tilts: number[] }).__tilts);
const upright = async (page: Page) => {
  await expect(page.locator(".fx-viewer-photo")).toHaveAttribute("data-tilt", "0");
  await expect.poll(() => page.locator(".fx-viewer-photo").evaluate((el) => { const t = getComputedStyle(el).transform; if (t === "none") return 0; const m = new DOMMatrix(t); return Math.round(Math.abs(Math.atan2(m.b, m.a)) * 1000 + Math.abs(m.e)); }), { timeout: 3000 }).toBe(0);
};

async function seed(request: Parameters<typeof captainWithMatch>[0], cover: boolean) {
  const c = await captainWithMatch(request, { squad: 2 });
  const veer = await newUser(request, "Veer Bowler", "bowler", c.at, "bowler.jpg");
  await freeFor(request, veer, c.start, c.at);
  if (cover) {
    const up = await request.post(`${API}/uploads/images`, { headers: veer.h, multipart: { purpose: "profile_cover", file: { name: "c.jpg", mimeType: "image/jpeg", buffer: fs.readFileSync("public/images/club-ground.jpg") } } });
    expect(up.ok(), await up.text()).toBe(true);
    expect((await request.put(`${API}/users/me`, { headers: veer.h, data: { cover_image: (await up.json()).data.url } })).ok()).toBe(true);
  }
  return { ...c, veer };
}

test("the photograph leans with the speed of the drag, at most 3 degrees, and comes upright on release and on interruption", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const c = await seed(request, false);
  await motion(page, "tilt");
  await logIn(page, c.cap.email);
  await page.goto(`/player/${c.veer.id}`);
  const opener = page.getByRole("button", { name: "View Veer's photograph" });
  await opener.focus();
  await opener.press("Enter");
  const viewer = page.getByRole("dialog", { name: "Veer Bowler's photographs" });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Next photograph" })).toHaveCount(0);     // one photograph: nothing to page through
  const photo = page.locator(".fx-viewer-photo");
  await page.waitForTimeout(300);
  const b = (await photo.boundingBox())!;
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;

  // a fast drag to the right, then held still, then let go
  await watchTilt(page);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i += 1) { await page.mouse.move(cx + i * 14, cy); await page.waitForTimeout(12); }
  let seen = await tilts(page);
  expect(Math.max(...seen), "leans the way it is dragged").toBeGreaterThan(0.3);
  expect(Math.max(...seen.map(Math.abs)), "never more than 3 degrees").toBeLessThanOrEqual(3);
  await page.waitForTimeout(400);                                                       // a still finger: the lean falls away by itself
  expect(Math.abs(Number(await photo.getAttribute("data-tilt")))).toBeLessThan(0.2);
  await page.mouse.up();
  await upright(page);
  await expect(viewer).toBeVisible();

  // a violent drag the other way: clamped at exactly 3
  await page.evaluate(() => { (window as unknown as { __tilts: number[] }).__tilts = []; });
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 6; i += 1) { await page.mouse.move(cx - i * 55, cy); await page.waitForTimeout(10); }
  seen = await tilts(page);
  expect(Math.min(...seen)).toBeLessThan(-0.5);
  expect(Math.min(...seen)).toBeGreaterThanOrEqual(-3);
  await page.mouse.up();
  await upright(page);

  // interrupted (the system takes the touch): upright again
  await photo.dispatchEvent("pointerdown", { button: 0, pointerId: 9, isPrimary: true, clientX: cx, clientY: cy, bubbles: true });
  await photo.dispatchEvent("pointermove", { pointerId: 9, isPrimary: true, clientX: cx + 60, clientY: cy, bubbles: true });
  await photo.dispatchEvent("pointercancel", { pointerId: 9, isPrimary: true, bubbles: true });
  await upright(page);

  // a vertical move is left to the page: no lean, no sideways shift
  await page.evaluate(() => { (window as unknown as { __tilts: number[] }).__tilts = []; });
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) { await page.mouse.move(cx + (i % 2), cy + i * 14); await page.waitForTimeout(12); }
  await page.mouse.up();
  expect((await tilts(page)).every((t) => t === 0)).toBe(true);
  expect(await photo.evaluate((el) => getComputedStyle(el).touchAction)).not.toBe("none");
  expect(await page.locator(".fx-viewer-stage").evaluate((el) => getComputedStyle(el).touchAction)).toContain("pan-y");
  expect(await page.locator(".fx-viewer-stage").evaluate((el) => getComputedStyle(el).touchAction)).toContain("pinch-zoom");

  // a plain tap on the photograph does nothing surprising; Escape closes and focus goes back
  await photo.click();
  await expect(viewer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(errors).toEqual([]);
});

test("two photographs: a flick, the edge of the photograph, the buttons and the arrow keys all page; list rows never lean", async ({ page, request }) => {
  const c = await seed(request, true);
  await motion(page, "tilt,photo");
  await logIn(page, c.cap.email);
  await page.goto(`/player/${c.veer.id}`);
  await page.getByRole("button", { name: "View Veer's photographs" }).click();
  const viewer = page.getByRole("dialog", { name: "Veer Bowler's photographs" });
  const count = viewer.getByRole("status");
  await expect(count).toHaveText("1 of 2");
  const photo = page.locator(".fx-viewer-photo");
  await page.waitForTimeout(300);
  let b = (await photo.boundingBox())!;
  // flick left → next
  await page.mouse.move(b.x + b.width * 0.6, b.y + b.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) { await page.mouse.move(b.x + b.width * 0.6 - i * 22, b.y + b.height / 2); await page.waitForTimeout(10); }
  await page.mouse.up();
  await expect(count).toHaveText("2 of 2");
  await expect(photo).toHaveAttribute("alt", "Veer Bowler's cover photograph");
  await expect(photo).toHaveAttribute("data-tilt", "0");
  // the last photograph resists a further pull and stays
  b = (await photo.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) { await page.mouse.move(b.x + b.width / 2 - i * 22, b.y + b.height / 2); await page.waitForTimeout(10); }
  await page.mouse.up();
  await expect(count).toHaveText("2 of 2");
  // tap on the left edge → previous; right edge → next
  await page.waitForTimeout(450);
  b = (await photo.boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.1, b.y + b.height / 2);
  await expect(count).toHaveText("1 of 2");
  await page.waitForTimeout(300);
  b = (await photo.boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.9, b.y + b.height / 2);
  await expect(count).toHaveText("2 of 2");
  // buttons and keys
  await viewer.getByRole("button", { name: "Previous photograph" }).click();
  await expect(count).toHaveText("1 of 2");
  await expect(viewer.getByRole("button", { name: "Previous photograph" })).toBeDisabled();
  await page.keyboard.press("ArrowRight");
  await expect(count).toHaveText("2 of 2");
  await page.keyboard.press("ArrowLeft");
  await expect(count).toHaveText("1 of 2");
  await viewer.getByRole("button", { name: "Close" }).click();
  await expect(viewer).toHaveCount(0);

  // ordinary list rows stay still however they are dragged
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  const row = page.getByRole("list", { name: "Available players" }).locator("li").first();
  await expect(row).toBeVisible();
  const r = (await row.boundingBox())!;
  await page.mouse.move(r.x + 40, r.y + r.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) { await page.mouse.move(r.x + 40 + i * 20, r.y + r.height / 2); await page.waitForTimeout(10); }
  expect(await row.evaluate((el) => [el, ...el.querySelectorAll("*")].every((n) => { const t = getComputedStyle(n).transform; return t === "none" || Math.abs(new DOMMatrix(t).b) < 1e-6; }))).toBe(true);
  await page.mouse.up();
});

test("reduced motion: the photograph follows the finger but never leans; effect off: no viewer", async ({ page, request, browser }) => {
  const c = await seed(request, false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await motion(page, "tilt");
  await logIn(page, c.cap.email);
  await page.goto(`/player/${c.veer.id}`);
  await page.getByRole("button", { name: "View Veer's photograph" }).click();
  const photo = page.locator(".fx-viewer-photo");
  await page.waitForTimeout(200);
  const b = (await photo.boundingBox())!;
  await watchTilt(page);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) { await page.mouse.move(b.x + b.width / 2 + i * 20, b.y + b.height / 2); await page.waitForTimeout(10); }
  expect((await tilts(page)).every((t) => t === 0)).toBe(true);
  await page.mouse.up();

  const ctx = await browser.newContext({ viewport: page.viewportSize()!, serviceWorkers: "block" });
  const p = await ctx.newPage();
  await motion(p, "tabs");
  await logIn(p, c.cap.email);
  await p.goto(`/player/${c.veer.id}`);
  await expect(p.getByRole("heading", { name: "Veer Bowler" })).toBeVisible();
  await expect(p.getByRole("button", { name: /^View Veer's photograph/ })).toHaveCount(0);
  await ctx.close();
});
