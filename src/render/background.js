// Backdrops. Each biome is one saturated hue family: air, then a far, a middle and a near layer that
// darken toward the viewer, coloured mist between them, shafts of light and low haze.
// The layers in assets/art/bg are painted in four flat greys (tools/backdrop/places.mjs) and coloured
// here by a gradient map: each grey takes its colour from the biome's ramp, mist rises from below and
// the white marks become lamps that glow and flicker. Where a biome has no painted layers, the same
// three are drawn in code from kits.
import { mixHex, rgba, hash2, hexToRgb, TAU } from '../core/util.js';
import { makeCanvas } from './terrain.js';
import { art } from './art.js';

// biomes that borrow another's painted layers when they have none of their own
const ART_ALIAS = {};
// grey of each layer's body as painted (tools/process_art.py); face is 18 above, shade 18 below
const BODY = { far: 180, mid: 128, near: 76 };
// how far each layer slides with the camera, and how much mist it stands in
const DEPTH = { far: { z: 0.08, mist: 0.5 }, mid: { z: 0.2, mist: 0.32 }, near: { z: 0.38, mist: 0.16 } };

// The colour each layer's body takes. Indoors the air glows through the openings, so every layer sits
// darker than the air and steps down toward the viewer; outdoors the layers are the palette's own.
function layerColour(p, k, indoor) {
  const L = p.layers;
  if (!indoor) return { far: L[0], mid: L[1], near: mixHex(L[2], p.deep, 0.3) }[k];
  return { far: mixHex(L[0], L[1], 0.5), mid: mixHex(L[1], L[2], 0.7), near: mixHex(L[2], p.deep, 0.55) }[k];
}

// Colour one grey layer: body, face and shade take the layer's colour, lifted toward the haze in its
// lower part; white marks become the biome's lamp colour. Returns the canvas and where the lamps are.
function tintLayer(img, p, k, indoor) {
  const w = img.width, h = img.height, c = makeCanvas(w, h), x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  const id = x.getImageData(0, 0, w, h), q = id.data, b = BODY[k];
  const base = layerColour(p, k, indoor), mist = DEPTH[k].mist;
  const tone = (t) => {                       // [shade, body, face] for a row t (0 top .. 1 bottom)
    const m = Math.max(0, Math.min(1, (t - 0.35) / 0.65)), f = m * m * (3 - 2 * m) * mist;
    const col = mixHex(base, p.haze, f);
    return [mixHex(col, p.deep, 0.3), col, mixHex(col, p.haze, 0.2 + f * 0.3)].map(hexToRgb);
  };
  const lamp = hexToRgb(mixHex(p.torch, '#ffffff', 0.2)), cells = new Map();
  let row = null;
  for (let y = 0; y < h; y++) {
    if ((y & 3) === 0) row = tone(y / h);
    for (let xx = 0; xx < w; xx++) {
      const o = (y * w + xx) * 4;
      if (q[o + 3] < 8) continue;
      const v = q[o];
      let col;
      if (v > 230) {
        col = lamp;
        const key = ((y >> 4) << 12) | (xx >> 4);
        const e = cells.get(key); if (e) { e.x += xx; e.y += y; e.n++; } else cells.set(key, { x: xx, y, n: 1 });
      } else col = row[v > b + 9 ? 2 : v < b - 9 ? 0 : 1];
      q[o] = col[0]; q[o + 1] = col[1]; q[o + 2] = col[2]; q[o + 3] = 255;
    }
  }
  x.putImageData(id, 0, 0);
  const lamps = [];
  for (const e of cells.values()) if (e.n >= 3) lamps.push({ x: e.x / e.n, y: e.y / e.n, r: Math.min(24, 7 + Math.sqrt(e.n) * 1.8) * (k === 'far' ? 0.7 : k === 'mid' ? 1 : 1.3), ph: hash2(e.x, e.y, 5) * TAU });
  return { c, lamps };
}
// a layer and its mirror image side by side, so it repeats without a seam
function mirrored(img) {
  const w = img.width, h = img.height, c = makeCanvas(w * 2, h), x = c.getContext('2d');
  x.drawImage(img, 0, 0); x.translate(w * 2, 0); x.scale(-1, 1); x.drawImage(img, 0, 0);
  return c;
}

const LW = 1024;                       // layers repeat every 1024px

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
    const seed = biome.id.length * 131 + biome.tier * 17 + 7;
    this.fog = layerCanvas(512, 96, (x) => {
      for (let k = 0; k < 26; k++) {
        const fx = (hash2(k, 11, seed) * 512) | 0, fy = 22 + hash2(k, 12, seed) * 54, r = 30 + hash2(k, 13, seed) * 60;
        for (const dx of [-512, 0, 512]) {
          const g = x.createRadialGradient(fx + dx, fy, 2, fx + dx, fy, r);
          g.addColorStop(0, rgba(p.haze, 0.2)); g.addColorStop(1, rgba(p.haze, 0));
          x.fillStyle = g; x.fillRect(fx + dx - r, 0, r * 2, 96);
        }
      }
    });
    const pick = (l) => art(`bg/${biome.id}_${l}`) || (ART_ALIAS[biome.id] ? art(`bg/${ART_ALIAS[biome.id]}_${l}`) : null);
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
    this.layers = [{ z: 0.07, zy: 0.05, c: mk(0) }, { z: 0.18, zy: 0.1, c: mk(1) }, { z: 0.36, zy: 0.18, c: mk(2) }];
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
    if (this.art) { this.drawArt(ctx, camX, camY, t, fy); this.drawFog(ctx, camX, t); return; }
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
  }

  drawFog(ctx, camX, t) {
    for (let k = 0; k < 2; k++) {
      let ox = -((camX * (0.3 + k * 0.25) + t * (9 + k * 7)) % 512); if (ox > 0) ox -= 512;
      for (let x = ox; x < this.vw; x += 512) ctx.drawImage(this.fog, x, this.vh - 150 + k * 60, 512, 150);
    }
  }

  // ---- painted layers
  buildArt(p, seed, vw, vh, pick) {
    const outdoor = p.kit === 'ruins';
    this.outdoor = outdoor;
    // the air behind everything: indoors it is the light coming through the openings, brightest low down
    this.sky = layerCanvas(vw, Math.round(vh * 1.35), (x, w, h) => {
      const g = x.createLinearGradient(0, 0, 0, h);
      if (outdoor) { g.addColorStop(0, p.sky[0]); g.addColorStop(0.52, p.sky[1]); g.addColorStop(1, p.sky[2]); }
      else { g.addColorStop(0, mixHex(p.sky[1], p.sky[0], 0.35)); g.addColorStop(0.6, p.sky[2]); g.addColorStop(1, mixHex(p.sky[2], p.haze, 0.6)); }
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      const r = x.createRadialGradient(w * 0.5, h * 0.8, 10, w * 0.5, h * 0.8, w * 0.6);
      r.addColorStop(0, rgba(mixHex(p.sky[2], '#ffffff', 0.4), outdoor ? 0.5 : 0.35)); r.addColorStop(1, rgba(p.sky[2], 0));
      x.fillStyle = r; x.fillRect(0, 0, w, h);
    });
    this.orb = outdoor && p.orb ? layerCanvas(260, 260, (x) => {
      const g = x.createRadialGradient(130, 130, 4, 130, 130, 130);
      g.addColorStop(0, rgba(p.orb, 1)); g.addColorStop(0.3, rgba(p.orb, 1)); g.addColorStop(0.32, rgba(p.orb, 0.38)); g.addColorStop(1, rgba(p.orb, 0));
      x.fillStyle = g; x.fillRect(0, 0, 260, 260);
    }) : null;
    this.stars = outdoor && p.stars ? layerCanvas(LW, vh, (x) => {
      for (let k = 0; k < 150; k++) { x.fillStyle = `rgba(255,255,255,${0.15 + hash2(k, 1, seed) * 0.6})`; x.fillRect((hash2(k, 2, seed) * LW) | 0, (hash2(k, 3, seed) * vh * 0.7) | 0, 1, 1); }
    }) : null;
    // coloured mist that hangs between one layer and the next, thickest low down
    this.mist = layerCanvas(4, vh, (x, w, h) => {
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, rgba(p.haze, 0.04)); g.addColorStop(0.45, rgba(p.haze, 0.06)); g.addColorStop(1, rgba(p.haze, 0.26));
      x.fillStyle = g; x.fillRect(0, 0, w, h);
    });
    // the halo every lamp gets
    this.halo = layerCanvas(64, 64, (x) => {
      const g = x.createRadialGradient(32, 32, 1, 32, 32, 32);
      g.addColorStop(0, rgba(p.torch, 0.75)); g.addColorStop(0.2, rgba(p.torch, 0.3)); g.addColorStop(1, rgba(p.torch, 0));
      x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    });
    this.art = { layers: [] };
    for (const k of ['far', 'mid', 'near']) {
      const img = pick(k); if (!img) continue;
      const { c, lamps } = tintLayer(img, p, k, !outdoor), w = c.width;
      // the layer and its mirror image side by side repeat without a seam; the lamps go with them
      this.art.layers.push({ c: mirrored(c), z: DEPTH[k].z, lamps: [...lamps, ...lamps.map((l) => ({ ...l, x: 2 * w - l.x }))] });
    }
    this.shafts = outdoor ? null : this.makeShafts(p, seed, vh);
  }

  drawArt(ctx, camX, camY, t, fy) {
    const vw = this.vw, vh = this.vh, A = this.art.layers;
    ctx.drawImage(this.sky, 0, -Math.round((this.sky.height - vh) * fy));
    if (this.stars) { let ox = -((camX * 0.02) % LW); if (ox > 0) ox -= LW; ctx.drawImage(this.stars, ox, 0); ctx.drawImage(this.stars, ox + LW, 0); }
    if (this.orb) ctx.drawImage(this.orb, Math.round(vw * (this.stars ? 0.64 : 0.3) - camX * 0.012), Math.round((this.stars ? 6 : 70) - fy * 50));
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
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.2 + Math.sin(t * 0.5) * 0.05;
        let sx = -((camX * 0.12) % 512); if (sx > 0) sx -= 512;
        for (let x = sx; x < vw; x += 512) ctx.drawImage(this.shafts, Math.round(x), 0);
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      }
      if (i < A.length - 1) ctx.drawImage(this.mist, 0, 0, vw, vh);
    }
  }
}
