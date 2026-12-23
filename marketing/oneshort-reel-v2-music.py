"""Original backing track for the second OneShort reel (36 s, 100 BPM). Generated from scratch: no samples, nothing to license."""
import wave

import numpy as np

SR, BPM, BARS = 44100, 100, 15
beat = 60 / BPM
bar = 4 * beat
n = int(SR * BARS * bar)
L, R = np.zeros(n + SR * 4), np.zeros(n + SR * 4)
rng = np.random.default_rng(7)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)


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


# D major, hopeful: D  Bm  G  A
CH = {"D": (38, [62, 66, 69, 73]), "Bm": (35, [59, 62, 66, 69]), "G": (43, [59, 62, 67, 71]), "A": (45, [61, 64, 69, 71])}
PROG = ["Bm", "Bm", "D", "Bm", "G", "A", "D", "Bm", "G", "A", "D", "A", "G", "D", "D"]
ARP = [0, 2, 1, 3, 2, 3, 1, 2]
TUNE = {5: (78, 81, 78), 7: (74, 78, 81), 9: (83, 81, 78), 11: (81, 83, 85)}
for b, name in enumerate(PROG):
    t0 = b * bar
    root, notes = CH[name]
    if b < 2:  # the worried opening: low pad and a slow heartbeat
        add(pad([n_ - 12 for n_ in notes[:3]], bar, 0.1), t0, gain=0.2)
        for q in (0, 2):
            add(kick(1.4), t0 + q * beat, gain=0.34)
            add(kick(1.4), t0 + (q + 0.5) * beat, gain=0.18)
        if b == 1:
            add(riser(bar), t0, gain=0.05)
        continue
    if b >= 13:  # the answer: one bright chord that rings out
        if b == 13:
            add(pad(notes, bar * 2, 0.4), t0, gain=0.24)
            add(kick(), t0, gain=0.6)
            add(bass(root, 3.0), t0, gain=0.36)
            for k, m in enumerate((74, 78, 81, 86)):
                add(bell(m, 3.0), t0 + k * beat / 4, pan=(-0.3, 0.3)[k % 2], gain=0.2)
            add(noise(1.4, 3, 5), t0, gain=0.05)
        continue
    add(pad(notes, bar, 0.3), t0, gain=0.15)
    full = b >= 5
    for k, idx in enumerate(ARP):
        add(pluck(notes[idx] + 12), t0 + k * beat / 2, pan=0.35 if k % 2 else -0.35, gain=0.19 if full else 0.15)
    for e in range(8):
        add(noise(0.05, 70, 4), t0 + e * beat / 2, pan=0.2, gain=(0.03 if e % 2 else 0.014) * (1 if full else 0.7))
    add(bass(root, beat * 1.5), t0, gain=0.3)
    if b >= 3:
        add(bass(root, beat), t0 + 2.5 * beat, gain=0.24)
        for q in (0, 2):
            add(kick(), t0 + q * beat, gain=0.5)
    if full:
        for q in (1, 3):
            add(kick(), t0 + q * beat, gain=0.42)
            add(clap(), t0 + q * beat, gain=0.085)
        add(bass(root + 12, beat * 0.5), t0 + 3.5 * beat, gain=0.16)
        for e in range(16):
            add(noise(0.03, 90, 3), t0 + e * beat / 4, pan=-0.25, gain=0.012)
    if b in TUNE:
        for k, m in enumerate(TUNE[b]):
            add(bell(m), t0 + (1 + k) * beat, pan=0.15, gain=0.15)
    if b in (4, 12):
        add(riser(bar), t0, gain=0.06 if b == 4 else 0.09)

L, R = L[:n], R[:n]
t = np.arange(n) / SR
env = np.minimum(1, t / 0.3) * np.minimum(1, (n / SR - t) / 2.5)
x = np.tanh(np.stack([L, R], 1) * 1.7) * env[:, None]
x = x / np.abs(x).max() * 0.72
with wave.open("oneshort-reel-v2-music.wav", "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((x * 32767).astype("<i2").tobytes())
print("ok", round(n / SR, 2))
