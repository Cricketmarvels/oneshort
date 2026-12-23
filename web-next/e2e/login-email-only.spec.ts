/** The owner can hide "log in with a mobile number" for a while: the login screen then offers email + password only. */
import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });

test("login shows the Mobile option when it is on, and email only when the owner hides it", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("radio", { name: "Mobile" }).or(page.getByRole("button", { name: "Mobile" })).or(page.getByRole("tab", { name: "Mobile" }))).toBeVisible();

  await page.route("**/api/v1/auth/options", async (route) => {
    const r = await route.fetch();
    const j = await r.json();
    j.data.mobile_login = false;
    await route.fulfill({ response: r, json: j });
  });
  await page.goto("/login");
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Mobile", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  await page.screenshot({ path: "e2e/out/login-email-only.png" });
});
