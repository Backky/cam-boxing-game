// Turns raw body landmarks into boxing intent: head movement, guard and punches.
//
// Pose models judge depth badly when a fist comes straight at the lens, so punches are read from
// 2D geometry instead. Everything is in shoulder widths, relative to the punching shoulder:
//   out   how far the wrist is to the outside of the shoulder (negative = across the body)
//   up    how high the wrist is above the shoulder
//   fore  apparent forearm length / real length: 1 upright (guard, block), small when it points at the camera
//   fold  apparent upper-arm length / real length: 1 hanging in guard, about 0.4 when extended at the camera
const NOSE = 0, EAR_L = 7, EAR_R = 8;
const ARM = { L: { s: 11, e: 13, w: 15 }, R: { s: 12, e: 14, w: 16 } };
const SHOULDER_M = 0.36; // assumed shoulder width, converts image units to metres
const WINDOW = 230; // ms of arm history examined for a punch
const MIN_SPEED = { straight: 2.4, hook: 4, uppercut: 3 }; // drifting back to guard is slower than this
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Decide whether an arm's recent path is a punch. hist is oldest first; other is the other arm's path. Returns null or {kind, speed}. */
export function classify(hist, sensitivity = 1, other = []) {
  const now = hist.at(-1), k = 1 / sensitivity;
  let best = null;
  const offer = (kind, from, size, min = MIN_SPEED[kind]) => {
    const speed = size / Math.max(0.045, (now.t - from.t) / 1000);
    if (speed > min * k && (!best || speed > best.speed)) best = { kind, speed };
  };
  const o = other.at(-1), most = (key, sign) => (o ? Math.max(0, ...other.map((p) => sign * (o[key] - p[key]))) : 0);
  const together = most('up', 1) > 0.25 || most('fold', -1) > 0.22; // both arms moving up or out is a guard or block, not a punch
  const outside = Math.max(...hist.map((p) => p.out)), deepest = Math.min(...hist.map((p) => p.up));
  // A fist that has just stopped. Halfway up, a block looks like a jab; once stopped, the block is clearly higher.
  const prev = hist.at(-2), stopped = !!prev && Math.abs(now.up - prev.up) < 0.1 && Math.abs(now.fold - prev.fold) < 0.09;
  for (const p of hist.slice(0, -1)) {
    const inward = p.out - now.out, rise = now.up - p.up, extend = p.fold - now.fold;
    if (outside > 0.5) {
      // With a raised elbow the swing is obvious early; with a low one, wait until the fist has crossed in front.
      const elbowOut = now.elbowUp > (now.up < -0.5 ? -0.7 : -0.35);
      if (p.out > 0.45 && !together && (elbowOut ? inward > 0.24 * k : inward > 0.6 * k && now.out < 0.15 && now.up > -0.9)) offer('hook', p, inward * 1.4);
      continue;
    }
    // Uppercut: one hand drives up from below, elbow still at the ribs, and finishes with the forearm upright.
    if (p.up < -0.65 && p.fold > 0.8 && rise > 0.45 * k && now.up > -0.6 && now.fore > 0.55 && !together) {
      if (deepest > -1.25) offer('uppercut', p, rise);
      else if (now.fold < 0.84) offer('uppercut', p, rise, 5); // from the hip; merely lifting a hanging arm keeps the elbow back
    }
    if (together) continue;
    // Straight: the forearm points at the camera. An upright forearm is a block, however far the elbow lifts.
    if (now.up < -0.35) {
      if (extend > 0.15 * k && now.fold < 0.79 && now.fore < 0.72 && now.up > -1.35 && rise < 0.1) offer('straight', p, extend * 1.4 + Math.abs(rise) * 0.5, 1.8);
    } else if (now.fore < 0.75 ? extend > 0.24 * k && now.fold < 0.74 && rise < 0.45
      // Seen from a low laptop camera a head-high jab keeps some forearm length, but the fist never climbs like a block.
      : now.fore < 0.93 && extend > 0.36 * k && now.fold < 0.6 && now.up < 0.28 && rise < 0.32
        || stopped && now.fore < 1.05 && extend > 0.36 * k && now.fold < 0.6 && now.up < 0.36 && rise < 0.52) offer('straight', p, extend * 1.4);
  }
  return best;
}

/** Smooth when still, almost no lag when moving. Also keeps a velocity so the view can predict past camera delay. */
function follow(cur, goal, dt) {
  if (!cur) return { ...goal, speed: 0, vel: { x: 0, y: 0, f: 0 } };
  const vel = {};
  for (const k of ['x', 'y', 'f']) vel[k] = cur.vel[k] + ((goal[k] - cur[k]) / dt - cur.vel[k]) * 0.5;
  const speed = Math.hypot(vel.x, vel.y, vel.f * 0.6), a = 1 - Math.exp(-dt * (14 + 80 * speed));
  const out = { speed, vel };
  for (const k in goal) out[k] = cur[k] + (goal[k] - cur[k]) * a;
  return out;
}

export class MotionReader {
  constructor() {
    this.sensitivity = 1;
    this.profile = null; // arm proportions from the guided setup
    this.neutral = null;
    this.hist = { L: [], R: [] };
    this.cool = { L: 0, R: 0 };
    this.fired = {}; this.seenAt = {};
    this.state = { tracked: false, head: { x: 0, duck: 0, back: 0, roll: 0 }, guard: false, hands: { L: null, R: null } };
  }

  beginCalibration() { this.neutral = null; this.samples = []; }
  get calibration() { return this.neutral ? 1 : (this.samples?.length ?? 0) / 25; }

  measure(im, aspect) {
    const sx = (p) => (1 - p.x) * aspect; // mirrored, in units of image height
    const [l, r] = [im[11], im[12]];
    return {
      x: sx(im[NOSE]), y: im[NOSE].y,
      shoulders: Math.hypot((l.x - r.x) * aspect, l.y - r.y),
      arm: Math.max(...['L', 'R'].map((k) => { const { s, e } = ARM[k]; return Math.hypot((im[s].x - im[e].x) * aspect, im[s].y - im[e].y); })),
      ears: Math.hypot((im[EAR_L].x - im[EAR_R].x) * aspect, im[EAR_L].y - im[EAR_R].y),
      torso: Math.min(...[23, 24].map((i) => im[i]?.visibility ?? 0)) > 0.6 ? Math.hypot(((l.x + r.x) - (im[23].x + im[24].x)) / 2 * aspect, ((l.y + r.y) - (im[23].y + im[24].y)) / 2) : 0,
      // Positive when the head tips to the player's right.
      roll: Math.atan2(im[EAR_R].y - im[EAR_L].y, Math.abs(sx(im[EAR_R]) - sx(im[EAR_L])) || 1e-4),
    };
  }

  /** @returns punches detected in this frame */
  update({ image, t, w, h }) {
    const st = this.state;
    const seen = (i) => (image[i]?.visibility ?? 1) > 0.5;
    st.tracked = !!image?.length && seen(NOSE) && seen(11) && seen(12);
    if (!st.tracked) { this.hist.L.length = this.hist.R.length = 0; st.guard = false; return []; }

    const m = this.measure(image, w / h);
    const dt = Math.min(0.1, (t - (this.t ?? t - 33)) / 1000);
    this.t = t;
    if (!this.neutral) this.calibrate(m);

    if (this.neutral) {
      const n = this.neutral;
      const scale = this.bodyScale(m, dt), k = SHOULDER_M / (n.shoulders * scale);
      const goal = {
        x: clamp((m.x - n.x) * k, -0.5, 0.5),
        duck: clamp((m.y - n.y) * k, -0.15, 0.6),
        back: clamp((1 - scale / n.ref) * 0.9, -0.2, 0.4),
        roll: clamp(m.roll - n.roll, -0.6, 0.6),
      };
      const a = 1 - Math.exp(-dt * 22), slow = 1 - Math.exp(-dt * 9);
      st.head.x += (goal.x - st.head.x) * a;
      st.head.duck += (goal.duck - st.head.duck) * a;
      st.head.back += (goal.back - st.head.back) * slow;
      st.head.roll += (goal.roll - st.head.roll) * slow;
      // Wherever the player settles becomes the new centre, so stepping around never counts as a held dodge.
      const small = Math.abs(goal.x) < 0.09 && Math.abs(goal.duck) < 0.09;
      const still = this.settled(m, scale, n.shoulders * scale, t);
      const drift = 1 - Math.exp(-dt * (still.head ? 2.5 : small ? 0.15 : 0));
      n.x += (m.x - n.x) * drift; n.y += (m.y - n.y) * drift; n.roll += (m.roll - n.roll) * drift;
      // Distance settles on its own, because a boxer's head rarely stops swaying.
      n.ref += (scale - n.ref) * (1 - Math.exp(-dt * (still.distance ? 4 : 0.2)));
    }

    const n = this.neutral ?? { ...m, arm: 0.8 }, unit = n.shoulders * (this.neutral ? this.scale : 1);
    // Learn the real upper-arm length whenever an arm is seen stretched out sideways or hanging.
    if (this.neutral) n.arm += (Math.max(n.arm, Math.min(m.arm / unit, 0.92)) - n.arm) * (1 - Math.exp(-dt));
    // Hands are placed from the middle of the chest, which stays right when the player stands side-on.
    const chest = { x: (image[11].x + image[12].x) / 2, y: (image[11].y + image[12].y) / 2 };
    const fromChest = (p) => ({ x: (chest.x - p.x) * (w / h) / unit * SHOULDER_M, y: (chest.y - p.y) / unit * SHOULDER_M });
    const punches = [], up = {}, now2 = {};
    for (const hand of ['L', 'R']) {
      const { s, e, w: wi } = ARM[hand], hist = this.hist[hand], side = hand === 'L' ? -1 : 1;
      const rel = (a, b) => ({ x: (image[b].x - image[a].x) * (w / h) / unit, y: (image[b].y - image[a].y) / unit });
      const elbow = rel(e, s), fore = rel(wi, e), wrist = rel(wi, s);
      const armLen = n.arm, foreLen = armLen * (n.fore ?? 0.86);
      // How far a limb of known length points at the camera. The first part is ignored because, near full
      // apparent length, a few pixels of noise would otherwise look like a big reach.
      const depth = (len, v) => Math.max(0, Math.sqrt(Math.max(0, len * len - v.x * v.x - v.y * v.y)) - 0.4 * len) / 0.6;
      const now = { t, fore: Math.hypot(fore.x, fore.y) / (this.profile?.fore ? foreLen * 0.878 : foreLen), // a measured forearm reads longer than the default the punch rules were tuned on
         out: wrist.x * side, up: wrist.y, elbowUp: elbow.y, fold: Math.hypot(elbow.x, elbow.y) / armLen,
        elbowOut: elbow.x * side, upper: Math.hypot(elbow.x, elbow.y), lower: Math.hypot(fore.x, fore.y),
        seen: (image[wi].visibility ?? 1) > 0.6 && image[wi].x > 0.02 && image[wi].x < 0.98 };

      // Hand position for drawing the glove, relative to the middle of the shoulders.
      // Always follow the model's best estimate, even at low confidence, so a hand never snaps to a stock pose.
      const ed = depth(armLen, elbow), fd = depth(foreLen, fore);
      st.hands[hand] = follow(st.hands[hand], {
        ...fromChest(image[wi]), f: clamp((ed + fd) * SHOULDER_M, 0, 0.55),
        ex: fromChest(image[e]).x, ey: fromChest(image[e]).y, ef: ed * SHOULDER_M,
      }, dt);
      st.hands[hand].at = performance.now();
      const vis = image[wi].visibility ?? 1;
      if (vis >= 0.3) this.seenAt[hand] = t;
      // Fast fists blur, so forgive a short loss of the hand.
      if (!this.neutral || t - (this.seenAt[hand] ?? -1e9) > 200) { hist.length = 0; up[hand] = false; continue; }
      up[hand] = now.up > -0.4 && now.out < 0.45 && fore.y > 0 && (now.fore > 0.72 || now.fold > 0.7);

      (this.last ??= {})[hand] = now;
      now2[hand] = now;
      hist.push(now);
      while (t - hist[0].t > WINDOW) hist.shift();
    }
    // Judge only once both arms are up to date, since a two-handed movement is never a punch.
    for (const hand of ['L', 'R']) {
      const now = now2[hand], hist = this.hist[hand];
      if (!now || t < this.cool[hand]) continue;
      const since = this.fired[hand] ?? -1e9;
      const hit = classify(hist.filter((p) => p.t > since), this.sensitivity, this.hist[hand === 'L' ? 'R' : 'L']);
      if (!hit) continue;
      punches.push({ hand, kind: hit.kind, target: hit.kind !== 'uppercut' && (now.up < -0.42 || st.head.duck > 0.14) ? 'body' : 'head', power: clamp((hit.speed - 1.5) / 7, 0.25, 1) });
      // A low hand has to travel back up to guard, which must not count as another punch.
      this.cool[hand] = t + (now.up < -0.5 ? 620 : 330);
      this.fired[hand] = t;
    }
    st.guard = !!(up.L && up.R);
    return punches;
  }

  /** Current body size against calibration: how near the player is standing. */
  bodyScale(m, dt) {
    const n = this.neutral;
    // Turning narrows the shoulders, looking aside narrows the ears and bending shortens the torso, but only
    // distance shrinks all of them, so an ordinary value is
    // believed over an outlier: the middle of three, or the larger of two.
    const ratios = [m.shoulders / n.shoulders, m.ears / n.ears];
    if (n.torso && m.torso) ratios.push(m.torso / n.torso);
    ratios.sort((a, b) => a - b);
    const now = clamp(ratios[1], 0.25, 3);
    this.scale += (now - this.scale) * (1 - Math.exp(-dt * 10));
    return this.scale;
  }

  /** Which of head position and distance have barely changed for a second. */
  settled(m, scale, unit, t) {
    const p = (this.past ??= []);
    p.push({ t, x: m.x / unit, y: m.y / unit, scale });
    while (t - p[0].t > 1000) p.shift();
    const span = (key) => Math.max(...p.map((q) => q[key])) - Math.min(...p.map((q) => q[key]));
    const full = t - p[0].t > 850, distance = full && span('scale') < 0.12 * scale;
    return { distance, head: distance && span('x') < 0.22 && span('y') < 0.22 };
  }

  calibrate(m) {
    this.samples ??= [];
    this.samples.push(m);
    if (this.samples.length > 25) this.samples.shift();
    if (this.samples.length < 25) return;
    const avg = (key) => this.samples.reduce((a, s) => a + s[key], 0) / 25;
    const cx = avg('x'), cy = avg('y'), sh = avg('shoulders');
    // Wait until the player is actually holding still.
    if (this.samples.some((s) => Math.hypot(s.x - cx, s.y - cy) > sh * 0.18)) return;
    this.neutral = { x: cx, y: cy, shoulders: sh, ears: avg('ears'), arm: Math.max(this.profile?.arm ?? 0, clamp(avg('arm') / sh, 0.75, 1.05)), fore: this.profile?.fore ?? 0.86, roll: avg('roll'),
      torso: this.samples.every((q) => q.torso) ? avg('torso') : 0, ref: 1 };
    this.scale = 1;
    this.past = [];
  }
}
