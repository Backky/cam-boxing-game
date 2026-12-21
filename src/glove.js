import * as THREE from 'three';

// A boxing glove sculpted as a signed distance field, then meshed with surface nets.
// Origin is the wrist, fist points +Z, back of the hand +Y, thumb on -X (left hand).
const cap = (p, a, b, ra, rb = ra) => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2];
  const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (ra + (rb - ra) * h);
};
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

function sdf(p) {
  let d = cap(p, [0, 0.004, 0.045], [0, 0.012, 0.115], 0.052, 0.063);
  d = smin(d, cap(p, [-0.024, -0.012, 0.142], [0.026, -0.012, 0.142], 0.053), 0.035);
  d = smin(d, cap(p, [-0.02, -0.04, 0.105], [0.022, -0.04, 0.105], 0.036), 0.02);
  d = smin(d, cap(p, [-0.046, -0.022, 0.05], [-0.062, -0.038, 0.118], 0.025, 0.024), 0.01);
  const cuff = Math.max(cap(p, [0, 0, -0.13], [0, 0, 0.03], 0.053, 0.043), -0.095 - p[2]);
  return smin(d, cuff, 0.018);
}

function mesh() {
  const h = 0.005, min = [-0.1, -0.095, -0.11], n = [40, 37, 65];
  const at = (i, j, k) => i + n[0] * (j + n[1] * k);
  const f = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
    f[at(i, j, k)] = sdf([min[0] + i * h, min[1] + j * h, min[2] + k * h]);
  }
  const pos = [], idx = [], id = new Int32Array(f.length).fill(-1);
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let c = 0, x = 0, y = 0, z = 0;
    const edge = (a, b, o, ax) => {
      const fa = f[a], fb = f[b];
      if ((fa < 0) === (fb < 0)) return;
      const t = fa / (fa - fb);
      c++;
      x += o[0] + (ax === 0 ? t : 0); y += o[1] + (ax === 1 ? t : 0); z += o[2] + (ax === 2 ? t : 0);
    };
    for (let u = 0; u < 2; u++) for (let v = 0; v < 2; v++) {
      edge(at(i, j + u, k + v), at(i + 1, j + u, k + v), [0, u, v], 0);
      edge(at(i + u, j, k + v), at(i + u, j + 1, k + v), [u, 0, v], 1);
      edge(at(i + u, j + v, k), at(i + u, j + v, k + 1), [u, v, 0], 2);
    }
    if (!c) continue;
    id[at(i, j, k)] = pos.length / 3;
    pos.push(min[0] + (i + x / c) * h, min[1] + (j + y / c) * h, min[2] + (k + z / c) * h);
  }
  const quad = (a, b, c, d, flip) => { if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const s = f[at(i, j, k)] < 0;
    if (s !== f[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
    if (s !== f[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
    if (s !== f[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
  }
  const g = new THREE.BufferGeometry();
  const nor = [], uv = [], e = 0.002, v = new THREE.Vector3();
  for (let i = 0; i < pos.length; i += 3) {
    const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]];
    v.set(
      sdf([x + e, y, z]) - sdf([x - e, y, z]),
      sdf([x, y + e, z]) - sdf([x, y - e, z]),
      sdf([x, y, z + e]) - sdf([x, y, z - e]),
    ).normalize();
    nor.push(v.x, v.y, v.z);
    uv.push(z * 9, Math.atan2(y, x) / Math.PI);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

let shared, grain;
function leatherGrain() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#808080'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) {
    const v = 100 + Math.random() * 60;
    x.fillStyle = `rgba(${v},${v},${v},.5)`;
    x.beginPath(); x.arc(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 0, 7); x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 3);
  return t;
}

export function createGlove(hand, color, trim = '#f2efe8') {
  shared ??= mesh();
  grain ??= leatherGrain();
  const g = shared.clone(), p = g.attributes.position, col = new Float32Array(p.count * 3);
  const a = new THREE.Color(color), b = new THREE.Color(trim), dark = a.clone().multiplyScalar(0.35), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    c.copy(z < -0.083 ? dark : z < -0.02 ? b : a);
    if (Math.abs(z + 0.02) < 0.004) c.copy(dark);
    c.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.42, clearcoat: 0.45, clearcoatRoughness: 0.3, bumpMap: grain, bumpScale: 0.6,
  }));
  m.castShadow = m.receiveShadow = true;
  if (hand === 'R') m.scale.x = -1;
  return m;
}

const Z = new THREE.Vector3(), Y = new THREE.Vector3(), X = new THREE.Vector3(), M = new THREE.Matrix4();
/** Point a glove along dir with its back roughly toward up. */
export function orientGlove(glove, dir, up) {
  Z.copy(dir).normalize(); X.crossVectors(up, Z).normalize(); Y.crossVectors(Z, X);
  glove.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
}
