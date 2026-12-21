import * as THREE from 'three';
import { basePose } from './rig.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Your own fighter, facing you like a mirror and copying your tracked body. */
export class Mirror {
  constructor(rig) {
    this.rig = rig; this.pose = basePose(); this.base = basePose(); this.t = 0;
    this.head = { x: 0, duck: 0, back: 0, roll: 0 };
  }

  update(dt, motion) {
    this.t += dt;
    const p = this.pose, h = this.head, k = 1 - Math.exp(-dt * 25);
    for (const key in h) h[key] += (motion.head[key] - h[key]) * k;
    const duck = clamp(h.duck, -0.05, 0.42);
    p.pelvis.set(h.x * 0.55, 0.84 - duck * 0.75, 0);
    p.hipYaw = -0.2; p.yaw = 0; p.pitch = 0.08 + duck * 0.6 - h.back * 0.6; p.roll = -h.x * 1.1;
    p.headPitch = 0.05; p.headYaw = 0; p.headRoll = -h.roll;
    // As in a mirror, your left hand is on the left of the picture, which is his right.
    const cx = h.x * 0.95, cy = 1.36 - duck, breathe = Math.sin(this.t * 2) * 0.004;
    for (const [mine, hand, pole] of [['L', p.rh, p.rp], ['R', p.lh, p.lp]]) {
      const t = motion.hands[mine], side = mine === 'L' ? -1 : 1;
      if (!t) { hand.set(cx + side * 0.24, cy - 0.52, 0.06); pole.set(side * 0.3, 0, -1); continue; }
      const lift = 0.03 - (1.56 - 0.2 - 1.36);
      hand.set(cx + t.x * 1.08, cy + t.y * 1.08 + lift + breathe, 0.06 + t.f * 0.95);
      const ex = t.ex ?? side * 0.24, ey = t.ey ?? -0.28;
      pole.set(cx + ex * 1.08 - (cx + side * 0.2 + hand.x) / 2, cy + ey - (cy + hand.y) / 2, (t.ef ?? 0) - t.f / 2 - 0.05);
      if (pole.lengthSq() < 1e-4) pole.set(side, -1, 0);
      pole.normalize();
    }
    this.rig.solve(p);
  }
}

/** Camera for the mirror view: far enough back to see head to foot. */
export function mirrorCamera(camera) {
  camera.position.set(0, 1.3, 2.35);
  camera.rotation.set(-0.12, 0, 0, 'YXZ');
}
