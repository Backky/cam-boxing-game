// Replays recorded pose results through MotionReader and scores them. See src/dev/record.js for how clips are made.
import { MotionReader } from '../src/motion.js';

export function unpack(rec, [t, flat, , depth]) {
  if (!flat.length) return { t, w: rec.w, h: rec.h, image: undefined };
  const image = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  rec.points.forEach((p, i) => { image[p] = { x: flat[i * 3], y: flat[i * 3 + 1], visibility: flat[i * 3 + 2] }; });
  rec.depths?.forEach((p, i) => { image[p].z = depth[i]; });
  return { t, w: rec.w, h: rec.h, image };
}

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

export function score(rec, make = () => new MotionReader()) {
  const reader = make(), fails = [], tally = {};
  const add = (kind, ok, note) => { const q = (tally[kind] ??= [0, 0]); q[0] += ok; q[1]++; if (!ok) fails.push(`${rec.camera} ${note}`); };
  const old = (h) => (h.duck > 0.15 ? 'duck' : h.back > 0.2 ? 'back' : h.x > 0.15 ? 'right' : h.x < -0.15 ? 'left' : '');
  const still = [], lag = [];
  for (const c of rec.clips) {
    if (/^stance/.test(c.kind)) { reader.beginCalibration(); }
    const got = [], states = [], path = [];
    for (const row of c.rows) {
      const data = unpack(rec, row), t0 = got.length;
      got.push(...reader.update(data).map((p) => ({ ...p, t: data.t })).filter((p) => c.kind === 'quick' || p.t - c.rows[0][0] > 300)); // the figure jumps to a new pose when a clip starts
      const s = reader.state;
      states.push({ t: data.t, guard: s.guard === true ? 'high' : s.guard || '', dodge: s.dodge ?? old(s.head), head: { ...s.head }, L: s.hands.L && { ...s.hands.L }, R: s.hands.R && { ...s.hands.R } });
      if (got.length > t0) path.push(data.t);
    }
    const t0 = c.rows[0][0], named = got.map((p) => `${p.hand} ${p.kind} ${p.target}`).join(' + ');
    if (c.kind === 'punch') add(c.want ? 'punch' : 'noPunch', named === c.want, `${c.label}: ${named || 'nothing'}`);
    if (c.kind === 'quick') add('quick', named === c.want, `quick ${c.label}: ${named || 'nothing'}`);
    if (c.kind === 'punch' || c.kind === 'guard') { const b = states.filter((s) => s.t - t0 > 300 && s.dodge === 'back').length; add('noFalseBack', b * (c.rows[1][0] - t0) < 120, `${c.label}: false lean back`); }
    if (c.kind === 'head') {
      const from = 0.6, seen = new Set(states.filter((s) => s.t - t0 > from * 1000 && s.t - t0 < 1250).map((s) => s.dodge).filter(Boolean));
      add('dodge', c.want ? seen.size === 1 && seen.has(c.want) : seen.size === 0, `${c.label}: ${[...seen].join('+') || 'nothing'}`);
      add('headNoPunch', !got.length, `${c.label} punched: ${named}`);
      if (c.label === 'stand still') still.push(...states.slice(15));
    }
    if (c.kind === 'guard') {
      const end = states.filter((s) => s.t - t0 > 1200).map((s) => s.guard), right = end.filter((g) => g === c.want).length / end.length;
      add('guard', right > 0.9, `${c.label}: ${Math.round(right * 100)}% of the time, ends ${end.at(-1) || 'none'}`);
      add('guardNoPunch', !got.length, `${c.label} punched: ${named}`);
    }
    // Delay: how much later the drawn glove moves than the real wrist, for clean arm movements.
    if (c.kind === 'punch' && /jab|cross|hook|block/.test(c.label)) {
      const shoulders = Math.hypot(...[0, 1].map((k) => { const i = rec.points.indexOf(11) * 3 + k, j = rec.points.indexOf(12) * 3 + k; return (median(c.rows.filter((r) => r[1].length).map((r) => r[1][i] - r[1][j]))) * (k ? 1 : 4 / 3); }));
      const hand = /^right|cross/.test(c.label) ? 'R' : 'L', off = hand === 'L' ? 0 : 2;
      const real = c.rows.map((r) => [-r[2][off] * 4 / 3 / shoulders * 0.36, -r[2][off + 1] / shoulders * 0.36]), drawn = states.map((s) => s[hand] && [s[hand].x, s[hand].y]);
      if (drawn.every(Boolean)) {
        const step = c.rows[1][0] - c.rows[0][0], err = (d) => { // compare speeds, so constant offsets don't matter
          let e = 0, n = 0;
          for (let i = 6; i < real.length - 1; i++) { const u = i - d, k = Math.floor(u), f = u - k; if (k < 1) continue; for (const a of [0, 1]) { const at = (j) => real[j][a] - real[j - 1][a]; const v = at(k) * (1 - f) + at(Math.min(k + 1, real.length - 1)) * f; e += (drawn[i][a] - drawn[i - 1][a] - v) ** 2; } n++; }
          return e / n;
        };
        let best = 0; for (let d = 0; d < 4; d += 0.1) if (err(d) < err(best)) best = d;
        lag.push(best * step);
      }
    }
  }
  const wobble = (get) => { // average frame-to-frame movement while standing still, mm
    let s = 0; for (let i = 1; i < still.length; i++) s += Math.hypot(...get(still[i]).map((v, k) => v - get(still[i - 1])[k]));
    return Math.round(s / (still.length - 1) * 10000) / 10;
  };
  return { tally, fails, jitter: { hands: still.length ? wobble((s) => [s.L.x, s.L.y]) : 0, reach: still.length ? wobble((s) => [s.L.f]) : 0, head: still.length ? wobble((s) => [s.head.x, s.head.duck]) : 0 }, lag: Math.round(median(lag)) };
}
