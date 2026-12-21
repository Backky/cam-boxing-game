import * as THREE from 'three';
import { basePose } from './rig.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Your own fighter, facing you like a mirror and copying your tracked body. */
export class Mirror {
  constructor(rig) {
    this.rig = rig; this.pose = basePose(); this.base = basePose(); this.t = 0;
    this.body = { yaw: 0, tilt: 0 };
    this.arms = { L: { upper: new THREE.Vector3(), fore: new THREE.Vector3() }, R: { upper: new THREE.Vector3(), fore: new THREE.Vector3() } };
    this.head = { x: 0, duck: 0, back: 0, roll: 0 };
  }

  update(dt, motion) {
    this.t += dt;
    const p = this.pose, h = this.head, k = 1 - Math.exp(-dt * 25);
    for (const key in h) h[key] += (motion.head[key] - h[key]) * k;
    const duck = clamp(h.duck, -0.05, 0.42);
    p.pelvis.set(h.x * 0.55, 0.84 - duck * 0.75, 0);
    const b = this.body, live = motion.body ?? { yaw: 0, tilt: 0 };
    b.yaw += (live.yaw - b.yaw) * k; b.tilt += (clamp(live.tilt, -0.6, 0.6) - b.tilt) * k;
    p.yaw = b.yaw; p.hipYaw = b.yaw * 0.6; p.pitch = 0.06 + duck * 0.6 - h.back * 0.6; p.roll = -b.tilt;
    p.headPitch = 0.05; p.headYaw = b.yaw * 0.15; p.headRoll = -h.roll;
    // Feet follow the stance: the lead foot nearer the camera.
    const lead = Math.sin(b.yaw) * 0.26;
    p.lf.set(0.14, 0.1, -lead); p.rf.set(-0.14, 0.1, lead); p.heel = 0;
    // As in a mirror, your left hand is on the left of the picture, which is his right.
    for (const [mine, his] of [['L', 'R'], ['R', 'L']]) {
      const t = motion.hands[mine], a = this.arms[his];
      if (!t || t.sx === undefined) { a.upper.set(his === 'L' ? 0.15 : -0.15, -1, 0); a.fore.set(0, -1, 0.1); } else {
        a.upper.set(t.ex - t.sx, t.ey - t.sy, t.ef - t.sf); a.fore.set(t.x - t.ex, t.y - t.ey, t.f - t.ef);
        if (a.upper.lengthSq() < 1e-5) a.upper.set(0, -1, 0);
        if (a.fore.lengthSq() < 1e-5) a.fore.set(0, 1, 0);
      }
      a.upper.normalize(); a.fore.normalize();
    }
    p.arms = this.arms;
    this.rig.solve(p);
  }
}

/** Camera for the mirror view: far enough back to see head to foot. */
export function mirrorCamera(camera) {
  camera.position.set(0, 1.3, 2.35);
  camera.rotation.set(-0.12, 0, 0, 'YXZ');
}
