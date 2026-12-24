# Home dashboards — test report

Date: 2026-12-24. Branch `feature/minimal-premium-dashboard` (uncommitted). Everything below was run on the isolated
local test stack with synthetic accounts. Nothing was run against UAT or production; no WhatsApp message or push
notification was sent.

## Results

| Check | Result |
|---|---|
| Type check (`tsc`) | Clean |
| Lint (`oxlint`) | No errors (warnings only, as before) |
| Production build (`vite build`) | Builds |
| Backend lint, types | Clean (ruff, mypy 207 files) |
| Backend tests | 498 passed |
| New dashboard browser tests (`e2e/dashboard.spec.ts`) | 11 passed |
| Full browser suite | 70 passed, 1 failed in the full run; that one passed on rerun (see below) |
| Screenshots at 320, 360, 375, 390, 393, 412, 430, 768, 1280 wide | 31 captures, none scrolls sideways |

The one failure in the full run was `switch.spec.ts` "a player turns on captain tools". It can only pass once per
fresh test database, because it permanently makes a seeded player a captain. After putting that test player back,
both tests in the file passed. The same behaviour exists on the current live code.

## What the new dashboard tests cover

**Captain**
- Photo card with the real squad count ("4 of 11 confirmed", "7 needed"), a wide photo (not a thumbnail), and all
  three actions inside the card.
- Main button by state: Find players, Find the last player (one short), Manage squad (complete), View match
  (in progress, "Recruitment closed"); squads of 6, 8 and 12, not only 11.
- No match: "Create a match", no squad bar.
- One "Match fees" card: outstanding amount and count from the server; "All fees collected"; no "Still to collect".
- Compact team poll card.
- Share invite asks for the match's own invite link.
- Six tabs: Home, Matches, Teams, Leaderboard, Money, Me.

**Player**
- "Hi, name" without the rating beside it.
- No games nearby: empty card and "Set availability"; with availability shared: summary and "Update availability".
- "All fees paid"; a large amount owed shown exactly; nothing guessed while loading.
- Invitation first, with Accept invitation and Decline; accepting works.
- No captain controls; five tabs.

**Both**
- Own profile photo in the header (cropped to a circle), initial when there is none or the image fails, opens Me.
- Role switch by touch and arrow keys; equal segments; the two sides never mix when switching quickly.
- Fees that fail to load say so and are never shown as ₹0 or "paid".
- Opening home sends no changes to the server.
- No sideways scroll from 320px to desktop and at 200% text; buttons and links at least 44px tall.

## Existing tests changed

The old `e2e/home-cards.spec.ts` tested the removed four-card grid and was replaced by `e2e/dashboard.spec.ts`.
Ten other specs had wording updated to the new screen (for example "You owe" is now the "Your fees" card, and
the rating is no longer checked beside the name on home). No test was weakened to hide a fault.

## Faults found and fixed while testing

- "Leaderboard" was cut off in the six-tab bar on narrow phones: tabs now size to their labels.
- The place button and the "Set where you play" row had lost their previous accessible names: restored.
- The WhatsApp banner pushed the main card down: now one compact row.

## Not tested

- UAT and production (not deployed).
- UAT picture baselines: they will differ on home by design and need the owner's approval.
- Real devices; checks were in Chromium at phone sizes.

## Screenshots

`design/dashboard/`: `captain-home.png`, `player-home.png`, `captain-one-short.png`, `captain-full-squad.png`,
`captain-no-match.png`, `player-invitation.png`, `player-nearby-games.png`, `player-empty-state.png`,
`player-availability.png`, `profile-avatar.png`, `captain-new-account.png`, `compare-captain.png`,
`compare-player.png`, `before/`, `responsive/`. Regenerate with `node ../design/dashboard/src/capture.mjs` from
`web-next` (add `OLD=1` for the before pictures).
