# -*- coding: utf-8 -*-
"""Synthesize cowbell samples. Pure standard library, no dependencies.

Why synthesize rather than ship a recording: no licensing question, and every
part of the timbre stays tunable. A cowbell is a struck metal shell, so its
partials are inharmonic (not integer multiples of a fundamental), which is
exactly what makes it read as "clank" rather than "note". That is the whole
trick, and it is why a plain sine or square tone never sounds like a bell.

Model:
  - inharmonic partial stack, higher partials decaying faster (metal loses
    high-frequency energy quickest)
  - a short filtered noise burst for the initial strike transient
  - light saturation for the metallic edge
  - fast attack, exponential body decay

Writes several slightly detuned variants. The app plays them round-robin so
repeated swings do not sound like a machine gun firing one identical sample.

Usage:  python tools/synth_cowbell.py
"""
import array
import math
import os
import random
import struct
import wave

SR = 44100
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets")

# Inharmonic partial ratios measured off struck-metal spectra. The 1.48 ratio
# between the first two is the classic cowbell interval, near a minor sixth,
# and is what the TR-808 approximated with its two detuned pulse oscillators.
PARTIALS = [
    # (ratio, amplitude, decay seconds)
    (1.000, 1.00, 0.34),
    (1.480, 0.85, 0.30),
    (2.670, 0.42, 0.18),
    (3.420, 0.30, 0.13),
    (4.160, 0.22, 0.10),
    (5.930, 0.14, 0.070),
    (7.410, 0.09, 0.050),
    (9.220, 0.05, 0.035),
]


def synth(f0=555.0, dur=0.42, strike=0.9, bright=1.0, seed=0, decay_scale=1.0,
          damp=0.0):
    """Return a list of floats in roughly [-1, 1].

    decay_scale stretches or shortens the ring. damp (0..1) rolls the upper
    partials off faster, which is what a hand wrapped around the bell does, and
    what makes a clapper-rung bell read duller than a stick-struck one.
    """
    rng = random.Random(seed)
    n = int(SR * dur)
    buf = [0.0] * n

    # --- inharmonic partial stack ---
    for ratio, amp, decay in PARTIALS:
        f = f0 * ratio
        if f > SR / 2 * 0.95:          # stay under Nyquist
            continue
        decay = decay * decay_scale * (1.0 - damp * min(1.0, (ratio - 1) / 6.0))
        a = amp * (bright ** (ratio / 2.0))
        # tiny random phase so variants differ in attack texture
        phase = rng.random() * 2 * math.pi
        w = 2 * math.pi * f / SR
        k = -1.0 / (decay * SR)
        for i in range(n):
            buf[i] += a * math.exp(k * i) * math.sin(w * i + phase)

    # --- strike transient: short filtered noise burst ---
    # One-pole highpass on white noise, very fast decay. This is the "stick
    # hitting metal" and it carries most of the perceived attack.
    nlen = int(SR * 0.012)
    prev_in = prev_out = 0.0
    for i in range(min(nlen, n)):
        white = rng.uniform(-1.0, 1.0)
        hp = 0.90 * (prev_out + white - prev_in)   # highpass
        prev_in, prev_out = white, hp
        env = math.exp(-i / (0.0035 * SR))
        buf[i] += strike * 0.55 * hp * env

    # --- light saturation for metallic edge ---
    peak = max(abs(v) for v in buf) or 1.0
    buf = [math.tanh(1.6 * v / peak) for v in buf]

    # --- short fade-out so the tail never clicks ---
    fade = int(SR * 0.010)
    for i in range(fade):
        buf[n - 1 - i] *= i / fade

    # --- normalize with headroom ---
    peak = max(abs(v) for v in buf) or 1.0
    return [0.89 * v / peak for v in buf]


def write_wav(path, samples):
    data = array.array("h", (int(max(-1.0, min(1.0, s)) * 32767) for s in samples))
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
    return len(data)


# Four variants: same bell, struck slightly differently. Real cowbells vary by
# where and how hard you hit them, so pitch and brightness both move a little.
VARIANTS = [
    ("cowbell_1.wav", dict(f0=555.0, bright=1.00, strike=0.90, seed=11)),
    ("cowbell_2.wav", dict(f0=541.0, bright=0.94, strike=0.82, seed=23)),
    ("cowbell_3.wav", dict(f0=568.0, bright=1.06, strike=0.97, seed=37)),
    ("cowbell_4.wav", dict(f0=549.0, bright=0.98, strike=0.86, seed=51)),
]


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for name, kw in VARIANTS:
        s = synth(**kw)
        p = os.path.abspath(os.path.join(OUT_DIR, name))
        n = write_wav(p, s)
        print("wrote %-14s %5d frames  %.2fs  f0=%.0fHz" % (name, n, n / SR, kw["f0"]))


if __name__ == "__main__":
    main()
