/**
 * Renders the reel from reel.html.
 *
 *   node render.mjs film main            the full reel, silent  -> out/video/main.mp4
 *   node render.mjs film main notext     the text-free picture  -> out/video/main-notext.mp4
 *   node render.mjs film short           the 15-second cut      -> out/video/short.mp4
 *   node render.mjs covers               the three covers       -> out/oneshort-cover-option-{a,b,c}.png
 *   node render.mjs stills main 6.5 30   check frames           -> out/stills/
 *   node render.mjs sheet main           one frame every 1.25 s -> out/stills/
 *
 * Sound is added afterwards by build.sh. Needs ffmpeg and the Playwright that web-next already installs.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");                      // marketing/: the app's font files live there
const require = createRequire(path.resolve(HERE, "../../web-next/") + "/");
const { chromium } = require("@playwright/test");
const OUT = path.join(HERE, "out");
for (const d of ["stills", "video"]) fs.mkdirSync(path.join(OUT, d), { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json" };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const [mode = "film", cut = "main", ...rest] = process.argv.slice(2);
const notext = rest.includes("notext");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => { console.error("page error:", e.message); process.exitCode = 1; });
const openPage = async () => { await page.goto(`http://127.0.0.1:${server.address().port}/${path.basename(HERE)}/reel.html?cut=${cut}${notext ? "&text=0" : ""}`); await page.evaluate(() => window.ready); };
const frame = async (t, opts) => { await page.evaluate((x) => window.render(x), t); return page.screenshot(opts); };

if (mode === "covers") {
  for (const key of ["a", "b", "c"]) { await openPage(); const file = await page.evaluate((k) => window.cover(k), key); await page.screenshot({ path: path.join(OUT, `${file}.png`) }); console.log("cover:", file); }
} else {
  await openPage();
  const { DUR, FPS } = await page.evaluate(() => ({ DUR: window.DUR, FPS: window.FPS }));
  if (mode === "stills" || mode === "sheet") {
    const times = mode === "sheet" ? Array.from({ length: Math.floor(DUR / 1.25) }, (_, i) => +(i * 1.25 + 0.6).toFixed(2)) : rest.map(Number).filter((x) => !Number.isNaN(x));
    for (const t of times) await frame(t, { path: path.join(OUT, "stills", `${cut}${notext ? "-notext" : ""}-t${t.toFixed(2).padStart(5, "0")}.jpg`), type: "jpeg", quality: 80 });
    console.log("stills:", times.length);
  } else {
    const target = path.join(OUT, "video", `${cut}${notext ? "-notext" : ""}.mp4`);
    const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
      "-c:v", "libx264", "-profile:v", "high", "-preset", "medium", "-crf", "15", "-pix_fmt", "yuv420p", "-color_range", "tv", "-r", String(FPS), "-movflags", "+faststart", target], { stdio: ["pipe", "inherit", "inherit"] });
    const N = Math.round(DUR * FPS);
    for (let i = 0; i < N; i++) {
      const buf = await frame(i / FPS, { type: "jpeg", quality: 97 });
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
      if (i % 300 === 0) console.log(`frame ${i}/${N}`);
    }
    ff.stdin.end();
    await new Promise((r) => ff.on("close", r));
    console.log("picture written:", target);
  }
}
await browser.close(); server.close();
