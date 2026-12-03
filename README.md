# Cowbell

An iOS app that rings a real Mississippi State cowbell when you swing your phone.

The bell is not synthesized and it is not a stock sample. It is a recording of an
actual cowbell, analyzed and cut into a playable sample set.

## Why it sounds right

The naive version of this app plays one sound when the phone is shaken. That is
not how a bell works. A hand-rung cowbell strikes on **every direction reversal**,
harder swings are **louder**, and the clapper often catches the far wall on the
same swing to produce a **double hit**. All three behaviors are modeled here, and
the numbers behind them were measured rather than guessed.

Measured from the source recording (`assets/raw/take2.wav`):

| Property | Value |
|---|---|
| Fundamental | 681 Hz, with a 619 Hz companion mode |
| Decay to −20 dB | 210 ms |
| Ringing rate | 7.9 strikes/sec |
| Swing period | ~135 ms |
| Clapper double-hit | ~60 ms after the primary strike |

The two close modes at 681 and 619 Hz are what give a real cowbell its warble. A
cowbell shell is not perfectly symmetric, so its bending modes split slightly and
beat against each other. Synthesis tends to miss this; a recording gets it free.

The detector's refractory period is set to 45 ms specifically so the clapper
double-hit survives while a single swing still cannot machine-gun.

## Layout

```
App.js                     UI, audio voice pool, sensor wiring
src/swingDetector.js       Pure swing-detection logic, no framework deps
src/hapticPolicy.js        Which tap each strike gets, no framework deps
src/webMotion.js           DeviceMotion feed for the web build
src/webAudio.js            AudioContext playback for the web build
assets/final/              The four bell samples the app ships
assets/raw/                Extracted audio from the source recordings
assets/bell/               Intermediate cuts from both candidate bells
tools/                     Analysis and sample preparation (Python, stdlib only)
```

`src/swingDetector.js` is deliberately free of React Native imports so it can be
tested under plain Node.

## Tools

All Python, standard library only, no dependencies.

| Script | Does |
|---|---|
| `tools/analyze_raw.py` | Level, clipping, noise floor, onsets, partials, decay |
| `tools/analyze2.py` | Second pass: short-window spectra, gap histogram |
| `tools/cut_samples.py` | Cuts clean single strikes, gated and normalized |
| `tools/ab_bells.py` | Renders two candidate bells side by side |
| `tools/synth_cowbell.py` | Synthesized fallback bell, kept for reference |
| `tools/test_detector.mjs` | Validates the detector against measured rhythm (Node) |
| `tools/test_haptics.mjs` | Validates the haptic policy against the same rhythm (Node) |
| `tools/start.mjs` | Starts the dev server with the LAN address pinned (Node) |

Audio extraction from the source `.MOV` files uses ffmpeg, supplied by the
`imageio-ffmpeg` Python package rather than a system install.

## Expo SDK is pinned to 54, deliberately

**Do not upgrade the SDK without checking the phone first.**

Expo Go supports exactly one SDK version at a time, not a range. Since roughly
SDK 51 it ships supporting only the newest, and which build the App Store serves
you is capped by your iOS version. The target device here reports:

```
Client version 1017756
Supported SDK  54
```

So the project is pinned to SDK 54 to match. `create-expo-app` scaffolds the
newest SDK (57 at time of writing), which will not open on this phone.

To check the device before changing anything: Expo Go, Settings tab, read the
supported SDK. That number is authoritative; guessing costs a full
reinstall cycle each time.

Note that module versioning differs at this SDK: `expo-audio` is `~1.1.1` rather
than tracking the SDK number, which it does from 56 onward.

## Running it

Requires Node. Then:

```bash
npx expo install          # first time
npm start
```

Scan the QR code with the Expo Go app on your iPhone. No Mac, no Xcode, no Apple
Developer account needed for development.

### Use `npm start`, not `npx expo start`

`npm start` runs `tools/start.mjs`, which resolves this machine's real LAN
address and pins `REACT_NATIVE_PACKAGER_HOSTNAME` to it before handing off to
Expo. That is not decoration. Expo otherwise picks the address for the QR code
by taking the first non-internal IPv4 Node reports, and this machine carries
four disconnected adapters holding `169.254.x.x` link-local addresses:

```
Ethernet 3                     169.254.189.107   Disconnected   metric 5
Wi-Fi 2                        169.254.174.144   Disconnected   metric 25
Wi-Fi 4                        169.254.37.28     Disconnected   metric 25
Bluetooth Network Connection   169.254.131.44    Disconnected   metric 65
Wi-Fi                          192.168.1.166     Connected      metric 30
```

Windows ranks `Ethernet 3` ahead of the Wi-Fi that actually carries traffic.
When one of the link-local addresses wins, the QR encodes a host the phone can
never reach and the scan hangs until it times out. Which adapter is enumerated
varies between runs, so this fails intermittently -- it once failed four
attempts in a row and then worked on the fifth, with nothing changed.

The address is resolved at each start rather than hardcoded, so it survives
DHCP lease changes and moving between networks. `--tunnel` and `--localhost`
are passed through untouched.

If a scan ever hangs, read the address the server prints before blaming the
app. A `169.254.x.x` host means Wi-Fi is down, not that the code broke.

Test the detector without a phone:

```bash
node tools/test_detector.mjs
```

Rebuild the sample set from the source recordings:

```bash
python tools/cut_samples.py
```

## The web build

The app can also run as a plain web page: no Expo Go, no dev server on the
laptop, no Apple Developer account, nothing to reinstall every 90 days. Build
it and serve the result anywhere static:

```bash
npx expo export --platform web    # writes dist/
```

Open it in Safari and use Add to Home Screen; it gets an icon and runs
full-screen. This is the only untethered option that costs nothing. TestFlight
is not an alternative to it -- TestFlight *is* the paid Developer Program.

**It has to be served over https.** iOS reports motion only in a secure
context, so a plain http page will render and ring on tap but never respond to
a swing. For testing on a phone against a laptop, a self-signed certificate is
enough; Safari will warn once and let you through.

**The first tap does two jobs.** iOS grants motion access and resumes a
suspended AudioContext only from inside a user gesture, so neither the sensor
nor the sound can start on their own. The hint text asks for that tap, and the
bell doubles as the gesture.

### Neither expo-sensors nor expo-audio works here

Both needed replacing on web, for unrelated reasons. This is not a matter of
taste, so do not "simplify" either one back to the SDK module.

`expo-sensors` ships a web accelerometer that listens to `deviceorientation`
and reports tilt angles converted to radians. That signal has neither the
gravity magnitude nor the reversal spikes `SwingDetector` looks for, and the
module exposes no `addListener`, so attaching to it throws before any of that
matters. `src/webMotion.js` reads `DeviceMotionEvent` directly instead;
`accelerationIncludingGravity` divided by 9.80665 converts m/s^2 into the g
units the detector already expects, which leaves the detector and its
thresholds untouched.

`expo-audio` builds one `HTMLAudioElement` per voice. iOS unlocks those
individually and only inside a user gesture, so a tap unlocks exactly the one
voice it happens to play while the other eleven stay blocked -- and blocked
playback surfaces as an unhandled rejection rather than a thrown error, so it
fails silently. Priming them with `play()`/`pause()` does not help either: the
immediate pause aborts the play request. Instrumenting the phone showed 44
rejections against 32 strikes, every playback refused. `src/webAudio.js` uses a
single `AudioContext` with a fresh `BufferSourceNode` per strike, which has no
per-element unlock at all and makes the voice pool, the voice stealing and the
decay bookkeeping unnecessary on this path.

Native is unaffected by all of this and still uses `expo-sensors` and the
`expo-audio` player pool.

## Provenance

Every sample the app ships traces back through `tools/` to a recording of the
actual bell. `assets/raw/take2.wav` is the source of record and is committed.

The original `.MOV` recordings the audio came from are kept on disk but are
deliberately **not** in git history, since they are 17 MB and `assets/raw/`
already holds a lossless extraction of their audio. If those files matter to
you, back them up separately. To regenerate `assets/raw/` from them:

```bash
python -c "import imageio_ffmpeg,subprocess;ff=imageio_ffmpeg.get_ffmpeg_exe();\
subprocess.run([ff,'-y','-i','assets/IMG_9190.MOV','-map','0:a:0','-vn','-ac','1',\
'-ar','48000','-c:a','pcm_s16le','assets/raw/take2.wav'])"
```

## Haptics

Every strike taps, and the tap follows the swing. `src/hapticPolicy.js` grades
each strike light, medium, or heavy by its velocity. v1.0 gave one Heavy impact
above 0.75 velocity and nothing below it.

Two limits of the Taptic Engine shape the policy:

- Two impacts 60 ms apart do not feel like two. The clapper double-hit still
  sounds, but its second tap is dropped (anything inside 85 ms of the last tap).
- A Heavy impact outlasts the 127 ms between strikes at the measured 7.9
  strikes/sec, so a train of them blurs into a buzz. Once strikes are closer than
  170 ms the tap steps down a grade and plays as Rigid, the shortest style, so
  the hand feels the tempo. The strike that starts a ring still lands Heavy.

The thresholds are in `HAPTIC_DEFAULTS` and were chosen from the measurements,
not yet tuned by feel on the phone. `node tools/test_haptics.mjs` checks the
policy without one.

The web build has no haptics on iOS. Safari does not implement vibration.

### Still wanted: continuous haptics

Five fixed impact styles is as far as `expo-haptics` and Expo Go reach.
Intensity and sharpness as continuous values means iOS Core Haptics, which
needs a development build and so an Apple Developer account. The policy already
returns a 0..1 intensity beside each grade, which is the input that build would
take.

## Known gaps

- **No velocity layers yet.** The cleanest cuts come from the end of the take,
  where the bell was allowed to decay untouched, so they are all moderate-force
  strikes. Volume currently scales a moderate strike rather than switching to a
  genuinely harder one. Fixing it needs a second recording: six to eight single
  rings, hard to soft, each allowed to die completely.
- **Detector thresholds are calibrated against synthetic motion** matching the
  measured rhythm, not against real accelerometer traces. They will likely want
  adjusting on a real phone.
- **The web build will not ring with the ringer switch on silent.** Tested on
  iOS, 2026-08-31. `src/webAudio.js` sets `navigator.audioSession.type` to
  `playback`, the web counterpart of `playsInSilentMode`, and iOS ignores it:
  the page stays silent. This is the one thing the native build does that the
  web build cannot, and it is not a small thing for an app meant to be rung at
  a game. Ringer on, it works everywhere.
- **Haptics do not fire on web.** iOS Safari has no vibration API, so the heavy
  impact on a hard swing is native-only.
