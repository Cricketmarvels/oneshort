# OneShort captain reel: storyboard, voiceover, caption

Length 57.5 s · 1080 x 1920 · 30 fps · music at 96 BPM (one bar = 2.5 s, every scene starts on a bar).
The reel reads without sound: every scene carries its own on-screen line.

Demo data, all made up: **Noida Knights**, captain Aarav Mehta, **Sunday T20**, Sector 150 Sports Ground, Noida,
Sunday 7:00 AM, 11 places. Expenses ₹5,500 ground + ₹1,100 balls + ₹1,100 umpire = **₹7,700**, 11 players, **₹700 each**.

## Storyboard

| # | Time | On screen | Words on screen | App screens used (real captures) |
|---|---|---|---|---|
| 1 | 0.0–5.0 | Dark screen. Group-chat bubbles pile up ("Bhai, Sunday pakka?", "Ground booked or not?", "Kitna dena hai?"). They clear; ten dots land in a ring and the eleventh place pulses, empty. | **Being a cricket captain is not easy.** then **11 players. 10 confirmed. One short.** | none |
| 2 | 5.0–12.5 | A phone rises. Captain hub, tap Create match, choose T20 and 11 players, pick the ground, set Sunday 7:00 AM, review, Create match. | CREATE · **Create your match in seconds.** | Home, Create a match (Format, Venue, When, Review), the new match page |
| 3 | 12.5–20.0 | The match's invite link with its Share and WhatsApp buttons. The team page. Then the squad card counts up as teammates join from the link: 1, 4, 7, 10 of 11. A row of eleven dots fills beside the caption. | INVITE · **Invite. Confirm. Build your XI.** | Match page (Invite link, Squad), Team page (Team players) |
| 4 | 20.0–32.5 | **Hero scene.** One Short? opens. The captain types "Need 1 fast bowler for Sunday at 7 AM, Sector 150 Noida". The app shows what it understood, then who will be asked (three free fast bowlers 0.5 km away). Tap Find & Invite. Split screen: the captain's live search beside a nearby player's phone, where the invitation arrives, is opened and accepted. The captain's screen turns to "Squad complete". On the beat at 30.0 s the eleventh dot lands: 10/11 becomes 11/11. | ONE SHORT? · **One player short? Not anymore.** Small line: *Free players nearby are asked. The first to accept gets in.* | Find players (One Short?): request, Check the details, Who will be asked, search status; the player's Notifications and invitation; match page 11/11 |
| 5 | 32.5–40.0 | A drawn ground seen from above: eleven fielders as dots, the bowler runs in, the ball goes to the rope. "Chauka!" Then the phone returns: "How did Noida Knights do?", tap Won, "Result saved: Won". | PLAY · **Focus on the game.** then *Afterwards, tell OneShort how it went.* | Home pop-ups: Add the match result, Split the match fee |
| 6 | 40.0–50.0 | Match expenses: Ground booking ₹5,500, Cricket balls ₹1,100, Umpire charges ₹1,100 are typed and added. Total ₹7,700. A strip counts it out: ₹7,700 ÷ 11 players = ₹700 each. The preview lists all eleven at ₹700. The ready-made WhatsApp message. Tap Share with players. Collect payments: 36% collected, three players "say they've paid", others pending or paid. | SPLIT · **No more chasing calculations.** Small line: *OneShort tracks who has paid. Money moves by UPI or cash.* | Match expenses (Expenses, Preview, WhatsApp message, Collect payments) |
| 7 | 50.0–57.5 | The OneShort ring completes, the eleventh dot drops in. | **OneShort** · **Captain the game. Not the chaos.** · Create. Invite. Play. Split. · **oneshort.co** · Try OneShort today. · small: *Real OneShort screens. The team, players and amounts shown are made up.* | none |

## Voiceover script

Not recorded: the delivered file has music only. This script is cut to the picture, about 95 words, for a calm,
confident voice at an easy pace. Times are where each line should start.

| Start | Line |
|---|---|
| 0.4 | Every cricket captain knows the struggle. |
| 2.9 | Eleven players. Ten confirmed. One short. |
| 5.4 | Meet OneShort. Create your match in seconds. |
| 12.8 | Share one link. Your teammates confirm, and your squad fills up. |
| 20.3 | One player short? Just say what you need. |
| 24.0 | OneShort finds cricketers nearby who are free, and asks them for you. |
| 29.6 | And there's your playing eleven. |
| 33.0 | So on Sunday, you focus on the game. |
| 40.3 | Afterwards, add the expenses. OneShort splits them, |
| 44.6 | shares what each player owes, and tracks who has paid. |
| 50.4 | OneShort. Captain the game. Not the chaos. |
| 54.4 | Try it today, at oneshort dot co. |

To add it: record a WAV, then
`ffmpeg -i out/oneshort-captain-journey.mp4 -i voice.wav -filter_complex "[0:a]volume=0.35[m];[m][1:a]amix=inputs=2:duration=first:normalize=0[a]" -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k out/oneshort-captain-journey-vo.mp4`

## Instagram caption

Being a cricket captain is not easy. 🏏

11 players. 10 confirmed. One short. Sound familiar?

With OneShort you can:
✅ Create your match in seconds
✅ Share one link and watch your squad fill up
✅ One player short? Ask free cricketers nearby in one line
✅ Record the result after the game
✅ Split ground, ball and umpire costs, and see who has paid

No more chasing in the group chat. Captain the game, not the chaos.

👉 Try OneShort today: oneshort.co (link in bio)

Demo shown with a made-up team. OneShort tracks match fees; you pay your captain directly by UPI or cash.

## Hashtags

#OneShort #CricketCaptain #WeekendCricket #CorporateCricket #TennisBallCricket #GullyCricket #CricketIndia
#NoidaCricket #DelhiNCRCricket #BoxCricket #CricketLovers #CricketTeam #SundayCricket #CricketApp #PlayCricket

## Swapping in real match footage (scene 5)

Scene 5 is drawn because no footage was supplied and no stock clip was licensed. To use your own clip:
trim it to 3.8 s, 1080 x 1920, and lay it over 32.5–36.3 s:

`ffmpeg -i out/oneshort-captain-journey.mp4 -i clip.mp4 -filter_complex "[1:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setpts=PTS+32.5/TB[c];[0:v][c]overlay=enable='between(t,32.5,36.3)'[v]" -map "[v]" -map 0:a -c:a copy out/with-footage.mp4`

The caption "Focus on the game." would be covered; set `ground.start`/`ground.end` aside and keep the caption by
compositing in `reel.html` instead if you want it on top.
