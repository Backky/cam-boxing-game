import test from 'node:test';
import assert from 'node:assert/strict';
import { Fight, LEVELS } from '../src/fight.js';

const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const JAB = ['L', 'straight', 'head'];
const MIX = [JAB, ['R', 'straight', 'head'], ['L', 'hook', 'head'], ['R', 'uppercut', 'head'], ['L', 'hook', 'body'], ['R', 'hook', 'head'], ['R', 'straight', 'body']];

/** Plays whole fights with a simple bot. defend = chance of reacting to each attack. */
export function winRate(level, { rate, defend, pick, fights = 120 }) {
  let wins = 0;
  for (let n = 1; n <= fights; n++) {
    const rng = seeded(n * 7919), f = new Fight(level, seeded(n * 104729));
    let next = 0, seen = null, react = false, open = false;
    for (let t = 0; t < 900 && f.phase !== 'over'; t += 1 / 30) {
      const o = f.opp, attack = o.state === 'windup' || o.state === 'strike';
      if (o.state === 'windup' && seen !== o) { if (!open) { react = rng() < defend; open = true; } }
      if (!attack) open = false;
      const dodging = attack && react;
      if (t >= next && !dodging) { const [hand, kind, target] = pick(rng); f.playerPunch({ hand, kind, target, power: 0.7 }); next = t + rate; }
      f.update(1 / 30, { head: { x: 0, duck: 0, back: dodging && t % 2 < 1 ? 0.25 : 0, roll: 0 }, guard: dodging });
      f.drain();
    }
    if (f.result?.winner === 'player') wins++;
  }
  return wins / fights;
}
const jab = () => JAB, mix = (rng) => MIX[Math.floor(rng() * MIX.length)];

if (process.env.TABLE) {
  for (const l in LEVELS) console.log(l.padEnd(7), 'jab fast', winRate(l, { rate: 0.35, defend: 0, pick: jab }), '| jab+some defence', winRate(l, { rate: 0.5, defend: 0.4, pick: jab }), '| wild mix', winRate(l, { rate: 0.4, defend: 0, pick: mix }), '| decent', winRate(l, { rate: 0.8, defend: 0.55, pick: mix }), '| skilled', winRate(l, { rate: 0.7, defend: 0.8, pick: mix }));
}

test('spamming jabs does not win at any level', () => {
  for (const l in LEVELS) for (const rate of [0.35, 0.7]) assert.ok(winRate(l, { rate, defend: 0, pick: jab }) <= 0.05, `${l} at ${rate}s`);
});
test('skilled boxing is rewarded and levels get harder', () => {
  const [e, m, h] = ['easy', 'medium', 'hard'].map((l) => winRate(l, { rate: 0.8, defend: 0.55, pick: mix }));
  assert.ok(e >= m && m >= h, `${e} ${m} ${h}`);
  assert.ok(winRate('medium', { rate: 0.7, defend: 0.8, pick: mix }) > 0.6);
});
