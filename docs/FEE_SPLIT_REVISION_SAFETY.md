# Changing fees after they are shared

## How it works

Fees have versions: **draft** (only the captain sees it) → **shared** → **replaced** when a newer version is
shared. Shared versions are never edited; a change is always a new version. Players only ever see the shared one.

## What happens when updated fees are shared

All in one database transaction, so it either all happens or none of it does:

1. Check the draft has not changed since the captain looked at it. If it has: "The fees have changed. Review the
   latest amounts."
2. Close the old version's payment records, so nothing more can be recorded against them.
3. Read again what each player has actually paid, including payments made while the draft was open.
4. Write the new fees: `still to pay = new fee − already paid`. Paid more than the new fee → kept as "paid extra".
5. Carry over any "I've paid" waiting for the captain.
6. Mark the old version replaced.

## The case that used to fail

| Step | Old result | Now |
|---|---|---|
| Share ₹700 | asked ₹700 | asked ₹700 |
| Start a change to ₹750 (draft) | — | — |
| Player pays ₹700 | paid | paid |
| Share the draft | **asked ₹750 again** | **₹50 left** |

Test: `test_payment_during_a_draft_revision_is_kept`.

## Discard changes

"Status quo" is now **Discard changes**, with a question first: "Discard your changes? Players will continue to
see the last shared fees." → Keep editing / Discard changes. Discarding deletes the draft and puts the cost list
back to what was last shared. Players are not told, because nothing changed for them.

## Nothing reaches players by accident

Typing in the three steps saves a draft. Players are told only when the captain taps "Share fees with players" /
"Share updated fees".

## Known limits

- Discard and share at the same instant from two devices: the fees players see stay correct, but the captain's
  cost list could be put back after the share. Not fixed here; fix is to do the restore inside the same
  transaction, guarded on the draft still existing.
- Lowering a fee below what was paid does not refund anything. The extra is shown; the captain settles it.
