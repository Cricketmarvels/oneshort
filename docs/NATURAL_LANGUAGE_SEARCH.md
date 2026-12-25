# The message box: what it understands

The message is read by rules on OneShort's own server (`backend/app/modules/one_short/parser.py`). No outside AI
service is used, nothing is sent to a language model, and no player data leaves the server to read a message.

## Understood

| In the message | Examples | Result |
|---|---|---|
| How many | "1", "2", "one" to "eleven", "a", "an", "ek", "do", "teen", "char/chaar", "paanch" | count for the role it stands before |
| Role | batter, batsman, opener, ballebaaz · bowler, gendbaaz · fast bowler, pacer, seamer, tez gendbaaz · spinner, leg spinner, off spinner · keeper, wicketkeeper, keeper-batter · all-rounder | role and, for bowlers, fast or spin |
| Several roles | "1 fast bowler and 1 keeper", "2 bowlers, 1 batter", "ek keeper aur ek all-rounder" | one need per kind; the same kind twice is added up |
| Day | today, tomorrow, aaj, kal, parso, Sunday … Saturday, "3 Jan", "3/1" | a date |
| Time | "7 AM", "6:30 pm", "at 7", "7 baje", with morning / afternoon / evening / night or subah / dopahar / shaam / raat | a time; a bare "7" takes AM or PM from the part of day, otherwise the captain is asked |
| Part of day alone | "Sunday morning", "kal subah" | compared with the match time; not turned into a made-up hour |
| Distance | "within 10 km", "15 km ke andar" | 5, 10, 15 or 20 km; any other number is not used and the captain is told which distance is used instead |
| Fee | "₹650", "Rs 500", "500 rupees", "650/-", with "per player / per head / each" or "total"; "free", "no fee" | compared with the match fee. A bare number with no ₹, Rs or "rupees" is not read as a fee |
| Place | "Sector 150 Noida", "…, Noida" | compared with the match ground |

Checked examples (25 December 2026, 10:00 AM):

| Message | Read as |
|---|---|
| I need 1 fast bowler and 1 keeper. | 1 fast bowler, 1 wicketkeeper |
| Need 2 batters for Sunday morning. | 2 batters; morning |
| Need 2 bowlers and 1 batter at 7 AM. | 2 bowlers, 1 batter; 7:00 AM |
| Need one all-rounder within 10 km. | 1 all-rounder; 10 km |
| Kal subah ek fast bowler chahiye | 1 fast bowler; tomorrow (told: "kal" read as tomorrow); morning |
| Aaj shaam do batsman chahiye | 2 batters; today; evening |
| Ek keeper aur ek all-rounder chahiye | 1 wicketkeeper, 1 all-rounder |
| mujhe parso do gendbaaz chahiye raat 8 baje | 2 bowlers; day after tomorrow, 8:00 PM |
| need a left arm spinner | 1 spinner; told that left/right arm is not used yet |

## Not understood, and what happens

| Message | What happens |
|---|---|
| "Need 3 players", "need someone" (no role) | "We couldn't understand the playing role. Tap a role below, or write it another way." Nothing is guessed |
| "Sunday 7 baje" (no AM/PM, no part of day) | the captain is asked; the match time is what players are shown |
| Hindi words outside the list below, other languages | not read. The screen does not claim to support them |
| Skill level, age, "good fielder", left/right arm | ignored for matching; left/right arm is called out |
| Hindi number words past five ("chhe", "saat" …) | not read as a count; use the digit |
| "fee 500 per head" with no ₹ or Rs | the fee is not read; the match fee is used and shown |
| Spelling far from the words above | not read |

## Rules that protect the match

- The match is the authority for time, ground, fee and squad size. When the message says something different the
  review lists each difference with a tick box ("Use the match time"), and players are always shown the match's
  own details.
- "kal" can mean yesterday or tomorrow. It is read as tomorrow and the captain is told so.
- Nothing missing is filled in: no made-up hour for "morning", no fee when none is written, no default role.
- Several roles are never reduced to one.

## Role buttons and the sentence

A role button changes the list of needs. The sentence is rewritten only when the "who" part sits together in one
place, so only that part changes: "Need 1 batter after 7 AM, fee ₹650" + two bowlers → "Need 1 batter and 2
bowlers after 7 AM, fee ₹650". Otherwise the sentence is left exactly as typed, and a line under the buttons says
which players were set with the buttons, with "Use my message instead".

## Voice

Built with the browser's own speech-to-text (Web Speech API); see `web-next/src/lib/speech.ts`. No outside service
was added by OneShort and no audio reaches OneShort. Spoken words go into the same message box (Auto invite) or
are read into filters (Browse players, `POST /one-short/read`), and are read by the rules on this page. Speaking
never starts a search. The speaker picks English (`en-IN`) or Hindi (`hi-IN`).

### Hindi script

When Hindi is spoken the phone returns Devanagari. Known words are put into the Roman spellings above before
reading (`parser.romanise`): एक दो तीन चार पांच, चाहिए, मुझे, और, आज कल परसों, सुबह दोपहर शाम रात, बजे, के अंदर,
किलोमीटर, रुपये, गेंदबाज, तेज, बल्लेबाज, कीपर, विकेटकीपर, ऑलराउंडर, बॉलर, बैटर, फास्ट, स्पिनर, खिलाड़ी, the days
of the week, and Hindi digits. Examples that are tested:

| Spoken | Read as |
|---|---|
| कल सुबह एक फास्ट बॉलर चाहिए | 1 fast bowler; tomorrow (told); morning |
| आज शाम दो बल्लेबाज चाहिए | 2 batters; today; evening |
| मुझे एक कीपर और एक ऑलराउंडर चाहिए | 1 wicketkeeper, 1 all-rounder |
| रविवार को १ तेज गेंदबाज चाहिए 10 किलोमीटर के अंदर | 1 fast bowler; Sunday; 10 km |

A sentence in Hindi script is never rewritten in English words by the role buttons; it is kept as spoken and the
needs are shown beside it. Hindi words outside the list are not understood and nothing is guessed from them.
