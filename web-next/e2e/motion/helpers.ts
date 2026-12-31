/**
 * Shared set-up for the motion-trial specs. Everything is made up and lives on the isolated local stack
 * (its own database, the message simulator): fictional names, the repo's own sample photographs.
 * Nothing here can reach UAT or production.
 */
import fs from "node:fs";

import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const PW = "E2ePlayr2026!";
export const API = process.env.E2E_API ?? "http://127.0.0.1:8002/api/v1";
export type At = { lat: number; lng: number };
export type U = { email: string; h: { Authorization: string }; name: string; id: string };
export const spot = (): At => ({ lat: -55 + Math.random() * 50, lng: -170 + Math.random() * 340 });   // a place of its own, far from other tests (and from every real ground)

export function tomorrow7() {
  const ist = new Date(Date.now() + 5.5 * 3_600_000 + 86_400_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 1, 30));
}

export async function newUser(request: APIRequestContext, name: string, role: string, at: At, photo?: string): Promise<U> {
  const email = `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@example.in`;
  const r = await request.post(`${API}/auth/register/email`, { data: { full_name: name, date_of_birth: "1994-05-05", email, password: PW, confirm_password: PW, playing_roles: [role], home_area: { city: "Noida", locality: "Sector 150", lat: at.lat, lng: at.lng } } });
  expect(r.ok(), await r.text()).toBe(true);
  const h = { Authorization: `Bearer ${(await r.json()).data.access_token}` };
  const cur = (await (await request.get(`${API}/agreements/current`)).json()).data.version;
  await request.post(`${API}/agreements/acceptance`, { headers: h, data: { version: cur, accepted: true, age_confirmed: true, privacy_acknowledged: true } });
  const u = { email, h, name, id: (await (await request.get(`${API}/users/me`, { headers: h })).json()).data.id as string };
  if (photo) {
    const up = await request.post(`${API}/uploads/images`, { headers: h, multipart: { purpose: "profile", file: { name: "p.jpg", mimeType: "image/jpeg", buffer: fs.readFileSync(`public/images/${photo}`) } } });
    expect(up.ok(), await up.text()).toBe(true);
    expect((await request.put(`${API}/users/me`, { headers: h, data: { profile_image: (await up.json()).data.url } })).ok()).toBe(true);
  }
  return u;
}

export const freeFor = async (request: APIRequestContext, u: U, start: Date, at: At) =>
  expect((await request.post(`${API}/availability`, { headers: u.h, data: { start_at: new Date(start.getTime() - 3_600_000).toISOString(), end_at: new Date(start.getTime() + 4 * 3_600_000).toISOString(), status: "available", max_travel_km: 20, location: at } })).ok()).toBe(true);

/** A captain with a team and one published match. `squad` players (the captain included) are already confirmed. */
export async function captainWithMatch(request: APIRequestContext, o: { name?: string; capacity?: number; squad?: number; title?: string } = {}) {
  const at = spot();
  const cap = await newUser(request, o.name ?? "Motion Captain", "all_rounder", at);
  expect((await request.post(`${API}/captains/me/enable`, { headers: cap.h })).ok()).toBe(true);
  const t = await request.post(`${API}/teams`, { headers: cap.h, data: { team_name: `Motion XI ${Date.now() % 1_000_000}`, location: at, area: "Sector 150", city: "Noida", category: "friendly" } });
  expect(t.ok(), await t.text()).toBe(true);
  const teamId = (await t.json()).data.id as string;
  await request.put(`${API}/teams/${teamId}/record`, { headers: cap.h, data: { won: 0, lost: 0, tied: 0, no_result: 0 } });
  const start = tomorrow7();
  const m = await request.post(`${API}/matches`, { headers: cap.h, data: {
    team_id: teamId, title: o.title ?? "Sunday T20", description: null, venue: { name: "Sector 150 Sports Ground", address: "Expressway", area: "Sector 150", city: "Noida" }, location: at,
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: o.capacity ?? 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;
  const members: U[] = [];
  const addMember = async (name: string, role = "batsman") => {
    const p = await newUser(request, name, role, at);
    expect((await request.post(`${API}/teams/${teamId}/members`, { headers: cap.h, data: { user_id: p.id } })).ok()).toBe(true);
    expect((await request.post(`${API}/teams/${teamId}/membership/accept`, { headers: p.h })).ok()).toBe(true);
    members.push(p);
    return p;
  };
  /** Put team members straight into the squad (the app's own "Add from your team"). */
  const confirm = async (ids: string[]) => { const r = await request.post(`${API}/matches/${matchId}/team-players`, { headers: cap.h, data: { player_ids: ids } }); expect(r.ok(), await r.text()).toBe(true); };
  const NAMES = ["Arjun Rao", "Bhavik Shah", "Chirag Nair", "Dev Malhotra", "Eshan Kapoor", "Farhan Qureshi", "Gautam Iyer", "Harsh Vora", "Ishaan Bedi", "Jatin Sethi", "Kabir Anand", "Lalit Joshi"];
  const want = Math.max(0, (o.squad ?? 1) - 1);
  for (let i = 0; i < want; i++) await addMember(NAMES[i % NAMES.length]!);
  if (want) await confirm(members.map((p) => p.id));
  return { cap, at, teamId, matchId, start, members, addMember, confirm };
}

export const matchOf = async (request: APIRequestContext, who: U, id: string) => (await (await request.get(`${API}/matches/${id}`, { headers: who.h })).json()).data as { composition: { confirmed_total: number; capacity: number; vacancies: number }; match_status: string };
export const invitesFor = async (request: APIRequestContext, cap: U, matchId: string) => (await (await request.get(`${API}/matches/${matchId}/invitations`, { headers: cap.h })).json()).data as Array<{ id: string; invitation_status: string; player: { id: string } }>;

/** The trial's switch for this browser: "on", "off" or a list of effect names. Must be called before the first page load. */
export const motion = (page: Page, choice: string) => page.addInitScript((c) => { try { window.localStorage.setItem("oneshort.motion", c); } catch { /* not a page with storage */ } }, choice);

export async function logIn(page: Page, email: string) {
  for (const name of ["Find your rating out of 10", "Add the match result", /team profile$/, "New rating questions"]) {
    const d = page.getByRole("dialog", { name });
    await page.addLocatorHandler(d, () => d.getByRole("button", { name: /Later|Not now/ }).first().click());
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

/** Count the app's own requests to one API path and method while a test runs. */
export function countRequests(page: Page, method: string, path: RegExp) {
  const seen: string[] = [];
  page.on("request", (r) => { if (r.method() === method && path.test(new URL(r.url()).pathname)) seen.push(r.url()); });
  return () => seen.length;
}
