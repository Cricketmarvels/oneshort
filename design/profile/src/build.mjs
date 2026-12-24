// Builds the six self-contained profile mockups (static design exploration, not app code).
// Run: node design/profile/src/build.mjs   (then render.mjs to produce PNGs)
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const FONT = `file://${repo}/web-next/node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin`;
const IMG = `file://${repo}/web-next/public/images`;

/* ---------- icons: 24 grid, one stroke width ---------- */
const svg = (inner, size = 24, extra = "") =>
  `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${(1.6 * 24 / size).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" ${extra}>${inner}</svg>`;
const P = {
  back: `<path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/>`,
  share: `<circle cx="17.5" cy="5.5" r="2.5"/><circle cx="6.5" cy="12" r="2.5"/><circle cx="17.5" cy="18.5" r="2.5"/><path d="M8.7 10.8l6.6-4.1M8.7 13.2l6.6 4.1"/>`,
  pin: `<path d="M12 21s-6.5-5.7-6.5-10.6a6.5 6.5 0 1 1 13 0C18.5 15.3 12 21 12 21z"/><circle cx="12" cy="10.4" r="2.2"/>`,
  chevron: `<path d="M9 5l7 7-7 7"/>`,
  arrow: `<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>`,
  external: `<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>`,
  ball: `<circle cx="12" cy="12" r="9"/><path d="M5.6 14.6l9-9"/><path d="M9.4 18.4l9-9"/><path d="M7.9 16.1l8.2-8.2" stroke-dasharray="0.2 2.3"/>`,
  bat: `<path d="M19.5 4.5l-3.6 3.6"/><path d="M14.5 7.1l2.4 2.4a1 1 0 0 1 0 1.4l-8.2 8.2a1 1 0 0 1-1.4 0l-2.4-2.4a1 1 0 0 1 0-1.4l8.2-8.2a1 1 0 0 1 1.4 0z"/>`,
  gloves: `<path d="M7.5 20.5v-3.2L5 13.6V9.4a1.4 1.4 0 0 1 2.8 0V12"/><path d="M7.8 11V5.6a1.4 1.4 0 0 1 2.8 0V10"/><path d="M10.6 10V4.6a1.4 1.4 0 0 1 2.8 0V10"/><path d="M13.4 10V5.6a1.4 1.4 0 0 1 2.8 0v4.9"/><path d="M16.2 10.5V8.6a1.4 1.4 0 0 1 2.8 0v5.2c0 1.9-1.3 3.5-1.3 3.5v3.2z"/><path d="M7.5 17.3h10.2"/>`,
  shield: `<path d="M12 3l7.5 2.5v6c0 4.6-3.2 7.9-7.5 9.5-4.3-1.6-7.5-4.9-7.5-9.5v-6z"/>`,
  clock: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`,
};
const I = (n, s = 24) => svg(P[n], s);

/* original crest: shield + initials, no real club marks */
const crest = (w = 52, tone = "dark") => {
  const fill = tone === "dark" ? "#63401F" : "#FAF8F2";
  const line = tone === "dark" ? "#E7CFAF" : "#875326";
  const txt = tone === "dark" ? "#FAF8F2" : "#63401F";
  return `<svg class="crest" width="${w}" height="${Math.round(w * 1.14)}" viewBox="0 0 56 64" fill="none">
  <path d="M28 2.5l23 7v20.3c0 14.7-9.6 25.4-23 31.2C14.600 55.2 5 44.500 5 29.800V9.500z" fill="${fill}" stroke="#875326" stroke-width="1.5" stroke-linejoin="round"/>
  <path d="M28 7.6l18.300 5.600v16.600c0 12-7.600 20.800-18.300 25.800-10.700-5-18.300-13.800-18.300-25.800V13.200z" stroke="${line}" stroke-width="1" stroke-linejoin="round"/>
  <path d="M17 41.500h22" stroke="${line}" stroke-width="1" stroke-linecap="round"/>
  <circle cx="28" cy="46.800" r="1.700" fill="${line}"/>
  <text x="28" y="35" text-anchor="middle" font-family="Cormorant Garamond" font-weight="700" font-size="21" letter-spacing="0.5" fill="${txt}">NK</text>
</svg>`;
};

const statusGlyphs = `<svg width="68" height="14" viewBox="0 0 68 14" fill="currentColor"><rect x="0" y="9" width="3" height="4" rx=".8"/><rect x="5" y="6.500" width="3" height="6.500" rx=".8"/><rect x="10" y="3.500" width="3" height="9.500" rx=".8"/><rect x="15" y="1" width="3" height="12" rx=".8"/><path d="M31 3.200c2.300 0 4.400.9 6 2.400l-1.200 1.300A6.900 6.900 0 0 0 31 5a6.900 6.900 0 0 0-4.800 1.900L25 5.600a8.700 8.700 0 0 1 6-2.400zm0 3.600c1.400 0 2.600.5 3.600 1.400l-1.300 1.300a3.400 3.400 0 0 0-4.600 0l-1.300-1.300c1-.9 2.200-1.400 3.600-1.400zm0 3.400c.6 0 1.100.2 1.500.6L31 12.400l-1.500-1.600c.4-.4.900-.6 1.500-.6z"/><rect x="43.500" y="1.500" width="21" height="11" rx="3.200" fill="none" stroke="currentColor" opacity=".45"/><rect x="45.200" y="3.200" width="17.600" height="7.600" rx="1.800"/><rect x="65.500" y="5" width="1.800" height="4" rx=".9" opacity=".5"/></svg>`;

const base = `
@font-face{font-family:"Cormorant Garamond";font-weight:500;src:url("${FONT}-500-normal.woff2") format("woff2")}
@font-face{font-family:"Cormorant Garamond";font-weight:600;src:url("${FONT}-600-normal.woff2") format("woff2")}
@font-face{font-family:"Cormorant Garamond";font-weight:700;src:url("${FONT}-700-normal.woff2") format("woff2")}
:root{--bg:#FAF8F2;--card:#FFFFFF;--bronze:#875326;--bronze-d:#63401F;--ink:#30231C;--ink2:#756B62;--line:#E8DED2;--green:#487437;--green-s:#EDF4E8;--tint:#F3E9DC;
--serif:"Cormorant Garamond",Georgia,serif;--sans:-apple-system,"SF Pro Text","Helvetica Neue",Arial,sans-serif}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:390px;height:844px;overflow:hidden}
body{background:var(--bg);color:var(--ink);font-family:var(--sans);font-size:15px;line-height:1.35;-webkit-font-smoothing:antialiased;position:relative}
.i{display:block;flex:none}
.sb{height:44px;display:flex;justify-content:space-between;align-items:flex-end;padding:0 24px 9px 30px;font-weight:600;font-size:15px;letter-spacing:-.01em}
.hd{height:48px;display:flex;align-items:center;justify-content:space-between;padding:0 10px}
.hd .btn{width:44px;height:44px;display:grid;place-items:center;color:var(--ink)}
.wm{font-family:var(--serif);font-weight:700;font-size:27px;letter-spacing:-.01em;color:var(--ink);line-height:1}
.wm b{color:var(--bronze);font-weight:700}
.cta-bar{position:absolute;left:0;right:0;bottom:0;padding:12px 20px 30px;background:var(--bg)}
.cta{height:54px;width:100%;border:0;border-radius:16px;background:var(--bronze);color:#fff;font:600 17px/1 var(--sans);letter-spacing:-.005em;display:flex;align-items:center;justify-content:center;gap:8px;box-shadow:0 1px 0 rgba(255,255,255,.18) inset,0 6px 16px rgba(99,64,31,.22)}
.home{position:absolute;bottom:8px;left:50%;width:134px;height:5px;border-radius:3px;background:var(--ink);transform:translateX(-50%)}
.avatar{border-radius:50%;background:#EADBC8;color:var(--bronze-d);display:grid;place-items:center;font-family:var(--serif);font-weight:600;position:relative;box-shadow:0 0 0 4px var(--bg),0 6px 18px rgba(48,35,28,.16)}
.avatar::after{content:"";position:absolute;inset:5px;border-radius:50%;border:1px solid rgba(135,83,38,.45)}
.avatar span{transform:translateY(-2%);letter-spacing:.02em}
.dot{width:9px;height:9px;border-radius:50%;background:var(--green);flex:none}
.tile{flex:none;border-radius:10px;background:var(--bronze);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center}
.tile small{font:600 11px/1 var(--sans);letter-spacing:.12em}
.tile b{font:600 30px/1 var(--serif);margin-top:3px;font-variant-numeric:lining-nums}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px}
.muted{color:var(--ink2)}
`;

const page = (title, css, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=390,initial-scale=1"><title>${title}</title>
<style>${base}${css}</style></head><body>${body}<div class="home"></div></body></html>`;

const statusBar = `<div class="sb"><span>9:41</span>${statusGlyphs}</div>`;
const header = `<div class="hd"><div class="btn" aria-label="Back">${I("back")}</div><div class="wm">OneShort<b>.</b></div><div class="btn" aria-label="Share">${I("share")}</div></div>`;
const cta = (label, arrow = false) => `<div class="cta-bar"><button class="cta">${label}${arrow ? I("arrow", 20) : ""}</button></div>`;
const segs = (n = 11, filled = 10) => Array.from({ length: n }, (_, k) => `<i class="${k < filled ? "on" : ""}"></i>`).join("");

/* =========================================================
   OPTION A — Premium Classic (follows the owner's reference)
   ========================================================= */
const cssA = `
.cover{height:200px;background:url("${IMG}/batting-action.jpg") 50% 34%/cover;filter:saturate(.86) sepia(.12)}
.id{position:relative;padding:0 20px}
.id .avatar{position:absolute;left:20px;top:-64px;width:100px;height:100px;font-size:40px}
.status{display:flex;justify-content:flex-end;align-items:center;gap:8px;height:44px;font-weight:500;font-size:15px}
.label{display:flex;align-items:center;gap:14px;margin-top:4px;font:600 12px/1 var(--sans);letter-spacing:.2em;color:var(--bronze)}
.label::after{content:"";flex:1;height:1px;background:var(--bronze);opacity:.7}
h1{font:700 37px/1.08 var(--serif);letter-spacing:-.012em;color:var(--bronze-d);margin-top:6px;color:#4A2F1A}
.loc{display:flex;align-items:center;gap:6px;margin-top:4px;font-size:15px;color:var(--ink)}
.loc .i{color:var(--ink)}
.row{display:flex;align-items:center;gap:16px;height:72px;margin-top:14px;border-top:1px solid rgba(135,83,38,.55);border-bottom:1px solid rgba(135,83,38,.55)}
.row .t{flex:1;min-width:0}
.row .t b{display:block;font:700 23px/1.1 var(--serif);color:var(--ink)}
.row .t span{display:block;font-size:14px;color:var(--ink2);margin-top:3px;white-space:nowrap}
.row.p{gap:12px}.row.p .ic{width:40px}.row.p .vr{margin-left:0}.row.p .t span{font-size:13px}
.row .ic{width:52px;display:grid;place-items:center;color:var(--ink)}
.row .vr{width:1px;height:40px;background:var(--line);margin-left:-4px}
.rating{text-align:right;line-height:1}
.rating b{font:700 27px/1 var(--serif);color:var(--bronze-d);font-variant-numeric:lining-nums;white-space:nowrap}
.rating b i{font:500 13px/1 var(--sans);font-style:normal;color:var(--ink2)}
.rating small{display:block;margin-top:4px;font:500 11px/1 var(--sans);color:var(--ink2);white-space:nowrap}
h2{font:700 25px/1 var(--serif);color:var(--ink);margin:16px 0 10px}
.m{padding:14px 16px}
.m .top{display:flex;align-items:center;gap:14px}
.m .tile{width:56px;height:58px}
.m .vr{width:1px;align-self:stretch;background:var(--line)}
.m .tx b{display:block;font:600 16.500px/1.2 var(--sans);letter-spacing:-.01em}
.m .tx span{display:block;font-size:14.500px;color:var(--ink);margin-top:4px}
.m .tx .w{display:flex;align-items:center;gap:6px;margin-top:8px}
.sq{display:flex;align-items:center;margin-top:14px}
.sq .s{display:flex;gap:5px;flex:1}
.sq .s i{width:15px;height:24px;border-radius:5px;border:1.5px solid var(--bronze);background:transparent}
.sq .s i.on{background:var(--bronze)}
.sq .vr{width:1px;height:32px;background:var(--line);margin:0 12px}
.sq .c{font-size:13.500px;line-height:1.25;color:var(--ink);width:70px}
.need{display:flex;align-items:center;gap:10px;margin-top:12px;padding-left:4px;font-size:15px;font-weight:500}
.need .i{color:var(--bronze)}
.link{display:flex;align-items:center;gap:12px;height:54px;padding:0 14px 0 16px;margin-top:10px;font:600 15.500px/1 var(--sans)}
.link span{flex:1}
`;
const idA = (role, name, initials, status) => `
<div class="cover"></div>
<div class="id">
  <div class="avatar"><span>${initials}</span></div>
  <div class="status"><i class="dot"></i>${status}</div>
  <div class="label">${role}</div>
  <h1>${name}</h1>
  <div class="loc">${I("pin", 20)}Noida, UP</div>`;

const aCaptain = page("Option A — Captain", cssA, `${statusBar}${header}${idA("CAPTAIN", "Arjun Mehra", "AM", "Recruiting")}
  <div class="row"><div class="ic">${crest(46)}</div><div class="t"><b>Noida Knights</b><span>18 players · T20</span></div>${I("chevron", 22)}</div>
  <h2>Next match</h2>
  <div class="card m">
    <div class="top"><div class="tile"><small>SUN</small><b>27</b></div><div class="vr"></div><div class="tx"><b>Sector 150 Sports Ground</b><span>7:00 AM · ₹650 per player</span></div></div>
    <div class="sq"><div class="s">${segs()}</div><div class="vr"></div><div class="c">10 of 11 confirmed</div></div>
  </div>
  <div class="need">${I("ball", 24)}Need 1 fast bowler</div>
</div>${cta("Request to join match")}`);

const aPlayer = page("Option A — Player", cssA, `${statusBar}${header}${idA("PLAYER", "Kabir Singh", "KS", "Available Sunday")}
  <div class="row p"><div class="ic">${I("ball", 36)}</div><div class="vr"></div><div class="t"><b>Fast bowler</b><span>Right-arm fast · Right-hand bat</span></div><div class="rating"><b>7.4<i> /10</i></b><small>Self-assessed</small></div></div>
  <h2>Availability</h2>
  <div class="card m">
    <div class="top"><div class="tile" style="height:66px"><small>SUN</small><b>27</b></div><div class="vr"></div><div class="tx"><b>Sunday morning</b><span>6:00 AM – 11:00 AM</span><span class="w">${I("pin", 18)}Within 10 km of Sector 150</span></div></div>
  </div>
  <div class="card link">${I("external", 22)}<span>View CricHeroes profile</span>${I("chevron", 20)}</div>
</div>${cta("Invite to match")}`);

/* =========================================================
   OPTION B — Modern Athletic
   ========================================================= */
const cssB = `
.hero{position:relative;height:396px;color:#fff;overflow:hidden;background:#2a1f18}
.hero .ph{position:absolute;inset:0;background-size:cover;filter:saturate(.8) sepia(.18) contrast(1.02)}
.hero::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(26,18,13,.8) 0,rgba(26,18,13,.5) 20%,rgba(26,18,13,.06) 38%,rgba(26,18,13,.1) 50%,rgba(26,18,13,.93) 93%)}
.hero>*{position:relative;z-index:1}
.hero .ph{z-index:0}
.hero .hd .btn{color:#fff;width:40px;height:40px;margin:0 4px;border-radius:50%;background:rgba(26,18,13,.38)}
.hero .wm{color:#fff}.hero .wm b{color:#E2B98C}
.who{position:absolute!important;left:20px;right:20px;bottom:48px;display:flex;align-items:flex-end;gap:14px}
.who .avatar{width:60px;height:60px;font-size:25px;box-shadow:0 0 0 3px #FAF8F2}
.who .avatar::after{inset:4px}
.tag{font:700 11px/1 var(--sans);letter-spacing:.2em;color:#E2B98C}
.who h1{font:800 32px/1.05 var(--sans);letter-spacing:-.028em;margin-top:6px}
.meta{position:absolute!important;left:20px;right:20px;bottom:44px}
.facts{position:relative;z-index:2;margin:-30px 16px 0;display:flex;background:#fff;border:1px solid var(--line);border-radius:16px;box-shadow:0 10px 26px rgba(48,35,28,.10)}
.facts>div{flex:1;padding:12px 6px 12px 14px;min-width:0}
.facts>div+div{border-left:1px solid var(--line)}
.facts small{display:block;font:600 10.500px/1 var(--sans);letter-spacing:.1em;text-transform:uppercase;color:var(--ink2)}
.facts b{display:block;font:700 17.500px/1.1 var(--sans);letter-spacing:-.02em;margin-top:7px;white-space:nowrap}
.facts b i{font:500 12px/1 var(--sans);font-style:normal;color:var(--ink2);letter-spacing:0}
.facts span{display:block;font-size:12px;color:var(--ink2);margin-top:3px;white-space:nowrap}
.facts .ok{color:var(--green);font-weight:600}
.sub{display:flex;align-items:center;gap:8px;margin:12px 20px 0;font-size:13.500px;color:var(--ink2)}
.sub .pill{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:13px;background:var(--green-s);color:var(--green);font-weight:600;font-size:12.500px}
.sub .pill .dot{width:7px;height:7px}
.sub .sp{flex:1}
.body{padding:0 16px}
.chips{display:flex;gap:8px;margin-top:12px}
.chip{flex:1;height:44px;display:flex;align-items:center;gap:8px;padding:0 12px;border-radius:12px;background:var(--tint);font:600 14px/1 var(--sans);color:var(--bronze-d)}
h2{font:700 12px/1 var(--sans);letter-spacing:.14em;text-transform:uppercase;color:var(--ink2);margin:16px 4px 8px;display:flex;justify-content:space-between}
h2 em{font-style:normal;color:var(--bronze);letter-spacing:.04em;text-transform:none;font-size:13px}
.m{padding:14px}
.m .top{display:flex;align-items:center;gap:12px}
.tile{background:var(--ink);width:52px;height:56px;border-radius:12px}
.tile b{font:800 24px/1 var(--sans);letter-spacing:-.02em;margin-top:4px}
.tile small{font-size:10.500px;color:#E2B98C}
.m .tx{flex:1;min-width:0}
.m .tx b{display:block;font:700 16.500px/1.2 var(--sans);letter-spacing:-.015em}
.m .tx span{display:flex;align-items:center;gap:5px;font-size:13.500px;color:var(--ink2);margin-top:3px}
.bar{display:flex;gap:3px;margin-top:14px}
.bar i{flex:1;height:7px;border-radius:4px;background:#E9DCCB}
.bar i.on{background:var(--bronze)}
.cap{display:flex;justify-content:space-between;margin-top:7px;font-size:13px;color:var(--ink2)}
.cap b{color:var(--bronze);font-weight:700}
.need{display:flex;align-items:center;gap:10px;margin-top:12px;height:44px;padding:0 12px;border-radius:12px;background:var(--tint);color:var(--bronze-d);font:700 14.500px/1 var(--sans)}
.need span{flex:1}
.team{display:flex;align-items:center;gap:12px;margin-top:10px;height:60px;padding:0 12px 0 14px}
.team .t{flex:1}.team .t b{display:block;font:700 16.500px/1.2 var(--sans);letter-spacing:-.015em}.team .t span{font-size:13px;color:var(--ink2)}
.link{display:flex;align-items:center;gap:10px;height:50px;padding:0 12px 0 14px;margin-top:8px;font:600 15px/1 var(--sans)}
.link span{flex:1}
.cta{border-radius:14px;font-weight:700}
`;
const heroB = (img, pos, role, name, initials) => `
<div class="hero"><div class="ph" style="background-image:url('${IMG}/${img}');background-position:${pos}"></div>
  ${statusBar}${header}
  <div class="who"><div class="avatar"><span>${initials}</span></div><div><div class="tag">${role}</div><h1>${name}</h1></div></div>
</div>`;

const bCaptain = page("Option B — Captain", cssB, `${heroB("batting-action.jpg", "66% 50%", "CAPTAIN", "Arjun Mehra", "AM")}
<div class="facts"><div><small>Players</small><b>18</b><span>in the squad</span></div><div><small>Format</small><b>T20</b><span>Noida Knights</span></div><div><small>Next match</small><b>Sun 27</b><span class="ok">1 spot open</span></div></div>
<div class="sub">${I("pin", 16)}Noida, UP<span class="sp"></span><span class="pill"><i class="dot"></i>Recruiting</span></div>
<div class="body">
  <h2>Next match <em>Noida Knights</em></h2>
  <div class="card m">
    <div class="top"><div class="tile"><small>SUN</small><b>27</b></div><div class="tx"><b>Sector 150 Sports Ground</b><span>7:00 AM · ₹650 per player</span></div>${crest(34)}</div>
    <div class="bar">${segs()}</div>
    <div class="cap"><span>10 of 11 confirmed</span><b>1 spot left</b></div>
    <div class="need">${I("ball", 22)}<span>Need 1 fast bowler</span></div>
  </div>
</div>${cta("Request to join match", true)}`);

const bPlayer = page("Option B — Player", cssB, `${heroB("club-ground.jpg", "6% 50%", "PLAYER", "Kabir Singh", "KS")}
<div class="facts"><div><small>Role</small><b>Fast bowler</b><span>Right-arm fast</span></div><div><small>Rating</small><b>7.4<i> /10</i></b><span>Self-assessed</span></div><div><small>Available</small><b>Sun 27</b><span class="ok">6 – 11 AM</span></div></div>
<div class="sub">${I("pin", 16)}Noida, UP<span class="sp"></span><span class="pill"><i class="dot"></i>Available Sunday</span></div>
<div class="body">
  <div class="chips"><div class="chip">${I("ball", 20)}Right-arm fast</div><div class="chip">${I("bat", 20)}Right-hand bat</div></div>
  <h2>Availability</h2>
  <div class="card m"><div class="top"><div class="tile"><small>SUN</small><b>27</b></div><div class="tx"><b>Sunday morning · 6:00 – 11:00 AM</b><span>${I("pin", 16)}Within 10 km of Sector 150</span></div></div></div>
  <div class="card link">${I("external", 20)}<span>View CricHeroes profile</span>${I("chevron", 18)}</div>
</div>${cta("Invite to match", true)}`);

/* =========================================================
   OPTION C — Premium Player Card
   ========================================================= */
const cssC = `
.pc{position:relative;width:318px;height:432px;margin:6px auto 0;border-radius:20px;background:#FFFDF8;border:1.5px solid var(--bronze);box-shadow:0 14px 34px rgba(99,64,31,.16),0 2px 6px rgba(99,64,31,.08)}
.pc::before{content:"";position:absolute;inset:5px;border-radius:15px;border:1px solid rgba(135,83,38,.6);pointer-events:none}
.pc .mi{display:flex;justify-content:space-between;align-items:center;height:36px;padding:8px 22px 0;font:700 9px/1 var(--sans);letter-spacing:.3em;color:var(--bronze)}
.pc .mi i{flex:1;height:1px;background:rgba(135,83,38,.4);margin:0 10px}
.arch{margin:2px 20px 0;height:164px;border-radius:139px 139px 0 0;background:url("${IMG}/batting-action.jpg") 0 0/585px auto;filter:sepia(.5) saturate(.62) brightness(1.1) contrast(.92);border:1px solid rgba(135,83,38,.5)}
.pc .avatar{position:absolute;left:50%;top:128px;margin-left:-62px;width:124px;height:124px;font-size:50px;box-shadow:0 0 0 4px #FFFDF8,0 0 0 5px rgba(135,83,38,.55),0 10px 22px rgba(48,35,28,.18)}
.pc .avatar::after{inset:6px}
.medal{position:absolute;left:50%;top:206px;margin-left:36px;width:54px;height:54px;border-radius:50%;background:var(--bronze);color:#fff;display:grid;place-items:center;box-shadow:0 0 0 3px #FFFDF8,0 4px 10px rgba(48,35,28,.2)}
.medal::after{content:"";position:absolute;inset:3px;border-radius:50%;border:1px solid rgba(255,255,255,.55)}
.medal b{font:700 25px/1 var(--serif);transform:translateY(-1px);font-variant-numeric:lining-nums}
.badge{position:absolute;left:50%;top:204px;margin-left:36px;filter:drop-shadow(0 4px 8px rgba(48,35,28,.22))}
.nm{margin-top:58px;text-align:center;font:700 32px/1 var(--serif);font-variant-caps:small-caps;letter-spacing:.035em;color:#4A2F1A}
.orn{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:9px}
.orn i{width:44px;height:1px;background:rgba(135,83,38,.55)}
.orn b{width:5px;height:5px;background:var(--bronze);transform:rotate(45deg)}
.rl{margin-top:9px;text-align:center;font:700 11.500px/1 var(--sans);letter-spacing:.22em;color:var(--bronze)}
.st{margin-top:7px;text-align:center;font-size:13.500px;color:var(--ink2)}
.st b{color:var(--ink);font-weight:600}
.rt{margin-top:5px;text-align:center;font-size:12.500px;color:var(--ink2)}.rt b{color:var(--bronze-d);font-weight:700}
.ft{position:absolute;left:20px;right:20px;bottom:14px;height:36px;border-top:1px solid rgba(135,83,38,.35);display:flex;align-items:center;justify-content:space-between;font-size:13px;font-weight:500}
.ft span{display:flex;align-items:center;gap:6px}
.below{padding:0 20px}
.m{padding:12px 14px;margin-top:16px}
.m .top{display:flex;align-items:center;gap:14px}
.m .tile{width:52px;height:56px}
.m .tile b{font-size:28px}
.m .vr{width:1px;align-self:stretch;background:var(--line)}
.m .tx b{display:block;font:600 16px/1.2 var(--sans);letter-spacing:-.01em}
.m .tx span{display:flex;align-items:center;gap:5px;font-size:13.500px;color:var(--ink2);margin-top:3px}
.sq{display:flex;align-items:center;gap:12px;margin-top:12px}
.sq .s{display:flex;gap:4px;flex:1}
.sq .s i{flex:1;height:8px;border-radius:4px;border:1.5px solid var(--bronze)}
.sq .s i.on{background:var(--bronze)}
.sq .c{font-size:13px;color:var(--ink);white-space:nowrap}
.need{display:flex;align-items:center;gap:10px;margin-top:12px;padding-left:4px;font-size:15px;font-weight:500}
.need .i{color:var(--bronze)}
.link{display:flex;align-items:center;gap:12px;height:50px;padding:0 14px 0 16px;margin-top:10px;font:600 15px/1 var(--sans)}
.link span{flex:1}
`;
const cardC = (kind, name, initials, emblem, role, style, status, extra = "") => `
<div class="pc">
  <div class="mi">ONESHORT<i></i>${kind}</div>
  <div class="arch"></div>
  <div class="avatar"><span>${initials}</span></div>
  ${emblem}
  <div class="nm">${name}</div>
  <div class="orn"><i></i><b></b><i></i></div>
  <div class="rl">${role}</div>
  <div class="st">${style}</div>
  ${extra}
  <div class="ft"><span>${I("pin", 16)}Noida, UP</span><span><i class="dot" style="width:8px;height:8px"></i>${status}</span></div>
</div>`;

const cCaptain = page("Option C — Captain", cssC, `${statusBar}${header}
${cardC("CAPTAIN", "Arjun Mehra", "AM", `<div class="badge">${crest(46)}</div>`, "CAPTAIN · NOIDA KNIGHTS", "18 players · T20", "Recruiting", `<div class="rt">Next match <b>Sun 27</b> · 1 spot open</div>`)}
<div class="below">
  <div class="card m">
    <div class="top"><div class="tile"><small>SUN</small><b>27</b></div><div class="vr"></div><div class="tx"><b>Sector 150 Sports Ground</b><span>7:00 AM · ₹650 per player</span></div></div>
    <div class="sq"><div class="s">${segs()}</div><div class="c">10 of 11 confirmed</div></div>
  </div>
  <div class="need">${I("ball", 24)}Need 1 fast bowler</div>
</div>${cta("Request to join match")}`);

const cPlayer = page("Option C — Player", cssC, `${statusBar}${header}
${cardC("PLAYER", "Kabir Singh", "KS", `<div class="medal"><b>7.4</b></div>`, "FAST BOWLER", "Right-arm fast · Right-hand bat", "Available Sunday", `<div class="rt"><b>7.4 / 10</b> · Self-assessed rating</div>`)}
<div class="below">
  <div class="card m"><div class="top"><div class="tile" style="height:62px"><small>SUN</small><b>27</b></div><div class="vr"></div><div class="tx"><b>Sunday morning</b><span>6:00 AM – 11:00 AM</span><span>${I("pin", 16)}Within 10 km of Sector 150</span></div></div></div>
  <div class="card link">${I("external", 22)}<span>View CricHeroes profile</span>${I("chevron", 20)}</div>
</div>${cta("Invite to match")}`);

/* icon sheet (reference for implementation) */
const iconSheet = `<!doctype html><html><head><meta charset="utf-8"><style>${base}
html,body{height:auto;width:390px}body{padding:24px 20px;height:auto}
h3{font:700 24px/1 var(--serif);margin-bottom:16px}
.g{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.g div{background:#fff;border:1px solid var(--line);border-radius:12px;height:84px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;font-size:11px;color:var(--ink2)}
.g .i{color:var(--ink)}</style></head><body><h3>Icon set · 1.6px stroke</h3><div class="g">
${Object.keys(P).map((k) => `<div>${I(k, 28)}${k}</div>`).join("")}<div>${crest(30)}crest</div></div></body></html>`;

const out = {
  "option-a-captain": aCaptain, "option-a-player": aPlayer,
  "option-b-captain": bCaptain, "option-b-player": bPlayer,
  "option-c-captain": cCaptain, "option-c-player": cPlayer,
  "icons": iconSheet,
};
for (const [k, v] of Object.entries(out)) writeFileSync(resolve(here, `${k}.html`), v);
console.log("built", Object.keys(out).join(", "));
