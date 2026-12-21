import test from 'node:test';
import assert from 'node:assert/strict';
import { CameraCheck, brightness } from '../src/camcheck.js';

const body = (o = {}) => { const im = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.3, visibility: 1 })); im[11].x = 0.58; im[12].x = 0.42; im[23].y = im[24].y = 0.8; return { image: im, unit: 0.16, fps: 30, ...o }; };
const run = (frame, light = { all: 120, mid: 120 }) => { const c = new CameraCheck(); c.light = light; c.update(frame, 0); assert.equal(c.tip, ''); return c.update(frame, 1500); };

test('a good picture gives no tip, and a problem must last before it is mentioned', () => {
  assert.equal(run(body()), '');
  const c = new CameraCheck(); c.light = { all: 20, mid: 20 };
  c.update(body(), 0); c.light = { all: 120, mid: 120 }; c.update(body(), 1000); c.light = { all: 20, mid: 20 };
  assert.equal(c.update(body(), 1500), '');
});
test('names what is wrong with the picture', () => {
  assert.equal(run(body(), { all: 25, mid: 25 }), 'dark');
  assert.equal(run(body(), { all: 130, mid: 45 }), 'backlight');
  assert.equal(run(body({ unit: 0.5 })), 'close');
  assert.equal(run(body({ unit: 0.05 })), 'far');
  assert.equal(run(body({ fps: 9 })), 'slow');
  const cut = body(); cut.image[23].visibility = 0.1; assert.equal(run(cut), 'hips');
});
test('brightness separates the middle from the edges', () => {
  const px = new Uint8Array(32 * 24 * 4).fill(200);
  for (let y = 5; y < 24; y++) for (let x = 10; x < 22; x++) px.fill(20, (y * 32 + x) * 4, (y * 32 + x) * 4 + 4);
  const b = brightness(px, 32, 24); assert.ok(b.mid < 40 && b.all > 120);
});
