/**
 * Effect 3, button to progress: Send invite → Sending… → Invited, and Accept invitation → Accepting… → Accepted.
 * Same footprint, focus kept, one request however many taps, "Invited" only on the server's word, a failure
 * restores the action and never changes the squad count, and a timeout is checked before a retry is offered.
 */
import { expect, test } from "@playwright/test";

import { API, captainWithMatch, countRequests, freeFor, invitesFor, logIn, matchOf, motion, newUser } from "./helpers";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const INVITE = /\/matches\/[^/]+\/invitations$/;
type Box = { x: number; y: number; width: number; height: number };
/** The same footprint: exactly the same size, in the same place (a pixel of give for the app's own press effect). */
const sameFootprint = (now: Box, before: Box) => { expect([now.width, now.height]).toEqual([before.width, before.height]); expect(Math.abs(now.x - before.x)).toBeLessThanOrEqual(1); expect(Math.abs(now.y - before.y)).toBeLessThanOrEqual(1); };

async function seed(request: Parameters<typeof captainWithMatch>[0]) {
  const c = await captainWithMatch(request, { squad: 10 });
  const veer = await newUser(request, "Veer Bowler", "bowler", c.at);
  await freeFor(request, veer, c.start, c.at);
  return { ...c, veer };
}
const forVeer = async (request: Parameters<typeof captainWithMatch>[0], c: Awaited<ReturnType<typeof seed>>) => (await invitesFor(request, c.cap, c.matchId)).filter((i) => i.player.id === c.veer.id);
const sheet = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: /Invite Veer|Invite sent/ });
const openInvite = async (page: import("@playwright/test").Page, matchId: string) => {
  await page.goto(`/match/${matchId}/players?way=browse`);
  await page.getByRole("list", { name: "Available players" }).getByRole("button", { name: "Invite Veer Bowler" }).click();
  await expect(sheet(page)).toBeVisible();
};

test("Send invite: two taps send one invite; Sending… then Invited in the same button, with focus kept", async ({ page, request }) => {
  const c = await seed(request);
  await motion(page, "button");
  await logIn(page, c.cap.email);
  await openInvite(page, c.matchId);
  const posts = countRequests(page, "POST", INVITE);
  await page.route("**/api/v1/matches/*/invitations", async (r) => { if (r.request().method() === "POST") await wait(900); await r.continue(); });
  const btn = sheet(page).locator("button.fx-pb");
  await expect(btn).toHaveAttribute("data-phase", "idle");
  await expect(btn).toHaveAccessibleName("Send invite");
  await btn.focus();
  await (await btn.elementHandle())!.waitForElementState("stable");
  const before = (await btn.boundingBox())!;
  await btn.dblclick();                                                         // two taps in the same instant
  await expect(btn).toHaveAttribute("data-phase", "busy");
  await expect(btn).toHaveAccessibleName(/Sending…/);
  await expect(btn).toHaveAttribute("aria-busy", "true");
  await expect(btn).toHaveAttribute("aria-disabled", "true");
  await expect(btn).toBeFocused();                                              // not disabled: focus stays
  await expect(btn.getByRole("status")).toHaveText("Sending the invite to Veer");
  await btn.click({ force: true });                                             // a third, impatient tap
  const during = (await btn.boundingBox())!;
  sameFootprint(during, before);
  await expect(sheet(page).getByRole("heading", { name: "Invite Veer to play?" })).toBeVisible();   // nothing claims success yet
  await expect(btn).toHaveAttribute("data-phase", "done");
  await expect(btn).toHaveAccessibleName(/Invited/);
  await expect(btn).toBeFocused();
  sameFootprint((await btn.boundingBox())!, before);
  await expect(page.getByRole("dialog", { name: "Invite sent" })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("link", { name: "Message Veer" })).toBeVisible();
  expect(posts()).toBe(1);
  expect((await forVeer(request, c)).length).toBe(1);
  expect((await matchOf(request, c.cap, c.matchId)).composition.confirmed_total).toBe(10);          // an invite is not a place
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("list", { name: "Available players" }).getByText("Invited", { exact: true })).toBeVisible();
});

test("a failed invite puts the action back, says why, and changes nothing; trying again works", async ({ page, request }) => {
  const c = await seed(request);
  await motion(page, "button");
  await logIn(page, c.cap.email);
  await openInvite(page, c.matchId);
  let fail = true;
  await page.route("**/api/v1/matches/*/invitations", async (r) => { if (r.request().method() === "POST" && fail) { await wait(300); await r.abort("failed"); } else await r.continue(); });
  const btn = sheet(page).locator("button.fx-pb");
  await btn.focus();
  await btn.click();
  await expect(btn).toHaveAttribute("data-phase", "busy");
  await expect(btn).toHaveAttribute("data-phase", "idle");
  await expect(btn).toHaveAccessibleName("Send invite");
  await expect(btn).toBeFocused();
  await expect(btn).not.toHaveAttribute("aria-disabled", "true");
  await expect(sheet(page).getByRole("alert")).toContainText("offline");
  expect((await forVeer(request, c)).length).toBe(0);
  expect((await matchOf(request, c.cap, c.matchId)).composition.confirmed_total).toBe(10);
  fail = false;
  await btn.click();
  await expect(btn).toHaveAttribute("data-phase", "done");
  expect((await forVeer(request, c)).length).toBe(1);
  expect((await matchOf(request, c.cap, c.matchId)).composition.confirmed_total).toBe(10);
});

test("a timeout is checked with the server before a retry is offered, so one tap is never two invites", async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-360", "waits out the app's 20-second limit: once is enough");
  test.setTimeout(120_000);
  const c = await seed(request);
  await motion(page, "button");
  await logIn(page, c.cap.email);
  await openInvite(page, c.matchId);
  const posts = countRequests(page, "POST", INVITE);
  // the server receives and acts on the invite, but its answer never reaches the phone
  await page.route("**/api/v1/matches/*/invitations", async (r) => { if (r.request().method() === "POST") { await r.fetch(); await wait(60_000).catch(() => undefined); } else await r.continue(); });
  const btn = sheet(page).locator("button.fx-pb");
  await btn.click();
  await expect(btn).toHaveAttribute("data-phase", "busy");
  await expect(btn).toHaveAttribute("data-phase", "done", { timeout: 40_000 });     // found on the server: no retry needed
  await expect(btn).toHaveAccessibleName(/Invited/);
  expect(posts()).toBe(1);
  expect((await forVeer(request, c)).length).toBe(1);
});

test("Accept invitation: one answer however many taps, Accepting… then Accepted; a failure restores the button", async ({ page, request }) => {
  const c = await seed(request);
  const inv = await request.post(`${API}/matches/${c.matchId}/invitations`, { headers: c.cap.h, data: { invites: [{ player_id: c.veer.id, proposed_role: "bowler" }] } });
  expect(inv.ok(), await inv.text()).toBe(true);
  await motion(page, "button");
  await logIn(page, c.veer.email);
  await page.goto(`/match/${c.matchId}`);
  const card = page.getByRole("region", { name: "Can you play?" });
  const btn = card.locator("button.fx-pb");
  await expect(btn).toHaveAccessibleName("Accept invitation");
  const posts = countRequests(page, "POST", /\/invitations\/[^/]+\/accept$/);

  // first, a failure
  let fail = true;
  await page.route("**/api/v1/invitations/*/accept", async (r) => { if (fail) { await wait(300); await r.abort("failed"); } else { await wait(800); await r.continue(); } });
  await btn.focus();
  await btn.click();
  await expect(btn).toHaveAttribute("data-phase", "busy");
  await expect(btn).toHaveAccessibleName(/Accepting…/);
  await expect(btn).toHaveAttribute("data-phase", "idle");
  await expect(btn).toHaveAccessibleName("Accept invitation");
  await expect(btn).toBeFocused();
  await expect(card.getByRole("button", { name: "Decline" })).toBeEnabled();
  expect((await forVeer(request, c))[0]!.invitation_status).toBe("pending");

  // then it works
  fail = false;
  const sent = posts();
  await (await btn.elementHandle())!.waitForElementState("stable");
  const before = (await btn.boundingBox())!;
  await btn.dblclick();
  await expect(btn).toHaveAttribute("data-phase", "busy");
  sameFootprint((await btn.boundingBox())!, before);
  await expect(card.getByRole("button", { name: "Decline" })).toBeDisabled();
  await expect.poll(async () => (await forVeer(request, c))[0]!.invitation_status).toBe("accepted");
  await expect(page.getByText("You're in. The captain confirms your spot")).toBeVisible();
  expect(posts() - sent).toBe(1);
  expect((await matchOf(request, c.cap, c.matchId)).composition.confirmed_total).toBe(10);   // accepted is not yet confirmed
});
