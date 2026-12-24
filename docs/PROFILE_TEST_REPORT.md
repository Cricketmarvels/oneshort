# Profile experience — test report

Date: 24 December 2026. Branch: `feature/premium-profile-experience` (not committed at the time of writing).
Everything below was run; nothing is assumed. All accounts and matches were synthetic, on a local throwaway database (`cricket_e2e`) with the WhatsApp simulator. No real message, push or email was sent and no production data was read or changed.

## Results

| Check | Command | Result |
|---|---|---|
| Backend format and lint | `uv run ruff format app tests`, `uv run ruff check app tests` | Clean |
| Backend types | `uv run mypy app` | No issues in 207 files |
| Backend tests | `uv run pytest -q` | **498 passed** (13 new in `tests/api/test_profile_page.py`) |
| Web types | `npx tsc -p tsconfig.app.json --noEmit` | No errors |
| Web lint | `npx oxlint src` | No errors; warnings only, of kinds already present in the code |
| Web build | `npx vite build` | Built |
| New browser tests | `e2e/profile.spec.ts` | **2 passed** |
| Full browser suite, local | 67 tests, one worker | **66 passed, 1 failed** (see below) |
| Screen widths | 320, 360, 390, 430, 768, 1280 px, three screens each | 26 captures, none scrolls sideways |

### The one failing browser test

`e2e/switch.spec.ts` › "a player turns on captain tools from the switch". It switches a seeded player into a captain, so it can only pass once per freshly seeded database. It passed on the new build in the run just before the final full run, and it fails in exactly the same way on the unchanged `main` build against the same data. It does not touch any profile screen.

### What went wrong along the way (test set-up, not product)

The earlier local test stack had been cleared, and rebuilding it took four attempts:
1. Three test-only switches were missing (`PHONE_CONFIRM_TEST_MODE`, `ONE_SHORT_ENABLED`, `ONE_SHORT_DISPATCH_ENABLED`): 9 failures.
2. Reseeding reset the synthetic accounts' test passwords: 14 failures.
3. The failed logins tripped the login lock on the synthetic captain: 13 failures.
4. Seeded accounts were not marked as having finished sign-up: 11 failures, which fail the same way on the unchanged `main` build.

One failure in run 1 was a real consequence of this work and was fixed: after the rating game, "See my profile" expected the old rating screen. The button is now "See my rating and stats" and opens `/player/:id/rating`; `e2e/career.spec.ts` was updated for the new label only.

## What the new tests cover

Backend (`tests/api/test_profile_page.py`)
- Owner gets completion; others do not.
- Captain side: match numbers and every viewer state.
- A private match is hidden from outsiders everywhere on the page.
- Co-captain is listed with the teams they help run.
- Availability label follows the calendar, and is hidden when the player sets it private.
- Rating source: self-assessed versus verified, never mixed up.
- Attendance needs three recorded matches; win rate needs three decided matches.
- Blocked, deleted and unknown profiles all answer "not found".
- The response never carries phone, email, date of birth or coordinates.
- Cover photo: upload, set, clear, and only the owner can change it.
- The number of database reads does not grow with teams and matches.

Browser (`e2e/profile.spec.ts`)
- A player opens a captain's profile, sees team, next match, places and need, and asks to join; asking twice is not offered.
- A captain opens a player's profile, sees availability, style and the CricHeroes link, and opens the invite sheet.
- Each owner sees their own main action and completion; one account switches between its captain and player sides.
- The share card opens in portrait and story shapes with the privacy line.
- No sideways scroll at 320 px.
- An unknown profile and a blocked viewer both get "This profile isn't available".
- Email and coordinates are not on the page.

## Not tested

- Real phones. Checks were in Chromium at phone sizes; iOS Safari and Android Chrome were not run.
- Screen readers. Roles, labels and focus order were written and exercised through role-based selectors, but no VoiceOver/TalkBack pass was done.
- The native share sheet (needs a real device); the download path was exercised instead.
- Photo cropping with touch pinch on a real device.
- Slow networks, beyond the loading skeleton and error state being present.

## Visual checks

Screens were compared by eye against the reference image and the chosen option (`design/profile/option-a-*.png`) over three rounds. Changes made from those rounds: cover height and avatar size reduced so the name, team and next match fit one phone screen; tab bar removed from the profile; lining figures for numbers; "area, city" place line; duplicate team section removed; ball icon redrawn.

Captures: `design/profile/final-*.png`, `edit-profile*.png`, `availability.png`, `share-player-card.png`, `compare-*.png`, `responsive/`, and `preview-all-screens.png`. Rebuild with `cd web-next && OLD=1 node ../design/profile/src/capture.mjs` against the local stack.

## UAT

Deployed to UAT on 24 December 2026 with the owner's go-ahead (`./scripts/vercel-deploy.sh --uat`). Not deployed to production.

| Check | Result |
|---|---|
| UAT serves the new build | `index-C0RI5xh0.js` |
| UAT health | `/health/ready` 200 |
| UAT regression (`scripts/uat-regression.sh`) | **4 passed**, including the screenshot comparison against the approved baselines |
| New profile service on UAT (read-only, guest account) | Own profile 200 with completion; unknown profile 404 |
