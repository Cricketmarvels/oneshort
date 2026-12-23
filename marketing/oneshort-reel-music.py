"""Original backing track for the OneShort reel, generated from scratch (no samples, nothing to license)."""
import wave
import numpy as np

SR, BPM, BARS = 44100, 90, 12
beat = 60 / BPM
bar = 4 * beat
n = int(SR * BARS * bar)
L, R = np.zeros(n + SR * 3), np.zeros(n + SR * 3)
rng = np.random.default_rng(11)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)

def add(sig, at, pan=0.0, gain=1.0):
    i = int(at * SR)
    L[i:i + len(sig)] += sig * gain * (1 - max(0, pan))
    R[i:i + len(sig)] += sig * gain * (1 + min(0, pan))

def tt(dur):
    return np.arange(int(dur * SR)) / SR

def pad(notes, dur):
    t = tt(dur + 1.2)
    env = np.minimum(1, t / 0.9) * np.minimum(1, (dur + 1.2 - t) / 1.2)
    s = sum(np.sin(2 * np.pi * hz(m) * d * t + p) for m in notes for d, p in ((0.997, 0), (1.003, 1.3)))
    s += 0.25 * sum(np.sin(2 * np.pi * hz(m) * 2 * t) for m in notes)
    return s * env / len(notes)

def pluck(m, dur=0.9):
    t = tt(dur)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + 0.45 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t * 9) + 0.2 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t * 14)
    return s * np.exp(-t * 4.5) * np.minimum(1, t / 0.004)

def bass(m, dur):
    t = tt(dur)
    f = hz(m)
    return (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * 2 * f * t)) * np.minimum(1, t / 0.01) * np.exp(-t * 2.2)

def kick():
    t = tt(0.32)
    return np.sin(2 * np.pi * (45 * t + (110 / 28) * (1 - np.exp(-t * 28)))) * np.exp(-t * 11)

def noise(dur, decay, lo):
    t = tt(dur)
    x = rng.standard_normal(len(t))
    x = x - np.convolve(x, np.ones(lo) / lo, mode="same")  # crude high-pass
    return x * np.exp(-t * decay)

CH = {"C": (48, [60, 64, 67, 71]), "Am": (45, [57, 60, 64, 67]), "F": (41, [57, 60, 65, 69]), "G": (43, [59, 62, 67, 69])}
PROG = ["C", "Am", "F", "G", "C", "Am", "F", "G", "F", "G", "C", "C"]
ARP = [0, 2, 1, 3, 2, 1, 3, 2]
for b, name in enumerate(PROG):
    t0 = b * bar
    root, notes = CH[name]
    last = b == BARS - 1
    add(pad(notes, bar), t0, gain=0.16)
    if last:
        add(pluck(notes[0] + 12, 2.4), t0, gain=0.3)
        add(bass(root, 2.4), t0, gain=0.32)
        add(kick(), t0, gain=0.5)
        continue
    for k, idx in enumerate(ARP):
        add(pluck(notes[idx] + 12), t0 + k * beat / 2, pan=0.35 if k % 2 else -0.35, gain=0.2 if b >= 1 else 0.14)
    if b >= 2:  # rhythm comes in with the first feature scene
        for q in (0, 2):
            add(kick(), t0 + q * beat, gain=0.5)
        add(kick(), t0 + 2.5 * beat, gain=0.28)
        for q in (1, 3):
            add(noise(0.18, 22, 12), t0 + q * beat, gain=0.07)
        for e in range(8):
            add(noise(0.05, 70, 4), t0 + e * beat / 2, pan=0.2, gain=0.025 if e % 2 else 0.012)
        add(bass(root, beat * 1.4), t0, gain=0.3)
        add(bass(root, beat * 1.2), t0 + 2.5 * beat, gain=0.24)
    if b >= 4 and b % 2 == 0:  # small melody answer every other bar
        for k, m in enumerate((notes[2] + 12, notes[3] + 12, notes[1] + 24)):
            add(pluck(m, 1.4), t0 + (2 + k * 0.75) * beat, gain=0.13)

L, R = L[:n], R[:n]
t = np.arange(n) / SR
env = np.minimum(1, t / 0.4) * np.minimum(1, (n / SR - t) / 2.2)
x = np.tanh(np.stack([L, R], 1) * 1.6) * env[:, None]
x = x / np.abs(x).max() * 0.7
with wave.open("music.wav", "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((x * 32767).astype("<i2").tobytes())
print("ok", n / SR)
