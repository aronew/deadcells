// Transient effects: particles, weapon smears, impact flashes, rings, floating numbers and status chips,
// blood on the floor, the chunks a killed enemy bursts into, camera shake, hit-stop, and the air of a biome.
import { TAU, rnd, rndSign, clamp, mixHex } from '../core/util.js';
import { T, isSolidTile, isOneWayTile, F_BACK } from '../world/tiles.js';
import { makeCanvas } from '../render/art.js';
import { textWidth, FONT_H } from '../ui/pixelfont.js';
import { chipBox, barBox } from '../render/vfx.js';

const MAX_PARTICLES = 900;
const MAX_DECALS = 140;      // drops of blood lying on the floor
const MAX_GIBS = 8;          // enemies in pieces at once (each holds a small canvas)
const GRAVITY = 900;
const GIB_GRAVITY = 1260;    // the kit: 0.35 px a frame squared
// a flash or glow on a hit never passes 60% and is gone in six frames, so both fighters stay readable;
// the white flash of a kill alone may reach 80% for seven frames (0.12 s)
const FLASH_CAP = { a: 0.6, life: 0.1 }, KILL_CAP = { a: 0.8, life: 0.12 };
// floating numbers: 0.35 s at full strength, then gone over 0.25 s, rising 10 px with an ease-out meanwhile
const NUM_LIFE = 0.6, NUM_RISE = 10;

// Status words become icon chips over the target's health bar. prio: a stronger status may take over a
// chip inside its 400 ms; a weaker one waits.
const STATUS = {
  BLOCKED: { id: 'block', icon: 'shield', color: '#dfe8f4', prio: 1 },
  'GUARD BROKEN': { id: 'broken', icon: 'broken', color: '#ffd76a', prio: 3 },
  STAGGERED: { id: 'daze', icon: 'daze', color: '#ffd76a', prio: 2 },
  STUNNED: { id: 'daze', icon: 'daze', color: '#ffd76a', prio: 2 },
  'BREACH!': { id: 'breach', icon: 'breach', color: '#ffb04a', prio: 3 },
  ENRAGED: { id: 'rage', icon: 'rage', color: '#ff7a6a', prio: 3 },
  'PARRY!': { id: 'parry', icon: 'parry', color: '#fff2c0', prio: 3 },
  DODGED: { id: 'dodge', icon: 'dodge', color: '#bff5ee', prio: 2 },
  EMPTY: { id: 'empty', icon: 'empty', color: '#c8d2e0', prio: 1 },
  'SECOND WIND': { id: 'wind', icon: 'heart', color: '#58d6c9', prio: 4 },
};
const statusOf = (s) => STATUS[s.replace(/[^\x20-\x7e]/g, '').trim().toUpperCase()] || null;
const CHIP_GAP = 0.4;        // at most one chip per target per 400 ms

export class Fx {
  constructor() {
    this.parts = []; this.slashes = []; this.rings = []; this.texts = []; this.flashes = []; this.lights = []; this.beams = [];
    this.trails = []; this.impacts = []; this.time = 0; this.anchors = new Map(); this.rects = [];
    this.shake = 0; this.shakeX = 0; this.shakeY = 0; this.kickX = 0; this.kickY = 0;
    this.hitstop = 0; this.slowmo = 0; this.slowScale = 1;
    this.screenFlash = 0; this.screenFlashColor = '#ffffff';
    // uiRects: world boxes the HUD draws over the play (an interaction prompt), kept clear like chips
    this.zoom = 0; this.uiScale = 2; this.uiRects = [];
    this.frame = 0; this.hurt = 0; this.sparedFrame = -1e9; this.decals = []; this.gibs = []; this.airs = []; this.gibPool = []; this.dying = [];
    this.flecks = []; this.fleckSound = -1e9;
  }
  clear() { this.bank(); this.parts.length = 0; this.slashes.length = 0; this.rings.length = 0; this.texts.length = 0; this.lights.length = 0; this.beams.length = 0; this.trails.length = 0; this.impacts.length = 0; this.anchors.clear(); this.dying.length = 0; this.flecks.length = 0; }

  // ---- camera feel
  addShake(amount) { this.shake = Math.min(14, Math.max(this.shake, amount)); }
  kick(dx, dy) { this.kickX += dx; this.kickY += dy; }
  stop(seconds) { this.hitstop = Math.max(this.hitstop, seconds); }
  // frames of hit-stop on top of the blow's own (a kill): kills in the same tick do not stack
  stopMore(seconds) {
    if (this.moreFrame !== this.frame) { this.moreFrame = this.frame; this.moreBase = Math.max(0, this.hitstop); }
    this.hitstop = Math.max(this.hitstop, this.moreBase + seconds);
  }
  slow(seconds, scale = 0.3) { this.slowmo = Math.max(this.slowmo, seconds); this.slowScale = scale; }
  // a full-screen flash: capped at 60 %, and it fades in real frames (see update), so slow-mo can't hold a white screen
  flash(color = '#ffffff', a = 0.5) { this.screenFlash = Math.min(a, FLASH_CAP.a); this.screenFlashColor = color; }
  // taking a hit: a red ring round the edge of the view (alpha 0.35 fading over 0.3 s), never a tint over the play or the HUD
  hurtFlash() { this.hurt = 1; }
  // a blow that should have killed was survived (the mercy rule): a few hard heartbeats in the edge, and the HUD's heart
  spared() { this.sparedFrame = this.frame; }
  get sparedAge() { return (this.frame - this.sparedFrame) / 60; }
  bump(z = 0.03) { this.zoom = Math.max(this.zoom, z); }

  // ---- emitters
  part(p) { if (this.parts.length < MAX_PARTICLES) this.parts.push(p); }
  burst(x, y, n, o = {}) {
    const { color = '#ffffff', speed = 120, spread = TAU, dir = 0, life = 0.4, size = 2, gravity = 500, drag = 2, glow = false, shrink = true, colors = null, collide = false } = o;
    for (let i = 0; i < n; i++) {
      const a = dir + (Math.random() - 0.5) * spread, s = speed * (0.35 + Math.random() * 0.75);
      this.part({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.6 + Math.random() * 0.7), max: life, size: size * (0.6 + Math.random() * 0.8),
        color: colors ? colors[(Math.random() * colors.length) | 0] : color, gravity, drag, glow, shrink, collide });
    }
  }
  // sparks are streaks along their flight (a white head, a tail of the colour): 3-6 px a frame,
  // 6-10 frames, gravity 0.3 px a frame squared
  sparks(x, y, dir, n = 8, color = '#ffe9a8', o = {}) {
    const spread = o.spread ?? 1.5, head = o.head ?? '#ffffff';
    for (let i = 0; i < n; i++) {
      const a = dir + (Math.random() - 0.5) * spread, s = rnd(180, 360) * (o.speed ?? 1), life = rnd(0.1, 0.17);
      this.part({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - rnd(0, 40), life, max: life, size: 1, color, head, gravity: 1080, drag: 2.5, streak: true });
    }
  }
  // drops that fly, fall and land as stains on the floor
  blood(x, y, dir, n = 8, color = '#9de8d8', o = {}) {
    for (let i = 0; i < n; i++) {
      const a = dir + (Math.random() - 0.5) * (o.spread ?? 1.3), s = (o.speed ?? 190) * (0.4 + Math.random() * 0.8), life = rnd(0.7, 1.1);
      this.part({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, size: Math.random() < 0.35 ? 2 : 1.4, color, gravity: GRAVITY, drag: 1.1, collide: true, drop: true, shrink: false });
    }
  }
  // dust that swells and thins out (drawn dithered, render/vfx.js); vx, vy its drift
  puff(x, y, vx, vy, o = {}) {
    const life = o.life ?? rnd(0.28, 0.4);
    this.part({ x, y, vx, vy, life, max: life, size: o.size ?? 2, grow: o.grow ?? 3, color: o.color ?? '#c4cad4', alpha: o.alpha ?? 0.55, gravity: o.gravity ?? -30, drag: o.drag ?? 4, puff: true });
  }
  // the double jump: two wing-shaped wisps of air (a three-frame pixel sprite, render/vfx.js) and four
  // one-pixel motes thrown out and down from the feet
  airBurst(x, y) {
    this.airs.push({ x, y, born: this.frame });
    for (const s of [-1, 1]) for (const k of [0, 1]) {
      const life = rnd(0.2, 0.3);
      this.part({ x: x + s * (3 + k * 5), y: y + 2 + k, vx: s * rnd(50, 90) * (k ? 1.25 : 0.75), vy: rnd(25, 60), life, max: life, size: 1, color: k ? '#cfeef4' : '#ffffff', gravity: -60, drag: 3.5, shrink: false, mote: true });
    }
  }
  // a gold glint that swells and shrinks: the cross of light a coin gives off
  twinkle(x, y, color = '#ffd76a', o = {}) {
    const life = o.life ?? rnd(0.24, 0.34);
    this.part({ x, y, vx: o.vx ?? rnd(-30, 30), vy: o.vy ?? -rnd(30, 80), life, max: life, size: 1, color, gravity: 60, drag: 3, twinkle: true, delay: o.delay ?? 0 });
  }
  // the pop of currency coming out of a body: glints and a few gold streaks (the coins carry their own light)
  coinPop(x, y, brass, res) {
    if (brass) { for (let i = 0; i < 5; i++) this.twinkle(x + rnd(-8, 8), y + rnd(-8, 4), '#ffd76a', { delay: i * 0.03 }); this.sparks(x, y - 4, -Math.PI / 2, 6, '#ffd76a', { spread: 2.4, head: '#fff6d0', speed: 0.8 }); }
    if (res) { for (let i = 0; i < 3; i++) this.twinkle(x + rnd(-6, 6), y + rnd(-6, 2), '#7af0e2', { delay: 0.05 + i * 0.04 }); this.sparks(x, y - 4, -Math.PI / 2, 4, '#58d6c9', { spread: 2, head: '#d8fff8', speed: 0.7 }); }
  }
  // a landing kicks dust out to both sides along the floor
  landDust(x, y, hard) {
    const n = hard ? 3 : 1;
    for (const s of [-1, 1]) for (let k = 0; k < n; k++) this.puff(x + s * (4 + k * 4), y - 2 - (k & 1), s * rnd(60, 130) * (hard ? 1 : 0.55), -rnd(4, 16), { size: hard ? 2 + (k & 1) : 1, grow: hard ? 4 : 2, life: hard ? rnd(0.3, 0.42) : rnd(0.18, 0.26) });
  }
  // a stain where a drop of blood came to rest (the oldest goes when there are too many)
  decal(x, y, color) {
    if (this.decals.length >= MAX_DECALS) this.decals.shift();
    this.decals.push({ x, y, w: Math.random() < 0.4 ? 3 : 2, color, dark: mixHex(color, '#000000', 0.45), life: 3, max: 3 });
  }
  dust(x, y, n = 5, dir = -Math.PI / 2, color = '#8a93a8') { this.burst(x, y, n, { color, speed: 50, spread: 2.4, dir, life: 0.4, size: 2.6, gravity: -40, drag: 3 }); }
  embers(x, y, n = 6, color = '#ffb060') { this.burst(x, y, n, { color, speed: 70, spread: TAU, life: 0.7, size: 1.6, gravity: -160, drag: 1.5, glow: true }); }
  debris(x, y, n = 10, color = '#2a3142') { this.burst(x, y, n, { color, speed: 200, spread: TAU, life: 0.8, size: 3.2, gravity: 1100, drag: 0.6, collide: true, shrink: false }); }
  // A slash: a smear of the weapon (geo: render/vfx.js smearShape, pal: its palette) anchored to the one
  // swinging (follow), or a thrust; drawn in four stages over its life: full arc, thinner, tip, sliver.
  slash(o) { this.slashes.push({ life: o.life ?? 0.14, max: o.life ?? 0.14, ...o }); }
  // The flash where a blow lands: a star for a frame and a cut along `ang` (the way the blade was moving).
  impact(x, y, o = {}) { this.impacts.push({ x, y, ang: o.ang ?? 0, life: 0.12, max: 0.12, born: this.frame, size: o.size ?? 1, color: o.color ?? '#9fd8ff', crit: !!o.crit }); }
  // a ring, drawn pixel-crisp (render/vfx.js drawRings)
  // (o.real: it runs in real frames, through hit-stop and slow motion)
  ring(x, y, o = {}) { this.rings.push({ x, y, r: o.r0 ?? 4, r1: o.r ?? 40, life: o.life ?? 0.3, max: o.life ?? 0.3, color: o.color ?? '#ffffff', width: o.width ?? 2, fill: !!o.fill, ease: o.ease ?? 3, real: !!o.real }); }

  // ---- floating combat text. Everything shown is rounded and belongs to whoever it is about (o.target,
  // or the group already showing text nearby). Three kinds:
  //  - numbers: one stream per target for hits and crits together (a crit carries the running total on in
  //    crit style); damage over time, hurts, heals and blocks are streams of their own. Hits inside MERGE
  //    seconds (0.45 s, the combo window) add into the total, which pops each time it grows. A target shows
  //    two numbers at most: a new one pushes the older up 10 px and the older drops to half strength and is
  //    gone within 0.3 s (any older still, at once). The new one takes a +-6 px jitter and is nudged up by
  //    its own height until its box is clear of every live text. Every frame after, any number that would
  //    touch another is pushed up clear of it.
  //  - chips: a status (BLOCKED, STAGGERED, PARRY!...) is a small icon chip just above the health bar,
  //    at most one per target per 400 ms (a stronger status may take the chip over).
  //  - words: anything else (rare: the curse, a mimic) sits over the head, one per target at a time.
  text(x, y, str, o = {}) {
    const s = typeof str === 'number' ? String(Math.round(str)) : String(str).replace(/\d+\.\d+/g, (m) => String(Math.round(Number(m))));
    const numeric = /^[+-]?\d+$/.test(s);
    if (!numeric) {
      if (/SPARED/i.test(s)) { this.spared(); return null; }
      const st = statusOf(s);
      if (st) return this.chip(o.target || this.nearGroup(x, y), st, x, y);
    }
    const lane = numeric ? 'num' : 'word';
    const target = o.target || (lane === 'word' ? this.nearGroup(x, y) : null);
    const crit = !!o.crit, channel = o.channel || (crit ? 'crit' : s[0] === '+' ? 'gain' : 'hit');
    const stream = channel === 'crit' ? 'hit' : channel;
    if (lane === 'num' && target) {
      const v = parseInt(s, 10);
      for (const t of this.texts) {
        if (t.target !== target || t.lane !== 'num' || t.old || t.stream !== stream || this.time - t.last > (MERGE[stream] ?? 0.25) || t.life < 0.2) continue;
        t.value += v; t.str = (t.plus ? '+' : '') + t.value; t.last = this.time; t.pop = 0; t.hits++;
        // a crit joining a running total turns the whole number into a crit
        if (crit && !t.crit) { t.crit = true; t.channel = 'crit'; t.u = 1.5; t.rot = rndSign() * rnd(0.09, 0.14); }
        t.life = t.max;
        return t;
      }
    }
    if (lane === 'word' && target) for (const t of this.texts) {
      if (t.target !== target || t.lane !== 'word') continue;
      // the same word again over the same head pops again rather than doubling; another one replaces it
      if (t.str === s && t.life > 0.25) { t.pop = 0; t.hits++; t.life = t.max; return t; }
      t.life = Math.min(t.life, 0.1);
    }
    // size, in view units per font pixel: crits 1.5, ticks of damage over time 0.75, the rest 1
    const u = o.u ?? (lane === 'num' ? (crit ? 1.5 : channel === 'dot' ? 0.75 : 1) : 1);
    const max = o.life ?? (lane === 'word' ? 1.0 : NUM_LIFE);
    const t = { x, y, str: s, value: numeric ? parseInt(s, 10) : 0, plus: s[0] === '+', lane, channel, stream, target, crit, u, color: o.color ?? '#ffffff',
      ox: lane === 'num' ? Math.round(rnd(-6, 6)) : 0, rot: crit ? rndSign() * rnd(0.09, 0.14) : 0, born: this.time, last: this.time, pop: 0, hits: 1,
      life: max, max, push: 0, pushT: 0, nudge: 0, popCap: 1.6, wx: x, wy: y, box: null };
    if (lane === 'num') {
      // the older numbers over this target move up to make room for it, and fade fast: two at most
      if (target) {
        const older = this.texts.filter((q) => q.target === target && q.lane === 'num' && q.life > 0).sort((p, q) => q.born - p.born);
        older.forEach((q, i) => { q.pushT += 10; q.old = true; q.life = Math.min(q.life, i === 0 ? 0.3 : 0.06); });
      }
      this.settle(t);
    }
    this.texts.push(t);
    return t;
  }
  // a status chip over a target (or, with none, where it was said)
  chip(target, st, x, y) {
    for (const t of this.texts) {
      if (t.lane !== 'chip' || t.target !== target || (!target && (Math.abs(t.x - x) > 24 || Math.abs(t.y - y) > 24))) continue;
      if (t.id === st.id) { t.pop = 0; t.popF = this.frame; t.hits++; t.life = t.max; return t; }
      if (this.time - t.born < CHIP_GAP && st.prio <= t.prio) return t;
      t.id = st.id; t.icon = st.icon; t.color = st.color; t.prio = st.prio; t.born = this.time; t.pop = 0; t.popF = this.frame; t.hits++; t.life = t.max;
      return t;
    }
    const t = { lane: 'chip', target, x, y, wx: x, wy: y, str: '', id: st.id, icon: st.icon, color: st.color, prio: st.prio, born: this.time, popF: this.frame, pop: 0, hits: 1, life: 0.9, max: 0.9, box: null };
    this.texts.push(t);
    return t;
  }
  // a word said next to someone (a pickup, a boss being stunned) joins whoever is there
  nearGroup(x, y) {
    let best = null, bd = 1e9;
    for (const t of this.texts) {
      if (!t.target) continue;
      const a = this.anchors.get(t.target); if (!a) continue;
      const d = Math.abs(a.x - x) + Math.abs(a.y - y) * 0.6;
      if (d < 34 && d < bd) { bd = d; best = t.target; }
    }
    return best;
  }
  // where a target's numbers start: just above its health bar (or where one would be)
  anchorOf(e) {
    let a = this.anchors.get(e);
    if (!a) { const h = headOf(e); a = { x: h.x, y: h.y }; this.anchors.set(e, a); }
    return a;
  }
  // the box a text covers (world units), with a margin so two never touch
  boxOf(t, out) {
    const b = out || {};
    if (t.lane === 'chip') {
      const c = t.target ? chipBox(t.target) : { x: Math.round(t.x) - 5, y: Math.round(t.y) - 11, w: 11, h: 11 };
      b.x0 = c.x - 1; b.y0 = c.y - 1; b.x1 = c.x + c.w + 1; b.y1 = c.y + c.h + 1;
      return b;
    }
    // the HUD draws a font pixel as a whole number of device pixels
    const S = this.uiScale || 2, uu = Math.max(1, Math.round(t.u * S)) / S;
    const w = (textWidth(t.str) + 2) * uu, top = (FONT_H + 1) * uu, bot = 2 * uu, h = top + bot;
    const sx = Math.abs(Math.sin(t.rot || 0)), ex = sx * h / 2 + 2, ey = sx * w / 2 + 1;
    b.x0 = t.wx - w / 2 - ex; b.x1 = t.wx + w / 2 + ex; b.y0 = t.wy - top - ey; b.y1 = t.wy + bot + ey;
    return b;
  }
  // a new number: where it starts, nudged up by its own height until its box is clear of every live text
  // (its own target's older numbers make way for it instead: they are pushed up, here and in layoutTexts,
  // so the newest of a target is always the lowest)
  settle(t) {
    const a = t.target ? this.anchorOf(t.target) : { x: t.x, y: t.y };
    t.wx = a.x + t.ox; t.wy = a.y;
    const b = this.boxOf(t, {}), hgt = b.y1 - b.y0;
    for (let it = 0; it < 12; it++) {
      let hit = false;
      for (const q of this.texts) {
        const r = q.box;
        if (!r || q.life <= 0 || (t.target && q.target === t.target && q.lane === 'num')) continue;
        if (b.x0 < r.x1 && b.x1 > r.x0 && b.y0 < r.y1 && b.y1 > r.y0) { hit = true; break; }
      }
      if (!hit) for (const r of this.uiRects) if (b.x0 < r.x1 && b.x1 > r.x0 && b.y0 < r.y1 && b.y1 > r.y0) { hit = true; break; }
      if (!hit) break;
      t.nudge += hgt; b.y0 -= hgt; b.y1 -= hgt;
    }
    t.wy = a.y - t.nudge; t.box = b;
  }
  // Lays the text out each frame (positions end up in t.wx / t.wy, world units; boxes in t.box). Chips and
  // words hold their places; numbers are placed newest first, each pushed up just clear of what is placed.
  layoutTexts(dt) {
    const k = Math.min(1, dt * 20), up = Math.min(1, dt * 24);
    const live = new Set();
    for (const t of this.texts) if (t.target) live.add(t.target);
    for (const e of live) {
      const a = this.anchorOf(e);
      if (!e.dead && !e.removed) { const h = headOf(e); a.x += (h.x - a.x) * k; a.y += (h.y - a.y) * k; }
    }
    for (const e of this.anchors.keys()) if (!live.has(e)) this.anchors.delete(e);
    const placed = this.rects; placed.length = 0;
    const nums = [];
    for (const t of this.texts) {
      if (t.lane === 'num') { nums.push(t); continue; }
      if (t.lane === 'word') { const a = t.target ? this.anchors.get(t.target) : { x: t.x, y: t.y }; t.wx = a.x; t.wy = a.y - rise(t, this.time, 4); }
      t.box = this.boxOf(t, t.box || {});
      placed.push(t.box);
    }
    for (const r of this.uiRects) placed.push(r);
    nums.sort((p, q) => q.born - p.born);
    for (const t of nums) {
      t.push += (t.pushT - t.push) * up;
      const a = t.target ? this.anchors.get(t.target) : { x: t.x, y: t.y };
      t.wx = a.x + t.ox; t.wy = a.y - t.push - riseNum(t, this.time) - t.nudge;
      const b = t.box = this.boxOf(t, t.box || {});
      for (let it = 0; it < 12; it++) {
        let hit = null;
        for (const r of placed) if (b.x0 < r.x1 && b.x1 > r.x0 && b.y0 < r.y1 && b.y1 > r.y0) { hit = r; break; }
        if (!hit) break;
        const d = b.y1 - hit.y0 + 0.5;
        t.nudge += d; t.wy -= d; b.y0 -= d; b.y1 -= d;
      }
      placed.push(b);
    }
    // how far each number may swell when it pops (1.6x at most) without reaching another, or its own
    // target's health bar
    const bar = this.barRect || (this.barRect = {});
    for (const t of nums) {
      const b = t.box, w = b.x1 - b.x0, h = b.y1 - b.y0, e = t.target;
      let cap = 1.6, hasBar = false;
      if (e && e.def && !e.def.boss && !e.dead) { const bb = barBox(e); bar.x0 = bb.x; bar.x1 = bb.x + bb.w; bar.y0 = bb.y - 1; bar.y1 = bb.y + 4; hasBar = true; }
      const room = (r) => {
        const gx = Math.max(r.x0 - b.x1, b.x0 - r.x1), gy = Math.max(r.y0 - b.y1, b.y0 - r.y1);
        if (gx > w * 0.3 || gy > h * 0.3) return;
        cap = Math.min(cap, Math.max(1 + 2 * Math.max(0, gx) / w, 1 + 2 * Math.max(0, gy) / h));
      };
      for (const r of placed) if (r !== b) room(r);
      if (hasBar) room(bar);
      t.popCap = cap;
    }
  }
  light(x, y, o = {}) { const cap = o.kill ? KILL_CAP : FLASH_CAP, life = Math.min(cap.life, o.life ?? 0.1); this.lights.push({ x, y, r: o.r ?? 60, color: o.color ?? '#ffffff', life, max: life, a: Math.min(cap.a, o.a ?? 1) }); }
  beam(o) { this.beams.push({ life: o.life ?? 0.2, max: o.life ?? 0.2, width: 2, color: '#ffffff', ...o }); }

  // ---- a kill: the body holds white (85%, then 70%) for two frames (it keeps drawing itself: enemies.js),
  // then bursts (gib). Counted in frames, hit-stop included, so the hold is the same whatever the stop.
  // gold: what the body pays (its share of the level's budget, perks and affixes counted: enemies.js die);
  // it comes out with the burst as gold flecks that carry it to the hero (goldBurst)
  kill(e, g, tint, gold = 0) { this.dying.push({ e, g, tint, gold, frame: this.frame }); }
  // The burst: the body drawn once in its own colours (its draw() with snap set) into a scratch canvas, cut
  // on a grid into 6-12 pieces of at least 4x4 px, each with its own dark outline, that fly with spin
  // (up to 0.3 rad a frame) under the kit's gravity (0.35 px a frame squared), each thrown so it lands 15-21
  // frames later; they bounce once (restitution 0.3), lie still and fade out on the floor over 0.4 s. With
  // them a 3 px shock ring that grows from 8 to 40 px, spark streaks in the colour of the weapon that did it,
  // and a white flash of light (110 px, 80%, 0.12 s). Returns the middle of the body, where its gold bursts out.
  gib(e, g, tint) {
    const sc = e.scale || 1, W = Math.min(256, Math.ceil(Math.max(48, e.w * 3.2) * sc)), H = Math.min(256, Math.ceil((e.h * 1.7 + 24) * sc));
    const x0 = Math.round(e.x - W / 2), y0 = Math.round(e.y - H + 10);
    if (!this.scratch || this.scratch.width < W || this.scratch.height < H) { this.scratch = makeCanvas(Math.max(W, 160), Math.max(H, 160)); this.sctx = this.scratch.getContext('2d', { willReadFrequently: true }); }
    const sx = this.sctx;
    sx.setTransform(1, 0, 0, 1, 0, 0); sx.clearRect(0, 0, W, H); sx.imageSmoothingEnabled = false;
    sx.translate(-x0, -y0);
    e.snap = true; try { e.draw(sx, g); } finally { e.snap = false; }
    sx.setTransform(1, 0, 0, 1, 0, 0);
    const D = sx.getImageData(0, 0, W, H).data, on = (x, y) => D[(y * W + x) * 4 + 3] > 40;
    let bx0 = W, by0 = H, bx1 = -1, by1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (on(x, y)) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
    if (bx1 < 0) return null;
    const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1, big = !!(e.def.boss || e.elite);
    // the grid: about nine pieces, finer or coarser until 6 to 12 of its cells hold something
    const cellsFor = (cols, rows) => {
      const cw = Math.ceil(bw / cols), ch = Math.ceil(bh / rows), out = [];
      for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
        const csx = bx0 + q * cw, csy = by0 + r * ch, csw = Math.min(cw, bx1 + 1 - csx), csh = Math.min(ch, by1 + 1 - csy);
        if (csw < 4 || csh < 4) continue;
        let n = 0, ax0 = 1e9, ay0 = 1e9, ax1 = -1, ay1 = -1;
        for (let y = csy; y < csy + csh; y++) for (let x = csx; x < csx + csw; x++) if (on(x, y)) { n++; if (x < ax0) ax0 = x; if (x > ax1) ax1 = x; if (y < ay0) ay0 = y; if (y > ay1) ay1 = y; }
        // a piece must be at least 4x4 px of body
        if (n < 16 || ax1 - ax0 < 3 || ay1 - ay0 < 3) continue;
        out.push({ q, r, sx: ax0, sy: ay0, sw: ax1 - ax0 + 1, sh: ay1 - ay0 + 1, n });
      }
      return out;
    };
    let cs = Math.max(5, Math.sqrt(bw * bh / 9)), cells = null;
    for (let tries = 0; tries < 6; tries++) {
      const cols = clamp(Math.round(bw / cs), 2, 5), rows = clamp(Math.round(bh / cs), 2, 6);
      const c = cellsFor(cols, rows);
      if (!cells || Math.abs(c.length - 9) < Math.abs(cells.length - 9)) cells = c;
      if (c.length >= 6 && c.length <= 12) { cells = c; break; }
      cs = c.length < 6 ? Math.max(5, cs * 0.8) : cs * 1.2;
    }
    if (cells.length > 12) cells = cells.sort((p, q) => q.n - p.n).slice(0, 12);
    if (!cells.length) return null;
    // the pieces go into an atlas, two pixels apart, each with a dark outline all round; a second, hot copy
    // (45% white) is shown for the first frame of the burst
    let AW = 2, AH = 0, rowH = 0;
    for (const c of cells) { if (AW + c.sw + 3 > 250) { AW = 2; AH += rowH + 3; rowH = 0; } c.ax = AW; c.ay = AH + 1; AW += c.sw + 3; rowH = Math.max(rowH, c.sh); }
    const AWm = 252, AHm = AH + rowH + 3;
    if (this.gibs.length >= MAX_GIBS) this.gibPool.push(this.gibs.shift());
    let G = null;
    for (let i = 0; i < this.gibPool.length; i++) if (this.gibPool[i].cv.height >= AHm) { G = this.gibPool.splice(i, 1)[0]; break; }
    if (!G) { const s = Math.max(AHm, 96); G = { cv: makeCanvas(AWm, s), hot: makeCanvas(AWm, s) }; }
    const A = G.cv.getContext('2d'), Hc = G.hot.getContext('2d'), AWc = G.cv.width, AHc = G.cv.height;
    const img = A.createImageData(AWc, AHc), hot = Hc.createImageData(AWc, AHc), P = img.data, Q = hot.data;
    for (const c of cells) {
      for (let y = 0; y < c.sh; y++) for (let x = 0; x < c.sw; x++) {
        const si = ((c.sy + y) * W + c.sx + x) * 4, di = ((c.ay + y) * AWc + c.ax + x) * 4;
        if (D[si + 3] <= 40) continue;
        P[di] = D[si]; P[di + 1] = D[si + 1]; P[di + 2] = D[si + 2]; P[di + 3] = 255;
        Q[di] = D[si] + (255 - D[si]) * 0.45; Q[di + 1] = D[si + 1] + (255 - D[si + 1]) * 0.45; Q[di + 2] = D[si + 2] + (255 - D[si + 2]) * 0.45; Q[di + 3] = 255;
      }
      for (let y = -1; y <= c.sh; y++) for (let x = -1; x <= c.sw; x++) {
        const di = ((c.ay + y) * AWc + c.ax + x) * 4;
        if (P[di + 3]) continue;
        const nb = (xx, yy) => xx >= 0 && yy >= 0 && xx < c.sw && yy < c.sh && P[((c.ay + yy) * AWc + c.ax + xx) * 4 + 3] === 255;
        if (nb(x - 1, y) || nb(x + 1, y) || nb(x, y - 1) || nb(x, y + 1)) { P[di] = Q[di] = 10; P[di + 1] = Q[di + 1] = 10; P[di + 2] = Q[di + 2] = 18; P[di + 3] = Q[di + 3] = 240; }
      }
    }
    A.clearRect(0, 0, AWc, AHc); A.putImageData(img, 0, 0); Hc.clearRect(0, 0, AWc, AHc); Hc.putImageData(hot, 0, 0);
    const mx = x0 + bx0 + bw / 2, my = y0 + by0 + bh / 2, dir = Math.sign(e.vx) || -e.facing || 1, p = big ? 1.25 : 1;
    G.chunks = []; G.t = 0; G.born = this.frame;
    const floor = floorBelow(g.level, e.x, e.onGround ? e.y - 2 : e.y - 8);
    for (const c of cells) {
      const cx = x0 + c.sx + c.sw / 2, cy = y0 + c.sy + c.sh / 2, ux = (cx - mx) / (bw / 2 || 1);
      // thrown to land after 15-21 frames: from the drop to the floor, vy = (h - g T^2 / 2) / T
      let vy;
      if (floor !== null) { const h = floor - (cy + c.sh * 0.35), Ts = rnd(15, 21) / 60; vy = clamp((h - 0.5 * GIB_GRAVITY * Ts * Ts) / Ts, -340, -50); }
      else vy = -rnd(110, 180);
      G.chunks.push({ ax: c.ax, ay: c.ay, sw: c.sw, sh: c.sh, x: cx, y: cy, vx: (ux * rnd(80, 150) + dir * rnd(40, 140)) * p, vy,
        rot: 0, spin: rnd(0.12, 0.3) * 60 * rndSign(), t: 0, bounced: false, rest: false, restT: 0, bleed: rnd(0, 0.05) });
    }
    G.blood = e.def.blood || '#9de8d8';
    this.gibs.push(G);
    // the shock of it: one crisp ring (3 px, 4 for the big, thinning as it grows), streaks in the colour of what
    // did it, a white flash of light
    this.ring(mx, my, { r0: big ? 12 : 8, r: big ? 64 : 40, color: '#ffffff', life: 0.1, width: big ? 4 : 3, ease: 2, real: true });
    this.sparks(mx, my, -Math.PI / 2, big ? 10 : 8, tint || G.blood, { spread: 5, speed: 1.15 });
    this.light(mx, my, { r: 110, color: '#ffffff', life: 0.12, a: 0.8, kill: true });
    return { x: mx, y: my };
  }
  // The pay of a kill: the gold itself, as n = clamp(round(gold / 2), 3, 10) flecks (never more than the gold, so
  // none is worth nothing), each carrying its share. They burst up and out at 3-5 px a frame within 60 degrees
  // of straight up, fall back under 0.25 px a frame squared for 0.3 s, then home on the hero (at most 1.6 s in
  // the air). Each that reaches him pays its share into the purse: the HUD's count rolls up by it, a "+N"
  // rises by the count and the coin there swells (ui/hud.js gain). Real frames. No gold, no flecks.
  goldBurst(x, y, gold, g) {
    gold = Math.round(gold);
    if (!(gold > 0)) return;
    const n = Math.min(gold, clamp(Math.round(gold / 2), 3, 10)), base = Math.floor(gold / n), extra = gold - base * n;
    for (let i = 0; i < n; i++) {
      // fanned out round the middle of the body along the way each will fly, so they never start in a heap
      const a = -Math.PI / 2 + (n > 1 ? i / (n - 1) - 0.5 : 0) * (Math.PI * 2 / 3) + rnd(-0.1, 0.1), sp = rnd(3, 5), r0 = rnd(3, 8);
      this.flecks.push({ x: x + Math.cos(a) * r0, y: y + Math.sin(a) * r0 + 4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: -(i % 3) / 60, age: 0, g, v: base + (i < extra ? 1 : 0) });
    }
  }
  // gold paid at once: the flecks still in the air (and the bodies about to burst) when the level goes
  pay(g, v) {
    const p = g && g.player;
    if (!p || p.dead || !(v > 0)) return;
    p.brass += v; if (g.run) g.run.brass += v;
  }
  bank() {
    for (const f of this.flecks) if (f.v) { this.pay(f.g, f.v); f.v = 0; }
    for (const d of this.dying) if (d.gold) { this.pay(d.g, d.gold); d.gold = 0; }
  }
  updateFlecks() {
    for (let i = this.flecks.length - 1; i >= 0; i--) {
      const f = this.flecks[i], p = f.g && f.g.player;
      f.t += 1 / 60;
      if (f.t < 0) continue;
      f.age++;
      if (f.t < 0.3 || !p || p.dead) {
        f.vy += 0.25; f.vx *= 0.97; f.vy *= 0.97;
        if (f.t > 1 && (!p || p.dead)) { this.flecks.splice(i, 1); continue; }
      } else {
        const dx = p.x - f.x, dy = p.y - 18 - f.y, d = Math.hypot(dx, dy) || 1, sp = Math.hypot(f.vx, f.vy);
        if (d < Math.max(7, sp) || f.t > 1.6) { this.flecks.splice(i, 1); this.fleckLands(f, p); continue; }
        // steer: the part of the flight across the line to him dies away, so a fleck never orbits
        const ux = dx / d, uy = dy / d, along = f.vx * ux + f.vy * uy;
        f.vx = ux * along + (f.vx - ux * along) * 0.78 + ux * 1.5; f.vy = uy * along + (f.vy - uy * along) * 0.78 + uy * 1.5;
        const s2 = Math.hypot(f.vx, f.vy); if (s2 > 12) { f.vx *= 12 / s2; f.vy *= 12 / s2; }
      }
      f.x += f.vx; f.y += f.vy;
    }
  }
  fleckLands(f, p) {
    const g = f.g;
    this.twinkle(p.x + rnd(-5, 5), p.y - 18 + rnd(-6, 4), '#ffd25a', { life: 0.2, vy: -rnd(10, 30) });
    if (!g || !f.v) return;
    this.pay(g, f.v);
    if (g.hud && g.hud.gain) g.hud.gain('brass', f.v);
    f.v = 0;
    // a tick for each, but never two in the same three frames
    if (this.frame - this.fleckSound >= 3 && g.audio) { this.fleckSound = this.frame; g.audio.play('brass', 0.22, 1.5 + Math.random() * 0.5); }
  }

  update(dt, level) {
    this.time += dt;
    this.frame++;
    // a new level: what lay on the old floor goes
    if (level !== this.level) { this.bank(); this.level = level; this.decals.length = 0; this.gibPool.push(...this.gibs); this.gibs.length = 0; this.airs.length = 0; this.dying.length = 0; this.flecks.length = 0; }
    // the killed burst three frames after the blow (two frames of the body held white)
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i];
      if (this.frame - d.frame < 3) continue;
      this.dying.splice(i, 1);
      let at = null;
      if (!d.e.shattered) { d.e.shattered = true; at = this.gib(d.e, d.g, d.tint); }
      if (d.gold > 0) { const c = at || { x: d.e.x, y: d.e.y - d.e.h / 2 }; this.goldBurst(c.x, c.y, d.gold, d.g); d.gold = 0; }
    }
    if (this.shake > 0) {
      this.shakeX = rndSign() * Math.random() * this.shake; this.shakeY = rndSign() * Math.random() * this.shake;
      // x0.8 a frame, so a 2 px shake is gone in a handful of frames
      this.shake = Math.max(0, this.shake * Math.pow(0.8, dt * 60) - dt * 3);
    } else { this.shakeX = 0; this.shakeY = 0; }
    this.kickX *= Math.pow(0.0005, dt); this.kickY *= Math.pow(0.0005, dt);
    if (this.screenFlash > 0) this.screenFlash = Math.max(0, this.screenFlash - 3.2 / 60);
    // the red edge of a hit fades over 0.3 s of real frames
    if (this.hurt > 0) this.hurt = Math.max(0, this.hurt - 1 / 60 / 0.3);
    if (this.zoom > 0) this.zoom = Math.max(0, this.zoom - dt * 0.25);
    const ps = this.parts;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.life -= dt;
      if (p.life <= 0) { ps[i] = ps[ps.length - 1]; ps.pop(); continue; }
      p.vy += p.gravity * dt;
      const d = Math.max(0, 1 - p.drag * dt); p.vx *= d; p.vy *= d;
      const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt;
      if (p.collide && level && (isSolidTile(level.tileAtPx(nx, ny)) || (p.drop && p.vy > 0 && isOneWayTile(level.tileAtPx(nx, ny)) && Math.floor(p.y / T) < Math.floor(ny / T)))) {
        const floor = !isSolidTile(level.tileAtPx(nx, p.y));
        // a drop that meets the floor becomes a stain on it
        if (p.drop && floor && p.vy > 0) { this.decal(nx, Math.floor(ny / T) * T, p.color); ps[i] = ps[ps.length - 1]; ps.pop(); continue; }
        if (floor) { p.vy *= -0.3; p.vx *= 0.6; p.x = nx; }
        else { p.vx *= -0.4; }
        if (Math.abs(p.vy) < 30) { p.vy = 0; p.gravity = 0; p.vx = 0; }
      } else { p.x = nx; p.y = ny; }
    }
    const age = (arr, d = dt) => { for (let i = arr.length - 1; i >= 0; i--) { arr[i].life -= d; if (arr[i].life <= 0) arr.splice(i, 1); } };
    for (let i = this.rings.length - 1; i >= 0; i--) { const r = this.rings[i]; r.life -= r.real ? 1 / 60 : dt; if (r.life <= 0) this.rings.splice(i, 1); }
    age(this.beams); age(this.impacts); age(this.decals);
    // smears play out in real frames, at half pace through a hit-stop (so the arc hangs in the freeze without
    // hiding the one struck) and untouched by slow motion; flashes of light run in real frames, six at most
    age(this.slashes, this.hitstop > 0 ? 0.5 / 60 : 1 / 60); age(this.lights, 1 / 60);
    for (let i = this.airs.length - 1; i >= 0; i--) if (this.frame - this.airs[i].born > 8) this.airs.splice(i, 1);
    // the pieces of the killed: spin, fall, bounce once off the floor, then lie still and fade away there. They
    // fly in real frames (one update is one tick), so a burst never hangs in the hit-stop as a body in pieces
    this.updateFlecks();
    for (let i = this.gibs.length - 1; i >= 0; i--) {
      const G = this.gibs[i], dt = 1 / 60;
      G.t += dt;
      if (G.t > 1.5 || (G.t > 0.2 && G.chunks.every((c) => c.rest && c.restT >= 0.4))) { this.gibPool.push(this.gibs.splice(i, 1)[0]); continue; }
      for (const c of G.chunks) {
        c.t += dt;
        if (c.rest) { c.restT += dt; continue; }
        // one that never finds a floor (it fell down a shaft) fades where it is
        if (c.t > 0.9) { c.rest = true; c.restT = 0.1; continue; }
        c.vy += GIB_GRAVITY * dt; c.vx *= Math.max(0, 1 - 0.8 * dt);
        const hh = c.sh / 2, nx = c.x + c.vx * dt, ny = c.y + c.vy * dt;
        if (level && isSolidTile(level.tileAtPx(nx + Math.sign(c.vx) * c.sw * 0.4, c.y))) c.vx *= -0.4;
        const foot = ny + hh * 0.7, tile = level ? level.tileAtPx(c.x, foot) : 0;
        if (c.vy > 0 && (isSolidTile(tile) || (isOneWayTile(tile) && Math.floor((c.y + hh * 0.7) / T) < Math.floor(foot / T)))) {
          const top = Math.floor(foot / T) * T;
          c.y = top - hh * 0.7;
          if (!c.bounced) { c.bounced = true; c.vy = -c.vy * 0.3; c.vx *= 0.55; c.spin *= 0.5; }
          else { c.rest = true; c.vy = 0; c.vx = 0; c.spin = 0; }
        } else { c.y = ny; }
        c.x += c.vx * dt; c.rot += c.spin * dt;
        // the pieces bleed a little as they fly
        if (!c.bounced && (c.bleed -= dt) <= 0) { c.bleed = rnd(0.05, 0.1); if (this.parts.length < MAX_PARTICLES - 100) this.part({ x: c.x, y: c.y, vx: c.vx * 0.3, vy: c.vy * 0.3, life: 0.9, max: 0.9, size: 1.4, color: G.blood, gravity: GRAVITY, drag: 1, collide: true, drop: true, shrink: false }); }
      }
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt; t.pop += dt;
      if (t.life <= 0) this.texts.splice(i, 1);
    }
    if (this.texts.length || this.anchors.size) this.layoutTexts(dt);
  }
}

// the top of the first floor (solid or one-way) under a point, within 12 cells, or null
function floorBelow(L, x, y) {
  if (!L) return null;
  for (let cy = Math.floor(y / T), n = 0; n < 12; cy++, n++) {
    const t = L.tile(Math.floor(x / T), cy);
    if (isSolidTile(t) || isOneWayTile(t)) return cy * T;
  }
  return null;
}
// merge windows (s) per stream of numbers: damage over time ticks into one slowly growing total
const MERGE = { hit: 0.45, dot: 0.7, hurt: 0.45, heal: 0.4, block: 0.45, gain: 0.4 };
// where a target's numbers start (the baseline): just above its health bar, or where one would be
function headOf(e) {
  if (!e.def || e.def.boss) return { x: e.x, y: e.y - (e.h || 30) - 12 };
  const b = barBox(e);
  return { x: e.x, y: b.y - 6 };
}
// words leap up and settle in the first 0.3 s, then drift
function rise(t, now, h) { const a = now - t.born, q = Math.min(1, a / 0.3); return h * (1 - (1 - q) * (1 - q)) + Math.min(8, Math.max(0, a - 0.3) * 9); }
// numbers rise 10 px over their 0.6 s with an ease-out; one kept alive by more hits drifts on a little
function riseNum(t, now) { const a = now - t.born, q = Math.min(1, a / NUM_LIFE); return NUM_RISE * (1 - (1 - q) * (1 - q)) + Math.min(5, Math.max(0, a - NUM_LIFE) * 6); }

// The air of a biome: motes drifting on planes around the play (dust, spores, feathers, or embers rising
// and flickering, added onto the scene), a few big soft lens-dust discs on a plane right by the camera,
// and rain in a storm, falling only where there is open sky above (each screen column stops at the
// first rock or roofed back wall), so it never falls inside a room.
const AIR = { dust: 90, spores: 70, feathers: 22, embers: 120 };
const sprite = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; };
export class Ambience {
  constructor(kind, color, opts = {}) {
    this.kind = kind; this.color = color; this.p = []; this.bokeh = [];
    this.level = opts.level || null; this.rain = opts.rain ? [] : null; this.glow = opts.glow || color;
    this.floor = null; this.disc = null;
  }
  update(dt, cam, vw, vh) {
    const want = AIR[this.kind] || 60;
    while (this.p.length < want) this.p.push(this.spawn(cam, vw, vh, true));
    for (const m of this.p) {
      m.t += dt;
      m.x += (m.vx + Math.sin(m.t * m.f) * m.sway) * dt; m.y += m.vy * dt;
      const sx = m.x - cam.x * m.z, sy = m.y - cam.y * m.z;
      if (sx < -20 || sx > vw + 20 || sy < -20 || sy > vh + 20) Object.assign(m, this.spawn(cam, vw, vh, false));
    }
    // lens dust: slow, big, nearly transparent, on a plane 1.3-1.7 times nearer than the play
    const wantB = this.kind === 'feathers' ? 4 : 8;
    while (this.bokeh.length < wantB) this.bokeh.push(this.spawnBokeh(cam, vw, vh, true));
    for (const b of this.bokeh) {
      b.t += dt; b.x += (b.vx + Math.sin(b.t * b.f) * 2) * dt; b.y += b.vy * dt;
      const sx = b.x - cam.x * b.z, sy = b.y - cam.y * b.z;
      if (sx < -40 || sx > vw + 40 || sy < -40 || sy > vh + 40) Object.assign(b, this.spawnBokeh(cam, vw, vh, false));
    }
    if (this.rain) {
      while (this.rain.length < 140) this.rain.push(this.spawnRain(cam, vw, vh, true));
      for (const r of this.rain) {
        r.x += r.vx * dt; r.y += r.vy * dt;
        const sx = r.x - cam.x * r.z, sy = r.y - cam.y * r.z;
        if (sy > vh + 12 || sx < -30 || sx > vw + 30) Object.assign(r, this.spawnRain(cam, vw, vh, false));
      }
    }
  }
  spawn(cam, vw, vh, anywhere) {
    const z = rnd(0.6, 1.15);
    const k = this.kind;
    const m = { z, t: rnd(0, 10), f: rnd(0.5, 2), sway: rnd(4, 14), size: rnd(0.8, 2), a: rnd(0.15, 0.6), ph: rnd(0, TAU) };
    m.vx = k === 'feathers' ? rnd(-26, -8) : rnd(-6, 6);
    m.vy = k === 'embers' ? rnd(-40, -12) : k === 'spores' ? rnd(-8, 4) : k === 'feathers' ? rnd(8, 22) : rnd(-3, 8);
    if (k === 'embers') { m.a = rnd(0.35, 0.95); m.size = Math.random() < 0.15 ? rnd(2, 3) : rnd(0.8, 1.6); m.sway = rnd(6, 22); m.hot = Math.random() < 0.4; }
    let sx = rnd(0, vw), sy = rnd(0, vh);
    if (!anywhere) {
      if (m.vy < -6) sy = vh + 10; else if (m.vy > 6) sy = -10; else sx = m.vx > 0 ? -10 : vw + 10;
    }
    m.x = sx + cam.x * z; m.y = sy + cam.y * z;
    return m;
  }
  spawnBokeh(cam, vw, vh, anywhere) {
    const z = rnd(1.3, 1.7), b = { z, t: rnd(0, 10), f: rnd(0.2, 0.6), r: rnd(5, 11), a: rnd(0.05, 0.12), vx: rnd(-5, 5), vy: rnd(-4, 4) };
    const sx = anywhere ? rnd(0, vw) : (Math.random() < 0.5 ? -30 : vw + 30), sy = rnd(0, vh);
    b.x = sx + cam.x * z; b.y = sy + cam.y * z;
    return b;
  }
  spawnRain(cam, vw, vh, anywhere) {
    const z = rnd(0.9, 1.25), r = { z, len: rnd(7, 14) * z, a: rnd(0.18, 0.42), vx: -70 * z, vy: rnd(520, 680) * z };
    const sx = rnd(-20, vw + 40), sy = anywhere ? rnd(0, vh) : rnd(-40, -8);
    r.x = sx + cam.x * z; r.y = sy + cam.y * z;
    return r;
  }
  // where rain stops in each 8-px column of the view: the first rock, or back wall with a roof over it
  rainFloor(cam, vw, vh) {
    const L = this.level, n = Math.ceil(vw / 8) + 1, f = this.floor && this.floor.length === n ? this.floor : (this.floor = new Float32Array(n));
    for (let i = 0; i < n; i++) {
      const cx = Math.floor((cam.x + i * 8 + 4) / T);
      let y = vh + 20;
      for (let cy = Math.floor(cam.y / T) - 1, cy1 = Math.floor((cam.y + vh) / T) + 1; cy <= cy1; cy++) {
        if (cx < 0 || cx >= L.w || cy < 0) continue;
        if (cy >= L.h) { y = cy * T - cam.y; break; }
        const i2 = cy * L.w + cx;
        if (isSolidTile(L.tiles[i2]) || (L.flags[i2] & F_BACK)) { y = cy * T - cam.y; break; }
      }
      f[i] = y;
    }
    return f;
  }
  draw(ctx, cam, vw, vh) {
    const add = this.kind === 'embers' || this.kind === 'spores';
    ctx.save();
    if (add) ctx.globalCompositeOperation = 'lighter';
    for (const m of this.p) {
      const sx = Math.round(m.x - cam.x * m.z), sy = Math.round(m.y - cam.y * m.z), s = Math.ceil(m.size);
      const fl = add ? 0.55 + 0.45 * Math.sin(m.t * m.f * 5 + m.ph) : 1;
      ctx.globalAlpha = Math.max(0, m.a * 0.75 * fl);
      ctx.fillStyle = m.hot ? '#ffe2a0' : this.color;
      ctx.fillRect(sx, sy, s, s);
      if (this.kind === 'embers' && s > 1) { ctx.globalAlpha *= 0.3; ctx.fillStyle = this.glow; ctx.fillRect(sx - 1, sy - 1, s + 2, s + 2); }
    }
    ctx.globalCompositeOperation = 'lighter';
    if (!this.disc) this.disc = sprite(32, 32, (x) => { const g = x.createRadialGradient(16, 16, 2, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.55, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); });
    if (!this.tinted) this.tinted = sprite(32, 32, (x) => { x.drawImage(this.disc, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = this.kind === 'embers' ? this.glow : this.color; x.fillRect(0, 0, 32, 32); });
    for (const b of this.bokeh) {
      const sx = b.x - cam.x * b.z, sy = b.y - cam.y * b.z;
      ctx.globalAlpha = b.a * (0.7 + 0.3 * Math.sin(b.t * 0.8));
      ctx.drawImage(this.tinted, Math.round(sx - b.r), Math.round(sy - b.r), Math.round(b.r * 2), Math.round(b.r * 2));
    }
    ctx.globalCompositeOperation = 'source-over';
    if (this.rain && this.level) {
      const fl = this.rainFloor(cam, vw, vh);
      ctx.fillStyle = '#d8e4ff';
      for (const r of this.rain) {
        const sx = r.x - cam.x * r.z, sy = r.y - cam.y * r.z, i = Math.max(0, Math.min(fl.length - 1, Math.floor(sx / 8)));
        if (sy > fl[i]) continue;
        const end = Math.min(sy + r.len, fl[i]), dx = r.vx / r.vy;
        ctx.globalAlpha = r.a;
        for (let y = sy; y < end; y += 2) ctx.fillRect(Math.round(sx + (y - sy) * dx), Math.round(y), 1, 2);
      }
    }
    ctx.restore();
  }
}
