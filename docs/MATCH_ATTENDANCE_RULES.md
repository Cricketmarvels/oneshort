# Match attendance and squad places: the rules as they are

Read from the server code (`backend/app/modules/squads/`, `invitations/`, `joinlinks/`, `matches/service.py`).
Nothing here was changed by the Match details redesign except the two items under "Changed".

## A "maybe" holds a place

| Question | Answer |
|---|---|
| Does a maybe player take a squad place? | Yes. They are an active squad member like anyone else. |
| Counted in "joined"? | Yes. `joined` = every active squad member. |
| Counted in "confirmed"? | No. Screen shows `joined − maybe` confirmed, and the maybe count beside it. |
| Counted against capacity / spots left? | Yes. `spots left = capacity − joined`. |
| Can someone else take a maybe's place? | Not automatically. Only if the player leaves or the captain removes them. |

So "5 of 12 joined · 4 confirmed · 1 maybe · 7 spots left" is exactly what the data says. Tested:
`test_maybe_holds_a_place_and_its_note_stays_between_player_and_captain`.

## States and the words shown

| Stored | Who | Shown |
|---|---|---|
| in squad, `commitment = confirmed` | squad player | You're playing |
| in squad, `commitment = tentative` (+ note) | squad player | Maybe · "Your note: …" |
| invitation from captain, pending | invited player | You've been invited |
| accepted invitation or own request, not yet confirmed by captain | player | Waiting for approval |
| not connected to the match, match open, places free | anyone allowed to see it | Request to join |
| match not open | — | This match isn't accepting new players. |
| no places | — | All spots are taken. (There is no waitlist, so no button.) |

The stored states are unchanged; only the words are.

## Actions

| Action | Rule on the server |
|---|---|
| Yes, I can play / I'm not sure yet | Own squad place only; only while the squad can still change. The captain is notified. |
| Leave squad | Own place only; frees the place; captain notified. The captain cannot leave (calls the match off instead). |
| Request to join | Goes to the captain. Not a place until the captain confirms. |
| Join by invite link | Takes a place at once if one is free; the last place is given to one player only (decided on the server, not on screen). |
| Remove a player | Captain / co-captain only. The player is told. |
| Call off | Captain / co-captain only, with a reason. Players are told; shared fees are closed. |

Leaving or being removed never starts a search for a replacement by itself. "Find players" only opens the
search screen; invitations go out only when the captain starts a search there.

## Roles

Counts come from each squad member's one assigned role (batter, bowler, keeper, all-rounder). Nobody is counted
twice. "2 of 3" and "1 bowler needed" appear only for roles the captain asked for when creating the match;
otherwise just the count. The old "2/0" is gone.

## Changed in this work

1. **Maybe notes are private.** Before, every squad member received everyone's note ("Urgent work"). Now only
   the player and the captain/co-captain receive it. Everyone still sees that the player is a maybe.
2. **Two new facts sent by the server** (nothing stored differently): how many of the joined are maybe
   (`tentative_total`), and whether a squad member is a co-captain (`is_co_captain`).

## Not changed

Capacity, who counts, deadlines, approval rules, the outside-players switch, One Short settings.
