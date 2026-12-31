/**
 * Effect 7, haptic detents: the "Where to look" sheet rests at compact, medium or expanded. One short
 * vibration per height a person chooses, never while dragging, on opening, on a bounce back or on a resize.
 * Vibration here is a stand-in (the browser's vibrate is replaced by a counter): no real device was shaken.
 */
import { expect, test, type Page } from "@playwright/test";

import { captainWithMatch, logIn, motion } from "./helpers";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");

const stubVibrate = (page: Page, how: "count" | "missing" | "throws" = "count") => page.addInitScript((h) => {
  const w = window as unknown as { __buzz: unknown[] };
  w.__buzz = [];
  if (h === "missing") { try { delete (Navigator.prototype as { vibrate?: unknown }).vibrate; } catch { /* already absent */ } Object.defineProperty(navigator, "vibrate", { value: undefined, configurable: true }); return; }
  Object.defineProperty(navigator, "vibrate", { configurable: true, value: (p: unknown) => { w.__buzz.push(p); if (h === "throws") throw new Error("not allowed"); return true; } });
}, how);
const buzzes = (page: Page) => page.evaluate(() => (window as unknown as { __buzz: unknown[] }).__buzz.length);
const top = async (page: Page) => Math.round((await page.getByRole("dialog").boundingBox())!.y);
const settled = (page: Page) => expect.poll(() => page.getByRole("dialog").evaluate((el) => (el as HTMLElement).style.translate === "" && (el as HTMLElement).style.transition === "")).toBe(true);

async function openSheet(page: Page, request: Parameters<typeof captainWithMatch>[0]) {
  const c = await captainWithMatch(request, { squad: 2 });
  await logIn(page, c.cap.email);
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  await page.getByRole("button", { name: /^Place:/ }).click();
  await expect(page.getByRole("dialog", { name: "Where to look" })).toBeVisible();
  const handle = page.getByRole("slider", { name: "Sheet height" });
  await expect(handle).toBeVisible();
  await settled(page);
  await page.waitForTimeout(350);     // the sheet's own entrance
  return { c, handle };
}

test("heights by tap, keyboard and drag; one vibration per chosen height and none otherwise", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await motion(page, "detents");
  await stubVibrate(page);
  const { handle } = await openSheet(page, request);
  const max = Number(await handle.getAttribute("aria-valuemax"));
  expect(max, "this sheet has at least two heights on this screen").toBeGreaterThanOrEqual(1);
  const startIdx = Number(await handle.getAttribute("aria-valuenow"));
  expect(await buzzes(page), "opening is silent").toBe(0);
  await expect(page.locator(".fx-detent-dots > i")).toHaveCount(max + 1);
  await expect(page.locator(".fx-detent-dots > i[data-on]")).toHaveCount(1);

  // keyboard: End = tallest, Home = smallest; every change is shown and announced
  await handle.focus();
  await page.keyboard.press("End");
  await expect(handle).toHaveAttribute("aria-valuenow", String(max));
  await settled(page);
  const tallest = await top(page);
  let expected = startIdx === max ? 0 : 1;
  expect(await buzzes(page)).toBe(expected);
  await page.keyboard.press("End");                                  // already there: nothing
  expect(await buzzes(page)).toBe(expected);
  await page.keyboard.press("Home");
  await expect(handle).toHaveAttribute("aria-valuenow", "0");
  await settled(page);
  expected += 1;
  expect(await buzzes(page)).toBe(expected);
  const smallest = await top(page);
  expect(smallest, "compact sits lower on the screen than expanded").toBeGreaterThan(tallest + 20);
  await page.keyboard.press("ArrowDown");                            // nothing smaller: no change, no vibration
  expect(await buzzes(page)).toBe(expected);
  await page.keyboard.press("ArrowUp");
  await expect(handle).toHaveAttribute("aria-valuenow", "1");
  await settled(page);
  expected += 1;
  expect(await buzzes(page)).toBe(expected);
  expect(await handle.getAttribute("aria-valuetext")).toMatch(/Compact|Medium|Expanded/);
  await expect(handle).toBeFocused();

  // tap: on to the next height, round and round
  const was = Number(await handle.getAttribute("aria-valuenow"));
  await handle.click();
  await expect(handle).toHaveAttribute("aria-valuenow", String((was + 1) % (max + 1)));
  await settled(page);
  expected += 1;
  expect(await buzzes(page)).toBe(expected);

  // drag: nothing vibrates while the finger moves; one vibration when it is let go at a new height
  await handle.focus();
  await page.keyboard.press("Home");
  await expect(handle).toHaveAttribute("aria-valuenow", "0");
  await settled(page);
  expected += (was + 1) % (max + 1) !== 0 ? 1 : 0;
  expect(await buzzes(page)).toBe(expected);
  const h = (await handle.boundingBox())!;
  const x = h.x + h.width / 2, y = h.y + h.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i += 1) { await page.mouse.move(x, y - i * 30); await page.waitForTimeout(16); }
  expect(await buzzes(page), "silent while dragging").toBe(expected);
  expect(await page.getByRole("dialog").evaluate((el) => (el as HTMLElement).style.transition), "the finger moves the sheet directly").toBe("none");
  await page.waitForTimeout(120);                                     // the finger rests before letting go
  await page.mouse.up();
  await expect(handle).toHaveAttribute("aria-valuenow", String(max));
  await settled(page);
  expected += 1;
  expect(await buzzes(page)).toBe(expected);
  expect(Math.abs((await top(page)) - tallest)).toBeLessThanOrEqual(2);

  // a small pull that falls back to the same height: a bounce, no vibration
  const h2 = (await handle.boundingBox())!;
  await page.mouse.move(h2.x + h2.width / 2, h2.y + 3);
  await page.mouse.down();
  for (let i = 1; i <= 4; i += 1) { await page.mouse.move(h2.x + h2.width / 2, h2.y + 3 + i * 6); await page.waitForTimeout(30); }
  await page.waitForTimeout(150);
  await page.mouse.up();
  await settled(page);
  await expect(handle).toHaveAttribute("aria-valuenow", String(max));
  expect(await buzzes(page)).toBe(expected);

  // an interrupted drag (the system takes the touch away): back where it was, no vibration
  await handle.dispatchEvent("pointerdown", { button: 0, pointerId: 7, isPrimary: true, clientX: h2.x + 10, clientY: h2.y + 3, bubbles: true });
  await handle.dispatchEvent("pointermove", { pointerId: 7, isPrimary: true, clientX: h2.x + 10, clientY: h2.y + 160, bubbles: true });
  await handle.dispatchEvent("pointercancel", { pointerId: 7, isPrimary: true, bubbles: true });
  await settled(page);
  await expect(handle).toHaveAttribute("aria-valuenow", String(max));
  expect(await buzzes(page)).toBe(expected);

  // the screen changes size: the heights are worked out again, silently, and the name of the height is kept
  const name = await handle.getAttribute("aria-valuetext");
  const v = page.viewportSize()!;
  await page.setViewportSize({ width: v.width, height: v.height - 120 });
  await page.waitForTimeout(250);
  await settled(page);
  expect(await buzzes(page)).toBe(expected);
  if (Number(await handle.getAttribute("aria-valuemax")) === max) expect(await handle.getAttribute("aria-valuetext")).toBe(name);
  const box = (await page.getByRole("dialog").boundingBox())!;
  expect(box.y, "the sheet stays on the screen").toBeGreaterThanOrEqual(0);
  await page.setViewportSize(v);
  await page.waitForTimeout(250);
  expect(await buzzes(page)).toBe(expected);

  // the sheet's own controls still work at any height, and it still closes
  await page.getByRole("dialog").getByRole("radio", { name: /10 km/ }).click();
  await expect(page.getByRole("dialog").getByRole("radio", { name: /10 km/ })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("pulled well below the smallest height, the sheet closes", async ({ page, request }) => {
  await motion(page, "detents");
  await stubVibrate(page);
  const { handle } = await openSheet(page, request);
  await handle.focus();
  await page.keyboard.press("Home");
  await settled(page);
  const n = await buzzes(page);
  const h = (await handle.boundingBox())!;
  const x = h.x + h.width / 2, y = h.y + h.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i += 1) { await page.mouse.move(x, y + i * 28); await page.waitForTimeout(16); }
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await buzzes(page), "closing is not a height: no vibration").toBe(n);
  await expect(page.getByRole("button", { name: /^Place:/ })).toBeVisible();
});

for (const how of ["missing", "throws"] as const) {
  test(`vibration ${how === "missing" ? "not offered by the phone" : "refused by the phone"}: the heights work the same, shown on screen`, async ({ page, request }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await motion(page, "detents");
    await stubVibrate(page, how);
    const { handle } = await openSheet(page, request);
    const max = Number(await handle.getAttribute("aria-valuemax"));
    const was = Number(await handle.getAttribute("aria-valuenow"));
    await handle.click();
    await expect(handle).toHaveAttribute("aria-valuenow", String((was + 1) % (max + 1)));
    await settled(page);
    await expect(page.locator(".fx-detent-dots > i[data-on]")).toHaveCount(1);
    await handle.focus();
    await page.keyboard.press("End");
    await expect(handle).toHaveAttribute("aria-valuenow", String(max));
    expect(errors).toEqual([]);
  });
}

test("reduced motion: heights change at once; effect off: the sheet is the original one", async ({ page, request, browser }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await motion(page, "detents");
  await stubVibrate(page);
  const { c, handle } = await openSheet(page, request);
  await handle.focus();
  await page.keyboard.press("End");
  expect(await page.getByRole("dialog").evaluate((el) => (el as HTMLElement).style.translate + "|" + (el as HTMLElement).style.transition), "no glide").toBe("|");
  await page.keyboard.press("Home");
  expect(await page.getByRole("dialog").evaluate((el) => (el as HTMLElement).style.translate + "|" + (el as HTMLElement).style.transition)).toBe("|");

  const ctx = await browser.newContext({ viewport: page.viewportSize()!, serviceWorkers: "block" });
  const p = await ctx.newPage();
  await motion(p, "tabs");
  await logIn(p, c.cap.email);
  await p.goto(`/match/${c.matchId}/players?way=browse`);
  await p.getByRole("button", { name: /^Place:/ }).click();
  await expect(p.getByRole("dialog", { name: "Where to look" })).toBeVisible();
  await expect(p.getByRole("slider")).toHaveCount(0);
  await expect(p.getByRole("dialog").getByRole("button", { name: "Close" }).first()).toBeVisible();
  await ctx.close();
});
