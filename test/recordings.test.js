// Replays recorded pose results (of the simulated test figure, never a person) and checks that detection hasn't got worse.
// Limits sit a little under what was reached, see README. Make new recordings with src/dev/record.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { score } from './replay.js';
import { MotionReader } from '../src/motion.js';

const LEAST = { noPunch: 0.95, noFalseBack: 0.96, punch: 0.85, dodge: 0.7, headNoPunch: 1, guard: 1, guardNoPunch: 1, quick: 0.75 };
const load = (name) => JSON.parse(gunzipSync(fs.readFileSync(new URL(`./recordings/${name}.json.gz`, import.meta.url))));

for (const name of ['dim', 'near', 'orthodox', 'southpaw', 'overhand']) test(`recording: ${name}`, () => {
  const { tally, fails, jitter } = score(load(name));
  for (const [k, [ok, n]] of Object.entries(tally)) assert.ok(ok / n >= LEAST[k], `${k} ${ok}/${n}\n${fails.join('\n')}`);
  assert.ok(jitter.hands < 2.2 && jitter.head < 2.5, `jitter ${JSON.stringify(jitter)}`);
});

test('leaving the picture and coming back measures the stance again', () => {
  const r = new MotionReader(), image = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.3, z: 0, visibility: 1 })), at = (i, x, y) => Object.assign(image[i], { x, y });
  at(7, 0.53, 0.28); at(8, 0.47, 0.28); at(11, 0.6, 0.45); at(12, 0.4, 0.45); at(13, 0.62, 0.62); at(14, 0.38, 0.62); at(15, 0.56, 0.45); at(16, 0.44, 0.45); at(23, 0.56, 0.85); at(24, 0.44, 0.85);
  let t = 0; const go = (im, ms) => { for (const end = t + ms; t < end; t += 33) r.update({ image: im, t, w: 640, h: 480 }); };
  go(image, 1500); assert.ok(r.neutral); const first = r.neutral;
  go(undefined, 1000); go(image, 200); assert.equal(r.neutral, first, 'a short loss changes nothing');
  go(undefined, 3000); go(image, 200); assert.equal(r.neutral, null); go(image, 1500); assert.ok(r.neutral);
});
