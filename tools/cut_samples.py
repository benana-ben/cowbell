# -*- coding: utf-8 -*-
"""Cut clean single-strike samples out of the continuous ringing takes.

The takes are continuous ringing, so most strikes are cut off by the next one.
Usable samples come from strikes with enough clear air after them to let the
bell decay fully. Each cut gets a short pre-roll, a gentle tail gate to pull
the room noise down without dulling the decay, a fade-out so the loop point
never clicks, and normalization so velocity is controlled by the app rather
than by how hard that particular hit happened to be.

Usage:  python tools/cut_samples.py
"""
import array
import math
import os
import wave

from analyze_raw import load, envelope, find_onsets

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "..", "assets", "raw")
OUT = os.path.join(HERE, "..", "assets", "bell")

PRE_MS = 6.0        # lead-in before the transient
TAIL_MS = 420.0     # generous; the gate trims what is actually silence
FADE_MS = 12.0


def write_wav(path, s, sr):
    d = array.array("h", (int(max(-1.0, min(1.0, v)) * 32767) for v in s))
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(d.tobytes())


def cut(s, sr, start_sample, noise_rms, clear_ms=None):
    """clear_ms caps the cut at the air actually available before the next
    strike. Without it a cut runs straight through the following hit and the
    'sample' contains two strikes, which is worse than useless in a voice pool."""
    pre = int(sr * PRE_MS / 1000.0)
    tail = TAIL_MS if clear_ms is None else min(TAIL_MS, max(60.0, clear_ms - 12.0))
    a = max(0, start_sample - pre)
    b = min(len(s), a + int(sr * (PRE_MS + tail) / 1000.0))
    seg = s[a:b]
    if not seg:
        return None

    # Trim the tail where the signal drops into the noise floor, so we are not
    # bundling half a second of room tone into every sample.
    w = int(sr * 0.005)
    gate = noise_rms * 2.2
    end = len(seg)
    for i in range(len(seg) - w, int(sr * 0.05), -w):
        r = math.sqrt(sum(v * v for v in seg[i:i + w]) / w)
        if r > gate:
            end = min(len(seg), i + w * 3)
            break
    seg = seg[:end]
    if len(seg) < int(sr * 0.05):
        return None

    fade = min(int(sr * FADE_MS / 1000.0), len(seg) // 3)
    for i in range(fade):
        seg[len(seg) - 1 - i] *= i / fade
    # short lead-in fade kills any DC step at the cut point
    lead = int(sr * 0.001)
    for i in range(min(lead, len(seg))):
        seg[i] *= i / lead

    pk = max(abs(v) for v in seg) or 1.0
    return [0.92 * v / pk for v in seg]


def main():
    os.makedirs(OUT, exist_ok=True)
    report = []
    for name in ("take1.wav", "take2.wav"):
        s, sr = load(os.path.join(RAW, name))
        env, hop = envelope(s, sr)
        noise = sorted(env)[len(env) // 20]
        ons = find_onsets(env, hop, sr)
        times = [o * hop / sr for o in ons]

        # rank by clear air after, then by amplitude
        cand = []
        for i, o in enumerate(ons):
            after = (times[i + 1] - times[i]) if i + 1 < len(times) else 9.9
            cand.append((after, env[o], o, times[i]))
        cand.sort(key=lambda c: (-min(c[0], 0.30), -c[1]))

        tag = name.replace(".wav", "")
        made = 0
        for after, amp, o, t in cand:
            if made >= 4:
                break
            seg = cut(s, sr, o * hop, noise, clear_ms=after * 1000.0)
            if seg is None:
                continue
            made += 1
            p = os.path.join(OUT, "%s_%d.wav" % (tag, made))
            write_wav(p, seg, sr)
            report.append((os.path.basename(p), len(seg) / sr * 1000, amp, after * 1000, t))

    print("%-16s %8s %7s %10s %8s" % ("sample", "len(ms)", "srcamp", "clear(ms)", "at(s)"))
    for n, ln, amp, clr, t in report:
        print("%-16s %8.0f %7.3f %10.0f %8.3f" % (n, ln, amp, min(clr, 9999), t))
    print("\nwrote %d samples to %s" % (len(report), os.path.abspath(OUT)))


if __name__ == "__main__":
    main()
