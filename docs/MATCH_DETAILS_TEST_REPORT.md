# Match details: test report

Date: 24 December 2026 · Branch: `feature/premium-scheduled-match-redesign` · Local isolated stack (own database,
message simulator on), made-up accounts. No real WhatsApp, push, email or invitation was sent.

## Results

| Check | Result |
|---|---|
| Server: format, lint, types | clean (208 files) |
| Server: all tests | **510 passed, 0 failed** |
| Web: types, build | clean |
| Web: lint | no errors |
| Browser: whole suite (390px phone) | **93 passed, 0 failed** |
| Pictures: 33 captures, 320px to 1280px | none scroll sideways |
| UAT deploy (build `index-DTiiJ0od.js`) | deployed; site and API answer |
| UAT regression | 3 of 4 passed; **1 failed on the Leaderboard picture**, which is the intended redesign. Waiting for the owner to approve the new picture. Production not deployed. |

## New tests

Server, `tests/api/test_commitment.py`: a maybe holds a place; joined, maybe and spots-left agree; the note reaches
only the player and the captain; outsiders cannot read the squad.

Browser, `web-next/e2e/match-details.spec.ts`:

1. Overview: title in two lines with the stored name unchanged, 12-hour times, short address, full address on
   request, directions to the stored map point, host, "Amount not set yet" (never ₹0), maybe card, then
   "Yes, I can play" confirms once and the place count does not move.
2. Squad: places, maybe count and role counts equal the server's; Captain and (You) labels; no Pays chips, no
   "2/0", no note in the list; no captain controls for a player; phone back button steps between tabs; the
   captain sees the note and "Remove" asks first.
3. Change availability: maybe with a note; leaving asks first, "Keep my spot" changes nothing, leaving frees the
   place; afterwards the player list is hidden from them.
4. Captain: long names shown whole; Manage match keeps every tool; calling off needs a reason; "Find the last
   player"; the last place goes to one player and the next is refused by the server; "Squad full"; an outsider
   gets "All spots are taken." and no fee link; a player cannot remove another; fee row shows "₹522.73 to pay"
   then "₹522.73 · Paid".
5. Invited player accepts; a wrong link says "This match is no longer available."; both tabs fit 320px and tabs
   are at least 44px tall.

## Existing tests changed, and why

| Test | Change |
|---|---|
| `look-outside.spec.ts` | the switch is now "Allow players outside your team" |
| `match-create.spec.ts`, `share-picture.spec.ts` | the invite link opens from the share button |
| `squad-peek.spec.ts` | the player list is on the Squad tab |

No check was removed.

## Not tested

- A running One Short search on the new Squad tab ("View search progress") and a played match: not captured
  locally (see the redesign document). The existing One Short and team-record tests still pass.
- Real phones; installed-app mode; real map and WhatsApp apps opening.
- UAT covers the player side only (the UAT guest is a player), and its pictures do not include Match details or
  the fee screens.
