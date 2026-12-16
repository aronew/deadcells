// Daylight through the back wall's windows, the way the rooms of the games this one learns from are lit:
// the glass glows (the window piece's own shape, brightest at its middle), a soft halo spreads on the wall
// around it, and a few slanted shafts of light fall from it across the room with dust turning in them.
// The decor pass also puts a steady light at each window, so the light map lights the wall and floor.
// The glow goes on right after the back wall is lit; the shafts go over the actors and under the rock in
// front, which cuts them off where they meet it. Everything is added ('lighter'), in the level's shaft colour.
import { T } from '../world/tiles.js';
import { hash2, rgba, hexToRgb } from '../core/util.js';
import { art, makeCanvas } from './art.js';

const SHAFT = {
  angle: 0.42,          // from straight down, radians; the sun is on one side of a whole level
  length: [170, 260],   // px
  alpha: 0.12,          // at the window, fading to nothing at the end
  beams: 3,
  motes: 7,
};
// where the windows are the room's light (visuals.windows: the belfry, the bellframe, the scriptorium):
// god rays, longer, brighter and broader
const GOD = { ...SHAFT, length: [230, 360], alpha: 0.2, beams: 4, motes: 11 };

export class WindowLight {
  constructor(level, pal, terrain, bg) {
    const D = level.decor;
    this.level = level; this.terrain = terrain; this.bg = bg;
    // the holes in the back wall show the backdrop as it was drawn, before the light map
    if (bg && terrain.hasHoles) bg.wantSnap = true;
    this.items = D ? D.wallJunk.filter((w) => w.kind === 'window' || w.kind === 'bars') : [];
    this.col = pal.shaft || pal.haze || '#c8dcff';
    this.slant = (level.seed & 1) ? 1 : -1;
    this.glows = new Map();
    this.S = ((level.biomeDef && level.biomeDef.visuals) || {}).windows ? GOD : SHAFT;
  }

  // the window's light: where it is painted as pale glass or as a dark opening onto the day (not its stone
  // frame or its bars), brightest at its middle
  glow(kind) {
    let c = this.glows.get(kind);
    if (c !== undefined) return c;
    const key = this.terrain.wallKey(kind), im = key && art(key);
    c = null;
    if (im) {
      const w = im.width, h = im.height;
      c = makeCanvas(w, h);
      const x = c.getContext('2d');
      x.drawImage(im, 0, 0);
      const src = x.getImageData(0, 0, w, h), d = src.data, [r, g, b] = hexToRgb(this.col);
      const ss = (e0, e1, v) => { const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
      for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
        const o = (y * w + xx) * 4;
        const L = (0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]) / 255;
        const open = Math.max(ss(0.42, 0.66, L), ss(0.1, 0.05, L));
        const dx = (xx - w / 2) / (w / 2), dy = (y - h * 0.45) / (h / 2), mid = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) * 0.85);
        d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = Math.round(255 * open * (0.35 + 0.65 * mid) * (d[o + 3] / 255));
      }
      x.putImageData(src, 0, 0);
    }
    this.glows.set(kind, c);
    return c;
  }

  visible(ox, oy, vw, vh, m) {
    const out = [];
    for (const w of this.items) {
      if (w.x < ox - m || w.x > ox + vw + m || w.y < oy - m || w.y > oy + vh + m) continue;
      if (this.level.hiddenAtPx && this.level.hiddenAtPx(w.x, w.y)) continue;
      out.push(w);
    }
    return out;
  }

  // the vista through the holes in the back wall, then the glass and the halo on the wall, after the back wall is lit
  drawGlass(ctx, ox, oy, vw, vh, t) {
    this.terrain.drawHoles(ctx, ox, oy, vw, vh, this.bg);
    const list = this.visible(ox, oy, vw, vh, 80);
    if (!list.length) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const w of list) {
      const sx = w.x - ox, sy = w.y - oy, S = w.size * T, pulse = 1 + Math.sin(t * 0.7 + w.seed) * 0.08;
      const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, S * 1.15);
      halo.addColorStop(0, rgba(this.col, 0.16 * pulse)); halo.addColorStop(1, rgba(this.col, 0));
      ctx.globalAlpha = 1; ctx.fillStyle = halo; ctx.fillRect(sx - S * 1.2, sy - S * 1.2, S * 2.4, S * 2.4);
      const g = this.glow(w.kind);
      if (g) { ctx.globalAlpha = 0.85 * pulse; ctx.drawImage(g, Math.round(sx - g.width / 2), Math.round(sy - g.height / 2)); }
    }
    ctx.restore();
  }

  // the shafts and the dust in them, over the actors
  drawShafts(ctx, ox, oy, vw, vh, t) {
    const SHAFT = this.S;
    const list = this.visible(ox, oy, vw, vh, SHAFT.length[1] + 40);
    if (!list.length) return;
    const dx = Math.sin(SHAFT.angle) * this.slant, dy = Math.cos(SHAFT.angle);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const w of list) {
      const S = w.size * T, ww = S * (SHAFT === GOD ? 0.75 : 0.5), sx = w.x - ox, top = w.y - oy - S * 0.2;
      for (let k = 0; k < SHAFT.beams; k++) {
        const h = (j) => hash2(w.seed, k, 301 + j);
        const off = (h(0) - 0.5) * ww * 0.7, bw = ww * (0.25 + h(1) * 0.3), L = SHAFT.length[0] + h(2) * (SHAFT.length[1] - SHAFT.length[0]);
        // each beam breathes on its own, slowly
        const a = SHAFT.alpha * (0.55 + 0.45 * Math.sin(t * (0.35 + h(3) * 0.3) + h(4) * 6.28));
        const x0 = sx + off, x1 = x0 + dx * L, y1 = top + dy * L, spread = bw * 0.45;
        const g = ctx.createLinearGradient(x0, top, x1, y1);
        g.addColorStop(0, rgba(this.col, a)); g.addColorStop(0.6, rgba(this.col, a * 0.4)); g.addColorStop(1, rgba(this.col, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x0 - bw / 2, top); ctx.lineTo(x0 + bw / 2, top);
        ctx.lineTo(x1 + bw / 2 + spread, y1); ctx.lineTo(x1 - bw / 2 - spread, y1);
        ctx.closePath(); ctx.fill();
      }
      // dust: specks drifting down each shaft, brightest in its middle stretch
      ctx.fillStyle = this.col;
      for (let k = 0; k < SHAFT.motes; k++) {
        const h = (j) => hash2(w.seed, k, 401 + j);
        const u = (h(0) + t * (0.015 + h(1) * 0.02)) % 1, L = SHAFT.length[0] * 0.9;
        const across = (h(2) - 0.5) * ww * 0.8 + Math.sin(t * 0.8 + h(3) * 6.28) * 3;
        ctx.globalAlpha = 0.55 * Math.sin(Math.PI * u) * (0.6 + 0.4 * Math.sin(t * 3 + k));
        ctx.fillRect(Math.round(sx + across + dx * L * u), Math.round(top + dy * L * u), 1, 1);
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}
