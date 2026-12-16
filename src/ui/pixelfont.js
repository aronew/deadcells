// Knell: the game's display face. A 9-pixel gothic pixel font built in code, so it looks the same on
// every machine and never falls back to a browser serif (no font files, no network). Titles, the boss
// card and bar, menu headings, the death screen and every floating combat number and word use it.
// Capitals only: lower case is set in capitals. Vertical stems are 2 px, joins and serifs 1 px.
// Text is drawn from cached canvases at 1 px per font pixel, then scaled up by a whole number of
// device pixels with smoothing off, so each font pixel stays a crisp square.

export const FONT_H = 9;
export const GLYPH = { shield: '\u26e8', heart: '\u2665', skull: '\u2620' };

const RAW = {
  A: ['..####..', '.##..##.', '.##..##.', '.##..##.', '.######.', '.##..##.', '.##..##.', '.##..##.', '###..###'],
  B: ['######..', '.##..##.', '.##..##.', '.##.##..', '.#####..', '.##..##.', '.##..##.', '.##..##.', '######..'],
  C: ['..#####', '.##...#', '.##....', '.##....', '.##....', '.##....', '.##....', '.##...#', '..#####'],
  D: ['#####...', '.##.##..', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##.##..', '#####...'],
  E: ['#######', '.##...#', '.##....', '.##..#.', '.#####.', '.##..#.', '.##....', '.##...#', '#######'],
  F: ['#######', '.##...#', '.##....', '.##..#.', '.#####.', '.##..#.', '.##....', '.##....', '####...'],
  G: ['..#####.', '.##...#.', '.##.....', '.##.....', '.##.####', '.##..##.', '.##..##.', '.##..##.', '..#####.'],
  H: ['###..###', '.##..##.', '.##..##.', '.##..##.', '.######.', '.##..##.', '.##..##.', '.##..##.', '###..###'],
  I: ['####', '.##.', '.##.', '.##.', '.##.', '.##.', '.##.', '.##.', '####'],
  J: ['..####', '...##.', '...##.', '...##.', '...##.', '...##.', '##.##.', '##.##.', '.###..'],
  K: ['###.###', '.##..#.', '.##.#..', '.####..', '.###...', '.####..', '.##.##.', '.##..##', '###.###'],
  L: ['####...', '.##....', '.##....', '.##....', '.##....', '.##....', '.##....', '.##...#', '#######'],
  M: ['###...###', '.##...##.', '.###.###.', '.#######.', '.##.#.##.', '.##...##.', '.##...##.', '.##...##.', '###...###'],
  N: ['###..###', '.##..##.', '.###.##.', '.###.##.', '.##.###.', '.##.###.', '.##..##.', '.##..##.', '###..###'],
  O: ['..####..', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '..####..'],
  P: ['######..', '.##..##.', '.##..##.', '.##..##.', '.#####..', '.##.....', '.##.....', '.##.....', '####....'],
  Q: ['..####..', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##.###.', '.##..##.', '..####.#'],
  R: ['######..', '.##..##.', '.##..##.', '.##..##.', '.#####..', '.##.##..', '.##..##.', '.##..##.', '###..###'],
  S: ['..####.', '.##..##', '.##....', '..##...', '...##..', '....##.', '.....##', '##...##', '.#####.'],
  T: ['########', '#..##..#', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...', '..####..'],
  U: ['###..###', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '..####..'],
  V: ['###..###', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '..####..', '..####..', '...##...'],
  W: ['###....###', '.##....##.', '.##....##.', '.##.##.##.', '.##.##.##.', '.##.##.##.', '.########.', '.###..###.', '.##....##.'],
  X: ['###..###', '.##..##.', '.##..##.', '..####..', '...##...', '..####..', '.##..##.', '.##..##.', '###..###'],
  Y: ['###..###', '.##..##.', '.##..##.', '.##..##.', '..####..', '...##...', '...##...', '...##...', '..####..'],
  Z: ['#######', '#....##', '....##.', '...##..', '..##...', '.##....', '##.....', '##....#', '#######'],
  0: ['.####.', '##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '.####.'],
  1: ['..##..', '.###..', '####..', '..##..', '..##..', '..##..', '..##..', '..##..', '######'],
  2: ['.####.', '##..##', '....##', '....##', '...##.', '..##..', '.##...', '##....', '######'],
  3: ['.####.', '##..##', '....##', '....##', '..###.', '....##', '....##', '##..##', '.####.'],
  4: ['....##', '...###', '..####', '.##.##', '##..##', '######', '....##', '....##', '....##'],
  5: ['######', '##....', '##....', '#####.', '....##', '....##', '....##', '##..##', '.####.'],
  6: ['.####.', '##..##', '##....', '##....', '#####.', '##..##', '##..##', '##..##', '.####.'],
  7: ['######', '##..##', '....##', '...##.', '...##.', '..##..', '..##..', '..##..', '..##..'],
  8: ['.####.', '##..##', '##..##', '##..##', '.####.', '##..##', '##..##', '##..##', '.####.'],
  9: ['.####.', '##..##', '##..##', '##..##', '.#####', '....##', '....##', '##..##', '.####.'],
  ' ': ['...', '...', '...', '...', '...', '...', '...', '...', '...'],
  '.': ['..', '..', '..', '..', '..', '..', '..', '##', '##'],
  ',': ['..', '..', '..', '..', '..', '..', '##', '##', '.#'],
  '!': ['##', '##', '##', '##', '##', '##', '..', '##', '##'],
  '?': ['.####.', '##..##', '....##', '...##.', '..##..', '..##..', '......', '..##..', '..##..'],
  "'": ['##', '##', '.#', '..', '..', '..', '..', '..', '..'],
  ':': ['..', '..', '##', '##', '..', '..', '##', '##', '..'],
  '-': ['....', '....', '....', '....', '####', '....', '....', '....', '....'],
  '+': ['......', '......', '..##..', '..##..', '######', '..##..', '..##..', '......', '......'],
  '/': ['....##', '....##', '...##.', '...##.', '..##..', '.##...', '.##...', '##....', '##....'],
  '%': ['##...##', '##..##.', '...##..', '...##..', '..##...', '..##...', '.##....', '##..##.', '#...##.'],
  '>': ['.....', '##...', '.##..', '..##.', '...##', '..##.', '.##..', '##...', '.....'],
  '<': ['.....', '...##', '..##.', '.##..', '##...', '.##..', '..##.', '...##', '.....'],
  '(': ['..##', '.##.', '##..', '##..', '##..', '##..', '##..', '.##.', '..##'],
  ')': ['##..', '.##.', '..##', '..##', '..##', '..##', '..##', '.##.', '##..'],
  '&': ['.###...', '##.##..', '##.##..', '.###...', '.##..##', '##.###.', '##..##.', '##.###.', '.###.##'],
  '\u00b7': ['..', '..', '..', '..', '##', '..', '..', '..', '..'],
  '\u2014': ['.......', '.......', '.......', '.......', '#######', '.......', '.......', '.......', '.......'],
  '\u26e8': ['.......', '#######', '#######', '#######', '#######', '.#####.', '.#####.', '..###..', '...#...'],
  '\u2665': ['.......', '.##.##.', '#######', '#######', '#######', '.#####.', '..###..', '...#...', '.......'],
  '\u2620': ['.#####.', '#######', '##.#.##', '##.#.##', '#######', '.##.##.', '..###..', '.#.#.#.', '.......'],
};
RAW['\u2013'] = RAW['-'];

// rows of bits, per glyph
const GLYPHS = new Map();
for (const [ch, rows] of Object.entries(RAW)) GLYPHS.set(ch, { w: rows[0].length, rows: rows.map((r) => [...r].map((c) => c === '#')) });

const norm = (str) => String(str).toUpperCase();
const glyph = (ch) => GLYPHS.get(ch) || GLYPHS.get(ch.normalize('NFD')[0]) || GLYPHS.get('?');

// width in font pixels, without the outline
export function textWidth(str, spacing = 1) {
  let w = 0, n = 0;
  for (const ch of norm(str)) { w += glyph(ch).w; n++; }
  return n ? w + (n - 1) * spacing : 0;
}

const hexes = new Map();
function rgb(h) {
  let v = hexes.get(h);
  if (!v) {
    const s = h.length === 4 ? h.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : h;
    v = [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
    hexes.set(h, v);
  }
  return v;
}

// A string as a canvas at 1 px per font pixel: the fill (one colour, [top, bottom] blended down the rows, or
// three or more colours laid in hard bands from the top, the way a pixel artist shades a title), a 1 px
// outline all round (diagonals too), and optionally a second dark row under it for weight.
const cache = new Map();
const MAX_CACHE = 600;
export function bake(str, fill = '#ffffff', outline = '#0b0710', shadow = true, spacing = 1) {
  const s = norm(str), key = s + '|' + fill + '|' + outline + '|' + shadow + '|' + spacing;
  let c = cache.get(key);
  if (c) { cache.delete(key); cache.set(key, c); return c; }
  const tw = textWidth(s, spacing), pad = outline ? 1 : 0, W = Math.max(1, tw + pad * 2), Hh = FONT_H + pad * 2 + (shadow && outline ? 1 : 0);
  const mask = new Uint8Array(W * Hh);
  let x = pad;
  for (const ch of s) {
    const g = glyph(ch);
    for (let r = 0; r < FONT_H; r++) for (let q = 0; q < g.w; q++) if (g.rows[r][q]) mask[(r + pad) * W + x + q] = 1;
    x += g.w + spacing;
  }
  c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!c) return null;
  c.width = W; c.height = Hh;
  const ctx = c.getContext('2d'), img = ctx.createImageData(W, Hh), d = img.data;
  const top = rgb(Array.isArray(fill) ? fill[0] : fill), bot = rgb(Array.isArray(fill) ? fill[1] : fill), ol = outline ? rgb(outline) : null;
  const bands = Array.isArray(fill) && fill.length >= 3 ? fill.map(rgb) : null;
  for (let y = 0; y < Hh; y++) for (let xx = 0; xx < W; xx++) {
    const i = y * W + xx, o = i * 4;
    if (mask[i]) {
      if (bands) { const b = bands[Math.min(bands.length - 1, Math.floor(clamp01((y - pad) / FONT_H) * bands.length))]; d[o] = b[0]; d[o + 1] = b[1]; d[o + 2] = b[2]; d[o + 3] = 255; continue; }
      const k = clamp01((y - pad) / (FONT_H - 1));
      d[o] = top[0] + (bot[0] - top[0]) * k; d[o + 1] = top[1] + (bot[1] - top[1]) * k; d[o + 2] = top[2] + (bot[2] - top[2]) * k; d[o + 3] = 255;
      continue;
    }
    if (!ol) continue;
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xq = xx + dx;
      if (yy >= 0 && yy < Hh && xq >= 0 && xq < W && mask[yy * W + xq]) { near = true; break; }
    }
    // the shadow row: the outline one pixel lower again
    if (!near && shadow && y > 0) for (let dx = -1; dx <= 1; dx++) { const xq = xx + dx, yy = y - 2; if (yy >= 0 && xq >= 0 && xq < W && mask[yy * W + xq]) { near = true; break; } }
    if (near) { d[o] = ol[0]; d[o + 1] = ol[1]; d[o + 2] = ol[2]; d[o + 3] = 255; }
  }
  ctx.putImageData(img, 0, 0);
  c.pad = pad;
  cache.set(key, c);
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
  return c;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Draws onto ctx in device pixels. (x, y) is the anchor: y is the baseline (the bottom of the
// capitals) and align is left / center / right. px is device pixels per font pixel (a whole number).
// Returns the drawn width in device pixels.
export function drawPixelText(ctx, str, x, y, px, o = {}) {
  const c = bake(str, o.fill || '#ffffff', o.outline === undefined ? '#0b0710' : o.outline, o.shadow !== false, o.spacing ?? 1);
  if (!c) return 0;
  px = Math.max(1, Math.round(px));
  const w = c.width * px, h = c.height * px, pad = c.pad * px;
  const ax = o.align === 'center' ? w / 2 : o.align === 'right' ? w - pad : pad;
  const prevS = ctx.imageSmoothingEnabled, prevA = ctx.globalAlpha;
  if (o.alpha !== undefined) ctx.globalAlpha = prevA * o.alpha;
  if (o.rot && Math.abs(o.rot) > 0.01) {
    // tilted: blow the pixels up square first, then turn the big copy with smoothing, so only the
    // edges soften and the font pixels stay square
    const big = scaled(c, px);
    ctx.save(); ctx.translate(Math.round(x), Math.round(y - FONT_H * px / 2)); ctx.rotate(o.rot);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(big, Math.round(-ax), Math.round(-FONT_H * px / 2 - pad));
    ctx.restore();
  } else {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(c, Math.round(x - ax), Math.round(y - FONT_H * px - pad), w, h);
  }
  ctx.imageSmoothingEnabled = prevS; ctx.globalAlpha = prevA;
  return w - pad * 2;
}

const bigCache = new Map();
function scaled(c, px) {
  const key = c; let m = bigCache.get(key);
  if (!m) { m = new Map(); bigCache.set(key, m); if (bigCache.size > 64) bigCache.delete(bigCache.keys().next().value); }
  let b = m.get(px);
  if (!b) {
    b = document.createElement('canvas'); b.width = c.width * px; b.height = c.height * px;
    const bx = b.getContext('2d'); bx.imageSmoothingEnabled = false; bx.drawImage(c, 0, 0, b.width, b.height);
    m.set(px, b);
  }
  return b;
}
