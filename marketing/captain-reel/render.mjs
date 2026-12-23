/**
 * Renders the reel from reel.html.
 *
 *   node render.mjs                 the film  -> out/oneshort-captain-journey.mp4 (with out/music.wav if it exists)
 *   node render.mjs cover           the cover -> out/oneshort-captain-reel-cover.png
 *   node render.mjs stills 6.5 30   check frames at those seconds -> out/stills/
 *   node render.mjs sheet           one frame every 1.5 s, for a quick look at the whole film -> out/stills/
 *
 * Needs ffmpeg on the PATH and the Playwright that web-next already installs.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");                      // marketing/: the fonts live there
const require = createRequire(path.resolve(HERE, "../../web-next/") + "/");
const { chromium } = require("@playwright/test");
const OUT = path.join(HERE, "out"); fs.mkdirSync(path.join(OUT, "stills"), { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json" };

const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => { console.error("page error:", e.message); process.exitCode = 1; });
await page.goto(`http://127.0.0.1:${server.address().port}/captain-reel/reel.html`);
await page.evaluate(() => window.ready);
const { DUR, FPS } = await page.evaluate(() => ({ DUR: window.DUR, FPS: window.FPS }));
const frame = async (t, opts) => { await page.evaluate((x) => window.render(x), t); return page.screenshot(opts); };

const [mode, ...rest] = process.argv.slice(2);
if (mode === "cover") {
  await page.evaluate(() => window.cover());
  await page.screenshot({ path: path.join(OUT, "oneshort-captain-reel-cover.png") });
  console.log("cover written");
} else if (mode === "stills" || mode === "sheet") {
  const times = mode === "sheet" ? Array.from({ length: Math.floor(DUR / 1.5) }, (_, i) => +(i * 1.5 + 0.75).toFixed(2)) : rest.map(Number);
  for (const t of times) await frame(t, { path: path.join(OUT, "stills", `t${t.toFixed(2).padStart(5, "0")}.jpg`), type: "jpeg", quality: 82 });
  console.log("stills:", times.length);
} else {
  const music = path.join(OUT, "music.wav"), target = path.join(OUT, "oneshort-captain-journey.mp4");
  const args = ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-"];
  if (fs.existsSync(music)) args.push("-i", music, "-c:a", "aac", "-b:a", "192k", "-shortest");
  args.push("-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-r", String(FPS), "-movflags", "+faststart", target);
  const ff = spawn("ffmpeg", args, { stdio: ["pipe", "inherit", "inherit"] });
  const N = Math.round(DUR * FPS);
  for (let i = 0; i < N; i++) {
    const buf = await frame(i / FPS, { type: "png" });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    if (i % 150 === 0) console.log(`frame ${i}/${N}`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  console.log("film written:", target);
}
await browser.close(); server.close();
