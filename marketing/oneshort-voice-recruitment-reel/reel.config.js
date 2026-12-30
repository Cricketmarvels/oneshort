/**
 * The film, as data. Change words and timings here; reel.html draws it, audio.py scores it, subtitles.mjs writes the .srt.
 * Times are seconds. Two cuts share the same parts: `main` (the full story) and `short` (15 seconds, for Stories and ads).
 *
 * A phone "step" shows one captured screen from shots/:
 *   shot   file name without .png          t     when it appears
 *   cam    [zoom, focusY]  focusY 0..1 down the screen       snap  the camera jumps (a new page) instead of gliding
 *   tap    [x, y, atSeconds]  a finger tap at that point of the screen (0..1); camTap moves the camera there first
 *   split  small, side by side with the other phone           cut   no cross-fade
 * A `seq` step plays the numbered pictures of the sentence being heard: { seq: "20-hi-2-heard-", count, t, until }.
 */
export { DEMO } from "./reel.data.js";

// where the buttons sit on the captured screens (from shots/taps.json)
const TAP = { hindi: [0.892, 0.364], english: [0.744, 0.364], mic: [0.897, 0.299], start: [0.5, 0.802], note: [0.5385, 0.159], accept: [0.7346, 0.667] };
const VOICE = [1.5, 0.33], REVIEW = [1.34, 0.3], STARTBTN = [1.34, 0.66], SEARCH = [1.42, 0.3], SQUAD = [1.42, 0.3], NOTEV = [1.4, 0.2], INVITE = [1.3, 0.5];

/** What the captain and the player say. `sub` is the on-screen subtitle (Roman Hindi / English); *stars* mark the emphasised words. */
const LINES = {
  s1: { who: "Captain", say: "Arey yaar! Kal subah match hai aur abhi mana kar raha hai?", sub: ["AREY YAAR!", "*KAL SUBAH MATCH HAI*", "AUR ABHI MANA KAR RAHA HAI?"] },
  s2: { who: "Captain", say: "Ab itni raat ko fast bowler kahaan se laaun?", sub: ["AB ITNI RAAT KO", "*FAST BOWLER* KAHAAN SE LAAUN?"] },
  s3a: { who: "Captain", say: "Yaar, groceries toh minutes mein mil jaati hain… Cricket ka player bhi aise hi mil jaata toh?", sub: ["GROCERIES TOH *MINUTES MEIN*", "MIL JAATI HAIN…", "CRICKET KA PLAYER BHI", "*AISE HI* MIL JAATA TOH?"] },
  s3b: { who: "Captain", say: "Ek minute… OneShort!", sub: ["EK MINUTE… *ONESHORT!*"] },
  s4: { who: "Captain (to the phone, in Hindi)", say: "कल सुबह सात बजे नोएडा सेक्टर 150 में एक फास्ट बॉलर चाहिए। छह सौ पचास रुपये मैच फीस है।",
        roman: "Kal subah saat baje Noida Sector ek sau pachaas mein ek fast bowler chahiye. Chhe sau pachaas rupaye match fees hai.",
        sub: ["KAL SUBAH SAAT BAJE,", "NOIDA SECTOR 150 MEIN", "EK *FAST BOWLER* CHAHIYE.", "*₹650* MATCH FEES HAI."] },
  s5: { who: "Captain (to the phone, in English)", say: "Find me one fast bowler for tomorrow at seven AM in Noida.", sub: ["FIND ME ONE *FAST BOWLER*", "FOR TOMORROW AT SEVEN AM", "IN NOIDA."] },
  s6: { who: "Captain", say: "Bas! Ab OneShort dhoondhega.", sub: ["BAS! AB *ONESHORT* DHOONDHEGA."] },
  s7: { who: "Player nearby", say: "Kal match? Perfect!", sub: ["KAL MATCH? *PERFECT!*"] },
  s8: { who: "Captain", say: "Ek ghante ke andar player mil gaya! Ab captaincy karo… phone pe jugaad nahi.", sub: ["EK GHANTE KE ANDAR", "*PLAYER MIL GAYA!*", "AB *CAPTAINCY* KARO…", "PHONE PE JUGAAD NAHI."] },
  s9: { who: "Voiceover", say: "Player chahiye? Bas bol do. OneShort.", sub: ["PLAYER CHAHIYE? *BAS BOL DO.*"] },
  q1: { who: "Captain", say: "Ab bowler kahaan se laaun?", sub: ["AB *BOWLER* KAHAAN SE LAAUN?"] },
  q2: { who: "Captain (to the phone, in Hindi)", say: "कल सुबह एक फास्ट बॉलर चाहिए।", roman: "Kal subah ek fast bowler chahiye.", sub: ["KAL SUBAH EK *FAST BOWLER* CHAHIYE."] },
};
const MESSAGE = { group: "Sunday Cricket Gang", from: "Vikram", text: ["Bhai, kal nahi aa paunga.", "Urgent kaam aa gaya hai. Sorry!"], time: "8:00", day: "Saturday" };
const END = { name: "OneShort", line: "Never be OneShort again.", sub: "Find players. Complete your squad.", url: "oneshort.co", cta: "Install OneShort today.",
              small: "Real OneShort screens. The team, players and match shown are made up." };
const NOTE = "Illustrative scenario. Availability may vary.";

export const CUTS = {
  // ─────────────────────────────── the full story ───────────────────────────────
  main: {
    fps: 30, duration: 51, file: "oneshort-player-chahiye-reel",
    night: { until: 13.4 },                          // evening at home; the screen turns to OneShort's ivory when he remembers the app
    lock: { start: 0, end: 4.4, at: 0.25, ...MESSAGE },
    replies: { start: 4.4, end: 7.6, shortAt: 6.15, line1: "10 CONFIRMED.", line2: "1 PLAYER SHORT.",
               items: [["Rohan", "Bhai, out of station hoon."], ["Dev", "Kal already match hai."], ["Nikhil", "Sunday family function hai."], ["Tushar", "Seen ✓✓"]] },
    hook: { start: 7.6, end: 15.2, revealAt: 13.4, a: ["GROCERIES?", "MINUTES MEIN."], aAt: 7.9, b: ["CRICKET KA", "PLAYER?"], bAt: 10.6, tag: ["PLAYER CHAHIYE?", "BAS BOL DO."] },
    phoneA: [
      { shot: "10-find-empty", t: 15.2, cam: VOICE, tap: [...TAP.hindi, 15.75] },
      { shot: "20-hi-0-language", t: 15.9, cam: VOICE, tap: [...TAP.mic, 16.3], cut: true },
      { shot: "20-hi-1-listening", t: 16.42, cam: VOICE, cut: true },
      { seq: "20-hi-2-heard-", count: 19, t: 16.75, until: 23.2, cam: VOICE },
      { shot: "20-hi-3-filled", t: 23.4, cam: VOICE },
      { shot: "30-en-0-language", t: 24.0, cam: VOICE, tap: [...TAP.mic, 24.45], flash: true },
      { shot: "30-en-1-listening", t: 24.58, cam: VOICE, cut: true },
      { seq: "30-en-2-heard-", count: 11, t: 24.85, until: 28.2, cam: VOICE },
      { shot: "30-en-3-filled", t: 28.35, cam: VOICE },
      { shot: "41-review-top", t: 28.9, cam: REVIEW, snap: true },
      { shot: "42-review-start", t: 30.3, cam: STARTBTN, tap: [...TAP.start, 31.2] },
      { shot: "43-finding", t: 31.4, cam: SEARCH, snap: true },
      { shot: "44-invited", t: 32.5, cam: SEARCH },
      { hide: true, t: 33.6 },
      { shot: "60-filled", t: 37.15, cam: SEARCH, snap: true },
      { shot: "62-squad", t: 38.35, cam: SQUAD },
      { hide: true, t: 39.8 },
    ],
    phoneB: [
      { shot: "50-player-notification", t: 33.75, cam: NOTEV, tap: [...TAP.note, 34.4] },
      { shot: "51-player-invite", t: 34.6, cam: INVITE, tap: [...TAP.accept, 36.4], snap: true },
      { shot: "52-player-accepted", t: 36.6, cam: INVITE },
      { hide: true, t: 37.15 },
    ],
    listen: [{ start: 16.42, end: 23.4, label: "हिंदी", chips: [["Tomorrow · 7:00 AM", 18.2], ["Sector 150, Noida", 20.0], ["1 Fast bowler", 21.5], ["₹650 per player", 23.25]] },
             { start: 24.58, end: 28.6, label: "English", chips: [["1 Fast bowler", 25.9], ["Tomorrow · 7:00 AM", 27.3], ["Noida", 28.0]] }],
    heads: [
      { start: 0.35, end: 4.3, html: "EVERY CRICKET CAPTAIN'S <b>NIGHTMARE</b>", dark: true },
      { start: 15.35, end: 23.8, html: "<b>HINDI</b> MEIN BOLO.", kicker: "Speak your request" },
      { start: 24.0, end: 28.75, html: "OR JUST SAY IT IN <b>ENGLISH</b>.", kicker: "Same request, either language" },
      { start: 28.9, end: 33.45, html: "SAY IT. REVIEW IT.<br><b>INVITE.</b>", kicker: "Nothing is sent until you tap" },
      { start: 33.75, end: 37.05, html: "A NEARBY PLAYER GETS <b>THE INVITE.</b>", kicker: "On the player's phone · their choice" },
      { start: 37.15, end: 39.75, html: "PLAYER FOUND.<br><b>SQUAD COMPLETE.</b>", kicker: "11 / 11 confirmed" },
    ],
    story: { start: 37.6, end: 39.75, rows: [["8:00 PM", "One player short"], ["8:25 PM", "Asked on OneShort"], ["8:42 PM", "Squad complete"]] },
    note: { start: 36.6, end: 44.6, text: NOTE },
    solved: { start: 39.8, end: 45.4, line1: "PROBLEM SOLVED.", line2: "SQUAD COMPLETE.", dawnAt: 44.5 },
    ground: { start: 45.4, end: 47.9, releaseAt: 46.55, hitAt: 47.1, shout: "HOWZAT!", day: "Sunday · 7:00 AM" },
    end: { start: 47.8, ...END },
    lines: [["s1", 0.7, 4.35], ["s2", 4.85, 7.45], ["s3a", 7.85, 13.15], ["s3b", 13.45, 15.1], ["s4", 16.5, 23.35], ["s5", 24.6, 28.6], ["s6", 31.5, 33.5], ["s7", 34.8, 36.3], ["s8", 40.05, 44.75], ["s9", 48.0, 50.6]],
    sfx: { notify: [0.25, 33.75], buzz: [0.25], thud: [0.95, 6.15], pop: [4.5, 4.9, 5.3, 5.7], whoosh: [13.4, 28.85, 44.5], tap: [15.75, 24.0, 31.2, 34.4, 36.4], mic: [16.3, 24.45],
           heard: [23.4, 28.35], sent: [31.45], tick: [32.5, 32.7, 32.9], yes: [36.6], win: [37.25], release: [46.55], wicket: [47.1], cheer: [47.15], brand: [47.85] },
    music: [["tension", 0, 7.6], ["curious", 7.6, 13.4], ["drive", 13.4, 36.6], ["lift", 36.6, 45.4], ["sport", 45.4, 51]],
  },

  // ─────────────────────────────── 15 seconds ───────────────────────────────
  short: {
    fps: 30, duration: 15, file: "oneshort-player-chahiye-15sec",
    night: { until: 3.0 },
    lock: { start: 0, end: 3.1, at: 0.15, ...MESSAGE },
    phoneA: [
      { shot: "10-find-empty", t: 3.0, cam: VOICE, tap: [...TAP.hindi, 3.45] },
      { shot: "25-hs-0-language", t: 3.55, cam: VOICE, tap: [...TAP.mic, 3.9], cut: true },
      { shot: "25-hs-1-listening", t: 4.0, cam: VOICE, cut: true },
      { seq: "25-hs-2-heard-", count: 6, t: 4.25, until: 6.2, cam: VOICE },
      { shot: "25-hs-3-filled", t: 6.35, cam: VOICE },
      { shot: "41-review-top", t: 7.0, cam: REVIEW, snap: true },
      { shot: "42-review-start", t: 7.65, cam: STARTBTN, tap: [...TAP.start, 8.3] },
      { shot: "43-finding", t: 8.45, cam: SEARCH, snap: true },
      { hide: true, t: 9.2 },
      { shot: "60-filled", t: 10.75, cam: SEARCH, snap: true },
      { shot: "62-squad", t: 11.7, cam: SQUAD },
      { hide: true, t: 13.0 },
    ],
    phoneB: [
      { shot: "51-player-invite", t: 9.3, cam: INVITE, tap: [...TAP.accept, 10.15] },
      { shot: "52-player-accepted", t: 10.3, cam: INVITE },
      { hide: true, t: 10.75 },
    ],
    listen: [{ start: 4.0, end: 6.6, label: "हिंदी", chips: [["Tomorrow morning", 4.9], ["1 Fast bowler", 5.9]] }],
    heads: [
      { start: 0.25, end: 2.95, html: "10 CONFIRMED.<br><b>1 PLAYER SHORT.</b>", dark: true },
      { start: 3.15, end: 6.9, html: "PLAYER CHAHIYE?<br><b>BAS BOL DO.</b>", kicker: "Hindi or English" },
      { start: 7.0, end: 9.15, html: "REVIEW.<br><b>START INVITING.</b>", kicker: "Nothing is sent until you tap" },
      { start: 9.3, end: 10.7, html: "A NEARBY PLAYER <b>ACCEPTS.</b>", kicker: "On the player's phone · later that evening" },
      { start: 10.8, end: 12.95, html: "<b>11/11</b> CONFIRMED.", kicker: "Squad complete" },
    ],
    clock: { start: 8.7, end: 10.7, from: "8:25 PM", to: "8:42 PM", turnAt: 9.5 },   // makes clear the yes did not come at once
    note: { start: 8.7, end: 12.95, text: NOTE },
    end: { start: 13.0, ...END, line: "Player chahiye? Bas bol do.", sub: "", cta: "", small: "" },
    lines: [["q1", 1.45, 2.95], ["q2", 4.1, 6.3]],
    sfx: { notify: [0.15, 9.3], buzz: [0.15], thud: [0.8], whoosh: [3.0, 6.95], tap: [3.45, 8.3, 10.1], mic: [3.9], heard: [6.35], sent: [8.5], yes: [10.3], win: [10.65], brand: [13.05] },
    music: [["tension", 0, 3.0], ["drive", 3.0, 10.6], ["lift", 10.6, 13.0], ["sport", 13.0, 15]],
  },
};
export { LINES };

/** The three cover pictures. */
export const COVERS = {
  a: { file: "oneshort-cover-option-a", shot: "20-hi-2-heard-14", cam: [1.0, 0.3], l1: "PLAYER SHORT?", l2: "BAS BOL DO." },
  b: { file: "oneshort-cover-option-b", shot: "60-filled", cam: [1.0, 0.3], l1: "1 PLAYER SHORT.", l2: "PROBLEM SOLVED." },
  c: { file: "oneshort-cover-option-c", shot: "62-squad", cam: [1.0, 0.3], l1: "42 MINUTES.", l2: "SQUAD COMPLETE.", note: NOTE },
};
