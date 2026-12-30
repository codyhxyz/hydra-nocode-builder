# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy"]
# ///
"""The music of the promo, made from nothing but arithmetic, so nobody else owns any of it.

    uv run scripts/promo-music.py promo/music.wav

It is built the way the sketch in the film is: every block that lands adds a layer. The beats
below are the ones in promo.ts.
"""
import sys

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, lfilter, sosfilt

SR = 48000
BEAT = 28 / 60  # seconds. 28 frames of the film.
BUILD, DROP, SLAM, END, LAST = 4, 24, 32, 48, 58
REPEAT, SWIRL, COLOR, MIRROR, TRAILS = BUILD + 4, BUILD + 8, BUILD + 10, BUILD + 12, BUILD + 14
HUSH = DROP - 1
WORDS = [0, 2, DROP, DROP + 4, END, END + 1, END + 2, END + 4]

N = int(SR * BEAT * LAST)
rng = np.random.default_rng(7)
at = lambda beat: int(round(beat * BEAT * SR))
clock = np.arange(N) / SR / BEAT  # the beat at every sample


def note(name):
    """A note such as F2 or Ab3, in hertz."""
    step = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}[name[0]] + (name.count("b") * -1)
    return 440 * 2 ** ((step + 12 * (int(name[-1]) + 1) - 69) / 12)


def put(track, sound, beat, gain=1.0):
    """Lays a sound on a stereo track. A mono sound goes in the middle."""
    start = at(beat)
    sound = np.atleast_2d(sound)
    room = min(sound.shape[1], N - start)
    if room > 0:
        track[:, start : start + room] += sound[:, :room] * gain


def saw(freq, seconds, phase=0.0):
    """A saw without the harsh mirror tones a plain one has."""
    n = int(SR * seconds)
    dt = freq / SR
    p = (phase + dt * np.arange(n)) % 1
    out = 2 * p - 1
    low, high = p < dt, p > 1 - dt
    x = p[low] / dt
    out[low] -= x + x - x * x - 1
    x = (p[high] - 1) / dt
    out[high] -= x * x + x + x + 1
    return out


def lowpass(x, cutoff, q=0.8, block=64):
    """A lowpass whose cutoff moves. `cutoff` is hertz per sample, or one number."""
    x = np.atleast_2d(x)
    n = x.shape[1]
    cutoff = np.clip(np.broadcast_to(cutoff, (n,)), 30, SR * 0.45)
    out, state = np.empty_like(x), np.zeros((x.shape[0], 2))
    for i in range(0, n, block):
        w = 2 * np.pi * cutoff[i] / SR
        alpha, cos = np.sin(w) / (2 * q), np.cos(w)
        b = np.array([(1 - cos) / 2, 1 - cos, (1 - cos) / 2]) / (1 + alpha)
        a = np.array([1, -2 * cos / (1 + alpha), (1 - alpha) / (1 + alpha)])
        out[:, i : i + block], state = lfilter(b, a, x[:, i : i + block], axis=1, zi=state)
    return out


def band(x, low, high):
    kind = "bandpass" if low and high else "highpass" if low else "lowpass"
    return sosfilt(butter(2, [low, high] if low and high else low or high, kind, fs=SR, output="sos"), x)


def fade(seconds, speed, attack=0.002):
    t = np.arange(int(SR * seconds)) / SR
    return np.exp(-t * speed) * np.minimum(1, t / attack)


def noise(seconds, width=1.0):
    n = int(SR * seconds)
    middle = rng.standard_normal(n)
    return np.stack([middle * (1 - width) + rng.standard_normal(n) * width for _ in range(2)]) * 0.5


# Drums

t = np.arange(int(SR * 0.42)) / SR
KICK = np.tanh(2.2 * np.sin(2 * np.pi * (47 * t + (175 - 47) / 38 * (1 - np.exp(-38 * t)))) * np.exp(-t * 9)) * np.minimum(1, (0.42 - t) / 0.03)
KICK[: int(SR * 0.006)] += rng.standard_normal(int(SR * 0.006)) * 0.35 * np.linspace(1, 0, int(SR * 0.006))
CLAP = band(noise(0.3, 0.6), 900, 6500) * (fade(0.3, 22) + sum(np.roll(fade(0.3, 260), int(SR * d)) * 0.8 for d in (0.0, 0.011, 0.022))) * 1.9
HAT = band(noise(0.06, 0.3), 8000, None) * fade(0.06, 80) * 2.6
OPEN = band(noise(0.26, 0.5), 7000, None) * fade(0.26, 14) * 2.3
CRASH = band(noise(3.2, 1), 3500, None) * fade(3.2, 1.7, 0.001) * 1.7
BOOM = np.sin(2 * np.pi * np.cumsum(32 + 45 * np.exp(-np.arange(int(SR * 1.6)) / SR * 5)) / SR) * fade(1.6, 2.4)


def clack(freq):
    """A block that snaps in: a tap of wood, and a small bell."""
    s = np.arange(int(SR * 0.35)) / SR
    wood = band(noise(0.35, 0.1), 1200, 5200) * np.exp(-s * 160) * 2.4
    bell = np.sin(2 * np.pi * freq * s + 1.6 * np.exp(-s * 30) * np.sin(2 * np.pi * freq * 3.5 * s)) * np.exp(-s * 13)
    return wood + bell * 0.55


def supersaw(names, seconds, spread=0.0045):
    left, right = 0, 0
    for name in names:
        for i, detune in enumerate(np.linspace(-1, 1, 7)):
            voice = saw(note(name) * (1 + detune * spread), seconds, rng.random())
            left, right = left + voice * (1 - 0.7 * (i % 2)), right + voice * (0.3 + 0.7 * (i % 2))
    return np.stack([left, right]) / (len(names) * 3.2)


# The bars: one chord each, from the drop to the last one

CHORDS = {
    "Fm": (["F3", "Ab3", "C4", "Eb4"], "F1", ["F4", "C5", "Ab4", "Eb5", "C5", "F5", "Eb5", "C5"]),
    "Db": (["F3", "Ab3", "Db4", "F4"], "Db1", ["F4", "Db5", "Ab4", "F5", "Db5", "Ab5", "F5", "Db5"]),
    "Ab": (["Eb3", "Ab3", "C4", "Eb4"], "Ab1", ["Eb4", "C5", "Ab4", "Eb5", "C5", "Ab5", "Eb5", "C5"]),
    "Eb": (["Eb3", "G3", "Bb3", "Eb4"], "Eb1", ["Eb4", "Bb4", "G4", "Eb5", "Bb4", "G5", "Eb5", "Bb4"]),
}
DROP_BARS = ["Fm", "Db", "Ab", "Eb", "Fm", "Db"]
STABS = [0, 0.75, 1.5, 2.5, 3.25]


def duck(depth, start, stop):
    """Everything makes room for the kick."""
    phase = clock % 1
    curve = 1 - depth * np.exp(-phase * 5.5) * np.minimum(1, phase / 0.01)
    return np.where((clock >= start) & (clock < stop), curve, 1)


drums, low, chords, arp, extra = (np.zeros((2, N)) for _ in range(5))


def groove(start, bars):
    for i, name in enumerate(bars):
        bar = start + i * 4
        voices, root, _ = CHORDS[name]
        for b in range(4):
            put(drums, KICK, bar + b, 1.0)
            put(drums, OPEN, bar + b + 0.5, 0.34)
            if b % 2:
                put(drums, CLAP, bar + b, 0.62)
            for q in (0, 0.25, 0.75):
                put(drums, HAT, bar + b + q, 0.2 + 0.08 * (q == 0.25))
        # The bass rolls between the kicks.
        for s in range(16):
            if s % 4 == 0:
                continue
            f = note(root) * (2 if s in (7, 14) else 1)
            tone = np.tanh(1.6 * (saw(f, 0.13) * 0.55 + saw(f * 1.006, 0.13) * 0.35 + 0.9 * np.sin(2 * np.pi * f * np.arange(int(SR * 0.13)) / SR)))
            tone = lowpass(tone, 170 + 1300 * np.exp(-np.arange(tone.size) / SR * 26), 1.5)
            put(low, tone * np.minimum(1, np.arange(tone.shape[1])[::-1] / 400), bar + s / 4, 0.62)
        for k, s in enumerate(STABS):
            length = 0.34 if k != 3 else 0.5
            hit = supersaw([*voices, voices[1][:-1] + str(int(voices[1][-1]) + 1)], length)
            put(chords, hit * fade(length, 5.5) * np.minimum(1, np.arange(hit.shape[1])[::-1] / 900), bar + s, 0.9)


def pluck(name, bright=1.0, seconds=0.3):
    f = note(name)
    s = np.arange(int(SR * seconds)) / SR
    return (np.sin(2 * np.pi * f * s + 2.4 * bright * np.exp(-s * 24) * np.sin(2 * np.pi * f * 2 * s)) + 0.25 * saw(f, seconds)[: s.size] * np.exp(-s * 30)) * np.exp(-s * 10) * np.minimum(1, s / 0.002)


# The end of the story first, for one bar, and then the tape is stopped.
groove(0, ["Fm"])
for s in range(16):
    put(arp, pluck(CHORDS["Fm"][2][(s * 3) % 8], 1.4, 0.26), s / 4, 0.42)
put(extra, CRASH, 0, 0.3)

# One block: one note, and a kick from the room next door.
for b in range(BUILD, HUSH):
    put(drums, band(KICK, None, 240 if b < REPEAT else 700 if b < COLOR else 4000), b, 0.75 if b < MIRROR else 0.9)
for b in range(BUILD, REPEAT):
    put(arp, pluck("F4", 0.6, 0.5), b, 0.5)

# Repeat: the one note becomes many.
pattern = ["F4", "C5", "Ab4", "Eb5", "C5", "F5", "Eb5", "C5"]
for s in range(int((HUSH - REPEAT) * 4)):
    b = REPEAT + s / 4
    name = pattern[s % 8] if b < COLOR or (b - COLOR) % 4 < 2 else CHORDS["Db"][2][s % 8]
    side = 0 if b < MIRROR else (-1) ** s * 0.8
    voice = pluck(name, 0.7 + 0.6 * (b - REPEAT) / (HUSH - REPEAT)) * (0.95 if s % 4 == 0 else 0.62)
    put(arp, np.stack([voice * (1 - max(side, 0)), voice * (1 + min(side, 0))]), b, 0.5)
    # The mirror: the same tune, turned around, on the other side.
    if b >= MIRROR:
        twin = pluck(pattern[7 - s % 8], 1.2) * 0.45
        put(arp, np.stack([twin * (1 + min(side, 0)), twin * (1 - max(side, 0))]), b, 0.5)
    put(drums, HAT, b, 0.12 + 0.1 * (s % 4 == 2))

# Swirl: the tune is bent, and a wind goes round.
round_ = np.sin(2 * np.pi * clock / 2)
wind = band(noise(N / SR, 0.2), 500, 5000)
wind = lowpass(wind, 900 + 700 * round_ + 1500 * np.clip((clock - SWIRL) / 10, 0, 1), 2.5) * np.clip((clock - SWIRL) / 0.3, 0, 1) * (clock < HUSH) * 0.09
extra += wind * np.stack([1 + 0.8 * round_, 1 - 0.8 * round_])

# Color: chords.
for start, name, beats in ((COLOR, "Fm", 2), (MIRROR, "Db", 2), (TRAILS, "Ab", 2), (TRAILS + 2, "Eb", 3)):
    pad = supersaw(CHORDS[name][0], beats * BEAT + 0.05, 0.006)
    n = pad.shape[1]
    pad *= np.minimum(1, np.arange(n) / 600) * np.minimum(1, np.arange(n)[::-1] / 2400)
    put(chords, lowpass(pad, 500 + 5200 * np.clip((start - COLOR + np.arange(n) / SR / BEAT) / 9, 0, 1) ** 1.6, 1.2), start, 0.75)
for b in range(MIRROR + 1, TRAILS + 2, 2):
    put(drums, CLAP, b, 0.5)

# Trails: everything echoes, and rises until the hush.
roll = [TRAILS + 1 + i / 2 for i in range(2)] + [TRAILS + 2 + i / 4 for i in range(4)] + [TRAILS + 3 + i / 8 for i in range(int((HUSH - TRAILS - 3) * 8))]
for b in roll:
    put(drums, band(CLAP, 500, None), b, 0.16 + 0.5 * (b - TRAILS) / (HUSH - TRAILS))
span = at(HUSH) - at(TRAILS)
up = np.linspace(0, 1, span)
sweep = np.sin(2 * np.pi * np.cumsum(180 * 2 ** (up * 3.2)) / SR) * 0.16 * up
air = band(noise(span / SR + 0.01, 0.9), 1500, None)[:, :span] * up**2 * 0.42
put(extra, lowpass(air, 1500 + 14000 * up**2, 0.8) + sweep, TRAILS)
# Drawn in, right before it hits.
suck = band(noise(BEAT * 0.5, 0.8), 1200, None)
put(extra, suck * np.linspace(0, 1, suck.shape[1]) ** 3, DROP - 0.5, 0.35)

# The drop. The first two sliders of the film open the chords.
groove(DROP, DROP_BARS)
put(extra, CRASH, DROP, 0.42)
put(extra, BOOM, DROP, 0.75)
put(extra, CRASH, SLAM, 0.34)
put(extra, CRASH, SLAM + 8, 0.26)
for i, name in enumerate(DROP_BARS):
    for s in range(16):
        b = DROP + i * 4 + s / 4
        if b < SLAM and s % 4 not in (0, 3):
            continue
        voice = pluck(CHORDS[name][2][(s * 3) % 8], 1.4, 0.26)
        pan = 0.5 + 0.4 * np.sin(s * 1.7)
        put(arp, np.stack([voice * (1 - pan), voice * pan]) * 1.3, b, 0.42 if b >= SLAM else 0.32)

# The end: one last chord that rings, and the tune walks off.
put(drums, KICK, END, 1.0)
put(extra, CRASH, END, 0.4)
put(extra, BOOM, END, 0.8)
last = supersaw(["F2", "F3", "Ab3", "C4", "Eb4", "G4"], 5.0, 0.006)
put(chords, last * fade(5.0, 0.75), END, 1.15)
for s in range(28):
    put(arp, pluck(CHORDS["Fm"][2][s % 8], 1.0) * np.exp(-s / 11), END + 1 + s / 4, 0.42)

# Every word and every block that lands is heard.
for beat, name in zip([REPEAT, SWIRL, COLOR, MIRROR, TRAILS], ["F4", "Ab4", "C5", "Eb5", "F5"]):
    put(extra, clack(note(name)), beat, 0.62)
for i, beat in enumerate(WORDS):
    put(extra, clack(note(["F4", "C5", "F4", "C5", "F4", "Ab4", "C5", "F5"][i])), beat, 0.42)

# Filters that move with the picture

hand = 0.4 + 0.45 * np.sin((clock - DROP) * np.pi / 2)
swirl = 0.4 + 0.5 * np.abs(np.sin((clock - DROP) * np.pi / 4))
cutoff = np.full(N, 9000.0)
playing = (clock >= DROP) & (clock < SLAM)
cutoff[playing] = 500 * 2 ** (4.4 * (0.55 * hand + 0.45 * swirl)[playing])
cutoff[clock >= SLAM] = 9500
cutoff[clock >= END] = 9000 * np.exp(-(clock[clock >= END] - END) * 0.32) + 300
chords = lowpass(chords, cutoff, 1.3)
bend = np.where((clock >= SWIRL) & (clock < DROP), 1400 + 1100 * np.sin(2 * np.pi * clock / 0.75) + 3500 * np.clip((clock - SWIRL) / 11, 0, 1), 7000)
bend = np.where((clock >= BUILD) & (clock < SWIRL), 1500 + 250 * (clock - BUILD), bend)
arp = lowpass(arp, bend, 1.6)

# Echoes, ping from side to side. They grow with the trails.
wet = np.zeros_like(arp)
step = int(SR * BEAT * 0.75)
send = arp * np.where(clock < TRAILS, 0.35, np.where(clock < DROP, 0.75, 0.45))
for i in range(1, 7):
    shifted = np.zeros_like(send)
    shifted[:, step * i :] = send[:, : N - step * i]
    wet += (shifted[::-1] if i % 2 else shifted) * 0.62**i
arp += wet * np.where((clock >= HUSH + 0.15) & (clock < DROP), 0.45, 1)

pump = duck(0.82, 0, BUILD) * duck(0.45, COLOR, HUSH) * duck(0.82, DROP, END)
low *= duck(0.9, 0, BUILD) * duck(0.9, DROP, END)
chords *= pump
arp *= 1 - (1 - pump) * 0.55

# One room for all of it
s = np.arange(int(SR * 2.4)) / SR
room = band(rng.standard_normal((2, s.size)) * np.exp(-s * 3.1) * np.minimum(1, s / 0.012), 300, 7000)
room /= np.sqrt((room**2).sum(axis=1, keepdims=True))
send = chords * 0.34 + arp * 0.42 + extra * 0.3 + band(drums, 700, None) * 0.12
verb = np.stack([fftconvolve(send[i], room[i])[:N] for i in range(2)])

mix = drums * 0.72 + low * 0.56 + chords * 2.3 + arp * 1.25 + extra * 0.95 + verb * 0.8

# The tape stops, on the last beat of the opening.
start, stop = at(BUILD - 0.75), at(BUILD)
share = np.linspace(0, 1, stop - start)
where = start + np.cumsum((1 - share) ** 1.4)
mix[:, start:stop] = np.stack([np.interp(where, np.arange(N), channel) for channel in mix]) * (1 - share**6)

# The hush: only what still rings.
gone = np.interp(clock, [HUSH, HUSH + 0.12, DROP - 0.5, DROP - 0.01, DROP], [1, 0.3, 0.3, 1, 1])
mix *= np.where((clock >= HUSH) & (clock < DROP), gone, 1)
# The build is quieter than what it leads to.
mix *= np.interp(clock, [0, BUILD - 0.01, BUILD, SWIRL, HUSH, DROP, LAST], [1, 1, 0.8, 0.84, 0.95, 1, 1])
mix *= np.interp(clock, [0, LAST - 3, LAST], [1, 1, 0]) ** 1.5

mix = band(mix, 28, None)
# Small speakers have no lows, so what is above them carries the tune.
mix = mix + 0.55 * band(mix, 2500, None)
mix = np.tanh(mix * 1.25 / np.quantile(np.abs(mix), 0.999)) * 0.68
wavfile.write(sys.argv[1], SR, (mix.T * 32767).astype(np.int16))
print(f"{N / SR:.2f} s, loudest {np.abs(mix).max():.2f}")
