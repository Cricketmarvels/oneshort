// Builds e2e-uat/review.html: each new screenshot next to the approved baseline, changed ones first.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = new URL(".", import.meta.url).pathname;
const pending = join(dir, "pending"), base = join(dir, "baselines");
const hash = (f) => createHash("sha1").update(readFileSync(f)).digest("hex");
const shots = existsSync(pending) ? readdirSync(pending).filter((f) => f.endsWith(".png")).sort() : [];
const rows = shots.map((f) => {
  const had = existsSync(join(base, f));
  const state = !had ? "NEW" : hash(join(base, f)) === hash(join(pending, f)) ? "SAME" : "CHANGED";
  return { f, had, state };
}).sort((a, b) => ["CHANGED", "NEW", "SAME"].indexOf(a.state) - ["CHANGED", "NEW", "SAME"].indexOf(b.state));
const missing = existsSync(base) ? readdirSync(base).filter((f) => f.endsWith(".png") && !shots.includes(f)) : [];
const tone = { NEW: "#2f6f4f", CHANGED: "#b5542c", SAME: "#7a6a55" };
const card = (r) => `
<section><h2>${r.f.replace(".png", "")} <b style="background:${tone[r.state]}">${r.state}</b></h2>
<div class="pair">${r.had ? `<figure><figcaption>Approved baseline</figcaption><img src="baselines/${r.f}"></figure>` : ""}
<figure><figcaption>${r.had ? "New screenshot" : "Proposed baseline"}</figcaption><img src="pending/${r.f}"></figure></div></section>`;
writeFileSync(join(dir, "review.html"), `<!doctype html><meta charset="utf-8"><title>OneShort UAT baseline review</title>
<style>body{font:15px system-ui;background:#f6f1e8;color:#2b2418;margin:24px}h1{margin:0 0 4px}section{margin:28px 0;padding-top:12px;border-top:1px solid #d9cfc0}
h2{font-size:17px}b{color:#fff;font-size:12px;padding:3px 8px;border-radius:99px;margin-left:8px}.pair{display:flex;gap:24px;flex-wrap:wrap}
figure{margin:0}figcaption{font-size:13px;color:#7a6a55;margin-bottom:6px}img{width:300px;border:1px solid #d9cfc0;border-radius:12px;background:#fff}
.note{max-width:760px;color:#5a4d3c}</style>
<h1>UAT baseline review</h1>
<p class="note">${shots.length} screens from ${new Date().toLocaleString("en-IN")}. Grey blocks are masked on purpose (dates, counts and lists that change by themselves).
Check each screen looks right. If all are fine, run <code>scripts/uat-regression.sh --approve</code>. If one looks wrong, don't approve: tell Claude what's wrong.</p>
<p class="note"><b style="background:${tone.CHANGED}">CHANGED</b> ${rows.filter((r) => r.state === "CHANGED").length} &nbsp;
<b style="background:${tone.NEW}">NEW</b> ${rows.filter((r) => r.state === "NEW").length} &nbsp;
<b style="background:${tone.SAME}">SAME</b> ${rows.filter((r) => r.state === "SAME").length}
${missing.length ? `<br>Not captured this time (approving keeps the old one): ${missing.join(", ")}` : ""}</p>
${rows.map(card).join("")}`);
console.log(`review.html: ${rows.length} screens (${rows.filter((r) => r.state !== "SAME").length} new or changed)`);
