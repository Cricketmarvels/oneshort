# Match details redesign

Date: 24 December 2026 · Branch: `feature/premium-scheduled-match-redesign` · Status: built and tested locally.
Not committed, not on UAT, not on production.

Related: `MATCH_ATTENDANCE_RULES.md`, `MATCH_DETAILS_PERMISSIONS.md`, `MATCH_DETAILS_COMPONENTS.md`,
`MATCH_DETAILS_TEST_REPORT.md`. Pictures: `design/matches/` (old screen in `design/matches/before/`).

## What was wrong

- One long page: title card, squad count, invite card, switch, status, venue, fee, squad list, "Your spot", in
  that order. The answer to "can I play, and where?" was at the bottom.
- "Batter 2/0", "Keeper 0/0": the second number is "how many the captain asked for", which is usually zero.
- A "Pays" chip on almost every squad row.
- The full postal address with the ground's name repeated.
- "Your spot", "Tentative", "Withdraw from squad", "No fee estimate yet. You're paying."
- Every squad member was sent everyone's maybe note.

## The screen now

Header: back · Match details · share. Then the photo banner (format · type, title in two lines when the name
allows), and two tabs.

**Overview**: date and time (Add to calendar for squad members; "Tomorrow at 7:15 AM" / "Starts in 2 hours" close
to the match; a line when the time has changed or the match is called off) · ground, short address, Directions,
"Full address" · Hosted by (opens the team) · fee row · Can you play?

Fee row, one line: Amount not set yet · Around ₹650 per player · ₹522.73 to pay · ₹522.73 · Paid · ₹222.73 left to
pay · You don't need to pay · Waiting for captain to confirm. Captains see "Match fees" with what is still to
collect. It opens the fee screens for squad members; outsiders get the line without a link.

Can you play?: Maybe (note, **Yes, I can play**, Change availability, Leave squad) · You're playing (**Get
directions**, Change availability) · You've been invited (**Accept invitation**, Maybe, Decline, Message) ·
Waiting for approval · **Request to join** / Maybe · This match isn't accepting new players · All spots are taken.

"Can you make it?" sheet: Yes, I'll play · I'm not sure yet (note, "Only you and your captain see this") · I can't
play → "Leave this match? Your place will become available to another player." Keep my spot / Leave match.

Captains: **Manage match** card on Overview with Review requests (when any), Squad, requests and match time,
Invite link, Allow players outside your team, the status moves, the match code, Call off this match (reason
needed). Nothing the old page did was removed.

**Squad**: "5 of 12 joined · 7 spots left", bar, "4 confirmed · 1 maybe", four role icons with counts, the player
list (photo, name, (You), Captain / Co-captain, role, Maybe), then one main button:

| Who | When | Button |
|---|---|---|
| Captain | a search is running | View search progress |
| Captain | requests waiting | Review requests |
| Captain | one place left / several | Find the last player / Find players |
| Captain | squad full | Manage squad |
| Squad player | places free | Find players (helps; captain confirms) |

Captains get a ⋮ on each row: the player's maybe note, whether they share the fee (link to Edit player shares),
View profile, Remove from squad (asks first).

## Extras looked at

| Idea | Outcome |
|---|---|
| Add to calendar | Built (standard calendar file). A changed match time needs the file added again. |
| Countdown | Built, in whole steps (no ticking seconds). |
| Weather | Not built: there is no weather service in the app, and adding one is a product and cost decision. |
| Reminders | Unchanged: the existing day-before and hour-before reminders. |
| Find replacement when someone leaves | The captain's Squad tab shows Find players / Find the last player as soon as a place opens. No automatic search. |
| Waitlist | Not built: the app has no waitlist. A full match says "All spots are taken." |

## Photo

The banner uses the match's own picture when it has one; otherwise the same licensed cricket picture the home
screens use, purely as decoration. The app has no ground photos and no "empty pitch" picture like the one in the
approved design; that needs a licensed photo from the owner.

## Not included / limits

- Completed-match picture (14) and running-search picture (13) were not captured: locally a match cannot be
  marked played before it starts, and a search was not started for the pictures. Both states are in the code;
  the "played" state keeps the old behaviour ("N players played", guests listed, button to the fees).
- Match titles are split into two lines only for the "… season N … match N" pattern.
- The captain's search screen (`/match/:id/players`) and the player's help screen keep their current design.
- Real iPhone/Android devices were not used; phone sizes were checked in the browser.

## UAT and rollback

Needs the owner's go-ahead. `./scripts/vercel-deploy.sh --uat` builds, deploys and runs the UAT regression; the
match screen's UAT pictures will differ from the saved baselines and need the owner's approval.

To take it back: redeploy commit `eb601be`, or promote the previous deployment in Vercel. No data needs undoing:
nothing stored changed, and older code ignores the two new reply fields.
