# Profile experience — privacy matrix

What each kind of viewer gets from `GET /api/v1/profiles/{user_id}`. The server decides; the app only draws what it is sent. Tests: `backend/tests/api/test_profile_page.py`.

## Viewer cases

| Case | Who is looking |
|---|---|
| Owner | The signed-in person looking at their own profile |
| Teammate | Shares a team with the owner |
| Captain | Runs an upcoming match with a place open |
| Player | Any other signed-in person |
| Blocked | Either person has blocked the other |
| Signed out | No session |

## What is shown

| Item | Owner | Teammate | Captain | Player | Blocked | Signed out |
|---|---|---|---|---|---|---|
| Name, photo, cover | Yes | Yes | Yes | Yes | No (404) | No (401) |
| Area and city as text ("Sector 150, Noida") | Yes | Yes | Yes | Yes | No | No |
| Map coordinates of home | Never sent | Never | Never | Never | No | No |
| Phone / WhatsApp number | Never sent | Never | Never | Never | No | No |
| Email | Never sent | Never | Never | Never | No | No |
| Date of birth / age | Never sent | Never | Never | Never | No | No |
| Role, batting, bowling, formats, years | Yes | Yes | Yes | Yes | No | No |
| Bio, CricHeroes link | Yes | Yes | Yes | Yes | No | No |
| Availability (next slot, time window, travel distance, area label) | Yes | Unless the owner set availability to private | Same rule | Same rule | No | No |
| Rating and its source label | Yes | Yes | Yes | Yes | No | No |
| Attendance (needs 3+ recorded matches) | Yes | Yes | Yes | Yes | No | No |
| Teams | Yes | Yes | Yes | Yes | No | No |
| Completion % and what is missing | Yes | No | No | No | No | No |
| "Invite to match" | — | If they also run an open match | Yes | No | No | No |
| Captain's public matches (open to outside) | Yes | Yes | Yes | Yes | No | No |
| Captain's private matches | Yes | Only for their team, or if on the roster / invited | Same rule | Only if invited or on the roster | No | No |
| Ground name for a match | Yes | Only if part of that match | Same rule | Only if part of that match; otherwise locality only | No | No |
| Fee per player | Yes | Yes (for matches they can see) | Yes | Yes | No | No |
| Payment details, dues, who has paid | Never on the profile | Never | Never | Never | No | No |

Notes
- Blocked, deleted and unknown profiles all return the same `404 NOT_FOUND`, so a blocked person cannot tell that they were blocked.
- Photo and cover links are signed, time-limited links (`/api/v1/media/...`), the same as the rest of the app.
- The availability row follows the owner's existing "who can find me" setting; nothing about that setting changed.

## Share card

Made on the owner's own phone; nothing is uploaded. Only the owner can make one. It contains: name, role and style, area as text, the next free day, the profile link and its QR code. It never contains a phone number, email, map coordinates, payment information or anything that signs a person in. Opening the link still requires signing in.

## Uploads

- Cover photographs use the existing image pipeline (type check, re-encode, EXIF/location stripped, size cap 1800 px on the long edge), under a new purpose `profile_cover`.
- The cover is removed from storage references when the account is deleted, like the profile photo.
- No existing security control was changed or relaxed. The storage and database audit (`PRODUCTION_SECURITY_AUDIT.md`) lives on the separate branch `feature/data-protection`; this work adds one optional text field (`users.cover_image`) and no migration.
