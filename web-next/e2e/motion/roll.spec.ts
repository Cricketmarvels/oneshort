/**
 * Effect 4, number roll: 9 → 10 → 11 on the squad counts. Only the digit that changed carries the roll, nothing
 * rolls when a screen first appears or when a refresh brings the same number, a decrease rolls the other way,
 * and the page text is always the one final number.
 */
import { expect, test, type Page } from "@playwright/test";

import { API, captainWithMatch, freeFor, invitesFor, logIn, matchOf, motion, newUser } from "./helpers";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
const rolled = (page: Page, scope: string) => page.locator(`${scope} .fx-digit[data-prev]`);

test("Squad and requests: 9/11 → 10/11 → 11/11 as the captain confirms accepted invites; a refused request never moves it", async ({ page, request }) => {
  const c = await captainWithMatch(request, { squad: 9 });
  const invited = [] as Awaited<ReturnType<typeof newUser>>[];
  for (const n of ["Veer Bowler", "Samar Pace"]) {
    const p = await newUser(request, n, "bowler", c.at);
    await freeFor(request, p, c.start, c.at);
    const r = await request.post(`${API}/matches/${c.matchId}/invitations`, { headers: c.cap.h, data: { invites: [{ player_id: p.id, proposed_role: "bowler" }] } });
    expect(r.ok(), await r.text()).toBe(true);
    invited.push(p);
  }
  const invs = await invitesFor(request, c.cap, c.matchId);
  for (const p of invited) expect((await request.post(`${API}/invitations/${invs.find((i) => i.player.id === p.id)!.id}/accept`, { headers: p.h, data: {} })).ok()).toBe(true);

  await motion(page, "roll");
  await logIn(page, c.cap.email);
  await page.goto(`/match/${c.matchId}/requests`);
  const title = page.getByRole("heading", { name: /^In the squad/ });
  await expect(title).toHaveAccessibleName("In the squad · 9/11");
  await expect(title).toHaveText("In the squad · 9/11");                        // the text is the number, once
  await expect(page.locator(".fx-roll").first()).toBeVisible();
  await expect(page.locator(".fx-digit[data-prev]")).toHaveCount(0);            // nothing rolls on arrival
  const slash = async () => (await title.evaluate((el) => { const r = document.createRange(); const t = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent!.startsWith("/"))!; r.selectNode(t); return r.getBoundingClientRect().right; }));

  // a confirmation that fails: the number does not move
  await page.route("**/api/v1/invitations/*/confirm", (r) => r.abort("failed"));
  await page.getByRole("button", { name: "Confirm spot" }).first().click();
  await page.waitForTimeout(700);
  await expect(title).toHaveText("In the squad · 9/11");
  await expect(page.locator(".fx-digit[data-prev]")).toHaveCount(0);
  expect((await matchOf(request, c.cap, c.matchId)).composition.confirmed_total).toBe(9);
  await page.unroute("**/api/v1/invitations/*/confirm");

  // 9 → 10: the units digit rolls up and a tens digit arrives
  await page.getByRole("button", { name: "Confirm spot" }).first().click();
  await expect(title).toHaveText("In the squad · 10/11");
  const h = "h2:has-text('In the squad')";
  await expect(rolled(page, h)).toHaveCount(2);
  expect(await rolled(page, h).evaluateAll((els) => els.map((e) => [e.getAttribute("data-d"), e.getAttribute("data-prev"), e.getAttribute("data-dir")]))).toEqual([["1", "", "up"], ["0", "9", "up"]]);
  await expect(title).toHaveAccessibleName("In the squad · 10/11");
  const right10 = await slash();

  // 10 → 11: only the units digit carries a roll; "/11" has not moved
  await page.getByRole("button", { name: "Confirm spot" }).first().click();
  await expect(title).toHaveText("In the squad · 11/11");
  expect(await rolled(page, h).evaluateAll((els) => els.map((e) => [e.getAttribute("data-d"), e.getAttribute("data-prev"), e.getAttribute("data-dir")]))).toEqual([["1", "0", "up"]]);
  expect(Math.abs((await slash()) - right10)).toBeLessThanOrEqual(0.5);
  expect(await page.locator(".fx-roll").first().evaluate((el) => getComputedStyle(el).fontVariantNumeric)).toContain("tabular-nums");
  // the bar's own line rolled too, and reads as one number
  await expect(page.getByText("11 of 11 confirmed")).toBeVisible();
  expect((await matchOf(request, c.cap, c.matchId)).composition.confirmed_total).toBe(11);

  // a refresh that brings the same number leaves the digits alone
  const stamp = await rolled(page, h).first().evaluate((el) => { (el as HTMLElement).dataset.seen = "1"; return 1; });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByRole("button", { name: /Refresh|Reload/ }).first().click({ timeout: 500 }).catch(() => undefined);
  await page.waitForTimeout(600);
  expect(await rolled(page, h).first().getAttribute("data-seen")).toBe(String(stamp));
});

test("match page: the count rolls down when a player is removed, and never on first view", async ({ page, request }) => {
  const c = await captainWithMatch(request, { squad: 11 });
  await motion(page, "roll");
  await logIn(page, c.cap.email);
  await page.goto(`/match/${c.matchId}?tab=squad`);
  const head = page.getByRole("heading", { name: /joined$/ });
  await expect(head).toHaveAccessibleName("11 of 11 joined");
  await expect(head).toHaveText("11 of 11 joined");
  await expect(page.locator(".fx-digit[data-prev]")).toHaveCount(0);
  // remove one player through the squad's own menu
  await page.getByRole("button", { name: `Manage ${c.members[0]!.name}` }).click();
  await page.getByRole("button", { name: "Remove from squad" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(head).toHaveText("10 of 11 joined", { timeout: 15_000 });
  expect(await page.locator("h2 .fx-digit[data-prev]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-d"), e.getAttribute("data-prev"), e.getAttribute("data-dir")]))).toEqual([["0", "1", "down"]]);
  await expect(head).toHaveAccessibleName("10 of 11 joined");
});

test("reduced motion and the effect switched off: the number is simply the number", async ({ page, request }) => {
  const c = await captainWithMatch(request, { squad: 4 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await motion(page, "roll");
  await logIn(page, c.cap.email);
  await page.goto(`/match/${c.matchId}?tab=squad`);
  await expect(page.getByRole("heading", { name: "4 of 11 joined" })).toBeVisible();
  await expect(page.locator(".fx-roll").first()).toHaveText("4");
  await expect(page.locator(".fx-roll-digits")).toHaveCount(0);
  await page.goto(`/match/${c.matchId}?tab=squad&motion=off`);
  await expect(page.getByRole("heading", { name: "4 of 11 joined" })).toBeVisible();
  await expect(page.locator(".fx-roll")).toHaveCount(0);
});
