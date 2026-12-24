# Leaderboard redesign: test report

Run on 24 Dec 2026 on branch `feature/premium-leaderboard-redesign`, against the local test stack only (local database, fictional accounts). Nothing was run against UAT or production. No WhatsApp, email or push message was sent; the local stack uses the message simulator.

## Results

| Check | Result |
|---|---|
| Server tests, whole suite (`pytest`) | **500 passed** |
| Server lint and format (`ruff`), types (`mypy`, 207 files) | Clean |
| Web types (`tsc`) | Clean |
| Web lint (`oxlint`) | 0 errors (warnings are older, in other screens) |
| Web build (`vite build`) | Succeeds |
| New leaderboard browser tests (`e2e/leaderboard.spec.ts`) | **11 passed** |
| All leaderboard-related browser tests (5 files) | **19 passed** |
| Full browser suite | **82 passed, 0 failed** (final run) |
| Screenshots at 9 widths, 32 captures | 32 of 32 with no sideways scrolling |

### About the full browser suite

The first full run finished with 67 passed, 9 failed and 6 not run. It ran while the 100,000-player speed test was loading the same machine, and most failures were time-outs in unrelated screens. Rerunning the 15 on a quiet machine: 13 passed, 2 failed.

- `leaderboard-estimated.spec.ts` — a real consequence of the change. The local test database had collected over 150 self-rated players, so a brand-new player was below the first 50 rows. The test now loads more rows until it finds them. The player's own card at the top was correct throughout.
- `one-short.spec.ts` — unrelated to the leaderboard (it counts invitations in the find-a-player feature). It passed when run alone (4 of 4) and in the final full run.

The final full run on a quiet machine passed 82 of 82.

## What the new tests cover

**Server** (`backend/tests/api/test_leaderboard_estimated.py`, 2 new tests)

- Five players with equal scores, fetched two per page: ranks 1 to 5, nobody repeated or missing, same order on every request, the viewer's own entry identical on every page.
- Each listed player carries only id, name, photo and city. No phone, email, exact location or account flags.
- Deleted accounts and accounts hidden from rankings do not appear.

**Browser** (`web-next/e2e/leaderboard.spec.ts`, 11 tests)

| Test | Covers |
|---|---|
| Own card, podium and list | Real ranks; two players with the same shown rating keep different ranks; own row highlighted with "(You)"; long names |
| Categories | Pills switch the board; arrow keys; Rising explains what it needs |
| Filters | Role filter, count badge, empty result with a way out, reset |
| Search | Finds a player without changing their rank |
| How ratings work | Opens as a sheet; calls self-rated what it is |
| Invite | Captain invites through the existing sheet; a second invite is refused by the server, not doubled; self-invite and non-captain invite refused |
| Non-captain and unrated | No invite buttons; unrated player is pointed to the assessment |
| Small lists and failures | Fewer than three players: no podium; broken photo falls back to initials; failed load can be retried |
| Long lists | "Show more" continues in the server's order; a slow older answer cannot replace a newer one |
| Returning from a profile | Category and position kept |
| Sizes | 320 px to desktop and 200% text: nothing wider than the screen, last row clear of the bottom bar, targets at least 44 px |

Older tests updated for new wording only: `leaderboard-estimated`, `career-update`, `where-i-play`.

## Not tested

- Verified-list podium with real match history in the browser (the local data for these tests is self-rated; the verified list is covered by the server tests and uses the same components).
- Real devices. Checks were in an emulated phone browser.
- UAT and production. Not deployed.

## UAT note

The UAT regression compares screenshots with approved baselines. The leaderboard picture will differ after deploy because the screen changed. That is expected; the owner reviews the new picture and approves it before it replaces the baseline.
