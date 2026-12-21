import * as THREE from 'three';

const rnd = (a, b) => a + Math.random() * (b - a);

/** Blood on the player's own view: splashes near the edges that drip and slowly fade. */
export class BloodView {
  constructor(canvas) { this.c = canvas; this.x = canvas.getContext('2d'); this.clear(); }

  clear() { this.drips = []; this.fade = 0; this.c.height = 640; this.c.width = Math.round(640 * Math.min(2.4, Math.max(0.45, innerWidth / innerHeight))); }

  blob(px, py, r) {
    const x = this.x, n = 14;
    const g = x.createRadialGradient(px, py, r * 0.1, px, py, r * 1.2);
    g.addColorStop(0, 'rgba(120,4,6,.92)'); g.addColorStop(0.75, 'rgba(96,2,5,.85)'); g.addColorStop(1, 'rgba(60,0,2,.55)');
    x.fillStyle = g;
    x.beginPath();
    const pts = Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, k = r * rnd(0.72, 1.18); return [px + Math.cos(a) * k, py + Math.sin(a) * k]; });
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    x.moveTo(...mid(pts[n - 1], pts[0]));
    pts.forEach((p, i) => x.quadraticCurveTo(...p, ...mid(p, pts[(i + 1) % n])));
    x.fill();
  }

  /** side: -1 left, 1 right, 0 anywhere. strength 0..1 */
  splash(side, strength) {
    const { width: w, height: h } = this.c;
    for (let k = 0; k < 1 + Math.round(strength * 3); k++) {
      const s = side || (Math.random() < 0.5 ? -1 : 1);
      // Stay out of the middle so the opponent is always visible.
      const px = w / 2 + s * w * rnd(0.27, 0.49), py = h * rnd(0.04, 0.75), r = rnd(12, 24) + strength * rnd(10, 34);
      this.blob(px, py, r);
      for (let i = 0; i < 8 + strength * 16; i++) {
        const a = rnd(0, 7), d = r * rnd(1.1, 3.4);
        this.blob(px + Math.cos(a) * d, py + Math.sin(a) * d * 0.8, rnd(1, 5));
      }
      for (let i = 0; i < 1 + strength * 3; i++) this.drips.push({ x: px + rnd(-r, r) * 0.6, y: py + r * 0.5, w: rnd(2, 5), v: rnd(30, 90), left: rnd(50, 240) });
    }
  }

  update(dt) {
    const x = this.x;
    for (const d of this.drips) {
      const dy = Math.min(d.left, d.v * dt);
      x.fillStyle = 'rgba(100,3,5,.85)';
      x.beginPath(); x.ellipse(d.x, d.y, d.w * 0.5, d.w * 0.5 + dy, 0, 0, 7); x.fill();
      d.y += dy; d.left -= dy; d.v *= Math.exp(-dt * 0.5); d.x += rnd(-0.3, 0.3);
    }
    this.drips = this.drips.filter((d) => d.left > 0.5);
    this.fade += dt;
    if (this.fade > 0.5) { // dries off over roughly half a minute
      this.fade = 0;
      x.globalCompositeOperation = 'destination-out'; x.fillStyle = 'rgba(0,0,0,.025)';
      x.fillRect(0, 0, this.c.width, this.c.height);
      x.globalCompositeOperation = 'source-over';
    }
  }
}

export const MAX_STAINS = 24;
/**
 * Everything that happens to a fighter's skin: cuts and bruises on the face, blood stains and red marks
 * anywhere, and a dent where a glove is pressing in. Marks are placed on the unposed body (cm), so they
 * stay put on the skin as he moves.
 */
export function createSkin() {
  const v4 = () => new THREE.Vector4();
  const u = {
    uWounds: { value: 0 },
    uStains: { value: Array.from({ length: MAX_STAINS }, v4) }, // position, radius
    uStainInfo: { value: Array.from({ length: MAX_STAINS }, v4) }, // 0 blood or 1 red mark, run length, strength
    uDentP: { value: new THREE.Vector3() }, uDentD: { value: new THREE.Vector3() }, uDentK: { value: 1 },
  };
  let next = 0;
  return {
    u,
    add(p, radius, { mark = false, run = 0, strength = 1 } = {}) {
      u.uStains.value[next].set(p.x, p.z, -p.y, radius);
      u.uStainInfo.value[next].set(mark ? 1 : 0, 0, strength, run);
      next = (next + 1) % MAX_STAINS;
    },
    clear() { u.uWounds.value = 0; next = 0; for (const q of u.uStains.value) q.set(0, 0, 0, 0); u.uDentD.value.set(0, 0, 0); },
    update(dt) { for (const q of u.uStainInfo.value) { if (q.x === 0) q.y += (q.w - q.y) * (1 - Math.exp(-dt * 0.7)); else q.z *= Math.exp(-dt * 0.02); } }, // blood runs, marks fade
    patch(material, face) {
      material.customProgramCacheKey = () => (face ? 'skin-face' : 'skin-body');
      material.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, u);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;\nuniform vec3 uDentP, uDentD;\nuniform float uDentK;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = vec3(position.x, position.z, -position.y); // the mesh is stored Z-up')
          .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n{ vec3 q = transformed - uDentP; transformed += uDentD * exp(-dot(q, q) * uDentK); }');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRest;
      uniform float uWounds;
      uniform vec4 uStains[${MAX_STAINS}], uStainInfo[${MAX_STAINS}];
      float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float wNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y); }
      // A run of blood from a point downwards: thin, wavering, ragged at the edges.
      float wRun(vec2 p, vec2 top, float len, float width) {
        float y = top.y - p.y, wob = (wNoise(vec2(p.y * 0.9, top.x)) - 0.5) * 0.9;
        float side = abs(p.x - top.x - wob) + (wNoise(p * 3.0) - 0.5) * 0.45;
        return smoothstep(width, width * 0.45, side) * smoothstep(-0.35, 0.1, y) * smoothstep(len, len * 0.7, y);
      }`)
          .replace('#include <map_fragment>', `#include <map_fragment>
      float wet = 0.0;
      ${face ? `if (uWounds > 0.0) {
        vec2 p = vRest.xy; float front = smoothstep(5.0, 8.0, vRest.z), w = uWounds;
        float n = wNoise(p * 0.8) * 0.6 + wNoise(p * 2.3) * 0.4;
        float bruise = (smoothstep(3.6, 0.8, distance(p, vec2(4.6, 167.2))) + smoothstep(3.4, 0.8, distance(p, vec2(-4.4, 165.6)))) * (0.5 + n * 0.7) * front;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.62, 0.34, 0.42), clamp(bruise * w * 1.1, 0.0, 0.85));
        float b = wRun(p, vec2(-0.7, 164.3), 6.0 * smoothstep(0.1, 0.6, w), 0.55);
        b = max(b, wRun(p, vec2(0.8, 164.3), 4.5 * smoothstep(0.35, 0.8, w), 0.45));
        b = max(b, wRun(p, vec2(4.7, 170.4), 11.0 * smoothstep(0.3, 1.0, w), 0.7));
        b = max(b, wRun(p, vec2(-3.6, 171.2), 8.0 * smoothstep(0.6, 1.0, w), 0.55));
        b = max(b, smoothstep(2.6, 0.5, length((p - vec2(0.4, 161.0)) * vec2(0.8, 1.5))) * smoothstep(0.35, 0.65, n) * smoothstep(0.5, 1.0, w));
        wet = clamp(b * front, 0.0, 1.0) * 0.93;
      }` : ''}
      for (int i = 0; i < ${MAX_STAINS}; i++) {
        vec4 s = uStains[i], info = uStainInfo[i];
        if (s.w <= 0.0) continue;
        vec3 q = vRest - s.xyz;
        float d = length(q), reach = s.w * 2.6;
        if (abs(q.x) > reach || abs(q.z) > reach || q.y > reach || q.y < -reach - info.y) continue;
        float n = wNoise(vRest.xy * 0.9 + s.x) * 0.6 + wNoise(vRest.xy * 2.7 + s.y) * 0.4;
        if (info.x > 0.5) { // reddened skin
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.92, 0.42, 0.4), smoothstep(s.w * 1.25, s.w * 0.2, d) * (0.55 + n * 0.6) * info.z * 0.75);
          continue;
        }
        float b = smoothstep(s.w, s.w * 0.6, d + (n - 0.5) * s.w * 1.7);
        b = max(b, smoothstep(0.76, 0.84, wNoise(vRest.xy * 1.5 + s.yx)) * smoothstep(reach, s.w, d)); // flecks
        float skin = smoothstep(9.0, 6.0, abs(q.z));
        b = max(b, wRun(vRest.xy, s.xy + vec2(s.w * 0.25, 0.0), info.y, 0.5) * skin);
        b = max(b, wRun(vRest.xy, s.xy - vec2(s.w * 0.4, 0.0), info.y * 0.6, 0.38) * skin);
        wet = max(wet, b * info.z * 0.93);
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.006, 0.008), wet);`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.24, wet);');
      };
    },
  };
}

export const BLOOD = new THREE.Color('#8e0a0c');
export const SWEAT = new THREE.Color('#dfeaf5');
