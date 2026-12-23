/**
 * Add my WhatsApp number from the home page: a new player sees the card, types a number, enters the texted code
 * (shown on screen on a test site), and the card goes away once the number is confirmed.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174 (needs PHONE_CONFIRM_TEST_MODE=true).
 */
import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
// the service worker answers /auth/options itself, which would hide it from the stand-in answers below
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

test("new player adds and confirms a WhatsApp number from home", async ({ page, request }) => {
  const stamp = Date.now().toString();
  const email = `phone${stamp}@example.in`;
  const number = `98${stamp.slice(-8)}`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: "Phone Tester", date_of_birth: "1995-06-15", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: null, lat: 28.54, lng: 77.38 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/");

  const card = page.getByRole("button", { name: "Add your WhatsApp number" });
  await expect(card).toBeVisible();
  await card.click();
  await expect(page).toHaveURL(/\/add-phone$/);

  // a number that is too short is refused before anything is sent
  await page.getByRole("textbox", { name: "WhatsApp number" }).fill("12345");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("alert")).toContainText("valid mobile number");

  await page.getByRole("textbox", { name: "WhatsApp number" }).fill(number);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByText(`number ending ${number.slice(-4)}`)).toBeVisible();
  const hint = await page.locator("#phone-code-hint").innerText();
  const code = /(\d{6})/.exec(hint)![1];
  expect((await (await request.get(`${API}/users/me`, { headers: h })).json()).data.mobile_number).toBeNull();   // not saved before the code

  await page.getByLabel("6-digit code").fill(code === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "Confirm number" }).click();
  await expect(page.getByRole("alert")).toContainText("Incorrect");
  await page.getByLabel("6-digit code").fill(code);
  await page.getByRole("button", { name: "Confirm number" }).click();
  await expect(page.getByRole("status")).toContainText("Your number is confirmed");

  const me = (await (await request.get(`${API}/users/me`, { headers: h })).json()).data;
  expect(me.mobile_number).toBe(`+91${number}`);
  expect(me.phone_verified).toBe(true);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add your WhatsApp number" })).toHaveCount(0);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
});

test("where the site confirms by WhatsApp message: get a code, open WhatsApp, and the page updates by itself", async ({ page, request }) => {
  const stamp = Date.now().toString();
  const email = `phonemsg${stamp}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: "Message Tester", date_of_birth: "1995-06-15", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: null, lat: 28.54, lng: 77.38 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });

  // this site confirms by message (answers are stand-ins: the real path needs Meta's signed webhook)
  let state = "waiting", confirmed = false;
  await page.route("**/api/v1/auth/options", async (route) => { const res = await route.fetch(); const j = await res.json(); j.data.phone_confirm = "message"; await route.fulfill({ response: res, json: j }); });
  await page.route("**/api/v1/auth/phone/message/start", (route) => route.fulfill({ json: { data: { code: "OS-4K7Q2M", link: "https://wa.me/919300000000?text=Confirm%20my%20OneShort%20number.%20Code%3A%20OS-4K7Q2M", expires_in: 900 } } }));
  await page.route("**/api/v1/auth/phone/message/status", (route) => { if (state === "confirmed") confirmed = true; return route.fulfill({ json: { data: { state, number_last4: state === "confirmed" ? "3210" : null } } }); });
  await page.route("**/api/v1/users/me", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch(); const j = await res.json();
    if (confirmed) { j.data.mobile_number = "+919876543210"; j.data.phone_verified = true; }
    await route.fulfill({ response: res, json: j });
  });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/add-phone");

  await expect(page.getByRole("textbox", { name: "WhatsApp number" })).toHaveCount(0);   // nothing to type
  await page.getByRole("button", { name: "Confirm on WhatsApp" }).click();
  await expect(page.getByLabel("Your code is OS-4K7Q2M")).toBeVisible();
  const open = page.getByRole("link", { name: "Open WhatsApp and send" });
  await expect(open).toHaveAttribute("href", /^https:\/\/wa\.me\/919300000000\?text=.*OS-4K7Q2M$/);
  await expect(page.getByRole("status")).toContainText("Waiting for your message");
  expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: "e2e/out/add-phone-message.png" });

  state = "confirmed";   // the message arrived
  await expect(page.getByRole("heading", { name: "Number confirmed" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("+919876543210")).toBeVisible();
});

test("the WhatsApp number is required: marked on the home card, listed first in the profile, and offered in the profile form", async ({ page, request }) => {
  const stamp = Date.now().toString();
  const email = `phonereq${stamp}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: "Required Tester", date_of_birth: "1995-06-15", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: null, lat: 28.54, lng: 77.38 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/");

  // home: the card is first, marked Required
  const card = page.getByRole("button", { name: "Add your WhatsApp number" });
  await expect(card).toContainText("Required");
  await expect(card).toContainText("Needed to complete your profile");
  const first = page.getByRole("link", { name: /^Find a player:/ }).first();
  expect((await card.boundingBox())!.y).toBeLessThan((await first.boundingBox())!.y);
  await page.screenshot({ path: "e2e/out/add-phone-required-home.png" });
  // the profile card counts it, first in what is still to add
  await expect(page.getByRole("button", { name: "Build your player card" })).toContainText("Still to add: WhatsApp number");

  // profile form: the number sits at the top of "About you" with a button to add it
  await page.goto("/profile");
  const row = page.getByRole("group", { name: "WhatsApp number" });
  await expect(row).toContainText("Required");
  await expect(row).toContainText("Not added yet");
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: "e2e/out/add-phone-required-profile.png" });
  await row.getByRole("button", { name: "Add number" }).click();
  await expect(page).toHaveURL(/\/add-phone$/);
});
