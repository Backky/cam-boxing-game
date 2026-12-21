// Dev only: realistic player movements for checking detection. Hands are in the figure's own metres (left is +x).
const G = { L: [0.11, 1.42, 0.3], R: [-0.11, 1.42, 0.3] }, HANG = { L: [0.26, 0.86, 0.05], R: [-0.26, 0.86, 0.05] }, CHIN = { L: [0.09, 1.51, 0.28], R: [-0.09, 1.51, 0.28] }, BLOCK = { L: [0.09, 1.6, 0.28], R: [-0.09, 1.6, 0.28] };
const BEND = { crouch: 0.16, pitch: 0.45 }, BG = { L: [0.11, 1.2, 0.5], R: [-0.11, 1.2, 0.5], ...BEND };
const at = (t, ...o) => Object.assign({ t }, ...o);
const strike = (base, hand, hit, load, extra = {}) => [at(0, base), at(0.5, base), ...(load ? [at(0.72, base, { [hand]: load })] : []), at(0.86, base, { [hand]: hit }, extra), at(0.93, base, { [hand]: hit }, extra), at(1.2, base), at(1.9, base)];

/** name: [expected detections, keyframes] */
export const PLAYER_MOVES = {
  'raise guard': ['', [at(0, HANG), at(0.5, HANG), at(0.8, G), at(1.7, G)]],
  'raise guard fast': ['', [at(0, HANG), at(0.5, HANG), at(0.68, G), at(1.7, G)]],
  'raise block': ['', [at(0, HANG), at(0.5, HANG), at(0.72, BLOCK), at(1.7, BLOCK)]],
  'guard to block': ['', [at(0, G), at(0.5, G), at(0.65, BLOCK), at(1.2, BLOCK), at(1.4, G), at(1.9, G)]],
  'one hand to block': ['', [at(0, G), at(0.5, G), at(0.65, G, { L: BLOCK.L }), at(1.2, G, { L: BLOCK.L }), at(1.4, G), at(1.9, G)]],
  'staggered block': ['', [at(0, G), at(0.5, G), at(0.6, G, { L: [0.1, 1.54, 0.28] }), at(0.65, { L: BLOCK.L, R: [-0.1, 1.5, 0.29] }), at(0.75, BLOCK), at(1.2, BLOCK), at(1.4, G), at(1.9, G)]],
  'chin block': ['', [at(0, G), at(0.5, G), at(0.65, CHIN), at(1.2, CHIN), at(1.4, G), at(1.9, G)]],
  'one hand to chin': ['', [at(0, G), at(0.5, G), at(0.65, G, { L: CHIN.L }), at(1.2, G, { L: CHIN.L }), at(1.4, G), at(1.9, G)]],
  'lower hands': ['', [at(0, G), at(0.5, G), at(0.8, HANG), at(1.7, HANG)]],
  'bend down and up': ['', [at(0, G), at(0.5, G), at(0.8, BG), at(1.3, BG), at(1.6, G), at(2, G)]],
  jab: ['L straight head', strike(G, 'L', [0.04, 1.45, 0.75], null, { yaw: -0.4 })],
  cross: ['R straight head', strike(G, 'R', [-0.04, 1.45, 0.8], null, { yaw: 0.5 })],
  'low jab': ['L straight body', strike(BG, 'L', [0.04, 1.02, 0.95], null, { yaw: -0.4 })],
  'low cross': ['R straight body', strike(BG, 'R', [-0.04, 1.02, 0.98], null, { yaw: 0.5 })],
  'body jab standing': ['L straight body', strike(G, 'L', [0.04, 1.08, 0.7], null, { yaw: -0.4 })],
  uppercut: ['R uppercut head', strike(G, 'R', [-0.05, 1.5, 0.42], [-0.18, 1.05, 0.25], { yaw: 0.4 })],
  'uppercut from hip': ['R uppercut head', strike(G, 'R', [-0.05, 1.5, 0.42], [-0.25, 0.9, 0.12], { yaw: 0.4 })],
  'left uppercut': ['L uppercut head', strike(G, 'L', [0.05, 1.5, 0.42], [0.2, 1.0, 0.2], { yaw: -0.4 })],
  'bent uppercut': ['R uppercut head', strike(BG, 'R', [-0.05, 1.32, 0.62], [-0.22, 0.85, 0.35], { yaw: 0.4 })],
  'low left hook': ['L hook body', strike(BG, 'L', [-0.05, 1.05, 0.6], [0.5, 1.02, 0.3], { yaw: -0.6 })],
  'hands wide to guard': ['', [at(0, { L: [0.5, 1.2, 0.2], R: [-0.5, 1.2, 0.2] }), at(0.5, { L: [0.5, 1.2, 0.2], R: [-0.5, 1.2, 0.2] }), at(0.75, G), at(1.7, G)]],
  'left hook': ['L hook head', strike(G, 'L', [-0.05, 1.45, 0.45], [0.55, 1.38, 0.2], { yaw: -0.6 })],
  'right hook': ['R hook head', strike(G, 'R', [0.05, 1.45, 0.45], [-0.55, 1.38, 0.2], { yaw: 0.6 })],
};

export async function check(names = Object.keys(PLAYER_MOVES), reps = 2, trace = false) {
  const g = window.__game, s = window.__sim, fps = s.fps(), out = {};
  for (const n of names) {
    const [want, keys] = PLAYER_MOVES[n], got = [], rows = [];
    for (let i = 0; i < reps; i++) {
      s.play(keys); await s.step(2); g.log.length = 0;
      await s.step(Math.ceil(keys.at(-1).t * fps), (d, k) => {
        if (!trace || i || k / fps < 0.4 || k / fps > 1.1) return;
        const row = ['L', 'R'].map((h) => { const p = g.reader.last?.[h]; const [S, E, W] = h === 'L' ? [11, 13, 15] : [12, 14, 16], z = d.world; return p && `${h} out ${p.out.toFixed(2)} up ${p.up.toFixed(2)} el ${p.elbowUp.toFixed(2)} fold ${p.fold.toFixed(2)} fore ${p.fore?.toFixed(2)} z ${(z[S].z - z[E].z).toFixed(2)},${(z[E].z - z[W].z).toFixed(2)} v ${d.image[W].visibility.toFixed(1)}`; });
        rows.push((k / fps).toFixed(2) + ' ' + (trace === 'both' ? row.join(' | ') : row[want.startsWith('R') ? 1 : 0]));
      });
      got.push(g.log.map((p) => `${p.hand} ${p.kind} ${p.target}`).join(' + '));
    }
    const ok = got.filter((q) => q === want).length;
    out[n] = trace ? { ok: `${ok}/${reps}`, got, rows } : `${ok}/${reps}` + (ok < reps ? ' got: ' + got.map((q) => q || 'nothing').join(' ; ') : '');
  }
  s.play(null);
  return out;
}
