# Payment reconciliation rules

How OneShort adds up match fees. Source: `backend/app/modules/settlements/money.py` (the only place that does it)
and `calculator.py` (the split). OneShort records payments; it does not move money.

## Units and rounding

- All money is whole paise (integers). No decimals are stored or calculated.
- Equal split: `cost ÷ players`, rounded down; the spare paise are given one each to the first players in the
  list. ₹1,000 between three is ₹333.34, ₹333.33, ₹333.33. The shares always add up to the cost exactly.
- "Round up to ₹1" (the captain's choice) rounds each share up; the extra is shown as "Extra from rounding up".
- Amounts are shown in full Indian format (₹1,23,456.78). `.00` is dropped; other paise are never hidden.

## One player's fee

| Term | Meaning |
|---|---|
| This match | the player's share of this match's cost |
| Earlier dues | unpaid fees from earlier matches moved onto this fee, plus amounts from the captain's own list |
| Paid in advance | money the player gave earlier; it reduces the fee |
| Total | this match + earlier dues − advance, never below zero |
| Already received | what the captain has confirmed so far |
| Still to pay | total − already received |

Money received on a part-paid fee counts towards **this match first**, then earlier dues. This is a display rule
for the "this match / earlier dues" lines; the player's total is the same either way.

## Statuses

| Shown | When |
|---|---|
| Unpaid | nothing confirmed |
| Partly paid | something confirmed, something left |
| Says they paid / Waiting for captain | the player tapped "I've paid"; not yet confirmed. Counts as unpaid. |
| Paid | the captain confirmed the full amount |
| No fee | the captain made the player free |
| Moved to a later match | added to a later match's fee; asked for there, not here |
| Problem reported | the player questioned the fee; left out of reminders |

## Match totals (the `summary` the server sends)

- Asked for = this match + earlier dues.
- Received = received for this match + received for earlier dues.
- Still to collect = this match remaining + earlier unpaid fees. The questioned amount is shown separately inside it.
- Not counted as "to collect": fees made free after sharing, fees moved to a later match. Each is shown on its own line.
- Paid extra (a fee lowered after payment) is shown on its own line and never taken off another player's fee.
- A percentage is only ever shown when both numbers are for the same thing. The old 56% bar is removed.

## Recording money

- Only the captain (or team admin) confirms a payment, after receiving it.
- Amount must be above zero and not more than what is left. More than owed is refused, not trimmed.
- Each confirmation is kept as its own entry (amount, method, note, time, who). Entries are never deleted.
- The same confirmation sent twice (double tap, retry after a timeout) is recorded once.
- Two people confirming at the same moment: one wins, the other is told "This payment has already been recorded."
- A correction needs a reason. The entry stays in the history, marked as taken back, with who and when.

## Checks that must always hold (tested)

```
asked = received + still to collect + made free + moved + covered by advances
still to collect = this match remaining + earlier unpaid
sum of shares = match cost (+ rounding extra)
```
