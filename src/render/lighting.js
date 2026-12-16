// The kit's lighting [m]: a dark scene lit by point lights, with collision edges casting shadows.
//
//   light map   = ambient (rgb/255 x ambientScale) and the point lights, each intensity x falloff
//                 (here: the lamps screen together, then meet the ambient channel by channel, the greater)
//   falloff     = 1 out to decayStart (0.5) of the radius, then (1 - t)^decayPower (1) to the edge
//   depth       = a light sits (layerDepth - lightDepth) x 110 px in front of the layer it lights;
//                 lights default to depth 0.4, the back walls are 1.0, back props 0.76, props 0.36
//   shadows     = every collision edge that faces the light; one-ways cast from 0.25 cells down
//   fog         = layerDepth x fogScale x (1 - lightLuma x n), n a noise drifting at 0.08 px a tick
//
// The map is multiplied into each lit layer, and it runs past 1: it is kept at half strength (HALF) so
// a value up to 2 survives the 8-bit canvas, and the lit layer is doubled after the multiply. A lamp
// therefore lifts the wall it lights above its painted tone (and tints it), the ambient leaves the
// rest of the wall well below it, and where a caster cuts a lamp off the wall drops back to the ambient:
// the shadow reads. (At 1 the map was flat over half the screen: every pool of light saturated into
// the next one and into the hero's halo, and no shadow could show.) Out in the open the map is held at
// exactly 1 (the sky is not lit). Front walls stay unlit; characters are toon-lit (renderer).
// Every static light's mask is cut once and cached; only the hero's own light is cut each frame.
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
  // back walls sit in shadow and every lamp throws a pool of light on them; a kit intensity (past the
  // knee, see knee()) gives this share of itself to the map (a torch, 2, lights the wall to about 1.3x
  // its painted tone, a candle's small pool to 1.8x)
  ambientLuma: 0.21, gain: 0.75, knee: 1.5, kneeSlope: 0.35,
  // Shadows lean cool and lamps glow warm, the contrast the games this one learns from are lit by: the
  // ambient is pulled this far toward the biome's shadow hue (or a cool blue). The lamps' own map,
  // squared, is drawn again with 'lighter' at wash (the glow round each lamp, in its colour and cut by
  // its shadows), and each flame gets a small hot core.
  cool: { color: '#5d6f9e', k: 0.2 }, shadowK: 0.75,
  // the fog's colour: the grading ramp read this far up (its dark, cross-hue end)
  fogRamp: 0.3,
  bloom: { wash: 0.16, core: 12, coreA: 0.45 },
};
// the map is stored at this fraction of its value, so it can run to 1 / HALF
export const HALF = 0.5;
// The kit's intensities run 0.5 to 7, but a map that tops out at 2 has used its range by about 1.5: past
// that a lamp keeps its order (a candle is hotter than a torch, the boss altar hotter still) on a third of
// the slope, so the big ones light a room instead of blowing it out to one flat colour.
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

export class Lighting {
  constructor(w, h, div = 2) {
    this.w = w; this.h = h; this.div = div; this.s = 1 / div;
    this.lw = Math.ceil(w / div); this.lh = Math.ceil(h / div);
    this.col = canvas(this.lw, this.lh); this.cc = this.col.getContext('2d');      // colour, at half strength
    this.alpha = canvas(this.lw, this.lh); this.ac = this.alpha.getContext('2d');  // how lit, for the fog
    this.fog = canvas(this.lw, this.lh); this.fc = this.fog.getContext('2d');
    this.add = canvas(this.lw, this.lh); this.adc = this.add.getContext('2d');     // the lamps alone (map - ambient), for the bloom
    this.base = canvas(this.lw, this.lh); this.bc = this.base.getContext('2d');   // the ambient alone
    this.tmp = canvas(w, h); this.tc = this.tmp.getContext('2d');
    this.sprites = new Map();
    this.cache = new Map(); this.late = [];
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
    this.ramp = v.ramp ? makeRamp(v.ramp) : null;
    const rampAt = (k) => { const i = Math.round(k * 255) * 3, r = this.ramp; return '#' + [r[i], r[i + 1], r[i + 2]].map((c) => c.toString(16).padStart(2, '0')).join(''); };
    this.fogHex = v.fog || (this.ramp ? mixHex(rampAt(LIGHT.fogRamp), p.haze, 0.15) : mixHex(p.haze, p.deep, 0.55));
    this.toon = v.toon || mixHex(v.shadow || p.deep, '#000000', 0.25);
    // rgb/255 x ambientScale, then brought to the calibrated brightness (a biome may set its own)
    let a = hexToRgb(this.ambientHex).map((c) => c / 255 * this.ambientScale);
    const la = 0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2], want = v.ambientLuma ?? LIGHT.ambientLuma;
    a = a.map((c) => c * want / la);
    this.ambient = a; this.ambientLuma = 0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2];
    // One pixel a cell, at half strength: inside a back wall the biome's ambient, out in the open the
    // sky's (unlit). A second canvas holds only the open cells, laid back over the map once the lights
    // are in, so no lamp lights the sky.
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
      for (let k = 0; k < 3; k++) d[o + k] = half(indoor ? a[k] * dark : this.outdoor);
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
    return L.flags[cy * L.w + cx] & F_BACK ? this.ambientLuma : this.outdoor;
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

  // a white falloff disc, 128 px across, for a light sitting z/r in front of the wall
  sprite(zr, color = '#ffffff') {
    const zb = Math.round(Math.min(zr, 1) * 20), k = zb + color;
    let c = this.sprites.get(k);
    if (!c) {
      c = canvas(128, 128);
      const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64), z = zb / 20, [r, gg, b] = hexToRgb(color);
      for (let i = 0; i <= 16; i++) { const u = i / 16, a = falloff(Math.hypot(u, z), 1); g.addColorStop(u, `rgba(${r},${gg},${b},${a.toFixed(3)})`); }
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
      mx.drawImage(this.sprite(z / l.r), 0, 0, size, size);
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

  // Build this frame's maps. lights: { x, y, r, i, color, depth?, cast?, key? }
  build(lights, ox, oy, flash, time) {
    if (this.L.version !== this.ver) { this.ver = this.L.version; this.S = shadowSegments(this.L); this.cache.clear(); }
    const cc = this.cc, ac = this.ac, s = this.s, lw = this.lw, lh = this.lh;
    // the ambient under this view
    const bc = this.bc, a = this.ambient, hb = (k) => Math.min(255, k * HALF * 255) | 0;
    bc.globalCompositeOperation = 'source-over'; bc.globalAlpha = 1; bc.imageSmoothingEnabled = true;
    bc.fillStyle = `rgb(${hb(a[0])},${hb(a[1])},${hb(a[2])})`; bc.fillRect(0, 0, lw, lh);
    bc.drawImage(this.amb, ox / T, oy / T, this.w / T, this.h / T, 0, 0, lw, lh);
    cc.globalCompositeOperation = 'source-over'; cc.globalAlpha = 1; cc.imageSmoothingEnabled = true;
    cc.drawImage(this.base, 0, 0);
    ac.globalCompositeOperation = 'source-over'; ac.globalAlpha = 1; ac.clearRect(0, 0, lw, lh);
    // The lamps go on a map of their own, on black, and add up there by 'screen' (a + b - ab, at half
    // strength): one lamp gives what the kit says, overlapping pools roll off toward 2 instead of
    // flattening into one saturated sheet. That map then meets the ambient by 'lighten', channel by
    // channel the greater: in a pool the lamp's colour rules, and the ambient's hue (blue, teal) is left
    // to the shadows instead of mixing in and turning warm light pink and grey. The lamps' map is also
    // what the bloom draws again (with their shadows). The hero's halo goes in last, by 'lighten' too, so
    // it lifts the dark round the hero and adds nothing where a lamp already lights.
    const adc = this.adc;
    adc.globalCompositeOperation = 'source-over'; adc.globalAlpha = 1; adc.fillStyle = '#000'; adc.fillRect(0, 0, lw, lh);
    adc.globalCompositeOperation = 'screen'; ac.globalCompositeOperation = 'lighter';
    const late = this.late; late.length = 0;
    const one = (l, dc) => {
      const x0 = (l.x - l.r - ox) * s, y0 = (l.y - l.r - oy) * s, d = l.r * 2 * s;
      if (x0 > lw || y0 > lh || x0 + d < 0 || y0 + d < 0 || !(l.i > 0)) return;
      const z = zOffset(l.depth ?? LIGHT.depth);
      let mask, col;
      if (l.cast) { const m = this.masked(l, z); mask = m.mask; col = m.col; }
      else { mask = this.sprite(z / l.r); col = this.sprite(z / l.r, l.color); }
      const ie = knee(l.i);
      let v = ie * LIGHT.gain * HALF;
      while (v > 0.002) { dc.globalAlpha = Math.min(1, v); dc.drawImage(col, x0, y0, d, d); v -= 1; }
      ac.globalAlpha = Math.min(1, ie * LIGHT.gain); ac.drawImage(mask, x0, y0, d, d);
    };
    for (const l of lights) { if (l.bloom === false) late.push(l); else one(l, adc); }
    adc.globalAlpha = 1;
    cc.globalCompositeOperation = 'lighten'; cc.drawImage(this.add, 0, 0);
    // the open sky is held at its own value: lamps light walls and props, not the sky behind them
    const shut = () => { if (this.open) { cc.globalCompositeOperation = 'source-over'; cc.globalAlpha = 1; cc.drawImage(this.open, ox / T, oy / T, this.w / T, this.h / T, 0, 0, lw, lh); } };
    shut();
    // squared, so the glow gathers round the lamps instead of veiling every lit wall alike
    adc.globalCompositeOperation = 'multiply'; adc.drawImage(this.add, 0, 0);
    adc.globalCompositeOperation = 'source-over';
    if (late.length) { cc.globalCompositeOperation = 'lighten'; for (const l of late) one(l, cc); shut(); }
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

  // The kit's bloom: the light gradients drawn again with 'lighter' over the lit layers, here the lamps'
  // own share of this frame's map, so it carries their colour onto any wall (a warm lamp warms a blue
  // wall, which a multiply alone cannot do) and keeps their shadows. Then a small hot core on each warm
  // flame. Over the back wall and props; the rock in front is drawn after, so it stays dark, and the
  // characters after that, so they are not washed out.
  bloom(ctx, lights, ox, oy) {
    const B = LIGHT.bloom;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter'; ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = Math.min(1, (this.bloomK ?? B.wash) / (HALF * HALF));
    ctx.drawImage(this.add, 0, 0, this.lw * this.div, this.lh * this.div);
    ctx.globalAlpha = B.coreA;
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
    t.imageSmoothingEnabled = true;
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
