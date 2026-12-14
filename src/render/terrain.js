// Terrain rendering. The solid mass is drawn with the 16-tile corner-matched set exactly as it was
// made: a near-black silhouette with slate stones in it. Each visual tile sits on a cell corner and
// is chosen by the four cells around it. The only things added are a thin lit rim and growth on
// surfaces that face up, and roots under ceilings. Behind it, interiors stay open to the backdrop,
// with piers, arches and stretches of saturated wall. Chunks are baked lazily and cached.
import { T, EMPTY, SPIKE, BREAKABLE, CRACKED, isSolidTile, isLadderTile, isOneWayTile,
  F_BACK, F_SECRET, F_LIQUID, F_VINE } from '../world/tiles.js';
import { CHUNK } from '../world/level.js';
import { hexToRgb, hash2, mixHex, rgba } from '../core/util.js';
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

// The atlas stores which pixels are body and which are the set's own accent stones; here they get
// their colours back.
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

const PAD = T, CPX = CHUNK * T;        // margin so every chunk sees the stone around it
const BAY = 6;                         // a pier every sixth column
const OPEN = 0, WALL = 1, PIER = 2;

export class Terrain {
  constructor(level, palette) {
    this.level = level; this.pal = palette;
    // the tile set's own colours, leaning a few percent toward the biome so it sits in the scene
    this.stoneHex = mixHex(palette.stone, palette.deep, 0.3);
    this.brickHex = mixHex(palette.brick, palette.wallLo, 0.22);
    this.atlas = colourAtlas(atlasMask, this.stoneHex, this.brickHex);
    this.stone = hexToRgb(this.stoneHex); this.brick = hexToRgb(this.brickHex); this.rim = hexToRgb(palette.rim);
    this.faint = hexToRgb(mixHex(this.stoneHex, this.brickHex, 0.55));
    this.chunks = new Map();
    this.tmp = makeCanvas(CPX + PAD * 2, CPX + PAD * 2);
    this.tctx = this.tmp.getContext('2d', { willReadFrequently: true });
    this.shadeCv = makeCanvas(CHUNK + 2, CHUNK + 2);
    this.wallPattern = this.makeWallPattern();
    this.kind = this.planStructure();
    this.outdoor = level.outdoor;
  }

  solid(x, y) {
    const L = this.level;
    if (x < 0 || y < 0 || x >= L.w || y >= L.h) return true;
    const i = y * L.w + x;
    return isSolidTile(L.tiles[i]) || (L.flags[i] & F_SECRET) !== 0;
  }

  // Flat wall colour with a scatter of lighter and darker stones - the same idea as the tile set.
  makeWallPattern() {
    const p = this.pal, S = 96;
    const c = makeCanvas(S, S), x = c.getContext('2d');
    x.fillStyle = p.wall; x.fillRect(0, 0, S, S);
    for (let r = 0; r < 12; r++) {
      const off = (r & 1) * 8;
      for (let k = -1; k < 7; k++) {
        const h = hash2((k + 7) % 6, r, 11);
        if (h > 0.16 && h < 0.86) continue;
        x.fillStyle = h <= 0.16 ? mixHex(p.wall, p.wallLo, 0.55) : mixHex(p.wall, p.wallHi, 0.4);
        x.fillRect(k * 16 + off + 1, r * 8 + 1, 15, 7);
      }
    }
    return c;
  }

  // What stands behind the play space. Interiors are open to the backdrop; what is left of the
  // building is a pier every few columns, stretches of wall hanging from ceilings, and solid wall
  // in anything too tight to be a hall (crawlways, shafts, cisterns).
  planStructure() {
    const L = this.level, W = L.w, H = L.h;
    const kind = new Uint8Array(W * H), across = new Uint16Array(W * H);
    const inside = (i) => (L.flags[i] & F_BACK) !== 0 && !(L.flags[i] & F_SECRET) && !isSolidTile(L.tiles[i]);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!inside(y * W + x)) continue;
      let x1 = x; while (x1 + 1 < W && inside(y * W + x1 + 1)) x1++;
      for (let k = x; k <= x1; k++) across[y * W + k] = x1 - x + 1;
      x = x1;
    }
    const seed = (L.seed & 1023) + 3;
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) {
        if (!inside(y * W + x)) continue;
        let y1 = y; while (y1 + 1 < H && inside((y1 + 1) * W + x)) y1++;
        const n = y1 - y + 1, h = hash2(Math.floor(x / BAY), y, seed), drop = 1 + (((h * 40) | 0) & 1);
        for (let yy = y; yy <= y1; yy++) {
          const i = yy * W + x;
          if ((L.flags[i] & F_LIQUID) || n < 3 || across[i] < 3) kind[i] = WALL;
          else if (x % BAY === 2) kind[i] = PIER;
          else if (h < 0.1 || (h < 0.36 && n >= 5 && yy - y < drop)) kind[i] = WALL;
        }
        y = y1;
      }
    }
    return kind;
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
    this.bakeBack(cx, cy, ch);
    this.bakeFront(cx, cy, ch);
  }

  // ------------------------------------------------------------ piers, walls, shade, ladders
  bakeBack(cx, cy, ch) {
    const L = this.level, p = this.pal, W = L.w, K = this.kind;
    const x0 = cx * CHUNK, y0 = cy * CHUNK, ox = x0 * T, oy = y0 * T;
    const b = ch.back.getContext('2d');
    b.clearRect(0, 0, CPX, CPX);
    const pat = b.createPattern(this.wallPattern, 'repeat');
    const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < L.h && (L.flags[y * W + x] & F_BACK) !== 0 && !(L.flags[y * W + x] & F_SECRET) && !isSolidTile(L.tiles[y * W + x]);
    const kd = (x, y) => (inside(x, y) ? K[y * W + x] : WALL);          // rock counts as wall
    const isOpen = (x, y) => inside(x, y) && K[y * W + x] === OPEN;
    const each = (fn) => {
      for (let y = y0; y < y0 + CHUNK; y++) for (let x = x0; x < x0 + CHUNK; x++) {
        if (x >= W || y >= L.h || !inside(x, y)) continue;
        fn(x, y, K[y * W + x], x * T - ox, y * T - oy);
      }
    };
    const edgeHi = mixHex(p.wallHi, p.layers[0], 0.3);
    // walls, and piers that have wall beside them
    each((x, y, k, px, py) => {
      if (k === OPEN) return;
      const free = k === PIER && isOpen(x - 1, y) && isOpen(x + 1, y);
      if (free) return;
      b.fillStyle = pat; b.fillRect(px, py, T, T);
      const n = (hash2(x >> 2, y >> 2, 3) + hash2(x >> 3, y >> 3, 4)) * 0.5;
      b.fillStyle = rgba(p.deep, 0.02 + n * 0.16); b.fillRect(px, py, T, T);
      b.fillStyle = edgeHi;
      if (isOpen(x - 1, y)) b.fillRect(px, py, 2, T);
      if (isOpen(x + 1, y)) b.fillRect(px + T - 2, py, 2, T);
      b.fillStyle = p.wallLo;
      if (isOpen(x, y + 1)) b.fillRect(px, py + T - 3, T, 3);
    });
    // free-standing piers: capital, shaft, base
    each((x, y, k, px, py) => {
      if (k !== PIER || !isOpen(x - 1, y) || !isOpen(x + 1, y)) return;
      const top = kd(x, y - 1) !== PIER || !isOpen(x - 1, y - 1) || !isOpen(x + 1, y - 1);
      const bot = kd(x, y + 1) !== PIER || !isOpen(x - 1, y + 1) || !isOpen(x + 1, y + 1);
      b.fillStyle = p.wall; b.fillRect(px + 5, py, 14, T);
      b.fillStyle = edgeHi; b.fillRect(px + 5, py, 2, T);
      b.fillStyle = p.wallLo; b.fillRect(px + 16, py, 3, T);
      if (hash2(x, y, 23) < 0.6) { b.fillStyle = rgba(p.wallLo, 0.7); b.fillRect(px + 7, py + 4 + ((hash2(x, y, 24) * 14) | 0), 9, 1); }
      if (top) {
        b.fillStyle = p.wall; b.fillRect(px, py, T, 7); b.fillRect(px + 2, py + 7, 20, 4);
        b.fillStyle = edgeHi; b.fillRect(px, py, 2, 7); b.fillRect(px + 2, py + 7, 2, 4);
        b.fillStyle = p.wallLo; b.fillRect(px, py + 6, T, 1); b.fillRect(px + 2, py + 10, 20, 1);
      }
      if (bot) {
        b.fillStyle = p.wall; b.fillRect(px + 2, py + T - 7, 20, 7);
        b.fillStyle = edgeHi; b.fillRect(px + 2, py + T - 7, 20, 1); b.fillRect(px + 2, py + T - 7, 2, 7);
        b.fillStyle = p.wallLo; b.fillRect(px + 19, py + T - 6, 3, 6);
      }
    });
    // arches: where an open span meets something to spring from, the corner is filled down to a curve
    for (let y = y0; y < y0 + CHUNK; y++) for (let x = x0; x < x0 + CHUNK; x++) {
      if (!isOpen(x, y) || isOpen(x, y - 1)) continue;
      const head = (xx) => isOpen(xx, y) && !isOpen(xx, y - 1);
      if (x > x0 && head(x - 1)) continue;                       // one pass per span, from its first cell in this chunk
      let a = x; while (head(a - 1)) a--;
      let e = x; while (head(e + 1)) e++;
      const span = (e - a + 1) * T, half = Math.min(span / 2, 62), rise = Math.round(Math.min(half * 0.5, 26));
      const xa = a * T - ox, xe = (e + 1) * T - ox, top = y * T - oy;
      b.fillStyle = pat;
      if (!isOpen(a - 1, y)) { b.beginPath(); b.moveTo(xa, top); b.lineTo(xa + half, top); b.ellipse(xa + half, top + rise, half, rise, 0, -Math.PI / 2, Math.PI, true); b.closePath(); b.fill(); }
      if (!isOpen(e + 1, y)) { b.beginPath(); b.moveTo(xe, top); b.lineTo(xe - half, top); b.ellipse(xe - half, top + rise, half, rise, 0, -Math.PI / 2, 0, false); b.closePath(); b.fill(); }
    }
    // a rail where an opening ends above more wall
    each((x, y, k, px, py) => {
      if (k !== OPEN || !inside(x, y + 1) || K[(y + 1) * W + x] !== WALL) return;
      b.fillStyle = p.wallLo; b.fillRect(px, py + T - 9, T, 2);
      for (let q = 2; q < T; q += 6) b.fillRect(px + q, py + T - 8, 2, 8);
      b.fillStyle = edgeHi; b.fillRect(px, py + T - 10, T, 1);
    });
    // shade: the space darkens toward the rock, most of all under ceilings. One sample per cell,
    // smoothed up by the canvas.
    {
      const n = CHUNK + 2, sc = this.shadeCv.getContext('2d'), img = sc.createImageData(n, n), d = img.data, dc = hexToRgb(p.deep);
      for (let yy = 0; yy < n; yy++) for (let xx = 0; xx < n; xx++) {
        const gx = x0 - 1 + xx, gy = y0 - 1 + yy;
        let a;
        if (this.solid(gx, gy)) a = 0.78;
        else {
          a = this.solid(gx, gy - 1) ? 0.5 : this.solid(gx, gy - 2) ? 0.27 : this.solid(gx, gy - 3) ? 0.1 : 0;
          const side = this.solid(gx - 1, gy) || this.solid(gx + 1, gy) ? 0.36 : this.solid(gx - 2, gy) || this.solid(gx + 2, gy) ? 0.13 : 0;
          a = Math.max(a, side) + (a > 0 && side > 0 ? 0.1 : 0);
          if (this.solid(gx, gy + 1)) a = Math.max(a, 0.1);
        }
        const o = (yy * n + xx) * 4;
        d[o] = dc[0]; d[o + 1] = dc[1]; d[o + 2] = dc[2]; d[o + 3] = Math.round(a * 255);
      }
      sc.putImageData(img, 0, 0);
      b.imageSmoothingEnabled = true;
      b.drawImage(this.shadeCv, -T, -T, n * T, n * T);
      b.imageSmoothingEnabled = false;
    }
    // ladders and vines
    const rail = mixHex(this.stoneHex, '#3a2a1c', 0.5), rung = mixHex(rail, p.rim, 0.32);
    for (let y = y0; y < y0 + CHUNK; y++) for (let x = x0; x < x0 + CHUNK; x++) {
      if (x >= L.w || y >= L.h) continue;
      const i = y * W + x, t = L.tiles[i];
      if (!isLadderTile(t) || (L.flags[i] & F_SECRET)) continue;
      const px = x * T - ox, py = y * T - oy;
      if (L.flags[i] & F_VINE) {
        b.strokeStyle = '#123a1e'; b.lineWidth = 4; b.lineCap = 'round';
        b.beginPath(); b.moveTo(px + 12 + Math.sin(y * 1.7) * 3, py); b.quadraticCurveTo(px + 12 + Math.sin(y * 1.7 + 1) * 6, py + 12, px + 12 + Math.sin((y + 1) * 1.7) * 3, py + T); b.stroke();
        b.strokeStyle = '#49c46a'; b.lineWidth = 1; b.stroke();
        b.fillStyle = '#3fae5a';
        for (let k = 0; k < 3; k++) { const s = hash2(x, y * 3 + k, 2) < 0.5 ? -1 : 1; b.beginPath(); b.ellipse(px + 12 + s * 5, py + 4 + k * 8, 4, 2, s * 0.6, 0, 6.3); b.fill(); }
        continue;
      }
      const leftL = isLadderTile(L.tile(x - 1, y)), rightL = isLadderTile(L.tile(x + 1, y));
      b.fillStyle = rail;
      if (!leftL) b.fillRect(px + 3, py, 3, T);
      if (!rightL) b.fillRect(px + T - 6, py, 3, T);
      for (let k = 0; k < 3; k++) {
        const ry = py + 3 + k * 8;
        b.fillStyle = rail; b.fillRect(px + (leftL ? 0 : 4), ry, T - (leftL ? 0 : 4) - (rightL ? 0 : 4), 3);
        b.fillStyle = rung; b.fillRect(px + (leftL ? 0 : 5), ry, T - (leftL ? 0 : 5) - (rightL ? 0 : 5), 1);
      }
    }
  }

  // ------------------------------------------------------------ the silhouette
  bakeFront(cx, cy, ch) {
    const L = this.level, p = this.pal;
    const x0 = cx * CHUNK, y0 = cy * CHUNK, ox = x0 * T, oy = y0 * T;
    const t = this.tctx, S = TILE_ATLAS_SIZE, MT = PAD / T;
    const W = CPX + PAD * 2;
    t.globalCompositeOperation = 'source-over';
    t.clearRect(0, 0, W, W);
    for (let vy = y0 - MT; vy <= y0 + CHUNK + MT; vy++) for (let vx = x0 - MT; vx <= x0 + CHUNK + MT; vx++) {
      const m = (this.solid(vx - 1, vy - 1) ? 1 : 0) | (this.solid(vx, vy - 1) ? 2 : 0) | (this.solid(vx - 1, vy) ? 4 : 0) | (this.solid(vx, vy) ? 8 : 0);
      if (m === 0) continue;
      t.drawImage(this.atlas, (m % 4) * S, (m >> 2) * S, S, S, vx * T - T / 2 - ox + PAD, vy * T - T / 2 - oy + PAD, T, T);
    }
    // ---- pixel pass: a lit rim on what faces up, a breath of light on the other edges, and a few
    // of the set's slate stones scattered through the big masses so they are not a flat void
    const img = t.getImageData(0, 0, W, W), d = img.data;
    const st = this.stone, br = this.brick, rim = this.rim, faint = this.faint;
    const kind = new Uint8Array(W * W);
    for (let i = 0; i < W * W; i++) if (d[i * 4 + 3] > 127) kind[i] = 1;
    const lit = this.outdoor ? 1 : 0.9;
    for (let y = 2; y < W - 2; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, o = i * 4;
      if (!kind[i]) { d[o + 3] = 0; continue; }
      d[o + 3] = 255;
      let r = d[o], g = d[o + 1], b2 = d[o + 2];
      const wx = x - PAD + ox, wy = y - PAD + oy;
      if (r === st[0] && g === st[1] && b2 === st[2]) {
        const row = Math.floor(wy / 6), off = (row & 1) * 7, col = Math.floor((wx + off) / 14);
        if (hash2(col, row, 77) < 0.045 && ((wy % 6) + 6) % 6 !== 0 && ((wx + off) % 14 + 14) % 14 !== 0) { r = faint[0]; g = faint[1]; b2 = faint[2]; }
      }
      let e = 0;
      if (!kind[i - W]) e = hash2(wx, 0, 5) < 0.9 ? lit : lit * 0.5;               // the lit lip
      else if (!kind[i - 2 * W]) e = hash2(wx >> 1, wy, 6) < 0.45 ? lit * 0.42 : 0.1;   // moss biting into it
      else if (!kind[i - 1] || !kind[i + 1]) e = 0.13;
      else if (!kind[i + W]) e = 0.07;
      if (e > 0) { r += (rim[0] - r) * e; g += (rim[1] - g) * e; b2 += (rim[2] - b2) * e; }
      d[o] = r; d[o + 1] = g; d[o + 2] = b2;
    }
    t.putImageData(img, 0, 0);
    // weak masonry: hairline cracks in the set's slate - noticeable if you look, easy to walk past
    t.globalCompositeOperation = 'source-atop';
    for (let y = y0 - 1; y <= y0 + CHUNK; y++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
      const tile = L.tile(x, y);
      if ((tile !== BREAKABLE && tile !== CRACKED) || (L.flag(x, y) & F_SECRET)) continue;
      const px = x * T - ox + PAD, py = y * T - oy + PAD;
      t.fillStyle = rgba(this.brickHex, 0.5); t.fillRect(px + 2, py + 2, T - 4, T - 4);
      t.strokeStyle = mixHex(this.brickHex, p.rim, 0.3); t.lineWidth = 1;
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
    // ---- platforms, spikes, growth
    const blade = p.rim, bladeLo = mixHex(p.rim, this.stoneHex, 0.45);
    const plank = mixHex(this.stoneHex, '#2c1c12', 0.6), plankTop = mixHex(p.rim, '#ffffff', 0.15);
    const growth = p.growth ?? 0.62;
    for (let y = y0; y < y0 + CHUNK; y++) for (let x = x0; x < x0 + CHUNK; x++) {
      if (x >= L.w || y >= L.h) continue;
      const i = y * L.w + x, tile = L.tiles[i];
      if (L.flags[i] & F_SECRET) continue;
      const px = x * T - ox, py = y * T - oy;
      if (isOneWayTile(tile)) {
        const lp = isOneWayTile(L.tile(x - 1, y)), rp = isOneWayTile(L.tile(x + 1, y));
        f.fillStyle = plank; f.fillRect(px, py, T, 6);
        f.fillStyle = plankTop; f.fillRect(px, py, T, 1);
        f.fillStyle = this.stoneHex; f.fillRect(px + ((hash2(x, y, 41) * 14) | 0) + 4, py + 1, 1, 5);
        // a truss under the deck, and brackets where it ends in the open
        f.fillStyle = plank;
        f.fillRect(px, py + 9, T, 1);
        f.fillRect(px + 5, py + 6, 1, 3); f.fillRect(px + 17, py + 6, 1, 3);
        if (!lp && !this.solid(x - 1, y)) f.fillRect(px, py + 6, 2, 6);
        if (!rp && !this.solid(x + 1, y)) f.fillRect(px + T - 2, py + 6, 2, 6);
      } else if (tile === SPIKE) {
        for (let k = 0; k < 3; k++) {
          const sx = px + 4 + k * 8, hh = 13 + ((hash2(x * 3 + k, y, 51) * 5) | 0);
          f.fillStyle = this.stoneHex; f.beginPath(); f.moveTo(sx - 4, py + T + 1); f.lineTo(sx, py + T - hh - 1); f.lineTo(sx + 4, py + T + 1); f.closePath(); f.fill();
          f.fillStyle = '#e8f0fa'; f.fillRect(sx, py + T - hh, 1, 5);
          f.fillStyle = mixHex(this.brickHex, '#e8f0fa', 0.35); f.fillRect(sx, py + T - hh + 5, 1, hh - 8);
        }
      } else if (tile === EMPTY && this.solid(x, y + 1) && !(L.flags[i] & F_LIQUID)) {
        // grass on floors: clumps of a few blades
        const h = hash2(x, y, 61);
        if (h < growth) {
          const n = 2 + ((h * 97) | 0) % 4, base = px + 2 + ((hash2(x, y, 60) * 10) | 0);
          for (let k = 0; k < n; k++) {
            const gx = base + k * 2 + ((hash2(x, y, 62 + k) * 2) | 0), gh = 2 + ((hash2(x, y, 66 + k) * 5) | 0);
            f.fillStyle = hash2(x, y, 70 + k) < 0.55 ? blade : bladeLo;
            f.fillRect(gx, py + T - gh, 1, gh + 1);
          }
        }
      } else if (tile === EMPTY && this.solid(x, y - 1)) {
        // roots and drips under ceilings, part of the silhouette
        const h = hash2(x, y, 71);
        if (h < 0.42) {
          f.fillStyle = this.stoneHex;
          const n = 1 + ((h * 50) | 0) % 3;
          for (let k = 0; k < n; k++) {
            const gx = px + 2 + ((hash2(x, y, 72 + k) * 20) | 0), gh = 3 + ((hash2(x, y, 76 + k) * 13) | 0);
            f.fillRect(gx, py - 1, 2, gh); f.fillRect(gx, py + gh - 1, 1, 3);
          }
        }
      }
    }
  }
}
