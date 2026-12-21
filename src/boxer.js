import * as THREE from 'three';
import { basePose } from './rig.js';

const clamp01 = (t) => Math.min(1, Math.max(0, t));
const ease = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const out = (t) => 1 - (1 - clamp01(t)) ** 3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const spring = () => ({ x: 0, v: 0 });
const step = (s, dt, k = 170, c = 15) => { s.v += (-k * s.x - c * s.v) * dt; s.x += s.v * dt; };

/** Animates a rig from fight state: stance, footwork, punches, blocks, reactions and knockdowns. */
export class Boxer {
  constructor(rig) {
    this.rig = rig;
    this.time = 0;
    this.pose = basePose();
    this.sp = { yaw: spring(), pitch: spring(), roll: spring(), body: spring(), jaw: spring(), pushX: spring(), pushZ: spring(), guard: spring() };
    this.flesh = null;
    this.lunge = 0; this.blockW = 0; this.slipX = 0;
    this.sway = V(); this.aim = V(0, 1.5, 1.1);
    this.feet = { L: { p: V(0.13, 0, 0.22), t: 1 }, R: { p: V(-0.15, 0, -0.24), t: 1 } };
  }

  /** A punch lands. dir is the way the glove was travelling, point where it touched him. */
  hit({ hand, kind, target, power, light = false }, point = null, dir = null) {
    const s = light ? 2 + 2 * power : 4.5 + 8.5 * power, side = hand === 'L' ? 1 : -1; // the player's left glove turns his head to his left
    this.sp.pushZ.v -= s * (target === 'body' ? 0.1 : 0.13);
    this.sp.pushX.v += (dir ? dir.x : 0) * s * 0.12;
    this.sp.guard.v += s * (target === 'body' ? 1.1 : 1.7);
    if (point) this.flesh = { point: point.clone(), dir: (dir ?? V(0, 0, -1)).clone(), size: Math.min(0.034, 0.008 + s * 0.0022), t: 0, target, off: null };
    if (target === 'body') { this.sp.body.v += s * 0.9; this.sp.pitch.v += s * 0.6; this.sp.yaw.v += side * s * 0.25; return; }
    this.sp.jaw.v += s * 0.6;
    if (kind === 'overhand') { this.sp.pitch.v += s * 0.9; this.sp.yaw.v += side * s * 1.1; this.sp.roll.v -= side * s * 0.6; }
    else if (kind === 'straight') { this.sp.pitch.v -= s * 1.25; this.sp.yaw.v += side * s * 0.4; }
    else if (kind === 'hook') { this.sp.yaw.v += side * s * 1.7; this.sp.roll.v -= side * s * 0.8; }
    else this.sp.pitch.v -= s * 1.9;
  }

  /** A glove is leaning on him: he gives way a little instead of being passed through. */
  press({ part, n, pen }, dt) {
    const k = Math.min(0.12, pen) * dt;
    this.sp.pushZ.v -= n.z * k * 90; this.sp.pushX.v -= n.x * k * 90;
    if (part === 'head') { this.sp.pitch.v -= n.z * k * 500; this.sp.yaw.v -= n.x * k * 500; }
    if (part === 'arm') this.sp.guard.v += k * 250;
  }

  /** Skin sinks under the glove, then wobbles back. */
  updateFlesh(dt) {
    const f = this.flesh;
    if (!f) return;
    f.t += dt;
    const base = f.target === 'body' ? this.rig.chestPos() : this.rig.headPos();
    f.off ??= f.point.clone().sub(base);
    const k = f.t < 0.05 ? 1 : Math.exp(-(f.t - 0.05) * 11) * Math.cos((f.t - 0.05) * 38);
    this.rig.dent(base.add(f.off), f.dir.clone().multiplyScalar(f.size * k));
    if (f.t > 0.6) { this.rig.dent(f.point, V()); this.flesh = null; }
  }

  /** @param target world position of the player's head */
  update(dt, o, target, celebrate = false) {
    const T = (this.time += dt), p = this.pose, base = basePose(), rig = this.rig;
    for (let left = dt; left > 0; left -= 0.012) { // small steps keep stiff springs stable on slow frames
      const h = Math.min(left, 0.012);
      for (const k in this.sp) k.startsWith('push') ? step(this.sp[k], h, 55, 9) : k === 'guard' ? step(this.sp[k], h, 120, 13) : step(this.sp[k], h);
    }
    const pushX = Math.max(-0.2, Math.min(0.2, this.sp.pushX.x)), pushZ = Math.max(-0.3, Math.min(0.08, this.sp.pushZ.x));
    const down = o.state === 'down', rising = o.state === 'rise';
    const fall = down ? clamp01(o.t / 0.75) : rising ? 1 - ease(o.t / 1.4) : 0;
    rig.root.rotation.set(0, 0, 0); rig.root.position.set(0, 0, 0); rig.root.updateMatrixWorld();

    // Bounce and drift, calmer while loading a punch.
    const m = o.move, windup = o.state === 'windup', striking = o.state === 'strike', recovering = o.state === 'recover';
    const punching = !!m && (windup || striking || recovering);
    const bob = Math.sin(T * 7.4) * 0.012 * (1 - fall) * (punching ? 0.3 : 1);
    if (!punching && !down) {
      this.sway.lerp(V(Math.sin(T * 0.55) * 0.14 + Math.sin(T * 1.3) * 0.05, 0, Math.sin(T * 0.8) * 0.06), 1 - Math.exp(-dt * 2.5));
    }
    this.slipX += ((o.react?.kind === 'slip' ? o.react.dir * 0.24 : 0) - this.slipX) * (1 - Math.exp(-dt * 20));
    this.blockW += ((o.state === 'block' ? 1 : 0) - this.blockW) * (1 - Math.exp(-dt * 24));

    let lunge = 0, crouch = 0, yaw = base.yaw, pitch = base.pitch, roll = Math.sin(T * 1.9) * 0.05;
    const { lh, rh, lp, rp } = base;
    lh.y += Math.sin(T * 3.1) * 0.012; rh.y += Math.sin(T * 3.1 + 1) * 0.012; lh.z += Math.sin(T * 2.3) * 0.02;

    if (this.blockW > 0.01) {
      if (o.react) this.blockLow = o.react.target === 'body';
      const y = this.blockLow ? 1.12 : 1.44;
      lh.lerp(V(0.085, y, 0.27), this.blockW); rh.lerp(V(-0.085, y, 0.25), this.blockW);
      crouch += 0.05 * this.blockW; pitch += 0.1 * this.blockW;
    }
    if (o.state === 'stun') {
      const k = Math.sin(clamp01(o.t / 0.38) * Math.PI);
      lunge = -0.12 * k; lh.y -= 0.1 * k; rh.y -= 0.12 * k; lh.x += 0.05 * k;
    }

    // Phase weights: w = how loaded, s = how extended.
    let w = 0, s = 0;
    if (punching) {
      if (windup) w = ease(o.t / (o.windup * 0.75));
      else if (striking) { w = 1; s = out(o.t / m.strike); }
      else s = 1 - ease(o.t / m.recover);
      const left = m.hand === 'L', side = left ? 1 : -1, hook = m.kind === 'hook', upper = m.kind === 'uppercut', body = m.target === 'body';
      const neutral = yaw, load = (left ? 0.17 : -0.22) * w * (1 - s), drive = left ? (hook ? -1.0 : -0.8) : 0.6;
      yaw = neutral + load + (drive - neutral) * s;
      lunge = (hook || upper ? 0.34 : 0.24) * s - 0.05 * w * (1 - s);
      pitch += 0.16 * s + (body ? 0.18 * Math.max(w, s) : 0);
      crouch = (upper ? 0.12 : 0.04) * w * (1 - s) + (body ? 0.12 * Math.max(w, s) : 0);
      roll -= side * 0.12 * w * (1 - s);
    }
    this.lunge = punching ? lunge : this.lunge + (lunge - this.lunge) * (1 - Math.exp(-dt * 14));

    p.pelvis.set(this.sway.x + this.slipX * 0.6 + pushX, base.pelvis.y + bob - crouch, this.sway.z + this.lunge - this.sp.body.x * 0.14 + pushZ);
    // Guard hands travel with the torso.
    for (const h of [lh, rh]) { h.x += p.pelvis.x + this.slipX * 0.5; h.y += bob - crouch * 0.8; h.z += this.sway.z + this.lunge * 0.85 + pushZ * 0.8; }
    // A clean shot jolts his guard open for a moment.
    const loose = Math.max(-0.3, Math.min(1.2, this.sp.guard.x));
    lh.x += loose * 0.09; rh.x -= loose * 0.09; lh.y -= loose * 0.13; rh.y -= loose * 0.13; lh.z -= loose * 0.04; rh.z -= loose * 0.04;

    if (punching) {
      const left = m.hand === 'L', side = left ? 1 : -1, hand = left ? lh : rh, pole = left ? lp : rp;
      const hook = m.kind === 'hook', upper = m.kind === 'uppercut', body = m.target === 'body';
      // His aim freezes once the punch is launched, so dodging visibly works.
      if (windup) this.aim.copy(target);
      const goal = this.aim.clone();
      if (body) goal.y -= 0.42;
      const from = V(side * (hook ? 0.75 : 0.1), upper ? -0.85 : 0, hook || upper ? -0.55 : -1).normalize();
      const contact = goal.addScaledVector(from, 0.24); // the wrist sits a glove length behind the knuckles
      const coil = hook ? V(side * 0.24, body ? -0.24 : -0.02, -0.12) : upper ? V(side * 0.06, -0.36, -0.08) : V(side * 0.05, -0.02, -0.12);
      hand.addScaledVector(coil, w * (1 - s)).lerp(contact, s);
      if (striking) {
        const arc = Math.sin(s * Math.PI);
        if (hook) hand.x += side * arc * 0.2;
        if (upper) { hand.y -= arc * 0.16; hand.z -= arc * 0.05; }
      }
      if (hook) pole.set(side, 0.05, -0.2);
    }
    if (celebrate) {
      lh.set(0.3, 1.95, 0.05); rh.set(-0.3, 1.95 + Math.sin(T * 6) * 0.04, 0.05);
      lp.set(1, 0, 0.2); rp.set(-1, 0, 0.2); yaw = 0; pitch = -0.05;
    }

    p.hipYaw = base.hipYaw + (yaw - base.yaw) * 0.5;
    p.yaw = yaw + this.sp.yaw.x * 0.25;
    p.pitch = pitch + this.sp.body.x * 0.5 + Math.max(-0.3, this.sp.pitch.x * 0.22);
    p.roll = roll - this.slipX * 1.6 + this.sp.roll.x * 0.2;
    p.headYaw = this.sp.yaw.x * 0.9;
    p.headPitch = 0.14 + this.sp.pitch.x * 0.7;
    p.headRoll = -this.slipX * 0.6 + this.sp.roll.x * 0.6;
    p.jaw = clamp01(this.sp.jaw.x) * 0.3;
    p.lh.copy(lh); p.rh.copy(rh); p.lp.copy(lp); p.rp.copy(rp);
    this.stepFeet(dt, p);
    if (fall > 0) this.applyFall(fall, p);
    rig.solve(p);
    this.updateFlesh(dt);
    rig.flesh.update(dt);
  }

  /** Feet stay planted and take small steps when the hips drift away from them. */
  stepFeet(dt, p) {
    const want = {
      L: V(p.pelvis.x + 0.13, 0, this.sway.z + this.lunge * 0.95 + 0.22 + this.sp.pushZ.x * 0.8),
      R: V(p.pelvis.x - 0.15, 0, this.sway.z + this.lunge * 0.3 - 0.24 + this.sp.pushZ.x * 0.8),
    };
    for (const s of ['L', 'R']) {
      const f = this.feet[s], other = this.feet[s === 'L' ? 'R' : 'L'], gap = f.p.distanceTo(want[s]);
      if (f.t >= 1 && gap > 0.07 && (other.t >= 0.6 || gap > 0.2)) { f.from = f.p.clone(); f.t = 0; }
      if (f.t < 1) { f.t = Math.min(1, f.t + dt / 0.16); f.p.lerpVectors(f.from, want[s], ease(f.t)); }
      const lift = f.t < 1 ? Math.sin(f.t * Math.PI) * 0.045 : 0;
      (s === 'L' ? p.lf : p.rf).set(f.p.x, (s === 'L' ? 0.1 : 0.135) + lift, f.p.z);
    }
    p.heel = 0.35;
  }

  /** Knees buckle, then he goes over onto his back. f runs 0 (standing) to 1 (flat). */
  applyFall(f, p) {
    const buckle = ease(f / 0.45), over = ease((f - 0.2) / 0.8), limp = ease((f - 0.1) / 0.7);
    p.lh.lerp(V(0.62, 0.95, -0.02), limp); p.rh.lerp(V(-0.66, 1.05, -0.04), limp);
    p.lp.lerp(V(0.6, 0, -0.5), limp); p.rp.lerp(V(-0.6, 0, -0.5), limp);
    p.pelvis.y -= 0.22 * buckle * (1 - over);
    p.pelvis.x *= 1 - over; p.pelvis.z *= 1 - over;
    p.pitch += 0.25 * buckle * (1 - over) - p.pitch * over;
    p.yaw *= 1 - over * 0.8; p.hipYaw *= 1 - over * 0.8; p.roll *= 1 - over;
    p.headPitch += 0.35 * buckle * (1 - over) - 0.1 * over; p.headYaw += 0.45 * over;
    p.lf.lerp(V(0.2, 0.06, 0.12), over); p.rf.lerp(V(-0.17, 0.14, 0.3), over); p.heel *= 1 - over;
    this.rig.root.rotation.x = -Math.PI / 2 * over;
    this.rig.root.position.set(0, 0.13 * over, 0.35 * over);
  }
}
