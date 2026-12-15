// The kit's lighting [m]: a dark scene lit by point lights, with collision edges casting shadows.
//
//   light map   = ambient (rgb/255 x ambientScale) + sum of point lights, each intensity x falloff
//   falloff     = 1 out to decayStart (0.5) of the radius, then (1 - t)^decayPower (1) to the edge
//   depth       = a light sits (layerDepth - lightDepth) x 110 px in front of the layer it lights;
//                 lights default to depth 0.4, the back walls are 1.0, back props 0.76, props 0.36
//   shadows     = every collision edge that faces the light; one-ways cast from 0.25 cells down
//   fog         = layerDepth x fogScale x (1 - lightLuma x n), n a noise drifting at 0.08 px a tick
//
// The map is multiplied into each lit layer. It tops out at 1: our painted layers are drawn already
// lit, so the lights bring the art back up to how it was painted rather than past it. Front walls
// stay unlit; characters are toon-lit (renderer).
// Every static light's mask is cut once and cached; only the hero's own light is cut each frame.
import { T, isSolidTile, isDrawnSolid, isOneWayTile, F_SECRET, F_BACK, F_DARK } from '../world/tiles.js';
import { hexToRgb, mixHex, hash2 } from '../core/util.js';

export const LIGHT = {
  decayStart: 0.5, decayPower: 1, depth: 0.4, depthPx: 110,
  layer: { back: 1.0, backProps: 0.76, props: 0.36 },
  ambientScale: 1.3, fogScale: 0.35,                  // [m] ambientScale median 1.3; fogScale median 0.5, 0-0.9
  entity: { r: 5 * T, i: 1 }, projectile: { r: 5 * T, i: 1.2 },
  deathFade: 0.97, oneWayDrop: 0.25, celDark: 0.33, fogDrift: 0.08,
  // calibration: the ambient (rgb x ambientScale) is brought to this brightness, low enough that the
  // back walls sit in shadow and every lamp throws a pool of light on them; a kit intensity adds this
  // share of itself to the map
  ambientLuma: 0.36, gain: 0.5,
  // Shadows lean cool and lamps glow warm past the painted brightness, the contrast the games this
  // one learns from are lit by: the ambient is pulled this far toward a cool blue, and each warm light
  // adds a soft peaked glow (alpha i x k, at most max, over bloom.r of its radius) and a hot core.
  cool: { color: '#5d6f9e', k: 0.2 },
  bloom: { k: 0.2, max: 0.42, r: 0.65, core: 18, coreA: 0.5 },
};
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
    this.ambientHex = mixHex(v.ambient || mixHex(p.haze, '#9a9a9a', 0.6), LIGHT.cool.color, LIGHT.cool.k);
    this.outdoor = v.outdoorAmbient ?? 1;
    this.fogHex = v.fog || mixHex(p.haze, p.deep, 0.55);
    this.toon = v.toon || mixHex(p.deep, '#000000', 0.25);
    // rgb/255 x ambientScale, then brought to the calibrated brightness (a biome may set its own)
    let a = hexToRgb(this.ambientHex).map((c) => c / 255 * this.ambientScale);
    const la = 0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2], want = v.ambientLuma ?? LIGHT.ambientLuma;
    a = a.map((c) => c * want / la);
    this.ambient = a; this.ambientLuma = 0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2];
    // one pixel a cell: inside a back wall the biome's ambient, out in the open the sky's (unlit)
    const W = L.w, H = L.h, c = canvas(W, H), x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data;
    const half = (k) => Math.min(255, Math.round(k * 255));
    const inside = (cx, cy) => cx >= 0 && cy >= 0 && cx < W && cy < H && !!(L.flags[cy * W + cx] & F_BACK);
    for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
      const i = cy * W + cx;
      let indoor = inside(cx, cy);
      if (isSolidTile(L.tiles[i])) for (let k = 0; k < 9 && !indoor; k++) indoor = inside(cx + (k % 3) - 1, cy + ((k / 3) | 0) - 1);
      const dark = L.flags[i] & F_DARK ? 0.6 : 1, o = i * 4;
      for (let k = 0; k < 3; k++) d[o + k] = half(indoor ? a[k] * dark : this.outdoor);
      d[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    this.amb = c;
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
    cc.globalCompositeOperation = 'source-over'; cc.globalAlpha = 1;
    const a = this.ambient; cc.fillStyle = `rgb(${Math.min(255, a[0] * 255) | 0},${Math.min(255, a[1] * 255) | 0},${Math.min(255, a[2] * 255) | 0})`;
    cc.fillRect(0, 0, lw, lh);
    cc.imageSmoothingEnabled = true;
    cc.drawImage(this.amb, ox / T, oy / T, this.w / T, this.h / T, 0, 0, lw, lh);
    ac.globalCompositeOperation = 'source-over'; ac.globalAlpha = 1; ac.clearRect(0, 0, lw, lh);
    cc.globalCompositeOperation = 'lighter'; ac.globalCompositeOperation = 'lighter';
    for (const l of lights) {
      const x0 = (l.x - l.r - ox) * s, y0 = (l.y - l.r - oy) * s, d = l.r * 2 * s;
      if (x0 > lw || y0 > lh || x0 + d < 0 || y0 + d < 0 || !(l.i > 0)) continue;
      const z = zOffset(l.depth ?? LIGHT.depth);
      let mask, col;
      if (l.cast) { const m = this.masked(l, z); mask = m.mask; col = m.col; }
      else { mask = this.sprite(z / l.r); col = this.sprite(z / l.r, l.color); }
      let v = l.i * LIGHT.gain;
      while (v > 0.002) { cc.globalAlpha = Math.min(1, v); cc.drawImage(col, x0, y0, d, d); v -= 1; }
      ac.globalAlpha = Math.min(1, l.i * LIGHT.gain); ac.drawImage(mask, x0, y0, d, d);
    }
    // a flash (lightning) is a flat wash over every lit layer: the kit's depth -1
    if (flash > 0.01) { cc.globalAlpha = Math.min(1, flash); cc.fillStyle = '#c8d4ff'; cc.fillRect(0, 0, lw, lh); }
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

  // Warm lamps glow past the painted brightness: a soft glow and a hot core of their colour added over
  // the back wall and props (the rock in front is drawn after, so it stays dark, and the characters
  // after that, so they are not washed out).
  // The wide glows go on a canvas at the light map's size and are added in one draw; the small cores
  // go straight on.
  bloom(ctx, lights, ox, oy) {
    const B = LIGHT.bloom, s = this.s;
    if (!this.bl) { this.bl = canvas(this.lw, this.lh); this.blc = this.bl.getContext('2d'); }
    const bc = this.blc, cores = [];
    bc.globalCompositeOperation = 'source-over'; bc.globalAlpha = 1; bc.clearRect(0, 0, this.lw, this.lh);
    bc.globalCompositeOperation = 'lighter';
    for (const l of lights) {
      if (!(l.i > 0) || !l.color || !isWarm(l.color)) continue;
      const R = l.r * B.r, x = l.x - ox, y = l.y - oy;
      if (x + R < 0 || y + R < 0 || x - R > this.w || y - R > this.h) continue;
      bc.globalAlpha = Math.min(B.max, l.i * B.k); bc.drawImage(this.bloomSprite(l.color), (x - R) * s, (y - R) * s, R * 2 * s, R * 2 * s);
      cores.push(x, y, l.color);
    }
    if (!cores.length) return;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter'; ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.bl, 0, 0, this.lw * this.div, this.lh * this.div);
    ctx.globalAlpha = B.coreA;
    for (let i = 0; i < cores.length; i += 3) ctx.drawImage(this.bloomSprite(mixHex(cores[i + 2], '#ffffff', 0.35)), cores[i] - B.core, cores[i + 1] - B.core, B.core * 2, B.core * 2);
    ctx.restore();
  }

  // The back walls: what is on the main canvas so far is multiplied by the map and fogged at depth 1.0.
  applyBack(ctx) {
    const W = this.lw * this.div, H = this.lh * this.div;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(this.col, 0, 0, W, H);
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
    t.globalCompositeOperation = 'destination-in'; t.drawImage(layer, x, y, w, h, 0, 0, w, h);
    if (depth > 0) { t.globalCompositeOperation = 'source-atop'; t.globalAlpha = this.fogScale * depth; t.drawImage(this.fog, mx, my, mw, mh, 0, 0, w, h); t.globalAlpha = 1; }
    t.globalCompositeOperation = 'source-over';
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.tmp, 0, 0, w, h, x, y, w, h);
    ctx.restore();
  }
}
