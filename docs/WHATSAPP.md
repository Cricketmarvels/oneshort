# WhatsApp in OneShort

Status on 22 December 2026. Sender: **+91 93158 63401** ("OneShort"), Meta WhatsApp Cloud API, live.

## What it does

| Feature | State |
|---|---|
| Add your WhatsApp number by sending a message | Live on production; the owner confirmed their own number this way |
| Match notifications on WhatsApp (squad confirmed, day-before reminder, cancelled, rescheduled) | Code live; waiting for Meta to approve the templates |
| "Pads on!" alert about an hour before a match, with the ground on Google Maps | In-app and push live; WhatsApp copy waits for its template |
| Match invitation message | Template pending; Meta classed it as marketing |
| Login code by WhatsApp | Not available: Meta refuses a login-code template until the business is verified |

Until a template is approved, a message only reaches a player inside the 24 hours after they last wrote to the
OneShort number. Confirming a number opens that window.

## Adding a number (no code is texted)

1. The player taps **Confirm on WhatsApp** (`/add-phone`). `POST /auth/phone/message/start` returns a code such
   as `OS-4K7Q2M` and a `wa.me` link with the message already written.
2. The player presses send in WhatsApp.
3. Meta posts the message to `POST /api/v1/whatsapp/webhook`. The app checks Meta's signature, finds the code,
   and saves the sender's phone number on that account as confirmed. It replies "Your number is confirmed".
4. The screen polls `GET /auth/phone/message/status` every 3 seconds and updates by itself.

Rules: a code works once and lasts 15 minutes; a number another account has already confirmed is refused; the
message text is read for the code only and never stored or logged; an unsigned or wrongly signed post is
rejected (403). The feature is off unless the app secret and the sender's number are both set.

Code: `backend/app/modules/auth/phone_confirm.py`, `backend/app/modules/whatsapp/router.py`,
`web-next/src/screens/account/add-phone.tsx`. Tests: `backend/tests/api/test_phone_message_confirm.py`,
`web-next/e2e/add-phone.spec.ts`.

## Templates at Meta

| Template | Used for | Category | Status |
|---|---|---|---|
| `oneshort_squad_confirmed` | Captain puts you in the squad | Utility | Approved, on in production |
| `oneshort_match_reminder` | Day before the match | Utility | Approved, on in production |
| `oneshort_match_starting` | About an hour before, with the ground location | Utility | Approved, on in production |
| `oneshort_match_cancelled` | Match called off | Utility | Approved, on in production |
| `oneshort_match_rescheduled` | Match time changed | Utility | Approved, on in production |
| `oneshort_update` | Any other notification | Marketing (Meta's choice) | Approved, not switched on |
| `oneshort_match_invite` | Match invitation | Marketing (Meta's choice) | Approved, not switched on |
| `oneshort_fee_reminder` | Match fee reminder | Utility | Approved, on in production |
| `oneshort_request_reply` | Match request accepted / declined | Utility | Submitted 25 Dec 2026 |
| `oneshort_place_cancelled` | Invitation cancelled, dropped from the squad | Utility | Submitted 25 Dec 2026 |
| `oneshort_match_update` | Captain's update to the squad | Utility | Submitted 25 Dec 2026 |
| `oneshort_challenge_update` | Team challenge sent / accepted / countered / declined | Utility | Submitted 25 Dec 2026 |
| `oneshort_result_update` | Result submitted / disputed | Utility | Submitted 25 Dec 2026 |
| `oneshort_new_message` | New chat message | Utility | Submitted 25 Dec 2026 |
| `oneshort_team_invitation` | Team invitation | Marketing | Submitted 25 Dec 2026 |

`challenge_confirmed` and `result_confirmed` go to every team member, so they never use the challenge and result
templates above ("because you manage a team"); they need a template of their own.

Each per-type template takes three values: the match title, a detail line, and a link (the match page, or the
ground on Google Maps for the hour-before one). Request replies, cancelled places, chat, team invitations,
challenges and results use the notification's headline instead of the match title and link to their own page. They are defined and submitted by
`backend/scripts/whatsapp_meta_setup.py` (`status`, `create-templates [names]`, `test <number>`).

**When Meta approves them**, set this on the site and redeploy:

```
WHATSAPP_META_TYPE_TEMPLATES={"match_confirmed":"oneshort_squad_confirmed","match_reminder":"oneshort_match_reminder","match_starting":"oneshort_match_starting","match_cancelled":"oneshort_match_cancelled","match_rescheduled":"oneshort_match_rescheduled"}
```

A notification type without its own template falls back to `WHATSAPP_META_NOTIFY_TEMPLATE` if set, otherwise to
plain text (delivered only inside the 24-hour window).

## Settings

| Setting | Production | UAT |
|---|---|---|
| `WHATSAPP_PROVIDER` | `meta` | `meta` |
| `WHATSAPP_META_TOKEN`, `WHATSAPP_META_PHONE_NUMBER_ID`, `WHATSAPP_META_WABA_ID`, `WHATSAPP_META_LANGUAGE` | set | set |
| `WHATSAPP_META_APP_SECRET` (checks webhook signatures) | set | not set |
| `WHATSAPP_META_DISPLAY_NUMBER` (for the `wa.me` link) | set | not set |
| `WHATSAPP_META_TYPE_TEMPLATES` | not set yet | not set yet |
| `PHONE_CONFIRM_TEST_MODE` | off | on (the code is shown on screen) |

These were set by hand in each Vercel project. `scripts/vercel-env.py` copies `backend/.env`, where the provider
is still the local simulator, so running it would overwrite them: set them again afterwards.

Meta delivers incoming messages to one address only, `https://oneshort.co/api/v1/whatsapp/webhook`, so adding a
number by message works on production and UAT keeps its on-screen test code. Only one UAT account has a phone
number (the owner's), so UAT cannot message anyone else.

## Who gets a WhatsApp notification

A player with a confirmed number who has not turned WhatsApp updates off, for these types only: team invitation,
invitation accepted / declined / cancelled, squad confirmed, day-before reminder, hour-before alert, match
cancelled / rescheduled / updated, and team challenges. Timed messages (day-before, hour-before) run from the
5-minute timer, which is off on UAT.

## Open items

- Meta approval of the seven templates, then the setting above.
- Replace the Meta access key: it was pasted into a chat on 21 December 2026.
- Meta business verification, needed for a login-code template.
- The general and invitation templates were classed as marketing (dearer, stricter rules): give those
  notification types their own utility templates or keep them off WhatsApp.
- The day-before reminder skips matches still in "published" status; the hour-before alert does not.
