# Southside Boxing

A first-person boxing game controlled by your webcam. A pose-tracking AI (MediaPipe) reads your punches, guard and head movement in the browser. Video never leaves your computer.

## Run

    npm install
    npm run dev      # then open http://localhost:5199
    npm test         # fight rules and punch detection

Browsers only allow the camera on `localhost` or HTTPS, so host the `dist` folder from `npm run build` on an HTTPS site.

## Layout

| File | Job |
| --- | --- |
| `src/tracker.js`, `src/pose.worker.js` | webcam and pose model, in a worker |
| `src/motion.js` | landmarks to punches, guard and head movement |
| `src/fight.js` | rules, damage, rounds, opponent brain |
| `src/rig.js`, `src/boxer.js` | opponent skeleton, IK and animation |
| `src/player.js`, `src/glove.js`, `src/arena.js`, `src/audio.js` | first-person view, gloves, ring, sound |
| `src/dev/` | `?simcam` in dev replaces the webcam with a scripted 3D boxer |

## Credits

Characters: [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) (MIT, licence in `public/models`).
Pose tracking: [MediaPipe](https://developers.google.com/mediapipe) (Apache 2.0). Rendering: [three.js](https://threejs.org) (MIT).
