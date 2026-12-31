/**
 * Effect 6, stack recede: when a Find-players filter sheet opens, the page behind steps back to 0.98 and the
 * sheet itself stays outside the scaled layer. Everything is restored on close, Escape and Back; scroll and
 * focus are kept; a second sheet over the first does not scale twice.
 */
import { expect, test, type Page } from "@playwright/test";

import { captainWithMatch, freeFor, logIn, motion, newUser } from "./helpers";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");

const scaleOf = (page: Page) => page.evaluate(() => { const el = document.querySelector<HTMLElement>("[data-fx-recede]"); if (!el) return -1; const t = getComputedStyle(el).transform; return t === "none" ? 1 : new DOMMatrix(t).a; });
const restored = async (page: Page) => {
  await expect.poll(() => scaleOf(page)).toBe(1);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-fx-recede]")].every((el) => !el.style.transform && !el.style.transition && !el.style.transformOrigin && !el.style.willChange))).toBe(true);
  await expect(page.locator("html")).not.toHaveAttribute("data-fx-receded", /.*/);
};

async function open(page: Page, request: Parameters<typeof captainWithMatch>[0], choice = "recede") {
  const c = await captainWithMatch(request, { squad: 2 });
  for (const n of ["Veer Bowler", "Samar Pace", "Ishan Swing", "Kabir Seam", "Rehan Spin", "Dev Yorker", "Arjun Cutter", "Nakul Drift"]) await freeFor(request, await newUser(request, n, "bowler", c.at), c.start, c.at);
  await motion(page, choice);
  await logIn(page, c.cap.email);
  await page.goto(`/match/${c.matchId}/players?way=browse`);
  await expect(page.getByRole("list", { name: "Available players" })).toBeVisible();
  return c;
}

test("the page steps back to 0.98 behind the sheet, and comes back on close, Escape and Back", async ({ page, request }) => {
  await open(page, request);
  const opener = page.getByRole("button", { name: /^Sort:/ });
  await opener.focus();                                    // the page scrolls to the control, as it would for a person
  await page.evaluate(() => window.scrollBy(0, -60));
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(100);
  await opener.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect.poll(() => scaleOf(page)).toBeCloseTo(0.98, 3);
  await expect(page.locator("html")).toHaveAttribute("data-fx-receded", /.*/);
  // the sheet is outside the scaled layer, at its full size
  expect(await dialog.evaluate((el) => !el.closest("[data-fx-recede]") && !!el.closest("[data-fx-lifted]"))).toBe(true);
  expect(await dialog.evaluate((el) => { let n: HTMLElement | null = el as HTMLElement; while (n) { const t = getComputedStyle(n).transform; if (t !== "none" && new DOMMatrix(t).a < 0.999 && n.getAttribute("role") !== "dialog") return false; n = n.parentElement; } return true; })).toBe(true);
  expect(await dialog.evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(Math.min(page.viewportSize()!.width, await dialog.evaluate((el) => Math.round(el.getBoundingClientRect().width))));
  // the sheet still carries the app's styling (it is outside the page's own element)
  expect(await dialog.evaluate((el) => getComputedStyle(el).fontFamily)).toBe(await page.locator("[data-fx-recede]").first().evaluate((el) => getComputedStyle(el.querySelector("h1, h2, p, button")!).fontFamily));
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
  // focus is inside and stays inside
  expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true);
  for (let i = 0; i < 12; i += 1) { await page.keyboard.press("Tab"); expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]")), `tab ${i}`).toBe(true); }
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press("Shift+Tab"); expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true); }

  // Escape
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await restored(page);
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(y);

  // the Close control
  await opener.click();
  await expect.poll(() => scaleOf(page)).toBeCloseTo(0.98, 3);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();
  await expect(dialog).toHaveCount(0);
  await restored(page);

  // choosing an option closes it too
  await opener.click();
  await expect.poll(() => scaleOf(page)).toBeCloseTo(0.98, 3);
  await page.getByRole("dialog").getByRole("radio").nth(1).click();
  await expect(dialog).toHaveCount(0);
  await restored(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(y);

  // Back, with a sheet open, leaves nothing scaled behind
  await page.goto("/find-players?way=browse");
  await expect(page.getByRole("tablist", { name: "Find players" })).toBeVisible();
  const where = page.getByRole("button", { name: /^Place:/ });
  await where.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect.poll(() => scaleOf(page)).toBeCloseTo(0.98, 3);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await restored(page);
});

test("only one step back however many sheets, none with reduced motion, none with the effect off", async ({ page, request, browser }) => {
  const c = await open(page, request);
  // two layers asked for at once: still 0.98, not 0.98 × 0.98
  await page.getByRole("button", { name: /^Sort:/ }).click();
  await expect.poll(() => scaleOf(page)).toBeCloseTo(0.98, 3);
  expect(await page.locator("[data-fx-recede]").evaluateAll((els) => els.map((el) => { const t = getComputedStyle(el).transform; return t === "none" ? 1 : new DOMMatrix(t).a; }).every((a) => Math.abs(a - 0.98) < 0.002))).toBe(true);
  expect(await page.evaluate(() => { let n: HTMLElement | null = document.querySelector<HTMLElement>("[data-fx-recede]"); let k = 1; while (n) { const t = getComputedStyle(n).transform; if (t !== "none") k *= new DOMMatrix(t).a; n = n.parentElement; } return k; })).toBeCloseTo(0.98, 3);
  await page.keyboard.press("Escape");
  await restored(page);

  for (const how of ["reduced", "off"] as const) {
    const ctx = await browser.newContext({ viewport: page.viewportSize()!, serviceWorkers: "block", reducedMotion: how === "reduced" ? "reduce" : "no-preference" });
    const p = await ctx.newPage();
    await motion(p, how === "off" ? "tabs" : "recede");
    await logIn(p, c.cap.email);
    await p.goto(`/match/${c.matchId}/players?way=browse`);
    await expect(p.getByRole("list", { name: "Available players" })).toBeVisible();
    await p.getByRole("button", { name: /^Sort:/ }).click();
    await expect(p.getByRole("dialog")).toBeVisible();
    await p.waitForTimeout(350);
    expect(await scaleOf(p), how).toBe(1);
    await p.keyboard.press("Escape");
    await expect(p.getByRole("dialog")).toHaveCount(0);
    await ctx.close();
  }
});
