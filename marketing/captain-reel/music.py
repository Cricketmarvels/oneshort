"""Original backing track for the captain reel: 57.5 s, 96 BPM, one bar = 2.5 s, every scene starts on a bar.
Made from scratch with sine waves and noise: no samples, nothing to license.

    uv run --with numpy python music.py        ->  out/music.wav

Bars:  0-1 hook (uneasy)   2-4 create   5-7 invite   8-11 One Short? (builds)   12 the eleventh player (the hit, 30.0 s)
       13-15 match day     16-19 fees   20-22 brand (one chord that rings out)
"""
import os
import wave

import numpy as np

SR, BPM, BARS = 44100, 96, 23
beat = 60 / BPM
bar = 4 * beat
n = int(SR * BARS * bar)
L, R = np.zeros(n + SR * 6), np.zeros(n + SR * 6)
rng = np.random.default_rng(11)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
# moments in the film worth a small sound: taps on the screen, squad count steps, the boundary
TAPS = [6.55, 7.75, 10.95, 13.75, 25.95, 28.2, 29.45, 37.75, 40.85, 41.8, 42.75, 47.3]
STEPS = [16.4, 17.4, 18.4]
BOUNDARY = 35.4


def add(sig, at, pan=0.0, gain=1.0):
    i = int(at * SR)
    L[i:i + len(sig)] += sig * gain * (1 - max(0, pan))
    R[i:i + len(sig)] += sig * gain * (1 + min(0, pan))


def tt(dur):
    return np.arange(int(dur * SR)) / SR


def pad(notes, dur, bright=0.25):
    t = tt(dur + 1.0)
    env = np.minimum(1, t / 0.5) * np.minimum(1, (dur + 1.0 - t) / 1.0)
    s = sum(np.sin(2 * np.pi * hz(m) * d * t + p) for m in notes for d, p in ((0.996, 0), (1.004, 1.3)))
    s += bright * sum(np.sin(2 * np.pi * hz(m) * 2 * t) for m in notes)
    return s * env / len(notes)


def pluck(m, dur=0.8, sharp=1.0):
    t = tt(dur)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + 0.5 * sharp * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t * 8) + 0.25 * sharp * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t * 13)
    return s * np.exp(-t * 5) * np.minimum(1, t / 0.004)


def bell(m, dur=1.6):
    t = tt(dur)
    f = hz(m)
    return (np.sin(2 * np.pi * f * t) + 0.4 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-t * 6) + 0.2 * np.sin(2 * np.pi * 4 * f * t) * np.exp(-t * 9)) * np.exp(-t * 3) * np.minimum(1, t / 0.003)


def bass(m, dur):
    t = tt(dur)
    f = hz(m)
    return (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) + 0.12 * np.sin(2 * np.pi * 3 * f * t)) * np.minimum(1, t / 0.008) * np.exp(-t * 2.6)


def kick(deep=1.0):
    t = tt(0.34)
    return np.sin(2 * np.pi * (46 * t + (120 / 30) * (1 - np.exp(-t * 30)))) * np.exp(-t * 10 / deep)


def noise(dur, decay, lo):
    t = tt(dur)
    x = rng.standard_normal(len(t))
    x = x - np.convolve(x, np.ones(lo) / lo, mode="same")
    return x * np.exp(-t * decay)


def clap():
    return sum(np.pad(noise(0.16, 26, 10), (int(d * SR), int(0.05 * SR)))[: int(0.16 * SR)] for d in (0, 0.011, 0.023))


def riser(dur):
    t = tt(dur)
    x = rng.standard_normal(len(t))
    x = x - np.convolve(x, np.ones(6) / 6, mode="same")
    return x * (t / dur) ** 2.4


def tick():
    t = tt(0.09)
    return np.sin(2 * np.pi * 1900 * t) * np.exp(-t * 60) + 0.5 * np.sin(2 * np.pi * 2850 * t) * np.exp(-t * 80)


# D major, hopeful: D  Bm  G  A
CH = {"D": (38, [62, 66, 69, 73]), "Bm": (35, [59, 62, 66, 69]), "G": (43, [59, 62, 67, 71]), "A": (45, [61, 64, 69, 71]), "Em": (40, [59, 64, 67, 71])}
PROG = ["Bm", "Bm",                 # hook
        "D", "G", "A",              # create
        "D", "Bm", "G",             # invite
        "Bm", "G", "Em", "A",       # One Short?: the question hangs
        "D",                        # the eleventh player
        "G", "A", "D",              # match day
        "Bm", "G", "D", "A",        # fees
        "D", "D", "D"]              # brand
ARP = [0, 2, 1, 3, 2, 3, 1, 2]
TUNE = {6: (78, 81, 78), 13: (74, 78, 81), 14: (83, 81, 78), 15: (81, 83, 85), 17: (78, 74, 71), 19: (76, 78, 81)}
for b, name in enumerate(PROG):
    t0 = b * bar
    root, notes = CH[name]
    if b < 2:  # the uneasy opening: a low pad and a slow heartbeat
        add(pad([m - 12 for m in notes[:3]], bar, 0.1), t0, gain=0.2)
        for q in (0, 2):
            add(kick(1.4), t0 + q * beat, gain=0.34)
            add(kick(1.4), t0 + (q + 0.5) * beat, gain=0.18)
        if b == 1:
            add(riser(bar), t0, gain=0.05)
        continue
    if b >= 20:  # the answer: one bright chord that rings out
        if b == 20:
            add(pad(notes, bar * 2.4, 0.4), t0, gain=0.24)
            add(kick(), t0, gain=0.6)
            add(bass(root, 3.0), t0, gain=0.36)
            for k, m in enumerate((74, 78, 81, 86)):
                add(bell(m, 3.0), t0 + k * beat / 4, pan=(-0.3, 0.3)[k % 2], gain=0.2)
            add(noise(1.4, 3, 5), t0, gain=0.05)
        if b == 21:
            for k, m in enumerate((81, 86)):
                add(bell(m, 3.0), t0 + beat * (1 + k), pan=(0.2, -0.2)[k], gain=0.12)
        continue
    hold = 8 <= b <= 11          # the search: thinner, expectant
    hit = b == 12                # 11/11
    full = (5 <= b <= 7) or b >= 12
    drive = 13 <= b <= 15        # match day: four on the floor
    add(pad(notes, bar, 0.3), t0, gain=0.17 if hold else 0.15)
    for k, idx in enumerate(ARP):
        if hold and b < 10 and k % 2:
            continue
        add(pluck(notes[idx] + 12), t0 + k * beat / 2, pan=0.35 if k % 2 else -0.35, gain=0.19 if full else 0.15)
    for e in range(8):
        add(noise(0.05, 70, 4), t0 + e * beat / 2, pan=0.2, gain=(0.03 if e % 2 else 0.014) * (1 if full else 0.7))
    add(bass(root, beat * 1.5), t0, gain=0.3)
    if b >= 3 and not hold:
        add(bass(root, beat), t0 + 2.5 * beat, gain=0.24)
    if b >= 3:
        for q in (0, 2):
            add(kick(), t0 + q * beat, gain=0.5 if not hold else 0.36)
    if hold and b >= 10:         # the pulse quickens before the answer
        for e in range(16):
            add(noise(0.03, 90, 3), t0 + e * beat / 4, pan=-0.25, gain=0.008 + 0.012 * (b - 10) + 0.0006 * e)
    if b == 11:
        add(riser(bar), t0, gain=0.11)
    if hit:
        for k, m in enumerate((74, 78, 81, 86, 90)):
            add(bell(m, 2.6), t0 + k * beat / 6, pan=(-0.35, 0.35)[k % 2], gain=0.2)
        add(noise(1.2, 3.5, 5), t0, gain=0.07)
        add(kick(1.2), t0, gain=0.7)
    if full:
        for q in (1, 3):
            add(kick(), t0 + q * beat, gain=0.42 if not drive else 0.5)
            add(clap(), t0 + q * beat, gain=0.085 if not drive else 0.11)
        add(bass(root + 12, beat * 0.5), t0 + 3.5 * beat, gain=0.16)
        for e in range(16):
            add(noise(0.03, 90, 3), t0 + e * beat / 4, pan=-0.25, gain=0.012 if not drive else 0.018)
    if drive:
        for q in range(4):
            add(bass(root, beat * 0.45), t0 + (q + 0.5) * beat, gain=0.2)
    if b in TUNE:
        for k, m in enumerate(TUNE[b]):
            add(bell(m), t0 + (1 + k) * beat, pan=0.15, gain=0.15)
    if b in (4, 19):
        add(riser(bar), t0, gain=0.06 if b == 4 else 0.09)

for at in TAPS:
    add(tick(), at, pan=0.1, gain=0.1)
for k, at in enumerate(STEPS):
    add(pluck(86 + 2 * k, 0.5), at, pan=-0.1, gain=0.12)
add(bell(93, 1.2), BOUNDARY, pan=0.3, gain=0.13)

L, R = L[:n], R[:n]
t = np.arange(n) / SR
env = np.minimum(1, t / 0.3) * np.minimum(1, (n / SR - t) / 2.5)
x = np.tanh(np.stack([L, R], 1) * 1.7) * env[:, None]
x = x / np.abs(x).max() * 0.72
os.makedirs("out", exist_ok=True)
with wave.open("out/music.wav", "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((x * 32767).astype("<i2").tobytes())
print("ok", round(n / SR, 2), "s")
