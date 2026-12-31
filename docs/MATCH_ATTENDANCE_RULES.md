# Match attendance and squad places: the rules as they are

Read from the server code (`backend/app/modules/squads/`, `invitations/`, `joinlinks/`, `matches/service.py`).
Nothing here was changed by the Match details redesign except the two items under "Changed". Two captain
actions were added on 31 December 2026: see "Captains" below.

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
| runs the match but has no place, did not create it, match open, places free | team captain or co-captain | Can you play? · Request to join |
| own request waiting, sent by a captain of the team | that captain | Waiting for {creator} to approve your place · Withdraw request |
| match not open | — | This match isn't accepting new players. |
| no places | — | All spots are taken. (There is no waitlist, so no button.) |

The stored states are unchanged; only the words are.

## Actions

| Action | Rule on the server |
|---|---|
| Yes, I can play / I'm not sure yet | Own squad place only; only while the squad can still change. The captain is notified. |
| Leave squad | Own place only; frees the place; captain notified. The captain cannot leave (calls the match off instead). |
| Request to join | Goes to the captain. Not a place until the captain confirms. |
| Request to join, by a captain of the team | Allowed for a team captain or co-captain who did not create the match. Only the person who created it is refused ("You manage this match"). The request goes to the other captains. |
| Approve a request | Captain / co-captain only, and never one's own request from the request cards ("Another captain of this match has to approve your request"). Rejecting one's own request withdraws it. |
| Add from your team | Captain / co-captain only. Gives each ticked team player a place at once, with no invitation to accept. See "Captains" below. |
| Join by invite link | Takes a place at once if one is free; the last place is given to one player only (decided on the server, not on screen). |
| Remove a player | Captain / co-captain only. The player is told. |
| Call off | Captain / co-captain only, with a reason. Players are told; shared fees are closed. |

Leaving or being removed never starts a search for a replacement by itself. "Find players" only opens the
search screen; invitations go out only when the captain starts a search there.

## Captains

Added 31 December 2026. Code: `invitations/service.py`, `squads/team_add.py`, `matches/service.py`
(`can_request_place`). Tests: `tests/api/test_requests_inbox.py`, `tests/api/test_team_add.py`,
`web-next/e2e/captain-join-request.spec.ts`, `web-next/e2e/add-team.spec.ts`.

**A captain asking for a place.** Every captain and co-captain of a team can run every match of that team, and
before this a captain who tapped Request to join on a match a co-captain had created was refused with "You
manage this match". Now only the creator is refused. The server sends `can_request_place` when the viewer runs
the match, did not create it, has no place and no live invitation, the match is open and places are free. Their
request is not shown to them as something to approve, and they are not notified about it.

**Add from your team** (`GET` and `POST /matches/{id}/team-players`, screen `/match/:id/team`).

| Question | Answer |
|---|---|
| Who is listed? | Active players of the hosting team who are not in the squad. The captain's own name comes first, marked "(You)". |
| What is shown beside a name? | What the app already knows for that day: asked to join, said yes to an invitation, invited, ticked the day in the team poll (the newest poll with an option on the match's day), or marked free / maybe. |
| Who cannot be added? | A player marked not available at that time cannot be ticked. On adding, the server also refuses a player already in another match at that time, one with no player profile, a restricted or closed account, and anyone once the squad is full. The reason is shown beside the name. |
| How many at once? | No more than the places left; 30 at most in one request. The server checks again for each player, so the last place goes to one player only. |
| What happens to an invitation or request already there? | A waiting request or an accepted invitation is confirmed. An unanswered invitation is cancelled quietly and the player is added. |
| When can it be used? | While the squad can still change (draft, published, recruiting, squad confirmed, scheduled), not only while the match is open to requests. |
| Can a captain add themselves? | Yes, from this list. It is the one way a captain's own place is confirmed without another captain. |
| Who is told? | Each added player gets "You're in: {match}" with "{captain} added you to the squad" and the day, time and ground, in the app and by push. On UAT and production it also goes out as a real WhatsApp message (template `oneshort_squad_confirmed`) to a player with a confirmed number who has not turned WhatsApp updates off. A captain adding themselves is not told. |

Capacity, who counts as joined and the outside-players switch are unchanged. Because the add sends a real
WhatsApp message, it has been tested on the local copy only, with made-up accounts.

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
