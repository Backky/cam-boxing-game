import * as THREE from 'three';
import { BLOOD, SWEAT } from './blood.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function canvasFloor(x, w) {
  const rnd = (n) => Math.random() * n;
  x.fillStyle = '#8f8b82'; x.fillRect(0, 0, w, w);
  for (let i = 0; i < 26000; i++) {
    x.fillStyle = `rgba(${Math.random() < 0.5 ? '40,35,30' : '255,250,240'},${rnd(0.06)})`;
    x.fillRect(rnd(w), rnd(w), 2, 2);
  }
  for (let i = 0; i < 90; i++) { // scuffs
    x.strokeStyle = `rgba(60,50,45,${rnd(0.1)})`; x.lineWidth = 2 + rnd(5);
    const a = rnd(w), b = rnd(w);
    x.beginPath(); x.moveTo(a, b); x.quadraticCurveTo(a + 60, b + 30, a + rnd(160) - 80, b + rnd(160) - 80); x.stroke();
  }
  x.strokeStyle = '#1d3a6b'; x.lineWidth = 60; x.strokeRect(30, 30, w - 60, w - 60);
  x.globalAlpha = 0.8; x.strokeStyle = '#8e1f24'; x.lineWidth = 16;
  x.beginPath(); x.arc(w / 2, w / 2, 190, 0, 7); x.stroke();
}

function glowDot(x) {
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, '#fff'); g.addColorStop(0.2, 'rgba(220,235,255,.7)'); g.addColorStop(1, 'rgba(200,220,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
}

function buildRing(scene) {
  const R = 2.75; // half the ring's inner width
  const ring = new THREE.Group();
  ring.position.z = -0.1;
  scene.add(ring);
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); ring.add(m); return m; };
  const std = (o) => new THREE.MeshStandardMaterial(o);

  add(new THREE.BoxGeometry(R * 2 + 0.7, 0.1, R * 2 + 0.7), std({ map: canvasTexture(1024, canvasFloor), roughness: 0.92 }), 0, -0.05, 0).receiveShadow = true;
  add(new THREE.BoxGeometry(R * 2 + 0.68, 0.9, R * 2 + 0.68), std({ color: '#141a28', roughness: 0.9 }), 0, -0.56, 0);

  const steel = std({ color: '#8a8f98', metalness: 0.9, roughness: 0.3 });
  const post = new THREE.CylinderGeometry(0.055, 0.055, 1.5, 16), pad = new THREE.CapsuleGeometry(0.11, 1, 6, 16);
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    add(post, steel, sx * (R + 0.15), 0.72, sz * (R + 0.15));
    const leather = new THREE.MeshPhysicalMaterial({ color: sx * sz > 0 ? '#a3222a' : '#1f4a8f', roughness: 0.45, clearcoat: 0.3 });
    add(pad, leather, sx * (R + 0.02), 0.78, sz * (R + 0.02)).castShadow = true;
  }
  ['#d8d4ca', '#a3222a', '#d8d4ca', '#1f4a8f'].forEach((color, i) => {
    const y = 0.42 + i * 0.29;
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-R, y, R), new THREE.Vector3(0, y - 0.05, R + 0.02), new THREE.Vector3(R, y, R));
    const geo = new THREE.TubeGeometry(curve, 20, 0.019, 8), mat = std({ color, roughness: 0.55 });
    for (let k = 0; k < 4; k++) add(geo, mat, 0, 0, 0).rotation.y = k * Math.PI / 2;
  });
}

function buildCrowd(scene) {
  const N = 900;
  const body = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.21, 0.5, 4, 8), new THREE.MeshBasicMaterial(), N);
  const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.115, 10, 8), new THREE.MeshBasicMaterial(), N);
  const m = new THREE.Matrix4(), col = new THREE.Color(), seats = [];
  for (let i = 0; i < N; i++) {
    const row = i % 9, r = 5.6 + row * 0.8, a = Math.PI + (Math.random() - 0.5) * 3.9;
    const x = Math.sin(a) * r, y = -0.75 + row * 0.36 + Math.random() * 0.1, z = Math.cos(a) * r;
    seats.push([x, y + 0.6, z]);
    body.setMatrixAt(i, m.makeTranslation(x, y, z));
    body.setColorAt(i, col.setHSL(Math.random(), 0.3, 0.008 + Math.random() * 0.02));
    head.setMatrixAt(i, m.makeTranslation(x, y + 0.6, z));
    head.setColorAt(i, col.setHSL(0.06, 0.4, 0.02 + Math.random() * 0.035));
  }
  scene.add(body, head);
  return seats;
}

export function createArena(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#07080b');
  scene.fog = new THREE.Fog('#07080b', 7, 22);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.22;

  const spot = (x, y, z, color, power) => {
    const l = new THREE.SpotLight(color, power, 0, 0.55, 0.6, 2);
    l.position.set(x, y, z); l.target.position.set(0, 0.9, 0);
    scene.add(l, l.target);
    return l;
  };
  const key = spot(1.6, 5.2, 3.0, '#fff1dc', 88);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0002; key.shadow.normalBias = 0.02; key.shadow.radius = 5;
  key.shadow.camera.near = 1; key.shadow.camera.far = 12;
  spot(-3.4, 4.6, 1.2, '#dfe9ff', 26);
  spot(2.6, 4.4, -3.6, '#8fb4ff', 95);
  spot(-2.4, 4.4, -3.6, '#ff8a5c', 75);
  scene.add(new THREE.HemisphereLight('#5a6a90', '#1a1210', 0.55));

  buildRing(scene);
  const seats = buildCrowd(scene);

  const glow = canvasTexture(128, glowDot);
  const light = (opacity, scale) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, opacity, fog: false }));
    s.scale.setScalar(scale); scene.add(s);
    return s;
  };
  for (const x of [-3, -1, 1, 3]) light(0.6, 1.3).position.set(x, 4.3, -6.5);
  const flashes = Array.from({ length: 5 }, () => light(0, 0.9));

  // Sweat spray on clean hits.
  const P = 90, pos = new Float32Array(P * 3).fill(-9), vel = Array.from({ length: P }, () => new THREE.Vector3()), life = new Float32Array(P);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const spray = new THREE.Points(geo, new THREE.PointsMaterial({ map: glow, size: 0.028, transparent: true, depthWrite: false, opacity: 0.75, color: '#dfeaf5' }));
  spray.frustumCulled = false;
  scene.add(spray);

  let next = 0, excite = 0;
  const jitter = () => (Math.random() - 0.5) * 1.6;
  return {
    scene,
    burst(p, dir, n, bloody = 0) {
      spray.material.color.lerpColors(SWEAT, BLOOD, bloody);
      spray.material.blending = THREE.NormalBlending;
      for (let i = 0; i < n; i++) {
        const k = next++ % P;
        pos.set([p.x, p.y, p.z], k * 3);
        vel[k].copy(dir).multiplyScalar(0.6 + Math.random() * 1.8);
        vel[k].x += jitter(); vel[k].y += Math.random() * 1.7; vel[k].z += jitter();
        life[k] = 0.7;
      }
    },
    cheer(v) { excite = Math.max(excite, v); },
    update(dt) {
      excite *= Math.exp(-dt * 0.8);
      for (const f of flashes) {
        f.material.opacity *= Math.exp(-dt * 14);
        if (Math.random() < dt * (0.12 + excite * 3)) { f.position.set(...seats[Math.floor(Math.random() * seats.length)]); f.material.opacity = 1; }
      }
      for (let k = 0; k < P; k++) {
        if (life[k] <= 0) continue;
        life[k] -= dt; vel[k].y -= 6 * dt;
        pos[k * 3] += vel[k].x * dt; pos[k * 3 + 1] += vel[k].y * dt; pos[k * 3 + 2] += vel[k].z * dt;
        if (life[k] <= 0) pos[k * 3 + 1] = -9;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
