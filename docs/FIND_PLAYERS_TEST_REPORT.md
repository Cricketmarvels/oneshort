# Find players redesign: test report

Run on 25 December 2026 on the local isolated stack (own database `cricket_e2e`, message simulator on). Fictional
accounts only. Nothing was sent to a real person and no UAT or production system was touched.

## Results

| Check | Result |
|---|---|
| Backend tests (`uv run pytest -q`) | **544 passed**, 0 failed |
| Backend lint and format (`ruff`) | clean |
| Backend types (`mypy app`, 208 files) | clean |
| Web types (`tsc`) | clean |
| Web lint (`oxlint src`) | 0 errors (warnings of the kinds already present in the code base) |
| Web build (`vite build`) | built |
| Browser tests, full run (102 tests) | 100 passed, 2 failed; both explained and passing on rerun, see below |
| Browser tests, final run of the 8 affected files (33 tests) on the finished build | **33 passed** |
| Pictures: sideways scrolling at 320–1280 px (56 pictures) | none |

### The two failures in the full browser run

1. `match-details.spec.ts` "Find the last player" link. My own mistake while updating the test: I changed two
   expected links to the new Squad and requests page and only one of them should have changed. The app was right.
   The expectation was put back to what it was; the file passes (7 of 7).
2. `switch.spec.ts` "a player turns on captain tools from the switch". The seeded test player still had captain
   tools switched on from an earlier run of the same test (a known leftover in the local test data; nothing to do
   with this change). After resetting that one test account the file passes (2 of 2).

After these two fixes the whole 102-test run was **not** repeated end to end. What was rerun: the two files above,
then the eight files that touch this work (33 tests), all passing. A few small changes came after the full run
(clearing the unsent request on log out, number words "seven" to "eleven", test corrections); they are covered by
the final 33-test run and the final full backend run.

## What the tests cover

Backend, new:

- `tests/unit/test_one_short_language.py` (21): several roles in a sentence, the brief's example, counts and money
  never swapping, parts of the day, Hinglish, "kal" needing confirmation, phrase and rewrite, number words.
- `tests/api/test_one_short_needs.py` (8): preview of two kinds; the captain's list and the rewritten sentence;
  refusal over capacity; day-part difference; two kinds each closing separately and the next batch asking only
  for what is missing; two keepers racing for one place; the last seat ending the search; searches stored before
  this change still filling.
- `tests/api/test_find.py` (+1): a day search also finds a player free near the place; private profiles stay
  hidden; no coordinates in the answer.

Browser, new `e2e/find-players.spec.ts` (5):

- the approved order of the screen, 16 px+ text in the box, the button not fixed to the bottom, removed labels;
  with several matches: suggestion, Change, and the message, role buttons and distance kept across match and tab
  changes; the help sheet text;
- matches failing to load, no match, full squad: each says so; the server refuses too;
- two kinds of player: over-capacity refused in words; a double tap starts one search; first acceptance keeps the
  search going; leaving and returning finds it still running; both filled;
- Browse players: invite asks first, Cancel sends nothing, a double tap sends one invite, already-invited players
  are marked, sort and role filters, a failed list with a working retry, the raw answer carries no phone number,
  e-mail address or coordinates, a stranger is refused by the server;
- 320 / 430 / 768 / 1280 px without sideways scrolling, every role filter fully visible, tabs by keyboard.

Browser, rewritten for the new screen (same intent as before): `one-short.spec.ts` (4), `find-player.spec.ts`
(second test), `find-chat.spec.ts`, `captain-as-player.spec.ts` (one section).

## Existing test expectations that changed, and why

| Test | Change | Reason |
|---|---|---|
| `test_one_short.py::test_preview_flags_differences_and_keeps_corrections` | asking for 5 with 2 places left now expects count 5 and a blocking message, not a count cut to 2 | the brief's capacity rule: refuse in words, never trim silently |
| `one-short.spec.ts` | new names and the review step; "View squad" opens the match's Squad tab | renamed and re-ordered screen |
| `find-player.spec.ts` (day search) | the day is a row on the screen, not a pop-up; distances are in "Where to look" | new Browse players layout |
| `find-chat.spec.ts` | invite through "Invite Imran to play?"; request board checked on the new page | manual search replaced; board moved |
| `captain-as-player.spec.ts` | the "How many" panel check became a check of the role buttons | that panel no longer exists |
| `match-details.spec.ts` | "Squad, requests and match time" links to `/match/:id/requests` | board moved |

No test was removed, skipped or loosened to make something pass.

## Three visual passes

1. First pictures against the reference: role buttons and "All-rounders" were cut off at the right edge; a
   duplicate date line sat under the match card on the review step. Fixed.
2. Full set at 320–1280 px: free-time text wrapped awkwardly beside the distance; moved to its own line.
3. After the functional fixes (finished search staying on screen, double-tap guard): full set retaken, checked
   side by side with the old screens in `design/discovery/before/`.

## Not tested

- Real phones. Everything ran in Chromium with phone sizes.
- Screen readers. Roles, labels and keyboard use are tested; nothing was listened to.
- UAT. Not deployed; the UAT regression has not been run against this build and its baselines will differ.
- Load. The day search adds one query; it was not measured under many users.
- Real WhatsApp or push delivery (simulator only, by design).

## Addition: WhatsApp button and speaking (25 December 2026)

Run after adding the WhatsApp button to Browse players and the microphone to both tabs.

| Check | Result |
|---|---|
| Backend tests | **551 passed**, 0 failed |
| Backend lint, format, types | clean |
| Web types, lint, build | clean, 0 lint errors, built |
| Browser tests, full run | **104 passed**, 0 failed |
| Pictures at 320 and 430 px | no sideways scrolling |

New tests:

- `tests/unit/test_one_short_language.py`: four spoken-Hindi sentences in Hindi script; Hindi the reader does not
  know is not guessed; such a sentence is never rewritten in English words.
- `tests/api/test_find.py`: the WhatsApp link is given only to captains, only in the day search, only for a
  player who said yes; the number appears nowhere but inside the link; naming another captain's match gives a
  generic message; reading a sentence needs sign-in and looks nothing up.
- `e2e/find-players.spec.ts` (+2, now 7): speaking fills the message box in English and in Hindi, shows the
  listening state, is read like typing, opens no review and invites nobody; a refused microphone is said in words;
  speaking in Browse players sets role, day and distance and says what was heard; words that are not a search
  change nothing; the WhatsApp button's link, new tab and label; no microphone where the browser cannot listen.

What these tests cannot show:

- **A real voice.** The browser tests play a sentence back through a stand-in for the phone's speech engine. How
  well a phone hears a real captain, in a noisy ground, in English or Hindi, was not tested.
- **The WhatsApp button on the browser test** uses an edited server answer, because local test accounts have no
  phone number. The real rule (who gets a link) is tested on the server.
- iPhone home-screen app behaviour for the microphone.
