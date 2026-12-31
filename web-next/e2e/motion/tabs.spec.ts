/**
 * Effect 2, tab pill guide: one background, on the selected tab's real bounds; selection changes at once; rapid
 * taps end in the right place; keyboard, address bar, Back, resize and reduced motion all keep working.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

import { captainWithMatch, logIn, motion } from "./helpers";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");

/** The pill sits exactly on this tab (within half a pixel), and is at rest. */
async function onTab(page: Page, host: Locator, tab: Locator) {
  await expect.poll(async () => {
    const [p, t] = await Promise.all([host.locator("[data-fx-pill]").boundingBox(), tab.boundingBox()]);
    return p && t ? Math.max(Math.abs(p.x - t.x), Math.abs(p.y - t.y), Math.abs(p.width - t.width), Math.abs(p.height - t.height)) : 99;
  }, { timeout: 4000 }).toBeLessThanOrEqual(0.6);
}

test("Find players tabs: one pill, immediate selection, rapid taps, keyboard, address bar and resize", async ({ page, request }) => {
  const c = await captainWithMatch(request, { squad: 2 });
  await motion(page, "tabs");
  await logIn(page, c.cap.email);
  await page.goto(`/match/${c.matchId}/players`);
  const tabs = page.getByRole("tablist", { name: "Find players" });
  const auto = page.getByRole("tab", { name: "Auto invite" }), browse = page.getByRole("tab", { name: "Browse players" });
  await expect(tabs.locator("[data-fx-pill]")).toHaveCount(1);
  await expect(tabs.locator("[data-fx-pill]")).toHaveAttribute("aria-hidden", "true");
  await expect(auto).toHaveAttribute("aria-selected", "true");
  await onTab(page, tabs, auto);
  await expect(tabs.locator("[data-fx-pill]")).toHaveAttribute("data-fx-pill", "placed");     // no travel on first load
  // neither tab paints its own background: the pill is the only one
  expect(await auto.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");

  // selection is immediate; the pill travels
  await browse.click();
  await expect(browse).toHaveAttribute("aria-selected", "true", { timeout: 150 });   // long before the pill arrives
  await expect(page).toHaveURL(/way=browse/);
  await expect(tabs.locator("[data-fx-pill]")).toHaveAttribute("data-fx-pill", "travelling");
  await onTab(page, tabs, browse);

  // rapid taps, no pauses: it ends on the tab that is selected
  for (const t of [auto, browse, auto, browse, auto]) await t.click({ noWaitAfter: true });
  await expect(auto).toHaveAttribute("aria-selected", "true");
  await onTab(page, tabs, auto);
  await expect(tabs.locator("[data-fx-pill]")).toHaveCount(1);

  // keyboard: arrows move the selection and the focus, the pill follows
  await auto.focus();
  await page.keyboard.press("ArrowRight");
  await expect(browse).toBeFocused();
  await expect(browse).toHaveAttribute("aria-selected", "true");
  await onTab(page, tabs, browse);

  // the address bar holds the choice: a reload opens on the same tab, pill already there
  await page.reload();
  await expect(browse).toHaveAttribute("aria-selected", "true");
  await onTab(page, tabs, browse);
  await expect(tabs.locator("[data-fx-pill]")).toHaveAttribute("data-fx-pill", "placed");

  // a new width: measured again, moved without travel
  const v = page.viewportSize()!;
  await page.setViewportSize({ width: v.width + 60, height: v.height });
  await onTab(page, tabs, browse);
  await page.setViewportSize({ width: v.height, height: v.width });   // turned on its side
  await onTab(page, tabs, browse);
  await page.setViewportSize(v);
  await onTab(page, tabs, browse);

  // the role filter: five cells of different widths, one pill
  const roles = page.getByRole("radiogroup", { name: "Playing role" });
  await expect(roles.locator("[data-fx-pill]")).toHaveCount(1);
  await onTab(page, roles, page.getByRole("radio", { name: "All", exact: true }));
  await page.getByRole("radio", { name: "All-rounders" }).click();
  await expect(page.getByRole("radio", { name: "All-rounders" })).toHaveAttribute("aria-checked", "true");
  await expect(page).toHaveURL(/role=all_rounder/);
  await onTab(page, roles, page.getByRole("radio", { name: "All-rounders" }));
  for (const r of ["Bowlers", "Keepers", "Batters", "Bowlers"]) await page.getByRole("radio", { name: r }).click({ noWaitAfter: true });
  await onTab(page, roles, page.getByRole("radio", { name: "Bowlers" }));
});

test("match details tabs: the address bar and Back still drive the tabs, and the pill follows", async ({ page, request }) => {
  const c = await captainWithMatch(request, { squad: 3 });
  await motion(page, "tabs");
  await logIn(page, c.cap.email);
  await page.goto(`/match/${c.matchId}`);
  const tabs = page.getByRole("tablist", { name: "Match details" });
  const overview = page.getByRole("tab", { name: "Overview" }), squad = page.getByRole("tab", { name: /^Squad/ });
  await onTab(page, tabs, overview);
  await squad.click();
  await expect(page).toHaveURL(/tab=squad/);
  await expect(page.getByRole("tabpanel")).toHaveAttribute("id", "match-panel-squad");
  await onTab(page, tabs, squad);
  await page.goBack();
  await expect(overview).toHaveAttribute("aria-selected", "true");
  await onTab(page, tabs, overview);
  await page.goForward();
  await expect(squad).toHaveAttribute("aria-selected", "true");
  await onTab(page, tabs, squad);
});

test("reduced motion: the pill is simply on the selected tab, with no travel", async ({ page, request }) => {
  const c = await captainWithMatch(request, { squad: 2 });
  await motion(page, "tabs");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await logIn(page, c.cap.email);
  await page.goto(`/match/${c.matchId}/players`);
  const tabs = page.getByRole("tablist", { name: "Find players" });
  const browse = page.getByRole("tab", { name: "Browse players" });
  await browse.click();
  await expect(tabs.locator("[data-fx-pill]")).toHaveAttribute("data-fx-pill", "placed");
  expect(await tabs.locator("[data-fx-pill]").evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^(0s|1e-05s|0\.00001s)/);
  await onTab(page, tabs, browse);
});
