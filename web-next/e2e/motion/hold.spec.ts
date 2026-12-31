/**
 * Effect 9, hold to confirm: only on "Call off the match". The sheet names the match and what happens. A full
 * 900 ms hold calls the match off exactly once; letting go early, sliding off, losing focus or the page going
 * into the background sends nothing. The keyboard, "Confirm without holding" and reduced motion get two plain steps.
 */
import { expect, test, type Page } from "@playwright/test";

import { API, captainWithMatch, countRequests, logIn, motion } from "./helpers";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
const CANCEL = /\/matches\/[^/]+\/cancel$/;
const status = async (request: Parameters<typeof captainWithMatch>[0], c: Awaited<ReturnType<typeof captainWithMatch>>) => (await (await request.get(`${API}/matches/${c.matchId}`, { headers: c.cap.h })).json()).data.match_status as string;

async function openSheet(page: Page, request: Parameters<typeof captainWithMatch>[0], choice = "hold") {
  const c = await captainWithMatch(request, { squad: 4, title: "Sector 150 Sunday game" });
  await motion(page, choice);
  await logIn(page, c.cap.email);
  await page.goto(`/match/${c.matchId}`);
  await page.getByRole("button", { name: "Call off this match" }).click();
  const sheet = page.getByRole("dialog", { name: "Call off the match?" });
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(350);
  return { c, sheet };
}
const center = async (page: Page, sheet: ReturnType<Page["getByRole"]>) => { const b = (await sheet.locator("button.fx-hold").boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
const fill = (sheet: ReturnType<Page["getByRole"]>) => sheet.locator(".fx-hold-fill").evaluate((el) => { const t = getComputedStyle(el).transform; return t === "none" ? 1 : new DOMMatrix(t).a; });

test("early release, sliding off, losing focus and the page hiding all send nothing; a full hold calls it off once", async ({ page, request }) => {
  const { c, sheet } = await openSheet(page, request);
  const posts = countRequests(page, "POST", CANCEL);
  const hold = sheet.locator("button.fx-hold");

  // the sheet says which match and what happens
  await expect(sheet.getByTestId("calloff-what")).toContainText("Sector 150 Sunday game");
  await expect(sheet.getByText(/players will be told, and any shared fees are closed\. This can't be undone\./)).toBeVisible();
  await expect(hold).toHaveAccessibleName("Hold to call off");
  await expect(hold).toBeDisabled();                               // a reason is needed first, as before
  await sheet.getByRole("textbox").fill("Ground waterlogged");
  await expect(hold).toBeEnabled();
  const at = await center(page, sheet);

  // a quick tap
  await hold.click();
  await expect(sheet.getByRole("status")).toHaveText("Keep holding for about a second.");
  expect(posts()).toBe(0);

  // let go early: the fill is seen growing, then resets
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await expect(hold).toHaveAttribute("data-holding", "");
  await page.waitForTimeout(450);
  const half = await fill(sheet);
  expect(half).toBeGreaterThan(0.25);
  expect(half).toBeLessThan(0.8);
  await page.mouse.up();
  await expect(hold).not.toHaveAttribute("data-holding", "");
  await expect.poll(() => fill(sheet)).toBeLessThan(0.02);

  // slide off the button while holding
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.waitForTimeout(300);
  await page.mouse.move(at.x, at.b.y - 60, { steps: 4 });
  await expect(hold).not.toHaveAttribute("data-holding", "");
  await page.waitForTimeout(800);
  await page.mouse.up();
  expect(posts()).toBe(0);

  // a finger that slides off (a touch keeps "pressing" the button it started on)
  await hold.dispatchEvent("pointerdown", { button: 0, pointerId: 5, pointerType: "touch", isPrimary: true, clientX: at.x, clientY: at.y, bubbles: true });
  await expect(hold).toHaveAttribute("data-holding", "");
  await hold.dispatchEvent("pointermove", { pointerId: 5, pointerType: "touch", isPrimary: true, clientX: at.x, clientY: at.b.y - 40, bubbles: true });
  await expect(hold).not.toHaveAttribute("data-holding", "");
  // the system cancels the gesture
  await hold.dispatchEvent("pointerdown", { button: 0, pointerId: 6, pointerType: "touch", isPrimary: true, clientX: at.x, clientY: at.y, bubbles: true });
  await expect(hold).toHaveAttribute("data-holding", "");
  await hold.dispatchEvent("pointercancel", { pointerId: 6, pointerType: "touch", isPrimary: true, bubbles: true });
  await expect(hold).not.toHaveAttribute("data-holding", "");

  // focus leaves (the window loses focus), and the page goes into the background
  for (const away of ["blur", "hidden"] as const) {
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await expect(hold).toHaveAttribute("data-holding", "");
    await page.waitForTimeout(250);
    if (away === "blur") await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    else await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
    await expect(hold).not.toHaveAttribute("data-holding", "");
    await page.waitForTimeout(800);
    await page.mouse.up();
    if (away === "hidden") await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange")); });
  }
  await page.waitForTimeout(300);
  expect(posts(), "nothing was sent by any interrupted hold").toBe(0);
  expect(await status(request, c)).not.toBe("cancelled");
  await expect(sheet).toBeVisible();

  // the full hold
  await page.route("**/api/v1/matches/*/cancel", async (r) => { await new Promise((ok) => setTimeout(ok, 500)); await r.continue(); });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  const t0 = Date.now();
  await expect(hold).toHaveAccessibleName(/Calling off…/, { timeout: 3000 });
  const took = Date.now() - t0;
  expect(took, "about 900 ms").toBeGreaterThan(750);
  expect(took).toBeLessThan(1800);
  await page.mouse.up();                                             // the release that follows is not a second press
  await hold.click({ force: true }).catch(() => undefined);          // nor is an impatient extra tap
  await expect(sheet).toHaveCount(0, { timeout: 15_000 });
  expect(posts()).toBe(1);
  expect(await status(request, c)).toBe("cancelled");
});

test("keyboard only: two plain steps, no holding, and Go back sends nothing", async ({ page, request }) => {
  const { c, sheet } = await openSheet(page, request);
  const posts = countRequests(page, "POST", CANCEL);
  await sheet.getByRole("textbox").fill("Not enough players");
  const hold = sheet.locator("button.fx-hold");
  await hold.focus();
  await page.keyboard.press("Enter");
  await expect(sheet.locator("[data-hold-step=second]")).toBeVisible();
  await expect(sheet.getByRole("alert")).toContainText("Call off Sector 150 Sunday game on");
  const yes = sheet.getByRole("button", { name: "Yes, call it off" });
  await expect(yes).toBeFocused();
  expect(posts()).toBe(0);
  await sheet.getByRole("button", { name: "Go back" }).click();
  await expect(sheet.locator("[data-hold-step=first]")).toBeVisible();
  expect(posts()).toBe(0);
  // Space works as well as Enter, and "Confirm without holding" is the same route by touch
  await hold.focus();
  await page.keyboard.press("Space");
  await expect(sheet.locator("[data-hold-step=second]")).toBeVisible();
  await sheet.getByRole("button", { name: "Go back" }).click();
  await sheet.getByRole("button", { name: "Confirm without holding" }).click();
  await expect(yes).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0, { timeout: 15_000 });
  expect(posts()).toBe(1);
  expect(await status(request, c)).toBe("cancelled");
});

test("a call-off that fails leaves the match as it was and can be tried again", async ({ page, request }) => {
  const { c, sheet } = await openSheet(page, request);
  const posts = countRequests(page, "POST", CANCEL);
  await sheet.getByRole("textbox").fill("Ground waterlogged");
  await page.route("**/api/v1/matches/*/cancel", (r) => r.abort("failed"));
  await sheet.getByRole("button", { name: "Confirm without holding" }).click();
  await sheet.getByRole("button", { name: "Yes, call it off" }).click();
  await expect(page.getByText(/offline|couldn't|try again/i).first()).toBeVisible();
  expect(posts()).toBe(1);
  expect(await status(request, c)).not.toBe("cancelled");
  await page.unroute("**/api/v1/matches/*/cancel");
  await page.getByRole("button", { name: "Call off this match" }).click();
  await expect(sheet).toBeVisible();
  await expect(sheet.locator("[data-hold-step=first]")).toBeVisible();
});

test("reduced motion: two plain steps and no timed fill; effect off: the original two buttons", async ({ page, request, browser }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { c, sheet } = await openSheet(page, request);
  await expect(sheet.locator("button.fx-hold")).toHaveCount(0);
  await expect(sheet.getByText("Press and hold")).toHaveCount(0);
  await sheet.getByRole("textbox").fill("Ground waterlogged");
  await sheet.getByRole("button", { name: "Call it off", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Yes, call it off" })).toBeFocused();
  await sheet.getByRole("button", { name: "Go back" }).click();

  const ctx = await browser.newContext({ viewport: page.viewportSize()!, serviceWorkers: "block" });
  const p = await ctx.newPage();
  await motion(p, "tabs");
  await logIn(p, c.cap.email);
  await p.goto(`/match/${c.matchId}`);
  await p.getByRole("button", { name: "Call off this match" }).click();
  const s2 = p.getByRole("dialog", { name: "Call off the match?" });
  await expect(s2.getByRole("button", { name: "Call it off", exact: true })).toBeVisible();
  await expect(s2.getByRole("button", { name: "Keep match" })).toBeVisible();
  await expect(s2.locator("button.fx-hold")).toHaveCount(0);
  await expect(s2.getByTestId("calloff-what")).toHaveCount(0);
  await ctx.close();
});
