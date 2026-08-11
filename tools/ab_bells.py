# -*- coding: utf-8 -*-
"""A/B the two recorded bells in a realistic ringing pattern.

Plays each bell's real samples round-robin at the swing rhythm measured from
the recordings, so the choice is made on how the bell behaves in use rather
than on a single isolated clank.

Usage:  python tools/ab_bells.py
"""
import array
import os
import wave

HERE = os.path.dirname(os.path.abspath(__file__))
BELL = os.path.join(HERE, "..", "assets", "bell")
OUT = os.path.join(HERE, "..", "assets", "_ab_bells.wav")
SR = 48000

# Measured from the takes: swings ~135 ms apart, with a ~60 ms clapper
# double-hit inside some of them. Velocity varies as a real arm does.
PATTERN = [
    (0.00, 1.00), (0.062, 0.52),
    (0.135, 0.92), (0.196, 0.48),
    (0.270, 0.98),
    (0.405, 0.86), (0.465, 0.45),
    (0.540, 0.94),
    (0.675, 0.78), (0.735, 0.42),
    (0.810, 0.90),
    (0.945, 0.70),
    (1.080, 0.88), (1.140, 0.46),
    (1.215, 0.62),
]
GAP = 1.1


def load(p):
    with wave.open(p, "rb") as w:
        d = array.array("h")
        d.frombytes(w.readframes(w.getnframes()))
    return [v / 32768.0 for v in d]


def render(samples):
    total = int(SR * (PATTERN[-1][0] + 0.8))
    mix = [0.0] * total
    for i, (t, vel) in enumerate(PATTERN):
        src = samples[i % len(samples)]
        start = int(t * SR)
        gain = 0.22 + 0.78 * (vel ** 1.4)
        for j, v in enumerate(src):
            k = start + j
            if k >= total:
                break
            mix[k] += gain * v
    pk = max(abs(v) for v in mix) or 1.0
    if pk > 0.92:
        mix = [0.92 * v / pk for v in mix]
    return mix


def main():
    out = []
    for tag, label in (("take1", "BELL 1  higher, tight, 1185 Hz, 60 ms decay"),
                       ("take2", "BELL 2  lower, ringier, 681 Hz, 210 ms decay")):
        files = sorted(f for f in os.listdir(BELL) if f.startswith(tag))
        samples = [load(os.path.join(BELL, f)) for f in files]
        out.extend(render(samples))
        out.extend([0.0] * int(SR * GAP))
        print("%-8s %-46s %d samples" % (tag, label, len(samples)))

    d = array.array("h", (int(max(-1.0, min(1.0, v)) * 32767) for v in out))
    with wave.open(OUT, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(d.tobytes())
    print("\nwrote %s  %.1fs  (Bell 1 first, then Bell 2)"
          % (os.path.abspath(OUT), len(out) / SR))


if __name__ == "__main__":
    main()
