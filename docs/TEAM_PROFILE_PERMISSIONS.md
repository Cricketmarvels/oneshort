# Team profile: who can do what

Every row is enforced on the server. The screen only hides what the server would refuse. Viewing needs an
account.

| Action | Captain | Co-captain | Member | Invited | Asked to join | Outsider |
|---|---|---|---|---|---|---|
| See the team, its record and active players | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| See all scheduled matches, with the ground's name | ✓ | ✓ | ✓ | – | – | – |
| See matches opened to outside players (area only) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| See invited players and join requests | ✓ | ✓ | – | – | – | – |
| Edit the team, logo, cover, CricHeroes link | ✓ | ✓ | – | – | – | – |
| Create a match, find players | ✓ | ✓ | – | – | – | – |
| Make, see or turn off the invite link | ✓ | ✓ | – | – | – | – |
| Approve or decline a join request | ✓ | ✓ | – | – | – | – |
| Remove a member, cancel an invitation | ✓ | ✓ (not a co-captain) | – | – | – | – |
| Make or remove a co-captain | ✓ | – | – | – | – | – |
| Set the record before OneShort, record a result | ✓ | ✓ | – | – | – | – |
| Leave the team | – | ✓ | ✓ | – | – | – |
| Accept or decline the invitation | – | – | – | ✓ | – | – |
| Ask to join | – | – | – | – | – | ✓ |
| Share the team profile link | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

## Privacy

- The page never shows phone numbers, email addresses, home locations, fees or payments.
- The team's map point is stored for search and is never sent to the page.
- People outside the team do not get the ground's name of any match, and get no match the captain has not opened
  to outside players.
- The share link is the page's own address. It adds nobody. The invite link is shown only to managers, inside
  "Invite players", with a sentence saying it adds people straight away.

## Pictures

Logos and covers go through the existing upload: signed-in users only, at most 5 MB, the file's real type is
checked (JPEG, PNG, WebP), it is decoded, resized (cover to 1800px), stripped of metadata and re-encoded. A team
can only point at a file OneShort stored; any outside address is refused. Only managers can set them. SVG
uploads are not accepted.

## Security review of this change

- No permission was loosened. One reply was tightened (upcoming matches for outsiders).
- Tests confirm a member and an outsider get 403 on: edit team, set record, approve a request, change a role,
  read the invite link, remove someone else.
- Sensitive actions ask first: remove a member, cancel an invitation, leave the team, turn off the invite link,
  discard edits.
- Not changed and still open from the earlier audit: the stored `member_count` on one UAT team (see
  `TEAM_MEMBERSHIP_RULES.md`).
