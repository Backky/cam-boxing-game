import { sight, distance, along } from './arms.js';
// Turns raw body landmarks into boxing intent: head movement, guard and punches.
//
// Pose models judge depth badly when a fist comes straight at the lens, so punches are read from
// 2D geometry instead. Everything is in shoulder widths, relative to the punching shoulder:
//   out   how far the wrist is to the outside of the shoulder (negative = across the body)
//   up    how high the wrist is above the shoulder
//   fore  apparent forearm length / real length: 1 upright (guard, block), small when it points at the camera
//   fold  apparent upper-arm length / real length: 1 hanging in guard, about 0.4 when extended at the camera
import { LandmarkFilter } from './filter.js';

const NOSE = 0, EAR_L = 7, EAR_R = 8;
const ARM = { L: { s: 11, e: 13, w: 15 }, R: { s: 12, e: 14, w: 16 } };
const SHOULDER_M = 0.36; // assumed shoulder width, converts image units to metres
const WINDOW = 230; // ms of arm history examined for a punch
const TORSO = 0.62; // shoulder width / torso length seen from the front, until this player's own is known
const MIN_SPEED = { straight: 2.4, hook: 3.5, uppercut: 3, overhand: 4 }; // drifting back to guard is slower than this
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
  // Unless one arm is clearly stretched out alone: then the other is only being carried round by the shoulders.
  const alone = o && now.fore < 0.7 && now.extension - o.extension > 0.5;
  const together = !alone && (most('up', 1) > 0.25 || most('fold', -1) > 0.22); // both arms moving up or out is a guard or block, not a punch
  const closing = o && Math.max(0, ...other.map((p) => p.out - o.out)) > 0.28 && o.out > -0.3 && other[0].out > 0.2; // both hands coming in from wide
  const reaching = o && o.extension - Math.min(...other.map((p) => p.extension)) > 0.35;
  const sinking = most('up', -1) > 0.13; // the other hand drops too: bending down or lowering both hands
  const outside = Math.max(...hist.map((p) => p.out)), deepest = Math.min(...hist.map((p) => p.up));
  // A fist that has just stopped. Halfway up, a block looks like a jab; once stopped, the block is clearly higher.
  const prev = hist.at(-2), stopped = !!prev && Math.abs(now.up - prev.up) < 0.1 && Math.abs(now.fold - prev.fold) < 0.09;
  const high = Math.max(...hist.map((p) => (p.elbowUp > -0.3 && p.out > 0.1 ? Math.min(p.up, (p.tall ?? 9) * 1.3) : -9))); // how high the fist was wound up
  for (const p of hist.slice(0, -1)) {
    const inward = p.out - now.out, rise = now.up - p.up, extend = p.fold - now.fold;
    // Overhand: from above the shoulder with a raised elbow, thrown down or across the front.
    const over = Math.max(0, p.up - now.up) + Math.max(0, inward) * 0.9;
    if (high > 0.55 && p.up > 0.3 && p.elbowUp > -0.35 && !together && now.up > -0.8 && (now.up < p.up - 0.12 || inward > 0.4) && over > 0.5 * k && now.elbowUp > -0.62 && (now.out < 0.35 || now.fore < 0.7)) { offer('overhand', p, over); continue; }
    if (high > 0.55) continue; // still on its way over the top
    if (outside > 0.5) {
      // With a raised elbow the swing is obvious early; with a low one, wait until the fist has crossed in front.
      const elbowOut = now.elbowUp > (now.up < -0.5 ? -0.7 : -0.35);
      if (p.out > 0.45 && !together && !closing && (elbowOut ? inward > 0.15 * k && inward + Math.max(0, rise) * 0.5 > 0.24 * k : inward > 0.6 * k && now.out < 0.15 && now.up > -0.9)) offer('hook', p, inward * 1.4 + (elbowOut ? Math.max(0, rise) * 0.6 : 0));
      continue;
    }
    // Uppercut: one hand drives up from below, elbow still at the ribs, and finishes with the forearm upright.
    if (p.up < -0.65 && p.fold > 0.8 && rise > 0.45 * k && now.up > -0.6 && now.fore > (rise > 1 ? 0.4 : 0.55) && !together) {
      if (deepest > -1.25) offer('uppercut', p, rise);
      else if (now.fold < 0.84) offer('uppercut', p, rise, 5); // from the hip; merely lifting a hanging arm keeps the elbow back
    }
    if (together || deepest < -1 && now.up - deepest > 0.6) continue; // coming up from below is never a straight
    // Straight: the forearm points at the camera. An upright forearm is a block, however far the elbow lifts.
    const gain = now.extension - p.extension;
    if (now.out - p.out > 0.16 || now.out > 0.4) continue; // winding up, not punching
    if (now.up < -0.35) {
      // Low down the elbow hardly lifts, so go by the arm stretching out. A hand on its way down passes through quickly; a punch stops there.
      const there = now.up > -0.85 || (!!prev && Math.abs(now.up - prev.up) < 0.13);
      if (!reaching && there && now.fore < 0.72 && now.up > -1.45 && rise < 0.1 && !sinking && now.out < 0.03
        && (extend > 0.15 * k && now.fold < 0.79 || gain > 0.4 * k && now.extension > 0.55 && now.fold < 0.885 || p.fore - now.fore > 0.2 && now.fore < 0.27 && p.up - now.up > 0.18 && now.fold < 0.885)) offer('straight', p, Math.max(extend * 1.4, gain * 0.9, (p.fore - now.fore) * 1.2) + Math.abs(rise) * 0.5, 1.8);
    } else if (now.extension < 0.1) continue;
    else if (now.fore < 0.75 ? extend > 0.24 * k && now.fold < 0.74 && rise < 0.45
      // Seen from a low laptop camera a head-high jab keeps some forearm length, but the fist never climbs like a block.
      : now.fore < 0.93 && extend > 0.36 * k && now.fold < 0.6 && now.up < 0.28 && rise < 0.32
        || stopped && now.fore < 1.05 && extend > 0.29 * k && now.fold < 0.6 && now.up < 0.36 && rise < 0.52 && most('up', 1) < 0.17
        // Close to a wide lens a head-high punch slides up the picture like a block does, but only a punch leaves the arm straight.
        || most('up', 1) < 0.12 && (!o || o.up < 0.4) && now.straight > 0.86 && now.straight - p.straight > 0.35 && extend > 0.3 * k && now.fold < 0.42 && now.up < 0.68) offer('straight', p, extend * 1.4);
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
    this.fired = {}; this.lowAt = {}; this.seenAt = {};
    this.filter = new LandmarkFilter();
    this.lead = 0; // which shoulder is nearer: above 0 left (orthodox), below 0 right (southpaw)
    this.state = { tracked: false, head: { x: 0, duck: 0, back: 0, roll: 0 }, body: { yaw: 0, tilt: 0 }, dodge: '', guard: '', hands: { L: null, R: null } };
  }

  beginCalibration() { this.neutral = null; this.samples = []; }
  get calibration() { return this.neutral ? 1 : (this.samples?.length ?? 0) / 25; }

  measure(im, aspect) {
    const sx = (p) => (1 - p.x) * aspect; // mirrored, in units of image height
    const [l, r] = [im[11], im[12]];
    // The middle of the face moves less than the nose when the player only looks around.
    const face = [NOSE, EAR_L, EAR_R].map((i) => im[i]), mid = (key) => (face[0][key] * 0.4 + (face[1][key] + face[2][key]) * 0.3);
    const hips = Math.min(...[23, 24].map((i) => im[i]?.visibility ?? 0)) > 0.6;
    const sh = { x: (sx(l) + sx(r)) / 2, y: (l.y + r.y) / 2 }, hip = hips && { x: (sx(im[23]) + sx(im[24])) / 2, y: (im[23].y + im[24].y) / 2 };
    const x = (1 - mid('x')) * aspect;
    return {
      x, y: mid('y'),
      shoulders: Math.hypot((l.x - r.x) * aspect, l.y - r.y),
      arm: Math.max(...['L', 'R'].map((k) => { const { s, e } = ARM[k]; return Math.hypot((im[s].x - im[e].x) * aspect, im[s].y - im[e].y); })),
      ears: Math.hypot((im[EAR_L].x - im[EAR_R].x) * aspect, im[EAR_L].y - im[EAR_R].y),
      turn: ((im[EAR_L].x + im[EAR_R].x) / 2 - im[NOSE].x) * aspect / (Math.hypot((im[EAR_L].x - im[EAR_R].x) * aspect, im[EAR_L].y - im[EAR_R].y) || 1), // which way the face points
      torso: hips ? Math.hypot(sh.x - hip.x, sh.y - hip.y) : 0,
      lean: hips ? x - hip.x : 0, // head to the side of the hips
      tilt: hips ? Math.atan2(sh.x - hip.x, Math.max(0.02, hip.y - sh.y)) : null,
      // Positive when the head tips to the player's right.
      roll: Math.atan2(im[EAR_R].y - im[EAR_L].y, Math.abs(sx(im[EAR_R]) - sx(im[EAR_L])) || 1e-4),
    };
  }

  /** @returns punches detected in this frame */
  update({ image: raw, t, w, h }) {
    const st = this.state;
    const seen = (i) => (raw[i]?.visibility ?? 1) > 0.5;
    st.tracked = !!raw?.length && seen(NOSE) && seen(11) && seen(12);
    if (!st.tracked) { this.hist.L.length = this.hist.R.length = 0; st.guard = st.dodge = ''; this.lostAt ??= t; return []; }
    // Back after leaving the picture: probably standing somewhere else, so measure the stance again.
    if (t - (this.lostAt ?? t) > 2500 && this.neutral) this.beginCalibration();
    this.lostAt = null;
    const image = this.filter.apply(raw, t, w / h, this.neutral ? this.neutral.shoulders * this.scale : Math.hypot((raw[11].x - raw[12].x) * w / h, raw[11].y - raw[12].y) || 0.2);

    const m = (this.m = this.measure(image, w / h));
    const dt = Math.min(0.1, (t - (this.t ?? t - 33)) / 1000);
    this.t = t;
    if (!this.neutral) this.calibrate(m);

    if (this.neutral) {
      const n = this.neutral;
      const scale = this.bodyScale(m, dt), k = SHOULDER_M / (n.shoulders * scale);
      const goal = {
        x: clamp((m.x - n.x) * k, -0.5, 0.5),
        duck: clamp((m.y - n.y) * k, -0.15, 0.6),
        back: (m.y - n.y) * k < -0.07 || t - (this.lowT ?? -1e9) < 900 ? 0 : clamp(this.leanBack(m, n, scale), -0.2, 0.4), // head above its usual height: he was bending before, not leaning now
        roll: clamp(m.roll - n.roll, -0.6, 0.6),
      };
      if (goal.duck > 0.1) this.lowT = t; // coming up from a duck shrinks the picture too
      const a = 1 - Math.exp(-dt * 22), slow = 1 - Math.exp(-dt * 9);
      st.head.x += (goal.x - st.head.x) * a;
      st.head.duck += (goal.duck - st.head.duck) * a;
      st.head.back += (goal.back - st.head.back) * slow;
      st.head.roll += (goal.roll - st.head.roll) * slow;
      // Wherever the player settles becomes the new centre, so stepping around never counts as a held dodge.
      const small = Math.abs(goal.x) < 0.09 && Math.abs(goal.duck) < 0.09;
      const still = this.settled(m, scale, n.shoulders * scale, t);
      const drift = 1 - Math.exp(-dt * (still.head ? 2.5 : small ? 0.15 : 0));
      const up = goal.duck < -0.05 ? 1 - Math.exp(-dt * 5) : drift; // standing taller than the reference means the reference was low
      n.x += (m.x - n.x) * drift; n.y += (m.y - n.y) * up; n.roll += (m.roll - n.roll) * drift; n.turn += (m.turn - n.turn) * drift;
      n.lean += (m.lean / (n.shoulders * scale) - n.lean) * drift;
      this.readBody(m, n, scale, dt);
      // Distance settles on its own, because a boxer's head rarely stops swaying.
      n.ref += (scale - n.ref) * (1 - Math.exp(-dt * (still.distance ? 4 : 0.2)));
    }

    const n = this.neutral ?? { ...m, arm: 0.8, fore: 0.86 }, unit = n.shoulders * (this.neutral ? this.scale : 1);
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
      const sf = -side * 0.5 * Math.sin(st.body.yaw); // the lead shoulder starts nearer the camera
      // How straight the arm is: 0 folded in guard, 1 fully stretched.
      const reach = Math.hypot(elbow.x + fore.x, elbow.y + fore.y, ed + fd) / (armLen + foreLen);
      now.extension = clamp((reach - 0.35) / 0.55, 0, 1); now.depth = ed + fd;
      const away = distance(unit, SHOULDER_M), C = sight(chest, w / h), X = C.x * away, Y = C.y * away, see = (i) => sight(image[i], w / h);
      const S0 = see(s), sz = away - sf * SHOULDER_M, S = { x: S0.x * sz, y: S0.y * sz, z: sz };
      // The model's own depth is rough, but it does tell an arm in front of the body from one hanging beside it.
      // A limb that looks clearly shorter than it is needs no hint: it must be pointing at the camera.
      const ahead = (a, b, looks) => clamp(Math.max(((image[a].z ?? 0) - (image[b].z ?? -1)) * (w / h) / unit * SHOULDER_M / 0.3, (0.85 - looks) / 0.2), 0, 1);
      const E = along(S, see(e), armLen * SHOULDER_M, .05, ahead(s, e, now.upper / armLen)), W = along(E, see(wi), foreLen * SHOULDER_M, .5, ahead(e, wi, now.lower / foreLen));
      const place = { x: W.x - X, y: W.y - Y, f: away - W.z, ex: E.x - X, ey: E.y - Y, ef: away - E.z, sx: S.x - X, sy: S.y - Y, sf: away - S.z };
      // How straight the arm is: 0 folded in guard, 1 fully stretched.
      place.extension = clamp((Math.hypot(W.x - S.x, W.y - S.y, W.z - S.z) / ((armLen + foreLen) * SHOULDER_M) - 0.35) / 0.55, 0, 1);
      now.straight = place.extension;
      now.tall = (W.y - S.y) / SHOULDER_M; // height above the shoulder without the stretching of perspective
      st.hands[hand] = follow(st.hands[hand], place, dt);
      st.hands[hand].at = performance.now();
      const vis = image[wi].visibility ?? 1;
      if (vis >= 0.3) this.seenAt[hand] = t;
      // Fast fists blur, so forgive a short loss of the hand.
      if (!this.neutral || t - (this.seenAt[hand] ?? -1e9) > 200) { hist.length = 0; up[hand] = false; continue; }
      up[hand] = this.guardOf(now, fore, fromChest(image[wi]), st.guard);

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
      // The same fist rising after a punch to the body is on its way back to guard.
      if (hit.kind === 'uppercut' && t - (this.lowAt[hand] ?? -1e9) < 950) continue;
      // A big swing drags the other shoulder forward. Straight after one, that arm has to be clearly stretched to count.
      if (hit.kind === 'straight' && t - (this.fired[hand === 'L' ? 'R' : 'L'] ?? -1e9) < (this.swung?.[hand === 'L' ? 'R' : 'L'] ? 420 : 220) && (this.swung?.[hand === 'L' ? 'R' : 'L'] || now.straight < 0.8) && now.fore > 0.4 && now.fold > 0.38) continue;
      punches.push({ hand, kind: hit.kind, dir: this.direction(hist, hand), extension: now.straight, target: hit.kind !== 'uppercut' && hit.kind !== 'overhand' && (now.up < (hit.kind === 'straight' ? -0.3 : -0.42) || st.head.duck > 0.14) ? 'body' : 'head', power: clamp((hit.speed - 1.5) / 7, 0.25, 1) });
      if (hit.kind === 'straight' && now.up < -0.42) this.lowAt[hand] = t;
      // A low hand has to travel back up to guard, which must not count as another punch.
      this.cool[hand] = t + (now.up < -0.5 ? 620 : hit.kind === 'hook' ? 450 : 330);
      this.fired[hand] = t; (this.swung ??= {})[hand] = hit.kind === 'hook' || hit.kind === 'overhand';
    }
    // Cover up with both hands, high or at the ribs. A blink in tracking doesn't drop it.
    const guard = up.L && up.R ? (up.L === 'high' || up.R === 'high' ? 'high' : 'low') : '';
    if (guard) { st.guard = guard; this.guardT = t; } else if (t - (this.guardT ?? -1e9) > 110) st.guard = '';
    return punches;
  }

  /** Where one hand is covering: 'high', 'low' or ''. Slightly easier to keep than to enter, so it never flickers. */
  guardOf(now, fore, at, was) {
    const e = was ? 0.1 : 0, across = Math.abs(at.x) / SHOULDER_M;
    if (now.out > 0.45 + e) return '';
    if (now.up > -0.4 - e && fore.y > 0 && (now.fore > 0.72 - e || now.fold > 0.7 - e)) return 'high';
    if (now.up > -1.3 - e && now.up <= -0.4 && across < 0.72 + e && fore.y > -0.3 - e && now.fold > 0.6 - e) return 'low';
    return '';
  }

  /** Which way a fist has been travelling: x to the player's right, y up, z towards the opponent. */
  direction(hist, hand) {
    const a = hist.at(-1), b = hist[Math.max(0, hist.length - 4)], side = hand === 'L' ? -1 : 1;
    const v = { x: (a.out - b.out) * side, y: a.up - b.up, z: Math.max(0.05, a.depth - b.depth) }, l = Math.hypot(v.x, v.y, v.z);
    return { x: v.x / l, y: v.y / l, z: v.z / l };
  }

  /** Leaning away makes the face and body shrink together. Looking aside only narrows the face, so that never counts. */
  leanBack(m, n, scale) {
    const face = 1 - m.ears / n.ears / n.ref, body = 1 - scale / n.ref;
    if (Math.abs(m.turn - n.turn) > 0.22) return Math.min(0, body * 0.9);
    return face > 0 && body > 0 ? Math.min(face, body * 1.6) * 2.6 : Math.min(0, body * 0.9);
  }

  /** Turn and tilt of the chest, and the dodge being made. */
  readBody(m, n, scale, dt) {
    const st = this.state, unit = n.shoulders * scale, L = this.last?.L, R = this.last?.R;
    // The nearer arm looks longer while both hang in guard. Collected slowly: nobody switches stance in an instant.
    if (L && R && L.fold > 0.5 && R.fold > 0.5 && L.elbowUp < -0.4 && R.elbowUp < -0.4) this.lead += (clamp((L.upper - R.upper) * 6, -1, 1) - this.lead) * (1 - Math.exp(-dt * 1.5));
    const narrow = Math.max(0, 0.97 - m.shoulders / unit), yaw = Math.min(1.15, 2.1 * Math.sqrt(narrow)) * clamp(this.lead * 4, -1, 1);
    const k = 1 - Math.exp(-dt * 12);
    st.body.yaw += (yaw - st.body.yaw) * k;
    st.body.tilt += ((m.tilt ?? clamp(st.head.x * 1.5, -0.4, 0.4)) - st.body.tilt) * k;
    const h = st.head, was = st.dodge, lean = m.torso ? m.lean / unit - n.lean : 0, keep = (on, off, key) => (was === key ? off : on);
    const side = Math.abs(lean) > Math.abs(h.x) / SHOULDER_M ? lean * SHOULDER_M : h.x;
    st.dodge = h.duck > keep(0.13, 0.08, 'duck') ? 'duck'
      : Math.abs(lean) > keep(0.21, 0.13, was === 'left' || was === 'right' ? was : '-') || Math.abs(h.x) > keep(0.15, 0.1, was === 'left' || was === 'right' ? was : '-') ? (side < 0 ? 'left' : 'right')
        : h.back > keep(0.13, 0.08, 'back') ? 'back' : '';
  }

  /** Shoulder width in the picture as it would be face on, even when the player stands side-on. */
  bodyUnit(m) {
    // The player's own proportions, measured facing the camera, show how wide the shoulders really are.
    const known = this.profile?.torso ?? TORSO;
    if (m.torso) this.widest = Math.max(this.widest ?? 0, Math.min(0.85, m.shoulders / m.torso) - 0.02);
    return Math.max(m.shoulders, this.profile?.ears ? m.ears / this.profile.ears * 0.96 : 0, m.torso * Math.max(known, this.profile?.torso ? 0 : this.widest ?? 0));
  }

  /** Current body size against calibration: how near the player is standing. */
  bodyScale(m, dt) {
    const n = this.neutral, side = m.shoulders / n.shoulders;
    // Turning narrows the shoulders, looking aside narrows the face and bending shortens the torso. Only distance
    // changes all of them, so believe the middle one, and never less than the shoulders show.
    const all = [side, m.ears / n.ears];
    if (n.torso && m.torso) all.push(m.torso / n.torso);
    all.sort((a, b) => a - b);
    const now = clamp(Math.max(side, all[1]), 0.25, 3);
    this.scale += (now - this.scale) * (1 - Math.exp(-dt * (now > this.scale ? 10 : 5)));
    return this.scale;
  }

  /** Which of head position and distance have barely changed for a second. */
  settled(m, scale, unit, t) {
    const p = (this.past ??= []);
    p.push({ t, x: m.x / unit, y: m.y / unit, scale });
    while (t - p[0].t > 1000) p.shift();
    const span = (key) => Math.max(...p.map((q) => q[key])) - Math.min(...p.map((q) => q[key]));
    const full = t - p[0].t > 850, distance = full && span('scale') < 0.03 * scale;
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
    const torso = this.samples.every((q) => q.torso) ? avg('torso') : 0, unit = this.bodyUnit({ shoulders: sh, torso, ears: avg('ears') });
    this.neutral = { x: cx, y: cy, shoulders: unit, ears: avg('ears'), turn: avg('turn'), arm: Math.max(this.profile?.arm ?? 0, clamp(avg('arm') / unit, 0.75, 1.05)), fore: this.profile?.fore ?? 0.86, roll: avg('roll'),
      torso, lean: avg('lean') / unit, ref: 1 };
    this.scale = 1;
    this.past = [];
  }
}
