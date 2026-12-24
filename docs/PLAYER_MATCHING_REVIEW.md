# Player matching: what decides who is found

A review of the two ways players are found, as the code stands on this branch. No ranking input was invented and
no ranking rule was changed, with one exception listed under "Changed".

## Browse players (`GET /players/nearby?available_on=…`)

Who is listed:

- has shared availability (available or "maybe") overlapping the chosen day, India time, and not already over;
- lives within the chosen distance of the search place, **or** gave a place with that availability that is within
  the distance;
- account is active; profile visibility is not private; neither side has blocked the other; not the viewer;
- matches the role filter on primary or secondary role.

Order: Nearest (distance, then free this week) or Top rated (verified rating first, unrated after, then distance).

Shown: name, photo, role and style, distance rounded to 0.5 km, the free time for that day, and a "verified" rating
only when it comes from captain-verified matches. A self-reported starting rating is never shown as verified here.

### Changed

- Players whose availability for the day is near the search place are now included even when their home is
  further away. The old match-time search did this; the day search did not, so replacing one with the other would
  have hidden those players.
- `free_status` tells "Free" from "Maybe free".

### Limits

1. **Travel distance is not applied.** A player's "I'll travel up to N km" is ignored by the day search. A player
   20 km away who travels only 5 km is still listed at 20 km.
2. **Day, not hour.** A player free 6–8 PM is listed for a 7 AM match on the same day. The row shows the hours so
   the captain can see it; the invite is still allowed.
3. **The nearest 500.** In a dense area with a wide radius, players beyond the 500 nearest profiles are not
   considered, even if they are free and the nearer ones are not.
4. **Distance is to the home area** (or to the place given with the availability), rounded. It is not travel time.
5. **No reliability input in Browse players.** The attendance score that Auto invite uses for its order is not
   used or shown here; the list is ordered only by distance or verified rating.
6. **Already in the squad.** A player already in the chosen match's squad can still appear; the server refuses the
   invite with a plain message. Players already invited are marked "Invited / Accepted / Joined / Declined".

## Auto invite (One Short search)

Who can be invited (unchanged; `OneShortService._candidates`):

- shared availability that covers the whole match;
- within the search distance of the ground **and** within the player's own travel distance; the 500 nearest are
  considered;
- the wanted role as primary or secondary role;
- active account, current agreement accepted, discoverable;
- not blocked either way; not the captain; not already in the squad; no open invitation for the match; has not
  declined this match; not seated in another match at the same time; under the invitation limits.

Order (unchanged; `one_short/scoring.py`). These inputs already existed and none was added or re-weighted:

| Signal | Weight |
|---|---|
| Role fit (primary 1.0, secondary 0.6; ×0.7 when pace/spin was asked and the stated style is the other) | 25% |
| Reliability (stored attendance score, pulled to neutral with few matches) | 25% |
| Closeness to the ground | 20% |
| Verified rating | 15% |
| Recent matches (last 60 days) | 10% |
| Captain feedback | 5% |

Missing history counts as neutral. Self-reported starting ratings are never used. The review step shows the
reasons the server gives for each player ("Fast bowler · 3 km away").

### Changed

- One search can hold several kinds of player. Each batch is shared between the kinds still open, in turn, so a
  search for "1 fast bowler and 1 keeper" does not spend its whole first batch on bowlers.
- A part of day in the message ("Sunday morning") is compared with the match time and raised as a difference.

### Limits

1. Left-arm / right-arm is not used.
2. Distances are limited to 5, 10, 15, 20 km.
3. Batch sizes and timing are fixed settings (5, then 5 after 5 minutes, then 10 after 10 minutes), the same for a
   search for one player and a search for six.
4. With several kinds, a batch is split evenly; it does not weigh which kind is scarcer.
5. A player who fits two needs (an all-rounder asked as "bowler" and "all-rounder") is invited for one of them.

## Suggestions (not done; each needs the owner's decision)

- Apply the player's travel distance in Browse players.
- Sort or mark players whose free hours cover the match time when a match is selected.
- Use reply speed or acceptance history as a ranking input. This would be a ranking change and needs explicit
  approval.
