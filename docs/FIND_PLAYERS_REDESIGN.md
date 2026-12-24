# Find players redesign

Branch `feature/premium-find-players-redesign`. Built against the approved reference (Auto invite on the left,
Browse players on the right). Not deployed anywhere; not committed.

## What the captain sees now

One screen, **Find players**, with two tabs.

**Auto invite** (the feature known inside the code as "One Short?")

1. Back, "Find players", a help button that opens "How it works".
2. The two tabs.
3. "What do you need?" and a message box, directly under the tabs.
4. Role buttons: + Batter, + Bowler, + Keeper, + All-rounder. A tapped role becomes "− 1 Bowler +".
5. "Your match" with the match card (photo, name, date, ground, bar, "5 of 12 joined", "7 spots left") and Change.
6. "Search within 10 km" and "Search for 30 min".
7. "Check the details before anyone is invited."
8. "Review request".

Review request opens a second step: the match, the players needed (with how many are free nearby for each kind),
the distance and time, the match fee when the match has one, anything the message disagrees with the match about
(each must be ticked), and who will be asked first. "Start inviting" starts the search; "Edit request" goes back.
Nothing is sent before "Start inviting".

A running search shows "Finding players" with Invited / Waiting / Confirmed / Said no, a line for each kind of
player, who has joined, and: Search within N km, Add 15 minutes, Stop search, View squad, Return to match.

**Browse players**

Date row and place row ("Sector 150 · 10 km"), five role filters with cricket icons, "Available players" with a
sort (Nearest / Top rated), then the players or the empty state. Captains get Invite, which opens "Invite Rahul to
play?" with the match shown; Cancel sends nothing. Players who are not captains see the same list without Invite.

## Routes

| Address | What opens |
|---|---|
| `/match/players` | Find players; Auto invite first when it is switched on; the soonest match with room is suggested |
| `/match/:id/players` | Find players for that match |
| `/find-players` | Find players, Browse players first (this is where the home "Find a player" card goes) |
| `/match/:id/requests` | **New.** Squad and requests: who has joined, the request board, regulars, match time, call off |
| `?way=one-short`, `?way=browse`, `?step=review` | open a tab or the review step directly; old links keep working |

The request board used to sit under the search on `/match/:id/players`. It now has its own page so the Find players
screen can follow the approved order. Match details ("Squad, requests and match time", "Review requests", "Manage
squad") and the captain profile link to the new page.

## Wording

| Before | Now |
|---|---|
| Find a player | Find players |
| One Short? (tab) | Auto invite |
| Find manually (tab) | Browse players |
| Find & Invite | Review request, then Start inviting |
| More settings | Search within / Search for |
| One Short search | Finding players |
| NEAR YOU, FILL YOUR SQUAD labels | removed |

The home dashboard cards keep their wording ("Find a player"), because they are covered by the approved UAT
screenshot baselines.

## Defects found and their causes

| What went wrong | Cause | Fix |
|---|---|---|
| Grey loading boxes that never went away on Find players with no match chosen | The screen waited on `isPending` of a request that is switched off when there is no match id; a switched-off request stays "pending" for ever | The screen uses `isLoading`, and draws a state for every outcome |
| Failing to load matches looked like "No open matches" | The error of the matches request was never read | "We couldn't load your matches." with Try again |
| "Find & Invite" covered the settings | The button was in a bar fixed to the bottom of the screen | The button is part of the page, after the settings |
| The same thing asked two or three times (role, then "check the details", then a disabled button) | Three separate messages, each with its own rule | One message at a time, shown when Review request is tapped |
| A disabled button with no reason | The button was switched off until every check passed | The button is always usable and says what is missing |
| "All-rounders" cut off at the edge | Five equal columns, the longest label needs more | Columns sized to the labels; checked from 320 px up |
| Role buttons ran off the side of the phone | A single sideways-scrolling row | The buttons wrap onto a second line |
| "2 bowlers and a keeper" became one bowler | The sentence reader kept only the first role | Every role in the sentence is kept; the search fills each one separately |
| Asking for more players than there are places was quietly cut down | The count was capped without saying so | Refused in words: "Your squad has only 2 spots left. Please request 2 players or fewer." |
| When the last place filled, the screen jumped back to an empty form saying the squad was full | The finished search was only shown while the match still had room | The finished search stays on screen ("Squad complete") |
| A double tap on the start button could press whatever appeared in its place (Stop search) | The new buttons accepted taps at once | The start button sends one request, and the new buttons ignore taps for the first 0.7 s |
| A player living further away who said "free near this ground" was not listed in the day search | The day search only looked at home areas | The place given with the availability counts too |

## What was removed, and where it went

- The old "Find manually" search by exact match time with role counts and several invites at once. Browse players
  replaces it: by day, one invite at a time, each confirmed first. Auto invite covers "invite several at once".
- The "WhatsApp <name>" button the old manual search showed for players who allow it. Browse players does not show
  it. After an invite is sent the captain can message the player in the app ("Message Rahul"). Say the word if the
  WhatsApp button should come back.
- The "Any rating / 4+ stars" filter of the old manual search. Browse players has the "Top rated" sort instead.
- The "Which day do you need a player?" pop-up on opening `/find-players`. The day is now the first row of the
  screen (it starts on the match day, or today).

## Not built

- **Voice input.** Needs a speech service, which is new infrastructure. No microphone button is shown.
- **Map view.** Needs a map provider and showing where players are. Not built; no map button is shown.
- **Left-arm / right-arm.** The message is read and the captain is told it is not used in the search yet.
- **Searching wider than 20 km.** The allowed distances stay 5, 10, 15 and 20 km.

## Before and after

`design/discovery/before/` holds the old screens taken from commit `32c0d09` with the same fictional data;
`design/discovery/01-…14-` are the new ones; `design/discovery/responsive/` has 320 to 1280 px.

## Showing it on UAT (only on the owner's word)

1. `./scripts/vercel-deploy.sh --uat`
2. `./scripts/uat-regression.sh` — the Find players and match pictures will differ from the approved baselines.
   Candidates are saved beside the baselines for the owner to look at; baselines are replaced only after the owner
   says "approved".
3. Production (`--prod`) only on the owner's word for that build.

No database change is needed. Searches started before this build have no `needs` list and keep working.

## Rolling back

- Before commit: `git checkout main` (the branch is local).
- After a UAT deploy: redeploy the previous commit (`32c0d09`) with `./scripts/vercel-deploy.sh --uat`, or promote
  the previous deployment in Vercel.
- Data: nothing to undo. New searches carry an extra `needs` list that the previous build ignores (it reads
  `criteria`, which is still written), and invitations carry an extra `need` number it also ignores. A search with
  two kinds of player that is still running at the moment of a rollback would be treated by the old build as a
  search for the first kind only; stop running searches first (`ONE_SHORT_DISPATCH_ENABLED=false` pauses new
  invitations without a deploy).
