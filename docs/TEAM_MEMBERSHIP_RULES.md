# Team membership rules (as found in the code, unchanged)

## Who is in a team

A person's link to a team is one `team_members` row with a status:

| Status | Meaning | Counted in "Players (n)" |
|---|---|---|
| `active` | In the team | Yes |
| `invited` | The captain invited them; they have not answered | No |
| `requested` | They asked to join; the captain has not answered | No |
| `left`, `removed` and any other status | No longer linked | No |

"Players (n)" on the profile is the number of `active` rows, read fresh with the page. Roles inside the team:
captain (one, the creator), co-captain (`member_role: admin`), member.

## A team's size and a match's squad are different things

A match has its own capacity and its own list of players. The Next match card reads `squad_capacity` and the
match's joined count from the match. A team of 6 can have a 12-place match with 5 joined and 7 left. A "maybe"
holds a place in the match (see `MATCH_ATTENDANCE_RULES.md`). Being in the team does not put anyone in a match.

## Ways in

1. **Invite link** (`/t/<code>`): anyone who opens it and signs in becomes an active member at once. Opening it
   twice joins once. The captain can turn it off; an off link stays off and a new link gets a new code.
2. **Ask to join**: makes a `requested` row. A captain or co-captain approves (the person becomes active and the
   count goes up by one) or declines.
3. **Invitation by the captain**: makes an `invited` row; the person accepts or declines.

## Ways out

- A captain or co-captain removes a member (only the captain can remove a co-captain).
- A member or co-captain leaves by themself. New on screen: "Leave team" on the Players tab; the server already allowed it.
- The captain cannot leave or be removed.
- Removing or leaving changes only the membership row. Past matches, results and fee records are not touched.

## Counts

The team also stores `member_count`, moved by +1 / −1 inside the same transaction as each change. The profile
does not use it: it counts active rows. Tests check that both agree after joining by link, a repeated join, two
approvals of one request at the same moment, a decline, a removal and a leave.

**Finding.** An earlier audit saw a team on UAT whose stored `member_count` differed from its real members. The
redesigned page cannot show that error because it counts the rows. The Teams list and team search still use the
stored number. No production record was changed; a repair would be a one-line recount per team and needs the
owner's say.
