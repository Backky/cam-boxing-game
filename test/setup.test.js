import test from 'node:test';
import assert from 'node:assert/strict';
import { Setup, loadProfile, PUNCHES } from '../src/setup.js';

const arm = (o = {}) => ({ elbowUp: 0, elbowOut: 0.85, upper: 0.85, lower: 0.8, seen: true, ...o });

test('setup measures arms only while they are stretched out, then counts punches', () => {
  const reader = { neutral: {}, sensitivity: 1, last: { L: arm({ elbowUp: -0.8, elbowOut: 0.1 }), R: arm() } }, s = new Setup(reader);
  for (let i = 0; i < 60; i++) s.sample(0.05);
  assert.equal(s.step, 'reach');
  reader.last.L = arm();
  for (let i = 0; i < 30; i++) s.sample(0.05);
  assert.equal(s.step, 'punch'); assert.ok(Math.abs(reader.neutral.arm - 0.85 / 0.91) < 1e-6);
  for (let i = 0; i < 120; i++) s.sample(0.05); // six quiet seconds
  assert.ok(reader.sensitivity > 1 && reader.sensitivity <= 1.4);
  for (let i = 0; i < PUNCHES; i++) s.punches([{}]);
  assert.equal(s.step, 'done');
});

test('hidden wrists do not produce a forearm length, and a missing profile is fine', () => {
  const reader = { neutral: {}, last: { L: arm({ seen: false }), R: arm() } }, s = new Setup(reader);
  for (let i = 0; i < 30; i++) s.sample(0.05);
  assert.equal(s.result.fore, null); assert.equal(reader.neutral.fore, 0.86);
  assert.equal(loadProfile(), null);
});
