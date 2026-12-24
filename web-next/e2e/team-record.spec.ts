/**
 * Captain flow for a team's record: home asks once to finish the team profile (won / lost / tie / no result),
 * the team page draws the record as a chart, and after a match ends home asks how it went, then offers the fee
 * split. Isolated e2e stack only: E2E_STACK=1 BASE_URL=http://127.0.0.1:4174.
 */
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";
const BACKEND = new URL("../../backend", import.meta.url).pathname;

/** Moves a match into the past on the test database (the API rightly refuses to create one there). */
function endMatch(id: string) {
  const py = `from datetime import datetime, timedelta, timezone as tz
from bson import ObjectId
from pymongo import MongoClient
from app.core.config import get_settings
db = MongoClient(get_settings().mongodb_uri)["cricket_e2e"]
end = datetime.now(tz.utc) - timedelta(hours=2)
db.matches.update_one({"_id": ObjectId("${id}")}, {"$set": {"start_at": end - timedelta(hours=3), "end_at": end, "match_status": "recruiting"}})`;
  execFileSync("uv", ["run", "-q", "python", "-c", py], { cwd: BACKEND });
}

async function dismissOver(page: Page) {
  const later = page.getByRole("dialog", { name: "Find your rating out of 10" }).getByRole("button", { name: "Later" });
  if (await later.waitFor({ state: "visible", timeout: 2_500 }).then(() => true, () => false)) await later.click();
}

test("captain fills the team record, sees the chart, and records a result after the match", async ({ page, request }) => {
  const email = `cap${Date.now()}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: "Sameer Khan", date_of_birth: "1992-03-10", email, password: PW, confirm_password: PW, playing_roles: ["batsman"], home_area: { city: "Noida", locality: "Sector 50", lat: 28.57, lng: 77.36 } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  expect((await request.post(`${API}/captains/me/enable`, { headers: h })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: h, data: { team_name: "SFCC", location: { lat: 28.57, lng: 77.36 }, area: "Sector 50", city: "Noida", category: "friendly", looking_for_opponents: true, preferred_formats: [], description: null, cricheroes_team_url: null } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/");
  await page.getByRole("tab", { name: "Captain hub" }).click();

  // 1) pop-up: finish SFCC's team profile
  const prof = page.getByRole("dialog", { name: "Finish SFCC's team profile" });
  await expect(prof).toBeVisible({ timeout: 10_000 });
  await prof.getByLabel("Won", { exact: true }).fill("12");
  await prof.getByLabel("Lost", { exact: true }).fill("6");
  await prof.getByRole("button", { name: "More Tie / Draw" }).click();
  await prof.getByRole("button", { name: "More No result" }).click();
  await expect(prof.getByText("20", { exact: true })).toBeVisible();      // played adds up by itself
  await page.screenshot({ path: "e2e/out/team-record-1-popup.png" });
  await prof.getByRole("button", { name: "Save team record" }).click();
  await expect(prof).toHaveCount(0);

  // 2) team page, Results: win rate, one bar, and the numbers in words
  await page.goto(`/team/${teamId}?tab=results`);
  const sec = page.getByRole("region", { name: "Team record" });
  await expect(sec.getByRole("img", { name: /20 played: 12 won, 6 lost, 1 tied or drawn, 1 no result/ })).toBeVisible({ timeout: 10_000 });
  await expect(sec).toContainText("63%");        // 12 of 19 with a result
  await expect(sec).toContainText("Win rate counts matches with a result: 12 won out of 19.");
  await expect(sec).toContainText("1 tie or draw · 1 no result");
  await page.waitForTimeout(900);
  await page.screenshot({ path: "e2e/out/team-record-2-chart.png" });

  // 3) a match ends: home asks for the result, then offers the fee split
  const v = (await (await request.get(`${API}/venues`, { headers: h, params: { q: "Sector" } })).json()).data[0];
  const start = new Date(Date.now() + 3 * 86_400_000);
  const m = await request.post(`${API}/matches`, { headers: h, data: {
    team_id: teamId, title: "Sunday T20 v Riverside", description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;
  endMatch(matchId);

  await page.goto("/");
  await dismissOver(page);
  const ask = page.getByRole("dialog", { name: "Add the match result" });
  await expect(ask).toBeVisible({ timeout: 10_000 });
  await expect(ask).toContainText("How did SFCC do?");
  await page.screenshot({ path: "e2e/out/team-record-3-result.png" });
  await ask.getByRole("button", { name: "Won" }).click();
  const fee = page.getByRole("dialog", { name: "Split the match fee" });
  await expect(fee).toBeVisible({ timeout: 10_000 });
  await expect(fee).toContainText("Result saved: Won");
  await page.waitForTimeout(600);
  await page.screenshot({ path: "e2e/out/team-record-4-fee.png" });
  await fee.getByRole("button", { name: "Split the fee" }).click();
  await expect(page).toHaveURL(new RegExp(`/fee\\?ledger=${matchId}`));

  // the win is on the record: 13 won of 21
  await page.goto(`/team/${teamId}?tab=results`);
  await expect(page.getByRole("region", { name: "Team record" }).getByRole("img", { name: /21 played: 13 won/ })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("region", { name: "Recent form" })).toContainText("W");
  // where the numbers come from: 20 typed in by the captain, 1 recorded here, counted once each
  const history = page.getByRole("region", { name: "Team record" });
  await expect(history).toContainText(/Before OneShort\s*20/);
  await expect(history).toContainText(/On OneShort\s*1/);

  // team profile: no "Open to challenges", the team's name on the banner, and one strip of figures that work
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(page.getByText(/Open to challenges/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "SFCC", level: 2 })).toBeVisible();
  await expect(page.getByRole("group", { name: "21 matches, 13 wins, 65% win rate" })).toBeVisible();      // 13 of 20 with a result
  await expect(page.getByRole("tab", { name: "Players (1)" })).toBeVisible();
  await expect(page.getByText(/New rating|Not rated/i)).toHaveCount(0);     // a team with no rating shows no rating at all
  await page.screenshot({ path: "e2e/out/team-profile-1-header.png" });
  // "See results" opens Results, which lists the match that was just recorded
  await page.getByRole("button", { name: "See results" }).click();
  await expect(page.getByRole("tab", { name: "Results" })).toHaveAttribute("aria-selected", "true");
  const lastCard = page.getByRole("list", { name: "Results" }).getByRole("button", { name: /Sunday T20 v Riverside.*Won/ });
  await expect(lastCard).toBeVisible();
  await expect(page.getByText("No verified results yet")).toHaveCount(0);
  await page.waitForTimeout(700);
  await page.screenshot({ path: "e2e/out/team-profile-2-results.png" });
  // the Players tab (it is no longer called Roster or Team players)
  await page.getByRole("tab", { name: "Players (1)" }).click();
  await expect(page.getByRole("tab", { name: "Players (1)" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: /Roster/ })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Players" }).getByText("Sameer Khan")).toBeVisible();
  // the last match card opens that match; the edit form no longer offers "open to challenges"
  await page.getByRole("tab", { name: "Results" }).click();
  await lastCard.click();
  await expect(page).toHaveURL(new RegExp(`/match/${matchId}$`));
  await page.goBack();
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("button", { name: "Edit team" }).click();
  const edit = page.getByRole("dialog", { name: "Edit team" });
  await expect(edit.getByLabel("Team name")).toBeVisible();
  await expect(edit.getByText(/challenges/i)).toHaveCount(0);
  await page.screenshot({ path: "e2e/out/team-profile-3-edit.png" });
  await page.goto(`/team/${teamId}`);
  // nothing more to ask
  await page.goto("/");
  await page.waitForTimeout(1500);
  await expect(page.getByRole("dialog", { name: "Add the match result" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: /team profile/ })).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
