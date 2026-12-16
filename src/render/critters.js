// Harmless ambient life, placed by the decor pass (src/world/decor.js) to the kit's rules: rats on indoor
// floors, crows on outdoor ones, and bat nests in big open air. Each is a small hand-made pixel sprite in
// three tones of its own material with a dark outline (never a flat black blot): a rat sniffs on a
// two-frame idle, trots, and stretches out low when it bolts; a crow pecks on two frames and flaps off.
// They shy away from the hero and never touch the game.
import { T } from '../world/tiles.js';
import { clamp, hash2 } from '../core/util.js';
import { makeCanvas } from './art.js';

const TAU = Math.PI * 2;

// Sprites face right; o is the outline, d/m/h the shadow, lit and highlight tones, the rest accents.
const PAL = {
  rat: { o: '#17121a', d: '#4e3e42', m: '#76615a', h: '#a48a78', p: '#d0908c', t: '#8e6e68', e: '#fff0d0' },
  crow: { o: '#0b0b14', d: '#232838', m: '#363e56', h: '#64709a', b: '#a89a7a', e: '#f0e6c0', l: '#5a5a66' },
  bat: { o: '#100c18', d: '#33284a', m: '#54426e', h: '#7c6898', e: '#ff8a6a' },
};
// [palette, anchor x, rows]: the anchor is the sprite column over the critter's x; its feet are the last row.
const ART = {
  ratIdleA: ['rat', 6, ['........oo..', '...oooooppo.', '..ohhhhhmmeo', '.ommmmmmmmmpo', 'tooddddddoo..', 't..oo...oo...']],
  ratIdleB: ['rat', 6, ['............', '...ooooooo..', '..ohhhhhmpo.', '.ommmmmmmmeo', 'tooddddddmmpo', 't..oo...oo...']],
  ratRunA: ['rat', 6, ['.........oo.', '...oooooopp.o', '..ohhhhhhmmeo', 'tommmmmmmmmmpo', '.tooddddddoo.', '...o.o...o.o.']],
  ratRunB: ['rat', 6, ['.........oo.', '...oooooopp.o', '..ohhhhhhmmeo', 'tommmmmmmmmmpo', '.tooddddddoo.', '....oo....oo.']],
  ratFleeA: ['rat', 7, ['...........oo..', '....oooooooppoo', 'ttoohhhhhhhhmmeo', '...ommmmmmmmmmpo', '....ooddddddoo..', '..oo.........oo.']],
  ratFleeB: ['rat', 7, ['...........oo..', '....oooooooppoo', 'ttoohhhhhhhhmmeo', '...ommmmmmmmmmpo', '....ooddddddoo..', '.......oo..oo...']],
  crowStand: ['crow', 5, ['......ooo..', '.....ohmeo.', '.....ommmbbo', '..oooommoo..', '.ohhhmmmmo..', 'oommmmmmdo..', 'o.oddddoo...', '...ol.lo....', '...l..l.....']],
  crowPeck: ['crow', 5, ['...........', '...........', '...oooo....', '.ohhhmmoooo.', 'oommmmmmhmeo', 'o.oddddmmmbbo', '...oddooo...', '...ol.lo....', '...l..l.....']],
  crowUp: ['crow', 6, ['ooo......ooo', 'ohhoo..oohho', '.ommhooohmmo', '..odmmmmmeboo', '...oddddmmo..', '....oooooo...']],
  crowDown: ['crow', 6, ['............', '....oooooo...', '..oohhmmmmeoo', '.ommmmmmmmbbo', 'ohmddooodmmho', 'ooo......ooo.']],
  batUp: ['bat', 4, ['oo.....oo', 'ohoo.oohho', '.ommoemmo.', '..oommoo..', '....oo....']],
  batDown: ['bat', 4, ['...o.o...', '..oohoo..', '.ohmemmho.', 'ommoddommo', 'oo.....oo.']],
};
const sprites = new Map();
function sprite(name, dir) {
  const k = name + (dir < 0 ? '<' : '>');
  let s = sprites.get(k);
  if (s) return s;
  const [pal, ax, rows] = ART[name], P = PAL[pal];
  const w = Math.max(...rows.map((r) => r.length)), h = rows.length;
  const cv = makeCanvas(w, h), x = cv.getContext('2d');
  for (let y = 0; y < h; y++) for (let i = 0; i < rows[y].length; i++) {
    const c = P[rows[y][i]];
    if (!c) continue;
    x.fillStyle = c; x.fillRect(dir < 0 ? w - 1 - i : i, y, 1, 1);
  }
  s = { cv, w, h, ax: dir < 0 ? w - 1 - ax : ax };
  sprites.set(k, s);
  return s;
}
function put(ctx, name, dir, x, y) {
  const s = sprite(name, dir);
  ctx.drawImage(s.cv, Math.round(x) - s.ax, Math.round(y) - s.h);
}

export class Critters {
  constructor(decor) {
    const C = decor ? decor.critters : { rats: [], crows: [], nests: [] };
    this.rats = C.rats.map((r) => ({ ...r, vx: 0, t: hash2(r.seed, 1, 3) * 10, wait: hash2(r.seed, 2, 3) * 3, dir: hash2(r.seed, 3, 3) < 0.5 ? -1 : 1, gone: false }));
    this.crows = C.crows.map((c) => ({ ...c, vx: 0, vy: 0, fly: false, t: hash2(c.seed, 1, 5) * 10, peck: 0, dir: hash2(c.seed, 2, 5) < 0.5 ? -1 : 1, hop: 0, gone: false }));
    this.bats = [];
    for (const n of C.nests) for (let i = 0; i < n.n; i++) {
      const a = hash2(n.seed, i, 7) * TAU, r = 20 + hash2(n.seed, i, 8) * 60;
      this.bats.push({ nest: n, a, r, sp: (0.6 + hash2(n.seed, i, 9) * 0.9) * (hash2(n.seed, i, 10) < 0.5 ? -1 : 1), y: (hash2(n.seed, i, 11) - 0.5) * 50, x: n.x + Math.cos(a) * r, yy: n.y, t: i, scare: 0 });
    }
  }

  update(dt, hero, cam, vw, vh) {
    const near = (o, m) => o.x > cam.x - m && o.x < cam.x + vw + m && o.y > cam.y - m && o.y < cam.y + vh + m;
    for (const r of this.rats) {
      if (r.gone || !near(r, 200)) continue;
      r.t += dt;
      const dx = r.x - hero.x, close = Math.abs(dx) < 70 && Math.abs(r.y - hero.y) < 40;
      if (close) { r.dir = Math.sign(dx) || 1; r.vx = r.dir * 150; r.wait = 0; }
      else if (r.wait > 0) { r.wait -= dt; r.vx = 0; if (r.wait <= 0) { r.dir = Math.random() < 0.5 ? -1 : 1; r.run = 0.4 + Math.random() * 1.2; } }
      else { r.run = (r.run ?? 1) - dt; r.vx = r.dir * 60; if (r.run <= 0) r.wait = 0.6 + Math.random() * 2.5; }
      r.x += r.vx * dt;
      // at the end of its floor it turns, or slips away into a crack when it is running from him
      if (r.x < r.x0 || r.x > r.x1) { if (close) r.gone = true; r.x = clamp(r.x, r.x0, r.x1); r.dir = -r.dir; }
    }
    for (const c of this.crows) {
      if (c.gone || !near(c, 260)) continue;
      c.t += dt;
      if (!c.fly) {
        if (Math.abs(c.x - hero.x) < 90 && Math.abs(c.y - hero.y) < 70) {
          c.fly = true; c.vx = (Math.sign(c.x - hero.x) || 1) * (90 + Math.random() * 80); c.vy = -(120 + Math.random() * 90); c.dir = Math.sign(c.vx);
        } else {
          c.peck = Math.max(0, c.peck - dt);
          if (Math.random() < dt * 0.5) c.peck = 0.25;
          if (Math.random() < dt * 0.3) { c.hop = 0.18; c.dir = Math.random() < 0.5 ? -1 : 1; }
          if (c.hop > 0) { c.hop -= dt; c.x = clamp(c.x + c.dir * 40 * dt, c.x0 + 4, c.x1 - 4); }
        }
      } else {
        c.vy -= 30 * dt; c.x += c.vx * dt; c.y += c.vy * dt;
        if (c.y < cam.y - 80 || c.x < cam.x - 120 || c.x > cam.x + vw + 120) c.gone = true;
      }
    }
    for (const b of this.bats) {
      const n = b.nest;
      if (!near(n, 300)) continue;
      b.t += dt;
      const d = Math.hypot(n.x - hero.x, n.y - hero.y);
      b.scare = clamp(b.scare + (d < 5 * T ? dt * 2 : -dt * 0.4), 0, 1);
      b.a += b.sp * dt * (1 + b.scare * 1.8);
      const r = b.r * (1 + b.scare * 1.4);
      b.x = n.x + Math.cos(b.a) * r;
      b.yy = n.y + b.y * (1 + b.scare) + Math.sin(b.a * 2 + b.t) * 10;
    }
  }

  draw(ctx, t, x0, y0, x1, y1) {
    const vis = (x, y) => x > x0 && x < x1 && y > y0 && y < y1;
    for (const r of this.rats) {
      if (r.gone || !vis(r.x, r.y)) continue;
      const fast = Math.abs(r.vx) > 100, step = Math.floor(r.t * (fast ? 18 : 12)) & 1;
      // at rest it lifts its nose and sniffs in little bursts
      const sniff = (Math.floor(r.t * 7) & 1) && ((Math.floor(r.t * 0.9) + (r.seed | 0)) & 1);
      const name = !r.vx ? (sniff ? 'ratIdleB' : 'ratIdleA') : fast ? (step ? 'ratFleeB' : 'ratFleeA') : (step ? 'ratRunB' : 'ratRunA');
      put(ctx, name, r.dir, r.x, r.y);
    }
    for (const c of this.crows) {
      if (c.gone || !vis(c.x, c.y)) continue;
      if (!c.fly) put(ctx, c.peck > 0 && (Math.floor(c.peck * 14) & 1) ? 'crowPeck' : 'crowStand', c.dir, c.x, c.y);
      else put(ctx, Math.sin(c.t * 22) > 0 ? 'crowUp' : 'crowDown', c.dir, c.x, c.y + 3);
    }
    for (const b of this.bats) {
      if (!vis(b.x, b.yy)) continue;
      put(ctx, Math.sin(b.t * 18 + b.a) > 0 ? 'batUp' : 'batDown', 1, b.x, b.yy + 3);
    }
  }
}
