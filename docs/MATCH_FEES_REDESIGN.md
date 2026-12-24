# Match fees redesign

Date: 24 December 2026 · Branch: `feature/premium-match-fees-redesign` · Status: built and tested locally. Not
committed, not on UAT, not on production.

Related: `FINANCIAL_CALCULATION_AUDIT.md`, `PAYMENT_RECONCILIATION_RULES.md`, `FEE_SPLIT_REVISION_SAFETY.md`,
`PAYMENT_AUTHORISATION_MATRIX.md`, `MATCH_FEES_TEST_REPORT.md`. Pictures: `design/fees/`.

## What was wrong with the old screen

- One long page did everything: costs, players, custom amounts, dues, preview, sharing and collecting.
- "Still to collect" could be larger than the match cost with no explanation (it included earlier dues).
- A progress bar compared two different things (see the audit).
- Finance words: "Match expenses", "Revise split", "Status quo", "Outstanding", "Pending".
- Every row repeated a "Pending" badge; payment actions were crowded into the row.
- A player could see everyone's amounts.

## The screens now

One address, `/fee?ledger=<id>`, same as before, so existing links and notifications still work.

| Screen | Address | What it is for |
|---|---|---|
| Match fees | `/fee?ledger=…` | What the match cost, what is still to collect, your own share |
| Player payments | `…&view=payments` | Who has paid; mark as paid; remind |
| Edit player shares | `…&view=edit&step=1..3` | 1 What did the match cost? 2 Who's sharing the cost? 3 Check the fees |
| My match fee | a player opening the same link | Only their own amount, why, and where to pay |

### Match fees
Match card (the match's own photo, or the app's licensed cricket picture, never presented as the venue) → green
card → "This match" → "Your share" → Edit player shares / Preview WhatsApp message → **View payments**.

Green card states: Still to collect (with "Includes earlier dues" and **See breakdown** when that is true) ·
All fees collected · Match fees not shared yet (with "Calculate and share fees"). Money a player has questioned is
shown as its own line in the breakdown.

"This match" shows Match cost, Marked as paid, Left for this match — all three for this match only — plus any of:
extra from rounding up, covered by advances, not being collected, moved to a later match, paid extra.

### Player payments
Unpaid / Paid / All with live counts ("Says paid" appears only when someone is waiting). Unpaid is chosen first
while anything is unpaid. One white list; tap a row to open the cream panel: This match, Earlier dues (tap for the
matches they come from), Total, Already received, Still to pay. Then **Mark as paid**, Send reminder, Preview
message, Correct payment, Payment history, No fee for <name>, Notes.

- **Confirm payment** sheet: amount (filled with what is left; a smaller amount records a part payment and shows
  what remains), UPI / Cash / Other, optional note, "Only confirm after you receive the money."
- **Correct payment** sheet: needs a reason; the history is kept.
- **Send payment reminders?** sheet: who will get one, who will not and why. The result says "queued", never
  "delivered".
- **Your UPI ID** sheet: view, copy, edit.
- **Preview WhatsApp message**: one player's own message, or the group message; Copy and Share on WhatsApp. The
  captain sends it themselves. This is separate from the automatic WhatsApp reminder, whose approved template text
  is unchanged.

### My match fee (player)
Green card: You need to pay ₹X · Waiting for your captain to confirm · You're all paid up! · Your captain is
reviewing this payment · You don't owe anything for this match · Moved to a later match. Then "Why this amount",
"Pay your captain" (name, UPI ID with Copy, "Open a UPI app" on phones, **I've paid**), Payment history, Report a
problem, Notes. It says plainly that OneShort does not take or check payments.

## Words changed

Match expenses → Match fees · Revise split → Edit player shares · Collect payments → View payments · Total match
cost → Match cost · Participants → Players · Previous dues → Earlier dues · Outstanding → Still to pay / Still to
collect · Pending → Unpaid · Status quo → Discard changes · Publish revised split → Share updated fees ·
Waive → Plays free / No fee.

## New parts (code)

| File | Holds |
|---|---|
| `web-next/src/screens/money/fee.tsx` | the four screens and the switch between them |
| `web-next/src/components/fees/parts.tsx` | header, match card, green card, filters, payment row, breakdown, history, all sheets |
| `web-next/src/components/fees/edit.tsx` | the three-step Edit player shares (same logic as before, incl. WhatsApp list import) |
| `web-next/src/components/fees/art.tsx` | line icons and the stumps drawing |
| `backend/app/modules/settlements/money.py` | the one place that adds fees up |

Reused: dashboard colours and type (`.dash` tokens), `PlayerAvatar`, `Sheet`, `ShareBox`, `formatPaise`.

## Server changes (all additive; no migration)

- Payments list reply gains `summary` (captain only), `viewer_is_manager`, and per player: `share_paise`,
  `earlier_paise`, `received_paise`, `overpaid_paise`, `carried`, `receipts`, `remindable`.
- Mark-paid accepts `amount_paise` (part payment) and `request_id` (so a repeat is recorded once).
- Correct accepts `receipt_id` (take back one part payment).
- New: `GET /settlements/{id}/payments/{player_id}/message` (preview one player's reminder; sends nothing).
- Remind-all reply gains `waiting`.
- Players now get only their own record; the group message is captain-only.

## Not included

- No payment processing, no UPI collect request, no refunds. OneShort still only records.
- No "reminder delivered" status: the provider's delivery receipts are not wired to this screen.
- The Money tab (`/money`) and the dashboard fee cards keep their current approved design and wording.
- Photos on the match card: only the match's own cover photo or the app's stock picture; no venue photo lookup.

## Putting it on UAT, and taking it back

Needs the owner's go-ahead first. Then: `./scripts/vercel-deploy.sh --uat` (builds, deploys, runs the UAT
regression). The fee screens' UAT pictures will differ from the saved baselines; those need the owner's approval
(`scripts/uat-regression.sh --approve` is run only on the owner's word).

To take it back: redeploy the previous commit (`eb601be`) with the same command, or in Vercel choose the previous
deployment → Promote. No database change needs undoing: old code ignores the new fields. Part payments recorded
meanwhile stay correct for old code too, because the amount still to pay is stored the same way as before.
