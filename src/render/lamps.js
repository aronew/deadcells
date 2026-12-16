// The lamps the light presets stand for, drawn as small pixel sprites in code: a flame that licks and
// leans, braziers, torches on posts and in hanging cressets, candles (a dish, a candelabrum, a wall
// bracket, a chandelier) and the biomes' accent lights (glowing fungus, coolant tanks, crystals, a pale
// spirit flame). Each draw takes the floor or fixing point and returns where its flame burns, so the
// prop's light sits on the flame. Everything is drawn on whole pixels of the 640 x 360 buffer.
import { mixHex, TAU } from '../core/util.js';
import { sprite, art } from './art.js';

const IRON = '#15110e', IRON_HI = '#3a2e26', WOOD = '#2a1a10', WAX = '#d8ccb0', WAX_LO = '#9a8c70';

// a flame's three tones from one colour: a white-hot core, the colour, a deep red edge
const tones = new Map();
export function flameTones(color) {
  let t = tones.get(color);
  if (!t) { t = { hot: mixHex(color, '#ffffff', 0.72), mid: color, edge: mixHex(color, '#a0200a', 0.55) }; tones.set(color, t); }
  return t;
}

// A flame standing on (x, y): h pixels tall, w across at its widest, swaying with time. Rows are drawn
// bottom up; each row is narrower toward the tip and leans more, so the tip licks.
export function flame(ctx, x, y, h, w, t, seed, color) {
  const C = flameTones(color);
  const hh = Math.max(2, Math.round(h + Math.sin(t * 17 + seed) * 0.8 + Math.sin(t * 29 + seed * 2) * 0.6));
  for (let r = 0; r < hh; r++) {
    // a teardrop: rounded at the foot, widest a fifth of the way up, drawn out to a point
    const u = (r + 0.5) / hh, half = Math.max(0.5, (w / 2) * Math.sqrt(1 - u) * Math.min(1, 0.6 + u * 2));
    const lean = Math.sin(t * 11 + seed + r * 0.55) * u * u * 1.6;
    const cx = x + lean, yy = y - 1 - r, a = Math.round(cx - half), b = Math.round(cx + half);
    ctx.fillStyle = C.edge; ctx.fillRect(a, yy, Math.max(1, b - a), 1);
    if (b - a >= 3) { ctx.fillStyle = C.mid; ctx.fillRect(a + 1, yy, b - a - 2, 1); }
    if (u < 0.6 && b - a >= 3) { ctx.fillStyle = C.hot; const k = Math.max(1, Math.round((b - a - 2) * 0.5)); ctx.fillRect(Math.round(cx - k / 2), yy, k, 1); }
  }
  return { x, y: y - hh * 0.45 };
}

// a soft halo of a colour (drawn on the lamp itself, under the light map's own pool)
function halo(ctx, x, y, r, color, a) { ctx.globalAlpha = a; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }

// A brazier on the floor at (x, y): an iron bowl on three legs, embers in it and three tongues of fire.
export function brazier(ctx, x, y, t, seed, color, big = 1) {
  x = Math.round(x); y = Math.round(y);
  const C = flameTones(color), top = y - Math.round(13 * big), bw = Math.round(7 * big);
  ctx.fillStyle = IRON;
  ctx.fillRect(x - bw + 1, y - 1, 3, 1); ctx.fillRect(x + bw - 3, y - 1, 3, 1);           // feet
  ctx.fillRect(x - bw + 2, top + 3, 1, y - top - 3); ctx.fillRect(x + bw - 3, top + 3, 1, y - top - 3); ctx.fillRect(x, top + 4, 1, y - top - 5);
  ctx.fillRect(x - bw + 2, y - 5, bw * 2 - 4, 1);                                          // the ring tying the legs
  ctx.fillRect(x - bw, top, bw * 2 + 1, 3); ctx.fillRect(x - bw + 1, top + 3, bw * 2 - 1, 1); ctx.fillRect(x - bw + 2, top + 4, bw * 2 - 3, 1);
  // the rim catches its own fire
  ctx.fillStyle = mixHex(IRON_HI, color, 0.35); ctx.fillRect(x - bw, top, bw * 2 + 1, 1);
  // embers
  for (let i = -bw + 1; i < bw; i++) { const k = Math.sin(t * 6 + i * 1.7 + seed) > 0.2; ctx.fillStyle = k ? C.hot : C.edge; ctx.fillRect(x + i, top - 1, 1, 1); }
  halo(ctx, x, top - 4, 7 * big, C.mid, 0.12);
  const f = flame(ctx, x, top - 1, 10 * big, 6 * big, t, seed, color);
  flame(ctx, x - Math.round(3 * big), top - 1, 6 * big, 4, t * 1.13, seed + 2.1, color);
  flame(ctx, x + Math.round(3 * big), top - 1, 7 * big, 4, t * 0.91, seed + 4.3, color);
  return f;
}

// A torch on a pole from the floor (y) up to h pixels: a wooden staff, an iron collar, a pitch-soaked head.
export function torchPost(ctx, x, y, h, t, seed, color) {
  x = Math.round(x); y = Math.round(y);
  const head = y - h;
  ctx.fillStyle = WOOD; ctx.fillRect(x - 1, head + 4, 2, h - 4);
  ctx.fillStyle = IRON; ctx.fillRect(x - 3, y - 1, 6, 1); ctx.fillRect(x - 2, head + 5, 4, 2);
  return torchHead(ctx, x, head, t, seed, color);
}
function torchHead(ctx, x, head, t, seed, color) {
  ctx.fillStyle = '#3a2414'; ctx.fillRect(x - 2, head, 4, 5);
  ctx.fillStyle = mixHex('#3a2414', color, 0.45); ctx.fillRect(x - 2, head, 4, 1); ctx.fillRect(x - 2, head + 2, 1, 1);
  halo(ctx, x, head - 4, 6, flameTones(color).mid, 0.14);
  return flame(ctx, x, head, 8, 5, t, seed, color);
}
// A torch in a bracket on a wall face at wx (side: which way the wall is), its head at y.
export function wallTorch(ctx, wx, y, side, t, seed, color) {
  const x = Math.round(wx - side * 7), yy = Math.round(y);
  ctx.fillStyle = IRON;
  ctx.fillRect(Math.min(x, Math.round(wx)) , yy + 6, Math.abs(Math.round(wx) - x), 1);          // the arm
  ctx.fillRect(Math.round(wx) - (side > 0 ? 2 : 0), yy + 3, 2, 7);                                // the wall plate
  ctx.fillStyle = WOOD; ctx.fillRect(x - 1, yy + 4, 2, 6);
  ctx.fillStyle = IRON; ctx.fillRect(x - 2, yy + 5, 4, 2);
  return torchHead(ctx, x, yy, t, seed, color);
}
// A torch in a sconce on the back wall, its head at (x, y): an iron plate, a cup, the torch leaning out.
export function sconce(ctx, x, y, t, seed, color) {
  x = Math.round(x); const yy = Math.round(y);
  ctx.fillStyle = IRON; ctx.fillRect(x - 3, yy + 7, 6, 9); ctx.fillRect(x - 2, yy + 16, 4, 1);         // the plate
  ctx.fillStyle = IRON_HI; ctx.fillRect(x - 3, yy + 7, 6, 1); ctx.fillRect(x - 1, yy + 10, 2, 2);         // its rivet and lip
  ctx.fillStyle = WOOD; ctx.fillRect(x - 1, yy + 4, 2, 8);
  ctx.fillStyle = IRON; ctx.fillRect(x - 3, yy + 8, 6, 2);                                               // the cup
  return torchHead(ctx, x, yy, t, seed, color);
}
// A cresset: an iron fire basket hung on a chain from a fixing point (x, top), its basket at y.
export function cresset(ctx, x, top, y, t, seed, color, swing = 0) {
  x = Math.round(x); y = Math.round(y);
  ctx.save(); ctx.translate(x, top); ctx.rotate(swing); ctx.translate(-x, -top);
  chain(ctx, x, top, y - 6);
  ctx.fillStyle = IRON;
  ctx.fillRect(x - 5, y - 6, 1, 1); ctx.fillRect(x + 4, y - 6, 1, 1); ctx.fillRect(x - 4, y - 5, 1, 1); ctx.fillRect(x + 3, y - 5, 1, 1); // the hangers
  for (let i = 0; i < 4; i++) { const w = 5 - i; ctx.fillRect(x - w, y - 4 + i, w * 2, 1); }
  ctx.fillStyle = mixHex(IRON_HI, color, 0.4); ctx.fillRect(x - 5, y - 4, 10, 1);
  for (let i = -4; i < 4; i += 2) ctx.fillRect(x + i, y - 3, 1, 2);
  const f = flame(ctx, x, y - 4, 9, 6, t, seed, color);
  ctx.restore();
  return f;
}
export function chain(ctx, x, y0, y1) {
  ctx.fillStyle = '#000';
  for (let y = Math.round(y0), k = 0; y < y1; y += 3, k++) { if (k & 1) ctx.fillRect(x, y, 1, 3); else { ctx.fillRect(x - 1, y, 1, 3); ctx.fillRect(x + 1, y, 1, 3); } }
}

// One candle: a stub of wax h tall at (x, y), its wick and a small flame.
export function candle(ctx, x, y, h, t, seed, color) {
  x = Math.round(x); y = Math.round(y);
  ctx.fillStyle = WAX_LO; ctx.fillRect(x - 1, y - h, 2, h);
  ctx.fillStyle = WAX; ctx.fillRect(x - 1, y - h, 1, h);
  ctx.fillStyle = '#fff6e0'; ctx.fillRect(x - 1, y - h, 2, 1);
  ctx.fillStyle = '#1a1208'; ctx.fillRect(x, y - h - 1, 1, 1);
  return flame(ctx, x, y - h - 1, 4, 3, t, seed, color);
}
// A candelabrum on the floor: a stem, a crossbar and three candles; its middle flame is returned.
export function candelabrum(ctx, x, y, t, seed, color) {
  x = Math.round(x); y = Math.round(y);
  ctx.fillStyle = IRON;
  ctx.fillRect(x - 4, y - 1, 9, 1); ctx.fillRect(x - 2, y - 2, 5, 1); ctx.fillRect(x, y - 16, 1, 14);
  ctx.fillRect(x - 6, y - 15, 13, 1); ctx.fillRect(x - 6, y - 17, 1, 2); ctx.fillRect(x + 6, y - 17, 1, 2); ctx.fillRect(x - 1, y - 18, 3, 2);
  ctx.fillStyle = mixHex(IRON_HI, color, 0.4); ctx.fillRect(x - 6, y - 15, 13, 1);
  halo(ctx, x, y - 24, 9, flameTones(color).mid, 0.1);
  candle(ctx, x - 6, y - 17, 5, t, seed + 1, color);
  candle(ctx, x + 6, y - 17, 5, t, seed + 2, color);
  return candle(ctx, x, y - 18, 7, t, seed, color);
}
// Two candles on an iron shelf fixed to a wall face at wx, at height y.
export function wallCandles(ctx, wx, y, side, t, seed, color) {
  const x = Math.round(wx - side * 7), yy = Math.round(y);
  ctx.fillStyle = IRON;
  ctx.fillRect(x - 5, yy, 11, 1); ctx.fillRect(Math.min(x + 5 * side, Math.round(wx)), yy + 1, Math.abs(Math.round(wx) - (x + 5 * side)) + 1, 1);
  ctx.fillRect(Math.round(wx) - (side > 0 ? 1 : 0), yy - 2, 1, 6);
  for (let i = 0; i < 3; i++) ctx.fillRect(x - 3 + i * side * 2, yy + 1 + i, 1, 1);
  halo(ctx, x, yy - 9, 8, flameTones(color).mid, 0.1);
  candle(ctx, x - 3, yy, 4, t, seed + 1, color);
  return candle(ctx, x + 2, yy, 6, t, seed, color);
}
// A chandelier: an iron ring on a chain from (x, top), five candles on it 8 px apart (+-16), at y.
export function chandelier(ctx, x, top, y, t, seed, color, swing = 0) {
  x = Math.round(x); y = Math.round(y);
  ctx.save(); ctx.translate(x, top); ctx.rotate(swing); ctx.translate(-x, -top);
  chain(ctx, x, top, y - 7);
  ctx.fillStyle = IRON;
  ctx.fillRect(x - 1, y - 8, 3, 2);
  for (const d of [-1, 1]) for (let i = 1; i <= 15; i++) ctx.fillRect(x + d * i, y - 7 + Math.round(i * 0.45), 1, 1);   // the stays
  ctx.fillRect(x - 17, y, 35, 1); ctx.fillRect(x - 16, y + 1, 33, 1); ctx.fillRect(x - 1, y - 6, 3, 7);
  ctx.fillStyle = mixHex(IRON_HI, color, 0.45); ctx.fillRect(x - 17, y, 35, 1);
  ctx.fillRect(x - 2, y + 2, 5, 1);
  halo(ctx, x, y - 6, 20, flameTones(color).mid, 0.1);
  let f = null;
  // (five candles 8 px apart: each is a light of its own, CANDLES in props.js)
  for (const [dx, h] of [[-16, 4], [-8, 5], [0, 6], [8, 5], [16, 4]]) { const q = candle(ctx, x + dx, y, h, t, seed + dx, color); if (!dx) f = q; }
  ctx.restore();
  return f;
}
// A lantern: the painted one where it exists, on a chain (hang) or a post (stand), else a small box.
export function lantern(ctx, x, y, t, color) {
  if (art('prop/lantern')) sprite(ctx, 'prop/lantern', x, y + 4);
  else { ctx.fillStyle = '#000'; ctx.fillRect(x - 4, y - 14, 8, 14); ctx.fillStyle = color; ctx.fillRect(x - 3, y - 12, 6, 10); }
}

// ---- the accent lights, one kind a biome, in its complementary colour
// glowing fungus on a floor (up > 0) or hanging from a ceiling (up < 0)
export function fungus(ctx, x, y, up, t, seed, color) {
  x = Math.round(x); y = Math.round(y);
  const lit = mixHex(color, '#ffffff', 0.45), dim = mixHex(color, '#200818', 0.55), stalk = mixHex(color, '#e8d8e0', 0.6);
  const caps = [[-5, 5, 4], [0, 8, 5], [4, 4, 3], [-2, 3, 2], [7, 2, 2]];
  for (const [dx, h, r] of caps) {
    const sx = x + dx, top = y - up * h;
    ctx.fillStyle = stalk; if (up > 0) ctx.fillRect(sx, top, 1, h); else ctx.fillRect(sx, y, 1, h);
    const cy = up > 0 ? top : top;
    ctx.fillStyle = dim; ctx.fillRect(sx - r, cy - (up > 0 ? 1 : 0), r * 2 + 1, 2);
    ctx.fillStyle = color; ctx.fillRect(sx - r + 1, cy - (up > 0 ? 2 : -1), r * 2 - 1, 1);
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + seed + dx);
    if (pulse > 0.3) { ctx.fillStyle = lit; ctx.fillRect(sx - 1, cy - (up > 0 ? 2 : -1), 2, 1); }
  }
  // spores drifting off
  ctx.fillStyle = lit;
  for (let i = 0; i < 4; i++) { const k = (t * 0.25 + i / 4 + seed * 0.1) % 1; ctx.globalAlpha = 1 - k; ctx.fillRect(Math.round(x - 6 + i * 4 + Math.sin(t + i) * 2), Math.round(y - up * (6 + k * 18)), 1, 1); }
  ctx.globalAlpha = 1;
  halo(ctx, x, y - up * 5, 12, color, 0.1);
  return { x, y: y - up * 6 };
}
// a coolant tank on the wall at (x, y): an iron-banded glass tube of glowing liquid, a valve, a drip
export function coolant(ctx, x, y, t, seed, color) {
  x = Math.round(x); y = Math.round(y);
  const lit = mixHex(color, '#ffffff', 0.5), deep = mixHex(color, '#001820', 0.6);
  ctx.fillStyle = IRON; ctx.fillRect(x - 6, y - 22, 12, 24); ctx.fillRect(x - 2, y + 2, 4, 5); ctx.fillRect(x - 4, y - 25, 8, 3);
  ctx.fillStyle = deep; ctx.fillRect(x - 4, y - 20, 8, 20);
  const lvl = Math.round(4 + Math.sin(t * 0.7 + seed) * 1.5);
  ctx.fillStyle = color; ctx.fillRect(x - 4, y - 20 + lvl, 8, 20 - lvl);
  ctx.fillStyle = lit; ctx.fillRect(x - 3, y - 20 + lvl, 6, 1); ctx.fillRect(x - 3, y - 17 + lvl, 1, 14 - lvl);
  for (let i = 0; i < 3; i++) { const k = (t * 0.5 + i / 3 + seed) % 1; ctx.fillRect(x - 1 + i, Math.round(y - 2 - k * (16 - lvl)), 1, 1); }   // bubbles
  ctx.fillStyle = IRON; ctx.fillRect(x - 6, y - 14, 12, 1); ctx.fillRect(x - 6, y - 6, 12, 1);
  ctx.fillStyle = mixHex(IRON_HI, color, 0.4); ctx.fillRect(x - 6, y - 22, 12, 1); ctx.fillRect(x + 5, y - 22, 1, 24);
  const d = (t * 0.8 + seed) % 1; ctx.fillStyle = lit; ctx.fillRect(x, Math.round(y + 7 + d * 10), 1, 2);
  halo(ctx, x, y - 10, 14, color, 0.12);
  return { x, y: y - 10 };
}
// a cluster of crystals on a floor
export function crystal(ctx, x, y, t, seed, color) {
  x = Math.round(x); y = Math.round(y);
  const lit = mixHex(color, '#ffffff', 0.55), dim = mixHex(color, '#06141a', 0.5);
  for (const [dx, h, w] of [[-4, 7, 2], [0, 12, 3], [4, 8, 2], [-7, 4, 2], [7, 4, 1]]) {
    for (let r = 0; r < h; r++) { const ww = Math.max(1, Math.round(w * (1 - r / h) + 0.4)); ctx.fillStyle = r < h * 0.3 ? dim : color; ctx.fillRect(x + dx - (ww >> 1), y - 1 - r, ww, 1); }
    ctx.fillStyle = lit; ctx.fillRect(x + dx, y - h + 1, 1, Math.max(1, h >> 1));
  }
  const tw = Math.sin(t * 3 + seed) > 0.7; if (tw) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y - 12, 1, 1); ctx.fillRect(x - 1, y - 11, 3, 1); }
  halo(ctx, x, y - 6, 12, color, 0.12);
  return { x, y: y - 7 };
}
// a pale spirit flame in an iron cup on a wall face at wx
export function ghostFlame(ctx, wx, y, side, t, seed, color) {
  const x = Math.round(wx - side * 6), yy = Math.round(y);
  ctx.fillStyle = IRON; ctx.fillRect(x - 3, yy, 7, 2); ctx.fillRect(x - 2, yy + 2, 5, 1); ctx.fillRect(Math.min(x, Math.round(wx)), yy + 2, Math.abs(Math.round(wx) - x) + 1, 1);
  halo(ctx, x, yy - 5, 9, color, 0.14);
  return flame(ctx, x, yy, 9, 5, t * 0.6, seed, color);
}
