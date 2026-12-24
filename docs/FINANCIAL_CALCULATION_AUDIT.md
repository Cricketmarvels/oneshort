# Match fees: financial calculation audit

Date: 24 December 2026 · Branch: `feature/premium-match-fees-redesign` · Scope: the fee, split and payment code in
`backend/app/modules/settlements/` and `backend/app/modules/payments/`, and the screens that show its numbers.

No production record was read or changed for this audit. Every figure below was reproduced with made-up players in
an automated test (`backend/tests/api/test_fee_integrity.py`).

## 1. The figures that prompted the audit

The old "Match expenses" screen showed, for one match:

| Shown | Value |
|---|---|
| Match cost | ₹6,000.00 |
| Collected | ₹3,386.37 |
| Still to collect | ₹6,086.63 |
| Progress bar | 56% |
| Players | 12 |

"Still to collect" was larger than the match cost, and the amounts ended in odd paise.

## 2. Reconciliation

Rebuilt with twelve players, one on a fixed ₹250, and ₹3,473 of earlier dues added to unpaid players.

| Line | Amount | How it is made |
|---|---|---|
| Match cost | ₹6,000.00 | sum of the match's costs |
| One player on a fixed amount | ₹250.00 | set by the captain |
| Left for the other eleven | ₹5,750.00 | 6,000 − 250 |
| Eleven equal shares | 8 × ₹522.73 + 3 × ₹522.72 | 5,750 ÷ 11 = 522.7272…; the 8 spare paise go one each to the first eight players |
| Check | ₹6,000.00 | 250 + 8 × 522.73 + 3 × 522.72 |
| Earlier dues added | ₹3,473.00 | unpaid fees from earlier matches, moved onto this match's fees |
| **Asked for in total** | **₹9,473.00** | 6,000 + 3,473 |
| Marked as paid | ₹3,386.37 | 250 + 5 × 522.73 + 522.72 (seven players, none with earlier dues) |
| **Still to collect** | **₹6,086.63** | 9,473 − 3,386.37 |
| of which this match | ₹2,613.63 | 6,000 − 3,386.37 |
| of which earlier dues | ₹3,473.00 | |

Every identity holds to the paisa: `asked = received + still to collect`, and
`still to collect = this match + earlier dues`.

## 3. Findings

| # | Question | Finding | Class |
|---|---|---|---|
| 1 | Is ₹6,086.63 wrong? | No. It is correct, and it includes ₹3,473 of earlier dues. The screen did not say so. | Wording |
| 2 | Is the 56% bar wrong? | Yes. It divided money received (which can include earlier dues) by the match cost alone: 3,386.37 ÷ 6,000. Two different scopes in one ratio. It was worked out in the screen, not the server. | Mixed scopes (screen only) |
| 3 | Is the one-paisa difference between players a bug? | No. ₹5,750 does not divide by 11. Paise are whole numbers and the spare paise are handed out in a fixed order, so the shares always add up to the cost exactly. | By design |
| 4 | Are earlier dues counted twice? | No. When an earlier fee is added to a new match, the old record is marked "moved" and is no longer asked for. Tested. | No defect |
| 5 | Can a payment be lost when fees are changed? | **Yes, confirmed.** See section 4. | Calculation defect, fixed |
| 6 | Are totals stale or worked out in several places? | The old screen added up totals itself in three places. | Design weakness, fixed |

## 4. Confirmed defects (all fixed, all with a test)

1. **Payment lost when a changed fee is shared.** Captain shares ₹700, starts a change to ₹750 (a draft), the
   player pays ₹700, the captain then shares the draft. The draft still held "paid so far: ₹0" from when it was
   created, so the player was asked for the full ₹750 again. Now the amounts paid are read again inside the same
   database transaction that shares the fees. Result: ₹50 left. Test: `test_payment_during_a_draft_revision_is_kept`.
2. **A draft could be rewritten after it had been shared.** Two screens open at once could overwrite shared fees
   in place. The update now only applies while the fees are still a draft; otherwise the captain sees "The fees
   have changed. Review the latest amounts."
3. **Fee lowered below what was already paid.** The extra was silently dropped. It is now kept on the record as
   "paid extra" and shown to the captain and the player. Nothing is refunded automatically.
4. **Players could read everyone's fees.** Any player of the match could fetch every player's amount and status
   and the group message. See `PAYMENT_AUTHORISATION_MATRIX.md`.
5. **Reminders went to players who had already said "I've paid".** They are now left out until the captain checks.

## 5. What was not changed

- The split rule, the rounding rule (exact, or round up to ₹1) and the order spare paise are handed out.
- How earlier dues are moved onto a new match.
- Stored fee records: no migration, nothing rewritten. New fields are added only when a new payment is recorded.
- The policy that the captain also pays a share unless they set themselves as "plays free".

## 6. One number, one place

`backend/app/modules/settlements/money.py` now adds up a match's fees once, in whole paise, and the server sends
the result (`summary`) with the payments list. The screens only display it. See `PAYMENT_RECONCILIATION_RULES.md`.

## 7. Open point

Discarding unshared changes puts the match costs back to what was last shared. If a second device shares the draft
in the same instant, the costs list could be restored after the share. The fees players see stay correct (they are
frozen when shared); only the captain's cost list could differ. Rare, not fixed in this work, listed in
`FEE_SPLIT_REVISION_SAFETY.md`.
