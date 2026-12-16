// Transient effects: particles, slash arcs, blade trails, impact flashes, rings, floating numbers,
// camera shake, hit-stop.
import { TAU, rnd, rndSign, clamp } from '../core/util.js';
import { T, isSolidTile, F_BACK } from '../world/tiles.js';

const MAX_PARTICLES = 900;

export class Fx {
  constructor() {
    this.parts = []; this.slashes = []; this.rings = []; this.texts = []; this.flashes = []; this.lights = []; this.beams = [];
    this.trails = []; this.impacts = []; this.time = 0;
    this.shake = 0; this.shakeX = 0; this.shakeY = 0; this.kickX = 0; this.kickY = 0;
    this.hitstop = 0; this.slowmo = 0; this.slowScale = 1;
    this.screenFlash = 0; this.screenFlashColor = '#ffffff';
    this.zoom = 0;
  }
  clear() { this.parts.length = 0; this.slashes.length = 0; this.rings.length = 0; this.texts.length = 0; this.lights.length = 0; this.beams.length = 0; this.trails.length = 0; this.impacts.length = 0; }

  // ---- camera feel
  addShake(amount) { this.shake = Math.min(14, Math.max(this.shake, amount)); }
  kick(dx, dy) { this.kickX += dx; this.kickY += dy; }
  stop(seconds) { this.hitstop = Math.max(this.hitstop, seconds); }
  slow(seconds, scale = 0.3) { this.slowmo = Math.max(this.slowmo, seconds); this.slowScale = scale; }
  flash(color = '#ffffff', a = 0.5) { this.screenFlash = a; this.screenFlashColor = color; }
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
  sparks(x, y, dir, n = 8, color = '#ffe9a8') { this.burst(x, y, n, { color, speed: 240, spread: 1.5, dir, life: 0.25, size: 1.6, gravity: 300, drag: 3, glow: true }); }
  blood(x, y, dir, n = 8, color = '#9de8d8') { this.burst(x, y, n, { color, speed: 190, spread: 1.3, dir, life: 0.55, size: 2.2, gravity: 900, drag: 1.2, collide: true }); }
  dust(x, y, n = 5, dir = -Math.PI / 2, color = '#8a93a8') { this.burst(x, y, n, { color, speed: 50, spread: 2.4, dir, life: 0.4, size: 2.6, gravity: -40, drag: 3 }); }
  embers(x, y, n = 6, color = '#ffb060') { this.burst(x, y, n, { color, speed: 70, spread: TAU, life: 0.7, size: 1.6, gravity: -160, drag: 1.5, glow: true }); }
  debris(x, y, n = 10, color = '#2a3142') { this.burst(x, y, n, { color, speed: 200, spread: TAU, life: 0.8, size: 3.2, gravity: 1100, drag: 0.6, collide: true, shrink: false }); }
  slash(o) { this.slashes.push({ life: o.life ?? 0.14, max: o.life ?? 0.14, ...o }); }
  // A ribbon along the edge of a blade: the swing adds the blade's angle every tick (sample), the
  // ribbon is drawn between the samples and each one fades `fade` seconds after it was laid down.
  // Angles are relative to `follow` (plus `oy`), so the trail travels with the one swinging.
  trail(o) { const t = { samples: [], open: true, fade: 0.12, w: 12, ...o }; this.trails.push(t); return t; }
  sample(t, a) { if (t && t.open) { t.samples.push({ a, t: this.time }); if (t.samples.length > 40) t.samples.shift(); } }
  // The flash where a blow lands: a bright cut along `ang` (the way the blade was moving) and a star.
  impact(x, y, o = {}) { this.impacts.push({ x, y, ang: o.ang ?? 0, life: o.life ?? 0.13, max: o.life ?? 0.13, size: o.size ?? 1, color: o.color ?? '#9fd8ff', crit: !!o.crit, spin: rnd(-0.25, 0.25) }); }
  ring(x, y, o = {}) { this.rings.push({ x, y, r: o.r0 ?? 4, r1: o.r ?? 40, life: o.life ?? 0.3, max: o.life ?? 0.3, color: o.color ?? '#ffffff', width: o.width ?? 2, fill: !!o.fill }); }
  text(x, y, str, o = {}) {
    this.texts.push({ x: x + rnd(-6, 6), y, vx: rnd(-14, 14), vy: o.vy ?? -64, str: String(str), life: o.life ?? 0.75, max: o.life ?? 0.75, color: o.color ?? '#ffffff', size: o.size ?? 9, crit: !!o.crit, hold: o.hold ?? 0 });
  }
  light(x, y, o = {}) { this.lights.push({ x, y, r: o.r ?? 60, color: o.color ?? '#ffffff', life: o.life ?? 0.15, max: o.life ?? 0.15, a: o.a ?? 1 }); }
  beam(o) { this.beams.push({ life: o.life ?? 0.2, max: o.life ?? 0.2, width: 2, color: '#ffffff', ...o }); }

  update(dt, level) {
    this.time += dt;
    if (this.shake > 0) {
      this.shakeX = rndSign() * Math.random() * this.shake; this.shakeY = rndSign() * Math.random() * this.shake;
      this.shake = Math.max(0, this.shake - dt * 26 - this.shake * dt * 5);
    } else { this.shakeX = 0; this.shakeY = 0; }
    this.kickX *= Math.pow(0.0005, dt); this.kickY *= Math.pow(0.0005, dt);
    if (this.screenFlash > 0) this.screenFlash = Math.max(0, this.screenFlash - dt * 3.2);
    if (this.zoom > 0) this.zoom = Math.max(0, this.zoom - dt * 0.25);
    const ps = this.parts;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.life -= dt;
      if (p.life <= 0) { ps[i] = ps[ps.length - 1]; ps.pop(); continue; }
      p.vy += p.gravity * dt;
      const d = Math.max(0, 1 - p.drag * dt); p.vx *= d; p.vy *= d;
      const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt;
      if (p.collide && level && isSolidTile(level.tileAtPx(nx, ny))) {
        if (!isSolidTile(level.tileAtPx(nx, p.y))) { p.vy *= -0.3; p.vx *= 0.6; p.x = nx; }
        else { p.vx *= -0.4; }
        if (Math.abs(p.vy) < 30) { p.vy = 0; p.gravity = 0; p.vx = 0; }
      } else { p.x = nx; p.y = ny; }
    }
    const age = (arr) => { for (let i = arr.length - 1; i >= 0; i--) { arr[i].life -= dt; if (arr[i].life <= 0) arr.splice(i, 1); } };
    age(this.slashes); age(this.rings); age(this.lights); age(this.beams); age(this.impacts);
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const t = this.trails[i], S = t.samples;
      while (S.length && this.time - S[0].t > t.fade) S.shift();
      if (!t.open && !S.length) this.trails.splice(i, 1);
      else if (t.open && this.time - (t.born ??= this.time) > 2) t.open = false;      // never left hanging
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      if (t.life <= 0) { this.texts.splice(i, 1); continue; }
      t.x += t.vx * dt; t.y += t.vy * dt; t.vy += 150 * dt; t.vx *= 0.96;
    }
  }
}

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
