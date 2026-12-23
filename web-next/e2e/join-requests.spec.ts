/**
 * Captain's home: a player asks to join a match (or the team); a card appears with Approve and Reject; approving
 * a match request puts the player in the squad and the team; the card then disappears.
 * Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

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
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/, "New rating questions"]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: "Later" }).click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

test("captain approves a match request and rejects a team request from home; the cards go away", async ({ page, request }) => {
  const cap = await newUser(request, "Rhea Runpaisa");
  const p = await newUser(request, "Kabir Keen");
  const q = await newUser(request, "Tara Teamonly");
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const teamName = `Ask XI ${Date.now() % 100000}`;
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: teamName, location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  const start = new Date(Date.now() + 3 * 86_400_000);
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: { team_id: teamId, title: "Sunday season match", venue: { name: "Sector 50 Ground", address: "Sector 50", area: "Sector 50", city: "Noida" }, location: { lat: 28.57, lng: 77.36 }, start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), format: "T20", category: "friendly", squad_capacity: 11, required_roles: {}, estimated_expenses_paise: 400000, captain_plays: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;
  if ((await m.json()).data.status === "draft") {
    const pub = await request.post(`${API}/matches/${matchId}/transition`, { headers: cap.h, data: { to: "published" } });
    expect(pub.ok(), await pub.text()).toBe(true);
  }
  const jr = await request.post(`${API}/matches/${matchId}/join-requests`, { headers: p.h, data: {} });
  expect(jr.ok(), await jr.text()).toBe(true);
  expect((await request.post(`${API}/teams/${teamId}/join-requests`, { headers: q.h })).ok()).toBe(true);

  await logIn(page, cap.email);
  await page.goto("/");
  const list = page.getByRole("region", { name: "Join requests" });
  const kabir = list.getByRole("group", { name: "Request from Kabir Keen" });
  const tara = list.getByRole("group", { name: "Request from Tara Teamonly" });
  await expect(kabir).toBeVisible({ timeout: 15_000 });
  await expect(kabir).toContainText("wants to join your squad");
  await expect(kabir).toContainText("Sunday season match");
  await expect(kabir).toContainText(`Approve adds Kabir to this match and to ${teamName}.`);
  await expect(tara).toContainText("wants to join your team");
  await kabir.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "e2e/out/join-requests-1-cards.png" });

  await kabir.getByRole("button", { name: "Approve" }).click();
  await expect(kabir.getByRole("status")).toContainText(`Kabir is in the squad and in ${teamName}.`);
  await page.screenshot({ path: "e2e/out/join-requests-2-approved.png" });
  await expect(kabir).toHaveCount(0, { timeout: 5_000 });

  await tara.getByRole("button", { name: "Reject" }).click();
  await expect(tara.getByRole("status")).toContainText("Request from Tara rejected.");
  await expect(list).toHaveCount(0, { timeout: 5_000 });   // nothing left: the section goes too

  const roster = (await (await request.get(`${API}/matches/${matchId}/roster`, { headers: cap.h })).json()).data;
  expect(roster.active.map((e: { player: { id: string } }) => e.player.id)).toContain(p.id);
  const members = (await (await request.get(`${API}/teams/${teamId}/members`, { headers: cap.h })).json()).data as Array<{ user: { id: string }; status: string }>;
  expect(members.find((x) => x.user.id === p.id)?.status).toBe("active");
  expect(members.find((x) => x.user.id === q.id)?.status).not.toBe("active");

  // after a reload, still gone
  await page.reload();
  await expect(page.getByRole("region", { name: "Join requests" })).toHaveCount(0);
});
