// Dev only: records raw pose results for every scripted movement, so detection can be replayed and tested without a browser.
import { PLAYER_MOVES, HEAD_MOVES, GUARDS, OVERHANDS, inStance } from './moves.js';
import { MOVES } from '../fight.js';

const POINTS = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 19, 20, 23, 24];
export const DEPTHS = [0, 11, 12, 13, 14, 15, 16]; // points whose depth estimate is kept too
export const CAMERAS = {
  good: { z: 2.6, fps: 30, look: { light: 0.95, grain: 0.05, exposure: 0.35 } },
  dim: { z: 2.6, fps: 20, look: { light: 0.4, grain: 0.22, exposure: 0.9 } },
  near: { z: 1.9, fps: 20, look: { light: 0.7, grain: 0.12, exposure: 0.7 } },
  orthodox: { z: 2.6, fps: 20, lead: 'L', look: { light: 0.45, grain: 0.2, exposure: 0.85 } },
  southpaw: { z: 2.4, fps: 30, lead: 'R', look: { light: 0.8, grain: 0.1, exposure: 0.5 } },
  overhand: { z: 2.6, fps: 20, only: OVERHANDS, look: { light: 0.45, grain: 0.2, exposure: 0.85 } },
  // Like a laptop on a desk: wide lens, low, close.
  webcam: { lens: { fov: 47, y: 1.2, z: 1.55, look: 1.27 }, fps: 20, look: { light: 0.7, grain: 0.15, exposure: 0.8 } },
  webcamStance: { lens: { fov: 47, y: 1.2, z: 1.55, look: 1.27 }, fps: 20, lead: 'L', look: { light: 0.7, grain: 0.15, exposure: 0.8 } },
  webcamSouthpaw: { lens: { fov: 47, y: 1.25, z: 1.8, look: 1.25 }, fps: 25, lead: 'R', look: { light: 0.6, grain: 0.15, exposure: 0.8 } },
  far: { z: 3.4, fps: 25, look: { light: 0.7, grain: 0.12, exposure: 0.7 } },
};

export async function record(name, reps = 2) {
  const s = window.__sim, c = CAMERAS[name], clips = [];
  s.webcam(c.look); if (c.lens) s.lens(c.lens); else { s.lens(); s.distance(c.z); } s.setFps(c.fps);
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const stance = (keys) => (c.lead ? inStance(keys, c.lead) : keys);
  const clip = async (kind, label, want, frames, start) => {
    await start();
    const rows = [];
    await s.step(frames, (d) => {
      const p = d.image ?? [];
      rows.push([Math.round(d.t * 10) / 10, p.length ? POINTS.flatMap((i) => [r4(p[i].x), r4(p[i].y), Math.round((p[i].visibility ?? 1) * 100) / 100]) : [], s.truth().flat().map(r4), p.length ? DEPTHS.map((i) => Math.round(p[i].z * 1e3) / 1e3) : [], s.joints().map((v) => Math.round(v * 1e3) / 1e3)]);
    });
    clips.push({ kind, label, want, rows });
  };
  const G = HEAD_MOVES['stand still'][1][0];
  await clip('stance', 'stance', '', 45, () => s.play(stance([G])));
  for (const [kind, set] of [['punch', PLAYER_MOVES], ['head', HEAD_MOVES], ['guard', GUARDS]]) {
    for (const [label, [want, keys]] of Object.entries(set)) for (let i = 0; i < (kind === 'punch' ? reps : 1); i++) {
      if (c.only && !c.only.includes(label)) continue;
      await clip(kind, label, want, Math.ceil(keys.at(-1).t * c.fps), async () => { s.play(stance(keys)); });
    }
  }
  if (!c.lead && !c.only) { // Full-speed boxing by the animated fighter, at different points of his bounce.
  s.play(null);
  await clip('stance2', 'stance2', '', 45, async () => { s.idle(); });
  for (let i = 0; i < reps * 2; i++) for (const [k, m] of Object.entries(MOVES)) {
    await clip('quick', k, `${m.hand} ${m.kind} ${m.target}`, Math.ceil(1.6 * c.fps), async () => { s.phase(i * 1.7 + k.length); s.punch(m); });
  } }
  s.webcam(null);
  return { camera: name, w: 512, h: 384, points: POINTS, depths: DEPTHS, clips };
}
