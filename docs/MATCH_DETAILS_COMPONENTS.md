# Match details: parts

| File | Holds |
|---|---|
| `web-next/src/screens/matches/detail.tsx` | The screen: data loading, the two tabs, Can you play?, Manage match, all sheets |
| `web-next/src/components/matches/parts.tsx` | `MatchHeader`, `HeroBanner`, `Tabs`, `InfoCard`, `FeeRow`, `SquadSummary`, `RoleBreakdown`, `SquadRow`, `GuestRow`, `Pill`, `Flash`, `MatchSkeleton`, and the wording rules below |
| `web-next/src/components/matches/art.tsx` | Role icons (bat, ball, gloves, bat-and-ball) and interface icons, drawn for OneShort |

Sheets in `detail.tsx`: `AvailabilitySheet` (Can you make it? / Leave this match?), `MaybeSheet`,
`ManagePlayerSheet`, `CallOffSheet`, `ShareBox` (players), `InviteBox` (captain's invite link).

## Wording rules (pure functions in `parts.tsx`)

| Function | Does |
|---|---|
| `splitTitle` | "Cricket sunday season 5 - 4th match" → "Cricket Sunday" / "Season 5 · Match 4". Only when the name ends in a season and match number; otherwise shown as typed. The stored name is never changed. |
| `shortPlace`, `fullAddress` | "Sector 115, Noida"; the full address with repeats removed, behind "Full address" |
| `directionsUrl` | Map point if stored, else the address; nothing when the ground is hidden from this viewer |
| `matchWhen`, `countdown` | Date and 12-hour times in the match's timezone; "Tomorrow at 7:15 AM", "Starts in 2 hours" |
| `feeLine` | The one line on the fee row, from the shared fees or the captain's estimate |
| `calendarFile` | The .ics file |
| `friendly` | Plain sentences for refused actions ("Someone just took the last spot.") |

## Reused

Dashboard colours and type (`.dash`), `PlayerAvatar`, `Sheet`, `PlayerPeekSheet`, `Switch`, dashboard and fee
icons, `useOneShort`, the existing captain screen `/match/:id/players` (search, One Short, requests, match time)
and player screen `/match/:id/find`.

## Server

Additive only: `composition.tentative_total`, roster `is_co_captain`; roster hides `commitment_note` from other
squad players. No stored data changed, no migration.
