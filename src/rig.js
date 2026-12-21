import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { createSkin } from './blood.js';
import { createGlove, orientGlove } from './glove.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const q1 = Q(), q2 = Q(), q3 = Q();
const a = V(), b = V(), c = V(), d = V(), n0 = V(), n1 = V(), S = V(), T = V(), E = V(), P = V(), R1 = V(), R2 = V();

/** Apply a world-space rotation to a bone. */
function rotateWorld(bone, q) {
  bone.getWorldQuaternion(q2).premultiply(q);
  setWorld(bone, q2);
}
function setWorld(bone, q) {
  bone.parent.getWorldQuaternion(q3).invert();
  bone.quaternion.copy(q3.multiply(q));
  bone.updateWorldMatrix(false, true);
}
function aim(bone, child, target) {
  bone.getWorldPosition(a);
  child.getWorldPosition(b).sub(a).normalize();
  c.copy(target).sub(a).normalize();
  rotateWorld(bone, q1.setFromUnitVectors(b, c));
}
/** Two-bone IK that keeps the elbow/knee hinge axis the artist modelled. */
function limb(up, mid, end, target, pole, l1, l2) {
  up.getWorldPosition(S); T.copy(target);
  const max = (l1 + l2) * 0.995;
  d.copy(T).sub(S);
  let D = d.length();
  if (D > max) { d.multiplyScalar(max / D); D = max; T.copy(S).add(d); }
  d.normalize();
  const x = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  P.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
  E.copy(S).addScaledVector(d, x).addScaledVector(P, h);
  aim(up, mid, E);
  const axis = R1.copy(E).sub(S).normalize();
  mid.getWorldPosition(a); end.getWorldPosition(b).sub(a);
  n0.crossVectors(axis, b).normalize();
  n1.crossVectors(axis, R2.copy(T).sub(E)).normalize();
  if (n0.lengthSq() > 0.5 && n1.lengthSq() > 0.5) {
    const ang = Math.atan2(c.crossVectors(n0, n1).dot(axis), n0.dot(n1));
    rotateWorld(up, q1.setFromAxisAngle(axis, ang));
  }
  aim(mid, end, T);
}

const texLoader = new THREE.TextureLoader();
const manager = new THREE.LoadingManager();
// The FBX refers to raw .tga files we don't ship; our own WebP textures are attached below.
manager.setURLModifier((u) => (/\.(tga|png|jpe?g|bmp)$/i.test(u) ? 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' : u));
const fbxLoader = new FBXLoader(manager);

async function material(name) {
  const tex = (kind) => texLoader.loadAsync(`./models/textures/${name}_${kind}.webp`);
  if (/opacity/.test(name)) {
    const map = await tex('color');
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8 });
  }
  const [map, normalMap] = await Promise.all([tex('color'), tex('normal')]);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return new THREE.MeshPhysicalMaterial({ map, normalMap, roughness: 0.55, envMapIntensity: 0.7 });
}

/** A full pose in metres and radians, relative to the rig root (facing +Z, his left is +X). */
export const basePose = () => ({
  pelvis: V(0, 0.8, 0), hipYaw: -0.55, yaw: -0.5, pitch: 0.2, roll: 0,
  headYaw: 0, headPitch: 0.1, headRoll: 0, jaw: 0,
  lh: V(0.14, 1.36, 0.36), rh: V(-0.1, 1.36, 0.26),
  lp: V(0.45, -1, 0), rp: V(-0.45, -1, 0),
  lf: V(0.13, 0.1, 0.22), rf: V(-0.15, 0.135, -0.24), heel: 0.35,
});

export async function loadRig(id, gloveColor) {
  const fbx = await fbxLoader.loadAsync(`./models/Sports_Male_${id}.fbx`);
  let skin;
  fbx.traverse((o) => { if (o.isSkinnedMesh) skin = o; });
  const names = [].concat(skin.material).map((m) => m.name);
  skin.material = await Promise.all([].concat(skin.material).map((m) => material(m.name)));
  const flesh = createSkin();
  skin.material.forEach((m, i) => { if (/head|body/.test(names[i])) flesh.patch(m, /head/.test(names[i])); });
  skin.castShadow = skin.receiveShadow = true;
  skin.frustumCulled = false;
  fbx.scale.setScalar(0.01);
  const root = new THREE.Group();
  root.add(fbx);

  const B = {}, bind = [];
  fbx.traverse((o) => {
    if (!o.isBone) return;
    B[o.name.replace('Bip01_', '')] = o;
    bind.push([o, o.position.clone(), o.quaternion.clone()]);
  });
  root.updateMatrixWorld(true);
  const hips = B.Bip01;
  const wq = (x) => x.getWorldQuaternion(Q());
  const dist = (x, y) => x.getWorldPosition(V()).distanceTo(y.getWorldPosition(V()));
  const L = {
    arm1: dist(B.L_UpperArm, B.L_Forearm), arm2: dist(B.L_Forearm, B.L_Hand),
    leg1: dist(B.L_Thigh, B.L_Calf), leg2: dist(B.L_Calf, B.L_Foot),
  };
  const bindQ = { head: wq(B.Head), L: wq(B.L_Foot), R: wq(B.R_Foot) };
  const gloves = { L: createGlove('L', gloveColor), R: createGlove('R', gloveColor) };
  root.add(gloves.L, gloves.R);

  const eu = new THREE.Euler(0, 0, 0, 'YXZ'), rq = Q(), ri = Q(), pole = V(), dir = V(), up = V();
  // A rotation given in the rig's own axes, expressed in world space.
  const local = (x, y, z) => Q().setFromEuler(eu.set(x, y, z)).premultiply(rq).multiply(ri);
  const toWorld = (v) => root.localToWorld(v.clone());

  function solve(p) {
    for (const [o, pos, q] of bind) { o.position.copy(pos); o.quaternion.copy(q); }
    B.L_Hand.scale.setScalar(0.45); B.R_Hand.scale.setScalar(0.45); // fingers live inside the glove
    root.updateMatrixWorld(true);
    root.getWorldQuaternion(rq); ri.copy(rq).invert();

    hips.position.copy(hips.parent.worldToLocal(toWorld(p.pelvis)));
    hips.updateWorldMatrix(false, true);
    rotateWorld(hips, local(0, p.hipYaw, 0));
    for (const s of [B.Spine1, B.Spine2]) rotateWorld(s, local(p.pitch / 2, (p.yaw - p.hipYaw) / 2, p.roll / 2));

    // The collar bones hang from the neck on this skeleton. Remember where the chest puts them, so turning
    // the head does not drag the shoulders round with it.
    const collars = ['L', 'R'].map((k) => { const c = B[`${k}_Clavicle`]; return [c, c.getWorldPosition(V()), wq(c)]; });
    const headGoal = local(p.headPitch, p.headYaw, p.headRoll).multiply(rq).multiply(bindQ.head);
    const delta = headGoal.clone().multiply(wq(B.Head).invert());
    rotateWorld(B.Neck, Q().slerp(delta, 0.45));
    setWorld(B.Head, headGoal);
    for (const [c, at, q] of collars) { c.position.copy(c.parent.worldToLocal(at)); setWorld(c, q); }
    if (p.jaw) { B.MJaw.rotateZ(-p.jaw); B.MJaw.updateWorldMatrix(false, true); }

    for (const s of ['L', 'R']) {
      const left = s === 'L', upper = B[`${s}_UpperArm`], fore = B[`${s}_Forearm`], hand = B[`${s}_Hand`], foot = B[`${s}_Foot`];
      const arm = p.arms?.[s], pull = left ? p.lp : p.rp;
      if (arm) { // follow the directions of a real upper arm and forearm
        const from = root.worldToLocal(upper.getWorldPosition(V()));
        const elbow = from.clone().addScaledVector(arm.upper, L.arm1), wrist = elbow.clone().addScaledVector(arm.fore, L.arm2);
        // An arm across the face passes in front of it. The camera can't see that depth, so add what is missing.
        const face = root.worldToLocal(B.Head.getWorldPosition(V())).add(V(0, 0.1, 0.05));
        let push = 0;
        for (let i = 0; i <= 5; i++) {
          const q = elbow.clone().lerp(wrist, i / 5 * 1.4), flat = Math.hypot(q.x - face.x, q.y - face.y);
          if (flat < 0.19 && q.z > face.z - 0.25) push = Math.max(push, Math.sqrt(0.19 ** 2 - flat ** 2) - (q.z - face.z));
        }
        wrist.z += push; elbow.z += push * 0.6;
        (left ? p.lh : p.rh).copy(wrist); pull.copy(elbow).sub(from.lerp(wrist, 0.5)).normalize();
        if (pull.lengthSq() < 0.5) pull.set(left ? 0.4 : -0.4, -1, 0).normalize();
      }
      const target = toWorld(left ? p.lh : p.rh);
      // The shoulder blade follows the hand a little so reaches look full.
      const sh = upper.getWorldPosition(V()), reach = target.clone().sub(sh), far = reach.length();
      aim(B[`${s}_Clavicle`], upper, sh.add(reach.multiplyScalar(0.06 * Math.min(1, far / 0.5) / far)));
      limb(upper, fore, hand, target, pole.copy(left ? p.lp : p.rp).applyQuaternion(rq), L.arm1, L.arm2);

      limb(B[`${s}_Thigh`], B[`${s}_Calf`], foot, toWorld(left ? p.lf : p.rf), pole.set(left ? 0.25 : -0.55, 0, 1).applyQuaternion(rq), L.leg1, L.leg2);
      setWorld(foot, local(left ? 0 : p.heel, left ? -0.05 : -0.75, 0).multiply(rq).multiply(bindQ[s]));

      const g = gloves[s], wrist = hand.getWorldPosition(V());
      dir.subVectors(wrist, fore.getWorldPosition(R2)).applyQuaternion(ri).normalize();
      g.position.copy(root.worldToLocal(wrist));
      const v = Math.abs(dir.y);
      orientGlove(g, dir, up.set((left ? 0.9 : -0.9) * v, 1 - 0.8 * v, 0.05));
    }
  }

  /** Solid shapes for gloves to hit, in world metres: capsules from a to b with radius r. */
  function colliders() {
    const at = (bone, y = 0, z = 0) => offset(B[bone], 0, y, z);
    const list = [
      { part: 'head', a: at('Head', 0.06, 0.03), b: at('Head', 0.12, 0.035), r: 0.103 },
      { part: 'body', a: at('Pelvis', 0.06, 0.02), b: at('Spine2', 0.08, 0.02), r: 0.15 },
    ];
    for (const s of ['L', 'R']) {
      const elbow = at(`${s}_Forearm`), wrist = at(`${s}_Hand`), fist = gloves[s].localToWorld(V(0, 0, 0.1));
      list.push({ part: 'arm', a: at(`${s}_UpperArm`), b: elbow, r: 0.055 }, { part: 'arm', a: elbow, b: wrist, r: 0.047 }, { part: 'arm', a: wrist, b: fist, r: 0.066 });
    }
    return list;
  }

  /** Push the skin in around a world point. push is a world vector in metres. */
  function dent(point, push, radius = 0.075) {
    const inv = skin.matrixWorld.clone().invert(), p = point.clone().applyMatrix4(inv);
    flesh.u.uDentP.value.copy(p);
    flesh.u.uDentD.value.copy(point).add(push).applyMatrix4(inv).sub(p);
    const local = radius / skin.matrixWorld.getMaxScaleOnAxis();
    flesh.u.uDentK.value = 1 / (local * local);
  }

  /** Mark the skin nearest to a world point. */
  function stain(point, radius, options) {
    const p = skin.worldToLocal(point.clone()), pos = skin.geometry.attributes.position, v = V();
    let best = Infinity, at = 0;
    for (let i = 0; i < pos.count; i += 5) { const q = skin.getVertexPosition(i, v).distanceToSquared(p); if (q < best) { best = q; at = i; } }
    flesh.add(v.fromBufferAttribute(pos, at), radius, options);
  }

  const offset = (bone, x, y, z) => bone.getWorldPosition(V()).add(V(x, y, z).applyQuaternion(wq(root)));
  return {
    root, solve, gloves, flesh, bones: B, colliders, dent, stain,
    headPos: () => offset(B.Head, 0, 0.07, 0.06),
    chestPos: () => offset(B.Spine1, 0, 0.02, 0.1),
  };
}
