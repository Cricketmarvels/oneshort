/**
 * Team poll: the captain asks the team which day and time to play; a player is notified, opens the poll from the
 * notification (it pops up on home), answers, and the captain sees the answer and closes the poll.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

async function newUser(request: APIRequestContext, name: string) {
  const email = `${name.split(" ")[0].toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const body = (await r.json()).data;
  const h = { Authorization: `Bearer ${body.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  const id = ((await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id) as string;
  return { email, h, id };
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


const CTX = { baseURL: process.env.BASE_URL, viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true, serviceWorkers: "block" as const };

test("captain creates a poll, a team player answers from the notification, the captain closes it", async ({ browser, request }) => {
  const cap = await newUser(request, "Meera Skipper");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const teamName = `Poll XI ${Date.now() % 100000}`;
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: teamName, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: cap.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const mate = await newUser(request, "Tarun Voter");
  expect((await request.post(`${API}/teams/${teamId}/members`, { headers: cap.h, data: { user_id: mate.id } })).ok()).toBe(true);
  expect((await request.post(`${API}/teams/${teamId}/membership/accept`, { headers: mate.h })).ok()).toBe(true);

  // captain: the poll card on the captain hub leads to the form
  const capCtx = await browser.newContext(CTX);
  const cp = await capCtx.newPage();
  await logIn(cp, cap.email);
  await cp.goto("/");
  await cp.getByRole("tab", { name: "Captain hub", exact: true }).click();
  const card = cp.getByRole("region", { name: "Team poll" });
  await card.scrollIntoViewIfNeeded();
  await cp.screenshot({ path: "e2e/out/poll-1-captain-card.png" });
  await card.getByRole("button", { name: "Create a poll" }).click();
  await cp.waitForURL("**/poll/new");
  await expect(cp.getByRole("group", { name: "Option 1" })).toBeVisible();
  await expect(cp.getByRole("group", { name: "Option 2" })).toBeVisible();
  await cp.getByLabel("Option 2 start time").selectOption("16:00");
  await expect(cp.getByRole("group", { name: "Option 2" })).toContainText("4:00 PM");
  await cp.screenshot({ path: "e2e/out/poll-2-new.png", fullPage: true });
  await cp.getByRole("button", { name: `Send poll to ${teamName}` }).click();

  // it opens on home, ready to share
  await cp.waitForURL(/\/\?poll=[a-f0-9]{24}$/);
  const capSheet = cp.getByRole("dialog", { name: "Team poll" });
  await expect(capSheet.getByRole("heading", { name: "When should we play?" })).toBeVisible();
  await expect(capSheet.getByText("0 of 2 players answered")).toBeVisible();
  await expect(capSheet.getByRole("button", { name: "Share on WhatsApp" })).toBeVisible();
  await expect(capSheet.getByText(/Yet to answer \(2\)/)).toBeVisible();
  await cp.screenshot({ path: "e2e/out/poll-3-captain-sheet.png" });

  // player: told with a notification; tapping it opens the poll as a pop-up on home
  const plCtx = await browser.newContext(CTX);
  const pp = await plCtx.newPage();
  await logIn(pp, mate.email);
  await pp.goto("/");
  await expect(pp.getByRole("button", { name: `Poll: When should we play?, ${teamName}` })).toBeVisible({ timeout: 15_000 });   // also waiting on home
  await pp.getByRole("button", { name: /^Notifications, \d+ unread$/ }).click();
  await pp.getByText(`${teamName}: When should we play?`).click();
  await pp.waitForURL(/\/\?poll=[a-f0-9]{24}$/);
  const sheet = pp.getByRole("dialog", { name: "Team poll" });
  await expect(sheet.getByRole("heading", { name: "When should we play?" })).toBeVisible();
  const options = sheet.getByRole("group", { name: "Options" }).getByRole("checkbox");
  await expect(options).toHaveCount(3);   // two days + "can't make any"
  await expect(sheet.getByRole("button", { name: "Send my answer" })).toBeDisabled();
  await options.nth(1).click();
  await expect(options.nth(1)).toHaveAttribute("aria-checked", "true");
  await pp.screenshot({ path: "e2e/out/poll-4-player-sheet.png" });
  await sheet.getByRole("button", { name: "Send my answer" }).click();
  await expect(sheet.getByRole("button", { name: "Answer sent" })).toBeVisible();
  await expect(sheet.getByText("1 of 2 players answered")).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  await expect(pp).toHaveURL(/\/$/);
  await expect(pp.getByRole("button", { name: `Poll: When should we play?, ${teamName}` })).toHaveCount(0);   // answered: no longer nagging

  // the shared link works too
  const pollId = new URL(cp.url()).searchParams.get("poll")!;
  await pp.goto(`/poll/${pollId}`);
  await expect(pp.getByRole("dialog", { name: "Team poll" }).getByRole("button", { name: "Answer sent" })).toBeVisible();

  // captain sees the answer and closes the poll with a decision
  await cp.reload();
  await expect(capSheet.getByText("1 of 2 players answered")).toBeVisible();
  await expect(capSheet.getByText("Tarun", { exact: true })).toBeVisible();
  await capSheet.getByRole("button", { name: "Close poll" }).click();
  await expect(capSheet.getByRole("radio").nth(1)).toHaveAttribute("aria-checked", "true");   // the leading option is preselected
  await capSheet.getByRole("button", { name: "Close poll" }).click();
  await expect(capSheet.getByText(/^Decided: /)).toBeVisible();
  await expect(capSheet.getByRole("button", { name: "Create the match" })).toBeVisible();
  await cp.screenshot({ path: "e2e/out/poll-5-decided.png" });
  await capCtx.close(); await plCtx.close();
});
