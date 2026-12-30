/**
 * Admin → Overview: the owner's admin-only login lands on the admin page, which opens on a summary of players,
 * matches, fees, One Short? and messages. The page also swaps in its own home-screen details ("OneShort Admin").
 * The local admin is made by backend/scripts/create_admin.py (synthetic, local only).
 */
import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("the admin login opens the admin summary, with every section and no sideways scroll", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("admin.e2e@example.in");
  await page.getByLabel("Password").fill("E2eAdminLocal2026!");
  await page.getByRole("button", { name: "Log in" }).click();
  // first visit: the agreement, once
  await page.waitForURL(/\/(agreement|admin\/overview)$/, { timeout: 15_000 });
  if (/\/agreement/.test(page.url())) {
    await page.getByLabel("I agree to the Platform User Agreement").click();
    await page.getByLabel("I consent under the Privacy Notice").click();
    await page.getByRole("button", { name: "Accept and continue" }).click();
  }
  await page.waitForURL(/\/admin\/overview$/, { timeout: 15_000 });

  for (const name of ["Needs attention", "Last 14 days", "Who is using it", "How complete are they?", "Fixtures and teams", "Match fees", "Find and invite", "Alerts sent this week", "Newest players", "Next matches", "Moderation"]) {
    await expect(page.getByRole("region", { name })).toBeVisible({ timeout: 15_000 });
  }
  await expect(page.getByText("Players", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("img", { name: /^New players:/ })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "WhatsApp number confirmed" })).toBeVisible();
  // usage: where the app was opened, who opens it most and who spends most time in it (figures from the server)
  const usage = page.getByRole("region", { name: "Who is using it" });
  await expect(usage.getByText("Where it was opened")).toBeVisible();
  await expect(usage.getByText("Most opens")).toBeVisible();
  await expect(usage.getByText("Most time in the app")).toBeVisible();
  await expect(usage.getByText(/never an exact spot/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

  // its own home-screen identity while the admin page is open
  expect(await page.evaluate(() => document.querySelector('link[rel="manifest"]')?.getAttribute("href"))).toBe("/admin.webmanifest");
  expect(await page.title()).toBe("OneShort Admin");
  const mf = await page.request.get("/admin.webmanifest");
  expect(mf.ok()).toBe(true);
  expect((await mf.json()).start_url).toBe("/admin/overview");

  await page.waitForTimeout(900);
  await page.screenshot({ path: "e2e/out/admin-overview-top.png" });
  await page.screenshot({ path: "e2e/out/admin-overview-full.png", fullPage: true });

  // the other tabs still work, and home sends this login back to admin
  await page.getByRole("link", { name: "Who's here" }).click();
  await expect(page.getByText("Live feed")).toBeVisible();
  await page.goto("/");
  await page.waitForURL(/\/admin\/overview$/);
});
