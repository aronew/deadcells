// The level's dressing, as pixel art on the game's own grid: each biome's own fixtures (the Gaol's straw
// and cell doors, the Founder's bell moulds, the Foundry's crucibles, the Weir's sluice gates and wet
// moss...), the treasure room's great chest on its plinth and the Sump's fungus clusters. Every picture
// is built once from code: shapes are filled with a material, then each pixel takes a tone of that
// material's ramp from where it sits in its part (top edges catch the light, the left side half of it,
// the right side and the underside fall dark; a dither of the middle tones keeps a large face from going
// flat), details go on in exact colours, and a 1-px dark outline closes the silhouette. They are drawn
// on the props layer, so the scene's lights fall on them and the actors pass in front.
import { makeCanvas } from './art.js';
import { hash2, mixHex } from '../core/util.js';

const OUT = '#07080b';
// each material dark to light; tone 1 is its face
export const RAMP = {
  wood: ['#26180e', '#45301e', '#664830', '#8c6844'],
  iron: ['#181b20', '#2e333b', '#4a515c', '#7c8794'],
  stone: ['#24262d', '#3a3d46', '#575a65', '#7f828e'],
  clay: ['#38200f', '#5a3622', '#7e5236', '#a8774f'],
  bronze: ['#3a240e', '#6a4818', '#a07a30', '#e4bf66'],
  straw: ['#4a3814', '#77602a', '#a6893e', '#d6bc62'],
  cloth: ['#2a282e', '#47444c', '#6a666f', '#99949e'],
  wax: ['#5c5240', '#8e8268', '#c6ba96', '#f2e8c8'],
  moss: ['#10200f', '#1d3a1f', '#33602d', '#5a8c40'],
  glass: ['#1c2a34', '#30505e', '#5a8496', '#aad2de'],
  slag: ['#191313', '#33211e', '#523026', '#74442e'],
  molten: ['#a02808', '#e25810', '#ff9a2a', '#ffe28a'],
  bone: ['#4a443a', '#79715f', '#a8a088', '#dcd6c0'],
  rope: ['#3a2a16', '#5e4626', '#86683c', '#b0925a'],
  paper: ['#6a6250', '#9a907a', '#c4b99c', '#e6dcc0'],
  velvet: ['#2a0a14', '#4a1424', '#6e2236', '#963650'],
};

// ---------------------------------------------------------------- a pixel painter
// v is a material ('wood'), a material at a fixed tone ('wood.3') or an exact colour ('#rrggbb').
class Pix {
  constructor(w, h) { this.w = w; this.h = h; this.m = new Array(w * h).fill(null); this.t = new Int8Array(w * h).fill(-1); this.c = new Array(w * h).fill(null); }
  put(x, y, v) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || !v) return;
    const i = y * this.w + x;
    if (v[0] === '#') { this.c[i] = v; if (!this.m[i]) this.m[i] = '#'; return; }
    const dot = v.indexOf('.');
    this.m[i] = dot < 0 ? v : v.slice(0, dot); this.t[i] = dot < 0 ? -1 : +v.slice(dot + 1); this.c[i] = null;
  }
  has(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h && this.m[y * this.w + x] !== null; }
  matAt(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.m[y * this.w + x] : null; }
  clear(x, y) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) { const i = y * this.w + x; this.m[i] = null; this.c[i] = null; this.t[i] = -1; } }
  rect(x, y, w, h, v) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, v); }
  // a filled ellipse by pixel centres
  ell(cx, cy, rx, ry, v) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) this.put(x, y, v);
    }
  }
  ring(cx, cy, rx, ry, v, t = 1) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry, ix = (x + 0.5 - cx) / Math.max(0.5, rx - t), iy = (y + 0.5 - cy) / Math.max(0.5, ry - t);
      if (dx * dx + dy * dy <= 1 && ix * ix + iy * iy > 1) this.put(x, y, v);
    }
  }
  line(x0, y0, x1, y1, v, t = 1) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; for (let k = 0; k < t; k++) this.put(x + k, y, v); }
  }
  // rows y0..y1-1 filled between the [left, right) the profile gives
  rows(y0, y1, prof, v) { for (let y = y0; y < y1; y++) { const [l, r] = prof(y); for (let x = Math.round(l); x < Math.round(r); x++) this.put(x, y, v); } }
  // the picture: tones by position in each part, a dither of the face, the exact colours, the outline
  canvas(seed = 0, { outline = OUT, dither = 0.16 } = {}) {
    const w = this.w, h = this.h, c = makeCanvas(w + 2, h + 2), x = c.getContext('2d'), img = x.createImageData(w + 2, h + 2), d = img.data;
    const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    const cache = new Map(), col = (hex) => { let v = cache.get(hex); if (!v) cache.set(hex, (v = rgb(hex))); return v; };
    const put = (i, j, hex) => { const o = ((j + 1) * (w + 2) + i + 1) * 4, [r, g, b] = col(hex); d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255; };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i, m = this.m[k];
      if (m === null) continue;
      if (this.c[k]) { put(i, j, this.c[k]); continue; }
      const R = RAMP[m] || RAMP.stone;
      let t = this.t[k];
      if (t < 0) {
        const up = this.matAt(i, j - 1) !== m, dn = this.matAt(i, j + 1) !== m, lf = this.matAt(i - 1, j) !== m, rt = this.matAt(i + 1, j) !== m;
        t = up ? 3 : dn ? 0 : lf ? 2 : rt ? 0 : 1;
        if (t === 1) { const n = hash2(i, j, seed); if (n < dither * 0.5) t = 2; else if (n > 1 - dither * 0.5) t = 0; }
      }
      put(i, j, R[t]);
    }
    if (outline) for (let j = -1; j <= h; j++) for (let i = -1; i <= w; i++) {
      if (this.has(i, j)) continue;
      if (this.has(i - 1, j) || this.has(i + 1, j) || this.has(i, j - 1) || this.has(i, j + 1)) put(i, j, outline);
    }
    x.putImageData(img, 0, 0);
    return c;
  }
}
function flipped(c) {
  const f = makeCanvas(c.width, c.height), x = f.getContext('2d');
  x.translate(c.width, 0); x.scale(-1, 1); x.drawImage(c, 0, 0);
  return f;
}
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- the pieces
// w, h: the picture in px; at: where (x, y) is on it: 'ground' its bottom centre (on the floor), 'wall'
// its centre, 'ceil' its top centre (under the ceiling). r(k) is the piece's own random number, 0..1.
const PIECES = {
  // ---- the Iron Gaol
  straw: { w: 40, h: 10, at: 'ground', draw(P, r) {
    const top = [];
    for (let x = 0; x < P.w; x++) { const u = (x - P.w / 2) / (P.w / 2), hh = Math.round((P.h - 3) * Math.sqrt(Math.max(0, 1 - u * u)) * (0.8 + 0.2 * r(x)) + 1); top.push(P.h - hh); for (let y = P.h - hh; y < P.h; y++) P.put(x, y, 'straw'); }
    for (let k = 0; k < 16; k++) { const x = Math.round(3 + r(40 + k) * (P.w - 6)), y = top[x], dx = (r(60 + k) - 0.5) * 7; P.line(x, y + 1, x + dx, y - 1 - r(80 + k) * 2, 'straw.3'); }
    for (let k = 0; k < 10; k++) { const x = Math.round(4 + r(100 + k) * (P.w - 8)); P.put(x, top[x] + 2 + Math.floor(r(120 + k) * 3), 'straw.0'); }
  } },
  celldoor: { w: 30, h: 50, at: 'ground', draw(P, r) {
    P.rect(0, 0, 30, 50, 'iron');
    P.rect(3, 3, 24, 47, '#0a0b0f');
    for (let x = 6; x < 26; x += 5) P.rect(x, 3, 2, 47, 'iron');
    P.rect(3, 16, 24, 2, 'iron'); P.rect(3, 33, 24, 2, 'iron');
    P.rect(23, 23, 5, 7, 'bronze'); P.put(25, 26, '#120c06'); P.put(25, 27, '#120c06');
    for (const y of [6, 42]) P.rect(0, y, 5, 3, 'iron.3');
    for (const [x, y] of [[1, 1], [28, 1], [1, 48], [28, 48]]) P.put(x, y, 'iron.3');
  } },
  // floor-to-ceiling bars across an alcove: 2-px bars every 6 px between an iron sill and lintel
  cellbars: { w: 46, h: 94, at: 'ground', draw(P) {
    P.rect(0, 0, 46, 5, 'iron'); P.rect(0, 89, 46, 5, 'iron');
    for (let x = 2; x < 44; x += 6) P.rect(x, 5, 2, 84, 'iron');
    P.rect(0, 30, 46, 2, 'iron'); P.rect(0, 62, 46, 2, 'iron');
    for (let x = 2; x < 44; x += 6) { P.put(x, 2, 'iron.3'); P.put(x, 91, 'iron.3'); }
  } },
  bucket: { w: 14, h: 16, at: 'ground', draw(P) {
    P.ring(7, 5, 6, 5, 'iron'); for (let x = 0; x < 14; x++) for (let y = 5; y < 16; y++) P.clear(x, y);
    P.rows(5, 16, (y) => [1 + (y - 5) * 0.12, 13 - (y - 5) * 0.12], 'wood');
    P.rect(1, 7, 12, 1, 'iron'); P.rect(2, 13, 10, 1, 'iron');
    P.rect(2, 5, 10, 1, '#120c08');
  } },
  bars: { w: 36, h: 30, at: 'wall', draw(P) {
    P.rect(0, 0, 36, 30, 'stone');
    P.rows(3, 25, (y) => { const k = y < 9 ? Math.sqrt(Math.max(0, 1 - ((9 - y) / 6) ** 2)) : 1; return [18 - 13 * k, 18 + 13 * k]; }, '#0a0b0e');
    for (const x of [9, 15, 21, 27]) for (let y = 3; y < 25; y++) if (P.c[y * 36 + x] || P.c[y * 36 + x + 1]) { P.put(x, y, 'iron'); P.put(x + 1, y, 'iron'); }
    P.rect(0, 25, 36, 5, 'stone');
    for (const [x, y, w] of [[2, 8, 3], [30, 14, 4], [3, 19, 3]]) P.rect(x, y, w, 1, 'stone.0');
  } },
  shackles: { w: 22, h: 36, at: 'wall', draw(P, r) {
    P.rect(5, 0, 12, 4, 'iron'); P.put(7, 1, 'iron.3'); P.put(14, 1, 'iron.3');
    for (const [x0, len] of [[8, 24 + Math.round(r(1) * 4)], [14, 20 + Math.round(r(2) * 6)]]) {
      for (let y = 4; y < len; y++) { if ((y >> 1) & 1) P.put(x0, y, 'iron'); else { P.put(x0 - 1, y, 'iron'); P.put(x0 + 1, y, 'iron'); } }
      P.ring(x0, len + 3, 3.5, 3, 'iron');
    }
  } },
  // ---- the Casting Floor
  mould: { w: 54, h: 40, at: 'ground', draw(P, r) {
    const cx = 27;
    P.rect(1, 34, 52, 6, 'stone');
    P.rows(5, 34, (y) => { const u = (y - 5) / 29, hw = lerp(9, 23, Math.pow(u, 1.5)) + (y > 31 ? 1 : 0); return [cx - hw, cx + hw]; }, 'clay');
    P.rect(cx - 5, 0, 10, 6, 'clay'); P.rect(cx - 2, 1, 4, 2, '#140a06');
    for (const y of [14, 26]) { const hw = lerp(9, 23, Math.pow((y - 5) / 29, 1.5)); P.rect(Math.round(cx - hw), y, Math.round(hw * 2), 2, 'iron'); }
    for (let k = 0; k < 4; k++) { const x = cx - 14 + r(k) * 28, y = 8 + r(10 + k) * 20; P.line(x, y, x + (r(20 + k) - 0.5) * 6, y + 3, '#2a160c'); }
  } },
  bell: { w: 44, h: 40, at: 'ground', draw(P) {
    const cx = 22;
    P.rect(3, 34, 9, 6, 'stone'); P.rect(32, 34, 9, 6, 'stone');
    P.ring(cx, 4, 4, 4, 'bronze', 2); P.rect(cx - 6, 6, 12, 3, 'bronze');
    P.rows(8, 35, (y) => { const u = (y - 8) / 27, hw = lerp(7, 19, u * u) + (y > 31 ? 1.5 : 0); return [cx - hw, cx + hw]; }, 'bronze');
    for (const y of [12, 30]) P.rows(y, y + 1, () => { const u = (y - 8) / 27, hw = lerp(7, 19, u * u); return [cx - hw + 1, cx + hw - 1]; }, 'bronze.0');
    for (let y = 10; y < 32; y++) { const u = (y - 8) / 27, hw = lerp(7, 19, u * u); P.put(Math.round(cx - hw * 0.55), y, 'bronze.3'); }
  } },
  clay: { w: 30, h: 10, at: 'ground', draw(P, r) {
    for (let x = 0; x < 30; x++) { const u = (x - 15) / 15, hh = Math.round(7 * Math.sqrt(Math.max(0, 1 - u * u)) + 1); for (let y = 10 - hh; y < 10; y++) P.put(x, y, 'clay'); }
    P.ell(9, 3, 4, 3, 'clay'); P.ell(20, 4, 3.5, 2.5, 'clay');
    P.line(22, 1, 27, -2, 'iron'); P.rect(18, 2, 4, 2, 'iron');
    for (let k = 0; k < 5; k++) P.put(4 + Math.round(r(k) * 22), 6 + Math.round(r(10 + k) * 3), 'clay.0');
  } },
  tools: { w: 22, h: 50, at: 'ground', draw(P) {
    P.line(4, 0, 13, 41, 'iron', 2); P.ell(15, 44, 5, 4, 'iron'); P.rect(11, 41, 9, 2, 'iron.0');
    P.line(12, 2, 15, 49, 'iron'); P.line(15, 2, 20, 49, 'iron'); P.rect(11, 1, 6, 2, 'iron');
    P.rect(3, 0, 4, 3, 'wood');
  } },
  // ---- the Foundry
  crucible: { w: 34, h: 36, at: 'ground', draw(P) {
    const cx = 17;
    P.rect(6, 24, 3, 12, 'iron'); P.rect(25, 24, 3, 12, 'iron'); P.rect(4, 22, 26, 3, 'iron');
    P.rows(7, 26, (y) => { const hw = 12 - (y - 7) * 0.22 - (y > 23 ? (y - 23) * 1.5 : 0); return [cx - hw, cx + hw]; }, 'slag');
    P.rect(cx - 13, 5, 26, 3, 'iron'); P.rect(cx + 12, 4, 5, 2, 'iron');
    P.rect(cx - 11, 6, 22, 2, 'molten'); P.rect(cx - 6, 6, 10, 1, 'molten.3');
    P.rect(cx - 11, 12, 22, 1, 'slag.0'); P.rect(cx - 10, 19, 20, 1, 'slag.0');
  }, glow: { x: 0, y: -30, r: 84, color: '#ff8a3a', i: 1.15 } },
  slagcart: { w: 52, h: 34, at: 'ground', draw(P, r) {
    P.rows(10, 27, (y) => [2 + (y - 10) * 0.3, 50 - (y - 10) * 0.3], 'iron');
    P.rect(0, 9, 52, 3, 'iron');
    for (let x = 0; x < 52; x++) { const u = (x - 26) / 24, hh = Math.round(9 * Math.sqrt(Math.max(0, 1 - u * u)) * (0.75 + 0.25 * r(x))); for (let y = 9 - hh; y < 9; y++) P.put(x, y, 'slag'); }
    for (let k = 0; k < 6; k++) { const x = 10 + Math.round(r(60 + k) * 32); P.put(x, 5 + Math.round(r(70 + k) * 3), r(80 + k) < 0.5 ? '#ff8a2a' : '#c8501a'); }
    for (const wx of [13, 39]) { P.ell(wx, 28, 5.5, 5.5, 'iron'); P.ring(wx, 28, 5.5, 5.5, 'iron.0'); P.put(wx, 28, 'iron.3'); }
    for (const x of [6, 18, 34, 46]) P.put(x, 14, 'iron.3');
    P.rect(4, 19, 44, 1, 'iron.0');
  } },
  ingots: { w: 32, h: 12, at: 'ground', draw(P) {
    for (const [x, y] of [[0, 7], [11, 7], [22, 7], [5, 2], [16, 2]]) P.rows(y, y + 5, (j) => [x + (y + 5 - j > 4 ? 1 : 0), x + 10 - (y + 5 - j > 4 ? 1 : 0)], 'bronze');
  } },
  // ---- the Weir
  sluice: { w: 70, h: 68, at: 'ground', draw(P, r) {
    P.rect(0, 6, 8, 62, 'iron'); P.rect(62, 6, 8, 62, 'iron');
    P.rect(8, 12, 54, 50, 'wood');
    for (let x = 16; x < 62; x += 9) P.rect(x, 12, 1, 50, '#1e140c');
    P.rect(8, 24, 54, 3, 'iron'); P.rect(8, 46, 54, 3, 'iron');
    for (let x = 8; x < 62; x++) for (let y = 52; y < 62; y++) if (P.m[y * 70 + x] === 'wood' && !P.c[y * 70 + x]) P.put(x, y, 'wood.0');
    for (let x = 8; x < 62; x++) { const n = Math.round(r(x) * 3); for (let y = 0; y <= n; y++) P.put(x, 61 - y, 'moss'); }
    P.rect(0, 4, 70, 6, 'iron'); P.rect(34, 0, 2, 6, 'iron');
    P.ring(35, 3, 7, 3, 'iron'); P.put(35, 3, 'iron.3');
    for (const [x, y] of [[3, 14], [3, 40], [65, 14], [65, 40]]) P.put(x, y, 'iron.3');
  }, drip: { x: [-24, -4, 18], y: -6 } },
  moss: { w: 40, h: 30, at: 'ceil', draw(P, r) {
    P.rect(0, 0, 40, 3, 'moss');
    for (let k = 0; k < 11; k++) {
      let x = 1 + k * 3.6 + r(k) * 2; const len = 6 + r(20 + k) * 22;
      for (let y = 2; y < len; y++) { x += (r(40 + k * 31 + y) - 0.5) * 0.7; P.put(x, y, 'moss'); if (y < len * 0.5) P.put(x + 1, y, 'moss'); }
      if (r(60 + k) < 0.6) P.put(x, Math.round(len), '#a8d8e8');
    }
  }, drip: { x: [-10, 6], y: 22 } },
  // ---- the Undercroft
  loculus: { w: 64, h: 30, at: 'wall', draw(P, r) {
    P.rect(0, 0, 64, 30, 'stone');
    P.rows(4, 24, (y) => { const k = y < 7 ? (7 - y) : 0; return [4 + k, 60 - k]; }, '#0b0b10');
    P.ell(13, 18, 5, 5, 'cloth'); P.rows(14, 24, (y) => [13, 56 - Math.abs(y - 19) * 0.8], 'cloth');
    for (let x = 18; x < 54; x += 6) P.rect(x, 14 + (x % 4 === 0 ? 1 : 0), 1, 10, 'cloth.0');
    P.rect(0, 24, 64, 6, 'stone');
    for (const [x, y, w] of [[2, 3, 5], [50, 2, 6], [30, 27, 7]]) P.rect(x, y, w, 1, 'stone.0');
  } },
  coffin: { w: 52, h: 16, at: 'ground', draw(P) {
    P.rect(0, 4, 52, 12, 'wood'); P.rect(2, 1, 48, 4, 'wood');
    P.rect(0, 9, 52, 1, '#24160c');
    P.rect(10, 11, 6, 2, 'iron'); P.rect(36, 11, 6, 2, 'iron');
    for (const x of [0, 49]) { P.rect(x, 4, 3, 3, 'iron'); P.rect(x, 13, 3, 3, 'iron'); }
    P.rect(24, 1, 4, 1, 'bronze');
  } },
  urns: { w: 32, h: 20, at: 'ground', draw(P) {
    // each a neck, a shoulder and a belly, with a band round it; the ones in front are outlined off the
    // ones behind
    const urn = (cx, h, rw, m) => {
      const y0 = 20 - h, prof = (y) => { const u = (y - y0 - 2) / (h - 2), hw = rw * Math.sin(Math.PI * (0.18 + u * 0.72)) + 1; return [cx - hw, cx + hw]; };
      P.rect(cx - 2, y0, 4, 2, m); P.rows(y0 + 2, 20, prof, m);
      for (let y = y0 + 2; y < 20; y++) P.put(Math.round(prof(y)[0]) - 1, y, OUT);
      P.put(cx - 3, y0, OUT);
      P.rect(cx - rw + 1, y0 + Math.round(h * 0.45), rw * 2 - 2, 1, m + '.0');
    };
    urn(8, 19, 7, 'clay'); urn(26, 14, 5, 'clay'); urn(17, 10, 3, 'stone');
  } },
  // ---- the Rookery
  nest: { w: 36, h: 15, at: 'ground', draw(P, r) {
    // the back rim, the eggs sitting in the hollow, then the front of the bowl over their lower halves
    P.rows(4, 8, (y) => [3 + (8 - y), 33 - (8 - y)], 'wood');
    P.ell(13, 6, 3.5, 4.5, 'bone'); P.ell(20, 5.5, 3.5, 4.5, 'bone'); P.ell(26, 7, 3, 3.5, 'bone');
    for (const [x, y] of [[12, 4], [14, 7], [21, 3], [19, 6], [26, 6]]) P.put(x, y, '#7a6a50');
    P.rows(8, 15, (y) => { const u = (y - 8) / 7; return [1 + u * u * 7, 35 - u * u * 7]; }, 'wood');
    for (let k = 0; k < 16; k++) { const x = 2 + r(k) * 28, y = 8 + r(20 + k) * 5; P.line(x, y, x + 4 + r(40 + k) * 4, y + (r(60 + k) - 0.5) * 3, r(80 + k) < 0.5 ? 'wood.3' : 'wood.0'); }
    for (let k = 0; k < 4; k++) { const x = 3 + r(90 + k) * 30; P.line(x, 7, x + (r(95 + k) - 0.5) * 8, 4 + r(99 + k) * 2, 'wood.2'); }
  } },
  perch: { w: 14, h: 60, at: 'ground', draw(P) {
    P.rect(5, 8, 4, 52, 'wood'); P.rect(0, 9, 14, 3, 'wood');
    P.rect(6, 13, 1, 9, '#d8d8cc'); P.put(7, 15, '#d8d8cc'); P.put(2, 12, '#d8d8cc');
    P.line(10, 4, 12, 8, '#2e2828');
  } },
  crate: { w: 24, h: 22, at: 'ground', draw(P) {
    P.rect(0, 0, 24, 22, 'wood');
    P.rect(2, 7, 20, 1, '#24160c'); P.rect(2, 14, 20, 1, '#24160c');
    P.line(3, 19, 20, 2, 'wood.3', 2);
    for (const [x, y] of [[1, 1], [22, 1], [1, 20], [22, 20]]) P.put(x, y, 'iron.3');
  } },
  barrel: { w: 20, h: 26, at: 'ground', draw(P) {
    P.rows(0, 26, (y) => { const hw = 8 + Math.sin(Math.PI * y / 25) * 2; return [10 - hw, 10 + hw]; }, 'wood');
    for (const x of [-4, 0, 4]) for (let y = 1; y < 25; y++) P.put(10 + x * (1 + Math.sin(Math.PI * y / 25) * 0.25), y, '#24160c');
    for (const y of [3, 8, 17, 22]) P.rows(y, y + 2, (j) => { const hw = 8 + Math.sin(Math.PI * j / 25) * 2; return [10 - hw, 10 + hw]; }, 'iron');
  } },
  // ---- the Sump
  pipe: { w: 44, h: 44, at: 'wall', draw(P) {
    P.rect(0, 8, 32, 11, 'iron'); P.rect(22, 8, 11, 30, 'iron');
    P.rect(7, 6, 3, 15, 'iron'); P.rect(20, 35, 15, 3, 'iron');
    P.rect(24, 38, 7, 3, '#0a0c0a');
    for (let y = 41; y < 44; y++) P.put(27, y, '#5a8a2a');
    P.rect(24, 30, 2, 4, '#5a3418'); P.rect(12, 15, 3, 2, '#5a3418');
  }, drip: { x: [5], y: 20 } },
  grate: { w: 34, h: 32, at: 'wall', draw(P) {
    P.ell(17, 16, 16, 15.5, 'stone'); P.ell(17, 16, 12, 11.5, '#080a08');
    for (const x of [11, 17, 23]) for (let y = 4; y < 28; y++) if (P.c[y * 34 + x]) P.put(x, y, 'iron');
    for (let x = 5; x < 30; x++) if (P.c[16 * 34 + x]) P.put(x, 16, 'iron');
    for (const [x, y] of [[9, 25], [13, 26], [22, 26]]) P.put(x, y, '#3a5a20');
  } },
  // ---- the Reliquary
  case: { w: 26, h: 46, at: 'ground', draw(P) {
    P.rect(3, 34, 3, 12, 'wood'); P.rect(20, 34, 3, 12, 'wood'); P.rect(1, 30, 24, 5, 'wood');
    P.rect(2, 8, 22, 22, 'bronze'); P.rect(4, 10, 18, 20, '#141c26');
    P.ell(13, 21, 5, 4.5, 'bone'); P.rect(10, 24, 6, 3, 'bone'); P.put(11, 21, '#141c26'); P.put(15, 21, '#141c26'); P.put(13, 26, '#3a342c');
    P.rect(5, 27, 16, 3, 'velvet');
    P.line(6, 12, 9, 15, '#a8d0dc'); P.line(18, 12, 20, 14, '#a8d0dc');
    P.rect(0, 4, 26, 4, 'bronze'); P.rect(12, 0, 2, 4, 'bronze');
  } },
  candles: { w: 22, h: 42, at: 'ground', draw(P) {
    P.rect(10, 10, 2, 30, 'iron'); P.rect(5, 38, 12, 4, 'iron'); P.rect(2, 15, 18, 2, 'iron');
    for (const [x, y] of [[3, 13], [10, 8], [18, 13]]) { P.rect(x - 1, y, 4, 2, 'iron'); P.rect(x, y - 6, 2, 6, 'wax'); P.put(x, y - 7, '#ffd070'); P.put(x, y - 8, '#fff0b0'); }
  } },
  kneeler: { w: 40, h: 16, at: 'ground', draw(P) {
    P.rect(0, 5, 40, 3, 'wood'); P.rect(2, 8, 3, 8, 'wood'); P.rect(35, 8, 3, 8, 'wood');
    P.rect(4, 12, 32, 3, 'velvet'); P.rect(0, 0, 3, 5, 'wood'); P.rect(37, 0, 3, 5, 'wood');
  } },
  // ---- the Chandlery
  vat: { w: 60, h: 44, at: 'ground', draw(P, r) {
    P.rows(9, 44, (y) => [2 + (y - 9) * 0.04, 58 - (y - 9) * 0.04], 'wood');
    for (let x = 8; x < 56; x += 8) P.rect(x, 10, 1, 34, '#24160c');
    for (const y of [13, 26, 39]) P.rect(2, y, 56, 2, 'iron');
    P.rect(0, 7, 60, 3, 'wood'); P.rect(3, 6, 54, 2, 'wax.3');
    for (let k = 0; k < 7; k++) { const x = 4 + Math.round(r(k) * 52), len = 3 + Math.round(r(10 + k) * 10); P.rect(x, 9, 1 + (k & 1), len, 'wax'); }
    P.line(40, 6, 54, 0, 'wood', 2);
  } },
  tallow: { w: 34, h: 16, at: 'ground', draw(P) {
    for (const [x, y] of [[0, 10], [12, 10], [24, 10], [5, 4], [17, 4], [11, -1]]) P.rect(x, y, 10, 5, 'wax');
  } },
  rack: { w: 66, h: 40, at: 'wall', draw(P, r) {
    P.rect(0, 2, 66, 3, 'wood'); P.rect(0, 0, 3, 8, 'iron'); P.rect(63, 0, 3, 8, 'iron');
    for (let i = 0; i < 7; i++) { const x = 6 + i * 8; for (const dx of [0, 3]) { const len = 16 + Math.round(r(i * 2 + dx) * 12); P.rect(x + dx, 5, 1, 3, '#2a2420'); P.rect(x + dx, 8, 2, len, 'wax'); P.put(x + dx + 1, 8 + len, 'wax'); } }
  } },
  // ---- the Gallows Walk
  gibbet: { w: 32, h: 86, at: 'ground', draw(P) {
    P.rect(2, 0, 5, 86, 'wood'); P.rect(2, 3, 28, 4, 'wood'); P.line(7, 20, 19, 7, 'wood', 2);
    for (let y = 7; y < 24; y++) { if ((y >> 1) & 1) P.put(26, y, 'iron'); else { P.put(25, y, 'iron'); P.put(27, y, 'iron'); } }
    P.rows(24, 27, () => [20, 33], 'iron');
    for (let x = 20; x <= 32; x += 3) P.rect(x, 26, 1, 34, 'iron');
    P.rect(19, 42, 15, 1, 'iron'); P.rect(19, 59, 15, 3, 'iron');
    P.ell(25, 54, 3, 3, 'bone'); P.put(24, 54, '#2a2620'); P.rect(23, 57, 6, 1, 'bone');
  } },
  notice: { w: 20, h: 50, at: 'ground', draw(P, r) {
    P.rect(8, 0, 4, 50, 'wood');
    P.rect(1, 8, 12, 14, 'paper'); P.rect(9, 20, 10, 12, 'paper');
    for (let y = 11; y < 20; y += 2) P.rect(3, y, 6 + Math.round(r(y) * 3), 1, '#3a3428');
    for (let y = 23; y < 30; y += 2) P.rect(11, y, 5 + Math.round(r(y + 9) * 2), 1, '#3a3428');
    P.rect(15, 28, 2, 2, '#a02020'); P.put(6, 9, 'iron.3'); P.put(13, 21, 'iron.3');
  } },
  // ---- the Bellframe and the Crown
  rope: { w: 30, h: 11, at: 'ground', draw(P) {
    for (let k = 0; k < 4; k++) P.ring(15, 7, 14 - k * 3, 4 - k * 0.6, k & 1 ? 'rope.2' : 'rope', 1.6);
    P.line(27, 8, 30, 10, 'rope');
  } },
  timber: { w: 64, h: 18, at: 'ground', draw(P) {
    P.rect(0, 10, 64, 8, 'wood'); P.rect(5, 2, 54, 8, 'wood');
    P.rect(0, 13, 64, 1, '#24160c'); P.rect(5, 5, 54, 1, '#24160c');
    for (const [x, y] of [[1, 11], [6, 3]]) { P.ring(x + 3, y + 3, 3, 3, 'wood.3'); P.put(x + 3, y + 3, 'wood.0'); }
  } },
  smallbell: { w: 40, h: 48, at: 'ground', draw(P) {
    P.rect(2, 4, 4, 44, 'wood'); P.rect(34, 4, 4, 44, 'wood'); P.rect(0, 2, 40, 5, 'wood');
    P.rect(0, 44, 9, 4, 'wood'); P.rect(31, 44, 9, 4, 'wood');
    P.rect(17, 7, 6, 3, 'iron');
    P.rows(10, 31, (y) => { const u = (y - 10) / 21, hw = lerp(4.5, 11, u * u) + (y > 28 ? 1 : 0); return [20 - hw, 20 + hw]; }, 'bronze');
    for (let y = 12; y < 29; y++) { const u = (y - 10) / 21; P.put(Math.round(20 - lerp(4.5, 11, u * u) * 0.5), y, 'bronze.3'); }
    P.ell(20, 32, 2, 2, 'iron');
  } },
  pulley: { w: 22, h: 52, at: 'wall', draw(P) {
    P.rect(6, 0, 10, 5, 'iron');
    P.ring(11, 13, 8, 8, 'iron', 2); P.ell(11, 13, 2.5, 2.5, 'iron'); P.rect(10, 5, 2, 16, 'iron'); P.rect(3, 12, 16, 2, 'iron');
    P.rect(2, 13, 2, 39, 'rope'); P.rect(18, 13, 2, 26, 'rope'); P.rect(15, 39, 8, 9, 'iron');
  } },
  hammer: { w: 24, h: 54, at: 'ground', draw(P) {
    P.rect(13, 10, 3, 44, 'wood'); P.rect(12, 40, 5, 6, 'cloth');
    P.rect(5, 0, 19, 10, 'iron'); P.rect(5, 0, 2, 10, 'iron.3'); P.rect(9, 3, 11, 1, 'iron.0');
  } },
  // ---- the rest stop
  bench: { w: 48, h: 16, at: 'ground', draw(P) {
    P.rect(0, 5, 48, 3, 'wood'); P.rect(3, 8, 3, 8, 'wood'); P.rect(42, 8, 3, 8, 'wood'); P.rect(3, 11, 42, 1, 'wood.0');
  } },
};

export const DRESS_KINDS = Object.keys(PIECES);
const arts = new Map();
// A piece's picture (and its flipped twin), built the first time it is drawn: { cv, w, h, dx, dy, spec }
// where (dx, dy) is the picture's top left from the piece's anchor.
export function dressArt(kind, seed = 0, flip = false) {
  const spec = PIECES[kind]; if (!spec) return null;
  const v = ((seed | 0) % 6 + 6) % 6, key = kind + v;
  let a = arts.get(key);
  if (!a) {
    const P = new Pix(spec.w, spec.h), r = (k) => hash2(v * 131 + 7, k, 5113);
    spec.draw(P, r);
    const cv = P.canvas(v * 17 + 3);
    a = { cv, fl: null, w: spec.w, h: spec.h, spec };
    arts.set(key, a);
  }
  if (flip && !a.fl) a.fl = flipped(a.cv);
  const dx = -1 - Math.floor(spec.w / 2), dy = spec.at === 'ground' ? -spec.h - 1 : spec.at === 'wall' ? -1 - Math.floor(spec.h / 2) : -1;
  return { cv: flip ? a.fl : a.cv, w: spec.w, h: spec.h, dx, dy, spec };
}
export const dressSpec = (kind) => PIECES[kind] || null;

// ---------------------------------------------------------------- the treasure room's great chest
// Twice the size of a chest in the halls, on a stone plinth: dark oak under iron bands, a rounded lid, a
// brass lock plate; open, the lid stands back and the hoard shows.
const CHEST_W = 50, BODY_H = 20, LID_H = 13, PLINTH_W = 62, PLINTH_H = 12;
let grand = null;
export function grandChestArt() {
  if (grand) return grand;
  // the plinth
  const pl = new Pix(PLINTH_W, PLINTH_H);
  pl.rect(0, 0, PLINTH_W, 4, 'stone'); pl.rect(4, 4, PLINTH_W - 8, 6, 'stone'); pl.rect(1, 10, PLINTH_W - 2, 2, 'stone');
  pl.rect(14, 5, 1, 4, 'stone.0'); pl.rect(31, 5, 1, 4, 'stone.0'); pl.rect(47, 5, 1, 4, 'stone.0');
  // the body: planks under iron bands, corner brackets, a brass lock plate on the seam
  const body = (P, y0) => {
    P.rect(0, y0, CHEST_W, BODY_H, 'wood');
    for (let y = y0 + 5; y < y0 + BODY_H - 1; y += 5) P.rect(1, y, CHEST_W - 2, 1, '#24160c');
    for (const x of [6, CHEST_W - 10]) P.rect(x, y0, 4, BODY_H, 'iron');
    P.rect(0, y0, CHEST_W, 2, 'iron'); P.rect(0, y0 + BODY_H - 2, CHEST_W, 2, 'iron');
    for (const x of [7, CHEST_W - 9]) for (const y of [y0 + 5, y0 + 13]) P.put(x + 1, y, 'iron.3');
  };
  const closed = new Pix(CHEST_W, LID_H + BODY_H);
  closed.rows(0, LID_H, (y) => { const u = 1 - y / LID_H, hw = CHEST_W / 2 * Math.sqrt(Math.max(0, 1 - u * u * 0.85)); return [CHEST_W / 2 - hw, CHEST_W / 2 + hw]; }, 'wood');
  for (const x of [6, CHEST_W - 10]) for (let y = 0; y < LID_H; y++) if (closed.has(x, y) && closed.has(x + 3, y)) closed.rect(x, y, 4, 1, 'iron');
  for (let y = 4; y < LID_H; y += 4) for (let x = 0; x < CHEST_W; x++) if (closed.matAt(x, y) === 'wood' && closed.matAt(x, y - 1) === 'wood') closed.put(x, y, '#24160c');
  body(closed, LID_H);
  closed.rect(CHEST_W / 2 - 4, LID_H - 4, 8, 10, 'bronze'); closed.put(CHEST_W / 2 - 1, LID_H + 1, '#140a04'); closed.put(CHEST_W / 2, LID_H + 1, '#140a04'); closed.put(CHEST_W / 2 - 1, LID_H + 2, '#140a04');
  // open: the lid stood back above the body, its underside dark; the hoard heaped in the mouth
  const open = new Pix(CHEST_W, LID_H + BODY_H + 6);
  open.rect(2, 0, CHEST_W - 4, 9, 'wood'); open.rect(4, 2, CHEST_W - 8, 6, '#1c1008');
  for (const x of [6, CHEST_W - 10]) open.rect(x, 0, 4, 9, 'iron');
  open.rect(0, 9, CHEST_W, 3, 'iron');
  const top = LID_H + 6;
  for (let x = 2; x < CHEST_W - 2; x++) { const u = (x - CHEST_W / 2) / (CHEST_W / 2 - 2), hh = Math.round(6 * Math.sqrt(Math.max(0, 1 - u * u))); for (let y = top - hh; y < top + 1; y++) open.put(x, y, 'bronze'); }
  for (let k = 0; k < 9; k++) open.put(6 + ((k * 37) % (CHEST_W - 12)), top - 2 - (k % 3), 'bronze.3');
  body(open, top);
  open.rect(CHEST_W / 2 - 4, top - 1, 8, 6, 'bronze');
  grand = { plinth: pl.canvas(11), closed: closed.canvas(12), open: open.canvas(13), w: CHEST_W, plinthH: PLINTH_H, plinthW: PLINTH_W, closedH: LID_H + BODY_H, openH: LID_H + BODY_H + 6 };
  return grand;
}

// ---------------------------------------------------------------- the Sump's fungus
// A cluster of 6-10 caps on pale stems, the tall ones behind: each cap a dome in the glow colour with
// dark gills under it, a 1-px lit edge along its top and a small bright tip. up = 1 grows from a floor,
// -1 hangs from a ceiling (caps below their stems).
const clusters = new Map();
export function fungusArt(color, seed, up) {
  const v = ((Math.floor(seed * 7) % 5) + 5) % 5, key = color + v + up;
  let a = clusters.get(key);
  if (a) return a;
  const W = 40, H = 26, P = new Pix(W, H), r = (k) => hash2(v * 61 + 5, k, 9157);
  const body = mixHex(color, '#2a0820', 0.5), shade = mixHex(color, '#14040e', 0.72), edge = mixHex(color, '#ffffff', 0.35), tip = mixHex(color, '#ffffff', 0.78);
  const line = mixHex(color, '#05010a', 0.86), gill = mixHex(color, '#12020c', 0.8);
  const stem = mixHex(color, '#efe2ea', 0.66), stemD = mixHex(stem, '#3a2030', 0.45);
  // spread along the base, the tallest near the middle; the tall ones are drawn first (behind)
  const n = 6 + Math.floor(r(1) * 5), caps = [];
  for (let k = 0; k < n; k++) {
    const u = (k + 0.5) / n, cx = 4 + u * (W - 8) + (r(10 + k) - 0.5) * 3, mid = 1 - Math.abs(u - 0.5) * 2;
    const h = 3 + mid * 9 + r(20 + k) * 6, rad = 2 + mid * 2 + r(30 + k) * 1.8;
    caps.push({ cx: Math.round(Math.max(rad + 1, Math.min(W - rad - 2, cx))), h: Math.round(Math.min(H - 6, h)), rad });
  }
  caps.sort((a2, b) => b.h - a2.h);
  const tips = [];
  const Y = (y) => (up > 0 ? y : H - 1 - y);    // drawn growing up, mirrored for a ceiling
  const inCap = (x, y, c, top, ry, g = 0) => { const dx = (x - c.cx) / (c.rad + g), dy = (y + 0.5 - top) / (ry + g); return y <= top && dx * dx + dy * dy <= 1; };
  for (const c of caps) {
    const base = H - 1, top = base - c.h, ry = Math.max(1.6, c.rad * 0.65);
    for (let y = top; y <= base; y++) { P.put(c.cx, Y(y), stem); if (c.rad > 3.5) P.put(c.cx + 1, Y(y), stemD); }
    // a dark line round the cap first, so a cap in front stands off the one behind it
    for (let y = Math.floor(top - ry - 1); y <= top + 1; y++) for (let x = Math.floor(c.cx - c.rad - 1); x <= Math.ceil(c.cx + c.rad + 1); x++) {
      if (inCap(x, y, c, top + 1, ry, 1) && !inCap(x, y, c, top, ry)) P.put(x, Y(y), line);
    }
    for (let y = Math.floor(top - ry); y <= top; y++) for (let x = Math.floor(c.cx - c.rad); x <= Math.ceil(c.cx + c.rad); x++) {
      if (inCap(x, y, c, top, ry)) P.put(x, Y(y), x > c.cx + c.rad * 0.35 ? shade : body);
    }
    for (let x = Math.round(c.cx - c.rad) + 1; x <= Math.round(c.cx + c.rad) - 1; x++) P.put(x, Y(top + 1), gill);
    // the lit edge: the cap's upper outline, its left half brightest
    for (let x = Math.floor(c.cx - c.rad); x <= Math.ceil(c.cx + c.rad); x++) {
      let y = Math.floor(top - ry); while (y <= top && !inCap(x, y, c, top, ry)) y++;
      if (y <= top && x <= c.cx + 1) P.put(x, Y(y), edge);
    }
    const ty = Math.floor(top - ry) + (inCap(c.cx, Math.floor(top - ry), c, top, ry) ? 0 : 1);
    P.put(c.cx, Y(ty), tip); if (c.rad > 3.5) P.put(c.cx - 1, Y(ty), tip);
    tips.push([c.cx, Y(ty)]);
  }
  a = { cv: P.canvas(v, { outline: line }), w: W, h: H, tips, tip };
  clusters.set(key, a);
  return a;
}
