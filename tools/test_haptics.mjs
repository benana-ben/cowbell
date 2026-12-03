/**
 * Validate the haptic policy against the rhythm measured from the recording,
 * the same way test_detector.mjs validates the detector.
 *
 * Run:  node tools/test_haptics.mjs
 */
import { HapticPolicy, HAPTIC_DEFAULTS } from '../src/hapticPolicy.js';

let failures = 0;
function check(label, cond, detail) {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  ' + detail : ''}`);
  if (!cond) failures++;
}

console.log('--- a single strike is graded by how hard it was swung ---');
for (const [v, want] of [[0.2, 'light'], [0.6, 'medium'], [0.95, 'heavy']]) {
  const tap = new HapticPolicy().onStrike(v, 1000);
  check(`velocity ${v} -> ${want}`, tap && tap.grade === want && !tap.sharp,
        tap ? `${tap.grade}${tap.sharp ? ' sharp' : ''}` : 'no tap');
}
check('a gentle strike still gets a tap (v1.0 gave it none)',
      new HapticPolicy().onStrike(0.18, 1000) !== null);

console.log('\n--- the clapper double-hit sounds but does not tap twice ---');
{
  const p = new HapticPolicy();
  const first = p.onStrike(0.9, 1000);
  const second = p.onStrike(0.7, 1060);          // measured ~60 ms after
  check('primary strike taps', first !== null);
  check('double-hit 60 ms later is left to the sound', second === null);
  const next = p.onStrike(0.9, 1135);            // the next swing, 135 ms on
  check('the next swing taps again', next !== null);
}

console.log('\n--- sustained ringing at the measured 7.9 strikes/sec ---');
{
  const p = new HapticPolicy();
  const gap = 1000 / 7.9;
  const taps = [];
  for (let i = 0; i < 40; i++) taps.push(p.onStrike(0.95, 1000 + i * gap));
  const fired = taps.filter(Boolean);
  check('every strike in the ring is felt', fired.length === taps.length,
        `${fired.length} of ${taps.length}`);
  check('the strike that starts the ring lands heavy',
        taps[0].grade === 'heavy' && !taps[0].sharp);
  const rest = fired.slice(1);
  check('the rest are sharp, so the tempo reads', rest.every(t => t.sharp));
  check('and none of them is heavy', rest.every(t => t.grade !== 'heavy'),
        [...new Set(rest.map(t => t.grade))].join(', '));
}

console.log('\n--- a ring that stops, then starts again ---');
{
  const p = new HapticPolicy();
  for (let i = 0; i < 10; i++) p.onStrike(0.95, 1000 + i * 127);
  const after = p.onStrike(0.95, 1000 + 10 * 127 + 600);
  check('the first strike after a pause is heavy again',
        after.grade === 'heavy' && !after.sharp);
}

console.log('\n--- taps never land closer than the engine can separate ---');
{
  const p = new HapticPolicy();
  let last = -1e9, minGap = 1e9, t = 0;
  for (let i = 0; i < 2000; i++) {
    t += 20 + Math.random() * 160;
    if (p.onStrike(Math.random(), t)) { minGap = Math.min(minGap, t - last); last = t; }
  }
  check(`minimum gap respects ${HAPTIC_DEFAULTS.minGapMs} ms`,
        minGap >= HAPTIC_DEFAULTS.minGapMs, `${minGap.toFixed(0)} ms`);
}

console.log(`\n${failures === 0 ? 'all checks passed' : failures + ' CHECK(S) FAILED'}`);
process.exit(failures === 0 ? 0 : 1);
