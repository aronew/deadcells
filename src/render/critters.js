// Harmless ambient life, placed by the decor pass (src/world/decor.js) to the kit's rules: rats on indoor
// floors, crows on outdoor ones, and bat nests in big open air. All of them are black silhouettes; they
// shy away from the hero and never touch the game.
import { T } from '../world/tiles.js';
import { clamp, hash2 } from '../core/util.js';

const TAU = Math.PI * 2;
const R = (ctx, x, y, w, h) => ctx.fillRect(Math.round(x), Math.round(y), w, h);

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
    ctx.fillStyle = '#000';
    const vis = (x, y) => x > x0 && x < x1 && y > y0 && y < y1;
    for (const r of this.rats) {
      if (r.gone || !vis(r.x, r.y)) continue;
      const x = r.x, y = r.y, f = r.dir, step = r.vx ? (Math.floor(r.t * 14) & 1) : 0;
      R(ctx, x - 4, y - 4, 8, 3); R(ctx, x + f * 4 - (f < 0 ? 3 : 0), y - 4, 3, 2); R(ctx, x + f * 6 - (f < 0 ? 1 : 0), y - 3, 1, 1);
      R(ctx, x - 3 + step, y - 1, 1, 1); R(ctx, x + 2 - step, y - 1, 1, 1);
      // the tail
      R(ctx, x - f * 5 - (f > 0 ? 3 : 0), y - 3, 3, 1); R(ctx, x - f * 8 - (f > 0 ? 2 : 0), y - 2, 2, 1);
    }
    for (const c of this.crows) {
      if (c.gone || !vis(c.x, c.y)) continue;
      const x = c.x, y = c.y, f = c.dir;
      if (!c.fly) {
        const dip = c.peck > 0 ? 2 : 0;
        R(ctx, x - 3, y - 7, 6, 4); R(ctx, x + f * 2 - 1, y - 9 + dip, 3, 3); R(ctx, x + f * 4 - (f < 0 ? 1 : 0), y - 8 + dip, 2, 1);
        R(ctx, x - f * 4 - 1, y - 6, 2, 2); R(ctx, x - 1, y - 3, 1, 3); R(ctx, x + 1, y - 3, 1, 3);
      } else {
        const up = Math.sin(c.t * 22) > 0;
        R(ctx, x - 2, y - 2, 5, 3); R(ctx, x + f * 3 - (f < 0 ? 1 : 0), y - 3, 2, 2);
        if (up) { R(ctx, x - 6, y - 5, 4, 2); R(ctx, x + 2, y - 5, 4, 2); } else { R(ctx, x - 6, y, 4, 2); R(ctx, x + 2, y, 4, 2); }
      }
    }
    for (const b of this.bats) {
      if (!vis(b.x, b.yy)) continue;
      const up = Math.sin(b.t * 18 + b.a) > 0, x = b.x, y = b.yy;
      R(ctx, x - 1, y - 1, 2, 2);
      if (up) { R(ctx, x - 4, y - 3, 3, 1); R(ctx, x + 1, y - 3, 3, 1); } else { R(ctx, x - 4, y, 3, 1); R(ctx, x + 1, y, 3, 1); }
    }
  }
}
