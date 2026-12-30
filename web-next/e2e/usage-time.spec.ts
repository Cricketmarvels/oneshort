/**
 * Time in the app. While OneShort is on screen it tells the server, about once a minute and again when the person
 * leaves, how many seconds it was there. Nothing else goes with it: no place, no name, no screen.
 */
import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const hide = (hidden: boolean) => {
  Object.defineProperty(document, "visibilityState", { value: hidden ? "hidden" : "visible", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};

test("leaving the app reports the seconds it was on screen, and nothing else", async ({ page }) => {
  const opened = page.waitForRequest((r) => r.url().endsWith("/presence/open") && r.method() === "POST");
  await page.goto("/welcome");
  const open = (await opened).postDataJSON() as Record<string, unknown>;
  expect(Object.keys(open).sort()).toEqual(["device_id", "path", "standalone", "token", "tz"]); // no place is sent by the app

  await page.waitForTimeout(2200);
  const sent = page.waitForRequest((r) => r.url().endsWith("/presence/active") && r.method() === "POST");
  await page.evaluate(hide, true);
  const req = await sent;
  const body = req.postDataJSON() as { device_id: string; seconds: number };
  expect(Object.keys(body).sort()).toEqual(["device_id", "seconds"]);
  expect(body.device_id).toBe(open.device_id);
  expect(body.seconds).toBeGreaterThanOrEqual(2);
  expect(body.seconds).toBeLessThan(30);
  const res = await req.response();
  expect(res?.status()).toBe(200);
  expect(((await res?.json()) as { data: { counted: number } }).data.counted).toBeGreaterThanOrEqual(1);

  // hidden time does not count: back after a pause, only the new on-screen seconds are reported
  await page.waitForTimeout(3000);
  await page.evaluate(hide, false);
  await page.waitForTimeout(1200);
  const again = page.waitForRequest((r) => r.url().endsWith("/presence/active") && r.method() === "POST");
  await page.evaluate(hide, true);
  const second = (await again).postDataJSON() as { seconds: number };
  expect(second.seconds).toBeGreaterThanOrEqual(1);
  expect(second.seconds).toBeLessThanOrEqual(2);
});
