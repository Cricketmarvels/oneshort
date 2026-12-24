# Who can do what with match fees

Every rule below is checked on the server (`payments/service.py`, `settlements/service.py`, `context.py`).
Hiding a button is never the only protection. "Captain" includes co-captains and team admins of the match's team.

| Action | Captain of this match | Player in this match | Anyone else (incl. another team's captain) |
|---|---|---|---|
| See match costs and the full list of fees | Yes | No | No (403) |
| See own fee, breakdown, history | Yes | Yes, own only | No |
| See another player's fee, status or dues | Yes | **No** (was possible before; fixed) | No |
| Match totals (`summary`) | Yes | Not sent | No |
| Group WhatsApp message (lists everyone) | Yes | **No**, 403 (was possible before; fixed) | No |
| One player's reminder text | Yes | No | No |
| Add or remove costs, edit shares, save draft, share fees, discard changes | Yes | No | No |
| Mark as paid, part payment | Yes | No (403) | No (403) |
| Correct a payment (reason needed) | Yes | No | No |
| Make a player free / ask them to pay again | Yes | No | No |
| "I've paid" | — | Own fee only | No |
| Report a problem | — | Own fee only | No |
| Notes on a fee | Yes | Own fee only | No |
| Send reminders | Yes (one hour pause between "remind all") | No | No |
| See the captain's UPI ID | Own | Yes, for matches they owe on | No |
| Change the UPI ID | Own only | — | — |

## Privacy

- A player's reply from the server contains only their own record and their own line of the fees. A browser test
  reads the replies and fails if another player's name appears.
- The UPI ID is not on public profiles and is not written to logs or the audit trail.
- OneShort never asks for a UPI PIN and says so on the pay and UPI screens.
- Audit entries record who did what and when (confirm, part payment, take back, correct, free, share, discard).

## Behaviour change to note

Before this work a player could open the group message and the full payments list. Now only the captain can. The
captain still shares the group message in WhatsApp deliberately, as before.
