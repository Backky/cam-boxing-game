# Southside Boxing

A first-person boxing game controlled by your webcam. A pose-tracking AI (MediaPipe) reads your punches, guard and head movement in the browser. Video never leaves your computer.

## Run

    npm install
    npm run dev      # then open http://localhost:5199
    npm test         # fight rules and punch detection

Browsers only allow the camera on `localhost` or HTTPS, so host the `dist` folder from `npm run build` on an HTTPS site.

## Modes

- **Fight with camera**: the first time, a short setup measures your shoulders, reach and punches. After that, stand the way you box. Side-on is fine.
- **Empty ring**: no opponent. A mirror figure copies your body and each recognised punch is named. The line at the top shows stance, dodge, guard and how far each arm is stretched. Press T for first person.
- **Keyboard**: J K straights, U I hooks, N M uppercuts, Shift for body, arrows to dodge, Space to block.

## Tracking

Works best with your head to waist in the picture and light in front of you. The game checks light, distance, framing and camera speed while you play and says so if something is wrong. Leave the picture for a few seconds and it measures your stance again when you return.

`npm test` replays recorded tracking of a simulated figure (`test/recordings`): a close laptop webcam, dim light, left and right stances, overhands. It fails if detection gets worse.

## Layout

| File | Job |
| --- | --- |
| `src/tracker.js`, `src/pose.worker.js` | webcam and pose model, in a worker |
| `src/motion.js` | landmarks to punches, guard and head movement |
| `src/filter.js`, `src/arms.js`, `src/camcheck.js` | landmark smoothing, arms in 3D from a close webcam, automatic camera checks |
| `src/setup.js`, `src/mirror.js` | guided camera setup, empty ring figure |
| `src/blood.js` | blood, bruises and dents on skin, blood on the view |
| `src/fight.js` | rules, damage, rounds, opponent brain |
| `src/rig.js`, `src/boxer.js` | opponent skeleton, IK and animation |
| `src/player.js`, `src/glove.js`, `src/arena.js`, `src/audio.js` | first-person view and glove contact, gloves, ring, sound |
| `src/dev/` | `?simcam` in dev replaces the webcam with a scripted 3D boxer |

## Credits

Characters: [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) (MIT, licence in `public/models`).
Pose tracking: [MediaPipe](https://developers.google.com/mediapipe) (Apache 2.0). Rendering: [three.js](https://threejs.org) (MIT).
