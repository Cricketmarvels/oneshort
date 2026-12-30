# Ready to play?

A player says when they are free with two taps from the home screen. Captains with a place to fill see those
players, best fit first, with the reason each one is listed.

Status: built and tested locally on branch `feature/ready-to-play`. **Not deployed anywhere.** Off by default
(`READY_TO_PLAY_ENABLED=false`).

## What was already there, and what this adds

The app already had one availability store (`availability` collection, `/availability` API, the "Set availability"
screen), a ranked player search (`POST /discovery/players`), invitations with an atomic last-seat check and a
double-booking check. This feature reuses all of it. There is still exactly one availability store and one
invitation flow.

| Already there | Added |
|---|---|
| Slots: one day, one time range, typed into a form | Several days at once, time bands, different times per day, "free right now" |
| Player has to go and find the screen | Home card that asks at the right moment, and can be dismissed |
| Slot stays "available" after the player gets a place | Confirmed place books that time; the rest of the slot stays free |
| Nothing happens to a slot when a match is cancelled | Time is handed back switched off; the card asks "Still free?" |
| Delete only | Pause and resume, edit a day |
| Captain search is per match, from Find players | "Available players near you" on Captain home, Find players and the match page, with a reason per player |

## Player side

**Home strip** (`AvailabilityStrip` in `web-next/src/components/ready-to-play.tsx`), under the quick actions on the
Player home (see `docs/PLAYER_HOME.md`). It is the only availability action on that screen. One of:

- "When are you playing next?" with chips for Today, Tomorrow, Saturday, Sunday, Calendar and Free now (when teams
  nearby are short, the server's count is shown under it); "Remind me tomorrow", "Not this week" and "Availability
  settings" are behind the More button;
- "You're available to play" with the times, Edit / Add another date / Turn off, and the number of open games that fit
  (only when the server counted at least one);
- "Still free on Saturday?" after a match was called off (Yes / No);
- "Your availability is off" with Turn on;
- nothing.

No pop-up opens by itself.

**Which question** is decided by `backend/app/modules/availability/prompt.py`, a pure function. In order:

1. Snoozed → nothing.
2. A match was called off and its time is still ahead → "Still free …?"
3. A team nearby has an open place today or tomorrow and the player is free that day → "2 teams near you need a player
   today". The number is the open-games search's own count.
4. This weekend (Sat, Sun, Both days; on Saturday "Today / Tomorrow"; on Sunday today only).
5. Otherwise nothing.

A day is never offered when it is over (after 7 PM local for today), already has availability, or already has a
confirmed match. The day is worked out in the player's own timezone (sent by the browser), India time when unknown.
When demand could not be worked out the card says nothing about demand. No language model is involved.

**Dismissal**, stored on the account (`availability_prompts`), so it holds on every device:
"Remind me tomorrow" 24 hours · "Not this week" until Monday morning. (The server still accepts the older "close"
action, 72 hours; the strip no longer has a close icon.) While snoozed the prompt reports `snoozed_until` and the
strip stays away.

**Sheet "When can you play?"** Days (14 ahead, any number), time bands (Early morning 5–8, Morning 8–12, Afternoon
12–4, Evening 4–8, Night 8–12, Anytime 5–12, or a custom range), same times for all days or different per day, "Free
right now · next 3 hours", travel 5/10/15/20/30 km or another number up to 50, from where (profile area / current
location with the browser's permission / another area from the existing place search), and collapsed "More
preferences" (roles, leather or tennis ball, format, pay or free, most they will pay, preferred grounds, open to a new
team, stand-by). The sheet opens filled with what the player chose last time.

Nothing is saved until the player presses **I'm available**. The server also refuses a request without
`confirm: true`.

**My availability** (`/availability`, the existing screen): adds "Add several days", "Switch off for now" / "Switch
back on", an edit button per slot, and the labels Switched off / Match booked (with a link to the match).

## Captain side

`AvailablePlayers` (same file) shows on:

- **Captain home**: top three for the soonest match of theirs still missing someone; hidden when there is nobody.
- **Find players → Browse players**: full list with distance, role and ball filters.
- **Match page → Squad tab** (managers, while a place is open): top three.

Each row: name, role, when they are free, the reason, tags (Free now, Stand-by, Plays free, Maybe), and **Invite**
(one player per tap, through the existing invitation flow) or View. Distance is rounded to 0.5 km by the server.
No phone number, email or coordinates are in the reply.

## Matching

Eligibility first (unchanged rules from Find a Player): inside the captain's radius **and** inside the player's own
travel limit, slot overlaps the time, `discoverable` visibility, active account, current agreement accepted, not
already invited to or in that match, role fits when a role is asked for. New filters: ball type, pays / plays free,
stand-by, and a player's "most I will pay" below the match fee excludes them.

Then ranking, `ready-v1`, weights from `READY_W_*`:

| Part | Weight | Meaning |
|---|---|---|
| role | 30 | main role 1.0, can also play 0.6, no role asked 0.8 |
| proximity | 25 | 1 at the ground, 0 at the edge of the radius |
| availability | 20 | share of the match time the player is free for |
| freshness | 15 | 1 when said just now, 0 after `READY_FRESHNESS_HOURS` (72); unknown = 0.5 |
| reliability | 10 | reliability score / 100; a new player starts at the app's normal default (70), not zero |

Ties: nearer first, then id. The existing Find a Player order (`weighted-v1`, `RANK_W_*`) and the "One Short?" order
are **not changed**.

The reason line is built from the same facts: "Plays as bowler · about 3 km away · free for the whole match · said so
today · new to OneShort". "Turns up reliably" needs a score of 85+ and at least 3 matches.

## Booking rules

- An invitation alone changes nothing. Neither does the player's "accept".
- When a place is **confirmed** (captain confirms, "One Short?" accept, captain plays in their own match) the part of
  the slot the match covers becomes `booked`; pieces of an hour or more either side stay as they were.
- The last place cannot be given twice: that is the existing atomic check on the match, untouched.
- Match cancelled, or the player leaves or is removed → the booked time becomes `paused` with `released: true`.
  It is **not** advertised again until the player answers "Yes, I'm free". Match rescheduled → old time handed back
  the same way, new time booked.
- Publishing over a time the player has a match for leaves that time out and says so.
- Expired slots are never returned: every search filters on the end time. The nightly clean-up is housekeeping only.

## Data

Collection `availability`, new optional fields (old documents need no change):

`bands[]`, `prefs{roles, ball_types, formats, max_fee_paise, grounds, open_to_new_team, standby}`, `source`,
`urgent`, `confirmed_at`, `status_before`, `booked_match_id`, `released`.

`status` gains two values set only by the app: `paused`, `booked` (validator updated). Every existing search asks for
`available` / `tentative` by name, so paused and booked slots drop out of all of them. "Cancelled" is a deleted slot,
"expired" is a slot whose end has passed (kept 180 days, as before).

New index: `availability.booked_match_id` (sparse). New collection `availability_prompts` (`user_id` unique).
The geo index `availability_geo` is the existing one. Longest slot raised from 16 to 19 hours (for "Anytime").
Indexes and the validator are applied at start-up by the existing mechanism; nothing is dropped or rewritten.

## API

| Call | What |
|---|---|
| `GET /availability/prompt?tz=` | The home card: question, active and paused slots, matching games, last choices |
| `POST /availability/days` | "I'm available" for several days; replaces those days; safe to repeat |
| `POST /availability/pause` | Switch all (or given) slots off or back on |
| `POST /availability/dismiss` | not_this_week / later / close |
| `PATCH /availability/{id}` | Same as the existing `PUT` |
| `GET /players/available` | Captain list: `match_id`, or a time range and optional point; radius, role, ball, pays, standby |
| `GET /matches/{id}/recommended-players` | The same list for one match |
| existing `POST /availability`, `GET /availability/me`, `PUT`, `DELETE` | Unchanged, except `paused`/`booked` can't be sent |

`AuthOptionsOut.ready_to_play` tells the web app whether to show any of it. `PlayerResultOut` gains `reason`,
`available_from`, `available_to`, `available_now`, `standby`, `ball_types`.

## Notifications

Optional, separate switch `READY_NOTIFY_CAPTAINS` (off): when a player publishes, up to 3 captains with an open place
that fits get an in-app and push notice ("A player near you is free") through the normal notifier, so each captain's
mute setting applies. Never WhatsApp. One notice per player per captain per day, at most 3 such notices per captain
per day. The app has no quiet-hours setting today, so none is applied.

## Privacy and security

- Publishing needs the player's own press; the server rejects anything without `confirm: true`.
- Only the owner can read, edit, pause or delete their slots (tested with a second account).
- Captain replies carry a rounded distance only; tests assert no coordinates, phone or email in the reply.
- A player with `availability_visibility: private` is never listed.
- All new write routes sit behind the existing matchmaking gate (agreement accepted, not restricted) and the existing
  rate limits. Inputs are validated (dates, times, enum values, list sizes, radius).
- One invitation per tap; there is no bulk invite and no export.
- Events are structured log lines (`ready_to_play.availability_published`, `.availability_paused`, `.availability_resumed`,
  `.prompt_dismissed`, `.availability_booked`, `.availability_released`, `.captains_notified`) with user id and counts.
  No location is logged. The app has no analytics service; none was added.

## Settings

| Setting | Default | |
|---|---|---|
| `READY_TO_PLAY_ENABLED` | false | Master switch |
| `READY_NOTIFY_CAPTAINS` | false | Tell captains when a player publishes |
| `READY_W_ROLE` / `_PROXIMITY` / `_AVAILABILITY` / `_FRESHNESS` / `_RELIABILITY` | .30 .25 .20 .15 .10 | Ranking weights |
| `READY_FRESHNESS_HOURS` | 72 | |
| `READY_SAME_DAY_CUTOFF_HOUR` | 19 | Stop asking about today |
| `READY_INACTIVE_DAYS` | 21 | "It's been a while" wording |
| `READY_LATER_HOURS` / `READY_CLOSE_HOURS` | 24 / 72 | Dismissal lengths |
| `READY_NOW_HOURS` | 3 | "Free right now" |
| `READY_MIN_PIECE_MINUTES` | 60 | Shortest leftover piece kept |
| `READY_NOTIFY_MAX_MATCHES` / `READY_NOTIFY_DAILY_CAP` | 3 / 3 | |

## Rollout and rollback

1. Deploy with the switch off: nothing changes for anyone (the new slot states are never written).
2. Switch on in UAT, run the UAT regression, check the journey with test accounts.
3. Switch on in production on the owner's word.

Rollback: set `READY_TO_PLAY_ENABLED=false` and redeploy settings. The card, sheet and captain list disappear and
booking stops. Slots already marked `paused` or `booked` stay hidden from searches; players can delete them from
"Set availability" as before, or a one-line database update can set them back to `available` if wanted.

## Known limits

- Recurring availability is the existing "Weekly · 4 weeks" on the Set availability screen; there is no end date or
  "still free?" re-confirmation for a repeating slot.
- No calendar grid; slots are a list by day.
- No map view of players; list only.
- Captain radius stays 5/10/15/20 km (the existing allowed list). A player can offer to travel up to 50 km.
- Matches have no ball-type field, so the ball preference is a captain-side filter, not an automatic match.
- Preferred grounds and "open to a new team" are stored and shown to nobody yet; they do not affect matching.
- The matching-games count reads at most 50 games.
- Booking a slot happens just after the seat is saved, not inside the same database transaction. If it failed, the
  slot would stay "available" but the double-booking check would still stop a second seat.
- No quiet hours (the app has none).
- The Expo mobile app is not changed; this is the web app only.
- The old "Set availability" link under "Games near you" is still there next to the new card.

## Tests

- `backend/tests/unit/test_ready_prompt.py`: question rules, timezones, dismissal lengths, interval maths, ranking
  weights, reason text.
- `backend/tests/api/test_ready_to_play.py`: switch off, confirmation, several days, replace and repeat, four presses
  at once, past dates and bad input, free right now and expiry, pause, ownership, dismissal, real counts, partial
  booking and called-off match, leaving a squad, captain's own seat, ranked and private captain list, hidden players,
  captain notices.
- `web-next/e2e/ready-to-play.spec.ts`: the whole journey in a browser on the local stack, with screenshots in
  `design/ready-to-play/`.
