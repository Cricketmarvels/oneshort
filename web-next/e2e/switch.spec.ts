/**
 * Home switch between Captain hub and Player. Runs only against the throwaway e2e stack (database cricket_e2e,
 * seeded fake accounts), never the live site: BASE_URL=http://127.0.0.1:4174 E2E_STACK=1.
 */
import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";

/** The "Find your rating out of 10" pop-up opens by itself on the player home; put it off whenever it shows. */
const putOffInvite = async (page: Page) => {
  await page.addLocatorHandler(page.getByRole("dialog", { name: "Find your rating out of 10" }), () => page.getByRole("dialog", { name: "Find your rating out of 10" }).getByRole("button", { name: "Later" }).click());
  // captain pop-ups: the after-match result and "finish your team profile"
  await page.addLocatorHandler(page.getByRole("dialog", { name: "Add the match result" }), () => page.getByRole("dialog", { name: "Add the match result" }).getByRole("button", { name: "Later" }).click());
  await page.addLocatorHandler(page.getByRole("dialog", { name: /team profile$/ }), () => page.getByRole("dialog", { name: /team profile$/ }).getByRole("button", { name: "Later" }).click());
};

async function signIn(page: Page, email: string) {
  await putOffInvite(page);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/($|agreement|register)/, { timeout: 15_000 });
  const agree = page.getByRole("switch", { name: "I agree to the Platform User Agreement" });
  if (await agree.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) {
    await agree.click();
    await page.getByRole("switch", { name: "I consent under the Privacy Notice" }).click();
    await page.getByRole("button", { name: "Accept and continue" }).click();
  }
  await expect(page.getByRole("tablist", { name: "Home view" })).toBeVisible({ timeout: 15_000 });
}

test("captain switches between captain hub and player side, and the choice sticks", async ({ page }) => {
  await signIn(page, "rahul.menon@example.in");
  await expect(page.getByText("Match fees", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Teams", exact: true })).toBeVisible();
  // six tabs still fit a 360px phone: every label stays inside its own tab
  const tabs = page.getByRole("navigation", { name: "Main" }).getByRole("link");
  await expect(tabs).toHaveCount(6);
  for (const t of await tabs.all()) {
    const fits = await t.evaluate((a) => { const l = a.lastElementChild as HTMLElement; const r = a.getBoundingClientRect(), q = l.getBoundingClientRect(); return q.left >= r.left - 0.5 && q.right <= r.right + 0.5; });
    expect(fits, await t.innerText()).toBe(true);
  }
  await page.getByRole("link", { name: "Leaderboard", exact: true }).click();
  await expect(page).toHaveURL(/\/players$/);
  await page.goBack();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: "e2e/out/switch-1-captain.png" });

  await page.getByRole("tab", { name: "Player" }).click();
  await expect(page.getByRole("heading", { name: "Games for you" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Leaderboard", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Teams", exact: true })).toHaveCount(0);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: "e2e/out/switch-2-player.png" });

  await page.reload();
  await expect(page.getByRole("tab", { name: "Player" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Captain hub" }).click();
  await expect(page.getByText("Match fees", { exact: true })).toBeVisible();
});

test("a player turns on captain tools from the switch", async ({ page }) => {
  await signIn(page, "arjun.rao@example.in");
  await page.waitForTimeout(1000);
  await page.screenshot({ path: "e2e/out/switch-0-player-landing.png" });
  await expect(page.getByRole("heading", { name: "Games for you" })).toBeVisible();
  await page.getByRole("tab", { name: "Captain hub" }).click();
  await expect(page.getByText("Lead your own side.")).toBeVisible();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: "e2e/out/switch-3-become.png" });
  await page.getByRole("button", { name: "Turn on captain tools" }).click();
  await expect(page.getByText("Match fees", { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: "e2e/out/switch-4-new-captain.png" });
});
