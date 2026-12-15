// The dressing (what stands, hangs, grows and is scattered where) is decided once per level by
// src/world/decor.js, following the roguevania kit's visuals rules; this file only draws it.
// Terrain rendering: a pure black silhouette with organic edges, in front of saturated backdrops.
// The solid tiles are turned into a soft field (the tile mask blurred), and the edge is where that
// field crosses one half, pushed in and out by noise: walls and ceilings wobble like hewn rock,
// convex corners round off, floors stay almost level so feet sit where the collision is. Grass,
// roots, stalactites, moss and pebbles grow out of the edges, all of the same black. Platforms,
// ladders and the larger dressing come from a painted silhouette kit (tools/props/kit.mjs): decks of
// planks, beams, stone or iron grating by biome; gravestones, bones, statues and rubble standing on
// floors and roots, chains, cages and banners hanging from ceilings, a shade lighter than the rock so
// they read as just behind the play. Behind the play space nothing else is drawn: only a soft shade
// near the rock, so the painted backdrop shows through. Chunks are baked lazily and cached.
import { T, EMPTY, SPIKE, BREAKABLE, CRACKED, isSolidTile, isDrawnSolid, isLadderTile, isOneWayTile,
  F_SECRET, F_LIQUID, F_VINE } from '../world/tiles.js';
import { CHUNK } from '../world/level.js';
import { hexToRgb, hash2, mixHex } from '../core/util.js';
import { art } from './art.js';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

const TAU = Math.PI * 2;
const INK = '#000000';                 // the silhouette: true black

// The silhouette kit by backdrop kit: which platform decks, what stands on floors and what hangs from
// ceilings. Floor pieces listed in FRONT are small enough to sit in the play layer itself.
const LEDGES = { hall: ['beam', 'stone'], ruins: ['beam', 'stone'], works: ['grate', 'beam'], forge: ['grate', 'beam'], nave: ['stone', 'beam'] };
const FLOOR_KIT = {
  hall: ['grave', 'bones', 'stump', 'statue', 'rubble', 'grass', 'fern'],
  ruins: ['grass', 'reeds', 'fence', 'rubble', 'stump', 'sapling', 'thorns'],
  works: ['rubble', 'bones', 'cage_down', 'reeds', 'fern'],
  forge: ['rubble', 'cage_down', 'stump', 'bones'],
  nave: ['statue', 'grave', 'stump', 'rubble', 'bones'],
};
const CEIL_KIT = {
  hall: ['roots', 'moss', 'vines', 'hook', 'cage', 'stalactites'],
  ruins: ['banner', 'vines', 'beam', 'moss'],
  works: ['roots', 'moss', 'hook', 'stalactites', 'vines'],
  forge: ['hook', 'cage', 'beam', 'banner'],
  nave: ['banner', 'cage', 'hook', 'moss'],
};
const FRONT = new Set(['grass', 'fern', 'reeds', 'thorns']);
const PAD = T, CPX = CHUNK * T;        // margin so every chunk sees the rock around it
const W = CPX + PAD * 2;               // the work canvas, chunk plus margin

// ---------------------------------------------------------------- noise
// Value noise on a lattice, sampled once per chunk and per octave, then read bilinearly per pixel.
function lattice(x0, y0, period, seed) {
  const gx0 = Math.floor(x0 / period) - 1, gy0 = Math.floor(y0 / period) - 1, n = Math.ceil(W / period) + 3;
  const v = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) v[j * n + i] = hash2(gx0 + i, gy0 + j, seed) * 2 - 1;
  return { v, n, gx0, gy0, period };
}
function sample(L, wx, wy) {
  const fx = wx / L.period - L.gx0, fy = wy / L.period - L.gy0;
  const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), n = L.n, o = iy * n + ix, v = L.v;
  const a = v[o] + (v[o + 1] - v[o]) * sx, b = v[o + n] + (v[o + n + 1] - v[o + n]) * sx;
  return a + (b - a) * sy;
}

// Box blur in place, horizontal then vertical, radius r.
function blur(src, tmp, r) {
  const k = 1 / (r * 2 + 1);
  for (let y = 0; y < W; y++) {
    const row = y * W; let s = 0;
    for (let x = -r; x <= r; x++) s += src[row + Math.min(W - 1, Math.max(0, x))];
    for (let x = 0; x < W; x++) {
      tmp[row + x] = s * k;
      s += src[row + Math.min(W - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(W - 1, Math.max(0, y)) * W + x];
    for (let y = 0; y < W; y++) {
      src[y * W + x] = s * k;
      s += tmp[Math.min(W - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
    }
  }
}

export class Terrain {
  constructor(level, palette) {
    this.level = level; this.pal = palette;
    this.rim = palette.rim;
    this.chunks = new Map();
    this.tmp = makeCanvas(W, W);
    this.tctx = this.tmp.getContext('2d', { willReadFrequently: true });
    this.field = new Float32Array(W * W); this.work = new Float32Array(W * W);
    this.shadeCv = makeCanvas(CHUNK + 2, CHUNK + 2);
    this.seed = (level.seed & 1023) + 11;
    this.outdoor = level.outdoor;
    const kit = palette.kit in LEDGES ? palette.kit : 'hall';
    this.ledges = LEDGES[kit]; this.floorKit = FLOOR_KIT[kit]; this.ceilKit = CEIL_KIT[kit];
    // dressing behind the play is a shade lighter than the rock
    this.backInk = mixHex(palette.deep, INK, 0.3);
    this.tinted = new Map();
    // the level's dressing, filed by every chunk each piece reaches into
    this.dec = level.decor || null;
    this.buckets = new Map();
    if (this.dec) this.fileDecor(this.dec);
  }

  fileDecor(D) {
    const add = (kind, it, x0, y0, x1, y1) => {
      for (let cy = Math.floor(y0 / CPX); cy <= Math.floor(y1 / CPX); cy++) for (let cx = Math.floor(x0 / CPX); cx <= Math.floor(x1 / CPX); cx++) {
        const k = cx + ',' + cy;
        let b = this.buckets.get(k); if (!b) { b = {}; this.buckets.set(k, b); }
        (b[kind] || (b[kind] = [])).push(it);
      }
    };
    for (const it of D.stamps) add('stamps', it, it.x * T, it.y * T, (it.x + it.size) * T, (it.y + it.size) * T);
    for (const it of D.wallJunk) add('wallJunk', it, it.x - it.size * T, it.y - it.size * T, it.x + it.size * T, it.y + it.size * T);
    for (const it of D.furniture) add('furniture', it, it.x - 2 * T, it.y - 3 * T, it.x + 2 * T, it.y + 4);
    for (const it of D.floorJunk) add('floorJunk', it, it.x - 2 * T, it.y - 2 * T, it.x + 2 * T, it.y + 4);
    for (const it of D.ceil) add('ceil', it, it.x - 2 * T, it.y - 4, it.x + 2 * T, it.y + 5 * T);
    for (const it of D.veg) add('veg', it, it.x - 2 * T, it.y - 2 * T, it.x + 2 * T, it.y + T);
    for (const it of D.ivy) add('ivy', it, it.x - T, it.y - 4, it.x + T, it.y + 2 * T);
    for (const it of D.leaves) add('leaves', it, it.x * T - T, it.y * T - T, (it.x + 2) * T, (it.y + 2) * T);
    for (const it of D.beams) add('beams', it, it.wall - 8 * T, it.top - 4, it.wall + 8 * T, it.top + 8 * T);
  }
  bucket(cx, cy) { return this.buckets.get(cx + ',' + cy) || {}; }

  // A kit piece in the back-dressing colour, made once.
  tint(key) {
    let c = this.tinted.get(key);
    if (c === undefined) {
      const im = art('ink/' + key);
      c = null;
      if (im) {
        c = makeCanvas(im.width, im.height);
        const x = c.getContext('2d');
        x.drawImage(im, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = this.backInk; x.fillRect(0, 0, im.width, im.height);
      }
      this.tinted.set(key, c);
    }
    return c;
  }

  solid(x, y) {
    const L = this.level;
    if (x < 0 || y < 0 || x >= L.w || y >= L.h) return true;
    const i = y * L.w + x;
    return isDrawnSolid(L.tiles[i]) || (L.flags[i] & F_SECRET) !== 0;   // invisible walls and roll gaps are not drawn
  }
  open(x, y) { return !this.solid(x, y); }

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
    if (layer === 'front') {
      // beyond the level's edge the rock goes on
      ctx.fillStyle = INK;
      if (camX < 0) ctx.fillRect(0, 0, Math.ceil(-camX), vh);
      if (camY < 0) ctx.fillRect(0, 0, vw, Math.ceil(-camY));
      if (camX + vw > L.pxW) ctx.fillRect(Math.floor(L.pxW - camX), 0, vw, vh);
      if (camY + vh > L.pxH) ctx.fillRect(0, Math.floor(L.pxH - camY), vw, vh);
    }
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

  // ------------------------------------------------------------ behind the actors
  // A soft shade gathering toward the rock, the dressing just behind the play, then the black things
  // that hang in the open: ladders and vines.
  bakeBack(cx, cy, ch) {
    const L = this.level, p = this.pal, Wt = L.w;
    const x0 = cx * CHUNK, y0 = cy * CHUNK, ox = x0 * T, oy = y0 * T;
    const b = ch.back.getContext('2d');
    b.clearRect(0, 0, CPX, CPX);
    {
      const n = CHUNK + 2, sc = this.shadeCv.getContext('2d'), img = sc.createImageData(n, n), d = img.data, dc = hexToRgb(p.deep);
      for (let yy = 0; yy < n; yy++) for (let xx = 0; xx < n; xx++) {
        const gx = x0 - 1 + xx, gy = y0 - 1 + yy;
        let a;
        if (this.solid(gx, gy)) a = 0.5;
        else {
          a = this.solid(gx, gy - 1) ? 0.3 : this.solid(gx, gy - 2) ? 0.14 : 0;
          const side = this.solid(gx - 1, gy) || this.solid(gx + 1, gy) ? 0.2 : 0;
          a = Math.max(a, side);
        }
        const o = (yy * n + xx) * 4;
        d[o] = dc[0]; d[o + 1] = dc[1]; d[o + 2] = dc[2]; d[o + 3] = Math.round(a * 255);
      }
      sc.putImageData(img, 0, 0);
      b.imageSmoothingEnabled = true;
      b.drawImage(this.shadeCv, -T, -T, n * T, n * T);
      b.imageSmoothingEnabled = false;
    }
    this.backDressing(b, cx, cy, ox, oy);
    b.fillStyle = INK; b.strokeStyle = INK;
    const done = new Set();
    for (let y = y0 - 1; y < y0 + CHUNK + 1; y++) for (let x = x0 - 1; x < x0 + CHUNK + 1; x++) {
      if (x < 0 || y < 0 || x >= L.w || y >= L.h) continue;
      const i = y * Wt + x, t = L.tiles[i];
      if (L.flags[i] & F_SECRET || !isLadderTile(t)) continue;
      const px = x * T - ox, py = y * T - oy;
      if (L.flags[i] & F_VINE) { this.vine(b, x, y, px, py); continue; }
      // a ladder is drawn whole from its top-left tile: as wide as the ladder tiles side by side
      let xs = x, ys = y;
      while (isLadderTile(L.tile(xs - 1, y)) && !(L.flag(xs - 1, y) & F_VINE)) xs--;
      while (isLadderTile(L.tile(xs, ys - 1)) && !(L.flag(xs, ys - 1) & F_VINE)) ys--;
      const key = xs + ',' + ys;
      if (done.has(key)) continue;
      done.add(key);
      let k = 1, m = 1;
      while (isLadderTile(L.tile(xs + k, ys)) && !(L.flag(xs + k, ys) & F_VINE)) k++;
      while (isLadderTile(L.tile(xs, ys + m)) && !(L.flag(xs, ys + m) & F_VINE)) m++;
      this.ladderArt(b, xs * T - ox, ys * T - oy, k, m, xs, ys);
    }
  }

  // The painted ladder, stretched to the ladder's width and stacked down its height.
  ladderArt(b, px, py, k, m, xs, ys) {
    const im = art('ink/ladder');
    if (!im) { for (let j = 0; j < m; j++) for (let i = 0; i < k; i++) this.ladder(b, xs + i, ys + j, px + i * T, py + j * T); return; }
    const w = k * T - 4, h0 = 4, h1 = im.height - 4, seg = h1 - h0, H = m * T;
    b.save(); b.beginPath(); b.rect(px, py - 2, k * T, H + 2); b.clip();
    for (let y = -((hash2(xs, ys, 7) * seg) | 0); y < H; y += seg) b.drawImage(im, 0, h0, im.width, seg, px + 2, py + y, w, seg);
    b.restore();
  }

  // Behind the play, from the decor pass: masonry stamps on the back wall, wall junk, the zone furniture,
  // floor junk and what hangs from ceilings, all a shade lighter than the rock.
  backDressing(b, cx, cy, ox, oy) {
    if (!this.dec) return;
    const B = this.bucket(cx, cy), ink = this.backInk;
    b.save(); b.translate(-ox, -oy);
    b.fillStyle = ink; b.strokeStyle = ink;
    for (const s of B.stamps || []) this.stamp(b, s);
    b.globalAlpha = 1; b.fillStyle = ink; b.strokeStyle = ink;
    b.globalAlpha = 0.7;
    for (const w of B.wallJunk || []) this.wallPiece(b, w);
    b.globalAlpha = 1;
    for (const c of B.ceil || []) {
      const im = this.tint(c.key); if (!im) continue;
      const w = Math.round(im.width * c.scale), h = Math.round(Math.min(im.height * c.scale, (c.clear - 1.5) * T));
      this.drawPiece(b, im, c.x - w / 2, c.y - 3, w, h, c.flip);
    }
    for (const f of B.furniture || []) {
      const im = this.tint(f.key); if (!im) continue;
      const w = Math.round(im.width * f.scale), h = Math.round(im.height * f.scale);
      this.drawPiece(b, im, f.x - w / 2, f.y + 2 - h, w, h, f.flip);
    }
    for (const j of B.floorJunk || []) this.floorPiece(b, j);
    b.restore();
  }
  // A square of masonry: courses of blocks with their mortar left open, a few blocks fallen out.
  stamp(b, s) {
    const x0 = s.x * T, y0 = s.y * T, n = s.size, rows = n * 3, bw = 12;
    b.globalAlpha = 0.15;
    for (let r = 0; r < rows; r++) {
      const y = y0 + r * 8, off = (r & 1) * 6;
      for (let x = x0 - off; x < x0 + n * T; x += bw) {
        if (hash2(x, y, s.seed) < 0.12) continue;
        const l = Math.max(x0, x + 1), rr = Math.min(x0 + n * T, x + bw - 1);
        if (rr > l) b.fillRect(l, y + 1, rr - l, 6);
      }
    }
    b.globalAlpha = 1;
  }
  // Wall junk, drawn from shapes: rings, plaques, cracks, vents, gears, shelves, barred windows, chains,
  // pipes, shields, niches, tapestries and grates.
  wallPiece(b, w) {
    const x = Math.round(w.x), y = Math.round(w.y), S = w.size * T, h = (k) => hash2(w.seed, k, 211);
    const R = (a, c, d, e) => b.fillRect(Math.round(a), Math.round(c), Math.round(d), Math.round(e));
    b.lineWidth = 2;
    switch (w.kind) {
      case 'ring': R(x - 3, y - 7, 6, 4); b.beginPath(); b.arc(x, y + 2, 5, 0, TAU); b.stroke(); break;
      case 'sconce': { const f = w.flip ? -1 : 1; R(x - 3, y + 2, 6, 3); b.lineWidth = 2; b.beginPath(); b.moveTo(x, y + 3); b.quadraticCurveTo(x + f * 7, y + 2, x + f * 7, y - 4); b.stroke(); R(x + f * 7 - 3, y - 5, 6, 2); R(x + f * 7 - 1, y - 11, 3, 6); break; }
      case 'crack': { b.lineWidth = 1; b.beginPath(); let cx = x - 6 + h(1) * 4, cy = y - 10; b.moveTo(cx, cy); for (let k = 0; k < 4; k++) { cx += (h(2 + k) - 0.5) * 9; cy += 5; b.lineTo(cx, cy); } b.stroke(); break; }
      case 'vent': { b.lineWidth = 2; for (let k = -6; k <= 6; k += 4) R(x + k - 1, y - 7, 2, 14); R(x - 8, y - 9, 16, 2); R(x - 8, y + 7, 16, 2); break; }
      case 'gear': { const r = S * 0.3; b.beginPath(); b.arc(x, y, r, 0, TAU); b.fill(); for (let k = 0; k < 8; k++) { const a = k / 8 * TAU + h(1); R(x + Math.cos(a) * r - 3, y + Math.sin(a) * r - 3, 6, 6); } break; }
      case 'shelf': { R(x - S / 2 + 4, y + 4, S - 8, 3); R(x - S / 2 + 7, y + 7, 2, 5); R(x + S / 2 - 9, y + 7, 2, 5); let px = x - S / 2 + 8; for (let k = 0; k < 4 && px < x + S / 2 - 8; k++) { const ph = 5 + h(k) * 9, pw = 3 + h(k + 9) * 5; if (h(k + 20) < 0.5) { b.beginPath(); b.ellipse(px + pw / 2, y + 4 - ph / 2, pw / 2 + 1, ph / 2, 0, 0, TAU); b.fill(); } else R(px, y + 4 - ph, pw, ph); px += pw + 3; } break; }
      case 'window': { const ww = S * 0.5, wh = S * 0.7, x0 = x - ww / 2, y0 = y - wh / 2; b.lineWidth = 3; b.strokeRect(Math.round(x0), Math.round(y0), Math.round(ww), Math.round(wh)); for (let k = 1; k < 3; k++) R(x0 + k * ww / 3 - 1, y0, 2, wh); R(x0 - 3, y0 + wh, ww + 6, 3); break; }
      case 'chains': for (const dx of [-8, 7]) { const len = S * (0.5 + h(dx + 20) * 0.5); for (let yy = y - S / 2; yy < y - S / 2 + len; yy += 5) R(x + dx - 1, yy, 3, 4); } break;
      case 'pipes': {
        const y0 = y - S * 0.3, vx = x + (w.flip ? -S * 0.25 : S * 0.25);
        R(x - S / 2, y0, S, 5); R(vx - 2.5, y0, 5, S * 0.75);
        for (const fx of [x - S / 2 + 1, x + S / 2 - 4]) R(fx, y0 - 2, 3, 9);
        R(vx - 4.5, y0 + S * 0.75 - 3, 9, 3); R(vx - 4.5, y0 + S * 0.35, 9, 3);
        b.lineWidth = 2; b.beginPath(); b.arc(x - S * 0.15, y0 - 4, 4, 0, TAU); b.stroke(); R(x - S * 0.15 - 1, y0 - 4, 2, 5);
        break;
      }
      case 'shield': b.beginPath(); b.moveTo(x - 10, y - 12); b.lineTo(x + 10, y - 12); b.lineTo(x + 10, y + 1); b.quadraticCurveTo(x + 8, y + 10, x, y + 14); b.quadraticCurveTo(x - 8, y + 10, x - 10, y + 1); b.closePath(); b.fill(); R(x - 14, y - 4, 28, 2); break;
      case 'niche': { const ww = S * 0.42, base = y + S * 0.35, top = y - S * 0.2; b.lineWidth = 4; b.beginPath(); b.moveTo(x - ww / 2, base); b.lineTo(x - ww / 2, top); b.arc(x, top, ww / 2, Math.PI, 0); b.lineTo(x + ww / 2, base); b.stroke(); R(x - ww / 2 - 6, base, ww + 12, 4); b.beginPath(); b.ellipse(x, base - 7, 5, 7, 0, 0, TAU); b.fill(); R(x - 3, base - 17, 6, 4); break; }
      case 'tapestry': { const im = this.tint('banner'); if (im) this.drawPiece(b, im, x - im.width / 2, y - S / 2, im.width, Math.min(im.height, S), w.flip); break; }
      case 'grate': { const r = S * 0.34; b.lineWidth = 4; b.beginPath(); b.arc(x, y, r, 0, TAU); b.stroke(); b.lineWidth = 2; for (let k = -r + 6; k < r; k += 7) { const hh = Math.sqrt(Math.max(0, r * r - k * k)); R(x + k - 1, y - hh, 2, hh * 2); } break; }
      default: break;
    }
  }
  // Floor junk: ink pieces where the kit has them, else small shapes standing on the floor.
  floorPiece(b, j) {
    const im = (j.key === 'rubble' || j.key === 'bones') ? this.tint(j.key) : null;
    const x = Math.round(j.x), y = j.y + 1, h = (k) => hash2(j.seed, k, 223);
    const R = (a, c, d, e) => b.fillRect(Math.round(a), Math.round(c), Math.round(d), Math.round(e));
    if (im) { const w = Math.round(im.width * j.scale), hh = Math.round(im.height * j.scale); this.drawPiece(b, im, x - w / 2, y + 1 - hh, w, hh, j.flip); return; }
    switch (j.key) {
      case 'pebbles': for (let k = 0; k < 3; k++) { b.beginPath(); b.ellipse(x - 6 + k * 6 + h(k) * 2, y - 2, 2 + h(k + 3) * 2, 2 + h(k + 6) * 1.5, 0, Math.PI, 0); b.fill(); } break;
      case 'skull': b.beginPath(); b.arc(x, y - 5, 4.5, 0, TAU); b.fill(); R(x - 3, y - 2, 6, 2); break;
      case 'pot': b.beginPath(); b.ellipse(x, y - 6, 5, 6, 0, 0, TAU); b.fill(); R(x - 3, y - 13, 6, 3); break;
      case 'plank': b.save(); b.translate(x, y - 2); b.rotate((h(1) - 0.5) * 0.5); R(-12, -2, 24, 3); b.restore(); break;
      case 'ingot': R(x - 6, y - 4, 12, 4); R(x - 4, y - 7, 9, 3); break;
      case 'candles': for (let k = 0; k < 3; k++) R(x - 5 + k * 4, y - 4 - h(k) * 7, 2, 4 + h(k) * 7); break;
      default: break;
    }
  }
  drawPiece(b, c, x, y, w, h, flip) {
    x = Math.round(x); y = Math.round(y);
    if (x > W || y > W || x + w < 0 || y + h < 0) return;
    if (flip) { b.save(); b.translate(x + w, 0); b.scale(-1, 1); b.drawImage(c, 0, y, w, h); b.restore(); }
    else b.drawImage(c, x, y, w, h);
  }

  ladder(b, x, y, px, py) {
    const L = this.level;
    const leftL = isLadderTile(L.tile(x - 1, y)), rightL = isLadderTile(L.tile(x + 1, y));
    const wob = (k) => Math.round((hash2(x, y * 7 + k, 91) - 0.5) * 1.2);
    if (!leftL) b.fillRect(px + 4 + wob(0), py, 3, T);
    if (!rightL) b.fillRect(px + T - 7 + wob(1), py, 3, T);
    for (let k = 0; k < 3; k++) {
      const ry = py + 2 + k * 8 + wob(2 + k);
      b.fillRect(px + (leftL ? 0 : 5), ry, T - (leftL ? 0 : 5) - (rightL ? 0 : 5), 2);
    }
    // a lashing at each rung end now and then
    if (hash2(x, y, 93) < 0.4) { b.fillRect(px + 3, py + 9, 5, 3); b.fillRect(px + T - 8, py + 17, 5, 3); }
  }

  vine(b, x, y, px, py) {
    b.lineWidth = 3; b.lineCap = 'round';
    const sw = (k) => Math.sin((y + k) * 1.7 + x) * 4;
    b.beginPath(); b.moveTo(px + 12 + sw(0), py); b.quadraticCurveTo(px + 12 + sw(0.5) * 1.6, py + 12, px + 12 + sw(1), py + T); b.stroke();
    for (let k = 0; k < 3; k++) {
      const s = hash2(x, y * 3 + k, 2) < 0.5 ? -1 : 1, lx = px + 12 + sw(k / 3) + s * 4, ly = py + 4 + k * 8;
      b.beginPath(); b.ellipse(lx, ly, 4, 2, s * 0.6, 0, 6.3); b.fill();
    }
  }

  // ------------------------------------------------------------ the silhouette
  bakeFront(cx, cy, ch) {
    const L = this.level;
    const x0 = cx * CHUNK, y0 = cy * CHUNK, ox = x0 * T - PAD, oy = y0 * T - PAD;    // world px of the work canvas origin
    const F = this.field, M = this.work;
    // 1. the tile mask at pixel scale
    F.fill(0);
    const tx0 = x0 - 1, ty0 = y0 - 1, n = CHUNK + 2;
    for (let ty = ty0; ty < ty0 + n; ty++) for (let tx = tx0; tx < tx0 + n; tx++) {
      if (!this.solid(tx, ty)) continue;
      const sx = (tx - tx0) * T, sy = (ty - ty0) * T;
      for (let yy = sy; yy < sy + T; yy++) F.fill(1, yy * W + sx, yy * W + sx + T);
    }
    // 2. soften it: convex corners round off, inner corners fill in
    blur(F, M, 7); blur(F, M, 6);
    // 3. the edge: where the field crosses a half, pushed around by noise. Floors barely move.
    const s = this.seed;
    const n1 = lattice(ox, oy, 56, s), n2 = lattice(ox, oy, 19, s + 1), n3 = lattice(ox, oy, 7, s + 2);
    const t = this.tctx, img = t.createImageData(W, W), d = img.data;
    for (let y = 1; y < W - 1; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, f = F[i];
      let on;
      if (f > 0.78) on = true;                                // deep enough in the rock: always solid
      else if (f < 0.18) on = false;
      else {
        // which way the edge faces: floors barely move, walls a little, ceilings a lot; bites into
        // the rock go deeper than bulges out of it, so nothing grows into where he walks
        const gy = F[i + W] - F[i - W], gx = F[i + 1] - F[i - 1], k = 16;
        const floor = Math.min(1, Math.max(0, gy * k)), ceil = Math.min(1, Math.max(0, -gy * k)), wall = Math.min(1, Math.abs(gx) * k);
        const wx = x + ox, wy = y + oy;
        const nz = sample(n1, wx, wy) * 0.56 + sample(n2, wx, wy) * 0.3 + sample(n3, wx, wy) * 0.18;
        const flat = 1 - floor * 0.92;
        const ampOut = flat * (0.08 + wall * 0.36 + ceil * 0.7), ampIn = flat * (0.14 + wall * 0.85 + ceil * 0.85);
        on = f - 0.5 + nz * (nz > 0 ? ampOut : ampIn) > 0;
      }
      if (on) d[i * 4 + 3] = 255;
    }
    t.putImageData(img, 0, 0);
    // 4. what grows on the edges, drawn in the same black
    t.fillStyle = INK; t.strokeStyle = INK;
    const p = this.pal, growth = p.growth ?? 0.62, runs = new Set();
    this.frontDressing(t, cx, cy, ox, oy);
    t.fillStyle = INK; t.strokeStyle = INK;
    for (let y = y0 - 1; y <= y0 + CHUNK; y++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
      if (x < 0 || y < 0 || x >= L.w || y >= L.h) continue;
      const i = y * L.w + x, tile = L.tiles[i];
      if (L.flags[i] & F_SECRET) continue;
      const px = x * T - ox, py = y * T - oy;
      if (isOneWayTile(tile)) {
        // a platform is drawn whole from where its run of one-way tiles starts
        let xs = x; while (isOneWayTile(L.tile(xs - 1, y))) xs--;
        const key = xs + ',' + y;
        if (!runs.has(key)) { runs.add(key); let n = 1; while (isOneWayTile(L.tile(xs + n, y))) n++; this.ledge(t, xs, y, n, ox, oy); }
      }
      else if (tile === SPIKE) this.spikes(t, x, y, px, py);
      else if (tile === EMPTY && this.solid(x, y + 1) && !(L.flags[i] & F_LIQUID) && (!this.dec || this.dec.floorStamp[i])) this.floorGrowth(t, x, y, px, py, growth);
      if (!this.solid(x, y) && this.solid(x, y - 1) && !isOneWayTile(tile)) this.ceilingGrowth(t, x, y, px, py);
      if (!this.dec && !this.solid(x, y) && !isOneWayTile(tile) && hash2(x, y, 140) < 0.22) {
        if (this.solid(x - 1, y)) this.wallGrowth(t, x, y, px, py, 1);
        else if (this.solid(x + 1, y)) this.wallGrowth(t, x, y, px + T, py, -1);
      }
    }
    // 5. one hard edge: whatever the paths half-covered becomes black or nothing
    const im2 = t.getImageData(0, 0, W, W), q = im2.data;
    for (let o = 0; o < q.length; o += 4) { const a = q[o + 3] >= 110 ? 255 : 0; q[o] = 0; q[o + 1] = 0; q[o + 2] = 0; q[o + 3] = a; }
    t.putImageData(im2, 0, 0);
    // 6. the few things that must read on black: spike points and weak rock
    const glint = mixHex(p.rim, '#ffffff', 0.25), crack = mixHex(p.rim, INK, 0.55);
    for (let y = y0 - 1; y <= y0 + CHUNK; y++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
      const tile = L.tile(x, y);
      if (L.flag(x, y) & F_SECRET) continue;
      const px = x * T - ox, py = y * T - oy;
      if (tile === SPIKE) {
        t.fillStyle = glint;
        for (let k = 0; k < 3; k++) { const sx = px + 4 + k * 8, hh = 12 + ((hash2(x * 3 + k, y, 51) * 5) | 0); t.fillRect(sx, py + T - hh, 1, 4); }
      } else if (tile === BREAKABLE || tile === CRACKED) {
        t.strokeStyle = crack; t.lineWidth = 1;
        t.beginPath();
        let lx = px + 4 + hash2(x, y, 31) * 6, ly = py + 1;
        t.moveTo(lx, ly);
        for (let k = 1; k <= 4; k++) { lx += (hash2(x, y, 32 + k) - 0.5) * 12; ly = py + k * 5.5; t.lineTo(Math.round(lx) + 0.5, Math.round(ly) + 0.5); }
        t.moveTo(px + 14.5, py + 5.5); t.lineTo(px + 19.5, py + 11.5); t.lineTo(px + 16.5, py + 19.5);
        t.stroke();
      }
    }
    const f = ch.front.getContext('2d');
    f.clearRect(0, 0, CPX, CPX);
    f.drawImage(this.tmp, -PAD, -PAD);
  }

  // A platform from the kit for a run of n one-way tiles: its two ends, and as much of its middle as
  // the run needs. Which deck it is depends on the biome and the run.
  ledge(t, xs, y, n, ox, oy) {
    const im = art('ink/ledge_' + this.ledges[(hash2(xs, y, 77) * this.ledges.length) | 0]);
    if (!im) { for (let k = 0; k < n; k++) this.deck(t, xs + k, y, (xs + k) * T - ox, y * T - oy); return; }
    const W2 = n * T + 2, x0 = xs * T - ox - 1, top = y * T - oy - 1, iw = im.width, h = im.height;
    if (W2 <= iw) {
      const a = W2 >> 1;
      t.drawImage(im, 0, 0, a, h, x0, top, a, h);
      t.drawImage(im, iw - (W2 - a), 0, W2 - a, h, x0 + a, top, W2 - a, h);
    } else {
      const cap = 40, mid = iw - cap * 2, end = x0 + W2 - cap;
      t.drawImage(im, 0, 0, cap, h, x0, top, cap, h);
      for (let x = x0 + cap; x < end; x += mid) { const w = Math.min(mid, end - x); t.drawImage(im, cap, 0, w, h, x, top, w, h); }
      t.drawImage(im, iw - cap, 0, cap, h, end, top, cap, h);
    }
  }

  // In the play layer, from the decor pass: foliage on vegetation cells (a little turned and scaled),
  // moss under them, ivy down wall faces, leaves on platforms, and braces across big inner corners.
  frontDressing(t, cx, cy, ox, oy) {
    if (!this.dec) return;
    const B = this.bucket(cx, cy);
    t.save(); t.translate(-ox, -oy); t.fillStyle = INK; t.strokeStyle = INK;
    for (const v of B.veg || []) {
      if (v.kind === 'moss') { for (let k = -5; k <= 5; k += 1.5) this.strand(t, v.x + k, v.y - 2, (hash2(v.seed, k * 3, 5) - 0.5) * 3, 2 + v.len * Math.cos(k / 6 * Math.PI / 2) * hash2(v.seed, k * 7, 6), 1.1); continue; }
      const im = art('ink/' + v.key); if (!im) continue;
      const w = Math.round(im.width * v.scale * 0.8), h = Math.round(im.height * v.scale * 0.8);
      t.save(); t.translate(Math.round(v.x), v.y + 3); t.rotate(v.rot); if (v.flip) t.scale(-1, 1);
      t.drawImage(im, -w / 2, -h, w, h); t.restore();
    }
    for (const w of B.ivy || []) this.wallGrowth(t, w.seed, w.y, w.x, w.y, w.dir, w.len);
    for (const l of B.leaves || []) for (let k = 0; k < l.n; k++) {
      const lx = l.x * T + 3 + hash2(l.seed, k, 7) * (T - 6), ly = l.y * T + 6 + hash2(l.seed, k, 8) * 3, s = hash2(l.seed, k, 9) < 0.5 ? -1 : 1;
      this.strand(t, lx, ly, s * 2, 4 + hash2(l.seed, k, 10) * 8, 1.2);
      t.beginPath(); t.ellipse(lx + s * 2, ly + 5 + hash2(l.seed, k, 11) * 5, 2.4, 1.4, s * 0.7, 0, TAU); t.fill();
    }
    for (const c of B.beams || []) this.brace(t, c);
    t.restore();
  }
  // A timber brace across an inner corner: a diagonal strut from the wall to the ceiling, with a bracket.
  brace(t, c) {
    const L = c.big ? 2.3 * T : 1.4 * T, d = c.dir, wx = c.wall, ty = c.top, w = c.big ? 5 : 4;
    t.save(); t.lineCap = 'butt';
    t.lineWidth = w; t.beginPath(); t.moveTo(wx, ty + L); t.lineTo(wx + d * L, ty); t.stroke();
    t.lineWidth = 3; t.beginPath(); t.moveTo(wx, ty + 2); t.lineTo(wx + d * (L + 4), ty + 2); t.stroke();
    t.beginPath(); t.moveTo(wx + 2 * d, ty); t.lineTo(wx + 2 * d, ty + L + 4); t.stroke();
    // pegs where the strut meets the beams
    t.fillRect(Math.round(wx + d * L - (d > 0 ? 3 : 0)), ty, 3, 5); t.fillRect(Math.round(wx + (d > 0 ? 0 : -5)), Math.round(ty + L - 3), 5, 3);
    t.restore();
  }

  // A timber deck (used only when the kit is missing): boards with gaps and a beam under them.
  deck(t, x, y, px, py) {
    const L = this.level;
    const lp = isOneWayTile(L.tile(x - 1, y)), rp = isOneWayTile(L.tile(x + 1, y));
    const wob = (k) => (hash2(x, y, 41 + k) < 0.3 ? 1 : 0);
    for (let k = 0; k < 4; k++) {
      const bx = px + k * 6, top = py - wob(k);
      t.fillRect(bx, top, 5, 5 + wob(k + 4));
    }
    t.fillRect(px, py + 2, T, 2);                         // the boards meet over a stringer
    t.fillRect(px, py + 7, T, 2);                         // the beam below
    t.fillRect(px + 3, py + 5, 2, 3); t.fillRect(px + 15, py + 5, 2, 3);
    if (!lp && !this.solid(x - 1, y)) { t.fillRect(px - 1, py - 2, 3, 12); t.fillRect(px - 2, py + 9, 5, 2); }
    if (!rp && !this.solid(x + 1, y)) { t.fillRect(px + T - 2, py - 2, 3, 12); t.fillRect(px + T - 3, py + 9, 5, 2); }
    // a rag or a coil of rope over the side now and then
    if (hash2(x, y, 47) < 0.18) { const rx = px + 6 + ((hash2(x, y, 48) * 10) | 0); t.fillRect(rx, py + 9, 2, 4 + ((hash2(x, y, 49) * 6) | 0)); }
  }

  spikes(t, x, y, px, py) {
    for (let k = 0; k < 3; k++) {
      const sx = px + 4 + k * 8, hh = 13 + ((hash2(x * 3 + k, y, 51) * 5) | 0), lean = (hash2(x, y * 3 + k, 52) - 0.5) * 3;
      t.beginPath(); t.moveTo(sx - 4, py + T + 2); t.lineTo(sx + lean, py + T - hh - 1); t.lineTo(sx + 4, py + T + 2); t.closePath(); t.fill();
    }
  }

  // Grass in tufts of tapered, curving blades; now and then a pebble, a fern or a stalk.
  floorGrowth(t, x, y, px, py, growth) {
    const h = hash2(x, y, 61), base = py + T + 1;
    if (h < growth) {
      const clumps = 2 + ((h * 97) | 0) % 2;
      for (let c = 0; c < clumps; c++) {
        const cx = px + 3 + hash2(x, y, 60 + c) * 18, nb = 3 + ((hash2(x, y, 63 + c) * 5) | 0);
        for (let k = 0; k < nb; k++) {
          const bx = cx + (k - nb / 2) * 1.6, tall = 3 + hash2(x * 5 + k, y, 66 + c) * (k === (nb >> 1) ? 11 : 7);
          const lean = (k - nb / 2) * 0.9 + (hash2(x, y * 9 + k, 69) - 0.5) * 3;
          this.blade(t, bx, base, lean, tall, 1.6);
        }
      }
    }
    const r = hash2(x, y, 72);
    if (r < 0.09) { t.beginPath(); t.ellipse(px + 4 + r * 160, base - 1, 2.5 + r * 12, 2 + r * 8, 0, Math.PI, 0); t.fill(); }
    else if (r > 0.94) this.fern(t, px + 12, base, hash2(x, y, 73) < 0.5 ? -1 : 1);
    else if (r > 0.9) {                                   // a tall stalk with a seed head
      const sx = px + 6 + (r - 0.9) * 300, tall = 12 + (r - 0.9) * 200;
      this.blade(t, sx, base, 2, tall, 1.4);
      t.beginPath(); t.ellipse(sx + 2, base - tall, 1.6, 3, 0.3, 0, 6.3); t.fill();
    }
  }
  blade(t, bx, base, lean, tall, w) {
    t.beginPath();
    t.moveTo(bx - w / 2, base);
    t.quadraticCurveTo(bx - w / 4 + lean * 0.3, base - tall * 0.6, bx + lean, base - tall);
    t.quadraticCurveTo(bx + w / 4 + lean * 0.3, base - tall * 0.6, bx + w / 2, base);
    t.closePath(); t.fill();
  }
  fern(t, fx, base, dir) {
    for (let f = 0; f < 4; f++) {
      const ang = -Math.PI / 2 + dir * (0.25 + f * 0.32), len = 13 - f * 2;
      const ex = fx + Math.cos(ang) * len, ey = base + Math.sin(ang) * len;
      t.lineWidth = 1.4; t.beginPath(); t.moveTo(fx, base); t.quadraticCurveTo(fx + Math.cos(ang) * len * 0.5, base + Math.sin(ang) * len * 0.3 - 3, ex, ey); t.stroke();
      for (let l = 2; l < 6; l++) {
        const k = l / 6, lx = fx + (ex - fx) * k, ly = base + (ey - base) * k - Math.sin(k * Math.PI) * 3;
        t.beginPath(); t.ellipse(lx, ly - 1.5, 1.2, 2.6 - k, ang + 1.2, 0, 6.3); t.fill();
      }
    }
  }

  // Under ceilings: roots and creepers, stalactites, beards of moss.
  ceilingGrowth(t, x, y, px, py) {
    const h = hash2(x, y, 81);
    const top = py - 3;
    if (h < 0.34) {                                       // roots: curving strands, some forking
      const nr = 1 + ((h * 40) | 0) % 3;
      for (let k = 0; k < nr; k++) {
        const rx = px + 3 + hash2(x, y, 82 + k) * 18, len = 6 + hash2(x, y, 85 + k) * (k === 0 ? 26 : 14), sway = (hash2(x, y, 88 + k) - 0.5) * 10;
        this.strand(t, rx, top, sway, len, 2.2);
        if (len > 18) this.strand(t, rx + sway * 0.4, top + len * 0.5, sway * 0.8 + 3, len * 0.4, 1.3);
        if (hash2(x, y, 91 + k) < 0.4) { t.beginPath(); t.ellipse(rx + sway, top + len, 1.8, 2.8, 0.4, 0, 6.3); t.fill(); }
      }
    } else if (h < 0.5) {                                 // stalactites
      const ns = 2 + ((h * 60) | 0) % 2;
      for (let k = 0; k < ns; k++) {
        const sx = px + 2 + hash2(x, y, 95 + k) * 20, len = 4 + hash2(x, y, 98 + k) * 10, w = 2 + len * 0.25;
        t.beginPath(); t.moveTo(sx - w, top); t.lineTo(sx + (hash2(x, y, 99 + k) - 0.5) * 2, top + len + 3); t.lineTo(sx + w, top); t.closePath(); t.fill();
      }
    } else if (h < 0.62) {                                // a beard of moss
      const mx = px + 2 + hash2(x, y, 102) * 8, mw = 8 + hash2(x, y, 103) * 10;
      for (let k = 0; k < mw; k += 1.5) this.strand(t, mx + k, top, (hash2(x * 3, y + k, 104) - 0.5) * 3, 3 + hash2(x + k, y, 105) * 9 * Math.sin((k / mw) * Math.PI), 1.1);
    }
  }
  strand(t, sx, sy, sway, len, w) {
    t.beginPath();
    t.moveTo(sx - w / 2, sy);
    t.quadraticCurveTo(sx + sway * 0.2 - w / 4, sy + len * 0.55, sx + sway, sy + len);
    t.quadraticCurveTo(sx + sway * 0.2 + w / 4, sy + len * 0.55, sx + w / 2, sy);
    t.closePath(); t.fill();
  }

  // Ivy clinging to a wall: a stem down the face with leaves.
  wallGrowth(t, x, y, wx, py, dir, len = 10 + hash2(x, y, 141) * 22) {
    const sy = py + hash2(x, y, 142) * 6;
    t.lineWidth = 1.3; t.beginPath(); t.moveTo(wx, sy); t.quadraticCurveTo(wx + dir * 5, sy + len * 0.5, wx + dir * 2, sy + len); t.stroke();
    for (let l = 3; l < len; l += 4) {
      const k = l / len, lx = wx + dir * (2 + Math.sin(k * Math.PI) * 3);
      t.beginPath(); t.ellipse(lx + dir * 2, sy + l, 2.2, 1.4, dir * 0.6, 0, 6.3); t.fill();
    }
  }
}
