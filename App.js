import { useEffect, useRef, useState, useCallback } from 'react';
import { Platform, StyleSheet, Text, View, Pressable } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Accelerometer } from 'expo-sensors';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { SwingDetector } from './src/swingDetector';
import { HapticPolicy } from './src/hapticPolicy';
import { startWebMotion } from './src/webMotion';
import { initWebAudio, unlockWebAudio, playWebSample } from './src/webAudio';

// Mississippi State maroon.
const MAROON = '#5D1725';
const MAROON_DEEP = '#3E0F19';
const BONE = '#F5F1E8';

// Four recordings of the same bell. Cycling them stops repeated swings from
// sounding like one sample on a loop. Three voices each because the bell
// decays over ~210 ms while swings can land 60 ms apart, so a single player
// per sample would cut itself off mid-ring.
const SAMPLES = [
  require('./assets/final/cowbell_1.wav'),
  require('./assets/final/cowbell_2.wav'),
  require('./assets/final/cowbell_3.wav'),
  require('./assets/final/cowbell_4.wav'),
];
const VOICES_PER_SAMPLE = 3;
const DECAY_MS = 210;           // measured decay of this bell

// Faster than the display refresh, so a hard swing's peak is not missed
// between samples.
const SENSOR_INTERVAL_MS = 10;

// The policy picks a grade for each strike; this is the expo-haptics impact
// that plays it. Mid-ring taps go out as Rigid, the shortest of the five
// styles, so sustained ringing is felt as a rhythm and not as one buzz. See
// src/hapticPolicy.js.
function playHaptic(tap) {
  const S = Haptics.ImpactFeedbackStyle;
  const style = tap.sharp
    ? (tap.grade === 'light' ? S.Light : S.Rigid)
    : (tap.grade === 'heavy' ? S.Heavy : tap.grade === 'medium' ? S.Medium : S.Light);
  Haptics.impactAsync(style).catch(() => {});
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [count, setCount] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState(null);
  const [motionOn, setMotionOn] = useState(false);

  const pool = useRef([]);
  const cursor = useRef(0);
  const detector = useRef(new SwingDetector());
  const haptics = useRef(new HapticPolicy());
  const countRef = useRef(0);
  const decayTimer = useRef(null);
  const stopWebMotion = useRef(null);
  const voicesUnlocked = useRef(false);

  // ---------------------------------------------------------------- audio --
  useEffect(() => {
    let cancelled = false;
    const created = [];

    (async () => {
      try {
        if (Platform.OS === 'web') {
          const ok = await initWebAudio(SAMPLES);
          if (!ok) setError('This browser has no Web Audio support.');
          if (!cancelled) setReady(true);
          return;
        }

        await setAudioModeAsync({
          // The whole point is ringing it at a game, so it has to sound even
          // with the ringer switch off.
          playsInSilentMode: true,
          // Short effects should sit alongside whatever else is playing rather
          // than seizing the audio session.
          interruptionMode: 'mixWithOthers',
          shouldPlayInBackground: false,
        });

        for (const src of SAMPLES) {
          for (let v = 0; v < VOICES_PER_SAMPLE; v++) {
            const player = createAudioPlayer(src);
            player.volume = 1.0;
            created.push({ player, freeAt: 0 });
          }
        }

        if (cancelled) {
          created.forEach(v => v.player.remove());
          return;
        }
        pool.current = created;
        setReady(true);
      } catch (e) {
        setError(String(e?.message ?? e));
      }
    })();

    return () => {
      cancelled = true;
      pool.current.forEach(v => { try { v.player.remove(); } catch {} });
      pool.current = [];
      if (decayTimer.current) clearTimeout(decayTimer.current);
    };
  }, []);

  const ring = useCallback((velocity) => {
    const tap = haptics.current.onStrike(velocity, Date.now());
    if (tap) playHaptic(tap);

    countRef.current += 1;
    setCount(countRef.current);
    setLevel(velocity);
    if (decayTimer.current) clearTimeout(decayTimer.current);
    decayTimer.current = setTimeout(() => setLevel(0), 260);
  }, []);

  const strike = useCallback((velocity) => {
    const vol = Math.max(0.05, Math.min(1, velocity));

    if (Platform.OS === 'web') {
      playWebSample(cursor.current++, vol);
      ring(velocity);
      return;
    }

    const voices = pool.current;
    if (!voices.length) return;

    // Prefer a voice that has finished ringing; fall back to the oldest.
    const now = Date.now();
    let pick = null;
    for (let i = 0; i < voices.length; i++) {
      const c = voices[(cursor.current + i) % voices.length];
      if (c.freeAt <= now) {
        pick = c;
        cursor.current = (cursor.current + i + 1) % voices.length;
        break;
      }
    }
    if (!pick) {
      pick = voices[cursor.current % voices.length];
      cursor.current = (cursor.current + 1) % voices.length;
    }
    pick.freeAt = now + DECAY_MS;

    try {
      pick.player.volume = Math.max(0.05, Math.min(1, velocity));
      pick.player.seekTo(0);      // not awaited; the native calls stay ordered
      pick.player.play();
    } catch {
      // A voice failing should never take the app down mid-swing.
    }

    ring(velocity);
  }, []);

  // An AudioContext starts suspended and only resumes from inside a user
  // gesture, so the first press on the bell is what makes every later swing
  // audible. See src/webAudio.js for why this is not the expo-audio pool.
  const unlockVoices = useCallback(() => {
    if (voicesUnlocked.current) return;
    voicesUnlocked.current = true;

    unlockWebAudio();
  }, []);

  // Web only. iOS grants motion access only from inside a user gesture, so
  // this hangs off the bell's onPress rather than off an effect.
  const enableWebMotion = useCallback(async () => {
    if (stopWebMotion.current) return;

    const res = await startWebMotion((x, y, z, t) => {
      const hit = detector.current.push(x, y, z, t);
      if (hit) strike(hit.velocity);
    });

    if (res.ok) {
      stopWebMotion.current = res.stop;
      setMotionOn(true);
      setError(null);
    } else {
      setError(res.reason);
    }
  }, [strike]);

  useEffect(() => () => {
    if (stopWebMotion.current) stopWebMotion.current();
  }, []);

  // --------------------------------------------------------------- motion --
  useEffect(() => {
    // Web has no usable expo-sensors accelerometer; see src/webMotion.js.
    if (!ready || Platform.OS === 'web') return;
    let sub;
    let alive = true;

    (async () => {
      try {
        const res = await Accelerometer.requestPermissionsAsync();
        if (res && res.granted === false) {
          setError('Motion access is off. Enable it in Settings to ring by swinging, or tap the bell.');
          return;
        }
      } catch {
        // Some platforms do not gate the accelerometer; carry on.
      }
      if (!alive) return;

      Accelerometer.setUpdateInterval(SENSOR_INTERVAL_MS);
      sub = Accelerometer.addListener(({ x, y, z }) => {
        const hit = detector.current.push(x, y, z, Date.now());
        if (hit) strike(hit.velocity);
      });
    })();

    return () => { alive = false; if (sub) sub.remove(); };
  }, [ready, strike]);

  // ----------------------------------------------------------------- view --
  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      <View style={styles.header}>
        <Text style={styles.kicker}>Ring Responsibly</Text>
        <Text style={styles.title}>COWBELL</Text>
      </View>

      <Pressable
        style={({ pressed }) => [styles.bell, pressed && styles.bellPressed]}
        onPress={() => {
          if (Platform.OS === 'web') unlockVoices();
          strike(0.85);
          if (Platform.OS === 'web') enableWebMotion();
        }}
      >
        <View style={[styles.meter, { opacity: level * 0.9 }]} />
        <Text style={styles.count}>{count}</Text>
        <Text style={styles.countLabel}>{count === 1 ? 'RING' : 'RINGS'}</Text>
      </Pressable>

      <View style={styles.footer}>
        {error ? (
          <Text style={styles.error}>{error}</Text>
        ) : !ready ? (
          <Text style={styles.hint}>Loading the bell…</Text>
        ) : Platform.OS === 'web' && !motionOn ? (
          <Text style={styles.hint}>
            Tap the bell once to swing it{'\n'}
            <Text style={styles.hintDim}>the browser has to ask first</Text>
          </Text>
        ) : (
          <Text style={styles.hint}>
            Swing it like you mean it{'\n'}
            <Text style={styles.hintDim}>or tap the bell</Text>
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: MAROON,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 72,
  },
  header: { alignItems: 'center' },
  kicker: {
    color: BONE,
    opacity: 0.5,
    fontSize: 11,
    letterSpacing: 3,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  title: {
    color: BONE,
    fontSize: 46,
    fontWeight: '800',
    letterSpacing: 7,
    marginTop: 8,
  },
  bell: {
    width: 264,
    height: 264,
    borderRadius: 132,
    backgroundColor: MAROON_DEEP,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(245,241,232,0.20)',
    overflow: 'hidden',
  },
  bellPressed: { transform: [{ scale: 0.97 }] },
  meter: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(245,241,232,0.16)',
  },
  count: { color: BONE, fontSize: 76, fontWeight: '800', lineHeight: 82 },
  countLabel: {
    color: BONE,
    opacity: 0.45,
    fontSize: 11,
    letterSpacing: 4,
    fontWeight: '700',
    marginTop: 2,
  },
  footer: { paddingHorizontal: 32, minHeight: 64, justifyContent: 'center' },
  hint: {
    color: BONE,
    opacity: 0.75,
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
  hintDim: { opacity: 0.55, fontSize: 13 },
  error: { color: '#FFD9D9', fontSize: 13, textAlign: 'center', lineHeight: 19 },
});
