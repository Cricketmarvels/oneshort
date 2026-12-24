# Profile design system

The Captain and Player profiles (`/captain/:id`, `/player/:id`) follow the owner's visual reference: warm ivory paper, one bronze accent, an editorial serif for names and headings, a clean sans for supporting lines. This file records the tokens and rules so later screens match.

## Scope

The tokens below are set on the `.profile` class in `web-next/src/styles/app.css` and apply only inside it. The rest of the app keeps its existing, slightly cooler accent (`#7e6a50`). Moving the whole app to the profile bronze is a separate decision: it changes every screen and every approved UAT screenshot.

## Colour

| Token | Value | Use |
|---|---|---|
| `--bg` (app) | `#f8f7f4` | Page paper (unchanged, shared with the app) |
| `--surface` | `#ffffff` | Cards |
| `--surface-2` | `#f6f1ea` | Quiet fills, empty-state tiles |
| `--accent` | `#875326` | Primary button, date tile, squad segments, labels |
| `--accent-deep` | `#63401f` | Pressed button, text links |
| `--accent-soft` | `#f4ece2` | Completion hint, initials disc |
| `--ink` | `#30231c` | Names, titles, primary text |
| `--ink-2` | `#756b62` | Supporting text (4.9:1 on paper) |
| `--line` | `#e8ded2` | Card borders, dividers |
| `--ok` / `--ok-soft` | `#487437` / `#edf4e8` | Status dot, "Won", verified |
| `--warn` | `#a76416` | Warnings |
| `--bad` | `#b42318` | Errors |

Rules: bronze is the only accent. Green appears only for a live status (recruiting, available), a win, or a verified rating. No gradients except the fade behind the pinned action and the cover artwork.

## Type

| Role | Family | Size | Class |
|---|---|---|---|
| Profile name | Cormorant Garamond 600 | 30–36 px, fluid | `.p-name` |
| Section heading | Cormorant Garamond 600 | 24 px | `.p-h2` |
| Row title (team, role) | Cormorant Garamond 600 | 22 px | in `Row` |
| Card title | System sans 600 | 17 px | |
| Primary content | System sans 400/500 | 15–16 px | `.p-body` |
| Supporting | System sans 400 | 13–14 px | `.p-sub` |
| Label (CAPTAIN, PLAYER) | System sans 600, 0.16em tracking, uppercase | 12 px | `.p-label` |
| Primary button | System sans 600 | 16 px | |

The sans is the device's own (`.font-ui`: SF on iPhone, Roboto on Android). Nothing is downloaded for it. Capitals are used only for the role label and the weekday in the date tile.

## Space and shape

- 8 px grid; 16 px side padding (the app shell's), 28–40 px between sections.
- Cards: 16 px radius, 1 px `--line` border, soft shadow (`.p-card`).
- Primary button: 56 px tall, 16 px radius, full width, pinned to the bottom of the screen (`ActionBar`). The profile is a detail page, so the tab bar is hidden on it (`FOCUSED` in `components/shell.tsx`).
- Touch targets: 44 px minimum, including text links (padded hit area).
- Cover: 210 px tall, edge to edge on phones; rounded on wider screens.
- Portrait: 108 px circle, 4 px ivory ring, overlapping the cover by 58 px.

## Icons

`web-next/src/components/profile/icons.tsx`. Drawn for OneShort on a 24 px grid, one 1.6 px round stroke, no fills.

- Cricket: ball (seam and stitches), bat, wicketkeeping gloves, all-rounder (bat and ball), stumps.
- People and teams: captain (C in a ring), shield, users.
- Interface: back, chevron, share, pin, external link, edit, camera, calendar, clock, check, info, swap, send, search, download, link, flag, plus, statistics, verified, invitation.

Emoji are never used as icons.

## Imagery

- **Cover**: the person's own uploaded photograph. Without one, `GroundArt` draws an original club-ground scene (tree line, sight screen, mown outfield). The scene is generated from the person's id, so two profiles without a photograph differ. No stock photograph is shown as if it belonged to someone.
- **Portrait**: the uploaded photograph, else serif initials on a bronze-tinted disc.
- **Team**: the team's uploaded logo, else lettered crest (existing `Crest`).

## Components

| Component | File | Notes |
|---|---|---|
| `ProfileNav` | `parts.tsx` | Back, wordmark, share |
| `ProfileCover`, `GroundArt`, `ProfileAvatar` | `cover.tsx` | Photograph fades in over the artwork |
| `StatusDot` | `parts.tsx` | Green only when there is something to act on |
| `Identity` | `parts.tsx` | Label and rule, name, place, switch to the other side |
| `Row`, `Rule` | `parts.tsx` | Team row, playing-role row |
| `DateTile` | `parts.tsx` | SUN / 27, in the match's own time zone |
| `SquadSegments` | `parts.tsx` | One segment per place, from the match's real capacity; one bar above 18 |
| `NextMatchCard` | `captain.tsx` | Ground, time, fee, squad, what is needed |
| `ActionBar`, `PrimaryButton`, `QuietButton` | `parts.tsx` | One primary action per screen |
| `Fact`, `SectionTitle`, `TextLink` | `parts.tsx` | Lower sections |
| `ProfileSkeleton` | `parts.tsx` | Same shape as the loaded page |
| `ShareSheet` | `share.tsx` | Card in three shapes, drawn on the device |
| `CropSheet` | `crop.tsx` | Drag and zoom before upload |

## Motion

- Photograph and view change: 0.5 s fade.
- Press: scale to 0.985 for 0.18 s (`.p-press`).
- Sheets: the app's existing spring.
- All of it is switched off under "reduce motion" by the app's existing rule.

## Accessibility

- Supporting text is `--ink-2` (4.9:1). `--muted` is for icons only.
- The squad segments are one image with a spoken label ("10 of 11 places confirmed").
- The crop frame can be moved with arrow keys and zoomed with + and −.
- Status is never colour alone: the dot always has words beside it.
- Long names wrap; team names and places truncate with the full text available to screen readers.
