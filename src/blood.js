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

/**
 * Adds cuts, a nosebleed and bruising to a fighter's head material.
 * Placed by position on the unposed head (cm), so it works for every face.
 */
export function addWounds(material) {
  const amount = { value: 0 };
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uWounds = amount;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = vec3(position.x, position.z, -position.y); // the mesh is stored Z-up');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRest;
      uniform float uWounds;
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
      if (uWounds > 0.0) {
        vec2 p = vRest.xy; float front = smoothstep(5.0, 8.0, vRest.z), w = uWounds;
        float n = wNoise(p * 0.8) * 0.6 + wNoise(p * 2.3) * 0.4;
        float bruise = (smoothstep(3.6, 0.8, distance(p, vec2(4.6, 167.2))) + smoothstep(3.4, 0.8, distance(p, vec2(-4.4, 165.6)))) * (0.5 + n * 0.7) * front;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.62, 0.34, 0.42), clamp(bruise * w * 1.1, 0.0, 0.85));
        float b = wRun(p, vec2(-0.7, 164.3), 6.0 * smoothstep(0.1, 0.6, w), 0.55);
        b = max(b, wRun(p, vec2(0.8, 164.3), 4.5 * smoothstep(0.35, 0.8, w), 0.45));
        b = max(b, wRun(p, vec2(4.7, 170.4), 11.0 * smoothstep(0.3, 1.0, w), 0.7));
        b = max(b, wRun(p, vec2(-3.6, 171.2), 8.0 * smoothstep(0.6, 1.0, w), 0.55));
        b = max(b, smoothstep(2.6, 0.5, length((p - vec2(0.4, 161.0)) * vec2(0.8, 1.5))) * smoothstep(0.35, 0.65, n) * smoothstep(0.5, 1.0, w));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.006, 0.008), clamp(b * front, 0.0, 1.0) * 0.93);
      }`);
  };
  return amount;
}

export const BLOOD = new THREE.Color('#8e0a0c');
export const SWEAT = new THREE.Color('#dfeaf5');
