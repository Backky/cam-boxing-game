import * as THREE from 'three';
import { createArena } from './arena.js';
import { loadRig } from './rig.js';
import { Boxer } from './boxer.js';
import { PlayerView, HOME } from './player.js';
import { Fight, LEVELS } from './fight.js';
import { MotionReader } from './motion.js';
import { Tracker } from './tracker.js';
import { BloodView } from './blood.js';
import { Mirror, mirrorCamera } from './mirror.js';
import { Setup, loadProfile, saveProfile, PUNCHES } from './setup.js';
import { CameraCheck, TIPS } from './camcheck.js';
import { Sound } from './audio.js';

const $ = (id) => document.getElementById(id);
const FIGHTERS = [
  { id: '01', name: 'Viktor Hale', note: 'Old-school brawler', glove: '#1c4fa3' },
  { id: '04', name: 'Danny Cruz', note: 'Gym regular', glove: '#17191f' },
  { id: '03', name: 'Malik Reyes', note: 'Quick feet', glove: '#c98a12' },
  { id: '02', name: 'Tom Brandt', note: 'Heavy hands', glove: '#1d6b45' },
];
const MOVE_NAME = { jab: 'Jab', cross: 'Cross', leadHook: 'Hook', rearHook: 'Hook', uppercut: 'Uppercut', bodyHook: 'Body hook' };

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
const camera = new THREE.PerspectiveCamera(62, 1, 0.03, 40);
const arena = createArena(renderer);
const view = new PlayerView(arena.scene, camera);
const sound = new Sound();
const blood = new BloodView($('blood'));
const reader = new MotionReader();
const tracker = new Tracker($('video'));
const check = new CameraCheck();

let boxer, rigId, fight, screen = 'menu', useCamera = false, slow = 0, lastPose = 0, pixelRatio = Math.min(devicePixelRatio, 1.75);
const rigs = new Map();
let startedAt = 0, practice = false, mirror = null, mirrored = true, setup = null, profile = loadProfile();
reader.profile = profile; reader.sensitivity = profile?.sensitivity ?? 1;

function resize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = innerWidth < innerHeight ? 78 : 62;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

/** Shrinks a panel that is still taller than the window (long message, very low window), so nothing ever scrolls or is cut off. */
function fit() {
  for (const id of ['menu', 'ready', 'result']) {
    const el = $(id);
    if (!el.offsetParent && getComputedStyle(el).display === 'none') continue;
    el.style.zoom = 1;
    const need = id === 'menu' ? [...el.children].reduce((h, c) => { const m = getComputedStyle(c); return h + (c.offsetHeight ? c.offsetHeight + parseFloat(m.marginTop) + parseFloat(m.marginBottom) : 0); }, 24) : el.offsetHeight + 16;
    if (need > innerHeight) el.style.zoom = innerHeight / need;
  }
}
addEventListener('resize', fit);
const refit = new MutationObserver(fit);
for (const id of ['menu', 'ready', 'result']) refit.observe($(id), { childList: true, subtree: true, characterData: true });
refit.observe(document.body, { attributes: true, attributeFilter: ['data-screen', 'class'] });

/* ---------- menu ---------- */
const radio = (group, value, title, note, checked) => {
  const l = document.createElement('label'), i = document.createElement('input'), s = document.createElement('span');
  Object.assign(i, { type: 'radio', name: group, value, checked });
  s.textContent = title;
  if (note) { const n = document.createElement('small'); n.textContent = note; s.append(n); }
  l.append(i, s);
  return l;
};
FIGHTERS.forEach((f, i) => $('fighters').append(radio('fighter', f.id, f.name, f.note, i === 0)));
Object.entries(LEVELS).forEach(([k, v]) => $('levels').append(radio('level', k, v.label, '', k === 'medium')));
const picked = (g) => document.querySelector(`input[name=${g}]:checked`).value;
$('fighters').addEventListener('change', () => showFighter(picked('fighter')).catch(showError));

function show(name) { screen = name; document.body.dataset.screen = name; view.setVisible(name === 'fight' || name === 'ready'); }
function showError(e) { console.error(e); $('error').textContent = e.message ?? String(e); }

async function showFighter(id) {
  rigId = id;
  if (!rigs.has(id)) rigs.set(id, loadRig(id, FIGHTERS.find((f) => f.id === id).glove));
  const rig = await rigs.get(id).catch((e) => { rigs.delete(id); throw new Error(`Could not load this fighter: ${e.message ?? 'network error'}`); });
  if (rigId !== id) return;
  if (boxer) arena.scene.remove(boxer.rig.root);
  boxer = new Boxer(rig);
  arena.scene.add(rig.root);
}

async function begin(camera, empty = false) {
  practice = empty;
  $('error').textContent = '';
  sound.start();
  useCamera = camera;
  document.body.classList.toggle('camera', camera);
  const buttons = [$('start'), $('keys'), $('ring')];
  buttons.forEach((b) => { b.disabled = true; });
  try {
    await showFighter(picked('fighter'));
    if (practice) mirror ??= new Mirror(await loadRig(rigId === '03' ? '04' : '03', '#b3161c'));
    if (!camera) { reader.state = keyState(); startFight(); return; }
    $('start').textContent = 'Starting camera\u2026';
    if (!tracker.running) { await tracker.start(onPose); startedAt = performance.now(); }
    calibrate();
  } catch (e) {
    const why = { NotAllowedError: `This browser is blocking the camera. In Chrome or Edge, open ${location.origin} and choose Allow. If you already blocked it, click the icon left of the address and turn Camera on.`, NotFoundError: 'No camera was found. Plug one in, or use the keyboard.', NotReadableError: 'Another app is using the camera. Close it and try again.' };
    showError(why[e.name] ? new Error(why[e.name]) : e);
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
    $('start').textContent = 'Fight with camera';
  }
}

function calibrate() {
  fight = null; setup = null;
  document.body.classList.remove('guided');
  reader.beginCalibration();
  show('ready');
}

/** Stance measured (and setup done, the first time): into the ring. */
function enter() {
  setup = null; document.body.classList.remove('guided');
  if (practice) startPractice(); else startFight();
}

function startPractice() {
  fight = null; view.reset(); blood.clear(); big('');
  arena.scene.add(mirror.rig.root);
  setMirrored(mirrored);
  show('practice');
  call('Move around, throw punches, block');
}
function setMirrored(v) {
  mirrored = v;
  $('viewToggle').textContent = v ? 'First-person view (T)' : 'Mirror view (T)';
}

function startFight() {
  fight = new Fight(picked('level'));
  if (import.meta.env.DEV) window.__game.fight = fight;
  boxer = new Boxer(boxer.rig);
  $('oppName').textContent = FIGHTERS.find((f) => f.id === rigId).name;
  boxer.rig.flesh.clear(); view.reset();
  $('call').className = ''; blood.clear(); $('big').textContent = '';
  show('fight');
}

function quit() { fight = null; setup = null; practice = false; document.body.classList.remove('guided'); if (mirror) arena.scene.remove(mirror.rig.root); tracker.stop(); $('big').textContent = ''; show('menu'); }
$('start').onclick = () => begin(true);
$('keys').onclick = () => begin(false);
$('ring').onclick = () => begin(true, true);
$('viewToggle').onclick = () => setMirrored(!mirrored);
$('skip').onclick = () => { if (setup) finishSetup(); };
function showSensitivity() { $('sens').value = Math.round(reader.sensitivity * 100); $('sensOut').textContent = `${$('sens').value}%`; }
$('sens').oninput = () => {
  reader.sensitivity = $('sens').value / 100;
  showSensitivity();
  if (profile) { profile.sensitivity = reader.sensitivity; saveProfile(profile); }
};
$('redo').onclick = () => { profile = reader.profile = null; reader.sensitivity = 1; showSensitivity(); $('redo').textContent = 'Setup will run next time'; $('redo').disabled = true; };
showSensitivity();
function finishSetup() {
  profile = reader.profile = setup.result; reader.sensitivity = profile.sensitivity;
  saveProfile(profile); showSensitivity();
  $('redo').textContent = 'Redo camera setup'; $('redo').disabled = false;
  enter();
}
$('again').onclick = () => (useCamera ? calibrate() : startFight());
$('back').onclick = quit;
$('quit').onclick = quit;
$('recenter').onclick = () => { if (useCamera) reader.beginCalibration(); };
let showCam = true;
$('camToggle').onclick = () => { showCam = !showCam; $('camToggle').textContent = showCam ? 'Hide camera (V)' : 'Show camera (V)'; };
$('mute').onclick = () => { sound.setMuted(!sound.mute); $('mute').textContent = sound.mute ? 'Unmute (M)' : 'Mute (M)'; };

/* ---------- input ---------- */
function throwPunch(p) {
  if (screen === 'practice') { sound.whoosh(); call(`${p.hand === 'L' ? 'Left' : 'Right'} ${p.target === 'body' ? 'body ' : ''}${kindName(p).toLowerCase()}`); return; }
  if (!fight || screen !== 'fight') return;
  fight.playerPunch(p);
}

function onPose(data) {
  const punches = reader.update(data);
  if (setup) { setup.sample(Math.min(0.1, (performance.now() - lastPose) / 1000)); setup.punches(punches); }
  lastPose = performance.now();
  drawSkeleton(data.image);
  check.light = tracker.light;
  check.update({ image: data.image, unit: reader.neutral ? reader.neutral.shoulders * reader.scale * data.h / data.w : reader.m ? reader.m.shoulders * data.h / data.w : 0.2, fps: tracker.stats.fps > 1 && performance.now() - startedAt > 6000 ? tracker.stats.fps : 0 }, lastPose);
  if (window.__game) window.__game.log.push(...punches.map((p) => ({ ...p, t: data.t })));
  punches.forEach(throwPunch);
}

const LINKS = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [7, 8]];
function drawSkeleton(lm) {
  const c = $('skeleton'), v = $('video'), x = c.getContext('2d');
  if (c.width !== v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; }
  x.clearRect(0, 0, c.width, c.height);
  if (!lm) return;
  x.lineWidth = c.width / 110; x.lineCap = 'round'; x.strokeStyle = reader.state.guard ? '#f0b13c' : '#f1ede4';
  for (const [a, b] of LINKS) {
    if (Math.min(lm[a].visibility ?? 1, lm[b].visibility ?? 1) < 0.4) continue;
    x.beginPath(); x.moveTo(lm[a].x * c.width, lm[a].y * c.height); x.lineTo(lm[b].x * c.width, lm[b].y * c.height); x.stroke();
  }
}

const held = new Set();
function keyState() { return { tracked: true, head: { x: 0, duck: 0, back: 0, roll: 0 }, guard: false, hands: { L: null, R: null } }; }
const PUNCH_KEYS = { KeyJ: ['L', 'straight'], KeyK: ['R', 'straight'], KeyU: ['L', 'hook'], KeyI: ['R', 'hook'], KeyN: ['L', 'uppercut'], KeyM: ['R', 'uppercut'] };
addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || screen === 'menu') return;
  if (e.code === 'Escape') quit();
  if (e.code === 'KeyC') $('recenter').click();
  if (useCamera) { if (e.code === 'KeyM') $('mute').click(); if (e.code === 'KeyV') $('camToggle').click(); if (e.code === 'KeyT' && screen === 'practice') $('viewToggle').click(); return; }
  held.add(e.code);
  const p = PUNCH_KEYS[e.code];
  if (p) throwPunch({ hand: p[0], kind: p[1], target: held.has('ShiftLeft') || held.has('ShiftRight') ? 'body' : 'head', power: 0.65 });
  if (/Arrow|Space/.test(e.code) && screen === 'fight') e.preventDefault();
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());
function readKeys(dt) {
  const st = reader.state, on = (...k) => k.some((c) => held.has(c)), k = 1 - Math.exp(-dt * 16);
  const goal = { x: (on('ArrowRight', 'KeyD') - on('ArrowLeft', 'KeyA')) * 0.26, duck: on('ArrowDown', 'KeyS') * 0.28, back: on('ArrowUp', 'KeyW') * 0.27, roll: 0 };
  goal.roll = goal.x * 0.9;
  for (const a in goal) st.head[a] += (goal[a] - st.head[a]) * k;
  st.guard = on('Space') ? 'high' : '';
  const g = st.guard ? { x: 0.085, y: 0.14, f: 0.12 } : { x: 0.17, y: -0.01, f: 0.2 };
  for (const s of ['L', 'R']) {
    const h = (st.hands[s] ??= { x: s === 'L' ? -g.x : g.x, y: g.y, f: g.f });
    h.x += ((s === 'L' ? -g.x : g.x) - h.x) * k; h.y += (g.y - h.y) * k; h.f += (g.f - h.f) * k;
  }
}

/* ---------- fight events ---------- */
let callT = 0, lostT = 0;
function call(text) { $('call').textContent = text; $('call').className = 'on'; callT = 0.9; }
const kindName = (p) => (p.kind === 'straight' ? (p.hand === 'L' ? 'Jab' : 'Cross') : p.kind === 'hook' ? 'Hook' : p.kind === 'overhand' ? 'Overhand' : 'Uppercut');

/** 0 until someone has taken a real beating, then up to 1. */
const bleeding = (who) => Math.min(1, Math.max(0, (who.wounds - 14) / 90));

/** Centre and radius of a part of him: where a glove should land. */
function solidCentre(part, hand) {
  const all = boxer.rig.colliders(), at = (c, u) => ({ point: c.a.clone().lerp(c.b, u), radius: c.r });
  if (part === 'head') return at(all[0], 0.5);
  if (part === 'body') { const c = at(all[1], 0.55); c.point.x += hand === 'L' ? -0.05 : 0.05; return c; }
  return at(all[hand === 'L' ? 7 : 4], 1); // his glove on that side
}

/** Everything that shows a glove has struck him: he moves, his skin gives, sweat and blood fly, marks stay. */
function land(ev, dmg, touch = null) {
  const { point, dir } = touch ?? view.fist(ev.hand), rig = boxer.rig, cut = bleeding(fight.opp), head = ev.target === 'head';
  boxer.hit({ ...ev, light: !!touch }, point, dir);
  sound.hit(touch ? ev.power * 0.4 : ev.power);
  view.shake = Math.max(view.shake, touch ? 0.05 : 0.08 + ev.power * 0.12);
  arena.burst(point, new THREE.Vector3(dir.x * 0.9, 0.25 + dir.y * 0.5, touch ? 0.1 : -0.5), Math.round(touch ? 4 : 8 + dmg * 1.8), head ? cut : 0);
  if (touch) return;
  rig.stain(point, head ? 3.2 : 5 + dmg * 0.25, { mark: true, strength: head ? 0.4 : 1 });
  if (cut <= 0) return;
  // His nose and brow are open: blood drops on his chest, and the gloves carry it to wherever they land.
  if (head) {
    const chest = rig.chestPos();
    for (let i = 0; i < 1 + Math.round(cut * 2); i++) rig.stain(new THREE.Vector3(chest.x + (Math.random() - 0.5) * 0.24, chest.y + 0.02 + Math.random() * 0.2, chest.z + 0.1), 0.8 + Math.random() * (1 + cut * 1.6), { run: 4 + Math.random() * 14 * (0.4 + cut) });
  } else rig.stain(point, 2 + cut * 2.4, { run: 3 + cut * 9, strength: 0.6 + cut * 0.4 });
}

/** Gloves resting on or running into him. */
function touches(dt) {
  for (const c of view.contacts) {
    boxer.press(c, dt);
    const H = view.hands[c.hand];
    if (!c.fresh || c.speed < 1.3 || H.punch && H.t < 0.4) continue;
    if (c.part === 'arm') { sound.block(); continue; }
    const v = c.vel, kind = v.y > Math.abs(v.z) && v.y > Math.abs(v.x) ? 'uppercut' : Math.abs(v.x) > Math.abs(v.z) * 1.2 ? 'hook' : 'straight';
    const ev = { hand: c.hand, kind, target: c.part, power: Math.min(1, (c.speed - 1.3) / 4) };
    if (fight.playerTouch(ev)) land(ev, 0, { point: c.point, dir: v.clone().normalize() });
  }
}

function handle(ev) {
  switch (ev.type) {
    case 'swing': {
      const { hand, target, outcome } = ev;
      view.punch(ev, () => solidCentre(outcome === 'block' ? 'arm' : target, hand)); sound.whoosh();
      break;
    }
    case 'oppHit': land(ev, ev.dmg); slow = Math.min(0.09, 0.025 + ev.dmg * 0.005);
      if (ev.dmg > 9) { arena.cheer(0.5); sound.cheer(0.5); }
      call(`${ev.counter ? 'Counter ' : ''}${ev.target === 'body' ? 'body ' : ''}${kindName(ev).toLowerCase()}${ev.combo > 1 ? `, ${ev.combo} in a row` : ''}`.replace(/^./, (c) => c.toUpperCase()));
      break;
    case 'oppTouched': break; // already shown at the moment of contact
    case 'oppBlock': sound.block(); call('Blocked'); break;
    case 'oppSlip': call('He slipped it'); break;
    case 'oppSwing': sound.whoosh(); break;
    case 'dodge': call('Dodged'); arena.cheer(0.25); break;
    case 'playerHit':
      view.hurt(ev);
      if (ev.guard) { sound.block(); call(`Blocked his ${MOVE_NAME[ev.move].toLowerCase()}`); }
      else {
        const cut = bleeding(fight.player);
        if (cut > 0 && ev.target === 'head') blood.splash(ev.kind === 'hook' ? (ev.hand === 'L' ? 1 : -1) : 0, cut);
        sound.hurt(); $('hurt').style.opacity = Math.min(1, 0.35 + ev.dmg / 18); }
      break;
    case 'knockdown':
      sound.hurt(); sound.cheer(1.6); arena.cheer(1); slow = 0.25;
      big(ev.who === 'opp' ? 'Down he goes!' : 'You\u2019re down!', ev.who === 'opp' ? '' : 'Throw punches to get up');
      break;
    case 'struggle': sound.block(); break;
    case 'count': sound.tick(); big(String(ev.n), fight.phase === 'playerDown' ? getUpText() : ''); break;
    case 'rise': big('', ''); call(ev.who === 'opp' ? 'He\u2019s back up' : 'You beat the count'); break;
    case 'bell': sound.bell(ev.start ? 1 : 3); if (ev.start) big('Fight!', '', 0.9); break;
    case 'over': sound.bell(3); sound.cheer(2); arena.cheer(1); setTimeout(() => showResult(ev), 1800); break;
  }
}
const getUpText = () => (fight.player.downs >= 3 ? 'Third knockdown' : `Throw ${Math.max(0, fight.getUpNeed - fight.getUp)} more punches to get up`);
let bigT = 0;
function big(text, small = '', secs = 0) {
  $('big').textContent = text;
  if (small) { const s = document.createElement('small'); s.textContent = small; $('big').append(s); }
  bigT = secs;
}

function showResult({ winner, how }) {
  if (!fight || fight.phase !== 'over') return;
  const p = fight.player;
  big('');
  $('resultTitle').textContent = winner === 'player' ? 'You win' : winner === 'draw' ? 'Draw' : 'You lose';
  $('resultHow').textContent = `${how}, round ${fight.round}`;
  const rows = { 'Punches landed': `${p.landed} of ${p.thrown}`, 'Best combination': p.best, 'Punches dodged': p.dodged, 'Punches blocked': p.blocked, Knockdowns: fight.opp.downs };
  $('stats').replaceChildren(...Object.entries(rows).flatMap(([k, v]) => { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; return [a, b]; }));
  show('over');
}

/* ---------- frame loop ---------- */
const bar = (id, v) => { $(id).style.transform = `scaleX(${Math.max(0, v)})`; };
let phaseWas = '';
function updateHud(dt) {
  const f = fight, p = f.player, o = f.opp;
  bar('hpYou', p.hp / p.max); bar('hpOpp', o.hp / o.max); bar('stamina', p.stamina);
  const s = Math.ceil(f.clock);
  $('time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  $('round').textContent = `Round ${f.round}`;
  if (f.phase !== phaseWas) {
    phaseWas = f.phase;
    if (f.phase === 'intro') big(`Round ${f.round}`, useCamera ? 'Hands up' : 'J K jab, cross \u00b7 U I hooks \u00b7 N M uppercuts \u00b7 Shift for body \u00b7 Arrows to dodge \u00b7 Space to block');
    if (f.phase === 'rest') { const [a, b] = f.cards.at(-1); big('Corner', `Round ${f.round} scored ${a}\u2013${b}. Breathe.`); }
  }
  if (bigT > 0 && (bigT -= dt) <= 0) big('');
  if (callT > 0 && (callT -= dt) <= 0) $('call').className = '';
  $('hurt').style.opacity = Math.max(p.hp < 25 ? 0.3 : 0, $('hurt').style.opacity * Math.exp(-dt * 4));
}

function updateReady() {
  const t = reader.state.tracked && performance.now() - lastPose < 600;
  $('readyText').textContent = !t ? 'Step back until your head and both shoulders are in the picture.' : 'Stand the way you box, side-on is fine. Fists to your chin and hold still for a second.';
  $('readyBar').value = t ? reader.calibration : 0;
  $('camTip').textContent = !t ? '' : check.tip ? TIPS[check.tip] : 'Camera picture looks good.';
  $('camTip').className = check.tip ? 'warn' : '';
  if (setup) {
    const s = setup.step;
    $('readyTitle').textContent = s === 'reach' ? 'Arms out to the sides' : 'Now punch';
    if (t) $('readyText').textContent = s === 'reach' ? 'Just this once, face the camera squarely. Stretch both arms straight out sideways, like a T, and hold. This measures your shoulders and reach.'
      : `Throw ${PUNCHES} straight punches at the camera, bringing your hand back each time. ${Math.min(setup.count, PUNCHES)} of ${PUNCHES} seen.`;
    $('readyBar').value = t ? setup.progress : 0;
    if (s === 'done') finishSetup();
    return;
  }
  $('readyTitle').textContent = 'Get in your stance';
  if (!reader.neutral || !t) return;
  if (profile) return enter();
  setup = new Setup(reader); reader.sensitivity = 1;
  document.body.classList.add('guided');
}

/** Empty ring: what tracking makes of you right now. */
const DODGES = { left: 'Slipping left', right: 'Slipping right', duck: 'Ducking', back: 'Leaning back' };
function showReadout() {
  const st = reader.state, yaw = st.body.yaw, reach = (h) => `${Math.round((st.hands[h]?.extension ?? 0) * 100)}%`;
  $('readout').textContent = !st.tracked ? '' : [Math.abs(yaw) < 0.35 ? 'Facing the camera' : yaw > 0 ? 'Left side forward' : 'Right side forward', DODGES[st.dodge], st.guard === 'high' ? 'Guard up' : st.guard === 'low' ? 'Body covered' : 'Guard open', `Left arm ${reach('L')} out`, `Right arm ${reach('R')} out`].filter(Boolean).join('  \u00b7  ');
}

const IDLE = { state: 'idle', t: 0, move: null, react: null };
const avg = { frame: 16, n: 0 };
let last = performance.now();
function tick(now) {
  const raw = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  let dt = Math.min(0.05, raw);
  // Drop resolution if this machine can't keep up; tracking needs the headroom.
  avg.frame += (raw * 1000 - avg.frame) * 0.03;
  if (++avg.n > 240 && avg.frame > 24 && pixelRatio > 0.8 && !document.hidden) { pixelRatio *= 0.82; avg.n = 0; avg.frame = 16; resize(); }
  if (slow > 0) { slow -= dt; dt *= 0.2; }

  if (useCamera && (screen === 'fight' || screen === 'practice')) {
    const ok = reader.state.tracked && now - lastPose < 600;
    $('camNote').textContent = !ok ? 'Can\u2019t see you' : !reader.neutral ? 'Recentring, hold still' : check.tip ? TIPS[check.tip] : `${reader.state.guard === 'low' ? 'Body covered' : reader.state.guard ? 'Guard up' : 'Tracking'}, ${Math.round(tracker.stats.fps)} fps`;
    $('cam').classList.toggle('tip', !!check.tip && ok);
    if (!ok) reader.state.guard = reader.state.dodge = '';
    lostT = ok ? 0 : lostT + raw;
    $('cam').classList.toggle('on', showCam || lostT > 1.5); // reappears if the player has left the picture
  }
  if (!useCamera && screen === 'fight') readKeys(dt);
  if (screen === 'practice') showReadout();
  if (screen === 'practice' && callT > 0 && (callT -= dt) <= 0) $('call').className = '';
  if (screen === 'ready') { $('camNote').textContent = 'Camera on'; updateReady(); }

  if (fight && screen === 'fight') {
    fight.update(dt, reader.state);
    for (const ev of fight.drain()) handle(ev);
    if (fight) updateHud(dt);
  }
  const inFight = screen !== 'menu';
  const solid = screen === 'fight' && fight && boxer && !['down', 'rise'].includes(fight.opp.state);
  if (inFight) view.update(dt, screen === 'over' ? keyState() : reader.state, fight && (fight.phase === 'playerDown' || (fight.phase === 'over' && fight.result.winner === 'opp' && /KO/.test(fight.result.how))), fight?.opp.state === 'down', useCamera, solid ? boxer.rig.colliders() : null);
  else {
    const a = Math.sin(now / 5000) * 0.25;
    camera.position.set(-0.75 + a, 1.45, 2.05); camera.rotation.set(-0.06, -0.12 + a * 0.35, 0, 'YXZ');
  }
  const mirroring = screen === 'practice' && mirrored;
  view.setVisible(screen === 'fight' || (screen === 'practice' && !mirrored));
  if (mirror) mirror.rig.root.visible = mirroring;
  if (mirroring) { mirror.update(dt, reader.state); mirrorCamera(camera); }
  if (boxer) boxer.rig.root.visible = screen !== 'practice' && !(practice && screen === 'ready');
  if (solid) touches(dt);
  if (boxer) {
    const won = fight?.phase === 'over' && fight.result.winner === 'opp';
    boxer.update(dt, fight ? fight.opp : IDLE, inFight ? view.head : HOME, won);
  }
  if (boxer) boxer.rig.flesh.u.uWounds.value = fight ? bleeding(fight.opp) : 0;
  if (fight) blood.update(dt);
  arena.update(dt);
  renderer.render(arena.scene, camera);
}
renderer.setAnimationLoop(tick);

if (import.meta.env.DEV) {
  window.__game = { reader, tracker, view, arena, camera, renderer, THREE, log: [], setCamera(v) { useCamera = v; }, onPose, calibrate, startFight, begin, get screen() { return screen; }, get setup() { return setup; }, get mirror() { return mirror; }, get boxer() { return boxer; }, tick, loadRig, Boxer };
  if (new URLSearchParams(location.search).has('simcam')) await import('./dev/simcam.js');
}
show('menu');
showFighter(FIGHTERS[0].id).catch(showError);
