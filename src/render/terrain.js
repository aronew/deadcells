// The dressing (what stands, hangs, grows and is scattered where) is decided once per level by
// src/world/decor.js, following the roguevania kit's visuals rules; this file only draws it.
// Terrain rendering. In front of the play: the rock, its outline baked from the tile grid (the solid tiles
// blurred into a soft field, the edge where that field crosses one half, pushed in and out by noise: walls
// and ceilings wobble like hewn rock, convex corners round off, floors stay almost level so feet sit where
// the collision is), then coloured once: a dark core in the biome's deep colour, stone courses near its
// faces, a pale worn edge and a lit lip on every top. Grass, roots, stalactites and moss grow out of the
// edges in a dark plant shade; spikes are dark timber; platforms, braces and foliage are the painted play kit,
// tinted to the level and painted down since nothing lights them. Behind the play: a masonry back wall on every
// back-wall cell, with the decor pass's holes left open, then a soft shade near the rock and the dressing
// (stamps, the painted wall pieces, furniture, what hangs from ceilings), and ladders and vines. Chunks are
// baked lazily and cached.
import { T, EMPTY, SPIKE, BREAKABLE, CRACKED, isSolidTile, isDrawnSolid, isLadderTile, isOneWayTile,
  F_SECRET, F_LIQUID, F_VINE, F_BACK } from '../world/tiles.js';
import { CHUNK } from '../world/level.js';
import { hexToRgb, hash2, mixHex } from '../core/util.js';
import { art, makeCanvas } from './art.js';
import { makeRamp, gradeCanvas } from './background.js';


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
// Back-wall masonry by kit: big rough blocks in the halls, small bricks in the drains and works, tall
// dressed ashlar in the nave, weathered blocks on the ramparts.
const WALL_STYLE = {
  hall: { course: 14, slot: 44, split: 0.6, vary: 0.5, moss: 0.05, pilaster: 0, hiShare: 0.35 },
  ruins: { course: 13, slot: 38, split: 0.55, vary: 0.6, moss: 0.1, pilaster: 0, hiShare: 0.4 },
  works: { course: 9, slot: 24, split: 0.1, vary: 0.4, moss: 0.08, pilaster: 0, hiShare: 0.3 },
  forge: { course: 9, slot: 26, split: 0.15, vary: 0.45, moss: 0, pilaster: 0, hiShare: 0.3 },
  nave: { course: 18, slot: 46, split: 0.45, vary: 0.4, moss: 0.03, pilaster: 11, hiShare: 0.35 },
};
// The wall's colours from the biome palette: a five-step ramp from near the deep shadow up to the wall
// tone, kept low in saturation and dark, so the wall reads as stone in coloured light and the lamps make
// the pools of light on it, not the wall itself.
function wallColours(p, S) {
  const grey = (hex, k) => { const [r, g, b] = hexToRgb(hex), l = 0.299 * r + 0.587 * g + 0.114 * b; return mixHex(hex, '#' + [l, l, l].map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), k); };
  const lo = grey(mixHex(p.wallLo || p.wall, p.deep, 0.35), 0.3), mid = grey(mixHex(p.wall, p.deep, 0.15), 0.35), hi = grey(mixHex(p.wallHi || p.wall, p.haze, 0.1), 0.35);
  const ramp = [mixHex(lo, p.deep, 0.5), mixHex(lo, p.deep, 0.2), lo, mixHex(lo, mid, 0.5), mid];
  return {
    ramp, mortar: mixHex(lo, p.deep, 0.75), lo: mixHex(lo, p.deep, 0.55), hi: mixHex(mid, hi, 0.5), hi2: hi,
    crack: mixHex(lo, p.deep, 0.85), moss: mixHex(mixHex(mid, p.glow || p.rim, 0.3), '#1c2a10', 0.35), inner: mixHex(p.deep, '#000000', 0.35),
  };
}
// The rock in front of the play: a near-black core in the biome's deep colour, stone courses that show
// near its faces, a pale worn edge, and a lip on every top you can stand on. Plants are a shade of the
// deep colour leaning to the biome's rim light; platforms and braces are dark timber caught by the torches.
function rockColours(p) {
  const grey = (hex, k) => { const [r, g, b] = hexToRgb(hex), l = 0.299 * r + 0.587 * g + 0.114 * b; return mixHex(hex, '#' + [l, l, l].map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), k); };
  const fill = mixHex(p.deep, '#000000', 0.5);
  const mid = grey(mixHex(p.wallLo || p.wall, p.deep, 0.5), 0.35), edge = grey(mixHex(p.wall, p.wallHi || p.wall, 0.35), 0.4);
  const lip = mixHex(mixHex(edge, p.rim, 0.28), '#000000', 0.08), plant = mixHex(mixHex(p.deep, '#000000', 0.15), p.rim, 0.2);
  const wood = mixHex(mixHex('#3b2c22', p.deep, 0.4), '#000000', 0.15);
  const c = (h) => hexToRgb(h);
  return {
    fill, core: c(mixHex(p.deep, '#000000', ROCK_CORE_DARK)), mid: c(mid), edge: c(mixHex(edge, p.deep, 0.15)), lip: c(lip), lipHi: c(mixHex(lip, p.rim, 0.4)),
    plant: c(plant), plantHi: c(mixHex(plant, p.rim, 0.35)), wood: c(wood), woodHi: c(mixHex(wood, p.torch || '#ffb060', 0.3)), woodLo: c(mixHex(wood, '#000000', 0.5)),
  };
}
// The rock's colours packed for direct 32-bit writes (little-endian RGBA), with 32-step ramps from the
// core to the stone and to the edge.
function rockLut(C) {
  const pack = (c) => (255 << 24 | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0])) >>> 0;
  const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const ramp = (a, b) => { const r = new Uint32Array(32); for (let i = 0; i < 32; i++) r[i] = pack(mix(a, b, i / 31)); return r; };
  return {
    core: pack(C.core), edge: pack(C.edge), lip: pack(C.lip), lipHi: pack(C.lipHi), lipLo: pack(mix(C.lip, C.edge, 0.45)),
    plant: pack(C.plant), plantHi: pack(C.plantHi), toMid: ramp(C.core, C.mid), toEdge: ramp(C.core, C.edge),
  };
}
const FRONT = new Set(['grass', 'fern', 'reeds', 'thorns']);
// how far the coloured kit is pulled onto the level's ramp (the kit's props grade is 0.2; ours are painted
// grey, so they take most of their colour from it), and how dark the unlit pieces in front are kept
// how far the view through a hole in the back wall is dimmed toward the deep shadow, at its darkest-lit middle
const HOLE_DIM = 0.58;
// the rock's core: how far its deep colour is taken toward black, and how strongly its faint inner courses show
const ROCK_CORE_DARK = 0.3, ROCK_CORE_TEX = 0.26;
const KIT_GRADE = 0.45, FRONT_DARK = 0.55, BACK_DARK = 0.7, SPIKE_DARK = 0.95;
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

// Smooth value noise at a world point, 0..1 (for slow variation across a wall).
function smooth(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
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
    this.tmp2 = makeCanvas(W, W); this.tctx2 = this.tmp2.getContext('2d', { willReadFrequently: true });
    this.rock = new Uint8Array(W * W); this.dist = new Uint8Array(W * W);
    this.field = new Float32Array(W * W); this.work = new Float32Array(W * W);
    this.shadeCv = makeCanvas(CHUNK + 2, CHUNK + 2);
    this.seed = (level.seed & 1023) + 11;
    this.outdoor = level.outdoor;
    const kit = this.kitName = palette.kit in LEDGES ? palette.kit : 'hall';
    this.ledges = LEDGES[kit]; this.floorKit = FLOOR_KIT[kit]; this.ceilKit = CEIL_KIT[kit];
    // dressing behind the play is a shade lighter than the rock
    this.backInk = mixHex(palette.deep, INK, 0.3);
    // the back wall's masonry: course height, slot width, how often a slot splits in two, how much the
    // blocks' shades vary, moss, and a pilaster every so many cells
    this.wallStyle = { ...(WALL_STYLE[kit] || WALL_STYLE.hall), ...((level.biomeDef && level.biomeDef.visuals || {}).wall || {}) };
    this.wallCols = wallColours(palette, this.wallStyle);
    this.rockCols = rockColours(palette);
    this.ink = this.rockCols.fill;
    this.tinted = new Map();
    // the coloured kit is painted in neutral greys; each level tints it along a ramp of its own colours
    this.graded = new Map();
    {
      // the ramp runs through the wall's colours, half greyed so the painted wood, iron and stone still
      // read as themselves, up to a pale stop that leans to the torchlight
      const g = (h) => { const [r, gg, bb] = hexToRgb(h), l = Math.round(0.299 * r + 0.587 * gg + 0.114 * bb); return mixHex(h, '#' + [l, l, l].map((v) => v.toString(16).padStart(2, '0')).join(''), 0.5); };
      const wl = palette.wallLo || palette.wall, wh = palette.wallHi || palette.wall;
      this.kitRamp = makeRamp([g(palette.deep), g(wl), g(palette.wall), g(wh), g(mixHex(wh, palette.torch || '#ffb060', 0.35))]);
    }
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
    for (const it of D.arches || []) add('arches', it, it.x - it.w * T, it.y - (it.h + 1) * T, it.x + it.w * T, it.y + 4);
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

  // A piece of the coloured kit (kit/..., wall/...), tinted to this level once: graded along the level's
  // ramp by KIT_GRADE, and darkened by k (the pieces in front of the play are not lit, so they are
  // painted down to where the light map would leave them).
  kit(key, k = 1) {
    const id = key + '|' + k;
    let c = this.graded.get(id);
    if (c === undefined) {
      const im = art(key);
      c = null;
      if (im) {
        c = makeCanvas(im.width, im.height);
        const x = c.getContext('2d');
        x.drawImage(im, 0, 0);
        gradeCanvas(c, this.kitRamp, KIT_GRADE);
        if (k < 1) { x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 1 - k; x.fillStyle = '#000000'; x.fillRect(0, 0, c.width, c.height); }
      }
      this.graded.set(id, c);
    }
    return c;
  }
  // the coloured piece for a wall-junk kind: this kit's own, else the first kit that paints one
  wallArt(kind) { const k = this.wallKey(kind); return k ? this.kit(k, BACK_DARK) : null; }
  wallKey(kind) {
    for (const k of [this.kitName, 'hall', 'nave', 'ruins', 'works', 'forge']) if (art('wall/' + k + '_' + kind)) return 'wall/' + k + '_' + kind;
    return null;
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
      ctx.fillStyle = this.ink;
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
    // the kit's colour grading, once per bake (the renderer sets the biome's ramp and the layer scales)
    if (this.grade) { gradeCanvas(ch.back, this.grade.ramp, this.grade.back); gradeCanvas(ch.front, this.grade.ramp, this.grade.front); }
  }

  // ------------------------------------------------------------ behind the actors
  // A soft shade gathering toward the rock, the dressing just behind the play, then the black things
  // that hang in the open: ladders and vines.
  bakeBack(cx, cy, ch) {
    const L = this.level, p = this.pal, Wt = L.w;
    const x0 = cx * CHUNK, y0 = cy * CHUNK, ox = x0 * T, oy = y0 * T;
    const b = ch.back.getContext('2d');
    b.clearRect(0, 0, CPX, CPX);
    this.masonry(b, x0, y0, ox, oy);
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

  // The back wall: courses of stone on every back-wall cell, the way the rooms of the games this one learns
  // from are walled in. Blocks are cut on a grid per course (each slot one block or two), staggered course
  // to course, each with its own shade, a lit top edge and a shadowed foot, chips, cracks and specks; a
  // slow grime field darkens whole patches. Holes from the decor pass are left open block by block, so
  // their edges are ragged masonry, and the wall's thickness shades the top and sides of each opening.
  // The light map lights all of it (lighting.applyBack).
  masonry(b, x0, y0, ox, oy) {
    const L = this.level, S = this.wallStyle, Wt = L.w, D = this.dec;
    const hole = D ? D.hole : null, seed = this.seed;
    // wall here, holes and all: whether a block survives a hole is the hole field's call (below)
    const wallAt = (gx, gy) => {
      if (gx < 0 || gy < 0 || gx >= Wt || gy >= L.h) return false;
      const i = gy * Wt + gx;
      if (L.flags[i] & F_BACK) return true;
      // rock with back wall beside it: carry the wall under its edge, so the rock's ragged rim never shows the backdrop
      if (!isSolidTile(L.tiles[i])) return false;
      for (let k = 0; k < 9; k++) {
        const nx = gx + (k % 3) - 1, ny = gy + ((k / 3) | 0) - 1;
        if (nx >= 0 && ny >= 0 && nx < Wt && ny < L.h && (L.flags[ny * Wt + nx] & F_BACK) && !(hole && hole[ny * Wt + nx])) return true;
      }
      return false;
    };
    // The holes as a smooth field over the wall, so an opening is a rounded, ragged shape rather than
    // whole cells: each cell's hole mark softened with its neighbours, read between cell centres, and
    // broken up by noise. Blocks whose middle is well inside fall out whole (so the edge follows the
    // mortar, the way a wall breaks); blocks on the rim are kept but broken off where the field says.
    const hv = (gx, gy) => (hole && gx >= 0 && gy >= 0 && gx < Wt && gy < L.h && hole[gy * Wt + gx]) ? 1 : 0;
    const hb = (gx, gy) => hv(gx, gy) * 0.44 + (hv(gx - 1, gy) + hv(gx + 1, gy) + hv(gx, gy - 1) + hv(gx, gy + 1)) * 0.14;
    const field = (wx, wy) => {
      if (!hole) return 0;
      const fx = wx / T - 0.5, fy = wy / T - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const a = hb(x0, y0), b2 = hb(x0 + 1, y0), c = hb(x0, y0 + 1), d2 = hb(x0 + 1, y0 + 1);
      if (!(a || b2 || c || d2)) return 0;
      const v = (a * (1 - tx) + b2 * tx) * (1 - ty) + (c * (1 - tx) + d2 * tx) * ty;
      return v + (smooth(wx / 16, wy / 12, seed + 40) - 0.5) * 0.34 + (hash2(wx >> 2, wy >> 2, seed + 41) - 0.5) * 0.08;
    };
    const HOLE = 0.42;
    // quick out: no wall anywhere in this chunk
    let any = false;
    for (let gy = y0 - 1; gy <= y0 + CHUNK && !any; gy++) for (let gx = x0 - 1; gx <= x0 + CHUNK && !any; gx++) any = wallAt(gx, gy);
    if (!any) return;
    const C = this.wallCols, ch = S.course, slot = S.slot;
    const grime = (wx, wy) => smooth(wx / 150, wy / 110, seed + 5) * 0.65 + smooth(wx / 47, wy / 39, seed + 6) * 0.35;
    const r0 = Math.floor((oy - 2) / ch), r1 = Math.floor((oy + CPX + 2) / ch), broken = [];
    for (let r = r0; r <= r1; r++) {
      const by = r * ch, shift = ((r & 1) * slot) / 2 + Math.round((hash2(r, 3, seed) - 0.5) * 6);
      const j0 = Math.floor((ox - shift) / slot) - 1, j1 = Math.floor((ox + CPX - shift) / slot) + 1;
      for (let j = j0; j <= j1; j++) {
        const sx = j * slot + shift, h = hash2(j, r, seed + 17);
        // one block across the slot, or two split somewhere in the middle third
        const cut = h < S.split ? Math.round(slot * (0.36 + hash2(j, r, seed + 18) * 0.28)) : slot;
        for (const [bx, bw] of cut < slot ? [[sx, cut], [sx + cut, slot - cut]] : [[sx, slot]]) {
          const cx = Math.floor((bx + bw / 2) / T), cy = Math.floor((by + ch / 2) / T);
          if (!wallAt(cx, cy)) continue;
          // blocks on the rim of a wall that just stops (no back wall beyond): some fall out, so the edge is ragged
          const corners = [wallAt(Math.floor(bx / T), Math.floor(by / T)), wallAt(Math.floor((bx + bw - 1) / T), Math.floor(by / T)),
            wallAt(Math.floor(bx / T), Math.floor((by + ch - 1) / T)), wallAt(Math.floor((bx + bw - 1) / T), Math.floor((by + ch - 1) / T))];
          if (corners.some((c) => !c) && hash2(bx, by, seed + 19) < 0.55) continue;
          // in a hole: gone if its middle is well inside, broken off afterwards if it is on the rim
          const fm = field(bx + bw / 2, by + ch / 2);
          if (fm > 0.6) continue;
          if (fm > 0.2) broken.push(bx, by, bw);
          const lx = bx - ox, ly = by - oy, u = hash2(bx, by, seed + 20), g = grime(bx + bw / 2, by);
          // the block's tone: its own shade, darkened in grimy patches
          const tone = Math.max(0, Math.min(1, 0.55 + (u - 0.5) * S.vary - (g - 0.5) * 1.4));
          b.fillStyle = C.mortar; b.fillRect(lx, ly, bw, ch);
          b.fillStyle = C.ramp[Math.min(C.ramp.length - 1, Math.round(tone * (C.ramp.length - 1)))];
          b.fillRect(lx + 1, ly + 1, bw - 1, ch - 1);
          if (hash2(bx, by, seed + 29) < S.hiShare) { b.fillStyle = C.hi; b.fillRect(lx + 1, ly + 1, bw - 2, 1); if (tone > 0.5) { b.fillStyle = C.hi2; b.fillRect(lx + 2, ly + 1, Math.max(1, (bw * 0.3) | 0), 1); } }
          b.fillStyle = C.lo; b.fillRect(lx + 1, ly + ch - 1, bw - 1, 1); b.fillRect(lx + bw - 1, ly + 2, 1, ch - 2);
          // specks of wear
          for (let k = 0, n = 1 + ((u * 4) | 0); k < n; k++) {
            const px = lx + 2 + ((hash2(bx, by + k, seed + 21) * (bw - 4)) | 0), py = ly + 2 + ((hash2(bx + k, by, seed + 22) * (ch - 4)) | 0);
            b.fillStyle = k & 1 ? C.hi : C.lo; b.fillRect(px, py, 1, 1);
          }
          // a chipped corner, a crack, a tuft of moss along the top
          const v = hash2(bx, by, seed + 23);
          if (v < 0.14) { b.fillStyle = C.mortar; const right = v < 0.07; b.fillRect(right ? lx + bw - 3 : lx + 1, ly + 1, 2, 2); b.fillRect(right ? lx + bw - 2 : lx + 1, ly + 3, 1, 1); }
          else if (v > 0.93 && bw > 10) {
            b.fillStyle = C.crack; let px = lx + 3 + ((hash2(bx, by, seed + 24) * (bw - 6)) | 0);
            for (let py = ly + 1; py < ly + ch - 1; py++) { b.fillRect(px, py, 1, 1); if (hash2(px, py, seed + 25) < 0.4) px += hash2(px, py, seed + 26) < 0.5 ? -1 : 1; }
          }
          if (S.moss && hash2(bx, by, seed + 27) < S.moss) { b.fillStyle = C.moss; const mw = 3 + ((hash2(bx, by, seed + 28) * (bw - 4)) | 0); b.fillRect(lx + 1, ly, mw, 2); b.fillRect(lx + 2, ly + 2, Math.max(1, mw - 3), 1); }
        }
      }
    }
    // pilasters: a column of tall stones every so often, floor to ceiling, so long walls have a rhythm
    if (S.pilaster) for (let gx = x0 - 1; gx <= x0 + CHUNK; gx++) {
      if (((gx % S.pilaster) + S.pilaster) % S.pilaster !== 0) continue;
      for (let gy = y0 - 1; gy <= y0 + CHUNK; gy++) {
        if (!wallAt(gx, gy) || !(L.flags[gy * Wt + gx] & F_BACK) || hv(gx, gy)) continue;
        const lx = gx * T - ox + 4, ly = gy * T - oy;
        b.fillStyle = C.mortar; b.fillRect(lx - 1, ly, 18, T);
        b.fillStyle = C.ramp[C.ramp.length - 2]; b.fillRect(lx, ly, 16, T);
        b.fillStyle = C.hi; b.fillRect(lx, ly, 1, T);
        b.fillStyle = C.lo; b.fillRect(lx + 13, ly, 3, T); b.fillRect(lx, ly + T - 1, 16, 1);
      }
    }
    if (!hole) return;
    let hasHole = false;
    for (let gy = y0 - 1; gy <= y0 + CHUNK && !hasHole; gy++) for (let gx = x0 - 1; gx <= x0 + CHUNK && !hasHole; gx++) hasHole = hv(gx, gy) === 1;
    if (!hasHole) return;
    // the rim blocks, broken off along the field, a row of pixels at a time
    for (let k = 0; k < broken.length; k += 3) {
      const bx = broken[k], by = broken[k + 1], bw = broken[k + 2];
      for (let y = by; y < by + ch; y++) {
        let run = -1;
        for (let x = bx; x <= bx + bw; x++) {
          const out = x < bx + bw && field(x, y) > HOLE;
          if (out && run < 0) run = x;
          if (!out && run >= 0) { b.clearRect(run - ox, y - oy, x - run, 1); run = -1; }
        }
      }
    }
    // The wall's thickness and the dark behind it. Every pixel of an opening is dimmed toward the
    // biome's deep shadow, so the painting beyond reads as far and dark rather than a bright patch;
    // more under the top edge (the wall's soffit) and beside the sides. The broken top of each block
    // below an opening catches the light; the underside of each block above it is in shadow.
    const img = b.getImageData(0, 0, CPX, CPX), d = img.data, sh = hexToRgb(C.inner), hi = hexToRgb(C.hi), lo = hexToRgb(C.mortar);
    const op = (x, y) => x >= 0 && y >= 0 && x < CPX && y < CPX && d[(y * CPX + x) * 4 + 3] === 255;
    const inHole = (x, y) => { const gx = Math.floor((x + ox) / T), gy = Math.floor((y + oy) / T); return wallAt(gx, gy) && (hv(gx, gy) || hv(gx - 1, gy) || hv(gx + 1, gy) || hv(gx, gy - 1) || hv(gx, gy + 1)); };
    const add = [], rim = [];
    for (let y = 0; y < CPX; y++) for (let x = 0; x < CPX; x++) {
      if (d[(y * CPX + x) * 4 + 3]) {
        // a block's face against an opening
        if (y > 0 && !d[((y - 1) * CPX + x) * 4 + 3] && inHole(x, y - 1)) rim.push(x, y, 1);
        else if (y < CPX - 1 && !d[((y + 1) * CPX + x) * 4 + 3] && inHole(x, y + 1)) rim.push(x, y, 0);
        else if ((x > 0 && !d[(y * CPX + x - 1) * 4 + 3] && inHole(x - 1, y)) || (x < CPX - 1 && !d[(y * CPX + x + 1) * 4 + 3] && inHole(x + 1, y))) rim.push(x, y, 0);
        continue;
      }
      if (!inHole(x, y)) continue;
      let a = HOLE_DIM;
      for (let k = 1; k <= 12; k++) if (op(x, y - k)) { a = Math.max(a, 1 - (k - 1) / 12 * (1 - HOLE_DIM)); break; }
      for (let k = 1; k <= 6; k++) if (op(x - k, y) || op(x + k, y)) { a = Math.max(a, 0.85 - (k - 1) / 6 * (0.85 - HOLE_DIM)); break; }
      add.push(x, y, a);
    }
    for (let i = 0; i < add.length; i += 3) {
      const o = (add[i + 1] * CPX + add[i]) * 4;
      d[o] = sh[0]; d[o + 1] = sh[1]; d[o + 2] = sh[2]; d[o + 3] = Math.round(add[i + 2] * 240);
    }
    for (let i = 0; i < rim.length; i += 3) {
      const o = (rim[i + 1] * CPX + rim[i]) * 4, c = rim[i + 2] ? hi : lo;
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2];
    }
    b.putImageData(img, 0, 0);
  }

  // The painted ladder, stretched to the ladder's width and stacked down its height.
  ladderArt(b, px, py, k, m, xs, ys) {
    const im = this.kit('kit/ladder', BACK_DARK) || art('ink/ladder');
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
    // the big set pieces, standing on the floor
    for (const a of B.arches || []) {
      const im = this.kit('arch/' + a.key, BACK_DARK); if (!im) continue;
      this.drawPiece(b, im, a.x - im.width / 2, a.y + 1 - im.height, im.width, im.height, a.flip);
    }
    for (const w of B.wallJunk || []) {
      const im = this.wallArt(w.kind);
      if (im) { this.drawPiece(b, im, w.x - im.width / 2, w.y - im.height / 2, im.width, im.height, w.flip && w.kind !== 'window'); continue; }
      b.globalAlpha = 0.7; this.wallPiece(b, w); b.globalAlpha = 1;
    }
    for (const c of B.ceil || []) {
      const im = this.kit('kit/' + c.key, BACK_DARK) || this.tint(c.key); if (!im) continue;
      const w = Math.round(im.width * c.scale), h = Math.round(Math.min(im.height * c.scale, (c.clear - 1.5) * T));
      this.drawPiece(b, im, c.x - w / 2, c.y - 3, w, h, c.flip);
    }
    for (const f of B.furniture || []) {
      const im = this.kit('kit/' + f.key, BACK_DARK) || this.tint(f.key); if (!im) continue;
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
    const im = (j.key === 'rubble' || j.key === 'bones') ? this.kit('kit/' + j.key, BACK_DARK) || this.tint(j.key) : null;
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
    x = Math.round(x); y = Math.round(y);       // (callers draw in world space; the canvas clips)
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
    const t = this.tctx, img = t.createImageData(W, W), d = img.data, RK = this.rock;
    RK.fill(0);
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
      if (on) { d[i * 4 + 3] = 255; RK[i] = 1; }
    }
    t.putImageData(img, 0, 0);
    const t2 = this.tctx2; t2.clearRect(0, 0, W, W); t2.fillStyle = INK; t2.strokeStyle = INK; this.timber = false;
    // 4. what grows on the edges (on the rock's canvas), and the timber and iron (on the second)
    t.fillStyle = INK; t.strokeStyle = INK;
    const p = this.pal, growth = p.growth ?? 0.62, runs = new Set(), ledges = [], spikes = [];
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
        if (!runs.has(key)) { runs.add(key); let n = 1; while (isOneWayTile(L.tile(xs + n, y))) n++; ledges.push([xs, y, n]); this.timber = true; }
      }
      else if (tile === SPIKE) { if (this.spikeArt(x, y)) spikes.push([x, y, px, py]); else this.spikes(t2, x, y, px, py); this.timber = true; }
      else if (tile === EMPTY && this.solid(x, y + 1) && !(L.flags[i] & F_LIQUID) && (!this.dec || this.dec.floorStamp[i])) this.floorGrowth(t, x, y, px, py, growth);
      if (!this.solid(x, y) && this.solid(x, y - 1) && !isOneWayTile(tile)) this.ceilingGrowth(t, x, y, px, py);
      if (!this.dec && !this.solid(x, y) && !isOneWayTile(tile) && hash2(x, y, 140) < 0.22) {
        if (this.solid(x - 1, y)) this.wallGrowth(t, x, y, px, py, 1);
        else if (this.solid(x + 1, y)) this.wallGrowth(t, x, y, px + T, py, -1);
      }
    }
    for (const [xs, y, n] of ledges) if (!this.ledgeArt(xs, y)) this.ledge(t2, xs, y, n, ox, oy, true);
    // 5. one hard edge (whatever the paths half-covered becomes solid or nothing), then the colour
    this.colourRock(t, ox, oy);
    this.colourTimber(t2);
    // the coloured pieces go on after the silhouettes are coloured: platforms, braces and foliage
    for (const [xs, y, n] of ledges) if (this.ledgeArt(xs, y)) this.ledge(t2, xs, y, n, ox, oy);
    // painted spike clusters, one a cell, sunk a little into the floor, flipped now and then
    for (const [x, y, px, py] of spikes) { const im = this.spikeArt(x, y); this.drawPiece(t2, im, px + T / 2 - im.width / 2, py + T + 2 - im.height, im.width, im.height, hash2(x, y, 54) < 0.5); }
    this.frontKit(t, t2, cx, cy, ox, oy);
    // 6. the few things that must read on black: spike points and weak rock
    const glint = mixHex(p.rim, '#ffffff', 0.25), crack = mixHex(p.rim, INK, 0.55);
    for (let y = y0 - 1; y <= y0 + CHUNK; y++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
      const tile = L.tile(x, y);
      if (L.flag(x, y) & F_SECRET) continue;
      const px = x * T - ox, py = y * T - oy;
      if (tile === SPIKE && !this.spikeArt(x, y)) {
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
    // timber first, so platform ends run into the rock rather than over it
    if (this.timber) f.drawImage(this.tmp2, -PAD, -PAD);
    f.drawImage(this.tmp, -PAD, -PAD);
  }

  // The rock's colour, pixel by pixel. Distance to the open air (a chamfer pass, capped) sets how much of
  // the stone shows: a pale worn edge one pixel deep, courses of blocks fading out over a dozen pixels,
  // then the dark core. A top you can stand on gets a lit lip two or three pixels deep. Anything opaque
  // that is not rock (grass, roots, moss, ivy) is a plant: dark, with its upper edges caught by the light.
  colourRock(t, ox, oy) {
    const im = t.getImageData(0, 0, W, W), q = im.data, q32 = new Uint32Array(q.buffer), RK = this.rock, Dd = this.dist, C = this.rockCols, seed = this.seed;
    const n = W * W, P = this.rockLut || (this.rockLut = rockLut(C));
    for (let i = 0; i < n; i++) Dd[i] = q[i * 4 + 3] >= 110 ? 40 : 0;
    for (let y = 1; y < W; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (Dd[i]) { let v = Dd[i]; const a = Dd[i - 1] + 1, b = Dd[i - W] + 1, c = Dd[i - W - 1] + 1, d = Dd[i - W + 1] + 1; if (a < v) v = a; if (b < v) v = b; if (c < v) v = c; if (d < v) v = d; Dd[i] = v; } }
    for (let y = W - 2; y >= 0; y--) for (let x = W - 2; x >= 1; x--) { const i = y * W + x; if (Dd[i]) { let v = Dd[i]; const a = Dd[i + 1] + 1, b = Dd[i + W] + 1, c = Dd[i + W + 1] + 1, d = Dd[i + W - 1] + 1; if (a < v) v = a; if (b < v) v = b; if (c < v) v = c; if (d < v) v = d; Dd[i] = v; } }
    const opq = (i) => i >= 0 && Dd[i] > 0;
    for (let y = 0; y < W; y++) {
      const wy = y + oy, row = Math.floor(wy / 9), rowM = ((wy % 9) + 9) % 9, off = (row & 1) * 8 + ((hash2(row, 1, seed) * 6) | 0);
      let lastB = -1e9, shade = 0, coreB = -1e9, coreRow = -1e9, coreK = 0;
      for (let x = 0, i = y * W; x < W; x++, i++) {
        const dd = Dd[i];
        if (!dd) { q32[i] = 0; continue; }
        if (dd > 17 && RK[i]) {
          // deep in the rock: the dark core, but still stone. Big faint courses (twice the size of the
          // ones at the face) and slow patches of grime, so a mass of rock reads as built, not as a void.
          const wx = x + ox, by = Math.floor(wy / 18), bym = ((wy % 18) + 18) % 18, bsx = wx + (by & 1) * 17 + ((hash2(by, 2, seed) * 9) | 0);
          const bxm = ((bsx % 34) + 34) % 34, bb = Math.floor(bsx / 34);
          if (bym === 0 || bxm === 0) { q32[i] = P.core; continue; }
          // the stone's tone, once a stone (its own shade, darkened in grimy patches)
          if (bb !== coreB || by !== coreRow) { coreB = bb; coreRow = by; coreK = ROCK_CORE_TEX * (0.35 + hash2(bb, by, seed + 4) * 0.65) * (0.55 + smooth(bb * 34 / 90, by * 18 / 70, seed + 7) * 0.9); }
          const k = coreK * (bym === 1 ? 1.4 : 1);
          q32[i] = P.toMid[Math.min(31, (k * 31 + 0.5) | 0)];
          continue;
        }
        const above = !opq(i - W) ? 1 : !opq(i - 2 * W) ? 2 : !opq(i - 3 * W) ? 3 : 4;
        if (!RK[i]) { q32[i] = above === 1 ? P.plantHi : P.plant; continue; }
        if (above <= 3 && dd <= 3) { q32[i] = above === 1 ? P.lipHi : above === 2 ? P.lip : P.lipLo; continue; }
        if (dd <= 1) { q32[i] = P.edge; continue; }
        // the stone courses, aligned to the world so chunks meet cleanly
        const sx = x + ox + off, sxm = ((sx % 17) + 17) % 17, blk = Math.floor(sx / 17);
        if (blk !== lastB) { lastB = blk; shade = 0.62 + (hash2(blk, row, seed + 3) - 0.5) * 0.6; }
        const mortar = rowM === 0 || sxm === 0;
        const band = 1 - (dd - 2) / 16;
        // (never darker than the core's own courses, so the face fades into them without a seam)
        const k = Math.max(mortar ? 0 : ROCK_CORE_TEX * 0.45, Math.min(1, band * (mortar ? 0.15 : shade + (rowM === 1 ? 0.18 : 0)) * 1.3));
        q32[i] = (dd <= 3 ? P.toEdge : P.toMid)[(k * 31 + 0.5) | 0];
      }
    }
    t.putImageData(im, 0, 0);
  }
  // Platforms, braces and spikes: dark timber, a lit top edge and a shadowed underside.
  colourTimber(t2) {
    if (!this.timber) return;
    const im = t2.getImageData(0, 0, W, W), q = im.data, C = this.rockCols;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      if (q[o + 3] < 110) { q[o + 3] = 0; continue; }
      const up = y > 0 && q[o - W * 4 + 3] >= 110, down = y < W - 1 && q[o + W * 4 + 3] >= 110;
      const c = !up ? C.woodHi : !down ? C.woodLo : C.wood;
      q[o] = c[0]; q[o + 1] = c[1]; q[o + 2] = c[2]; q[o + 3] = 255;
    }
    t2.putImageData(im, 0, 0);
  }

  // A platform from the kit for a run of n one-way tiles: its two ends, and as much of its middle as
  // the run needs. Which deck it is depends on the biome and the run.
  // The painted deck in colour, else (inked) its silhouette, which colourTimber then colours; with neither,
  // a deck drawn from shapes.
  spikeArt(x, y) { return this.kit('kit/spike_' + ((hash2(x, y, 53) * 8) | 0), SPIKE_DARK); }
  ledgeArt(xs, y) { return this.kit('kit/ledge_' + this.ledges[(hash2(xs, y, 77) * this.ledges.length) | 0], FRONT_DARK); }
  ledge(t, xs, y, n, ox, oy, inked) {
    const kind = this.ledges[(hash2(xs, y, 77) * this.ledges.length) | 0];
    const im = inked ? art('ink/ledge_' + kind) : this.ledgeArt(xs, y);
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
      if (this.kit('kit/' + v.key)) continue;           // drawn in colour by frontKit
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
    t.restore();
    const t2 = this.tctx2;
    t2.save(); t2.translate(-ox, -oy); t2.fillStyle = INK; t2.strokeStyle = INK;
    for (const c of B.beams || []) { if (!this.kit('kit/brace_small')) this.brace(t2, c); this.timber = true; }
    t2.restore();
  }
  // The coloured pieces of the play layer, put on after the silhouettes are coloured: foliage on the rock
  // (tinted like the rest of the kit, darkened as the rock is) and timber braces in the inner corners.
  frontKit(t, t2, cx, cy, ox, oy) {
    if (!this.dec) return;
    const B = this.bucket(cx, cy);
    t.save(); t.translate(-ox, -oy);
    for (const v of B.veg || []) {
      if (v.kind === 'moss') continue;
      const im = this.kit('kit/' + v.key, FRONT_DARK); if (!im) continue;
      const w = Math.round(im.width * v.scale * 0.8), h = Math.round(im.height * v.scale * 0.8);
      t.save(); t.translate(Math.round(v.x), v.y + 3); t.rotate(v.rot); if (v.flip) t.scale(-1, 1);
      t.drawImage(im, -w / 2, -h, w, h); t.restore();
    }
    t.restore();
    t2.save(); t2.translate(-ox, -oy);
    for (const c of B.beams || []) {
      const im = this.kit(c.big ? 'kit/brace_big' : 'kit/brace_small', FRONT_DARK); if (!im) continue;
      // painted with its post on the left: turned round for a wall on the right
      this.drawPiece(t2, im, c.dir > 0 ? c.wall - 3 : c.wall - im.width + 3, c.top - 3, im.width, im.height, c.dir < 0);
    }
    t2.restore();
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
