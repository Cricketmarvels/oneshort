/**
 * Install OneShort on the home screen: iPhone Safari gets the Share → Add to Home Screen steps, browsers that can
 * install (Chrome on Android) get their own one-tap dialog, and WhatsApp's in-app browser is told to open Chrome.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const WHATSAPP = `${ANDROID} WhatsApp/2.24.25`;

test.describe("iPhone Safari", () => {
  test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, userAgent: IPHONE });
  test("welcome screen shows the Add to Home Screen steps", async ({ page }) => {
    await page.goto("/welcome");
    await page.getByRole("button", { name: "Add to home screen" }).click({ timeout: 10_000 });
    const sheet = page.getByRole("dialog", { name: "Add OneShort to your home screen" });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("Add to Home Screen");
    await expect(sheet).toContainText("Share button");
    await page.waitForTimeout(400);
    await page.screenshot({ path: "e2e/out/install-iphone.png" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await sheet.getByRole("button", { name: "Got it" }).click();
    await expect(sheet).toHaveCount(0);
    await page.goto("/start");
    await expect(page.getByRole("button", { name: "Install the app" })).toBeVisible();
  });
});

test.describe("Chrome on Android", () => {
  test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, userAgent: ANDROID });
  test("one tap opens the browser's own install dialog", async ({ page }) => {
    await page.goto("/welcome");
    await expect(page.getByRole("button", { name: "Open the app" })).toBeVisible({ timeout: 10_000 });
    // the browser offers to install: a stand-in for Chrome's beforeinstallprompt
    await page.evaluate(() => {
      const e = new Event("beforeinstallprompt") as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
      e.prompt = async () => { (window as unknown as { prompted: boolean }).prompted = true; };
      e.userChoice = Promise.resolve({ outcome: "accepted" });
      window.dispatchEvent(e);
    });
    await page.getByRole("button", { name: "Add to home screen" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { prompted?: boolean }).prompted)).toBe(true);
    await expect(page.getByRole("dialog")).toHaveCount(0);           // no steps needed
    await expect(page.getByRole("button", { name: "Add to home screen" })).toHaveCount(0); // installed: button gone
  });
});

test.describe("WhatsApp's in-app browser", () => {
  test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, userAgent: WHATSAPP });
  test("is told to open the page in Chrome first", async ({ page }) => {
    await page.goto("/welcome");
    await page.getByRole("button", { name: "Add to home screen" }).click({ timeout: 10_000 });
    await expect(page.getByRole("dialog")).toContainText("Open in Chrome");
  });
});
