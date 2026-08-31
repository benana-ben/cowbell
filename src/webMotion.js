/**
 * DeviceMotion feed for the web build.
 *
 * expo-sensors ships a web "accelerometer" (ExponentAccelerometer.web.js) that
 * listens to `deviceorientation` and reports tilt angles converted to radians.
 * That is the wrong signal for this app: SwingDetector wants acceleration in g,
 * resting near 1.0 under gravity and spiking at each swing reversal, whereas
 * orientation angles have neither. The module also exposes no addListener, so
 * attaching to it throws before any of that matters.
 *
 * So read the browser API directly. `accelerationIncludingGravity` is the same
 * quantity expo-sensors reports natively, in m/s^2 rather than g, which makes
 * it a drop-in for the detector once scaled. Axis signs differ from the native
 * SDK, but the detector estimates gravity per axis and then takes a magnitude,
 * so a flipped axis changes nothing it looks at.
 *
 * iOS gates this twice: the page must be a secure context, and permission must
 * be requested from inside a user gesture. That is why starting this is wired
 * to the bell's onPress rather than to an effect.
 */

const G = 9.80665;   // m/s^2 per g -- DeviceMotion is SI, expo-sensors is g

export function motionSupported() {
  return typeof window !== 'undefined' &&
    typeof window.DeviceMotionEvent !== 'undefined';
}

function needsPermission() {
  return typeof DeviceMotionEvent.requestPermission === 'function';
}

/**
 * Ask for motion access and start feeding samples.
 *
 * @param {(x:number, y:number, z:number, tMs:number) => void} onSample
 * @returns {Promise<{ok:true, stop:() => void} | {ok:false, reason:string}>}
 */
export async function startWebMotion(onSample) {
  if (!motionSupported()) {
    return { ok: false, reason: 'This browser does not report motion. Tap the bell to ring it.' };
  }

  // Safari exposes DeviceMotionEvent over plain http but never fires it, which
  // reads as a dead sensor rather than a missing prerequisite. Name the cause.
  if (typeof window.isSecureContext === 'boolean' && !window.isSecureContext) {
    return { ok: false, reason: 'Swinging needs an https page. Tap the bell to ring it.' };
  }

  if (needsPermission()) {
    let res;
    try {
      res = await DeviceMotionEvent.requestPermission();
    } catch {
      // Throws when called outside a user gesture.
      return { ok: false, reason: 'Tap the bell to allow motion access.' };
    }
    if (res !== 'granted') {
      return { ok: false, reason: 'Motion access denied. Tap the bell to ring it.' };
    }
  }

  const handler = (e) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    onSample(a.x / G, a.y / G, a.z / G, Date.now());
  };

  window.addEventListener('devicemotion', handler);
  return { ok: true, stop: () => window.removeEventListener('devicemotion', handler) };
}
