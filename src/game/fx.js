// Transient effects: particles, weapon smears, impact flashes, rings, floating numbers, blood on the
// floor, the chunks a killed enemy bursts into, camera shake, hit-stop, and the air of a biome.
import { TAU, rnd, rndSign, clamp, mixHex } from '../core/util.js';
import { T, isSolidTile, isOneWayTile, F_BACK } from '../world/tiles.js';
import { makeCanvas } from '../render/art.js';
import { textWidth } from '../ui/pixelfont.js';

const MAX_PARTICLES = 900;
const MAX_DECALS = 140;      // drops of blood lying on the floor
const MAX_GIBS = 8;          // enemies in pieces at once (each holds a small canvas)
const GRAVITY = 900;
// a flash or glow on a hit never passes 60% and is gone in six frames, so both fighters stay readable
const FLASH_CAP = { a: 0.6, life: 0.1 };

export class Fx {
  constructor() {
    this.parts = []; this.slashes = []; this.rings = []; this.texts = []; this.flashes = []; this.lights = []; this.beams = [];
    this.trails = []; this.impacts = []; this.time = 0; this.anchors = new Map();
    this.shake = 0; this.shakeX = 0; this.shakeY = 0; this.kickX = 0; this.kickY = 0;
    this.hitstop = 0; this.slowmo = 0; this.slowScale = 1;
    this.screenFlash = 0; this.screenFlashColor = '#ffffff';
    this.zoom = 0;
    this.frame = 0; this.hurt = 0; this.decals = []; this.gibs = []; this.airs = []; this.gibPool = [];
  }
  clear() { this.parts.length = 0; this.slashes.length = 0; this.rings.length = 0; this.texts.length = 0; this.lights.length = 0; this.beams.length = 0; this.trails.length = 0; this.impacts.length = 0; this.anchors.clear(); }

  // ---- camera feel
  addShake(amount) { this.shake = Math.min(14, Math.max(this.shake, amount)); }
  kick(dx, dy) { this.kickX += dx; this.kickY += dy; }
  stop(seconds) { this.hitstop = Math.max(this.hitstop, seconds); }
  slow(seconds, scale = 0.3) { this.slowmo = Math.max(this.slowmo, seconds); this.slowScale = scale; }
  // a full-screen flash: capped at 60 %, and it fades in real frames (see update), so slow-mo can't hold a white screen
  flash(color = '#ffffff', a = 0.5) { this.screenFlash = Math.min(a, FLASH_CAP.a); this.screenFlashColor = color; }
  // taking a hit: a red edge to the view (alpha 0.35 fading over 0.3 s), never a tint over the play
  hurtFlash() { this.hurt = 1; }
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
  // soft dust that swells and fades; vx, vy its drift
  puff(x, y, vx, vy, o = {}) {
    const life = o.life ?? rnd(0.28, 0.4);
    this.part({ x, y, vx, vy, life, max: life, size: o.size ?? 2, grow: o.grow ?? 3, color: o.color ?? '#c4cad4', alpha: o.alpha ?? 0.42, gravity: o.gravity ?? -30, drag: o.drag ?? 4, puff: true });
  }
  // the double jump: two wing-shaped puffs of air (three stages of two frames) and four dust puffs
  airBurst(x, y) {
    this.airs.push({ x, y, born: this.frame });
    for (const s of [-1, 1]) for (const k of [0, 1]) this.puff(x + s * (3 + k * 5), y + 2, s * rnd(50, 90) * (k ? 1.2 : 0.7), rnd(30, 60), { size: 1 + k, grow: 3, color: '#d8e6ec', alpha: 0.38, gravity: -90, life: rnd(0.2, 0.28) });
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
  ring(x, y, o = {}) { this.rings.push({ x, y, r: o.r0 ?? 4, r1: o.r ?? 40, life: o.life ?? 0.3, max: o.life ?? 0.3, color: o.color ?? '#ffffff', width: o.width ?? 2, fill: !!o.fill }); }
  // ---- floating combat text. Everything shown is rounded. Text belongs to whoever it is about
  // (o.target, or the nearest group already showing text) and floats in two lanes over their head:
  // a band of words (BLOCKED, STAGGERED...) right above it and the numbers above that, so the two never
  // overlap. Hits on one target within MERGE seconds add into one running total that pops each time it
  // grows; numbers still showing stack upward. o.channel keeps kinds apart (hit, crit, dot, hurt, heal).
  text(x, y, str, o = {}) {
    const s = typeof str === 'number' ? String(Math.round(str)) : String(str).replace(/\d+\.\d+/g, (m) => String(Math.round(Number(m))));
    const numeric = /^[+-]?\d+$/.test(s), lane = o.lane || (numeric ? 'num' : 'word');
    const target = o.target || (lane === 'word' ? this.nearGroup(x, y) : null);
    const crit = !!o.crit, channel = o.channel || (crit ? 'crit' : s[0] === '+' ? 'gain' : 'hit');
    if (lane === 'num' && numeric && target) {
      const v = parseInt(s, 10);
      for (const t of this.texts) {
        if (t.target !== target || t.lane !== 'num' || t.channel !== channel || this.time - t.last > (MERGE[channel] ?? 0.25) || t.life < 0.2) continue;
        t.value += v; t.str = (t.plus ? '+' : '') + t.value; t.last = this.time; t.pop = 0; t.hits++;
        t.life = t.max;
        return t;
      }
    }
    // the same word again over the same head (a second blocked blow): it pops again rather than doubling
    if (lane === 'word' && target) for (const t of this.texts) if (t.target === target && t.lane === 'word' && t.str === s && t.life > 0.25) { t.pop = 0; t.hits++; t.life = t.max; return t; }
    // size, in view units per font pixel: crits 1.5, ticks of damage over time 0.75, the rest 1
    const big = lane === 'num' ? (crit ? 1.5 : channel === 'dot' ? 0.75 : 1) : 1;
    const max = o.life ?? (lane === 'word' ? 1.0 : crit ? 1.0 : 0.8);
    const t = { x, y, str: s, value: numeric ? parseInt(s, 10) : 0, plus: s[0] === '+', lane, channel, target, crit, u: o.u ?? big, color: o.color ?? '#ffffff',
      ox: lane === 'num' && !crit ? rnd(-6, 6) : 0, rot: crit ? rndSign() * rnd(0.09, 0.14) : 0, born: this.time, last: this.time, pop: 0, hits: 1,
      life: max, max, slot: -1, wx: x, wy: y };
    this.texts.push(t);
    return t;
  }
  // a word said next to someone (a pickup, a boss being stunned) joins the lanes of whoever is there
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
  // Lays the text out: each target's group follows its head; words stack up from just above it,
  // numbers stack up above the words, newest lowest. Groups side by side (two mobs in one swing) are
  // pushed apart so their numbers never print over each other. Positions end up in t.wx / t.wy (world).
  layoutTexts(dt) {
    const groups = new Map(), k = Math.min(1, dt * 14), up = Math.max(k, 0.5);
    for (const t of this.texts) {
      const key = t.target || t;
      let gr = groups.get(key); if (!gr) { gr = { key, words: [], nums: [], solo: !t.target, half: 0, a: null }; groups.set(key, gr); }
      (t.lane === 'word' ? gr.words : gr.nums).push(t);
      // half its width at the top of its pop (numbers swell to 1.6x, words to 1.2x)
      // (the HUD snaps sizes to whole device pixels, which rounds 0.75 up to 1 on a 2x screen)
      gr.half = Math.max(gr.half, (textWidth(t.str) + 2) * Math.max(1, t.u) * (t.lane === 'num' ? 0.8 : 0.6) + Math.abs(t.ox));
    }
    const side = [];
    for (const gr of groups.values()) {
      if (gr.solo) { gr.ax = gr.key.x; gr.ay = gr.key.y; continue; }        // on its own: where it was said
      const e = gr.key, head = e.y - (e.h || 30) - 14;                         // clear of the health bar and pips
      let a = this.anchors.get(e);
      if (!a) { a = { x: e.x, y: head, wordsH: 0, sx: 0 }; this.anchors.set(e, a); }
      if (!e.dead && !e.removed) { a.x += (e.x - a.x) * k; a.y += (head - a.y) * k; }
      gr.a = a; gr.ax = a.x; gr.ay = a.y; gr.want = 0; side.push(gr);
    }
    side.sort((p, q) => p.ax - q.ax);
    for (let pass = 0; pass < 2; pass++) for (let i = 1; i < side.length; i++) {
      const p = side[i - 1], q = side[i];
      if (Math.abs(p.ay - q.ay) > 44) continue;
      const need = p.half + q.half + 4 - ((q.ax + q.want) - (p.ax + p.want));
      if (need > 0) { p.want -= need / 2; q.want += need / 2; }
    }
    for (const gr of side) { const a = gr.a; a.sx += (gr.want - a.sx) * (Math.abs(gr.want) > Math.abs(a.sx) ? up : k); gr.ax += a.sx; }
    for (const gr of groups.values()) {
      // newest first; a group shows at most two words at once
      gr.words.sort((p, q) => q.born - p.born); gr.nums.sort((p, q) => q.born - p.born);
      for (let i = 2; i < gr.words.length; i++) gr.words[i].life = Math.min(gr.words[i].life, 0.12);
      let off = 0;
      for (const t of gr.words) { place(t, off, k, up); off += (FONT_ROW + 2) * t.u + 2; }
      // the numbers clear the words at once when one appears, and settle back down slowly
      let base = off ? off + 3 : 0;
      if (gr.a) { gr.a.wordsH = base > gr.a.wordsH ? base : gr.a.wordsH + (base - gr.a.wordsH) * k; base = gr.a.wordsH; }
      off = 0;
      for (const t of gr.nums) { place(t, off, k, up); off += (FONT_ROW + 2) * t.u * (t.crit ? 1.15 : 1) + 2; }
      for (const t of gr.words) { t.wx = gr.ax; t.wy = gr.ay - t.slot - rise(t, this.time, 5); }
      for (const t of gr.nums) { t.wx = gr.ax + t.ox; t.wy = gr.ay - base - t.slot - rise(t, this.time, 14); }
    }
    for (const e of this.anchors.keys()) if (!groups.has(e)) this.anchors.delete(e);
  }
  light(x, y, o = {}) { const life = Math.min(FLASH_CAP.life, o.life ?? 0.1); this.lights.push({ x, y, r: o.r ?? 60, color: o.color ?? '#ffffff', life, max: life, a: Math.min(FLASH_CAP.a, o.a ?? 1) }); }
  beam(o) { this.beams.push({ life: o.life ?? 0.2, max: o.life ?? 0.2, width: 2, color: '#ffffff', ...o }); }

  // ---- a killed enemy bursts apart: drawn once (its own draw()) into a small canvas, cut into 6-12
  // pieces that fly with spin and gravity, bounce once and fade by 0.6 s
  gib(e, g) {
    const sc = e.scale || 1, W = Math.min(256, Math.ceil(Math.max(48, e.w * 3.2) * sc)), H = Math.min(256, Math.ceil((e.h * 1.7 + 24) * sc));
    const x0 = Math.round(e.x - W / 2), y0 = Math.round(e.y - H + 10);
    // the scratch canvas is read back once to find the pieces that hold something
    if (!this.scratch || this.scratch.width < W || this.scratch.height < H) { this.scratch = makeCanvas(Math.max(W, 160), Math.max(H, 160)); this.sctx = this.scratch.getContext('2d', { willReadFrequently: true }); }
    const sx = this.sctx;
    sx.setTransform(1, 0, 0, 1, 0, 0); sx.clearRect(0, 0, W, H); sx.imageSmoothingEnabled = false;
    sx.translate(-x0, -y0);
    e.snap = true; try { e.draw(sx, g); } finally { e.snap = false; }
    sx.setTransform(1, 0, 0, 1, 0, 0);
    const D = sx.getImageData(0, 0, W, H).data;
    let bx0 = W, by0 = H, bx1 = -1, by1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (D[(y * W + x) * 4 + 3] > 40) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
    if (bx1 < 0) return;
    // a canvas from the pool (the oldest burst gives its own up when they are all in use)
    if (this.gibs.length >= MAX_GIBS) this.gibPool.push(this.gibs.shift());
    let G = null;
    for (let i = 0; i < this.gibPool.length; i++) if (this.gibPool[i].cv.width >= W && this.gibPool[i].cv.height >= H) { G = this.gibPool.splice(i, 1)[0]; break; }
    if (!G) { const s = Math.max(W, H, 96); G = { cv: makeCanvas(s, s), wcv: makeCanvas(s, s) }; }
    const c = G.cv.getContext('2d'), w = G.wcv.getContext('2d');
    c.clearRect(0, 0, G.cv.width, G.cv.height); c.drawImage(this.scratch, 0, 0, W, H, 0, 0, W, H);
    w.globalCompositeOperation = 'source-over'; w.clearRect(0, 0, G.wcv.width, G.wcv.height); w.drawImage(G.cv, 0, 0);
    w.globalCompositeOperation = 'source-in'; w.fillStyle = '#ffffff'; w.fillRect(0, 0, W, H); w.globalCompositeOperation = 'source-over';
    // a grid over what was drawn: 2-3 across, 3-4 down, empty cells left out
    const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1, big = e.def.boss || e.elite;
    const cols = bw > 26 || big ? 3 : 2, rows = bh > 40 || big ? 4 : 3, cw = Math.ceil(bw / cols), ch = Math.ceil(bh / rows);
    const mx = x0 + bx0 + bw / 2, my = y0 + by0 + bh / 2, dir = Math.sign(e.vx) || -e.facing || 1;
    G.chunks = []; G.t = 0;
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
      const csx = bx0 + q * cw, csy = by0 + r * ch, csw = Math.min(cw, bx1 + 1 - csx), csh = Math.min(ch, by1 + 1 - csy);
      let n = 0;
      for (let y = csy; y < csy + csh; y += 2) for (let x = csx; x < csx + csw; x += 2) if (D[(y * W + x) * 4 + 3] > 40) n++;
      if (n < 4) continue;
      const cx = x0 + csx + csw / 2, cy = y0 + csy + csh / 2, ux = (cx - mx) / (bw / 2 || 1), uy = (cy - my) / (bh / 2 || 1);
      const p = big ? 1.25 : 1;
      G.chunks.push({ sx: csx, sy: csy, sw: csw, sh: csh, x: cx, y: cy, vx: (ux * rnd(80, 150) + dir * rnd(40, 140)) * p, vy: (-rnd(110, 230) + uy * 70) * p,
        rot: 0, spin: rnd(6, 15) * (Math.random() < 0.5 ? -1 : 1), t: 0, bounced: false, rest: false, bleed: rnd(0, 0.05) });
    }
    if (!G.chunks.length) { this.gibPool.push(G); return; }
    G.blood = e.def.blood || '#9de8d8';
    this.gibs.push(G);
    // the shock of it: a white ring and one of its blood, a burst of streaks
    this.ring(mx, my, { r: big ? 60 : 32, r0: 6, color: '#ffffff', life: 0.18, width: 3 });
    this.ring(mx, my, { r: big ? 80 : 44, r0: 10, color: G.blood, life: 0.26, width: 2 });
    this.sparks(mx, my, -Math.PI / 2, big ? 12 : 8, G.blood, { spread: 4, speed: 1.1 });
  }

  update(dt, level) {
    this.time += dt;
    this.frame++;
    // a new level: what lay on the old floor goes
    if (level !== this.level) { this.level = level; this.decals.length = 0; this.gibPool.push(...this.gibs); this.gibs.length = 0; this.airs.length = 0; }
    if (this.shake > 0) {
      this.shakeX = rndSign() * Math.random() * this.shake; this.shakeY = rndSign() * Math.random() * this.shake;
      // x0.8 a frame, so a 2 px shake is gone in a handful of frames
      this.shake = Math.max(0, this.shake * Math.pow(0.8, dt * 60) - dt * 3);
    } else { this.shakeX = 0; this.shakeY = 0; }
    this.kickX *= Math.pow(0.0005, dt); this.kickY *= Math.pow(0.0005, dt);
    if (this.screenFlash > 0) this.screenFlash = Math.max(0, this.screenFlash - 3.2 / 60);
    if (this.hurt > 0) this.hurt = Math.max(0, this.hurt - dt / 0.3);
    if (this.zoom > 0) this.zoom = Math.max(0, this.zoom - dt * 0.25);
    const ps = this.parts;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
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
    age(this.rings); age(this.beams); age(this.impacts); age(this.decals);
    // smears play out in real frames, at half pace through a hit-stop (so the arc hangs in the freeze without
    // hiding the one struck) and untouched by slow motion; flashes of light run in real frames, six at most
    age(this.slashes, this.hitstop > 0 ? 0.5 / 60 : 1 / 60); age(this.lights, 1 / 60);
    for (let i = this.airs.length - 1; i >= 0; i--) if (this.frame - this.airs[i].born > 8) this.airs.splice(i, 1);
    // the pieces of the killed: spin, fall, bounce once off the floor, then lie still and fade
    for (let i = this.gibs.length - 1; i >= 0; i--) {
      const G = this.gibs[i];
      G.t += dt;
      if (G.t > 0.62) { this.gibPool.push(this.gibs.splice(i, 1)[0]); continue; }
      for (const c of G.chunks) {
        c.t += dt;
        if (c.rest) continue;
        c.vy += GRAVITY * dt; c.vx *= Math.max(0, 1 - 0.8 * dt);
        const hh = c.sh / 2, nx = c.x + c.vx * dt, ny = c.y + c.vy * dt;
        if (level && isSolidTile(level.tileAtPx(nx + Math.sign(c.vx) * c.sw * 0.4, c.y))) c.vx *= -0.4;
        const foot = ny + hh * 0.7, tile = level ? level.tileAtPx(c.x, foot) : 0;
        if (c.vy > 0 && (isSolidTile(tile) || (isOneWayTile(tile) && Math.floor((c.y + hh * 0.7) / T) < Math.floor(foot / T)))) {
          const top = Math.floor(foot / T) * T;
          c.y = top - hh * 0.7;
          if (!c.bounced) { c.bounced = true; c.vy = -c.vy * 0.35; c.vx *= 0.6; c.spin *= 0.5; }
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

// merge windows (s) per kind of number: damage over time ticks into one slowly growing total
const MERGE = { hit: 0.25, crit: 0.25, dot: 0.7, hurt: 0.25, heal: 0.4, block: 0.25, gain: 0.4 };
const FONT_ROW = 9;     // the display face's capital height, in font pixels (ui/pixelfont.js)
// slot: how far up the lane a text sits; it slides there rather than jumping
function place(t, off, k, up) { t.slot = t.slot < 0 ? off : t.slot + (off - t.slot) * (off > t.slot ? up : k); }
// numbers leap up and settle in the first 0.3 s, then drift
function rise(t, now, h) { const a = now - t.born, q = Math.min(1, a / 0.3); return h * (1 - (1 - q) * (1 - q)) + Math.min(8, Math.max(0, a - 0.3) * 9); }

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
