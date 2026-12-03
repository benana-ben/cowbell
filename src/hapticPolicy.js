/**
 * Which haptic, if any, a strike should get.
 *
 * v1.0 buzzed on hard swings only: one Heavy impact above 0.75 velocity and
 * nothing below it, so a gentle ring felt dead and a hard one felt the same as
 * every other hard one. A bell in the hand is not binary. Every strike kicks
 * back, and how hard it kicks follows how hard it was swung.
 *
 * So every strike is graded here, and the grade follows velocity.
 *
 * Two limits shape the rest, and both are about the Taptic Engine, not taste:
 *
 *   - It cannot render two impacts 60 ms apart as two impacts. The clapper
 *     double-hit is audible and should stay audible, but the second tap would
 *     smear into the first, so a strike that close to the last haptic is left
 *     to the sound alone.
 *
 *   - Sustained ringing runs at the measured 7.9 strikes/sec. A Heavy impact
 *     takes longer to play out than the 127 ms between those strikes, so a
 *     train of them blurs into one buzz and the rhythm is lost. Once the ring
 *     is fast, each tap is stepped down a grade and plays as a sharp tick, so
 *     the hand feels the tempo. A full-force swing still lands as Heavy on the
 *     strike that starts a ring, which is the one that matters.
 *
 * Pure logic, no React Native imports, so it runs under plain Node the same way
 * swingDetector.js does. App.js maps the grade it returns onto expo-haptics.
 *
 * This is as far as Expo Go goes: five fixed impact styles. Intensity and
 * sharpness as continuous values need Core Haptics, which needs a development
 * build. The grade this returns, and the 0..1 intensity beside it, are the
 * inputs that build would take, so the policy carries over unchanged.
 */

export const HAPTIC_DEFAULTS = {
  minGapMs: 85,        // below this the engine smears two taps into one
  fastRingMs: 170,     // strikes closer than this are a sustained ring
  lightBelow: 0.45,    // velocity grades
  heavyFrom: 0.78,
};

export const GRADES = ['light', 'medium', 'heavy'];

export class HapticPolicy {
  constructor(opts = {}) {
    this.cfg = { ...HAPTIC_DEFAULTS, ...opts };
    this.reset();
  }

  reset() {
    this.lastHapticMs = -1e9;
    this.lastStrikeMs = -1e9;
  }

  /**
   * @param {number} velocity  0..1, as SwingDetector reports it
   * @param {number} tMs       time of the strike in ms
   * @returns {null | {grade:'light'|'medium'|'heavy', sharp:boolean,
   *                   intensity:number}}
   *   null when the strike should sound without a tap.
   */
  onStrike(velocity, tMs) {
    const sinceStrike = tMs - this.lastStrikeMs;
    const sinceHaptic = tMs - this.lastHapticMs;
    this.lastStrikeMs = tMs;

    if (sinceHaptic < this.cfg.minGapMs) return null;
    this.lastHapticMs = tMs;

    const v = Math.min(1, Math.max(0, velocity));
    let level = v < this.cfg.lightBelow ? 0 : v < this.cfg.heavyFrom ? 1 : 2;

    // Mid-ring, step down a grade and sharpen, so the taps stay separate.
    const sharp = sinceStrike < this.cfg.fastRingMs;
    if (sharp && level > 0) level -= 1;

    return { grade: GRADES[level], sharp, intensity: v };
  }
}
