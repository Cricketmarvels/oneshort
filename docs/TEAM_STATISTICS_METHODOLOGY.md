# Team statistics: where the numbers come from (unchanged)

Source: `backend/app/modules/teams/record.py`. The screen does no arithmetic of its own beyond rounding.

## Three sources, added once each

| Source | Shown as |
|---|---|
| The record a captain types in once (won, lost, ties or draws, no results) | Before OneShort |
| A result the captain records after a OneShort match (won / lost / tie / no result) | On OneShort |
| A confirmed result of a team-against-team fixture (both captains agreed) | On OneShort |

Total = Before OneShort + On OneShort. A match has one result; recording it again replaces it.

## Win rate

`win rate = won ÷ (won + lost + tied) × 100`, rounded to a whole number on screen.

- No-results are left out of the win rate but counted in "matches played".
- Ties and draws count as played and not won.
- Example: 48 won, 54 lost, 0 ties, 0 no results → 48 ÷ 102 = 47.06% → **47%**.
- Example: 12 won, 6 lost, 1 tie, 1 no result → 12 ÷ 19 = 63%, "20 matches played". The card then adds
  "Win rate counts matches with a result: 12 won out of 19."
- No match with a result → no percentage is shown ("No matches played yet." or "–"), never 0%, NaN or infinity.

## What is and is not counted

| Case | Treatment |
|---|---|
| Cancelled match, draft match | Never counted |
| Match that ended with no result recorded | Not counted; managers see "N matches need a result" for 30 days |
| Abandoned match | Counted only if the captain records "No result" |
| Corrected result | Replaces the earlier one; counted once |
| Voided result | Not a state in OneShort |

## What the screen will not do

- It does not call the typed-in record "verified". It is labelled "Before OneShort" with the line "the record
  the captain entered".
- It does not build "Recent form" from totals. Form shows only results recorded match by match, newest first,
  up to five.
- It does not show opponents, scores or margins: none are stored for these results.
- The bar shows all matches played (won, lost, ties, no results), and the same numbers are written beside it
  and in its description for screen readers.

## Team rating

Separate from the record. A team has a rating only after verified team-against-team results. With no rating the
page shows no rating at all (the old "new" figure is gone).
