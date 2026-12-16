// Two bosses with rigs of their own (the Bellfounder keeps the shared one in rig.js): the same poses (rig.js
// poseSwing, poseCast, ...), the same pixel pass (pixel.js: a ramp per material, the dark band, one outline round
// the silhouette, emissive accents on their own layer), but their own bodies and silhouettes.
//   The Gaoler: a hunched warden twice the hero's height, a cage strapped to his back with a lamp burning in it,
//   an iron jailer's mask with slit eyes, a cell door for a shield, a flail of keys on a chain and a chain dragged
//   behind him.
//   The Hierophant: tall and thin in a long robe and a pale chasuble, a mitre, a gold mask, a bell on a staff, a
//   halo of sigils round his head (pulsing on a 1.2 s sine) and two censers floating beside him.
// Figure space as in rig.js: origin at the feet, +x the way he faces, -y up; f.look.scale px a unit.
// Each returns { headX, headY, handX, handY, top }: top is how far (px) the body reaches over the head point (the
// cage, the mitre), for the health bar and the marks; the swing of a weapon or the halo do not count.
import { TAU, clamp, lerp, shade } from '../core/util.js';
import { G_WEAPON, G_EMIT } from './pixel.js';

function ik(rx, ry, tx, ty, a, b, bend) {
  let dx = tx - rx, dy = ty - ry;
  let d = Math.hypot(dx, dy);
  const max = a + b - 0.01, min = Math.abs(a - b) + 0.01;
  if (d > max) { dx *= max / d; dy *= max / d; d = max; }
  if (d < min) d = min;
  const base = Math.atan2(dy, dx);
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const ang = base + bend * Math.acos(cosA);
  return [rx + Math.cos(ang) * a, ry + Math.sin(ang) * a, rx + dx, ry + dy];
}
// a round-capped stroke through points
function cap(ctx, pts, w, col) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = col; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.stroke();
}
function poly(ctx, pts, col) {
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath(); ctx.fill();
}
function disc(ctx, x, y, r, col) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
function ring(ctx, x, y, r, w, col) { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.closePath(); ctx.stroke(); }
function emit(ctx, on, base = 0) { ctx.group = on ? base | G_EMIT : base; }
// a chain along a polyline: a link along it, then one across it, every `step` units
function chain(ctx, pts, col, step = 1.45, w = 0.95) {
  let carry = 0, k = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x0 = pts[i], y0 = pts[i + 1], x1 = pts[i + 2], y1 = pts[i + 3], L = Math.hypot(x1 - x0, y1 - y0);
    if (L < 1e-3) continue;
    const ux = (x1 - x0) / L, uy = (y1 - y0) / L;
    for (let d = carry; d < L; d += step, k++) {
      const x = x0 + ux * d, y = y0 + uy * d;
      if (k & 1) cap(ctx, [x - uy * 0.35, y + ux * 0.35, x + uy * 0.35, y - ux * 0.35], w, shade(col, 0.82));
      else cap(ctx, [x - ux * 0.5, y - uy * 0.5, x + ux * 0.5, y + uy * 0.5], w, col);
    }
    carry = (carry - L) % step; if (carry < 0) carry += step;
  }
}
function quad(x0, y0, cx, cy, x1, y1, n = 10) {
  const o = [];
  for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; o.push(u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1); }
  return o;
}
// the frame every rig starts from: feet at (x, y), mirrored by facing, scaled, rolled
function begin(ctx, f) {
  const L = f.look, p = f.pose, sc = (L.scale || 1) * (f.scale || 1);
  ctx.save();
  ctx.translate(Math.round(f.x), Math.round(f.y));
  ctx.scale(f.facing * sc * (p.sx || 1), sc * (p.sy || 1));
  if (p.rot) { const py = p.pivotY ?? -12; ctx.translate(0, py); ctx.rotate(p.rot); ctx.translate(0, -py); }
  return sc;
}
// a weapon at rest: the shared poses hold it hanging (about 2.25 rad); the swings and thrusts never come near it
const atRest = (w) => w >= 1.9 && w <= 2.9;
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };
const NO_LAG = [null, null, null, [0, 0, null], [0, 0, null], [0, 0, null], [0, 0, null]];

// ---------------------------------------------------------------- the Gaoler
export function gaolerShapes(ctx, f) {
  const L = f.look, b = L.body, p = f.pose, t = f.t || 0;
  const sc = begin(ctx, f);
  const heat = clamp(f.heat || 0, 0, 1), hot = !!f.hot;
  const iron = L.plate, cloth = L.cloth, dark = L.dark, skin = L.skin, leather = L.leather, brass = L.trim;
  const drift = clamp(-(f.vx || 0) * f.facing / 160, -1, 1);
  // what trails him (enemies.js bossLag): where his chest was 3..6 frames ago, from where it is now
  const lag = f.lag || NO_LAG, l4 = lag[4], l5 = lag[5], l6 = lag[6];
  const hipX = p.hipX, hipY = p.hipY + (p.lift || 0), lean = p.lean;
  const ux = Math.sin(lean), uy = -Math.cos(lean);          // up the spine
  const fx = Math.cos(lean), fy = Math.sin(lean);            // out of the chest
  const at = (a, s) => [hipX + ux * b.torso * a + fx * s, hipY + uy * b.torso * a + fy * s];
  const [sx, sy] = at(1, 0);
  // shoulders: the joints sit forward of the spine's top and under the hump
  const jx = sx + fx * 2.2 - ux * 1.6, jy = sy + fy * 2.2 - uy * 1.6;
  // the head juts forward, sunk between the shoulders
  const ha = lean + 0.85 + (p.head || 0) * 0.6;
  const hx = sx + Math.sin(ha) * b.headR * 1.35, hy = sy - Math.cos(ha) * b.headR * 1.35 - 0.6;
  // a wide, bow-legged stance
  const fF = [p.footF[0] + 2.2, p.footF[1]], fB = [p.footB[0] - 2.2, p.footB[1]];
  const legB = ik(hipX - 2, hipY, fB[0], fB[1] - 1.4, b.thigh, b.shin, -1);
  const legF = ik(hipX + 2, hipY, fF[0], fF[1] - 1.4, b.thigh, b.shin, -1);
  // the door: in the back hand. Raised, or driven forward in a bash, it is where the hand is; else it hangs
  // at his front with the hand on its grip
  const door = !!f.shield;
  let hB = [jx + p.handB[0], jy + p.handB[1]];
  let dX = 0, dY = 0;
  if (door) {
    if (p.shieldUp || p.handB[0] > 2) { dX = hB[0] + 1.5; dY = hB[1] + 6; }
    else { dX = hipX + 9 + ux * 2; dY = hipY + 1.5; hB = [dX - 0.5, dY - 4]; }
  }
  const armB = ik(jx - 2.4, jy, hB[0], hB[1], b.upper, b.fore, 1);
  const armF = ik(jx, jy + 0.4, jx + p.handF[0], jy + p.handF[1], b.upper, b.fore, 1);

  // --- the chain he drags: from the back of the belt to the floor behind him, a shackle at its end
  {
    const [cx0, cy0] = at(0.08, -6);
    // the slack swings after the body (5 frames behind) and the shackle drags along the floor after it (6)
    const tail = 8 + Math.max(0, drift) * 6 + Math.sin(t * 1.3) * 0.5 + clamp(-l6[0], -3, 5) * 0.6;
    const pts = [...quad(cx0, cy0, cx0 - 4 + l5[0] * 0.7, -0.6 + Math.min(0, l5[1]) * 0.4, cx0 - 9 + l5[0] * 0.3, -0.9, 8), cx0 - 9 - tail * 0.5, -0.9 + Math.sin(t * 2) * 0.1, cx0 - 9 - tail, -0.9];
    chain(ctx, pts, shade(iron, 0.86));
    disc(ctx, cx0 - 10.5 - tail, -2.1, 2.1, shade(iron, 0.7));
    cap(ctx, [cx0 - 9.6 - tail, -3.7, cx0 - 11.4 - tail, -3.7], 0.7, shade(iron, 0.95));
  }
  // --- the cage on his back, and the lamp in it
  const cH = 19, cW = 12.5;
  const [cbx, cby] = at(0.2, -5.2);
  const cr = lean * 0.45 - 0.08;
  let cageTop;
  {
    ctx.save(); ctx.translate(cbx, cby); ctx.rotate(cr);
    const dome = (x) => -cH + 4.2 * (1 - Math.sqrt(Math.max(0, 1 - (2 * x / cW) ** 2)));
    // the dark inside
    ctx.fillStyle = L.cageIn; ctx.beginPath(); ctx.moveTo(-cW / 2, 0); ctx.lineTo(-cW / 2, -cH + 4.2);
    ctx.quadraticCurveTo(-cW / 2, -cH, 0, -cH); ctx.quadraticCurveTo(cW / 2, -cH, cW / 2, -cH + 4.2); ctx.lineTo(cW / 2, 0); ctx.closePath(); ctx.fill();
    // the lamp: a flame on a short chain from the crown of the cage, brighter in a wind-up, red when he rages
    const sw = Math.sin(t * 1.7) * 0.5 + clamp(l4[0], -4, 4) * 0.25, lx = 0.4 + sw, ly = -cH * 0.42;
    cap(ctx, [0, -cH + 0.6, lx * 0.6, ly - 3.4], 0.5, shade(iron, 0.6));
    disc(ctx, lx, ly - 2.9, 1.1, shade(iron, 0.7));
    emit(ctx, true);
    const fr = 1.5 + heat * 0.9 + Math.sin(t * 11) * 0.15;
    ctx.fillStyle = hot ? '#ff7a3a' : L.lamp; ctx.beginPath(); ctx.ellipse(lx, ly + 0.6, fr, fr * 1.55, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = hot ? '#ffd27a' : L.lampCore; ctx.beginPath(); ctx.ellipse(lx, ly + 1.1, fr * 0.5, fr * 0.8, 0, 0, TAU); ctx.fill();
    emit(ctx, false);
    // bars: four up the sides to the dome; bands round the foot, the waist and the dome
    for (const [x, w] of [[-cW / 2 + 0.7, 1.5], [-cW / 6, 1.1], [cW / 6, 1.1], [cW / 2 - 0.7, 1.5]]) cap(ctx, [x, -0.4, x, dome(x) + 0.5], w, iron);
    ctx.strokeStyle = iron; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(-cW / 2 + 0.6, -cH + 4.2);
    ctx.quadraticCurveTo(-cW / 2 + 0.6, -cH + 0.4, 0, -cH + 0.4); ctx.quadraticCurveTo(cW / 2 - 0.6, -cH + 0.4, cW / 2 - 0.6, -cH + 4.2); ctx.stroke();
    cap(ctx, [-cW / 2 + 0.4, -cH * 0.55, cW / 2 - 0.4, -cH * 0.55], 1.0, shade(iron, 0.9));
    cap(ctx, [-cW / 2 - 0.2, -0.8, cW / 2 + 0.2, -0.8], 1.8, shade(iron, 0.82));
    ctx.fillStyle = brass; for (const x of [-cW / 2 + 1.6, 0, cW / 2 - 1.6]) ctx.fillRect(x - 0.4, -1.2, 0.8, 0.8);
    ring(ctx, 0, -cH - 1.1, 1.2, 0.8, shade(iron, 0.9));
    ctx.restore();
    cageTop = cby - Math.cos(cr) * (cH + 2.3);
  }
  // --- the back arm, darker; the back leg
  const armsB = shade(skin, 0.78);
  cap(ctx, [jx - 2.4, jy, armB[0], armB[1]], b.limbW + 0.6, shade(cloth, 0.8));
  cap(ctx, [armB[0], armB[1], armB[2], armB[3]], b.limbW - 0.3, armsB);
  cap(ctx, [lerp(armB[0], armB[2], 0.45), lerp(armB[1], armB[3], 0.45), lerp(armB[0], armB[2], 0.82), lerp(armB[1], armB[3], 0.82)], b.limbW + 0.4, shade(iron, 0.78));
  disc(ctx, armB[2], armB[3], 2.3, armsB);
  cap(ctx, [hipX - 2, hipY, legB[0], legB[1]], b.limbW + 1.2, shade(dark, 0.85));
  cap(ctx, [legB[0], legB[1], legB[2], legB[3]], b.limbW - 0.2, shade(iron, 0.75));
  poly(ctx, [legB[2] - 2.4, legB[3] - 1.6, legB[2] + 1.8, legB[3] - 1.8, legB[2] + 4.2, legB[3] + 0.6, legB[2] + 4.2, legB[3] + 1.4, legB[2] - 2.6, legB[3] + 1.4], shade(leather, 0.8));
  // --- the body: a barrel of a chest on a thick waist, the hump of the back over it
  const T = [[-0.1, -5.6], [0.45, -7.2], [0.85, -7.4], [1.06, -5.2], [1.14, -1.5], [1.08, 2.6], [0.92, 6.2], [0.66, 8.2], [0.34, 8.0], [0.08, 6.6], [-0.12, 3]];
  poly(ctx, T.flatMap(([a, s]) => at(a, s)), cloth);
  // the breastplate over the front of the chest, its two lames, brass rivets along its edge
  const BP = [[0.32, 1.2], [0.98, 1.2], [0.94, 5.6], [0.7, 7.6], [0.4, 7.4]];
  poly(ctx, BP.flatMap(([a, s]) => at(a, s)), iron);
  cap(ctx, [...at(0.62, 1.6), ...at(0.6, 7.6)], 0.7, shade(iron, 0.62));
  ctx.fillStyle = brass; for (const [a, s] of [[0.9, 2], [0.88, 5.2], [0.44, 2], [0.45, 6.8], [0.7, 7.3]]) { const [x, y] = at(a, s); ctx.fillRect(x - 0.4, y - 0.4, 0.8, 0.8); }
  // the belt and its buckle
  cap(ctx, [...at(0.12, -6.2), ...at(0.12, 7.2)], 2.4, leather);
  { const [x, y] = at(0.12, 6.4); ctx.fillStyle = brass; ctx.fillRect(x - 1.3, y - 1.4, 2.6, 2.8); ctx.fillStyle = shade(leather, 0.6); ctx.fillRect(x - 0.5, y - 0.6, 1, 1.2); }
  // the straps that hold the cage: over the shoulder and down across the chest, and round the waist
  cap(ctx, [...at(0.95, -6.2), ...at(1.1, -1), ...at(0.86, 3.2), ...at(0.58, 7.8)], 1.3, shade(leather, 1.1));
  cap(ctx, [...at(0.36, -7), ...at(0.3, -3)], 1.2, shade(leather, 1.1));
  // --- the front leg: trousers, an iron greave, a heavy boot
  cap(ctx, [hipX + 2, hipY, legF[0], legF[1]], b.limbW + 1.4, dark);
  cap(ctx, [legF[0], legF[1], legF[2], legF[3]], b.limbW, iron);
  cap(ctx, [lerp(legF[0], legF[2], 0.1), lerp(legF[1], legF[3], 0.1), lerp(legF[0], legF[2], 0.1) + 0.6, lerp(legF[1], legF[3], 0.1)], 1.0, shade(iron, 1.25));
  poly(ctx, [legF[2] - 2.6, legF[3] - 1.8, legF[2] + 2, legF[3] - 2, legF[2] + 4.8, legF[3] + 0.4, legF[2] + 4.8, legF[3] + 1.4, legF[2] - 2.8, legF[3] + 1.4], leather);
  // --- the head: a leather hood and an iron jailer's mask, its slits burning
  {
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(lean * 0.35 + (p.head || 0) * 0.5);
    const r = b.headR;
    // the hood, its drape running back onto the hump
    poly(ctx, [-r - 0.6, -0.5, -r * 0.6, -r - 0.6, r * 0.3, -r - 1.2, r * 0.9, -r + 0.2, r * 0.5, r + 1, -r - 3.2, r + 2.6, -r - 2.8, 1.2], L.hood);
    // the mask: a flat iron face with a ridge for a nose, and a grille for a mouth
    poly(ctx, [-0.6, -r + 0.1, r * 0.75, -r - 0.2, r + 0.9, -r * 0.55, r + 1.2, r * 0.3, r + 0.5, r * 0.95, -0.2, r + 0.7], iron);
    cap(ctx, [r * 0.62, -r * 0.5, r * 0.75, r * 0.35], 0.75, shade(iron, 1.22));
    ctx.fillStyle = shade(iron, 0.5);
    for (let i = 0; i < 3; i++) ctx.fillRect(r * 0.35 + i * 1.05, r * 0.42, 0.55, 1.4);
    ctx.fillStyle = '#0a0c10'; ctx.fillRect(-0.3, -1.6, r + 1.3, 1.55);
    emit(ctx, true);
    const ew = hot ? 1.25 : 0.85 + heat * 0.3;
    ctx.fillStyle = hot ? '#fff0a0' : L.eye;
    ctx.fillRect(0.2, -1.25, r * 0.48, ew); ctx.fillRect(r * 0.82, -1.25, r * 0.4 + 0.4, ew);
    emit(ctx, false);
    ctx.fillStyle = brass; for (const [x, y] of [[0.3, -r + 1.1], [0.4, r - 0.1], [r * 0.95, r * 0.75]]) ctx.fillRect(x - 0.35, y - 0.35, 0.7, 0.7);
    ctx.restore();
  }
  // --- the cell door he carries for a shield (in the far hand, so behind the near arm and the flail): planks in an
  // iron frame, a barred window, a lock
  if (door) {
    ctx.save(); ctx.translate(dX, dY); ctx.rotate(lean * 0.2 - 0.05);
    const w = 10, h = 19.5, wood = L.wood;
    const path = () => { ctx.beginPath(); ctx.moveTo(-w / 2, h / 2); ctx.lineTo(-w / 2, -h / 2 + w * 0.42); ctx.quadraticCurveTo(-w / 2, -h / 2, 0, -h / 2); ctx.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + w * 0.42); ctx.lineTo(w / 2, h / 2); ctx.closePath(); };
    ctx.fillStyle = wood; path(); ctx.fill();
    ctx.fillStyle = shade(wood, 0.62); for (const x of [-w / 6, w / 6]) ctx.fillRect(x - 0.3, -h / 2 + 1.2, 0.6, h - 1.6);
    ctx.strokeStyle = shade(iron, 0.92); ctx.lineWidth = 1.1; path(); ctx.stroke();
    // the window, high up, with two bars
    ctx.fillStyle = '#0c0e12'; ctx.fillRect(-2.6, -h / 2 + 2.4, 5.2, 3.6);
    for (const x of [-0.9, 0.9]) cap(ctx, [x, -h / 2 + 2.3, x, -h / 2 + 6], 0.75, iron);
    // iron bands with rivets, the lock and its keyhole
    for (const y of [-h / 2 + 7.4, h / 2 - 3]) {
      cap(ctx, [-w / 2 + 0.3, y, w / 2 - 0.3, y], 1.5, iron);
      ctx.fillStyle = brass; for (const x of [-w / 2 + 1.6, 0, w / 2 - 1.6]) ctx.fillRect(x - 0.35, y - 0.35, 0.7, 0.7);
    }
    ctx.fillStyle = brass; ctx.fillRect(w / 2 - 3.4, -0.6, 2.2, 3.2);
    ctx.fillStyle = '#0a0c10'; ctx.fillRect(w / 2 - 2.6, 0.2, 0.7, 1.4);
    if (f.shieldFlash) { ctx.fillStyle = '#dfe8f4'; path(); ctx.fill(); }
    ctx.restore();
  }
  // --- the flail: a short haft, a chain, an iron ring of keys round a padlock
  const wx = armF[2], wy = armF[3];
  {
    ctx.group = G_WEAPON;
    // at rest the keys hang and swing after the body (4 frames behind); swung, the chain and the keys come round
    // after the haft, along where it pointed 4 frames ago
    const rest = atRest(p.weapon), w4 = l4[2] ?? p.weapon;
    const A = rest ? Math.PI / 2 + Math.sin(t * 1.9) * 0.12 + drift * 0.35 - clamp(l4[0] * 0.09, -0.7, 0.7) : atRest(w4) ? p.weapon : p.weapon + clamp(angDiff(w4, p.weapon), -0.9, 0.9) * 0.55;
    const dxw = Math.cos(A), dyw = Math.sin(A);
    const hA = rest ? 1.2 : p.weapon;                         // at rest the haft points down and forward from the fist
    const ex = wx + Math.cos(hA) * 4.6, ey = wy + Math.sin(hA) * 4.6;
    cap(ctx, [wx - Math.cos(hA) * 1.6, wy - Math.sin(hA) * 1.6, ex, ey], 1.7, L.haft);
    cap(ctx, [ex - Math.cos(hA) * 0.6, ey - Math.sin(hA) * 0.6, ex, ey], 2.1, shade(iron, 0.9));
    const len = rest ? 13.5 : dyw > 0.05 ? clamp((-3.4 - ey) / dyw, 4, 13.5) : 13.5;
    let kx = ex + dxw * len, ky = ey + dyw * len;
    let pts;
    if (rest) {
      // hanging: the keys rest on the floor if the chain reaches it, the slack lying beside them
      if (ky > -3.4) { kx = ex + 2 + drift * -3; ky = -3.4; pts = quad(ex, ey, ex + 1, -1.5, kx, ky, 8); }
      else pts = [ex, ey, kx, ky];
    } else {
      // swung: the chain bows a little behind the swing
      const mx = (ex + kx) / 2 - dyw * 1.2, my = (ey + ky) / 2 + dxw * 1.2 + 0.8;
      pts = quad(ex, ey, mx, my, kx, ky, 8);
    }
    chain(ctx, pts, shade(iron, 0.95));
    // the keys fan out from the ring: along the swing when swung, hanging when not
    const out = rest ? Math.PI / 2 : A, n = 5, spread = rest ? 0.5 : 0.62;
    for (let i = 0; i < n; i++) {
      const a = out + (i - (n - 1) / 2) * spread + Math.sin(t * 3 + i) * 0.05;
      const c = Math.cos(a), s = Math.sin(a), qx = -s, qy = c;
      const r0 = 2.6, r1 = r0 + 4.2 + (i & 1) * 0.6;
      cap(ctx, [kx + c * r0, ky + s * r0, kx + c * r1, ky + s * r1], 0.85, i & 1 ? shade(brass, 0.85) : brass);
      cap(ctx, [kx + c * (r1 - 0.2), ky + s * (r1 - 0.2), kx + c * (r1 - 0.2) + qx * 1.4, ky + s * (r1 - 0.2) + qy * 1.4], 0.8, brass);
      cap(ctx, [kx + c * (r1 - 1.4), ky + s * (r1 - 1.4), kx + c * (r1 - 1.4) + qx * 1.0, ky + s * (r1 - 1.4) + qy * 1.0], 0.7, brass);
    }
    ring(ctx, kx, ky, 2.6, 1.0, iron);
    // the padlock that weights it
    ctx.strokeStyle = shade(iron, 1.1); ctx.lineWidth = 0.7; ctx.beginPath(); ctx.arc(kx, ky - 0.9, 1.1, Math.PI, TAU); ctx.stroke();
    ctx.fillStyle = shade(iron, 0.78); ctx.fillRect(kx - 1.5, ky - 0.9, 3, 2.6);
    ctx.fillStyle = '#0a0c10'; ctx.fillRect(kx - 0.3, ky - 0.2, 0.6, 1.1);
    ctx.group = 0;
  }
  // --- the front arm: a cloth sleeve, a bare forearm with an iron vambrace, a big fist; the pauldron over it
  cap(ctx, [jx, jy + 0.4, armF[0], armF[1]], b.limbW + 0.8, cloth);
  cap(ctx, [armF[0], armF[1], armF[2], armF[3]], b.limbW - 0.2, skin);
  cap(ctx, [lerp(armF[0], armF[2], 0.42), lerp(armF[1], armF[3], 0.42), lerp(armF[0], armF[2], 0.82), lerp(armF[1], armF[3], 0.82)], b.limbW + 0.6, iron);
  cap(ctx, [lerp(armF[0], armF[2], 0.42), lerp(armF[1], armF[3], 0.42), lerp(armF[0], armF[2], 0.44), lerp(armF[1], armF[3], 0.44)], b.limbW + 0.7, brass);
  disc(ctx, wx, wy, 2.4, skin);
  {
    ctx.save(); ctx.translate(jx - 1.2, jy + 0.4); ctx.rotate(lean * 0.6 - 0.15);
    ctx.fillStyle = shade(iron, 0.9); ctx.beginPath(); ctx.ellipse(0.2, 2.2, 5.2, 3.0, 0, Math.PI * 0.9, Math.PI * 2.1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = iron; ctx.beginPath(); ctx.ellipse(0, 0, 5.2, 3.9, 0, Math.PI * 0.95, Math.PI * 2.05); ctx.closePath(); ctx.fill();
    cap(ctx, [-5.2, 0.4, 5.2, 0.4], 0.8, brass);
    cap(ctx, [-0.6, -3.9, 1.0, -4.6], 1.2, shade(iron, 1.2));
    ctx.restore();
  }
  ctx.restore();
  return { headX: f.x + hx * f.facing * sc, headY: f.y + hy * sc, handX: f.x + wx * f.facing * sc, handY: f.y + wy * sc, top: (hy - cageTop) * sc };
}

// ---------------------------------------------------------------- the Hierophant
export function hieroShapes(ctx, f) {
  const L = f.look, b = L.body, p = f.pose, t = f.t || 0;
  const sc = begin(ctx, f);
  const heat = clamp(f.heat || 0, 0, 1), hot = !!f.hot;
  const robe = L.cloth, under = L.dark, pale = L.coat, gold = L.stole, skin = L.skin;
  const drift = clamp(-(f.vx || 0) * f.facing / 180, -1, 1);
  // what trails him (enemies.js bossLag): the hem 3 frames behind the body, the censers 4 and 6
  const lag = f.lag || NO_LAG, l3 = lag[3], l4 = lag[4], l6 = lag[6];
  const hipX = p.hipX, hipY = p.hipY + (p.lift || 0), lean = p.lean;
  const sx = hipX + Math.sin(lean) * b.torso, sy = hipY - Math.cos(lean) * b.torso;
  const ha = lean + (p.head || 0);
  const hx = sx + Math.sin(ha) * (b.neck + b.headR), hy = sy - Math.cos(ha) * (b.neck + b.headR);
  const armB = ik(sx - 1.2, sy + 1, sx + p.handB[0], sy + p.handB[1], b.upper, b.fore, 1);
  const armF = ik(sx + 0.8, sy + 1, sx + p.handF[0], sy + p.handF[1], b.upper, b.fore, 1);
  const pulse = Math.sin(t * TAU / 1.2);
  // --- the halo: a gold ring behind his head, sigils turning round it; it swells and spins faster in a wind-up
  const gx = hx - 1.6, gy = hy - 3.2;
  {
    const R = 8.6 + pulse * 0.35 + heat * 1.6;
    emit(ctx, true);
    ring(ctx, gx, gy, R, 0.85, L.halo);
    if (hot) ring(ctx, gx, gy, R + 2.2, 0.6, shade(L.halo, 0.9));
    const spin = t * (0.35 + heat * 1.6);
    for (let i = 0; i < 8; i++) {
      const a = spin + i * TAU / 8, cx = gx + Math.cos(a) * (R + 1.5), cy = gy + Math.sin(a) * (R + 1.5), s = 0.95;
      ctx.fillStyle = L.sigil;
      if (i % 3 === 0) { ctx.beginPath(); ctx.moveTo(cx, cy - s * 1.3); ctx.lineTo(cx + s, cy); ctx.lineTo(cx, cy + s * 1.3); ctx.lineTo(cx - s, cy); ctx.closePath(); ctx.fill(); }
      else if (i % 3 === 1) { ctx.fillRect(cx - 0.3, cy - s * 1.2, 0.7, s * 2.4); ctx.fillRect(cx - s, cy - 0.35, s * 2, 0.7); }
      else { ctx.beginPath(); ctx.moveTo(cx, cy - s * 1.2); ctx.lineTo(cx + s * 1.1, cy + s * 0.9); ctx.lineTo(cx - s * 1.1, cy + s * 0.9); ctx.closePath(); ctx.fill(); }
    }
    emit(ctx, false);
  }
  // --- a censer floating at his back
  const censer = (cx0, cy, ph, lg) => {
    const cx = cx0 + lg[0] * 0.8, y = cy + Math.sin(t * 1.6 + ph) * 1.3 + lg[1] * 0.8;
    chain(ctx, [cx, y - 6.5, cx, y - 2.2], shade(L.censer, 0.9), 1.2, 0.7);
    ring(ctx, cx, y - 7.2, 0.8, 0.6, shade(L.censer, 0.9));
    ctx.fillStyle = shade(L.censer, 1.15); ctx.beginPath(); ctx.ellipse(cx, y - 1.4, 1.9, 1.4, 0, Math.PI, TAU); ctx.closePath(); ctx.fill();
    disc(ctx, cx, y + 0.6, 2.2, L.censer);
    emit(ctx, true); ctx.fillStyle = L.ember; ctx.fillRect(cx - 1.6, y - 0.1, 3.2, 0.9); emit(ctx, false);
    cap(ctx, [cx - 0.4, y + 2.7, cx + 0.4, y + 2.7], 0.8, shade(L.censer, 0.7));
    // a thread of smoke going up from it
    for (let i = 0; i < 2; i++) {
      const k = ((t * 0.55 + i * 0.5 + ph * 0.1) % 1);
      disc(ctx, cx + Math.sin(t * 2.3 + i * 2 + ph) * 1.2 * k, y - 8 - k * 6, 0.6 + k * 0.5, L.smoke);
    }
  };
  censer(hipX - 12.5 - drift * 2, hipY - 12, 0, l4);
  // --- the back sleeve
  const sleeve = (arm, sh, col, cuff) => {
    const [ex, ey, wx, wy] = arm;
    const ax = wx - ex, ay = wy - ey, al = Math.hypot(ax, ay) || 1, nx = -ay / al, ny = ax / al;
    const hang = 6 + Math.abs(drift) * 0.8;
    poly(ctx, [sh[0], sh[1] - 1.6, ex + nx * 1.5, ey + ny * 1.5, wx + nx * 2.4 - ax / al * 0.4, wy + ny * 2.4 - ay / al * 0.4,
      wx - nx * 2.6 - drift * 1.5, wy + hang, ex - nx * 1.8, ey - ny * 1.8 + 1.6, sh[0] - 1, sh[1] + 2.2], col);
    cap(ctx, [wx + nx * 2.2, wy + ny * 2.2, wx - nx * 2.4 - drift * 1.5, wy + hang - 0.4], 0.9, cuff);
  };
  sleeve(armB, [sx - 1.2, sy + 1], shade(robe, 0.8), shade(gold, 0.75));
  disc(ctx, armB[2] + 0.6, armB[3] + 0.6, 1.0, shade(skin, 0.8));
  // --- the robe: from the shoulders to the floor, flaring, its hem trailing behind him
  const fwd = Math.max(p.footF[0], p.footB[0]), bwd = Math.min(p.footF[0], p.footB[0]);
  const sway = Math.sin(t * 2.6) * 0.8;
  const hem = -0.4 + (p.lift || 0);
  const hemF = fwd + 5 + sway * 0.4 + clamp(l3[0], -5, 5) * 0.45, hemB = bwd - 9.5 + drift * 7 + sway + clamp(l3[0], -5, 5) * 0.9;
  poly(ctx, [sx - 3.2, sy + 0.4, sx + 2.8, sy + 0.6, hipX + 3.6, hipY - 1, hipX + 4.6, hipY + 7, hemF, hem - 0.4, hemF - 2, hem,
    lerp(hemF, hemB, 0.5), hem + 0.2, hemB + 2, hem, hemB, hem - 0.6, hipX - 6 + drift * 3, hipY + 6, hipX - 4, hipY - 1], robe);
  // the deeper under-robe showing at the front of the hem, and the hem's gold border
  poly(ctx, [hemF - 4.2, hem - 4.6, hemF - 0.6, hem - 4.2, hemF + 0.6, hem - 0.2, hemF - 5, hem + 0.1], under);
  cap(ctx, [hemB + 0.6, hem - 0.9, lerp(hemF, hemB, 0.5), hem - 0.6, hemF - 1, hem - 0.9], 0.9, shade(gold, 0.85));
  // --- the chasuble: a pale panel over the robe to the knee, edged in gold; a sigil on its breast
  const kneeY = hipY + 8;
  const CH = [sx - 1.2, sy + 0.8, sx + 2.8, sy + 1, hipX + 4.4, hipY + 1, hipX + 4 + drift, kneeY, hipX + 0.8 + drift * 1.5, kneeY + 1.8, hipX - 1.8 + drift * 2, kneeY - 0.2, hipX - 0.6, hipY + 1];
  poly(ctx, CH, pale);
  cap(ctx, [hipX + 4.3, hipY + 1.2, hipX + 4 + drift, kneeY, hipX + 0.8 + drift * 1.5, kneeY + 1.8, hipX - 1.8 + drift * 2, kneeY - 0.2], 0.8, gold);
  // the stole: two gold bands from the neck down the front, fringed at the ends
  cap(ctx, [sx + 1.6, sy + 1.2, lerp(hipX, sx, 0.5) + 2.6, lerp(hipY, sy, 0.5), hipX + 2.8, hipY + 2, hipX + 2.6 + drift, hem - 3.4], 1.2, gold);
  cap(ctx, [hipX + 2.6 + drift, hem - 3.2, hipX + 2.6 + drift, hem - 2.1], 1.4, shade(gold, 0.72));
  {
    const cx = lerp(hipX, sx, 0.62) - 0.3, cy = lerp(hipY, sy, 0.62);
    emit(ctx, true); ctx.fillStyle = L.sigil;
    ctx.fillRect(cx - 0.35, cy - 2.2, 0.7, 4.4); ctx.fillRect(cx - 1.6, cy - 1.0, 3.2, 0.7);
    emit(ctx, false);
  }
  // the stiff collar standing up behind the head
  poly(ctx, [sx - 3.2, sy + 1.2, sx - 4.6, sy - 3.6, sx - 3.2, sy - 6.4, sx - 0.6, sy - 3, sx + 1.8, sy + 0.8], pale);
  cap(ctx, [sx - 4.5, sy - 3.4, sx - 3.2, sy - 6.2, sx - 0.7, sy - 3], 0.7, gold);
  // --- the head: a gold mask with eyes that burn pale blue, under a tall mitre with its lappets
  {
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(ha * 0.6);
    const r = b.headR;
    cap(ctx, [-r * 0.6, -r * 0.6, -r - 1.8, r + 2.8], 0.9, shade(gold, 0.8));
    disc(ctx, -0.3, 0, r, L.face);
    poly(ctx, [-r * 0.2, -r * 0.7, r * 0.8, -r * 0.8, r + 0.5, -r * 0.1, r + 0.3, r * 0.6, r * 0.3, r + 0.5, -r * 0.3, r * 0.6], L.face);
    emit(ctx, true); ctx.fillStyle = L.eye;
    const eh = 0.8 + heat * 0.4;
    ctx.fillRect(r * 0.5, -1.0, r * 0.5, eh); ctx.fillRect(0.4, -1.0, r * 0.3, eh);
    emit(ctx, false);
    ctx.fillStyle = L.mask; for (let i = 0; i < 4; i++) ctx.fillRect(r * 0.05 + i * 1.05, r * 0.35 + (i & 1) * 0.5, 0.7, 0.7);
    // the mitre: two peaks, a gold band up its front and round its foot
    poly(ctx, [-r - 0.4, -r * 0.45, -r * 0.9, -r - 3.6, -r * 0.25, -r - 5.4, r * 0.15, -r - 3.9, r * 0.55, -r - 6.8, r + 0.9, -r - 3.4, r + 0.8, -r * 0.45], L.hatColor);
    cap(ctx, [r * 0.3, -r - 0.6, r * 0.5, -r - 5.8], 0.9, gold);
    cap(ctx, [-r - 0.2, -r * 0.55, r + 0.6, -r * 0.55], 1.1, gold);
    ctx.fillStyle = L.sigil; ctx.fillRect(r * 0.3, -r - 3.0, 0.8, 0.8);
    ctx.restore();
  }
  const mitreTop = hy - (b.headR + 6.8) * 0.98;
  // --- the bell-staff (behind the front hand, which grips it): a long shaft, a crook at the top, a bell in it
  const wx = armF[2], wy = armF[3];
  {
    ctx.group = G_WEAPON;
    const A = atRest(p.weapon) ? -1.42 + Math.sin(t * 1.1) * 0.03 : p.weapon;
    const c = Math.cos(A), s = Math.sin(A), qx = -s, qy = c;
    // (a staff swung low is foreshortened rather than driven through the floor)
    const top = s > 0.05 && !atRest(p.weapon) ? clamp((-1.2 - wy) / s - 7.6, 6, 22) : 22;
    const bot = atRest(p.weapon) ? Math.max(8, Math.min(20, (-wy - 0.6) / Math.max(0.3, -s))) : s < -0.05 ? clamp((-wy - 0.8) / -s, 6, 16) : 16;
    cap(ctx, [wx - c * bot, wy - s * bot, wx + c * top, wy + s * top], 1.2, L.staff);
    for (const d of [-1.6, 1.8, top - 1.2]) cap(ctx, [wx + c * d - qx * 0.1, wy + s * d - qy * 0.1, wx + c * (d + 0.9), wy + s * (d + 0.9)], 1.7, gold);
    // the crook: an arch over the end of the shaft, the bell hung under its crown
    const ax = wx + c * (top + 0.2), ay = wy + s * (top + 0.2);
    const tx = ax + c * 6.4, ty = ay + s * 6.4;
    ctx.strokeStyle = gold; ctx.lineWidth = 1.0; ctx.lineCap = 'round'; ctx.beginPath();
    ctx.moveTo(ax + qx * 3.4, ay + qy * 3.4); ctx.quadraticCurveTo(tx + qx * 4.2, ty + qy * 4.2, tx, ty); ctx.quadraticCurveTo(tx - qx * 4.2, ty - qy * 4.2, ax - qx * 3.4, ay - qy * 3.4); ctx.stroke();
    cap(ctx, [ax + qx * 3.4, ay + qy * 3.4, ax - qx * 3.4, ay - qy * 3.4], 0.9, gold);
    // the bell: crown toward the arch's top, mouth toward the shaft, a clapper in the mouth
    const bx = tx - c * 1.0, by = ty - s * 1.0, bl = 4.4;
    const P = (u, v) => [bx - c * u + qx * v, by - s * u + qy * v];
    poly(ctx, [...P(0, -1.1), ...P(0, 1.1), ...P(bl * 0.6, 1.6), ...P(bl, 2.6), ...P(bl, -2.6), ...P(bl * 0.6, -1.6)], L.bell);
    cap(ctx, [...P(bl - 0.2, -2.6), ...P(bl - 0.2, 2.6)], 0.9, shade(L.bell, 1.3));
    if (heat > 0.25 || hot) { emit(ctx, true, G_WEAPON); ctx.fillStyle = L.halo; const [mx, my] = P(bl * 0.72, 0); ctx.fillRect(mx - 0.8, my - 0.8, 1.6, 1.6); emit(ctx, false, G_WEAPON); }
    disc(ctx, ...P(bl + 0.6, Math.sin(t * 5) * 0.6 * (0.3 + heat)), 0.75, shade(L.bell, 0.7));
    ctx.group = 0;
  }
  // --- the front sleeve and the thin hand on the staff
  sleeve(armF, [sx + 0.8, sy + 1], robe, gold);
  disc(ctx, wx, wy, 1.15, skin);
  cap(ctx, [wx - 0.2, wy - 0.9, wx + 0.9, wy - 0.4], 0.6, skin);
  // --- the second censer, floating ahead and low
  censer(hipX + 11.5 - drift * 2, hipY - 3.5, 2.1, l6);
  ctx.restore();
  return { headX: f.x + hx * f.facing * sc, headY: f.y + hy * sc, handX: f.x + wx * f.facing * sc, handY: f.y + wy * sc, top: (hy - mitreTop) * sc };
}

export const BOSS_RIGS = { gaoler: gaolerShapes, hierophant: hieroShapes };

// ---------------------------------------------------------------- the whole body in a fight
// The shared poses (rig.js) move the arms and the weapon; for a boss this puts the body behind them. It reads where
// the move is from the boss's own attack state (A.t against the move's windup, active and recover: read, never
// changed) and gives the pose its lean, crouch, squash and stretch:
//  - the wind-up: a slow gather (a fifth of the coil) until the telegraph, then the coil itself over COIL s (about
//    5 frames at 30 Hz), all inside the last TELE s before release (enemies.js AI.telegraph, the "!"): the body leans
//    about 20 deg back from the blow (or down into it, for a backhand or a spell), sinks and squashes 10% (sy 0.9),
//    and holds there, still squashing a little more, until the plant frame;
//  - the release: over 2 frames the lean throws through to the other side (into the blow), a 6% stretch that
//    decays over about 3 frames, held through the active part, then settled back over the recovery;
//  - a breath when he is not mid-move: the chest up and down about 2.6 px on a 1.8 s cycle;
//  - a recoil when struck: 3 frames of the body knocked back from the blow (the 3, 2, 1 px of the sprite's own
//    offset are put on by enemies.js).
const TELE = 0.32, COIL = 0.18, BREATH = 1.8, BREATH_PX = 1.3;
const sm01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
// per kind of move: the lean at full coil and just after release (rad, + forward), the crouch at full coil and the
// weight shift back (figure units)
const KINDS = {
  chop: { coil: -0.36, rel: 0.3, crouch: 2.4, back: 1.8 },      // overhead, back to front
  rising: { coil: 0.32, rel: -0.24, crouch: 2.8, back: -0.8 },   // a backhand up from low in front
  thrust: { coil: -0.34, rel: 0.36, crouch: 2.2, back: 2.4 },    // a bash, a charge, a lunge
  cast: { coil: 0.3, rel: -0.22, crouch: 3.2, back: 0.6 },       // gathered in, then thrown open
  throw: { coil: -0.38, rel: 0.3, crouch: 1.8, back: 1.8 },
};
export function bossMoveKind(a) {
  if (a.anim === 'cast') return 'cast';
  if (a.anim === 'throw') return 'throw';
  if (a.anim === 'thrust') return 'thrust';
  return (a.a1 ?? 1) - (a.a0 ?? -2.3) >= 0 ? 'chop' : 'rising';
}
const RECOIL = [[0.15, 1.4, 0.03], [0.09, 0.9, 0.02], [0.04, 0.4, 0.01]];
// s: { A (the attack state, or null), t (the boss's clock), rec (recoil frame 0..2, or -1), recDir (+1: knocked
// forward in figure space, -1: back), still (not mid-move or moving: breathe fully) }
export function bossBody(L, p, s) {
  const A = s.A, sc = L.scale || 1;
  if (A) {
    const a = A.a, W = a.windup, act = a.active ?? 0.12, rec = a.recover ?? 0.5, t = A.t, K = KINDS[bossMoveKind(a)];
    const c0 = Math.max(0, W - TELE), cd = Math.min(COIL, Math.max(0.05, W - c0 - 0.04));
    let lean, hx, hy, st;
    if (t < W) {
      const pre = c0 > 0 ? 0.2 * sm01(t / c0) : 0, k = sm01((t - c0) / cd);
      const g = pre + (1 - pre) * k, sq = k * (0.86 + 0.14 * sm01((t - c0 - cd) / Math.max(0.01, W - c0 - cd)));
      lean = K.coil * g; hx = -K.back * g; hy = K.crouch * sq;
      p.sy *= 1 - 0.1 * sq; p.sx *= 1 + 0.07 * sq;
      p.head = (p.head || 0) - K.coil * 0.4 * g;                  // the eyes stay on the target
    } else {
      const u = t - W, snap = sm01(u / 0.067), r = A.hold ? 0 : sm01((u - act) / Math.max(0.05, rec * 0.8));
      st = 0.06 * (u < 0.067 ? snap : Math.exp(-(u - 0.067) / 0.09));
      lean = lerp(K.coil, K.rel, snap) * (1 - r); hx = lerp(-K.back, K.back * 0.7, snap) * (1 - r); hy = lerp(K.crouch, -0.5, snap) * (1 - r);
      if (bossMoveKind(a) === 'thrust') { p.sx *= 1 + st; p.sy *= 1 - st * 0.4; } else { p.sy *= 1 + st; p.sx *= 1 - st * 0.6; }
      p.head = (p.head || 0) - K.rel * 0.3 * snap * (1 - r);
    }
    // the shared pose's own lean is the arms' business: the body's is this one
    p.lean = (L.hunch || 0) + lean; p.hipX += hx; p.hipY += hy;
  }
  // the breath: fully when he stands, a little under a move
  const br = Math.sin(s.t * TAU / BREATH), bk = A ? 0.25 : 1;
  p.hipY -= br * BREATH_PX / sc * bk; p.lean -= br * 0.018 * bk; p.head = (p.head || 0) + br * 0.03 * bk;
  if (s.rec >= 0 && s.rec < 3) {
    const [rl, rx, rs] = RECOIL[s.rec], d = s.recDir || -1;
    p.lean += d * rl; p.hipX += d * rx; p.head = (p.head || 0) + d * rl * 0.6; p.sy *= 1 - rs; p.sx *= 1 + rs;
  }
  return p;
}
