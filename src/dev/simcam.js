// Dev only (?simcam): stands in for a webcam by filming a scripted 3D boxer, so the real
// pose model, punch detection and fight can be tested end to end without a person.
const { THREE, loadRig, Boxer } = window.__game;
const canvas = document.createElement('canvas');
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
r.setSize(640, 480, false);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#8d9499');
scene.add(new THREE.HemisphereLight('#ffffff', '#777777', 2.4));
const sun = new THREE.DirectionalLight('#ffffff', 2); sun.position.set(1, 2, 3); scene.add(sun);
const cam = new THREE.PerspectiveCamera(38, 4 / 3, 0.05, 20);
cam.position.set(0, 1.5, 2.1); cam.lookAt(0, 1.34, 0);
const rig = await loadRig('04', '#8a5a44');
const actor = new Boxer(rig);
scene.add(rig.root);

const idle = () => ({ state: 'idle', t: 0, move: null, react: null });
let act = idle(), script = null, fps = 30;
const aim = new THREE.Vector3(0, 1.5, 1.25);
let last = performance.now(), stream;

function draw() {
  const now = performance.now();
  advance(Math.min(0.05, (now - last) / 1000));
  last = now;
}

// The real player has no gloves on, so show the model bare, closed fists.
function bareFists() {
  rig.gloves.L.visible = rig.gloves.R.visible = false;
  for (const [name, b] of Object.entries(rig.bones)) {
    if (/^[LR]_Hand$/.test(name)) b.scale.setScalar(1);
    if (/^[LR]_Finger[1-4]/.test(name)) b.rotateZ(window.__curl ?? 1.35);
  }
}

function advance(dt) {
  act.t += dt;
  if (act.react) act.react.t += dt;
  const m = act.move;
  if (act.state === 'windup' && act.t > act.windup) { act.state = 'strike'; act.t = 0; }
  else if (act.state === 'strike' && act.t > m.strike) { act.state = 'recover'; act.t = 0; }
  else if (act.state === 'recover' && act.t > m.recover) act = idle();
  aim.z = m?.kind === 'straight' ? 1.25 : 1.05;
  actor.update(dt, act, aim);
  if (script) { // keyframed movement: hands, crouch (m), pitch and yaw (radians)
    script.t += dt;
    const k = script.keys, i = Math.max(0, k.findLastIndex((q) => q.t <= script.t)), a = k[i], b = k[Math.min(i + 1, k.length - 1)];
    const u = b === a ? 1 : (script.t - a.t) / (b.t - a.t), mix = (x = 0, y = 0) => x + (y - x) * u, p = actor.pose;
    p.lh.set(...a.L.map((v, n) => mix(v, b.L[n]))); p.rh.set(...a.R.map((v, n) => mix(v, b.R[n])));
    p.pelvis.set(0, 0.85 - mix(a.crouch, b.crouch), 0); p.pitch = 0.1 + mix(a.pitch, b.pitch); p.yaw = mix(a.yaw, b.yaw); p.hipYaw = p.yaw / 2;
    p.pelvis.x = mix(a.x, b.x); p.roll = mix(a.roll, b.roll); p.headRoll = p.roll * 0.4; // roll leans the body, x steps sideways
    rig.solve(p);
  } else if (window.__sim?.hands) { // fixed hand positions, in the boxer's own metres
    const { L, R } = window.__sim.hands, p = actor.pose;
    p.yaw = p.hipYaw = 0; p.lh.set(...L); p.rh.set(...R); rig.solve(p);
  }
  bareFists();
  r.render(scene, cam);
  stream?.getVideoTracks()[0].requestFrame?.();
}
const timer = setInterval(draw, 33);

navigator.mediaDevices.getUserMedia = async () => (stream = canvas.captureStream(30));
// Deterministic mode: every 1/30 s step goes through the real pose worker, however slowly the page is running.
let clock = 0;
async function manual(model) {
  const g = window.__game, tr = g.tracker;
  clearInterval(timer);
  g.renderer.setAnimationLoop(null);
  tr.pump = () => {};
  clock = performance.now() + 1000;
  performance.now = () => clock;
  if (!tr.stream) await navigator.mediaDevices.getUserMedia();
  tr.running = true;
  if (!tr.worker) await tr.startWorker(model);
  tr.onPose = tr.onPose ?? g.onPose;
}
// What a real webcam does to the picture: smear during the exposure, dim light and grain.
let look = null;
const film = document.createElement('canvas'); film.width = 640; film.height = 480;
const fx = film.getContext('2d', { willReadFrequently: false });
const grain = document.createElement('canvas'); grain.width = 700; grain.height = 540;
{ const g = grain.getContext('2d'), d = g.createImageData(700, 540); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() * 255; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); }
function expose(dt) {
  if (!look) { advance(dt); return canvas; }
  const n = 5, open = look.exposure ?? 0.7; // the shutter is open for the last part of the frame
  advance(dt * (1 - open));
  for (let i = 0; i < n; i++) { advance(dt * open / n); fx.globalAlpha = 1 / (i + 1); fx.drawImage(canvas, 0, 0); }
  fx.globalAlpha = 1;
  if (look.light < 1) { fx.fillStyle = `rgba(0,0,0,${1 - look.light})`; fx.fillRect(0, 0, 640, 480); }
  if (look.grain) { fx.globalAlpha = look.grain; fx.globalCompositeOperation = 'overlay'; fx.drawImage(grain, -Math.random() * 60, -Math.random() * 60); fx.globalAlpha = 1; fx.globalCompositeOperation = 'source-over'; }
  return film;
}
async function step(n = 1, each) {
  const g = window.__game, tr = g.tracker;
  for (let i = 0; i < n; i++) {
    clock += 1000 / fps;
    const frame = await createImageBitmap(expose(1 / fps));
    const t = clock;
    const done = new Promise((res) => { const cb = tr.onPose; tr.onPose = (d) => { tr.onPose = cb; cb(d); res(d); }; });
    tr.worker.postMessage({ frame, t }, [frame]);
    const d = await done;
    g.tick(clock);
    each?.(d, i);
  }
}
const banner = document.createElement('p');
banner.textContent = 'Test mode: a simulated figure is replacing the camera';
banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:98;background:#f0b13c;color:#000;text-align:center;font-weight:600';
document.body.append(banner);
window.__sim = {
  manual, step,
  play(keys) { script = keys && { t: 0, keys }; },
  setFps(v) { fps = v; },
  fps: () => fps,
  webcam(v) { look = v; }, // { light, grain, exposure } or null for a perfect picture
  /** Where the figure's joints really are in the picture, to compare with what tracking says. */
  truth() {
    const at = (b) => { const v = rig.bones[b].getWorldPosition(new THREE.Vector3()).project(cam); return [v.x / 2 + 0.5, 0.5 - v.y / 2]; };
    return [at('L_Hand'), at('R_Hand'), at('Head')];
  },
  /** Real joint positions in metres, relative to the middle of the shoulders: x to the player's right, y up, z towards the camera. */
  joints() {
    const at = (b) => rig.bones[b].getWorldPosition(new THREE.Vector3()), L = at('L_UpperArm'), R = at('R_UpperArm'), mid = L.clone().add(R).multiplyScalar(0.5);
    return [L, at('L_Forearm'), at('L_Hand'), R, at('R_Forearm'), at('R_Hand')].flatMap((v) => { v.sub(mid); return [-v.x, v.y, v.z]; });
  },
  /** A laptop webcam: wide lens, low, close. */
  lens({ fov = 38, y = 1.5, z = 2.6, look = 1.34 } = {}) { cam.fov = fov; cam.position.set(0, y, z); cam.lookAt(0, look, 0); cam.updateProjectionMatrix(); },
  phase(t) { actor.time = t; },
  distance(z) { cam.position.z = z; }, // move the camera to imitate the player stepping back
  canvas, actor,
  punch(move) { act = { state: 'windup', t: 0, move, windup: 0.25, react: null }; },
  slip(dir) { act = { ...idle(), react: { kind: 'slip', dir, t: 0 } }; },
  idle() { act = idle(); },
};
