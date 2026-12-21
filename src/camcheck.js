// Watches the camera picture while you play and says what would make tracking better. Runs all the time; only speaks up when something stays wrong.

/** Average brightness (0-255) of the whole picture and of the middle, from small RGBA pixels. */
export function brightness(px, w, h) {
  let all = 0, mid = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, v = px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
    all += v;
    if (x > w * 0.3 && x < w * 0.7 && y > h * 0.2) { mid += v; n++; }
  }
  return { all: all / (w * h), mid: mid / n };
}

export const TIPS = {
  dark: 'Too dark. Turn on a light in front of you.',
  backlight: 'The light is behind you. Put it in front of you.',
  close: 'Too close. Step back a little.',
  far: 'Too far. Step closer.',
  head: 'Your head is near the top edge. Tilt the camera up or step back.',
  hips: 'Step back, or tilt the camera down, until your waist is in the picture. Side-on stances track better that way.',
  side: 'Move towards the middle of the picture.',
  slow: 'The camera is slow. More light and fewer open apps will help.',
};
const HOLD = 1200; // ms a problem has to last before it is mentioned

export class CameraCheck {
  constructor() { this.light = null; this.since = {}; this.tip = ''; }

  /** What is wrong with this frame, worst first. unit is the shoulder width face on, as a share of picture width. */
  problems({ image, unit, fps }) {
    const out = [], l = this.light, im = image;
    if (l && l.all < 42) out.push('dark'); else if (l && l.mid < 60 && l.all > l.mid * 1.9) out.push('backlight');
    if (im?.length) {
      const x = (im[11].x + im[12].x) / 2, hips = Math.min(im[23]?.visibility ?? 0, im[24]?.visibility ?? 0) > 0.6 && im[23].y < 1.02;
      if (unit > 0.36) out.push('close'); else if (unit < 0.075) out.push('far');
      if (x < 0.25 || x > 0.75) out.push('side');
      if (im[0].y < 0.1 && unit <= 0.36) out.push('head');
      if (!hips && unit <= 0.36) out.push('hips');
    }
    if (fps && fps < 14) out.push('slow');
    return out;
  }

  /** @returns the tip to show, or ''. */
  update(frame, now) {
    const bad = this.problems(frame);
    for (const k of Object.keys(TIPS)) if (bad.includes(k)) this.since[k] ??= now; else delete this.since[k];
    this.tip = bad.find((k) => now - this.since[k] >= HOLD) ?? '';
    return this.tip;
  }
}
