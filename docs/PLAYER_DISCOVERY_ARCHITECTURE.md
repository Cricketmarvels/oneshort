# Player discovery: how it is built

## Screen and components (web-next)

```
src/screens/players/discover.tsx        FindPlayersScreen: tabs, which match, routes
src/screens/matches/requests.tsx        MatchRequestsScreen: squad, request board, match time (moved here)
src/components/one-short.tsx            useOneShort(): is Auto invite on, may it send (from /auth/options)
src/components/player-discovery/
  parts.tsx    FindPlayersHeader, DiscoveryModeTabs, HowItWorksSheet, SelectedMatchCard, MatchSelectionSheet,
               MatchSlotState (loading / error / none / full / closed), PrefRow, OptionSheet, Notice,
               DiscoverySkeleton, DiscoveryErrorState
  auto.tsx     AutoInvite -> Request (message box, role buttons, review step) and RecruitmentProgress
  browse.tsx   BrowsePlayers, CricketRoleFilters, PlayerDiscoveryRow, PlayerDiscoveryEmptyState, DateSheet,
               PlaceSheet, PlayerInviteSheet
  voice.tsx    useVoice (microphone button, listening line, language switch), MicIcon, WhatsAppIcon
  art.tsx      icons and the empty-state drawing (bat, ball, stumps, pin, dotted circle), all SVG
```

Existing parts reused: `Sheet` (money-bits), `PlayerAvatar` (leaderboard), role icons (matches/art), `DayStrip`,
`PlaceSearch`, the location store (`useLocation` in misc-bits), the dashboard design classes (`d-card`, `d-btn`…).

## Where each piece of state lives

| State | Kept in | Survives |
|---|---|---|
| Tab, review step | address (`?way=`, `?step=`) | reload, back button, shared link |
| Chosen match | address (`/match/:id/players`) | reload, tab change |
| Message, role buttons, distance, minutes | `sessionStorage["one-short-draft"]` (JSON) | tab change, match change, creating a match, reload; cleared when a search starts and on log out |
| Browse filters: day, role, distance, sort, search-from | address (`day`, `role`, `km`, `sort`, `from`) | tab change, back from a profile |
| Scroll position in the list | `sessionStorage["oneshort.findplayers.y"]` | back from a profile |
| A running search | the server; the screen asks `GET /matches/:id/one-short` | everything, including closing the app |

## The request model

The message box and the role buttons feed one structure, a list of needs:

```
needs: [{ role: "bowler", role_detail: "fast", count: 1 }, { role: "wicketkeeper", role_detail: null, count: 1 }]
```

- Typing: the server reads the sentence (`POST /one-short/preview`) and returns `needs`.
- Role buttons: the screen sends its own `needs` list with the sentence. The server answers with
  `text_with_needs`: the sentence with only the "who" part rewritten ("Need 1 batter after 7 AM" + bowler →
  "Need 1 batter and 1 bowler after 7 AM"). It answers `null` when the roles are spread through the sentence or it
  cannot be sure of the meaning; the screen then leaves the sentence as written and shows the needs beside it.
- Start: `POST /one-short/searches` with `needs`. The sentence is never sent to start a search.

## Server

No new service, queue or database. Changes sit inside the existing One Short module and one existing query.

| Area | Change |
|---|---|
| `one_short/parser.py` | several roles in one sentence, number words, Hinglish words, day parts, "within N km", `phrase()`, `rewrite()` |
| `one_short/schemas.py` | `OneShortNeedIn/Out`; `needs` on preview in/out, start in, search out; `summary`, `text_with_needs`, `day_part`, `radius_km` |
| `one_short/service.py` | a search stores `needs` (each with `count`, `filled`, `open`); batches ask only for kinds still open, shared fairly between kinds; acceptance fills one kind inside the same transaction that takes the squad place; a kind that is covered closes its own pending invitations while the search goes on |
| `competition/leaderboards.py` | `GET /players/nearby?available_on=` also finds players whose shared availability for that day is near the search place; `free_status` (available / tentative) in the answer |

### API changes (all additive)

- `POST /one-short/preview` — in: `needs?` (max 6). Out: `needs[]` (`role`, `role_detail`, `label`, `count`,
  `filled`, `eligible`), `summary`, `text_with_needs`, `draft.needs`, `draft.day_part`, `draft.radius_km`.
  Asking for more than the places left is now a blocking conflict instead of a silent cap.
- `POST /one-short/searches` — in: `needs` or the old `role`/`count` (one is required). New refusal
  `TOO_MANY_REQUESTED` (422) for a `needs` list larger than the places left. The old single-role form is unchanged.
- `GET /one-short/searches/:id`, `GET /matches/:id/one-short` — out: `needs[]`, `summary`.
- `GET /players/nearby` — out: `free_status`, `whatsapp_url` (captains, day search, consenting players only);
  in: `for_match` (a match the caller manages, named in the WhatsApp message).
- `POST /one-short/read` — **new.** In: `text`. Out: the draft (needs, date, part of day, distance…). Any signed-in
  user; reads the sentence only. Used by speaking in Browse players.

Stored data: `player_searches.needs` and `invitations.need` are new optional fields. Old documents are read as a
single need built from `criteria`. No migration.

## Performance

- The new screens are loaded on demand (own chunks); the request board no longer loads with Find players.
- Typing: the sentence is checked 0.5 s after the last key; an answer for an older sentence is dropped.
- Browse: one request per filter change, cancelled if the filter changes again; the previous list stays on screen,
  dimmed, until the new one arrives; answers are reused for 30 s.
- A running search is polled every 3 s, slowing to 15 s while nothing changes, stops when the search ends or the
  page is in the background, and reacts at once to the existing `one_short.updated` live event.
- The day search adds one indexed-by-player availability query (capped at 500) to `/players/nearby`.
