# Leaderboard performance review

Measured on 24 Dec 2026 with synthetic players only, on a developer Mac (local MongoDB, one API process). Production (Vercel + Atlas) will differ in absolute numbers; the shape of the curve is what matters.

## How it was measured

`backend/scripts/leaderboard_perf.py` fills a throwaway local database (`cricket_perf`) with generated players, 3 in 4 self-rated and 1 in 4 with verified matches, all placed within about 15 km of one point in open sea. It then calls `GET /api/v1/players/leaderboard` five times per case and drops the database. The script refuses to run against anything that is not on 127.0.0.1.

## Results (median of 5, milliseconds)

| Request | 100 players | 1,000 | 10,000 | 100,000 |
|---|---|---|---|---|
| Near me 20 km, Overall, page 1 | 10 | 38 | 223 | 281 |
| Near me 20 km, Overall, page 3 | 8 | 37 | 214 | 284 |
| Near me 20 km, Batting | 9 | 37 | 215 | 278 |
| Near me 20 km, bowlers only | 7 | 19 | 78 | 135 |
| City, Overall | 8 | 34 | 193 | 252 |
| All of India, Overall | 7 | 32 | 205 | 344 |

Slowest single request: 400 ms (All of India, 100,000 players). Reply size stays at about 31 KB per page of 50 whatever the population.

## Why it flattens after 10,000

The server never looks at more than 5,000 players per request (`CANDIDATE_CAP`). It loads those, scores and sorts them in memory, and returns one page. So cost grows with the population up to 5,000 candidates and is flat after that.

## Findings

1. **Fine at today's size and well beyond.** Up to about 5,000 rated players in one area the board is complete and answers in under a quarter of a second locally.
2. **Above 5,000 players in one area the board is incomplete (existed before the redesign).** At 10,000 players the 20 km board reported 1,238 verified + 3,762 self-rated = 5,000 instead of 10,000. For Near me the 5,000 kept are the nearest ones; for City and All of India they are whichever the database returns first, not the best 5,000. Ranks and "of N" totals are then wrong. This only matters once a single city passes roughly 5,000 rated players.
3. **Every page redoes all the work.** Page 3 costs the same as page 1, because ranks are worked out in memory each time. Acceptable now; it is the first thing to change at scale.
4. **Self-rated numbers are computed on every request** for every candidate. No extra database calls per player (votes and ratings are fetched in bulk), but it is the main CPU cost.
5. **City filter uses a case-insensitive pattern**, which cannot use an index well. It scanned 100,000 users in the test without trouble, but it grows with total users.
6. **Browser side:** 50 rows per page, more loaded on request, photos lazy-loaded with fixed sizes, no layout shift, one request per category/filter change, answers cached per filter so returning from a profile is instant.

## Proposed, not applied

Nothing below has been built or run against any database. Each needs the owner's approval first.

| When | Proposal | Needs |
|---|---|---|
| Past ~3,000 rated players in one city | Store each player's card number (`card.overall`, `card.batting`, …) on `player_profiles` when answers or votes change, instead of computing it per request | Code change + a one-off backfill (additive field, no data removed) |
| Same time | Sort and page in the database: index `player_ratings` on `(conservative desc, matches desc, user_id)`; index `player_profiles` on `(card.overall desc, user_id)` | Two new indexes; additive |
| Same time | Store a lower-cased city (`city_key`) on users and index it, replacing the pattern match | Additive field + index + backfill |
| After the above | Remove the 5,000 cap for City/State/India boards; compute "my rank" with a count query | Code change only |
| Only if needed later | Cache the first page of the India board for a minute or two in the API process | Code change only; no new infrastructure |

No Redis, Kafka or other new infrastructure is proposed. No ranking rule changes are proposed.
