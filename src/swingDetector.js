/**
 * Swing detection for a hand-rung cowbell.
 *
 * The naive version of this app plays one sound when the phone is "shaken".
 * A real bell does not work that way: it rings on every direction reversal,
 * and how hard you swing sets how loud it is. So this detects individual
 * swing peaks rather than a shake gesture.
 *
 * Signal
 * ------
 * Estimate the gravity vector by low-passing each axis independently, then
 * take the magnitude of what is left. That residual is true dynamic
 * acceleration: ~0 when the phone is still in any orientation, and peaking at
 * each swing reversal where the arm decelerates and turns over.
 *
 * An earlier version high-passed the scalar magnitude instead. That is subtly
 * wrong and the test caught it: mid-swing the phone is moving at roughly
 * constant velocity, so its acceleration magnitude falls back to ~1g, which
 * reads as a dip below the running mean and then, after abs(), as a peak. The
 * result was four detections per swing cycle instead of two. Removing gravity
 * per axis makes mid-swing genuinely near zero, so only the reversals survive.
 *
 * The low-pass time constant is derived from the actual sample interval rather
 * than being a fixed coefficient, so behavior does not change with sensor rate.
 * It is deliberately slow (0.8 s) relative to the ~270 ms swing cycle: fast
 * enough to follow the phone being reoriented, too slow to follow the swing
 * itself and flatten the very peaks we are looking for.
 *
 * Timings are calibrated against the real recording, not guessed:
 *   - measured ringing rate 7.9 strikes/sec
 *   - swing period ~135 ms, so the arm oscillates at ~3.7 Hz
 *   - clapper double-hit ~60 ms after the primary strike
 * The 45 ms refractory is short enough to let that double-hit through and long
 * enough that one swing cannot machine-gun.
 */

export const DEFAULTS = {
  gravityTauMs: 800,    // gravity tracker; must be slow vs. the swing cycle
  triggerG: 0.42,       // dynamic g needed to count as a swing
  turnoverRatio: 0.62,  // fire once the peak falls to this fraction
  refractoryMs: 45,     // measured floor between real strikes
  maxG: 2.6,            // dynamic g treated as a full-force swing
  minVelocity: 0.18,    // floor so a gentle swing is still audible
};

export class SwingDetector {
  constructor(opts = {}) {
    this.cfg = { ...DEFAULTS, ...opts };
    this.reset();
  }

  reset() {
    this.gx = this.gy = this.gz = null;  // per-axis gravity estimate
    this.peak = 0;
    this.inSwing = false;
    this.lastFire = -1e9;
    this.lastT = null;
    this.samples = 0;
  }

  /**
   * Feed one accelerometer reading.
   * @param {number} x,y,z  acceleration in g (expo-sensors units)
   * @param {number} tMs    timestamp in ms
   * @returns {null | {velocity:number, peakG:number, dtMs:number}}
   */
  push(x, y, z, tMs) {
    // Seed the gravity estimate from the first reading so it does not have to
    // climb from zero and emit a spurious strike on startup.
    if (this.gx === null) {
      this.gx = x; this.gy = y; this.gz = z;
      this.lastT = tMs;
      return null;
    }

    const dt = Math.max(1, Math.min(200, tMs - this.lastT));
    this.lastT = tMs;

    // Sample-rate independent smoothing coefficient.
    const a = Math.exp(-dt / this.cfg.gravityTauMs);
    this.gx = a * this.gx + (1 - a) * x;
    this.gy = a * this.gy + (1 - a) * y;
    this.gz = a * this.gz + (1 - a) * z;

    const rx = x - this.gx, ry = y - this.gy, rz = z - this.gz;
    const dyn = Math.sqrt(rx * rx + ry * ry + rz * rz);

    // Let the estimate settle before trusting anything.
    if (++this.samples < 8) return null;

    if (!this.inSwing) {
      if (dyn > this.cfg.triggerG) {
        this.inSwing = true;
        this.peak = dyn;
      }
      return null;
    }

    if (dyn > this.peak) {
      this.peak = dyn;
      return null;
    }

    // Turned over. Firing here rather than on the threshold crossing means the
    // peak is already known, which is what gives us velocity.
    if (dyn < this.peak * this.cfg.turnoverRatio) {
      const dtFire = tMs - this.lastFire;
      const peakG = this.peak;
      this.inSwing = false;
      this.peak = 0;

      if (dtFire < this.cfg.refractoryMs) return null;
      this.lastFire = tMs;

      const span = Math.max(0.001, this.cfg.maxG - this.cfg.triggerG);
      const norm = Math.min(1, Math.max(0, (peakG - this.cfg.triggerG) / span));
      // Perceptual curve: linear amplitude feels too quiet at the low end.
      const velocity = this.cfg.minVelocity +
        (1 - this.cfg.minVelocity) * Math.pow(norm, 0.65);

      return { velocity, peakG, dtMs: dtFire };
    }

    return null;
  }
}
