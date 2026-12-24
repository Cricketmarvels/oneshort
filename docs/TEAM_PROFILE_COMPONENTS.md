# Team profile: components

`web-next/src/screens/teams/detail.tsx` is the screen. It loads three things once (team dashboard, team, team
record) and switching tabs loads nothing more.

## New: `web-next/src/components/teams/art.tsx`

| Component | What it is |
|---|---|
| `TeamLogo` | A team's badge anywhere: the uploaded logo shown whole on a light tile, else `TeamShield`. Falls back if the image fails |
| `TeamShield` | The shield with the team's initials. Same name, same letters, same colours every time |
| `teamInitials` | "Runpaisa.com" → R, "Noida Knights" → NK |
| `BatAndStumps` | Drawing for "No results here yet" |
| Icons | `ShieldCheckIcon`, `UserPlusIcon`, `CameraIcon`, `InfoIcon`, `ExternalIcon`, `LeaveIcon`, `SeamBallIcon` |

Uploaded logos are ordinary images (JPEG, PNG, WebP). No uploaded SVG is ever rendered.

## New: `web-next/src/components/teams/parts.tsx`

| Component | Role in the brief |
|---|---|
| `TeamHeader` | TeamProfileHeader |
| `TeamHero` | TeamHeroBanner + TeamIdentity |
| `CaptainCard` | TeamCaptainCard (captain and co-captains) |
| `TeamTabs` | TeamProfileTabs (tablist, arrow keys) |
| `NextMatchCard`, `MatchPlaces`, `MatchRow` | TeamNextMatch |
| `RecordStrip` | TeamStatisticsStrip |
| `TeamRoles` | TeamRoleBreakdown |
| `TeamPlayerRow` | TeamPlayerRow |
| `RecordCard` | TeamRecordSummary + TeamPerformanceBar |
| `HistoryRows` | TeamMatchHistory |
| `RecentForm` | TeamRecentForm |
| `ResultRow` | TeamResultRow |
| `NoResults` | TeamResultsEmptyState |
| `TeamSkeleton` | TeamProfileSkeleton |
| `teamPlace`, `teamKind` | Place once and tidied; "Friendly · T20" |

In the screen file: `MemberSheet` (TeamMemberActions), `InviteBox` (TeamInvitationSheet), `ShareBox`,
`EditSheet`, `FixtureRow`, `AwaitingButton`.

## Reused

`PlayerAvatar` (leaderboard), `Pill`, `Flash`, `splitTitle`, `roleName`, `roleWord`, `ROLE_ORDER` and the four
role icons (match details), `ProfileCover` and `CropSheet` (profile pages), `Sheet` (fees), `RecordSheet`,
`ResultFlow`, `useTeamRecord`, `useAwaiting` (team record), `uploadImage`, the dashboard's design classes
(`d-card`, `d-btn`, `d-btn-2`, `d-serif`, `d-sub`) and colours. No new global styles.

`Crest` in `team-bits.tsx` now draws `TeamLogo`, so the Teams list, team search, challenges and fixtures get
the same badge without being touched.
