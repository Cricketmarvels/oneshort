// Renders the mockup HTML files to PNG (390x844 @3x = 1170x2532).
// Run: cd web-next && node ../design/profile/src/build.mjs && node ../design/profile/src/render.mjs
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// Playwright lives in web-next/node_modules; resolve it from there (this folder has no node_modules).
const { chromium } = createRequire(resolve(here, "../../../web-next/package.json"))("@playwright/test");
const outDir = resolve(here, "..");
const names = ["option-a-captain", "option-a-player", "option-b-captain", "option-b-player", "option-c-captain", "option-c-player"];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
for (const n of [...names, "icons"]) {
  const page = await ctx.newPage();
  await page.goto(`file://${here}/${n}.html`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const info = await page.evaluate(() => {
    const serif = ["600", "700"].map((w) => document.fonts.check(`${w} 20px "Cormorant Garamond"`)).every(Boolean);
    const bar = document.querySelector(".cta-bar")?.getBoundingClientRect().top ?? null;
    // lowest content edge above the sticky bar, and any element spilling past the right edge
    let lowest = 0, spill = [];
    for (const el of document.querySelectorAll("body *")) {
      if (el.closest(".cta-bar") || el.classList.contains("home")) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      lowest = Math.max(lowest, r.bottom);
      if (r.right > 390.5 || r.left < -0.5) spill.push(el.className || el.tagName);
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).whiteSpace === "nowrap") spill.push("clip:" + (el.className || el.tagName));
    }
    return { serif, bar, lowest: Math.round(lowest), spill };
  });
  const isSheet = n === "icons";
  await page.screenshot({ path: resolve(isSheet ? here : outDir, `${n}.png`), fullPage: isSheet });
  console.log(n, JSON.stringify(info), info.bar && info.lowest > info.bar ? "!! content under CTA" : "ok");
  await page.close();
}
await browser.close();
