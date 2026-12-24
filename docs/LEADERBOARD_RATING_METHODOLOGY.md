# Leaderboard: how players are rated and ranked

This describes what the code does today. Nothing here was changed by the redesign; the redesign only shows it more clearly. The full rating model is in [RATING_METHODOLOGY.md](RATING_METHODOLOGY.md).

Source: `backend/app/modules/competition/leaderboards.py`, `backend/app/modules/rating_engine/card.py`, `backend/app/modules/ratings/player_card.py`.

## Two lists, never mixed

| | Verified ranks | Not yet verified (self-rated) |
|---|---|---|
| Who | Players with at least one match whose result the opposing captain confirmed | Players with career answers or scores from captains/teammates, and no confirmed match yet |
| Figure shown | Verified rating, converted to a number out of 10 | Rating card number out of 10 |
| Label in the app | "Verified" | "Self-rated" |

A player is on one list only. A self-rated number is never described as verified performance. The line under the toolbar says what the list holds, for example "12 self-rated players · No verified matches".

Left off both lists: deleted accounts, and accounts marked `hidden_from_rankings` (the shared guest sign-in).

## Verified rating

- Glicko-2 ratings from captain-verified results only.
- Batting, bowling, fielding and match impact are rated separately and blended by playing role, with more credit against stronger opposition.
- The board is ordered by a cautious figure: **rating − 2 × uncertainty (RD)**. A player with few matches has a high uncertainty and so ranks below a proven player with the same rating.
- Shown out of 10 with `1 + 9 / (1 + e^(−(points − 1500) / 200))`: 1500 points is 5.5.

## Self-rated number (rating card)

Each discipline (batting, bowling, fielding) is a weighted average of its sources, each out of 10:

| Source | Weight |
|---|---|
| The player's own career answers | 1 |
| Each captain's score | 2 |
| Teammates' scores, averaged | 1 per teammate, capped at 4 in total |
| Verified matches, if any | (160 ÷ RD)², capped at 10 |
| No own answers and no verified matches | A typical 5.5 with weight 1 stands in, so a single vote is never the whole rating |

Overall blends the disciplines with the same role weights as verified ratings.

## Categories

| Pill | Verified list | Self-rated list |
|---|---|---|
| Overall | Overall rating | Overall card number |
| Batting | Batting rating (needs batting data) | Batting card number |
| Bowling | Bowling rating (needs bowling data) | Bowling card number |
| All-round | Harmonic mean of batting and bowling: rewards being good at both | Same, from card numbers |
| Rising | Biggest gain in verified rating over the last 30 days | Not available (needs verified matches) |

## Ties

Ratings are shown to one decimal but ranked on the exact figure, so two players can show the same number and still hold different ranks.

| List | Order |
|---|---|
| Verified | 1. cautious figure, highest first · 2. more confirmed matches · 3. account id (fixed) |
| Self-rated | 1. card number, highest first · 2. account id (fixed) |

The last step uses the account id. It gives nobody a cricketing advantage; it only makes the order identical on every visit and every page. No shared ranks ("=4") are shown. This is how it worked before the redesign and it was left as is.

## Area

Only players whose home area falls inside the chosen area are ranked, so a player's rank changes with the area.

- **Near me** (5, 10, 20 or 50 km): measured from the phone's location if shared, otherwise from the player's saved home area, otherwise from their city centre.
- **City**: players registered in that city, plus players living within 25 km of it when the city was picked from place search.
- **All of India**.
- The server also supports a whole state; the app does not offer it.

Distances shown on rows are rounded. Exact coordinates never leave the server.

If a local area that the player did not choose themselves has fewer than five rated players, the app shows All of India and says so.

## Movement and availability

- Rank movement exists only for the verified list (from the previous rating). It is not shown for self-rated players, because there is no history to compare.
- The leaderboard carries no availability data, so no availability indicator is shown.

## What the redesign changed in the server

One additive change: the self-rated list can now be fetched page by page (`page`, `page_size`) in the same fixed order. Before, only its first page could be fetched. Scores, order and the verified list are untouched.
