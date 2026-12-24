# Home dashboards — components

All under `web-next/src/components/dashboard/` unless noted. Screen: `web-next/src/screens/home.tsx`.

## New

| Component | File | What it does |
|---|---|---|
| `DashHeader` | parts.tsx | Wordmark, place picker (opens the existing place sheet), bell with unread count, the person's photo (opens Me). |
| `UserAvatar` | parts.tsx | The signed-in person's uploaded photo, cropped to a circle; their initial when there is no photo or it fails to load. |
| `RoleSwitch` | parts.tsx | Captain hub / Player segmented control. A tab list: touch, click, arrow keys. |
| `Greeting` | parts.tsx | "Hi, first name". |
| `PhotoTop` | parts.tsx | 3:1 photo with the NEXT MATCH / NEXT GAME badge. Space is reserved so nothing jumps. |
| `SquadProgress` | parts.tsx | Bar plus "4 of 11 confirmed" and "7 needed" / "Squad complete" / "Recruitment closed". Works for any squad size. |
| `MainAction`, `SideAction`, `TextAction` | parts.tsx | Solid bronze button, outlined button, bronze text link. |
| `SectionTitle`, `BallArt`, `HeroSkeleton`, `LoadError` | parts.tsx | Headings, the cricket-ball drawing, loading shape, "Couldn't load … Try again". |
| `NextMatchCard` | captain.tsx | The captain's photo card: date, ground, squad bar, main action, Create match, Share invite. |
| `NoMatchCard` | captain.tsx | No upcoming match: Record result, Split match fees or Create a match, whichever is due. |
| `FeesCard` | captain.tsx | One "Match fees" card: outstanding + Collect, not split yet + Split the fee, or All fees collected. |
| `OtherMatches` | captain.tsx | Up to three later matches and "View all" (never repeats the photo card's match). |
| `InvitationCard` | player.tsx | A captain's invitation: Accept invitation / Decline / Match details. |
| `NextGameCard`, `NextFixtureCard` | player.tsx | The player's photo card and "View match". |
| `GameCard`, `NoGamesCard` | player.tsx | An open game nearby; or the cream empty card with Set / Update availability. |
| `FeesRow` | player.tsx | "All fees paid" or the amount owed, and "My fees". |
| icons | icons.tsx | Outline icon set. |

## Main action on the captain's card

| State | Button |
|---|---|
| No upcoming match | Create a match |
| Finished match without a result | Record result |
| Finished match, fee not split | Split match fees |
| Two or more places open | Find players |
| One place open | Find the last player |
| "One Short?" search running | View search progress |
| Squad complete | Manage squad |
| Match in progress / recruitment closed | View match |

## Reused, unchanged in behaviour

`JoinRequestCards`, `CaptainPrompts` (result and fee pop-ups), `PollPrompts`, `PollSheet`, `CareerInvite`,
`CareerUpdate`, `PhotoPrompt`, `ProfilePrompt`, `InstallCard`, `LocationSheet`, `ResultFlow`, `MatchRow`, toasts.

## Changed

- `CaptainPollCard` (`components/polls.tsx`): now one compact card — "Team poll · Create poll +", and one row per running poll.
- Bottom bar (`components/shell.tsx`): white, rounded top corners, bronze current tab, no pill.
- "Add your WhatsApp number" and "Set where you play": one compact row each.

## Removed

`components/home-cards.tsx` (the old four-card grid) and the separate "Still to collect" block, now part of "Match fees".
