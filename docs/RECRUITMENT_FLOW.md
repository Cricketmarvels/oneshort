# Recruitment flow (Auto invite)

The engine is the existing One Short search (see `docs/ONE_SHORT.md`). The redesign changes the screen in front of
it and lets one search ask for several kinds of player. There is still one scheduler and one place where
invitations are created.

## Steps

1. **Write.** The captain types a message or taps role buttons. Nothing is sent to players.
2. **Review request.** The server checks the request against the chosen match and answers with: the needs, how many
   eligible players are free for each, differences from the match, and who would be asked first. Still nothing sent.
   One message is shown if something is missing:
   - "Tell us who you need."
   - "Choose a match to continue." / "Create a match to start inviting players." / "This squad is full. Choose another match."
   - "We couldn't understand the playing role. Tap a role below, or write it another way."
   - "Your squad has only 2 spots left. Please request 2 players or fewer."
   - "Auto invite is switched off right now. Use Browse players to invite someone yourself."
3. **Start inviting.** Only this button creates a search. A second tap, a retry after a network failure, or the same
   request arriving twice returns the same search (idempotency key). One active search per match.
4. **Batches.** 5 players now, 5 more after 5 minutes, 10 more after 10 minutes (unchanged settings). Each batch asks
   only for kinds of player that are still open and shares the batch between them in turn.
5. **Acceptance.** Inside one database transaction: the invitation is still open, the kind of player is still
   needed, the squad still has a place. Then the place is taken and that need is counted as filled.
   - First acceptance of several: the search **continues** for what is still missing.
   - A kind that is now covered: its other pending invitations are closed ("This spot has been filled").
   - The last place in the squad: the search ends and every pending invitation is closed.
   - Two players accepting the last place at the same instant: one gets it, the other is told it is filled.
6. **End.** Filled, stopped by the captain, time ran out, or the match changed / was called off / closed.

## What the captain can do while it runs

| Button | Effect |
|---|---|
| Search within 15 / 20 km | widens the same search (never narrower, never past 20 km) |
| Add 15 minutes | extends the same search (never past the match start) |
| Stop search | ends it; pending invitations are closed; confirmed players stay |
| View squad / Return to match | leave the page; the search keeps running on the server |
| Search again | after a search has ended, back to the request with nothing sent |

The counters (Invited, Waiting, Confirmed, Said no) and the per-kind lines come from the server's records of that
search. Nothing on the screen is estimated or animated without data behind it.

## Match selection

| Situation | Screen |
|---|---|
| Opened from a match | that match; Change appears only if another match has room |
| One match with room | selected |
| Several | the soonest is suggested; Change opens "Choose a match" with spots left for each |
| None | "No upcoming match / Create a match to start inviting players." with Create match; the message is kept while the match is created |
| Full squad | "This squad is full." with Choose another match, or Create match when there is no other |
| Matches failed to load | "We couldn't load your matches." with Try again |
| Match finished, called off or not the captain's | "This match isn't taking players." |

Squad size comes from the match (`squad_capacity`, `confirmed_total`). Nothing assumes eleven.

## Switches that are respected

- `ONE_SHORT_ENABLED` off: no Auto invite tab, no mention of it in "How it works"; Find players is Browse players.
- `ONE_SHORT_DISPATCH_ENABLED` off: the captain can write and review, but Start is refused with a plain message and
  the server refuses too.
- `OUTBOUND_MESSAGES_ENABLED` and the notice outbox are untouched: invitations go through the same queue as before.

## Changed rule to be aware of

Before, asking for 5 players with 2 places left quietly became a search for 2. Now it is refused with the sentence
above, in the preview and when starting with a `needs` list. The old single-role API call keeps its old behaviour
so that nothing already using it breaks.
