# -*- coding: utf-8 -*-
"""Analyze the recorded cowbell takes. Pure standard library.

Extracts what is needed to either sample the real bell or tune the synth to it:
  - level and clipping check (a clipped take is unrecoverable)
  - onset detection, so we know where each strike is and how they are spaced
  - inter-onset intervals, which reveal the clapper double-hit and swing rhythm
  - partial frequencies from the strongest isolated strike
  - decay time to -20 dB, which sets the ring length

Usage:  python tools/analyze_raw.py
"""
import array
import cmath
import math
import os
import wave

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "..", "assets", "raw")


def load(path):
    with wave.open(path, "rb") as w:
        sr, n = w.getframerate(), w.getnframes()
        d = array.array("h")
        d.frombytes(w.readframes(n))
    return [v / 32768.0 for v in d], sr


def envelope(s, sr, win_ms=5.0):
    """RMS envelope, one value per window."""
    w = max(1, int(sr * win_ms / 1000.0))
    return [math.sqrt(sum(v * v for v in s[i:i + w]) / w) for i in range(0, len(s) - w, w)], w


def find_onsets(env, hop, sr, thresh_rel=0.16, min_gap_ms=45):
    """Rising-edge onsets on the envelope."""
    if not env:
        return []
    peak = max(env)
    thr = peak * thresh_rel
    min_gap = int(sr * min_gap_ms / 1000.0 / hop)
    onsets, last = [], -10 ** 9
    for i in range(1, len(env)):
        rising = env[i] > env[i - 1] * 1.35 + 1e-6
        if env[i] > thr and rising and (i - last) > min_gap:
            onsets.append(i)
            last = i
    return onsets


def fft(x):
    n = len(x)
    if n == 1:
        return x
    ev = fft(x[0::2])
    od = fft(x[1::2])
    out = [0] * n
    for k in range(n // 2):
        t = cmath.exp(-2j * math.pi * k / n) * od[k]
        out[k] = ev[k] + t
        out[k + n // 2] = ev[k] - t
    return out


def partials(s, sr, start, nfft=16384, top=10):
    seg = s[start:start + nfft]
    if len(seg) < nfft:
        seg = seg + [0.0] * (nfft - len(seg))
    # Hann window
    seg = [v * 0.5 * (1 - math.cos(2 * math.pi * i / (nfft - 1))) for i, v in enumerate(seg)]
    sp = fft([complex(v, 0) for v in seg])
    half = nfft // 2
    mag = [abs(sp[i]) for i in range(half)]
    # local maxima above a floor, ranked
    floor = max(mag) * 0.04
    peaks = []
    for i in range(2, half - 2):
        if mag[i] > floor and mag[i] > mag[i - 1] and mag[i] >= mag[i + 1]:
            # parabolic interpolation for sub-bin accuracy
            a, b, c = mag[i - 1], mag[i], mag[i + 1]
            d = 0.5 * (a - c) / (a - 2 * b + c) if (a - 2 * b + c) else 0.0
            peaks.append(((i + d) * sr / nfft, b))
    peaks.sort(key=lambda p: -p[1])
    return peaks[:top]


def decay_time(s, sr, start, db=20.0):
    """Seconds from peak to -db dB, measured on a smoothed envelope."""
    seg = s[start:start + int(sr * 2.0)]
    if not seg:
        return 0.0
    w = int(sr * 0.005)
    env = [math.sqrt(sum(v * v for v in seg[i:i + w]) / w) for i in range(0, len(seg) - w, w)]
    if not env:
        return 0.0
    pk = max(env)
    target = pk * (10 ** (-db / 20.0))
    pi_ = env.index(pk)
    for i in range(pi_, len(env)):
        if env[i] < target:
            return (i - pi_) * w / sr
    return len(env) * w / sr


def main():
    for name in sorted(os.listdir(RAW)):
        if not name.endswith(".wav"):
            continue
        path = os.path.join(RAW, name)
        s, sr = load(path)
        pk = max(abs(v) for v in s)
        clipped = sum(1 for v in s if abs(v) > 0.995)
        print("=" * 68)
        print("%s   %.2fs @ %dHz" % (name, len(s) / sr, sr))
        print("  peak %.3f (%.1f dBFS)   clipped samples %d   %s"
              % (pk, 20 * math.log10(pk + 1e-9), clipped,
                 "CLIPPED, unusable for sampling" if clipped > 30 else "headroom ok"))

        env, hop = envelope(s, sr)
        noise = sorted(env)[len(env) // 20] if env else 0.0
        print("  noise floor ~%.1f dBFS" % (20 * math.log10(noise + 1e-9)))

        ons = find_onsets(env, hop, sr)
        print("  strikes detected: %d" % len(ons))
        if not ons:
            continue

        times = [o * hop / sr for o in ons]
        iois = [round((times[i + 1] - times[i]) * 1000) for i in range(len(times) - 1)]
        print("  onset times (s): " + ", ".join("%.3f" % t for t in times[:24]))
        if iois:
            print("  gaps (ms):       " + ", ".join(str(g) for g in iois[:24]))
            srt = sorted(iois)
            print("  gap median %d ms   min %d   max %d" % (srt[len(srt) // 2], srt[0], srt[-1]))

        # strongest strike, for spectral analysis
        best = max(ons, key=lambda o: env[o])
        bs = best * hop
        print("  --- strongest strike at %.3fs ---" % (bs / sr))
        print("  decay to -20dB: %.3f s" % decay_time(s, sr, bs))
        ps = partials(s, sr, bs)
        if ps:
            f0 = min(p[0] for p in ps[:4])
            print("  partials (Hz, rel amp, ratio to lowest of top4):")
            for f, m in ps:
                print("      %8.1f   %.3f   %.3f" % (f, m / ps[0][1], f / f0))


if __name__ == "__main__":
    main()
