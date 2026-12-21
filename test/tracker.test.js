import test from 'node:test';
import assert from 'node:assert/strict';
import { preferredCamera } from '../src/tracker.js';

const rgb = { kind: 'videoinput', label: 'ACER FHD User Facing', deviceId: 'a' }, ir = { kind: 'videoinput', label: 'ACER IR User Facing', deviceId: 'b' };
test('swaps an infrared camera for the colour one, and otherwise leaves the choice alone', () => {
  assert.equal(preferredCamera([ir, rgb], ir.label), rgb);
  assert.equal(preferredCamera([ir, rgb], rgb.label), null);
  assert.equal(preferredCamera([ir], ir.label), null);
});
