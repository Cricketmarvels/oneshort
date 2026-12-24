# Team profile: test report

Date: 24 December 2026 · Branch: `feature/premium-team-profile-redesign` · Local isolated stack (own database,
message simulator on), fictional teams and accounts. No real WhatsApp, push, email or invitation was sent.
Deployed afterwards: UAT check passed 4 of 4, then production.

## Results

| Check | Result |
|---|---|
| Server: format, lint, types | clean (208 files) |
| Server: all tests | **514 passed, 0 failed** (4 new) |
| Web: types, build | clean |
| Web: lint on the new files | no errors |
| Browser: whole suite (390px phone) | **96 passed, 1 failed** on the first full run |
| The one failure | `find-player.spec.ts` ("Find a player asks for the day…"). It does not open a team page. Run again on its own with the team tests: **passed** (6 of 6). Treated as unsteady, not fixed, cause not found |
| Pictures: 47 captures, 320px to 1280px | none scroll sideways |

After the full run one line changed (Leave team is also offered to a co-captain); the team tests were run again
on that build and passed.

## New server tests: `backend/tests/api/test_team_profile.py`

1. A match's places belong to the match: 2 people in the team, 1 of 12 joined. Nearest match first. Outsiders
   get no match until the captain opens one to outside players, then get it with the area and no ground name.
2. Team size through: two join requests, a repeated request, **two approvals of one request at the same
   moment** (one member, counted once), a decline, joining twice by link (joins once), a member trying to remove
   another (refused), captain removes, member leaves, captain cannot leave, a link turned off stays off. The
   stored count and the real members agree at every step.
3. A member and an outsider are refused: edit team, set record, approve a request, change a role, read the
   invite link. They are sent no join requests and no pending people. An outside image address is refused as a
   logo.
4. Record: no matches → no win rate; 48 won and 54 lost → 102 played, 47%; totals never become match-by-match
   results; a no-result adds to played and leaves the win rate alone; results carry format and area.

## New browser tests: `web-next/e2e/team-profile.spec.ts`

1. **Member.** Name, place shown once and tidied, "Friendly · T20", shield with initials, captain link,
   "Players (6)" with a waiting request not counted, Next match "5 of 12 joined · 7 spots left", record strip
   102 / 48 / 47%, no captain tools. Tabs change the address and Back steps through them. Results: bar
   description, Before OneShort 102, On OneShort 0, "No results here yet", no recent form. Players: role
   counts, six rows, Captain and (You). Share link is the team page and not the invite link. Leave team asks
   first; "Stay in team" changes nothing; leaving drops the count to 5.
2. **Captain.** Empty states ("No matches scheduled yet.", "No matches played yet.", never NaN), join request
   approved once and the count moves by one, a second approval refused; remove a member with Cancel then
   confirm; invite link wording, "Keep link" keeps it, turning off stops the old link; edit: Save waits for a
   change and a valid name, a prompt before discarding, a wrong file type refused, an uploaded logo replaces the
   shield and loads.
3. **Outsider and pending.** Long team name, "T20, 30 overs +1", no private lists or tools, fits 320px and
   390px on all three tabs, tabs 44px tall. A match opened to outside players shows with the area only and
   "Squad full". Ask to join once, then "Your request is with the captain." and no second button after a
   reload. An unknown team says "This team is no longer available."

## Existing tests changed, and why

| Test | Change |
|---|---|
| `team-record.spec.ts` | The record is on the Results tab; the four figure buttons became one strip; "Last match" in the header became the first row of results. Added checks: the no-result sentence, Before / On OneShort |
| `co-captain.spec.ts` | Tab is "Players"; a member's menu opens from "Manage <name>"; the co-captain badge and the row under the captain are checked |
| `team-invite-link.spec.ts` | Button and sheet are "Invite players"; WhatsApp is a link; added checks for the "joins straight away" sentence and "Turn off invite link" |
| `match-details.spec.ts` | The team page's "Upcoming matches" list is now the Next match card |

No check was removed without a replacement, except "Rating explains itself": a team with no rating now shows no
rating figure at all, so there is nothing to tap. The test asserts that instead.

## Visual passes

1. Structure against the approved picture: header, banner, badge, captain, tabs, Next match, strip, Results.
2. Quality: captain buttons wrapped to two lines at 390px → icon above label; long names made the banner three
   lines at 320px → the name scales down.
3. Real-world: a 46-letter team name, a team of one, no logo, no cover, no record, no match, a pending request,
   an uploaded logo and cover, ties and no-results, 320px to 1280px.

## Not tested

- Real phones, installed-app mode, iOS Safari. Chromium only.
- Cover photograph upload through the crop sheet in a browser test (covered by the capture script through the
  server; the crop sheet itself is the one profile pages use).
- A team with a rating, city rank or streak (needs verified fixtures between two teams).
- Very large teams: the list is not paged.
- UAT. Its check covers the player side only and will need the Teams picture approved again.
