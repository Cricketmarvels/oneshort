# Home dashboards — redesign

Branch: `feature/minimal-premium-dashboard`. Not committed, not on UAT, not on production.

The Captain hub and Player home were rebuilt to the owner's approved picture ("Premium Sports Editorial"). The only
intended difference from the picture is the round "N": the app shows the signed-in person's own uploaded photo there.

## What each screen shows, in order

**Captain hub**

1. Header: logo, place, bell with unread count, own photo.
2. Captain hub / Player switch.
3. "Add your WhatsApp number" row, only until a number is confirmed.
4. "Hi, name".
5. Invitations waiting (one line), only if any.
6. Next match photo card: date and time, ground, squad bar, main button, Create match, Share invite.
7. Join requests, only if any.
8. Match fees (one card).
9. Team poll (one compact card; running polls listed inside it).
10. Upcoming matches: up to three more, and "View all".

**Player home**

1. Header, switch, WhatsApp row, "Hi, name" (as above).
2. Invitations from captains: Accept invitation / Decline. Up to two; expired ones never show.
3. Next game photo card and "View match".
4. Join requests the player has to answer, if any.
5. Games near you: open games, or the cream card with "Set availability". Once availability is shared it reads
   "Available Sunday morning · 6:00 AM – 11:00 AM · Within 10 km" and the button becomes "Update availability".
6. Fees: "All fees paid" or the amount owed, and "My fees".
7. Find a player (a single row; names the short squad when the player is in one).
8. Poll to answer, rating invite, other matches, photo and player-card prompts, teams looking for players.

## Decisions

- **Numbers come from the server.** Squad size is whatever the match says (6, 8, 11, 12 …). Fees are the server's
  totals. While a figure is loading the card shows a placeholder shape; if it fails it says "Couldn't load … Try
  again". It never shows ₹0 or "all paid" as a guess.
- **One main button per card**, chosen from the match's state (see DASHBOARD_COMPONENTS.md).
- **Share invite** uses the match's existing invite link. With several matches the captain picks one. With none to
  share, the button becomes "Find a player".
- **"Match fees" and "Still to collect" are one card.**
- **The self-rated score is no longer beside the name.** It stays on the profile and rating pages.
- **"Find a player" on the player side is a row, not the first card**; the photo card leads.
- **Nothing was removed.** Pop-ups for results and fees, join requests, polls, the rating game, profile prompts,
  "One Short?", the install card and the place picker all still work; they show when they apply.
- **Opening home changes nothing on the server** (checked by test).

## API

No backend change. The screens use the existing `/dashboard`, `/home`, `/discovery/teams`, `/settlements/collect`,
`/settlements/me/spend`, `/matches`, `/matches/{id}/one-short`, `/matches/{id}/invite-link` and
`/invitations/{id}/accept|reject`.

## Performance

- The photo has a reserved 3:1 box, so the card does not jump when it loads; the first photo is loaded with priority,
  later ones as they come into view.
- Loading shapes match the final card sizes.

## Accessibility

- The role switch is a tab list (arrow keys work); the squad bar is a progress bar with a spoken value
  ("4 of 11 confirmed, 7 needed").
- Every button and link in the cards is at least 44px tall.
- Text contrast is 6.5:1 or better everywhere (figures in MINIMAL_PREMIUM_DESIGN_SYSTEM.md).
- Works at 200% text size without sideways scrolling; motion is off under "reduce motion".

## Known limits

1. **Photo.** The picture shows an empty pitch with stumps. The project has no licensed photo of that scene, so the
   fallback is the existing licensed batting photo. A match's own photo is used when it has one.
2. **Accepted, not yet confirmed.** After a player accepts an invitation, the game does not appear as "Next game"
   until the captain confirms. This is how the server lists matches today and was the same before the redesign.
3. **Fee and no-nearby-games states in the screenshots** use a changed server reply (a real split fee needs a
   finished match). Squad, invitation, availability and photo states are real synthetic accounts.
4. **Other screens** keep the previous look; only home and the bottom bar changed.

## Putting it on UAT, and undoing it

- UAT: `./scripts/vercel-deploy.sh --uat` from this branch. The UAT picture check will report differences on home
  because the look changed on purpose; the owner approves new baselines, nobody else.
- Undo on UAT: deploy `main` again with the same command (or re-promote the previous UAT build in Vercel).
- Production is untouched until the owner says "go live".
