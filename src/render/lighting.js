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
// Colour, so that a warm lamp on a cool wall never turns it green (round 3):
//   - a light goes on the map as half white, half its tint, the tint capped at saturation 0.55 (lightColour):
//     two overlapping pools of different hue add warmth and brightness, not a third hue;
//   - the map is graded by the biome's 5-stop ramp (cool in the shadows, the lamps' colour in the pools; no
//     stop between hue 90 and 170 outside the Sump), and any green the sum still makes is taken back to grey;
//   - after the light, a hue pass ('color', at 0.92) gives the lit wall its colour: in the
//     shadows the ambient's and the ramp's, in a pool the lamps' (their chroma brought back from the half
//     white), mixed between as light mixes (round 4): the two chromas are summed by the lamps' share of the
//     light, so a pool's rim passes through a low-chroma grey, capped there at saturation 0.25, and never
//     through a rose or mauve that neither end has; the light map, the fog and the glow are greyed on that
//     rim too, so nothing laid over it brings the mauve back. The painted wall keeps its value and texture;
//     its own hue is mostly replaced;
//   - the walls are exposed by their measured albedo (exposure) and take only wallAmbient (0.55) of the
//     ambient, so the unlit wall keeps its texture at about 0.1-0.15 luma and a pool lifts it to 0.35-0.5.
//     A treasure room is graded warm only: a warm grey ambient and no ramp, so its chest never sits in a
//     pool's cool rim. The light reaches past 1 by a second, color-dodge map
//     (Cb / (1 - Cs), Cs = 1 - 1 / light), so nothing is doubled and a bright sky or wall never clips;
//   - a big lamp is a peaked pool (LIGHT.pool), the cliff glints only touch the walls (glintWall), the hero's
//     halo is a fill in the ambient's hue, a biome's accent is a small local glow (LIGHT.accent);
//   - shadows are soft (an 8-12 px penumbra) and partial: a platform or a one-way takes at most 45%
//     of a lamp's light, and only rock thick enough to divide spaces takes all of it.
//
// Accumulate, then tone-map. The lights are added up ('lighter') on small CPU canvases kept at a quarter
// of their value (so a sum up to 4 survives 8 bits): the lamps that bloom on one, the lights that do not
// (the hero's halo, the cliff and overhang glints) on another, and the ambient on a third. One pass over
// the (small) map then (tonePass):
//   - adds the lights, and the ambient where they are faint: it recedes as the lights reach luma 1, so a
//     pool is its lamp's colour and the ambient's hue is left to the shadows;
//   - tone-maps: linear up to 1 (the ambient and the shadows keep their calibrated value), then a
//     shoulder, c' = 1 + (c - 1) / (1 + 0.8 (c - 1)), that rolls toward 2.25. It runs on the brightest
//     channel (the light keeps its hue), 15% of it channel by channel (a hot light whitens a little).
//   - grades the light by the biome's ramp: where the map is dark it leans to the ramp's dark stop,
//     easing off in the brightest pools, so shadows, mids and pools of light sit in different hues; then
//     clears any green the sum of two hues made (outside the Sump);
//   - writes the hue pass (hue) and the bloom: the lamps' share alone, tone-mapped and squared, laid on by
//     'screen' (it cannot clip what it falls on);
//   - keeps the lamps' light alone for the rock in front (frontPass, once the rock is drawn: applyFront).
//
// The props' map is multiplied in at half strength (HALF), so a value up to 2 survives the 8-bit canvas, and
// the lit layer is doubled after the multiply; the back walls take theirs to 1 by multiply and past 1 by
// color-dodge. Out in the open the map is held at exactly 1 (the sky is not lit). The rock in front, its lips
// and the one-ways are lit in one pass over their own layer (applyFront): baked x (base + k x the lamps'
// light carried into the rock from the air beside it), with a 1-px highlight of the light's tint on every lit
// top edge. Characters are toon-lit (renderer, mobtone.js), and a light can be for them alone or reach the
// walls only in part (wall: 0 for an elite's red, which leaves a red pool at its feet; the hero's halo at
// heroWall).
// Every static light's mask is cut once and cached; only the hero's own light is cut each frame.
import { T, isSolidTile, isDrawnSolid, isOneWayTile, F_SECRET, F_BACK, F_DARK } from '../world/tiles.js';
import { hexToRgb, rgbToHex, mixHex, hash2 } from '../core/util.js';
import { makeRamp } from './background.js';

export const LIGHT = {
  decayStart: 0.5, decayPower: 1, depth: 0.4, depthPx: 110,
  layer: { back: 1.0, backProps: 0.76, props: 0.36 },
  ambientScale: 1.3, fogScale: 0.35, fogBack: 0.6,                  // [m] ambientScale median 1.3; fogScale median 0.5, 0-0.9
  entity: { r: 5 * T, i: 1 }, projectile: { r: 5 * T, i: 1.2 },
  deathFade: 0.97, oneWayDrop: 0.25, celDark: 0.33, fogDrift: 0.08,
  // calibration: the ambient (rgb x ambientScale) is brought to this brightness, low enough that the
  // back walls sit in shadow and every lamp throws a pool of light on them; a kit intensity gives gain x
  // itself to the map before the tone curve, past the knee on a lower slope (the kit runs 0.5 to 7: a
  // torch is 2, a candle 4, the boss altar 5, and summed at full slope two of them would flatten a room)
  ambientLuma: 0.33, gain: 0.95, knee: 1.5, kneeSlope: 0.4,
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
  bossAmbient: 0.22,
  // a boss's shadows (renderer): his silhouette at castA (by the strength of the light on him), only when the
  // light is to one side (the sine of its angle past `side`): squashed to `squash` of his height onto the
  // floor line and the foot of the wall, leaning `lean` from his feet and shifted `shift` px away from the
  // light, never thrown up the wall; a contact pool contactW x his width across and contactH px tall at
  // contactA, and a lip of it on the floor's edge
  bossShadow: { castA: 0.36, lean: 0.6, shift: 14, squash: 0.42, side: 0.3, contactW: 0.8, contactH: 9, contactA: 0.6, lip: 4, lipA: 0.45 },
  // the slag in a foundry's seams: a light every 2 cells of it (60 px, 1, pulsing 0.7-1 over 1.5 s), close to the
  // wall it is set in; at most max in view (minPx: the core pixels a cell needs to count)
  slag: { r: 60, i: 1, color: '#ff8a2a', depth: 0.9, decay: [0.2, 1.4], pulse: [0.7, 1], period: 1.5, max: 24, minPx: 4 },
  // an elite's red (the kit's 240 / 1.8) lights the characters; on the walls it is this pool at its feet (it
  // lights the floor's lip and the foot of the wall; on the lamps' map, so it carries its red into the hue)
  elitePool: { r: 4.5 * T, i: 1.3, dy: 16, decay: [0.15, 1.6] },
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
  bloom: { wash: 0.4, core: 12, coreA: 0.45 },
  // a biome's lightTint against this `a`: how much of the hue pass its walls take (less where the walls must
  // keep their own colour under the lamps: the Foundry's cold iron)
  tint: { a: 0.6 },
  // a light's colour on the map: its tint capped at `sat` (HSV) and `white` of it white, so pools of two hues
  // add up to warmth and brightness rather than a third hue (orange over cyan made green)
  colour: { sat: 0.55, white: 0.5 },
  // the hue pass after the light ('color', at `back` over the back walls, `props` over the props), laid at the
  // wall's expected luma (its measured albedo times the light): a lit wall takes the light's hue rather than
  // its painted hue times the lamp's. The hue is the ambient's where the ambient carries the light and
  // the lamps' where they do (their chroma times `lamp`, undoing the white they were mixed with), mixed
  // between at the lamps' share of the light `share` [from, to] as light mixes: the two chromas are summed,
  // never rotated, so a warm pool fades into a cold wall through a low-chroma grey and its brightness carries
  // the edge (round 4: keeping the saturation on the way made a pink-mauve ring round every pool). Where both
  // carry (the overlap, 4w(1 - w)) the summed chroma is capped at saturation `cap`, a hue in `rose` (deg)
  // that neither end has goes to grey, and the walls' light itself is taken `grey` of the way to grey. Outside the Sump the light may not take a hue in `band` (deg): there it
  // goes to grey, fully `soft` deg inside the band's edges.
  hue: { back: 0.92, props: 0.5, lamp: 2.8, amb: 1.8, share: [0.08, 0.75], cap: 0.25, rose: [280, 350], band: [90, 170], soft: 16, grey: 0.85 },
  // the back walls take this share of the ambient (round 4: so the walls recede into the dark and the lamps'
  // pools carve them); the props and the characters keep all of it
  wallAmbient: 0.55,
  // how much of a lamp's light cuts through the fog, as a share of its intensity: the fog thins as the light
  // grows rather than vanishing at the pool's rim (which left a dark ring round each pool, then a bright one)
  fogCut: 0.4,
  // the chroma a lamp gives the fog it lights (of the lamp's own, at the fog's luma)
  fogLit: 0.7,
  // The rock in front (the front terrain, its lips and the one-ways): lit at the props' depth by the light map,
  // baked x (base + k x the lamps' light), base 1 out in the open (daylight); the light that falls on the air
  // beside the rock carries into it, `decay` a light-map pixel (3 px), so a lip and a wall edge take a lamp's
  // light and rock deeper than about 2 cells keeps its baked value x base; the light's chroma goes on at
  // `chroma` of itself (its hue leads the rock's, gently). Every top edge in a lamp's light
  // takes a 1-px highlight of the light's tint (`edge` of it, the rest white... `edgeWhite`), at the light's
  // strength x `edgeK`, at most `edgeA`.
  front: { base: 0.74, k: 0.7, chroma: 0.55, decay: 0.87, edgeK: 0.55, edgeA: 0.8, edgeWhite: 0.4 },
  // the walls' exposure: the back wall's measured albedo (its mean luma before the light) is brought to
  // `target`, within [min, max], so a dark-painted wall still shows its texture in the ambient (about 0.1)
  exposure: { target: 0.22, min: 1, max: 2 },
  // Shadows: soft (a half-size mask smoothed back up, then scaled to the screen: an 8-12 px penumbra) and partial: a platform or a one-way
  // takes at most `max` of a lamp's light; rock `thick` cells deep or more (a wall between spaces) all of it.
  // One-ways cast only within `oneWay` of the light's radius, so a stack of shelves is no full-height slab.
  // A character takes `actor` of a light it is shadowed from (lightAt): no mob goes into a black shadow.
  shadow: { max: 0.45, thick: 2, oneWay: 0.6, actor: 0.85 },
  // the accent preset (the biomes' glowing fungus, coolant, crystals, spirit flames): a small local glow
  accent: { r: 70, i: 1.2, decay: [0, 2] },
  // a big lamp (radius `r` or more: lanterns, chandeliers, braziers) is a pool rather than a sheet: bright at
  // its heart, falling off from `decay` [start, power]; overlapping, they leave dark between them
  pool: { r: 150, decay: [0.25, 1.5] },
  // the cliff-edge and overhang glints light the walls at this share: a touch of the edge, not a pool
  glintWall: 0.35,
  // the boss altar's fire, at `i` of the prop's, a peaked pool (`decay`): the arena keeps its dark edges;
  // the arena's own lamps (turned down by the decor pass) at `lamp` of that again, so the altar and the
  // furnace mouths carry the room
  altar: { i: 0.55, decay: [0.1, 1.4], lamp: 0.5 },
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

// A light's colour as it goes on the map: its tint (saturation capped at colour.sat) mixed with white.
const tinted = new Map();
export function lightColour(hex) {
  if (typeof hex !== 'string' || hex[0] !== '#') return hex;
  let c = tinted.get(hex);
  if (c === undefined) {
    let [r, g, b] = hexToRgb(hex);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), S = LIGHT.colour.sat, W = LIGHT.colour.white;
    if (mx > 0 && (mx - mn) / mx > S) { const k = S * mx / (mx - mn); r = mx - (mx - r) * k; g = mx - (mx - g) * k; b = mx - (mx - b) * k; }
    c = rgbToHex(Math.round(r + (255 - r) * W), Math.round(g + (255 - g) * W), Math.round(b + (255 - b) * W));
    tinted.set(hex, c);
  }
  return c;
}
// hue (deg) and HSV saturation of a colour
export function hueSat(hex) {
  const [r, g, b] = hexToRgb(hex), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return [0, 0];
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / mx];
}

// The light's grading ramp: the biome's stops set on the luma line as makeRamp sets them, but blended as light
// blends. Between two stops whose hues sit more than `turn` deg apart (an indigo shadow and a candle gold) the
// first one's chroma fades out and the second's fades in, so the ramp passes through a grey of the right value
// instead of through the rose or mauve a straight RGB blend of blue and orange makes.
export function lightRamp(stops, turn = 70) {
  const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const base = makeRamp(stops), n = stops.length, pts = [];
  for (let i = 0; i < n; i++) { const j = Math.round(255 * i / (n - 1)) * 3; pts.push([base[j], base[j + 1], base[j + 2]]); }
  const hue = (c) => { const mx = Math.max(...c), mn = Math.min(...c), d = mx - mn; if (d < 6) return null; const h = mx === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4; return h * 60; };
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = (i / 255) * (n - 1), a = Math.min(n - 2, Math.floor(t)), f = t - a, A = pts[a], B = pts[a + 1];
    const ha = hue(A), hb = hue(B), dh = ha == null || hb == null ? 0 : Math.min(Math.abs(ha - hb), 360 - Math.abs(ha - hb));
    if (dh <= turn) { for (let c = 0; c < 3; c++) out[i * 3 + c] = A[c] + (B[c] - A[c]) * f; continue; }
    const la = lum(A), lb = lum(B), l = la + (lb - la) * f, ka = Math.max(0, 1 - 2 * f), kb = Math.max(0, 2 * f - 1);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = l + (A[c] - la) * ka * (l / Math.max(1, la)) + (B[c] - lb) * kb * (l / Math.max(1, lb));
  }
  return out;
}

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
// A face backed by rock shadow.thick cells deep is hard (a wall between two spaces: its shadow is total);
// a thinner one (a platform, a ledge) and every one-way is soft (its shadow takes at most shadow.max).
const BIN = 192;
export function shadowSegments(L) {
  const W = L.w, H = L.h, s = [], hard = [], D = LIGHT.shadow.thick;
  // only drawn walls cast (the kit's lighting tests the drawn bit)
  const rock = (x, y) => x < 0 || y < 0 || x >= W || y >= H || isDrawnSolid(L.tiles[y * W + x]) || !!(L.flags[y * W + x] & F_SECRET);
  const oneway = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !rock(x, y) && isOneWayTile(L.tiles[y * W + x]);
  // is the rock behind a face at (x, y) at least D cells deep, going (dx, dy) into it?
  const deep = (x, y, dx, dy) => { for (let k = 1; k < D; k++) if (!rock(x + dx * k, y + dy * k)) return false; return true; };
  const run = (n, test, emit) => { let a = -1; for (let i = 0; i <= n; i++) { const ok = i < n && test(i); if (ok && a < 0) a = i; if (!ok && a >= 0) { emit(a, i); a = -1; } } };
  // a run of faces, split where the rock behind it turns from deep to thin
  const faces2 = (n, face, thick, emit) => { for (const h of [1, 0]) run(n, (i) => face(i) && thick(i) === !!h, (a, b) => { emit(a, b); hard.push(h); }); };
  for (let y = 0; y < H; y++) {
    faces2(W, (x) => rock(x, y) && !rock(x, y - 1), (x) => deep(x, y, 0, 1), (a, b) => s.push(a * T, y * T, b * T, y * T, 0, -1));
    faces2(W, (x) => rock(x, y) && !rock(x, y + 1), (x) => deep(x, y, 0, -1), (a, b) => s.push(a * T, (y + 1) * T, b * T, (y + 1) * T, 0, 1));
    run(W, (x) => oneway(x, y), (a, b) => { s.push(a * T, (y + LIGHT.oneWayDrop) * T, b * T, (y + LIGHT.oneWayDrop) * T, 0, 0); hard.push(0); });
  }
  for (let x = 0; x < W; x++) {
    faces2(H, (y) => rock(x, y) && !rock(x - 1, y), (y) => deep(x, y, 1, 0), (a, b) => s.push(x * T, a * T, x * T, b * T, -1, 0));
    faces2(H, (y) => rock(x, y) && !rock(x + 1, y), (y) => deep(x, y, -1, 0), (a, b) => s.push((x + 1) * T, a * T, (x + 1) * T, b * T, 1, 0));
  }
  const segs = new Float32Array(s), bins = new Map(), n = segs.length / 6;
  for (let i = 0; i < n; i++) {
    const o = i * 6, bx0 = Math.floor(Math.min(segs[o], segs[o + 2]) / BIN), bx1 = Math.floor(Math.max(segs[o], segs[o + 2]) / BIN);
    const by0 = Math.floor(Math.min(segs[o + 1], segs[o + 3]) / BIN), by1 = Math.floor(Math.max(segs[o + 1], segs[o + 3]) / BIN);
    for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) { const k = bx + by * 4096; if (!bins.has(k)) bins.set(k, []); bins.get(k).push(i); }
  }
  return { segs, hard: Uint8Array.from(hard), bins, n, stamp: new Uint32Array(n), mark: 0 };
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
// shadows included: the renderer's toon bands use it. shade: the share of a light a shadowed point still
// takes (0 for the walls; the renderer's characters take LIGHT.shadow.actor, so no mob goes black in one).
export function lightAt(S, lights, px, py, ambient, shade = 0) {
  let sum = ambient, key = 0, kx = 0;
  for (const l of lights) {
    const d = Math.hypot(px - l.x, py - l.y); if (d >= l.r) continue;
    let v = l.i * LIGHT.gain * falloff(d, l.r) * (l.luma ?? 1); if (v < 0.04) continue;
    if (l.cast !== false && S && occluded(S, l.x, l.y, px, py)) { v *= shade; if (v < 0.04) continue; }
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
    this.col = canvas(this.lw, this.lh); this.cc = this.col.getContext('2d');      // the walls' light to 1 (multiply)
    this.dodge = canvas(this.lw, this.lh); this.dgc = this.dodge.getContext('2d'); // and past 1 (color-dodge: 1 - 1 / light)
    this.colP = canvas(this.lw, this.lh); this.pc = this.colP.getContext('2d');    // the props' colour, at half strength
    this.alpha = canvas(this.lw, this.lh); this.ac = this.alpha.getContext('2d');  // how lit, for the fog
    this.fog = canvas(this.lw, this.lh); this.fc = this.fog.getContext('2d');
    // the sums: the ambient (at half strength), the lamps that bloom and the lights that do not (at 1/store)
    [this.ambCv, this.mc] = readable(this.lw, this.lh);
    [this.add, this.adc] = readable(this.lw, this.lh);
    [this.base, this.bc] = readable(this.lw, this.lh);
    this.glowCv = canvas(this.lw, this.lh); this.gc = this.glowCv.getContext('2d');   // the bloom, written by the tone pass
    this.tintCv = canvas(this.lw, this.lh); this.tic = this.tintCv.getContext('2d');  // the pools' hue, likewise
    this.fogImg = this.fc.createImageData(this.lw, this.lh);
    this.outImg = this.cc.createImageData(this.lw, this.lh); this.glowImg = this.gc.createImageData(this.lw, this.lh); this.dodgeImg = this.dgc.createImageData(this.lw, this.lh);
    this.propImg = this.pc.createImageData(this.lw, this.lh); this.tintImg = this.tic.createImageData(this.lw, this.lh);
    // the rock in front: its light (at half strength) and its top edges' highlight colour, and the lamps' light
    // alone per map pixel (carried into the rock before either is written)
    this.frontCv = canvas(this.lw, this.lh); this.frc = this.frontCv.getContext('2d'); this.frontImg = this.frc.createImageData(this.lw, this.lh);
    this.edgeCv = canvas(this.lw, this.lh); this.edc = this.edgeCv.getContext('2d'); this.edgeImg = this.edc.createImageData(this.lw, this.lh);
    this.lampR = new Float32Array(this.lw * this.lh); this.lampG = new Float32Array(this.lw * this.lh); this.lampB = new Float32Array(this.lw * this.lh);
    this.rockM = new Uint8Array(this.lw * this.lh);
    for (const im of [this.outImg, this.glowImg, this.propImg, this.dodgeImg, this.frontImg]) for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255;
    for (let i = 3; i < this.tintImg.data.length; i += 4) this.tintImg.data[i] = Math.round(LIGHT.hue.back * 255);
    this.expo = 2; this.expoDone = false; this.ox = 0; this.oy = 0;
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
    { const a = Math.round(255 * LIGHT.hue.back * Math.min(1, this.tintA / LIGHT.tint.a)), d = this.tintImg.data; for (let i = 3; i < d.length; i += 4) d[i] = a; }
    this.guard = !v.green;                       // no green light, but where green is the biome's own (the Sump)
    this.expo = v.exposure || 2; this.expoDone = !!v.exposure; this.expoTries = 0;
    this.ramp = v.ramp ? makeRamp(v.ramp) : null;
    // the light's grade: the ramp (or the biome's own light ramp) as a tint of unit luma, kept at sat, and
    // how far a pixel of that brightness goes to it (lo in the dark, easing to hi in the brightest pools)
    {
      const lr = v.lightRamp ? lightRamp(v.lightRamp) : v.ramp ? lightRamp(v.ramp) : null, G = this.gradeLut, K = this.gradeW, sat = v.lightSat ?? LIGHT.grade.sat;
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
    const bk = (v.bossAmbient ?? LIGHT.bossAmbient) / this.ambientLuma, ab = a.map((c) => c * bk), bossRoom = new Set(), warmRoom = new Set();
    (L.rooms || []).forEach((r, i) => { if (r.kind === 'boss') bossRoom.add(i); if (r.role === 'treasure') warmRoom.add(i); });
    this.bossRooms = bossRoom; this.bossLuma = this.ambientLuma * bk;
    // a treasure room is graded warm only: its ambient a dim warm grey (the chest's gold, never a cool term
    // round it, so it does not sit in a pool's cool rim); the tone pass leaves its light off the ramp
    const wt = hexToRgb(mixHex(v.warm || p.torch || '#ffb060', '#8a8a8a', 0.55)).map((c) => c / 255), wl = 0.299 * wt[0] + 0.587 * wt[1] + 0.114 * wt[2];
    const aw = wt.map((c) => c * this.ambientLuma * 0.9 / wl);
    this.warmRooms = warmRoom; this.cellK = this.cellKinds(L);
    // One pixel a cell, at half strength: inside a back wall the biome's ambient, out in the open the
    // sky's (unlit). A second canvas holds only the open cells, laid back over the finished map, so no
    // lamp lights the sky.
    const W = L.w, H = L.h, c = canvas(W, H), x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data;
    const o2 = canvas(W, H), x2 = o2.getContext('2d'), img2 = x2.createImageData(W, H), d2 = img2.data;
    const o3 = canvas(W, H), x3 = o3.getContext('2d'), img3 = x3.createImageData(W, H), d3 = img3.data;
    const half = (k) => Math.min(255, Math.round(k * HALF * 255));
    const inside = (cx, cy) => cx >= 0 && cy >= 0 && cx < W && cy < H && !!(L.flags[cy * W + cx] & F_BACK);
    let open = 0;
    for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
      const i = cy * W + cx;
      let indoor = inside(cx, cy);
      if (isSolidTile(L.tiles[i])) for (let k = 0; k < 9 && !indoor; k++) indoor = inside(cx + (k % 3) - 1, cy + ((k / 3) | 0) - 1);
      const dark = L.flags[i] & F_DARK ? 0.6 : 1, o = i * 4;
      const A = bossRoom.size && L.roomAt && bossRoom.has(L.roomAt[i]) ? ab : warmRoom.size && L.roomAt && warmRoom.has(L.roomAt[i]) ? aw : a;
      for (let k = 0; k < 3; k++) d[o + k] = half(indoor ? A[k] * dark : this.outdoor);
      d[o + 3] = 255;
      if (!indoor) { for (let k = 0; k < 3; k++) { d2[o + k] = half(this.outdoor); d3[o + k] = Math.min(255, Math.round(this.outdoor * 255)); } d2[o + 3] = d3[o + 3] = 255; open++; }
    }
    x.putImageData(img, 0, 0); x2.putImageData(img2, 0, 0); x3.putImageData(img3, 0, 0);
    // (the props' map holds the sky at half strength, the walls' at full: no dodge there)
    this.amb = c; this.open = open ? o2 : null; this.openW = open ? o3 : null;
    this.fogTint = this.fogHex;
  }

  // Each cell of the level, for the rock in front's light: 1 drawn rock (a hidden pocket counts), 2 open air out
  // of doors (no back wall: daylight), 4 a warm-only room (the treasure room).
  cellKinds(L) {
    const W = L.w, H = L.h, k = new Uint8Array(W * H), wr = this.warmRooms;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, t = L.tiles[i];
      let v = isDrawnSolid(t) || (L.flags[i] & F_SECRET) ? 1 : (L.flags[i] & F_BACK ? 0 : 2);
      if (wr && wr.size && L.roomAt && wr.has(L.roomAt[i])) v |= 4;
      k[i] = v;
    }
    return k;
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
    const lc = l.map || l.color;
    let m = l.key !== undefined ? this.cache.get(l.key) : null;
    if (m && (Math.abs(m.x - l.x) > 6 || Math.abs(m.y - l.y) > 6 || m.color !== lc || m.r !== l.r)) m = null;
    if (!m) {
      m = { x: l.x, y: l.y, r: l.r, color: lc, mask: canvas(size, size), col: canvas(size, size) };
      const mx = m.mask.getContext('2d');
      mx.drawImage(this.sprite(z / l.r, '#ffffff', l.decay), 0, 0, size, size);
      this.cut(mx, l.x, l.y, l.r, l.x - l.r, l.y - l.r, size / (l.r * 2), size);
      const cx = m.col.getContext('2d');
      cx.drawImage(m.mask, 0, 0); cx.globalCompositeOperation = 'source-in'; cx.fillStyle = lc; cx.fillRect(0, 0, size, size);
      if (l.key !== undefined) { if (this.cache.size > 600) this.cache.clear(); this.cache.set(l.key, m); }
    }
    return m;
  }

  // Shadow polygons: each caster that faces the light, pushed out past the light's reach. They are drawn
  // on two scratch layers, the soft casters' and the hard ones', which are softened into a penumbra as they
  // are cut from the light's mask: the soft ones take shadow.max of the light, the hard ones all of it.
  // (A one-way casts only within shadow.oneWay of the light's radius.)
  cut(ctx, lx, ly, r, ox, oy, sc, size) {
    const S = this.S, list = segmentsNear(S, lx - r, ly - r, lx + r, ly + r, near);
    if (!list.length) return;
    const SH = this.shadowLayers(size), far = r * 3, reach1 = r * LIGHT.shadow.oneWay, any = [false, false];
    for (const i of list) {
      if (!faces(S, i, lx, ly)) continue;
      const o = i * 6, ax = S.segs[o], ay = S.segs[o + 1], bx = S.segs[o + 2], by = S.segs[o + 3];
      // nearest point of the caster within reach?
      const ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, ((lx - ax) * ex + (ly - ay) * ey) / (ex * ex + ey * ey || 1)));
      const dn = Math.hypot(ax + ex * t - lx, ay + ey * t - ly);
      if (dn >= r || (!S.segs[o + 4] && !S.segs[o + 5] && dn > reach1)) continue;
      const da = Math.hypot(ax - lx, ay - ly), db = Math.hypot(bx - lx, by - ly);
      if (da < 0.5 || db < 0.5) continue;
      const fax = lx + (ax - lx) * far / da, fay = ly + (ay - ly) * far / da, fbx = lx + (bx - lx) * far / db, fby = ly + (by - ly) * far / db;
      let mx = (fax + fbx) / 2 - lx, my = (fay + fby) / 2 - ly; const ml = Math.hypot(mx, my) || 1; mx = lx + mx / ml * far * 2; my = ly + my / ml * far * 2;
      const h = S.hard ? S.hard[i] : 1, c = SH[h].x;
      c.beginPath();
      c.moveTo((ax - ox) * sc, (ay - oy) * sc); c.lineTo((bx - ox) * sc, (by - oy) * sc);
      c.lineTo((fbx - ox) * sc, (fby - oy) * sc); c.lineTo((mx - ox) * sc, (my - oy) * sc); c.lineTo((fax - ox) * sc, (fay - oy) * sc);
      c.closePath(); c.fill();
      any[h] = true;
    }
    ctx.globalCompositeOperation = 'destination-out';
    for (const h of [0, 1]) {
      if (!any[h]) continue;
      ctx.globalAlpha = h ? 1 : LIGHT.shadow.max;
      // the penumbra: a half-size copy drawn back up smoothed (a canvas blur filter looks the same once the
      // map is scaled to the screen, and costs a frame budget's worth in software canvases)
      const q = SH[2], hw = Math.max(1, size >> 1);
      q.x.globalCompositeOperation = 'copy'; q.x.imageSmoothingEnabled = true; q.x.drawImage(SH[h].c, 0, 0, size, size, 0, 0, hw, hw);
      ctx.imageSmoothingEnabled = true; ctx.drawImage(q.c, 0, 0, hw, hw, 0, 0, size, size);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  // the scratch layers for cut(): soft, hard and a half-size one, cleared over size x size
  shadowLayers(size) {
    let L = this.shL;
    if (!L || L[0].c.width < size) {
      const n = Math.max(size, 96);
      L = this.shL = [0, 1, 2].map(() => { const c = canvas(n, n); return { c, x: c.getContext('2d') }; });
    }
    for (const q of L.slice(0, 2)) { q.x.globalCompositeOperation = 'source-over'; q.x.clearRect(0, 0, size + 2, size + 2); q.x.fillStyle = '#000'; }
    return L;
  }

  // Build this frame's maps. lights: { x, y, r, i, color, map?, depth?, cast?, key?, bloom?, wall? }
  // (map: the colour it goes on the map in, lightColour(color); color stays the lamp's own, for its flame)
  // (wall: how much of the light falls on the walls and props, 0 for a light that is the characters' alone)
  build(lights, ox, oy, flash, time) {
    if (this.L.version !== this.ver) { this.ver = this.L.version; this.S = shadowSegments(this.L); this.cache.clear(); this.cellK = this.cellKinds(this.L); }
    const cc = this.cc, pc = this.pc, ac = this.ac, s = this.s, lw = this.lw, lh = this.lh, Q = 1 / LIGHT.tone.store;
    this.ox = ox; this.oy = oy;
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
    adc.globalCompositeOperation = 'lighter'; bc.globalCompositeOperation = 'lighter'; ac.globalCompositeOperation = 'lighter'; mc.globalCompositeOperation = 'lighter';
    for (const l of lights) {
      const wk = l.wall ?? 1;
      if (!(wk > 0) || !(l.i > 0)) continue;
      const x0 = (l.x - l.r - ox) * s, y0 = (l.y - l.r - oy) * s, d = l.r * 2 * s;
      if (x0 > lw || y0 > lh || x0 + d < 0 || y0 + d < 0) continue;
      const z = zOffset(l.depth ?? LIGHT.depth);
      let mask, col;
      if (l.cast) { const m = this.masked(l, z); mask = m.mask; col = m.col; }
      else { mask = this.sprite(z / l.r, '#ffffff', l.decay); col = this.sprite(z / l.r, l.map || l.color, l.decay); }
      // (a fill light, the hero's halo, goes with the ambient: it lifts the room's own hue, it brings none)
      const e = knee(l.i) * LIGHT.gain * wk, dc = l.fill ? mc : l.bloom === false ? bc : adc;
      let v = e * Q * (l.fill ? LIGHT.tone.store * HALF : 1);
      while (v > 0.002) { dc.globalAlpha = Math.min(1, v); dc.drawImage(col, x0, y0, d, d); v -= 1; }
      ac.globalAlpha = Math.min(1, e * LIGHT.fogCut); ac.drawImage(mask, x0, y0, d, d);
    }
    adc.globalAlpha = 1; bc.globalAlpha = 1; mc.globalAlpha = 1; bc.globalCompositeOperation = 'source-over'; adc.globalCompositeOperation = 'source-over'; mc.globalCompositeOperation = 'source-over';
    this.tonePass();
    // the open sky is held at its own value: lamps light walls and props, not the sky behind them
    if (this.open) {
      const sx = ox / T, sy = oy / T, sw = this.w / T, sh = this.h / T;
      for (const [c, o] of [[cc, this.openW], [pc, this.open]]) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.imageSmoothingEnabled = true; c.drawImage(o, sx, sy, sw, sh, 0, 0, lw, lh); }
      for (const c of [this.tic, this.dgc]) { c.globalCompositeOperation = 'destination-out'; c.drawImage(this.open, sx, sy, sw, sh, 0, 0, lw, lh); c.globalCompositeOperation = 'source-over'; }
    }
    // a flash (lightning) is a flat wash over every lit layer, the sky included: the kit's depth -1
    if (flash > 0.01) for (const [c, k] of [[cc, 1], [this.dgc, 0.4], [pc, HALF]]) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(1, flash * k); c.fillStyle = '#c8d4ff'; c.fillRect(0, 0, lw, lh); }
    for (const c of [cc, pc, this.dgc]) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
    // lit areas cut through the fog, broken up by the drifting noise
    const N = this.noise.width, drift = time * 60 * LIGHT.fogDrift;
    const nx = -(((ox * s + drift) % N) + N) % N, ny = -(((oy * s + drift * 0.5) % N) + N) % N;
    if (!this.noisePat) this.noisePat = ac.createPattern(this.noise, 'repeat');
    // one fill over the whole map: destination-in clears whatever a draw does not cover
    ac.globalCompositeOperation = 'destination-in'; ac.globalAlpha = 1;
    ac.save(); ac.translate(nx, ny); ac.fillStyle = this.noisePat; ac.fillRect(-nx, -ny, lw, lh); ac.restore();
    ac.globalCompositeOperation = 'source-over';
    const fc = this.fc;
    fc.globalCompositeOperation = 'source-over'; fc.putImageData(this.fogImg, 0, 0);
    fc.globalCompositeOperation = 'destination-out'; fc.drawImage(this.alpha, 0, 0);
    fc.globalCompositeOperation = 'source-over';
  }

  // The tone pass, one walk over the map. The lights are summed (L), and the ambient (A) is added where
  // they are faint, fading out under a pool as L reaches luma `hide`: a pool takes its lamp's colour, the
  // ambient's hue is left to the shadows and the two mix only in between. Then the tone curve (on the
  // brightest channel, a share channel by channel), then the grade: the result leaned toward the ramp's
  // colour at its brightness (lightRamp: it crosses hue through grey), and any green it is left with (hue in
  // LIGHT.hue.band) taken to grey. Written for the walls at exposure, their ambient at LIGHT.wallAmbient (to 1
  // on the multiply map, past it on the dodge map), for the props at half strength; and the hue pass
  // (LIGHT.hue). The bloom is the lamps' share alone through the same curve, squared (so the glow gathers
  // round the lamps rather than veiling every lit wall), its tint brought back from the half white the lights
  // are mixed with; bloom() lays it on at its wash. Last, the rock in front (frontPass).
  tonePass() {
    const lw = this.lw, lh = this.lh;
    const mi = this.mc.getImageData(0, 0, lw, lh).data, bi = this.bc.getImageData(0, 0, lw, lh).data, ai = this.adc.getImageData(0, 0, lw, lh).data;
    const od = this.outImg.data, pd = this.propImg.data, gd = this.glowImg.data, td = this.tintImg.data, TL = this.toneLut, G = this.gradeLut, K = this.gradeW, graded = this.gradeK, gs = 255 / LIGHT.grade.top;
    const n = lw * lh * 4, E = this.expo, dd = this.dodgeImg.data, HP = 255 * HALF, HY = 255 * (this.albedo || 0.13) * this.expo, KA = LIGHT.hue.amb, KL = LIGHT.hue.lamp, w0 = LIGHT.hue.share[0], wk = 1 / (LIGHT.hue.share[1] - LIGHT.hue.share[0]), wt = LIGHT.tone.white, ht = 1 - wt, st = LIGHT.tone.store / 255, sa = 2 / 255, sh = LIGHT.tone.shoulder, hide = 1 / LIGHT.tone.hide;
    const guard = this.guard, h0 = LIGHT.hue.band[0], h1 = LIGHT.hue.band[1], hs = LIGHT.hue.soft, CAP = LIGHT.hue.cap, r0 = LIGHT.hue.rose[0], r1 = LIGHT.hue.rose[1], WC = 1 - LIGHT.wallAmbient, GREY = LIGHT.hue.grey;
    const LR = this.lampR, LG = this.lampG, LB = this.lampB, RK = this.rockMask();
    const fg = this.fogImg.data, [FR, FG, FB] = hexToRgb(this.fogTint), FY = 0.299 * FR + 0.587 * FG + 0.114 * FB;
    const tc = (c) => (c <= 1 ? c : 1 + (c - 1) / (1 + sh * (c - 1)));
    // the hue of a chroma (a colour less its grey), deg, or -1 for none
    const hueOf = (x, y, z) => { const mx = x > y ? (x > z ? x : z) : (y > z ? y : z), mn = x < y ? (x < z ? x : z) : (y < z ? y : z), d = mx - mn; if (d < 1e-3) return -1; const h = mx === x ? (y - z) / d : mx === y ? (z - x) / d + 2 : (x - y) / d + 4; return ((h * 60) + 360) % 360; };
    const inRose = (h) => h >= r0 && h <= r1;
    for (let p = 0, q = 0; p < n; p += 4, q++) {
      const ar = ai[p], ag = ai[p + 1], ab = ai[p + 2], rk = RK[q], warm = rk & 4;
      let r = (bi[p] + ar) * st, g = (bi[p + 1] + ag) * st, b = (bi[p + 2] + ab) * st;
      // the lamps' light alone, for the rock in front (frontPass)
      { const m0 = r > g ? (r > b ? r : b) : (g > b ? g : b), k0 = m0 > 1 ? tc(m0) / m0 : 1; LR[q] = r * k0; LG[q] = g * k0; LB[q] = b * k0; }
      // (the hue takes the lamps that bloom: the glints and pools off the bloom map add light, not hue)
      const ll = 0.299 * r + 0.587 * g + 0.114 * b, lr = ar * st, lg2 = ag * st, lb = ab * st, lp = 0.299 * lr + 0.587 * lg2 + 0.114 * lb, lo = ll - lp;
      let u = 1 - ll * hide; if (u < 0) u = 0;
      u *= sa; const Ar = mi[p] * u, Ag = mi[p + 1] * u, Ab = mi[p + 2] * u, la = 0.299 * Ar + 0.587 * Ag + 0.114 * Ab;
      r += Ar; g += Ag; b += Ab;
      // the brightest channel's curve scales all three (the light keeps its hue), blended with each channel's own
      const m = r > g ? (r > b ? r : b) : (g > b ? g : b);
      if (m > 1) {
        const k = tc(m) / m * ht;
        r = r * k + tc(r) * wt; g = g * k + tc(g) * wt; b = b * k + tc(b) * wt;
      }
      if (graded && !warm) {
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        let j = (l * gs) | 0; if (j > 255) j = 255;
        const w = K[j]; j *= 3;
        r += (l * G[j] - r) * w; g += (l * G[j + 1] - g) * w; b += (l * G[j + 2] - b) * w;
      }
      // no green: a hue of 60-180 deg needs green on top; inside the band it goes to grey, easing out past it
      if (guard && g > r && g > b) {
        const mn = r < b ? r : b, h = 120 + 60 * (b - r) / (g - mn);
        let k = h < h0 ? (h - h0 + hs) / hs : h > h1 ? (h1 + hs - h) / hs : 1;
        if (k > 0) { if (k > 1) k = 1; const y = 0.299 * r + 0.587 * g + 0.114 * b; r += (y - r) * k; g += (y - g) * k; b += (y - b) * k; }
      }
      // the lamps' share of the light (w, eased): the hue below mixes by it, and where both carry (ov) the walls'
      // light is taken toward grey, so a warm lamp and a cool ambient do not sum to mauve on the map
      const y = 0.299 * r + 0.587 * g + 0.114 * b, sh2 = lp / (lp + la + lo + 1e-4);
      let w = (sh2 - w0) * wk; w = w < 0 ? 0 : w > 1 ? 1 : w; w = w * w * (3 - 2 * w);
      const ov = 4 * w * (1 - w);
      // the fog's colour: its own where the ambient carries, the lamps' (at its luma) where they do, as lit haze
      // takes its light's colour, and taken toward grey on a pool's rim (a cool fog over a warm rim made it mauve)
      { const gk = ov * GREY, kf = lp > 1e-4 ? FY * LIGHT.fogLit / lp : 0;
        let fr = FY + (lr * kf - FY * LIGHT.fogLit), fgg = FY + (lg2 * kf - FY * LIGHT.fogLit), fb = FY + (lb * kf - FY * LIGHT.fogLit);
        fr = FR + (fr - FR) * w; fgg = FG + (fgg - FG) * w; fb = FB + (fb - FB) * w;
        fg[p] = fr + (FY - fr) * gk; fg[p + 1] = fgg + (FY - fgg) * gk; fg[p + 2] = fb + (FY - fb) * gk; fg[p + 3] = 255; }
      // the walls' light at exposure, their ambient turned down: to 1 on the multiply map, past it on the dodge map
      { const wa = E * (1 - WC * la / (ll + la + 1e-4)), gk = ov * GREY, gy = y * wa * gk, er = r * wa * (1 - gk) + gy, eg = g * wa * (1 - gk) + gy, eb = b * wa * (1 - gk) + gy;
        od[p] = er < 1 ? er * 255 : 255; od[p + 1] = eg < 1 ? eg * 255 : 255; od[p + 2] = eb < 1 ? eb * 255 : 255;
        dd[p] = er > 1 ? 255 - 255 / er : 0; dd[p + 1] = eg > 1 ? 255 - 255 / eg : 0; dd[p + 2] = eb > 1 ? 255 - 255 / eb : 0; }
      pd[p] = r * HP; pd[p + 1] = g * HP; pd[p + 2] = b * HP;
      // the hue: the ambient's chroma and the lamps' (each relative to its own luma), mixed by the lamps' share
      // of the light as light mixes (summed, so the edge of a pool goes through grey, never round the wheel);
      // laid at the wall's expected luma
      let cr = 0, cg = 0, cb = 0, ha = -1, hl = -1;
      if (la > 1e-4) {
        // (the ambient's own chroma half, the ramp's at this light's value half: the biome's colour script; in a
        // warm-only room the ambient's alone)
        let j = (y * gs) | 0; if (j > 255) j = 255; j *= 3;
        const kr = warm ? 0 : 0.5, k = KA * (1 - kr) / la, xr = Ar * k + KA * kr * G[j] - KA, xg = Ag * k + KA * kr * G[j + 1] - KA, xb = Ab * k + KA * kr * G[j + 2] - KA;
        cr = xr * (1 - w); cg = xg * (1 - w); cb = xb * (1 - w);
        if (w > 0 && w < 1) ha = hueOf(xr, xg, xb);
      }
      if (lp > 1e-4) {
        const k = KL / lp, xr = lr * k - KL, xg = lg2 * k - KL, xb = lb * k - KL;
        cr += xr * w; cg += xg * w; cb += xb * w;
        if (w > 0 && w < 1) hl = hueOf(xr, xg, xb);
      }
      // where both carry: the summed chroma capped, and no rose or mauve that neither end has
      if (w > 0 && w < 1) {
        const mx = cr > cg ? (cr > cb ? cr : cb) : (cg > cb ? cg : cb), mn = cr < cg ? (cr < cb ? cr : cb) : (cg < cb ? cg : cb);
        const S = (mx - mn) / (1 + mx), cap = CAP + (1 - ov) * (1 - CAP);
        if (S > cap) { const k = cap / Math.max(1e-4, (mx - mn) - cap * mx); cr *= k; cg *= k; cb *= k; }
        if (!(ha >= 0 && inRose(ha)) && !(hl >= 0 && inRose(hl))) {
          const h = hueOf(cr, cg, cb);
          if (h >= r0 - hs && h <= r1 + hs) { let k = h < r0 ? (h - r0 + hs) / hs : h > r1 ? (r1 + hs - h) / hs : 1; k = 1 - Math.min(1, k) * Math.min(1, ov * 2); cr *= k; cg *= k; cb *= k; }
        }
      }
      // no green: a hue of 90-170 deg (green on top) goes to grey, easing out past the band's edges
      if (guard && cg > cr && cg > cb) {
        const mn = cr < cb ? cr : cb, h = 120 + 60 * (cb - cr) / (cg - mn);
        let k = h < h0 ? (h - h0 + hs) / hs : h > h1 ? (h1 + hs - h) / hs : 1;
        if (k > 0) { if (k > 1) k = 1; k = 1 - k; cr *= k; cg *= k; cb *= k; }
      }
      const Y = y * HY;
      td[p] = (1 + cr) * Y; td[p + 1] = (1 + cg) * Y; td[p + 2] = (1 + cb) * Y;
      let br = TL[ar], bg = TL[ag], bb = TL[ab];
      br *= br; bg *= bg; bb *= bb;
      const bm = br > bg ? (br > bb ? br : bb) : (bg > bb ? bg : bb);
      // (by the lamps' share: no warm glow over the cool rim of a pool)
      const gw = 63.75 * w;
      gd[p] = (2 * br - bm) * gw; gd[p + 1] = (2 * bg - bm) * gw; gd[p + 2] = (2 * bb - bm) * gw;
    }
    this.cc.putImageData(this.outImg, 0, 0); this.pc.putImageData(this.propImg, 0, 0); this.gc.putImageData(this.glowImg, 0, 0); this.tic.putImageData(this.tintImg, 0, 0); this.dgc.putImageData(this.dodgeImg, 0, 0);
    this.frontDue = true;
  }

  // The map's pixels over the level's cells (cellKinds), this frame: 1 rock, 2 open air out of doors, 4 warm-only.
  rockMask() {
    const lw = this.lw, lh = this.lh, L = this.L, K = this.cellK, M = this.rockM, d = this.div, W = L.w, H = L.h;
    const cols = this.rmCols || (this.rmCols = new Int32Array(lw));
    for (let x = 0; x < lw; x++) { const cx = Math.floor((this.ox + (x + 0.5) * d) / T); cols[x] = cx < 0 || cx >= W ? -1 : cx; }
    for (let y = 0, q = 0; y < lh; y++) {
      const cy = Math.floor((this.oy + (y + 0.5) * d) / T), row = cy < 0 || cy >= H ? -1 : cy * W;
      for (let x = 0; x < lw; x++, q++) { const cx = cols[x]; M[q] = row < 0 || cx < 0 ? 1 : K[row + cx]; }
    }
    return M;
  }

  // The rock in front's light. The lamps' light on the air beside the rock is carried into it, falling off by
  // LIGHT.front.decay a map pixel (four sweeps, keeping the brightest), so a lip, a wall's edge and the face
  // of a platform take the light of the lamp they face and deep rock keeps none. Then: the rock's light (base
  // + k x that, at half strength, base 1 in the open), and its top edges' highlight (the light's tint, alpha by
  // its strength).
  frontPass(RK, A) {
    const lw = this.lw, lh = this.lh, LR = this.lampR, LG = this.lampG, LB = this.lampB, F = LIGHT.front, D = F.decay, n = lw * lh;
    // the rock: a solid cell, or drawn (a corner's fill, a bulge over the air); the light starts at none in it
    const M = this.frontM || (this.frontM = new Uint8Array(n));
    for (let q = 0; q < n; q++) { const k = (RK[q] & 1) || A[q] > 127 ? 1 : 0; M[q] = k; if (k) { LR[q] = 0; LG[q] = 0; LB[q] = 0; } }
    RK = M;
    // (each sweep a run of map pixels from a to e by step st: rows, then columns, each both ways)
    const sweep = (a, e, st) => {
      let cr = 0, cg = 0, cb = 0;
      for (let q = a; q !== e; q += st) {
        if (!RK[q]) { cr = LR[q]; cg = LG[q]; cb = LB[q]; continue; }
        cr *= D; cg *= D; cb *= D;
        if (cr > LR[q]) LR[q] = cr; else cr = LR[q];
        if (cg > LG[q]) LG[q] = cg; else cg = LG[q];
        if (cb > LB[q]) LB[q] = cb; else cb = LB[q];
      }
    };
    for (let y = 0; y < lh; y++) { const o = y * lw; sweep(o, o + lw, 1); sweep(o + lw - 1, o - 1, -1); }
    for (let x = 0; x < lw; x++) { sweep(x, x + lw * lh, lw); sweep(x + lw * (lh - 1), x - lw, -lw); }
    const fd = this.frontImg.data, ed = this.edgeImg.data, B = F.base, Kf = F.k, FC = F.chroma, EK = F.edgeK, EA = F.edgeA, EW = F.edgeWhite, OUT = this.rockM;
    for (let q = 0, p = 0; q < n; q++, p += 4) {
      let r = LR[q], g = LG[q], b = LB[q];
      const base = OUT[q] & 2 ? 1 : B, a = A[q];
      // (what is drawn thin over the air, away from the rock, a tuft or a root, takes the air's light by how much
      // of it is drawn: a lamp does not turn a wisp of grass into a bright blot, nor speckle a root's tips)
      if (!M[q] && a >= 24 && !(M[q - 1] || M[q + 1] || M[q - lw] || M[q + lw])) { const f = a / 255; r *= f; g *= f; b *= f; }
      // (the light's chroma at `chroma` of it: a lamp's tint on a coloured lip shifts its hue toward the lamp's,
      // it does not turn a violet moulding rose)
      const ly = 0.299 * r + 0.587 * g + 0.114 * b, fr = base + Kf * (ly + (r - ly) * FC), fg = base + Kf * (ly + (g - ly) * FC), fb = base + Kf * (ly + (b - ly) * FC);
      fd[p] = fr >= 2 ? 255 : fr * 127.5; fd[p + 1] = fg >= 2 ? 255 : fg * 127.5; fd[p + 2] = fb >= 2 ? 255 : fb * 127.5;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (l < 0.03) { ed[p + 3] = 0; continue; }
      const mx = r > g ? (r > b ? r : b) : (g > b ? g : b), k = (1 - EW) * 255 / mx, wv = EW * 255;
      ed[p] = r * k + wv; ed[p + 1] = g * k + wv; ed[p + 2] = b * k + wv;
      const ea = l * EK; ed[p + 3] = (ea > EA ? EA : ea) * 255;
    }
    this.frc.putImageData(this.frontImg, 0, 0); this.edc.putImageData(this.edgeImg, 0, 0);
  }

  // The rock in front (drawn on `layer`, a canvas the size of the screen), lit: multiplied by its light (at half
  // strength, then doubled), its top edges (each pixel with air above it) given the light's highlight, laid on.
  applyFront(ctx, layer) {
    const W = this.lw * this.div, H = this.lh * this.div, w = layer.width, h = layer.height;
    if (!this.ftCv || this.ftCv.width !== w || this.ftCv.height !== h) {
      this.ftCv = canvas(w, h); this.ftc = this.ftCv.getContext('2d');
      this.egCv = canvas(w, h); this.egc = this.egCv.getContext('2d');
    }
    const t = this.ftc, e = this.egc;
    if (this.frontDue) {
      // the drawn rock's cover at the map's size: shrunk on a canvas of its own first, so only that small one is
      // read back, and that every other frame (between, last frame's is moved with the view: it is the same rock)
      const lw = this.lw, lh = this.lh, d = this.div, n = lw * lh;
      if (!this.fsCv) { this.fsCv = canvas(lw, lh); this.fsc = this.fsCv.getContext('2d'); [this.frCv, this.frx] = readable(lw, lh); this.frA = new Uint8Array(n); this.frB = new Uint8Array(n); this.frN = 0; }
      let A = this.frA;
      const sx = Math.round((this.ox - this.frOx) / d), sy = Math.round((this.oy - this.frOy) / d);
      if ((this.frN++ & 1) === 0 || this.frL !== this.L || Math.abs(sx) > 4 || Math.abs(sy) > 4) {
        this.fsc.globalCompositeOperation = 'copy'; this.fsc.imageSmoothingEnabled = true; this.fsc.drawImage(layer, 0, 0, W, H, 0, 0, lw, lh);
        this.frx.globalCompositeOperation = 'copy'; this.frx.drawImage(this.fsCv, 0, 0);
        const px = this.frx.getImageData(0, 0, lw, lh).data;
        for (let q = 0; q < n; q++) A[q] = px[q * 4 + 3];
        this.frOx = this.ox; this.frOy = this.oy; this.frL = this.L;
      } else if (sx || sy) {
        const B = this.frB;
        for (let y = 0, q = 0; y < lh; y++) { const yy = y + sy; for (let x = 0; x < lw; x++, q++) { const xx = x + sx; B[q] = xx < 0 || yy < 0 || xx >= lw || yy >= lh ? 0 : A[yy * lw + xx]; } }
        this.frB = A; this.frA = A = B; this.frOx += sx * d; this.frOy += sy * d;
      }
      this.frontPass(this.rockM, A);
      this.frontDue = false;
    }
    t.globalAlpha = 1; t.imageSmoothingEnabled = false;
    t.globalCompositeOperation = 'copy'; t.drawImage(layer, 0, 0);
    t.imageSmoothingEnabled = true; t.globalCompositeOperation = 'multiply'; t.drawImage(this.frontCv, 0, 0, W, H);
    t.imageSmoothingEnabled = false; t.globalCompositeOperation = 'lighter'; t.drawImage(this.ftCv, 0, 0);
    // the top edges: the layer less itself one pixel lower, in the highlight's colour
    e.globalAlpha = 1; e.imageSmoothingEnabled = false;
    e.globalCompositeOperation = 'copy'; e.drawImage(layer, 0, 0);
    e.globalCompositeOperation = 'destination-out'; e.drawImage(layer, 0, 1);
    e.imageSmoothingEnabled = true; e.globalCompositeOperation = 'source-in'; e.drawImage(this.edgeCv, 0, 0, W, H);
    t.globalCompositeOperation = 'source-over'; t.drawImage(this.egCv, 0, 0);
    t.globalCompositeOperation = 'destination-in'; t.drawImage(layer, 0, 0);
    t.globalCompositeOperation = 'source-over';
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.drawImage(this.ftCv, 0, 0);
    ctx.restore();
  }

  // The walls' exposure, measured once a level: the mean luma of the back wall as painted (the frame so far,
  // shrunk to 80 x 45 and read back), over the cells of back wall in view. The walls are then exposed by
  // exposure.target / that, so the painted wall's own value does not decide how dark the room is.
  measure(ctx) {
    const W = 80, H = 45, L = this.L;
    if (!this.msc) { this.msc = canvas(W, H); this.msx = this.msc.getContext('2d', { willReadFrequently: true }); }
    const mx = this.msx; mx.globalCompositeOperation = 'copy'; mx.imageSmoothingEnabled = true; mx.imageSmoothingQuality = 'high';
    mx.drawImage(ctx.canvas, 0, 0, this.w, this.h, 0, 0, W, H);
    const d = mx.getImageData(0, 0, W, H).data, kx = this.w / W, ky = this.h / H;
    let n = 0, sum = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const cx = Math.floor((this.ox + (x + 0.5) * kx) / T), cy = Math.floor((this.oy + (y + 0.5) * ky) / T);
      if (cx < 0 || cy < 0 || cx >= L.w || cy >= L.h) continue;
      const i = cy * L.w + cx;
      if (!(L.flags[i] & F_BACK) || isSolidTile(L.tiles[i])) continue;
      const o = (y * W + x) * 4; sum += 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]; n++;
    }
    if (n >= 60 || ++this.expoTries > 90) {
      const X = LIGHT.exposure, rho = n ? sum / n / 255 : 0.14;
      this.albedo = rho; this.expo = Math.min(X.max, Math.max(X.min, X.target / Math.max(0.02, rho))); this.expoDone = true;
    }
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

  // The back walls: what is on the main canvas so far is multiplied by the walls' light to 1, dodged by the rest
  // of it, given the light's hue ('color', the hue pass) and fogged at depth 1.0.
  applyBack(ctx) {
    const W = this.lw * this.div, H = this.lh * this.div;
    if (!this.expoDone) this.measure(ctx);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(this.col, 0, 0, W, H);
    ctx.globalCompositeOperation = 'color-dodge'; ctx.drawImage(this.dodge, 0, 0, W, H);
    ctx.globalCompositeOperation = 'color'; ctx.drawImage(this.tintCv, 0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = this.fogScale * LIGHT.layer.back * LIGHT.fogBack; ctx.drawImage(this.fog, 0, 0, W, H);
    ctx.restore();
  }

  // A layer drawn on its own canvas, inside a box of the screen: multiplied by the props' map, given a little
  // of the light's hue, fogged by its depth, laid over the scene.
  applyLayer(ctx, layer, depth, box) {
    const t = this.tc, s = this.s;
    let [x, y, w, h] = box || [0, 0, this.w, this.h];
    x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y)); w = Math.min(this.w - x, Math.ceil(w)); h = Math.min(this.h - y, Math.ceil(h));
    if (w <= 0 || h <= 0) return;
    const mx = x * s, my = y * s, mw = w * s, mh = h * s;
    t.globalCompositeOperation = 'source-over'; t.globalAlpha = 1; t.clearRect(0, 0, w, h);
    t.drawImage(layer, x, y, w, h, 0, 0, w, h);
    t.globalCompositeOperation = 'multiply'; t.drawImage(this.colP, mx, my, mw, mh, 0, 0, w, h);
    t.imageSmoothingEnabled = false; t.globalCompositeOperation = 'lighter'; t.drawImage(this.tmp, 0, 0, w, h, 0, 0, w, h); t.imageSmoothingEnabled = true;
    t.globalCompositeOperation = 'color'; t.globalAlpha = LIGHT.hue.props / LIGHT.hue.back; t.drawImage(this.tintCv, mx, my, mw, mh, 0, 0, w, h); t.globalAlpha = 1;
    t.globalCompositeOperation = 'destination-in'; t.drawImage(layer, x, y, w, h, 0, 0, w, h);
    if (depth > 0) { t.globalCompositeOperation = 'source-atop'; t.globalAlpha = this.fogScale * depth; t.drawImage(this.fog, mx, my, mw, mh, 0, 0, w, h); t.globalAlpha = 1; }
    t.globalCompositeOperation = 'source-over';
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.tmp, 0, 0, w, h, x, y, w, h);
    ctx.restore();
  }
}
