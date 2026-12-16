// Backdrops. Each biome has three painted layers (tools/backdrop/painted.mjs): a far one painted edge to
// edge and a middle and a near one on transparency, each darker and closer than the last. They slide at
// different speeds behind the play area, with coloured mist between them, shafts of light, low drifting
// fog and a soft flicker on the small lamps painted into them. Where a biome has no painted layers, the
// same three are drawn in code from kits.
import { mixHex, rgba, hash2, TAU } from '../core/util.js';
import { art, makeCanvas } from './art.js';

// A biome with no painted layers of its own borrows another's (its visuals' `art`), regraded harder
// through its own ramp (`grade`) so it reads as a different place; paint bg/<id>_far|mid|near to replace.
const artAlias = (biome) => (biome.visuals || {}).art || null;
// How far each layer slides with the camera: the kit's scroll factors (far 0.02-0.3, mid 0.4-0.7,
// near 0.8-0.95). Vertical travel is compressed, as the kit's scrollY is lower than its scrollX.
const DEPTH = { far: { z: 0.12 }, mid: { z: 0.45 }, near: { z: 0.8 } };
// Weather by biome, over the biome's own visuals.weather: the Gallows Walk is out on the walls in a storm
// (rain falling in front and behind, lightning washing the sky); the Crown's storm is seen through its
// windows and holes, its flashes lighting the room through the light map.
const WEATHER = { gallows: 'storm' };

// The kit's colour grading: a 256-entry ramp indexed by luma (0.299 R + 0.587 G + 0.114 B), its stops
// running dark to light from luma 0.10 to 0.59, blended with the original by the layer's scale
// (backgrounds 1; the playfield, props and characters are not graded here).
export function makeRamp(stops) {
  const lum = (c) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
  const cs = stops.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
  // set each stop to its place on the luma line, keeping its hue
  const n = cs.length;
  const fixed = cs.map((c, i) => {
    const want = 0.1 + (0.59 - 0.1) * (i / (n - 1)), have = Math.max(0.01, lum(c));
    let k = want / have, out = c.map((v) => v * k);
    const over = Math.max(...out);
    if (over > 255) { const extra = (want * 255 - lum(out.map((v) => Math.min(255, v))) * 255); out = out.map((v) => Math.min(255, v) + Math.max(0, extra) * 0.6); }
    return out.map((v) => Math.max(0, Math.min(255, v)));
  });
  const ramp = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = (i / 255) * (n - 1), a = Math.min(n - 2, Math.floor(t)), f = t - a;
    for (let c = 0; c < 3; c++) ramp[i * 3 + c] = fixed[a][c] + (fixed[a + 1][c] - fixed[a][c]) * f;
  }
  return ramp;
}
export function gradeCanvas(c, ramp, scale) {
  if (!scale) return c;
  const x = c.getContext('2d'), img = x.getImageData(0, 0, c.width, c.height), d = img.data;
  for (let o = 0; o < d.length; o += 4) {
    if (!d[o + 3]) continue;
    const i = Math.round(0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]) * 3;
    d[o] += (ramp[i] - d[o]) * scale; d[o + 1] += (ramp[i + 1] - d[o + 1]) * scale; d[o + 2] += (ramp[i + 2] - d[o + 2]) * scale;
  }
  x.putImageData(img, 0, 0);
  return c;
}
// a biome's ramp from its palette, dark to light, unless it names its own
export function biomeRamp(p, v = {}) {
  return makeRamp(v.ramp || [mixHex(p.sky[0], '#000000', 0.4), p.layers[2], p.layers[1], p.sky[1], p.haze]);
}

// Copy a painted layer onto a canvas and find its small lamps: tight clusters of near-white pixels.
// Big bright areas (windows, furnace mouths, the sun) are painted with their own glow and are left be.
function paintedLayer(img, k) {
  const w = img.width, h = img.height, c = makeCanvas(w, h), x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  const lamps = [];
  if (k === 'far') return { c, lamps };
  const q = x.getImageData(0, 0, w, h).data, cells = new Map();
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    const o = (y * w + xx) * 4;
    if (q[o + 3] < 200) continue;
    const r = q[o], g = q[o + 1], b = q[o + 2];
    if (r + g + b < 690 || Math.min(r, g) < 215) continue;   // warm white only
    const key = ((y >> 4) << 12) | (xx >> 4);
    const e = cells.get(key); if (e) { e.x += xx; e.y += y; e.n++; } else cells.set(key, { x: xx, y, n: 1 });
  }
  for (const e of cells.values()) if (e.n >= 2 && e.n <= 40) lamps.push({ x: e.x / e.n, y: e.y / e.n, r: Math.min(22, 8 + Math.sqrt(e.n) * 2.4) * (k === 'mid' ? 1 : 1.3), ph: hash2(e.x, e.y, 5) * TAU });
  return { c, lamps };
}
// Air between the play and each painted layer. The paintings are made soft and hazy already
// (tools/backdrop/painted.mjs); this only finishes the job, taking the last edge off each and sinking it
// a little into the biome's haze by its distance, so the far layer is a pale soft plane, the middle one a
// muted shape and the near one a dark, quiet silhouette. Detail and contrast belong to the play space.
const ATMOS = {
  far: { blur: 0.8, sat: 0.85, con: 0.9, haze: 0.16, dark: 0 },
  mid: { blur: 0.6, sat: 0.85, con: 0.9, haze: 0.12, dark: 0.08 },
  near: { blur: 0.4, sat: 0.85, con: 0.9, haze: 0.05, dark: 0.25 },
};
const HAS_FILTER = typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype;
function atmosphere(c, p, k, outdoor) {
  // indoors the far layer is only seen through holes in the back wall: keep it deeper and less washed out
  const A = outdoor || k !== 'far' ? ATMOS[k] : { ...ATMOS.far, haze: 0.08, dark: 0.2 }, w = c.width, h = c.height, src = makeCanvas(w, h), sx = src.getContext('2d');
  sx.drawImage(c, 0, 0);
  const x = c.getContext('2d');
  x.clearRect(0, 0, w, h);
  if (HAS_FILTER) {
    x.filter = `blur(${A.blur}px) saturate(${A.sat}) contrast(${A.con})`;
    x.drawImage(src, 0, 0);
    x.filter = 'none';
  } else {
    // no canvas filters here: at least take the detail down by drawing it at half size and back
    const half = makeCanvas(w >> 1, h >> 1), hx = half.getContext('2d');
    hx.imageSmoothingEnabled = true; hx.drawImage(src, 0, 0, w >> 1, h >> 1);
    x.imageSmoothingEnabled = true; x.drawImage(half, 0, 0, w, h);
  }
  x.globalCompositeOperation = 'source-atop';
  if (A.dark) { x.globalAlpha = A.dark; x.fillStyle = mixHex(p.deep, '#000000', 0.2); x.fillRect(0, 0, w, h); }
  // haze gathers low and thins high
  const g = x.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, rgba(p.haze, A.haze * 0.7)); g.addColorStop(1, rgba(p.haze, Math.min(1, A.haze * 1.3)));
  x.globalAlpha = 1; x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = 'source-over';
}

// a layer and its mirror image side by side, so it repeats without a seam
function mirrored(img) {
  const w = img.width, h = img.height, c = makeCanvas(w * 2, h), x = c.getContext('2d');
  x.drawImage(img, 0, 0); x.translate(w * 2, 0); x.scale(-1, 1); x.drawImage(img, 0, 0);
  return c;
}

const LW = 1024;                       // layers repeat every 1024px

function hexToRgbB(hex) { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
function layerCanvas(w, h, draw) { const c = makeCanvas(w, h); draw(c.getContext('2d'), w, h); return c; }
const R = (x, a, b, c, d) => x.fillRect(Math.round(a), Math.round(b), Math.round(c), Math.round(d));
const cut = (x, fn) => { x.save(); x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000'; x.strokeStyle = '#000'; fn(); x.restore(); };

function pier(x, cx, y0, y1, w) {
  R(x, cx - w / 2, y0, w, y1 - y0);
  R(x, cx - w / 2 - 3, y0, w + 6, 5); R(x, cx - w / 2 - 2, y0 + 5, w + 4, 3);
  R(x, cx - w / 2 - 3, y1 - 7, w + 6, 7);
}
// masonry from `top` down to the spring line, with an arched opening between x0 and x1
function archBand(x, x0, x1, top, spring, rise, pointed) {
  const m = (x0 + x1) / 2;
  x.beginPath(); x.moveTo(x0, top); x.lineTo(x1, top); x.lineTo(x1, spring);
  if (pointed) { x.quadraticCurveTo(x1, spring - rise * 0.72, m, spring - rise); x.quadraticCurveTo(x0, spring - rise * 0.72, x0, spring); }
  else x.bezierCurveTo(x1, spring - rise * 1.33, x0, spring - rise * 1.33, x0, spring);
  x.closePath(); x.fill();
}
function archPath(x, x0, x1, spring, rise, bottom, pointed) {
  const m = (x0 + x1) / 2;
  x.beginPath(); x.moveTo(x0, bottom); x.lineTo(x0, spring);
  if (pointed) { x.quadraticCurveTo(x0, spring - rise * 0.72, m, spring - rise); x.quadraticCurveTo(x1, spring - rise * 0.72, x1, spring); }
  else x.bezierCurveTo(x0, spring - rise * 1.33, x1, spring - rise * 1.33, x1, spring);
  x.lineTo(x1, bottom); x.closePath();
}
function chain(x, cx, y0, len) { for (let y = y0; y < y0 + len; y += 4) R(x, cx, y, 1, 3); }
function gear(x, cx, cy, r, teeth) {
  x.beginPath(); x.arc(cx, cy, r * 0.88, 0, TAU); x.fill();
  for (let i = 0; i < teeth; i++) { x.save(); x.translate(cx, cy); x.rotate((i / teeth) * TAU); x.fillRect(r * 0.82, -r * 0.09, r * 0.2, r * 0.18); x.restore(); }
  cut(x, () => { x.beginPath(); x.arc(cx, cy, r * 0.7, 0, TAU); x.fill(); });
  x.beginPath(); x.arc(cx, cy, r * 0.2, 0, TAU); x.fill();
  for (let i = 0; i < 6; i++) { x.save(); x.translate(cx, cy); x.rotate((i / 6) * TAU + 0.3); x.fillRect(0, -r * 0.05, r * 0.74, r * 0.1); x.restore(); }
}
function bookcase(x, bx, by, w, h, seed) {
  R(x, bx, by, w, h); R(x, bx - 2, by - 3, w + 4, 3);
  const rows = Math.max(2, Math.round(h / 22)), rh = (h - 4) / rows;
  for (let r = 0; r < rows; r++) {
    const y = by + 3 + r * rh;
    cut(x, () => R(x, bx + 3, y, w - 6, rh - 3));
    for (let k = 0; k + 3 < w - 6; k += 3) {
      const v = hash2(k, r, seed);
      if (v < 0.72) { const bh = (rh - 5) * (0.45 + v * 0.7); R(x, bx + 3 + k, y + rh - 3 - bh, v < 0.2 ? 3 : 2, bh); }
    }
  }
}
function tower(x, tx, base, w, h, seed, flag) {
  const top = base - h, v = hash2(seed, 1, 9);
  R(x, tx, top, w, h);
  if (v < 0.4) { x.beginPath(); x.moveTo(tx - 3, top); x.lineTo(tx + w / 2, top - w * (0.8 + v)); x.lineTo(tx + w + 3, top); x.closePath(); x.fill(); }
  else if (v < 0.75) { R(x, tx - 3, top - 4, w + 6, 6); for (let k = -3; k < w + 3; k += 10) R(x, tx + k, top - 10, 6, 7); }
  else { x.beginPath(); x.moveTo(tx, top); x.lineTo(tx + w * 0.2, top - 14); x.lineTo(tx + w * 0.38, top - 4); x.lineTo(tx + w * 0.6, top - 26); x.lineTo(tx + w * 0.75, top - 9); x.lineTo(tx + w, top - 18); x.lineTo(tx + w, top); x.closePath(); x.fill(); }
  const n = 1 + ((hash2(seed, 2, 9) * 3) | 0);
  cut(x, () => { for (let k = 0; k < n; k++) { const wx = tx + w * (0.3 + 0.4 * hash2(seed, 3 + k, 9)), wy = top + 26 + k * (h * 0.22); archPath(x, wx - 4, wx + 4, wy, 7, wy + 16, true); x.fill(); } });
  if (flag && v >= 0.4 && v < 0.75) {
    const fx = tx + w / 2; R(x, fx, top - 44, 1, 36);
    x.beginPath(); x.moveTo(fx + 1, top - 44); x.lineTo(fx + 30, top - 38); x.lineTo(fx + 18, top - 35); x.lineTo(fx + 32, top - 30); x.lineTo(fx + 1, top - 30); x.closePath(); x.fill();
  }
}

// ---------------------------------------------------------------- the kits (d: 0 far, 1 mid, 2 near)
const KITS = {
  // vaulted halls: arcades, galleries, shelving, old machinery
  hall(x, W, H, d, s, lit) {
    const h = (i, k) => hash2(i, k, s);
    if (d === 0) {
      for (let i = 0; i < 8; i++) {
        const cx = i * 128 + 64;
        pier(x, cx, 0, H, 12);
        archBand(x, cx + 5, cx + 123, 0, 150, 80, true);
        R(x, cx, 262, 128, 6);
        archBand(x, cx + 5, cx + 123, 268, 322, 46, true);
      }
    } else if (d === 1) {
      for (let i = 0; i < 3; i++) gear(x, 150 + i * 340 + h(i, 1) * 110, 70 + h(i, 2) * 150, 52 + h(i, 3) * 54, 10 + ((h(i, 4) * 6) | 0));
      for (let i = 0; i < 4; i++) {
        const cx = i * 256 + 40;
        pier(x, cx, 0, H, 24);
        archBand(x, cx + 11, cx + 245, 0, 118, 96, true);
      }
      R(x, 0, 318, W, 8); R(x, 0, 304, W, 2);
      for (let k = 0; k < W; k += 8) R(x, k, 306, 2, 12);
      for (let i = 0; i < 8; i++) {
        const w = 38 + h(i, 5) * 44, hg = 50 + h(i, 6) * 64;
        if (h(i, 7) < 0.7) bookcase(x, i * 128 + 14 + h(i, 8) * 40, 318 - hg, w, hg, s + i);
        const w2 = 46 + h(i, 9) * 50, hg2 = 70 + h(i, 10) * 80;
        if (h(i, 11) < 0.6) bookcase(x, i * 128 + 20 + h(i, 12) * 50, H - hg2, w2, hg2, s + 40 + i);
      }
    } else {
      R(x, 0, 0, W, 9);
      for (let k = 0; k < 40; k++) { const px = h(k, 13) * W, len = 6 + h(k, 14) * 30; R(x, px, 8, 2, len); R(x, px, 8 + len, 1, 4); }
      for (let i = 0; i < 2; i++) pier(x, i * 512 + 130, 0, H, 44);
      for (let i = 0; i < 5; i++) {
        const cx = 40 + i * 205 + h(i, 15) * 90, len = 50 + h(i, 16) * 150;
        chain(x, cx, 0, len);
        R(x, cx - 5, len, 11, 3); R(x, cx - 4, len + 3, 9, 12); R(x, cx - 5, len + 15, 11, 2);
        cut(x, () => R(x, cx - 2, len + 5, 5, 8));
        lit.push({ x: cx + 0.5, y: len + 9, r: 30 });
      }
      for (let i = 0; i < 3; i++) { const w = 70 + h(i, 17) * 50, hg = 120 + h(i, 18) * 90; bookcase(x, 300 + i * 330 + h(i, 19) * 60, H - hg, w, hg, s + 80 + i); }
    }
  },
  // drains and cisterns: vaults, pipework, grates
  works(x, W, H, d, s, lit) {
    const h = (i, k) => hash2(i, k, s);
    if (d === 0) {
      const bay = W / 5;
      R(x, 0, 60, W, H - 60);
      cut(x, () => { for (let i = 0; i < 5; i++) { archPath(x, i * bay + 24, (i + 1) * bay - 24, 250, 118, H, false); x.fill(); } });
      for (let i = 0; i < 5; i++) { R(x, i * bay + 60 + h(i, 1) * 30, 100, 5, H); R(x, i * bay + 120 + h(i, 2) * 30, 100, 3, H); }
      R(x, 0, 60, W, 5);
    } else if (d === 1) {
      const ys = [52, 148, 262, 398];
      ys.forEach((y0, i) => {
        const th = 12 + h(i, 3) * 11, y = y0 + h(i, 4) * 24;
        R(x, 0, y, W, th);
        for (let k = 0; k < 11; k++) R(x, k * 93 + h(i * 20 + k, 5) * 30, y - 3, 6, th + 6);
      });
      for (let i = 0; i < 6; i++) {
        const px = 40 + i * 170 + h(i, 6) * 80, th = 10 + h(i, 7) * 9, a = ys[(h(i, 8) * 3) | 0], b = ys[1 + ((h(i, 9) * 3) | 0)];
        R(x, px, Math.min(a, b), th, Math.abs(b - a) + 30);
        R(x, px - 3, Math.min(a, b) + 20, th + 6, 6);
      }
      for (let i = 0; i < 4; i++) {
        const gx = 90 + i * 250 + h(i, 10) * 80, gy = 190 + h(i, 11) * 140, r = 15 + h(i, 12) * 8;
        x.beginPath(); x.arc(gx, gy, r + 5, 0, TAU); x.fill();
        cut(x, () => { x.beginPath(); x.arc(gx, gy, r, 0, TAU); x.fill(); });
        for (let k = -r; k <= r; k += 6) R(x, gx + k - 1, gy - r, 2, r * 2);
        for (let y = gy + r + 4; y < gy + r + 30 + h(i, 13) * 70; y += 6) R(x, gx, y, 1, 3);
      }
    } else {
      R(x, 0, 12, W, 30);
      for (let k = 0; k < 9; k++) R(x, k * 120 + h(k, 14) * 30, 8, 9, 38);
      for (let i = 0; i < 2; i++) { const px = 170 + i * 520; R(x, px, 0, 34, H); R(x, px - 4, 120 + i * 70, 42, 10); R(x, px - 4, 320 - i * 40, 42, 10); }
      for (let k = 0; k < 46; k++) { const px = h(k, 15) * W, len = 4 + h(k, 16) * 26; R(x, px, 42, 2, len); R(x, px, 42 + len, 1, 5); }
      for (let i = 0; i < 4; i++) { const cx = 60 + i * 250 + h(i, 17) * 100, len = 70 + h(i, 18) * 120; chain(x, cx, 42, len); x.beginPath(); x.arc(cx, 42 + len + 5, 5, 0.2, Math.PI * 1.3); x.lineWidth = 2; x.strokeStyle = x.fillStyle; x.stroke(); }
    }
  },
  // open air: broken towers, wall-walks, pennants
  ruins(x, W, H, d, s) {
    const h = (i, k) => hash2(i, k, s);
    if (d === 0) {
      for (let i = 0; i < 9; i++) tower(x, i * 114 + h(i, 1) * 40, H, 24 + h(i, 2) * 22, 170 + h(i, 3) * 200, s + i, false);
      R(x, 0, H - 118, W, 12);
      for (let k = 0; k < W; k += 64) { R(x, k, H - 106, 12, 106); archBand(x, k + 12, k + 64, H - 108, H - 78, 22, false); }
    } else if (d === 1) {
      for (let i = 0; i < 5; i++) {
        const tx = i * 205 + h(i, 4) * 60, w = 56 + h(i, 5) * 44, hg = 210 + h(i, 6) * 200;
        tower(x, tx, H, w, hg, s + 20 + i, true);
        if (h(i, 7) < 0.6) { const wy = H - 120 - h(i, 8) * 70; R(x, tx + w, wy, 205 - w, H - wy); for (let k = 0; k < 205 - w; k += 14) R(x, tx + w + k, wy - 7, 8, 7); }
      }
    } else {
      for (let i = 0; i < 2; i++) {
        const tx = 70 + i * 520 + h(i, 9) * 60, w = 140 + h(i, 10) * 60, hg = 280 + h(i, 11) * 170, top = H - hg;
        R(x, tx, top, w, hg);
        x.beginPath(); x.moveTo(tx, top); x.lineTo(tx + w * 0.12, top - 30); x.lineTo(tx + w * 0.3, top - 8); x.lineTo(tx + w * 0.45, top - 46); x.lineTo(tx + w * 0.62, top - 16); x.lineTo(tx + w * 0.8, top - 34); x.lineTo(tx + w, top); x.closePath(); x.fill();
        cut(x, () => { archPath(x, tx + w * 0.3, tx + w * 0.7, top + 150, 34, top + 250, true); x.fill(); archPath(x, tx + w * 0.42, tx + w * 0.58, top + 50, 12, top + 84, true); x.fill(); });
        // a torn banner on a pole
        R(x, tx + w, top + 40, 34, 3);
        x.beginPath(); x.moveTo(tx + w + 6, top + 43); x.lineTo(tx + w + 30, top + 43); x.lineTo(tx + w + 28, top + 96); x.lineTo(tx + w + 22, top + 84); x.lineTo(tx + w + 17, top + 108); x.lineTo(tx + w + 11, top + 88); x.lineTo(tx + w + 6, top + 100); x.closePath(); x.fill();
      }
      for (let i = 0; i < 3; i++) { const bx = 330 + i * 300 + h(i, 12) * 40; R(x, bx, H - 60 - h(i, 13) * 40, 18, 110); R(x, bx + 18, H - 40, 16, 60); }
    }
  },
  // foundries: stacks, cranes, crucibles, girders
  forge(x, W, H, d, s, lit) {
    const h = (i, k) => hash2(i, k, s);
    if (d === 0) {
      for (let i = 0; i < 7; i++) {
        const cx = i * 146 + 40 + h(i, 1) * 50, bw = 40 + h(i, 2) * 30, hg = 250 + h(i, 3) * 200, top = H - hg;
        x.beginPath(); x.moveTo(cx - bw / 2, H); x.lineTo(cx - bw * 0.3, top); x.lineTo(cx + bw * 0.3, top); x.lineTo(cx + bw / 2, H); x.closePath(); x.fill();
        R(x, cx - bw * 0.36, top - 5, bw * 0.72, 7); R(x, cx - bw * 0.4, top + hg * 0.3, bw * 0.8, 4);
      }
      for (let i = 0; i < 2; i++) { const cx = 220 + i * 500 + h(i, 4) * 80, r = 80 + h(i, 5) * 40; x.beginPath(); x.arc(cx, H, r, Math.PI, 0); x.fill(); R(x, cx - 10, H - r - 40, 20, 50); }
    } else if (d === 1) {
      R(x, 0, 44, W, 10); R(x, 0, 60, W, 3);
      for (let i = 0; i < 5; i++) {
        const cx = 60 + i * 205 + h(i, 6) * 80, len = 70 + h(i, 7) * 150;
        R(x, cx - 12, 38, 24, 22); chain(x, cx - 4, 60, len); chain(x, cx + 4, 60, len);
        if (h(i, 8) < 0.55) {
          const y = 60 + len;
          x.beginPath(); x.moveTo(cx - 22, y); x.lineTo(cx + 22, y); x.lineTo(cx + 15, y + 34); x.lineTo(cx - 15, y + 34); x.closePath(); x.fill();
          R(x, cx - 25, y - 2, 50, 4);
          lit.push({ x: cx, y: y - 3, r: 40, w: 36, h: 3 });
        } else { x.beginPath(); x.arc(cx, 60 + len + 7, 7, 0.1, Math.PI * 1.25); x.lineWidth = 3; x.strokeStyle = x.fillStyle; x.stroke(); }
      }
      for (let i = 0; i < 3; i++) {
        const bx = 110 + i * 340 + h(i, 9) * 60, bw = 110, bh = 110 + h(i, 10) * 40;
        R(x, bx, H - bh, bw, bh); R(x, bx - 5, H - bh - 6, bw + 10, 8); R(x, bx + bw * 0.6, H - bh - 70, 22, 70);
        lit.push({ x: bx + bw / 2, y: H - bh * 0.42, r: 70, arch: [bx + 28, bx + bw - 28, H - bh * 0.5, 24, H - 16] });
      }
    } else {
      R(x, 0, 6, W, 8); R(x, 0, 56, W, 8);
      x.lineWidth = 5; x.strokeStyle = x.fillStyle;
      for (let k = 0; k < W; k += 64) { x.beginPath(); x.moveTo(k, 60); x.lineTo(k + 32, 10); x.lineTo(k + 64, 60); x.stroke(); R(x, k - 3, 6, 6, 58); }
      for (let i = 0; i < 2; i++) { const px = 190 + i * 540; R(x, px, 0, 10, H); R(x, px + 28, 0, 10, H); for (let y = 70; y < H; y += 46) { x.beginPath(); x.moveTo(px + 5, y); x.lineTo(px + 33, y + 46); x.stroke(); R(x, px, y, 38, 5); } }
      for (let i = 0; i < 4; i++) { const cx = 70 + i * 250 + h(i, 11) * 90, len = 60 + h(i, 12) * 130; chain(x, cx, 64, len); x.beginPath(); x.arc(cx, 64 + len + 6, 6, 0.1, Math.PI * 1.25); x.lineWidth = 3; x.stroke(); x.lineWidth = 5; }
    }
  },
  // great naves: lancet windows, clustered columns, hangings, candles
  nave(x, W, H, d, s, lit) {
    const h = (i, k) => hash2(i, k, s);
    if (d === 0) {
      R(x, 0, 0, W, H);
      cut(x, () => {
        for (let i = 0; i < 8; i++) {
          const cx = i * 128 + 64;
          if (i % 4 === 2) { x.beginPath(); x.arc(cx, 120, 48, 0, TAU); x.fill(); archPath(x, cx - 22, cx + 22, 230, 30, H - 50, true); x.fill(); }
          else { archPath(x, cx - 24, cx + 24, 130, 54, H - 50, true); x.fill(); }
        }
      });
      for (let i = 0; i < 8; i++) {
        const cx = i * 128 + 64;
        if (i % 4 === 2) { for (let k = 0; k < 8; k++) { x.save(); x.translate(cx, 120); x.rotate((k / 8) * TAU); x.fillRect(0, -1.5, 48, 3); x.restore(); } x.beginPath(); x.arc(cx, 120, 12, 0, TAU); x.fill(); }
        R(x, cx - 1.5, 80, 3, H);
        for (let y = 180; y < H - 50; y += 56) R(x, cx - 24, y, 48, 3);
      }
    } else if (d === 1) {
      for (let i = 0; i < 4; i++) {
        const cx = i * 256 + 50;
        R(x, cx - 16, 0, 8, H); pier(x, cx, 0, H, 14); R(x, cx + 8, 0, 8, H);
        archBand(x, cx + 16, cx + 240, 0, 132, 112, true);
      }
      for (let i = 0; i < 5; i++) {
        const cx = 120 + i * 200 + h(i, 1) * 70, len = 120 + h(i, 2) * 130;
        chain(x, cx, 0, len);
        x.beginPath(); x.moveTo(cx - 7, len); x.lineTo(cx + 8, len); x.lineTo(cx + 5, len + 12); x.lineTo(cx - 4, len + 12); x.closePath(); x.fill();
        lit.push({ x: cx + 0.5, y: len - 2, r: 26 });
      }
    } else {
      for (let i = 0; i < 2; i++) pier(x, i * 512 + 150, 0, H, 48);
      for (let i = 0; i < 5; i++) {
        const bx = 20 + i * 205 + h(i, 3) * 80, len = 130 + h(i, 4) * 100, w = 24 + h(i, 5) * 10;
        R(x, bx - 3, 0, w + 6, 4);
        x.beginPath(); x.moveTo(bx, 0); x.lineTo(bx + w, 0); x.lineTo(bx + w - 2, len); x.lineTo(bx + w / 2, len - 14); x.lineTo(bx + 2, len); x.closePath(); x.fill();
      }
      for (let i = 0; i < 4; i++) {
        const cx = 60 + i * 255 + h(i, 6) * 90, hg = 60 + h(i, 7) * 40, y = H - hg;
        R(x, cx - 1, y, 3, hg); R(x, cx - 9, y, 19, 2); R(x, cx - 6, H - 4, 13, 4);
        for (const k of [-8, 0, 8]) { R(x, cx + k - 1, y - 6, 3, 6); lit.push({ x: cx + k + 0.5, y: y - 8, r: 16 }); }
      }
    }
  },
};

export class Background {
  constructor(biome, vw, vh) {
    const p = biome.palette; this.pal = p; this.vw = vw; this.vh = vh;
    this.vis = biome.visuals || {};
    this.ramp = biomeRamp(p, this.vis);
    // weather: lightning bursts of 3-7 flashes every 3-7 s, 0.1-0.3 s apart, the first a second or so in
    this.weather = WEATHER[biome.id] || this.vis.weather || null;
    this.open = !!biome.outdoor;
    this.storm = this.weather === 'storm' ? { next: 1 + Math.random() * 0.5, flashes: [], last: null, bolt: null } : null;
    this.flash = 0;
    const seed = biome.id.length * 131 + (biome.depth + 1) * 17 + 7;
    this.fog = layerCanvas(512, 96, (x) => {
      for (let k = 0; k < 26; k++) {
        const fx = (hash2(k, 11, seed) * 512) | 0, fy = 22 + hash2(k, 12, seed) * 54, r = 30 + hash2(k, 13, seed) * 60;
        for (const dx of [-512, 0, 512]) {
          const g = x.createRadialGradient(fx + dx, fy, 2, fx + dx, fy, r);
          g.addColorStop(0, rgba(p.haze, 0.2)); g.addColorStop(1, rgba(p.haze, 0));
          x.fillStyle = g; x.fillRect(fx + dx - r, 0, r * 2, 96);
        }
      }
      // feather the top so the band has no edge where it starts
      const m = x.createLinearGradient(0, 0, 0, 96);
      m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(0.5, 'rgba(0,0,0,1)');
      x.globalCompositeOperation = 'destination-in'; x.fillStyle = m; x.fillRect(0, 0, 512, 96);
      x.globalCompositeOperation = 'source-over';
    });
    const pick = (l) => art(`bg/${biome.id}_${l}`) || (artAlias(biome) ? art(`bg/${artAlias(biome)}_${l}`) : null);
    const far = pick('far');
    if (far) { this.buildArt(p, seed, vw, vh, pick); return; }
    const kit = KITS[p.kit] || KITS.hall;
    const H = this.lh = vh + 160;
    const outdoor = p.kit === 'ruins';
    // ---- sky: three stops and a pool of light low down
    this.sky = layerCanvas(vw, Math.round(vh * 1.35), (x, w, h) => {
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, p.sky[0]); g.addColorStop(0.52, p.sky[1]); g.addColorStop(1, p.sky[2]);
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      const r = x.createRadialGradient(w * 0.5, h * 0.92, 10, w * 0.5, h * 0.92, w * 0.62);
      r.addColorStop(0, rgba(mixHex(p.sky[2], '#ffffff', 0.35), 0.55)); r.addColorStop(1, rgba(p.sky[2], 0));
      x.fillStyle = r; x.fillRect(0, 0, w, h);
    });
    this.orb = p.orb ? layerCanvas(260, 260, (x) => {
      const g = x.createRadialGradient(130, 130, 4, 130, 130, 130);
      g.addColorStop(0, rgba(p.orb, 1)); g.addColorStop(0.3, rgba(p.orb, 1)); g.addColorStop(0.32, rgba(p.orb, 0.38)); g.addColorStop(1, rgba(p.orb, 0));
      x.fillStyle = g; x.fillRect(0, 0, 260, 260);
    }) : null;
    this.stars = p.stars ? layerCanvas(LW, vh, (x) => {
      for (let k = 0; k < 150; k++) { x.fillStyle = `rgba(255,255,255,${0.15 + hash2(k, 1, seed) * 0.6})`; x.fillRect((hash2(k, 2, seed) * LW) | 0, (hash2(k, 3, seed) * vh * 0.7) | 0, 1, 1); }
    }) : null;
    this.clouds = outdoor ? layerCanvas(LW, 220, (x) => {
      x.fillStyle = rgba(mixHex(p.sky[2], '#ffffff', 0.45), 0.4);
      for (const dx of [-LW, 0, LW]) for (let k = 0; k < 14; k++) {
        const cx = hash2(k, 4, seed) * LW + dx, cy = 20 + hash2(k, 5, seed) * 170, w = 60 + hash2(k, 6, seed) * 150;
        for (let j = 0; j < 4; j++) { x.beginPath(); x.ellipse(cx + (j - 1.5) * w * 0.22, cy + (j % 2) * 4, w * 0.3, 5 + hash2(k, 7 + j, seed) * 5, 0, 0, TAU); x.fill(); }
      }
    }) : null;
    // ---- three silhouette layers
    const mk = (d) => layerCanvas(LW, H, (x, w, h) => {
      const lit = [];
      for (const dx of [-w, 0, w]) { x.save(); x.translate(dx, 0); x.fillStyle = p.layers[d]; x.strokeStyle = p.layers[d]; kit(x, w, h, d, seed + d * 97, dx === 0 ? lit : []); x.restore(); }
      // air between us and it: haze gathers low, shadow high
      x.globalCompositeOperation = 'source-atop';
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, rgba(p.sky[0], 0.3 - d * 0.06)); g.addColorStop(0.35, rgba(p.sky[0], 0)); g.addColorStop(0.55, rgba(p.haze, 0)); g.addColorStop(1, rgba(p.haze, 0.42 - d * 0.12));
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      // small lights that belong to the scenery
      x.globalCompositeOperation = 'lighter';
      for (const dx of [-w, 0, w]) for (const l of lit) {
        const lx = l.x + dx;
        const rg = x.createRadialGradient(lx, l.y, 1, lx, l.y, l.r);
        rg.addColorStop(0, rgba(p.torch, 0.75)); rg.addColorStop(0.3, rgba(p.torch, 0.25)); rg.addColorStop(1, rgba(p.torch, 0));
        x.fillStyle = rg; x.fillRect(lx - l.r, l.y - l.r, l.r * 2, l.r * 2);
      }
      x.globalCompositeOperation = 'source-over';
      for (const dx of [-w, 0, w]) for (const l of lit) {
        x.fillStyle = mixHex(p.torch, '#ffffff', 0.45);
        if (l.arch) { x.save(); x.translate(dx, 0); archPath(x, l.arch[0], l.arch[1], l.arch[2], l.arch[3], l.arch[4], false); x.fill(); x.restore(); }
        else if (l.w) x.fillRect(Math.round(l.x + dx - l.w / 2), Math.round(l.y), l.w, l.h);
        else x.fillRect(Math.round(l.x + dx - 1.5), Math.round(l.y - 2), 3, 4);
      }
    });
    // code-built: far 0.02-0.05, then the ridge group stepping up toward 0.9
    this.layers = [{ z: 0.04, zy: 0.02, c: mk(0) }, { z: 0.45, zy: 0.22, c: mk(1) }, { z: 0.8, zy: 0.4, c: mk(2) }];
    this.shafts = outdoor ? null : this.makeShafts(p, seed, vh);
  }

  // shafts of light falling through the hall
  makeShafts(p, seed, vh) {
    return layerCanvas(512, vh, (x, w, h) => {
      for (const dx of [-w, 0, w]) for (let k = 0; k < 4; k++) {
        const x0 = hash2(k, 8, seed) * w + dx, bw = 22 + hash2(k, 9, seed) * 46, slant = 110 + hash2(k, 10, seed) * 50;
        const g = x.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, rgba(p.shaft, 0.5)); g.addColorStop(0.9, rgba(p.shaft, 0));
        x.fillStyle = g;
        x.beginPath(); x.moveTo(x0, 0); x.lineTo(x0 + bw, 0); x.lineTo(x0 + bw * 1.7 - slant, h); x.lineTo(x0 - slant - bw * 0.4, h); x.closePath(); x.fill();
      }
    });
  }

  draw(ctx, camX, camY, t, levelH, levelW = 4000) {
    const vw = this.vw, vh = this.vh;
    const depth = Math.max(1, levelH - vh), fy = Math.min(1, Math.max(0, camY / depth));
    if (this.art) { this.stormTick(t); this.drawArt(ctx, camX, camY, t, fy); this.drawFog(ctx, camX, t); this.drawRain(ctx, camX, t); this.stormSky(ctx, 0.2, false); this.t = t; return; }
    ctx.drawImage(this.sky, 0, -Math.round((this.sky.height - vh) * fy));
    if (this.stars) { const ox = -((camX * 0.02) % LW); ctx.drawImage(this.stars, ox, 0); ctx.drawImage(this.stars, ox + LW, 0); }
    if (this.orb) ctx.drawImage(this.orb, Math.round(vw * (this.stars ? 0.64 : 0.24) - camX * 0.012), Math.round((this.stars ? 6 : 96) - fy * 50));
    if (this.clouds) { let ox = -((camX * 0.04 + t * 3) % LW); if (ox > 0) ox -= LW; for (let x = ox; x < vw; x += LW) ctx.drawImage(this.clouds, Math.round(x), Math.round(40 - fy * 30)); }
    for (let i = 0; i < this.layers.length; i++) {
      const L = this.layers[i];
      let ox = -((camX * L.z) % LW); if (ox > 0) ox -= LW;
      const oy = Math.round(vh - this.lh + 70 + (0.5 - fy) * 480 * L.zy);
      for (let x = ox; x < vw; x += LW) ctx.drawImage(L.c, Math.round(x), oy);
      if (i === 0 && this.shafts) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.34 + Math.sin(t * 0.5) * 0.06;
        let sx = -((camX * 0.12) % 512); if (sx > 0) sx -= 512;
        for (let x = sx; x < vw; x += 512) ctx.drawImage(this.shafts, Math.round(x), 0);
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      }
    }
    this.drawFog(ctx, camX, t);
    this.drawRain(ctx, camX, t);
    this.drawStorm(ctx, t);
    this.t = t;
  }
  // The view through a hole in the back wall (Terrain.drawHoles masks it to the opening), three planes
  // fogged by depth, each sliding with the camera at its own rate so the wall reads as having something
  // behind it: far, a void graded from shadow above to a pale haze below, with mist drifting through it
  // (scroll 0.6); mid, the biome's own architecture in two values, a body and its lit edge (0.8); near,
  // just behind the wall, a pier or an arch caught by a lamp, with one or two soft bokeh lights (0.95).
  // Each opening is painted in its own box, the planes placed from its middle, so no two look alike.
  paintVista(x, ox, oy, vw, vh, holes) {
    const V = this.vistaArt(), p = this.pal, t = this.t || 0;
    for (const H of holes) {
      const bx = Math.floor(H.x0 - ox) - 26, by = Math.floor(H.y0 - oy) - 26, bw = H.x1 - H.x0 + 52, bh = H.y1 - H.y0 + 52;
      if (bx > vw || by > vh || bx + bw < 0 || by + bh < 0) continue;
      const hx = H.cx - ox, hy = H.cy - oy, top = H.y0 - oy, bot = H.y1 - oy, w = H.x1 - H.x0, h = H.y1 - H.y0;
      const px = (k) => (1 - k) * (ox + vw / 2 - H.cx), py = (k) => (1 - k) * (oy + vh / 2 - H.cy) * 0.6;
      const r = (k) => hash2(H.seed & 0xffff, k, 4111);
      x.save(); x.beginPath(); x.rect(bx, by, bw, bh); x.clip();
      // far: the void, and a glow low down where the space beyond opens out
      const fy = py(0.6), g = x.createLinearGradient(0, top - 30 + fy, 0, bot + 40 + fy);
      g.addColorStop(0, V.void[0]); g.addColorStop(0.5, V.void[1]); g.addColorStop(1, V.void[2]);
      x.fillStyle = g; x.fillRect(bx, by, bw, bh);
      const gx = hx + (r(1) - 0.5) * w * 0.8 + px(0.6), gy = bot - h * 0.2 + fy, gr = Math.max(w, h) * 0.9;
      const rg = x.createRadialGradient(gx, gy, 2, gx, gy, gr);
      rg.addColorStop(0, rgba(V.glow, 0.3)); rg.addColorStop(1, rgba(V.glow, 0));
      x.fillStyle = rg; x.fillRect(bx, by, bw, bh);
      {
        let mx = -((ox * 0.6 + t * 5 + r(2) * 512) % 512); if (mx > 0) mx -= 512;
        x.globalAlpha = 0.3;
        for (let k = mx + bx; k < bx + bw; k += 512) x.drawImage(this.fog, Math.round(k), Math.round(hy - 40 + fy));
        x.globalAlpha = 1;
      }
      // the biome's own backdrop, two planes deep
      for (const A of V.arch) {
        const c = A.c, cw = c.width;
        let ax = -((ox * A.z + r(20 + A.z * 10) * cw) % cw); if (ax > 0) ax -= cw;
        const ay = Math.round(hy - c.height * (0.5 + r(21) * 0.15) + py(A.z));
        for (let k = ax; k < bx + bw; k += cw) if (k + cw > bx) x.drawImage(c, Math.round(k), ay);
      }
      // mid: the hall beyond in two values
      if (V.mid) {
        const MW = V.mid.width;
        let mx = -((ox * 0.8 + r(3) * MW) % MW); if (mx > 0) mx -= MW;
        const my = Math.round(hy - V.mid.height * (0.45 + r(4) * 0.25) + py(0.8));
        for (let k = mx; k < bx + bw; k += MW) if (k + MW > bx) x.drawImage(V.mid, Math.round(k), my);
      }
      // the air between the hall and the wall: haze gathering low
      const hz = x.createLinearGradient(0, top, 0, bot + 10);
      hz.addColorStop(0, rgba(V.glow, 0)); hz.addColorStop(1, rgba(V.glow, 0.08));
      x.fillStyle = hz; x.fillRect(bx, by, bw, bh);
      // near: a pier or an arch just behind the wall, lit from one side, and its lamps out of focus
      const nx = Math.round(hx + (r(5) - 0.5) * w * 0.5 + px(0.95)), ny = py(0.95), side = r(6) < 0.5 ? -1 : 1;
      const lamps = [];
      x.fillStyle = V.near;
      if (w >= 3 * 24 && r(7) < 0.55) {
        // an arch: masonry over a round head, its piers running down out of sight
        const aw = Math.round(w * (0.7 + r(8) * 0.25)), a0 = nx - aw / 2, a1 = nx + aw / 2, spring = Math.round(top + h * (0.4 + r(9) * 0.2) + ny), rise = aw * 0.42, pw = 10;
        // the ring of the arch, not a wall over it: the hall beyond shows above
        const crown = Math.max(by, Math.round(spring - rise * 1.05 - 12)), pointed = r(10) < 0.4, m = (a0 + a1) / 2;
        const ring = (dy) => {
          x.beginPath(); x.rect(a0 - pw, crown + dy, aw + pw * 2, spring - crown); x.moveTo(a0, spring + dy);
          if (pointed) { x.quadraticCurveTo(a0, spring + dy - rise * 0.72, m, spring + dy - rise); x.quadraticCurveTo(a1, spring + dy - rise * 0.72, a1, spring + dy); }
          else x.bezierCurveTo(a0, spring + dy - rise * 1.33, a1, spring + dy - rise * 1.33, a1, spring + dy);
          x.closePath(); x.fill('evenodd');
        };
        x.fillStyle = V.nearLit; ring(1);
        x.fillStyle = V.near; ring(0);
        x.fillStyle = V.nearLit; R(x, a0 - pw - 2, crown, aw + pw * 2 + 4, 1);
        R(x, a0 - pw, spring, pw + 1, by + bh - spring); R(x, a1 - 1, spring, pw + 1, by + bh - spring);
        x.fillStyle = V.nearLit2; R(x, side < 0 ? a0 + 1 : a1 - 3, spring, 1, by + bh - spring);
        x.fillStyle = V.nearLit; R(x, side < 0 ? a0 : a1 - 2, spring, 1, by + bh - spring);
        lamps.push([nx + (r(11) - 0.5) * aw * 0.4, spring + 14 + r(12) * 16]);
      } else {
        // a pier with a capital and a plinth
        const cw = 14 + Math.round(r(8) * 8), c0 = nx - cw / 2, cap = Math.round(top + h * (0.15 + r(9) * 0.25) + ny), base = Math.round(bot - h * (0.12 + r(10) * 0.2) + ny);
        R(x, c0, by, cw, bh);
        R(x, c0 - 4, cap, cw + 8, 4); R(x, c0 - 2, cap + 4, cw + 4, 2);
        R(x, c0 - 3, base, cw + 6, 6);
        x.fillStyle = V.nearLit2; R(x, side < 0 ? c0 + 1 : c0 + cw - 2, by, 1, bh);
        x.fillStyle = V.nearLit;
        R(x, side < 0 ? c0 : c0 + cw - 1, by, 1, bh); R(x, c0 - 4, cap, cw + 8, 1); R(x, c0 - 3, base, cw + 6, 1);
        lamps.push([nx + side * (cw / 2 + 8 + r(11) * 10), cap + 10 + r(12) * 20]);
      }
      if (r(13) < 0.6) lamps.push([hx + (r(14) - 0.5) * w * 0.8 + px(0.8), top + h * (0.25 + r(15) * 0.5) + py(0.8)]);
      x.globalCompositeOperation = 'lighter';
      for (let i = 0; i < lamps.length; i++) {
        const [lx, ly] = lamps[i], a = 0.85 + 0.15 * Math.sin(t * (2.1 + i) + H.seed), lr = i ? 4 : 6;
        const bg = x.createRadialGradient(lx, ly, 0, lx, ly, lr * 2.4);
        bg.addColorStop(0, rgba(V.lamp, 0.55 * a)); bg.addColorStop(0.45, rgba(V.lamp, 0.32 * a)); bg.addColorStop(0.5, rgba(V.lamp, 0.12 * a)); bg.addColorStop(1, rgba(V.lamp, 0));
        x.fillStyle = bg; x.fillRect(lx - lr * 2.4, ly - lr * 2.4, lr * 4.8, lr * 4.8);
        x.fillStyle = rgba(V.lampHi, 0.8 * a); R(x, lx - 1, ly - 1, 2, 2);
      }
      // a lightning flash outside lights the far space too
      if (this.flash > 0.01) { x.globalCompositeOperation = 'lighter'; x.fillStyle = rgba(mixHex(p.sky[2], '#ffffff', 0.5), Math.min(0.6, this.flash * 0.5)); x.fillRect(bx, by, bw, bh); }
      x.restore();
    }
  }
  vistaArt() {
    if (this.vistaV) return this.vistaV;
    const p = this.pal, deep = p.deep || mixHex(p.sky[0], '#000000', 0.5), torch = p.torch || '#ffb060';
    const grey = (hex, k) => { const n = parseInt(hex.slice(1), 16), l = Math.round(0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)); return mixHex(hex, '#' + [l, l, l].map((v) => v.toString(16).padStart(2, '0')).join(''), k); };
    // every plane at a set brightness (luma 0-255), whatever the biome's haze: the hue is the biome's,
    // the values are the vista's own, so a pale-hazed biome does not get a bright flat hole
    const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };
    const at = (hex, l) => { const n = parseInt(hex.slice(1), 16), k = l / Math.max(1, lum(hex)); return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.min(255, Math.round(v * k)).toString(16).padStart(2, '0')).join(''); };
    const haze = grey(mixHex(p.haze, deep, 0.3), 0.4), wk = Math.max(0.85, Math.min(1.25, lum(p.wallHi || p.wall || haze) / 90));
    const V = {
      void: [at(mixHex(deep, haze, 0.4), 20 * wk), at(haze, 38 * wk), at(haze, 50 * wk)],
      glow: at(grey(mixHex(p.haze, p.sky[2], 0.4), 0.4), 96 * wk), lamp: torch, lampHi: mixHex(torch, '#ffffff', 0.55),
      near: at(mixHex(deep, haze, 0.1), 8), nearLit: at(mixHex(deep, torch, 0.6), 82 * wk), nearLit2: at(mixHex(deep, torch, 0.45), 40 * wk), mid: null,
    };
    const kit = KITS[p.kit] || KITS.hall, MH = this.vh + 160, seed = (p.kit || 'hall').length * 977 + 31;
    const body = at(grey(mixHex(p.layers[2], haze, 0.3), 0.4), 14 * wk), lit = at(mixHex(haze, torch, 0.45), 62 * wk);
    // the kit's middle plane at half size, so it reads as farther off and a small opening still catches
    // a pier or two and the arches between them
    const HW = LW / 2, HH = MH / 2;
    const shape = layerCanvas(HW, HH, (x) => { x.scale(0.5, 0.5); for (const dx of [-LW, 0, LW]) { x.save(); x.translate(dx, 0); x.fillStyle = '#ffffff'; x.strokeStyle = '#ffffff'; kit(x, LW, MH, 1, seed, []); x.restore(); } });
    // hard-edged: the half-size copy is thresholded back to two values
    { const sx = shape.getContext('2d'), im = sx.getImageData(0, 0, HW, HH), d = im.data; for (let o = 3; o < d.length; o += 4) d[o] = d[o] > 110 ? 255 : 0; sx.putImageData(im, 0, 0); }
    const tint = (c) => layerCanvas(HW, HH, (x, w, h) => { x.drawImage(shape, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = c; x.fillRect(0, 0, w, h); });
    V.mid = layerCanvas(HW, HH, (x) => { const l = tint(lit); x.drawImage(l, -1, -1); x.drawImage(l, 0, -1); x.drawImage(l, -1, 0); x.drawImage(tint(body), 0, 0); });
    // two more planes from the biome's own painted backdrop (its far and middle layers), sunk into the
    // void's haze: the far one barely above it, the middle one a little darker with its lights kept, so a
    // hole looks out over the biome's own halls, towers or works and not only the kit's piers
    V.arch = [];
    const src = this.art ? this.art.layers : [];
    const [vr, vg, vb] = hexToRgbB(V.void[1]);
    // each painting's values are remapped into the vista's own (luma lo at l0, rising k a step), keeping a
    // little of its own colour about the void's hue
    const fl = Math.max(1, 0.299 * vr + 0.587 * vg + 0.114 * vb);
    for (const P of [{ k: 0, z: 0.55, lo: 10, hi: 64 * wk, sat: 0.4 }, { k: 1, z: 0.7, lo: 5, hi: 54 * wk, sat: 0.45 }]) {
      const L = src[P.k]; if (!L || !L.c) continue;
      const w = L.c.width, h = L.c.height, c = makeCanvas(w, h), x = c.getContext('2d');
      x.drawImage(L.c, 0, 0);
      const im = x.getImageData(0, 0, w, h), d = im.data, f = [vr, vg, vb];
      // the painting's own range (its 4th to 97th percentile of luma) is stretched over lo..hi, so its
      // structure reads even where it was painted pale and hazy
      const hist = new Uint32Array(256); let tot = 0;
      for (let o = 0; o < d.length; o += 16) if (d[o + 3] > 200) { hist[Math.round(0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2])]++; tot++; }
      let l0 = 0, l1 = 255;
      for (let i = 0, acc = 0; i < 256; i++) { acc += hist[i]; if (acc < tot * 0.04) l0 = i; if (acc < tot * 0.97) l1 = i; }
      const kk = (P.hi - P.lo) / Math.max(20, l1 - l0);
      for (let o = 0; o < d.length; o += 4) {
        if (!d[o + 3]) continue;
        const l = 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2], tl = Math.min(P.hi * 1.3, P.lo + Math.max(0, l - l0) * kk), sk = tl / Math.max(1, l), hk = tl / fl;
        for (let q = 0; q < 3; q++) { const hue = f[q] * hk; d[o + q] = Math.min(255, hue + (d[o + q] * sk - hue) * P.sat); }
      }
      x.putImageData(im, 0, 0);
      V.arch.push({ c, z: P.z });
    }
    return (this.vistaV = V);
  }

  // The depth seen where the rock is cut away and past the level's edges (Terrain.drawDeep): this biome's
  // own backdrop, its far and middle planes greyed and sunk into a dim haze, at about 35% of their
  // brightness over a floor that never goes to black, so a slab of rock reads as a slab with the city
  // beyond it rather than a hole. Made once.
  deepPlanes() {
    if (this.deepP) return this.deepP;
    const p = this.pal, src = this.art ? this.art.layers.map((L) => ({ c: L.c, z: L.z })) : (this.layers || []).map((L) => ({ c: L.c, z: L.z }));
    const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
    const [fr, fg, fb] = (() => { const h = mixHex(mixHex(p.deep || p.sky[0], p.haze, 0.22), '#000000', 0.1), n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; })();
    // the haze it sinks into: the biome's deep colour, lifted to a set brightness (luma ~0.09)
    const fl = Math.max(1, lum(fr, fg, fb)), fk = 22 / fl, fog = [fr * fk, fg * fk, fb * fk].map((v) => Math.min(255, v));
    const out = [];
    // far: the sky or the far hall, a glow over the haze; middle: the biome's architecture as dark shapes
    // a step under it, their lit edges kept faintly, so the depth has a structure and not a flat fog
    const plan = [{ k: 0, gain: 0.34, base: 1, sat: 0.35, z: 0.3 }, { k: 1, gain: 0.3, base: 0.9, sat: 0.4, z: 0.55 }];
    for (const P of plan) {
      const s = src[P.k]; if (!s) continue;
      const w = s.c.width, h = s.c.height, c = makeCanvas(w, h), x = c.getContext('2d');
      x.drawImage(s.c, 0, 0);
      const im = x.getImageData(0, 0, w, h), d = im.data;
      for (let o = 0; o < d.length; o += 4) {
        if (!d[o + 3]) continue;
        const l = lum(d[o], d[o + 1], d[o + 2]), lo = (o / 4 / w) / h;
        // haze gathers low in the far plane
        const hz = P.k ? 1 : 0.9 + lo * 0.25;
        for (let q = 0; q < 3; q++) { const g = l + (d[o + q] - l) * P.sat; d[o + q] = (fog[q] * P.base + g * P.gain) * hz; }
      }
      x.putImageData(im, 0, 0);
      out.push({ c, z: P.z });
    }
    return (this.deepP = { fog: `rgb(${fog.map((v) => Math.round(v)).join(',')})`, layers: out });
  }
  // Paint the depth into the masks already on dx (a canvas the size of the view).
  drawDeep(dx, camX, camY, w, h, levelW, levelH) {
    const D = this.deepPlanes(), fy = Math.min(1, Math.max(0, camY / Math.max(1, levelH - h)));
    dx.globalCompositeOperation = 'source-in'; dx.globalAlpha = 1; dx.fillStyle = D.fog; dx.fillRect(0, 0, w, h);
    dx.globalCompositeOperation = 'source-atop';
    for (const L of D.layers) {
      const c = L.c, cw = c.width;
      let ox = -((camX * L.z) % cw); if (ox > 0) ox -= cw;
      const oy = Math.round(-(c.height - h) * fy + (h - c.height) * 0.0);
      for (let x = ox; x < w; x += cw) dx.drawImage(c, Math.round(x), oy);
    }
  }

  // A flash washes over the backdrop only, so the rock and the actors stand out black against it. Out on
  // the walls with painted layers, the sky behind the first layer flashes hard and the bolt is drawn on
  // it, so the painted silhouettes in front stay dark against the light, then a softer wash goes over
  // all the layers (stormSky); indoors the flash goes into the light map instead.
  drawStorm(ctx, t) {
    this.stormTick(t);
    if (!this.art) this.stormSky(ctx, 0.4, true);
  }
  stormTick(t) {
    const S = this.storm;
    if (!S || S.last === t) return;
    const dt = Math.min(0.1, Math.max(0, t - S.last)); S.last = t;
    S.next -= dt;
    if (S.next <= 0) {
      S.bolt = this.makeBolt();
      let at = 0;
      for (let i = 0, n = 3 + Math.floor(Math.random() * 5); i < n; i++) { S.flashes.push({ at, power: 0.5 + Math.random() * 0.5, fade: 0.2 + Math.random() * 0.2 }); at += 0.1 + Math.random() * 0.2; }
      S.next = at + 3 + Math.random() * 4;
    }
    let a = 0;
    for (const f of S.flashes) { f.at -= dt; if (f.at <= 0) a = Math.max(a, f.power * Math.max(0, 1 + f.at / f.fade)); }
    S.flashes = S.flashes.filter((f) => f.at > -f.fade);
    this.flash = a;
  }
  stormSky(ctx, k, bolt) {
    const S = this.storm, a = this.flash;
    if (!S || a <= 0.01 || (this.flashToLight && !this.open)) return;
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, a * k);
    ctx.fillStyle = mixHex(this.pal.sky[2], '#ffffff', 0.6); ctx.fillRect(0, 0, this.vw, this.vh);
    if (bolt && S.bolt && a > 0.15) {
      const B = S.bolt;
      for (const [w, al] of [[7, 0.16], [4, 0.3], [2, 1]]) {
        ctx.globalAlpha = Math.min(1, a * 1.4) * al; ctx.strokeStyle = '#f4f8ff'; ctx.lineWidth = w; ctx.lineJoin = 'round';
        for (const line of B) { ctx.beginPath(); ctx.moveTo(line[0][0], line[0][1]); for (const q of line) ctx.lineTo(q[0], q[1]); ctx.stroke(); }
      }
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }
  // a forked bolt across the sky, in screen space
  makeBolt() {
    const vw = this.vw, vh = this.vh, x0 = vw * (0.15 + Math.random() * 0.7), lines = [];
    const run = (x, y, len, spread) => {
      const pts = [[x, y]];
      for (let k = 0; k < len; k++) { x += (Math.random() - 0.5) * spread; y += 8 + Math.random() * 14; pts.push([Math.round(x), Math.round(y)]); if (y > vh * 0.75) break; }
      return pts;
    };
    const main = run(x0, -4, 22, 26); lines.push(main);
    for (let k = 0; k < 2; k++) { const q = main[2 + ((Math.random() * (main.length - 4)) | 0)]; if (q) lines.push(run(q[0], q[1], 5 + ((Math.random() * 5) | 0), 30)); }
    return lines;
  }
  // rain on the backdrop: two sheets of fine streaks sliding down at their own speeds
  drawRain(ctx, camX, t) {
    if (this.weather !== 'storm') return;
    if (!this.rainTex) this.rainTex = layerCanvas(256, 256, (x) => {
      x.fillStyle = '#dfe8ff';
      for (let k = 0; k < 120; k++) { const rx = (hash2(k, 1, 77) * 256) | 0, ry = (hash2(k, 2, 77) * 256) | 0, len = 6 + ((hash2(k, 3, 77) * 10) | 0); x.globalAlpha = 0.25 + hash2(k, 4, 77) * 0.35; for (let y = 0; y < len; y += 2) { x.fillRect((rx - (y >> 3) + 256) % 256, (ry + y) % 256, 1, 2); } }
    });
    for (let k = 0; k < 2; k++) {
      const sp = k ? 520 : 340, z = k ? 0.5 : 0.25;
      let ox = -((camX * z + t * (k ? 60 : 40)) % 256); if (ox > 0) ox -= 256;
      let oy = (t * sp) % 256; oy -= 256;
      ctx.globalAlpha = k ? 0.35 : 0.22;
      for (let y = oy; y < this.vh; y += 256) for (let x = ox; x < this.vw; x += 256) ctx.drawImage(this.rainTex, Math.round(x), Math.round(y));
    }
    ctx.globalAlpha = 1;
  }

  drawFog(ctx, camX, t) {
    for (let k = 0; k < 2; k++) {
      let ox = -((camX * (0.3 + k * 0.25) + t * (9 + k * 7)) % 512); if (ox > 0) ox -= 512;
      for (let x = ox; x < this.vw; x += 512) ctx.drawImage(this.fog, x, this.vh - 150 + k * 60, 512, 150);
    }
  }

  // ---- painted layers
  buildArt(p, seed, vw, vh, pick) {
    this.outdoor = p.kit === 'ruins';
    // coloured mist that hangs between one layer and the next, thickest low down
    this.mist = layerCanvas(4, vh, (x, w, h) => {
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, rgba(p.haze, 0.03)); g.addColorStop(0.5, rgba(p.haze, 0.05)); g.addColorStop(1, rgba(p.haze, 0.22));
      x.fillStyle = g; x.fillRect(0, 0, w, h);
    });
    // the halo every lamp gets
    this.halo = layerCanvas(64, 64, (x) => {
      const g = x.createRadialGradient(32, 32, 1, 32, 32, 32);
      g.addColorStop(0, rgba(p.torch, 0.6)); g.addColorStop(0.25, rgba(p.torch, 0.22)); g.addColorStop(1, rgba(p.torch, 0));
      x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    });
    this.art = { layers: [] };
    for (const k of ['far', 'mid', 'near']) {
      const img = pick(k); if (!img) continue;
      const { c, lamps } = paintedLayer(img, k), w = c.width;
      // the kit grades backgrounds at 1; these are fully painted, so the ramp is blended at 0.35 by default
      gradeCanvas(c, this.ramp, this.vis.grade ?? 0.35);
      atmosphere(c, p, k, this.outdoor);
      // the layer and its mirror image side by side repeat without a seam; the lamps go with them
      this.art.layers.push({ c: mirrored(c), z: DEPTH[k].z, lamps: [...lamps, ...lamps.map((l) => ({ ...l, x: 2 * w - l.x }))] });
    }
    this.shafts = this.outdoor ? null : this.makeShafts(p, seed, vh);
    // out on the walls, more planes between the paintings: a drifting cloud band behind the middle
    // painting, and a hazy line of far battlements and towers in front of it (z 0.62)
    if (this.open) {
      this.clouds = layerCanvas(LW, 200, (x) => {
        for (const dx of [-LW, 0, LW]) for (let k = 0; k < 16; k++) {
          const cx = hash2(k, 4, seed) * LW + dx, cy = 16 + hash2(k, 5, seed) * 150, w = 70 + hash2(k, 6, seed) * 170;
          x.fillStyle = rgba(mixHex(p.sky[2], '#ffffff', 0.3 + hash2(k, 8, seed) * 0.3), 0.16 + hash2(k, 9, seed) * 0.14);
          for (let j = 0; j < 5; j++) { x.beginPath(); x.ellipse(cx + (j - 2) * w * 0.2, cy + (j % 2) * 5, w * 0.28, 6 + hash2(k, 7 + j, seed) * 7, 0, 0, TAU); x.fill(); }
        }
        // soft, as cloud is
        if (HAS_FILTER) { const c = x.canvas, t = makeCanvas(c.width, c.height); t.getContext('2d').drawImage(c, 0, 0); x.clearRect(0, 0, c.width, c.height); x.filter = 'blur(4px)'; x.drawImage(t, 0, 0); x.filter = 'none'; }
      });
      const col = mixHex(p.layers[1], p.haze, 0.45);
      this.ridge = layerCanvas(LW, 220, (x, w, h) => {
        x.fillStyle = col;
        for (const dx of [-w, 0, w]) {
          x.save(); x.translate(dx, 0);
          for (let i = 0; i < 7; i++) tower(x, i * 150 + hash2(i, 1, seed + 5) * 60, h, 16 + hash2(i, 2, seed + 5) * 18, 60 + hash2(i, 3, seed + 5) * 110, seed + 40 + i, true);
          R(x, 0, h - 46, w, 46);
          for (let k = 0; k < w; k += 12) R(x, k, h - 52, 7, 6);
          x.restore();
        }
        x.globalCompositeOperation = 'source-atop';
        const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, rgba(p.haze, 0)); g.addColorStop(1, rgba(p.haze, 0.55));
        x.fillStyle = g; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'source-over';
      });
    }
  }

  drawArt(ctx, camX, camY, t, fy) {
    const vw = this.vw, vh = this.vh, A = this.art.layers;
    for (let i = 0; i < A.length; i++) {
      const L = A[i], c = L.c, w = c.width;
      let ox = -((camX * L.z) % w); if (ox > 0) ox -= w;
      const oy = -Math.round((c.height - vh) * fy);
      for (let x = ox; x < vw; x += w) ctx.drawImage(c, Math.round(x), oy);
      if (L.lamps.length) {
        ctx.globalCompositeOperation = 'lighter';
        for (let x = ox; x < vw; x += w) for (const l of L.lamps) {
          const sx = x + l.x, sy = oy + l.y;
          if (sx < -l.r || sx > vw + l.r || sy < -l.r || sy > vh + l.r) continue;
          ctx.globalAlpha = 0.6 + 0.22 * Math.sin(t * 2.6 + l.ph) + 0.12 * Math.sin(t * 7.1 + l.ph * 3);
          ctx.drawImage(this.halo, Math.round(sx - l.r), Math.round(sy - l.r), Math.round(l.r * 2), Math.round(l.r * 2));
        }
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      }
      if (i === 0 && this.shafts) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.12 + Math.sin(t * 0.5) * 0.04;
        let sx = -((camX * 0.12) % 512); if (sx > 0) sx -= 512;
        for (let x = sx; x < vw; x += 512) ctx.drawImage(this.shafts, Math.round(x), 0);
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      }
      if (i === 0 && this.clouds) {
        let cx = -((camX * 0.06 + t * (this.weather === 'storm' ? 14 : 6)) % LW); if (cx > 0) cx -= LW;
        for (let x = cx; x < vw; x += LW) ctx.drawImage(this.clouds, Math.round(x), Math.round(20 - fy * 40));
      }
      if (i === 0 && this.storm) this.stormSky(ctx, 0.85, true);
      if (i === 1 && this.ridge) {
        let rx = -((camX * 0.62) % LW); if (rx > 0) rx -= LW;
        ctx.globalAlpha = 0.75;
        for (let x = rx; x < vw; x += LW) ctx.drawImage(this.ridge, Math.round(x), Math.round(vh - this.ridge.height + 40 + (0.5 - fy) * 60));
        ctx.globalAlpha = 1;
      }
      if (i < A.length - 1) ctx.drawImage(this.mist, 0, 0, vw, vh);
    }
  }
}
