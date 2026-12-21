import test from 'node:test';
import assert from 'node:assert/strict';
import { Fight, MOVES, evaded } from '../src/fight.js';

const still = { head: { x: 0, duck: 0, back: 0, roll: 0 }, guard: false };
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const run = (f, secs, input = still, each) => { for (let t = 0; t < secs && f.phase !== 'over'; t += 1 / 60) { each?.(t); f.update(1 / 60, input); } };
const toFight = (f) => { while (f.phase !== 'fight') f.update(1 / 60, still); f.drain(); };

test('each move has a working evasion and standing still is not one', () => {
  for (const m of Object.values(MOVES)) assert.equal(evaded(m, still.head), false);
  assert.ok(evaded(MOVES.jab, { x: 0.2, duck: 0, back: 0 }));
  assert.ok(!evaded(MOVES.leadHook, { x: 0.2, duck: 0, back: 0 }));
  assert.ok(evaded(MOVES.leadHook, { x: 0, duck: 0.2, back: 0 }));
  assert.ok(!evaded(MOVES.uppercut, { x: 0, duck: 0.2, back: 0 }));
});

test('a passive player loses by knockout', () => {
  const f = new Fight('hard', seeded(7)); run(f, 600);
  assert.equal(f.result.winner, 'opp');
  assert.match(f.result.how, /KO/);
});

test('guarding takes much less damage than standing open', () => {
  const hp = (guard) => { const f = new Fight('medium', seeded(3)); toFight(f); run(f, 12, { ...still, guard }); return 100 - f.player.hp; };
  assert.ok(hp(true) < hp(false) * 0.6);
});

test('an active player wins and the fight always ends', () => {
  let wins = 0;
  for (let s = 1; s <= 20; s++) {
    const f = new Fight('easy', seeded(s * 991)); let next = 0, n = 0;
    const combo = [{ hand: 'L', kind: 'straight', target: 'head' }, { hand: 'R', kind: 'straight', target: 'head' }, { hand: 'L', kind: 'hook', target: 'body' }, { hand: 'R', kind: 'uppercut', target: 'head' }];
    run(f, 700, { ...still, guard: true }, (t) => { if (t > next) { next = t + 0.6; f.playerPunch({ ...combo[n++ % combo.length], power: 0.7 }); } });
    assert.equal(f.phase, 'over'); if (f.result.winner === 'player') wins++;
  }
  assert.ok(wins >= 14, `won ${wins}/20`);
});

test('a downed player gets up by punching', () => {
  const f = new Fight('medium', seeded(5)); toFight(f); f.playerDown();
  for (let i = 0; i < f.getUpNeed; i++) f.playerPunch({ hand: 'L', kind: 'straight', target: 'head', power: 1 });
  f.update(1 / 60, still);
  assert.equal(f.phase, 'fight'); assert.equal(f.player.hp, 45);
});

test('a glove that touches him counts once, and never on top of the punch it belonged to', () => {
  const f = new Fight('medium', () => 0.99); toFight(f); f.wait = 99;
  const p = { hand: 'L', kind: 'straight', target: 'head', power: 0.8 }, hp = f.opp.hp;
  assert.equal(f.playerTouch(p), true); assert.equal(f.playerTouch(p), false);
  run(f, 0.2); assert.ok(f.opp.hp < hp && f.opp.hp > hp - 5);
  run(f, 1); f.drain(); f.playerTouch(p); f.playerPunch(p); f.playerTouch(p); run(f, 0.3);
  assert.deepEqual(f.drain().map((e) => e.type).filter((t) => /^opp/.test(t)), ['oppHit']);
});
