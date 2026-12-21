// Dev only: films each punch through the simulator, returns raw landmark traces and a contact sheet.
import { MOVES } from '../fight.js';
const LINKS = [[11, 13], [13, 15], [12, 14], [14, 16], [11, 12]];
const q = (v) => Math.round(v * 100);

export async function probe(names = Object.keys(MOVES), frames = [5, 9, 11, 14], trace = true) {
  const g = window.__game, s = window.__sim, cols = frames.length, W = 320, H = 240;
  const sheet = document.getElementById('sheet') ?? document.createElement('canvas');
  sheet.id = 'sheet'; sheet.width = W * cols; sheet.height = H * names.length;
  sheet.style.cssText = 'position:fixed;left:0;top:0;width:100%;z-index:99';
  document.body.append(sheet);
  const x = sheet.getContext('2d'), out = {};
  for (const [r, k] of names.entries()) {
    const L = MOVES[k].hand === 'L', [S, E, Wr] = L ? [11, 13, 15] : [12, 14, 16], rows = [];
    g.log.length = 0;
    s.punch(MOVES[k]);
    await s.step(24, ({ world: w, image: m }, i) => {
      const c = frames.indexOf(i);
      if (c >= 0) {
        x.drawImage(s.canvas, c * W, r * H, W, H); x.strokeStyle = '#f00'; x.lineWidth = 2;
        for (const [a, b] of LINKS) { x.beginPath(); x.moveTo((c + m[a].x) * W, (r + m[a].y) * H); x.lineTo((c + m[b].x) * W, (r + m[b].y) * H); x.stroke(); }
      }
      if (i < 5 || i > 18) return;
      const sh = Math.hypot((m[11].x - m[12].x) * 4 / 3, m[11].y - m[12].y);
      rows.push([i, 'w', q(w[S].x - w[Wr].x), q(w[S].y - w[Wr].y), q(w[S].z - w[Wr].z), 'im', q((m[S].x - m[Wr].x) * 4 / 3 / sh), q((m[S].y - m[Wr].y) / sh), 'elbow', q((m[S].x - m[E].x) * 4 / 3 / sh), q((m[S].y - m[E].y) / sh), 'sh', q(sh), 'z', q(m[Wr].z)].join(' '));
    });
    await s.step(26);
    out[k] = [g.log.map((p) => `${p.hand} ${p.kind} ${p.target} ${p.power.toFixed(2)}`).join(' + '), ...(trace ? rows : [])];
  }
  return out;
}
