// The hero drawn from his animation sheets (docs/hero-book.html -> tools/hero/prep.py -> src/gen/hero.js).
// Each state of the player picks an animation and a frame; an animation whose frames are not there yet falls back
// to the stand-in figure in rig.js, so sheets can arrive one at a time. The game still draws what the sheets leave
// out: the scarf's tails, the weapon at the grip marker, the hit flash.
import { HERO } from '../gen/hero.js';
import { art, makeCanvas } from './art.js';
import { drawWeapon, drawShield, drawScarfTails, drawGearPix } from './rig.js';
import { MOVE } from '../game/tuning.js';
import { clamp } from '../core/util.js';

const TAU = Math.PI * 2;
const SIZE = 64;
const total = (d) => d.ticks.reduce((a, b) => a + b, 0);

// Frame for a tick count since the animation began.
function frameAt(d, tick) {
  const T = d.ticks, all = total(d);
  if (d.loop) {
    let pre = 0; for (let i = 0; i < (d.loopFrom || 1) - 1; i++) pre += T[i];
    if (tick >= pre) tick = pre + ((tick - pre) % (all - pre));
  }
  let acc = 0;
  for (let i = 0; i < T.length; i++) { acc += T[i]; if (tick < acc) return i; }
  return T.length - 1;
}

// An attack sheet drawn for one weapon serves all that share it: the frames before the contact drawing are spread
// over the weapon's wind-up and the rest over its follow-through, so the blow lands on the weapon's own hit tick.
function attackTick(d, m, t) {
  const c = (d.contact || 1) - 1;
  let pre = 0; for (let i = 0; i < c; i++) pre += d.ticks[i];
  const post = total(d) - pre, h0 = m.hit[0];
  if (t < h0) return h0 > 0 ? (t / h0) * pre : pre;
  return pre + ((t - h0) / Math.max(0.01, m.t - h0)) * post;
}

const ready = (n) => !!(HERO[n] && art('hero/' + n));
export const heroDrawn = () => Object.keys(HERO).length > 0;

// ---------------------------------------------------------------- his palette, remapped at load
// The sheets are painted in a small palette whose tones are shared between parts (the hair, the plate and
// the trousers use the same greys), so each frame is read once at load and recoloured by where a pixel
// sits as well as by its colour. His design stays: white hair, saffron sash, charcoal armour.
//  - Plate: the steel greys (a touch blue already) become a cooler, brighter steel with a lit top edge, so
//    plate never matches a grey wall. The plate nearest his face (the pauldron) stays the bright mass and
//    the bracers sit a tone lower: hair and pauldron read as two light masses, not hair, pauldron and
//    bracer as three blobs.
//  - Hair (the light shapes painted mostly in the warm greys) is left as painted.
//  - In the run the legs are recoloured as a pair: the trailing leg a tone lighter than the leading one,
//    both lifted off the floor's darks, with a 1-px light edge down their front (lit) side, so the
//    scissor of the stride reads at 1x.
const luma8 = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
// a cooler steel of luma l (0..255): a grey pushed toward blue, about luma-neutral
const steel = (l) => [Math.min(255, Math.round(l * 0.92)), Math.min(255, Math.round(l * 1.0)), Math.min(255, Math.round(l * 1.18 + 6))];
// the trousers' ramp, darkest first: the leading leg's back shade, body, lit side and front edge are
// [0], [1], [2], [4]; the trailing leg's sit one tone up ([1], [2], [3], [5]); [6] keeps a dark back contour
// the tuft's ramp: its highlight, lit tone (#7a8090), shadow (#4a5060), and the line between it and his head (#1a1c26)
const HAIR = [[138, 144, 160], [122, 128, 144], [74, 80, 96], [26, 28, 38]];
// the head disc, from the top of the face: its centre (dx, dy), radius, how far the tuft may reach, and the cut
const HEAD = { dx: 0.5, dy: -0.5, r: 4.6, reach: 13, cut: 3 };
const LEG = [[40, 41, 53], [60, 62, 78], [82, 85, 104], [106, 109, 131], [122, 126, 148], [150, 154, 178], [26, 26, 34]];
export function remapHeroPixels(d, W, H, name, size = 64) {
  const n = Math.floor(W / size), N = size * size;
  const cls = new Uint8Array(N), comp = new Int32Array(N), pc = new Int32Array(N), leg = new Uint8Array(N), stack = new Int32Array(N), out = new Uint8ClampedArray(N * 4);
  const tuft = new Uint8Array(N), tnew = new Int8Array(N);
  // PAINT: pixels a tool drew at alpha 254 in their final colours (the run's legs, tools/hero/run10.py): kept as drawn
  const E = 0, DARK = 1, MID = 2, LIGHT = 3, SKIN = 4, WARM = 5, PAINT = 6;
  const feet = size - 8;                                 // the row his feet stand on (ay)
  for (let f = 0; f < n; f++) {
    const at = (x, y) => ((y * W) + f * size + x) * 4;
    const L8 = (k) => { const i = at(k % size, (k / size) | 0); return luma8(d[i], d[i + 1], d[i + 2]); };
    // classes: transparent, dark neutral (< 0.2), mid neutral, light neutral (>= 0.37), skin, saffron
    let fx = 0, fy = 0, fn = 0;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = at(x, y), r = d[i], g = d[i + 1], b = d[i + 2], k = y * size + x;
      if (d[i + 3] < 128) { cls[k] = E; continue; }
      if (d[i + 3] === 254) { cls[k] = PAINT; continue; }
      const l = luma8(r, g, b);
      if (r - b > 40) { const sk = b >= 40 && r > 140; cls[k] = sk ? SKIN : WARM; if (sk) { fx += x; fy += y; fn++; } }
      else cls[k] = l < 51 ? DARK : l < 95 ? MID : LIGHT;
    }
    if (fn) { fx /= fn; fy /= fn; }
    // the light shapes, 8-connected: hair if painted mostly in the warm greys, plate otherwise
    comp.fill(-1);
    const parts = [];
    for (let k0 = 0; k0 < N; k0++) {
      if (cls[k0] !== LIGHT || comp[k0] >= 0) continue;
      let sp = 0, cnt = 0, warm = 0, sy = 0, sx = 0; stack[sp++] = k0; comp[k0] = parts.length;
      while (sp) {
        const k = stack[--sp], x = k % size, y = (k / size) | 0, i = at(x, y);
        cnt++; sx += x; sy += y; if (d[i + 1] < d[i]) warm++;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= size || Y >= size) continue;
          const q = Y * size + X; if (cls[q] === LIGHT && comp[q] < 0) { comp[q] = parts.length; stack[sp++] = q; }
        }
      }
      parts.push({ cnt, hair: warm * 2 > cnt || (fn > 0 && sy / cnt < fy - 1), cx: sx / cnt, cy: sy / cnt });
    }
    // the pauldron: the biggest plate near the face (or the biggest plate where no face shows)
    let paul = -1, best = 1e9;
    parts.forEach((p, j) => { if (p.hair || p.cnt < 5) return; const s = fn ? Math.hypot(p.cx - fx, p.cy - fy) - p.cnt * 0.15 : -p.cnt; if (s < best) { best = s; paul = j; } });
    // ---- the tuft of hair behind his head. Painted at the face's own value and about its size, it read as a
    // second head at 1x, so it goes a ramp step darker (HAIR), moves 3 px in toward his head (shorter, its
    // spikes kept), with a 1-px dark line (#1a1c26) where it meets his head. The head is a disc over the face
    // (the biggest piece of skin: the hair tie is painted in the same browns, but small): hair outside the disc,
    // joined to the hair inside it, is the tuft.
    tuft.fill(0); tnew.fill(-1);
    {
      const skinPx = (k) => { const i = at(k % size, (k / size) | 0); return d[i + 3] >= 128 && d[i] - d[i + 2] > 40 && d[i + 2] > 0.3 * d[i]; };
      pc.fill(-1); let fId = -1, fN = 0, fTop = 0, np = 0;
      for (let k0 = 0; k0 < N; k0++) {
        if (pc[k0] >= 0 || !skinPx(k0)) continue;
        let sp = 0, cnt = 0, top = 1e9; stack[sp++] = k0; pc[k0] = np;
        while (sp) { const k = stack[--sp], x = k % size, y = (k / size) | 0; cnt++; if (y < top) top = y;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= size || Y >= size) continue; const q = Y * size + X; if (pc[q] < 0 && skinPx(q)) { pc[q] = np; stack[sp++] = q; } } }
        if (cnt > fN) { fN = cnt; fId = np; fTop = top; }
        np++;
      }
      if (fN >= 6) {
        let sx = 0, n = 0;
        for (let k = 0; k < N; k++) if (pc[k] === fId && ((k / size) | 0) <= fTop + 3) { sx += k % size; n++; }
        const hx = sx / n + HEAD.dx, hy = fTop + HEAD.dy, R2 = HEAD.r * HEAD.r, RR = HEAD.reach * HEAD.reach;
        const d2 = (k) => (k % size + 0.5 - hx) ** 2 + (((k / size) | 0) + 0.5 - hy) ** 2;
        const hairPx = (k) => cls[k] === LIGHT && comp[k] >= 0 && parts[comp[k]].hair;
        // the light shapes that reach within 2.5 px of the disc, above the face (the hair tie may cut the tuft off
        // from the hair over his head): their pixels outside the disc are the tuft
        const near = new Set(), Rn = (HEAD.r + 2.5) ** 2;
        for (let k = 0; k < N; k++) if (cls[k] === LIGHT && comp[k] >= 0 && d2(k) <= Rn) near.add(comp[k]);
        for (const j of near) { const P = parts[j]; if (!(P.hair || P.cy < fTop)) near.delete(j); }
        for (let k = 0; k < N; k++) {
          if (cls[k] !== LIGHT || !near.has(comp[k])) continue;
          tuft[k] = d2(k) <= R2 ? 4 : d2(k) <= RR ? 1 : 0;
        }
        // its darker strands: mid and dark greys touching it, outside the head and above the face
        for (let pass = 0; pass < 2; pass++) for (let k = 0; k < N; k++) {
          if (tuft[k] || (cls[k] !== MID && cls[k] !== DARK) || d2(k) <= R2 || ((k / size) | 0) > fTop + 1) continue;
          const x = k % size, y = (k / size) | 0; let t = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < size && Y < size && tuft[Y * size + X] === 1) t++; }
          if (t >= 2) tuft[k] = 1;
        }
        let cx = 0, cy = 0, cn = 0;
        const ls = [];
        for (let k = 0; k < N; k++) if (tuft[k] === 1) { cx += k % size; cy += (k / size) | 0; cn++; ls.push(L8(k)); }
        if (cn >= 4) {
          ls.sort((a, b) => a - b);
          const c0 = ls[Math.floor(ls.length * 0.35)], c1 = ls[Math.floor(ls.length * 0.85)];
          // shrunk about its root (where it leaves the disc, toward its middle) so its far end comes 3 px in and
          // its spikes keep their shape: each pixel looks up where it came from
          let ux = cx / cn + 0.5 - hx, uy = cy / cn + 0.5 - hy; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
          const rx = hx + ux * HEAD.r, ry = hy + uy * HEAD.r;
          let len = 0;
          for (let k = 0; k < N; k++) if (tuft[k] === 1) len = Math.max(len, Math.hypot(k % size + 0.5 - rx, ((k / size) | 0) + 0.5 - ry));
          const sc = Math.max(0.35, (len - HEAD.cut) / Math.max(1, len));
          for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const q = y * size + x;
            // only onto empty pixels or the tuft's own old place: never over his head, his tie or his shoulders
            if (cls[q] !== E && tuft[q] !== 1) continue;
            const X = Math.floor(rx + (x + 0.5 - rx) / sc), Y = Math.floor(ry + (y + 0.5 - ry) / sc);
            if (X < 0 || Y < 0 || X >= size || Y >= size) continue;
            const k = Y * size + X;
            if (tuft[k] !== 1) continue;
            const l = L8(k);
            tnew[q] = l < c0 ? 2 : l <= c1 ? 1 : 0;
          }
          // the dark line: its pixels next to his head (the hair over it, or skin)
          for (let k = 0; k < N; k++) {
            if (tnew[k] < 0) continue;
            const x = k % size, y = (k / size) | 0;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= size || Y >= size) continue;
              const q = Y * size + X;
              if (tnew[q] < 0 && (tuft[q] === 4 || (cls[q] !== E && tuft[q] !== 1 && d2(q) <= (HEAD.r + 1.5) ** 2))) { tnew[k] = 3; break; }
            }
          }
        } else tuft.fill(0);
      }
    }
    // ---- the legs (the run only). The trousers are every neutral pixel below the belt, and in front of the
    // sash a few rows higher (a knee raised forward). The two legs are found apart near the feet and grown up
    // to the hip from there, each taking the pixels it reaches first.
    leg.fill(0);
    let trail = 0;
    const rows = [0, 0, 0], sumX = [0, 0, 0];
    if (name === 'run') {
      const hip = feet - 15, top = feet - 22;
      const cand = (x, y) => { const c = cls[y * size + x]; return (c === DARK || c === MID || c === LIGHT) && y >= top; };
      const ok = new Uint8Array(N);
      for (let y = top; y < size; y++) {
        let sash = -1; for (let x = 0; x < size; x++) if (cls[y * size + x] === WARM) sash = x;
        for (let x = 0; x < size; x++) if (cand(x, y) && (y >= hip || (sash >= 0 && x > sash))) ok[y * size + x] = 1;
      }
      // the highest row from which the pixels below it fall into exactly two big pieces: the two legs
      let seedRow = -1;
      for (let r = feet - 3; r >= hip; r--) {
        pc.fill(-1); let pieces = 0, big = 0;
        for (let k0 = r * size; k0 < N; k0++) {
          if (!ok[k0] || pc[k0] >= 0) continue;
          let sp = 0, cnt = 0; stack[sp++] = k0; pc[k0] = pieces;
          while (sp) { const k = stack[--sp], x = k % size, y = (k / size) | 0; cnt++;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || X >= size || Y < r || Y >= size) continue; const q = Y * size + X; if (ok[q] && pc[q] < 0) { pc[q] = pieces; stack[sp++] = q; } } }
          pieces++; if (cnt >= 8) big++;
        }
        if (big === 2) seedRow = r; else if (seedRow >= 0) break;
      }
      if (seedRow >= 0) {
        // label the two pieces below seedRow, then grow both upward, breadth first
        pc.fill(-1); let pieces = 0; const size2 = [];
        for (let k0 = seedRow * size; k0 < N; k0++) {
          if (!ok[k0] || pc[k0] >= 0) continue;
          let sp = 0, cnt = 0; stack[sp++] = k0; pc[k0] = pieces;
          while (sp) { const k = stack[--sp], x = k % size, y = (k / size) | 0; cnt++;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || X >= size || Y < seedRow || Y >= size) continue; const q = Y * size + X; if (ok[q] && pc[q] < 0) { pc[q] = pieces; stack[sp++] = q; } } }
          size2.push(cnt); pieces++;
        }
        const ids = size2.map((c, i) => [c, i]).filter((v) => v[0] >= 8).map((v) => v[1]);
        const queue = new Int32Array(N); let qh = 0, qt = 0;
        for (let k = seedRow * size; k < N; k++) if (ok[k] && pc[k] >= 0) { const j = ids.indexOf(pc[k]); if (j >= 0) { leg[k] = j + 1; queue[qt++] = k; } }
        while (qh < qt) {
          const k = queue[qh++], x = k % size, y = (k / size) | 0;
          for (const [dx, dy] of [[0, -1], [1, 0], [-1, 0], [0, 1]]) { const X = x + dx, Y = y + dy; if (X < 0 || X >= size || Y < top || Y >= size) continue; const q = Y * size + X; if (ok[q] && !leg[q]) { leg[q] = leg[k]; queue[qt++] = q; } }
        }
      } else {
        // the legs never come apart (one is folded over the other): split them by the tones they were painted in
        for (let k = 0; k < N; k++) if (ok[k] && cls[k] !== LIGHT) leg[k] = L8(k) >= 51 ? 1 : L8(k) < 40 ? 2 : 3;
        for (let pass = 0; pass < 6; pass++) for (let k = 0; k < N; k++) {
          if (leg[k] !== 3 && !(ok[k] && !leg[k])) continue;
          const x = k % size, y = (k / size) | 0; let a = 0, b = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= size || Y >= size) continue; const v = leg[Y * size + X]; if (v === 1) a++; else if (v === 2) b++; }
          if (a || b) leg[k] = a >= b ? 1 : 2;
        }
        for (let k = 0; k < N; k++) if (leg[k] === 3) leg[k] = 1;
        seedRow = feet - 8;
      }
      for (let k = 0; k < N; k++) if (leg[k] && ((k / size) | 0) >= seedRow) { rows[leg[k]]++; sumX[leg[k]] += k % size; }
      if (rows[1] && rows[2]) trail = sumX[1] / rows[1] < sumX[2] / rows[2] ? 1 : 2;
    }
    // each leg's own tones, in its own order of value, folded onto three: its back shade, body and lit side
    const cut = [null, null, null];
    for (const j of [1, 2]) {
      if (!trail) break;
      const ls = [];
      for (let k = 0; k < N; k++) if (leg[k] === j && cls[k] !== LIGHT && ((k / size) | 0) < feet - 3) ls.push(L8(k));
      ls.sort((a, b) => a - b);
      cut[j] = ls.length ? [ls[Math.floor(ls.length * 0.3)], ls[Math.floor(ls.length * 0.78)]] : [0, 255];
    }
    // ---- recolour
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const k = y * size + x, i = at(x, y), o = k * 4;
      out[o] = d[i]; out[o + 1] = d[i + 1]; out[o + 2] = d[i + 2]; out[o + 3] = d[i + 3];
      if (tnew[k] >= 0) { const c = HAIR[tnew[k]]; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255; continue; }
      if (tuft[k] === 1) { out[o + 3] = 0; continue; }
      if (cls[k] === E) continue;
      if (cls[k] === PAINT) { out[o + 3] = 255; continue; }
      const r = d[i], g = d[i + 1], b = d[i + 2], l = luma8(r, g, b), lg = leg[k];
      if (trail && lg && y < feet - 3 && cls[k] !== LIGHT) {
        const up = lg === trail ? 1 : 0, cj = cut[lg];
        const t = l < cj[0] ? 0 : l <= cj[1] ? 1 : 2;
        // the lit (front) side: the next pixel forward is not this leg; the back contour stays dark
        const fwd = x + 1 < size ? leg[k + 1] : 0, back = x > 0 ? leg[k - 1] : 0;
        let c = fwd !== lg ? LEG[4 + up] : LEG[t + up];
        if (fwd === lg && back !== lg && l < 30 && !(x > 0 && cls[k - 1] !== E)) c = LEG[6];
        out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2];
        continue;
      }
      if (cls[k] !== LIGHT) continue;
      const cp = comp[k] >= 0 && !lg ? parts[comp[k]] : null;
      if (lg) { if (g >= r) { const c = steel(l * 1.04); out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; } continue; }
      if ((cp && cp.hair) || g < r) continue;            // his hair, and the warm greys, as painted
      // plate: a cooler steel; the pauldron a touch brighter, with a lit top edge; the bracers a tone down. In the
      // run all of it sits a ramp step lower, so the shoulder and the trailing arm are not a bright bar behind his head
      const isP = comp[k] === paul, ku = y > 0 ? k - size : -1;
      const top = isP && (ku < 0 || cls[ku] === E || (cls[ku] !== LIGHT && cls[ku] !== SKIN));
      const st = name === 'run' ? 0.84 : 1;
      const c = steel(top ? Math.max(l * st, 196 * st) : isP ? l * 0.9 * st : l * 0.84 * st);
      out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2];
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const i = at(x, y), o = (y * size + x) * 4; d[i] = out[o]; d[i + 1] = out[o + 1]; d[i + 2] = out[o + 2]; d[i + 3] = out[o + 3]; }
  }
  return d;
}

// Each sheet, remapped once, on a canvas of its own (the art itself is left alone).
const sheets = new Map();
function heroSheet(name) {
  let c = sheets.get(name);
  if (c === undefined) {
    const img = art('hero/' + name);
    if (!img) return null;
    c = makeCanvas(img.width, img.height);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    try {
      const id = x.getImageData(0, 0, img.width, img.height);
      remapHeroPixels(id.data, img.width, img.height, name, SIZE);
      x.putImageData(id, 0, 0);
      let s = 0, m = 0; const D = id.data;
      for (let i = 0; i < D.length; i += 4) if (D[i + 3] > 128) { s += luma8(D[i], D[i + 1], D[i + 2]); m++; }
      c.meanLuma = m ? s / m / 255 : 0.4;
    } catch (e) { c = img; }                              // a tainted image: draw it as painted
    sheets.set(name, c);
  }
  return c;
}

function attackAnim(p, a) {
  const m = a.move, def = a.item.def;
  if (def.hold === 'sabre') return p.onGround ? ['cut1', 'cut2', 'finisher'][a.idx] || 'cut1' : ['aircut1', 'aircut2', 'aircut1'][a.idx] || 'aircut1';
  if (m.anim === 'thrust') return 'thrust';
  if (m.anim === 'whip') return 'whip';
  if (m.anim === 'shoot') return def.hold === 'bow' ? 'bow' : 'throw';
  if (m.heavy) return 'heavy';
  return a.idx % 2 ? 'swing2' : 'swing1';
}

// { name, i } for the player's state this frame, or null to draw the stand-in figure.
export function heroAnim(p) {
  if (!heroDrawn()) return null;
  const a = p.atk;
  let name, tick = 0, i = -1;
  if (p.dead) {
    // thrown while he is in the air, down once he lands, whatever the slow motion does to the clock
    name = 'death';
    const d = HERO.death;
    if (d) { const air = d.ticks[0] + d.ticks[1] + d.ticks[2]; tick = (p.downT || 0) > 0 ? air + p.downT * 60 : Math.min(p.deadT * 60, air - 1); }
  }
  else if (p.state === 'roll') { name = 'roll'; tick = (p.stateT / MOVE.rollTime) * (HERO.roll ? total(HERO.roll) : 1); }
  else if (p.state === 'climb') { name = 'climb'; if (HERO.climb) i = Math.floor((((p.runPhase % TAU) + TAU) % TAU) / TAU * HERO.climb.n) % HERO.climb.n; }
  else if (p.state === 'stun') { name = 'land'; tick = Math.min(p.stateT * 60, (HERO.land ? total(HERO.land) : 1) * 0.5); /* held in the crouch of a hard landing */ }
  else if (p.state === 'ledge') { name = 'mantle'; tick = (p.stateT / MOVE.mantleTime) * (HERO.mantle ? total(HERO.mantle) : 1); }
  else if (p.state === 'slam') { if (p.slamT > 0) { name = 'plungeWind'; tick = (0.1 - p.slamT) * 60; } else { name = 'plunge'; tick = p.stateT * 60; } }
  else if (p.state === 'heal') { name = 'drink'; tick = (p.stateT / 0.67) * (HERO.drink ? total(HERO.drink) : 1); /* the kit's 0.67 s drink */ }
  else if (p.state === 'guard') { name = 'guard'; tick = p.stateT * 60; }
  else if (p.state === 'attack' && a) { name = attackAnim(p, a); if (HERO[name]) tick = attackTick(HERO[name], a.move, a.t); }
  else if (p.hurtT > 0) { name = 'hurt'; tick = (0.28 - p.hurtT) * 60; }
  else if (p.castT > 0) { name = p.castKind === 'firepot' || p.castKind === 'rimeflask' ? 'throw' : 'cast'; tick = ((0.3 - p.castT) / 0.3) * (HERO[name] ? total(HERO[name]) : 1); }
  else if (!p.onGround) {
    if (p.djT < 0.3 && ready('double')) { name = 'double'; tick = p.djT * 60; }
    else if (p.vy < -120) { name = 'jump'; tick = p.jumpT * 60; }
    else if (p.vy <= 120) { name = 'apex'; tick = ((p.vy + 120) / 240) * (HERO.apex ? total(HERO.apex) : 1); }
    else { name = 'fall'; tick = p.animT * 60; }
  }
  else if (p.plungeT < 0.3 && Math.abs(p.vx) < 24) { name = 'plungeLand'; tick = p.plungeT * 60; }
  else if (ready('turn') && p.turnT * 60 < total(HERO.turn)) { name = 'turn'; tick = p.turnT * 60; }
  else if (Math.abs(p.vx) > 24) { name = 'run'; if (HERO.run) i = Math.floor((((p.runPhase % TAU) + TAU) % TAU) / TAU * HERO.run.n) % HERO.run.n; }
  else if (ready('brake') && p.brakeT * 60 < total(HERO.brake)) { name = 'brake'; tick = p.brakeT * 60; }
  else if (p.landT > 0 && p.landK > 0) { name = 'land'; tick = (1 - p.landT / p.landK) * (HERO.land ? total(HERO.land) : 1); }
  else { name = 'idle'; tick = p.animT * 60; }
  if (!ready(name)) return null;
  const d = HERO[name];
  if (i < 0) i = frameAt(d, Math.max(0, tick));
  return { name, i: clamp(i, 0, d.n - 1) };
}

// A flat copy of each strip in the flash colour (white for a parry, red for a hit taken).
const white = new Map();
function whiteOf(name, img, color = '#ffffff') {
  let c = white.get(name + color);
  if (!c) {
    c = makeCanvas(img.width, img.height); const x = c.getContext('2d');
    x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, img.width, img.height);
    white.set(name + color, c);
  }
  return c;
}

// Weight on top of the drawn frames, anchored at his feet: a stretch for the first ticks of a jump, a squash
// for the first ticks after he lands (harder for a long fall), both easing back over as many ticks again.
function stretch(p, name) {
  const ease = (t, hold, back) => (t < hold ? 1 : t < hold + back ? 1 - (t - hold) / back : 0);
  if (name === 'jump') { const k = ease(p.jumpT, 3 / 60, 4 / 60); if (k > 0) return [1 - 0.1 * k, 1 + 0.15 * k]; }
  if (p.onGround && p.landK > 0 && p.landT > 0) {
    const hard = p.landK >= 0.15, k = ease(p.landK - p.landT, 3 / 60, 4 / 60) * (hard ? 1 : 0.55);
    if (k > 0) return [1 + 0.15 * k, 1 - 0.15 * k];
  }
  return null;
}

// Draw the player from his sheets (remapped, see above). Returns false when the stand-in figure should be drawn
// instead, else the sheet drawn from (its mean luma rides on it as .meanLuma).
export function drawHero(ctx, p, f) {
  const A = heroAnim(p);
  if (!A) return false;
  const d = HERO[A.name], img = heroSheet(A.name), sx = A.i * SIZE;
  if (!img) return false;
  const L = f.look, out = L.outline;
  const X = Math.round(f.x), Y = Math.round(f.y), st = stretch(p, A.name);
  const kx = st ? st[0] : 1, ky = st ? st[1] : 1, alpha = f.alpha !== undefined && f.alpha < 1 ? f.alpha : 1;
  ctx.save();
  ctx.translate(X, Y);
  ctx.globalAlpha *= alpha;
  ctx.scale(f.facing * kx, ky);
  const nk = d.neck && d.neck[A.i];
  if (nk && L.scarf) {
    const drift = clamp(-(f.vx || 0) * f.facing / 200, -1, 1), rise = clamp((f.vy || 0) / 500, -1, 1);
    drawScarfTails(ctx, nk[0], nk[1] - 1, f.t || 0, drift, rise, L.scarf, out);
  }
  // breathing: on the in-breath of the idle loop his shoulders and head rise a pixel over the waist
  const cut = d.ay - 20, breathe = A.name === 'idle' && A.i >= 1 && A.i <= 3;
  const body = (src) => {
    if (!breathe) { ctx.drawImage(src, sx, 0, SIZE, SIZE, -d.ax, -d.ay, SIZE, SIZE); return; }
    ctx.drawImage(src, sx, cut - 1, SIZE, SIZE - cut + 1, -d.ax, -d.ay + cut - 1, SIZE, SIZE - cut + 1);
    ctx.drawImage(src, sx, 0, SIZE, cut, -d.ax, -d.ay - 1, SIZE, cut);
  };
  body(img);
  if (f.flash > 0) {
    const a = ctx.globalAlpha; ctx.globalAlpha = a * Math.min(1, f.flash);
    body(whiteOf(A.name, img, f.flashColor));
    ctx.globalAlpha = a;
  }
  ctx.restore();
  // the weapon goes where the marker was, through the same pixel pass as the mobs
  const g = d.grip && d.grip[A.i];
  if (g) {
    const [gx, gy, ang] = g, lift = breathe && gy < cut - d.ay ? -1 : 0;
    if (A.name === 'guard') {
      const fl = f.shieldFlash || 0;
      drawGearPix(ctx, 'shield|' + gx + ',' + gy + '|' + (f.shieldColor || '') + (fl > 0 ? (fl * 4) | 0 : ''), (P) => drawShield(P, gx, gy, { color: f.shieldColor, trim: L.trim, flash: f.shieldFlash }), X, Y, f.facing, kx, ky, alpha);
    } else {
      const a = p.atk;
      let kind = a ? a.item.def.hold : f.weapon;
      if (!a && p.castT > 0) kind = p.castKind === 'firepot' ? 'pot' : p.castKind === 'rimeflask' ? 'flask' : null;
      if (kind === 'bow') {
        // the bar is the stave: whichever way it was found, aim across it, forward
        const up = Math.sin(ang) > 0 ? ang - Math.PI : ang, drawn = A.i === 1 ? 1 : 0;
        drawGearPix(ctx, 'bow|' + gx + ',' + (gy + lift) + '|' + up.toFixed(3) + drawn, (P) => drawWeapon(P, 'bow', gx, gy + lift, up + Math.PI / 2, { draw: drawn }), X, Y, f.facing, kx, ky, alpha);
      }
      else if (kind) drawGearPix(ctx, kind + '|' + gx + ',' + (gy + lift) + '|' + ang.toFixed(3) + (f.hot ? 'h' : ''), (P) => drawWeapon(P, kind, gx, gy + lift, ang, { hot: f.hot }), X, Y, f.facing, kx, ky, alpha);
    }
  }
  return img;
}

// ---------------------------------------------------------------- his layer
// The hero is the one thing on screen that must read in every frame, so he is drawn last of the actors, into a
// layer of his own, and lit there:
//  - a per-character ambient lift: his drawn tones are lifted (a little, multiplied, so his darks stay dark)
//    until his mean luma sits at 0.42, and the room's cel band on his far side is held back where it would take
//    him under 0.35. Shadows in the room never multiply onto him; his own light does not light him.
//  - where he stands over another actor (a mob, the boss), a crisp 1-px outline round him, only over that actor;
//  - where anything drawn after the actors covers him (the rock in front, a foreground piece), the same
//    outline at full strength and a 35% copy of his own sprite show through it: the layer is compared with the
//    frame before and after those passes (snap 0 and 1), and both go down where the two differ;
//  - the outline's colour goes by the wall behind him (bg: its mean colour within 32 px): white on a warm or a
//    bright wall (hue 0-60 deg, or luma over 0.35), amber on a cool, dark one;
//  - his invulnerable blink never fades him: the blink frames take a pale tint instead.
const XRAY = '#ffb347', XRAY_WARM = '#f4f0e8', BLINK = '#dfe8ff';
// the outline colour for a wall of this mean colour ([r, g, b] 0..255)
export function xrayColour(rgb) {
  if (!rgb) return XRAY;
  const [r, g, b] = rgb, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = luma8(r, g, b) / 255;
  if (l > 0.35) return XRAY_WARM;
  if (mx - mn < 0.12 * 255 || mx < 20) return XRAY;
  const d = mx - mn, h = (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  return h <= 60 || h >= 340 ? XRAY_WARM : XRAY;
}
const LW = 224, LH = 184, LOX = 112, LOY = 136;      // the layer, and where his feet go in it
// the part of it the x-ray looks at: his body, not the full reach of a swing (a fifth of the area to composite)
const XW = 96, XH = 84, XX = LOX - 48, XY = LOY - 76;
const luma1 = (hex) => { const v = parseInt(hex.slice(1), 16); return luma8((v >> 16) & 255, (v >> 8) & 255, v & 255) / 255; };
export const HERO_LIGHT = { mean: 0.42, floor: 0.36, maxLift: 0.3, band: 0.33 };
const XRAY_COPY = 0.35;            // how much of his sprite shows through what covers him
// what may set it off: nothing in the 8 rows over his feet counts (the grass, a puddle's surface, a floor's lip), and
// it shows only once at least 12% of his body has been covered for 3 frames running (it goes once under 8%)
const XRAY_FOOT = 8, XRAY_ON = 0.12, XRAY_OFF = 0.08, XRAY_FRAMES = 3, XRAY_FY = LOY - XY;
const CW = XW >> 2, CH = Math.ceil(XH / 4);       // the coverage, measured at a quarter size
export class HeroLayer {
  constructor() {
    const mk = (w = LW, h = LH) => { const c = makeCanvas(w, h), x = c.getContext('2d'); x.imageSmoothingEnabled = false; return [c, x]; };
    [this.cv, this.cx] = mk(); [this.tmp, this.tx] = mk(); [this.ring, this.rx] = mk(XW, XH);
    [this.s0, this.s0x] = mk(XW, XH); [this.s1, this.s1x] = mk(XW, XH); [this.xr, this.xx] = mk(XW, XH); [this.xt, this.xtx] = mk(XW, XH);
    [this.cA, this.cAx] = mk(XW, XH); [this.cB, this.cBx] = mk(XW, XH); [this.cS, this.cSx] = mk(CW * 2, CH);
    this.cR = makeCanvas(CW * 2, CH); this.cRx = this.cR.getContext('2d', { willReadFrequently: true });
    this.covN = 0; this.xon = false; this.cover = 0;
    this.on = false; this.bx = 0; this.by = 0; this.wx = 0; this.wy = 0;
    // every sheet remapped now, at load (the art is in by the time the renderer is made), not mid-run
    for (const n in HERO) heroSheet(n);
  }
  // light: { amb, key, dir, toon, bg } at him from the room (his own light left out; bg the wall's mean colour
  // round him). over: he stands over another actor.
  draw(ac, p, f, light, over, drawFigure) {
    const X = Math.round(f.x), Y = Math.round(f.y), wx = X - LOX, wy = Y - LOY, c = this.cx;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.clearRect(0, 0, LW, LH);
    c.translate(-wx, -wy);
    // the blink of his invulnerability: solid every frame, the off frames tinted pale
    const blink = f.alpha !== undefined && f.alpha < 1;
    if (blink) f = { ...f, alpha: 1 };
    const sheet = drawHero(c, p, f);
    if (!sheet) drawFigure(c, f);
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (blink) { c.globalCompositeOperation = 'source-atop'; c.globalAlpha = 0.28; c.fillStyle = BLINK; c.fillRect(0, 0, LW, LH); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
    // the outline's colour, by the wall behind him (eased, so it does not flicker at a boundary)
    const bg = light && light.bg;
    if (bg) { const k = this.bg ? 0.2 : 1; this.bg = (this.bg || [0, 0, 0]).map((v, i) => v + (bg[i] - v) * k); }
    const col = this.col = xrayColour(this.bg);
    // the lift, then the cel band, held to the floor
    const H = HERO_LIGHT, Lh = (sheet && sheet.meanLuma) || 0.4;
    const B = Math.max(Lh, H.mean), k = clamp(B / Lh - 1, 0, H.maxLift), Bl = Lh * (1 + k);
    if (k > 0.005) { this.copy(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = k; c.drawImage(this.tmp, 0, 0); }
    if (light && !(light.amb >= 0.95 && light.key < 0.25)) {
      const full = light.key < 0.25, phi = full ? 1 : 0.5, Lt = luma1(light.toon || '#101018');
      const a = clamp((Bl - H.floor) / (phi * Math.max(0.05, Bl - Lt)), 0, H.band);
      c.globalCompositeOperation = 'source-atop'; c.globalAlpha = a;
      if (full) c.fillStyle = light.toon;
      else {
        const dir = light.dir || 1, bw = 44, gr = c.createLinearGradient(LOX + dir * bw / 2, 0, LOX - dir * bw / 2, 0);
        gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,0)'); gr.addColorStop(0.58, light.toon); gr.addColorStop(1, light.toon);
        c.fillStyle = gr;
      }
      c.fillRect(0, 0, LW, LH);
    }
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    ac.drawImage(this.cv, wx, wy);
    // his outline: built every frame from the layer round his body (with the gear and scarf in it); over another
    // actor it is drawn at once
    const r = this.rx;
    r.globalCompositeOperation = 'source-over'; r.globalAlpha = 1; r.clearRect(0, 0, XW, XH);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) r.drawImage(this.cv, XX - dx, XY - dy, XW, XH, 0, 0, XW, XH);
    r.globalCompositeOperation = 'source-in'; r.fillStyle = col; r.fillRect(0, 0, XW, XH);
    r.globalCompositeOperation = 'destination-out'; r.drawImage(this.cv, XX, XY, XW, XH, 0, 0, XW, XH);
    r.globalCompositeOperation = 'source-over';
    if (over) {
      const a0 = ac.globalAlpha, op = ac.globalCompositeOperation;
      ac.globalCompositeOperation = 'source-atop'; ac.globalAlpha = 0.9; ac.drawImage(this.ring, wx + XX, wy + XY);
      ac.globalCompositeOperation = op; ac.globalAlpha = a0;
    }
    this.on = true; this.wx = wx; this.wy = wy;
  }
  // How much of his body the mask covers (the covered part of his sprite, and all of it, each shrunk to a quarter
  // on a canvas that is never read, then that small copy read back), and whether the x-ray shows this frame.
  covered() {
    const A = this.cAx, B = this.cBx, S = this.cSx, R = this.cRx;
    A.globalCompositeOperation = 'copy'; A.globalAlpha = 1; A.drawImage(this.xt, 0, 0);
    A.globalCompositeOperation = 'destination-in'; A.drawImage(this.cv, XX, XY, XW, XH, 0, 0, XW, XH);
    A.globalCompositeOperation = 'destination-over'; A.fillStyle = '#000000'; A.fillRect(0, 0, XW, XH);
    B.globalCompositeOperation = 'copy'; B.globalAlpha = 1; B.drawImage(this.cv, XX, XY, XW, XH, 0, 0, XW, XH);
    B.globalCompositeOperation = 'source-in'; B.fillStyle = '#ffffff'; B.fillRect(0, 0, XW, XH);
    B.globalCompositeOperation = 'destination-over'; B.fillStyle = '#000000'; B.fillRect(0, 0, XW, XH);
    S.globalCompositeOperation = 'copy'; S.imageSmoothingEnabled = true; S.imageSmoothingQuality = 'high';
    S.drawImage(this.cA, 0, 0, XW, XH, 0, 0, CW, CH);
    S.globalCompositeOperation = 'source-over'; S.drawImage(this.cB, 0, 0, XW, XH, CW, 0, CW, CH);
    for (const x of [A, B]) x.globalCompositeOperation = 'source-over';
    R.globalCompositeOperation = 'copy'; R.drawImage(this.cS, 0, 0);
    const d = R.getImageData(0, 0, CW * 2, CH).data;
    let cov = 0, body = 0;
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) { const i = (y * CW * 2 + x) * 4; cov += d[i]; body += d[i + CW * 4]; }
    const c = this.cover = body > 0 ? cov / body : 0;
    this.covN = c >= XRAY_ON ? this.covN + 1 : 0;
    this.xon = this.xon ? c >= XRAY_OFF : this.covN >= XRAY_FRAMES;
    return this.xon;
  }
  copy() { const t = this.tx; t.globalCompositeOperation = 'source-over'; t.globalAlpha = 1; t.clearRect(0, 0, LW, LH); t.drawImage(this.cv, 0, 0); }
  // the frame round him, before (i = 0) and after (i = 1) what may cover him is drawn; (ox, oy): the view
  snap(cv, i, ox, oy) {
    if (!this.on) return;
    const x = i ? this.s1x : this.s0x;
    this.bx = this.wx - ox; this.by = this.wy - oy;
    x.globalCompositeOperation = 'copy'; x.globalAlpha = 1;
    x.drawImage(cv, this.bx + XX, this.by + XY, XW, XH, 0, 0, XW, XH);
    x.globalCompositeOperation = 'source-over';
  }
  // where the two snaps differ over his outline or his body: the outline at full strength and a 35% copy of his
  // sprite, laid over the frame as frame x (1 - a m) + colour x a m (m: the mask of what changed, a: 1 on the
  // outline, 0.35 x his alpha on his body), in two passes, a multiply and an add, so nothing is read back
  xray(ctx) {
    if (!this.on) return;
    this.on = false;
    const D = this.s1x, G = this.xtx, X = this.xx, S = this.s0x, A = XRAY_COPY;
    // |after - before| (s1), as a grey of its luminosity (xt), pushed 32x so any real change is white
    D.globalCompositeOperation = 'difference'; D.drawImage(this.s0, 0, 0);
    G.globalCompositeOperation = 'source-over'; G.globalAlpha = 1; G.fillStyle = '#000000'; G.fillRect(0, 0, XW, XH);
    G.globalCompositeOperation = 'luminosity'; G.drawImage(this.s1, 0, 0);
    for (let i = 0; i < 5; i++) {
      S.globalCompositeOperation = 'copy'; S.drawImage(this.xt, 0, 0);
      G.globalCompositeOperation = 'lighter'; G.drawImage(this.s0, 0, 0);
    }
    // nothing at his feet counts
    G.globalCompositeOperation = 'source-over'; G.fillStyle = '#000000'; G.fillRect(0, XRAY_FY - XRAY_FOOT, XW, XH);
    if (!this.covered()) { S.globalCompositeOperation = 'source-over'; G.globalCompositeOperation = 'source-over'; D.globalCompositeOperation = 'source-over'; return; }
    // the colour: his sprite at 35% and the outline, over black, times the mask (xr)
    X.globalCompositeOperation = 'source-over'; X.globalAlpha = 1; X.fillStyle = '#000000'; X.fillRect(0, 0, XW, XH);
    X.globalAlpha = A; X.drawImage(this.cv, XX, XY, XW, XH, 0, 0, XW, XH);
    X.globalAlpha = 1; X.drawImage(this.ring, 0, 0);
    X.globalCompositeOperation = 'multiply'; X.drawImage(this.xt, 0, 0);
    // the coverage a: the outline and his body at 35% in white (s1), over black (s0), times the mask, inverted
    D.globalCompositeOperation = 'source-over'; D.globalAlpha = 1; D.clearRect(0, 0, XW, XH);
    D.drawImage(this.ring, 0, 0); D.globalAlpha = A; D.drawImage(this.cv, XX, XY, XW, XH, 0, 0, XW, XH);
    D.globalAlpha = 1; D.globalCompositeOperation = 'source-in'; D.fillStyle = '#ffffff'; D.fillRect(0, 0, XW, XH);
    S.globalCompositeOperation = 'source-over'; S.globalAlpha = 1; S.fillStyle = '#000000'; S.fillRect(0, 0, XW, XH);
    S.drawImage(this.s1, 0, 0);
    S.globalCompositeOperation = 'multiply'; S.drawImage(this.xt, 0, 0);
    S.globalCompositeOperation = 'difference'; S.fillStyle = '#ffffff'; S.fillRect(0, 0, XW, XH);
    for (const x of [D, G, X, S]) { x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(this.s0, this.bx + XX, this.by + XY);
    ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(this.xr, this.bx + XX, this.by + XY);
    ctx.restore();
  }
}
