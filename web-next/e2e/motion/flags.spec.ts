/**
 * Where the motion effects run. The rule is a pure function, so most of this needs no browser; the last three
 * tests load the real build under the production address and the UAT address (both mapped to the local server)
 * and under the local address, to see the rule hold in the app itself.
 * Production follows its own deployed setting (LIVE) and nothing a device asks for; UAT follows TRIAL once the
 * server says it is the test site; unknown addresses are always off.
 */
import { expect, test } from "@playwright/test";

import { EFFECTS, readChoice, resolve, siteOf } from "../../src/lib/motion-trial";
import { API, captainWithMatch, logIn } from "./helpers";

const allOff = (f: Record<string, boolean>) => EFFECTS.every((e) => !f[e]);
const allOn = (f: Record<string, boolean>) => EFFECTS.every((e) => f[e]);
const TRIAL_ON = { enabled: true, effects: Object.fromEntries(EFFECTS.map((e) => [e, true])) as Record<(typeof EFFECTS)[number], boolean> };

test.describe("the rule", () => {
  test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name !== "chromium-360", "no browser involved: once is enough"); });

  test("unknown addresses are always off, whatever is asked for", () => {
    for (const host of ["oneshort.co.evil.example", "evil-oneshort.co", "oneshort-uat.vercel.app.evil.example", "uat.oneshort.co", "oneshort-git-main.vercel.app", "192.168.1.20", ""]) {
      expect(siteOf(host)).toBe("other");
      for (const choice of [null, "on", "all", "tabs,roll", "off"]) for (const serverIsTest of [true, false, null]) expect(allOff(resolve({ host, serverIsTest, choice, trial: TRIAL_ON, live: TRIAL_ON })), `${host} ${choice} ${serverIsTest}`).toBe(true);
    }
  });

  test("production follows its own deployed setting and nothing a device asks for", () => {
    for (const host of ["oneshort.co", "www.oneshort.co"]) {
      expect(siteOf(host)).toBe("live");
      for (const choice of [null, "on", "off", "tabs,roll", "nonsense"]) for (const serverIsTest of [true, false, null]) {
        // on for everyone, whatever the device asks and whatever the UAT trial flag says
        expect(allOn(resolve({ host, serverIsTest, choice, trial: { ...TRIAL_ON, enabled: false }, live: TRIAL_ON })), `${host} ${choice}`).toBe(true);
        // switched off for everyone: no device can bring it back
        expect(allOff(resolve({ host, serverIsTest, choice, trial: TRIAL_ON, live: { ...TRIAL_ON, enabled: false } })), `${host} ${choice}`).toBe(true);
        // one effect switched off for everyone
        const one = resolve({ host, serverIsTest, choice, trial: TRIAL_ON, live: { enabled: true, effects: { ...TRIAL_ON.effects, hold: false } } });
        expect(EFFECTS.filter((e) => !one[e])).toEqual(["hold"]);
      }
    }
  });

  test("the UAT address needs the server's word and the trial flag, both", () => {
    const host = "oneshort-uat.vercel.app";
    expect(allOn(resolve({ host, serverIsTest: true, choice: null, trial: TRIAL_ON }))).toBe(true);
    expect(allOff(resolve({ host, serverIsTest: null, choice: null, trial: TRIAL_ON }))).toBe(true);     // not confirmed yet
    expect(allOff(resolve({ host, serverIsTest: false, choice: "on", trial: TRIAL_ON }))).toBe(true);    // the server says it is not the test site
    expect(allOff(resolve({ host, serverIsTest: true, choice: "on", trial: { ...TRIAL_ON, enabled: false } }))).toBe(true);   // switched off for everyone
  });

  test("each effect can be switched on its own", () => {
    const host = "oneshort-uat.vercel.app";
    const only = resolve({ host, serverIsTest: true, choice: "tabs,roll", trial: TRIAL_ON });
    expect(EFFECTS.filter((e) => only[e])).toEqual(["tabs", "roll"]);
    expect(allOff(resolve({ host, serverIsTest: true, choice: "off", trial: TRIAL_ON }))).toBe(true);
    const one = resolve({ host, serverIsTest: true, choice: null, trial: { enabled: true, effects: { ...TRIAL_ON.effects, hold: false } } });
    expect(one.hold).toBe(false);
    expect(one.tabs).toBe(true);
    expect(readChoice("nonsense")).toBeNull();
    expect(readChoice("")).toBeNull();
  });

  test("a developer's machine is off until switched on", () => {
    for (const host of ["127.0.0.1", "localhost"]) {
      expect(allOff(resolve({ host, serverIsTest: null, choice: null, trial: TRIAL_ON }))).toBe(true);
      expect(allOn(resolve({ host, serverIsTest: null, choice: "on", trial: TRIAL_ON }))).toBe(true);
    }
  });
});

test.describe("in the app", () => {
  test.skip(!process.env.E2E_STACK, "needs the isolated e2e stack");

  test("under the production address the nine effects are on, and nothing a device asks for changes that", async ({ browser, browserName, request }, testInfo) => {
    test.skip(browserName !== "chromium" || testInfo.project.name !== "chromium-360", "the address is mapped with a Chromium launch option");
    const { chromium } = await import("@playwright/test");
    const port = new URL(testInfo.project.use.baseURL!).port;
    const b = await chromium.launch({ args: ["--host-resolver-rules=MAP oneshort.co 127.0.0.1"] });
    const ctx = await b.newContext({ baseURL: `http://oneshort.co:${port}`, viewport: { width: 360, height: 720 }, serviceWorkers: "block" });
    const page = await ctx.newPage();
    // a device that once chose "off" (on UAT, say), and asks for "off" again in the address bar: neither is read here
    await page.addInitScript(() => { window.localStorage.setItem("oneshort.motion", "off"); });
    const c = await captainWithMatch(request, { squad: 2 });
    await logIn(page, c.cap.email);
    await page.goto(`/match/${c.matchId}/players?way=browse&motion=off`);
    expect(new URL(page.url()).hostname).toBe("oneshort.co");
    await expect(page.getByRole("tab", { name: "Browse players" })).toHaveAttribute("aria-selected", "true");
    expect(await page.evaluate(() => document.documentElement.dataset.motionTrial ?? null)).toBe("skeleton tabs button roll photo recede detents tilt hold");
    await expect(page.getByRole("tablist", { name: "Find players" }).locator("[data-fx-pill]")).toHaveCount(1);
    expect(new URL(page.url()).searchParams.get("motion")).toBe("off");                                         // not even read
    await page.getByRole("button", { name: /^Place:/ }).click();
    await expect(page.getByRole("dialog", { name: "Where to look" })).toBeVisible();
    await expect(page.getByRole("slider", { name: "Sheet height" })).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => { const t = getComputedStyle(document.querySelector<HTMLElement>("[data-fx-recede]")!).transform; return t === "none" ? 1 : new DOMMatrix(t).a; })).toBeCloseTo(0.98, 3);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Where to look" })).toHaveCount(0);
    await page.goto("/motion-trial");
    await page.waitForURL((u) => u.pathname === "/");   // the switch panel does not exist there
    await b.close();
    void browser;
  });

  test("under the UAT address the trial is on once the server says it is a test site, off if it does not, and each device can switch it", async ({ browser, browserName, request }, testInfo) => {
    test.skip(browserName !== "chromium" || testInfo.project.name !== "chromium-360", "the address is mapped with a Chromium launch option");
    const { chromium } = await import("@playwright/test");
    const port = new URL(testInfo.project.use.baseURL!).port;
    // Browsers only ever open *.vercel.app over https, so the local build is put behind a throwaway https door for this test.
    const { execFileSync } = await import("node:child_process");
    const https = await import("node:https"), http = await import("node:http"), fs = await import("node:fs");
    const dir = testInfo.outputPath("door");
    fs.mkdirSync(dir, { recursive: true });
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", `${dir}/k.pem`, "-out", `${dir}/c.pem`, "-days", "2", "-subj", "/CN=oneshort-uat.vercel.app"], { stdio: "ignore" });
    const door = https.createServer({ key: fs.readFileSync(`${dir}/k.pem`), cert: fs.readFileSync(`${dir}/c.pem`) }, (req, res) => {
      const up = http.request({ host: "127.0.0.1", port, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
      up.on("error", () => { res.statusCode = 502; res.end(); });
      req.pipe(up);
    });
    await new Promise<void>((ok) => door.listen(0, "127.0.0.1", ok));
    const doorPort = (door.address() as import("node:net").AddressInfo).port;
    const b = await chromium.launch({ args: ["--host-resolver-rules=MAP oneshort-uat.vercel.app 127.0.0.1", "--ignore-certificate-errors"] });
    const c = await captainWithMatch(request, { squad: 2 });
    const open = async (server: "test" | "message") => {
      const ctx = await b.newContext({ baseURL: `https://oneshort-uat.vercel.app:${doorPort}`, ignoreHTTPSErrors: true, viewport: { width: 360, height: 720 }, serviceWorkers: "block" });
      const page = await ctx.newPage();
      // the server's own word on what kind of site this is (the local stack says "test"; "message" is what production says)
      if (server === "message") {
        const body = await (await request.get(`${API}/auth/options`)).json();
        body.data.phone_confirm = "message";
        await page.route("**/api/v1/auth/options", (r) => r.fulfill({ json: body }));
      }
      await logIn(page, c.cap.email);
      return page;
    };
    const effects = (page: import("@playwright/test").Page) => page.evaluate(() => document.documentElement.dataset.motionTrial ?? null);

    // a test site: on by itself, no switch needed, all nine
    let page = await open("test");
    await page.goto(`/match/${c.matchId}/players?way=browse`);
    expect(new URL(page.url()).hostname).toBe("oneshort-uat.vercel.app");
    await expect.poll(() => effects(page)).toBe("skeleton tabs button roll photo recede detents tilt hold");
    await expect(page.getByRole("tablist", { name: "Find players" }).locator("[data-fx-pill]")).toHaveCount(1);
    // this device switches it off, and back to the trial's own setting
    await page.goto(`/match/${c.matchId}/players?way=browse&motion=off`);
    await expect(page.getByRole("tab", { name: "Browse players" })).toHaveAttribute("aria-selected", "true");
    expect(await effects(page)).toBeNull();
    await expect(page.locator("[data-fx-pill]")).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get("motion")).toBeNull();                 // taken out of the address once read
    await page.reload();
    await expect(page.getByRole("tab", { name: "Browse players" })).toBeVisible();
    expect(await effects(page), "remembered on this device").toBeNull();
    await page.goto(`/match/${c.matchId}/players?way=browse&motion=reset`);
    await expect.poll(() => effects(page)).toBe("skeleton tabs button roll photo recede detents tilt hold");
    await page.goto("/motion-trial");
    await expect(page.getByRole("heading", { name: /Motion trial/i })).toBeVisible();   // the switch panel exists here
    await page.context().close();

    // the same address, but the server does not say "test": the original screens, whatever is asked for
    page = await open("message");
    await page.goto(`/match/${c.matchId}/players?way=browse&motion=on`);
    await expect(page.getByRole("tab", { name: "Browse players" })).toHaveAttribute("aria-selected", "true");
    await page.waitForTimeout(800);
    expect(await effects(page)).toBeNull();
    await expect(page.locator("[data-fx-pill]")).toHaveCount(0);
    await b.close();
    door.close();
    void browser;
  });

  test("on this machine the address-bar switch turns effects on and off, and is remembered", async ({ page, request }) => {
    const c = await captainWithMatch(request, { squad: 2 });
    await logIn(page, c.cap.email);
    await page.goto(`/match/${c.matchId}/players?way=browse`);
    await expect(page.getByRole("tab", { name: "Browse players" })).toBeVisible();
    await expect(page.locator("[data-fx-pill]")).toHaveCount(0);                                   // off by default
    await page.goto(`/match/${c.matchId}/players?way=browse&motion=tabs`);
    await expect(page.locator("[data-fx-pill]")).toHaveCount(2);                                   // the two tabs and the role filter
    expect(new URL(page.url()).searchParams.get("motion")).toBeNull();                              // taken out of the address
    expect(new URL(page.url()).searchParams.get("way")).toBe("browse");
    expect(await page.evaluate(() => document.documentElement.dataset.motionTrial)).toBe("tabs");
    await page.reload();
    await expect(page.locator("[data-fx-pill]")).toHaveCount(2);                                   // remembered
    await page.goto("/motion-trial");
    await expect(page.getByRole("heading", { name: "Motion trial" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Tab pill guide" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("switch", { name: "Number roll" })).toHaveAttribute("aria-checked", "false");
    await page.getByRole("button", { name: "All off" }).click();
    await page.goto(`/match/${c.matchId}/players?way=browse`);
    await expect(page.getByRole("tab", { name: "Browse players" })).toBeVisible();
    await expect(page.locator("[data-fx-pill]")).toHaveCount(0);
  });
});
