# -*- coding: utf-8 -*-
"""Render four candidate bells side by side so the choice can be made by ear.

Describing a timbre in words is hard and unreliable. Picking one of four is
easy. Each candidate is rendered as a short ringing burst, the way it will
actually be heard in the hand, separated by a gap.

Candidate D models a clapper-rung bell: the double hit you get when the
clapper crosses the shell and catches the far wall on the same swing. That is
what a real hand-shaken cowbell does, as distinct from one struck with a stick.

Usage:  python tools/compare_variants.py
"""
import array
import math
import os
import wave

from synth_cowbell import SR, synth, write_wav

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "..", "assets")

CANDIDATES = [
    ("A_current", "Current: mid-size, 555Hz, 420ms ring",
     dict(f0=555.0, dur=0.42, strike=0.90, bright=1.00, seed=11)),
    ("B_bigger", "Bigger bell: lower and longer, 470Hz, 560ms",
     dict(f0=470.0, dur=0.56, strike=0.85, bright=0.88, seed=11, decay_scale=1.35)),
    ("C_tighter", "Tighter and brighter: 670Hz, 300ms, harder strike",
     dict(f0=670.0, dur=0.30, strike=1.00, bright=1.18, seed=11, decay_scale=0.72)),
    ("D_clapper", "Clapper-rung: duller, damped highs, double hit per swing",
     dict(f0=505.0, dur=0.40, strike=0.70, bright=0.80, seed=11, damp=0.55)),
]

# Four swings, the middle one hard. Times in seconds, velocity 0..1.
BURST = [(0.00, 0.85), (0.30, 0.95), (0.58, 0.70), (0.84, 0.88)]
DOUBLE_GAP = 0.055   # clapper catching the far wall on the same swing
GAP = 0.9            # silence between candidates


def render_burst(sample, double=False):
    total = int(SR * (BURST[-1][0] + 0.9))
    mix = [0.0] * total
    for t, vel in BURST:
        hits = [(t, vel)]
        if double:
            hits.append((t + DOUBLE_GAP, vel * 0.55))
        for ht, hv in hits:
            start = int(ht * SR)
            gain = 0.25 + 0.75 * (hv ** 1.4)
            for i, v in enumerate(sample):
                j = start + i
                if j >= total:
                    break
                mix[j] += gain * v
    peak = max(abs(v) for v in mix) or 1.0
    if peak > 0.92:
        mix = [0.92 * v / peak for v in mix]
    return mix


def main():
    out = []
    for key, desc, kw in CANDIDATES:
        s = synth(**kw)
        write_wav(os.path.join(ASSETS, "variant_%s.wav" % key), s)
        burst = render_burst(s, double=(key == "D_clapper"))
        out.extend(burst)
        out.extend([0.0] * int(SR * GAP))
        print("%-11s %s" % (key, desc))

    data = array.array("h", (int(max(-1.0, min(1.0, v)) * 32767) for v in out))
    p = os.path.join(ASSETS, "_compare.wav")
    with wave.open(p, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
    print("\nwrote %s  %.1fs  (A, B, C, D in order, ~2.7s each)"
          % (os.path.abspath(p), len(out) / SR))


if __name__ == "__main__":
    main()
