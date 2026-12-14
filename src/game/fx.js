// Transient effects: particles, slash arcs, blade trails, impact flashes, rings, floating numbers,
// camera shake, hit-stop.
import { TAU, rnd, rndSign, clamp } from '../core/util.js';
import { T, isSolidTile } from '../world/tiles.js';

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

// Ambient motes drifting through the view (dust, embers, spores, feathers).
export class Ambience {
  constructor(kind, color) { this.kind = kind; this.color = color; this.p = []; }
  update(dt, cam, vw, vh) {
    const want = this.kind === 'embers' ? 46 : this.kind === 'feathers' ? 14 : 34;
    while (this.p.length < want) this.p.push(this.spawn(cam, vw, vh, true));
    for (const m of this.p) {
      m.t += dt;
      m.x += (m.vx + Math.sin(m.t * m.f) * m.sway) * dt; m.y += m.vy * dt;
      const sx = m.x - cam.x * m.z, sy = m.y - cam.y * m.z;
      if (sx < -20 || sx > vw + 20 || sy < -20 || sy > vh + 20) Object.assign(m, this.spawn(cam, vw, vh, false));
    }
  }
  spawn(cam, vw, vh, anywhere) {
    const z = rnd(0.6, 1.15);
    const k = this.kind;
    const m = { z, t: rnd(0, 10), f: rnd(0.5, 2), sway: rnd(4, 14), size: rnd(0.8, 2), a: rnd(0.15, 0.6) };
    m.vx = k === 'feathers' ? rnd(-26, -8) : rnd(-6, 6);
    m.vy = k === 'embers' ? rnd(-34, -10) : k === 'spores' ? rnd(-8, 4) : k === 'feathers' ? rnd(8, 22) : rnd(-3, 8);
    let sx = rnd(0, vw), sy = rnd(0, vh);
    if (!anywhere) {
      if (m.vy < -6) sy = vh + 10; else if (m.vy > 6) sy = -10; else sx = m.vx > 0 ? -10 : vw + 10;
    }
    m.x = sx + cam.x * z; m.y = sy + cam.y * z;
    return m;
  }
}
