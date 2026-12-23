/**
 * Set availability: Today is offered, sharing works for a player whose profile has a city but no map point (every
 * production profile looked like that, so sharing failed for everyone), and the WhatsApp contact yes/no saves.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const BACKEND = new URL("../../backend", import.meta.url).pathname;

/** Make the profile look like production ones: a city, no map point. */
function dropPin(email: string) {
  const py = `from pymongo import MongoClient
from app.core.config import get_settings
db = MongoClient(get_settings().mongodb_uri)["cricket_e2e"]
u = db.users.find_one({"email": "${email}"})
db.player_profiles.update_one({"user_id": u["_id"]}, {"$unset": {"home_location": ""}, "$set": {"city": "Noida"}})`;
  execFileSync("uv", ["run", "-q", "python", "-c", py], { cwd: BACKEND });
}

test("player picks Today or Tomorrow, shares without a map pin, and says yes to WhatsApp contact", async ({ page, request }) => {
  const email = `avail${Date.now()}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: "Kabir Avail", date_of_birth: "1995-03-03", email, password: PW, confirm_password: PW, playing_roles: ["bowler"], home_area: { city: "Noida", locality: "Sector 62", lat: 28.62, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  dropPin(email);

  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: "Later" }).click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/availability");
  await expect(page.getByRole("heading", { name: "When can you play?" })).toBeVisible();

  const istHour = new Date(Date.now() + 5.5 * 3600_000).getUTCHours();
  const today = page.getByRole("radio", { name: /^Today, / });
  if (istHour <= 22) {
    await expect(today).toBeVisible();
    await expect(today).toHaveAttribute("aria-checked", "true"); // today is the default while there's time left
    // Start times that have already gone by aren't offered.
    const firstStart = await page.getByLabel("From").locator("option").first().getAttribute("value");
    expect(Number(firstStart!.slice(0, 2))).toBeGreaterThanOrEqual(Math.max(5, istHour));
  } else {
    await expect(today).toHaveCount(0);
  }
  await page.screenshot({ path: "e2e/out/avail-1-today.png" });

  await page.getByRole("radio", { name: /^Tomorrow, / }).click();
  await page.getByRole("button", { name: "Share availability" }).click();
  await expect(page.getByText("Shared. Captains nearby can now see you.")).toBeVisible();
  await expect(page.getByText(/Your slots · 1/)).toBeVisible();

  const wa = page.getByRole("tablist", { name: "WhatsApp contact" });
  await expect(wa.getByRole("tab", { name: "No" })).toHaveAttribute("aria-selected", "true"); // nobody is contactable by default
  await wa.getByRole("tab", { name: "Yes" }).click();
  await expect(page.getByText("Captains looking for players can now message you on WhatsApp.")).toBeVisible();
  await expect(page.getByText("Add your mobile number so WhatsApp can reach you.")).toBeVisible(); // email sign-up: no number yet
  const me = (await (await request.get(`${API}/users/me`, { headers: h })).json()).data;
  expect(me.notification_prefs.whatsapp_contact).toBe(true);
  await page.getByText("Get contacted on WhatsApp?").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "e2e/out/avail-2-shared-whatsapp.png" });

  await wa.getByRole("tab", { name: "No" }).click();
  await expect(page.getByText(/Captains won't see a WhatsApp button for you/)).toBeVisible();
});
