// All sound is synthesised, so there are no audio files to load.
export class Sound {
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    this.out = c.createGain(); this.out.gain.value = this.mute ? 0 : 0.7; this.out.connect(c.destination);
    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.crowd = c.createGain(); this.crowd.gain.value = 0.035;
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 620; f.Q.value = 0.5;
    src.connect(f).connect(this.crowd).connect(this.out); src.start();
  }

  setMuted(m) { this.mute = m; if (this.out) this.out.gain.value = m ? 0 : 0.7; }

  burst(freq, dur, gain, type = 'lowpass', to = freq) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type;
    f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + dur);
  }

  tone(freq, dur, gain, to = freq, type = 'sine', delay = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + dur);
  }

  whoosh() { this.burst(500, 0.16, 0.22, 'bandpass', 1500); }
  hit(p) { this.tone(150, 0.16, 0.5 + p * 0.5, 45); this.burst(2600, 0.07, 0.5 + p * 0.5, 'lowpass', 300); }
  block() { this.tone(110, 0.1, 0.35, 60); this.burst(900, 0.08, 0.35); }
  hurt() { this.tone(90, 0.28, 0.9, 35); this.burst(700, 0.16, 0.7, 'lowpass', 120); }
  tick() { this.tone(520, 0.12, 0.22, 420, 'triangle'); }
  bell(n = 1) {
    for (let i = 0; i < n; i++) for (const [f, g] of [[880, 0.3], [1320, 0.16], [2217, 0.1], [3100, 0.05]]) this.tone(f, 1.6, g, f * 0.998, 'sine', i * 0.32);
  }
  cheer(v = 1) {
    if (!this.ctx) return;
    const g = this.crowd.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(0.035 + 0.2 * v, t, 0.12); g.setTargetAtTime(0.035, t + 0.5 + v, 0.9);
  }
}
