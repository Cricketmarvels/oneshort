/** Writes out/timing-<cut>.json (for audio.py) and the subtitle files, all from reel.config.js. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CUTS, LINES } from "./reel.config.js";
const HERE = path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(path.join(HERE, "out"), { recursive: true });
const stamp = (t) => { const ms = Math.round(t * 1000); const p = (n, w = 2) => String(n).padStart(w, "0"); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
for (const [key, R] of Object.entries(CUTS)) {
  fs.writeFileSync(path.join(HERE, "out", `timing-${key}.json`), JSON.stringify({ duration: R.duration, sfx: R.sfx, music: R.music, lines: R.lines }, null, 1));
  // one subtitle per spoken phrase, split the same way the picture splits it
  let n = 0, srt = "";
  for (const [id, a, b] of R.lines) {
    const parts = LINES[id].sub, len = parts.map((p) => p.replace(/\*/g, "").length + 6), sum = len.reduce((x, y) => x + y, 0); let at = a;
    parts.forEach((p, i) => { const end = i === parts.length - 1 ? b + 0.12 : at + ((b - a) * len[i]) / sum; const text = p.replace(/\*/g, ""); srt += `${++n}\n${stamp(at)} --> ${stamp(end)}\n${text[0] + text.slice(1).toLowerCase().replace(/\b(oneshort|noida|sector|am)\b/g, (w) => ({ oneshort: "OneShort", noida: "Noida", sector: "Sector", am: "AM" })[w])}\n\n`; at = end; });
  }
  fs.writeFileSync(path.join(HERE, "out", key === "main" ? "oneshort-player-chahiye-subtitles.srt" : "oneshort-player-chahiye-15sec-subtitles.srt"), srt);
}
console.log("timing and subtitles written");
