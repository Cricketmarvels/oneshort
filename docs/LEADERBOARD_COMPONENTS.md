# Leaderboard components

The Rankings screen is `RankingsScreen` in `web-next/src/screens/players/find.tsx` (route `/players`). It owns the data and state; everything it draws comes from the pieces below. Colours and type come from the existing `.dash` scope in `web-next/src/styles/app.css` (the same tokens as the home dashboards) — no second theme was added.

## Reused, unchanged

| Piece | From | Used for |
|---|---|---|
| `Wordmark` | `components/shell` | Official dotted logo + "OneShort" in the header |
| `Page`, bottom navigation | `components/shell` | Page frame and the approved bottom bar |
| `Sheet`, `Button`, `Skeleton` | `components/ui` | Filter sheet, "How ratings work" sheet, loading card |
| `InviteSheet` | `components/invite` | "Invite to a match" — the existing invitation flow and server rules |
| `SearchResults` | same file | "More players near you" under a name search |
| Dashboard icons (`SearchIcon`, `PinIcon`, `ChevronDown`) | `components/dashboard/icons` | Header and toolbar |
| `fmtRating`, `toTen`, `mediaUrl`, `initials` | `lib` | Rating out of 10, signed photo links, initials |

## New: `web-next/src/components/leaderboard/`

### `parts.tsx`

| Component | What it draws | Notes |
|---|---|---|
| `PlayerAvatar` | Round photo, or initials on a neutral disc | One avatar for card, podium and rows. Falls back to initials if the photo is missing or fails to load. Fixed size, lazy-loaded (eager on the personal card). |
| `PersonalCard` | Forest-green card: photo, name, "Rank 12 of 12 · Self-rated", big serif rating "/ 10", pitch artwork | One button; opens the player's own rating page. Name wraps to two lines. |
| `PersonalPrompt` | Plain card with a title, one line and one action | "Discover your cricket rating" (no rating yet) and "You're not on this list" (outside the chosen area or category). Never shows a made-up rank. |
| `CategoryTabs` | Overall · Batting · Bowling · All-round · Rising pills | Real tab list: arrow keys, Home/End, selected pill scrolled into view, 44 px targets. |
| `Podium` | One card, order 2 – 1 – 3, medals, laurel and champagne background for first | Drawn only when the list has three or more players and no search is active. Each place opens that player's profile. |
| `RankingList` | One card: header "Rank / Player / Rating / 10" and the rows | Rows are 66 px. Own row is light green with "(You)" and no invite button. Invite button only for captains. Tabular numerals. |
| `RankingSkeleton` | Loading placeholder with the same shape | |
| `EmptyCard` | Title, one line, action buttons | All empty and error states. |

`Row` is the one shape every piece takes: `{ id, name, image, role, rank, figure, sub, movement }`. The screen builds it from the server's verified or self-rated entries, so components never see private fields.

### `art.tsx`

Original SVG, no emoji, no image files: `PitchArt` (pitch and wickets on the personal card), `Medal` (gold, silver, bronze disc with the place number), `Laurel` (first place), and the icons `SlidersIcon`, `InfoIcon`, `UserPlusIcon`, `CloseIcon`, `TrendIcon`.

## In `find.tsx`

| Piece | Notes |
|---|---|
| `RankingsScreen` | Header, search, personal card, sticky pills + toolbar, summary line, podium, list, "Show more players", empty/error states. One scrolling page; the podium and list exist once in the page. |
| `FilterSheet` | "Area and filters": Near me (5/10/20/50 km), a city or area, All of India, and playing role. "Reset filters" / "Apply filters". Only filters the server supports. |
| `AboutSheet` | "How ratings work", from the rules in [LEADERBOARD_RATING_METHODOLOGY.md](LEADERBOARD_RATING_METHODOLOGY.md); links to the full guide at `/about-ratings`. |

## State the screen keeps

- Category, chosen area, list (Verified / Self-rated) and scroll position are saved for the browser session (`sessionStorage["oneshort.rankings"]`) and restored when the player comes back from a profile.
- Data is fetched 50 rows at a time. Each category/filter has its own cached answer, so a slow older answer can never overwrite a newer one.
- Name search filters the rows already loaded and keeps each player's real rank.
