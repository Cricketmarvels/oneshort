# OneShort reel: "Player chahiye? Bas bol do."

An Instagram Reel about finding a replacement player by speaking the request in Hindi or English.
1080 x 1920, 30 fps, H.264, AAC 48 kHz.

## Read this first: what is finished and what is not

**Finished and rendered**

- Every app scene is a real capture of OneShort's Find players screen: choosing हिंदी or English, the microphone,
  "Listening…", the words appearing, the review, Start inviting, the player's invitation, Accept, Squad complete.
- Original captions, motion graphics, music and sound effects.
- A 51-second master, a 15-second cut, a text-free version, three covers, subtitles.

**Not finished: needs the owner**

- **No actor.** The captain, the second player and the apartment are not in the film. This computer has no tool
  that makes realistic people on video, and none was bought. Those moments are motion graphics for now: the
  message on a phone, reply bubbles, big type. `shot-list.md` says what to film; `scene-prompts.md` is for a
  video tool if you approve one.
- **No real voice.** The only voices available were the computer's own (one of them a woman's), which sound
  synthetic. They are not in the reel. The reel has music and sound effects, and every line is on screen as a
  subtitle. `voiceover-script.md` says how to add a recording.
- **No match footage.** The match-morning scene is a drawing. Swap in your own clip.
- **Nobody has listened to the sound.** It was made and measured by program (loudness about -14 LUFS, no
  clipping), not heard. Listen before publishing.
- **The voice feature was not tried on a real phone.** See "What is real" below.

**Length.** The brief asked for 35 to 40 seconds. The written dialogue takes about 35 seconds to say on its own,
so the master is 51 seconds. To get under 40, lines have to go: the English take (scene 5) and the grocery line
(scene 3) are the first candidates.

## Files

Finished files are in `out/`:

| File | What it is |
|---|---|
| `oneshort-player-chahiye-reel.mp4` | The reel: picture, music, sound effects, subtitles. 51 s |
| `oneshort-player-chahiye-clean.mp4` | Same picture, sound effects only (no music). The dialogue goes here once recorded |
| `oneshort-player-chahiye-textfree.mp4` | No captions or subtitles; app screens keep their own text |
| `oneshort-player-chahiye-15sec.mp4` | 15-second cut for Stories and ads |
| `oneshort-player-chahiye-subtitles.srt`, `…-15sec-subtitles.srt` | Subtitles, timed to the dialogue slots |
| `oneshort-cover-option-a.png`, `-b.png`, `-c.png` | Covers |
| `guide/…GUIDE-VOICE-not-for-publishing.mp4` | The film with the computer placeholder voice, to check timings only |

Source:

| File | What it is |
|---|---|
| `reel.config.js` | **Start here.** Every caption, subtitle, timing, and which captured screen shows when, for both cuts |
| `reel.data.js` | The made-up team, players, match and the spoken sentences |
| `capture.mjs`, `demo_db.py` | Drive the real app on the local test copy and save the screens into `shots/` |
| `reel.html`, `render.mjs` | Draw each frame and encode the picture |
| `timing.mjs`, `audio.py`, `build.sh` | Subtitles and timings, the score and effects, the final mix |
| `storyboard.md`, `dialogue-hinglish.md`, `voiceover-script.md`, `shot-list.md`, `scene-prompts.md` | The paper side |
| `brand/` | The OneShort app icon, copied from the app. The serif typeface is the app's own (`../f*.woff2`) |
| `audio/` | Music, effects and the placeholder voice lines |

## Make it again

Needs Node, `uv`, `ffmpeg`, macOS (the caption fonts are Avenir Next Condensed and Kohinoor Devanagari, which come
with macOS), and the local test copy of OneShort: API on :8002, the built web app on :4174, database `cricket_e2e`
on :27018, started with `ONE_SHORT_ENABLED=true`, `ONE_SHORT_DISPATCH_ENABLED=true` and the message simulator.

```bash
node capture.mjs                 # about 3 minutes. Safe to repeat: it clears its own earlier demo accounts
node timing.mjs                  # subtitles + timings for the sound
uv run --with numpy python audio.py main && uv run --with numpy python audio.py short
node render.mjs sheet main       # one frame every 1.25 s into out/stills/, to look over first
node render.mjs film main        # about 5 minutes
node render.mjs film main notext
node render.mjs film short
node render.mjs covers
./build.sh                       # puts the sound on and writes the finished files
```

If a screen in the app changes, run `node capture.mjs --explore`: it stops at the button it could not find and
saves `out/explore/_failed.png`. Tap positions are in `reel.config.js` (`TAP`), from `shots/taps.json`.

## What is real and what is staged

- **Real:** the screens, the way the sentence is read (it added "1 Bowler" and showed "1 Fast bowler" and
  `We read "kal" as tomorrow` on the review), the review, the invitations (3 sent on the local copy), the
  player's acceptance, the squad going from 10 to 11.
- **Stand-in for the microphone:** a headless browser cannot hear. The phone's speech engine is replaced by a
  stand-in that hands the app the sentence word by word, the same one the app's own tests use. So the film shows
  what the app does with heard words; it does not prove that a given phone hears Hindi well. Voice input relies on
  the phone browser's built-in speech-to-text and has not been tried on real phones.
- **Order:** on the local copy the English sentence was spoken first and the Hindi one second, so the review that
  follows is of the Hindi request. The film shows Hindi first. It is one request throughout; the second sentence
  replaces the first.
- **Dates:** the story is a Saturday evening and a Sunday match. The local copy's "tomorrow" is whatever day the
  capture runs, so weekday and date on screen are rewritten to the following Sunday.
- **Drawn, not app:** the opening message (a generic lock screen, not any real chat app), the reply bubbles, the
  green "Listening" strip with the wave and the detail chips, the three times of the evening, the ground, the end card.
- **Made up:** Sector 150 Strikers, Kabir Malhotra, Arjun Rathore and every other name, the match, the fee.
  No real player, phone number, email or message appears.
- **Safety:** `capture.mjs` refuses any address except `127.0.0.1`. Nothing touched UAT or production, and no
  message, push alert or invitation left this computer.

## Claims

- The 8:00 PM to 8:42 PM story is marked "Illustrative scenario. Availability may vary." on screen and on cover C.
  The search in the story starts at 8:25 PM and a search runs 30 minutes, so 8:42 PM is inside one search.
- The film never says players are guaranteed, instant or delivered. Players choose to accept.
- Found while filming: said in English, "at seven AM in Noida" made the review ask the captain to confirm a
  difference ("You wrote seven, Noida, but the match is at Sector 150 Sports Ground"). The app took "seven" as part
  of a place. The film avoids that screen; the app behaviour is unchanged and worth fixing.

## Music and sound

`audio.py` makes the score and every effect from sine waves and noise. No samples, loops, recordings or other
people's melodies are used, so there is nothing to license and nothing to credit. Owner: OneShort.

## Instagram copy

**Caption**

Shaam ko 8 baje message aata hai: "Bhai, kal nahi aa paunga." 🏏
Ab fast bowler kahaan se laaoge?

OneShort khol ke bas bol do, Hindi ya English mein. Request check karo, Start inviting dabao, aur aas-paas ke free
players ko invite chala jaata hai. Jo pehle haan bole, squad mein.

Never be OneShort again.
👉 oneshort.co

(Illustrative scenario. Availability may vary.)

**Hashtags**

#OneShort #NeverBeOneShort #CricketCaptain #WeekendCricket #CorporateCricket #NoidaCricket #DelhiNCRCricket
#GullyCricket #CricketLovers #FastBowler #SundayCricket #CricketIndia #PlayerChahiye

**Pinned comment**

Captains, sach batao: kitni baar Saturday raat ko "bhai kal nahi aa paunga" aaya hai? 😅 Agli baar OneShort pe
bol dena: oneshort.co

**Story copy (for the 15-second cut)**

Frame text: "1 player short? Bas bol do." Sticker: link to oneshort.co. Poll: "Last-minute dropout kitni baar
hua hai?" with "Har hafte 😭" and "Kabhi kabhi".

## Known limits

- No actor, no recorded voice, no match footage (see the top of this file).
- Lip sync does not apply yet: nobody is seen speaking.
- The master is 51 seconds, not 35 to 40.
- Caption fonts are macOS system fonts; on another system the look will differ.
- Covers show the app on a phone with the headline. The brief's cover (captain in a jersey at a ground) needs a
  photograph.
