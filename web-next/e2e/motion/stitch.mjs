/**
 * Turns the takes filmed by record.spec.ts into side-by-side films: "before" (trial off) on the left, "after"
 * (trial on) on the right, with a title strip on top. Run from web-next:  node e2e/motion/stitch.mjs
 * Needs ffmpeg. Reads design/motion/recordings/raw, writes design/motion/recordings/*.mp4.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { chromium } from "@playwright/test";

const RAW = process.env.RECORD_OUT ?? path.resolve("../design/motion/recordings/raw");
const OUT = path.resolve(RAW, "..");
const W = 390, H = 844, GAP = 20, HEAD = 96;

const SCENES = [
  ["1-skeleton-handoff", "1 · Skeleton handoff", "Home, then Find players. The network is slowed by 1.4 s for the film."],
  ["2-tab-pill", "2 · Tab pill guide", "Find players tabs, the role filter (also tapped quickly), match tabs."],
  ["3a-invite-button", "3 · Button to progress: captain invites", "Reply slowed by 1.1 s for the film. The second invite is made to fail."],
  ["3b-accept-button", "3 · Button to progress: player accepts", "Reply slowed by 1.1 s for the film."],
  ["4-number-roll", "4 · Number roll: 9 → 10 → 11", "The captain confirms two accepted invites."],
  ["5-shared-photo", "5 · Shared photo transition", "Tap a photograph, then Back. Twice."],
  ["6-stack-recede", "6 · Stack recede", "Date, Sort and Place sheets open over the page."],
  ["7-sheet-detents", "7 · Sheet heights (detents)", "After: tap the handle, drag, flick. Vibration cannot be filmed."],
  ["8-velocity-tilt", "8 · Velocity tilt", "Before: there is no photo viewer. After: the viewer is new, for this trial."],
  ["9-hold-to-confirm", "9 · Hold to confirm: call off the match", "After: an early release does nothing; a full hold calls it off."],
  ["story-1-captain-invites", "Story 1 of 3 · Captain finds and invites a bowler", "Filter, open a profile, invite. Then an invite that fails: the count stays at 10."],
  ["story-2-player-accepts", "Story 2 of 3 · The player accepts", "A separate session, signed in as the invited player."],
  ["story-3-captain-sees-11", "Story 3 of 3 · Captain confirms: 10 of 11 becomes 11 of 11", "Squad and requests, then the match's Squad tab."],
];

const ff = (args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2 * W + GAP, height: HEAD } });
const made = [];
for (const [name, title, note] of SCENES) {
  const b = path.join(RAW, `${name}.before.webm`), a = path.join(RAW, `${name}.after.webm`);
  if (!fs.existsSync(b) || !fs.existsSync(a)) { console.log(`skipped ${name}: not filmed`); continue; }
  const tb = JSON.parse(fs.readFileSync(path.join(RAW, `${name}.before.json`), "utf8")), ta = JSON.parse(fs.readFileSync(path.join(RAW, `${name}.after.json`), "utf8"));
  const db = tb.to - tb.from, da = ta.to - ta.from, len = Math.max(db, da);
  await page.setContent(`<body style="margin:0;background:#1d1a17;color:#fff;font:15px/1.3 -apple-system,'Helvetica Neue',Arial,sans-serif">
    <div style="height:${HEAD}px;box-sizing:border-box;padding:10px 14px 0">
      <div style="font-size:19px;font-weight:650">${esc(title)}</div>
      <div style="color:#cfc7bd;font-size:13px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(note)} Made-up people, local test data.</div>
      <div style="display:flex;gap:${GAP}px;margin:8px -14px 0"><div style="width:${W}px;text-align:center;font-weight:650;letter-spacing:.06em;font-size:13px;color:#e7dfd4">BEFORE · TRIAL OFF</div><div style="width:${W}px;text-align:center;font-weight:650;letter-spacing:.06em;font-size:13px;color:#ffd18a">AFTER · TRIAL ON</div></div>
    </div></body>`);
  const head = path.join(RAW, `${name}.head.png`);
  await page.screenshot({ path: head });
  const out = path.join(OUT, `${name}.mp4`);
  const side = (i, t, d) => `[${i}:v]trim=start=${t.from.toFixed(2)}:end=${t.to.toFixed(2)},setpts=PTS-STARTPTS,fps=25,scale=${W}:${H},tpad=stop_mode=clone:stop_duration=${(len - d + 0.6).toFixed(2)}`;
  ff(["-i", b, "-i", a, "-loop", "1", "-i", head, "-filter_complex",
    `${side(0, tb, db)},pad=${W + GAP}:${H}:0:0:color=0x1d1a17[l];${side(1, ta, da)}[r];[l][r]hstack=inputs=2[lr];[2:v]fps=25[h];[h][lr]vstack=inputs=2,format=yuv420p[v]`,
    "-map", "[v]", "-t", (len + 0.6).toFixed(2), "-c:v", "libx264", "-crf", "20", "-preset", "medium", "-movflags", "+faststart", out]);
  made.push(out);
  console.log(`made ${path.relative(OUT, out)}  (${len.toFixed(1)} s)`);
}
await browser.close();

// the three parts of the story, joined into one film
const parts = made.filter((f) => path.basename(f).startsWith("story-"));
if (parts.length === 3) {
  const listFile = path.join(RAW, "story.txt");
  fs.writeFileSync(listFile, parts.map((f) => `file '${f}'`).join("\n"));
  ff(["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", "-movflags", "+faststart", path.join(OUT, "story-captain-player-captain.mp4")]);
  console.log("made story-captain-player-captain.mp4");
}
