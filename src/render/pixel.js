// Pixel art from the procedural rigs. The rigs draw with the ordinary canvas calls (paths, arcs, strokes), but
// into a PixCtx: a small rasteriser that fills pixel centres with no anti-aliasing and remembers which drawing
// call (part) owns each pixel. The finishing pass turns that into a sprite on the game's pixel grid:
//   - every material gets a ramp: highlight on the top / front edge, the lit tone, and the kit's 33% dark band
//     on the back third of each part (a fourth, deeper tone marks where a part passes in front of a like one);
//   - a 1-px dark outline goes round the whole silhouette, not round each limb (elites get a coloured rim);
//   - emissive parts (eyes, flames, a furnace, a sigil) stay unshaded and are listed so a glow can be added.
// Coordinates inside a PixCtx are scratch pixels; a sprite's origin (ox, oy) is where the figure's feet go.
import { clamp, hexToRgb } from '../core/util.js';
import { makeCanvas } from './art.js';

const TAU = Math.PI * 2;
// the scratch raster: room for a boss in a full swing (one name per export: tools/bundle.mjs reads them so)
export const SW = 400;
export const SH = 340;
// part groups: ctx.group while drawing
export const G_WEAPON = 1;
export const G_EMIT = 2;
const MAXP = 65535;

let part = null, runL, runR, runU, runD, mark, primCol, primGrp;
const EX0 = new Float32Array(4096), EY0 = new Float32Array(4096), EX1 = new Float32Array(4096), EY1 = new Float32Array(4096);
const XS = new Float32Array(512), WS = new Int8Array(512);
function buffers() {
  if (part) return;
  const n = SW * SH;
  part = new Uint16Array(n); runL = new Uint8Array(n); runR = new Uint8Array(n); runU = new Uint8Array(n); runD = new Uint8Array(n); mark = new Uint8Array(n);
  primCol = new Uint16Array(MAXP + 1); primGrp = new Uint8Array(MAXP + 1);
}

// ---------------------------------------------------------------- colours
// Little-endian RGBA packed for a Uint32 view of ImageData.
export const pack = (r, g, b, a = 255) => (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
export const packHex = (hex, a = 255) => { const c = hexToRgb(hex); return pack(c[0], c[1], c[2], a); };
const cl = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
export const lumaRGB = (r, g, b) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
function mixP(c, r, g, b, k) {
  const cr = c & 255, cg = (c >>> 8) & 255, cb = (c >>> 16) & 255;
  return pack(cl(cr + (r - cr) * k), cl(cg + (g - cg) * k), cl(cb + (b - cb) * k), c >>> 24);
}

// Material ramps that are not just the generic one: bronze takes a hot gold highlight and a deep brown shadow.
const RAMPS = {};
export function setRamp(hex, hi, lit, sh, deep) { RAMPS[hex] = [hi, lit, sh, deep]; palIdx.clear(); pal.length = 1; }

function entry(r, g, b, s) {
  const o = RAMPS[s];
  if (o) { const t = o.map((h) => hexToRgb(h)); return { luma: lumaRGB(...t[1]), hi: pack(...t[0]), lit: pack(...t[1]), sh: pack(...t[2]), deep: pack(...t[3]), rgb: t[1] }; }
  const l = lumaRGB(r, g, b), sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  // highlight toward a warm white; pale metals catch it harder
  const hk = 0.26 + (sat < 0.2 && l > 0.45 ? 0.14 : 0) + (l < 0.18 ? 0.08 : 0);
  const hi = [r + (255 - r) * hk, g + (244 - g) * hk, b + (220 - b) * hk];
  // the dark band: 33% down, nudged toward a cool violet so shadows are not just grey
  const sh = [r * 0.67 * 0.9 + 34 * 0.1, g * 0.67 * 0.9 + 24 * 0.1, b * 0.67 * 0.9 + 62 * 0.1];
  const dp = [r * 0.42 * 0.8 + 20 * 0.2, g * 0.42 * 0.8 + 14 * 0.2, b * 0.42 * 0.8 + 40 * 0.2];
  return { luma: l, hi: pack(cl(hi[0]), cl(hi[1]), cl(hi[2])), lit: pack(r, g, b), sh: pack(cl(sh[0]), cl(sh[1]), cl(sh[2])), deep: pack(cl(dp[0]), cl(dp[1]), cl(dp[2])), rgb: [r, g, b] };
}

const palIdx = new Map();   // style string -> palette index (0: draws nothing)
const pal = [null];
function parseStyle(s) {
  if (typeof s !== 'string') return null;
  if (s[0] === '#') { const c = hexToRgb(s); return [c[0], c[1], c[2], 1]; }
  const m = /rgba?\(([^)]+)\)/.exec(s);
  if (!m) return null;
  const v = m[1].split(',').map(Number);
  return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1];
}
function colourIndex(s) {
  let i = palIdx.get(s);
  if (i === undefined) {
    const c = parseStyle(s);
    if (!c || c[3] < 0.35) i = 0;
    else { i = pal.length; pal.push(entry(c[0], c[1], c[2], s)); }
    palIdx.set(s, i);
  }
  return i;
}

// ---------------------------------------------------------------- the rasterising context
// The subset of CanvasRenderingContext2D the rigs use. Paths are flattened in device space; fill() is a
// non-zero scanline fill of pixel centres, stroke() a union of round capsules. Nothing is blended.
export class PixCtx {
  constructor() {
    this.pix = true; this.m = [1, 0, 0, 1, 0, 0]; this.stack = [];
    this.fillStyle = '#000000'; this.strokeStyle = '#000000'; this.lineWidth = 1; this.globalAlpha = 1;
    this.lineCap = 'round'; this.lineJoin = 'round'; this.globalCompositeOperation = 'source-over';
    this.group = 0; this.paths = []; this.cur = null; this.skip = null; this.emit = null;
    this.prim = 0; this.bx0 = 1e9; this.by0 = 1e9; this.bx1 = -1e9; this.by1 = -1e9;
  }
  begin(skip, emit) {
    buffers();
    // clear what the last figure wrote
    if (this.bx1 >= this.bx0) for (let y = Math.max(0, this.by0); y <= Math.min(SH - 1, this.by1); y++) part.fill(0, y * SW + Math.max(0, this.bx0), y * SW + Math.min(SW - 1, this.bx1) + 1);
    if (palIdx.size > 2500) { palIdx.clear(); pal.length = 1; }   // a flickering furnace makes new colour strings
    this.m = [1, 0, 0, 1, 0, 0]; this.stack.length = 0; this.group = 0; this.paths = []; this.cur = null;
    this.skip = skip || null; this.emit = emit || null; this.prim = 0;
    this.bx0 = 1e9; this.by0 = 1e9; this.bx1 = -1e9; this.by1 = -1e9;
  }
  save() { this.stack.push([this.m[0], this.m[1], this.m[2], this.m[3], this.m[4], this.m[5], this.fillStyle, this.strokeStyle, this.lineWidth, this.globalAlpha, this.group]); }
  restore() {
    const s = this.stack.pop(); if (!s) return;
    this.m = s.slice(0, 6); this.fillStyle = s[6]; this.strokeStyle = s[7]; this.lineWidth = s[8]; this.globalAlpha = s[9]; this.group = s[10];
  }
  translate(x, y) { const m = this.m; m[4] += m[0] * x + m[2] * y; m[5] += m[1] * x + m[3] * y; }
  scale(x, y) { const m = this.m; m[0] *= x; m[1] *= x; m[2] *= y; m[3] *= y; }
  rotate(a) {
    const c = Math.cos(a), s = Math.sin(a), m = this.m;
    const a0 = m[0] * c + m[2] * s, b0 = m[1] * c + m[3] * s, c0 = m[2] * c - m[0] * s, d0 = m[3] * c - m[1] * s;
    m[0] = a0; m[1] = b0; m[2] = c0; m[3] = d0;
  }
  setTransform(a, b, c, d, e, f) { this.m = [a, b, c, d, e, f]; }
  setLineDash() {}
  createLinearGradient() { return { addColorStop() {} }; }
  createRadialGradient() { return { addColorStop() {} }; }
  beginPath() { this.paths = []; this.cur = null; }
  _dx(x, y) { const m = this.m; return m[0] * x + m[2] * y + m[4]; }
  _dy(x, y) { const m = this.m; return m[1] * x + m[3] * y + m[5]; }
  moveTo(x, y) { this.cur = { pts: [this._dx(x, y), this._dy(x, y)], closed: false }; this.paths.push(this.cur); }
  lineTo(x, y) { if (!this.cur) { this.moveTo(x, y); return; } this.cur.pts.push(this._dx(x, y), this._dy(x, y)); }
  _devLine(x, y) { if (!this.cur) { this.cur = { pts: [x, y], closed: false }; this.paths.push(this.cur); } else this.cur.pts.push(x, y); }
  closePath() {
    if (!this.cur) return;
    this.cur.closed = true;
    const p = this.cur.pts; this.cur = { pts: [p[0], p[1]], closed: false }; this.paths.push(this.cur);
  }
  quadraticCurveTo(cx, cy, x, y) {
    if (!this.cur) this.moveTo(cx, cy);
    const p = this.cur.pts, x0 = p[p.length - 2], y0 = p[p.length - 1];
    const qx = this._dx(cx, cy), qy = this._dy(cx, cy), x1 = this._dx(x, y), y1 = this._dy(x, y);
    const n = clamp(Math.ceil((Math.hypot(qx - x0, qy - y0) + Math.hypot(x1 - qx, y1 - qy)) / 2.5), 2, 16);
    for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; p.push(u * u * x0 + 2 * u * t * qx + t * t * x1, u * u * y0 + 2 * u * t * qy + t * t * y1); }
  }
  bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
    if (!this.cur) this.moveTo(c1x, c1y);
    const p = this.cur.pts, x0 = p[p.length - 2], y0 = p[p.length - 1];
    const ax = this._dx(c1x, c1y), ay = this._dy(c1x, c1y), bx = this._dx(c2x, c2y), by = this._dy(c2x, c2y), x1 = this._dx(x, y), y1 = this._dy(x, y);
    const n = clamp(Math.ceil((Math.hypot(ax - x0, ay - y0) + Math.hypot(bx - ax, by - ay) + Math.hypot(x1 - bx, y1 - by)) / 2.5), 2, 20);
    for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; p.push(u * u * u * x0 + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * x1, u * u * u * y0 + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * y1); }
  }
  ellipse(x, y, rx, ry, rot, a0, a1, ccw = false) {
    let sw = a1 - a0;
    if (!ccw) sw = sw >= TAU ? TAU : ((sw % TAU) + TAU) % TAU;
    else sw = -sw >= TAU ? -TAU : -((((a0 - a1) % TAU) + TAU) % TAU);
    const sc = Math.sqrt(Math.abs(this.m[0] * this.m[3] - this.m[1] * this.m[2]));
    const n = clamp(Math.ceil(Math.abs(sw) * Math.max(rx, ry) * sc / 1.3), 6, 72);
    const cr = Math.cos(rot), sr = Math.sin(rot);
    for (let i = 0; i <= n; i++) {
      const t = a0 + sw * (i / n), ex = Math.cos(t) * rx, ey = Math.sin(t) * ry;
      const ux = x + cr * ex - sr * ey, uy = y + sr * ex + cr * ey;
      this._devLine(this._dx(ux, uy), this._dy(ux, uy));
    }
  }
  arc(x, y, r, a0, a1, ccw = false) { this.ellipse(x, y, r, r, 0, a0, a1, ccw); }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  fillRect(x, y, w, h) {
    const sp = this.paths, sc = this.cur;
    this.paths = []; this.cur = null; this.rect(x, y, w, h); this.fill();
    this.paths = sp; this.cur = sc;
  }
  strokeRect(x, y, w, h) {
    const sp = this.paths, sc = this.cur;
    this.paths = []; this.cur = null; this.rect(x, y, w, h); this.stroke();
    this.paths = sp; this.cur = sc;
  }
  clearRect() {}
  fill() { const id = this._prim(this.fillStyle); if (id) this._fill(id); }
  stroke() { const id = this._prim(this.strokeStyle); if (id) this._stroke(id); }

  _prim(style) {
    if (style == null || (this.skip && this.skip.has(style))) return 0;
    const ci = colourIndex(style);
    if (!ci || this.prim >= MAXP) return 0;
    const id = ++this.prim;
    primCol[id] = ci; primGrp[id] = this.group | (this.emit && this.emit.has(style) ? G_EMIT : 0);
    return id;
  }
  _box(x0, y0, x1, y1) { if (x0 < this.bx0) this.bx0 = x0; if (y0 < this.by0) this.by0 = y0; if (x1 > this.bx1) this.bx1 = x1; if (y1 > this.by1) this.by1 = y1; }
  // a lone pixel, so that the smallest details (eyes, rivets) never vanish between pixel centres
  _dot(x, y, id) {
    const px = Math.floor(x), py = Math.floor(y);
    if (px < 0 || py < 0 || px >= SW || py >= SH) return;
    part[py * SW + px] = id; this._box(px, py, px, py);
  }
  _stroke(id) {
    const m = this.m, r = Math.max(0.5, this.lineWidth * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) * 0.5);
    let n = 0, sx = 0, sy = 0;
    for (const sp of this.paths) {
      const p = sp.pts, k = p.length >> 1;
      if (k < 2) continue;
      for (let i = 0; i < k - 1; i++) n += capsule(p[2 * i], p[2 * i + 1], p[2 * i + 2], p[2 * i + 3], r, id, this);
      if (sp.closed) n += capsule(p[2 * k - 2], p[2 * k - 1], p[0], p[1], r, id, this);
      sx = p[0]; sy = p[1];
    }
    if (!n && this.paths.length) this._dot(sx, sy, id);
  }
  _fill(id) {
    let ne = 0, minY = 1e9, maxY = -1e9, minX = 1e9, maxX = -1e9, cx = 0, cy = 0, cn = 0;
    for (const sp of this.paths) {
      const p = sp.pts, k = p.length >> 1;
      if (k < 2) continue;
      for (let i = 0; i < k; i++) {
        const j = i + 1 < k ? i + 1 : 0;
        const x0 = p[2 * i], y0 = p[2 * i + 1], x1 = p[2 * j], y1 = p[2 * j + 1];
        cx += x0; cy += y0; cn++;
        if (x0 < minX) minX = x0; if (x0 > maxX) maxX = x0; if (y0 < minY) minY = y0; if (y0 > maxY) maxY = y0;
        if (y0 === y1 || ne >= 4096) continue;
        EX0[ne] = x0; EY0[ne] = y0; EX1[ne] = x1; EY1[ne] = y1; ne++;
      }
    }
    if (!cn) return;
    let n = 0;
    const r0 = Math.max(0, Math.ceil(minY - 0.5)), r1 = Math.min(SH - 1, Math.floor(maxY - 0.5));
    for (let row = r0; row <= r1; row++) {
      const yc = row + 0.5;
      let nc = 0;
      for (let e = 0; e < ne; e++) {
        const y0 = EY0[e], y1 = EY1[e];
        if ((y0 <= yc && yc < y1) || (y1 <= yc && yc < y0)) {
          if (nc >= 512) break;
          const x = EX0[e] + (yc - y0) * (EX1[e] - EX0[e]) / (y1 - y0), w = y1 > y0 ? 1 : -1;
          let k = nc++;
          while (k > 0 && XS[k - 1] > x) { XS[k] = XS[k - 1]; WS[k] = WS[k - 1]; k--; }
          XS[k] = x; WS[k] = w;
        }
      }
      let wind = 0;
      const base = row * SW;
      for (let k = 0; k < nc - 1; k++) {
        wind += WS[k];
        if (!wind) continue;
        const a = Math.max(0, Math.ceil(XS[k] - 0.5)), b = Math.min(SW - 1, Math.ceil(XS[k + 1] - 0.5) - 1);
        if (b < a) continue;
        for (let x = a; x <= b; x++) part[base + x] = id;
        n += b - a + 1;
        this._box(a, row, b, row);
      }
    }
    if (!n) this._dot(cx / cn, cy / cn, id);
  }
}

function capsule(x0, y0, x1, y1, r, id, P) {
  const r2 = r * r + 0.01;
  const bx0 = Math.max(0, Math.floor(Math.min(x0, x1) - r)), bx1 = Math.min(SW - 1, Math.ceil(Math.max(x0, x1) + r));
  const by0 = Math.max(0, Math.floor(Math.min(y0, y1) - r)), by1 = Math.min(SH - 1, Math.ceil(Math.max(y0, y1) + r));
  if (bx1 < bx0 || by1 < by0) return 0;
  const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy, inv = L2 > 1e-9 ? 1 / L2 : 0;
  let n = 0;
  for (let y = by0; y <= by1; y++) {
    const cy = y + 0.5 - y0, row = y * SW;
    for (let x = bx0; x <= bx1; x++) {
      const cx = x + 0.5 - x0;
      let t = (cx * dx + cy * dy) * inv; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = cx - t * dx, ey = cy - t * dy;
      if (ex * ex + ey * ey <= r2) { part[row + x] = id; n++; }
    }
  }
  if (n) P._box(bx0, by0, bx1, by1);
  return n;
}

// ---------------------------------------------------------------- sprites
// A sprite: its own canvas and pixels, the origin the figure's feet were drawn at, and what the last
// finishing pass found (the box it filled, the emissive spots and the weapon's centre).
export function makeSprite(W, H, ox, oy) {
  W = Math.min(SW, Math.ceil(W)); H = Math.min(SH, Math.ceil(H));
  const cv = makeCanvas(W, H), ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H);
  return { W, H, ox: Math.round(ox), oy: Math.round(oy), cv, ctx, img, u32: new Uint32Array(img.data.buffer), key: null, info: null, em: null };
}
// The emissive pixels of a sprite on a canvas of their own (with a faint 1-px halo), added over it by 'lighter'.
function emLayer(spr) {
  if (!spr.em) {
    const cv = makeCanvas(spr.W, spr.H), ctx = cv.getContext('2d'), img = ctx.createImageData(spr.W, spr.H);
    spr.em = { cv, ctx, img, u32: new Uint32Array(img.data.buffer), box: null };
  }
  return spr.em;
}

function olLayer(spr) {
  if (!spr.ol) {
    const cv = makeCanvas(spr.W, spr.H), ctx = cv.getContext('2d'), img = ctx.createImageData(spr.W, spr.H);
    spr.ol = { cv, ctx, img, u32: new Uint32Array(img.data.buffer), box: null };
  }
  return spr.ol;
}
// The outline layer of a sprite made with olLayer, put down with its feet at (X, Y).
export function blitOutline(ctx, spr, X, Y, alpha = 1) {
  const I = spr.info;
  if (!I || !I.ol || I.w <= 0 || alpha <= 0) return;
  const a0 = ctx.globalAlpha;
  ctx.globalAlpha = a0 * alpha;
  ctx.drawImage(spr.ol.cv, I.x0, I.y0, I.w, I.h, Math.round(X) - spr.ox + I.x0, Math.round(Y) - spr.oy + I.y0, I.w, I.h);
  ctx.globalAlpha = a0;
}

let shared = null;
export function pixCtx() { return shared || (shared = new PixCtx()); }

const OUT = packHex('#0a0a12', 235);
// How much of a part's cross-section sits in the dark band: lit by a key light from one side, unlit (only the
// ambient and the hero's halo reach it), or in the open daylight.
const BAND = 0.42, BAND_DARK = 0.6;
// A hit flash tints every pixel toward the flash colour, but the dark band and its deeper line hold back this
// share of it, so the two bands (and the outline, which is never tinted) still read in the white frames.
export const FLASH_BANDS = 0.45;
// o: { facing, light (-1 / 1: the side the key light is on, 0: none), dark (no key light), flash (0..1), flashColor,
// flashBands (0..1, default FLASH_BANDS), outline (packed), rim (packed, a ring outside the outline), rimIn
// ([r,g,b,k], a tinted inner edge), olLayer (packed: the outline's pixels again, in this colour, on a layer of
// their own: blitOutline; or [inner, outer], packed: those pixels and a ring outside them), windK, windColor ([r,g,b]), big }
export function finishSprite(spr, P, o = {}) {
  const W = spr.W, H = spr.H, out = spr.u32;
  // the lit side: toward the key light, else the way the figure faces
  const f = o.light ? (o.light < 0 ? -1 : 1) : o.facing < 0 ? -1 : 1, hiW = o.big ? 2 : 1, bandK = o.dark ? BAND_DARK : BAND;
  const ring = o.rim ? 3 : 2;
  const x0 = Math.max(0, P.bx0 - ring), y0 = Math.max(0, P.by0 - ring), x1 = Math.min(W - 1, P.bx1 + ring), y1 = Math.min(H - 1, P.by1 + ring);
  const info = { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1, glows: [], weapon: null };
  spr.info = info;
  if (x1 < x0 || y1 < y0) { info.w = 0; return info; }
  // runs of each part along rows and columns: how far each pixel sits from its part's edges
  for (let y = y0; y <= y1; y++) {
    const b = y * SW;
    let prev = 0, run = 0;
    for (let x = x0; x <= x1; x++) { const p = part[b + x]; run = p && p === prev ? Math.min(255, run + 1) : 0; runL[b + x] = run; prev = p; }
    prev = 0; run = 0;
    for (let x = x1; x >= x0; x--) { const p = part[b + x]; run = p && p === prev ? Math.min(255, run + 1) : 0; runR[b + x] = run; prev = p; }
  }
  for (let x = x0; x <= x1; x++) {
    let prev = 0, run = 0;
    for (let y = y0; y <= y1; y++) { const i = y * SW + x, p = part[i]; run = p && p === prev ? Math.min(255, run + 1) : 0; runU[i] = run; prev = p; }
    prev = 0; run = 0;
    for (let y = y1; y >= y0; y--) { const i = y * SW + x, p = part[i]; run = p && p === prev ? Math.min(255, run + 1) : 0; runD[i] = run; prev = p; }
  }
  const flash = o.flash || 0, fr = o.flashColor ? hexToRgb(o.flashColor) : [255, 255, 255], fband = flash * (1 - (o.flashBands ?? FLASH_BANDS));
  const wk = o.windK || 0, wc = o.windColor || [255, 90, 42], ri = o.rimIn || null;
  const em = new Map();
  let wx = 0, wy = 0, wn = 0, ne = 0;
  for (let y = y0; y <= y1; y++) {
    const b = y * SW, ob = y * W;
    for (let x = x0; x <= x1; x++) {
      const i = b + x, p = part[i];
      if (!p) { out[ob + x] = 0; continue; }
      const ci = primCol[p], gr = primGrp[p], E = pal[ci];
      let c, fk = flash;
      if (gr & G_EMIT) {
        c = E.lit; ne++;
        let s = em.get(ci); if (!s) { s = [0, 0, 0]; em.set(ci, s); } s[0] += x; s[1] += y; s[2]++;
      } else {
        const th = runL[i] + runR[i] + 1, tv = runU[i] + runD[i] + 1;
        const front = f > 0 ? runR[i] : runL[i], back = f > 0 ? runL[i] : runR[i];
        const up = part[i - SW] | 0, fw = part[i + f] | 0;
        // the cross-section is the shorter run: across a limb, or down a broad mass. The back third of it sits
        // in the dark band (dithered by a pixel on big parts); its front or top edge catches a highlight.
        let tone = 1;
        if (th >= 3 || tv >= 3) {
          if (th <= tv) {
            const band = Math.max(1, Math.round(th * bandK));
            if (back < band || (th >= 9 && back === band && ((x + y) & 1))) tone = 2;
            else if (th >= 4 && front < hiW && (fw === 0 || fw < p)) tone = 0;
          } else {
            const band = Math.max(1, Math.round(tv * bandK));
            if (runD[i] < band || (tv >= 9 && runD[i] === band && ((x + y) & 1))) tone = 2;
            else if (tv >= 4 && runU[i] < hiW && (up === 0 || up < p)) tone = 0;
          }
          if (up === 0 && runU[i] === 0) tone = 0;        // the top of the silhouette catches the light
        }
        if (tone !== 0) {
          // a later part of a like colour in front of this one casts a deeper line below and behind itself
          const l = E.luma;
          if ((up > p && !(primGrp[up] & G_EMIT) && Math.abs(pal[primCol[up]].luma - l) < 0.12)
            || (fw > p && !(primGrp[fw] & G_EMIT) && Math.abs(pal[primCol[fw]].luma - l) < 0.12)) tone = 3;
        }
        c = tone === 0 ? E.hi : tone === 1 ? E.lit : tone === 2 ? E.sh : E.deep;
        if (tone >= 2) fk = fband;
        if (gr & G_WEAPON) { wx += x; wy += y; wn++; if (wk > 0) c = mixP(c, wc[0], wc[1], wc[2], wk * 0.62); }
        if (ri && (!part[i - 1] || !part[i + 1] || !part[i - SW] || !part[i + SW])) c = mixP(c, ri[0], ri[1], ri[2], ri[3]);
      }
      if (fk > 0) c = mixP(c, fr[0], fr[1], fr[2], fk);
      out[ob + x] = c;
    }
  }
  // the silhouette's outline, then an elite's rim outside it
  const ol = o.outline ?? OUT;
  for (let y = y0; y <= y1; y++) {
    const b = y * SW, ob = y * W;
    for (let x = x0; x <= x1; x++) {
      const i = b + x;
      if (part[i]) continue;
      if ((x > x0 && part[i - 1]) || (x < x1 && part[i + 1]) || (y > y0 && part[i - SW]) || (y < y1 && part[i + SW])) { out[ob + x] = ol; mark[i] = 1; }
    }
  }
  if (o.rim) {
    for (let y = y0; y <= y1; y++) {
      const b = y * SW, ob = y * W;
      for (let x = x0; x <= x1; x++) {
        const i = b + x;
        if (part[i] || mark[i]) continue;
        if ((x > x0 && mark[i - 1]) || (x < x1 && mark[i + 1]) || (y > y0 && mark[i - SW]) || (y < y1 && mark[i + SW])) out[ob + x] = o.rim;
      }
    }
  }
  // the outline again on its own layer (an elite's coloured line, put down after the rim light: blitOutline)
  const OLs = spr.ol;
  if (OLs && OLs.box) { OLs.ctx.clearRect(OLs.box[0], OLs.box[1], OLs.box[2], OLs.box[3]); OLs.box = null; }
  if (o.olLayer) {
    // one colour: the outline's pixels; two ([inner, outer]): the outline's pixels in the inner colour and a ring
    // just outside them in the outer one, a 2-px line that holds apart from a body of its own colour
    const E3 = olLayer(spr), lu = E3.u32, two = Array.isArray(o.olLayer), oc = two ? o.olLayer[0] : o.olLayer, oo = two ? o.olLayer[1] : 0;
    for (let y = y0; y <= y1; y++) {
      const b = y * SW, ob = y * W;
      for (let x = x0; x <= x1; x++) {
        const i = b + x;
        lu[ob + x] = mark[i] ? oc : two && !part[i] && ((x > x0 && mark[i - 1]) || (x < x1 && mark[i + 1]) || (y > y0 && mark[i - SW]) || (y < y1 && mark[i + SW])) ? oo : 0;
      }
    }
    E3.ctx.putImageData(E3.img, 0, 0, x0, y0, info.w, info.h);
    E3.box = [x0, y0, info.w, info.h];
  }
  info.ol = !!(spr.ol && spr.ol.box);
  for (let y = y0; y <= y1; y++) mark.fill(0, y * SW + x0, y * SW + x1 + 1);
  for (const [ci, s] of em) { const E = pal[ci]; info.glows.push({ x: s[0] / s[2] + 0.5, y: s[1] / s[2] + 0.5, n: s[2], rgb: E.rgb }); }
  if (wn) info.weapon = { x: wx / wn + 0.5, y: wy / wn + 0.5, n: wn };
  spr.ctx.putImageData(spr.img, 0, 0, x0, y0, info.w, info.h);
  // the accents again on their own layer, each with a faint halo, so they can be added over the lit figure
  const L = spr.em;
  if (L && L.box) { L.ctx.clearRect(L.box[0], L.box[1], L.box[2], L.box[3]); L.box = null; }
  if (ne && !flash) {
    const E2 = emLayer(spr), eu = E2.u32;
    for (let y = y0; y <= y1; y++) eu.fill(0, y * W + x0, y * W + x1 + 1);
    for (let y = y0 + 1; y < y1; y++) {
      const b = y * SW, ob = y * W;
      for (let x = x0 + 1; x < x1; x++) {
        const p = part[b + x];
        if (!p || !(primGrp[p] & G_EMIT)) continue;
        const c = pal[primCol[p]].lit & 0xffffff;
        eu[ob + x] = (c | 0xff000000) >>> 0;
        for (const d of [-1, 1, -W, W]) if (!(eu[ob + x + d] >>> 24)) eu[ob + x + d] = (c | 0x58000000) >>> 0;
      }
    }
    E2.ctx.putImageData(E2.img, 0, 0, x0, y0, info.w, info.h);
    E2.box = [x0, y0, info.w, info.h];
  }
  info.em = !!(spr.em && spr.em.box);
  return info;
}

// A sprite's silhouette in one colour (for a rim or a fill light), remade when the sprite is.
export function silhouette(spr, hex, slot = 0) {
  const I = spr.info, S = spr.sil || (spr.sil = []);
  let s = S[slot];
  if (!s) { const cv = makeCanvas(spr.W, spr.H); s = S[slot] = { cv, ctx: cv.getContext('2d'), key: null }; }
  if (s.key !== spr.key + hex && I && I.w > 0) {
    const c = s.ctx;
    c.globalCompositeOperation = 'copy'; c.drawImage(spr.cv, I.x0, I.y0, I.w, I.h, I.x0, I.y0, I.w, I.h);
    c.globalCompositeOperation = 'source-in'; c.fillStyle = hex; c.fillRect(0, 0, spr.W, spr.H);
    c.globalCompositeOperation = 'source-over';
    s.key = spr.key + hex; s.cut = null;
  }
  return s.cv;
}
// A fill light from one side: the silhouette in a colour, faded out over the half that faces away (side: where
// the fill light is, -1 / 1).
export function sideFill(spr, hex, side, slot = 1) {
  const S = spr.sil || (spr.sil = []), s0 = S[slot];
  if (s0 && s0.side !== side) s0.key = null;          // the other side now: start again from the whole silhouette
  const cv = silhouette(spr, hex, slot), s = S[slot], I = spr.info;
  if (s.cut !== s.key && I && I.w > 0) {
    // opaque on the fill light's side, fading out a little past the middle
    const c = s.ctx, mid = I.x0 + I.w / 2, g = c.createLinearGradient(mid + side * I.w * 0.05, 0, mid - side * I.w * 0.22, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
    c.globalCompositeOperation = 'destination-out'; c.fillStyle = g; c.fillRect(I.x0, I.y0, I.w, I.h); c.globalCompositeOperation = 'source-over';
    s.cut = s.key; s.side = side;
  }
  return cv;
}

// ---------------------------------------------------------------- glows
// A soft round glow at 1:1 (so no smoothing is needed), made once per colour and radius.
const glows = new Map();
export function glowSprite(rgb, r) {
  r = Math.max(2, Math.round(r));
  const k = rgb.join(',') + '|' + r;
  let c = glows.get(k);
  if (!c) {
    c = makeCanvas(r * 2, r * 2);
    const x = c.getContext('2d'), g = x.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.9)`); g.addColorStop(0.3, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.4)`); g.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
    x.fillStyle = g; x.fillRect(0, 0, r * 2, r * 2);
    glows.set(k, c);
  }
  return c;
}

// Put a finished sprite down with its feet at (X, Y) (whole pixels), then its emissive glows, additively.
// glow: strength of the accents' glow; wind: { k, rgb, r } a wind-up glow over the weapon (or the eyes).
// emA: how strongly the accents' own pixels are added again over the figure (by default from glow).
export function blitSprite(ctx, spr, X, Y, alpha = 1, glow = 0.55, wind = null, emA = null) {
  const I = spr.info;
  if (!I || I.w <= 0 || alpha <= 0) return;
  const dx = Math.round(X) - spr.ox, dy = Math.round(Y) - spr.oy, a0 = ctx.globalAlpha;
  ctx.globalAlpha = a0 * alpha;
  ctx.drawImage(spr.cv, I.x0, I.y0, I.w, I.h, dx + I.x0, dy + I.y0, I.w, I.h);
  ctx.globalAlpha = a0;
  blitAccents(ctx, spr, X, Y, alpha, glow, wind, emA);
}
// The additive part of blitSprite on its own: the accents' pixels again, their soft glows and the wind-up glow.
export function blitAccents(ctx, spr, X, Y, alpha = 1, glow = 0.55, wind = null, emA = null) {
  const I = spr.info;
  if (!I || I.w <= 0 || alpha <= 0) return;
  const dx = Math.round(X) - spr.ox, dy = Math.round(Y) - spr.oy;
  const a0 = ctx.globalAlpha, op = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  const ea = emA ?? Math.min(1, glow * 1.5);
  if (I.em && ea > 0) { ctx.globalAlpha = a0 * alpha * Math.min(1, ea); ctx.drawImage(spr.em.cv, I.x0, I.y0, I.w, I.h, dx + I.x0, dy + I.y0, I.w, I.h); }
  if (glow > 0) for (const gl of I.glows) {
    const r = 3 + Math.min(7, Math.sqrt(gl.n) * 1.6);
    ctx.globalAlpha = a0 * alpha * glow;
    ctx.drawImage(glowSprite(gl.rgb, r), Math.round(dx + gl.x - Math.round(r)), Math.round(dy + gl.y - Math.round(r)));
  }
  if (wind && wind.k > 0) {
    const at = I.weapon || (I.glows.length ? I.glows[0] : null);
    if (at) {
      const r = wind.r || 9;
      ctx.globalAlpha = a0 * alpha * Math.min(1, wind.k);
      ctx.drawImage(glowSprite(wind.rgb, r), Math.round(dx + at.x - Math.round(r)), Math.round(dy + at.y - Math.round(r)));
    }
  }
  ctx.globalCompositeOperation = op; ctx.globalAlpha = a0;
}
