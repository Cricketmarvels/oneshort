/**
 * Team page → "Invite by link": the captain gets one link for the team; a signed-out visitor sees the team and is
 * asked to sign up; a signed-in player joins with one tap. Also: the create-team form says the home ground is
 * required. Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const CTX = { baseURL: process.env.BASE_URL, viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true };

async function newUser(request: APIRequestContext, name: string) {
  const email = `${name.split(" ")[0].toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  return { email, h, id: (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id as string };
}

async function logIn(page: Page, email: string) {
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: "Later" }).click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

test("captain shares the team link; a visitor sees the team, a player joins with one tap", async ({ browser, request }) => {
  const cap = await newUser(request, "Leela Captain");
  const mate = await newUser(request, "Omar Joiner");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const teamName = `Link XI ${Date.now() % 100000}`;
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: teamName, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;

  // Captain: Team players → Invite by link. No mobile-number field any more.
  const capCtx = await browser.newContext(CTX);
  const page = await capCtx.newPage();
  await logIn(page, cap.email);
  await page.goto(`/team/${teamId}`);
  await page.getByRole("tab", { name: /^Players/ }).click();
  await page.getByRole("button", { name: "Invite players" }).click();
  const sheet = page.getByRole("dialog", { name: "Invite players" });
  await expect(sheet).toContainText("Anyone who opens it joins the team straight away");   // says what the link really does
  const box = sheet.getByRole("group", { name: "Team invite link" });
  await expect(box).toContainText(/\/t\/[A-Za-z0-9]{10}/);
  await expect(box).toContainText("Nobody has joined with this link yet.");
  await expect(sheet.getByLabel("Mobile number")).toHaveCount(0);
  expect(decodeURIComponent((await sheet.getByRole("link", { name: "Share on WhatsApp" }).getAttribute("href"))!)).toMatch(/\/t\/[A-Za-z0-9]{10}$/);
  await expect(sheet.getByRole("button", { name: "Copy invite link" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Turn off invite link" })).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "e2e/out/team-link-1-sheet.png" });
  const path = (await box.innerText()).match(/\/t\/[A-Za-z0-9]{10}/)![0];

  // Signed-out visitor: sees the team and is asked to sign up; sign-up will come back here.
  const anonCtx = await browser.newContext(CTX);
  const anon = await anonCtx.newPage();
  await anon.goto(path);
  await expect(anon.getByRole("heading", { name: teamName })).toBeVisible();
  await expect(anon.getByText("Captain Leela Captain")).toBeVisible();
  await expect(anon.getByRole("button", { name: "Create an account to join" })).toBeVisible();
  await anon.screenshot({ path: "e2e/out/team-link-2-visitor.png" });
  await anon.getByRole("button", { name: "I already have an account" }).click();
  await anon.getByLabel("Email").fill(mate.email);
  await anon.getByLabel("Password").fill(PW);
  await anon.getByRole("button", { name: "Log in" }).click();
  await anon.waitForURL(new RegExp(`${path}$`));   // back on the team link after logging in

  // The player joins with one tap and opens the team.
  await anon.getByRole("button", { name: `Join ${teamName}` }).click();
  await expect(anon.getByRole("status")).toContainText(`You have joined ${teamName}. The captain has been told.`);
  await anon.screenshot({ path: "e2e/out/team-link-3-joined.png" });
  await anon.getByRole("button", { name: "Open the team" }).click();
  await anon.waitForURL(new RegExp(`/team/${teamId}$`));
  const members = (await (await request.get(`${API}/teams/${teamId}/members`, { headers: cap.h })).json()).data as Array<{ user: { id: string }; status: string }>;
  expect(members.some((m) => m.user.id === mate.id && m.status === "active")).toBe(true);

  // A link that does not exist says so.
  await anon.goto("/t/nosuchcode99");
  await expect(anon.getByRole("heading", { name: "This team link does not work" })).toBeVisible();
  await capCtx.close(); await anonCtx.close();
});

test("create team: the home ground is marked required and the form says what is missing", async ({ browser, request }) => {
  const cap = await newUser(request, "Farah Founder");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const ctx = await browser.newContext({ ...CTX, permissions: [] });   // location not allowed
  const page = await ctx.newPage();
  await logIn(page, cap.email);
  await page.goto("/team/new");
  await expect(page.getByText("Required", { exact: true })).toBeVisible();
  await page.getByLabel("Team name").fill("No Ground XI");
  await expect(page.getByRole("button", { name: "Create team" })).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "To create the team, add:" })).toContainText(/your location/);
  await expect(page.getByRole("status").filter({ hasText: "To create the team, add:" })).toContainText("area");
  await page.screenshot({ path: "e2e/out/team-new-required.png" });
  await ctx.close();
});
