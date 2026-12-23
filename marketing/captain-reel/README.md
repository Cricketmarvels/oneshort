# OneShort captain reel

A 57.5-second Instagram Reel (1080 x 1920, 30 fps, H.264) that follows one captain through one match:
create the match, fill the squad, find the missing player with One Short?, record the result, split the fee.

Every app screen in it is a real capture of OneShort. Nothing is mocked up or redrawn.

## What is in this folder

| File | What it is |
|---|---|
| `reel.config.js` | **Start here.** The made-up demo data (team, players, ground, expenses), every caption, every timing, and which captured screen shows when. |
| `capture.mjs` | Drives the real app on the local test copy and saves the screens into `shots/`. |
| `demo_db.py` | Small helper used by the capture. It only ever touches the local test database. |
| `reel.html` | Draws one frame of the film for a given second. Layout, phone frame and animation live here. |
| `render.mjs` | Steps through `reel.html` frame by frame and encodes the video, the cover, or check frames. |
| `music.py` | Writes the backing track (`out/music.wav`). Made from scratch, so there is nothing to license. |
| `STORYBOARD.md` | Scene-by-scene storyboard, the voiceover script, the Instagram caption and hashtags. |
| `shots/` | The captured screens (PNG, three times phone resolution). |
| `out/` | What gets made: the video, the cover, the music, check frames. |

## Make the video again

You need the things the project already uses: Node, `uv`, `ffmpeg`, and the local test database on port 27018.

```bash
# 1. Start the local test copy of OneShort (API on :8002, the built web app on :4174, database cricket_e2e).
#    It must run with ONE_SHORT_ENABLED=true and ONE_SHORT_DISPATCH_ENABLED=true and the WhatsApp simulator,
#    which is how the project's browser tests already run it. Build the web app first: (cd ../../web-next && npx vite build)

# 2. Capture the screens (about 3 minutes). Safe to run again: it clears its own earlier demo accounts first.
node capture.mjs

# 3. Music, check frames, cover, film.
uv run --with numpy python music.py
node render.mjs sheet          # one frame every 1.5 s into out/stills/, to look over before the long render
node render.mjs cover          # out/oneshort-captain-reel-cover.png
node render.mjs                # out/oneshort-captain-journey.mp4 (about 6 minutes)
```

## When a OneShort screen changes

1. Run `node capture.mjs --explore`. It is a quick low-resolution pass that also saves full-page pictures into
   `out/explore/`. If a button or heading was renamed, the script stops and says which one it could not find;
   `out/explore/_failed.png` shows the screen at that moment. Fix the name in `capture.mjs`.
2. Run `node capture.mjs` for the full-quality screens.
3. If a button moved, fix its tap position in `reel.config.js`. A tap is `[x, y, second]`, where x and y run from
   0 to 1 across and down the phone screen. `node render.mjs stills 25.95` renders the frame at that second so you
   can see where the dot lands.
4. Render again.

## Change the words, the team or the timing

All of it is in `reel.config.js`.

- **Team, players, ground, expenses:** the `DEMO` block. Change it, then capture again.
- **Captions:** the `captions` list (`html` is the headline, `note` the small line under it).
- **Timing:** each phone step has `t`, the second it appears. Scenes start on multiples of 2.5 s so they land on a
  bar of the music. If you move a scene boundary, move the matching bars in `music.py` too.
- **Colours and type:** the `:root` block at the top of `reel.html`. The typeface is the app's own (the font files
  one folder up).
- **A new screen:** add a `shot(page, "name")` line in `capture.mjs`, then a step `{ shot: "name", t: …, cam: [zoom, focusY] }`.

## What is real and what is not

- The screens are real. The data in them is invented: Noida Knights, its players and the ground entry do not exist.
- The capture runs only against `127.0.0.1` and refuses any other address. It never touches UAT or production,
  and the local copy uses the WhatsApp simulator, so no message or push alert leaves the computer.
- Three small edits are made to the page before a picture is taken, all in `capture.mjs`:
  - the invite link shows `https://oneshort.co/…` in place of the local address (that is what production shows);
  - the ground search hides real map places, so only the made-up ground is listed;
  - after the match is moved into the past to record its result, the date is shown as the same Sunday as before
    (the local copy can only record a result for a match that has really ended, so its clock date differs).
- The fee estimate (₹700 a head) is set on the match through the app's own match update, right after the
  create-match wizard, because the wizard itself leaves the fee for later.
- The match-day scene is a drawing, not footage. Swap in your own clip if you have one (see STORYBOARD.md).
