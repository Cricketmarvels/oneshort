# "One Short?" in Find Player

A captain who is short of players writes one line, checks what the app understood, and taps **Find & Invite**.
The app ranks the players who are free, asks them in batches, seats the first valid acceptance, closes the other
invitations and updates the squad. The manual search is unchanged and sits beside it.

Status on 22 December 2026: **live on production** with sending on (the owner's choice), after the UAT
regression passed for the build. On UAT the screen is on and sending is off. Tested with test accounts only; it
has not yet been tried on real phones. Voice input and a learned ranking are later phases and are not in the code.

**Find players redesign (branch `feature/premium-find-players-redesign`, not deployed):** the tab is now called
**Auto invite**, the button flow is **Review request → Start inviting**, one search can ask for several kinds of
player, and the sentence reader understands several roles, some Hinglish words, parts of the day and "within N
km". See `FIND_PLAYERS_REDESIGN.md`, `RECRUITMENT_FLOW.md` and `NATURAL_LANGUAGE_SEARCH.md`. The rest of this
page describes the engine, which is otherwise unchanged.

| Where | Code | `ONE_SHORT_ENABLED` | `ONE_SHORT_DISPATCH_ENABLED` |
|---|---|---|---|
| Local tests and browser-test stack | yes | on | on |
| UAT (`oneshort-uat.vercel.app`) | yes | on | off |
| Production (`oneshort.co`) | yes | on | on |

The two deployed switches are set in each Vercel project's settings, not in `backend/.env`. UAT keeps sending
off because it holds copies of real players' accounts and its timed jobs are off, so only a first batch would go
out there. Screens are pictured in `OneShort-Project-Documentation.docx`, section 7.5.

## Switches

| Setting | Default | Meaning |
|---|---|---|
| `ONE_SHORT_ENABLED` | `false` | Shows the option on Find players and allows the read-only preview. |
| `ONE_SHORT_DISPATCH_ENABLED` | `false` | Allows Find & Invite and lets the worker send batches. |
| `ONE_SHORT_BATCHES` | `[[0,5],[300,5],[600,10]]` | Seconds after the start, and how many more players to ask. |
| `ONE_SHORT_OFFER_EXPAND_SECONDS` | `900` | When the captain is offered a wider search. |
| `ONE_SHORT_DEFAULT_EXPIRY_MINUTES` | `30` | How long a search runs unless the captain changes it. Never past kickoff. |
| `ONE_SHORT_EXPAND_BATCH` | `10` | Players asked when the captain widens the search. |
| `ONE_SHORT_MIN_BATCH_GAP_SECONDS` | `60` | A late worker sends one missed batch per pass, this far apart. |
| `ONE_SHORT_MAX_PENDING_PER_PLAYER` | `3` | Open automatic invitations one player may hold across all searches. |
| `ONE_SHORT_MAX_INVITES_PER_PLAYER_DAY` | `6` | Automatic invitations one player may receive in 24 hours. |

Both switches are off unless set. Tests (`tests/conftest.py`) and the local browser-test stack switch them on.
The web app reads them from `GET /auth/options` (`one_short`, `one_short_dispatch`).

## What the captain sees

How a captain gets there (only when the view switch is on):

- **Home, Captain hub:** the first card ("One Short? Find a player") opens `/match/players?way=one-short`. If one
  of the captain's matches is short, it opens that match: `/match/<id>/players?way=one-short`.
- **Home, Player side:** a match the player runs and is short for opens the same way. Otherwise the card keeps
  its old destinations (`/match/<id>/find` to help a match they play in, or the day search `/find-players`).
- **Day search (`/find-players`):** captains see a "One Short?" banner at the top that leads to the new screen.
- **Notifications:** a captain's One Short alert opens the match's Find players page on the One Short tab.

With the switch off, every one of these goes where it did before and the screen is the manual search.

1. Find players shows two tabs: **One Short?** and **Find manually**. Opened from the home card it starts on
   One Short?; opened any other way manual is the default.
2. The captain picks one of their matches (or creates one; the typed request is kept) and writes the request.
3. "Check the details" shows who is wanted and the match's own date, time, ground and fee. Where the sentence
   disagrees with the match, each difference has a tick box ("Use the match time"). The sentence never changes
   the match.
4. "Who will be asked" lists the best matches with a short reason ("Fast bowler · 3 km away").
5. Nothing is sent until **Find & Invite**. After it, the screen shows filled / asked / waiting / said no, the
   time left, and Look wider, Add 15 min, Stop search. It refreshes by itself (polling every 3 to 15 seconds
   while the screen is open, plus the live socket where available) and stops when the search ends.
6. On completion it says "Squad complete" only when the squad is actually full; otherwise "Requested spots
   filled".

## Reading the request (`app/modules/one_short/parser.py`)

Plain pattern matching: no model, no network. It reads count, role (pacer / fast bowler, spinner, keeper,
batter, all-rounder, bowler), date, time, per-player fee and place. "Sector 150" is a place, not a count. An
unstated fee is unknown (`null`), which is different from free (`0`). Amounts are in paise. Relative days are
worked out in the match timezone (Asia/Kolkata by default). "at 7" with no AM/PM is reported as unclear, not
guessed. Unparsable text still returns an editable draft.

## Who is eligible (`OneShortService._candidates`)

All on the server:

- declared availability that covers the whole match (partial cover is not enough, and "unavailable" always wins);
- inside the search radius and inside the player's own travel limit, measured from the match ground with the
  `availability.location` 2dsphere index; at most `DISCOVERY_CANDIDATE_CAP` (500) nearest players are considered;
- discoverable, active account, current agreement accepted;
- the wanted role as primary or secondary role;
- not blocked by, and not blocking, the captain;
- not the captain; not already in the squad; no open invitation for the match; did not decline this match;
- not seated in another match that overlaps;
- under the invitation limits above.

Team membership alone does not count as playing. The app stores availability as time ranges of at most 16 hours
and has no "whole day" record, so a range of 12 hours or more is labelled "Free that day · time to confirm" and
the player is told that accepting confirms the exact time. Only a rounded distance (nearest 0.5 km) is returned.

## Ranking (`app/modules/one_short/scoring.py`)

| Signal | Weight | Value (0 to 1) |
|---|---|---|
| Role fit | 25% | 1.0 primary role, 0.6 secondary. x0.7 if pace/spin was asked and the stated style is the other. |
| Reliability | 25% | Stored attendance score / 100, pulled to 0.5 with few matches: `(score*n + 0.5*5)/(n+5)`. |
| Proximity | 20% | `max(0, 1 - distance/radius)`. |
| Verified performance | 15% | Verified skill rating mapped 1000..2000 to 0..1 (1500 = 0.5). |
| Recent form | 10% | Matches attended in the last 60 days out of 4. |
| Captain feedback | 5% | Average stars, pulled to 3.5 by three pseudo-ratings, mapped to 0..1. |

Missing history is a neutral 0.5. Self-reported starting ratings are never used. Ties: closer first, then player
id. The total is a suitability score, not a chance of accepting. Example: primary role, 3 km in a 10 km search,
no history = 0.665; the same at 9 km = 0.545; secondary role at 3 km = 0.565.

## API

| Who | Route | Result |
|---|---|---|
| Captain | `POST /one-short/preview` | Parsed draft, match facts, differences, candidates. Writes nothing. |
| Captain | `POST /one-short/searches` (with `idempotency_key`) | Starts the search; first batch is sent at once. |
| Captain | `GET /one-short/searches/{id}`, `GET /matches/{id}/one-short` | Live status. |
| Captain | `POST /one-short/searches/{id}/expand`, `/extend`, `/cancel` | Look wider, add time, stop. |
| Player | `GET /one-short/invitations/{id}` | Review screen data. Never accepts; records that it was opened. |
| Player | `POST /one-short/invitations/{id}/accept`, `/decline` | The outcome. |

Captain routes work only for someone who manages that match; player routes only for the invited player. Anyone
else gets 404, so nothing is revealed. The existing `POST /invitations/{id}/accept` routes these invitations to
the same guarded acceptance. TypeScript types are generated the usual way (`scripts.export_openapi`, then
`npm run gen` in `shared`).

## Data

- `player_searches`: match, owner, criteria, requested, filled, state (`active`, `filled`, `cancelled`,
  `expired`), `expires_at`, the batch plan, `next_batch_at`, worker claim, `version`, a snapshot of the match
  details the players were shown.
- `invitations` (existing collection): each recipient gets a normal invitation with `search_id`, `batch`,
  `delivery`, `viewed_at`. Stored statuses map to what a player sees: `confirmed` = accepted, `rejected` =
  declined, `cancelled` = closed, `expired` = expired.
- `one_short_notices`: messages owed after a committed change, each with a unique key, sent once.

New indexes (created at startup by the normal index setup):

| Collection | Index | Purpose |
|---|---|---|
| `player_searches` | `one_active_search_per_match` (unique, partial on `is_active`) | One running search per match. |
| `player_searches` | `uniq_search_start` (unique on owner + idempotency key) | A repeated tap returns the first search. |
| `player_searches` | `state + next_batch_at`, `state + expires_at` | The worker's "what is due". |
| `invitations` | `uniq_search_recipient` (unique, partial on `search_id`) | Never ask the same player twice in a search. |
| `one_short_notices` | `uniq_notice` (unique on `key`), `state + next_at` | One message per event; due messages. |

## Why two players cannot get the same place

Acceptance is one MongoDB transaction (the API already requires a replica set, and the tests run on one):

1. take a requested opening: `filled < requested` on the search, guarded increment;
2. take a seat: `confirmed_count < squad_capacity` on the match. This is the same guarded increment the captain's
   manual confirmation uses, so every join path competes for the same counter;
3. touch the player's profile lock, then check they are not seated in an overlapping match (this serialises one
   player's competing acceptances);
4. mark the invitation accepted, insert the squad row, and, when the search is done, close the other invitations;
5. write the messages owed.

Competing acceptances conflict on those documents; the driver retries them and the guards then fail for
everyone but the winner. A retried tap by the winner returns the original success. Nothing external is called
inside the transaction; messages are sent after the commit and retried up to 5 times, so a provider outage
delays a message but cannot undo a seat. If the match's time, ground or fee changes, or the match is called
off, the search is cancelled and its invitations close. No fee is charged anywhere.

## Batches and the worker

Due times are stored on the search. The worker (`one_short.service.tick`, called from the existing scheduler
pass and from the existing `/internal/cron/tick` route) claims a due search with a lease and a version, sends at
most one batch, and stores the next due time. Duplicate passes send nothing. A failed batch is retried up to 3
times, then parked with `dispatch_error = failed` until the captain widens or extends. A retried batch tops up
to the batch size and never repeats a player. The radius never widens by itself.

Note for production: the Vercel cron runs every 5 minutes, so the 5 and 10 minute batches, the 15 minute offer
and the expiry can each be up to 5 minutes late. Acceptance itself is never late: it always checks the server
clock. A shorter cron interval would tighten this.

## Not covered by tests (needs credentials or devices)

- Real push delivery to a phone and real WhatsApp messages. Tests use the built-in in-app notification and mock
  the provider; `one_short_invite` is not on the WhatsApp list, so no WhatsApp message is sent for it.
- The native (Expo) app has no screen for this; it is web-next only.
- Behaviour on the deployed sites. Nothing was deployed.

## Local demo

```bash
./dev.sh                                   # MongoDB replica set + API + web
# in backend/.env (local only):  ONE_SHORT_ENABLED=true  ONE_SHORT_DISPATCH_ENABLED=true
```
Log in as a captain, open a match, Find players, One Short?, type
`Need 1 fast bowler tomorrow at 7 AM, Sector 150 Noida, ₹650 per player`. A player needs declared availability
covering the match and the bowler role to appear. Log in as that player in a second browser and open the bell.

## Tests

```bash
cd backend && uv run pytest tests/unit/test_one_short_parser.py tests/api/test_one_short.py -q
cd web-next && E2E_STACK=1 BASE_URL=http://127.0.0.1:4174 npx playwright test e2e/one-short.spec.ts
```

## Stopping it, and rolling back

1. **Stop new sending at once:** set `ONE_SHORT_DISPATCH_ENABLED=false` and redeploy. No search can start and no
   batch is sent. Invitations already delivered can still be accepted until they expire (30 minutes by default).
2. **Close what is open, keeping confirmed players:**
   `cd backend && uv run python -m scripts.one_short_stop` (dry run), then `--run`. It ends every running
   search and closes invitations still waiting. Squad rows are not touched.
3. **Hide the feature:** set `ONE_SHORT_ENABLED=false`. The tab disappears and the routes answer 404. Manual
   search is unaffected.
4. **Remove the data structures (optional, only after 1 to 3):**
   ```js
   db.invitations.dropIndex("uniq_search_recipient")
   db.player_searches.drop()
   db.one_short_notices.drop()
   ```
   Invitations created by the feature are ordinary invitation documents and can stay. To put the structures
   back, start the API again: the index setup recreates them.
5. **Remove the code:** delete `backend/app/modules/one_short/`, its router line in `app/api/v1/router.py`, the
   scheduler call in `app/modules/matches/scheduler.py`, the delegation in `invitations/service.py::accept`, the
   settings and enum values, and in web-next `components/one-short.tsx`, `screens/one-short-invite.tsx` and the
   tab in `screens/matches/players.tsx`.
