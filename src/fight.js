// Fight rules and the opponent's brain. No rendering here, so it can be unit tested.
export const MOVES = {
  jab: { hand: 'L', kind: 'straight', target: 'head', windup: 0.40, strike: 0.13, recover: 0.36, dmg: 5 },
  cross: { hand: 'R', kind: 'straight', target: 'head', windup: 0.52, strike: 0.14, recover: 0.52, dmg: 9 },
  leadHook: { hand: 'L', kind: 'hook', target: 'head', windup: 0.56, strike: 0.17, recover: 0.52, dmg: 10 },
  rearHook: { hand: 'R', kind: 'hook', target: 'head', windup: 0.62, strike: 0.17, recover: 0.6, dmg: 12 },
  uppercut: { hand: 'R', kind: 'uppercut', target: 'head', windup: 0.60, strike: 0.16, recover: 0.65, dmg: 13 },
  bodyHook: { hand: 'L', kind: 'hook', target: 'body', windup: 0.54, strike: 0.16, recover: 0.5, dmg: 8 },
};

export const LEVELS = {
  easy: { label: 'Amateur', tempo: 1.1, gap: [0.8, 1.7], combo: 0.35, block: 0.28, slip: 0.08, counter: 0.35, dmg: 0.8, hp: 180, rise: 0.8 },
  medium: { label: 'Contender', tempo: 0.88, gap: [0.45, 1.15], combo: 0.55, block: 0.4, slip: 0.14, counter: 0.6, dmg: 1, hp: 215, rise: 0.9 },
  hard: { label: 'Champion', tempo: 0.7, gap: [0.25, 0.75], combo: 0.72, block: 0.5, slip: 0.2, counter: 0.85, dmg: 1.25, hp: 235, rise: 0.95 },
};

export const PLAYER_DMG = { straight: { L: 3.5, R: 7.5 }, hook: { L: 8.5, R: 9 }, uppercut: { L: 9, R: 10 }, overhand: { L: 9.5, R: 11 } };
// Damage left when the same punch is repeated: the 1st, 2nd, 3rd... time in the last few punches.
const STALE = [1, 0.9, 0.65, 0.45, 0.3];
export const ROUNDS = 3, ROUND_TIME = 90;
const ARRIVE = 0.09; // seconds from a detected punch to glove contact

/** Did the player's head movement take them out of the path of this move? */
export function evaded(move, head, dodge = '') {
  const slip = dodge === 'left' || dodge === 'right' ? Math.max(0.2, Math.abs(head.x)) : Math.abs(head.x);
  if (dodge === 'back') head = { ...head, back: Math.max(0.23, head.back) };
  if (dodge === 'duck') head = { ...head, duck: Math.max(0.16, head.duck) };
  if (move.target === 'body') return head.back > 0.18 || slip > 0.26;
  if (move.kind === 'straight') return slip > 0.15 || head.duck > 0.15 || head.back > 0.22;
  if (move.kind === 'hook') return head.duck > 0.13 || head.back > 0.19;
  return slip > 0.15 || head.back > 0.18;
}

/** Share of a punch that gets through. guard is 'high' (or true), 'low' or ''. */
export function guardFactor(move, guard = 'high') {
  if (!guard) return 1;
  if (guard === 'low') return move.target === 'body' ? 0.15 : 1;
  if (move.target === 'body') return 0.75;
  return move.kind === 'uppercut' ? 0.45 : 0.12;
}

export class Fight {
  constructor(level = 'medium', rng = Math.random) {
    this.level = LEVELS[level];
    this.rng = rng;
    this.events = [];
    this.round = 1;
    this.clock = ROUND_TIME;
    this.phase = 'intro';
    this.phaseT = 3;
    this.player = { hp: 100, max: 100, stamina: 1, downs: 0, thrown: 0, landed: 0, dodged: 0, blocked: 0, dealt: 0, best: 0, combo: 0, comboT: 0, wounds: 0 };
    this.opp = { hp: this.level.hp, max: this.level.hp, downs: 0, state: 'idle', t: 0, move: null, dealt: 0, react: null, wounds: 0 };
    this.cards = [];
    this.mark();
    this.wait = 1.5;
    this.pending = [];
    this.recent = []; // the player's last few punches, which he learns to read
    this.time = 0; this.lastPunch = { L: -9, R: -9 }; this.lastTouch = { L: -9, R: -9 };
    this.poise = 0; // seconds during which he can't be staggered again
  }

  mark() { this.start = { p: this.player.dealt, o: this.opp.dealt, pd: this.player.downs, od: this.opp.downs }; }
  emit(type, data = {}) { this.events.push({ type, ...data }); }
  drain() { return this.events.splice(0); }

  playerPunch(p) {
    if (this.phase === 'playerDown') { this.getUp += 1; this.emit('struggle'); return; }
    if (this.phase !== 'fight') return;
    const pl = this.player, o = this.opp;
    pl.thrown += 1;
    this.lastPunch[p.hand] = this.time;
    this.pending = this.pending.filter((q) => !(q.touch && q.p.hand === p.hand)); // that contact was this punch
    const tired = 0.25 + 0.75 * pl.stamina;
    pl.stamina = Math.max(0, pl.stamina - 0.08 - 0.05 * p.power);
    const key = p.hand + p.kind + p.target, stale = Math.min(4, this.recent.filter((k) => k === key).length);
    this.recent.push(key);
    if (this.recent.length > 5) this.recent.shift();
    // Busy with his own punch he can't defend, unless you have become completely predictable.
    const busy = o.state === 'strike' || o.state === 'recover' || o.state === 'windup' || o.state === 'stun';
    let outcome = 'hit';
    if (!busy || stale >= 3) {
      const r = this.rng(), block = Math.min(0.9, this.level.block + stale * 0.15 + (1 - pl.stamina) * 0.2) * (busy ? 0.6 : 1);
      if (r < block) outcome = 'block';
      else if (r < block + this.level.slip && p.target === 'head' && !busy) outcome = 'slip';
    }
    if (outcome !== 'hit' && !busy) {
      o.react = { kind: outcome, target: p.target, dir: p.hand === 'L' ? -1 : 1, t: 0 };
      if (outcome === 'block') this.setOpp('block');
      // Defending well earns him an immediate reply; the more predictable the punch, the likelier.
      o.counter = this.rng() < this.level.counter * (0.45 + 0.25 * stale);
      if (outcome === 'slip' && o.counter) { o.counter = false; this.wait = 0.12; this.quick = true; }
    }
    this.pending.push({ t: ARRIVE, p, outcome, tired, stale, counter: !!(o.state === 'recover' && o.missed) || (o.state === 'windup' && stale < 2) });
    this.emit('swing', { ...p, outcome });
  }

  /** A glove ran into him without being recognised as a proper punch. Counts for a little, if it was quick. */
  playerTouch(p) {
    const pl = this.player;
    if (this.phase !== 'fight' || this.opp.state === 'block') return false;
    if (this.time - this.lastPunch[p.hand] < 0.4 || this.time - this.lastTouch[p.hand] < 0.45) return false;
    this.lastTouch[p.hand] = this.time;
    const key = p.hand + 'touch', stale = Math.min(4, this.recent.filter((k) => k === key).length);
    this.recent.push(key);
    if (this.recent.length > 5) this.recent.shift();
    pl.stamina = Math.max(0, pl.stamina - 0.06);
    // Held back briefly in case the same movement is about to be recognised as a full punch.
    this.pending.push({ t: 0.12, p, touch: true, dmg: (1 + 2.5 * p.power) * (0.25 + 0.75 * pl.stamina) * STALE[stale] });
    return true;
  }

  setOpp(state, move = null) { this.opp.state = state; this.opp.t = 0; if (move || state === 'idle') this.opp.move = move; }

  resolvePlayer({ p, outcome, tired, counter, stale, touch, dmg: light }) {
    const pl = this.player, o = this.opp;
    if (this.phase !== 'fight') return;
    if (touch) {
      pl.dealt += light; o.hp -= light;
      if (p.target === 'head') o.wounds += light;
      this.emit('oppTouched', { ...p, dmg: light });
      if (o.hp <= 0) this.oppDown();
      return;
    }
    if (outcome === 'slip') { this.emit('oppSlip', p); pl.combo = 0; return; }
    let dmg = PLAYER_DMG[p.kind][p.hand] * (0.6 + 0.6 * p.power) * (0.8 + 0.2 * Math.min(1, (p.extension ?? 0.7) / 0.7)) * tired * (p.target === 'body' ? 0.85 : 1) * STALE[stale];
    if (outcome === 'block') { o.hp = Math.max(1, o.hp - dmg * 0.1); this.emit('oppBlock', p); pl.combo = 0; return; }
    pl.combo += 1; pl.comboT = 1.6; pl.best = Math.max(pl.best, pl.combo);
    dmg *= (counter ? 1.5 : 1) * Math.min(1.5, 1 + (stale ? 0 : 0.08 * (pl.combo - 1)));
    pl.landed += 1; pl.dealt += dmg;
    o.hp -= dmg;
    if (p.target === 'head') o.wounds += dmg;
    this.emit('oppHit', { ...p, dmg, counter, combo: pl.combo });
    if (o.hp <= 0) return this.oppDown();
    // Only solid shots stagger him, and not again until he has had time to recover.
    // Mid-punch he usually walks through it, so trading blows is costly.
    const punching = o.state === 'windup' || o.state === 'strike';
    if (dmg > 7 && this.poise <= 0 && (!punching || counter && this.rng() < 0.4)) { this.setOpp('stun'); this.poise = 2; }
  }

  oppDown() {
    const o = this.opp;
    o.hp = 0; o.downs += 1; o.react = null; this.pending = [];
    this.setOpp('down');
    this.phase = 'oppDown'; this.phaseT = 0; this.count = 0;
    const chance = this.level.rise - 0.28 * (o.downs - 1);
    this.riseAt = o.downs >= 3 || this.rng() > chance ? Infinity : 5 + Math.floor(this.rng() * 4);
    this.emit('knockdown', { who: 'opp' });
  }

  playerDown() {
    const pl = this.player;
    pl.hp = 0; pl.downs += 1; this.pending = [];
    this.phase = 'playerDown'; this.phaseT = 0; this.count = 0; this.getUp = 0;
    this.getUpNeed = 6 + pl.downs * 3;
    this.setOpp('idle');
    this.emit('knockdown', { who: 'player' });
  }

  finish(winner, how) {
    this.phase = 'over'; this.result = { winner, how };
    this.emit('over', this.result);
  }

  resolveOpp(head, guard, dodge) {
    const m = this.opp.move, pl = this.player;
    const name = Object.keys(MOVES).find((k) => MOVES[k] === m);
    if (evaded(m, head, dodge)) { pl.dodged += 1; pl.stamina = Math.min(1, pl.stamina + 0.12); this.emit('dodge', { move: name }); return true; }
    let dmg = m.dmg * this.level.dmg * (0.85 + this.rng() * 0.3);
    const through = guardFactor(m, guard);
    guard = through < 1; // covering the wrong place doesn't help
    if (guard) { dmg *= through; pl.blocked += 1; }
    if (!guard) pl.wounds += dmg;
    pl.hp -= dmg; this.opp.dealt += guard ? 0 : dmg; pl.combo = 0;
    this.emit('playerHit', { move: name, dmg, guard, kind: m.kind, target: m.target, hand: m.hand });
    if (pl.hp <= 0) this.playerDown();
    return false;
  }

  chooseMove(head, guard) {
    const w = { jab: 3, cross: 2, leadHook: 1.5, rearHook: 1, uppercut: 0.8, bodyHook: 1 };
    if (guard === 'low') { w.cross += 2; w.rearHook += 1; } else if (guard) { w.bodyHook += 2; w.uppercut += 1.4; }
    if (head.duck > 0.12) w.uppercut += 3;
    if (Math.abs(head.x) > 0.12) { w.leadHook += 1.5; w.rearHook += 1.5; }
    let r = this.rng() * Object.values(w).reduce((a, b) => a + b, 0);
    for (const k in w) if ((r -= w[k]) <= 0) return MOVES[k];
    return MOVES.jab;
  }

  updateOpp(dt, head, guard, dodge) {
    const o = this.opp, L = this.level;
    o.t += dt;
    this.poise -= dt;
    if (o.react && (o.react.t += dt) > 0.45) o.react = null;
    switch (o.state) {
      case 'idle':
        if ((this.wait -= dt) <= 0) { this.chain = 0; this.startMove(this.chooseMove(head, guard), this.quick ? 0.6 : 1); this.quick = false; }
        break;
      case 'windup':
        if (o.t >= o.windup) { this.setOpp('strike', o.move); this.emit('oppSwing', { kind: o.move.kind }); }
        break;
      case 'strike':
        if (o.t >= o.move.strike) {
          const missed = this.resolveOpp(head, guard, dodge);
          if (this.phase === 'fight') { o.missed = missed; this.setOpp('recover', o.move); }
        }
        break;
      case 'recover':
        if (!o.missed && this.chain < 3 && o.t > o.move.recover * 0.45 && !o.rolled) {
          o.rolled = true;
          if (this.rng() < L.combo) { this.chain += 1; this.startMove(this.chooseMove(head, guard), 0.68); break; }
        }
        // A clean dodge leaves him open for longer.
        if (o.t >= o.move.recover * (o.missed ? 1.5 : 1)) this.rest();
        break;
      case 'stun': if (o.t > 0.38) this.rest(0.35); break;
      case 'block': if (o.counter && o.t > 0.2) { o.counter = false; this.chain = 0; this.startMove(this.chooseMove(head, guard), 0.6); } else if (o.t > 0.4) this.rest(0.4);
        break;
    }
  }

  startMove(move, speed = 1) { this.setOpp('windup', move); this.opp.windup = move.windup * this.level.tempo * speed; this.opp.rolled = false; }
  rest(k = 1) { const [a, b] = this.level.gap; this.wait = (a + this.rng() * (b - a)) * k; this.setOpp('idle'); }

  scoreRound() {
    const p = this.player.dealt - this.start.p, o = this.opp.dealt - this.start.o;
    let a = p >= o ? 10 : 9, b = o >= p ? 10 : 9;
    a -= this.player.downs - this.start.pd; b -= this.opp.downs - this.start.od;
    this.cards.push([a, b]);
  }

  update(dt, { head, guard, dodge = '' }) {
    const pl = this.player, o = this.opp;
    this.time += dt;
    pl.stamina = Math.min(1, pl.stamina + dt * (guard ? 0.2 : 0.15));
    if (pl.combo && (pl.comboT -= dt) <= 0) pl.combo = 0;
    this.phaseT += this.phase === 'intro' || this.phase === 'rest' ? -dt : dt;
    if (this.phase === 'intro' && this.phaseT <= 0) { this.phase = 'fight'; this.emit('bell', { start: true }); }
    else if (this.phase === 'fight') {
      this.clock = Math.max(0, this.clock - dt);
      for (const q of this.pending) q.t -= dt;
      const due = this.pending.filter((q) => q.t <= 0);
      this.pending = this.pending.filter((q) => q.t > 0);
      for (const q of due) this.resolvePlayer(q);
      if (this.phase === 'fight') this.updateOpp(dt, head, guard, dodge);
      if (this.phase === 'fight' && this.clock <= 0) this.endRound();
    } else if (this.phase === 'oppDown') {
      o.t += dt;
      const c = Math.min(10, Math.floor(Math.max(0, this.phaseT - 1)));
      if (c > this.count) { this.count = c; this.emit('count', { n: c }); }
      if (this.count >= this.riseAt) {
        o.hp = o.max * (o.downs === 1 ? 0.45 : 0.28);
        this.setOpp('rise'); this.phase = 'oppRise'; this.phaseT = 0; this.emit('rise', { who: 'opp' });
      } else if (this.count >= 10) this.finish('player', 'KO');
    } else if (this.phase === 'oppRise') {
      o.t += dt;
      if (this.phaseT > 1.6) { this.rest(); this.phase = 'fight'; }
    } else if (this.phase === 'playerDown') {
      o.t += dt;
      const c = Math.min(10, Math.floor(Math.max(0, this.phaseT - 1)));
      if (c > this.count) { this.count = c; this.emit('count', { n: c }); }
      if (pl.downs < 3 && this.getUp >= this.getUpNeed) {
        pl.hp = pl.downs === 1 ? 45 : 30; pl.stamina = 0.7; this.phase = 'fight'; this.rest(1.5); this.emit('rise', { who: 'player' });
      } else if (this.count >= 10 || (pl.downs >= 3 && this.phaseT > 2.5)) this.finish('opp', pl.downs >= 3 ? 'TKO' : 'KO');
    } else if (this.phase === 'rest' && this.phaseT <= 0) {
      this.round += 1; this.clock = ROUND_TIME; this.mark();
      pl.hp = Math.min(100, pl.hp + 18); pl.stamina = 1; o.hp = Math.min(o.max, o.hp + 14);
      this.phase = 'intro'; this.phaseT = 2.5; this.rest(1.3);
    }
  }

  endRound() {
    this.scoreRound(); this.pending = []; this.setOpp('idle'); this.emit('bell', { start: false });
    if (this.round < ROUNDS) { this.phase = 'rest'; this.phaseT = 8; return; }
    const a = this.cards.reduce((s, c) => s + c[0], 0), b = this.cards.reduce((s, c) => s + c[1], 0);
    this.finish(a === b ? 'draw' : a > b ? 'player' : 'opp', `${Math.max(a, b)}\u2013${Math.min(a, b)} decision`);
  }
}
