// Procedural character rigs. Every figure is drawn from a pose (hip, feet, hands, lean) solved
// with two-bone IK, so animation is continuous at any frame rate and needs no sprite sheets.
// All coordinates are figure space: origin at the feet, +x = facing direction, -y = up.
// The shapes are rasterised to pixel art on the game's grid (pixel.js): crisp edges, a ramp per
// material, one dark outline round the silhouette and glowing accents, so the rigs sit beside the
// hero's drawn sheets. Pass f.vector to draw the old smooth shapes straight onto a canvas.
import { TAU, clamp, lerp, easeOut, easeOut3, easeIn, smooth, mixHex, shade, hexToRgb, rgbToHex } from '../core/util.js';
import { HERO_LOOK } from '../gen/hero.js';
import { pixCtx, makeSprite, finishSprite, blitSprite, setRamp, packHex, lumaRGB, G_WEAPON, G_EMIT } from './pixel.js';
import { makeCanvas } from './art.js';
import { BOSS_RIGS } from './bossrig.js';

// ---------------------------------------------------------------- helpers
function ik(rx, ry, tx, ty, a, b, bend) {
  let dx = tx - rx, dy = ty - ry;
  let d = Math.hypot(dx, dy);
  const max = a + b - 0.01, min = Math.abs(a - b) + 0.01;
  if (d > max) { dx *= max / d; dy *= max / d; d = max; }
  if (d < min) { d = min; }
  const base = Math.atan2(dy, dx);
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const ang = base + bend * Math.acos(cosA);
  return [rx + Math.cos(ang) * a, ry + Math.sin(ang) * a, rx + dx, ry + dy];
}

const tintCache = new Map();
function tinted(c, flash, flashColor) {
  if (!flash) return c;
  const k = c + '|' + ((flash * 4) | 0) + flashColor;
  let v = tintCache.get(k);
  if (!v) { v = mixHex(c, flashColor, Math.min(1, ((flash * 4) | 0) / 4 + 0.25)); tintCache.set(k, v); }
  return v;
}

function seg(ctx, pts, w, color, outline) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (outline) {
    ctx.strokeStyle = outline; ctx.lineWidth = w + 2;
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.stroke();
  }
  ctx.strokeStyle = color; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.stroke();
}

// ---------------------------------------------------------------- looks
const BASE_BODY = { thigh: 8, shin: 8, torso: 11, upper: 6, fore: 6.5, headR: 4, limbW: 3, torsoW: 7, neck: 1.5 };

export const LOOKS = {
  // the hero: his colours come with his drawn sheets (tools/hero/motion.mjs LOOK, written by tools/hero/prep.py)
  sexton: { body: BASE_BODY, outline: '#07090d', ...HERO_LOOK },
  // accent: the one thing that glows on each type (eyes, a visor, the hands, a spearhead), and the colour of the
  // small light it carries
  husk: { body: { ...BASE_BODY, upper: 7.5, fore: 8, torso: 10, headR: 4.2 }, cloth: '#5d6b62', dark: '#3a443e', skin: '#8fa398', trim: '#3a443e', hat: 'bare', eye: '#b8ff5a', eye2: true, accent: '#b8ff5a', outline: '#090c0a', hunch: 0.32, rags: true },
  lunger: { body: { ...BASE_BODY, thigh: 9, shin: 9, torso: 9.5, limbW: 2.6 }, cloth: '#6b2f35', dark: '#40191e', skin: '#c7a48f', trim: '#ff6a5a', hat: 'spike', hatColor: '#8a8f99', eye: '#5a2420', edge: '#ff5a3a', accent: '#ff5a3a', outline: '#0c0606', hunch: 0.25 },
  archer: { body: { ...BASE_BODY, limbW: 2.7 }, cloth: '#4d4468', dark: '#2e2842', skin: '#bfae9a', trim: '#c9a0ff', hat: 'hood', hatColor: '#3a3352', eye: '#9ad8ff', eye2: true, edge: '#9ad8ff', accent: '#9ad8ff', outline: '#08060d', coat: '#3a3352', coatLen: 8 },
  warden: { body: { thigh: 8, shin: 8, torso: 13, upper: 7, fore: 7, headR: 4.4, limbW: 4, torsoW: 10, neck: 1 }, cloth: '#5b6470', dark: '#353c46', skin: '#5b6470', trim: '#d8b45a', hat: 'helm', hatColor: '#6f7986', eye: '#ffcf4a', visor: '#ffcf4a', accent: '#ffcf4a', outline: '#080a0d', scale: 1.55 },
  tallow: { body: { thigh: 7, shin: 7, torso: 12, upper: 6.5, fore: 6.5, headR: 4.6, limbW: 3.6, torsoW: 11, neck: 0.5 }, cloth: '#9a8458', dark: '#62543a', skin: '#e8dcb8', trim: '#ffb040', hat: 'candle', eye: '#3a2a1a', accent: '#ffb040', outline: '#0c0a06', belly: 3 },
  chanter: { body: { ...BASE_BODY, torso: 12, limbW: 2.4 }, cloth: '#3d2a5e', dark: '#241838', skin: '#a89ac0', trim: '#c08aff', hat: 'cowl', hatColor: '#4a3470', eye: '#6a5a86', hands: '#c070ff', accent: '#c070ff', outline: '#08050e', robe: true },
  thrall: { body: { thigh: 9, shin: 9, torso: 15, upper: 9, fore: 9, headR: 4.2, limbW: 5.5, torsoW: 14, neck: 0 }, cloth: '#8a6a3a', dark: '#5a4424', skin: '#8a6a3a', trim: '#ff8a3a', hat: 'dome', hatColor: '#a8844a', eye: '#ffb060', accent: '#ff8a2a', outline: '#0c0804', scale: 1.6, furnace: true },
  founder: { body: { thigh: 10, shin: 10, torso: 17, upper: 10, fore: 10, headR: 5, limbW: 6.5, torsoW: 17, neck: 0 }, cloth: '#5a3428', dark: '#3a3432', skin: '#c08a68', arms: '#b87c58', bracer: '#3e2a1e', trim: '#ff8a3a', hat: 'bellhelm', hatColor: '#c08a3a', eye: '#ffd080', seam: '#ff9a3a', patina: '#5e9a84', outline: '#0c0704', scale: 1.9, boss: true, apron: '#6a4630', apronBig: true, furnace: true },
  // the two with rigs of their own (bossrig.js): rig names the shapes, box the sprite they need (half width, up, down)
  gaoler: { body: { thigh: 8, shin: 7.5, torso: 13.5, upper: 9, fore: 9, headR: 4.4, limbW: 5.2, torsoW: 14, neck: 0 }, cloth: '#4e3a34', dark: '#2e2a2c', skin: '#a07c62', plate: '#8a96a2', trim: '#d8b45a', leather: '#4a3a2e', hood: '#34282a', wood: '#5c4634', haft: '#5a4030', cageIn: '#14171e', lamp: '#ffb84a', lampCore: '#fff0b8', eye: '#ffcf4a', outline: '#06080b', scale: 2.2, boss: true, hunch: 0.42, rig: 'gaoler', box: [52, 64, 6] },
  hierophant: { body: { thigh: 8.5, shin: 8.5, torso: 13.5, upper: 7, fore: 7.5, headR: 3.4, limbW: 2.4, torsoW: 6, neck: 1.4 }, cloth: '#24306a', dark: '#121a3c', coat: '#ddd4c0', skin: '#d8d0c0', stole: '#d0a84a', trim: '#ffd76a', hatColor: '#e8e0d0', mask: '#d8b058', face: '#0e1020', eye: '#9ec0ff', sigil: '#9ec0ff', halo: '#ffd76a', staff: '#c8b88a', bell: '#c08a3a', censer: '#a87a3a', ember: '#ffb45a', smoke: '#a8a6c0', outline: '#05070e', scale: 1.95, boss: true, robe: true, rig: 'hierophant', box: [46, 70, 6] },
  tuner: { body: BASE_BODY, cloth: '#4a5a66', dark: '#2c3840', skin: '#c9b8a0', trim: '#58d6c9', hat: 'cowl', hatColor: '#34444e', eye: '#bff5ee', outline: '#07090d', robe: true },
  merchant: { body: { ...BASE_BODY, torsoW: 10, limbW: 3.4 }, cloth: '#6a4a3a', dark: '#442e22', skin: '#d0b090', trim: '#ffd76a', hat: 'hood', hatColor: '#7a2a2a', eye: '#ffe8b0', outline: '#0c0806', belly: 2 },
};

// ---------------------------------------------------------------- poses
export function basePose(look) {
  const b = look.body;
  return {
    hipX: 0, hipY: -(b.thigh + b.shin) * 0.97, lean: look.hunch || 0,
    footF: [3, 0], footB: [-3, 0], handF: [2, 10.5], handB: [-2, 10.5],
    head: 0, weapon: 2.25, off: 1.9, rot: 0, sx: 1, sy: 1, lift: 0,
  };
}

export function poseIdle(look, t, alert = 0) {
  const p = basePose(look);
  const br = Math.sin(t * 2.2);
  p.hipY += br * 0.5 + alert * 1.5;
  p.handF = [2.5 + alert * 2, 10 - br * 0.4 - alert * 2]; p.handB = [-2.5, 10.2 - br * 0.4];
  p.lean += alert * 0.12;
  return p;
}

export function poseRun(look, phase, k = 1) {
  const p = basePose(look);
  const b = look.body, stride = 7.5 * k, lift = 5.5 * k;
  const c = Math.cos(phase), s = Math.sin(phase);
  p.footF = [c * stride + 1, -Math.max(0, -s) * lift];
  p.footB = [-c * stride + 1, -Math.max(0, s) * lift];
  p.hipY += 1 - Math.abs(c) * 1.6 * k;
  p.lean += 0.2 * k;
  p.handF = [-c * 5.5 * k + 1, 9 - Math.abs(c) * 2.5 * k];
  p.handB = [c * 5.5 * k - 1, 9 - Math.abs(c) * 2.5 * k];
  p.head = -0.05;
  p.weapon = 2.5 - c * 0.25;
  return p;
}

export function poseAir(look, vy) {
  const p = basePose(look);
  const up = clamp(-vy / 420, -1, 1);          // 1 rising, -1 falling
  if (up > 0) {
    p.footF = [4, -6 * up]; p.footB = [-3.5, -2 * up];
    p.handF = [5, 6 - 3 * up]; p.handB = [-5, 8 - 2 * up];
    p.lean += 0.12 * up; p.sy = 1 + 0.06 * up; p.sx = 1 - 0.04 * up;
  } else {
    const d = -up;
    p.footF = [2.5, -1 - 2 * d]; p.footB = [-4.5, -3 * d];
    p.handF = [6, 5 - 9 * d]; p.handB = [-6.5, 6 - 8 * d];
    p.lean -= 0.06 * d; p.weapon = 2.0 - 0.9 * d;
  }
  p.hipY -= 1.5;
  return p;
}

export function poseRoll(look, u) {
  const p = basePose(look);
  p.rot = u * TAU;
  p.hipY = -9; p.lean = 0.9;
  p.footF = [5, -4]; p.footB = [3, -2];
  p.handF = [4, 4]; p.handB = [2, 5];
  p.head = 0.6; p.weapon = 2.9; p.pivotY = -10;
  return p;
}

export function poseClimb(look, phase) {
  const p = basePose(look);
  const s = Math.sin(phase);
  p.footF = [1, -1 - Math.max(0, s) * 5]; p.footB = [-1, -1 - Math.max(0, -s) * 5];
  p.handF = [2, -9 + s * 4]; p.handB = [-1, -9 - s * 4];
  p.hipY -= 1; p.lean = 0.05; p.weapon = 2.9; p.back = true;
  return p;
}

export function poseHurt(look, u) {
  const p = basePose(look);
  const k = 1 - u;
  p.lean -= 0.45 * k; p.head = -0.4 * k;
  p.handF = [-3 * k + 2, 8 - 6 * k]; p.handB = [-6 * k, 8 - 5 * k];
  p.footF = [4, 0]; p.footB = [-4, 0]; p.hipY += 1.5 * k;
  return p;
}

export function poseStunned(look, t) {
  const p = basePose(look);
  p.lean += 0.35 + Math.sin(t * 5) * 0.06; p.head = 0.5; p.hipY += 2.5;
  p.handF = [3, 12]; p.handB = [0, 12];
  p.footF = [4, 0]; p.footB = [-3, 0];
  return p;
}

export function poseDrink(look, u) {
  const p = basePose(look);
  const k = smooth(clamp(u * 3, 0, 1)) * (1 - smooth(clamp((u - 0.8) * 5, 0, 1)));
  p.handF = [lerp(2, 4.5, k), lerp(10, -6.5, k)];
  p.head = -0.45 * k; p.lean -= 0.12 * k;
  p.item = 'flask';
  return p;
}

export function poseGuard(look, u) {
  const p = basePose(look);
  p.handB = [8, 1.5]; p.handF = [-1, 8]; p.lean += 0.1; p.hipY += 1.5;
  p.footF = [5, 0]; p.footB = [-4, 0]; p.off = 0; p.shieldUp = 1;
  return p;
}

export function poseLedge(look, u) {
  const p = basePose(look);
  const k = easeOut(u);
  p.handF = [6, lerp(-14, 2, k)]; p.handB = [4, lerp(-13, 4, k)];
  p.footF = [3, lerp(6, 0, k)]; p.footB = [-1, lerp(8, 0, k)];
  p.hipY += lerp(10, 0, k); p.lean += 0.3 * (1 - k);
  return p;
}

export function poseSlam(look) {
  const p = basePose(look);
  p.footF = [1, -7]; p.footB = [-2, -8]; p.hipY -= 2;
  p.handF = [3, 9]; p.handB = [1, 9]; p.weapon = 1.57; p.lean = 0.15;
  return p;
}

export function poseCast(look, u) {
  const p = basePose(look);
  const k = Math.sin(clamp(u, 0, 1) * Math.PI);
  p.handF = [7 * k + 2, 8 - 12 * k]; p.handB = [-3, 9 - 4 * k];
  p.lean -= 0.1 * k; p.head = -0.15 * k;
  return p;
}

export function poseThrow(look, u) {
  const p = basePose(look);
  const wind = clamp(u / 0.45, 0, 1), rel = clamp((u - 0.45) / 0.25, 0, 1);
  const a = lerp(lerp(1.2, -2.6, easeOut(wind)), 0.4, easeOut3(rel));
  p.handF = [Math.cos(a) * 9, Math.sin(a) * 9 + 1];
  p.lean += lerp(-0.2, 0.28, rel) * (wind); p.footF = [5, 0]; p.footB = [-4, 0];
  return p;
}

// Weapon swing: the hand travels on an arc around the shoulder; `m` holds the frame data.
// a0/a1 are weapon angles (0 = forward, -PI/2 = up, PI/2 = down).
export function swingAngle(m, t) {
  const h0 = m.hit[0], h1 = m.hit[1], dir = Math.sign(m.a1 - m.a0) || 1;
  const back = m.a0 - dir * 0.45;
  if (t < h0) return lerp(m.a0, back, easeOut(t / h0));
  if (t < h1) return lerp(back, m.a1, easeOut3((t - h0) / (h1 - h0)));
  return m.a1 + dir * 0.22 * easeOut(clamp((t - h1) / Math.max(0.01, m.t - h1), 0, 1));
}

export function poseSwing(look, m, t, grounded = true) {
  const p = basePose(look);
  const h0 = m.hit[0], h1 = m.hit[1];
  const act = t < h0 ? 0 : t < h1 ? (t - h0) / (h1 - h0) : 1;
  const wind = clamp(t / h0, 0, 1);
  if (m.anim === 'thrust') {
    const reach = t < h0 ? -5 * easeOut(wind) : t < h1 ? lerp(-5, 11, easeOut3(act)) : lerp(11, 5, easeOut(clamp((t - h1) / (m.t - h1), 0, 1)));
    p.handF = [reach, 2 + (m.aim || 0) * 6]; p.weapon = (m.aim || 0) * 0.5;
    p.handB = [reach - 6, 4];
    p.lean += 0.12 + reach * 0.022; p.hipX = reach * 0.18;
    p.footF = [6 + Math.max(0, reach) * 0.3, 0]; p.footB = [-6, 0];
  } else if (m.anim === 'shoot') {
    const rec = t >= h0 ? Math.exp(-(t - h0) * 14) : 0;
    p.handF = [8 - rec * 4, -1 - rec * 2]; p.handB = [m.twoHand ? 3 - rec * 3 : -2, m.twoHand ? 0 : 9];
    p.weapon = -rec * 0.5; p.lean -= rec * 0.1; p.footF = [4, 0]; p.footB = [-4, 0];
    p.draw = m.bow ? clamp(wind, 0, 1) * (t < h0 ? 1 : 0) : 0;
  } else if (m.anim === 'whip') {
    const a = swingAngle(m, t);
    p.handF = [Math.cos(a) * 8, Math.sin(a) * 8 + 1]; p.weapon = a; p.handB = [-3, 8];
    p.lean += 0.1 + act * 0.2; p.whip = t >= h0 ? clamp((t - h0) / (h1 - h0 + 0.08), 0, 1) : 0;
    p.footF = [5, 0]; p.footB = [-5, 0];
  } else {
    const a = swingAngle(m, t);
    const R = m.heavy ? 9.5 : 8.5;
    p.handF = [Math.cos(a) * R, Math.sin(a) * R + 1.5];
    p.weapon = a + (m.a1 > m.a0 ? 0.25 : -0.25) * (1 - act);
    if (m.twoHand) p.handB = [Math.cos(a) * (R - 3) - 1, Math.sin(a) * (R - 3) + 3]; else p.handB = [-3 - act * 2, 8];
    const dir = Math.sign(m.a1 - m.a0) || 1;
    p.lean += lerp(-0.16 * dir, 0.22 * dir, act) * (m.heavy ? 1.5 : 1) + (t < h0 ? -0.05 : 0.1);
    p.hipX = lerp(-1.5, 2.5, act);
    if (grounded) { p.footF = [6 + act * 1.5, 0]; p.footB = [-5.5, 0]; p.hipY += 1.2; }
    else { p.footF = [4, -5]; p.footB = [-4, -2]; }
    if (m.anim === 'spin') { p.rot = act * TAU; p.pivotY = -14; }
  }
  return p;
}

export function blendPose(a, b, k) {
  if (k <= 0) return a; if (k >= 1) return b;
  const o = { ...b };
  for (const key of ['hipX', 'hipY', 'lean', 'head', 'sx', 'sy']) o[key] = lerp(a[key] ?? 0, b[key] ?? 0, k);
  for (const key of ['footF', 'footB', 'handF', 'handB']) o[key] = [lerp(a[key][0], b[key][0], k), lerp(a[key][1], b[key][1], k)];
  o.weapon = lerp(a.weapon, b.weapon, k);
  return o;
}

// ---------------------------------------------------------------- weapons in hand
// a hammer face heating: dull bronze, dull red, orange, to #ffd27a
const HEAT = ['#c08a3a', '#9a5a3a', '#b8582c', '#e0702a', '#ff9a3a', '#ffbc5a', '#ffd27a'];
export function drawWeapon(ctx, kind, x, y, ang, o = {}) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const out = o.outline === undefined ? '#07090d' : o.outline;
  const g0 = ctx.group | 0, glow = (on) => { if (ctx.pix) ctx.group = on ? g0 | G_EMIT : g0; };
  const line = (a, b, w, col, ol = true) => seg(ctx, [x + c * a, y + s * a, x + c * b, y + s * b], w, col, ol ? out : null);
  const px = -s, py = c;                       // perpendicular
  switch (kind) {
    case 'sabre': line(-2, 3, 2.4, '#6a5030'); line(3, 19, 2.2, '#c9d6e2'); line(5, 18, 0.8, '#ffffff', false); seg(ctx, [x + c * 3 + px * 3, y + s * 3 + py * 3, x + c * 3 - px * 3, y + s * 3 - py * 3], 1.6, '#d8b45a', out); break;
    case 'fangs': line(-1, 2, 2.2, '#3a3040'); line(2, 11, 2, '#d0dbe6'); line(3, 10, 0.7, '#ffffff', false); break;
    case 'maul': line(-4, 17, 2.6, '#6a5030'); seg(ctx, [x + c * 17 + px * 5, y + s * 17 + py * 5, x + c * 17 - px * 5, y + s * 17 - py * 5], 7.5, '#8a93a0', out); seg(ctx, [x + c * 17 + px * 4, y + s * 17 + py * 4, x + c * 17 - px * 4, y + s * 17 - py * 4], 2, '#c8d0da', null); break;
    case 'pike':
      line(-9, 22, 1.8, '#7a6040'); line(22, 29, 2.6, '#cfd9e4');
      // a mob's spearhead is hot along its edge (o.accent, one of its emissive colours)
      if (o.accent) line(23, 29.5, 1.3, o.accent, false); else line(23, 28, 0.8, '#ffffff', false);
      break;
    case 'lash': line(-1, 4, 2.6, '#5a3a2a'); break;
    case 'needle': line(-2, 2, 2.2, '#d8b45a'); line(2, 22, 1.3, '#e4edf5'); seg(ctx, [x + c * 2 + px * 2.5, y + s * 2 + py * 2.5, x + c * 2 - px * 2.5, y + s * 2 - py * 2.5], 1.4, '#d8b45a', out); break;
    case 'cleaver': line(-2, 4, 2.4, '#5a4030'); seg(ctx, [x + c * 5 + px * 1.5, y + s * 5 + py * 1.5, x + c * 15 + px * 1.5, y + s * 15 + py * 1.5], 5.5, '#aab4c0', out); seg(ctx, [x + c * 6 + px * 3.5, y + s * 6 + py * 3.5, x + c * 15 + px * 3.5, y + s * 15 + py * 3.5], 0.8, '#ffffff', null); break;
    case 'bow': {
      const d = o.draw || 0;
      ctx.lineCap = 'round';
      for (const [w, col] of [[4, out], [2, '#8a6a40']]) {
        ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
        ctx.moveTo(x + px * 11 - c * 2, y + py * 11 - s * 2); ctx.quadraticCurveTo(x + c * 7, y + s * 7, x - px * 11 - c * 2, y - py * 11 - s * 2); ctx.stroke();
      }
      ctx.strokeStyle = '#d8dde6'; ctx.lineWidth = 0.7; ctx.beginPath();
      ctx.moveTo(x + px * 11 - c * 2, y + py * 11 - s * 2); ctx.lineTo(x - c * (2 + d * 7), y - s * (2 + d * 7)); ctx.lineTo(x - px * 11 - c * 2, y - py * 11 - s * 2); ctx.stroke();
      if (d > 0.05) { line(-2 - d * 7, 10 - d * 7, 1.1, '#e8e0c8', false); if (o.accent) line(9 - d * 7, 11.5 - d * 7, 1.6, o.accent, false); }
      break;
    }
    case 'knives': line(0, 8, 1.8, '#d0dbe6'); break;
    case 'cannon': line(-3, 2, 3.4, '#5a4030'); line(2, 13, 4.6, '#7a6a52'); line(11, 14, 5.6, '#b0904a'); break;
    case 'rime': { ctx.fillStyle = '#bfefff'; ctx.beginPath(); ctx.arc(x + c * 4, y + s * 4, 2.6, 0, TAU); ctx.fill(); break; }
    case 'hook': line(-2, 12, 2, '#7a6a5a'); seg(ctx, [x + c * 12, y + s * 12, x + c * 13 + px * 4, y + s * 13 + py * 4, x + c * 9 + px * 5, y + s * 9 + py * 5], 1.8, '#a8b0b8', out); break;
    case 'mace': line(-3, 12, 2.4, '#5a4a3a'); ctx.fillStyle = out; ctx.beginPath(); ctx.arc(x + c * 14, y + s * 14, 4.6, 0, TAU); ctx.fill(); ctx.fillStyle = '#9aa4b0'; ctx.beginPath(); ctx.arc(x + c * 14, y + s * 14, 3.5, 0, TAU); ctx.fill(); break;
    case 'hammer': {
      // a squared block across the haft: an iron cheek, a bronze face, a band where it is wedged on
      line(-6, 26, 3.6, '#5a4030');
      const box = (a, hb, ha, col) => {
        const cx = x + c * a, cy = y + s * a;
        ctx.fillStyle = col; ctx.beginPath();
        ctx.moveTo(cx + px * hb + c * ha, cy + py * hb + s * ha); ctx.lineTo(cx - px * hb + c * ha, cy - py * hb + s * ha);
        ctx.lineTo(cx - px * hb - c * ha, cy - py * hb - s * ha); ctx.lineTo(cx + px * hb - c * ha, cy + py * hb - s * ha); ctx.closePath(); ctx.fill();
      };
      if (out) box(26, 10, 7.5, out);
      box(26, 9, 6.5, '#5e4a3c');
      // the face heats over a wind-up (o.heat 0..1: dull bronze to #ffd27a) and stays hot when enraged
      const hk = o.hot ? 1 : Math.round(clamp(o.heat || 0, 0, 1) * 6) / 6;
      if (hk >= 0.33) glow(true);
      box(26, 8, 4.6, hk > 0 ? HEAT[Math.round(hk * 6)] : '#c08a3a');
      glow(false);
      box(26, 9, 1.1, '#3a2c22');
      break;
    }
    case 'staff': line(-12, 22, 2, '#c0b48a'); if (out) { ctx.strokeStyle = out; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x + c * 25, y + s * 25, 4, 0, TAU); ctx.stroke(); } glow(true); ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x + c * 25, y + s * 25, 4, 0, TAU); ctx.stroke(); glow(false); break;
    case 'pot': if (out) { ctx.fillStyle = out; ctx.beginPath(); ctx.arc(x + c * 3, y + s * 3, 4.2, 0, TAU); ctx.fill(); } ctx.fillStyle = '#c8703a'; ctx.beginPath(); ctx.arc(x + c * 3, y + s * 3, 3.2, 0, TAU); ctx.fill(); glow(true); ctx.fillStyle = '#ffd070'; ctx.fillRect(x + c * 3 - 0.6, y + s * 3 - 4.2, 1.2, 1.6); glow(false); break;
    case 'censer': line(0, 9, 0.8, '#c0b48a', false); glow(true); ctx.fillStyle = '#c08aff'; ctx.beginPath(); ctx.arc(x + c * 10, y + s * 10, 2.6, 0, TAU); ctx.fill(); glow(false); break;
    case 'flask': ctx.fillStyle = out; ctx.fillRect(x - 2.5, y - 5, 5, 7); ctx.fillStyle = '#58d6c9'; ctx.fillRect(x - 1.5, y - 3, 3, 4); break;
    default: break;
  }
}

export function drawShield(ctx, x, y, o = {}) {
  const big = o.big ? 1.5 : 1;
  const w = 5 * big, h = 13 * big;
  const out = o.outline === undefined ? '#07090d' : o.outline;
  if (out) { ctx.fillStyle = out; roundRect(ctx, x - w / 2 - 1, y - h / 2 - 1, w + 2, h + 2, 2.5); ctx.fill(); }
  ctx.fillStyle = o.color || '#6f7986';
  roundRect(ctx, x - w / 2, y - h / 2, w, h, 2); ctx.fill();
  ctx.fillStyle = o.trim || '#d8b45a';
  ctx.fillRect(x - w / 2 + 1, y - 1, w - 2, 2);
  if (ctx.pix && big > 1) {
    // rivets and a boss on the tower shield, so the face is not one flat slab
    ctx.fillStyle = shade(o.trim || '#d8b45a', 1.2);
    for (const ry of [-h / 2 + 2, h / 2 - 2.5]) for (const rx of [-w / 2 + 1.5, w / 2 - 1.5]) ctx.fillRect(x + rx - 0.5, y + ry, 1, 1);
    ctx.fillStyle = shade(o.color || '#6f7986', 0.72); ctx.fillRect(x - 0.5, y - h / 2 + 2, 1, h / 2 - 3.5); ctx.fillRect(x - 0.5, y + 1.5, 1, h / 2 - 3.5);
  }
  if (o.flash) { ctx.fillStyle = `rgba(255,255,255,${o.flash})`; roundRect(ctx, x - w / 2 - 2, y - h / 2 - 2, w + 4, h + 4, 3); ctx.fill(); }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}

// ---------------------------------------------------------------- the figure
// f: {x, y, facing, look, pose, flash, flashColor, alpha, weapon, offhand, t, vx, trail}
// Drawn as pixel art through a shared sprite; callers that draw the same figure every frame keep their own
// sprite (figureSprite + renderFigure + blitSprite) so a pose is rasterised once. Returns head and hand points.
export function drawFigure(ctx, f) {
  if (ctx.pix || f.vector) return figureShapes(ctx, f);
  const spr = sharedSprite(figureBox(f.look, f.scale || 1, f.weapon));
  const r = renderFigure(spr, f);
  blitSprite(ctx, spr, f.x, f.y, f.alpha ?? 1);
  const X = Math.round(f.x), Y = Math.round(f.y);
  return { headX: X + r.headX, headY: Y + r.headY, handX: X + r.handX, handY: Y + r.handY };
}

// Held gear through the pixel pass, for the drawn hero: draw(P) draws it about the feet, facing right, into a
// PixCtx; the sprite is redrawn only when key changes. Feet at (X, Y), mirrored by facing, stretched by sx, sy.
let gearSpr = null;
export function drawGearPix(ctx, key, draw, X, Y, facing, sx = 1, sy = 1, alpha = 1) {
  const spr = gearSpr || (gearSpr = makeSprite(160, 150, 80, 100));
  const k = key + '|' + facing + '|' + sx.toFixed(2) + ',' + sy.toFixed(2);
  if (spr.key !== k) {
    const P = pixCtx();
    P.begin(SKIP, null);
    P.save(); P.translate(spr.ox, spr.oy); P.scale(facing * sx, sy); draw(P); P.restore();
    finishSprite(spr, P, { facing });
    spr.key = k;
  }
  blitSprite(ctx, spr, X, Y, alpha, 0.5);
}

// How big a sprite a figure needs: its reach with the longest weapon it holds, at its scale.
const REACH = { hammer: 36, pike: 30, staff: 30, maul: 23, needle: 23, sabre: 20, cleaver: 16, mace: 19, hook: 14, censer: 13, fangs: 12, bow: 12, knives: 9, pot: 8, cannon: 15, lash: 30 };
export function figureBox(L, scale = 1, weapon = null) {
  if (L.box) { const s = (L.scale || 1) * scale, [hw, up, dn] = L.box; return { W: Math.ceil(hw * s * 2), H: Math.ceil((up + dn) * s), ox: Math.ceil(hw * s), oy: Math.ceil(up * s) }; }
  const b = L.body, sc = (L.scale || 1) * scale, reach = (REACH[weapon] ?? 10) + 4;
  const arm = b.upper + b.fore, up = (b.thigh + b.shin + b.torso + arm + reach + 10) * sc + 4, hw = (arm + reach + 14) * sc + 4;
  return { W: Math.ceil(hw * 2), H: Math.ceil(up + 16 * sc + 6), ox: Math.ceil(hw), oy: Math.ceil(up) };
}
const sharedSprites = new Map();
export function sharedSprite(box) {
  const k = box.W + 'x' + box.H + ':' + box.ox + ',' + box.oy;
  let s = sharedSprites.get(k);
  if (!s) { s = makeSprite(box.W, box.H, box.ox, box.oy); sharedSprites.set(k, s); }
  return s;
}
export const figureSprite = (L, scale, weapon) => { const b = figureBox(L, scale, weapon); return makeSprite(b.W, b.H, b.ox, b.oy); };

// The outline colours the vector rigs used: never drawn as pixels (the silhouette gets one outline instead).
const SKIP = new Set(['#07090d', '#070a08', '#08060c']);
const emitSets = new WeakMap();
function emitSet(L) {
  let s = emitSets.get(L);
  if (!s) {
    s = new Set(L.glow || []);
    if (L.eye) { const c = hexToRgb(L.eye); if (lumaRGB(c[0], c[1], c[2]) > 0.42) s.add(L.eye); }
    for (const k of ['hands', 'visor', 'edge', 'seam', 'sigil']) if (L[k]) s.add(L[k]);
    emitSets.set(L, s);
  }
  return s;
}
const skipSets = new WeakMap();
function skipSet(L) {
  let s = skipSets.get(L);
  if (!s) { s = new Set(SKIP); if (L.outline) s.add(L.outline); skipSets.set(L, s); }
  return s;
}
const flashAmount = (fl) => (fl > 0 ? Math.min(1, ((fl * 4) | 0) / 4 + 0.25) : 0);

// Rasterise a figure into a sprite (feet at the sprite's origin). o: { rim, rimIn, outline, windK, windColor, light, dark,
// olLayer, flashBands }
// for the finishing pass. Returns the head and hand points relative to the feet.
export function renderFigure(spr, f, o = {}) {
  const L = f.look, P = pixCtx();
  P.begin(skipSet(L), emitSet(L));
  const h = ((L.rig && BOSS_RIGS[L.rig]) || figureShapes)(P, { ...f, x: spr.ox, y: spr.oy, alpha: 1 });
  const fl = f.flash || 0;
  finishSprite(spr, P, {
    facing: f.facing, flash: o.flashAmt ?? flashAmount(fl), flashColor: f.flashColor || '#ffffff', big: (L.scale || 1) * (f.scale || 1) >= 1.6,
    outline: o.outline ?? (fl > 0.5 ? packHex(f.flashColor || '#ffffff') : undefined), rim: o.rim, rimIn: o.rimIn, windK: o.windK, windColor: o.windColor,
    light: o.light, dark: o.dark, olLayer: o.olLayer, flashBands: o.flashBands,
  });
  return { headX: h.headX - spr.ox, headY: h.headY - spr.oy, handX: h.handX - spr.ox, handY: h.handY - spr.oy, top: h.top };
}

function figureShapes(ctx, f) {
  const L = f.look, b = L.body, p = f.pose, pix = !!ctx.pix;
  const sc = (L.scale || 1) * (f.scale || 1);
  const fl = f.flash || 0, fc = f.flashColor || '#ffffff';
  const col = pix ? (c) => c : (c) => tinted(c, fl, fc);
  const out = pix ? null : fl > 0.5 ? fc : L.outline;
  ctx.save();
  ctx.translate(Math.round(f.x), Math.round(f.y));
  if (f.alpha !== undefined && f.alpha < 1) ctx.globalAlpha *= f.alpha;
  ctx.scale(f.facing * sc * (p.sx || 1), sc * (p.sy || 1));
  if (p.rot) { const py = p.pivotY ?? -12; ctx.translate(0, py); ctx.rotate(p.rot); ctx.translate(0, -py); }

  const hipX = p.hipX, hipY = p.hipY + (p.lift || 0);
  const lean = p.lean;
  const sx = hipX + Math.sin(lean) * b.torso, sy = hipY - Math.cos(lean) * b.torso;   // shoulder
  const hx = sx + Math.sin(lean + (p.head || 0)) * (b.neck + b.headR), hy = sy - Math.cos(lean + (p.head || 0)) * (b.neck + b.headR);

  const legB = ik(hipX - 1, hipY, p.footB[0], p.footB[1] - 1, b.thigh, b.shin, -1);
  const legF = ik(hipX + 1, hipY, p.footF[0], p.footF[1] - 1, b.thigh, b.shin, -1);
  const armB = ik(sx - 1, sy + 1, sx + p.handB[0], sy + p.handB[1], b.upper, b.fore, 1);
  const armF = ik(sx + 1, sy + 1, sx + p.handF[0], sy + p.handF[1], b.upper, b.fore, 1);

  // --- trailing cloth (coat tails / scarf) reacts to movement
  const drift = clamp(-(f.vx || 0) * f.facing / 200, -1, 1), rise = clamp((f.vy || 0) / 500, -1, 1);
  if (L.coat && !p.rot) {
    const len = L.coatLen;
    const wob = Math.sin((f.t || 0) * 7) * 1.2 * (Math.abs(drift) + 0.2);
    ctx.fillStyle = col(L.coat);
    ctx.strokeStyle = out; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hipX - b.torsoW / 2, hipY - 3);
    ctx.lineTo(hipX - b.torsoW / 2 - 2 + drift * 7 + wob, hipY + len - rise * 5);
    ctx.lineTo(hipX + 1 + drift * 5, hipY + len - 2 - rise * 3);
    ctx.lineTo(hipX + b.torsoW / 2, hipY - 2);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  // --- back arm & off-hand item
  const armsB = L.arms ? shade(L.arms, 0.8) : L.dark;
  seg(ctx, [sx - 1, sy + 1, armB[0], armB[1], armB[2], armB[3]], b.limbW - 0.4, col(armsB), out);
  if (pix && L.bracer) seg(ctx, [lerp(armB[0], armB[2], 0.5), lerp(armB[1], armB[3], 0.5), lerp(armB[0], armB[2], 0.86), lerp(armB[1], armB[3], 0.86)], b.limbW + 0.2, L.bracer, null);
  if (pix && L.hands) { ctx.fillStyle = L.hands; ctx.beginPath(); ctx.arc(armB[2], armB[3], 1.5, 0, TAU); ctx.fill(); }
  if (f.offhand === 'bow' && !p.shieldUp) { if (pix) ctx.group = G_WEAPON; drawWeapon(ctx, 'bow', armB[2], armB[3], p.off, { outline: out, draw: p.draw, accent: L.edge }); if (pix) ctx.group = 0; }
  // --- legs or robe
  if (L.robe) {
    const hem = Math.sin((f.t || 0) * 3) * 1.5;
    ctx.fillStyle = col(L.dark); ctx.strokeStyle = out; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hipX - b.torsoW / 2, hipY - 2);
    ctx.quadraticCurveTo(hipX - b.torsoW / 2 - 3 + drift * 5, hipY + 9, hipX - b.torsoW / 2 - 2 + drift * 8 + hem, -1 + (p.lift || 0));
    ctx.lineTo(hipX + b.torsoW / 2 + 2 + drift * 6 - hem, -1 + (p.lift || 0));
    ctx.quadraticCurveTo(hipX + b.torsoW / 2 + 2, hipY + 9, hipX + b.torsoW / 2, hipY - 2);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else {
    seg(ctx, [hipX - 1, hipY, legB[0], legB[1], legB[2], legB[3]], b.limbW, col(L.dark), out);
    seg(ctx, [legB[2], legB[3], legB[2] + 2.5, legB[3]], b.limbW - 0.6, col(L.dark), out);
  }
  // --- torso
  const tw = b.torsoW;
  ctx.lineCap = 'round';
  ctx.strokeStyle = out; ctx.lineWidth = tw + 2;
  ctx.beginPath(); ctx.moveTo(hipX, hipY - 1); ctx.lineTo(sx, sy + 2); ctx.stroke();
  ctx.strokeStyle = col(L.cloth); ctx.lineWidth = tw;
  ctx.beginPath(); ctx.moveTo(hipX, hipY - 1); ctx.lineTo(sx, sy + 2); ctx.stroke();
  if (L.belly) { ctx.fillStyle = col(L.cloth); ctx.beginPath(); ctx.arc(hipX + L.belly, hipY - 4, tw / 2 + 0.5, 0, TAU); ctx.fill(); }
  if (L.furnace) {
    const g = 0.6 + Math.sin((f.t || 0) * 6) * 0.25, fy = lerp(hipY, sy, L.apronBig ? 0.7 : 0.62), fx = lerp(hipX, sx, L.apronBig ? 0.7 : 0.62);
    if (pix) {
      // a grate in the chest: a dark mouth, the coals in it, and bars across
      ctx.fillStyle = '#2a120a'; ctx.fillRect(fx, fy - 2.8, tw * 0.4, 6);
      ctx.group = G_EMIT; ctx.fillStyle = g > 0.6 ? '#ffb850' : '#ff9a3a'; ctx.fillRect(fx + 0.6, fy - 2, tw * 0.4 - 1.2, 4.4); ctx.group = 0;
      ctx.fillStyle = '#3a2418'; for (let i = 1; i < 3; i++) ctx.fillRect(fx + tw * 0.4 * i / 3 - 0.4, fy - 2.6, 0.9, 5.6);
    } else {
      ctx.fillStyle = `rgba(255,${(140 + g * 60) | 0},60,${0.75 + g * 0.2})`;
      ctx.fillRect(hipX + 1, lerp(hipY, sy, 0.62) - 2, tw * 0.34, 4.5);
    }
  }
  if (L.apron && !L.apronBig) { ctx.fillStyle = col(L.apron); ctx.fillRect(hipX - tw / 2 + 1, hipY - 6, tw - 1, 8); }
  if (L.trim && !L.furnace) { ctx.strokeStyle = col(L.trim); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(hipX - tw / 2 + 1, hipY - 2); ctx.lineTo(hipX + tw / 2 - 1, hipY - 2); ctx.stroke(); }
  if (L.rags) { ctx.strokeStyle = col(L.dark); ctx.lineWidth = 1.2; for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(hipX + i * 2.4, hipY); ctx.lineTo(hipX + i * 2.4 + drift * 3, hipY + 4 + (i & 1) * 2); ctx.stroke(); } }
  if (L.lantern) {
    ctx.fillStyle = out; ctx.fillRect(hipX - tw / 2 - 2, hipY - 2, 4, 5);
    ctx.fillStyle = L.lantern; ctx.fillRect(hipX - tw / 2 - 1, hipY - 1, 2, 3);
  }
  if (pix && L.stole) {
    // a gold stole down the robe's front, and a sigil on the breast that burns
    ctx.strokeStyle = L.stole; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(sx + tw * 0.18, sy + 2); ctx.lineTo(lerp(hipX, sx, 0.25) + tw * 0.24, lerp(hipY, sy, 0.25)); ctx.lineTo(hipX + tw * 0.4 + drift * 4, -1.5 + (p.lift || 0)); ctx.stroke();
    ctx.strokeStyle = shade(L.stole, 0.6); ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(hipX - tw * 0.5 - 1.5 + drift * 6, -2.4 + (p.lift || 0)); ctx.lineTo(hipX + tw * 0.5 + 1.5 + drift * 5, -2.4 + (p.lift || 0)); ctx.stroke();
  }
  if (pix && L.sigil) {
    const gx = lerp(hipX, sx, 0.62) + 0.5, gy = lerp(hipY, sy, 0.62);
    ctx.fillStyle = L.sigil; ctx.beginPath(); ctx.moveTo(gx, gy - 2.2); ctx.lineTo(gx + 1.5, gy); ctx.lineTo(gx, gy + 2.2); ctx.lineTo(gx - 1.5, gy); ctx.closePath(); ctx.fill();
  }
  if (pix && L.keys) {
    // a ring of keys on the belt
    const kx = hipX + tw * 0.32, ky = hipY + 0.5;
    ctx.strokeStyle = L.keys; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.arc(kx, ky, 1.6, 0, TAU); ctx.stroke();
    ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(kx - 0.6, ky + 1.4); ctx.lineTo(kx - 1.2 + drift * 2, ky + 5); ctx.moveTo(kx + 0.8, ky + 1.4); ctx.lineTo(kx + 1.6 + drift * 2, ky + 4.2); ctx.stroke();
    ctx.fillStyle = shade(L.keys, 0.7); ctx.fillRect(kx - 2 + drift * 2, ky + 4.4, 1.6, 1); ctx.fillRect(kx + 1.4 + drift * 2, ky + 3.6, 1.4, 1);
  }
  // --- front leg
  if (!L.robe) {
    seg(ctx, [hipX + 1, hipY, legF[0], legF[1], legF[2], legF[3]], b.limbW, col(shade(L.dark, 1.18)), out);
    seg(ctx, [legF[2], legF[3], legF[2] + 2.8, legF[3]], b.limbW - 0.6, col(shade(L.dark, 1.18)), out);
  }
  // --- a smith's leather apron, over both legs, from the chest to the knees
  if (L.apronBig) {
    // (a boss's apron hem swings 3 frames behind his body: enemies.js bossLag)
    const k0 = L.furnace ? 0.5 : 0.72, ax = lerp(hipX, sx, k0), ay = lerp(hipY, sy, k0), bx = hipX + drift * 2 + (f.lag ? clamp(f.lag[3][0], -5, 5) * 0.6 : 0), by = hipY + b.thigh * 0.72;
    ctx.fillStyle = col(L.apron); ctx.beginPath();
    ctx.moveTo(ax - tw * 0.36, ay); ctx.lineTo(ax + tw * 0.42, ay);
    ctx.lineTo(bx + tw * 0.56, by); ctx.lineTo(bx - tw * 0.46, by + 1); ctx.closePath(); ctx.fill();
    if (pix) {
      // a darker hem, a stitched seam down the middle and the straps up to the shoulders
      ctx.fillStyle = shade(L.apron, 0.62); ctx.beginPath();
      ctx.moveTo(bx - tw * 0.46, by - 0.4); ctx.lineTo(bx + tw * 0.56, by - 1.4); ctx.lineTo(bx + tw * 0.56, by); ctx.lineTo(bx - tw * 0.46, by + 1); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = shade(L.apron, 1.3); ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(ax + tw * 0.03, ay + 1.4); ctx.lineTo(bx + tw * 0.05, by - 2); ctx.stroke();
      // the stitches either side of the seam and along the hem: pale thread, a pixel every other one
      ctx.fillStyle = '#c8a476';
      for (let i = 0; i < 6; i++) {
        const u = (i + 0.5) / 6, mx = lerp(ax + tw * 0.03, bx + tw * 0.05, u), my = lerp(ay + 1.4, by - 2, u);
        ctx.fillRect(mx - 1.6, my - 0.3, 0.6, 0.6); ctx.fillRect(mx + 1.1, my - 0.3, 0.6, 0.6);
      }
      for (let i = 0; i < 7; i++) { const u = (i + 0.5) / 7; ctx.fillRect(lerp(bx - tw * 0.42, bx + tw * 0.52, u) - 0.3, lerp(by - 1.2, by - 2.2, u) - 0.3, 0.6, 0.6); }
      ctx.strokeStyle = shade(L.apron, 0.8); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(ax + tw * 0.3, ay); ctx.lineTo(sx + 2, sy + 1.5); ctx.stroke();
      ctx.fillStyle = '#d8b45a'; ctx.fillRect(ax + tw * 0.28, ay - 0.2, 1.2, 1.2); ctx.fillRect(ax - tw * 0.3, ay - 0.2, 1.2, 1.2);
    }
  }
  // --- scarf: two tails that stream behind and lift when falling
  if (L.scarf && !p.rot) drawScarfTails(ctx, sx, sy, f.t || 0, drift, rise, col(L.scarf), out);
  // --- head
  drawHead(ctx, L, hx, hy, lean + (p.head || 0), col, out, f);
  // --- weapon (behind the front arm so the hand grips it)
  const wx = armF[2], wy = armF[3];
  if (pix) ctx.group = G_WEAPON;
  if (p.item) drawWeapon(ctx, p.item, wx, wy, 0, { outline: out });
  else if (f.weapon) drawWeapon(ctx, f.weapon, wx, wy, p.weapon, { outline: out, draw: p.draw, hot: f.hot, heat: f.heat, accent: L.edge });
  if (f.weapon === 'lash' && p.whip > 0 && f.whipLen) {
    const k = p.whip, reach = f.whipLen * Math.sin(Math.min(1, k * 1.15) * Math.PI * 0.5);
    ctx.strokeStyle = out; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath(); ctx.moveTo(wx, wy);
      ctx.quadraticCurveTo(wx + reach * 0.5, wy - 14 * (1 - k), wx + reach, wy + 2 + 3 * Math.sin(k * 9));
      ctx.stroke(); ctx.strokeStyle = '#a87850'; ctx.lineWidth = 1.5;
    }
  }
  if (pix) ctx.group = 0;
  // --- front arm
  seg(ctx, [sx + 1, sy + 1, armF[0], armF[1], armF[2], armF[3]], b.limbW - 0.3, col(L.arms || L.cloth), out);
  if (pix && L.bracer) seg(ctx, [lerp(armF[0], armF[2], 0.5), lerp(armF[1], armF[3], 0.5), lerp(armF[0], armF[2], 0.86), lerp(armF[1], armF[3], 0.86)], b.limbW + 0.3, L.bracer, null);
  if (pix && L.plate) {
    // a steel pauldron over the front shoulder, its rim catching the light
    ctx.fillStyle = L.plate; ctx.beginPath(); ctx.ellipse(sx + 1, sy + 1.5, b.limbW * 0.85, b.limbW * 0.62, lean, Math.PI, TAU); ctx.lineTo(sx + 1 + b.limbW * 0.85, sy + 2.5); ctx.lineTo(sx + 1 - b.limbW * 0.85, sy + 2.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = L.trim; ctx.fillRect(sx + 1 - b.limbW * 0.85, sy + 2, b.limbW * 1.7, 0.8);
  }
  if (L.hands && pix) { ctx.fillStyle = L.hands; ctx.beginPath(); ctx.arc(armF[2], armF[3], 1.7, 0, TAU); ctx.fill(); }
  else { ctx.fillStyle = col(L.skin); ctx.beginPath(); ctx.arc(armF[2], armF[3], 1.4, 0, TAU); ctx.fill(); }
  // --- shield in the off hand, drawn in front
  if (f.shield) {
    const up = p.shieldUp || 0;
    const shx = up ? armB[2] + 2 : hipX + 3, shy = up ? armB[3] : lerp(hipY, sy, 0.5);
    drawShield(ctx, shx, shy, { big: f.shield === 'tower', outline: out, color: f.shieldColor, trim: L.trim, flash: f.shieldFlash });
  }
  ctx.restore();
  return { headX: f.x + hx * f.facing * sc, headY: f.y + hy * sc, handX: f.x + wx * f.facing * sc, handY: f.y + wy * sc };
}

// The scarf's two tails, tied on at (sx, sy) in the figure's own space (facing right). drift: how fast the wearer
// moves backward (-1..1, so a run streams the tails out behind), rise: falling (+) or rising (-).
export function drawScarfTails(ctx, sx, sy, t, drift, rise, colour, out, k = 1) {
  const flow = 0.45 + Math.abs(drift);
  for (const [len, ph, wd] of [[15 * k, 0, 2.6], [10 * k, 1.7, 2]]) {
    const pts = [];
    for (let i = 0; i <= 5; i++) {
      const u = i / 5, reach = len + Math.max(0, -drift) * 10 * k;
      pts.push(sx - 2 - u * reach, sy + 2 + u * (3 - rise * 9) + Math.sin(t * 11 - u * 4.5 + ph) * u * 2.4 * flow);
    }
    for (const [c, w] of [[out, wd + 2], [colour, wd]]) {
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(sx + 1.5, sy + 1.5);
      for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      ctx.stroke();
    }
  }
}

function drawHead(ctx, L, hx, hy, ang, col, out, f) {
  const r = L.body.headR;
  ctx.save(); ctx.translate(hx, hy); ctx.rotate(ang);
  ctx.fillStyle = out; ctx.beginPath(); ctx.arc(0, 0, r + 1, 0, TAU); ctx.fill();
  ctx.fillStyle = col(L.skin); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
  const hc = col(L.hatColor || L.dark);
  switch (L.hat) {
    case 'brim': {
      ctx.fillStyle = col('#0e1218'); ctx.beginPath(); ctx.arc(0.5, 0.5, r - 0.4, 0, TAU); ctx.fill();        // face in shadow
      ctx.fillStyle = out; ctx.beginPath(); ctx.ellipse(0, -r * 0.55, r + 5.5, 2.4, -0.05, 0, TAU); ctx.fill();
      ctx.fillStyle = hc; ctx.beginPath(); ctx.ellipse(0, -r * 0.55, r + 4.5, 1.5, -0.05, 0, TAU); ctx.fill();
      ctx.fillStyle = out; ctx.fillRect(-r + 0.2, -r - 4.6, r * 2 - 0.4, 5);
      ctx.fillStyle = hc; ctx.fillRect(-r + 1.2, -r - 3.6, r * 2 - 2.4, 3.6);
      ctx.fillStyle = col(L.trim); ctx.fillRect(-r + 1.2, -r - 1, r * 2 - 2.4, 1);
      ctx.fillStyle = col(L.eye); ctx.fillRect(1.2, -0.4, 1.3, 1.2); ctx.fillRect(-1.1, -0.4, 1, 1.2);
      break;
    }
    case 'hood': {
      ctx.fillStyle = hc; ctx.beginPath(); ctx.arc(-0.6, -0.4, r + 0.4, Math.PI * 0.55, Math.PI * 1.95); ctx.lineTo(-r - 3, 2); ctx.closePath(); ctx.fill();
      if (L.eye2 && ctx.pix) { ctx.fillStyle = '#0c0a14'; ctx.fillRect(-0.4, -1, r + 0.2, 2.2); ctx.fillStyle = L.eye; ctx.fillRect(1.4, -0.7, 1.8, 1.4); ctx.fillRect(-0.2, -0.7, 1, 1.4); }
      else { ctx.fillStyle = col(L.eye); ctx.fillRect(1.4, -0.6, 1.4, 1.2); }
      break;
    }
    case 'cowl': {
      ctx.fillStyle = out; ctx.beginPath(); ctx.moveTo(-r - 2.5, r + 1.5); ctx.lineTo(-r * 0.4, -r - 4.5); ctx.lineTo(r * 0.9, -r - 2); ctx.lineTo(r + 2, r + 1.5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = hc; ctx.beginPath(); ctx.moveTo(-r - 1.4, r + 0.6); ctx.lineTo(-r * 0.3, -r - 3.2); ctx.lineTo(r * 0.7, -r - 1.2); ctx.lineTo(r + 1, r + 0.6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = col('#0a0810'); ctx.beginPath(); ctx.arc(1, 0.4, r - 1, 0, TAU); ctx.fill();
      ctx.fillStyle = col(L.eye); ctx.fillRect(1, -0.2, 1.4, 1.2); ctx.fillRect(-1, -0.2, 1, 1.2);
      break;
    }
    case 'helm': {
      ctx.fillStyle = hc; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.fillStyle = col('#0a0c10'); ctx.fillRect(-0.5, -1, r + 0.5, 1.6);
      // the visor slit burns: a thin bar of light across the face
      if (L.visor && ctx.pix) { ctx.fillStyle = L.visor; ctx.fillRect(r * 0.1, -0.75, r * 0.78, 0.95); }
      else { ctx.fillStyle = col(L.eye); ctx.fillRect(1.5, -0.8, 1.6, 1.1); }
      ctx.fillStyle = col(L.trim); ctx.fillRect(-1, -r - 1.5, 2, 2.5);
      break;
    }
    case 'dome': {
      ctx.fillStyle = hc; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.fillStyle = col(L.eye); ctx.fillRect(0.5, -1, r - 0.5, 2);
      break;
    }
    case 'spike': {
      ctx.fillStyle = out; ctx.beginPath(); ctx.moveTo(-r - 0.5, -0.5); ctx.lineTo(0, -r - 2.5); ctx.lineTo(r + 6, -r + 1); ctx.lineTo(r, 0.5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = hc; ctx.beginPath(); ctx.moveTo(-r + 0.5, -1); ctx.lineTo(0, -r - 1.2); ctx.lineTo(r + 4, -r + 1); ctx.lineTo(r - 0.6, -0.4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = col(L.eye); ctx.fillRect(1.2, 0, 1.5, 1.2);
      break;
    }
    case 'candle': {
      const fl = Math.sin((f.t || 0) * 17) * 0.6;
      ctx.fillStyle = col('#f4ecd0'); ctx.fillRect(-1.8, -r - 4, 3.6, 4.5);
      ctx.fillStyle = col(L.skin); ctx.beginPath(); ctx.arc(-r + 1, -r + 1.5, 1.6, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.arc(r - 1.4, -r + 2, 1.4, 0, TAU); ctx.fill();   // drips
      if (ctx.pix) ctx.group = G_EMIT;
      ctx.fillStyle = '#ffb040'; ctx.beginPath(); ctx.ellipse(fl * 0.4, -r - 6.2, 1.7, 2.8 + fl * 0.4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff6c0'; ctx.beginPath(); ctx.ellipse(fl * 0.3, -r - 5.6, 0.8, 1.5, 0, 0, TAU); ctx.fill();
      if (ctx.pix) ctx.group = 0;
      ctx.fillStyle = col(L.eye); ctx.fillRect(1.2, -0.6, 1.3, 1.5); ctx.fillRect(-1, -0.6, 1.1, 1.5);
      break;
    }
    case 'bare': {
      ctx.fillStyle = col(L.dark); ctx.fillRect(0.4, 1.4, r - 0.6, 1);
      if (L.eye2 && ctx.pix) { ctx.fillStyle = '#121a16'; ctx.fillRect(-1.8, -1.6, r + 1.6, 2.6); ctx.fillStyle = L.eye; ctx.fillRect(1.3, -1.2, 1.8, 1.6); ctx.fillRect(-1.3, -1.2, 1.4, 1.6); }
      else { ctx.fillStyle = col(L.eye); ctx.fillRect(1.3, -1, 1.5, 1.5); ctx.fillStyle = col('#1a2420'); ctx.fillRect(-1.2, -1, 1.2, 1.5); }
      break;
    }
    case 'bellhelm': {
      if (out) { ctx.fillStyle = out; ctx.beginPath(); ctx.moveTo(-r - 3.5, r + 1.5); ctx.quadraticCurveTo(-r - 1.5, -r - 5.5, 0, -r - 5.5); ctx.quadraticCurveTo(r + 1.5, -r - 5.5, r + 3.5, r + 1.5); ctx.closePath(); ctx.fill(); }
      if (ctx.pix) {
        // the crown loop the bell was hung by
        ctx.strokeStyle = shade(L.hatColor, 0.8); ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(0, -r - 5.2, 1.7, Math.PI, TAU); ctx.stroke();
      }
      ctx.fillStyle = hc; ctx.beginPath(); ctx.moveTo(-r - 2.4, r + 0.5); ctx.quadraticCurveTo(-r - 0.8, -r - 4.4, 0, -r - 4.4); ctx.quadraticCurveTo(r + 0.8, -r - 4.4, r + 2.4, r + 0.5); ctx.closePath(); ctx.fill();
      if (ctx.pix) {
        // verdigris run down from the shoulder of the bell; cast bands round its waist, still molten in the seams
        // (they glow, and pulse: blitSprite's accent layer), and the flared lip below them
        if (L.patina) {
          ctx.fillStyle = L.patina;
          for (const [px, py, ph] of [[-r * 0.7, -r * 0.5, 2.2], [-r * 0.15, -r * 0.45, 1.4], [r * 0.45, -r * 0.5, 2.6], [-r * 0.95, r * 0.3, 1.6], [r * 0.2, r * 0.32, 2]]) ctx.fillRect(px, py, 0.8, ph);
          ctx.fillStyle = shade(L.patina, 0.72); ctx.fillRect(-r * 0.45, -r - 2.6, 1.2, 1.4); ctx.fillRect(r * 0.55, -r * 0.05, 1, 1.2);
        }
        ctx.fillStyle = L.seam || shade(L.hatColor, 0.66);
        ctx.fillRect(-r - 1, -r * 0.62, r * 2 + 2, 0.9); ctx.fillRect(-r - 1.6, r * 0.2, r * 2 + 3.2, 0.9);
        ctx.fillStyle = shade(L.hatColor, 1.18); ctx.fillRect(-r - 3, r - 0.4, r * 2 + 6, 1.4);
      } else { ctx.fillStyle = col(shade(L.hatColor, 1.3)); ctx.fillRect(-r - 2, r - 1.2, r * 2 + 4, 1.2); }
      ctx.fillStyle = col('#0c0704'); ctx.fillRect(-0.5, -1.2, r + 2, 2);
      ctx.fillStyle = col(L.eye); ctx.fillRect(1.6, -1, 2, 1.5);
      break;
    }
    case 'mitre': {
      ctx.fillStyle = out; ctx.beginPath(); ctx.moveTo(-r - 0.5, -r + 1.5); ctx.lineTo(0, -r - 10.5); ctx.lineTo(r + 0.5, -r + 1.5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = hc; ctx.beginPath(); ctx.moveTo(-r + 0.5, -r + 1); ctx.lineTo(0, -r - 9); ctx.lineTo(r - 0.5, -r + 1); ctx.closePath(); ctx.fill();
      ctx.fillStyle = col(L.trim); ctx.fillRect(-0.6, -r - 7, 1.2, 7);
      ctx.fillStyle = col('#0a0c14'); ctx.beginPath(); ctx.arc(0.6, 0.4, r - 0.8, 0, TAU); ctx.fill();
      ctx.fillStyle = col(L.eye); ctx.fillRect(1.2, -0.4, 1.5, 1.3); ctx.fillRect(-1.2, -0.4, 1.2, 1.3);
      break;
    }
    default: break;
  }
  ctx.restore();
}

// ---------------------------------------------------------------- creatures that are not people
// Their colours, so the readability lift (biomeLook) and the emissive accents work on them as on the rigs.
export const CREATURES = {
  gloomwing: { body: '#4c3a62', wing: '#6c5690', membrane: '#3e2f52', bone: '#8a76aa', eye: '#ffd28a', glow: ['#ff5a4a'], accent: '#ffc86a', outline: '#08060c' },
  skitter: { body: '#c4623a', back: '#e88c56', belly: '#7a3a2a', leg: '#d8c6a2', eye: '#ff4ad2', accent: '#ff4ad2', outline: '#070a08' },
  spitter: { body: '#6a9e52', stalk: '#4c6c3e', spots: '#a8d870', lip: '#2a3a20', glow: ['#c8ff7a'], accent: '#c8ff7a', outline: '#070a08' },
};

export function drawGloomwing(ctx, x, y, facing, t, o = {}) {
  const C = o.look || CREATURES.gloomwing, pix = !!ctx.pix, s0 = o.scale || 1;
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(facing * s0, s0);
  if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;
  const flap = Math.sin(t * (o.fast ? 26 : 14));
  const wf = !pix && o.flash ? '#ffffff' : null;
  const body = wf || C.body, out = pix ? null : C.outline;
  for (const s of [-1, 1]) {
    const wing = wf || (s < 0 ? C.membrane : C.wing);
    if (out) { ctx.fillStyle = out; ctx.beginPath(); ctx.moveTo(0, -2); ctx.quadraticCurveTo(s * 9, -9 - flap * 7, s * 15, -3 - flap * 9); ctx.quadraticCurveTo(s * 10, 1 - flap * 3, s * 7, 4 - flap * 2); ctx.lineTo(0, 3); ctx.closePath(); ctx.fill(); }
    ctx.fillStyle = wing; ctx.beginPath(); ctx.moveTo(0, -1); ctx.quadraticCurveTo(s * 8, -7 - flap * 7, s * 13.5, -3 - flap * 8.5);
    // a scalloped trailing edge between the finger bones
    ctx.quadraticCurveTo(s * 11, -1 - flap * 5, s * 9.5, 0.5 - flap * 4); ctx.quadraticCurveTo(s * 8, 1 - flap * 2.5, s * 6, 3 - flap * 2);
    ctx.lineTo(0, 2); ctx.closePath(); ctx.fill();
    if (pix) { ctx.strokeStyle = C.bone; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(s * 2, -1); ctx.quadraticCurveTo(s * 8, -6 - flap * 6.5, s * 13, -3 - flap * 8.2); ctx.stroke(); }
  }
  ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(0, 0, 4.5, 5.5, 0, 0, TAU); ctx.fill();
  if (pix) {
    // ears and a pale snout
    ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(-2.6, -3.6); ctx.lineTo(-1.6, -7.6); ctx.lineTo(-0.4, -4.4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0.8, -4.2); ctx.lineTo(2.4, -7.8); ctx.lineTo(3.2, -3.4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.bone; ctx.fillRect(3, 0.4, 1.6, 1.4);
  }
  ctx.fillStyle = o.eye || C.eye; ctx.beginPath(); ctx.arc(1.5, -1, 2, 0, TAU); ctx.fill();
  ctx.fillStyle = '#1a0e08'; ctx.fillRect(1.8, -1.8, 1.2, 1.8);
  ctx.restore();
}

export function drawSkitter(ctx, x, y, facing, t, o = {}) {
  const C = o.look || CREATURES.skitter, pix = !!ctx.pix, s0 = o.scale || 1;
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(facing * s0, s0);
  if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;
  const out = pix ? null : C.outline, wf = !pix && o.flash ? '#ffffff' : null, body = wf || C.body, lift = o.air ? -2 : 0, cr = (o.crouch || 0) * 2;
  ctx.lineCap = 'round';
  // three pairs of legs, the far ones darker; they scuttle when it runs
  for (let i = 0; i < 3; i++) {
    const ph = t * (o.moving ? 22 : 3) + i * 2.1;
    for (const s of [-1, 1]) {
      const kx = s * (3 + i * 2.2), fx = s * (5.5 + i * 2.6) + Math.sin(ph + s) * 1.5 * (o.moving ? 1 : 0.2);
      seg(ctx, [s * 2, -4 + lift, kx, -8.5 + lift - cr, fx, o.air ? -1 : 0], pix ? 1 : 1.3, wf || (pix && i === 1 ? shade(C.leg, 0.78) : C.leg), out);
    }
  }
  const by = -5 + lift + cr;
  if (out) { ctx.fillStyle = out; ctx.beginPath(); ctx.ellipse(0, by, 6, 4.6, 0, 0, TAU); ctx.fill(); }
  if (pix) { ctx.fillStyle = C.belly; ctx.beginPath(); ctx.ellipse(0, by + 1.2, 5.4, 3, 0, 0, TAU); ctx.fill(); }
  ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(-0.4, by - 0.4, 5.4, 3.8, 0, 0, TAU); ctx.fill();
  if (pix) {
    // segment ridges across the shell and a head with mandibles
    ctx.fillStyle = C.back; ctx.beginPath(); ctx.ellipse(-1, by - 2.6, 3.6, 1.3, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = C.belly; ctx.fillRect(-2.6, by - 3.6, 0.8, 4.2); ctx.fillRect(0.6, by - 3.8, 0.8, 4.4);
    ctx.fillStyle = shade(C.body, 0.72); ctx.beginPath(); ctx.ellipse(4.6, by + 0.4, 2.4, 2, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = C.leg; ctx.fillRect(6.2, by + 1.4, 1.6, 0.8); ctx.fillRect(6.6, by + 2.2, 0.8, 0.9);
  }
  ctx.fillStyle = o.eye || C.eye; ctx.fillRect(4.4, by - 1.4, 1.6, 1.6); ctx.fillRect(2.6, by - 1.6, 1.2, 1.2);
  ctx.restore();
}

export function drawSpitter(ctx, x, y, t, o = {}) {
  // hangs from the ceiling at (x, y)
  const C = o.look || CREATURES.spitter, pix = !!ctx.pix, s0 = o.scale || 1;
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(s0, s0);
  if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;
  const out = pix ? null : C.outline, wf = !pix && o.flash ? '#ffffff' : null;
  const body = wf || C.body, sw = Math.sin(t * 2) * 1.5, puff = (o.puff || 0) * 3;
  seg(ctx, [0, 0, sw * 0.5, 6, sw, 11], 3, wf || C.stalk, out);
  if (pix) { ctx.fillStyle = C.stalk; ctx.beginPath(); ctx.ellipse(0, 0.6, 3.4, 1.6, 0, 0, TAU); ctx.fill(); }   // the foot it clings by
  if (out) { ctx.fillStyle = out; ctx.beginPath(); ctx.ellipse(sw, 16, 7.5 + puff, 7 + puff, 0, 0, TAU); ctx.fill(); }
  ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(sw, 16, 6.5 + puff, 6 + puff, 0, 0, TAU); ctx.fill();
  if (pix) {
    // pale blisters on the sac
    ctx.fillStyle = C.spots;
    ctx.fillRect(sw - 3.6 - puff * 0.5, 12.6 - puff * 0.4, 1.4, 1.4); ctx.fillRect(sw + 2 + puff * 0.5, 11.6 - puff * 0.6, 1.2, 1.2); ctx.fillRect(sw - 1, 10.8 - puff * 0.7, 1, 1);
    ctx.fillStyle = C.lip; ctx.beginPath(); ctx.ellipse(sw + (o.aim || 0) * 2.5, 19, 3.6 + puff * 0.6, 2.8 + puff * 0.8, 0, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = o.glow || C.glow[0]; ctx.beginPath(); ctx.ellipse(sw + (o.aim || 0) * 2.5, 19, 2.6 + puff * 0.6, 2 + puff * 0.8, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#132010'; ctx.beginPath(); ctx.ellipse(sw + (o.aim || 0) * 2.5, 19.3, 1.3, 1, 0, 0, TAU); ctx.fill();
  ctx.restore();
}

// Rasterise one of the creatures into a sprite (its anchor at the sprite's origin). f: the draw options plus
// { kind, facing, t, look, flash, flashColor }; o: the finishing options, as renderFigure.
export function renderCreature(spr, f, o = {}) {
  const C = f.look || CREATURES[f.kind], P = pixCtx();
  P.begin(skipSet(C), emitSet(C));
  if (f.kind === 'gloomwing') drawGloomwing(P, spr.ox, spr.oy, f.facing, f.t, f);
  else if (f.kind === 'skitter') drawSkitter(P, spr.ox, spr.oy, f.facing, f.t, f);
  else drawSpitter(P, spr.ox, spr.oy, f.t, f);
  const fl = f.flash || 0;
  finishSprite(spr, P, { facing: f.kind === 'spitter' ? 1 : f.facing, flash: o.flashAmt ?? flashAmount(fl), flashColor: f.flashColor || '#ffffff', outline: o.outline ?? (fl > 0.5 ? packHex(f.flashColor || '#ffffff') : undefined), rim: o.rim, rimIn: o.rimIn, windK: o.windK, windColor: o.windColor, light: o.light, dark: o.dark, olLayer: o.olLayer, flashBands: o.flashBands });
}

// ---------------------------------------------------------------- readability
// The kit's floor: a mob's mid tone keeps at least 0.25 luma from the back wall right behind it. The wall is
// measured (WallProbe: the frame as drawn so far, before the actors, at an eighth of its size), so a lamp's pool,
// a dark corner or a window counts. Against a dark wall the mob's colours are lifted in lightness (hue kept,
// saturation nudged up) until they clear it; against a bright one (daylight, a lit furnace wall) they are pressed
// down into a silhouette instead. The result is made once per look, wall level and way.
// (a mob's mid tone falls below its lit colours: a third or more of it sits in the dark band, so the offsets
// are set well past 0.25)
const LIFT_KEYS = { cloth: 0.42, skin: 0.38, hatColor: 0.38, coat: 0.36, dark: 0.28, body: 0.42, wing: 0.36, membrane: 0.28, stalk: 0.3, back: 0.42, leg: 0.38, arms: 0.38, plate: 0.4 };
const DROP_KEYS = { cloth: 0.36, skin: 0.34, hatColor: 0.34, coat: 0.36, dark: 0.4, body: 0.36, wing: 0.36, membrane: 0.4, stalk: 0.38, back: 0.32, leg: 0.34, arms: 0.36, plate: 0.34 };
// above this wall luma a mob goes dark instead of pale (with a little hysteresis, so it does not flicker)
export const DARKEN_AT = 0.37;
const lifted = new WeakMap();
function rgbHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslRgb(h, s, l) {
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
export function liftColour(hex, minLuma, sk = 1.45, s0 = 0.06) {
  const c = hexToRgb(hex);
  if (lumaRGB(c[0], c[1], c[2]) >= minLuma) return hex;
  // lighter, and more saturated with it, so a lifted colour stays a colour instead of going pastel
  const [h, s, l] = rgbHsl(c[0], c[1], c[2]), s2 = Math.min(1, s * sk + s0);
  let lo = l, hi = 0.97;
  for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2, v = hslRgb(h, s2, m); if (lumaRGB(v[0], v[1], v[2]) < minLuma) lo = m; else hi = m; }
  const v = hslRgb(h, s2, hi);
  return rgbToHex(v[0], v[1], v[2]);
}
export function dropColour(hex, maxLuma) {
  const c = hexToRgb(hex);
  if (lumaRGB(c[0], c[1], c[2]) <= maxLuma) return hex;
  const [h, s, l] = rgbHsl(c[0], c[1], c[2]);
  let lo = 0, hi = l;
  for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2, v = hslRgb(h, Math.min(1, s * 1.1), m); if (lumaRGB(v[0], v[1], v[2]) > maxLuma) hi = m; else lo = m; }
  const v = hslRgb(h, Math.min(1, s * 1.1), lo);
  return rgbToHex(v[0], v[1], v[2]);
}
// L's colours against a wall of luma W (quantised by the caller; null: the biome's painted wall, wallHex), pressed
// dark when dark is set. A boss reads by its size, its rim and its fill (the boss's draw): it keeps more of its
// own palette, lifted only against the painted wall, so it does not change colour as it crosses the arena.
export function biomeLook(L, wallHex, W = null, dark = false) {
  if (L && L.boss) { W = null; dark = false; }
  if (!L || (W == null && !wallHex)) return L;
  if (W == null) { const w = hexToRgb(wallHex); W = lumaRGB(w[0], w[1], w[2]) / 1.25; dark = false; }
  let m = lifted.get(L);
  if (!m) { m = new Map(); lifted.set(L, m); }
  const k = (dark ? 'd' : 'l') + Math.round(W * 100);
  let v = m.get(k);
  if (!v) {
    v = { ...L }; const kk = L.boss ? 0.55 : 1;
    if (dark) { for (const c in DROP_KEYS) if (typeof L[c] === 'string' && !FIXED.has(L[c])) v[c] = dropColour(L[c], Math.max(0.05, W - DROP_KEYS[c] * kk)); }
    else for (const c in LIFT_KEYS) if (typeof L[c] === 'string' && !FIXED.has(L[c])) v[c] = liftColour(L[c], Math.min(0.88, W * 1.25 + LIFT_KEYS[c] * kk), L.boss ? 1.15 : 1.45, L.boss ? 0 : 0.06);
    m.set(k, v);
  }
  return v;
}

// The back wall behind the actors, measured: the frame so far drawn down to an eighth of its size and read back
// (every few frames: the walls change slowly). The shrinking happens on a canvas that is never read, so only the
// small copy comes back from the GPU. at() gives the median luma of the cells behind a box in world px.
export class WallProbe {
  constructor(W, H, cell = 8) {
    this.cell = cell; this.w = Math.ceil(W / cell); this.h = Math.ceil(H / cell);
    this.small = makeCanvas(this.w, this.h); this.sx = this.small.getContext('2d');
    this.cv = makeCanvas(this.w, this.h); this.cx = this.cv.getContext('2d', { willReadFrequently: true });
    this.L = new Float32Array(this.w * this.h); this.rgb = new Uint8Array(this.w * this.h * 3); this.n = 0; this.ok = false; this.ox = 0; this.oy = 0; this.v = [];
  }
  sample(src, ox, oy, every = 3) {
    if (this.ok && (++this.n % every)) return;
    const s = this.sx, c = this.cx;
    s.globalCompositeOperation = 'copy'; s.imageSmoothingEnabled = true; s.imageSmoothingQuality = 'high';
    s.drawImage(src, 0, 0, src.width, src.height, 0, 0, this.w, this.h);
    c.globalCompositeOperation = 'copy'; c.drawImage(this.small, 0, 0);
    const d = c.getImageData(0, 0, this.w, this.h).data, Lm = this.L;
    const C = this.rgb;
    for (let i = 0, j = 0; i < Lm.length; i++, j += 4) { Lm[i] = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255; C[i * 3] = d[j]; C[i * 3 + 1] = d[j + 1]; C[i * 3 + 2] = d[j + 2]; }
    this.ox = ox; this.oy = oy; this.ok = true;
  }
  at(x0, y0, x1, y1) {
    if (!this.ok) return null;
    const c = this.cell, v = this.v; v.length = 0;
    const cx0 = Math.max(0, Math.floor((x0 - this.ox) / c)), cx1 = Math.min(this.w - 1, Math.floor((x1 - this.ox) / c));
    const cy0 = Math.max(0, Math.floor((y0 - this.oy) / c)), cy1 = Math.min(this.h - 1, Math.floor((y1 - this.oy) / c));
    for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) v.push(this.L[y * this.w + x]);
    if (!v.length) return null;
    v.sort((a, b) => a - b);
    return v[v.length >> 1];
  }
  // the mean colour ([r, g, b] 0..255) of the cells behind a box in world px, or null
  rgbAt(x0, y0, x1, y1) {
    if (!this.ok) return null;
    const c = this.cell, C = this.rgb;
    const cx0 = Math.max(0, Math.floor((x0 - this.ox) / c)), cx1 = Math.min(this.w - 1, Math.floor((x1 - this.ox) / c));
    const cy0 = Math.max(0, Math.floor((y0 - this.oy) / c)), cy1 = Math.min(this.h - 1, Math.floor((y1 - this.oy) / c));
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) { const i = (y * this.w + x) * 3; r += C[i]; g += C[i + 1]; b += C[i + 2]; n++; }
    return n ? [r / n, g / n, b / n] : null;
  }
}

// Materials with a ramp of their own: bronze takes a hot gold highlight, worked leather a warm brown one.
// The Bellfounder's: a scorched red-brown work shirt, bare smith's arms that take the furnace light warm, and
// charcoal breeches.
const FIXED = new Set(['#c08a3a', '#6a4630', '#c09040', '#5a3428', '#b87c58', '#3a3432']);
setRamp('#c08a3a', '#ffe2a0', '#cc9040', '#83521f', '#4a2a12');
setRamp('#c09040', '#ffe6a8', '#d09a48', '#8a5a26', '#4e2e14');
setRamp('#6a4630', '#a2704a', '#6c4832', '#45291c', '#2a1810');
setRamp('#5a3428', '#a8603e', '#62392a', '#3a2019', '#1f110d');
setRamp('#b87c58', '#ffc690', '#bc7e58', '#7c4a32', '#4a2a1c');
setRamp('#3a3432', '#7e726a', '#3e3836', '#262224', '#141112');
