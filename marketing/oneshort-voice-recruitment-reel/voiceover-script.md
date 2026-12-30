# Voiceover and recording script

For whoever records the voices. Record each line as its own file, 48 kHz WAV, mono, no music, no room echo.

1. `s1` Arey yaar! Kal subah match hai aur abhi mana kar raha hai?
2. `s2` Ab itni raat ko fast bowler kahaan se laaun?
3. `s3a` Yaar, groceries toh minutes mein mil jaati hain… Cricket ka player bhi aise hi mil jaata toh?
4. `s3b` Ek minute… OneShort!
5. `s4` कल सुबह सात बजे नोएडा सेक्टर 150 में एक फास्ट बॉलर चाहिए। छह सौ पचास रुपये मैच फीस है।
6. `s5` Find me one fast bowler for tomorrow at seven AM in Noida.
7. `s6` Bas! Ab OneShort dhoondhega.
8. `s7` (second voice) Kal match? Perfect!
9. `s8` Ek ghante ke andar player mil gaya! Ab captaincy karo… phone pe jugaad nahi.
10. `s9` Player chahiye? Bas bol do. OneShort.
11. `q1` (15-second cut) Ab bowler kahaan se laaun?
12. `q2` (15-second cut) कल सुबह एक फास्ट बॉलर चाहिए।

Say "OneShort" as two clear words run together: "one-short".

## Putting the recording into the film

Lay the lines on one track at the times in `dialogue-hinglish.md` and save it as `audio/dialogue-main.wav`
(and `audio/dialogue-short.wav`). Then run `./build.sh`. The reel and the clean version pick the track up, and the
music dips under the voice by itself.

## What exists today

`audio/scratch-voice/` holds computer placeholder readings (macOS voices Lekha and Rishi). They are there to prove
the timings only. Lekha is a woman's voice and both sound synthetic, so they are not in the reel and must not be
published. `out/guide/` has the film with them mixed in, for timing review.
