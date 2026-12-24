# Profile experience — API contracts

All routes are under `/api/v1`, need a signed-in session, and use the standard envelope `{ "data": ... }` / `{ "error": { "code", "message" } }`. Generated types: `shared/src/api-types.ts` (`ProfileOut`). Source: `backend/app/modules/profiles/`.

## New

### `GET /profiles/{user_id}`

One call for the whole profile page, already filtered for the viewer.

```jsonc
{
  "user": { "id", "full_name", "profile_image", "cover_image", "place", "member_since" },
  "is_self": false,
  "has_player": true,
  "has_captain": true,
  "completion": null,              // owner only: { "percent": 50, "missing": [{ "key", "label", "to" }] }
  "player": {                      // null when the account has no player side
    "primary_role", "secondary_roles", "batting_style", "bowling_style",
    "preferred_formats", "experience_years", "bio", "cricheroes_url",
    "availability": { "status", "label",
                      "next": { "start_at", "end_at", "timezone", "location_label", "max_travel_km", "contribution" },
                      "slots": [ ... ] },
    "rating": { "overall", "source": "verified | assessed | self | null", "verified_matches", "captains", "teammates" },
    "reliability": { "attended", "marked", "rate" },     // null until 3 matches are recorded
    "teams": [{ "id", "team_name", "logo", "area", "city", "member_role": "captain | admin | member" }],
    "recent_matches": [{ "match_id", "title", "team_name", "start_at", "result" }],
    "viewer": { "can_invite": true }
  },
  "captain": {                     // null when the account has never run a team or match
    "status": "recruiting | squad_complete | not_recruiting",
    "teams": [{ "id", "team_name", "logo", "area", "city", "member_count", "formats", "role": "captain | co_captain", "my_membership" }],
    "next_match": MatchBrief,
    "upcoming": [MatchBrief],
    "recent": [{ "match_id", "title", "team_name", "start_at", "result", "opponent": null, "margin": null }],
    "record": { "organised", "completed", "won", "lost", "win_rate" }
  }
}
```

`MatchBrief`: `id, title, team_id, team_name, start_at, timezone, format, ground, locality, fee_per_player_paise, capacity, confirmed, needs[{ role, count }], open_to_outside, viewer_state`.

- `ground` is `null` unless the viewer is part of the match; `locality` is always there.
- `viewer_state`: `manager | in_squad | invited | requested | can_request | full | closed`. The app picks its main button from this.
- `user.place` is text such as "Sector 150, Noida". No coordinates are returned anywhere.
- `opponent` and `margin` are always `null` today: the app does not record them.

Errors: `401` not signed in; `404 NOT_FOUND` for an unknown, deleted or blocked profile (same answer for all three).

## Changed (additions only)

| Route | Change |
|---|---|
| `GET /users/me` | Adds `cover_image` (signed link or `null`). |
| `PUT /users/me` | Accepts `cover_image`: a link returned by the upload route, or `null` to remove. Other fields unchanged; omitted fields are left alone. |
| `POST /uploads/images` | Accepts `purpose=profile_cover` (long edge capped at 1800 px). Same checks as `profile`. |

## Existing routes the profile uses

| Action | Route | Notes |
|---|---|---|
| Ask to join a match | `POST /matches/{id}/join-requests` | `201`; a repeat is `409 DUPLICATE_INVITATION`; may refuse with `PLAYER_UNAVAILABLE` or `PLAYER_DOUBLE_BOOKED`. |
| Ask to join a team | `POST /teams/{id}/join-requests` | `204`. |
| Invite a player | the existing invite sheet and its routes | Unchanged. |
| Report / block | the existing sheets and routes | Unchanged. |
| Save profile fields | `PUT /players/me` | Unchanged; replaces the whole player profile. |

## Database

One new optional field, `users.cover_image` (text). No migration, no index, nothing removed or renamed. Existing accounts simply have no cover and show the illustrated ground.

## Web routes

| Route | Screen |
|---|---|
| `/player/:id` | New profile, player side |
| `/captain/:id` | New profile, captain side |
| `/player/:id/rating` | The earlier rating-and-stats screen, unchanged apart from its header label |
| `/profile` | Edit profile (restructured) |
