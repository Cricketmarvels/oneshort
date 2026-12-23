/**
 * OneShort UAT regression. Read-only: signs in as the guest and looks at each main screen. It never taps anything
 * that saves (no share, no pay, no join), so it can run after every UAT deploy without touching UAT data.
 *
 * Each screen is checked twice: (1) it works — the right heading and key controls are there, no error message;
 * (2) it looks like the baseline the owner approved (toHaveScreenshot). Parts that change by themselves
 * (dates, counts, lists of games) are masked so only real design changes show up.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

const EMAIL = process.env.UAT_EMAIL ?? "";
const PASSWORD = process.env.UAT_PASSWORD ?? "";
test.skip(!EMAIL || !PASSWORD, "run through scripts/uat-regression.sh (it supplies the guest sign-in)");

/** Pop-ups that may appear for the guest on any visit: put them off so they don't block a screen. */
async function putOffPopups(page: Page) {
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/, /How did .* do\?/]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, async () => {
      const later = d.getByRole("button", { name: /Later|Not now|Close/ }).first();
      if (await later.isVisible()) await later.click();
      else await page.keyboard.press("Escape");
    });
  }
}

async function signIn(page: Page) {
  await putOffPopups(page);
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** Wait until the screen has finished loading: no skeletons, no spinners. */
async function settled(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  // loading placeholders carry the "skeleton" class; a screenshot taken while they show is not the real screen
  await expect(page.locator(".skeleton, .animate-pulse")).toHaveCount(0, { timeout: 30_000 }).catch(() => undefined);
  await expect(page.locator(".animate-spin")).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined);
}

async function noErrors(page: Page) {
  await expect(page.getByText(/Something went wrong|Couldn't load|Failed to fetch|Internal Server Error/i)).toHaveCount(0);
}

/** Compare the visible screen with the approved baseline, hiding what changes on its own. */
async function looksRight(page: Page, name: string, mask: Locator[] = []) {
  await settled(page);
  await expect(page).toHaveScreenshot(`${name}.png`, {
    // Masked everywhere: dates and counts, and the greeting (morning / afternoon / evening).
    mask: [page.locator("time, .tabular, [data-testid=bell-count]"), page.getByText(/^Good (morning|afternoon|evening|night)/i), ...mask],
    maskColor: "#d9cfc0",
  });
}

// A tab with unread items is named "1 unread notifications Me", so match the label at the end, not exactly.
const tab = (page: Page, name: string) => page.getByRole("navigation").getByRole("link", { name: new RegExp(`(^|\\s)${name}$`) });

test("API is up and healthy", async ({ request }) => {
  const r = await request.get("/health/ready");
  expect(r.ok()).toBe(true);
  expect(await r.json()).toMatchObject({ status: "ok", database: "ok" });
});

test("signed out: opening screen and log in", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await expect(page.getByRole("button", { name: /Open the app/ }).or(page.getByRole("link", { name: /Open the app/ })).first()).toBeVisible();
  await expect(page.getByText("I already have an account")).toBeVisible();
  await expect(page.getByText(/^install_/i)).toHaveCount(0); // an icon name showing as text = a missing icon
  await noErrors(page);
  await page.waitForTimeout(2500);   // the opening screen slides in over about two seconds
  await looksRight(page, "01-opening");
  await page.goto("/login");
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await looksRight(page, "02-login");
});

test("a fee link opens the fee page after signing in", async ({ page }) => {
  await putOffPopups(page);
  await page.goto("/fee?ledger=000000000000000000000000");
  await page.waitForURL(/\/(login|welcome)|\/$/);
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(/\/fee\?ledger=/, { timeout: 30_000 });
});

test("signed in: every main screen works and looks right", async ({ page }) => {
  test.setTimeout(180_000);   // eleven screens on a remote site do not fit in the default minute
  await signIn(page);

  // Home
  await settled(page);
  await expect(page.getByRole("button", { name: /^Notifications/ }).or(page.getByRole("link", { name: /^Notifications/ })).first()).toBeVisible();
  await noErrors(page);
  await looksRight(page, "03-home", [page.locator("main section").filter({ hasText: /Games near you/ })]);

  // Bottom tabs (a player has no Teams tab; it's checked when the account has one)
  for (const [label, heading, shot] of [
    ["Matches", "Matches", "04-matches"],
    ["Teams", "Teams", "05-teams"],
    ["Leaderboard", "Rankings", "06-leaderboard"],
    ["Money", null, "07-money"],
    ["Me", "You", "08-me"],
  ] as const) {
    if (label === "Teams" && !(await tab(page, label).count())) continue;
    await tab(page, label).click();
    if (heading) await expect(page.getByRole("heading", { name: heading, exact: true }).first()).toBeVisible();
    // Money has no heading of its own to wait for: wait for its summary card, not the loading placeholders
    if (label === "Money") await expect(page.getByRole("region", { name: /^(You owe|Still to collect)$/ })).toBeVisible({ timeout: 15_000 });
    await noErrors(page);
    await looksRight(page, shot, [page.locator("main ul, main ol")]);
  }

  // Notifications (bell) — list masked, layout checked.
  await page.goto("/notifications");
  await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
  await noErrors(page);
  await looksRight(page, "09-notifications", [page.locator("main ul, main ol")]);

  // Set availability: Today, sharing controls and the WhatsApp yes/no are all there (nothing is saved).
  await page.goto("/availability");
  await expect(page.getByRole("heading", { name: "When can you play?" })).toBeVisible();
  const istHour = new Date(Date.now() + 5.5 * 3600_000).getUTCHours();
  if (istHour <= 22) await expect(page.getByRole("radio", { name: /^Today, / })).toBeVisible();
  await expect(page.getByRole("button", { name: /Share availability|Mark as not free/ })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "WhatsApp contact" })).toBeVisible();
  await noErrors(page);
  await looksRight(page, "10-availability", [page.getByRole("radiogroup", { name: "Day" }), page.locator("select")]);

  // Change password form opens (not submitted).
  await page.goto("/change-password");
  await expect(page.getByLabel(/Current password/i)).toBeVisible();
  await looksRight(page, "11-change-password");
});
