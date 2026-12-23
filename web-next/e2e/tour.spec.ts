/**
 * Phone tour: every screen at 360 px wide (the narrowest common Android width). Each page must render without a
 * page error, without sideways scrolling, and without falling back to the "being rebuilt" screen.
 * Screenshots land in e2e/out/tour/. Demo passwords come from .data/demo-logins.txt and are never printed.
 */
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:4173";
const creds = (role: string) => {
  const line = readFileSync(new URL("../../.data/demo-logins.txt", import.meta.url), "utf8").split("\n").find((l) => l.startsWith(role + " ")) ?? "";
  const [, email, password] = line.trim().split(/\s+/);
  // the separate test copy has its own test password, not the demo one
  return { email, password: process.env.E2E_STACK ? "E2ePlayr2026!" : password };
};

test.use({ viewport: { width: 360, height: 780 }, baseURL: BASE, isMobile: true, hasTouch: true });

async function signIn(page: Page, role: string) {
  const { email, password } = creds(role);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/($|agreement|register)/, { timeout: 15_000 });
  const agree = page.getByRole("switch", { name: "I agree to the Platform User Agreement" });
  if (await agree.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) {
    await agree.click();
    await page.getByRole("switch", { name: "I consent under the Privacy Notice" }).click();
    await page.getByRole("button", { name: "Accept and continue" }).click();
  }
}

/** A separate API session, only to look up real ids for detail pages. */
async function ids(request: APIRequestContext, role: string) {
  const { email, password } = creds(role);
  const t = await (await request.post(`${BASE}/api/v1/auth/login`, { data: { email, password } })).json();
  const h = { Authorization: `Bearer ${(t.data ?? t).access_token}` };
  const get = async (p: string) => { const r = await request.get(`${BASE}/api/v1${p}`, { headers: h }); return r.ok() ? (await r.json()).data : null; };
  const me = await get("/users/me");
  const matches = (await get("/matches?when=upcoming")) ?? (await get("/matches?when=past")) ?? [];
  const teams = (await get("/teams?scope=member")) ?? [];
  const fixtures = (await get("/fixtures?when=past")) ?? (await get("/fixtures?when=upcoming")) ?? [];
  const challenges = (await get("/challenges?box=all")) ?? [];
  return { me: me?.id as string | undefined, match: matches[0]?.id as string | undefined, team: teams[0]?.id ?? teams[0]?.team?.id as string | undefined,
    fixture: fixtures[0]?.id as string | undefined, challenge: challenges[0]?.id as string | undefined };
}

async function visit(page: Page, path: string, shot: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(path);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(900); // let entrance animations settle
  await page.screenshot({ path: `e2e/out/tour/${shot}.png`, fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect.soft(overflow, `${path} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
  expect.soft(await page.getByText("This part is being rebuilt").count(), `${path} is not ported`).toBe(0);
  expect.soft(errors, `${path} threw`).toEqual([]);
}

test("public pages", async ({ page }) => {
  for (const [p, s] of [["/welcome", "pub-welcome"], ["/start", "pub-start"], ["/login", "pub-login"], ["/signup", "pub-signup"], ["/legal/terms", "pub-terms"]] as const) await visit(page, p, s);
});

for (const role of ["Captain", "Player"] as const) {
  test(`${role} tour`, async ({ page, request }) => {
    test.setTimeout(240_000);
    const id = await ids(request, role);
    await signIn(page, role);
    const r = role.toLowerCase();
    const paths: Array<[string, string]> = [
      ["/", "home"], ["/matches", "matches"], ["/teams", "teams"], ["/players", "players"], ["/payments", "payments"], ["/me", "me"],
      ["/notifications", "notifications"], ["/profile", "profile"], ["/privacy", "privacy"], ["/sessions", "sessions"], ["/availability", "availability"],
      ["/about-ratings", "about-ratings"], ["/compare", "compare"], ["/games", "games"], ["/search", "search"], ["/community", "community"],
      ["/community/new", "community-new"], ["/grounds", "grounds"], ["/quick-match", "quick-match"], ["/racket", "racket"], ["/courts", "courts"],
      ["/create", "create"], ["/onboarding", "onboarding"], ["/verify-email", "verify-email"], ["/match/players", "match-players-any"],
    ];
    if (role === "Captain") paths.push(["/match/new", "match-new"], ["/team/new", "team-new"], ["/challenge/new", "challenge-new"]);
    if (id.me) paths.push([`/player/${id.me}`, "player-detail"]);
    if (id.match) paths.push([`/match/${id.match}`, "match-detail"], [`/match/${id.match}/players`, "match-players"]);
    if (id.team) paths.push([`/team/${id.team}`, "team-detail"]);
    if (id.fixture) paths.push([`/fixture/${id.fixture}`, "fixture-detail"]);
    if (id.challenge) paths.push([`/challenge/${id.challenge}`, "challenge-detail"]);
    for (const [p, s] of paths) await visit(page, p, `${r}-${s}`);
  });
}
