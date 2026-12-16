// The foreground: the near plane between the camera and the play. The games this one learns from use it
// to frame a shot, never to cover one: rubble heaped along the bottom edge, chains and roots hanging in
// from above it, now and then a column passing by. Here every piece is anchored to the view rather than
// to the room, so no cut edge ever shows:
//   - bottom pieces (rocks, rubble, grass) have their top 16-56 px above the view's bottom and run at
//     least 24 px below it; at most two at a time, each kept to the outer quarter of the view on its side
//     (one that slides toward the middle sinks out of sight as it goes);
//   - hanging pieces run at least 24 px above the view's top and come down only where there is a ceiling
//     to hang from;
//   - columns and girders: at most one on screen, never within 4 cells of anything the hero can use.
// They slide past faster than the play (the kit's scroll factors: 1.0125-1.05 for hanging pieces and
// columns, 1.08-1.24 for the rubble along the bottom). Every frame a mask of what must stay in view is
// built in screen space: the band over each floor (3 cells up to 1 cell down), doors, ladder tops, the
// things the hero can use (waystones, pickups, shops, chests). A piece that would cover any of it sinks
// out of the way (or, a column, fades out); one that overlaps an actor (its box and 8 px) fades to 35%
// over 6 frames. The shapes are laid out in units of two game pixels (their sizes and strokes read as
// nearer than the play), but rasterised on the game's own pixel grid and placed on whole game pixels, so
// curves and slants step one pixel at a time like everything else on screen: base #0b0d14 with a
// low-frequency mottle up to ~7% lighter, and a 1-px rim on the edge that faces the nearest lamp, in its
// colour at 60%.
import { T, isSolidTile, isDrawnSolid, isOneWayTile, F_SECRET } from '../world/tiles.js';
import { hash2, mixHex, hexToRgb, clamp } from '../core/util.js';
import { makeCanvas } from './art.js';
import { K } from '../world/decor.js';

const NEAR = [1.0125, 1.05];    // hanging pieces, girders and columns
const ROCK = [1.08, 1.24];      // rubble along the bottom
const BAND_K = 1.1;             // the low band along the bottom edge out on the Gallows Walk
const LIFT = [16, 56];          // how far a bottom piece's top stands above the view's bottom (px)
const UNDER = 28;               // how far every piece runs past the edge it is anchored to (>= 24 px)
const ZONE = 0.25;              // bottom pieces keep to the outer quarter of the view on each side
const FADE = 0.35, FADE_STEP = (1 - FADE) / 6;   // over an actor: down to 35% in 6 frames
const MARGIN = 36;              // pieces start to move out of the way this far (px) before they would cover
export const FG_BASE = '#0b0d14';
const S = 2;                    // the shapes' unit: one of their units is two game pixels (see Bits)

// what each kit puts on the near plane
const FG_KIT = {
  hall: { bottom: ['rocks', 'rubble', 'rocks'], top: ['chain', 'roots', 'cage', 'chain'], column: ['pillar'] },
  nave: { bottom: ['rubble', 'rocks'], top: ['banner', 'chain', 'cage', 'banner'], column: ['pillar'] },
  works: { bottom: ['rocks', 'rubble', 'rocks'], top: ['roots', 'chain', 'vines'], column: ['pipe'] },
  forge: { bottom: ['rubble', 'rocks'], top: ['chain', 'hook', 'chain', 'cage'], column: ['girder', 'pipe'] },
  ruins: { bottom: ['grass', 'rocks', 'grass'], top: ['vines', 'banner', 'roots'], column: null },
};
// biomes whose bottom edge is a continuous low band (the value anchor out on the walls in the storm)
const BAND = { gallows: true };

// ---------------------------------------------------------------- a 1-bit canvas to paint shapes on
// Shapes are described in units of `s` pixels (sizes, positions, strokes) but rasterised per pixel, so a
// slant or a curve steps one real pixel at a time. w and h are the real size; get, set and the drawing
// calls take units; px reads a real pixel.
export class Bits {
  constructor(w, h, s = 1) { this.s = s; this.w = Math.max(1, Math.ceil(w * s)); this.h = Math.max(1, Math.ceil(h * s)); this.a = new Uint8Array(this.w * this.h); }
  px(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.a[y * this.w + x] : 0; }
  get(x, y) { return this.px(Math.floor(x * this.s), Math.floor(y * this.s)); }
  set(x, y, v = 1) { this.fill(Math.floor(x) * this.s, Math.floor(y) * this.s, this.s, this.s, v); }
  // a rectangle in real pixels
  fill(x, y, w, h, v = 1) {
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h));
    for (let j = y0; j < y1; j++) this.a.fill(v, j * this.w + x0, Math.max(j * this.w + x0, j * this.w + x1));
  }
  rect(x, y, w, h, v = 1) { const s = this.s; this.fill(x * s, y * s, w * s, h * s, v); }
  // a filled polygon, by real pixel centres
  poly(pts, v = 1) {
    const s = this.s;
    let y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { y0 = Math.min(y0, p[1] * s); y1 = Math.max(y1, p[1] * s); }
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(this.h - 1, Math.ceil(y1)); y++) {
      const cy = y + 0.5, xs = [];
      for (let i = 0, n = pts.length; i < n; i++) {
        const ax = pts[i][0] * s, ay = pts[i][1] * s, bx = pts[(i + 1) % n][0] * s, by = pts[(i + 1) % n][1] * s;
        if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) xs.push(ax + (cy - ay) / (by - ay) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.round(xs[k])); x < Math.min(this.w, Math.round(xs[k + 1])); x++) this.a[y * this.w + x] = v;
    }
  }
  disc(cx, cy, rx, ry = rx, v = 1) {
    const s = this.s; cx *= s; cy *= s; rx *= s; ry *= s;
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(this.h - 1, Math.ceil(cy + ry)); y++) for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(this.w - 1, Math.ceil(cx + rx)); x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) this.a[y * this.w + x] = v;
    }
  }
  // a line of thickness t from (x0, y0) to (x1, y1), tapering to t1 at its end
  line(x0, y0, x1, y1, t = 1, t1 = t, v = 1) {
    const s = this.s, n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2 * s));
    for (let i = 0; i <= n; i++) {
      const u = i / n, x = (x0 + (x1 - x0) * u) * s, y = (y0 + (y1 - y0) * u) * s, w = Math.max(1, (t + (t1 - t) * u) * s);
      if (w <= 1.01) this.fill(Math.floor(x), Math.floor(y), 1, 1, v); else this.fill(x - w / 2, y - w / 2, w, w, v);
    }
  }
  // everything under the top of each column filled down to the bottom (a heap has no holes)
  fillDown(x0 = 0, x1 = this.w / this.s) {
    for (let x = Math.round(x0 * this.s); x < Math.min(this.w, Math.round(x1 * this.s)); x++) { let y = 0; while (y < this.h && !this.a[y * this.w + x]) y++; for (; y < this.h; y++) this.a[y * this.w + x] = 1; }
  }
}

// value noise for the mottle inside a piece, 0..1
function mottle(x, y, seed, period) {
  const fx = x / period, fy = y / period, xi = Math.floor(fx), yi = Math.floor(fy), tx = fx - xi, ty = fy - yi;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

// The body of a piece: its pixels in the base colour, mottled by a slow noise in three steps up to ~7%
// lighter (light marks, `lit`, take a fourth); and its rim masks, one per direction a lamp may lie in.
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
export function paintBits(bits, seed, { base = FG_BASE, lit = null, period = 7, steps = [0, 9, 18], fadeDown = 0 } = {}) {
  const w = bits.w, h = bits.h, c = makeCanvas(w, h), x = c.getContext('2d'), img = x.createImageData(w, h), d = img.data;
  const B = hexToRgb(base);
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
    const v = bits.a[y * w + i]; if (!v) continue;
    const n = mottle(i, y, seed, period) * 0.75 + mottle(i, y, seed + 7, period * 0.45) * 0.25;
    let k = n < 0.42 ? 0 : n < 0.66 ? 1 : 2;
    if (fadeDown && y > h - fadeDown) k = Math.max(0, k - 1);
    const add = v === 2 && lit !== false ? 26 : steps[k], o = (y * w + i) * 4;
    d[o] = Math.min(255, B[0] + add); d[o + 1] = Math.min(255, B[1] + add); d[o + 2] = Math.min(255, B[2] + add * 1.1); d[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const rims = DIRS.map(([dx, dy]) => {
    const r = makeCanvas(w, h), rx = r.getContext('2d'), ri = rx.createImageData(w, h), rd = ri.data;
    let any = false;
    for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
      if (!bits.a[y * w + i]) continue;
      const out = !bits.px(i + dx, y + dy) || (dx && dy && (!bits.px(i + dx, y) || !bits.px(i, y + dy)));
      // only where the piece is thicker than one of its units: a chain or a blade stays a silhouette
      if (!out || !bits.px(i - dx * bits.s, y - dy * bits.s)) continue;
      const o = (y * w + i) * 4; rd[o] = rd[o + 1] = rd[o + 2] = 255; rd[o + 3] = 255; any = true;
    }
    rx.putImageData(ri, 0, 0);
    return any ? r : null;
  });
  return { body: c, rims, w, h };
}

// ---------------------------------------------------------------- the shapes (in units of S game pixels)
const SHAPES = {
  // a heap of broken stone: lumpy boulders shouldered together, tapering at both ends
  rocks(h, W, H, top) {
    const b = new Bits(W, H, S), nb = 3 + Math.floor(h(1) * 3);
    for (let k = 0; k < nb; k++) {
      const t = (k + 0.5) / nb, mid = 1 - Math.abs(t - 0.5) * 1.5, r = (H - top) * 0.2 + W * 0.17 * (0.55 + mid * 0.6) * (0.75 + h(10 + k) * 0.45);
      const cx = W * (0.1 + t * 0.8) + (h(20 + k) - 0.5) * W * 0.08, cy = top + r * 0.95 + (1 - mid) * (H - top) * 0.25;
      const pts = [];
      for (let i = 0, m = 8; i < m; i++) { const a = (i / m) * Math.PI * 2 + h(40 + k) * 0.8, rr = r * (0.8 + h(50 + k * 9 + i) * 0.3); pts.push([cx + Math.cos(a) * rr * 1.2, cy + Math.sin(a) * rr]); }
      b.poly(pts);
    }
    b.fillDown(Math.floor(W * 0.08), Math.ceil(W * 0.92));
    // a squared block knocked onto the heap, and grit
    if (h(3) < 0.6) { const bw = 5 + h(4) * 6, bx = W * (0.3 + h(5) * 0.4); let y = 0; while (y < H && !b.get(Math.round(bx), y)) y++; b.poly(rot(bx, y - 1, bw, 4 + h(6) * 3, (h(7) - 0.5) * 0.8)); }
    for (let k = 0; k < 6; k++) { const gx = Math.round(W * (0.1 + h(60 + k) * 0.8)); let y = 0; while (y < H && !b.get(gx, y)) y++; if (y < H) b.set(gx + (h(70 + k) < 0.5 ? -1 : 1), y - 1); }
    return b;
  },
  // dressed stone fallen out of a wall: blocks at angles, a column drum, pebbles, on a low bed
  rubble(h, W, H, top, edge) {
    const b = new Bits(W, H, S), bed = top + (edge - top) * 0.45;
    b.poly([[W * 0.04, H], [W * 0.18, bed + 2], [W * 0.5, bed - 2], [W * 0.82, bed + 1], [W * 0.96, H]]);
    const n = 3 + Math.floor(h(1) * 2);
    for (let k = 0; k < n; k++) {
      const bw = 7 + h(10 + k) * 9, bh = 5 + h(11 + k) * 5, bx = W * (0.15 + (k + h(12 + k) * 0.6) / n * 0.7);
      let y = 0; while (y < H && !b.get(Math.round(bx), y)) y++;
      b.poly(rot(bx, Math.max(top + bh / 2, y - bh * 0.35), bw, bh, (h(13 + k) - 0.5) * 0.9));
    }
    if (h(2) < 0.7) { const dx = W * (0.25 + h(3) * 0.5); let y = 0; while (y < H && !b.get(Math.round(dx), y)) y++; b.rect(dx - 6, y - 7, 12, 8); for (const fx of [-4, -1, 2]) b.rect(dx + fx, y - 7, 1, 8, 2); }
    for (let k = 0; k < 5; k++) { const px = W * (0.08 + h(30 + k) * 0.84); let y = 0; while (y < H && !b.get(Math.round(px), y)) y++; b.disc(px, y - 0.5, 1.5 + h(31 + k), 1.2); }
    b.fillDown(1, W - 1);
    return b;
  },
  // a tuft of grass and reeds on a mound: a wispy edge against the light
  grass(h, W, H, top, edge) {
    const b = new Bits(W, H, S), bed = top + (edge - top) * 0.5;
    b.poly([[0, H], [W * 0.12, bed + 3], [W * 0.5, bed - 1], [W * 0.88, bed + 3], [W, H]]);
    b.fillDown();
    for (let k = 0, n = 14 + Math.floor(h(1) * 10); k < n; k++) {
      const bx = W * (0.1 + h(10 + k) * 0.8), mid = 1 - Math.abs(bx / W - 0.5) * 1.6, len = (bed - top) * (0.45 + 0.55 * mid) * (0.6 + h(11 + k) * 0.5) + 3, lean = (h(12 + k) - 0.5) * 7;
      b.line(bx, bed + 2, bx + lean, bed + 2 - len, 2, 0.6);
      if (h(13 + k) < 0.18) b.disc(bx + lean, bed + 1 - len, 1, 2.2);
    }
    return b;
  },
  // broken fence posts, a sagging rail, grass and a stake: the Gallows Walk's bottom band
  fence(h, W, H, top, edge) {
    const b = new Bits(W, H, S), bed = top + (edge - top) * 0.5;
    b.poly([[0, H], [W * 0.1, bed + 1], [W * 0.5, bed - 1], [W * 0.9, bed + 1], [W, H]]);
    b.fillDown();
    const posts = [];
    for (let k = 0, n = 2 + Math.floor(h(1) * 2); k < n; k++) {
      const px = W * (0.18 + (k + h(10 + k) * 0.5) / n * 0.64), ph = (bed - top) * (0.7 + h(11 + k) * 0.3) + 2, pw = 3 + (h(12 + k) < 0.5 ? 1 : 0);
      b.rect(px, bed - ph, pw, ph + 2);
      // the top cut at a slant
      for (let i = 0; i < pw; i++) for (let j = 0; j < 2; j++) if ((h(13 + k) < 0.5 ? i : pw - 1 - i) > j) b.set(Math.round(px) + i, Math.round(bed - ph) + j, 0);
      posts.push([px + pw / 2, bed - ph]);
    }
    for (let k = 0; k + 1 < posts.length; k++) if (h(20 + k) < 0.75) {
      const [ax, ay] = posts[k], [bx, by] = posts[k + 1], y = Math.max(ay, by) + 3;
      b.line(ax, y, (ax + bx) / 2, y + 2, 2); b.line((ax + bx) / 2, y + 2, bx, y + (h(21 + k) < 0.5 ? 1 : 5), 2);
    }
    for (let k = 0, n = 10 + Math.floor(h(2) * 8); k < n; k++) {
      const gx = W * h(30 + k), len = 3 + h(31 + k) * (bed - top) * 0.5, lean = (h(32 + k) - 0.5) * 5;
      b.line(gx, bed + 2, gx + lean, bed + 2 - len, 1.6, 0.6);
    }
    return b;
  },

  // ---- hanging in from above the view (row 0 is above the screen's top edge)
  chain(h, W, H) {
    const b = new Bits(W, H, S), cx = Math.floor(W / 2), end = H - 6;
    for (let y = 0, k = 0; y < end; y += 5, k++) {
      if (k & 1) b.rect(cx, y, 1, 6);
      else { b.rect(cx - 2, y + 1, 1, 4); b.rect(cx + 2, y + 1, 1, 4); b.rect(cx - 1, y, 3, 1); b.rect(cx - 1, y + 5, 3, 1); }
    }
    if (h(5) < 0.5) {
      // a hook: down, round the bend, up to its point
      b.rect(cx, end - 1, 1, 4); b.rect(cx - 1, end + 2, 2, 1);
      for (const [x, y] of [[-2, 3], [-3, 4], [-3, 5], [-2, 6], [-1, 6], [0, 6], [1, 5], [2, 4], [2, 3], [-2, 4], [-2, 5], [1, 4]]) b.set(cx + x, end + y);
    } else { b.disc(cx + 0.5, end + 3, 2.5, 3); b.rect(cx, end - 1, 1, 2); }
    return b;
  },
  hook(h, W, H) {
    const b = SHAPES.chain(h, W, H - 6), out = new Bits(W, H, S), cx = Math.floor(W / 2);
    out.a.set(b.a.subarray(0, Math.min(b.a.length, out.a.length)));
    const y = H - 12;
    out.rect(cx - 1, y - 2, 3, 4);
    out.line(cx, y + 2, cx, y + 7, 2); out.line(cx, y + 8, cx - 4, y + 9, 2); out.line(cx - 4, y + 9, cx - 5, y + 5, 2); out.set(cx - 5, y + 4);
    return out;
  },
  cage(h, W, H) {
    const b = new Bits(W, H, S), cx = Math.floor(W / 2), ch = Math.min(18, H - 10), top = H - ch - 1, cw = Math.min(W - 2, 12);
    for (let y = 0, k = 0; y < top - 2; y += 5, k++) { if (k & 1) b.rect(cx, y, 1, 6); else { b.rect(cx - 1, y, 3, 1); b.rect(cx - 1, y + 5, 3, 1); b.rect(cx - 2, y + 1, 1, 4); b.rect(cx + 2, y + 1, 1, 4); } }
    b.disc(cx + 0.5, top + 1, cw / 2, 3);
    b.rect(cx - cw / 2, top + 1, cw + 1, 2);
    for (let x = Math.round(cx - cw / 2); x <= Math.round(cx + cw / 2); x += 3) b.rect(x, top + 2, 1, ch - 2);
    b.rect(cx - cw / 2 - 1, top + ch - 1, cw + 3, 2);
    b.rect(cx - cw / 2, top + ch * 0.55, cw + 1, 1);
    return b;
  },
  roots(h, W, H) {
    const b = new Bits(W, H, S), band = 12;
    b.poly([[0, 0], [W, 0], [W, band - 3 + h(1) * 3], [W * 0.7, band + 1], [W * 0.35, band - 1 + h(2) * 3], [0, band - 2]]);
    for (let k = 0, n = 4 + Math.floor(h(3) * 4); k < n; k++) {
      // each strand wanders down with a little momentum, thinning as it goes
      let x = W * (0.12 + h(10 + k) * 0.76), y = band - 2, vx = 0;
      const len = (H - band - 2) * (0.35 + h(11 + k) * 0.65);
      for (let s = 0; s < len; s++) {
        vx = clamp(vx + (h(20 + k * 31 + s) - 0.5) * 0.5, -0.7, 0.7);
        const nx = x + vx, t = s < len * 0.3 ? 2 : 1;
        b.line(x, y, nx, y + 1, t); x = nx; y += 1;
        if (h(40 + k * 17 + s) < 0.035 && s < len * 0.7) { const d = h(41 + k + s) < 0.5 ? -1 : 1; for (let j = 1; j < 5; j++) b.set(Math.round(x + d * j * 0.8), Math.round(y + j)); }
      }
    }
    return b;
  },
  vines(h, W, H) {
    const b = new Bits(W, H, S);
    b.rect(0, 0, W, 9);
    for (let k = 0, n = 3 + Math.floor(h(3) * 3); k < n; k++) {
      let x = W * (0.12 + h(10 + k) * 0.76), y = 8;
      const len = (H - 12) * (0.4 + h(11 + k) * 0.6);
      for (let s = 0; s < len; s += 2) {
        const nx = x + Math.sin(s * 0.25 + k * 2) * 0.9, ny = y + 2;
        b.line(x, y, nx, ny, 1.2); x = nx; y = ny;
        if (s % 6 === 4) { const d = (s / 6) & 1 ? 1 : -1; b.poly([[x, y], [x + d * 4, y - 1], [x + d * 5, y + 1.5], [x + d * 1.5, y + 2]]); }
      }
    }
    return b;
  },
  banner(h, W, H) {
    const b = new Bits(W, H, S), rod = H - Math.round(20 + h(1) * 12) - 6;
    for (const fx of [0.2, 0.8]) b.line(W * 0.5, 0, W * fx, rod, 1);
    b.rect(1, rod, W - 2, 2); b.rect(0, rod - 1, 2, 4); b.rect(W - 2, rod - 1, 2, 4);
    const x0 = 3, x1 = W - 3, bot = H - 2;
    // the cloth, cut into tatters along its bottom
    const pts = [[x0, rod + 2], [x1, rod + 2]];
    for (let i = 0, n = 6; i <= n; i++) { const x = x1 - (x1 - x0) * (i / n), y = bot - (i & 1 ? 4 + h(10 + i) * 6 : h(20 + i) * 3) - (i === 0 || i === n ? 3 : 0); pts.push([x, y]); }
    b.poly(pts);
    for (let k = 0; k < 2; k++) if (h(30 + k) < 0.7) b.disc(x0 + 3 + h(31 + k) * (x1 - x0 - 6), rod + 7 + h(32 + k) * (bot - rod - 16), 1.2 + h(33 + k), 1.5, 0);
    return b;
  },
  // ---- columns, full height
  pillar(h, W, H) {
    const b = new Bits(W, H, S), sw = W - 4;
    b.rect(2, 0, sw, H);
    for (const fx of [0.25, 0.5, 0.75]) b.rect(2 + Math.round(sw * fx), 0, 1, H, 2);
    // a ring round the shaft, and a drum knocked a little out of line
    const ry = Math.round(H * (0.25 + h(1) * 0.5)); b.rect(0, ry, W, 3); b.rect(0, ry, W, 1, 2);
    if (h(2) < 0.5) { const dy = Math.round(H * (0.15 + h(3) * 0.7)); b.rect(2, dy, sw, 1, 0); b.rect(1, dy + 1, sw + 1, 1); }
    return b;
  },
  // an iron girder standing on end: flanges down both sides, a web with lightening holes and rivets
  girder(h, W, H) {
    const b = new Bits(W, H, S);
    b.rect(0, 0, 3, H); b.rect(W - 3, 0, 3, H); b.rect(3, 0, W - 6, H);
    for (let y = 8 + Math.floor(h(1) * 12); y < H - 4; y += 22) { b.disc(W / 2, y, (W - 8) / 2, 6, 0); b.set(1, y - 8, 2); b.set(W - 2, y - 8, 2); b.set(1, y + 3, 2); b.set(W - 2, y + 3, 2); }
    b.rect(1, 0, 1, H, 2);
    return b;
  },
  pipe(h, W, H) {
    const b = new Bits(W, H, S), sw = W - 4;
    b.rect(2, 0, sw, H);
    b.rect(2 + Math.round(sw * 0.28), 0, 1, H, 2);
    for (let y = Math.floor(h(1) * 30) + 10; y < H; y += 46 + Math.floor(h(2) * 20)) { b.rect(0, y, W, 3); b.set(1, y + 1, 2); b.set(W - 2, y + 1, 2); }
    if (h(3) < 0.6) { const vy = Math.round(H * (0.3 + h(4) * 0.4)), vx = h(5) < 0.5 ? -4 : W + 3; b.rect(Math.min(vx, W), vy - 1, 4, 3); b.disc(vx, vy, 3.5, 3.5); b.disc(vx, vy, 2, 2, 0); b.rect(vx - 0.5, vy - 3, 1, 7); }
    return b;
  },
};
function rot(cx, cy, w, h, a) {
  const c = Math.cos(a), s = Math.sin(a), out = [];
  for (const [x, y] of [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) out.push([cx + x * c - y * s, cy + x * s + y * c]);
  return out;
}

// ---------------------------------------------------------------- the near plane
export class Foreground {
  constructor(level, pal) {
    this.level = level; this.pal = pal;
    const kit = FG_KIT[level.outdoor ? 'ruins' : pal.kit] || FG_KIT.hall, id = (level.biomeDef && level.biomeDef.id) || level.biome;
    this.kit = kit;
    this.frame = 0;
    this.rects = []; this.soft = []; this.actors = []; this.uses = [];
    this.scratch = makeCanvas(8, 8);
    this.place(level, kit, !!BAND[id]);
    // the treasure rooms (decor pass): nothing hangs or stands in front of the chest
    this.quiet = (level.decor && level.decor.treasure) || [];
    // doors and ladder tops, from the decor pass's cell flags, as world rects
    this.fixed = [];
    const D = level.decor;
    if (D) for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
      const v = D.flags[y * level.w + x];
      if (v & K.Door) this.fixed.push([x * T, y * T, T, T]);
      if (v & K.LadderTop) this.fixed.push([x * T, (y - 1) * T, T, 2 * T]);
    }
  }

  // The tracks of pieces along the level, spaced so a screen holds at most one of each kind per side.
  place(L, kit, band) {
    const seed = (L.seed & 4095) + 7, W = L.pxW;
    const pick = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))];
    const h = (i, k) => hash2(i, k, seed);
    this.bottom = []; this.top = []; this.columns = []; this.band = [];
    // (at least 300 px apart on screen, so each outer quarter holds one at a time)
    for (let x = -200 + h(0, 1) * 200, i = 0; x < W + 400; x += 285 + h(i, 2) * 60, i++) {
      this.bottom.push({ role: 'bottom', kind: pick(kit.bottom, h(i, 3)), k: ROCK[0] + h(i, 4) * (ROCK[1] - ROCK[0]), wx: x, lift: LIFT[0] + h(i, 5) * (LIFT[1] - LIFT[0]), w: 72 + h(i, 6) * 50, seed: (i * 131 + seed) & 4095, a: 1, sink: 0, flip: h(i, 7) < 0.5 });
    }
    // the nearer rocks go over the farther ones
    this.bottom.sort((a, b) => a.k - b.k);
    for (let x = h(0, 11) * 300, i = 0; x < W + 400; x += 280 + h(i, 12) * 200, i++) {
      const kind = pick(kit.top, h(i, 14));
      const len = kind === 'banner' ? 60 + h(i, 15) * 40 : kind === 'cage' ? 70 + h(i, 15) * 60 : 40 + h(i, 15) * 90;
      const w = kind === 'banner' ? 30 + h(i, 16) * 12 : kind === 'roots' || kind === 'vines' ? 40 + h(i, 16) * 40 : kind === 'cage' ? 30 : 14;
      this.top.push({ role: 'top', kind, k: NEAR[0] + h(i, 17) * (NEAR[1] - NEAR[0]), wx: x, len, w, seed: (i * 71 + seed + 3) & 4095, a: 1, lift: 0, flip: h(i, 18) < 0.5 });
    }
    if (kit.column) for (let x = 400 + h(0, 21) * 400, i = 0; x < W + 400; x += 760 + h(i, 22) * 420, i++) {
      const kind = pick(kit.column, h(i, 25));
      this.columns.push({ role: 'column', kind, k: NEAR[0] + h(i, 23) * (NEAR[1] - NEAR[0]), wx: x, w: kind === 'pipe' ? 26 + h(i, 24) * 8 : kind === 'girder' ? 30 + h(i, 24) * 6 : 40 + h(i, 24) * 10, seed: (i * 53 + seed + 9) & 4095, a: 0, flip: false });
    }
    if (band) for (let x = -160, i = 0; x < W + 400; i++) {
      const w = 96 + h(i, 31) * 60, kind = h(i, 32) < 0.55 ? 'fence' : 'grass';
      this.band.push({ role: 'band', kind, k: BAND_K, wx: x + w / 2, w, lift: 14 + h(i, 33) * 16, seed: (i * 37 + seed + 5) & 4095, a: 1, sink: 0, flip: h(i, 34) < 0.5, band: true });
      x += w * 0.72 / BAND_K;
    }
  }

  // a piece's picture, made the first time it comes into view
  art(p, vh) {
    if (p.pic !== undefined) return p.pic;
    const h = (k) => hash2(p.seed, k, 977);
    if (!SHAPES[p.kind]) return (p.pic = null);
    const W = Math.round(p.w / S), up = p.role === 'bottom' || p.role === 'band';
    // (W and H in shape units; the picture itself is S times that, one of its pixels per game pixel)
    const H = p.role === 'top' ? Math.ceil((p.len + UNDER) / S) : p.role === 'column' ? Math.ceil((vh + UNDER * 2) / S) : Math.ceil((p.lift + UNDER) / S) + 1;
    const bits = SHAPES[p.kind](h, W, H, up ? 1 : 0, up ? H - UNDER / S : H);
    if (p.flip) for (let y = 0; y < bits.h; y++) bits.a.subarray(y * bits.w, (y + 1) * bits.w).reverse();
    return (p.pic = paintBits(bits, p.seed, { period: (p.role === 'column' ? 9 : 6) * S, fadeDown: up ? 4 * S : 0 }));
  }

  // ---- this frame's mask, in screen pixels
  buildMask(g, ox, oy, vw, vh) {
    const L = this.level, R = this.rects; R.length = 0;
    const U = this.uses; U.length = 0;
    const A = this.actors; A.length = 0;
    const solid = (x, y) => x < 0 || y < 0 || x >= L.w || y >= L.h || isSolidTile(L.tiles[y * L.w + x]) || !!(L.flags[y * L.w + x] & F_SECRET);
    const stand = (x, y) => solid(x, y) || (x >= 0 && y >= 0 && x < L.w && y < L.h && isOneWayTile(L.tiles[y * L.w + x]));
    // the band over every floor in view, 3 cells up and 1 down, run by run
    const c0 = Math.floor(ox / T) - 1, c1 = Math.floor((ox + vw) / T) + 1, r0 = Math.floor(oy / T) - 1, r1 = Math.floor((oy + vh) / T) + 4;
    for (let cy = r0; cy <= r1; cy++) {
      let a = -1;
      for (let cx = c0; cx <= c1 + 1; cx++) {
        const ok = cx <= c1 && stand(cx, cy) && !solid(cx, cy - 1) && cy > 0 && cx >= 0 && cx < L.w && cy < L.h;
        if (ok && a < 0) a = cx;
        if (!ok && a >= 0) { R.push([a * T - ox, (cy - 3) * T - oy, (cx - a) * T, 4 * T]); a = -1; }
      }
    }
    for (const f of this.fixed) if (f[0] + f[2] > ox - 40 && f[0] < ox + vw + 40 && f[1] + f[3] > oy - 40 && f[1] < oy + vh + 40) R.push([f[0] - ox, f[1] - oy, f[2], f[3]]);
    // the things the hero can use: props he can work, and what lies on the ground
    if (g) {
      for (const p of g.props) {
        if (p.dead || !p.kind || !(p.kind.interact || p.kind.prompt || /door|gate|exit/i.test(p.type))) continue;
        if (p.x < ox - 200 || p.x > ox + vw + 200 || p.y < oy - 200 || p.y > oy + vh + 260) continue;
        const w = Math.max(p.w || 16, 16), hh = Math.max(p.h || 24, 24), r = [p.x - w / 2 - 6 - ox, p.y - hh - 6 - oy, w + 12, hh + 10];
        R.push(r); U.push(r);
      }
      for (const c of g.pickups) {
        if (c.x < ox - 60 || c.x > ox + vw + 60 || c.y < oy - 60 || c.y > oy + vh + 60) continue;
        const r = [c.x - 12 - ox, c.y - 20 - oy, 24, 26]; R.push(r); U.push(r);
      }
      // the actors, their boxes and 8 px
      const add = (e) => { if (e.x > ox - 80 && e.x < ox + vw + 80 && e.y > oy - 80 && e.y < oy + vh + 120) A.push([e.x - e.w / 2 - 8 - ox, e.y - e.h - 8 - oy, e.w + 16, e.h + 16]); };
      for (const e of g.enemies) if (!e.dead) add(e);
      if (!g.hidePlayer && g.player && !g.player.dead) add(g.player);
    }
  }
  // the lowest the top of a piece spanning [xa, xb] to the bottom of the view may be, clear of the mask
  // (mx, my: how far ahead, across and up or down, a part of the mask is seen coming)
  floorUnder(xa, xb, vh, mx = 0, my = 0) {
    let y = -1e9;
    for (const r of this.rects) if (r[0] - mx < xb && r[0] + r[2] + mx > xa && r[1] - my < vh) y = Math.max(y, r[1] + r[3]);
    return y;
  }
  // the lowest the bottom of a piece spanning [xa, xb] from the top of the view may reach
  roofOver(xa, xb, mx = 0, my = 0) {
    let y = 1e9;
    for (const r of this.rects) if (r[0] - mx < xb && r[0] + r[2] + mx > xa && r[1] + r[3] + my > 0) y = Math.min(y, r[1]);
    return y;
  }
  hits(list, x, y, w, h, m = 0) {
    for (const r of list) if (r[0] - m < x + w && r[0] + r[2] + m > x && r[1] - m < y + h && r[1] + r[3] + m > y) return true;
    return false;
  }
  // a ceiling to hang from: rock over this part of the view, at most a few cells above it
  ceilingAt(sx, ox, oy, vh) {
    const L = this.level, x = Math.floor((ox + sx) / T);
    if (x < 0 || x >= L.w) return true;
    for (let y = Math.floor(oy / T) - 6; y <= Math.floor((oy + vh * 0.3) / T); y++) if (y < 0 || (y < L.h && isDrawnSolid(L.tiles[y * L.w + x]))) return true;
    return false;
  }

  draw(ctx, ox, oy, vw, vh, g, lights) {
    this.frame++;
    this.buildMask(g, ox, oy, vw, vh);
    this.lights = lights || [];
    this.ox = ox; this.oy = oy;
    const cx = ox + vw / 2, cy = oy + vh / 2;
    const calm = this.quiet.some((q) => cx > q.x0 && cx < q.x1 && cy > q.y0 - vh * 0.25 && cy < q.y1 + vh * 0.25);
    const at = (p) => Math.round((p.wx - cx) * p.k + vw / 2 - p.w / 2);
    ctx.save();
    ctx.imageSmoothingEnabled = false; ctx.globalCompositeOperation = 'source-over';

    // ---- columns and girders: one at most on screen, never near what the hero can use
    let shown = 0;
    const tall = [];
    for (const p of this.columns) { const x = at(p); if (x < vw + 20 && x + p.w > -20) tall.push([p, x]); else p.a = 0; }
    // the one already showing keeps its place
    tall.sort((a, b) => b[0].a - a[0].a);
    for (const [p, x] of tall) {
      if (calm) { p.a = 0; continue; }
      const strict = this.hits(this.rects, x, 0, p.w, vh) || this.hits(this.uses, x, 0, p.w, vh, 4 * T);
      const clear = !strict && !this.hits(this.rects, x, 0, p.w, vh, MARGIN) && !this.hits(this.uses, x, 0, p.w, vh, 4 * T + MARGIN) && shown === 0;
      let want = clear && !calm ? 1 : 0;
      if (want && this.hits(this.actors, x, 0, p.w, vh)) want = FADE;
      p.a = strict ? 0 : step(p.a, want, want < p.a ? FADE_STEP : 0.05);
      if (p.a <= 0.01) continue;
      shown++;
      this.paint(ctx, p, x, -UNDER, p.a, x + p.w / 2, vh * 0.4);
    }

    // ---- hanging pieces, from above the top edge, only under a ceiling
    for (const p of this.top) {
      const x = at(p);
      if (calm || x > vw + 10 || x + p.w < -10) { p.lift = p.len + 8; continue; }
      const pic = this.art(p, vh); if (!pic) continue;
      const roof = this.roofOver(x, x + p.w), soft = this.roofOver(x - MARGIN, x + p.w + MARGIN, MARGIN, MARGIN * 2);
      const ceil = this.ceilingAt(x + p.w / 2, ox, oy, vh);
      let want = Math.max(0, p.len - soft);
      if (!ceil || calm) want = p.len + 8;
      p.lift = step(p.lift, want, 4);
      p.lift = Math.max(p.lift, p.len - roof);
      const bottom = p.len - p.lift;
      if (bottom <= 1) continue;
      const over = this.hits(this.actors, x, 0, p.w, bottom);
      p.a = step(p.a, over ? FADE : 1, FADE_STEP);
      this.paint(ctx, p, x, bottom - pic.h, p.a, x + p.w / 2, bottom * 0.6);
    }

    // ---- along the bottom edge: the band, then the rubble at the corners
    const corners = { l: 0, r: 0 };
    for (const list of [this.band, this.bottom]) for (const p of list) {
      const x = at(p);
      if (x > vw + 10 || x + p.w < -10) { p.sink = 0; continue; }
      const pic = this.art(p, vh); if (!pic) continue;
      let top = vh - p.lift;
      if (!p.band) {
        // the outer quarter of the view on its side: going toward the middle, it sinks out of sight
        const left = x + p.w / 2 < vw / 2, inner = (left ? x + p.w - vw * ZONE : vw * (1 - ZONE) - x) + 40;
        if (inner > 0) top += Math.min(1, inner / 40) * (p.lift + 4);
        if (top < vh - 2) { if (corners[left ? 'l' : 'r']) top = vh + 4; else corners[left ? 'l' : 'r'] = 1; }
      }
      const floor = this.floorUnder(x, x + p.w, vh), soft = this.floorUnder(x - MARGIN, x + p.w + MARGIN, vh, MARGIN, MARGIN * 2);
      p.sink = step(p.sink, Math.max(0, soft - top), 3);
      p.sink = Math.max(p.sink, floor - top);
      const y = top + p.sink;
      if (y >= vh - 1) continue;
      const over = this.hits(this.actors, x, y, p.w, vh - y);
      p.a = step(p.a, over ? FADE : 1, FADE_STEP);
      this.paint(ctx, p, x, y - S, p.a, x + p.w / 2, y + 8);
    }
    ctx.restore();
  }

  // A piece at a whole game pixel, and its rim toward the nearest lamp.
  paint(ctx, p, x, y, a, rx, ry) {
    const pic = this.art(p, 360); if (!pic) return;
    const w = pic.w, h = pic.h;
    x = Math.round(x); y = Math.round(y);
    ctx.globalAlpha = a;
    ctx.drawImage(pic.body, 0, 0, pic.w, pic.h, x, y, w, h);
    // the nearest lamp (the actors' own lights and the glints along the edges are not lamps)
    let best = null, bd = Infinity;
    for (const l of this.lights) {
      if (l.owner || l.rim === false || l.bloom === false || !(l.i > 0)) continue;
      const lx = l.x - this.ox, ly = l.y - this.oy, d = Math.hypot(lx - rx, ly - ry);
      if (d < bd && d < l.r * 2.2) { bd = d; best = l; }
    }
    // with no lamp near it a piece stays a plain silhouette: a rim in some default colour would be off the
    // scene's palette
    if (!best) { ctx.globalAlpha = 1; return; }
    const ang = Math.atan2(best.y - this.oy - ry, best.x - this.ox - rx);
    let dir = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
    const col = best.color;
    let k = 0.6 * clamp(1.25 - bd / (best.r * 2), 0.4, 1);
    // what stands at the bottom only ever catches light on its upper edges: a side light would outline
    // every blade and post, and the outline would float over the dark rock it stands in front of; the
    // band of weeds and fencing along the bottom is left a plain silhouette, its blades too fine to rim
    if (p.role === 'band') { ctx.globalAlpha = 1; return; }
    if (p.role === 'bottom') { dir = dir === 0 ? 7 : dir === 4 ? 5 : dir < 4 ? 6 : dir; k = Math.min(k, 0.36); }
    const rim = pic.rims[dir]; if (!rim) return;
    const key = dir + col + k.toFixed(2);
    if (pic.rimKey !== key) {
      if (!pic.rimCv) pic.rimCv = makeCanvas(pic.w, pic.h);
      const rc = pic.rimCv.getContext('2d');
      rc.globalCompositeOperation = 'source-over'; rc.clearRect(0, 0, pic.w, pic.h); rc.drawImage(rim, 0, 0);
      rc.globalCompositeOperation = 'source-in'; rc.fillStyle = mixHex(FG_BASE, col, k); rc.fillRect(0, 0, pic.w, pic.h);
      pic.rimKey = key;
    }
    ctx.drawImage(pic.rimCv, 0, 0, pic.w, pic.h, x, y, w, h);
    ctx.globalAlpha = 1;
  }
}
const step = (v, to, d) => (v < to ? Math.min(to, v + d) : Math.max(to, v - d));
