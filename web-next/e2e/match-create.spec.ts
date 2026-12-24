/**
 * Create a match on a small phone, then share the squad invite: the Next button must be reachable on every step
 * (not under the tab bar), the venue list must scroll, and the WhatsApp/copy text must carry the join link.
 * Isolated e2e stack only (cricket_e2e): E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, permissions: ["clipboard-read", "clipboard-write"] });

async function reachable(page: Page, name: RegExp) {
  const btn = page.getByRole("button", { name });
  await expect(btn).toBeVisible();
  const free = await btn.evaluate((b) => { const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!top && b.contains(top); });
  expect(free, `${name} is covered by something`).toBe(true);
  return btn;
}

test("captain creates a match and the invite message carries the join link", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("rahul.menon@example.in");
  await page.getByLabel("Password").fill("E2ePlayr2026!");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(/\/$/);

  await page.goto("/match/new");
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await page.getByRole("button", { name: "T20", exact: true }).click();
  await (await reachable(page, /Next: Venue/)).click();

  await page.getByLabel("Search grounds").fill("");
  const grounds = page.getByRole("radio");
  await expect(grounds.first()).toBeVisible({ timeout: 15_000 });
  const last = grounds.last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();          // the list scrolls to its end
  await page.screenshot({ path: "e2e/out/match-new-venue-scrolled.png" });
  await last.click();
  await (await reachable(page, /Next: Date/)).click();

  const d = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("Date").fill(d);
  await page.getByLabel("Start time").fill("07:00");
  await (await reachable(page, /Next: Review/)).click();
  await (await reachable(page, /Create match/)).click();
  await expect(page).toHaveURL(/\/match\/[0-9a-f]{24}$/, { timeout: 15_000 });
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

  // the invite link now opens from the share button at the top of Match details
  await page.getByRole("button", { name: "Share match" }).click();
  await expect(page.getByRole("dialog", { name: "Share match" }).getByText("Invite link")).toBeVisible({ timeout: 15_000 });
  const wa = await page.getByRole("link", { name: "WhatsApp" }).getAttribute("href");
  const text = decodeURIComponent(wa!.replace("https://wa.me/?text=", ""));
  expect(text).toContain("Tap to join the squad");
  expect(text).toMatch(/\/join\/[A-Za-z0-9_-]+\s*$/);
  await page.getByRole("button", { name: "Copy" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/join\/[A-Za-z0-9_-]+\s*$/);
  await page.screenshot({ path: "e2e/out/match-created-invite.png", fullPage: true });
  console.log("MESSAGE>>>\n" + text + "\n<<<");
});
