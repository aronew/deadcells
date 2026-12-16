// All sound is synthesised: short recipes for effects and a small generative score per biome.

// Sound draws its own randomness (noise, pitch jitter, the music's walk) so that scheduling audio against
// the real clock never moves the game's Math.random stream: a seeded run then plays out the same.
let aseed = 0x2545f491;
const arnd = () => { aseed ^= aseed << 13; aseed ^= aseed >>> 17; aseed ^= aseed << 5; return (aseed >>> 0) / 4294967296; };
const SCALES = {
  aeolian: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11], lydian: [0, 2, 4, 6, 7, 9, 11],
};
const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class Sound {
  constructor() {
    this.ctx = null; this.master = null; this.sfxBus = null; this.musicBus = null;
    this.volume = { master: 0.8, sfx: 0.9, music: 0.55 };
    this.last = new Map(); this.music = null; this.intensity = 0.3; this.wantIntensity = 0.3;
    this.noiseBuf = null; this.muted = false;
  }
  // Browsers only allow audio after a user gesture.
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    try {
      const a = this.ctx = new AC();
      this.master = a.createGain(); this.master.gain.value = this.volume.master;
      const comp = a.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.18;
      this.master.connect(comp); comp.connect(a.destination);
      this.sfxBus = a.createGain(); this.sfxBus.gain.value = this.volume.sfx; this.sfxBus.connect(this.master);
      this.musicBus = a.createGain(); this.musicBus.gain.value = this.volume.music; this.musicBus.connect(this.master);
      // a feedback delay stands in for the stone halls
      const d = a.createDelay(1); d.delayTime.value = 0.31; const fb = a.createGain(); fb.gain.value = 0.36; const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1700;
      d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(this.musicBus);
      this.echo = d;
      const sd = a.createDelay(1); sd.delayTime.value = 0.13; const sfb = a.createGain(); sfb.gain.value = 0.22; const slp = a.createBiquadFilter(); slp.type = 'lowpass'; slp.frequency.value = 2200; const sw = a.createGain(); sw.gain.value = 0.3;
      sd.connect(slp); slp.connect(sfb); sfb.connect(sd); slp.connect(sw); sw.connect(this.sfxBus);
      this.sfxEcho = sd;
      const n = a.createBuffer(1, a.sampleRate, a.sampleRate), ch = n.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = arnd() * 2 - 1;
      this.noiseBuf = n;
      if (this.pendingMusic) { const m = this.pendingMusic; this.pendingMusic = null; this.setMusic(m); }
    } catch (e) { this.ctx = null; }
  }
  setVolume(kind, v) {
    this.volume[kind] = v;
    if (!this.ctx) return;
    const node = kind === 'master' ? this.master : kind === 'sfx' ? this.sfxBus : this.musicBus;
    node.gain.setTargetAtTime(this.muted && kind === 'master' ? 0 : v, this.ctx.currentTime, 0.05);
  }
  setMuted(m) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.volume.master, this.ctx.currentTime, 0.05); }

  // ---- primitives
  tone(t, f0, f1, dur, o = {}) {
    const a = this.ctx, osc = a.createOscillator(), g = a.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const v = o.vol ?? 0.3, at = o.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + at); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(o.bus || this.sfxBus); if (o.echo) g.connect(o.echo === true ? this.sfxEcho : o.echo);
    osc.start(t); osc.stop(t + dur + 0.02);
  }
  noise(t, dur, o = {}) {
    const a = this.ctx, src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = this.noiseBuf; src.loop = true; src.playbackRate.value = o.rate || 1;
    f.type = o.filter || 'bandpass'; f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f0 || 1000, t); if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
    const v = o.vol ?? 0.3, at = o.attack ?? 0.002;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + at); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(o.bus || this.sfxBus); if (o.echo) g.connect(this.sfxEcho);
    src.start(t, arnd() * 0.5); src.stop(t + dur + 0.02);
  }
  bell(t, f, dur, vol, bus, echo) {
    for (const [m, v] of [[1, 1], [2.76, 0.45], [5.4, 0.22], [0.5, 0.3]]) this.tone(t, f * m, f * m, dur / (m > 1 ? m * 0.6 : 1), { vol: vol * v, attack: 0.002, bus, echo });
  }

  play(name, vol = 1, pitch = 1) {
    const a = this.ctx;
    if (!a || this.muted || a.state !== 'running') return;
    const now = a.currentTime, lastT = this.last.get(name) || 0;
    if (now - lastT < 0.035) return;
    this.last.set(name, now);
    const t = now + 0.001, v = vol, p = pitch * (0.96 + arnd() * 0.08);
    const N = (dur, o) => this.noise(t + (o.at || 0), dur, { ...o, vol: (o.vol ?? 0.3) * v, f0: (o.f0 || 1000) * p, f1: o.f1 ? o.f1 * p : 0 });
    const O = (f0, f1, dur, o = {}) => this.tone(t + (o.at || 0), f0 * p, f1 * p, dur, { ...o, vol: (o.vol ?? 0.3) * v });
    switch (name) {
      // a whoosh that rises then falls, with a thin air-cut on top
      case 'swing': N(0.12, { f0: 1500, f1: 3200, q: 1.4, vol: 0.12, attack: 0.03 }); N(0.1, { f0: 3400, f1: 900, q: 1.6, vol: 0.18, at: 0.03 }); break;
      case 'swingHeavy': N(0.24, { f0: 900, f1: 1800, q: 1, vol: 0.2, attack: 0.06 }); N(0.18, { f0: 1600, f1: 240, q: 1, vol: 0.3, at: 0.06 }); O(140, 70, 0.16, { type: 'triangle', vol: 0.12, at: 0.05 }); break;
      // a blow: a sharp cut, a thump in the body and a short low knock
      case 'hit': N(0.06, { f0: 2600, f1: 700, q: 0.9, vol: 0.38 }); O(160, 55, 0.1, { type: 'sine', vol: 0.42 }); O(220, 90, 0.07, { type: 'square', vol: 0.1 }); break;
      case 'hitHeavy': N(0.1, { f0: 1800, f1: 300, q: 0.7, vol: 0.5 }); O(120, 38, 0.2, { type: 'sine', vol: 0.55 }); O(150, 50, 0.16, { type: 'square', vol: 0.18 }); break;
      case 'crit': N(0.08, { f0: 3200, f1: 800, q: 0.8, vol: 0.5 }); O(130, 40, 0.22, { type: 'sine', vol: 0.55 }); O(190, 60, 0.16, { type: 'square', vol: 0.18 }); O(1560, 2340, 0.16, { type: 'triangle', vol: 0.16, echo: true }); O(2340, 3120, 0.1, { type: 'sine', vol: 0.08, echo: true, at: 0.02 }); break;
      // the blow that kills: a deep thud and a falling ring
      case 'slay': O(90, 32, 0.32, { type: 'sine', vol: 0.6 }); N(0.22, { f0: 900, f1: 120, q: 0.6, vol: 0.32 }); O(880, 440, 0.4, { type: 'triangle', vol: 0.08, echo: true, at: 0.03 }); break;
      case 'kill': N(0.16, { f0: 900, f1: 180, q: 0.7, vol: 0.4 }); O(300, 60, 0.2, { type: 'sawtooth', vol: 0.14 }); break;
      case 'killBig': N(0.4, { f0: 700, f1: 90, q: 0.6, vol: 0.6, echo: true }); O(200, 36, 0.45, { type: 'sawtooth', vol: 0.26 }); break;
      case 'clang': O(880, 820, 0.16, { type: 'square', vol: 0.16 }); O(2210, 2100, 0.12, { type: 'triangle', vol: 0.18, echo: true }); N(0.04, { f0: 4000, q: 1, vol: 0.3 }); break;
      case 'parry': this.bell(t, 1245 * p, 0.5, 0.3 * v, this.sfxBus, true); O(1870, 1860, 0.3, { type: 'triangle', vol: 0.2, echo: true }); N(0.05, { f0: 5000, q: 1, vol: 0.4 }); break;
      case 'guard': N(0.06, { f0: 700, q: 2, vol: 0.2 }); break;
      case 'roll': N(0.2, { f0: 500, f1: 1400, q: 0.8, vol: 0.2 }); break;
      case 'jump': O(260, 430, 0.1, { type: 'triangle', vol: 0.14 }); N(0.06, { f0: 900, q: 1, vol: 0.1 }); break;
      case 'djump': O(420, 760, 0.13, { type: 'triangle', vol: 0.16, echo: true }); N(0.1, { f0: 1800, f1: 3200, q: 1, vol: 0.12 }); break;
      case 'land': N(0.08, { f0: 300, f1: 110, filter: 'lowpass', vol: 0.4 }); break;
      case 'hop': O(300, 520, 0.07, { type: 'square', vol: 0.06 }); break;
      case 'hurt': O(320, 110, 0.22, { type: 'sawtooth', vol: 0.3 }); N(0.14, { f0: 800, f1: 200, q: 0.6, vol: 0.45 }); break;
      case 'death': O(440, 40, 1.3, { type: 'sawtooth', vol: 0.34, echo: true }); N(0.9, { f0: 1200, f1: 80, q: 0.5, vol: 0.5, echo: true }); this.bell(t + 0.25, 110, 2.6, 0.35 * v, this.sfxBus, true); break;
      case 'brass': O(1568, 1568, 0.06, { type: 'square', vol: 0.07 }); O(2093, 2093, 0.1, { type: 'square', vol: 0.07, at: 0.04 }); break;
      case 'gem': for (let i = 0; i < 4; i++) O(1047 * Math.pow(1.26, i), 1047 * Math.pow(1.26, i), 0.14, { type: 'triangle', vol: 0.16, at: i * 0.05, echo: true }); break;
      case 'res': O(1175, 1760, 0.12, { type: 'sine', vol: 0.14, echo: true }); break;
      case 'pickup': case 'equip': O(520, 780, 0.09, { type: 'triangle', vol: 0.2 }); O(780, 1040, 0.12, { type: 'triangle', vol: 0.2, at: 0.07, echo: true }); break;
      case 'scroll': for (let i = 0; i < 5; i++) O(660 * Math.pow(1.19, i), 660 * Math.pow(1.19, i), 0.3, { type: 'sine', vol: 0.15, at: i * 0.07, echo: true }); break;
      case 'door': N(0.16, { f0: 260, f1: 520, q: 2, vol: 0.3 }); O(110, 90, 0.14, { type: 'square', vol: 0.08 }); break;
      case 'doorSmash': N(0.26, { f0: 1200, f1: 160, q: 0.6, vol: 0.6 }); O(120, 44, 0.24, { type: 'square', vol: 0.26 }); break;
      case 'break': N(0.34, { f0: 1600, f1: 140, q: 0.5, vol: 0.55, echo: true }); O(90, 40, 0.3, { type: 'square', vol: 0.2 }); break;
      case 'pot': N(0.16, { f0: 3200, f1: 700, q: 1.4, vol: 0.4 }); break;
      case 'tick': N(0.03, { f0: 3000, q: 2, vol: 0.2 }); break;
      case 'bow': N(0.09, { f0: 1200, f1: 3400, q: 1.5, vol: 0.28 }); O(220, 160, 0.08, { type: 'triangle', vol: 0.16 }); break;
      case 'throw': N(0.16, { f0: 700, f1: 1800, q: 1, vol: 0.2 }); break;
      case 'cannon': N(0.3, { f0: 2400, f1: 120, q: 0.5, vol: 0.75, echo: true }); O(130, 34, 0.3, { type: 'square', vol: 0.35 }); break;
      case 'cast': O(330, 990, 0.3, { type: 'sine', vol: 0.18, echo: true }); N(0.3, { f0: 2400, f1: 5000, q: 2, vol: 0.1 }); break;
      case 'explode': N(0.45, { f0: 1000, f1: 70, q: 0.5, vol: 0.7, echo: true }); O(110, 30, 0.4, { type: 'sawtooth', vol: 0.3 }); break;
      case 'erupt': N(0.3, { f0: 500, f1: 3000, q: 0.8, vol: 0.45, echo: true }); O(180, 520, 0.22, { type: 'sawtooth', vol: 0.16 }); break;
      case 'pillar': O(1320, 440, 0.2, { type: 'triangle', vol: 0.14, echo: true }); N(0.12, { f0: 3000, q: 1, vol: 0.16 }); break;
      case 'freeze': N(0.4, { f0: 5200, f1: 2200, q: 3, vol: 0.4, echo: true }); O(1760, 2640, 0.3, { type: 'triangle', vol: 0.14, echo: true }); break;
      case 'bell': this.bell(t, 196 * p, 2.4, 0.4 * v, this.sfxBus, true); break;
      case 'chime': this.bell(t, 1568 * p, 0.4, 0.12 * v, this.sfxBus, true); break;
      case 'heal': for (let i = 0; i < 3; i++) O(392 * Math.pow(1.335, i), 392 * Math.pow(1.335, i), 0.36, { type: 'sine', vol: 0.2, at: i * 0.09, echo: true }); break;
      case 'eat': N(0.08, { f0: 900, q: 2, vol: 0.2 }); O(523, 784, 0.16, { type: 'triangle', vol: 0.16, at: 0.06 }); break;
      case 'alert': O(880, 1175, 0.09, { type: 'square', vol: 0.08 }); break;
      case 'telegraph': O(1760, 1760, 0.1, { type: 'triangle', vol: 0.13, echo: true }); break;
      case 'telegraphRed': O(622, 587, 0.2, { type: 'sawtooth', vol: 0.12, echo: true }); O(1245, 1175, 0.16, { type: 'triangle', vol: 0.1 }); break;
      case 'screech': O(1800, 900, 0.22, { type: 'sawtooth', vol: 0.09 }); break;
      case 'spit': N(0.14, { f0: 600, f1: 1800, q: 3, vol: 0.3 }); break;
      case 'splat': N(0.18, { f0: 900, f1: 200, q: 1.5, vol: 0.34 }); break;
      case 'vent': N(0.6, { f0: 500, f1: 2600, q: 0.6, vol: 0.4 }); break;
      case 'roar': O(120, 60, 0.9, { type: 'sawtooth', vol: 0.34, echo: true }); N(0.9, { f0: 400, f1: 900, q: 0.8, vol: 0.4, echo: true }); break;
      case 'slam': N(0.36, { f0: 500, f1: 50, filter: 'lowpass', vol: 0.9, echo: true }); O(80, 28, 0.4, { type: 'sine', vol: 0.5 }); break;
      case 'snap': N(0.05, { f0: 3500, q: 1, vol: 0.5 }); O(900, 300, 0.08, { type: 'square', vol: 0.14 }); break;
      case 'trap': N(0.06, { f0: 1500, q: 2, vol: 0.25 }); O(300, 240, 0.08, { type: 'square', vol: 0.1, at: 0.04 }); break;
      case 'blink': N(0.22, { f0: 3000, f1: 600, q: 2, vol: 0.26, echo: true }); O(1200, 300, 0.2, { type: 'sine', vol: 0.14 }); break;
      case 'portal': O(196, 392, 0.6, { type: 'sine', vol: 0.22, echo: true }); O(294, 588, 0.6, { type: 'sine', vol: 0.16, at: 0.1, echo: true }); N(0.6, { f0: 800, f1: 4000, q: 2, vol: 0.12 }); break;
      case 'curse': O(233, 110, 0.8, { type: 'sawtooth', vol: 0.24, echo: true }); O(247, 117, 0.8, { type: 'sawtooth', vol: 0.2 }); break;
      case 'ui': O(660, 660, 0.04, { type: 'square', vol: 0.06 }); break;
      case 'uiOk': O(660, 990, 0.08, { type: 'square', vol: 0.08 }); break;
      case 'deny': O(160, 120, 0.12, { type: 'square', vol: 0.12 }); break;
      case 'sigil': for (let i = 0; i < 6; i++) this.bell(t + i * 0.12, 392 * Math.pow(1.122, [0, 3, 7, 10, 12, 15][i]), 1.2, 0.16 * v, this.sfxBus, true); break;
      case 'victory': for (let i = 0; i < 8; i++) this.bell(t + i * 0.16, 262 * Math.pow(1.0595, [0, 4, 7, 12, 16, 19, 24, 28][i]), 1.6, 0.18 * v, this.sfxBus, true); break;
      default: break;
    }
  }

  // ---- generative score
  setMusic(spec) {
    if (!this.ctx) { this.pendingMusic = spec; return; }
    if (this.music && spec && this.music.spec === spec) return;
    const a = this.ctx, now = a.currentTime;
    if (this.music) {
      const old = this.music;
      old.gain.gain.setTargetAtTime(0, now, 0.5);
      setTimeout(() => { try { for (const o of old.oscs) o.stop(); old.gain.disconnect(); } catch (e) { /* already stopped */ } }, 2500);
      this.music = null;
    }
    if (!spec) return;
    const g = a.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(1, now + 0.2, 0.9);
    g.connect(this.musicBus); g.connect(this.echo);
    const m = { spec, gain: g, oscs: [], step: 0, next: now + 0.3, scale: SCALES[spec.scale] || SCALES.aeolian, prog: spec.boss ? [0, 0, 5, 4] : spec.calm ? [0, 3, 0, 4] : [0, 5, 3, 4], walk: 4 };
    // drone: two detuned saws and a fifth behind a slow filter
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = spec.boss ? 520 : 340; lp.Q.value = 2;
    const dg = a.createGain(); dg.gain.value = spec.calm ? 0.05 : 0.065;
    lp.connect(dg); dg.connect(g);
    for (const [semi, det] of [[0, -6], [0, 7], [7, 0], [-12, 0]]) { const o = a.createOscillator(); o.type = semi === -12 ? 'triangle' : 'sawtooth'; o.frequency.value = midiHz(spec.root - 12 + semi); o.detune.value = det; o.connect(lp); o.start(); m.oscs.push(o); }
    const lfo = a.createOscillator(), lg = a.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 140; lfo.connect(lg); lg.connect(lp.frequency); lfo.start(); m.oscs.push(lfo);
    m.droneFilter = lp;
    this.music = m;
  }
  note(m, t, degree, octave, dur, vol, kind) {
    const sc = m.scale, n = sc.length;
    const d = ((degree % n) + n) % n, oct = octave + Math.floor(degree / n);
    const f = midiHz(m.spec.root + sc[d] + oct * 12);
    if (kind === 'bell') this.bell(t, f, dur, vol, m.gain, false);
    else this.tone(t, f, f, dur, { type: kind, vol, attack: kind === 'triangle' ? 0.01 : 0.004, bus: m.gain });
  }
  update(dt) {
    const a = this.ctx, m = this.music;
    this.intensity += (this.wantIntensity - this.intensity) * Math.min(1, dt * 1.5);
    if (!a || !m || a.state !== 'running') return;
    const spec = m.spec, stepDur = 60 / spec.bpm / 4, I = this.intensity;
    if (m.next < a.currentTime - 0.5) m.next = a.currentTime + 0.05;
    while (m.next < a.currentTime + 0.18) {
      const s = m.step % 16, bar = Math.floor(m.step / 16) % m.prog.length, chord = m.prog[bar], t = m.next;
      if (spec.boss) {
        if (s % 4 === 0) { this.tone(t, 120, 38, 0.2, { type: 'sine', vol: 0.5, bus: m.gain }); }
        if (s % 4 === 2) this.noise(t, 0.05, { f0: 6000, filter: 'highpass', vol: 0.07, bus: m.gain });
        if (s === 4 || s === 12) this.noise(t, 0.14, { f0: 1500, q: 0.8, vol: 0.2, bus: m.gain });
        if (s % 2 === 0) this.note(m, t, chord + (s % 8 === 6 ? 4 : 0), -2, stepDur * 1.6, 0.22, 'sawtooth');
        if ([0, 3, 6, 8, 11, 14].includes(s)) this.note(m, t, chord + [0, 2, 4, 7, 4, 2][(m.step >> 1) % 6], 0, stepDur * 2, 0.09, 'square');
        if (s === 0 && bar % 2 === 0) this.note(m, t, chord, 1, 1.8, 0.1, 'bell');
      } else {
        if (s === 0) this.note(m, t, chord, -2, stepDur * 10, 0.22, 'triangle');
        if (s === 8 && !spec.calm) this.note(m, t, chord + 4, -2, stepDur * 6, 0.14, 'triangle');
        // a wandering bell line; busier when there is a fight on
        const dens = spec.calm ? 0.16 : 0.12 + I * 0.3;
        if (s % 2 === 0 && arnd() < dens) {
          m.walk += arnd() < 0.5 ? -1 : 1; if (arnd() < 0.25) m.walk += arnd() < 0.5 ? -2 : 2;
          m.walk = Math.max(0, Math.min(9, m.walk));
          this.note(m, t, chord + [0, 2, 4][m.walk % 3] + Math.floor(m.walk / 3) * 7 - 7, 1, spec.calm ? 2.4 : 1.5, 0.07 + I * 0.03, 'bell');
        }
        if (!spec.calm && I > 0.55) {
          if (s % 4 === 0) this.tone(t, 90, 40, 0.14, { type: 'sine', vol: 0.3 * I, bus: m.gain });
          if (s % 4 === 2) this.noise(t, 0.04, { f0: 5000, filter: 'highpass', vol: 0.045 * I, bus: m.gain });
          if (s % 2 === 0) this.note(m, t, chord + [0, 4, 7, 4][(m.step >> 1) % 4], -1, stepDur * 1.5, 0.07 * I, 'square');
        }
      }
      m.step++; m.next += stepDur;
    }
  }
}
