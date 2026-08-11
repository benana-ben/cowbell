# -*- coding: utf-8 -*-
"""Render a preview of what the app will sound like in the hand.

A single isolated clank tells you very little. What matters is how repeated
swings sit together: the overlap of a still-ringing bell with the next strike,
the velocity variation between a hard swing and a lazy one, and whether the
round-robin across variants stops it sounding like one sample on repeat.

This mixes the synthesized variants into a ringing pattern that mimics a real
arm motion: a few hard swings, some easier ones, a fast flurry, then a couple
of trailing rings.

Usage:  python tools/make_demo.py
"""
import array
import math
import os
import wave

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "..", "assets")
OUT = os.path.join(ASSETS, "_demo_ringing.wav")


def load(name):
    with wave.open(os.path.join(ASSETS, name), "rb") as w:
        d = array.array("h")
        d.frombytes(w.readframes(w.getnframes()))
    return [v / 32768.0 for v in d]


# (time in seconds, velocity 0..1) -- roughly two seconds of ringing
PATTERN = [
    (0.00, 1.00),   # hard downswing
    (0.31, 0.88),   # back up
    (0.60, 0.95),
    (0.88, 0.72),
    (1.10, 0.55),   # easing off
    (1.34, 0.90),   # flurry
    (1.48, 0.85),
    (1.62, 0.92),
    (1.76, 0.80),
    (2.05, 0.65),   # trailing
    (2.42, 0.45),
]


def main():
    variants = [load("cowbell_%d.wav" % i) for i in (1, 2, 3, 4)]
    total = int(SR * (PATTERN[-1][0] + 0.8))
    mix = [0.0] * total

    for idx, (t, vel) in enumerate(PATTERN):
        src = variants[idx % len(variants)]      # round-robin, as the app does
        start = int(t * SR)
        # Velocity shapes loudness. Harder strikes are also brighter, which we
        # approximate cheaply by letting the transient through at full level
        # and pulling the body down slightly on soft hits.
        gain = 0.25 + 0.75 * (vel ** 1.4)
        for i, v in enumerate(src):
            j = start + i
            if j >= total:
                break
            mix[j] += gain * v

    peak = max(abs(v) for v in mix) or 1.0
    if peak > 0.95:                               # only scale if we would clip
        mix = [0.95 * v / peak for v in mix]

    data = array.array("h", (int(max(-1.0, min(1.0, v)) * 32767) for v in mix))
    with wave.open(OUT, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
    print("wrote %s  %.2fs  %d strikes  peak %.2f"
          % (os.path.abspath(OUT), total / SR, len(PATTERN), peak))


if __name__ == "__main__":
    main()
