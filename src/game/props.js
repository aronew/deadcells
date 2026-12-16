// Fixtures of the level: things you open, read, buy, break, walk through or just admire.
import { clamp, rnd, TAU, lerp, rgba, mixHex, hexToRgb } from '../core/util.js';
import { KIT, flicker } from '../world/decor.js';
import { T } from '../world/tiles.js';
import { BIOMES } from '../world/biomes.js';
import { diffStep, DIFFICULTY } from '../world/world.js';
import { RARITY } from './items.js';
import { LOOKS, poseIdle, drawFigure, drawWeapon, drawShield } from '../render/rig.js';
import { dropBrass } from './entities.js';
import { art, sprite, itemArtKey, makeCanvas } from '../render/art.js';
import * as LAMP from '../render/lamps.js';
import { dressArt, grandChestArt, fungusArt, decalArt } from '../render/dress.js';
import { makeRamp, gradeCanvas } from '../render/background.js';

// a lamp marker's mounts, tried in order, and the lamp on each (biomes.js `lamps` overrides it)
const LAMPS = { order: ['hang', 'wall', 'floor'], hang: 'lantern', wall: 'torch', floor: 'lantern' };
const TREASURE_LAMPS = { order: ['wall', 'floor', 'hang'], hang: 'torch', wall: 'torch', floor: 'torch' };
// the boss arena's furnace mouths (decor pass): braziers on its floor at either end
const FURNACE_LAMPS = { order: ['floor', 'wall', 'hang'], hang: 'brazier', wall: 'brazier', floor: 'brazier' };
const FURNACE_TINT = '#ff8a3a';
// a lantern on a post out in the open (decor pass, a biome's outdoorLanterns)
const POST_LAMPS = { order: ['floor'], floor: 'lantern' };
// a chandelier's lights: its five candles (60 px, 1 each, 8 px apart along the ring) and a fill 40 px below
// (160 px, 0.8) for the room, in place of one candle-sized lamp at its middle. (The candles hang close to the
// wall, depth 0.85: at the lamps' usual depth a light this small would not reach it.)
const CHANDELIER = { dx: [-16, -8, 0, 8, 16], candle: { r: 60, i: 1, depth: 0.85 }, fill: { r: 160, i: 0.8, dy: 40 } };
// a chest's light, at its lid
const CHEST_LIGHT = { r: 90, i: 1.5 };

// a lantern hung from the beams (decor pass, the Bellframe's HANG_LANTERNS)
const HANG_LAMPS = { order: ['hang', 'wall'], hang: 'lantern', wall: 'torch' };

// ---- the back props: the shadow each throws on the wall behind it, pixel-crisp. One standing on the
// floor sits in a 1-px dark strip where it meets it (and a fainter one over it); one on the wall or
// hung from the ceiling throws its own shape 2 px down and to the right.
function backShadow(ctx, cv, sil, x, y, at, floorY) {
  if (at === 'ground') {
    const x0 = x + 1, w = cv.width - 2;
    ctx.fillStyle = '#000000';
    ctx.globalAlpha = 0.4; ctx.fillRect(x0 - 3, floorY - 1, w + 6, 1);
    ctx.globalAlpha = 0.2; ctx.fillRect(x0 - 1, floorY - 2, w + 2, 1); ctx.fillRect(x0 - 5, floorY - 1, 2, 1); ctx.fillRect(x0 + w + 3, floorY - 1, 2, 1);
    ctx.globalAlpha = 1;
    return;
  }
  if (!sil) return;
  ctx.globalAlpha = at === 'ceil' ? 0.3 : 0.36; ctx.drawImage(sil, x + 2, y + (at === 'ceil' ? 3 : 2)); ctx.globalAlpha = 1;
}
// The kit's painted pieces (arches, wall pieces, zone furniture) as back props: graded once per level
// along a ramp of the biome's own colours (half greyed, so the painted wood, iron and stone still read)
// and only a shade darker than painted, then lit like any prop, so the fog never ghosts them.
const KIT_SET = ['hall', 'nave', 'ruins', 'works', 'forge'];
const kitArts = new Map();
function kitPieceArt(key, kitName, pal, scale, flip) {
  let k = key;
  if (key.startsWith('wall:')) { const kind = key.slice(5); k = null; for (const s of [kitName, ...KIT_SET]) if (art('wall/' + s + '_' + kind)) { k = 'wall/' + s + '_' + kind; break; } if (!k) return null; }
  const id = k + '|' + scale + '|' + (flip ? 1 : 0) + '|' + pal.wall + pal.deep;
  let a = kitArts.get(id);
  if (a) return a;
  const im = art(k); if (!im) return null;
  const w = Math.max(1, Math.round(im.width * scale)), h = Math.max(1, Math.round(im.height * scale));
  const c = makeCanvas(w, h), x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  if (flip) { x.translate(w, 0); x.scale(-1, 1); }
  x.drawImage(im, 0, 0, w, h);
  x.setTransform(1, 0, 0, 1, 0, 0);
  const g = (hx) => { const [r, gg, b] = hexToRgb(hx), l = Math.round(0.299 * r + 0.587 * gg + 0.114 * b); return mixHex(hx, '#' + [l, l, l].map((v) => v.toString(16).padStart(2, '0')).join(''), 0.5); };
  const wl = pal.wallLo || pal.wall, wh = pal.wallHi || pal.wall;
  gradeCanvas(c, makeRamp([g(pal.deep), g(wl), g(pal.wall), g(wh), g(mixHex(wh, pal.torch || '#ffb060', 0.35))]), 0.45);
  // its values spread (the darks deeper, the lights a touch up) and its pixels' alpha made whole, so it
  // reads as a thing in front of the wall and not a print on it
  const img = x.getImageData(0, 0, w, h), d = img.data;
  for (let o = 0; o < d.length; o += 4) {
    if (d[o + 3] < 96) { d[o + 3] = 0; continue; }
    d[o + 3] = 255;
    for (let q = 0; q < 3; q++) d[o + q] = Math.max(0, Math.min(255, (d[o + q] - 118) * 1.28 + 104));
  }
  x.putImageData(img, 0, 0);
  // and a 1-px dark outline round it, as the game's own pixel pieces have
  const c2 = makeCanvas(w + 2, h + 2), x2 = c2.getContext('2d'), sil = makeCanvas(w, h), sx = sil.getContext('2d');
  sx.drawImage(c, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#07080b'; sx.fillRect(0, 0, w, h);
  for (const [ox, oy] of [[0, 1], [2, 1], [1, 0], [1, 2]]) x2.drawImage(sil, ox, oy);
  x2.drawImage(c, 1, 1);
  const s = makeCanvas(w + 2, h + 2), s2 = s.getContext('2d');
  s2.drawImage(c2, 0, 0); s2.globalCompositeOperation = 'source-in'; s2.fillStyle = '#000000'; s2.fillRect(0, 0, w + 2, h + 2);
  a = { cv: c2, sil: s, w: w + 2, h: h + 2 };
  kitArts.set(id, a);
  return a;
}

// Small picture of an item, centred on (x, y). Used in the world and on the HUD.
export function drawItemIcon(ctx, item, x, y, s = 1) {
  const d = item.def;
  const im = art('pick/' + itemArtKey(item));
  if (im) { const w = im.width * s, h = im.height * s; ctx.drawImage(im, Math.round(x - w / 2), Math.round(y - h / 2), Math.round(w), Math.round(h)); return; }
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  if (d.kind === 'shield') drawShield(ctx, 0, 0, { color: '#7f8a99', trim: '#d8b45a' });
  else if (d.kind === 'skill') {
    const out = '#07090d';
    switch (d.use) {
      case 'firepot': ctx.fillStyle = out; ctx.beginPath(); ctx.arc(0, 1, 6, 0, TAU); ctx.fill(); ctx.fillStyle = '#c8703a'; ctx.beginPath(); ctx.arc(0, 1, 5, 0, TAU); ctx.fill(); ctx.fillStyle = '#ffb060'; ctx.fillRect(-1, -8, 2, 4); ctx.fillStyle = '#ffe9a8'; ctx.fillRect(-0.5, -9, 1, 2); break;
      case 'rimeflask': ctx.fillStyle = out; ctx.fillRect(-4, -3, 8, 10); ctx.fillRect(-2, -8, 4, 6); ctx.fillStyle = '#9adfff'; ctx.fillRect(-3, -1, 6, 7); ctx.fillStyle = '#e8fbff'; ctx.fillRect(-2, 0, 2, 2); ctx.fillStyle = '#8a6a40'; ctx.fillRect(-1, -7, 2, 3); break;
      case 'snare': ctx.strokeStyle = out; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.arc(0, 4, 7, Math.PI, TAU); ctx.stroke(); ctx.strokeStyle = '#aeb8c6'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0, 4, 7, Math.PI, TAU); ctx.stroke(); ctx.fillStyle = '#dfe8f4'; for (let k = -2; k <= 2; k++) ctx.fillRect(k * 2.6 - 0.6, -1 - (2 - Math.abs(k)), 1.2, 3); break;
      case 'totem': ctx.fillStyle = out; ctx.fillRect(-2, -3, 4, 11); ctx.fillStyle = '#8a6a40'; ctx.fillRect(-1, -2, 2, 9); ctx.fillStyle = out; ctx.beginPath(); ctx.arc(0, -5, 5, 0, TAU); ctx.fill(); ctx.fillStyle = '#ffd76a'; ctx.beginPath(); ctx.arc(0, -5, 4, Math.PI, TAU); ctx.fill(); ctx.fillRect(-4, -5, 8, 2); break;
      case 'ghoststep': ctx.fillStyle = '#b684f5'; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.ellipse(-3, 0, 3, 7, 0, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; ctx.beginPath(); ctx.ellipse(3, 0, 3, 7, 0, 0, TAU); ctx.fill(); ctx.fillStyle = '#ffffff'; ctx.fillRect(2, -3, 1.5, 1.5); break;
      case 'knell': ctx.fillStyle = out; ctx.beginPath(); ctx.moveTo(-7, 6); ctx.quadraticCurveTo(-6, -8, 0, -8); ctx.quadraticCurveTo(6, -8, 7, 6); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#e0a83a'; ctx.beginPath(); ctx.moveTo(-6, 5); ctx.quadraticCurveTo(-5, -7, 0, -7); ctx.quadraticCurveTo(5, -7, 6, 5); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#fff0b0'; ctx.fillRect(-3, -4, 1.5, 6); ctx.fillStyle = out; ctx.beginPath(); ctx.arc(0, 7, 2, 0, TAU); ctx.fill(); break;
      default: break;
    }
  } else if (d.hold === 'bow') drawWeapon(ctx, 'bow', -2, 0, 0, {});
  else if (d.hold === 'rime') { ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 0); ctx.lineTo(0, 8); ctx.lineTo(-6, 0); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#bfefff'; ctx.beginPath(); ctx.moveTo(0, -6.5); ctx.lineTo(4.5, 0); ctx.lineTo(0, 6.5); ctx.lineTo(-4.5, 0); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#ffffff'; ctx.fillRect(-1, -3, 1.5, 3); }
  else if (d.hold === 'knives') { for (const o of [-4, 0, 4]) drawWeapon(ctx, 'knives', o - 2, 4, -1.1, {}); }
  else if (d.hold === 'lash') { ctx.strokeStyle = '#07090d'; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.arc(0, 0, 5.5, 0.6, TAU); ctx.stroke(); ctx.strokeStyle = '#a87850'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0, 0, 5.5, 0.6, TAU); ctx.stroke(); drawWeapon(ctx, 'lash', 3, 5, 0.9, {}); }
  else {
    const len = { sabre: 19, fangs: 11, maul: 20, pike: 29, needle: 22, cleaver: 15, cannon: 14 }[d.hold] || 16;
    const a = -0.85, k = Math.min(1, 15 / len);
    ctx.scale(k, k);
    drawWeapon(ctx, d.hold, -Math.cos(a) * len * 0.5, -Math.sin(a) * len * 0.5, a, {});
  }
  ctx.restore();
}

// A cluster of pixel caps (render/dress.js), its tips breathing one after another, spores drifting off.
function fungusCluster(ctx, p, t) {
  const A = fungusArt(p.color, p.seed, p.up > 0 ? 1 : -1), x0 = Math.round(p.x - A.w / 2) - 1, y0 = p.up > 0 ? Math.round(p.y - A.h) - 1 : Math.round(p.y) - 1;
  ctx.drawImage(A.cv, x0, y0);
  ctx.fillStyle = A.tip;
  A.tips.forEach(([tx, ty], i) => { const k = 0.5 + 0.5 * Math.sin(t * 1.9 + i * 1.7 + p.seed); if (k > 0.55) { ctx.globalAlpha = (k - 0.55) * 2; ctx.fillRect(x0 + 1 + tx, y0 + 1 + ty - (p.up > 0 ? 1 : -1), 1, 1); } });
  for (let i = 0; i < 3; i++) { const k = (t * 0.22 + i / 3 + p.seed * 0.1) % 1; ctx.globalAlpha = 0.8 * (1 - k); ctx.fillRect(Math.round(p.x - 8 + i * 7 + Math.sin(t * 0.8 + i) * 3), Math.round(p.y - p.up * (10 + k * 22)), 1, 1); }
  ctx.globalAlpha = 1;
  return { x: p.x, y: p.y - p.up * 10 };
}
function glowDisc(ctx, x, y, r, color, a) {
  ctx.globalAlpha = a; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
}
function npc(ctx, p, look, extra = {}) {
  const L = LOOKS[look];
  drawFigure(ctx, { x: p.x, y: p.y, facing: p.facing || 1, look: L, pose: poseIdle(L, p.t), t: p.t, vx: 0, vy: 0, ...extra });
}

// Art drawn darker than painted, made once: the trader's pitch and the door frames, so they read as part of
// the wall behind the play rather than things standing in it.
const darkened = new Map();
function darkArt(key, k) {
  let c = darkened.get(key);
  if (c !== undefined) return c;
  const im = art(key);
  c = null;
  if (im) {
    c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const x = c.getContext('2d');
    x.drawImage(im, 0, 0); x.globalCompositeOperation = 'source-atop'; x.globalAlpha = k; x.fillStyle = '#000'; x.fillRect(0, 0, im.width, im.height);
  }
  darkened.set(key, c);
  return c;
}
const pitchArt = () => darkArt('prop/pitch', 0.42);

// The doorway seen the way the door is, on edge: the wall it is cut through runs away from us, so
// all that shows is one stone jamb (a post of the frame) with the end of the lintel capping it.
// Cut from the frame art: its left post, and the two finished ends of its lintel butted together.
let jamb;
function jambArt() {
  if (jamb !== undefined) return jamb;
  const fr = art('prop/door_frame');
  jamb = null;
  if (fr) {
    const W = 22, POST = [1, 18], CAP = [3, 21], END = 11, H = fr.height - CAP[0];
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'), pw = POST[1] - POST[0], cw = CAP[1] - CAP[0];
    x.drawImage(fr, POST[0], CAP[1], pw, fr.height - CAP[1], (W - pw) >> 1, cw, pw, fr.height - CAP[1]);
    x.drawImage(fr, 0, CAP[0], END, cw, 0, 0, END, cw);
    x.drawImage(fr, fr.width - (W - END), CAP[0], W - END, cw, END, 0, W - END, cw);
    x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.45; x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    jamb = c;
  }
  return jamb;
}

// A short run of black chain links from (x, y0) down to y1.
function chainLinks(ctx, x, y0, y1) {
  ctx.fillStyle = '#000'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
  for (let y = y0, k = 0; y < y1; y += 4, k++) {
    if (k & 1) ctx.fillRect(x - 0.5, y, 1, 5);
    else { ctx.beginPath(); ctx.ellipse(x, y + 2.5, 1.6, 2.6, 0, 0, TAU); ctx.stroke(); }
  }
}

// The door darkened as it turns away from the light, made once.
// Break the door into jagged pieces of its own face that fly the way it was hit. They start packed
// into the narrow shape it had on edge and open out as they turn toward us in the air.
function shatterDoor(p, dir) {
  const im = art('prop/door_face'), edge = art('prop/door_edge');
  if (!im) return [];
  const w = im.width, h = im.height, top = p.y + 1 - h, sx0 = edge ? edge.width / w : 0.2;
  const cols = 3, rows = 6, pts = [];
  for (let r = 0; r <= rows; r++) {
    pts.push([]);
    for (let c = 0; c <= cols; c++) {
      const edgeX = c === 0 || c === cols, edgeY = r === 0 || r === rows;
      pts[r].push([c / cols * w + (edgeX ? 0 : rnd(-4, 4)), r / rows * h + (edgeY ? 0 : rnd(-6, 6))]);
    }
  }
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = pts[r][c], b = pts[r][c + 1], d = pts[r + 1][c], e = pts[r + 1][c + 1];
    for (const tri of Math.random() < 0.5 ? [[a, b, e], [a, e, d]] : [[a, b, d], [b, e, d]]) {
      const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
      const lift = 1 - cy / h;                       // the top flies further than the foot
      out.push({
        poly: tri.map(([x, y]) => [x - cx, y - cy]), cx, cy, x: p.x + (cx - w / 2) * sx0, y: top + cy, sx: sx0, sx0, age: 0,
        vx: dir * rnd(90, 300) * (0.6 + lift * 0.6) + rnd(-30, 30), vy: -rnd(60, 240) * (0.5 + lift), rot: 0, vr: rnd(-14, 14), life: rnd(1.3, 1.9), rest: false,
      });
    }
  }
  return out;
}

// Bars across a doorway: the blocker spans floor to lintel; drop 0 is up, 1 is down.
function initBars(p, g, open) {
  p.w = 30; p.h = T * 5; p.drop = open ? 0 : 1;          // w: how near the hero must stand to read it
  p.blocker = { x0: p.x - 5, x1: p.x + 5, y0: p.y - T * 5, y1: p.y, cx: p.x, open, door: p };
  g.level.blockers.push(p.blocker);
  p.open = () => {}; p.hit = () => {};
}
function updateBars(p, g, dt) {
  const want = p.blocker.open ? 0 : 1;
  if (p.drop === want) return;
  p.drop = clamp(p.drop + (want ? 5 : -1.5) * dt, 0, 1);
  if (p.drop === 1 && want) { g.fx.addShake(5); g.fx.dust(p.x, p.y, 10); g.audio.play('slam'); }
}
function drawBars(ctx, p, iron, hi, mark) {
  // raised, the tips still show under the lintel, so an open door reads as a door
  const x = Math.round(p.x), y = Math.round(p.y), h = T * 5, d = Math.round((h - 7) * (1 - p.drop * p.drop));
  ctx.save(); ctx.beginPath(); ctx.rect(x - 20, y - h, 40, h); ctx.clip();
  const top = y - h - d;
  ctx.fillStyle = '#07090d'; ctx.fillRect(x - 7, top, 14, h);
  ctx.fillStyle = iron; for (let i = -5; i <= 5; i += 5) ctx.fillRect(x + i - 1, top, 2, h);
  for (let k = 0; k < 6; k++) ctx.fillRect(x - 6, top + 8 + k * 20, 12, 2);
  ctx.fillStyle = hi; for (let i = -5; i <= 5; i += 5) ctx.fillRect(x + i - 1, top + h - 5, 2, 5);
  if (mark) {
    const my = top + h * 0.45;
    ctx.fillStyle = '#07090d'; ctx.fillRect(x - 6, my - 7, 12, 14);
    ctx.fillStyle = hi;
    if (mark === 'hourglass') { ctx.beginPath(); ctx.moveTo(x - 4, my - 5); ctx.lineTo(x + 4, my - 5); ctx.lineTo(x, my); ctx.lineTo(x + 4, my + 5); ctx.lineTo(x - 4, my + 5); ctx.lineTo(x, my); ctx.closePath(); ctx.fill(); }
    else { ctx.beginPath(); ctx.moveTo(x - 4, my + 4); ctx.quadraticCurveTo(x - 4, my - 5, x, my - 5); ctx.quadraticCurveTo(x + 4, my - 5, x + 4, my + 4); ctx.closePath(); ctx.fill(); ctx.fillRect(x - 1, my + 4, 2, 2); }
  }
  ctx.restore();
}
const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const PROP_TYPES = {
  // A template's lamp marker. What it becomes follows the biome (visuals.lamps): the mounts it tries in
  // order (hang from a ceiling within 8 cells, fix to a wall within 2, stand on a floor within 6) and the
  // lamp each mount takes: a lantern on a chain or a post (the kit's 200 px / 1.8, swinging), a torch on a
  // wall, a post or in a hanging cresset (160 / 2), candles on a wall shelf, a candelabrum or a chandelier
  // (115 / 4), or a brazier on the floor (200 / 2). Treasure rooms always get torches. A quarter of the
  // lamps flicker by the kit's formula (the decor pass sets which, and the phase: the lamp's index).
  torch: {
    init: (p, s, g) => {
      const L = g.level, V = (L.biomeDef && L.biomeDef.visuals) || {};
      // (a boss arena's furnace mouth burns the furnace's orange, #ff8a3a, whatever the biome's lamps)
      p.color = s.kit === 'furnace' ? FURNACE_TINT : V.warm || g.palette.torch;
      p.phase = s.phase ?? (p.x * 0.37 + p.y * 0.11) % TAU; p.flick = s.flicker ?? true; p.seed = (p.x * 0.13 + p.y * 0.07) % 10; p.dim = s.dim ?? 1;
      const lamps = s.kit === 'treasure' ? TREASURE_LAMPS : s.kit === 'furnace' ? FURNACE_LAMPS : s.kit === 'post' ? POST_LAMPS : s.kit === 'lantern' ? HANG_LAMPS : (V.lamps || LAMPS);
      // what the marker could be fixed to
      let ceil = 0, wall = 0, wx = 0, floor = 0;
      for (let k = 1; k <= 8 && !ceil; k++) if (L.solidAtPx(p.x, p.y - k * T)) ceil = (Math.floor((p.y - k * T) / T) + 1) * T;
      for (const side of [-1, 1]) for (let k = 1; k <= 2 && !wall; k++) if (L.solidAtPx(p.x + side * k * T, p.y - 8)) { wall = side; wx = side > 0 ? Math.floor((p.x + side * k * T) / T) * T : (Math.floor((p.x + side * k * T) / T) + 1) * T; }
      for (let k = 0; k <= 6 && !floor; k++) if (L.solidAtPx(p.x, p.y + k * T) && !L.solidAtPx(p.x, p.y + (k - 1) * T)) floor = Math.floor((p.y + k * T) / T) * T;
      // (in a fight lane nothing stands on the floor: decor pass, noFloor)
      const can = { hang: !!ceil, wall: !!wall, floor: !!floor && !s.noFloor };
      p.mount = lamps.order.find((m) => can[m]) || (floor ? 'floor' : ceil ? 'hang' : 'free');
      p.lamp = lamps[p.mount] || 'lantern';
      p.ceil = ceil; p.wall = p.mount === 'wall' ? wall : 0; p.wx = wx; p.floor = floor;
      // a lamp that stands on the floor: braziers and candelabra sit on it, posts reach up to the marker
      p.onFloor = p.mount === 'floor' && (p.lamp === 'brazier' || p.lamp === 'candle');
      if (p.lamp === 'torch' && p.mount === 'hang') p.lamp = 'cresset';
      if (p.lamp === 'candle' && p.mount === 'hang') p.lamp = 'chandelier';
      p.preset = KIT.light[p.lamp === 'cresset' ? 'torch' : p.lamp === 'chandelier' ? 'candle' : p.lamp] || KIT.light.lantern;
      p.swings = p.mount === 'hang';
      // where the flame is, until the first draw finds it exactly
      p.fx = p.wall ? wx - wall * 7 : p.x; p.fy = p.onFloor ? floor - 20 : p.y - 8;
      const top = p.mount === 'hang' ? ceil : p.y - 40, bot = p.mount === 'floor' ? floor + 2 : p.y + 16;
      p.box = [Math.min(p.x, p.fx) - 30, Math.min(top, p.fy - 30) - 4, 60 + Math.abs(p.x - p.fx), Math.max(bot, p.fy + 20) - Math.min(top, p.fy - 30) + 8];
    },
    update: (p, g) => {
      const big = p.lamp === 'brazier' || p.lamp === 'cresset';
      if (Math.random() < (big ? 0.3 : p.lamp === 'lantern' ? 0.04 : 0.14)) g.fx.part({ x: p.fx + rnd(-1.5, 1.5) * (big ? 2 : 1), y: p.fy - 4, vx: rnd(-6, 6), vy: -rnd(14, 34), life: 0.7, max: 0.7, size: 1.3, color: p.color, gravity: -30, drag: 1, glow: true, shrink: true });
    },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y), t = p.t, sw = p.swings ? Math.sin(t * 1.4 + p.phase) * 0.09 : 0;
      let f = null;
      switch (p.lamp) {
        case 'brazier': f = p.onFloor ? LAMP.brazier(ctx, x, p.floor, t, p.seed, p.color) : LAMP.brazier(ctx, x, y + 6, t, p.seed, p.color); break;
        case 'candle':
          if (p.mount === 'wall') f = LAMP.wallCandles(ctx, p.wx, y, p.wall, t, p.seed, p.color);
          else f = LAMP.candelabrum(ctx, x, p.onFloor ? p.floor : y + 6, t, p.seed, p.color);
          break;
        case 'chandelier': f = LAMP.chandelier(ctx, x, p.ceil, y, t, p.seed, p.color, sw); break;
        case 'cresset': f = LAMP.cresset(ctx, x, p.ceil, y, t, p.seed, p.color, sw); break;
        case 'torch':
          if (p.mount === 'wall') f = LAMP.wallTorch(ctx, p.wx, y - 12, p.wall, t, p.seed, p.color);
          else if (p.floor && p.floor - y <= 3 * T) f = LAMP.torchPost(ctx, x, p.floor, p.floor - (y - 10), t, p.seed, p.color);
          else f = LAMP.sconce(ctx, x, y - 12, t, p.seed, p.color);   // too high for a post: a sconce on the back wall
          break;
        default: {
          // the painted lantern: on its chain it swings from where the chain is fixed
          if (p.mount === 'hang') {
            const top = p.ceil;
            ctx.save(); ctx.translate(x, top); ctx.rotate(sw); ctx.translate(-x, -top);
            chainLinks(ctx, x, top, y - 19); LAMP.lantern(ctx, x, y, t, p.color);
            ctx.restore();
          } else {
            if (p.mount === 'wall') { ctx.fillStyle = '#000'; ctx.fillRect(Math.min(x, p.wx), y - 22, Math.abs(p.wx - x) + 1, 2); ctx.fillRect(x - 1, y - 22, 2, 4); }
            else if (p.floor) { ctx.fillStyle = '#000'; ctx.fillRect(x + 7, y - 22, 2, p.floor - y + 22); ctx.fillRect(x, y - 22, 9, 2); ctx.fillRect(x + 4, p.floor - 3, 8, 3); }
            LAMP.lantern(ctx, x, y, t, p.color);
          }
          const len = p.mount === 'hang' ? y - 8 - p.ceil : 0;
          f = { x: x - Math.sin(sw) * len, y: y - 8 - (1 - Math.cos(sw)) * len };
          glowDisc(ctx, f.x, f.y, 5 + Math.sin(t * 19) * 0.5, mixHex(p.color, '#ffffff', 0.35), 0.28);
        }
      }
      if (f) { p.fx = f.x; p.fy = f.y; }
    },
    light: (p) => {
      const P = p.preset;   // (a lamp the decor pass turned down, as in a boss arena, gives dim x its light)
      const i = (p.flick ? flicker(P.i, p.t, p.phase) : P.i) * p.dim, k = i / P.i;
      // a chandelier is its five candles, each a small light of its own (so the shadows round it are soft, the
      // spread of the ring their penumbra), and a wide fill below it that lights the room
      if (p.lamp === 'chandelier') {
        const C = CHANDELIER, keys = p.lightKeys || (p.lightKeys = C.dx.map(() => ({})).concat([{}])), out = [];
        // (one bloom core, on the middle candle: five in a row made a white blot)
        for (let j = 0; j < C.dx.length; j++) out.push({ x: p.fx + C.dx[j], y: p.fy, r: C.candle.r, color: p.color, i: C.candle.i * k, cast: true, flame: !C.dx[j], key: keys[j], depth: C.candle.depth });
        out.push({ x: p.fx, y: p.fy + C.fill.dy, r: C.fill.r, color: p.color, i: C.fill.i * k, cast: true, key: keys[C.dx.length], bloom: false, rim: false });
        return out;
      }
      return { x: p.fx, y: p.fy, r: P.r, color: p.color, i, cast: true, flame: true };
    },
  },
  // Candles at a ladder's foot (the kit: 96 px apart): a few stubs on a dish, 115 px, intensity 4.
  candle: {
    init: (p, s, g) => {
      const V = (g.level.biomeDef && g.level.biomeDef.visuals) || {};
      p.phase = s.phase ?? (p.x * 0.29) % TAU; p.flick = s.flicker ?? true; p.n = 2 + ((p.x * 7) | 0) % 2; p.color = V.warm || g.palette.torch;
    },
    update: (p, g) => { if (Math.random() < 0.05) g.fx.part({ x: p.x + rnd(-3, 3), y: p.y - 12, vx: rnd(-3, 3), vy: -rnd(8, 18), life: 0.6, max: 0.6, size: 1, color: p.color, gravity: -20, drag: 1, glow: true, shrink: true }); },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      ctx.fillStyle = '#15110e'; ctx.fillRect(x - 6, y - 2, 13, 2); ctx.fillRect(x - 4, y - 3, 9, 1);
      for (let k = 0; k < p.n; k++) LAMP.candle(ctx, x - 4 + k * 4, y - 3, 4 + ((k * 5 + p.n) % 4) * 2, p.t, p.phase + k, p.color);
      glowDisc(ctx, x, y - 12, 6, mixHex(p.color, '#ffffff', 0.3), 0.12);
    },
    light: (p) => ({ x: p.x, y: p.y - 12, r: KIT.light.candle.r, color: p.color, i: p.flick ? flicker(KIT.light.candle.i, p.t, p.phase) : KIT.light.candle.i, cast: true, flame: true }),
  },
  // The biome's accent light (decor pass): a small glowing thing in the complementary colour, fungus on a
  // floor or a ceiling, a coolant tank on the wall, crystals, a brazier, a pale spirit flame.
  glim: {
    init: (p, s) => {
      p.sort = s.kind; p.color = s.color; p.up = s.up || 1; p.side = s.side || 0; p.wx = s.wx; p.flick = !!s.flicker;
      p.phase = s.phase ?? 0; p.seed = (p.x * 0.11 + p.y * 0.05) % 10;
      // an accent, not a lamp: small enough that the lamps keep the room (a biome may ask for bigger pools)
      p.preset = s.r ? { r: s.r, i: s.i ?? KIT.light.glow.i } : KIT.light.glow;
      p.fx = p.x; p.fy = p.y - p.up * 8;
      p.box = p.sort === 'fungus' && p.up < 0 ? [p.x - 30, p.y - 40, 60, 80] : [p.x - 30, p.y - 50, 60, 70];
    },
    update: (p, g) => {
      if (p.sort === 'brazier' && Math.random() < 0.3) g.fx.part({ x: p.fx + rnd(-3, 3), y: p.fy - 4, vx: rnd(-6, 6), vy: -rnd(14, 34), life: 0.7, max: 0.7, size: 1.3, color: p.color, gravity: -30, drag: 1, glow: true, shrink: true });
      else if (p.sort === 'fungus' && Math.random() < 0.04) g.fx.part({ x: p.x + rnd(-6, 6), y: p.y - p.up * 6, vx: rnd(-4, 4), vy: -rnd(4, 10), life: 1.6, max: 1.6, size: 1, color: p.color, gravity: -4, drag: 0.6, glow: true, shrink: true });
    },
    draw: (p, ctx) => {
      const t = p.t; let f;
      switch (p.sort) {
        case 'fungus': f = fungusCluster(ctx, p, t); break;
        case 'coolant': f = LAMP.coolant(ctx, p.x, p.y - 3, t, p.seed, p.color); break;
        case 'crystal': f = LAMP.crystal(ctx, p.x, p.y, t, p.seed, p.color); break;
        case 'ghost': f = LAMP.ghostFlame(ctx, p.wx, p.y, p.side, t, p.seed, p.color); break;
        default: f = LAMP.brazier(ctx, p.x, p.y, t, p.seed, p.color);
      }
      if (f) { p.fx = f.x; p.fy = f.y; }
    },
    light: (p) => ({ x: p.fx, y: p.fy, r: p.preset.r, color: p.color, i: p.flick ? flicker(p.preset.i, p.t, p.phase) : p.preset.i, cast: true, flame: p.sort === 'brazier' || p.sort === 'ghost' }),
  },
  // The boss altar (the kit's room light): a great fire hung over the arena, burning low (150 px / 3) until
  // the keeper wakes and high (300 / 5) while the fight lasts.
  bossFire: {
    init: (p, s, g) => {
      const V = (g.level.biomeDef && g.level.biomeDef.visuals) || {};
      p.ceil = s.ceil || 0; p.color = V.warm || g.palette.torch; p.seed = 3.7; p.fx = p.x; p.fy = p.y; p.k = 0;
      p.box = [p.x - 40, (p.ceil || p.y - 40) - 4, 80, p.y - (p.ceil || p.y - 40) + 30];
    },
    update: (p, g, dt) => {
      const b = g.enemies.find((e) => e.def && e.def.boss && e.room === p.room) || g.enemies.find((e) => e.def && e.def.boss);
      const on = !!(b && b.awake && !b.dead);
      p.k += ((on ? 1 : 0) - p.k) * Math.min(1, dt * 2.5);
      if (Math.random() < 0.1 + p.k * 0.4) g.fx.part({ x: p.fx + rnd(-4, 4), y: p.fy - 6, vx: rnd(-10, 10), vy: -rnd(20, 50), life: 0.8, max: 0.8, size: 1.5, color: p.color, gravity: -30, drag: 1, glow: true, shrink: true });
    },
    draw: (p, ctx) => {
      const f = p.ceil ? LAMP.cresset(ctx, p.x, p.ceil, p.y, p.t, p.seed, p.color, Math.sin(p.t * 0.9) * 0.03) : LAMP.brazier(ctx, p.x, p.y + 20, p.t, p.seed, p.color, 1.4);
      if (p.k > 0.05) LAMP.flame(ctx, Math.round(f.x), Math.round(f.y + 4), 8 + p.k * 8, 6 + p.k * 4, p.t * 1.2, p.seed + 1, p.color);
      p.fx = f.x; p.fy = f.y;
    },
    light: (p) => {
      const A = KIT.light.boss, B = KIT.light.bossOff, k = p.k;
      // a pool rather than a sheet: hot at its heart and falling off from there as (1 - d/r)^2 (the kit lets
      // a preset name its own decay), so the arena wall away from it sits in the ambient and the furnaces' light
      return { x: p.fx, y: p.fy, r: B.r + (A.r - B.r) * k, i: flicker(B.i + (A.i - B.i) * k, p.t, 0) - 0.16, color: p.color, cast: true, flame: true, decay: [0, 2] };
    },
  },
  // A black chain hanging into the room, swaying a little, with a hook on the end.
  chain: {
    init: (p, s) => { p.len = s.len; },
    draw: (p, ctx) => {
      const sw = Math.sin(p.t * 1.3 + p.x) * 2, n = p.len * 6, hook = art('ink/hook');
      ctx.fillStyle = '#000'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
      let ex = p.x, ey = p.y;
      for (let i = 0; i < n; i++) {
        const k = i / n; ex = Math.round(p.x + sw * k * k); ey = Math.round(p.y + i * 4);
        if (i & 1) ctx.fillRect(ex - 0.5, ey, 1, 5); else { ctx.beginPath(); ctx.ellipse(ex, ey + 2.5, 1.6, 2.6, 0, 0, TAU); ctx.stroke(); }
      }
      if (hook) ctx.drawImage(hook, 0, hook.height - 16, hook.width, 16, ex - hook.width / 2 + 1, ey + 3, hook.width, 16);
    },
  },
  teleporter: {
    init: (p) => { p.h = 60; p.w = 40; p.on = false; p.icon = 'tele'; },
    update: (p, g) => {
      if (!p.on && Math.abs(g.player.x - p.x) < 46 && Math.abs(g.player.y - p.y) < 50) {
        p.on = true; g.fx.ring(p.x, p.y - 29, { r: 56, color: g.palette.glow, life: 0.5, width: 3 }); g.audio.play('portal', 0.7);
        g.fx.burst(p.x, p.y - 29, 22, { color: g.palette.glow, speed: 110, life: 0.6, gravity: -80, glow: true });
      }
      if (p.on && Math.random() < 0.2) { const a = rnd(0, TAU); g.fx.part({ x: p.x - 1 + Math.cos(a) * 20, y: p.y - 29 + Math.sin(a) * 25, vx: Math.cos(a) * 12, vy: Math.sin(a) * 12 - 10, life: 0.8, max: 0.8, size: 1.3, color: g.palette.glow, gravity: -10, drag: 0.5, glow: true, shrink: true }); }
    },
    draw: (p, ctx, g) => {
      const x = Math.round(p.x), y = Math.round(p.y), c = g.palette.glow;
      if (art('prop/gate')) {
        // the opening of the ring (measured off the picture): dim while it sleeps, a turning swirl once woken
        const cx = x - 1, cy = y - 29, rx = 18.5, ry = 23;
        ctx.save();
        ctx.beginPath(); ctx.ellipse(cx, cy, rx + 1, ry + 1, 0, 0, TAU); ctx.clip();
        if (p.on) {
          // a tunnel: dark at its heart, burning at its lip, with strands of light pulled round and in
          const t = p.t, pulse = 0.5 + Math.sin(t * 2.2) * 0.5;
          const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, ry + 1);
          gr.addColorStop(0, rgba(mixHex(c, '#000000', 0.85), 1)); gr.addColorStop(0.45, rgba(mixHex(c, '#000000', 0.55), 0.95));
          gr.addColorStop(0.8, rgba(c, 0.85)); gr.addColorStop(1, rgba(mixHex(c, '#ffffff', 0.55), 1));
          ctx.fillStyle = gr; ctx.fillRect(cx - rx - 2, cy - ry - 2, rx * 2 + 4, ry * 2 + 4);
          ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
          for (let i = 0; i < 9; i++) {
            const sp = 1.1 + (i % 3) * 0.55, r0 = 0.95 - (i % 4) * 0.12, len = 1.6 + (i % 5) * 0.35;
            const a0 = -t * sp + i * 2.39;
            ctx.strokeStyle = rgba(mixHex(c, '#ffffff', 0.3 + (i % 3) * 0.2), 0.22 + (i % 4) * 0.08); ctx.lineWidth = i % 3 ? 1 : 1.6;
            ctx.beginPath();
            for (let k = 0; k <= 14; k++) {
              const q = k / 14, ang = a0 + q * len, r = r0 * (1 - q * 0.62);
              const px = cx + Math.cos(ang) * rx * r, py = cy + Math.sin(ang) * ry * r;
              if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
            }
            ctx.stroke();
          }
          // the lip, breathing
          ctx.strokeStyle = rgba(mixHex(c, '#ffffff', 0.6), 0.45 + pulse * 0.3); ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.ellipse(cx, cy, rx - 0.5, ry - 0.5, 0, 0, TAU); ctx.stroke();
          // motes falling in
          for (let i = 0; i < 14; i++) {
            const k = (t * 0.45 + i / 14) % 1, ang = t * 1.3 + i * 2.4 + k * 2.2, r = 1 - k * 0.9;
            ctx.fillStyle = mixHex(c, '#ffffff', 0.7); ctx.globalAlpha = 0.9 * (1 - k) * (0.4 + (i % 3) * 0.3);
            ctx.fillRect(Math.round(cx + Math.cos(ang) * rx * r), Math.round(cy + Math.sin(ang) * ry * r), 1, 1);
          }
          ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = rgba(mixHex(c, '#000000', 0.6), 0.35); ctx.fillRect(cx - rx - 2, cy - ry - 2, rx * 2 + 4, ry * 2 + 4);
          ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = rgba(c, 0.18); ctx.lineWidth = 1;
          for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.ellipse(cx, cy, rx * (0.35 + i * 0.25), ry * (0.35 + i * 0.25), 0, p.t * 0.4 + i, p.t * 0.4 + i + 2.2); ctx.stroke(); }
        }
        ctx.restore();
        sprite(ctx, 'prop/gate', x, y + 1);
        if (p.on) glowDisc(ctx, cx, cy, 30, c, 0.08 + Math.sin(p.t * 3) * 0.03);
        return;
      }
      const cc = p.on ? c : '#3a4250';
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 13, y - 4, 26, 4); ctx.fillRect(x - 12, y - 34, 5, 31); ctx.fillRect(x + 7, y - 34, 5, 31); ctx.fillRect(x - 12, y - 38, 24, 6);
      ctx.fillStyle = cc; ctx.fillRect(x - 10, y - 20, 1, 3); ctx.fillRect(x + 9, y - 26, 1, 3); ctx.fillRect(x - 2, y - 36, 4, 2);
    },
    prompt: (p, g) => (p.on && g.props.filter((q) => q.type === 'teleporter' && q.on).length > 1 ? 'Travel' : null),
    interact: (p, g) => g.openTeleport(p),
    // the kit: a dim blue 200 px, 0.7 while unused; orange-red 240 px, 4 once woken
    light: (p) => (p.on ? { x: p.x, y: p.y - 29, r: KIT.light.teleportOn.r, color: '#ff6a3a', i: KIT.light.teleportOn.i, cast: true } : { x: p.x, y: p.y - 29, r: KIT.light.teleport.r, color: '#5a8aff', i: KIT.light.teleport.i, cast: true }),
  },
  exit: {
    init: (p, s, g) => { p.exit = s.exit; p.h = 52; p.w = 34; p.icon = 'exit'; p.dest = s.dest; p.color = s.dest && BIOMES[s.dest] ? BIOMES[s.dest].palette.accent : '#ffd76a'; },
    update: (p, g) => { if (!p.exit.locked && Math.random() < 0.3) { const a = rnd(0, TAU); g.fx.part({ x: p.x + Math.cos(a) * 11, y: p.y - 22 + Math.sin(a) * 18, vx: -Math.cos(a) * 14, vy: -Math.sin(a) * 22, life: 0.6, max: 0.6, size: 1.4, color: p.color, gravity: 0, drag: 0.5, glow: true, shrink: true }); } },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y), open = !p.exit.locked && !p.sealed;
      if (art('prop/exit')) {
        ctx.save();
        ctx.beginPath(); ctx.moveTo(x - 11, y); ctx.lineTo(x - 11, y - 32); ctx.quadraticCurveTo(x - 11, y - 48, x, y - 50); ctx.quadraticCurveTo(x + 11, y - 48, x + 11, y - 32); ctx.lineTo(x + 11, y); ctx.closePath();
        ctx.fillStyle = open ? '#05060a' : '#10131a'; ctx.fill(); ctx.clip();
        if (open) {
          for (let i = 0; i < 5; i++) { const k = (p.t * 0.5 + i / 5) % 1; ctx.globalAlpha = 0.55 * (1 - k); ctx.strokeStyle = p.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, y - 24, 12 * (1 - k), 24 * (1 - k), p.t * 0.6 + i, 0, TAU); ctx.stroke(); }
          ctx.globalAlpha = 0.3 + Math.sin(p.t * 2.4) * 0.08; ctx.fillStyle = p.color; ctx.fillRect(x - 12, y - 52, 24, 52);
        } else { ctx.fillStyle = '#2a303c'; for (let i = -8; i <= 8; i += 4) ctx.fillRect(x + i - 1, y - 50, 2, 50); ctx.fillRect(x - 11, y - 28, 22, 2); ctx.fillRect(x - 11, y - 12, 22, 2); }
        ctx.restore(); ctx.globalAlpha = 1;
        sprite(ctx, 'prop/exit', x, y + 1);
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.moveTo(x - 18, y); ctx.lineTo(x - 18, y - 30); ctx.quadraticCurveTo(x - 18, y - 52, x, y - 52); ctx.quadraticCurveTo(x + 18, y - 52, x + 18, y - 30); ctx.lineTo(x + 18, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#323a4a'; ctx.beginPath(); ctx.moveTo(x - 16, y); ctx.lineTo(x - 16, y - 30); ctx.quadraticCurveTo(x - 16, y - 50, x, y - 50); ctx.quadraticCurveTo(x + 16, y - 50, x + 16, y - 30); ctx.lineTo(x + 16, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = open ? '#05060a' : '#161a22'; ctx.beginPath(); ctx.moveTo(x - 11, y); ctx.lineTo(x - 11, y - 28); ctx.quadraticCurveTo(x - 11, y - 44, x, y - 44); ctx.quadraticCurveTo(x + 11, y - 44, x + 11, y - 28); ctx.lineTo(x + 11, y); ctx.closePath(); ctx.fill();
      if (open) {
        ctx.save(); ctx.clip();
        for (let i = 0; i < 5; i++) { const k = (p.t * 0.5 + i / 5) % 1; ctx.globalAlpha = 0.5 * (1 - k); ctx.strokeStyle = p.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, y - 22, 12 * (1 - k), 22 * (1 - k), p.t * 0.6 + i, 0, TAU); ctx.stroke(); }
        ctx.globalAlpha = 0.28 + Math.sin(p.t * 2.4) * 0.08; ctx.fillStyle = p.color; ctx.fillRect(x - 12, y - 46, 24, 46);
        ctx.restore(); ctx.globalAlpha = 1;
      } else { ctx.fillStyle = '#2a303c'; for (let i = -8; i <= 8; i += 4) ctx.fillRect(x + i - 1, y - 40 + Math.abs(i) * 0.6, 2, 40 - Math.abs(i) * 0.6); ctx.fillRect(x - 11, y - 24, 22, 2); ctx.fillRect(x - 11, y - 10, 22, 2); }
      ctx.fillStyle = open ? p.color : '#4a5464'; ctx.fillRect(x - 2, y - 51, 4, 3);
    },
    prompt: (p, g) => (p.exit.locked ? null : p.sealed ? 'Sealed' : 'Enter ' + g.destName(p.dest)),
    interact: (p, g) => g.takeExit(p),
    // tinted by the destination's colour, 140 px, 1.5
    light: (p) => (p.exit.locked || p.sealed ? null : { x: p.x, y: p.y - 22, r: KIT.light.exit.r, color: p.color, i: KIT.light.exit.i, cast: true }),
  },
  door: {
    init: (p, s, g) => {
      p.w = 8; p.h = T * 4; p.breakable = true; p.swing = 0; p.dir = 1;
      p.blocker = { x0: p.x - 4, x1: p.x + 4, y0: p.y - T * 4, y1: p.y, cx: p.x, open: false, door: p };
      g.level.blockers.push(p.blocker);
      p.open = (g2, dir, hard) => PROP_TYPES.door.openDoor(p, g2, dir, hard);
    },
    openDoor: (p, g, dir, hard) => {
      if (p.blocker.open || p.locked) return;
      p.blocker.open = true; p.breakable = false; p.dir = dir; p.hard = hard;
      g.audio.play(hard ? 'doorSmash' : 'door');
      if (hard) {
        // it bursts: the door itself in pieces, splinters, a cloud of dust and a hard stop
        p.shards = shatterDoor(p, dir);
        g.fx.stop(0.07); g.fx.addShake(6);
        g.fx.ring(p.x, p.y - 48, { r: 34, color: '#fff3d6', life: 0.22, width: 3 });
        g.fx.burst(p.x, p.y - 48, 14, { color: '#c89a68', speed: 320, spread: 1.4, dir: dir > 0 ? 0 : Math.PI, life: 0.35, size: 1.4, gravity: 600, drag: 2 });
        g.fx.dust(p.x + dir * 6, p.y - 4, 12, dir > 0 ? -0.4 : Math.PI + 0.4, '#9a8a7a');
        g.fx.dust(p.x, p.y - 50, 8, dir > 0 ? 0 : Math.PI, '#8a7a6a');
        // anyone standing behind it gets a faceful of door
        for (const e of g.enemies) if (!e.dead && !e.def.boss && (e.x - p.x) * dir > -6 && (e.x - p.x) * dir < 58 && Math.abs(e.y - p.y) < 50) { e.stunFor(2.2); e.vx += dir * 160; g.fx.sparks(e.x, e.y - e.h / 2, 0, 8, '#ffffff'); }
      }
    },
    hit: (p, g, dir) => PROP_TYPES.door.openDoor(p, g, dir, true),
    update: (p, g, dt) => {
      if (p.blocker.open && p.swing < 1) p.swing = Math.min(1, p.swing + dt * 4);
      if (!p.shards) return;
      for (const s of p.shards) {
        s.life -= dt; s.age += dt; s.sx = lerp(s.sx0, 1, Math.min(1, s.age / 0.2));
        if (s.rest) continue;
        s.vy += 900 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.rot += s.vr * dt;
        if (s.y > p.y - 3) {
          s.y = p.y - 3; s.vy *= -0.28; s.vx *= 0.55; s.vr *= 0.5;
          if (Math.abs(s.vy) < 30) { s.rest = true; s.vy = 0; }
        }
        if (g.level.solidAtPx(s.x, s.y - 2) && s.y < p.y - 6) { s.vx *= -0.3; s.x += s.vx * dt * 2; }
      }
      p.shards = p.shards.filter((s) => s.life > 0);
      if (!p.shards.length) p.shards = null;
    },
    draw: (p, ctx, g) => {
      const x = Math.round(p.x), y = Math.round(p.y), h = T * 4, flip = p.dir < 0;
      // the stone jamb the door hangs on, seen on edge like the door
      const frame = jambArt();
      if (frame) ctx.drawImage(frame, x - (frame.width >> 1), y + 1 - frame.height);
      if (p.hard && p.blocker.open) {            // smashed: only the frame and the flying pieces are left
        const im = art('prop/door_face');
        if (!im || !p.shards) return;
        for (const s of p.shards) {
          ctx.save();
          ctx.globalAlpha = clamp(s.life / 0.5, 0, 1);
          ctx.translate(Math.round(s.x), Math.round(s.y)); ctx.scale(s.sx, 1); ctx.rotate(s.rot);
          ctx.beginPath(); ctx.moveTo(s.poly[0][0], s.poly[0][1]); ctx.lineTo(s.poly[1][0], s.poly[1][1]); ctx.lineTo(s.poly[2][0], s.poly[2][1]); ctx.closePath(); ctx.clip();
          ctx.drawImage(im, -s.cx, -s.cy);
          ctx.restore();
        }
        return;
      }
      // closed it is seen on edge; it turns toward us as it swings open on its hinge at x
      if (p.swing === 0 ? sprite(ctx, 'prop/door_edge', x, y) : sprite(ctx, p.swing < 0.45 ? 'prop/door_turn' : 'prop/door_face', x - (flip ? -1 : 1) * 3, y, 1, 0, 1, flip)) return;
      const wv = Math.round(lerp(8, 30, p.swing)), ox = p.swing > 0 ? (p.dir > 0 ? 0 : -wv) : -4;
      ctx.fillStyle = '#07090d'; ctx.fillRect(x + ox - 1, y - h, wv + 2, h);
      ctx.fillStyle = p.swing > 0 ? '#4a3626' : '#6a4a30'; ctx.fillRect(x + ox, y - h + 1, wv, h - 1);
    },
  },
  bossDoor: {
    init: (p, s, g) => {
      p.w = 10; p.h = T * 4; p.drop = 0; p.locked = false;
      p.blocker = { x0: p.x - 5, x1: p.x + 5, y0: p.y - T * 4, y1: p.y, cx: p.x, open: true, door: p };
      g.level.blockers.push(p.blocker);
      p.open = () => {};
      p.hit = () => {};
    },
    update: (p, g, dt) => {
      const want = p.blocker.open ? 0 : 1;
      if (p.drop !== want) { p.drop = clamp(p.drop + (want ? 5 : -1.5) * dt, 0, 1); if (p.drop === 1 && want) { g.fx.addShake(6); g.fx.dust(p.x, p.y, 10); g.audio.play('slam'); } }
    },
    draw: (p, ctx, g) => {
      const x = Math.round(p.x), y = Math.round(p.y), h = T * 4, d = Math.round(h * (1 - p.drop * p.drop));
      ctx.save(); ctx.beginPath(); ctx.rect(x - 20, y - h, 40, h); ctx.clip();
      if (!sprite(ctx, 'prop/portcullis', x, y - d, 0.8)) {
        ctx.fillStyle = '#07090d'; ctx.fillRect(x - 6, y - h - d, 12, h);
        ctx.fillStyle = '#4a5464'; for (let i = -4; i <= 4; i += 4) ctx.fillRect(x + i - 1, y - h - d, 2, h); for (let k = 0; k < 5; k++) ctx.fillRect(x - 5, y - h - d + 6 + k * 19, 10, 2);
        ctx.fillStyle = '#8a93a0'; for (let i = -4; i <= 4; i += 4) ctx.fillRect(x + i - 1, y - d - 4, 2, 4);
      }
      ctx.restore();
    },
  },
  // Iron bars across a doorway, floor to lintel (5 cells). trialGate: a trial arena's bars, open
  // until game.updateTrials drops them. timedDoor: open until the run clock passes its minutes.
  // tollDoor: shut until opened at a toll (difficulty step) high enough.
  trialGate: {
    init: (p, s, g) => initBars(p, g, true),
    update: (p, g, dt) => updateBars(p, g, dt),
    draw: (p, ctx) => drawBars(ctx, p, '#5a6474', '#9aa6b8', null),
  },
  timedDoor: {
    init: (p, s, g) => {
      initBars(p, g, true);
      p.minutes = s.minutes || 2; p.rest = !!s.rest; p.passed = false; p.shut = false;
      // which side of the bars the treasure lies: the room's link to a deeper room
      const room = g.level.rooms[p.room], on = room && room.doors.find((d) => g.level.rooms[d.to].depth > room.depth);
      p.side = on ? Math.sign((on.x + 0.5) * T - p.x) || 1 : 1;
      // the rest stop's challenge door: open only if the level before was cleared in time
      if (p.rest) { p.last = g.run.lastLevelTime; if (!(p.last >= 0 && p.last <= p.minutes * 60)) { p.shut = true; p.blocker.open = false; p.drop = 1; } }
      g.timedDoors.push(p);
    },
    update: (p, g, dt) => {
      updateBars(p, g, dt);
      if (p.shut || p.passed) return;
      const pl = g.player, room = g.level.roomAtPx(pl.x, pl.y - 8);
      // past the bars: once through, the door stays open behind the hero
      if (room && room.id === p.room && (pl.x - p.x) * p.side > 14) { p.passed = true; return; }
      if (!p.rest && g.run.time > p.minutes * 60 && Math.abs(pl.x - p.x) > 16) {
        p.shut = true; p.blocker.open = false; g.toast('A timed door has shut.'); g.audio.play('deny');
      }
    },
    draw: (p, ctx, g) => {
      drawBars(ctx, p, '#6a5434', '#e0b860', 'hourglass');
    },
    prompt: (p, g) => {
      if (p.rest) return p.shut ? `Opens for a level cleared under ${p.minutes}:00` + (p.last >= 0 ? ` (yours ${fmtClock(p.last)})` : '') : 'Cleared in time: the way is open';
      if (p.passed) return null;
      return p.shut ? `Shut: it stayed open for ${p.minutes} minutes` : `Timed door: ${fmtClock(Math.max(0, p.minutes * 60 - g.run.time))} left`;
    },
    interact: (p, g) => { if (p.shut) g.audio.play('deny'); },
    light: (p) => (p.shut ? null : { x: p.x, y: p.y - 60, r: 60, color: '#e0b860', i: 0.8 }),
  },
  tollDoor: {
    init: (p, s, g) => { initBars(p, g, false); p.toll = s.toll || 0; },
    update: (p, g, dt) => updateBars(p, g, dt),
    draw: (p, ctx) => drawBars(ctx, p, '#3a5a5a', '#58d6c9', 'toll'),
    prompt: (p, g) => (p.blocker.open ? null : (g.run.difficulty || 0) >= p.toll ? `Open: the ${DIFFICULTY.names[p.toll]} holds this way` : `Sealed below the ${DIFFICULTY.names[p.toll]}`),
    interact: (p, g) => {
      if (p.blocker.open) return;
      if ((g.run.difficulty || 0) < p.toll) { g.audio.play('deny'); return; }
      p.blocker.open = true; g.audio.play('portal'); g.fx.addShake(3);
      g.toast(`The ${DIFFICULTY.names[p.toll]} opens a hidden way.`);
    },
    light: (p) => (p.blocker.open ? null : { x: p.x, y: p.y - 60, r: 54, color: '#58d6c9', i: 0.9 }),
  },
  // [m] a story room's lore stone: read it for a few lines about the citadel (world/lore.js)
  loreStone: {
    init: (p, s) => { p.w = 18; p.h = 30; p.lore = s.lore; p.icon = 'npc'; },
    draw: (p, ctx, g) => {
      const x = Math.round(p.x), y = Math.round(p.y), read = (g.meta.lore || []).includes(p.lore);
      ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.moveTo(x - 9, y); ctx.lineTo(x - 8, y - 24); ctx.quadraticCurveTo(x, y - 33, x + 8, y - 24); ctx.lineTo(x + 9, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4a5260'; ctx.beginPath(); ctx.moveTo(x - 8, y); ctx.lineTo(x - 7, y - 23); ctx.quadraticCurveTo(x, y - 31, x + 7, y - 23); ctx.lineTo(x + 8, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5e6878'; ctx.fillRect(x - 7, y - 22, 3, 21);
      const glow = read ? '#7a8a9a' : '#9af0e0';
      ctx.fillStyle = glow; for (let k = 0; k < 4; k++) ctx.fillRect(x - 4, y - 20 + k * 4, 2 + ((k * 5 + 3) % 6), 1);
      if (!read) glowDisc(ctx, x, y - 14, 12, '#58d6c9', 0.12 + Math.sin(p.t * 2.2) * 0.05);
    },
    prompt: () => 'Read',
    interact: (p, g) => g.readLore(p.lore),
    light: (p, g) => ((g.meta.lore || []).includes(p.lore) ? null : { x: p.x, y: p.y - 14, r: 50, color: '#58d6c9', i: 0.7 }),
  },
  urn: {
    init: (p, s) => { p.w = 13; p.h = 17; p.breakable = true; p.loot = s.loot; p.kindV = (Math.random() * 3) | 0; },
    hit: (p, g, dir) => {
      p.dead = true; g.fx.debris(p.x, p.y - 8, 10, '#6a5a4a'); g.fx.dust(p.x, p.y - 4, 5); g.audio.play('pot');
      if (p.loot === 'brass') dropBrass(g, p.x, p.y - 6, Math.round(rnd(4, 9) * (1 + (g.biome.depth || 0))));
      else if (p.loot === 'food') g.pickups.push({ type: 'food', x: p.x, y: p.y, t: 0 });
    },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (sprite(ctx, ['prop/urn', 'prop/urn_b', 'prop/crate'][p.kindV], x, y + 1, p.kindV === 0 ? 0.84 : 1)) return;
      if (p.kindV === 2) {            // crate
        ctx.fillStyle = '#07090d'; ctx.fillRect(x - 8, y - 15, 16, 15); ctx.fillStyle = '#6a4a30'; ctx.fillRect(x - 7, y - 14, 14, 13);
        ctx.fillStyle = '#4a3220'; ctx.fillRect(x - 7, y - 14, 14, 2); ctx.fillRect(x - 7, y - 3, 14, 2); ctx.fillRect(x - 1, y - 14, 2, 13);
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.ellipse(x, y - 7, 7, 8, 0, 0, TAU); ctx.fill(); ctx.fillRect(x - 4, y - 17, 8, 4);
      ctx.fillStyle = p.kindV ? '#6a5a4a' : '#5a5f6e'; ctx.beginPath(); ctx.ellipse(x, y - 7, 6, 7, 0, 0, TAU); ctx.fill(); ctx.fillRect(x - 3, y - 16, 6, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x - 4, y - 11, 2, 6);
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 5, y - 6, 10, 1);
    },
  },
  chest: {
    // what it holds comes from world/loot.js: item kind and level, resonance, mimic, curse upgrade and gem
    init: (p, s) => {
      p.w = 24; p.h = 18; p.opened = false; p.level = s.level; p.item = s.item; p.currency = s.currency || 0; p.mimic = !!s.mimic; p.quality = s.quality || 0; p.gem = s.gem; p.icon = 'chest'; p.lid = 0; p.cursed = s.type === 'cursedChest'; p.bite = 0;
      // the treasure room's own chest (decor pass): twice the size, on a plinth
      p.grand = !!s.grand && !p.cursed;
      if (p.grand) { p.w = 50; p.h = 46; p.box = [p.x - 50, p.y - 90, 100, 100]; }
    },
    update: (p, g, dt) => {
      if (p.opened && p.lid < 1) p.lid = Math.min(1, p.lid + dt * 6);
      if (p.bite > 0) p.bite = Math.max(0, p.bite - dt);
      if (p.cursed && !p.opened && Math.random() < 0.2) g.fx.part({ x: p.x + rnd(-10, 10), y: p.y - rnd(0, 16), vx: 0, vy: -rnd(10, 30), life: 0.8, max: 0.8, size: 1.4, color: '#ff5a8a', gravity: -10, drag: 0.5, glow: true, shrink: true });
    },
    draw: (p, ctx) => {
      // a mimic snaps its lid a few times when opened
      const snap = p.bite > 0 ? Math.round(Math.abs(Math.sin(p.bite * 26)) * 3) : 0;
      const x = Math.round(p.x + (p.bite > 0 ? Math.sin(p.bite * 60) * 1.5 : 0)), y = Math.round(p.y - snap), c = p.cursed ? ['#3a1a2e', '#5a2444', '#ff5a8a'] : ['#4a3220', '#6a4a30', '#e0a83a'];
      if (p.grand) {
        const A = grandChestArt(), px = Math.round(p.x), py = Math.round(p.y), top = py - A.plinthH;
        ctx.drawImage(A.plinth, px - (A.plinthW >> 1) - 1, top - 1);
        const open = p.lid > 0.25, pic = open ? A.open : A.closed, h = open ? A.openH : A.closedH;
        ctx.drawImage(pic, x - (A.w >> 1) - 1, top - h - 1 - snap);
        if (p.opened && p.lid < 1) glowDisc(ctx, x, top - 20, 30 * (1 - p.lid), c[2], 0.7);
        else if (!p.opened) {
          glowDisc(ctx, x, top - 16, 22, c[2], 0.06 + Math.sin(p.t * 2.5) * 0.03);
          // a gold glint along the lid's seam, pulsing over 1.5 s
          ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.22 + 0.22 * Math.sin(p.t * TAU / 1.5);
          ctx.fillStyle = '#ffd870'; ctx.fillRect(x - 21, top - A.closedH + 11, 42, 2);
          ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        }
        return;
      }
      if (sprite(ctx, 'prop/' + (p.cursed ? 'cursed' : 'chest') + (p.lid > 0.25 ? '_open' : ''), x, y + 1)) {
        if (p.opened && p.lid < 1) glowDisc(ctx, x, y - 14, 18 * (1 - p.lid), c[2], 0.7);
        else if (!p.opened) glowDisc(ctx, x, y - 10, 13, c[2], 0.07 + Math.sin(p.t * 2.5) * 0.03);
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 13, y - 12, 26, 12);
      ctx.fillStyle = c[1]; ctx.fillRect(x - 12, y - 11, 24, 10);
      ctx.fillStyle = c[0]; ctx.fillRect(x - 12, y - 5, 24, 1);
      ctx.fillStyle = c[2]; ctx.fillRect(x - 12, y - 11, 2, 10); ctx.fillRect(x + 10, y - 11, 2, 10);
      const up = Math.round(p.lid * 8);
      ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.moveTo(x - 13, y - 11 - up); ctx.quadraticCurveTo(x, y - 24 - up, x + 13, y - 11 - up); ctx.closePath(); ctx.fill();
      ctx.fillStyle = c[1]; ctx.beginPath(); ctx.moveTo(x - 12, y - 12 - up); ctx.quadraticCurveTo(x, y - 22 - up, x + 12, y - 12 - up); ctx.closePath(); ctx.fill();
      if (p.opened) { ctx.fillStyle = '#05060a'; ctx.fillRect(x - 11, y - 12 - up + 1, 22, up); if (p.lid < 1) glowDisc(ctx, x, y - 12, 14 * (1 - p.lid), c[2], 0.6); }
      else { ctx.fillStyle = c[2]; ctx.fillRect(x - 2, y - 13, 4, 5); ctx.fillStyle = '#07090d'; ctx.fillRect(x - 0.5, y - 11, 1, 2); }
    },
    prompt: (p) => (p.opened ? null : p.cursed ? 'Open the cursed chest' : 'Open'),
    interact: (p, g) => g.openChest(p),
    // the chest's light, at its lid (the kit: 90 px, 1.5; a cursed chest keeps its small pink glow)
    light: (p) => {
      if (p.opened) return null;
      if (p.cursed) return { x: p.x, y: p.y - 8, r: 64, color: '#ff5a8a', i: 1.4 };
      const A = p.grand ? grandChestArt() : null;
      return { x: p.x, y: p.y - (A ? A.plinthH + A.closedH - 12 : 12), r: CHEST_LIGHT.r, color: '#e0a83a', i: CHEST_LIGHT.i };
    },
  },
  // A biome's own fixture (decor pass, world/decor.js DRESS) or one of the wall's features (FEATURES): a
  // picture from render/dress.js on the props layer, lit by the scene, under the actors, with its shadow on
  // the wall. Some drip; a crucible glows.
  dress: {
    init: (p, s) => {
      p.dk = s.kind; p.seed = s.seed || 0; p.flip = !!s.flip; p.drips = [];
      p.o = s.sz || s.mat ? { sz: s.sz, mat: s.mat, gilt: s.gilt } : null;
      p.ax = p.x; p.ay = p.y;
      const a = p.a = dressArt(p.dk, p.seed, p.flip, p.o);
      if (a) {
        p.w = a.w; p.h = a.h; p.box = [p.x + a.dx - 6, p.y + a.dy - 4, a.w + 14, a.h + 40]; p.spec = a.spec;
        p.sil = a.spec.at === 'ground' ? null : a.sil();
        // a tall piece is culled by its middle, so it shows while any of it is on screen
        if (a.h > 80) p.y = p.ay + a.dy + a.h / 2;
      }
    },
    update: (p, g, dt) => {
      const D = p.spec && p.spec.drip; if (!D) return;
      // a drop gathers, falls to the floor below and is gone
      if (Math.random() < dt * 0.9) {
        const dx = D.x[Math.floor(Math.random() * D.x.length)] * (p.flip ? -1 : 1), x = p.ax + dx, y = p.ay + D.y;
        let floor = y + 4; while (floor < y + 400 && !g.level.solidAtPx(x, floor)) floor += 4;
        p.drips.push({ x: Math.round(x), y, vy: 0, end: Math.floor(floor / 4) * 4, hang: 0.5 + Math.random() * 0.6 });
      }
      for (const d of p.drips) { if (d.hang > 0) { d.hang -= dt; continue; } d.vy += 700 * dt; d.y += d.vy * dt; }
      p.drips = p.drips.filter((d) => d.y < d.end);
    },
    draw: (p, ctx) => {
      const a = p.a; if (!a) return;
      const x = Math.round(p.ax) + a.dx, y = Math.round(p.ay) + a.dy;
      backShadow(ctx, a.cv, p.sil, x, y, a.spec.at, Math.round(p.ay));
      ctx.drawImage(a.cv, x, y);
      const G = a.spec.glow;
      if (G) {
        const k = 0.75 + Math.sin(p.t * 3.1) * 0.15 + Math.sin(p.t * 7.3) * 0.08;
        glowDisc(ctx, p.ax, p.ay + G.y, 9, '#ffb050', 0.16 * k);
      }
      // a coin catching the light now and then
      const GL = a.spec.glint;
      if (GL) {
        const ph = (p.t * 0.45 + p.seed * 0.37) % 1, k = Math.floor(p.t * 0.45 + p.seed * 0.37) % GL.length;
        if (ph < 0.09) {
          const [gx, gy] = GL[k], sx = x + (p.flip ? a.w - 1 - gx : gx), sy = y + gy, l = ph < 0.03 || ph > 0.06 ? 1 : 2;
          ctx.fillStyle = '#fff4c8'; ctx.fillRect(sx, sy - l, 1, 2 * l + 1); ctx.fillRect(sx - l, sy, 2 * l + 1, 1);
        }
      }
      for (const d of p.drips) { ctx.fillStyle = '#b8e0ee'; ctx.globalAlpha = 0.85; ctx.fillRect(d.x, Math.round(d.y), 1, d.hang > 0 ? 1 : 2); ctx.globalAlpha = 1; }
    },
    light: (p) => { const G = p.spec && p.spec.glow; return G ? { x: p.ax, y: p.ay + G.y, r: G.r, color: G.color, i: flicker(G.i, p.t, p.seed), flame: true } : null; },
  },
  // One of the kit's painted pieces as a back prop (decor pass): an arch or alcove standing on the floor,
  // a niche, tapestry, shelf or pipes on the wall, a statue or grave.
  kitpiece: {
    init: (p, s, g) => {
      p.key = s.key; p.at = s.at || 'ground'; p.flip = !!s.flip; p.scale = s.scale || 1; p.ax = p.x; p.ay = p.y;
      p.pal = g.palette; p.kitName = (g.palette && g.palette.kit) || 'hall';
      p.box = [p.x - 60, p.y - (p.at === 'ground' ? 180 : 60), 120, p.at === 'ground' ? 190 : 120];
      if (p.at === 'ground') p.y = p.ay - 60;
    },
    draw: (p, ctx) => {
      const a = p.a || (p.a = kitPieceArt(p.key, p.kitName, p.pal, p.scale, p.flip)); if (!a) return;
      // standing: bottom centre on the floor (2 px into it, as the renderer set them); on the wall: centred
      const x = Math.round(p.ax - a.w / 2), y = p.at === 'ground' ? Math.round(p.ay) + 3 - a.h : Math.round(p.ay - a.h / 2);
      if (p.at === 'ground') backShadow(ctx, { width: a.w + 2 }, null, x - 1, y, 'ground', Math.round(p.ay));
      else { ctx.globalAlpha = 0.36; ctx.drawImage(a.sil, x + 2, y + 2); ctx.globalAlpha = 1; }
      ctx.drawImage(a.cv, x, y);
    },
  },
  // A mark on the back wall (decor pass, the biome's DECALS): spalled stone, a crack, damp, soot...
  decal: {
    init: (p, s) => { p.dk = s.kind; p.seed = s.seed || 0; p.dw = s.w || 3; p.dh = s.h || 3; p.box = [p.x - p.dw * 12 - 4, p.y - p.dh * 12 - 4, p.dw * 24 + 8, p.dh * 24 + 8]; },
    draw: (p, ctx, g) => {
      const a = p.a || (p.a = decalArt(p.dk, p.seed, p.dw, p.dh, g.palette || {}));
      ctx.globalAlpha = a.alpha; ctx.drawImage(a.cv, Math.round(p.x - a.w / 2), Math.round(p.y - a.h / 2)); ctx.globalAlpha = 1;
    },
  },
  // The Bellfounder's furnace mouths (decor pass, its boss arena): a brick housing 3x2 cells with the fire
  // in its mouth, sparks going up, and its own light, a brazier's 200 / 2, flickering.
  furnaceMouth: {
    init: (p, s) => {
      p.seed = s.seed || 0; p.flip = !!s.flip; p.phase = s.phase || 0;
      p.a = dressArt('furnace', p.seed, p.flip);
      p.mx = p.x + (p.flip ? -2 : 2); p.my = p.y - 16;
      p.box = [p.x - 50, p.y - 90, 100, 100];
    },
    update: (p, g) => { if (Math.random() < 0.22) g.fx.part({ x: p.mx + rnd(-12, 12), y: p.my - 8, vx: rnd(-8, 8), vy: -rnd(24, 60), life: 0.9, max: 0.9, size: 1.3, color: '#ffb050', gravity: -24, drag: 1, glow: true, shrink: true }); },
    draw: (p, ctx) => {
      const a = p.a; if (!a) return;
      const x = Math.round(p.x) + a.dx, y = Math.round(p.y) + a.dy;
      backShadow(ctx, a.cv, null, x, y, 'ground', Math.round(p.y));
      ctx.drawImage(a.cv, x, y);
      const k = 0.78 + Math.sin(p.t * 5.3 + p.phase) * 0.12 + Math.sin(p.t * 11.7 + p.phase * 2) * 0.06;
      glowDisc(ctx, p.mx, p.my + 2, 16, '#ff9a3a', 0.26 * k);
    },
    light: (p) => ({ x: p.mx, y: p.my - 6, r: KIT.light.brazier.r, color: '#ff8a3a', i: flicker(KIT.light.brazier.i - 0.25, p.t, p.phase), flame: true }),
  },
  // and the casting pit in its floor, metal still glowing in the mould's mouth: a light of 160 / 2 at its lip
  mouldPit: {
    init: (p, s) => { p.seed = s.seed || 0; p.a = dressArt('mouldpit', p.seed, false); p.box = [p.x - 70, p.y - 60, 140, 70]; },
    update: (p, g) => { if (Math.random() < 0.1) g.fx.part({ x: p.x + rnd(-44, 44), y: p.y - 6, vx: rnd(-4, 4), vy: -rnd(10, 30), life: 1.1, max: 1.1, size: 1.1, color: '#ff9a3a', gravity: -10, drag: 1, glow: true, shrink: true }); },
    draw: (p, ctx) => {
      const a = p.a; if (!a) return;
      ctx.drawImage(a.cv, Math.round(p.x) + a.dx, Math.round(p.y) + a.dy);
      const k = 0.8 + Math.sin(p.t * 2.2) * 0.12;
      for (const dx of [-30, 0, 30]) glowDisc(ctx, p.x + dx, p.y - 5, 12, '#ff8a3a', 0.16 * k);
    },
    light: (p) => ({ x: p.x, y: p.y - 6, r: 160, color: '#ff8a3a', i: 1.84 + Math.sin(p.t * 2.2) * 0.16, flame: true }),
  },
  scroll: {
    init: (p) => { p.w = 18; p.h = 30; p.used = false; p.icon = 'scroll'; },
    update: (p, g) => { if (!p.used && Math.random() < 0.15) g.fx.part({ x: p.x + rnd(-5, 5), y: p.y - 24, vx: 0, vy: -rnd(8, 26), life: 0.9, max: 0.9, size: 1.2, color: '#ffe9a8', gravity: -8, drag: 0.4, glow: true, shrink: true }); },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (art('prop/pedestal')) {
        sprite(ctx, 'prop/pedestal', x, y + 1);
        if (p.used) return;
        const b = Math.round(Math.sin(p.t * 2.4) * 2), k = ['fervor', 'cunning', 'resolve'][Math.floor(p.t / 1.6) % 3];
        glowDisc(ctx, x, y - 28 + b, 10, '#ffe9a8', 0.14 + Math.sin(p.t * 3) * 0.04);
        sprite(ctx, 'pick/scroll_' + k, x, y - 28 + b, 1, 0.5, 0.5);
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 8, y - 4, 16, 4); ctx.fillRect(x - 5, y - 14, 10, 11); ctx.fillRect(x - 8, y - 17, 16, 4);
      ctx.fillStyle = '#3a4250'; ctx.fillRect(x - 7, y - 3, 14, 2); ctx.fillRect(x - 4, y - 13, 8, 10); ctx.fillRect(x - 7, y - 16, 14, 2);
      if (p.used) return;
      const b = Math.round(Math.sin(p.t * 2.4) * 2);
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 7, y - 31 + b, 14, 9);
      ctx.fillStyle = '#f0e2b8'; ctx.fillRect(x - 5, y - 30 + b, 10, 7);
      ctx.fillStyle = '#c8a860'; ctx.fillRect(x - 6, y - 30 + b, 2, 7); ctx.fillRect(x + 4, y - 30 + b, 2, 7);
      ctx.fillStyle = '#8a6a40'; ctx.fillRect(x - 3, y - 28 + b, 6, 1); ctx.fillRect(x - 3, y - 26 + b, 4, 1);
    },
    prompt: (p) => (p.used ? null : 'Read the scroll'),
    interact: (p, g) => g.menuScroll(p),
    light: (p) => (p.used ? null : { x: p.x, y: p.y - 26, r: 58, color: '#ffe9a8', i: 1.4 }),
  },
  item: {
    init: (p, s) => { p.item = s.item; p.price = s.price || 0; p.stand = !!s.stand; p.w = 20; p.h = 26; p.vy = s.pop ? -220 : 0; p.vx = s.pop ? rnd(-50, 50) : 0; p.floor = s.y; p.y = s.pop ? s.y - 8 : s.y; p.icon = p.price ? 'shop' : null; },
    update: (p, g, dt) => {
      if (p.y < p.floor || p.vy < 0) { p.vy += 900 * dt; p.y += p.vy * dt; const nx = p.x + p.vx * dt; if (!g.level.solidAtPx(nx + Math.sign(p.vx) * 8, p.y - 8)) p.x = nx; if (p.y >= p.floor) { p.y = p.floor; p.vy = 0; p.vx = 0; } }
      const col = RARITY[p.item.rarity].color;
      if (p.item.rarity > 0 && Math.random() < 0.06 * p.item.rarity) g.fx.part({ x: p.x + rnd(-6, 6), y: p.y - rnd(8, 22), vx: 0, vy: -rnd(10, 30), life: 0.7, max: 0.7, size: 1.2, color: col, gravity: -10, drag: 0.5, glow: true, shrink: true });
    },
    draw: (p, ctx) => {
      const stand = (p.price || p.stand) && art('prop/pedestal');
      const x = Math.round(p.x), b = Math.sin(p.t * 2.6) * 2, y = Math.round(p.y - (stand ? 30 : 15) + b), col = RARITY[p.item.rarity].color;
      if (stand) sprite(ctx, 'prop/pedestal', x, Math.round(p.y) + 1);
      else if (p.price) { ctx.fillStyle = '#07090d'; ctx.fillRect(x - 9, Math.round(p.y) - 5, 18, 5); ctx.fillStyle = '#5a4030'; ctx.fillRect(x - 8, Math.round(p.y) - 4, 16, 3); }
      glowDisc(ctx, x, y, 11, col, 0.16 + Math.sin(p.t * 3) * 0.04);
      if (!stand) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, Math.round(p.y) - (p.price ? 6 : 1), 7, 2, 0, 0, TAU); ctx.fill(); }
      drawItemIcon(ctx, p.item, x, y, 1);
    },
    prompt: (p, g) => (p.price ? `Buy · ${p.price.toLocaleString('en-US')} brass` : p.stand ? 'Take from the altar' : 'Take'),
    interact: (p, g) => g.takeItem(p),
    // the legendary altar: gold, flickering, 160 px, 2.2
    light: (p) => (p.stand ? { x: p.x, y: p.y - 30, r: KIT.light.legendary.r, color: '#ffd76a', i: flicker(KIT.light.legendary.i, p.t, p.x * 0.01), cast: true } : { x: p.x, y: p.y - (p.price ? 30 : 15), r: KIT.light.itemAltar.r + p.item.rarity * 10, color: RARITY[p.item.rarity].color, i: KIT.light.itemAltar.i * (0.6 + p.item.rarity * 0.15) }),
  },
  merchant: {
    init: (p) => { p.facing = 1; p.w = 60; p.h = 50; p.line = 0; },
    update: (p, g) => { p.facing = Math.sign(g.player.x - p.x) || 1; },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      const f = Math.sin(p.t * 7) * 0.4 + Math.sin(p.t * 17) * 0.3;
      // the pitch is set up against the back wall, a shade darker than what stands in front of it, and
      // the trader stands before its counter, turned to whoever comes; the lanterns breathe
      const pitch = pitchArt();
      if (pitch && art('prop/merchant')) {
        ctx.drawImage(pitch, x - (pitch.width >> 1), y + 1 - pitch.height);
        glowDisc(ctx, x - 48, y - 36, 5 + f, '#ffb060', 0.22); glowDisc(ctx, x + 37, y - 36, 5 - f, '#ffb060', 0.22);
        const mx = x - 92, bob = Math.round(Math.sin(p.t * 1.6) * 0.6);
        sprite(ctx, 'prop/merchant', mx, y + 1 + bob, 1, 0.5, 1, p.facing > 0);
        glowDisc(ctx, mx + (p.facing > 0 ? 13 : -13), y - 30 + bob, 4 + f, '#ffc070', 0.3);
        return;
      }
      if (sprite(ctx, 'prop/shop', x + 10, y + 1)) {
        const f = Math.sin(p.t * 7) * 0.4 + Math.sin(p.t * 17) * 0.3;
        glowDisc(ctx, x - 25, y - 50, 6 + f, '#ffb060', 0.22); glowDisc(ctx, x + 22, y - 48, 6 - f, '#ffb060', 0.22);
        return;
      }
      npc(ctx, p, 'merchant');
    },
    light: (p) => ({ x: p.x, y: p.y - 46, r: KIT.light.shop.r, color: '#ffb060', i: KIT.light.shop.i, cast: true }),
    prompt: () => 'Talk',
    interact: (p, g) => { const lines = ['"Brass spends the same on either side of the grave."', '"Everything here washed up. Like you."', '"No refunds. No resurrections. Well - one of those."', '"The bell tolls, the shelves refill. Do not ask."']; g.toast(lines[p.line++ % lines.length]); },
  },
  root: {
    init: (p, s) => { p.w = 20; p.h = 14; p.grown = !!s.grown; },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (art('ink/sapling')) {
        sprite(ctx, 'ink/sapling', x, y + 1, p.grown ? 1 : 0.7);
        if (!p.grown) glowDisc(ctx, x, y - 10, 2 + Math.sin(p.t * 2), '#58d6c9', 0.5 + Math.sin(p.t * 2) * 0.25);
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.ellipse(x, y - 3, 9, 5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = p.grown ? '#3f7a4a' : '#4a4238'; ctx.beginPath(); ctx.ellipse(x, y - 3, 8, 4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = p.grown ? '#6fc48a' : '#6a5e4e'; ctx.fillRect(x - 4, y - 6, 3, 2); ctx.fillRect(x + 2, y - 5, 2, 2);
      if (!p.grown) { ctx.fillStyle = '#58d6c9'; ctx.globalAlpha = 0.4 + Math.sin(p.t * 2) * 0.2; ctx.fillRect(x - 1, y - 8, 2, 2); ctx.globalAlpha = 1; }
    },
    prompt: (p) => (p.grown ? null : 'Examine'),
    interact: (p, g) => g.toast('A sleeping root. It would climb for the right sigil.'),
  },
  tuner: {
    init: (p) => { p.facing = -1; p.w = 22; p.h = 36; p.icon = 'npc'; },
    update: (p, g) => { p.facing = Math.sign(g.player.x - p.x) || 1; },
    draw: (p, ctx) => {
      npc(ctx, p, 'tuner', { weapon: 'staff' });
    },
    prompt: () => 'Speak with the Tuner',
    interact: (p, g) => g.menuTuner(p),
    light: (p) => ({ x: p.x, y: p.y - 30, r: 60, color: '#58d6c9', i: 0.8 }),
  },
  riteAltar: {
    init: (p) => { p.w = 26; p.h = 30; p.used = false; },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (sprite(ctx, 'prop/altar', x, y + 1)) {
        if (p.used) return;
        for (let i = 0; i < 3; i++) { const a = p.t * 1.2 + i * TAU / 3, cx = x + Math.cos(a) * 11, cy = y - 44 + Math.sin(a) * 3; glowDisc(ctx, cx, cy, 3.4, '#b684f5', 0.35); ctx.fillStyle = '#e6d0ff'; ctx.fillRect(Math.round(cx) - 1, Math.round(cy) - 1, 2, 2); }
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 13, y - 5, 26, 5); ctx.fillRect(x - 9, y - 16, 18, 12); ctx.fillRect(x - 12, y - 20, 24, 5);
      ctx.fillStyle = '#3a4250'; ctx.fillRect(x - 12, y - 4, 24, 3); ctx.fillRect(x - 8, y - 15, 16, 11); ctx.fillRect(x - 11, y - 19, 22, 3);
      if (p.used) return;
      for (let i = 0; i < 3; i++) { const a = p.t * 1.2 + i * TAU / 3, cx = x + Math.cos(a) * 9, cy = y - 30 + Math.sin(a) * 3; glowDisc(ctx, cx, cy, 3.4, '#b684f5', 0.35); ctx.fillStyle = '#e6d0ff'; ctx.fillRect(Math.round(cx) - 1, Math.round(cy) - 1, 2, 2); }
    },
    prompt: (p) => (p.used ? null : 'Choose a rite'),
    interact: (p, g) => g.menuRites(p),
    light: (p) => (p.used ? null : { x: p.x, y: p.y - 36, r: 64, color: '#b684f5', i: 1.2 }),
  },
  forge: {
    init: (p) => { p.w = 30; p.h = 26; },
    update: (p, g) => { if (Math.random() < 0.2) g.fx.part({ x: p.x - 6 + rnd(-4, 4), y: p.y - 16, vx: rnd(-10, 10), vy: -rnd(30, 70), life: 0.6, max: 0.6, size: 1.4, color: '#ffb060', gravity: -30, drag: 1, glow: true, shrink: true }); },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (sprite(ctx, 'prop/forge', x, y + 1)) return;
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 16, y - 18, 20, 18); ctx.fillStyle = '#3a3038'; ctx.fillRect(x - 15, y - 17, 18, 16);
      ctx.fillStyle = '#ff8a3a'; ctx.fillRect(x - 12, y - 12, 12, 7); ctx.fillStyle = '#ffe9a8'; ctx.fillRect(x - 10, y - 10 + Math.round(Math.sin(p.t * 9)), 8, 3);
      ctx.fillStyle = '#07090d'; ctx.fillRect(x + 6, y - 9, 12, 4); ctx.fillRect(x + 9, y - 6, 6, 6); ctx.fillStyle = '#5a6270'; ctx.fillRect(x + 7, y - 8, 10, 2); ctx.fillRect(x + 10, y - 6, 4, 5);
    },
    prompt: () => 'Temper your gear',
    interact: (p, g) => g.menuForge(p),
    light: (p) => ({ x: p.x - 6, y: p.y - 10, r: KIT.light.brazier.r, color: '#ff8a3a', i: KIT.light.brazier.i, cast: true }),
  },
  fountain: {
    init: (p) => { p.w = 30; p.h = 26; p.used = false; },
    update: (p, g) => { if (!p.used && Math.random() < 0.3) g.fx.part({ x: p.x + rnd(-2, 2), y: p.y - (art('prop/fountain') ? 34 : 22), vx: rnd(-22, 22), vy: -rnd(20, 50), life: 0.5, max: 0.5, size: 1.4, color: '#9ae8ff', gravity: 300, drag: 0.5, glow: true, shrink: true }); },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (sprite(ctx, 'prop/fountain', x, y + 1)) return;
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 15, y - 9, 30, 9); ctx.fillRect(x - 3, y - 22, 6, 14);
      ctx.fillStyle = '#3a4250'; ctx.fillRect(x - 14, y - 8, 28, 7); ctx.fillRect(x - 2, y - 21, 4, 13);
      ctx.fillStyle = p.used ? '#1c2430' : '#58d6c9'; ctx.fillRect(x - 12, y - 8, 24, 2);
      if (!p.used) { ctx.fillStyle = '#bff5ee'; ctx.fillRect(x - 12 + ((p.t * 14) % 20 | 0), y - 8, 3, 1); }
    },
    prompt: (p) => (p.used ? null : 'Drink'),
    // [m] the difficulty step breaks it: 0 intact (flask and half your health), 1-2 the flask only,
    // 3 one draught, 4+ dry
    interact: (p, g) => {
      const pl = g.player, lock = diffStep('fountain', g.run.difficulty || 0);
      p.used = true;
      if (lock >= 4) { g.toast('The fountain is dry.'); g.audio.play('deny'); return; }
      if (lock >= 3) pl.flask = Math.min(pl.flaskMax, pl.flask + 1); else pl.flask = pl.flaskMax;
      if (lock === 0) { pl.heal(Math.round(pl.maxHp * 0.5)); pl.rally = 0; }
      g.fx.burst(pl.x, pl.y - 20, 18, { color: '#58d6c9', speed: 80, life: 0.7, gravity: -120, glow: true }); g.audio.play('heal');
      g.toast(lock >= 3 ? 'A trickle: one draught.' : lock ? 'The basin is cracked, but your flask is full again.' : 'Your flask is full again.');
    },
    // full: 250 px, 2; drunk dry: 200 px, 0.5
    light: (p) => (p.used ? { x: p.x, y: p.y - 12, r: KIT.light.fountainEmpty.r, color: '#58d6c9', i: KIT.light.fountainEmpty.i, cast: true } : { x: p.x, y: p.y - 12, r: KIT.light.fountain.r, color: '#58d6c9', i: KIT.light.fountain.i, cast: true }),
  },
  sigil: {
    init: (p, s) => { p.sigil = s.sigil; p.w = 20; p.h = 30; p.icon = 'sigil'; },
    update: (p, g) => { if (Math.random() < 0.4) { const a = rnd(0, TAU); g.fx.part({ x: p.x + Math.cos(a) * 16, y: p.y - 22 + Math.sin(a) * 16, vx: -Math.cos(a) * 26, vy: -Math.sin(a) * 26, life: 0.55, max: 0.55, size: 1.5, color: '#58d6c9', gravity: 0, drag: 0.3, glow: true, shrink: true }); } },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y - 22 + Math.sin(p.t * 2) * 3);
      glowDisc(ctx, x, y, 14, '#58d6c9', 0.2);
      if (sprite(ctx, 'pick/sigil_' + p.sigil, x, y, 1, 0.5, 0.5)) return;
      ctx.save(); ctx.translate(x, y); ctx.rotate(p.t * 0.8);
      ctx.strokeStyle = '#07090d'; ctx.lineWidth = 4; ctx.strokeRect(-6, -6, 12, 12); ctx.strokeStyle = '#58d6c9'; ctx.lineWidth = 2; ctx.strokeRect(-6, -6, 12, 12);
      ctx.restore();
      ctx.fillStyle = '#e8fffb'; if (p.sigil === 'rootcall') { ctx.fillRect(x - 1, y - 4, 2, 8); ctx.fillRect(x - 3, y - 2, 2, 2); ctx.fillRect(x + 1, y, 2, 2); } else { ctx.fillRect(x - 3, y - 3, 6, 2); ctx.fillRect(x - 1, y - 1, 2, 5); }
    },
    prompt: () => 'Take the sigil',
    interact: (p, g) => g.takeSigil(p),
    light: () => null,
  },
};
PROP_TYPES.cursedChest = PROP_TYPES.chest;

export class Prop {
  constructor(g, s) {
    this.type = s.type; this.x = s.x; this.y = s.y; this.w = 16; this.h = 24; this.room = s.room;
    this.dead = false; this.breakable = false; this.t = rnd(0, 10); this.kind = PROP_TYPES[s.type];
    if (this.kind.init) this.kind.init(this, s, g);
    if (!this.hit) this.hit = (g2, dir, melee) => { if (this.kind.hit) this.kind.hit(this, g2, dir, melee); };
  }
  update(g, dt) { this.t += dt; if (this.kind.update) this.kind.update(this, g, dt); }
  draw(ctx, g) { this.kind.draw(this, ctx, g); }
  prompt(g) { return this.kind.prompt ? this.kind.prompt(this, g) : null; }
  interact(g) { if (this.kind.interact) this.kind.interact(this, g); }
  light(g) { return this.kind.light ? this.kind.light(this, g) : null; }
}
export const hasPropType = (t) => !!PROP_TYPES[t];
