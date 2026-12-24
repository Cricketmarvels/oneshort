# Profile experience — UX audit

Audit of the profile screens as they were on `main` (commit `8ffb39d`) before the redesign, and what was done about each finding. "Before" captures are in `design/profile/before/`; side-by-side comparisons are `design/profile/compare-*.png`.

## What existed

| Screen | Route | What it showed |
|---|---|---|
| Player detail | `/player/:id` | Name twice (header and card), role, area, a rating block and four rating bars. The same screen for everyone, captain or not. |
| Edit profile | `/profile` | One long form: avatar, every profile field, home area, teams, shortcuts, account, alert switches, log out. |
| Me | `/me` | A card linking to the screens above. |

There was no captain profile at all: a captain looked exactly like a player with no rating.

## Problems found

| # | Problem | Effect on the person using it | What changed |
|---|---|---|---|
| 1 | A captain had no page of their own. Tapping a captain's name opened a rating card. | A player deciding whether to join could not see the team, the next match, the fee or how many places were left. | New captain profile: team, next match with date, time, fee and real places filled, what the captain needs, record, upcoming and recent matches. |
| 2 | The first screen of a new player was four empty rating bars and "No verified data yet". | The page looked broken or abandoned for most players, since most have no verified matches. | The first screen now answers "can this person play, and when": role, style, next free slot, how far they travel. Rating moves below and says plainly where the number came from. |
| 3 | The one button on another player's page was "Find a team together". | A captain looking for a player had no way to invite from the page. | One main action per viewer: a captain sees "Invite to match"; a player on a captain's page sees "Request to join match"; the owner sees "Find a player" or "Find a match". |
| 4 | The name appeared twice within 150 px. | Wasted the most valuable part of the screen. | Name once, large, under the photo. |
| 5 | No cover or sense of place; initials on beige. | Every profile looked the same. | Cover photograph (the owner's own, cropped in the app) with an original illustrated ground as the fallback, never a stock face. |
| 6 | Availability was not on the profile. | The single most useful fact for a last-minute game was one or two screens away. | Availability card with the next slot, time window and travel distance; week strip below. |
| 7 | Self-reported and verified ratings looked alike. | Risk of a self-assessed number being read as earned. | Every rating carries a source label ("Verified from 6 matches", "Self-assessed", "From captains and teammates"). A self-assessed rating is never called verified. |
| 8 | Edit profile was one long page of ~25 controls with the save button floating over the fields. | Hard to find a field; easy to leave without saving. | Photographs first, then a completion checklist that links to the missing item, then five sections that open one at a time. The save button says "Save changes" only when something changed and warns before the tab is closed. |
| 9 | No profile photo cropping; whatever was uploaded was centre-cropped by the server. | Heads cut off. | Crop sheet for avatar (square) and cover, with drag, pinch, slider and arrow keys. |
| 10 | Nothing to share. | Players promote themselves on WhatsApp status with screenshots. | Share card made on the phone in three shapes (1080×1350, 1080×1920, 1080×1080) with a QR code to the profile. Contains name, role, area, free day only. |
| 11 | Tab bar and a pinned button competed at the bottom of a detail page. | Two bars stacked; content squeezed. | The profile is a detail page: back button at top, one pinned action at the bottom, no tab bar. |
| 12 | Whole app in a display serif, including small labels and numbers. | Small text and figures were hard to read at arm's length. | On the profile only: names and section titles keep the serif; labels, facts and numbers use the system sans with lining figures. |
| 13 | Report/block lived behind a "…" button with no label. | Hard to find; not obvious it existed. | A plain "Report or block" link at the foot of another person's profile (same sheets as before). |

## What was deliberately not built

These were in the brief or the reference image but have no real data behind them. Showing them would mean inventing numbers.

- Captain reputation score, written feedback, "fair play" badges.
- Opponent names and winning margins on recent matches (the app does not record them; the API returns `null`).
- Fee range across a captain's matches, batting position.
- A profile page for people who are not signed in. Profile links open the sign-in page first.

## Checked against the reference image

The reference shows: back/share header, cover photograph, overlapping round avatar, status dot at right, small-caps role label with a rule, large serif name, place line, a team/role row between rules, a white card with a bronze date tile and squad places, and one full-width bronze button. All of these are in the built screens (`design/profile/final-*.png`). Differences: avatars show initials when the person has no photo (no stock portraits are shipped), and the squad row shows the match's real capacity.
