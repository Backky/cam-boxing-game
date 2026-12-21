// Guided camera setup: learns the player's arm length and how fast they punch, and remembers both on this computer.
const KEY = 'southside-setup';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
export const SENSITIVITY = { min: 0.7, max: 1.4 };
export const PUNCHES = 4;

export function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY));
    return p && Number.isFinite(p.sensitivity) ? { ...p, sensitivity: clamp(p.sensitivity, SENSITIVITY.min, SENSITIVITY.max) } : null;
  } catch { return null; }
}
export function saveProfile(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private window: lasts for this visit only */ } }

/** Steps after the stance has been measured: arms out, then a few punches. */
export class Setup {
  constructor(reader) { this.reader = reader; this.step = 'reach'; this.samples = []; this.count = 0; this.quiet = 0; this.sensitivity = 1; }

  /** Call once per camera frame. */
  sample(dt) {
    const r = this.reader;
    if (this.step === 'reach') {
      const { L, R } = r.last ?? {};
      const out = (a) => a && Math.abs(a.elbowUp) < 0.42 && a.elbowOut > 0.5;
      if (out(L) && out(R)) this.samples.push([(L.upper + R.upper) / 2, L.seen && R.seen ? (L.lower + R.lower) / 2 : 0]);
      else this.samples.length = Math.max(0, this.samples.length - 1);
      if (this.samples.length < 24) return;
      const arm = clamp(median(this.samples.map((s) => s[0])), 0.65, 1.2), fore = this.samples.filter((s) => s[1]).map((s) => s[1]);
      this.profile = { arm, fore: fore.length > 12 ? clamp(median(fore) / arm, 0.76, 0.98) : null };
      r.neutral.arm = arm; r.neutral.fore = this.profile.fore ?? 0.86;
      r.profile = this.profile;
      this.step = 'punch';
    } else if (this.step === 'punch') {
      this.quiet += dt;
      // Nothing recognised for a while: this player's punches are softer or their camera slower, so listen harder.
      if (this.quiet > 4 && this.sensitivity < 1.35) { this.sensitivity += 0.1; r.sensitivity = this.sensitivity; this.quiet = 1.5; }
    }
  }

  punches(list) {
    if (this.step !== 'punch' || !list.length) return;
    this.count += list.length; this.quiet = 0;
    if (this.count >= PUNCHES) this.step = 'done';
  }

  get progress() { return this.step === 'reach' ? this.samples.length / 24 : this.count / PUNCHES; }
  get result() { return { ...(this.profile ?? { arm: null, fore: null }), sensitivity: this.sensitivity }; }
}
