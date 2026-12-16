// Standing water: the pools (F_LIQUID cells) and the decor pass's puddles (floor hollows and thin films
// on long floors in the drains). Each is drawn so it cannot be mistaken for moss or a stain: a murky body
// in the biome's deep colour leaning to its liquid colour, the band just above it mirrored into it at
// about a third (each row nudged by a pixel on a slow sine, so it ripples), four drifting surface layers
// (alpha 0.6 falling off, 0.15 px a frame, a 4 px wobble), a bright 1-px surface line and glints that
// come and go along it. A pool is laid on its own canvas and the rock in front is cut out of it, so it
// fills its basin to the rock's own edge; a puddle lies over the floor's lit lip, hiding it, so the floor
// under it reads wet rather than grassy. Only a picture: collision is the level's.
import { T, F_LIQUID } from '../world/tiles.js';
import { CHUNK } from '../world/level.js';
import { mixHex, hexToRgb, hash2 } from '../core/util.js';
import { makeCanvas } from './art.js';

const CPX = CHUNK * T;
// the mirrored band: rows of it under the surface, at most, and its strength at the surface
const REFLECT_ROWS = 14, REFLECT_A = 0.35;
// the drifting layers: count, the first one's alpha, px a frame, wobble px
const LAYERS = 4, LAYER_A = 0.6, DRIFT = 0.15, WOBBLE = 4;

const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export class Water {
  constructor(level, pal, puddles) {
    this.level = level; this.puddles = puddles || [];
    const liq = pal.liquid || '#3fae5a', deep = pal.deep || '#0a0c12';
    this.c = {
      top: hexToRgb(mixHex(deep, liq, 0.2)), bot: hexToRgb(mixHex(mixHex(deep, '#000000', 0.3), liq, 0.1)),
      layer: hexToRgb(mixHex(deep, liq, 0.55)), lite: hexToRgb(mixHex(liq, '#ffffff', 0.35)),
      line: hexToRgb(mixHex(liq, '#ffffff', 0.7)), glint: hexToRgb(mixHex(liq, '#ffffff', 0.85)),
    };
    this.has = this.puddles.length > 0 || level.flags.some((f) => f & F_LIQUID);
  }

  // the surface runs in view: pools by the row their top cells are on, puddles as the decor placed them
  runs(ox, oy, vw, vh) {
    const L = this.level, out = [];
    const cx0 = Math.max(0, Math.floor(ox / T) - 1), cx1 = Math.min(L.w - 1, Math.floor((ox + vw) / T) + 1);
    const cy0 = Math.max(0, Math.floor(oy / T)), cy1 = Math.min(L.h - 1, Math.floor((oy + vh) / T) + 1);
    for (let cy = cy0; cy <= cy1; cy++) {
      let a = -1;
      for (let cx = cx0; cx <= cx1 + 1; cx++) {
        const top = cx <= cx1 && (L.flag(cx, cy) & F_LIQUID) && !(L.flag(cx, cy - 1) & F_LIQUID);
        if (top && a < 0) a = cx;
        if (!top && a >= 0) {
          // the body: down the columns to the bottom of the pool
          let deep = 1;
          while (cy + deep < L.h && deep < 12 && (L.flag(a, cy + deep) & F_LIQUID)) deep++;
          out.push({ x0: a * T - ox, x1: cx * T - ox, top: cy * T + 6 - oy, bot: (cy + deep) * T - oy, wx: a * T, pool: true, ph: (a * 7 + cy * 13) % 6.28 });
          a = -1;
        }
      }
    }
    for (const q of this.puddles) {
      const x0 = q.x0 * T - ox, x1 = (q.x1 + 1) * T - ox, fy = q.y * T - oy;
      if (x1 < -4 || x0 > vw + 4 || fy - q.depth > vh || fy + 6 < 0) continue;
      out.push({ x0, x1, top: fy - q.depth, bot: fy + 4, wx: q.x0 * T, flat: !!q.flat, depth: q.depth, ph: q.ph });
    }
    return out;
  }

  draw(ctx, terrain, ox, oy, vw, vh, time) {
    if (!this.has) return;
    const runs = this.runs(ox, oy, vw, vh);
    if (!runs.length) return;
    const cw = ctx.canvas.width, ch = ctx.canvas.height;
    if (!this.cv || this.cv.width !== cw || this.cv.height !== ch) { this.cv = makeCanvas(cw, ch); this.rc = makeCanvas(cw, REFLECT_ROWS + 2); }
    const w = this.cv.getContext('2d'), rc = this.rc.getContext('2d'), C = this.c, tick = time * 60, L = this.level;
    w.setTransform(1, 0, 0, 1, 0, 0); w.globalCompositeOperation = 'source-over'; w.globalAlpha = 1; w.clearRect(0, 0, cw, ch);
    // the pools' deeper cells: the murk below the top row
    {
      const cx0 = Math.max(0, Math.floor(ox / T)), cx1 = Math.min(L.w - 1, Math.floor((ox + vw) / T));
      const cy0 = Math.max(0, Math.floor(oy / T)), cy1 = Math.min(L.h - 1, Math.floor((oy + vh) / T));
      w.fillStyle = rgba(C.bot, 0.78);
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        if ((L.flag(cx, cy) & F_LIQUID) && (L.flag(cx, cy - 1) & F_LIQUID)) w.fillRect(cx * T - ox, cy * T - oy, T, T);
      }
    }
    const lay = (r) => {
      const x0 = Math.round(r.x0), x1 = Math.round(r.x1), top = Math.round(r.top), n = x1 - x0;
      if (n <= 0) return;
      // how deep the film is at each column: a thin film on a flat floor thins out to nothing at its ends
      const lift = (i) => {
        if (!r.flat) return 0;
        const e = Math.min(i, n - 1 - i);
        return e >= 8 ? 0 : Math.round((1 - Math.sqrt(e / 8)) * r.depth);
      };
      // the body, from the surface down (a pool's top row; a puddle to the floor)
      const bot = r.pool ? top + T - 6 : Math.round(r.bot);
      const g = w.createLinearGradient(0, top, 0, bot);
      g.addColorStop(0, rgba(C.top, r.pool ? 0.7 : 0.84)); g.addColorStop(1, rgba(C.bot, r.pool ? 0.85 : 0.92));
      w.fillStyle = g;
      if (r.flat) for (let i = 0; i < n; i += 2) { const l = lift(i); w.fillRect(x0 + i, top + l, 2, bot - top - l); }
      else w.fillRect(x0, top, n, bot - top);
      // the band above, mirrored into the water
      const R = Math.min(REFLECT_ROWS, r.pool ? REFLECT_ROWS : r.depth + 4), sx0 = Math.max(0, x0), sx1 = Math.min(cw, x1);
      if (sx1 > sx0 && top - R >= 0) {
        rc.globalCompositeOperation = 'copy';
        rc.drawImage(ctx.canvas, sx0, top - R, sx1 - sx0, R, 0, 0, sx1 - sx0, R);
        rc.globalCompositeOperation = 'source-over';
        for (let k = 0; k < R; k++) {
          const off = Math.round(Math.sin(time * 2.6 + (r.wx + k * 9) * 0.05 + k * 0.9 + r.ph));
          w.globalAlpha = REFLECT_A * (1 - k / (R + 2));
          w.drawImage(this.rc, 0, R - 1 - k, sx1 - sx0, 1, sx0 + off, top + 1 + k, sx1 - sx0, 1);
        }
        w.globalAlpha = 1;
      }
      // the drifting surface layers
      for (let k = 0; k < LAYERS; k++) {
        const scroll = -DRIFT * tick * (1 + k * 0.35), wob = Math.sin(time * (0.9 + k * 0.4) + k * 1.7 + r.ph) * WOBBLE;
        w.fillStyle = rgba(k === 0 ? C.lite : C.layer, 1);
        for (let i = 0; i < n; i += 2) {
          const end = Math.min(i, n - i), fade = r.pool ? 1 : Math.min(1, end / 6);
          const wx = r.wx + i + scroll + wob;
          // broken into dashes that drift with it, so the surface shimmers rather than reads as a stripe
          if (Math.sin(wx * (0.11 + k * 0.04) + k * 2.1) < -0.15) continue;
          const h = k * (r.pool ? 1.5 : 1.1) + Math.sin(wx * (0.09 + k * 0.03) + k) * (r.pool ? 1.6 : 1.1);
          w.globalAlpha = LAYER_A / (1 + k * 0.6) * fade;
          w.fillRect(x0 + i, Math.round(top + 1 + lift(i) + Math.max(0, h)), 2, k === 0 ? 1 : 2);
        }
      }
      // the surface line and the glints along it
      w.globalAlpha = 0.9; w.fillStyle = rgba(C.line, 1);
      if (r.flat) for (let i = 0; i < n; i += 2) w.fillRect(x0 + i, top + lift(i), 2, 1);
      else w.fillRect(x0, top, n, 1);
      w.fillStyle = rgba(C.glint, 1);
      for (let c = 0; c * 8 < n; c++) {
        const h = hash2(Math.floor((r.wx + c * 8) / 8), 1, 917), tw = Math.sin(time * (1.3 + h * 2.2) + h * 40);
        if (tw < 0.55) continue;
        const gx = x0 + c * 8 + Math.floor(hash2(c, r.wx, 918) * 6), gy = top + (h < 0.5 ? 0 : 2) + lift(gx - x0);
        w.globalAlpha = Math.min(1, (tw - 0.55) / 0.3);
        w.fillRect(gx, gy, h < 0.3 ? 3 : 2, 1);
        if (tw > 0.92) w.fillRect(gx + 1, gy - 1, 1, 1);
      }
      w.globalAlpha = 1;
    };
    for (const r of runs) if (r.pool) lay(r);
    // the rock in front cuts a pool off at its own edge (a puddle lies over the floor's lip instead)
    if (terrain && runs.some((r) => r.pool)) {
      w.globalCompositeOperation = 'destination-out';
      const c0 = Math.max(0, Math.floor(ox / CPX)), c1 = Math.floor((ox + vw) / CPX), r0 = Math.max(0, Math.floor(oy / CPX)), r1 = Math.floor((oy + vh) / CPX);
      for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
        const k = terrain.chunks.get(cx + ',' + cy);
        if (k && k.front) w.drawImage(k.front, cx * CPX - ox, cy * CPX - oy);
      }
      w.globalCompositeOperation = 'source-over';
    }
    for (const r of runs) if (!r.pool) lay(r);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.cv, 0, 0);
    ctx.restore();
  }
}
