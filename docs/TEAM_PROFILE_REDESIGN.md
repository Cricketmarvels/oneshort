# Team profile redesign

Branch `feature/premium-team-profile-redesign` · 24 December 2026 · Live on UAT and production (build `index-XnnROED9.js`).

The Team profile (`/team/:id`) was rebuilt to the approved picture: a photo banner with the team's badge, the
captain, three tabs (Overview, Players, Results), a Next match card, the team record in one strip, and a Results
tab with the win rate, one bar and the match history. Nothing that worked before was removed.

Pictures: `design/teams/` (new), `design/teams/before/` (previous screen), `design/teams/responsive/` (320px to
1280px). All were taken from the running app on a local test stack with fictional teams.

## What was wrong before

- A dark identity card with a plain letter in a square instead of a badge.
- "Greater noida west, Greater noida west": area and city repeated, untidied.
- Four separate figure cards, one of them a "new" rating that meant nothing.
- The team's scheduled matches were shown only as "Open positions", and only to captains.
- The record was a donut plus a second progress bar saying the same thing.
- The invite sheet did not say plainly that the link adds people straight away, and turning it off used a
  browser pop-up.
- Removing a member happened on one tap, with no confirmation.
- A member had no way to leave a team from the app (the server allowed it; the screen never offered it).
- The share button copied a line of text with no choice of where to send it.

## What changed

| Area | Now |
|---|---|
| Header | Back · "Team profile" · share |
| Banner | The team's cover photograph; without one, OneShort's drawn ground (decoration, never passed off as the team's ground). Badge, name, place once, "Friendly · T20" |
| Badge | The uploaded logo shown whole; otherwise a shield with the team's initials, the same on every screen |
| Captain | One row with the captain's photograph; co-captains listed under it |
| Tabs | Overview · Players (n) · Results, in the address (`?tab=`), so Back steps between them |
| Next match | Date tile, title in two lines, time, ground, that match's own places, "View match" |
| Record | Matches · Wins · Win rate in one strip; "See results" |
| Players | Count, players by role, one list with photographs, Captain / Co-captain badges and "(You)" |
| Results | Win rate, one bar split by outcome, the numbers in words, Before OneShort / On OneShort, recent form, recorded results |
| Sharing | "Share team profile" (shows the team) is separate from "Invite players" (adds people) |
| Editing | Logo and cover upload, the same fields as before, a prompt before discarding changes |

## Kept from the old screen

Accept / decline a team invitation, ask to join, the pending notice, the captain's New match / Find players /
Edit team, join requests with Approve and Decline, fixtures that need action, upcoming team-against-team
fixtures, the CricHeroes link, invited players, make / remove co-captain, remove a member, cancel an invitation,
the invite link with its joined count and off switch, the team record form, "N matches need a result" with the
result and fee prompts, player contributions, rivalries, city rank, streak and the demo-data note, team rating
(shown only when the team has one).

## Differences from the approved picture

- **Banner photograph.** The picture shows a sunset ground. No team has a cover photograph yet and OneShort has no
  approved photograph of an empty ground, so teams without their own photograph get the drawn ground already used
  on profile pages. Captains can now upload a cover.
- **Captain row.** Shows the captain's photograph when they have one; the shield icon otherwise.
- **Next match** also shows the format beside the time.
- **Results** adds one line when there are no-results, saying which matches the win rate counts.
- **Recent form** appears only when results were recorded match by match on OneShort.

## Server changes (all additive, no migration)

- `GET /teams/{id}` → each upcoming match also carries `venue_name`, `squad_capacity`, `joined`, `timezone`,
  `open_to_outside`.
- `GET /teams/{id}` → people outside the team now receive only the matches the captain opened to outside
  players, and never the ground's name. Before, the reply listed every upcoming match to anyone signed in (no
  screen showed it). This is the one behaviour that got stricter.
- `GET /teams/{id}/record` → each recent result also carries `format` and `area`.

## Not built, and why

- **Opponent, score and margin on results.** A OneShort result is won / lost / tie / no result. There is no
  score or margin stored, so none is shown.
- **Voided or corrected results as their own state.** A captain can record a result again and it replaces the
  old one; there is no "void".
- **A separate home-ground page, ground photographs, team group photographs.** The team stores an area, a city
  and a map point only.
- **Captaincy transfer, private teams, a waiting list.** Not in the server.
- **"Invite to match" from a member's menu.** The match screens already do this; no duplicate was added.
- **Paging of results.** The server returns the latest 10; the screen says so when there are more.
- **Signed-out viewing of a team page.** Unchanged: the page needs an account; the invite link has its own
  signed-out preview.

## UAT and rollback

- UAT: `./scripts/vercel-deploy.sh --uat`. The team badge also changes on the Teams list, so the UAT check will
  ask for the "Teams" picture to be approved again (player side only).
- Rollback: redeploy the previous build. There is no data change to undo; the new reply fields are ignored by
  the old screens.
