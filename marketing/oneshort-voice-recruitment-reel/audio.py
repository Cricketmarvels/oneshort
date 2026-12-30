"""Original score and sound effects for the voice recruitment reel. Made from scratch with sine waves and noise:
no samples, no loops, nothing to license.

    uv run --with numpy python audio.py main     ->  audio/music-main.wav, audio/sfx-main.wav
    uv run --with numpy python audio.py short    ->  audio/music-short.wav, audio/sfx-short.wav

Timings come from out/timing-<cut>.json, which `node timing.mjs` writes from reel.config.js.
Moods: tension (playful, uneasy) -> curious -> drive (upbeat electronic) -> lift (the yes) -> sport (match morning, brand).
"""
import json
import os
import sys
import wave

import numpy as np

CUT = sys.argv[1] if len(sys.argv) > 1 else "main"
HERE = os.path.dirname(os.path.abspath(__file__))
T = json.load(open(os.path.join(HERE, "out", f"timing-{CUT}.json")))
SR, BPM = 48000, 112
beat = 60 / BPM
DUR = T["duration"]
N = int(SR * (DUR + 4))
rng = np.random.default_rng(11)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)


class Track:
    def __init__(self):
        self.L, self.R = np.zeros(N), np.zeros(N)

    def add(self, sig, at, pan=0.0, gain=1.0):
        i = int(at * SR)
        if i < 0 or i >= N:
            return
        sig = sig[: N - i]
        self.L[i:i + len(sig)] += sig * gain * (1 - max(0, pan))
        self.R[i:i + len(sig)] += sig * gain * (1 + min(0, pan))

    def write(self, name, peak=0.9):
        n = int(SR * DUR)
        L, R = self.L[:n].copy(), self.R[:n].copy()
        fade = int(SR * 0.6)
        L[-fade:] *= np.linspace(1, 0, fade); R[-fade:] *= np.linspace(1, 0, fade)
        m = max(np.abs(L).max(), np.abs(R).max(), 1e-9)
        st = np.stack([L, R], 1) / m * peak
        os.makedirs(os.path.join(HERE, "audio"), exist_ok=True)
        with wave.open(os.path.join(HERE, "audio", name), "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((st * 32767).astype(np.int16).tobytes())
        print("written", name)


def tt(d):
    return np.arange(int(d * SR)) / SR


def lowpass(x, k):
    c = np.cumsum(x)
    y = x.copy()
    y[k:] = (c[k:] - c[:-k]) / k
    return y


def noise(d):
    return rng.standard_normal(int(d * SR))


def pluck(m, d=0.5, sharp=1.0):
    t = tt(d); f = hz(m)
    s = np.sin(2 * np.pi * f * t) + 0.5 * sharp * np.sin(4 * np.pi * f * t) * np.exp(-t * 9) + 0.25 * sharp * np.sin(6 * np.pi * f * t) * np.exp(-t * 14)
    return s * np.exp(-t * 7) * np.minimum(1, t / 0.003)


def pad(notes, d, bright=0.2):
    t = tt(d + 0.8)
    env = np.minimum(1, t / 0.35) * np.minimum(1, (d + 0.8 - t) / 0.8)
    s = sum(np.sin(2 * np.pi * hz(m) * k * t + p) for m in notes for k, p in ((0.997, 0), (1.003, 1.1)))
    s = s + bright * sum(np.sin(4 * np.pi * hz(m) * t) for m in notes)
    return s * env / len(notes)


def bass(m, d):
    t = tt(d); f = hz(m)
    return (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t)) * np.minimum(1, t / 0.006) * np.exp(-t * 3.2)


def kick(g=1.0):
    t = tt(0.3)
    return np.sin(2 * np.pi * (48 * t + 70 * (1 - np.exp(-t * 30)) / 30 * 1.0 + 60 * np.exp(-t * 34) * t)) * np.exp(-t * 11) * g


def hat(d=0.05):
    x = noise(d); x = x - lowpass(x, 6)
    return x * np.exp(-tt(d) * 70)


def clap():
    x = noise(0.16); x = x - lowpass(x, 14)
    t = tt(0.16)
    return x * (np.exp(-t * 28) + 0.6 * np.exp(-np.abs(t - 0.012) * 300) + 0.5 * np.exp(-np.abs(t - 0.024) * 300))


def bell(m, d=1.2):
    t = tt(d); f = hz(m)
    return (np.sin(2 * np.pi * f * t) + 0.4 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-t * 7) + 0.2 * np.sin(8 * np.pi * f * t) * np.exp(-t * 10)) * np.exp(-t * 4) * np.minimum(1, t / 0.003)


def sweep(d, up=True):
    x = noise(d); t = tt(d) / d
    k = np.linspace(60, 4, len(x)) if up else np.linspace(4, 60, len(x))
    y = np.zeros(len(x)); acc = 0.0
    for i in range(len(x)):          # a one-pole filter whose cut-off slides
        acc += (x[i] - acc) / k[i]; y[i] = acc
    return y * np.sin(np.pi * t) ** 1.5


# ───────────────────────── the score ─────────────────────────
M = Track()
# D major world: D A Bm G, with a minor-coloured opening
CH = {"Bm": [59, 62, 66], "G": [55, 59, 62], "D": [57, 62, 66], "A": [57, 61, 64], "Em": [52, 55, 59]}
PROG = ["D", "A", "Bm", "G"]


def section(name, a, b):
    bars = np.arange(a, b, 4 * beat)
    for bi, t0 in enumerate(bars):
        if name == "tension":          # sparse plucks and a ticking clock: something is wrong
            ch = CH["Bm" if bi % 2 == 0 else "Em"]
            for k in range(8):
                at = t0 + k * beat / 2
                if at >= b: break
                if 0.2 < at < 1.0 and CUT == "main":     # the music stops dead when the message lands
                    continue
                if k in (0, 3, 6):
                    M.add(pluck(ch[(k // 3) % 3] + 12, 0.4, 1.6), at, pan=0.2 * (-1) ** k, gain=0.5)
                M.add(hat(0.03), at, gain=0.10 if k % 2 else 0.05)
            M.add(bass(ch[0] - 12, 0.9), t0, gain=0.5)
        elif name == "curious":        # a pad that leans forward and a rising figure
            ch = CH[["G", "A"][bi % 2]]
            M.add(pad([n + 12 for n in ch], min(4 * beat, b - t0), 0.3), t0, gain=0.5)
            for k in range(8):
                at = t0 + k * beat / 2
                if at >= b: break
                M.add(pluck(ch[k % 3] + 12 + 12 * (k // 6), 0.35, 1.2), at, pan=0.3 * (-1) ** k, gain=0.3 + 0.03 * k)
        else:                           # drive / lift / sport: four on the floor, each a step bigger
            ch = CH[PROG[bi % 4]]
            big = {"drive": 0, "lift": 1, "sport": 2}[name]
            M.add(pad([n + 12 for n in ch], min(4 * beat, b - t0), 0.15 + 0.15 * big), t0, gain=0.22 + 0.12 * big)
            for k in range(16):
                at = t0 + k * beat / 4
                if at >= b - 0.02: break
                if k % 4 == 0:
                    M.add(kick(), at, gain=0.85)
                if k % 4 == 2:
                    M.add(hat(0.06), at, gain=0.2)
                elif big:
                    M.add(hat(0.03), at, gain=0.08)
                if k in (4, 12) and big:
                    M.add(clap(), at, gain=0.3 + 0.1 * big)
                if k in (0, 3, 6, 8, 11, 14):
                    M.add(bass(ch[0] - 12, 0.3), at, gain=0.6)
                if k % 2 == 0 or big:
                    note = ch[(k * 2 + bi) % 3] + 12 + (12 if (k // 4) % 2 and big else 0)
                    M.add(pluck(note, 0.3, 1.3), at, pan=0.35 * (-1) ** k, gain=0.22 + 0.05 * big)
            if name == "sport" and bi == 0:
                for j, n in enumerate([62, 66, 69, 74]):
                    M.add(bell(n + 12, 1.0), t0 + j * beat / 2, gain=0.22)


for name, a, b in T["music"]:
    section(name, a, b)
    if name in ("drive", "lift", "sport"):
        M.add(sweep(0.7), a - 0.6, gain=0.25)                      # a breath in before each lift
last = T["music"][-1]
M.add(pad([62, 66, 69, 74, 78], 2.5, 0.5), max(last[1], DUR - 3.2), gain=0.8)      # the brand chord rings out
M.write(f"music-{CUT}.wav", peak=0.85)

# ───────────────────────── sound effects ─────────────────────────
S = Track()


def fx(name, at):
    if name == "notify":
        S.add(bell(88, 0.5), at, gain=0.7); S.add(bell(93, 0.7), at + 0.11, gain=0.7)
    elif name == "buzz":
        for j in range(2):
            t = tt(0.22); S.add(np.sign(np.sin(2 * np.pi * 155 * t)) * 0.4 * np.minimum(1, t / 0.01) * np.minimum(1, (0.22 - t) / 0.02) * (0.7 + 0.3 * np.sin(2 * np.pi * 24 * t)), at + j * 0.3, gain=0.35)
    elif name == "thud":
        t = tt(0.5); S.add(np.sin(2 * np.pi * (40 * t + 60 * (1 - np.exp(-t * 18)) / 18)) * np.exp(-t * 7), at, gain=1.0)
    elif name == "pop":
        t = tt(0.09); S.add(np.sin(2 * np.pi * (500 * t + 900 * t * t)) * np.exp(-t * 30), at, gain=0.5)
    elif name == "whoosh":
        S.add(sweep(0.55), at - 0.25, gain=0.6)
    elif name == "tap":
        t = tt(0.05); S.add((np.sin(2 * np.pi * 1300 * t) + 0.5 * noise(0.05)) * np.exp(-t * 90), at, gain=0.45)
    elif name == "mic":
        S.add(bell(79, 0.25), at, gain=0.5); S.add(bell(86, 0.35), at + 0.09, gain=0.5)
    elif name == "heard":
        S.add(bell(86, 0.3), at, gain=0.45); S.add(bell(81, 0.3), at + 0.08, gain=0.4); S.add(bell(90, 0.6), at + 0.16, gain=0.45)
    elif name == "sent":
        t = tt(0.3); S.add(np.sin(2 * np.pi * (500 * t + 2200 * t * t)) * np.sin(np.pi * t / 0.3) ** 2, at, gain=0.4); S.add(sweep(0.3), at, gain=0.3)
    elif name == "tick":
        t = tt(0.06); S.add(np.sin(2 * np.pi * 1900 * t) * np.exp(-t * 80), at, gain=0.35)
    elif name == "yes":
        for j, n in enumerate([81, 85, 88]):
            S.add(bell(n, 0.7), at + j * 0.07, gain=0.5)
    elif name == "win":
        for j, n in enumerate([74, 78, 81, 86, 90]):
            S.add(bell(n, 1.4), at + j * 0.08, pan=0.3 * (-1) ** j, gain=0.5)
        S.add(pad([62, 66, 69], 1.2, 0.5), at, gain=0.5)
    elif name == "release":
        S.add(sweep(0.4, up=False), at, gain=0.5)
    elif name == "wicket":                       # leather on wood, then the bails
        for j, (dt, f) in enumerate([(0, 420), (0.03, 610), (0.07, 530)]):
            t = tt(0.12); S.add((np.sin(2 * np.pi * f * t) + 0.8 * lowpass(noise(0.12), 5)) * np.exp(-t * 45), at + dt, pan=0.3 * (j - 1), gain=0.9)
        t = tt(0.25); S.add(np.sin(2 * np.pi * 95 * t) * np.exp(-t * 20), at, gain=0.8)
    elif name == "cheer":                        # a small team's shout: shaped noise, not a stadium
        d = 1.6; x = lowpass(noise(d), 9) - lowpass(noise(d), 60); t = tt(d)
        S.add(x * np.minimum(1, t / 0.15) * np.exp(-t * 1.6) * (0.75 + 0.25 * np.sin(2 * np.pi * 7 * t)), at, gain=1.4)
    elif name == "brand":
        t = tt(1.2); S.add(np.sin(2 * np.pi * (45 * t + 50 * (1 - np.exp(-t * 12)) / 12)) * np.exp(-t * 3.5), at, gain=0.9)
        for j, n in enumerate([74, 81, 86]):
            S.add(bell(n, 1.8), at + j * 0.06, gain=0.4)


for name, times in T["sfx"].items():
    for at in times:
        fx(name, at)
S.write(f"sfx-{CUT}.wav", peak=0.8)
