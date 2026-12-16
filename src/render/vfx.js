// Combat effects drawn as crisp pixel art: weapon smears (one shape per combo step, a palette per weapon,
// four short stages), thrusts, the star where a blow lands, spark streaks, dithered dust, the double jump's
// wings, rings and beams (row spans and pixel steps, never anti-aliased arcs), blood on the floor, the
// chunks a killed enemy bursts into, the status chips over health bars, and the red edge of taking a hit.
// Every shape is rasterized once into a small cached canvas, so a frame only blits.
import { clamp, mixHex } from '../core/util.js';
import { makeCanvas } from './art.js';

// ------------------------------------------------------------------ health bar and status chip geometry
// A mob's health bar (renderer.js draws it): x, y the top-left of its fill, w its width; the frame is one
// pixel outside. The status pips sit in a row on top of it, from the left. It floats clear of the head as
// drawn (a heavy is drawn well over its hitbox: drawH, set by its draw()): BAR_GAP clear pixels between the
// bottom of its frame and the top of the head (two more for an elite's ring), lifted by barDY when another
// bar would overlap it (layoutBars).
export const BAR_GAP = 6;
export function barBox(e) {
  const w = Math.round(clamp(e.w * 1.4, 18, 34)) + (e.elite ? 6 : 0);
  const y = Math.round(e.def && e.def.brain === 'ceiling' ? e.y + 6 : e.y - (e.drawH || e.h) - BAR_GAP - 5 - (e.elite ? 2 : 0) - (e.barDY || 0));
  return { x: Math.round(e.x - w / 2), y, w };
}
// Bars of different mobs never overlap: each frame the bars are placed from the lowest up, and one that
// would come within 8 px of a bar already placed (and overlaps it across) is lifted above it. The lift eases
// in so a bar does not jump between two places.
export function layoutBars(list) {
  const placed = [];
  list.sort((a, b) => (b.y - (b.drawH || b.h)) - (a.y - (a.drawH || a.h)));
  for (const e of list) {
    const want = e.barDY || 0;
    e.barDY = 0;
    const b = barBox(e);
    let lift = 0;
    for (let it = 0; it < 6; it++) {
      const y = b.y - lift;
      // frames 8 px apart at least: fill tops 13 px apart
      const hit = placed.find((r) => b.x - 2 < r.x1 && b.x + b.w + 2 > r.x0 && y > r.y - 13 && y < r.y + 13);
      if (!hit) break;
      lift = b.y - (hit.y - 13);
    }
    e.barDY = lift >= want ? lift : Math.max(lift, want - 2);
    placed.push({ x0: b.x - 1, x1: b.x + b.w + 1, y: b.y - e.barDY });
  }
}
export function pipCount(e) {
  const s = e.st;
  if (!s || !e.def || e.def.boss) return 0;
  return (s.burn > 0) + (s.bleed > 0) + (s.poison > 0) + (s.frost > 0 || s.frozen > 0) + (s.root > 0);
}
// The chip (11x11) sits a pixel above the bar's frame, centred, or just right of the pips when there are any.
export function chipBox(e) {
  const b = barBox(e), n = pipCount(e);
  let x = Math.round(e.x) - 5;
  if (n) x = Math.max(x, b.x + n * 6 + 1);
  return { x, y: b.y - 13, w: 11, h: 11 };
}

// ------------------------------------------------------------------ crisp primitives
// An elliptical ring w px thick as row spans (two fills a row): no anti-aliasing, no gaps.
export function pixRing(ctx, cx, cy, rx, ry, w = 1) {
  rx = Math.max(1, Math.round(rx)); ry = Math.max(1, Math.round(ry));
  const irx = rx - w, iry = ry - w;
  for (let dy = -ry; dy < ry; dy++) {
    const yc = dy + 0.5, xo = rx * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)));
    if (xo < 0.5) continue;
    const xi = irx > 0 && Math.abs(yc) < iry ? irx * Math.sqrt(1 - (yc / iry) * (yc / iry)) : 0;
    const o = Math.round(xo), i = Math.min(o - 1, Math.round(xi)), n = o - i;
    ctx.fillRect(cx + i, cy + dy, n, 1); ctx.fillRect(cx - o, cy + dy, n, 1);
  }
}
// A line w px thick drawn in whole-pixel steps along its long axis.
export function pixLine(ctx, x0, y0, x1, y1, w = 1) {
  const dx = x1 - x0, dy = y1 - y0, n = Math.max(1, Math.round(Math.max(Math.abs(dx), Math.abs(dy)))), t = Math.max(1, Math.round(w)), h = (t - 1) / 2;
  if (Math.abs(dx) >= Math.abs(dy)) for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + dx * i / n), Math.round(y0 + dy * i / n - h), 1, t);
  else for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + dx * i / n - h), Math.round(y0 + dy * i / n), t, 1);
}
// fx.rings: they grow from r to r1 and thin; the kill's shock ring is white, 2 px, 8 -> 40 px
export function drawRings(ctx, fx) {
  for (const r of fx.rings) {
    const k = clamp(1 - r.life / r.max, 0, 1), e = r.ease === 2 ? 1 - (1 - k) * (1 - k) : 1 - (1 - k) * (1 - k) * (1 - k);
    const rad = r.r + (r.r1 - r.r) * e, w = Math.max(1, Math.round(r.width * (1 - k * 0.5)));
    ctx.globalAlpha = k < 0.5 ? 1 : (1 - k) * 2; ctx.fillStyle = r.color;
    pixRing(ctx, Math.round(r.x), Math.round(r.y), rad, rad, w);
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ palettes
// core: the hot middle of the band, body: its colour, deep: the inner edge that frays into dither.
export const PAL = {
  sabre: { id: 'sabre', core: '#ffffff', body: '#6fe6ff', deep: '#2a7fc8' },
  steel: { id: 'steel', core: '#ffffff', body: '#b4dcff', deep: '#4a6ec0' },
  fangs: { id: 'fangs', core: '#fbf2ff', body: '#cfa4ff', deep: '#6a3ab8' },
  heavy: { id: 'heavy', core: '#ffd890', body: '#ff8a2a', deep: '#a8320e' },
  pike: { id: 'pike', core: '#ffffff', body: '#c8e6ff', deep: '#56789e' },
  needle: { id: 'needle', core: '#fffbe8', body: '#ffe29a', deep: '#a8803a' },
  lash: { id: 'lash', core: '#fff4e0', body: '#e8c8a0', deep: '#8a5a3a' },
  gold: { id: 'gold', core: '#fffbe0', body: '#ffd24a', deep: '#c8641a' },
  burn: { id: 'burn', core: '#fff0c0', body: '#ff9a3a', deep: '#c8301a' },
  frost: { id: 'frost', core: '#ffffff', body: '#a8ecff', deep: '#3a86e0' },
  bleed: { id: 'bleed', core: '#ffe4e4', body: '#ff5a64', deep: '#a0142e' },
  foeY: { id: 'foeY', core: '#fffbe8', body: '#ffe08a', deep: '#b07a24' },
  foeR: { id: 'foeR', core: '#fff0e8', body: '#ff7a5a', deep: '#a8261a' },
};
const palFor = new Map();
// a palette for any colour (enemy slashes pass a colour only)
export function paletteOf(color) {
  if (color && typeof color === 'object') return color;
  if (color === '#ffe9a8') return PAL.foeY;
  if (color === '#ff8a7a') return PAL.foeR;
  let p = palFor.get(color);
  if (!p) { p = { id: 'c' + color, core: mixHex(color, '#ffffff', 0.75), body: color, deep: mixHex(color, '#000000', 0.45) }; palFor.set(color, p); }
  return p;
}

// ------------------------------------------------------------------ crescents
// An elliptical band (radii rx, ry around the canvas centre) swept from angle a0 (the tail) to a1 (the head).
// Angles: 0 forward, negative up. The band is thin at the tail, thickest near the head and ends in a point.
// d is the depth into the band from the outer edge (0) to the inner edge (1); u runs tail (0) to head (1).
const STAGES = [
  { from: 0, th: 1, a: 1 },          // the full arc
  { from: 0.34, th: 0.62, a: 1 },    // thinner, the tail eaten away
  { from: 0.66, th: 0.4, a: 1 },     // the tip only
  { from: 0.84, th: 0.24, a: 0.6 },  // a last sliver
];
const crescents = new Map();
function rasterCrescent(g, pal, stage) {
  const key = g.key + '|' + pal.id + '|' + stage;
  let c = crescents.get(key);
  if (c) return c;
  const S = STAGES[stage], th = g.th * S.th, wing = g.profile === 'wing';
  const hw = Math.ceil(g.rx + 2), hh = Math.ceil(g.ry + 2), W = hw * 2, H = hh * 2;
  c = makeCanvas(W, H); c.cx = hw; c.cy = hh;
  const x = c.getContext('2d'), img = x.createImageData(W, H), D = img.data;
  const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const CORE = rgb(pal.core), BODY = rgb(pal.body), DEEP = rgb(pal.deep);
  const span = g.a1 - g.a0, A = Math.round(255 * S.a), AB = Math.round(A * 0.86);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const dx = px + 0.5 - hw, dy = py + 0.5 - hh;
    if (dy > g.clip) continue;
    const nx = dx / g.rx, ny = dy / g.ry, rho = Math.hypot(nx, ny);
    if (rho > 1 || rho < 0.2) continue;
    const ang = Math.atan2(ny, nx), u = (ang - g.a0) / span;
    if (u < S.from || u > 1) continue;
    const R = Math.hypot(g.rx * Math.cos(ang), g.ry * Math.sin(ang)), depth = (1 - rho) * R;
    // thickness along the sweep: smears grow toward the head and end in a point; wings start thick
    const prof = wing ? Math.pow(1 - u, 0.7) : u < 0.62 ? Math.pow(u / 0.62, 0.6) : u < 0.86 ? 1 : 1 - Math.pow((u - 0.86) / 0.14, 1.5);
    const t = Math.max(1, th * prof);
    if (depth > t) continue;
    const d = depth / t, checker = (px + py) & 1;
    let col;
    if (stage === 3) { if (d > 0.6) continue; col = CORE; }
    else if (depth < 1) col = BODY;                                   // a crisp coloured rim outside
    else if (d < 0.56) col = (u < 0.2 && !wing) ? BODY : CORE;        // the hot core (the tail cools)
    else if (d < 0.82) col = BODY;
    else { if (checker) continue; col = DEEP; }                       // the inner edge frays
    if (!wing && u < S.from + 0.1 && stage < 3 && checker) continue;  // the tail end dissolves
    const i = (py * W + px) * 4;
    D[i] = col[0]; D[i + 1] = col[1]; D[i + 2] = col[2]; D[i + 3] = col === CORE ? A : AB;   // the colour lets a little through
  }
  x.putImageData(img, 0, 0);
  crescents.set(key, c);
  return c;
}

// Geometry of a smear for a move, around the hero's weapon pivot, facing right, in pixels from his feet.
// sweep: a flat horizontal cut; rise: a cut that climbs; slam: an overhead blow down to the floor.
export function smearShape(m, grounded) {
  const reach = m.reach || 36, dir = Math.sign((m.a1 ?? 1) - (m.a0 ?? 0)) || 1;
  const heavy = !!m.heavy, big = !!(m.big || m.heavy);
  let s;
  if (big && dir > 0) {
    const rx = reach + (heavy ? 8 : 6), ry = rx * (heavy ? 0.84 : 0.8), py = -26;
    s = { kind: 'slam', px: 4, py, rx, ry, a0: -1.68, a1: 1.3, th: reach * (heavy ? 0.46 : 0.4), clip: grounded ? -py + 1 : 999 };
  } else if (dir < 0) {
    const rx = reach + 2, py = -26;
    s = { kind: 'rise', px: 0, py, rx, ry: rx * 0.9, a0: 1.2, a1: -1.35, th: reach * 0.36, clip: grounded ? -py + 1 : 999 };
  } else {
    const rx = reach + 8, py = -22;
    s = { kind: 'sweep', px: -4, py, rx, ry: Math.max(13, reach * 0.4), a0: -1.4, a1: 0.8, th: reach * 0.32, clip: 999 };
  }
  s.key = [s.kind, s.rx | 0, s.ry | 0, s.th | 0, s.clip | 0].join(',');
  return s;
}
// An enemy's arc: kept to the half in front of it, so it never wraps round its back.
function foeShape(sl) {
  const dir = Math.sign(sl.a1 - sl.a0) || 1, lim = (a) => clamp(a, -1.6, 1.25);
  const a0 = lim(dir > 0 ? Math.max(sl.a0, -1.5) : sl.a0), a1 = lim(sl.a1);
  const rx = Math.round(sl.r), ry = Math.round(sl.r * 0.7), th = Math.round(7 * (sl.wide || 1));
  return { kind: 'foe', px: 0, py: 0, rx, ry, a0, a1, th, clip: 999, key: ['foe', rx, ry, th, a0.toFixed(2), a1.toFixed(2)].join(',') };
}

// ------------------------------------------------------------------ thrusts
const thrusts = new Map();
function rasterThrust(len, w, pal, stage) {
  const key = len + ',' + w + '|' + pal.id + '|' + stage;
  let c = thrusts.get(key);
  if (c) return c;
  const S = STAGES[stage], W = len + 6, H = w * 2 + 9;
  c = makeCanvas(W, H); c.cy = (H >> 1);
  const x = c.getContext('2d'), x0 = Math.round(len * S.from);
  for (let i = x0; i < len; i++) {
    const u = i / len, hw = Math.max(0, Math.round(w * S.th * (u < 0.85 ? 0.55 + 0.45 * (u / 0.85) : 1 - (u - 0.85) / 0.15 * 0.9)));
    if (stage === 3) { x.globalAlpha = S.a; x.fillStyle = pal.core; x.fillRect(i, c.cy, 1, 1); continue; }
    x.globalAlpha = 1;
    if (hw > 1 && !((i + stage) & 1)) { x.fillStyle = pal.deep; x.fillRect(i, c.cy - hw - 1, 1, 1); x.fillRect(i, c.cy + hw + 1, 1, 1); }
    x.fillStyle = pal.body; x.fillRect(i, c.cy - hw, 1, hw * 2 + 1);
    if (u > 0.15) { x.fillStyle = pal.core; x.fillRect(i, c.cy - (hw > 2 ? 1 : 0), 1, hw > 2 ? 3 : 1); }
  }
  // the point
  x.globalAlpha = S.a; x.fillStyle = pal.core; x.fillRect(len, c.cy, 2, 1);
  if (stage < 2) for (const dy of [-w - 3, w + 3]) { x.globalAlpha = 0.7; x.fillStyle = pal.body; x.fillRect(Math.round(len * 0.35), c.cy + dy, Math.round(len * 0.45), 1); }
  thrusts.set(key, c);
  return c;
}

const stageOf = (k) => (k < 0.5 ? 0 : k < 0.7 ? 1 : k < 0.87 ? 2 : 3);
function blit(ctx, spr, x, y, f) {
  ctx.save(); ctx.translate(x, y); if (f < 0) ctx.scale(-1, 1);
  ctx.drawImage(spr, -spr.cx, -spr.cy); ctx.restore();
}

export function drawSlashes(ctx, fx) {
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  for (const s of fx.slashes) {
    const k = clamp(1 - s.life / s.max, 0, 1), f = s.facing || 1, st = stageOf(k);
    const bx = Math.round(s.follow ? s.follow.x : s.x), by = Math.round((s.follow ? s.follow.y : s.y) + (s.oy || 0));
    if (s.thrust) {
      const pal = paletteOf(s.color), len = Math.round(s.len), w = s.thin ? 2 : 3;
      const spr = rasterThrust(len, w, pal, st);
      ctx.save(); ctx.translate(bx + f * 6, by); if (f < 0) ctx.scale(-1, 1);
      ctx.drawImage(spr, 0, -spr.cy); ctx.restore();
      continue;
    }
    const g = s.geo || (s.geo = foeShape(s)), pal = paletteOf(s.pal || s.color);
    blit(ctx, rasterCrescent(g, pal, st), bx + f * g.px, by + g.py, f);
  }
}

// ------------------------------------------------------------------ the star where a blow lands
// a hard white star for a frame (a smaller one the next), a cut along the blade's path, a capped glow
const softDots = new Map();
function softDot(color) {
  let c = softDots.get(color);
  if (!c) {
    c = makeCanvas(32, 32); const x = c.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, color); gr.addColorStop(0.45, mixHex(color, '#000000', 0.5)); gr.addColorStop(1, '#000000');
    x.fillStyle = gr; x.fillRect(0, 0, 32, 32); softDots.set(color, c);
  }
  return c;
}
function star(ctx, x, y, L, w) {
  ctx.fillRect(x - L, y, L * 2 + 1, 1); ctx.fillRect(x, y - L, 1, L * 2 + 1);
  const i = Math.round(L * 0.4); ctx.fillRect(x - i, y - 1, i * 2 + 1, 3); ctx.fillRect(x - 1, y - i, 3, i * 2 + 1);
  if (w) { const d = Math.round(L * 0.42); for (let k = 1; k <= d; k++) { ctx.fillRect(x - k, y - k, 1, 1); ctx.fillRect(x + k, y - k, 1, 1); ctx.fillRect(x - k, y + k, 1, 1); ctx.fillRect(x + k, y + k, 1, 1); } }
}
export function drawImpacts(ctx, fx) {
  for (const im of fx.impacts) {
    const age = fx.frame - im.born - 1, s = im.size, x = Math.round(im.x), y = Math.round(im.y);
    if (age > 6) continue;
    // the glow: never more than 60%, gone in six frames, so both fighters stay readable
    const ga = 0.5 * (1 - age / 6);
    if (ga > 0) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = ga; const r = Math.round(12 * s); ctx.drawImage(softDot(im.color), x - r, y - r, r * 2, r * 2); }
    ctx.globalCompositeOperation = 'source-over';
    // the cut along the blade's path, two frames
    if (age < 3) {
      const len = (im.crit ? 22 : 16) * s * (age === 0 ? 1 : 0.7), c = Math.cos(im.ang), n = Math.sin(im.ang);
      ctx.globalAlpha = age === 2 ? 0.5 : 1; ctx.fillStyle = age === 0 ? '#ffffff' : im.color;
      pixLine(ctx, x - c * len, y - n * len, x + c * len, y + n * len, 1);
      if (age === 0) pixLine(ctx, x - c * len * 0.45, y - n * len * 0.45, x + c * len * 0.45, y + n * len * 0.45, 2);
    }
    // the star: 24 px for one frame (32 on a crit), half that the next
    if (age <= 1) {
      ctx.globalAlpha = 1; ctx.fillStyle = age === 0 ? '#ffffff' : im.color;
      star(ctx, x, y, Math.round((im.crit ? 16 : 12) * s * (age === 0 ? 1 : 0.5)), age === 0);
    }
  }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ particles
// squares, spark streaks along their velocity, one-pixel motes, coin glints, and dust puffs that swell
// and break up: a solid disc with a ragged rim, then torn into clumps of 2x2 px, then a few last clumps
// (an irregular scatter, never a regular checker, which reads as a transparency grid)
const puffs = new Map();
const clump = (x, y, r) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(r + 7, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function puffSprite(r, color, lv) {
  const key = r + color + lv;
  let c = puffs.get(key);
  if (!c) {
    const D = r * 2 + 1; c = makeCanvas(D, D); const x = c.getContext('2d'), lite = mixHex(color, '#ffffff', 0.35);
    for (let py = 0; py < D; py++) for (let px = 0; px < D; px++) {
      const dx = px - r, dy = py - r, d = Math.hypot(dx, dy);
      if (d > r + 0.3) continue;
      if (lv === 0 && d > r - 1 && r > 2 && clump(px, py, r) < 0.4) continue;
      if (lv === 1 && clump(px >> 1, py >> 1, r) < 0.45) continue;
      if (lv === 2 && clump(px >> 1, py >> 1, r) < 0.78) continue;
      x.fillStyle = (dx + dy < -r * 0.5) ? lite : color; x.fillRect(px, py, 1, 1);
    }
    puffs.set(key, c);
  }
  return c;
}
export function drawParts(ctx, fx, glow) {
  for (const q of fx.parts) {
    if (!!q.glow !== glow || q.delay > 0) continue;
    const k = clamp(q.life / q.max, 0, 1);
    if (q.streak) {
      // a streak: a bright head and a tail along the way it flies, 2-4 px
      const sp = Math.hypot(q.vx, q.vy) || 1, ux = q.vx / sp, uy = q.vy / sp, n = clamp(Math.round(sp / 90), 2, 4);
      ctx.globalAlpha = k > 0.35 ? 1 : k / 0.35;
      for (let i = n - 1; i >= 0; i--) { ctx.fillStyle = i === 0 ? q.head || '#ffffff' : q.color; ctx.fillRect(Math.round(q.x - ux * i), Math.round(q.y - uy * i), 1, 1); }
      continue;
    }
    if (q.puff) {
      const r = Math.max(1, Math.round(q.size + (q.grow || 0) * (1 - k)));
      ctx.globalAlpha = q.alpha ?? 0.55;
      ctx.drawImage(puffSprite(r, q.color, k > 0.62 ? 0 : k > 0.3 ? 1 : 2), Math.round(q.x) - r, Math.round(q.y) - r);
      continue;
    }
    if (q.twinkle) {
      // a cross of light that opens and closes again, white at its heart
      const arm = k > 0.75 ? 1 : k > 0.3 ? 2 : 1, x = Math.round(q.x), y = Math.round(q.y);
      ctx.globalAlpha = 1; ctx.fillStyle = q.color;
      ctx.fillRect(x - arm, y, arm * 2 + 1, 1); ctx.fillRect(x, y - arm, 1, arm * 2 + 1);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, 1, 1);
      continue;
    }
    if (q.mote) {
      // a single pixel; it blinks out rather than fading
      if (k < 0.3 && (fx.frame & 1)) continue;
      ctx.globalAlpha = 1; ctx.fillStyle = q.color; ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
      continue;
    }
    const sz = q.shrink ? q.size * (0.35 + 0.65 * k) : q.size;
    ctx.globalAlpha = glow ? 0.5 + 0.5 * k : q.shrink ? 1 : clamp(k * 3, 0, 1); ctx.fillStyle = q.color;
    const w = Math.max(1, Math.round(sz)), h = q.drop && Math.abs(q.vy) > 120 ? w + 1 : w;   // falling drops stretch
    ctx.fillRect(Math.round(q.x - w / 2), Math.round(q.y - h / 2), w, h);
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ the double jump's wings
// two wing-shaped puffs of air pushed down and out from the feet (arches, thick at the root, the tips
// bent down), three stages of two frames that spread and thin
const WING_STAGES = [
  { rx: 7, ry: 5, th: 4.2 },
  { rx: 11, ry: 6, th: 3.4 },
  { rx: 14, ry: 7, th: 2.2 },
];
const WING_PAL = { id: 'wing', core: '#ffffff', body: '#cfeef4', deep: '#7fb8c8' };
export function drawAirBursts(ctx, fx) {
  for (const b of fx.airs) {
    const age = fx.frame - b.born - 1, st = age >> 1;
    if (st < 0 || st > 2) continue;
    const W = WING_STAGES[st];
    const g = { kind: 'wing', profile: 'wing', rx: W.rx, ry: W.ry, a0: -2.75, a1: 0.45, th: W.th, clip: 999, key: 'wing' + st };
    const spr = rasterCrescent(g, WING_PAL, 0), ox = Math.round(W.rx * 0.92) + 1;
    ctx.globalAlpha = st === 2 ? 0.6 : 1;
    const x = Math.round(b.x), y = Math.round(b.y) + 2;
    blit(ctx, spr, x + ox, y, 1);
    blit(ctx, spr, x - ox, y, -1);
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ blood on the floor
export function drawDecals(ctx, fx, ox, oy, RW, RH) {
  for (const d of fx.decals) {
    const x = Math.round(d.x - ox), y = Math.round(d.y - oy);
    if (x < -8 || x > RW + 8 || y < -4 || y > RH + 4) continue;
    ctx.globalAlpha = clamp(d.life / 1.2, 0, 1) * 0.92;
    ctx.fillStyle = d.color; ctx.fillRect(x - (d.w >> 1), y - 1, d.w, 1);
    ctx.fillStyle = d.dark; ctx.fillRect(x - (d.w >> 1) + 1, y, Math.max(1, d.w - 2), 1);
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ a killed enemy, in pieces
// Each piece is cut from the burst's atlas with its own dark outline. For the first frame they show the hot
// copy (45% white); they spin with nearest-neighbour rotation, so they stay pixels; once a piece lies on the
// floor it fades out there over 0.4 s.
export function drawGibs(ctx, fx) {
  const sm = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
  for (const G of fx.gibs) {
    const src = fx.frame - G.born < 1 ? G.hot : G.cv;
    for (const c of G.chunks) {
      const a = c.rest ? 1 - c.restT / 0.4 : 1;
      if (a <= 0.02) continue;
      ctx.globalAlpha = a;
      ctx.save(); ctx.translate(Math.round(c.x), Math.round(c.y)); ctx.rotate(c.rot);
      ctx.drawImage(src, c.ax - 1, c.ay - 1, c.sw + 2, c.sh + 2, Math.round(-c.sw / 2) - 1, Math.round(-c.sh / 2) - 1, c.sw + 2, c.sh + 2);
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = sm;
}
// The gold flecks of a kill (fx.flecks), each carrying its share of the gold: a 3x3 coin of light (gold, deeper
// gold at the corners, a white pixel at its heart) with a 3-px trail behind it along its flight, and for its first
// two frames a 5-px cross that twinkles on it. Drawn solid, so it reads on a lit wall as well as in the dark, over a
// faint added halo.
export function drawFlecks(ctx, fx) {
  const op = ctx.globalCompositeOperation;
  for (const f of fx.flecks) {
    if (f.t < 0) continue;
    const x = Math.round(f.x), y = Math.round(f.y), sp = Math.hypot(f.vx, f.vy);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.3; ctx.fillStyle = '#ff9a2a';
    ctx.fillRect(x - 2, y - 1, 5, 3); ctx.fillRect(x - 1, y - 2, 3, 5);
    ctx.globalCompositeOperation = 'source-over';
    if (sp > 0.8) {
      const ux = f.vx / sp, uy = f.vy / sp;
      for (let k = 1; k <= 3; k++) { ctx.globalAlpha = 0.9 - k * 0.22; ctx.fillStyle = k === 1 ? '#ffd25a' : '#e8902a'; ctx.fillRect(Math.round(x - ux * (k + 1)), Math.round(y - uy * (k + 1)), 1, 1); }
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#e8902a'; ctx.fillRect(x - 1, y - 1, 3, 3);
    ctx.fillStyle = '#ffd25a'; ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3);
    if (f.age <= 2) { ctx.fillStyle = '#fff6d8'; ctx.fillRect(x - 2, y, 5, 1); ctx.fillRect(x, y - 2, 1, 5); }
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, 1, 1);
  }
  ctx.globalCompositeOperation = op; ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ status chips
// 7x7 icons: '#' the status colour, 'w' white, 'd' a dark detail
const ICONS = {
  shield: ['###d###', '###d###', '###d###', '#######', '.#####.', '..###..', '...#...'],
  broken: ['###.###', '####.##', '###.###', '##.####', '.##.##.', '..#.#..', '...#...'],
  daze: ['...#...', '...#...', '..#w#..', '##www##', '..#w#..', '...#...', '...#...'],
  breach: ['....##.', '...##..', '..##...', '.######', '...##..', '..##...', '.##....'],
  rage: ['...#...', '..##...', '..###.#', '.#####.', '##w####', '#######', '.#####.'],
  parry: ['w.....w', '.#...#.', '..#.#..', '...w...', '..#.#..', '##...##', '##...##'],
  dodge: ['#..#...', '.#..#..', '..#..#.', '...#..#', '..#..#.', '.#..#..', '#..#...'],
  empty: ['..###..', '.#...#.', '#...#.#', '#..#..#', '#.#...#', '.#...#.', '..###..'],
  heart: ['.##.##.', '#w#####', '#######', '#######', '.#####.', '..###..', '...#...'],
};
const chips = new Map();
function chipSprite(icon, color, hot) {
  const key = icon + color + (hot ? 'h' : '');
  let c = chips.get(key);
  if (!c) {
    c = makeCanvas(11, 11); const x = c.getContext('2d');
    // a dark plate with its corners cut, a border in a deep shade of the colour (white for the pop), the icon
    x.fillStyle = '#07090d'; x.fillRect(1, 0, 9, 11); x.fillRect(0, 1, 11, 9);
    x.fillStyle = hot ? '#ffffff' : mixHex(color, '#000000', 0.5); x.fillRect(2, 1, 7, 1); x.fillRect(2, 9, 7, 1); x.fillRect(1, 2, 1, 7); x.fillRect(9, 2, 1, 7);
    x.fillStyle = '#121822'; x.fillRect(2, 2, 7, 7);
    const rows = ICONS[icon] || ICONS.daze, lit = mixHex(color, '#ffffff', 0.45);
    for (let r = 0; r < 7; r++) for (let q = 0; q < 7; q++) {
      const ch = rows[r][q];
      if (ch === '.') continue;
      x.fillStyle = ch === 'w' || hot ? '#ffffff' : ch === 'd' ? mixHex(color, '#000000', 0.55) : r < 2 ? lit : color;
      x.fillRect(2 + q, 2 + r, 1, 1);
    }
    chips.set(key, c);
  }
  return c;
}
// The chips fx.text made of status words, just above each target's health bar: they pop up a pixel or
// two with a white border for two frames, and fade out in their last 0.15 s.
export function drawChips(ctx, fx) {
  for (const t of fx.texts) {
    if (t.lane !== 'chip' || (t.target && t.target.dead)) continue;
    const b = t.target ? chipBox(t.target) : { x: Math.round(t.x) - 5, y: Math.round(t.y) - 11 };
    const age = fx.frame - t.popF, lift = age < 2 ? 2 : age < 4 ? 1 : 0;
    ctx.globalAlpha = clamp(t.life / 0.15, 0, 1);
    ctx.drawImage(chipSprite(t.icon, t.color, age < 2), b.x, b.y - lift);
  }
  ctx.globalAlpha = 1;
}
export function heartChip() { return chipSprite('heart', '#ff5a5a', false); }

// ------------------------------------------------------------------ the edges of the view
// Taking a hit: a ring in #b0182a from 0.62 to 1.0 of the half-diagonal, alpha 0.35 fading to nothing
// over 0.3 s. Low on life (under 30%): a heartbeat in the outer 12% of the frame, 0.12 -> 0.22 at 1.1 Hz.
// A blow survived by the mercy rule: a few hard beats there instead. Drawn over the whole frame, last in the
// world and before the HUD, with no cut-outs: the HUD's frames simply draw on top of it.
let ringCv = null, bandCv = null, edgeCv = null;
function edgeArt(RW, RH) {
  if (ringCv && ringCv.width === RW && ringCv.height === RH) return;
  ringCv = makeCanvas(RW, RH);
  const x = ringCv.getContext('2d'), hd = Math.hypot(RW / 2, RH / 2), gr = x.createRadialGradient(RW / 2, RH / 2, hd * 0.62, RW / 2, RH / 2, hd);
  gr.addColorStop(0, 'rgba(176,24,42,0)'); gr.addColorStop(1, 'rgba(176,24,42,1)');
  x.fillStyle = gr; x.fillRect(0, 0, RW, RH);
  bandCv = makeCanvas(RW, RH);
  const b = bandCv.getContext('2d'), img = b.createImageData(RW, RH), D = img.data, bw = RW * 0.12, bh = RH * 0.12;
  for (let y = 0; y < RH; y++) for (let q = 0; q < RW; q++) {
    const m = Math.min(Math.min(q, RW - 1 - q) / bw, Math.min(y, RH - 1 - y) / bh);
    if (m >= 1) continue;
    const i = (y * RW + q) * 4; D[i] = 176; D[i + 1] = 24; D[i + 2] = 42; D[i + 3] = Math.round(255 * (1 - m) * (1 - m));
  }
  b.putImageData(img, 0, 0);
  edgeCv = makeCanvas(RW, RH);
}
// a heartbeat: lub (full) and dub (60%) within each beat; ph in 0..1
function thump(ph) { const bump = (c, w) => Math.exp(-(((ph - c) / w) ** 2)); return Math.max(bump(0.06, 0.05), 0.6 * bump(0.26, 0.05), bump(1.06, 0.05)); }
export function drawEdges(ctx, g, RW, RH) {
  const fx = g.fx, p = g.player;
  const hurtA = 0.35 * clamp(fx.hurt, 0, 1);
  let beatA = 0;
  if (p && !p.dead && (g.state === 'play' || g.state === 'dying') && p.hp / p.maxHp < 0.3) beatA = 0.12 + 0.1 * thump((g.realTime * 1.1) % 1);
  const sa = fx.sparedAge;
  if (sa >= 0 && sa < 1.6) beatA = Math.max(beatA, (0.12 + 0.2 * thump((sa * 2) % 1)) * (1 - sa / 1.6));
  if (hurtA < 0.004 && beatA < 0.004) return;
  edgeArt(RW, RH);
  const x = edgeCv.getContext('2d');
  x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.clearRect(0, 0, RW, RH);
  if (hurtA >= 0.004) { x.globalAlpha = hurtA; x.drawImage(ringCv, 0, 0); }
  if (beatA >= 0.004) { x.globalAlpha = beatA; x.drawImage(bandCv, 0, 0); }
  x.globalAlpha = 1;
  ctx.globalAlpha = 1; ctx.drawImage(edgeCv, 0, 0);
}
