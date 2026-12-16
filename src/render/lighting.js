// The kit's lighting [m]: a dark scene lit by point lights, with collision edges casting shadows.
//
//   light map   = ambient (rgb/255 x ambientScale) plus the point lights, each intensity x falloff, added up
//                 and then tone-mapped (below), so a crowd of lamps or one great fire never clips
//   falloff     = 1 out to decayStart (0.5) of the radius, then (1 - t)^decayPower (1) to the edge
//   depth       = a light sits (layerDepth - lightDepth) x 110 px in front of the layer it lights;
//                 lights default to depth 0.4, the back walls are 1.0, back props 0.76, props 0.36
//   shadows     = every collision edge that faces the light; one-ways cast from 0.25 cells down
//   fog         = layerDepth x fogScale x (1 - lightLuma x n), n a noise drifting at 0.08 px a tick
//
// Accumulate, then tone-map. The lights are added up ('lighter') on small CPU canvases kept at a quarter
// of their value (so a sum up to 4 survives 8 bits): the lamps that bloom on one, the lights that do not
// (the hero's halo, the cliff and overhang glints) on another, and the ambient on a third. One pass over
// the (small) map then (tonePass):
//   - adds the lights, and the ambient where they are faint: it recedes as the lights reach luma 1, so a
//     pool is its lamp's colour and the ambient's hue is left to the shadows;
//   - tone-maps: linear up to 1 (the ambient and the shadows keep their calibrated value), then a
//     shoulder, c' = 1 + (c - 1) / (1 + 0.8 (c - 1)), that rolls toward 2.25 and so never reaches the 2
//     the map can hold. It runs on the brightest channel (the light keeps its hue), 15% of it channel by
//     channel (a hot light whitens a little). A torch lifts its wall to about 1.4x the painted tone, the
//     boss's altar fire to 1.7x, and nothing goes flat. (The map had been 'screen' and 'lighten' at half
//     strength with a bloom of the lamps squared on top, and the arena's 300 / 5 fire pinned it at 2 over
//     the whole room: the wall clipped to a flat (253,126,56).)
//   - grades the light by the biome's ramp: where the map is dark it leans to the ramp's dark stop,
//     easing off in the brightest pools, so shadows, mids and pools of light sit in different hues (the
//     painted walls are graded by the same ramp when baked);
//   - writes the pools' hue (tint): under a lamp the wall is recoloured toward the lamp's own colour
//     before the map multiplies it, since a multiply alone turns a warm pool on a blue wall grey;
//   - writes the bloom: the lamps' share alone, tone-mapped and squared, laid on by 'screen' (it cannot
//     clip what it falls on).
//
// The map is multiplied into each lit layer at half strength (HALF), so a value up to 2 survives the 8-bit
// canvas, and the lit layer is doubled after the multiply. Out in the open the map is held at exactly 1
// (the sky is not lit). Front walls stay unlit; characters are toon-lit (renderer), and a light can be
// for them alone or reach the walls only in part (wall: 0 for an elite's red, which leaves a small pool
// at its feet; the hero's halo at heroWall). Every static light's mask is cut once and cached; only the
// hero's own light is cut each frame.
import { T, isSolidTile, isDrawnSolid, isOneWayTile, F_SECRET, F_BACK, F_DARK } from '../world/tiles.js';
import { hexToRgb, mixHex, hash2 } from '../core/util.js';
import { makeRamp } from './background.js';

export const LIGHT = {
  decayStart: 0.5, decayPower: 1, depth: 0.4, depthPx: 110,
  layer: { back: 1.0, backProps: 0.76, props: 0.36 },
  ambientScale: 1.3, fogScale: 0.35,                  // [m] ambientScale median 1.3; fogScale median 0.5, 0-0.9
  entity: { r: 5 * T, i: 1 }, projectile: { r: 5 * T, i: 1.2 },
  deathFade: 0.97, oneWayDrop: 0.25, celDark: 0.33, fogDrift: 0.08,
  // calibration: the ambient (rgb x ambientScale) is brought to this brightness, low enough that the
  // back walls sit in shadow and every lamp throws a pool of light on them; a kit intensity gives gain x
  // itself to the map before the tone curve, past the knee on a lower slope (the kit runs 0.5 to 7: a
  // torch is 2, a candle 4, the boss altar 5, and summed at full slope two of them would flatten a room)
  ambientLuma: 0.21, gain: 0.95, knee: 1.5, kneeSlope: 0.4,
  // the sums are kept at 1/store; the tone curve's shoulder past 1; how much of it works channel by
  // channel (a bright light whitens) rather than on the brightest channel (keeping the light's hue); the
  // luma of light under which the ambient is gone (a pool is its lamp's colour, not the lamp's and the
  // ambient's mixed)
  tone: { store: 4, shoulder: 0.8, white: 0.15, hide: 1 },
  // the hero's light on the walls: his halo lifts the dark round him at this share of the kit's 250 / 1,
  // so it does not fill the shadows the lamps cast beside him (it lights him and the mobs in full)
  heroWall: 0.5,
  // the boss arena's budget: its ambient is brought to this brightness (the altar fire is a pool over it,
  // the furnace mouths light its ends)
  bossAmbient: 0.42,
  // a boss's shadows (renderer): his silhouette on the wall at castA (by the strength of the light on him),
  // leaning `lean` from his feet and shifted `shift` px away from it, `grow` times his size; a contact
  // pool contactW x his width across and contactH px tall at contactA, and a lip of it on the floor's edge
  bossShadow: { castA: 0.36, lean: 0.35, shift: 12, grow: 1.08, contactW: 0.8, contactH: 9, contactA: 0.6, lip: 4, lipA: 0.45 },
  // an elite's red (the kit's 240 / 1.8) lights the characters; on the walls it is this pool at its feet
  elitePool: { r: 3.5 * T, i: 0.7, dy: 10 },
  // Shadows lean cool and lamps glow warm, the contrast the games this one learns from are lit by: the
  // ambient is pulled this far toward the biome's shadow hue (or a cool blue).
  cool: { color: '#5d6f9e', k: 0.2 }, shadowK: 0.75,
  // the fog's colour: the grading ramp read this far up (its dark, cross-hue end)
  fogRamp: 0.3,
  // the light's grade: how far each map pixel goes toward the biome's ramp at its brightness, from lo in
  // the shadows to hi in the brightest pools (a lamp keeps most of its own colour), how much of the
  // ramp's colour is kept (sat), and the map value that reads the ramp's top stop
  grade: { lo: 0.45, hi: 0.1, sat: 0.75, top: 1.7 },
  // the lamps' glow (the tone-mapped lamp map, squared, so at most a quarter of 2.25^2 / 4), laid on by
  // 'screen' at wash (so it can never clip what it falls on); each flame gets a small hot core
  bloom: { wash: 0.5, core: 12, coreA: 0.45 },
  // A lamp's pool takes the lamp's hue: the wall under it is recoloured toward the light's own colour
  // (its painted value kept) before the map multiplies it, by up to `a` as the light's luma runs from
  // `from` to `to`. A multiply alone cannot make a blue wall orange (it only darkens the channels the
  // lamp lacks), so without this a warm pool on a cold wall reads as grey.
  tint: { from: 0.2, to: 1.3, a: 0.6 },
};
// the map is stored at this fraction of its value, so it can run to 1 / HALF
export const HALF = 0.5;
// The tone curve: linear to 1, then a shoulder toward 1 + 1/shoulder (2.25), so sums of lights roll off
// instead of clipping (the kit's order holds: a candle is hotter than a torch, the boss altar hotter still).
export const tone = (c) => (c <= 1 ? c : 1 + (c - 1) / (1 + LIGHT.tone.shoulder * (c - 1)));
// a kit intensity as it goes on the map
export const knee = (i) => (i <= LIGHT.knee ? i : LIGHT.knee + (i - LIGHT.knee) * LIGHT.kneeSlope);
// a light warm enough to bloom: orange to yellow, clearly redder than it is blue
const warmth = new Map();
export const isWarm = (hex) => { let w = warmth.get(hex); if (w === undefined) { const [r, g, b] = hexToRgb(hex); w = r > 120 && r >= g && r > b * 1.4; warmth.set(hex, w); } return w; };

// ---- pure helpers (also used by the tests)
export function falloff(d, r, start = LIGHT.decayStart, power = LIGHT.decayPower) {
  const u = d / r;
  if (u >= 1) return 0;
  if (u <= start) return 1;
  return Math.pow(1 - (u - start) / (1 - start), power);
}
// how far in front of a layer a light sits
export const zOffset = (lightDepth = LIGHT.depth, layerDepth = LIGHT.layer.back) => Math.max(0, (layerDepth - lightDepth) * LIGHT.depthPx);
export const luma = (hex) => { const [r, g, b] = hexToRgb(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

// The shadow casters of a level: each run of collision faces open to the air (with its outward normal),
// and each run of one-ways as a two-sided line 0.25 cells below its top. Hidden pockets count as rock.
const BIN = 192;
export function shadowSegments(L) {
  const W = L.w, H = L.h, s = [];
  // only drawn walls cast (the kit's lighting tests the drawn bit)
  const rock = (x, y) => x < 0 || y < 0 || x >= W || y >= H || isDrawnSolid(L.tiles[y * W + x]) || !!(L.flags[y * W + x] & F_SECRET);
  const oneway = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !rock(x, y) && isOneWayTile(L.tiles[y * W + x]);
  const run = (n, test, emit) => { let a = -1; for (let i = 0; i <= n; i++) { const ok = i < n && test(i); if (ok && a < 0) a = i; if (!ok && a >= 0) { emit(a, i); a = -1; } } };
  for (let y = 0; y < H; y++) {
    run(W, (x) => rock(x, y) && !rock(x, y - 1), (a, b) => s.push(a * T, y * T, b * T, y * T, 0, -1));
    run(W, (x) => rock(x, y) && !rock(x, y + 1), (a, b) => s.push(a * T, (y + 1) * T, b * T, (y + 1) * T, 0, 1));
    run(W, (x) => oneway(x, y), (a, b) => s.push(a * T, (y + LIGHT.oneWayDrop) * T, b * T, (y + LIGHT.oneWayDrop) * T, 0, 0));
  }
  for (let x = 0; x < W; x++) {
    run(H, (y) => rock(x, y) && !rock(x - 1, y), (a, b) => s.push(x * T, a * T, x * T, b * T, -1, 0));
    run(H, (y) => rock(x, y) && !rock(x + 1, y), (a, b) => s.push((x + 1) * T, a * T, (x + 1) * T, b * T, 1, 0));
  }
  const segs = new Float32Array(s), bins = new Map(), n = segs.length / 6;
  for (let i = 0; i < n; i++) {
    const o = i * 6, bx0 = Math.floor(Math.min(segs[o], segs[o + 2]) / BIN), bx1 = Math.floor(Math.max(segs[o], segs[o + 2]) / BIN);
    const by0 = Math.floor(Math.min(segs[o + 1], segs[o + 3]) / BIN), by1 = Math.floor(Math.max(segs[o + 1], segs[o + 3]) / BIN);
    for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) { const k = bx + by * 4096; if (!bins.has(k)) bins.set(k, []); bins.get(k).push(i); }
  }
  return { segs, bins, n, stamp: new Uint32Array(n), mark: 0 };
}
// the casters whose box meets a box
export function segmentsNear(S, x0, y0, x1, y1, out = []) {
  out.length = 0; S.mark++;
  for (let by = Math.floor(y0 / BIN); by <= Math.floor(y1 / BIN); by++) for (let bx = Math.floor(x0 / BIN); bx <= Math.floor(x1 / BIN); bx++) {
    const b = S.bins.get(bx + by * 4096); if (!b) continue;
    for (const i of b) if (S.stamp[i] !== S.mark) { S.stamp[i] = S.mark; out.push(i); }
  }
  return out;
}
// Does a caster face the light (a one-way faces both ways)?
function faces(S, i, lx, ly) {
  const o = i * 6, nx = S.segs[o + 4], ny = S.segs[o + 5];
  if (!nx && !ny) return true;
  return (lx - S.segs[o]) * nx + (ly - S.segs[o + 1]) * ny > 0.5;
}
// Is the straight line from a light to a point cut by a caster?
const near = [];
export function occluded(S, lx, ly, px, py) {
  segmentsNear(S, Math.min(lx, px), Math.min(ly, py), Math.max(lx, px), Math.max(ly, py), near);
  const dx = px - lx, dy = py - ly;
  for (const i of near) {
    if (!faces(S, i, lx, ly)) continue;
    const o = i * 6, ax = S.segs[o], ay = S.segs[o + 1], ex = S.segs[o + 2] - ax, ey = S.segs[o + 3] - ay;
    const den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - lx) * ey - (ay - ly) * ex) / den, u = ((ax - lx) * dy - (ay - ly) * dx) / den;
    if (t > 1e-3 && t < 1 - 1e-3 && u >= 0 && u <= 1) return true;
  }
  return false;
}
// The light a point receives from a list of lights (luma, and which way the strongest comes from),
// shadows included: the renderer's toon bands use it.
export function lightAt(S, lights, px, py, ambient) {
  let sum = ambient, key = 0, kx = 0;
  for (const l of lights) {
    const d = Math.hypot(px - l.x, py - l.y); if (d >= l.r) continue;
    const v = l.i * LIGHT.gain * falloff(d, l.r) * (l.luma ?? 1); if (v < 0.04) continue;
    if (l.cast !== false && S && occluded(S, l.x, l.y, px, py)) continue;
    sum += v; if (v > key) { key = v; kx = Math.sign(l.x - px); }
  }
  return { sum, key, dir: kx };
}

// ---- the canvas side
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
// a canvas the CPU reads back every frame (the accumulators): kept off the GPU so the read does not stall it
function readable(w, h) { const c = canvas(w, h); return [c, c.getContext('2d', { willReadFrequently: true })]; }

export class Lighting {
  constructor(w, h, div = 2) {
    this.w = w; this.h = h; this.div = div; this.s = 1 / div;
    this.lw = Math.ceil(w / div); this.lh = Math.ceil(h / div);
    this.col = canvas(this.lw, this.lh); this.cc = this.col.getContext('2d');      // colour, at half strength
    this.alpha = canvas(this.lw, this.lh); this.ac = this.alpha.getContext('2d');  // how lit, for the fog
    this.fog = canvas(this.lw, this.lh); this.fc = this.fog.getContext('2d');
    // the sums: the ambient (at half strength), the lamps that bloom and the lights that do not (at 1/store)
    [this.ambCv, this.mc] = readable(this.lw, this.lh);
    [this.add, this.adc] = readable(this.lw, this.lh);
    [this.base, this.bc] = readable(this.lw, this.lh);
    this.glowCv = canvas(this.lw, this.lh); this.gc = this.glowCv.getContext('2d');   // the bloom, written by the tone pass
    this.tintCv = canvas(this.lw, this.lh); this.tic = this.tintCv.getContext('2d');  // the pools' hue, likewise
    this.outImg = this.cc.createImageData(this.lw, this.lh); this.glowImg = this.gc.createImageData(this.lw, this.lh);
    this.tintImg = this.tic.createImageData(this.lw, this.lh);
    for (const im of [this.outImg, this.glowImg]) for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255;
    // the tone curve by a stored byte (for the bloom), and the ramp's tint by map brightness (setLevel)
    this.toneLut = new Float32Array(256);
    for (let i = 0; i < 256; i++) this.toneLut[i] = tone(i / 255 * LIGHT.tone.store);
    this.gradeLut = new Float32Array(256 * 3).fill(1); this.gradeW = new Float32Array(256); this.gradeK = 0;
    this.tmp = canvas(w, h); this.tc = this.tmp.getContext('2d');
    this.sprites = new Map();
    this.cache = new Map();
    this.noise = this.makeNoise();
    this.S = null;
  }

  setLevel(L, biome) {
    const v = biome.visuals || {}, p = biome.palette;
    this.L = L; this.ver = L.version;
    this.S = shadowSegments(L);
    this.cache.clear();
    this.ambientScale = v.ambientScale ?? LIGHT.ambientScale;
    this.fogScale = v.fogScale ?? LIGHT.fogScale;
    // the shadows take the dark end of the biome's grading ramp (its `shadow`), or a cool blue; so does the
    // fog, so what the lamps do not reach sits in a different hue from what they do
    this.ambientHex = mixHex(v.ambient || mixHex(p.haze, '#9a9a9a', 0.6), v.shadow || LIGHT.cool.color, v.shadow ? (v.shadowK ?? LIGHT.shadowK) : LIGHT.cool.k);
    this.outdoor = v.outdoorAmbient ?? 1;
    this.tintA = v.lightTint ?? LIGHT.tint.a;   // (a biome whose walls should hold their own colour under the lamps sets less)
    this.ramp = v.ramp ? makeRamp(v.ramp) : null;
    // the light's grade: the ramp (or the biome's own light ramp) as a tint of unit luma, kept at sat, and
    // how far a pixel of that brightness goes to it (lo in the dark, easing to hi in the brightest pools)
    {
      const lr = v.lightRamp ? makeRamp(v.lightRamp) : this.ramp, G = this.gradeLut, K = this.gradeW, sat = v.lightSat ?? LIGHT.grade.sat;
      const lo = v.lightGrade ?? LIGHT.grade.lo, hi = v.lightGradeHi ?? LIGHT.grade.hi;
      this.gradeK = lr && (lo > 0 || hi > 0) ? 1 : 0;
      if (lr) for (let j = 0; j < 256; j++) {
        const r = lr[j * 3] / 255, g = lr[j * 3 + 1] / 255, b = lr[j * 3 + 2] / 255, l = Math.max(0.02, 0.299 * r + 0.587 * g + 0.114 * b);
        G[j * 3] = 1 + (r / l - 1) * sat; G[j * 3 + 1] = 1 + (g / l - 1) * sat; G[j * 3 + 2] = 1 + (b / l - 1) * sat;
        const u = Math.min(1, Math.max(0, (j / 255 * LIGHT.grade.top - 0.3) / 1.1)), e = u * u * (3 - 2 * u);
        K[j] = lo + (hi - lo) * e;
      }
    }
    const rampAt = (k) => { const i = Math.round(k * 255) * 3, r = this.ramp; return '#' + [r[i], r[i + 1], r[i + 2]].map((c) => c.toString(16).padStart(2, '0')).join(''); };
    this.fogHex = v.fog || (this.ramp ? mixHex(rampAt(LIGHT.fogRamp), p.haze, 0.15) : mixHex(p.haze, p.deep, 0.55));
    this.toon = v.toon || mixHex(v.shadow || p.deep, '#000000', 0.25);
    // rgb/255 x ambientScale, then brought to the calibrated brightness (a biome may set its own)
    let a = hexToRgb(this.ambientHex).map((c) => c / 255 * this.ambientScale);
    const la = 0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2], want = v.ambientLuma ?? LIGHT.ambientLuma;
    a = a.map((c) => c * want / la);
    this.ambient = a; this.ambientLuma = 0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2];
    // a boss arena's own, brighter ambient (cells of a boss room)
    const bk = (v.bossAmbient ?? LIGHT.bossAmbient) / this.ambientLuma, ab = a.map((c) => c * bk), bossRoom = new Set();
    (L.rooms || []).forEach((r, i) => { if (r.kind === 'boss') bossRoom.add(i); });
    this.bossRooms = bossRoom; this.bossLuma = this.ambientLuma * bk;
    // One pixel a cell, at half strength: inside a back wall the biome's ambient, out in the open the
    // sky's (unlit). A second canvas holds only the open cells, laid back over the finished map, so no
    // lamp lights the sky.
    const W = L.w, H = L.h, c = canvas(W, H), x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data;
    const o2 = canvas(W, H), x2 = o2.getContext('2d'), img2 = x2.createImageData(W, H), d2 = img2.data;
    const half = (k) => Math.min(255, Math.round(k * HALF * 255));
    const inside = (cx, cy) => cx >= 0 && cy >= 0 && cx < W && cy < H && !!(L.flags[cy * W + cx] & F_BACK);
    let open = 0;
    for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
      const i = cy * W + cx;
      let indoor = inside(cx, cy);
      if (isSolidTile(L.tiles[i])) for (let k = 0; k < 9 && !indoor; k++) indoor = inside(cx + (k % 3) - 1, cy + ((k / 3) | 0) - 1);
      const dark = L.flags[i] & F_DARK ? 0.6 : 1, o = i * 4;
      const A = bossRoom.size && L.roomAt && bossRoom.has(L.roomAt[i]) ? ab : a;
      for (let k = 0; k < 3; k++) d[o + k] = half(indoor ? A[k] * dark : this.outdoor);
      d[o + 3] = 255;
      if (!indoor) { for (let k = 0; k < 3; k++) d2[o + k] = half(this.outdoor); d2[o + 3] = 255; open++; }
    }
    x.putImageData(img, 0, 0); x2.putImageData(img2, 0, 0);
    this.amb = c; this.open = open ? o2 : null;
    this.fogTint = this.fogHex;
  }

  // ambient light at a world point (luma), for the toon bands
  ambientAt(px, py) {
    const L = this.L, cx = Math.floor(px / T), cy = Math.floor(py / T);
    if (cx < 0 || cy < 0 || cx >= L.w || cy >= L.h) return this.ambientLuma;
    const i = cy * L.w + cx;
    return L.flags[i] & F_BACK ? (this.bossRooms.size && L.roomAt && this.bossRooms.has(L.roomAt[i]) ? this.bossLuma : this.ambientLuma) : this.outdoor;
  }

  // n = (1 - R.G.B)^2 of three noise samples, baked into one tile that drifts
  makeNoise() {
    const N = 128, c = canvas(N, N), x = c.getContext('2d'), img = x.createImageData(N, N), d = img.data;
    const smoothNoise = (u, v, f, seed) => {
      const X = u * f, Y = v * f, x0 = Math.floor(X), y0 = Math.floor(Y), tx = X - x0, ty = Y - y0;
      const h = (a, b) => hash2(((a % f) + f) % f, ((b % f) + f) % f, seed);
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      return (h(x0, y0) * (1 - sx) + h(x0 + 1, y0) * sx) * (1 - sy) + (h(x0, y0 + 1) * (1 - sx) + h(x0 + 1, y0 + 1) * sx) * sy;
    };
    for (let y = 0; y < N; y++) for (let xx = 0; xx < N; xx++) {
      const u = xx / N, v = y / N;
      const r = smoothNoise(u, v, 4, 11), g = smoothNoise(u, v, 8, 23), b = smoothNoise(u, v, 16, 37);
      const n = Math.pow(1 - r * g * b, 2), o = (y * N + xx) * 4;
      d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(n * 255);
    }
    x.putImageData(img, 0, 0);
    return c;
  }

  // a white falloff disc, 128 px across, for a light sitting z/r in front of the wall (a light may name its
  // own [decayStart, decayPower], as the kit's presets can)
  sprite(zr, color = '#ffffff', decay = null) {
    const zb = Math.round(Math.min(zr, 1) * 20), k = zb + color + (decay ? decay.join(',') : '');
    let c = this.sprites.get(k);
    if (!c) {
      c = canvas(128, 128);
      const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64), z = zb / 20, [r, gg, b] = hexToRgb(color);
      const ds = decay ? decay[0] : LIGHT.decayStart, dp = decay ? decay[1] : LIGHT.decayPower;
      for (let i = 0; i <= 16; i++) { const u = i / 16, a = falloff(Math.hypot(u, z), 1, ds, dp); g.addColorStop(u, `rgba(${r},${gg},${b},${a.toFixed(3)})`); }
      x.fillStyle = g; x.fillRect(0, 0, 128, 128);
      this.sprites.set(k, c);
    }
    return c;
  }

  // A light's mask with its shadows cut out (and a coloured copy), in light-map pixels.
  masked(l, z) {
    const s = this.s, size = Math.max(2, Math.ceil(l.r * 2 * s));
    let m = l.key !== undefined ? this.cache.get(l.key) : null;
    if (m && (Math.abs(m.x - l.x) > 6 || Math.abs(m.y - l.y) > 6 || m.color !== l.color || m.r !== l.r)) m = null;
    if (!m) {
      m = { x: l.x, y: l.y, r: l.r, color: l.color, mask: canvas(size, size), col: canvas(size, size) };
      const mx = m.mask.getContext('2d');
      mx.drawImage(this.sprite(z / l.r, '#ffffff', l.decay), 0, 0, size, size);
      this.cut(mx, l.x, l.y, l.r, l.x - l.r, l.y - l.r, size / (l.r * 2));
      const cx = m.col.getContext('2d');
      cx.drawImage(m.mask, 0, 0); cx.globalCompositeOperation = 'source-in'; cx.fillStyle = l.color; cx.fillRect(0, 0, size, size);
      if (l.key !== undefined) { if (this.cache.size > 600) this.cache.clear(); this.cache.set(l.key, m); }
    }
    return m;
  }

  // Shadow polygons: each caster that faces the light, pushed out past the light's reach.
  cut(ctx, lx, ly, r, ox, oy, sc) {
    const S = this.S, list = segmentsNear(S, lx - r, ly - r, lx + r, ly + r, near);
    if (!list.length) return;
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000';
    const far = r * 3;
    for (const i of list) {
      if (!faces(S, i, lx, ly)) continue;
      const o = i * 6, ax = S.segs[o], ay = S.segs[o + 1], bx = S.segs[o + 2], by = S.segs[o + 3];
      // nearest point of the caster within reach?
      const ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, ((lx - ax) * ex + (ly - ay) * ey) / (ex * ex + ey * ey || 1)));
      if (Math.hypot(ax + ex * t - lx, ay + ey * t - ly) >= r) continue;
      const da = Math.hypot(ax - lx, ay - ly), db = Math.hypot(bx - lx, by - ly);
      if (da < 0.5 || db < 0.5) continue;
      const fax = lx + (ax - lx) * far / da, fay = ly + (ay - ly) * far / da, fbx = lx + (bx - lx) * far / db, fby = ly + (by - ly) * far / db;
      let mx = (fax + fbx) / 2 - lx, my = (fay + fby) / 2 - ly; const ml = Math.hypot(mx, my) || 1; mx = lx + mx / ml * far * 2; my = ly + my / ml * far * 2;
      ctx.beginPath();
      ctx.moveTo((ax - ox) * sc, (ay - oy) * sc); ctx.lineTo((bx - ox) * sc, (by - oy) * sc);
      ctx.lineTo((fbx - ox) * sc, (fby - oy) * sc); ctx.lineTo((mx - ox) * sc, (my - oy) * sc); ctx.lineTo((fax - ox) * sc, (fay - oy) * sc);
      ctx.closePath(); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // Build this frame's maps. lights: { x, y, r, i, color, depth?, cast?, key?, bloom?, wall? }
  // (wall: how much of the light falls on the walls and props, 0 for a light that is the characters' alone)
  build(lights, ox, oy, flash, time) {
    if (this.L.version !== this.ver) { this.ver = this.L.version; this.S = shadowSegments(this.L); this.cache.clear(); }
    const cc = this.cc, ac = this.ac, s = this.s, lw = this.lw, lh = this.lh, Q = 1 / LIGHT.tone.store;
    // the ambient under this view, at half strength
    const mc = this.mc, a = this.ambient, hb = (k) => Math.min(255, Math.round(k * HALF * 255));
    mc.globalCompositeOperation = 'source-over'; mc.globalAlpha = 1; mc.imageSmoothingEnabled = true;
    mc.fillStyle = `rgb(${hb(a[0])},${hb(a[1])},${hb(a[2])})`; mc.fillRect(0, 0, lw, lh);
    mc.drawImage(this.amb, ox / T, oy / T, this.w / T, this.h / T, 0, 0, lw, lh);
    ac.globalCompositeOperation = 'source-over'; ac.globalAlpha = 1; ac.clearRect(0, 0, lw, lh);
    // Every light is added ('lighter') at 1/store, on black: the lamps that bloom on a map of their own,
    // the rest (the hero's halo, the cliff and overhang glints) on another. The tone pass adds them up.
    const adc = this.adc, bc = this.bc;
    for (const c of [adc, bc]) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.fillStyle = '#000'; c.fillRect(0, 0, lw, lh); }
    adc.globalCompositeOperation = 'lighter'; bc.globalCompositeOperation = 'lighter'; ac.globalCompositeOperation = 'lighter';
    for (const l of lights) {
      const wk = l.wall ?? 1;
      if (!(wk > 0) || !(l.i > 0)) continue;
      const x0 = (l.x - l.r - ox) * s, y0 = (l.y - l.r - oy) * s, d = l.r * 2 * s;
      if (x0 > lw || y0 > lh || x0 + d < 0 || y0 + d < 0) continue;
      const z = zOffset(l.depth ?? LIGHT.depth);
      let mask, col;
      if (l.cast) { const m = this.masked(l, z); mask = m.mask; col = m.col; }
      else { mask = this.sprite(z / l.r, '#ffffff', l.decay); col = this.sprite(z / l.r, l.color, l.decay); }
      const e = knee(l.i) * LIGHT.gain * wk, dc = l.bloom === false ? bc : adc;
      let v = e * Q;
      while (v > 0.002) { dc.globalAlpha = Math.min(1, v); dc.drawImage(col, x0, y0, d, d); v -= 1; }
      ac.globalAlpha = Math.min(1, e); ac.drawImage(mask, x0, y0, d, d);
    }
    adc.globalAlpha = 1; bc.globalAlpha = 1; bc.globalCompositeOperation = 'source-over'; adc.globalCompositeOperation = 'source-over';
    this.tonePass();
    // the open sky is held at its own value: lamps light walls and props, not the sky behind them
    if (this.open) {
      cc.globalCompositeOperation = 'source-over'; cc.globalAlpha = 1; cc.imageSmoothingEnabled = true; cc.drawImage(this.open, ox / T, oy / T, this.w / T, this.h / T, 0, 0, lw, lh);
      const tic = this.tic; tic.globalCompositeOperation = 'destination-out'; tic.drawImage(this.open, ox / T, oy / T, this.w / T, this.h / T, 0, 0, lw, lh); tic.globalCompositeOperation = 'source-over';
    }
    // a flash (lightning) is a flat wash over every lit layer, the sky included: the kit's depth -1
    if (flash > 0.01) { cc.globalCompositeOperation = 'lighter'; cc.globalAlpha = Math.min(1, flash * HALF); cc.fillStyle = '#c8d4ff'; cc.fillRect(0, 0, lw, lh); }
    cc.globalCompositeOperation = 'source-over'; cc.globalAlpha = 1;
    // lit areas cut through the fog, broken up by the drifting noise
    const N = this.noise.width, drift = time * 60 * LIGHT.fogDrift;
    const nx = -(((ox * s + drift) % N) + N) % N, ny = -(((oy * s + drift * 0.5) % N) + N) % N;
    if (!this.noisePat) this.noisePat = ac.createPattern(this.noise, 'repeat');
    // one fill over the whole map: destination-in clears whatever a draw does not cover
    ac.globalCompositeOperation = 'destination-in'; ac.globalAlpha = 1;
    ac.save(); ac.translate(nx, ny); ac.fillStyle = this.noisePat; ac.fillRect(-nx, -ny, lw, lh); ac.restore();
    ac.globalCompositeOperation = 'source-over';
    const fc = this.fc;
    fc.globalCompositeOperation = 'source-over'; fc.fillStyle = this.fogTint; fc.fillRect(0, 0, lw, lh);
    fc.globalCompositeOperation = 'destination-out'; fc.drawImage(this.alpha, 0, 0);
    fc.globalCompositeOperation = 'source-over';
  }

  // The tone pass, one walk over the map. The lights are summed (L), and the ambient (A) is added where
  // they are faint, fading out under a pool as L reaches luma `hide`: a pool takes its lamp's colour, the
  // ambient's hue is left to the shadows and the two mix only in between. Then the tone curve (on the
  // brightest channel, a share channel by channel), then the grade: the result leaned toward the ramp's
  // colour at its brightness. Written at half strength. The bloom is the lamps' share alone through the
  // same curve, squared (so the glow gathers round the lamps rather than veiling every lit wall), at
  // full scale: bloom() lays it on at its wash.
  tonePass() {
    const lw = this.lw, lh = this.lh;
    const mi = this.mc.getImageData(0, 0, lw, lh).data, bi = this.bc.getImageData(0, 0, lw, lh).data, ai = this.adc.getImageData(0, 0, lw, lh).data;
    const od = this.outImg.data, gd = this.glowImg.data, td = this.tintImg.data, TN = LIGHT.tint, t0 = TN.from, tk = 1 / (TN.to - TN.from), tA = this.tintA * 255, TL = this.toneLut, G = this.gradeLut, K = this.gradeW, graded = this.gradeK, gs = 255 / LIGHT.grade.top;
    const n = lw * lh * 4, H = 255 * HALF, wt = LIGHT.tone.white, ht = 1 - wt, st = LIGHT.tone.store / 255, sa = 2 / 255, sh = LIGHT.tone.shoulder, hide = 1 / LIGHT.tone.hide;
    const tc = (c) => (c <= 1 ? c : 1 + (c - 1) / (1 + sh * (c - 1)));
    let bx0 = lw, bx1 = -1, by0 = lh, by1 = -1;   // the box the pools' hue covers
    for (let p = 0; p < n; p += 4) {
      const ar = ai[p], ag = ai[p + 1], ab = ai[p + 2];
      let r = (bi[p] + ar) * st, g = (bi[p + 1] + ag) * st, b = (bi[p + 2] + ab) * st;
      const ll = 0.299 * r + 0.587 * g + 0.114 * b;
      // the pool's hue (its brightest channel at full) and how much of the wall it recolours
      let ta = (ll - t0) * tk;
      if (ta > 0) {
        if (ta > 1) ta = 1;
        const mm = r > g ? (r > b ? r : b) : (g > b ? g : b), q = 255 / mm;
        td[p] = r * q; td[p + 1] = g * q; td[p + 2] = b * q; td[p + 3] = ta * ta * (3 - 2 * ta) * tA;
        const px = (p >> 2) % lw, py = ((p >> 2) / lw) | 0;
        if (px < bx0) bx0 = px; if (px > bx1) bx1 = px; if (py < by0) by0 = py; if (py > by1) by1 = py;
      } else td[p + 3] = 0;
      let u = 1 - ll * hide; if (u < 0) u = 0;
      u *= sa; r += mi[p] * u; g += mi[p + 1] * u; b += mi[p + 2] * u;
      // the brightest channel's curve scales all three (the light keeps its hue), blended with each channel's own
      const m = r > g ? (r > b ? r : b) : (g > b ? g : b);
      if (m > 1) {
        const k = tc(m) / m * ht;
        r = r * k + tc(r) * wt; g = g * k + tc(g) * wt; b = b * k + tc(b) * wt;
      }
      if (graded) {
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        let j = (l * gs) | 0; if (j > 255) j = 255;
        const w = K[j]; j *= 3;
        r += (l * G[j] - r) * w; g += (l * G[j + 1] - g) * w; b += (l * G[j + 2] - b) * w;
      }
      od[p] = r * H; od[p + 1] = g * H; od[p + 2] = b * H;
      const br = TL[ar], bg = TL[ag], bb = TL[ab];
      gd[p] = br * br * 63.75; gd[p + 1] = bg * bg * 63.75; gd[p + 2] = bb * bb * 63.75;
    }
    this.cc.putImageData(this.outImg, 0, 0); this.gc.putImageData(this.glowImg, 0, 0); this.tic.putImageData(this.tintImg, 0, 0);
    this.tintBox = bx1 < 0 ? null : [bx0 - 1, by0 - 1, bx1 + 2, by1 + 2];
  }

  // The pools' hue laid on a layer ('color': the light's hue and saturation, the layer's own value), so
  // the map then lights a wall the lamp's colour rather than only darkening what the lamp lacks.
  // (only over the box the pools cover: the blend is not a cheap one)
  tintOver(ctx, sx, sy, sw, sh, dw, dh) {
    const B = this.tintBox; if (!B) return;
    const x0 = Math.max(sx, B[0]), y0 = Math.max(sy, B[1]), x1 = Math.min(sx + sw, B[2]), y1 = Math.min(sy + sh, B[3]);
    if (x1 <= x0 || y1 <= y0) return;
    const kx = dw / sw, ky = dh / sh;
    ctx.globalCompositeOperation = 'color'; ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.tintCv, x0, y0, x1 - x0, y1 - y0, (x0 - sx) * kx, (y0 - sy) * ky, (x1 - x0) * kx, (y1 - y0) * ky);
  }

  // A soft peaked glow of a colour, 128 px across: alpha (1 - u)^2.
  bloomSprite(color) {
    const k = 'bloom' + color;
    let c = this.sprites.get(k);
    if (!c) {
      c = canvas(128, 128);
      const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64), [r, gg, b] = hexToRgb(color);
      for (let i = 0; i <= 12; i++) { const u = i / 12; g.addColorStop(u, `rgba(${r},${gg},${b},${((1 - u) ** 2).toFixed(3)})`); }
      x.fillStyle = g; x.fillRect(0, 0, 128, 128);
      this.sprites.set(k, c);
    }
    return c;
  }

  // The kit's bloom: the light gradients drawn again over the lit layers, here the lamps' own share of
  // this frame's map (tone-mapped and squared, so it gathers round the lamps), laid on by 'screen' at
  // wash, so it carries their colour onto any wall and keeps their shadows but cannot clip. Then a small
  // hot core on each warm flame. Over the back wall and props; the rock in front is drawn after, so it
  // stays dark, and the characters after that, so they are not washed out.
  bloom(ctx, lights, ox, oy) {
    const B = LIGHT.bloom;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'screen'; ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = Math.min(1, this.bloomK ?? B.wash);
    ctx.drawImage(this.glowCv, 0, 0, this.lw * this.div, this.lh * this.div);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = B.coreA;
    for (const l of lights) {
      if (!l.flame || !(l.i > 0) || !l.color || !isWarm(l.color)) continue;
      const x = l.x - ox, y = l.y - oy, R = B.core * Math.min(1.4, 0.6 + l.i * 0.2);
      if (x + R < 0 || y + R < 0 || x - R > this.w || y - R > this.h) continue;
      ctx.drawImage(this.bloomSprite(mixHex(l.color, '#ffffff', 0.35)), x - R, y - R, R * 2, R * 2);
    }
    ctx.restore();
  }

  // The back walls: what is on the main canvas so far is multiplied by the map and fogged at depth 1.0.
  applyBack(ctx) {
    const W = this.lw * this.div, H = this.lh * this.div;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true;
    this.tintOver(ctx, 0, 0, this.lw, this.lh, W, H);
    ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(this.col, 0, 0, W, H);
    // the map is at half strength: add the result to itself (cheaper than a second upscaled map)
    ctx.imageSmoothingEnabled = false; ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(ctx.canvas, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = this.fogScale * LIGHT.layer.back; ctx.drawImage(this.fog, 0, 0, W, H);
    ctx.restore();
  }

  // A layer drawn on its own canvas, inside a box of the screen: multiplied by the map, fogged by its
  // depth, laid over the scene.
  applyLayer(ctx, layer, depth, box) {
    const t = this.tc, s = this.s;
    let [x, y, w, h] = box || [0, 0, this.w, this.h];
    x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y)); w = Math.min(this.w - x, Math.ceil(w)); h = Math.min(this.h - y, Math.ceil(h));
    if (w <= 0 || h <= 0) return;
    const mx = x * s, my = y * s, mw = w * s, mh = h * s;
    t.globalCompositeOperation = 'source-over'; t.globalAlpha = 1; t.clearRect(0, 0, w, h);
    t.drawImage(layer, x, y, w, h, 0, 0, w, h);
    this.tintOver(t, mx, my, mw, mh, w, h);
    t.globalCompositeOperation = 'multiply'; t.drawImage(this.col, mx, my, mw, mh, 0, 0, w, h);
    t.imageSmoothingEnabled = false; t.globalCompositeOperation = 'lighter'; t.drawImage(this.tmp, 0, 0, w, h, 0, 0, w, h); t.imageSmoothingEnabled = true;
    t.globalCompositeOperation = 'destination-in'; t.drawImage(layer, x, y, w, h, 0, 0, w, h);
    if (depth > 0) { t.globalCompositeOperation = 'source-atop'; t.globalAlpha = this.fogScale * depth; t.drawImage(this.fog, mx, my, mw, mh, 0, 0, w, h); t.globalAlpha = 1; }
    t.globalCompositeOperation = 'source-over';
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.tmp, 0, 0, w, h, x, y, w, h);
    ctx.restore();
  }
}
