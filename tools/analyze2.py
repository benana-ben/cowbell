# -*- coding: utf-8 -*-
"""Second-pass analysis, fixing two flaws in the first.

1. The first pass used a 341 ms FFT window while the strikes are ~105 ms apart,
   so every spectrum was a blend of several hits. This uses a short window and
   only analyzes strikes that have enough clear air after them.
2. It histograms the inter-onset gaps to test whether the rhythm is bimodal,
   which is what a clapper bell should produce: a wide gap between swings and a
   short gap where the clapper catches the far wall on the same swing.

Usage:  python tools/analyze2.py
"""
import math
import os

from analyze_raw import load, envelope, find_onsets, fft, decay_time

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "..", "assets", "raw")


def spectrum(s, sr, start, nfft=4096):
    """Partials from a short window, so a single strike is isolated."""
    seg = s[start:start + nfft]
    if len(seg) < nfft:
        seg += [0.0] * (nfft - len(seg))
    seg = [v * 0.5 * (1 - math.cos(2 * math.pi * i / (nfft - 1))) for i, v in enumerate(seg)]
    sp = fft([complex(v, 0) for v in seg])
    half = nfft // 2
    mag = [abs(sp[i]) for i in range(half)]
    mx = max(mag) or 1.0
    peaks = []
    for i in range(2, half - 2):
        if mag[i] > mx * 0.08 and mag[i] > mag[i - 1] and mag[i] >= mag[i + 1]:
            a, b, c = mag[i - 1], mag[i], mag[i + 1]
            d = 0.5 * (a - c) / (a - 2 * b + c) if (a - 2 * b + c) else 0.0
            peaks.append(((i + d) * sr / nfft, b / mx))
    peaks.sort(key=lambda p: -p[1])
    # merge peaks within 3% of each other (same mode, smeared)
    merged = []
    for f, m in peaks:
        if not any(abs(f - g) / g < 0.03 for g, _ in merged):
            merged.append((f, m))
    return merged[:8]


def main():
    for name in ("take1.wav", "take2.wav"):
        path = os.path.join(RAW, name)
        s, sr = load(path)
        env, hop = envelope(s, sr)
        ons = find_onsets(env, hop, sr)
        times = [o * hop / sr for o in ons]
        gaps = [(times[i + 1] - times[i]) * 1000 for i in range(len(times) - 1)]

        print("=" * 70)
        print("%s  %.2fs  %d strikes  %.1f strikes/sec"
              % (name, len(s) / sr, len(ons), len(ons) / (len(s) / sr)))

        # --- gap histogram, 25 ms bins ---
        print("  inter-onset gap distribution (25 ms bins):")
        bins = {}
        for g in gaps:
            b = int(g // 25) * 25
            bins[b] = bins.get(b, 0) + 1
        for b in sorted(bins):
            print("      %3d-%3d ms  %-22s %d" % (b, b + 24, "#" * bins[b], bins[b]))

        # --- most isolated strikes, for clean sampling ---
        cand = []
        for i, o in enumerate(ons):
            after = (times[i + 1] - times[i]) if i + 1 < len(times) else 9.9
            cand.append((after, env[o], o, times[i]))
        cand.sort(key=lambda c: (-c[0], -c[1]))
        print("  most isolated strikes (clear air after, best for sampling):")
        for after, amp, o, t in cand[:4]:
            print("      t=%.3fs  amp=%.3f  %.0f ms clear" % (t, amp, after * 1000))

        # --- spectrum of the cleanest one ---
        after, amp, o, t = cand[0]
        start = o * hop
        print("  --- spectrum of strike at %.3fs (85 ms window) ---" % t)
        print("  decay to -20 dB: %.0f ms" % (decay_time(s, sr, start) * 1000))
        ps = spectrum(s, sr, start)
        if ps:
            f0 = ps[0][0]
            for f, m in ps:
                print("      %8.1f Hz   amp %.3f   ratio %.3f" % (f, m, f / f0))


if __name__ == "__main__":
    main()
