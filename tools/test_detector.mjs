/**
 * Validate the swing detector against the rhythm measured from the real
 * recordings, before any of it touches a phone.
 *
 * Measured from assets/raw/take2.wav (the chosen bell):
 *   7.9 strikes/sec, swing period ~135 ms, clapper double-hit ~60 ms.
 * A full swing cycle produces two strikes, one at each extreme, so the arm
 * oscillates at about 3.7 Hz.
 *
 * We synthesize that motion, feed it through the detector at realistic sensor
 * rates, and check it fires once per reversal with sensible velocities.
 *
 * Run:  node tools/test_detector.mjs
 */
import { SwingDetector } from '../src/swingDetector.js';

const SWING_HZ = 3.7;          // arm oscillation
const EXPECTED_MS = 1000 / (SWING_HZ * 2);   // strike every half cycle, ~135 ms

function simulate({ rateHz, amplitudeG, seconds, jitter = 0 }) {
  const dt = 1000 / rateHz;
  const det = new SwingDetector();
  const fires = [];
  for (let t = 0; t < seconds * 1000; t += dt) {
    const w = 2 * Math.PI * SWING_HZ * (t / 1000);
    // Swing along one axis, gravity on another; add a little noise.
    const swing = amplitudeG * Math.sin(w);
    const n = jitter ? (Math.random() - 0.5) * jitter : 0;
    const r = det.push(swing + n, 1.0 + n * 0.3, n * 0.5, t);
    if (r) fires.push({ t, ...r });
  }
  return fires;
}

function stats(fires) {
  if (fires.length < 2) return { n: fires.length };
  const gaps = [];
  for (let i = 1; i < fires.length; i++) gaps.push(fires[i].t - fires[i - 1].t);
  gaps.sort((a, b) => a - b);
  const vels = fires.map(f => f.velocity).sort((a, b) => a - b);
  return {
    n: fires.length,
    medGap: gaps[Math.floor(gaps.length / 2)],
    minGap: gaps[0],
    maxGap: gaps[gaps.length - 1],
    medVel: vels[Math.floor(vels.length / 2)],
    minVel: vels[0],
    maxVel: vels[vels.length - 1],
  };
}

let failures = 0;
function check(label, cond, detail) {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  ' + detail : ''}`);
  if (!cond) failures++;
}

console.log(`expected strike interval: ${EXPECTED_MS.toFixed(0)} ms ` +
            `(${(1000 / EXPECTED_MS).toFixed(1)} strikes/sec)\n`);

for (const rateHz of [50, 60, 100]) {
  console.log(`--- sensor rate ${rateHz} Hz, hard ringing (1.8g) ---`);
  const f = simulate({ rateHz, amplitudeG: 1.8, seconds: 4, jitter: 0.05 });
  const s = stats(f);
  console.log(`  fired ${s.n} times | gap med ${s.medGap?.toFixed(0)} ms ` +
              `(min ${s.minGap?.toFixed(0)}, max ${s.maxGap?.toFixed(0)}) | ` +
              `vel med ${s.medVel?.toFixed(2)}`);
  check('fires about once per reversal',
        s.medGap > EXPECTED_MS * 0.7 && s.medGap < EXPECTED_MS * 1.3,
        `median ${s.medGap?.toFixed(0)} ms vs expected ${EXPECTED_MS.toFixed(0)}`);
  check('no double-firing inside one swing', s.minGap >= 40, `min gap ${s.minGap?.toFixed(0)} ms`);
}

console.log(`\n--- velocity tracks swing strength (60 Hz) ---`);
const rows = [];
for (const amp of [0.6, 1.0, 1.8, 2.6]) {
  const s = stats(simulate({ rateHz: 60, amplitudeG: amp, seconds: 3 }));
  rows.push({ amp, ...s });
  console.log(`  ${amp.toFixed(1)}g swing -> ${s.n} strikes, median velocity ${s.medVel?.toFixed(2)}`);
}
const vels = rows.filter(r => r.medVel !== undefined).map(r => r.medVel);
check('louder swings produce higher velocity',
      vels.every((v, i) => i === 0 || v >= vels[i - 1] - 0.01),
      vels.map(v => v.toFixed(2)).join(' < '));
check('full-force swing approaches 1.0', vels[vels.length - 1] > 0.85,
      `max ${vels[vels.length - 1]?.toFixed(2)}`);

console.log(`\n--- rest state must be silent ---`);
const still = simulate({ rateHz: 60, amplitudeG: 0.0, seconds: 3, jitter: 0.06 });
check('no strikes while holding still', still.length === 0, `${still.length} false triggers`);

const walk = simulate({ rateHz: 60, amplitudeG: 0.22, seconds: 3, jitter: 0.08 });
check('gentle handling does not trigger', walk.length === 0, `${walk.length} false triggers`);

console.log(`\n${failures === 0 ? 'all checks passed' : failures + ' CHECK(S) FAILED'}`);
process.exit(failures === 0 ? 0 : 1);
