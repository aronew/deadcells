// Terrain rendering. The level's solid cells are drawn with the 16-tile dual-grid set (each
// visual tile sits on a cell corner and is chosen by the four cells around it), recoloured per
// biome, then rim-lit in pixel space. Chunks are baked lazily and cached.
import { T, EMPTY, SOLID, ONEWAY, LADDER, LADDER_TOP, SPIKE, BREAKABLE, CRACKED, isSolidTile, isLadderTile, isOneWayTile,
  F_BACK, F_SECRET, F_LIQUID, F_VINE } from '../world/tiles.js';
import { CHUNK } from '../world/level.js';
import { hexToRgb, hash2, mixHex, shade, rgba } from '../core/util.js';
import { TILE_ATLAS_URL, TILE_ATLAS_SIZE } from '../gen/tileatlas.js';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

let atlasMask = null;
export async function loadTileAtlas() {
  if (atlasMask) return atlasMask;
  const img = new Image();
  img.src = TILE_ATLAS_URL;
  await img.decode();
  const c = makeCanvas(img.width, img.height);
  const cx = c.getContext('2d');
  cx.drawImage(img, 0, 0);
  atlasMask = cx.getImageData(0, 0, img.width, img.height);
  return atlasMask;
}

function colourAtlas(mask, stone, brick) {
  const c = makeCanvas(mask.width, mask.height);
  const cx = c.getContext('2d');
  const out = cx.createImageData(mask.width, mask.height);
  const s = hexToRgb(stone), b = hexToRgb(brick);
  for (let i = 0; i < mask.data.length; i += 4) {
    if (mask.data[i + 3] < 128) continue;
    const col = mask.data[i + 1] > 128 ? b : s;
    out.data[i] = col[0]; out.data[i + 1] = col[1]; out.data[i + 2] = col[2]; out.data[i + 3] = 255;
  }
  cx.putImageData(out, 0, 0);
  return c;
}

const PAD = 2 * T, CPX = CHUNK * T;     // margin so every chunk sees the stone around it

export class Terrain {
  constructor(level, palette) {
    this.level = level; this.pal = palette;
    this.atlas = colourAtlas(atlasMask, palette.stone, palette.brick);
    this.chunks = new Map();
    this.tmp = makeCanvas(CPX + PAD * 2, CPX + PAD * 2);
    this.tctx = this.tmp.getContext('2d', { willReadFrequently: true });
    this.brickPattern = this.makeBrickPattern();
    this.windows = this.planWindows();
    this.rim = hexToRgb(palette.rim); this.stone = hexToRgb(palette.stone);
    // masonry tones for the lit skin of the stone; deep inside it falls away to `stone`
    const face = palette.face || mixHex(palette.brick, palette.rim, 0.3);
    this.tones = [palette.faceLo || mixHex(face, palette.stone, 0.4), face, palette.faceHi || mixHex(face, palette.rim, 0.22)].map(hexToRgb);
    this.accent = hexToRgb(palette.faceAccent || mixHex(face, palette.rim, 0.42));
    this.brickRgb = hexToRgb(palette.brick);
    this.dist = new Uint8Array((CPX + PAD * 2) * (CPX + PAD * 2));
    this.outdoor = level.outdoor;
  }

  solid(x, y) {
    const L = this.level;
    if (x < 0 || y < 0 || x >= L.w || y >= L.h) return true;
    const i = y * L.w + x;
    return isSolidTile(L.tiles[i]) || (L.flags[i] & F_SECRET) !== 0;
  }

  makeBrickPattern() {
    const p = this.pal, S = 48;
    const c = makeCanvas(S, S), x = c.getContext('2d');
    x.fillStyle = p.wall; x.fillRect(0, 0, S, S);
    for (let r = 0; r < 8; r++) {
      const off = (r & 1) * 6;
      for (let k = -1; k < 5; k++) {
        const bx = k * 12 + off, by = r * 6;
        const h = hash2(k + (r & 1) * 7, r, 11);
        x.fillStyle = h < 0.18 ? p.wallHi : h > 0.84 ? p.wallLo : mixHex(p.wall, p.wallHi, h * 0.25);
        x.fillRect(bx + 1, by + 1, 11, 5);
      }
    }
    x.fillStyle = rgba(p.wallLo, 0.9);
    for (let r = 0; r < 8; r++) x.fillRect(0, r * 6, S, 1);
    return c;
  }

  // Arched windows punched through interior back walls, showing the backdrop.
  planWindows() {
    const L = this.level, W = L.w, H = L.h;
    const mask = new Uint8Array(W * H);
    const list = [];
    if (L.biomeDef.rest || L.biomeDef.boss) return { mask, list };
    for (let gy = 0; gy * 7 + 2 < H; gy++) for (let gx = 0; gx * 9 + 3 < W; gx++) {
      if (hash2(gx, gy, L.seed & 1023) > 0.3) continue;
      const ax = gx * 9 + 3 + ((hash2(gx, gy, 5) * 3) | 0), ay = gy * 7 + 2 + ((hash2(gx, gy, 9) * 2) | 0);
      let ok = true;
      for (let y = ay - 1; y <= ay + 3 && ok; y++) for (let x = ax - 1; x <= ax + 2; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) { ok = false; break; }
        const i = y * W + x;
        if (L.tiles[i] !== EMPTY || !(L.flags[i] & F_BACK) || (L.flags[i] & (F_SECRET | F_LIQUID))) { ok = false; break; }
      }
      if (!ok) continue;
      for (let y = ay; y <= ay + 2; y++) for (let x = ax; x <= ax + 1; x++) mask[y * W + x] = 1;
      list.push({ x: ax * T, y: ay * T, w: 2 * T, h: 3 * T });
    }
    return { mask, list };
  }

  chunk(cx, cy) {
    const k = cx + ',' + cy;
    const ver = this.level.chunkVersion.get(k) || 0;
    let ch = this.chunks.get(k);
    if (!ch) { ch = { back: makeCanvas(CPX, CPX), front: makeCanvas(CPX, CPX), ver: -1 }; this.chunks.set(k, ch); }
    if (ch.ver !== ver) { this.bake(cx, cy, ch); ch.ver = ver; }
    return ch;
  }

  draw(ctx, layer, camX, camY, vw, vh) {
    const L = this.level;
    const c0 = Math.max(0, Math.floor(camX / CPX)), c1 = Math.min(Math.ceil(L.w / CHUNK) - 1, Math.floor((camX + vw) / CPX));
    const r0 = Math.max(0, Math.floor(camY / CPX)), r1 = Math.min(Math.ceil(L.h / CHUNK) - 1, Math.floor((camY + vh) / CPX));
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const ch = this.chunk(cx, cy);
      ctx.drawImage(layer === 'back' ? ch.back : ch.front, cx * CPX - camX, cy * CPX - camY);
    }
  }

  // Bake one stale chunk in the ring just outside the view, so walking never pays for a bake mid-stride.
  prewarm(camX, camY, vw, vh) {
    const L = this.level;
    const c0 = Math.max(0, Math.floor(camX / CPX) - 1), c1 = Math.min(Math.ceil(L.w / CHUNK) - 1, Math.floor((camX + vw) / CPX) + 1);
    const r0 = Math.max(0, Math.floor(camY / CPX) - 1), r1 = Math.min(Math.ceil(L.h / CHUNK) - 1, Math.floor((camY + vh) / CPX) + 1);
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const k = cx + ',' + cy, ch = this.chunks.get(k);
      if (!ch || ch.ver !== (L.chunkVersion.get(k) || 0)) { this.chunk(cx, cy); return true; }
    }
    return false;
  }

  bake(cx, cy, ch) {
    const L = this.level, p = this.pal;
    const x0 = cx * CHUNK, y0 = cy * CHUNK, ox = x0 * T, oy = y0 * T;
    // ------------------------------------------------ back layer
    const b = ch.back.getContext('2d');
    b.clearRect(0, 0, CPX, CPX);
    b.save();
    const pat = b.createPattern(this.brickPattern, 'repeat');
    for (let y = y0; y < y0 + CHUNK; y++) for (let x = x0; x < x0 + CHUNK; x++) {
      if (x >= L.w || y >= L.h) continue;
      const i = y * L.w + x, f = L.flags[i];
      if (!(f & F_BACK) || (f & F_SECRET) || this.windows.mask[i]) continue;
      const px = x * T - ox, py = y * T - oy;
      b.save(); b.translate(-ox % 48, -oy % 48); b.fillStyle = pat; b.fillRect(px + (ox % 48), py + (oy % 48), T, T); b.restore();
      // broad tonal patches so large walls are not flat
      const n = (hash2(x >> 2, y >> 2, 3) + hash2(x >> 3, y >> 3, 4)) * 0.5;
      b.fillStyle = `rgba(0,0,0,${0.08 + n * 0.3})`; b.fillRect(px, py, T, T);
    }
    // engaged pillars give the back wall a rhythm and a sense of depth
    const pilLo = mixHex(p.wall, p.wallLo, 0.75), pilHi = mixHex(p.wall, p.wallHi, 0.8);
    for (let y = y0; y < y0 + CHUNK; y++) for (let x = x0; x < x0 + CHUNK; x++) {
      if (x >= L.w || y >= L.h || (x % 9) !== 4) continue;
      const i = y * L.w + x, f = L.flags[i];
      if (!(f & F_BACK) || (f & F_SECRET) || this.windows.mask[i] || this.windows.mask[i - 1] || this.windows.mask[i + 1] || isLadderTile(L.tiles[i])) continue;
      const px = x * T - ox, py = y * T - oy;
      b.fillStyle = pilLo; b.fillRect(px + 6, py, 12, T);
      b.fillStyle = pilHi; b.fillRect(px + 6, py, 2, T);
      b.fillStyle = 'rgba(0,0,0,0.35)'; b.fillRect(px + 16, py, 2, T); b.fillRect(px + 4, py, 2, T); b.fillRect(px + 18, py, 2, T);
      if (this.solid(x, y - 1)) { b.fillStyle = pilLo; b.fillRect(px + 2, py, 20, 7); b.fillStyle = pilHi; b.fillRect(px + 2, py + 6, 20, 1); b.fillStyle = 'rgba(0,0,0,0.4)'; b.fillRect(px + 2, py + 7, 20, 2); }
      if (this.solid(x, y + 1)) { b.fillStyle = pilLo; b.fillRect(px + 2, py + T - 6, 20, 6); b.fillStyle = pilHi; b.fillRect(px + 2, py + T - 6, 20, 1); }
    }
    // soft occlusion where the wall meets stone, a lit lip where it meets open sky
    for (let y = y0; y < y0 + CHUNK; y++) for (let x = x0; x < x0 + CHUNK; x++) {
      if (x >= L.w || y >= L.h) continue;
      const i = y * L.w + x, f = L.flags[i];
      if (!(f & F_BACK) || (f & F_SECRET)) continue;
      const px = x * T - ox, py = y * T - oy;
      const win = this.windows.mask[i];
      if (win) {
        // window frame edges
        b.fillStyle = p.wallLo;
        if (!this.windows.mask[i - 1]) b.fillRect(px, py, 2, T);
        if (!this.windows.mask[i + 1]) b.fillRect(px + T - 2, py, 2, T);
        if (!this.windows.mask[i + L.w]) { b.fillRect(px, py + T - 3, T, 3); b.fillStyle = p.wallHi; b.fillRect(px, py + T - 4, T, 1); }
        if (!this.windows.mask[i - L.w]) {
          // arch top
          b.fillStyle = p.wallLo; b.fillRect(px, py, T, 3);
          const left = !this.windows.mask[i - 1];
          b.beginPath(); if (left) { b.moveTo(px, py); b.lineTo(px + 9, py); b.lineTo(px, py + 9); } else { b.moveTo(px + T, py); b.lineTo(px + T - 9, py); b.lineTo(px + T, py + 9); }
          b.closePath(); b.fill();
        }
        // mullion
        if (this.windows.mask[i + 1] && !this.windows.mask[i - 1]) { b.fillStyle = p.wallLo; b.fillRect(px + T - 1, py, 2, T); }
        continue;
      }
      const grad = (gx, gy, w, h, vertical, flip, a) => {
        const g = vertical ? b.createLinearGradient(0, gy, 0, gy + h) : b.createLinearGradient(gx, 0, gx + w, 0);
        g.addColorStop(flip ? 1 : 0, `rgba(0,0,0,${a})`); g.addColorStop(flip ? 0 : 1, 'rgba(0,0,0,0)');
        b.fillStyle = g; b.fillRect(gx, gy, w, h);
      };
      if (this.solid(x, y - 1)) grad(px, py, T, 16, true, false, 0.5);
      if (this.solid(x, y + 1)) grad(px, py + T - 9, T, 9, true, true, 0.3);
      if (this.solid(x - 1, y)) grad(px, py, 11, T, false, false, 0.4);
      if (this.solid(x + 1, y)) grad(px + T - 11, py, 11, T, false, true, 0.4);
      // edge against open air
      const open = (xx, yy) => !this.solid(xx, yy) && !(L.flag(xx, yy) & F_BACK);
      b.fillStyle = p.wallHi;
      if (open(x - 1, y)) b.fillRect(px, py, 2, T);
      if (open(x + 1, y)) b.fillRect(px + T - 2, py, 2, T);
      if (open(x, y - 1)) b.fillRect(px, py, T, 2);
    }
    // ladders and vines
    for (let y = y0; y < y0 + CHUNK; y++) for (let x = x0; x < x0 + CHUNK; x++) {
      if (x >= L.w || y >= L.h) continue;
      const i = y * L.w + x, t = L.tiles[i];
      if (!isLadderTile(t) || (L.flags[i] & F_SECRET)) continue;
      const px = x * T - ox, py = y * T - oy;
      if (L.flags[i] & F_VINE) {
        b.strokeStyle = '#2f6a3a'; b.lineWidth = 3; b.lineCap = 'round';
        b.beginPath(); b.moveTo(px + 12 + Math.sin(y * 1.7) * 3, py); b.quadraticCurveTo(px + 12 + Math.sin(y * 1.7 + 1) * 6, py + 12, px + 12 + Math.sin((y + 1) * 1.7) * 3, py + T); b.stroke();
        b.strokeStyle = '#58b06a'; b.lineWidth = 1; b.stroke();
        b.fillStyle = '#4c9a58';
        for (let k = 0; k < 3; k++) { const s = hash2(x, y * 3 + k, 2) < 0.5 ? -1 : 1; b.beginPath(); b.ellipse(px + 12 + s * 5, py + 4 + k * 8, 4, 2, s * 0.6, 0, 6.3); b.fill(); }
        continue;
      }
      const leftL = isLadderTile(L.tile(x - 1, y)), rightL = isLadderTile(L.tile(x + 1, y));
      const wood = '#5a4028', woodHi = '#8a6a44';
      b.fillStyle = '#0a0806';
      if (!leftL) b.fillRect(px + 3, py, 4, T);
      if (!rightL) b.fillRect(px + T - 7, py, 4, T);
      b.fillStyle = wood;
      if (!leftL) b.fillRect(px + 4, py, 2, T);
      if (!rightL) b.fillRect(px + T - 6, py, 2, T);
      for (let k = 0; k < 3; k++) {
        const ry = py + 3 + k * 8;
        b.fillStyle = '#0a0806'; b.fillRect(px + (leftL ? 0 : 4), ry - 1, T - (leftL ? 0 : 4) - (rightL ? 0 : 4), 4);
        b.fillStyle = woodHi; b.fillRect(px + (leftL ? 0 : 5), ry, T - (leftL ? 0 : 5) - (rightL ? 0 : 5), 2);
      }
    }
    b.restore();

    // ------------------------------------------------ front layer
    const t = this.tctx, S = TILE_ATLAS_SIZE, MT = PAD / T;
    const W = CPX + PAD * 2;
    t.globalCompositeOperation = 'source-over';
    t.clearRect(0, 0, W, W);
    for (let vy = y0 - MT; vy <= y0 + CHUNK + MT; vy++) for (let vx = x0 - MT; vx <= x0 + CHUNK + MT; vx++) {
      const m = (this.solid(vx - 1, vy - 1) ? 1 : 0) | (this.solid(vx, vy - 1) ? 2 : 0) | (this.solid(vx - 1, vy) ? 4 : 0) | (this.solid(vx, vy) ? 8 : 0);
      if (m === 0) continue;
      t.drawImage(this.atlas, (m % 4) * S, (m >> 2) * S, S, S, vx * T - T / 2 - ox + PAD, vy * T - T / 2 - oy + PAD, T, T);
    }
    // cracked walls and floors keep a tell: marked in the mask, painted in the pixel pass
    const weak = [];
    for (let y = y0 - 1; y <= y0 + CHUNK; y++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
      const tile = L.tile(x, y);
      if ((tile === BREAKABLE || tile === CRACKED) && !(L.flag(x, y) & F_SECRET)) weak.push([x, y]);
    }
    // ---- pixel pass: distance into the stone, masonry courses, rim light
    const img = t.getImageData(0, 0, W, W), d = img.data, D = this.dist;
    const br = this.brickRgb;
    // 1 = stone, 2 = the tile set's accent stones
    const kind = new Uint8Array(W * W);
    for (let i = 0; i < W * W; i++) {
      const o = i * 4;
      if (d[o + 3] > 127) { kind[i] = (d[o] === br[0] && d[o + 1] === br[1] && d[o + 2] === br[2]) ? 2 : 1; D[i] = 255; } else D[i] = 0;
    }
    // chamfer distance to the nearest open pixel (everything beyond the canvas counts as stone)
    for (let y = 1; y < W - 1; y++) for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
      if (!D[i]) continue;
      let v = D[i];
      const a1 = D[i - 1] + 3, a2 = D[i - W] + 3, a3 = D[i - W - 1] + 4, a4 = D[i - W + 1] + 4;
      if (a1 < v) v = a1; if (a2 < v) v = a2; if (a3 < v) v = a3; if (a4 < v) v = a4;
      D[i] = v > 255 ? 255 : v;
    }
    for (let y = W - 2; y > 0; y--) for (let x = W - 2, i = y * W + W - 2; x > 0; x--, i--) {
      if (!D[i]) continue;
      let v = D[i];
      const a1 = D[i + 1] + 3, a2 = D[i + W] + 3, a3 = D[i + W + 1] + 4, a4 = D[i + W - 1] + 4;
      if (a1 < v) v = a1; if (a2 < v) v = a2; if (a3 < v) v = a3; if (a4 < v) v = a4;
      D[i] = v > 255 ? 255 : v;
    }
    const rim = this.rim, deep = this.stone, tones = this.tones, acc = this.accent;
    const litTop = this.outdoor ? 1 : 0.85;
    const FADE = 34 * 3;                       // chamfer units: about 34px of lit stone
    for (let y = PAD; y < W - PAD; y++) for (let x = PAD; x < W - PAD; x++) {
      const i = y * W + x, o = i * 4;
      if (!kind[i]) { d[o + 3] = 0; continue; }
      d[o + 3] = 255;
      const wx = x - PAD + ox, wy = y - PAD + oy;
      // running-bond courses, 8px tall
      const row = Math.floor(wy / 8), off = (row & 1) * 8, col = Math.floor((wx + off) / 16);
      const mortar = (wy % 8 + 8) % 8 === 0 || ((wx + off) % 16 + 16) % 16 === 0;
      const h = hash2(col, row, 77);
      let c = kind[i] === 2 ? acc : h < 0.2 ? tones[0] : h > 0.8 ? tones[2] : tones[1];
      let r = c[0], g = c[1], b2 = c[2];
      if (mortar) { r *= 0.66; g *= 0.66; b2 *= 0.68; }
      else if ((wy % 8 + 8) % 8 === 1) { r = r * 1.1 + 4; g = g * 1.1 + 4; b2 = b2 * 1.1 + 4; }      // a lit top to each course
      // fall away into the dark mass
      const dv = D[i];
      let k = (dv - 6) / FADE; k = k < 0 ? 0 : k > 1 ? 1 : k; k = k * k * (3 - 2 * k) * 0.8;   // the mass keeps a ghost of its courses
      r += (deep[0] - r) * k; g += (deep[1] - g) * k; b2 += (deep[2] - b2) * k;
      // rim light: strongest on surfaces that face up
      let e = 0;
      if (!kind[i - W]) e = litTop;
      else if (!kind[i - 2 * W]) e = litTop * 0.5;
      else if (!kind[i - 1] || !kind[i + 1]) e = 0.3;
      else if (!kind[i + W]) e = 0.12;
      else if (!kind[i - 3 * W]) { r *= 0.7; g *= 0.7; b2 *= 0.72; }                                  // shadow line under the lip
      if (e > 0) { r += (rim[0] - r) * e; g += (rim[1] - g) * e; b2 += (rim[2] - b2) * e; }
      d[o] = r > 255 ? 255 : r; d[o + 1] = g > 255 ? 255 : g; d[o + 2] = b2 > 255 ? 255 : b2;
    }
    t.putImageData(img, 0, 0);
    // weak masonry: a paler face and hairline cracks - noticeable if you look, easy to walk past
    t.globalCompositeOperation = 'source-atop';
    for (const [x, y] of weak) {
      const px = x * T - ox + PAD, py = y * T - oy + PAD;
      t.fillStyle = rgba(p.rim, 0.1); t.fillRect(px, py, T, T);
      t.strokeStyle = rgba(p.stone, 0.85); t.lineWidth = 1;
      t.beginPath();
      let lx = px + 3 + hash2(x, y, 31) * 6, ly = py;
      t.moveTo(lx, ly);
      for (let k = 1; k <= 4; k++) { lx += (hash2(x, y, 32 + k) - 0.5) * 12; ly = py + k * 6; t.lineTo(lx, ly); }
      t.moveTo(px + 14, py + 5); t.lineTo(px + 20, py + 11); t.lineTo(px + 17, py + 19);
      t.stroke();
    }
    t.globalCompositeOperation = 'source-over';
    const f = ch.front.getContext('2d');
    f.clearRect(0, 0, CPX, CPX);
    f.drawImage(this.tmp, -PAD, -PAD);
    // platforms, spikes and surface growth
    for (let y = y0; y < y0 + CHUNK; y++) for (let x = x0; x < x0 + CHUNK; x++) {
      if (x >= L.w || y >= L.h) continue;
      const i = y * L.w + x, tile = L.tiles[i];
      if (L.flags[i] & F_SECRET) continue;
      const px = x * T - ox, py = y * T - oy;
      if (isOneWayTile(tile)) {
        const lp = isOneWayTile(L.tile(x - 1, y)), rp = isOneWayTile(L.tile(x + 1, y));
        const wood = p.plank || '#5c4129', hi = p.plankHi || '#94714a';
        f.fillStyle = '#080604'; f.fillRect(px - (lp ? 0 : 1), py - 1, T + (lp ? 0 : 1) + (rp ? 0 : 1), 7);
        f.fillStyle = wood; f.fillRect(px, py, T, 5);
        f.fillStyle = hi; f.fillRect(px, py, T, 1);
        f.fillStyle = '#080604'; f.fillRect(px + ((hash2(x, y, 41) * 14) | 0) + 4, py + 1, 1, 4);
        if (!lp && !this.solid(x - 1, y)) { f.fillStyle = '#080604'; f.fillRect(px + 1, py + 5, 3, 5); f.fillStyle = wood; f.fillRect(px + 2, py + 5, 1, 4); }
        if (!rp && !this.solid(x + 1, y)) { f.fillStyle = '#080604'; f.fillRect(px + T - 4, py + 5, 3, 5); f.fillStyle = wood; f.fillRect(px + T - 3, py + 5, 1, 4); }
      } else if (tile === SPIKE) {
        for (let k = 0; k < 3; k++) {
          const sx = px + 4 + k * 8, hh = 13 + ((hash2(x * 3 + k, y, 51) * 5) | 0);
          f.fillStyle = '#06070a'; f.beginPath(); f.moveTo(sx - 5, py + T + 1); f.lineTo(sx, py + T - hh - 1); f.lineTo(sx + 5, py + T + 1); f.closePath(); f.fill();
          f.fillStyle = '#7f8b9c'; f.beginPath(); f.moveTo(sx - 3, py + T); f.lineTo(sx, py + T - hh + 1); f.lineTo(sx + 3, py + T); f.closePath(); f.fill();
          f.fillStyle = '#d5deea'; f.fillRect(sx, py + T - hh + 2, 1, hh - 6);
        }
      } else if (tile === EMPTY && this.solid(x, y + 1) && !(L.flags[i] & F_LIQUID)) {
        // tufts on floors
        const h = hash2(x, y, 61);
        if (h < (p.growth ?? 0.35)) {
          f.fillStyle = mixHex(p.stone, p.rim, 0.55);
          const n = 2 + ((h * 40) | 0) % 3;
          for (let k = 0; k < n; k++) { const gx = px + 3 + ((hash2(x, y, 62 + k) * 18) | 0), gh = 2 + ((hash2(x, y, 66 + k) * 4) | 0); f.fillRect(gx, py + T - gh, 1, gh + 1); }
        }
      } else if (tile === EMPTY && this.solid(x, y - 1) && (L.flags[i] & F_BACK)) {
        // drips / roots under ceilings
        const h = hash2(x, y, 71);
        if (h < 0.16) {
          f.fillStyle = mixHex(p.stone, p.brick, 0.8);
          const gx = px + 4 + ((h * 90) | 0) % 16, gh = 4 + ((hash2(x, y, 72) * 9) | 0);
          f.fillRect(gx, py - 1, 2, gh); f.fillRect(gx, py + gh - 1, 1, 2);
        }
      }
    }
  }
}
