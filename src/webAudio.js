/**
 * Web Audio path for the browser build.
 *
 * expo-audio on web builds one HTMLAudioElement per voice (new Audio() in
 * AudioModule.web.js). iOS unlocks those elements one at a time and only from
 * inside a user gesture, so a tap unlocks exactly the one voice it happens to
 * play while the other eleven stay blocked. Priming them with play()/pause()
 * does not help: the immediate pause aborts the play request, so iOS never
 * counts it. Instrumenting the phone showed 44 rejections against 32 strikes,
 * i.e. every playback refused.
 *
 * A single AudioContext sidesteps all of it. Unlock it once on the same
 * gesture, then give each strike a fresh BufferSourceNode -- which is how
 * overlapping one-shots are meant to be done anyway, so the voice pool, the
 * decay bookkeeping and the voice stealing all disappear on this path.
 */
import { Asset } from 'expo-asset';

let ctx = null;
let buffers = [];

export function webAudioReady() {
  return !!ctx && buffers.length > 0;
}

/** Decode every sample once. Safe to call before any gesture. */
export async function initWebAudio(modules) {
  if (ctx) return true;

  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return false;
  ctx = new Ctor();

  // Declaring playback is the web counterpart of playsInSilentMode on native.
  // Tested on iOS 2026-08-31: it does NOT defeat the ringer switch -- the page
  // stays silent with the switch on, audioSession set or not. Kept because it
  // is correct per spec, costs nothing, and may matter on other browsers, but
  // do not rely on it. Ringing with the ringer off needs the native build.
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
  } catch {
    // Older Safari has no audioSession at all.
  }

  buffers = await Promise.all(modules.map(async (mod) => {
    const res = await fetch(Asset.fromModule(mod).uri);
    return ctx.decodeAudioData(await res.arrayBuffer());
  }));

  return true;
}

/** Must be called from inside a user gesture. */
export function unlockWebAudio() {
  if (ctx && ctx.state === 'suspended') ctx.resume();
}

/** @returns {boolean} whether a sound was actually started */
export function playWebSample(index, volume) {
  if (!webAudioReady()) return false;
  if (ctx.state === 'suspended') ctx.resume();

  const src = ctx.createBufferSource();
  src.buffer = buffers[index % buffers.length];

  const gain = ctx.createGain();
  gain.gain.value = volume;

  src.connect(gain).connect(ctx.destination);
  src.start();
  return true;
}
