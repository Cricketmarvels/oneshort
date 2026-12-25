# Find players: security and privacy review

Scope: the Find players screen, the Squad and requests page, and the server changes on
`feature/premium-find-players-redesign`. No security control was removed or loosened.

## Who may do what (enforced on the server)

| Action | Allowed for | Checked by |
|---|---|---|
| Read the player list (`/players/nearby`) | any signed-in user | existing rule, unchanged |
| Preview a request | captain or co-captain of that match | `_managed_match` |
| Start, widen, extend, stop a search | captain or co-captain of that match | `_managed_match`; `ONE_SHORT_DISPATCH_ENABLED` |
| Invite a player from Browse players | captain or co-captain of that match | existing invitations endpoint |
| Accept / decline | only the invited player | invitation owner check |
| Open `/match/:id/players` or `/match/:id/requests` | captains; others see "only the captain" | screen gate plus the server checks above |

The screen hiding a button is never the protection. Browser tests call the server directly as a stranger and
confirm the refusals.

## What the player list gives away

Sent to the phone for each listed player: public name and photo, role and style, locality name, distance rounded
to 0.5 km, the free hours for the chosen day, verified rating summary, up to three team names.

Not sent: phone number or WhatsApp number as a field (see WhatsApp button below for the consented link), e-mail address, home coordinates, the coordinates given with an
availability, the reason for availability, payment records. A browser test reads the raw answer and fails if any of
those field names appears.

- Private profiles are excluded, including from the new "free near this place" path.
- Blocks are honoured both ways.
- Distance is rounded and never below "about 0.5 km"; no map is drawn; the search place is the ground or a
  city/area the viewer chose.
- Repeating the search from many points to triangulate a home is limited by the rounding and by the existing rate
  limits. This risk existed before and is unchanged.

## Messages and language

- The message box is read by rules on OneShort's server. No outside language model, no paid AI service, no player
  data sent anywhere to read it.
- The message is plain text, limited to 300 characters, shown back as text (never as HTML).
- The message never starts anything. Only "Start inviting" does, with a structured list the server checks again.

## Voice

- Speech is turned into words by the phone's browser. OneShort's code never opens a recorder, never uploads audio
  and has nowhere to store it. The browser may use its maker's speech service; this is stated in "How it works".
- The microphone starts only on a tap, shows a red "Listening…" state, and is released when the speaker stops,
  taps again or leaves the screen.
- Spoken words are treated exactly like typed words: plain text, 300 characters, shown back as text.
- Speaking cannot start a search or send an invite. `POST /one-short/read` only reads a sentence: it needs a
  signed-in user, looks up no player or match, stores nothing and sends nothing.

## WhatsApp button

- Only captains get a link, only in the day search, and only for players who gave an explicit yes to WhatsApp
  contact and have a number (the existing consent rule, unchanged).
- The number exists only inside the `wa.me` link, as before; it is not a field and not shown as text. A captain
  who opens the link will see the number in WhatsApp, which is what the player agreed to.
- The message names the match only when the caller manages that match; naming someone else's match gives a
  generic message.

## Sending

- Nothing is sent on typing, on changing tabs, on opening the screen or on Review request.
- Start inviting and Send invite each send one request even on a double tap (client guard), and the server returns
  the same search for a repeated request (idempotency key) and refuses a second active search for a match.
- The squad cannot be overbooked: the place is taken inside a transaction that also checks the need and the
  capacity; a request larger than the places left is refused.
- Outbound messages go through the existing notice outbox and respect `OUTBOUND_MESSAGES_ENABLED`. No new channel.

## Stored on the phone

- The unsent request (message, role buttons, distance, minutes) is kept in session storage so it survives tab and
  match changes. It holds no personal data about other people, and is cleared when a search starts and on log out
  with the rest of the session.
- The scroll position of the list.

## Testing safety

All tests and pictures use fictional accounts on a local database with the message simulator on. No production
record was read or changed, no real invitation, WhatsApp message, e-mail or push notification was sent, and no
production switch was touched.

## Open points

1. Browse players allows inviting a player who is free that day but not at the match hour. Harmless, but it can
   produce invites that are declined.
2. "Stop search" has no confirmation step (as before). The 0.7 s guard prevents the accidental double tap; a
   deliberate single tap stops the search at once.
3. Team names of listed players are shown (as before). If a team should be able to hide its membership, that is a
   separate decision.
