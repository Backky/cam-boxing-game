import * as THREE from 'three';
import { createGlove, orientGlove } from './glove.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const damp = (k, dt) => 1 - Math.exp(-k * dt);
export const HOME = V(0, 1.56, 1.12); // the player's eyes when standing neutral
const SHOULDER_DROP = 0.27;
const FOREARM = 0.29;
const GLOVE_GAP = 0.17; // closest two glove centres can get
const FIST = 0.11, FIST_R = 0.066; // centre of the fist from the wrist, and its radius
const OUT = 0.09, HOLD = 0.05, BACK = 0.2;

const squash = (v, limit) => limit * Math.tanh(v / limit);
/** Real hand position (metres from mid-shoulder) to a spot in view, easing toward the screen edge so raised or wide hands stay visible. */
function toView(x, y, f, camera) {
  const d = 0.5 + f * 0.66, halfH = Math.tan(camera.fov * Math.PI / 360) * d;
  const v = (y - SHOULDER_DROP) * 0.8 - 0.04 - Math.max(0, -y - 0.3) * 0.6; // hanging arms drop out of view, as they do in life
  return V(squash(x * 1.25, halfH * camera.aspect * 0.85), v > 0 ? squash(v, halfH * 0.42) : v, -d);
}

/** First-person view: camera follows the tracked head, gloves follow the tracked wrists. */
export class PlayerView {
  constructor(scene, camera) {
    this.camera = camera;
    this.head = HOME.clone(); this.shake = 0; this.kick = V(); this.fall = 0;
    const skin = new THREE.MeshPhysicalMaterial({ color: '#b98262', roughness: 0.55 });
    const tube = (a, b) => { const g = new THREE.CylinderGeometry(a, b, 1, 28, 1, true); g.translate(0, -0.5, 0); return g; };
    const foreGeo = tube(0.034, 0.047), upperGeo = tube(0.047, 0.058), jointGeo = new THREE.SphereGeometry(0.047, 24, 16);
    this.hands = {};
    for (const hand of ['L', 'R']) {
      const glove = createGlove(hand, '#b3161c'), fore = new THREE.Mesh(foreGeo, skin), upper = new THREE.Mesh(upperGeo, skin), joint = new THREE.Mesh(jointGeo, skin);
      fore.castShadow = upper.castShadow = true;
      scene.add(glove, fore, upper, joint);
      this.hands[hand] = { glove, fore, upper, joint, parts: [glove, fore, upper, joint], shoulder: V(), pos: V(), free: V(), vel: V(), touching: {}, t: 9, punch: null, dir: V(0, 0, -1) };
    }
    this.contacts = []; // gloves on him this frame
    this.home = { L: V(-0.15, -0.02, 0.2), R: V(0.15, -0.04, 0.16) };
  }

  /** Camera mode: the glove goes exactly where the player's hand goes, with no canned motion. */
  trackHand(H, side, tr, head, fall, dt) {
    H.t += dt;
    const t = tr ?? { x: side * 0.25, y: -0.5, f: 0, ex: side * 0.24, ey: -0.28, ef: 0 };
    const base = HOME.clone().add(V(head.x * 0.85, -head.duck * 0.95 - fall * 0.9 - this.look * 0.6, head.back * 0.8));
    // The camera image is already old when it arrives, so look slightly ahead along a real movement (never on jitter).
    const lead = t.vel && t.speed > 0.35 ? Math.min(0.09, 0.045 + (performance.now() - t.at) / 1000) : 0;
    const at = (k) => t[k] + (lead ? t.vel[k] * lead : 0);
    const pos = toView(at('x'), at('y'), Math.min(0.55, Math.max(0, at('f'))), this.camera);
    const a = damp(70, dt);
    H.free.lerp(pos.add(base), a);
    H.pos.copy(H.free);
    // The forearm points the way the real one does: straight down when the arms hang, up in guard, forward in a punch.
    const dir = V(t.x - t.ex, t.y - t.ey, t.ef - t.f);
    if (dir.lengthSq() > 1e-4) H.dir.lerp(dir.normalize(), a).normalize();
    this.reachHim(H, side);
    // The shoulder line turns with the player's stance.
    H.shoulder.copy(base).add(V(side * 0.2 * Math.cos(this.yaw), -SHOULDER_DROP, 0.1 - (t.sf ?? 0)));
  }

  /** A webcam can't tell exactly how far a fist travelled, so a punch that connects is carried the last stretch to him. */
  reachHim(H, side) {
    const p = H.punch;
    if (!p || p.outcome === 'slip' || !H.aimAt || H.t > OUT + HOLD + 0.14) return;
    const k = H.t < OUT ? 1 - (1 - H.t / OUT) ** 2 : H.t < OUT + HOLD ? 1 : 1 - (H.t - OUT - HOLD) / 0.14;
    const { point, radius } = H.aimAt(), aim = this.aimOf(p.kind, side, point.clone().sub(H.shoulder).normalize());
    H.pos.lerp(point.addScaledVector(aim, -(radius + FIST_R + FIST - 0.015)), k);
    H.dir.lerp(aim, k * 0.7).normalize();
  }

  aimOf(kind, side, straight) {
    if (kind === 'hook') return V(-side * 0.85, 0.02, -0.5).normalize();
    if (kind === 'overhand') return V(-side * 0.35, -0.5, -0.8).normalize();
    return kind === 'uppercut' ? V(-side * 0.1, 0.72, -0.7).normalize() : straight;
  }

  /** Stop gloves at his body. Fills this.contacts with what was touched, how hard and from where. */
  collide(solids, dt) {
    this.contacts.length = 0;
    for (const hand of ['L', 'R']) {
      const H = this.hands[hand], fist = V(), q = V(), ab = V(), n = V();
      const landing = H.punch && H.punch.outcome === 'hit' && H.t < OUT + HOLD + 0.14;
      fist.copy(H.pos).addScaledVector(H.dir, FIST);
      if (H.last && dt > 0) H.vel.lerp(fist.clone().sub(H.last).divideScalar(dt), 0.6);
      const was = H.last?.clone() ?? fist.clone();
      H.last = fist.clone();
      for (const part in H.touching) if ((H.touching[part] -= dt) <= 0) delete H.touching[part];
      // Follow the whole path since the last frame, so a fast fist can't jump through him.
      const steps = Math.min(12, Math.ceil(was.distanceTo(fist) / 0.04)) || 1;
      let hit = null;
      for (let i = 1; i <= steps && !hit; i++) {
        const at = was.clone().lerp(fist, i / steps);
        for (let pass = 0; pass < 2; pass++) for (const c of solids) {
          if (landing && c.part === 'arm') continue; // a clean shot goes through his guard
          ab.subVectors(c.b, c.a);
          const u = Math.max(0, Math.min(1, q.subVectors(at, c.a).dot(ab) / (ab.lengthSq() || 1)));
          q.copy(c.a).addScaledVector(ab, u);
          n.subVectors(at, q);
          const d = n.length(), pen = c.r + FIST_R - 0.012 - d;
          if (pen <= 0) continue;
          if (d < 1e-4) n.set(0, 0, 1);
          n.normalize(); if (n.z < 0.15) { n.z = 0.15; n.normalize(); } // always stops on the player's side of him
          at.addScaledVector(n, pen);
          hit = { hand, part: c.part, n: n.clone(), point: q.clone().addScaledVector(n, c.r), pen };
        }
        if (hit) { hit.pen = at.distanceTo(fist); H.pos.add(at.sub(fist)); }
      }
      if (!hit) continue;
      hit.speed = Math.max(0, -H.vel.dot(hit.n)); hit.vel = H.vel.clone();
      hit.fresh = !(hit.part in H.touching);
      H.touching[hit.part] = 0.3;
      this.contacts.push(hit);
    }
  }

  /** Two gloves can't share the same space: ease them apart along the line between them. */
  separate() {
    const { L, R } = this.hands, gap = R.pos.clone().sub(L.pos), d = gap.length();
    if (d >= GLOVE_GAP) return;
    if (d < 0.02) gap.set(1, 0, 0);
    gap.normalize().multiplyScalar((GLOVE_GAP - d) / 2);
    L.pos.sub(gap); R.pos.add(gap);
  }

  /** Lays out glove, forearm, elbow and upper arm as one connected arm. */
  place(H, side) {
    const v = Math.abs(H.dir.y);
    H.glove.position.copy(H.pos);
    orientGlove(H.glove, H.dir, V(side * v * 0.9, 1 - 0.8 * v, 0.1));
    const elbow = H.pos.clone().addScaledVector(H.dir, -FOREARM);
    this.bone(H.fore, H.pos.clone().addScaledVector(H.dir, -0.07), elbow);
    this.bone(H.upper, elbow, H.shoulder);
    H.joint.position.copy(elbow);
  }

  bone(mesh, from, to) {
    const d = from.clone().sub(to), len = d.length();
    mesh.position.copy(from); mesh.scale.set(1, len, 1);
    mesh.quaternion.setFromUnitVectors(V(0, 1, 0), d.divideScalar(len || 1));
  }

  setVisible(v) { for (const h of Object.values(this.hands)) for (const m of h.parts) m.visible = v; }
  /** @param aimAt returns the current centre and radius of what is being hit, so the glove stays on him as he moves */
  punch(p, aimAt) { Object.assign(this.hands[p.hand], { t: 0, punch: p, aimAt, from: this.hands[p.hand].pos.clone() }); }
  /** Where a glove is touching, and which way it is going. */
  fist(hand) { const H = this.hands[hand]; return { point: H.pos.clone().addScaledVector(H.dir, FIST + FIST_R), dir: H.dir.clone() }; }
  reset() { for (const H of Object.values(this.hands)) { H.punch = null; H.t = 9; H.last = null; H.touching = {}; } this.contacts.length = 0; }
  hurt(ev) {
    const s = ev.guard ? 0.25 : Math.min(1, ev.dmg / 12), side = ev.hand === 'L' ? 1 : -1;
    this.shake = Math.max(this.shake, s);
    this.kick.x += (ev.kind === 'hook' ? -side * 0.35 : 0) * s;
    this.kick.y += (ev.kind === 'uppercut' ? 0.35 : ev.kind === 'straight' ? 0.18 : 0) * s;
  }

  update(dt, motion, downed, watchFloor = false, live = false, solids = null) {
    const h = motion.head, goal = HOME.clone().add(V(h.x, -h.duck, h.back));
    this.yaw = motion.body?.yaw ?? 0;
    this.head.lerp(goal, damp(30, dt));
    this.shake *= Math.exp(-dt * 7); this.kick.multiplyScalar(Math.exp(-dt * 8));
    this.fall += ((downed ? 1 : 0) - this.fall) * damp(4, dt);
    this.look = (this.look ?? 0) + ((watchFloor ? 1 : 0) - (this.look ?? 0)) * damp(3, dt);
    const n = performance.now(), sh = this.shake * 0.03, f = this.fall;
    const cam = this.camera;
    cam.position.set(this.head.x + Math.sin(n * 0.09) * sh, this.head.y - f * 1.15 + Math.cos(n * 0.11) * sh, this.head.z + f * 0.5);
    cam.rotation.set(-0.05 - this.look * 0.5 + this.kick.y + f * 0.45, this.kick.x - h.x * 0.2, -h.roll * 0.45 + this.kick.x * 0.5 + f * 0.25, 'YXZ');

    // Shoulders trail the head: slipping moves the torso too, but less.
    const mid = HOME.clone().add(V(h.x * 0.75, -h.duck * 0.95 - SHOULDER_DROP - f * 0.9 - this.look * 0.75, h.back * 0.8));
    for (const hand of ['L', 'R']) {
      const H = this.hands[hand], side = hand === 'L' ? -1 : 1, tr = motion.hands[hand], rest = this.home[hand];
      if (live) { this.trackHand(H, side, tr, h, f, dt); continue; }
      const w = tr ? V(tr.x, tr.y, -tr.f - 0.14) : V(rest.x, rest.y, -rest.z - 0.14); // nudged forward so the guard stays in view
      w.x = side * Math.max(side * w.x, 0.02);
      const pos = w.add(mid);
      H.t += dt;
      const ex = H.t < OUT ? 1 - (1 - H.t / OUT) ** 2 : H.t < OUT + HOLD ? 1 : Math.max(0, 1 - (H.t - OUT - HOLD) / BACK);
      const shoulder = mid.clone().add(V(side * 0.19, 0, 0.04));
      if (ex > 0 && H.punch) {
        const { kind } = H.punch, arc = Math.sin(Math.min(1, H.t / OUT) * Math.PI);
        const { point, radius } = H.aimAt(), aim = this.aimOf(kind, side, point.clone().sub(shoulder).normalize());
        const contact = point.addScaledVector(aim, -(radius + FIST_R + FIST - 0.015));
        const start = H.t < OUT ? H.from : pos;
        pos.copy(start.clone().lerp(contact, ex));
        if (kind === 'hook') pos.x += side * arc * 0.16;
        if (kind === 'uppercut') pos.y -= arc * 0.12;
        H.want = aim;
      } else H.want = null;
      H.pos.lerp(pos, ex > 0 ? 1 : damp(35, dt));

      // Elbow hangs below the wrist in guard and lines up behind it when extended.
      const elbow = shoulder.clone().lerp(H.pos, 0.42).add(V(side * 0.07, -0.17 * (1 - ex * 0.8), 0.02));
      const dir = H.pos.clone().sub(elbow).normalize();
      if (H.want) dir.lerp(H.want, ex * 0.85).normalize();
      H.dir.lerp(dir, damp(40, dt)).normalize();
      H.shoulder.copy(shoulder);
    }
    if (live) this.separate();
    if (solids) this.collide(solids, dt); else for (const H of Object.values(this.hands)) H.last = null;
    this.place(this.hands.L, -1); this.place(this.hands.R, 1);
  }
}
