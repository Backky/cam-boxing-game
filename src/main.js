import * as THREE from 'three';
import { createArena } from './arena.js';
import { loadRig } from './rig.js';
import { Boxer } from './boxer.js';
import { PlayerView, HOME } from './player.js';
import { Fight, LEVELS } from './fight.js';
import { MotionReader } from './motion.js';
import { Tracker } from './tracker.js';
import { BloodView } from './blood.js';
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

let boxer, rigId, fight, screen = 'menu', useCamera = false, slow = 0, lastPose = 0, pixelRatio = Math.min(devicePixelRatio, 1.75);
const rigs = new Map();

function resize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = innerWidth < innerHeight ? 78 : 62;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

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

async function begin(camera) {
  $('error').textContent = '';
  sound.start();
  useCamera = camera;
  document.body.classList.toggle('camera', camera);
  const buttons = [$('start'), $('keys')];
  buttons.forEach((b) => { b.disabled = true; });
  try {
    await showFighter(picked('fighter'));
    if (!camera) { reader.state = keyState(); startFight(); return; }
    $('start').textContent = 'Starting camera\u2026';
    if (!tracker.running) await tracker.start(onPose);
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
  fight = null;
  reader.beginCalibration();
  show('ready');
}

function startFight() {
  fight = new Fight(picked('level'));
  if (import.meta.env.DEV) window.__game.fight = fight;
  boxer = new Boxer(boxer.rig);
  $('oppName').textContent = FIGHTERS.find((f) => f.id === rigId).name;
  $('call').className = ''; blood.clear(); $('big').textContent = '';
  show('fight');
}

function quit() { fight = null; tracker.stop(); $('big').textContent = ''; show('menu'); }
$('start').onclick = () => begin(true);
$('keys').onclick = () => begin(false);
$('again').onclick = () => (useCamera ? calibrate() : startFight());
$('back').onclick = quit;
$('quit').onclick = quit;
$('recenter').onclick = () => { if (useCamera) reader.beginCalibration(); };
let showCam = true;
$('camToggle').onclick = () => { showCam = !showCam; $('camToggle').textContent = showCam ? 'Hide camera (V)' : 'Show camera (V)'; };
$('mute').onclick = () => { sound.setMuted(!sound.mute); $('mute').textContent = sound.mute ? 'Unmute (M)' : 'Mute (M)'; };

/* ---------- input ---------- */
function throwPunch(p) {
  if (!fight || screen !== 'fight') return;
  fight.playerPunch(p);
}

function onPose(data) {
  const punches = reader.update(data);
  lastPose = performance.now();
  drawSkeleton(data.image);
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
  if (useCamera) { if (e.code === 'KeyM') $('mute').click(); if (e.code === 'KeyV') $('camToggle').click(); return; }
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
  st.guard = on('Space');
  const g = st.guard ? { x: 0.085, y: 0.14, f: 0.12 } : { x: 0.17, y: -0.01, f: 0.2 };
  for (const s of ['L', 'R']) {
    const h = (st.hands[s] ??= { x: s === 'L' ? -g.x : g.x, y: g.y, f: g.f });
    h.x += ((s === 'L' ? -g.x : g.x) - h.x) * k; h.y += (g.y - h.y) * k; h.f += (g.f - h.f) * k;
  }
}

/* ---------- fight events ---------- */
let callT = 0, lostT = 0;
function call(text) { $('call').textContent = text; $('call').className = 'on'; callT = 0.9; }
const kindName = (p) => (p.kind === 'straight' ? (p.hand === 'L' ? 'Jab' : 'Cross') : p.kind === 'hook' ? 'Hook' : 'Uppercut');

/** 0 until someone has taken a real beating, then up to 1. */
const bleeding = (who) => Math.min(1, Math.max(0, (who.wounds - 25) / 90));

function handle(ev) {
  const contact = () => (ev.target === 'body' ? boxer.rig.chestPos() : boxer.rig.headPos());
  switch (ev.type) {
    case 'swing': {
      const t = contact();
      if (ev.outcome === 'block') t.z += 0.16;
      t.z += 0.05;
      view.punch(ev, t); sound.whoosh();
      break;
    }
    case 'oppHit':
      boxer.hit(ev); sound.hit(ev.power);
      arena.burst(contact(), new THREE.Vector3(ev.hand === 'L' ? 0.6 : -0.6, 0.2, -0.8), Math.round(6 + ev.dmg * 1.6), ev.target === 'head' ? bleeding(fight.opp) : 0);
      if (ev.dmg > 9) { slow = 0.07; arena.cheer(0.5); sound.cheer(0.5); }
      call(`${ev.counter ? 'Counter ' : ''}${ev.target === 'body' ? 'body ' : ''}${kindName(ev).toLowerCase()}${ev.combo > 1 ? `, ${ev.combo} in a row` : ''}`.replace(/^./, (c) => c.toUpperCase()));
      break;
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
  $('readyText').textContent = !t ? 'Step back until your head and both shoulders are in the picture.' : 'Raise your fists to your chin and hold still for a second.';
  $('readyBar').value = t ? reader.calibration : 0;
  if (reader.neutral && t) startFight();
}

const IDLE = { state: 'idle', t: 0, move: null, react: null };
const avg = { frame: 16, n: 0 };
let last = performance.now();
function tick(now) {
  const raw = Math.min(0.1, (now - last) / 1000);
  last = now;
  let dt = Math.min(0.05, raw);
  // Drop resolution if this machine can't keep up; tracking needs the headroom.
  avg.frame += (raw * 1000 - avg.frame) * 0.03;
  if (++avg.n > 240 && avg.frame > 24 && pixelRatio > 0.8 && !document.hidden) { pixelRatio *= 0.82; avg.n = 0; avg.frame = 16; resize(); }
  if (slow > 0) { slow -= dt; dt *= 0.2; }

  if (useCamera && screen === 'fight') {
    const ok = reader.state.tracked && now - lastPose < 600;
    $('camNote').textContent = !ok ? 'Can\u2019t see you' : !reader.neutral ? 'Recentring, hold still' : `${reader.state.guard ? 'Guard up' : 'Tracking'}, ${Math.round(tracker.stats.fps)} fps`;
    if (!ok) reader.state.guard = false;
    lostT = ok ? 0 : lostT + raw;
    $('cam').classList.toggle('on', showCam || lostT > 1.5); // reappears if the player has left the picture
  }
  if (!useCamera && screen === 'fight') readKeys(dt);
  if (screen === 'ready') { $('camNote').textContent = 'Camera on'; updateReady(); }

  if (fight && screen === 'fight') {
    fight.update(dt, reader.state);
    for (const ev of fight.drain()) handle(ev);
    if (fight) updateHud(dt);
  }
  const inFight = screen !== 'menu';
  if (inFight) view.update(dt, screen === 'over' ? keyState() : reader.state, fight && (fight.phase === 'playerDown' || (fight.phase === 'over' && fight.result.winner === 'opp' && /KO/.test(fight.result.how))), fight?.opp.state === 'down', useCamera);
  else {
    const a = Math.sin(now / 5000) * 0.25;
    camera.position.set(-0.75 + a, 1.45, 2.05); camera.rotation.set(-0.06, -0.12 + a * 0.35, 0, 'YXZ');
  }
  if (boxer) {
    const won = fight?.phase === 'over' && fight.result.winner === 'opp';
    boxer.update(dt, fight ? fight.opp : IDLE, inFight ? view.head : HOME, won);
  }
  if (boxer) boxer.rig.wounds.value = fight ? bleeding(fight.opp) : 0;
  if (fight) blood.update(dt);
  arena.update(dt);
  renderer.render(arena.scene, camera);
}
renderer.setAnimationLoop(tick);

if (import.meta.env.DEV) {
  window.__game = { reader, tracker, view, arena, camera, renderer, THREE, log: [], setCamera(v) { useCamera = v; }, onPose, calibrate, startFight, get boxer() { return boxer; }, tick, loadRig, Boxer };
  if (new URLSearchParams(location.search).has('simcam')) await import('./dev/simcam.js');
}
show('menu');
showFighter(FIGHTERS[0].id).catch(showError);
