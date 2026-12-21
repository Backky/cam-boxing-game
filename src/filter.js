// Steadies raw pose landmarks: heavy smoothing while a point is still, almost none while it moves fast (the "One Euro" filter).
const alpha = (cutoff, dt) => { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); };
const WRISTS = new Set([15, 16]);

export class LandmarkFilter {
  constructor({ still = 1.1, react = 1.6 } = {}) { this.still = still; this.react = react; this.reset(); }
  reset() { this.pts = {}; this.t = null; }

  /** @param unit shoulder width in image heights, so near and far players are treated alike. Returns new landmarks; the input is untouched. */
  apply(image, t, aspect, unit) {
    const dt = Math.min(0.2, Math.max(0.005, (t - (this.t ?? t - 33)) / 1000));
    if (this.t !== null && t - this.t > 400) this.pts = {}; // the player was gone
    this.t = t;
    return image.map((p, i) => {
      const vis = p.visibility ?? 1, q = this.pts[i];
      if (!q) { this.pts[i] = { x: p.x, y: p.y, z: p.z ?? 0, vx: 0, vy: 0, held: 0 }; return p; }
      // A half-seen wrist that leaps across the picture in one frame is a mistake; a real punch is seen again next frame.
      const jump = Math.hypot((p.x - q.x) * aspect, p.y - q.y) / unit;
      // Nor can a fist travel faster than about 10 m/s.
      if (WRISTS.has(i) && (vis < 0.45 && jump > 0.7 && q.held < 2 || jump / dt > 28 && jump > 0.8 && q.held < 1)) { q.held++; return { ...p, x: q.x, y: q.y, z: q.z }; }
      q.held = 0;
      const a = alpha(3, dt), steady = this.still * (0.4 + 0.6 * Math.min(1, vis)); // speeds are smoothed too, or noise would look like motion
      q.vx += ((p.x - q.x) / dt - q.vx) * a; q.vy += ((p.y - q.y) / dt - q.vy) * a;
      const now = Math.hypot((p.x - q.x) * aspect, p.y - q.y) / dt / unit, speed = Math.max(Math.hypot(q.vx * aspect, q.vy) / unit, now * 0.5);
      const k = alpha(steady + this.react * speed * speed, dt);
      q.x += (p.x - q.x) * k; q.y += (p.y - q.y) * k; q.z += ((p.z ?? 0) - q.z) * alpha(4, dt);
      return { ...p, x: q.x, y: q.y, z: q.z };
    });
  }
}
