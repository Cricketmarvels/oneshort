# Leaderboard (Rankings) redesign

Branch `feature/premium-leaderboard-redesign`. Built to the approved "Premium Sports Editorial" reference, the same direction as the home dashboards. Not deployed anywhere.

Screenshots: `design/leaderboard/` (fictional players only). Before and after side by side: `design/leaderboard/compare-rankings.png`.

## What the player sees, top to bottom

1. **Header** — official logo and wordmark, serif "Rankings", round Search and Filters buttons (Filters shows how many are on).
2. **Your rating** — forest-green card with your photo, name, "Rank 12 of 12 · Self-rated", your rating out of 10. Tap opens your rating page.
3. **Category pills** — Overall, Batting, Bowling, All-round, Rising. These and the toolbar stay at the top while scrolling.
4. **Toolbar** — area ("Noida · 20 km"), and "How ratings work".
5. **Summary line** — what the list actually holds, e.g. "12 self-rated players · No verified matches".
6. **Top three** — one podium card, 2 – 1 – 3, medals, laurel for first.
7. **Ranked list** — from rank 4, one card, "Rank / Player / Rating / 10". Your own row is light green with "(You)".
8. **Show more players** — next 50.

It is one scrolling page; the two pictures in the reference are two scroll positions of it.

## Problems found in the old screen

| Problem | Now |
|---|---|
| The player's own standing was a plain card among several | One prominent card at the top |
| Top players looked like every other row | Podium with medals |
| Self-rated and verified were easy to confuse | Every card and list says which it is; a summary line states it |
| "of 10" repeated on every row | Once, in the list header |
| Only the first batch of self-rated players could ever be seen | The list pages 50 at a time in a fixed order |
| Category and area were lost after opening a profile | Kept, with the scroll position |
| "Near me" needed phone location | Works from the saved home area too; phone location is optional |
| A failed load showed a bare message | Card with "Try again" and "Change area" |
| Broken photo left a broken image | Falls back to initials |

## Decisions worth knowing

- **Ranking rules were not changed.** See [LEADERBOARD_RATING_METHODOLOGY.md](LEADERBOARD_RATING_METHODOLOGY.md) for the formula and tie-breaking as they exist.
- **Podium players are not repeated** in the list below; the list starts at 4. With fewer than three players there is no podium, just the list.
- **Search keeps real ranks.** Finding one player by name shows them with their true rank, not as number one. Search covers the rows already loaded; below it, "More players near you" uses the existing name search.
- **Invite** is the existing "Invite to a match" sheet and the existing server checks: captains only, never on your own row, a second invite to the same player for the same match is refused by the server.
- **No rating yet:** "Discover your cricket rating — Complete your assessment". **Rated but outside the chosen area or category:** says so and offers "Change area" / "See overall". A rank is never invented.
- **Empty area:** "No ranked players nearby" with "Expand search radius" and "Show all of India". No sample rows.

## Not built, on purpose

| Item in the brief | Why not |
|---|---|
| Availability dot on rows | The leaderboard has no availability data; showing one would be made up |
| Rank movement arrows for self-rated players | No history exists for them. Movement is available for verified ranks only |
| Free-form radius | Server supports 5, 10, 20 and 50 km |
| Search across players not yet loaded on a long list | Would need a server change; today search covers loaded rows plus nearby name search |

## Accessibility

Pills are a keyboard tab list; every row, podium place and button has a spoken label ("Number 4: Pranav Joshi, 6.1"); own card reads rating, rank and whether verified; targets are at least 44 px; checked at 200% text size.

## Screen sizes checked

320, 360, 375, 390, 393, 412, 430, 768 and 1280 px wide: no sideways scrolling at any of them, last row clears the bottom bar. On 320 px phones the "How ratings work" link shortens to "Ratings" and player names may take two lines.

## Server change

One, additive: `page` / `page_size` now also page the self-rated list (`backend/app/modules/competition/leaderboards.py`). The reply has the same fields as before. No database change, no new index, no migration.

## Rollout

- **UAT:** `./scripts/vercel-deploy.sh --uat`. The UAT regression's leaderboard screenshot will differ from the approved baseline because the screen changed; the owner reviews and approves the new picture before it becomes the baseline.
- **Production:** only on the owner's word, after UAT passes.
- **Rollback:** the change is code only. Redeploy the previous commit (`main` at `eb601be`) with the same script, or promote the previous deployment in Vercel. No data to restore.

## Related

[LEADERBOARD_COMPONENTS.md](LEADERBOARD_COMPONENTS.md) · [LEADERBOARD_RATING_METHODOLOGY.md](LEADERBOARD_RATING_METHODOLOGY.md) · [LEADERBOARD_PERFORMANCE_REVIEW.md](LEADERBOARD_PERFORMANCE_REVIEW.md) · [LEADERBOARD_TEST_REPORT.md](LEADERBOARD_TEST_REPORT.md)
