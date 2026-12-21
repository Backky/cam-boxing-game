import test from 'node:test';
import assert from 'node:assert/strict';
import { MotionReader } from '../src/motion.js';

// Builds landmarks from player-space metres (x right, y up, f forward).
function frame(t, o = {}) {
  const head = { x: 0, y: 0, ...o.head };
  const P = {
    0: [head.x, 0.25 + head.y, 0.12], 7: [head.x - 0.07, 0.27 + head.y, 0], 8: [head.x + 0.07, 0.27 + head.y, 0],
    11: [-0.18, 0, 0], 12: [0.18, 0, 0],
    13: [-0.2, -0.29, 0.02], 15: o.L ?? [-0.1, 0.05, 0.22], 14: [0.2, -0.29, 0.02], 16: o.R ?? [0.1, 0.05, 0.22],
  };
  if (o.eL) P[13] = o.eL; if (o.eR) P[14] = o.eR;
  const image = [], world = [];
  for (let i = 0; i < 33; i++) {
    const [x, y, f] = P[i] ?? [0, 0, 0];
    world.push({ x: -x, y: -y, z: -f });
    image.push({ x: 0.5 - x * 0.75, y: 0.5 - y, z: 0, visibility: 1 }); // 4:3 image, 1 m = image height
  }
  return { image, world, t, w: 640, h: 480 };
}
function ready() { const m = new MotionReader(); let t = 0; while (!m.neutral) m.update(frame((t += 33))); return { m, t }; }
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
function throwPunch(hand, from, to, elbow) {
  const { m, t } = ready(); const got = [];
  for (let i = -8; i <= 0; i++) m.update(frame(t + (i + 9) * 33, { [hand]: from }));
  for (let i = 1; i <= 4; i++) got.push(...m.update(frame(t + (9 + i) * 33, { [hand]: mix(from, to, i / 4), ['e' + hand]: mix([hand === 'L' ? -0.2 : 0.2, -0.29, 0.02], elbow, i / 4) })));
  for (let i = 1; i <= 8; i++) got.push(...m.update(frame(t + (13 + i) * 33, { [hand]: mix(to, from, Math.min(1, i / 5)) })));
  return got;
}

test('guard is recognised after calibration', () => { const { m, t } = ready(); m.update(frame(t + 33)); assert.equal(m.state.guard, true); });
test('left straight, exactly once', () => {
  const p = throwPunch('L', [-0.1, 0.05, 0.22], [-0.08, 0.05, 0.58], [-0.15, -0.08, 0.28]);
  assert.deepEqual(p.map((x) => [x.hand, x.kind, x.target]), [['L', 'straight', 'head']]);
});
test('right hook', () => {
  const p = throwPunch('R', [0.45, 0.0, 0.15], [0.05, 0.05, 0.34], [0.32, -0.04, 0.24]);
  assert.deepEqual(p.map((x) => [x.hand, x.kind]), [['R', 'hook']]);
});
test('right uppercut', () => {
  const p = throwPunch('R', [0.18, -0.38, 0.18], [0.08, 0.1, 0.34], [0.18, -0.2, 0.2]);
  assert.deepEqual(p.map((x) => [x.hand, x.kind]), [['R', 'uppercut']]);
});
test('raising the hands from the sides into a guard is not a punch', () => {
  const { m, t } = ready(); let n = 0;
  const lo = { L: [-0.22, -0.52, 0.05], R: [0.22, -0.52, 0.05] }, hi = { L: [-0.1, 0.05, 0.22], R: [0.1, 0.05, 0.22] };
  for (let i = 1; i < 30; i++) { const k = Math.min(1, Math.max(0, (i - 12) / 6)); n += m.update(frame(t + i * 33, { L: mix(lo.L, hi.L, k), R: mix(lo.R, hi.R, k) })).length; }
  assert.equal(n, 0);
});
test('holding guard with jitter throws nothing', () => {
  const { m, t } = ready(); let n = 0;
  for (let i = 1; i < 200; i++) { const j = () => Math.sin(i * 7.3) * 0.02; n += m.update(frame(t + i * 33, { L: [-0.1 + j(), 0.05, 0.22 + j()], R: [0.1, 0.05 + j(), 0.22] })).length; }
  assert.equal(n, 0);
});
test('slip right and duck have the right sign', () => {
  const { m, t } = ready();
  for (let i = 1; i < 12; i++) m.update(frame(t + i * 33, { head: { x: 0.25, y: 0 } }));
  assert.ok(m.state.head.x > 0.15, `x ${m.state.head.x}`);
  for (let i = 12; i < 24; i++) m.update(frame(t + i * 33, { head: { x: 0, y: -0.25 } }));
  assert.ok(m.state.head.duck > 0.15, `duck ${m.state.head.duck}`);
});
test('stepping back with arms hanging: hands stay down, not forward, and it is not a dodge', () => {
  const { m, t } = ready();
  const low = { L: [-0.22, -0.53, 0.02], R: [0.22, -0.53, 0.02], eL: [-0.21, -0.28, 0], eR: [0.21, -0.28, 0] };
  const shrink = (fr, k) => { for (const p of fr.image) { p.x = 0.5 + (p.x - 0.5) * k; p.y = 0.45 + (p.y - 0.45) * k; } return fr; };
  let n = 0;
  for (let i = 1; i < 120; i++) n += m.update(shrink(frame(t + i * 33, low), Math.max(0.5, 1 - i * 0.02))).length;
  const { hands, head, guard } = m.state;
  for (const h of [hands.L, hands.R]) { assert.ok(h.f < 0.06, `reach ${h.f}`); assert.ok(h.y < -0.45, `height ${h.y}`); }
  assert.ok(Math.abs(head.back) < 0.05 && Math.abs(head.duck) < 0.05, JSON.stringify(head));
  assert.equal(guard, false); assert.equal(n, 0);
});
