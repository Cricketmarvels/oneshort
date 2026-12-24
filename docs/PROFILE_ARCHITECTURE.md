# Profile architecture

One account has up to two sides: Player and Captain. Both are read from one record and drawn by one screen.

## Routes

| Route | Screen | Notes |
|---|---|---|
| `/player/:id` | `screens/profile` (view = player) | Falls back to the captain side if the account has no player profile |
| `/captain/:id` | `screens/profile` (view = captain) | Falls back to the player side if the account leads no team |
| `/player/:id/rating` | `screens/players/detail` | The earlier profile screen, kept as the full rating and history page |
| `/profile` | `screens/account/profile` | Edit profile (owner) |

All are behind sign-in. A shared link opened while signed out is remembered and reopened after login (existing `return-to`).

## Data flow

```
GET /api/v1/profiles/{id}  ->  ProfileOut  ->  useQuery(["profile", id])  ->  ProfileScreen
                                                                        |-> CaptainView (p.captain)
                                                                        |-> PlayerView  (p.player)
                                                                        |-> ShareSheet  (lazy, on first use)
```

- One request per profile. The response is already filtered for this viewer; the client hides nothing for security.
- `lib/profile.ts` turns the record into display lines (date tile, "Sunday morning", "Need 1 bowler"). It adds no data.
- After a join request, a photograph change or a profile save, the `["profile"]` queries are invalidated.

## Which actions appear

The server sends the facts (`viewer_state`, `my_membership`, `is_self`); the client picks one primary action.

Captain side, another person looking:

| State | Primary action | Calls |
|---|---|---|
| Next match has a place and they may ask | Request to join match | `POST /matches/{id}/join-requests` |
| Already asked | Request sent (disabled) | none |
| Invited | View your invitation | opens the match |
| In the squad | View match | opens the match |
| No open match, not in the team | Request to join team | `POST /teams/{id}/join-requests` |
| Otherwise | View upcoming matches / View team | navigation |

Captain side, the owner: Find a player (open place) → Manage squad (full) → Create a match (no match) → Create your team (no team).

Player side: a captain sees Invite to match (existing invitation sheet, `POST /matches/{id}/invitations`). The owner sees Find a match, or Update availability when no day is set. A non-captain viewer sees no primary action.

Every one of these endpoints already enforces its own permission and duplicate checks on the server. The profile only decides which button to show.

## Reused, not rebuilt

- Sign-in, roles, the captain/player home switch (`lib/view`).
- Invitation sheet, report and block sheets, team crest, bottom sheet.
- Join-request and invitation endpoints, including duplicate prevention.
- Image upload, re-encoding and private media links.
- Availability, rating card, reliability and team record calculations.

## New

- Backend: `app/modules/profiles` (read-only composition), `users.cover_image`, upload purpose `profile_cover`.
- Web: `components/profile/*`, `screens/profile`, `lib/profile.ts`, profile-scoped tokens in `styles/app.css`.
- One small dependency: `qrcode-generator` (MIT), loaded only when the share sheet opens.

## Not built (shown nowhere in the app)

- Captain reputation scores (organisation, communication, fee transparency): no verified data exists yet.
- Written player feedback.
- Preferred fee range and preferred batting position: the profile has no such fields today.
- A public profile page that opens without signing in.
