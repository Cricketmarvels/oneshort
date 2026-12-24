/**
 * The shared squad link carries a match picture: chat apps read it from the link preview, and the captain's invite
 * card shows it with a "Share with picture" button. Isolated e2e stack only.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");
test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
const PW = "E2ePlayr2026!";
const API = "http://127.0.0.1:8002/api/v1";

async function auth(request: APIRequestContext, email: string) {
  const r = await request.post(`${API}/auth/login`, { data: { email, password: PW } });
  return { Authorization: `Bearer ${(await r.json()).data.access_token}` };
}
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
}

test("the squad link has a match picture, in the preview tags and on the invite card", async ({ page, request }) => {
  const h = await auth(request, "rahul.menon@example.in");
  const old = (await (await request.get(`${API}/matches`, { headers: h, params: { role: "captain", when: "upcoming", page_size: 50 } })).json()).data as Array<{ id: string; title: string }>;
  for (const o of old.filter((x) => /^(Captain plays|Join test|Peek test|Chat test|Share test) /.test(x.title))) await request.post(`${API}/matches/${o.id}/cancel`, { headers: h, data: { reason: "e2e cleanup" } });
  const teamId = (await (await request.get(`${API}/dashboard`, { headers: h })).json()).data.my_teams[0].id as string;
  const v = (await (await request.get(`${API}/venues`, { headers: h, params: { q: "Sector" } })).json()).data[0];
  const start = new Date(Date.now() + (5 + Math.floor(Math.random() * 170)) * 86_400_000); start.setUTCHours(13, 0, 0, 0);
  const m = await request.post(`${API}/matches`, { headers: h, data: {
    team_id: teamId, title: `Share test ${Date.now().toString(36)}`, description: null,
    venue: { venue_id: v.id, name: v.name, address: v.address, area: v.area, city: v.city }, location: { lat: v.lat, lng: v.lng },
    start_at: start.toISOString(), end_at: new Date(start.getTime() + 3 * 3_600_000).toISOString(), timezone: "Asia/Kolkata",
    format: "T20", category: "friendly", squad_capacity: 11, required_roles: { batsman: 0, bowler: 0, wicketkeeper: 0, all_rounder: 0 },
    estimated_expenses_paise: 0, default_contribution_type: "payee", captain_plays: true, captain_role: null, publish: true } });
  expect(m.ok(), await m.text()).toBe(true);
  const matchId = (await m.json()).data.id as string;
  const link = (await (await request.post(`${API}/matches/${matchId}/invite-link`, { headers: h })).json()).data;

  // what WhatsApp reads: the page's preview tags point at the picture, and the picture is a real PNG
  const html = await (await request.get(`${process.env.BASE_URL}/join/${link.code}`)).text();
  const og = html.match(/property="og:image" content="([^"]+)"/)?.[1] ?? "";
  expect(og).toContain(`/api/v1/join/${link.code}/card.png`);
  const img = await request.get(`${process.env.BASE_URL}${new URL(og.replace(/&amp;/g, "&")).pathname}`);   // the tag says https; the test copy is plain http
  expect(img.status()).toBe(200);
  expect(img.headers()["content-type"]).toBe("image/png");

  // the location link: its page carries the same picture (chat apps preview the first link) and sends you to Maps
  expect(link.map_path).toBe(`/map/${link.code}`);
  const mapHtml = await (await request.get(`${process.env.BASE_URL}/map/${link.code}`, { maxRedirects: 0 })).text();
  expect(mapHtml).toContain(`/api/v1/join/${link.code}/card.png`);
  expect(mapHtml).toMatch(/http-equiv="refresh" content="0;url=https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=[-0-9.]+%2C[-0-9.]+"/);
  const bad = await request.get(`${process.env.BASE_URL}/map/nosuchcode123`, { maxRedirects: 0 });
  expect(bad.status()).toBe(302);

  await login(page, "rahul.menon@example.in");
  await page.goto(`/match/${matchId}`);
  await page.getByRole("button", { name: "Share match" }).click();
  const pic = page.getByRole("img", { name: /Match picture for Share test/ });
  await pic.scrollIntoViewIfNeeded();
  await expect.poll(() => pic.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1200);
  await expect(page.getByRole("button", { name: "Share with picture" })).toBeVisible();
  await expect(page.getByRole("link", { name: "WhatsApp" })).toBeVisible();
  // the message: location, map link, then the join line and join link, and nothing else
  const wa = decodeURIComponent((await page.getByRole("link", { name: "WhatsApp" }).getAttribute("href")) ?? "");
  const text = wa.slice(wa.indexOf("text=") + 5).split("\n");
  expect(text[0]).toMatch(/^📍 /);
  expect(text[1]).toMatch(new RegExp(`/map/${link.code}$`));
  expect(text[2]).toBe("");
  expect(text[3]).toBe("Tap to join the squad. First come, first served 👇");
  expect(text[4]).toMatch(new RegExp(`/join/${link.code}$`));
  expect(text.length).toBe(5);
  await page.waitForTimeout(600);
  await page.screenshot({ path: "e2e/out/share-picture.png" });
});
