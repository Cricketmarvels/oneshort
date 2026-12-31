/**
 * Read-only look at the deployed sites after a deploy of the motion effects: on UAT they are on by default and
 * each device can switch them off and back; production follows its own deployed setting with no device switch
 * (signed-out look only). On UAT it signs in as the guest and only looks:
 * every request that would save something (anything but a GET, apart from signing in) is refused before it
 * leaves the browser, and the test fails if one was attempted.
 * Run through the guest sign-in the UAT regression uses:
 *   UAT_SMOKE=1 UAT_EMAIL=… UAT_PASSWORD=… npx playwright test -c playwright.motion.config.ts uat-smoke.spec.ts --project=chromium-390
 */
import { expect, test, type Page } from "@playwright/test";

const UAT = "https://oneshort-uat.vercel.app";
const PROD = "https://oneshort.co";
const EMAIL = process.env.UAT_EMAIL ?? "";
const PASSWORD = process.env.UAT_PASSWORD ?? "";
const SHOTS = process.env.SHOTS_DIR ?? "test-results/uat-smoke";
const NINE = ["skeleton", "tabs", "button", "roll", "photo", "recede", "detents", "tilt", "hold"];

test.skip(process.env.UAT_SMOKE !== "1" || !EMAIL || !PASSWORD, "UAT smoke: run on request with the guest sign-in");

const effects = (page: Page) => page.evaluate(() => (document.documentElement.dataset.motionTrial ?? "").split(" ").filter(Boolean));
const bundle = (page: Page) => page.evaluate(() => [...document.scripts].map((s) => s.src.match(/index-[\w-]+\.js/)?.[0]).find(Boolean) ?? "");

test("UAT: effects on by default, off and back per device, nothing saved; production follows its own setting", async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: UAT, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", timezoneId: "Asia/Kolkata", locale: "en-IN" });
  const page = await ctx.newPage();
  const writes: string[] = [];
  await page.route("**/api/v1/**", (route) => {
    const r = route.request();
    const path = new URL(r.url()).pathname;
    if (r.method() === "GET" || path.includes("/auth/")) return route.continue();
    writes.push(`${r.method()} ${path}`);
    return route.abort();
  });
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/, /How did .* do\?/, "New rating questions"]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, async () => {
      const later = d.getByRole("button", { name: /Later|Not now|Close/ }).first();
      if (await later.isVisible()) await later.click();
      else await page.keyboard.press("Escape");
    });
  }

  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
  console.log("UAT bundle:", await bundle(page));

  // on by default, with all nine
  await expect.poll(() => effects(page), { timeout: 20_000 }).toEqual(NINE);
  await page.goto("/find-players?way=browse");
  await expect(page.getByRole("tab").first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => effects(page)).toEqual(NINE);
  const pillsOn = await page.locator(".fx-pill").count();
  console.log("tab pills with the trial on:", pillsOn);
  expect(pillsOn).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/uat-trial-on-find-players.png` });

  await page.goto("/motion-trial");
  await expect(page.getByRole("heading", { name: "Motion trial" })).toBeVisible();
  await expect(page.getByText("Test site")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/uat-motion-trial-panel.png`, fullPage: true });

  // off for this device: the original screens
  await page.goto("/find-players?way=browse&motion=off");
  await expect(page.getByRole("tab").first()).toBeVisible({ timeout: 20_000 });
  expect(page.url()).not.toContain("motion=");
  expect(await effects(page)).toEqual([]);
  expect(await page.locator(".fx-pill").count()).toBe(0);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/uat-trial-off-find-players.png` });
  await page.reload();
  await expect(page.getByRole("tab").first()).toBeVisible({ timeout: 20_000 });
  expect(await effects(page), "off is remembered on this device").toEqual([]);

  // one effect alone, then back to the site's own setting
  await page.goto("/find-players?way=browse&motion=tabs");
  await expect.poll(() => effects(page)).toEqual(["tabs"]);
  await page.goto("/find-players?way=browse&motion=reset");
  await expect.poll(() => effects(page)).toEqual(NINE);

  // the app's own "app opened" usage ping is the one write a visit makes; it is refused here like the rest
  expect(writes.filter((w) => !w.endsWith("/presence/open")), "the smoke test saved nothing").toEqual([]);
  await ctx.close();

  // production: its own deployed setting, and no device switch. PROD_EXPECT=off checks a production that has
  // not been given the effects (before go-live, or after a rollback); the default expects them on.
  const live = process.env.PROD_EXPECT !== "off";
  const prod = await browser.newContext({ baseURL: PROD, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const pp = await prod.newPage();
  const prodWrites: string[] = [];
  await pp.route("**/api/v1/**", (route) => {
    const r = route.request();
    if (r.method() === "GET") return route.continue();
    prodWrites.push(`${r.method()} ${new URL(r.url()).pathname}`);
    return route.abort();
  });
  await pp.goto(live ? "/login?motion=off" : "/login?motion=on");
  await expect(pp.getByLabel("Email")).toBeVisible({ timeout: 20_000 });
  console.log("production bundle:", await bundle(pp));
  expect(await effects(pp)).toEqual(live ? NINE : []);
  expect(await pp.evaluate(() => localStorage.getItem("oneshort.motion")), "production reads no device choice").toBeNull();
  await pp.screenshot({ path: `${SHOTS}/production-login.png` });
  await pp.goto("/motion-trial");
  await pp.waitForTimeout(1500);
  await expect(pp.getByRole("heading", { name: "Motion trial" })).toHaveCount(0);
  expect(prodWrites.filter((w) => !w.endsWith("/presence/open")), "nothing saved on production").toEqual([]);
  await prod.close();
});
