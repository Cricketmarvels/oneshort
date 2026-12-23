/** Everything you are likely to change lives here: the made-up demo data, the captions and the timings. */
export const DEMO = {
  team: "Noida Knights", match: "Sunday T20", ground: "Sector 150 Sports Ground", area: "Sector 150", city: "Noida",
  location: { lat: 28.4336, lng: 77.4787 },
  captain: "Aarav Mehta",
  record: { won: 14, lost: 6, tied: 1, no_result: 1 },
  // nine teammates + the captain = 10 confirmed of 11
  teammates: [["Rohan Verma", "batsman"], ["Dev Kapoor", "batsman"], ["Imran Sheikh", "wicketkeeper"], ["Sahil Bansal", "all_rounder"], ["Nikhil Rao", "batsman"],
              ["Tushar Jain", "bowler"], ["Manav Gill", "all_rounder"], ["Varun Nair", "batsman"], ["Yash Thakur", "bowler"]],
  // players who said they are free near the ground on Sunday morning; the first one accepts in the demo
  nearby: [["Arnav Chauhan", "bowler"], ["Zaid Qureshi", "bowler"], ["Pranav Joshi", "bowler"]],
  ask: "Need 1 fast bowler for Sunday at 7 AM, Sector 150 Noida",
  expenses: [["Ground booking", "ground", 5500], ["Cricket balls", "balls", 1100], ["Umpire charges", "umpire", 1100]],
};

/**
 * The film. Times are seconds. One bar of the music is 2.5 s (96 BPM), and every scene starts on a bar.
 *
 * A phone "step" shows one captured screen from shots/:
 *   shot    file name without .png
 *   t       when it appears
 *   cam     [zoom, focusY]      focusY is 0 (top of the screen) to 1 (bottom); zoom 1 shows the whole phone
 *   tap     [x, y, atSeconds]   draws a finger tap at that point of the screen (0..1), camTap moves the camera there first
 *   cut     true = no cross-fade (used while the request is being typed)
 *   split   true = small, side by side with the other phone
 *   snap    true = the camera jumps to this step (a new page opening at its top) instead of gliding
 */
export const REEL = {
  fps: 30,
  duration: 57.5,
  captions: [
    { start: 5, end: 12.5, kicker: "Create", html: "Create your match <em>in seconds.</em>" },
    { start: 12.5, end: 20, kicker: "Invite", html: "Invite. Confirm. <em>Build your XI.</em>", dots: [[12.5, 1], [16.4, 4], [17.4, 7], [18.4, 10]] },
    { start: 20, end: 32.5, kicker: "One Short?", html: "One player short? <em data-at='30'>Not anymore.</em>", note: "Free players nearby are asked. The first to accept gets in.", dots: [[20, 10], [30, 11]] },
    { start: 32.5, end: 40, kicker: "Play", html: "Focus on <em>the game.</em>", note: "<span data-at='36.4'>Afterwards, tell OneShort how it went.</span>" },
    { start: 40, end: 50, kicker: "Split", html: "No more chasing <em>calculations.</em>", note: "OneShort tracks who has paid. Money moves by UPI or cash." },
  ],
  hook: {
    start: 0, end: 5,
    line1: "Being a cricket captain is <em>not easy.</em>",
    chats: ["Bhai, Sunday pakka?", "Can't make it, office work", "Ground booked or not?", "Who is bringing the balls?", "Kitna dena hai?", "I'm out this week, sorry"],
    line2: "11 players. 10 confirmed.", line3: "One short.", switchAt: 2.7,
  },
  phoneA: [
    // scene 2: create the match
    { shot: "01-home", t: 5.0, cam: [1, 0.5], camTap: [1.45, 0.72], tap: [0.72, 0.752, 6.55] },
    { shot: "02-new-format", t: 6.85, cam: [1.3, 0.32], camTap: [1.3, 0.8], tap: [0.5, 0.948, 7.75] },
    { shot: "04-new-venue-picked", t: 8.0, cam: [1.4, 0.3], snap: true },
    { shot: "05-new-date", t: 9.05, cam: [1.4, 0.26] },
    { shot: "06-new-review", t: 10.0, cam: [1.3, 0.3], camTap: [1.3, 0.8], tap: [0.59, 0.948, 10.95] },
    { shot: "07-match-created", t: 11.2, cam: [1.4, 0.22], snap: true },
    // scene 3: build the XI
    { shot: "08-invite-link", t: 12.5, cam: [1.4, 0.42], tap: [0.29, 0.562, 13.75] },
    { shot: "10-team-players", t: 14.05, cam: [1.3, 0.55] },
    { shot: "09-squad-01", t: 15.4, cam: [1.55, 0.2] },
    { shot: "09-squad-04", t: 16.4, cam: [1.55, 0.2] },
    { shot: "09-squad-07", t: 17.4, cam: [1.55, 0.2] },
    { shot: "09-squad-10", t: 18.4, cam: [1.55, 0.2] },
    // scene 4: One Short?  (the typed request is added below, one picture per word)
    { shot: "11-os-00", t: 20.0, cam: [1.4, 0.42] },
    { shot: "12-os-check", t: 23.5, cam: [1.45, 0.34] },
    { shot: "13-os-who", t: 24.9, cam: [1.45, 0.36], tap: [0.5, 0.60, 25.95] },
    { shot: "14-os-searching", t: 26.2, cam: [1.3, 0.42] },
    { shot: "14-os-searching", t: 27.2, split: true },
    { shot: "18-os-filled", t: 30.0, split: true },
    { shot: "19-squad-11", t: 31.0, cam: [1.55, 0.2] },
    { hide: true, t: 32.5 },
    // scene 5: the result, after the match
    { shot: "20-result-ask", t: 36.3, cam: [1.3, 0.62], tap: [0.27, 0.67, 37.75] },
    { shot: "21-result-saved", t: 38.0, cam: [1.3, 0.66] },
    // scene 6: expenses, split, share, track
    { shot: "23-exp-0", t: 40.0, cam: [1.4, 0.4] },
    { shot: "23-exp-1-typed", t: 40.45, cam: [1.4, 0.4], tap: [0.5, 0.626, 40.85] },
    { shot: "23-exp-1-added", t: 41.0, cam: [1.4, 0.4] },
    { shot: "23-exp-2-typed", t: 41.4, cam: [1.4, 0.4], tap: [0.5, 0.64, 41.8] },
    { shot: "23-exp-2-added", t: 41.95, cam: [1.4, 0.4] },
    { shot: "23-exp-3-typed", t: 42.35, cam: [1.4, 0.44], tap: [0.5, 0.727, 42.75] },
    { shot: "23-exp-3-added", t: 42.9, cam: [1.4, 0.36] },
    { shot: "24-fee-total", t: 43.5, cam: [1.4, 0.3] },
    { shot: "27-preview", t: 44.9, cam: [1.4, 0.36] },
    { shot: "28-message", t: 45.8, cam: [1.4, 0.4] },
    { shot: "28-share-button", t: 46.65, cam: [1.4, 0.6], tap: [0.5, 0.78, 47.3] },
    { shot: "31-collect", t: 47.55, cam: [1.45, 0.3] },
    { shot: "32-collect-list", t: 48.7, cam: [1.4, 0.42] },
    { hide: true, t: 50 },
  ],
  typing: { from: "11-os-", words: DEMO.ask.split(" ").length, start: 20.55, every: 0.19, cam: [1.4, 0.42] },
  phoneB: [
    { shot: "15-player-notification", t: 27.2, split: true, tap: [0.54, 0.143, 28.2] },
    { shot: "16-player-invite", t: 28.4, split: true, tap: [0.735, 0.634, 29.45] },
    { shot: "17-player-accepted", t: 29.65, split: true },
    { hide: true, t: 30.9 },
  ],
  splitLabels: { start: 27.2, end: 30.9, a: "Captain", b: "Player nearby" },
  ground: { start: 32.5, end: 36.3, shout: "Chauka!" },
  sum: { start: 43.5, end: 45.75, total: DEMO.expenses.reduce((a, e) => a + e[2], 0), players: 11 },
  end: {
    start: 50, name: "OneShort", line: "Captain the game. <em>Not the chaos.</em>", words: ["Create.", "Invite.", "Play.", "Split."],
    url: "oneshort.co", cta: "Try OneShort today.", small: "Real OneShort screens. The team, players and amounts shown are made up.",
  },
  cover: { shot: "18-os-filled", kicker: "For cricket captains", html: "One player short? <em>Not anymore.</em>", sub: "Create. Invite. Play. Split." },
};
