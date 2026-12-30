# Player Home

The Player side of the home screen (`/`, Player tab). It answers seven questions for a player the moment the app
opens: where can I play, who needs a player, which teams can I join, when am I free, who invited me, what is my next
match, and what does my cricket profile look like.

The Captain hub is a separate screen and was not changed.

## What the old screen got wrong

Found in the audit of the live screen and its code (`components/dashboard/player.tsx` before this change):

| Problem | What a player saw |
| --- | --- |
| Nothing to do when nothing was scheduled | A greeting, one question card, an empty "Games near you" box and a fees row. No search, no way to teams, players or grounds. |
| The same action twice | "When are you free?" card, then a second "Set availability" button under the games. |
| Status that is not news | "All fees paid" took a full row on every visit. |
| A captain's tool as a headline | "Find a player" sat in the first screen for players who run no squad. |
| One stock photograph on every card | Every game card carried the same cricket photo, so cards looked alike and pushed real facts down. |
| Heavy header | Wordmark, place, bell and photo on one line, a full-width switch, then a 36px serif greeting: about 185px before any content. |
| Thin game cards | No team logo, no ground name, no way to ask to join or keep a game for later without opening it. |
| Serif and bronze everywhere | Serif headings and bronze buttons, links and outlines made the screen read as a brochure, not a tool. |

## What is on the screen now

Order down the screen. A section is drawn only when it has something real to show.

1. **Header**: the player's photo (opens Me), "Hi, name", where they play (opens the place picker), and the bell with
   the real unread count. Under it, the Captain hub / Player switch.
2. **Search**: "Search matches, teams, players or grounds". Opens the existing search screen with what was typed.
3. **Still to do on the account** (only if needed): set where you play, or add the WhatsApp number.
4. **What needs the player**, in this order:
   - a match being played **today** ("Match day", a live countdown, ground, squad count, fee, View match, Squad, Directions);
   - **invitations** waiting for an answer (Accept, Decline, Match details, Team profile);
   - the **next game** when it is not today;
   - **fees**, only when something is owed;
   - "Find a player", here when a squad the player is in is short;
   - join requests and polls.
5. **Four quick actions**: Find match, Join team, Nearby players, Find grounds.
6. **"When are you playing next?"**: Today, Tomorrow, Saturday, Sunday, Calendar and Free now. Each opens the
   availability sheet; nothing is shared until the player presses "I'm available". Once time is shared the strip
   becomes a short summary with Edit, Add another date and Turn off. "Remind me tomorrow", "Not this week" and
   "Availability settings" are behind the More button.
   Directly under the strip: **Find a player** ("Help a captain who is one short"), unless it is already shown
   higher up for a short squad.
7. **Games for you**: real open games as cards that swipe sideways. Filters: For you, Today, Weekend, Nearby, Urgent,
   and Saved once something is saved. Each card: team logo and name, match title, day and time, ground, rounded
   distance, format, the role wanted, fee per player, places left, **Request to join**, **Details**, and a bookmark.
8. **Your matches**: the player's other upcoming matches.
9. **Teams looking for players**: logo, area, rounded distance, open places, roles wanted, next game, **Ask to join**.
   Under it, the switch **"Looking for a regular team"**.
10. **Players near you**: photo, name, role, rounded distance, "Free this week". Role filter. Opens the public profile.
11. **Your cricket profile**: the player's card (photo, role, styles, city rank, rating out of 10 with where it comes
    from), View profile, Share. Then the existing prompts while the profile is incomplete.

### Rules the screen keeps

- **Nothing made up.** Every name, count, fee, distance and rating is the server's. No sample content.
- **One availability action.** The strip is the only one. If the player said "Not this week", the strip goes and a
  single quiet "Set availability" link appears under the games instead.
- **"All fees paid" is not shown.** The fees row appears only when money is owed.
- **Privacy.** Distances are rounded by the server. No map point, phone number or email of another person reaches
  this screen. Players nearby cannot be messaged from here.
- **Self-rated is never called verified.** The card says "Verified · N matches" only when verified matches stand
  behind the rating; otherwise "Rated by N captains and teammates" or "Self-rated · not verified".
- **Saving a game reserves nothing** and tells nobody.

### "For you", "Urgent" and the other filters

One request fetches the open games within 20 km (or 50 km after "Search up to 50 km"). Filters work on that list on
the device, so changing a filter costs no network call.

| Filter | Meaning |
| --- | --- |
| For you | All games; the ones asking for the player's own role first, then nearest and soonest (the server's order). |
| Today | Starts today. |
| Weekend | Starts on the coming Saturday or Sunday. |
| Nearby | Within about 5 km. |
| Urgent | Starts within 48 hours. |
| Saved | Games the player bookmarked. |

Games the player is already in are left out.

## Look

Scoped by the class `.ph` on top of `.dash` (`web-next/src/styles/app.css`), on the Player side only.

- Brand green `#10472f` is the one interactive colour: buttons, links, selected chips.
- Sans-serif for all headings and text. No serif on this screen.
- White cards on the warm paper background with a soft shadow in place of outlines.
- Bronze is kept for small accents only: the unread count, "Invitation", "few places left", fees owed.
- Icons are line icons from `components/dashboard/icons.tsx`. No emoji.
- A team with no logo, or a person with no photo, shows initials on a soft green tile.

## Server changes

| Change | Where |
| --- | --- |
| Save and unsave a game: `PUT` / `DELETE /matches/{id}/save`; collection `saved_matches` (unique per player and match) | `discovery/service.py`, `discovery/router.py`, `database/indexes.py` |
| Open games carry `saved` and `venue_name`; `saved_only` filter; radius may be 30 or 50 km | `discovery/schemas.py`, `discovery/service.py` |
| "Looking for a regular team": `PUT /players/me/looking-for-team`; `looking_for_team` on `/home` and on nearby-player rows (captains see "Wants a team") | `players/router.py`, `competition/home.py`, `competition/leaderboards.py`, `competition/schemas.py` |
| Availability prompt carries `snoozed_until` | `availability/ready.py`, `availability/schemas.py` |
| Invitations carry `team_id`, for the "Team profile" link | `invitations/schemas.py`, `invitations/service.py` |
| Deleting an account also deletes its saved games and prompt state | `users/service.py` |

No existing data is changed and nothing needs migrating: the new collection and fields start empty.

## Bottom navigation: evaluated, left as it is

The brief suggested Home / Explore / My Games / Community / Profile. Today the Player tabs are Home / Matches /
Leaderboard / Money / Me.

- **Explore** would duplicate what Home now does itself (search, the four finders, games, teams, players).
- **Community** has little in it for most players yet; a tab that opens to an empty screen is worse than no tab.
- **Money** would lose its tab, and Home now hides fees when nothing is owed, so paying players would lose the one
  place they check.

Recommendation: keep the five tabs. Revisit when Community has regular activity; at that point swap Leaderboard into
the Me screen and give Community its tab. This is the owner's decision; nothing was changed.

## Not built, and why

| Idea | Verdict |
| --- | --- |
| Match alerts ("tell me when a game opens near me") | Worth building next. Needs a saved search and a notification, and a rule for how often to notify. Sharing availability already puts the player in front of captains. |
| Reporting time on the match card | The app does not store a reporting time. Add the field to match creation first. |
| Per-match payment status on the match card | Not on the match record the home screen reads. Fees owed are shown as one total. |
| How often a team plays | Not stored. Teams show members, open places and the next game instead. |
| Cricket Radar (map of games) | Later. Needs a map provider (a cost decision) and a privacy rule for what a pin may show. Grounds only, never players. |
| Practice and nets | Later. Needs ground operators and slot inventory; nothing to list today. |
| Reliability badges | Later. Needs enough attendance history per player to be fair, and a rule for late withdrawals. |
| "Open to play" status | Covered by availability ("Free now" and the day chips). A second status would be the duplicate the brief warns about. |
| Recommendations beyond role and distance | Later, once there is join and attendance history to learn from. |
| Shareable match and player cards (images) | Worth building. Sharing a link works today; an image card needs a renderer. |
| Highlights and community activity feed | Later. Nothing real to show yet, and a feed of made-up activity is ruled out. |

## Tests

- `backend/tests/api/test_ready_to_play.py::test_saved_games_and_looking_for_a_team`
- `web-next/e2e/player-home.spec.ts`: header, search and quick actions; games (filters, save, request to join);
  match day and invitations; teams and "looking for a regular team".
- `web-next/e2e/dashboard.spec.ts`, `ready-to-play.spec.ts` and five other specs were updated where they named the
  old sections ("Games near you", "All fees paid", the old question card).

Screenshots: `design/player-home/` (`before-*` and `after-*` at 360, 390 and 430 wide).
