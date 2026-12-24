# Match fees: test report

Date: 24 December 2026 · Branch: `feature/premium-match-fees-redesign` · Where: local isolated stack only (own
database `cricket_e2e`, message simulator on). Made-up accounts and amounts. No WhatsApp, push, email or payment
request left the machine. Nothing was run against UAT or production.

## Results

| Check | Result |
|---|---|
| Server: format, lint (`ruff`) | clean |
| Server: types (`mypy`, 208 files) | clean |
| Server: all tests (`pytest`) | **509 passed, 0 failed** |
| Web: types (`tsc`) | clean |
| Web: lint (`oxlint`) | 0 errors (warnings only, none new of a new kind) |
| Web: build | ok |
| Browser: whole suite (Playwright, 390px phone) | **88 passed, 0 failed** |
| Browser: fee tests again after the last wording change | 11 passed |
| Pictures: 42 captures at 320–1280px | none scroll sideways |

## New server tests (`backend/tests/api/test_fee_integrity.py`, `tests/unit/test_fee_calculator.py`)

| Test | Proves |
|---|---|
| Payment during a fee change is kept | ₹700 shared → ₹750 draft → pays ₹700 → share → ₹50 left |
| Fee lowered below what was paid | the extra stays on record as "paid extra" |
| Twelve players with earlier dues | the audit's figures reconcile to the paisa |
| Part payments | recorded once per request; zero, negative and too-much refused; take back; full; duplicate refused; history and audit in order |
| Two confirmations at once | one is recorded, the other is told it is already recorded |
| A player gets only their own fee | other players' data absent; another team's captain gets 403 |
| Reminders | players who said "I've paid" are skipped; preview sends nothing; the claim survives a fee change; old version closed |
| ₹1,000 between three; large amounts | 333.34 / 333.33 / 333.33; exact with big numbers |

## New browser tests (`web-next/e2e/match-fees.spec.ts`)

1. Match fees shows the server's figures; this match and earlier dues are separate; no percentage.
2. Player payments: part payment, full payment and correction, each recorded once; counts follow.
3. Reminders: confirmation first; paid and waiting players left out; "queued"; then paused.
4. A player sees only their own fee, on screen and in the server's replies; "I've paid" does not mark it paid.
5. All paid; fees not shared yet.
6. Both captain screens fit 320px; "Mark as paid" is at least 44px tall.

## Existing tests changed, and why

| Test | Change |
|---|---|
| `test_settlements.py` (2 checks) | a player asking for the group message now expects 403; the content is checked through the captain |
| `fee-custom.spec.ts`, `fee-revise.spec.ts` | follow the three steps and new words; same amounts checked; the discard test now also checks "Keep editing" changes nothing |
| `fee-link.spec.ts` | the message opens from "Preview WhatsApp message" |
| `notifications.spec.ts` | player uses "I've paid"; captain confirms in the Confirm payment sheet |

No check was removed to make anything pass.

## Looked at by eye (three passes against the approved picture)

- Pass 1: layout and order match. Fixed: full-page captures, player names in the plain font, "This match" labels.
- Pass 2: step 3 list was cramped and cut names. Rebuilt; a text-as-icon glitch on "Save draft" removed.
- Pass 3: wording ("Paid" instead of "Already paid ₹x · ₹0 left"); small screens.

Differences from the picture, on purpose: "This match" has a third row, "Left for this match"; the green card has
"See breakdown" when earlier dues are included; the button says "Remind 4 players" in the sample because one of
the five unpaid is a guest without the app.

## Not tested

- Real WhatsApp delivery of reminders (simulator only, by rule).
- "Open a UPI app" on a real phone (the link is standard `upi://pay`; shown only on phones).
- Real iPhone/Android devices; tablet and desktop were checked by picture only.
- UAT: not deployed.
