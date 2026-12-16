// A mob's colours: one look a type, the same in every room. Its palette is lifted once, up its own ramp, to a
// floor of luma (MOB_TONE.floor: a mob in the dark still reads), keeping its hue and at least satKeep of its
// saturation (scaled in value first; only past full value is white mixed in). Then two small moves, both
// quantised so the sprites cache:
//   - the key light: the palette x max(keyMin, key), up to keyMax (no full-body shadow, never a black cut-out);
//   - the wall behind it: a shift of its luma away from the wall's, by at most shiftUp / shiftDown, so it keeps
//     its distance (gap) from the wall without changing colour from room to room.
// The cel band (pixel.js finishSprite) does the rest: the palette's own shadow tone on the side away from the key.
import { hexToRgb, rgbToHex } from '../core/util.js';

export const MOB_TONE = {
  // the luma each part of a look is lifted to at least (a mob's mid tone sits below its lit colours: a third
  // of it is in the cel band, so the cloth is set well over the 0.30 it must keep)
  floor: { cloth: 0.4, skin: 0.42, hatColor: 0.38, coat: 0.36, dark: 0.27, body: 0.42, wing: 0.36, membrane: 0.28, stalk: 0.3, back: 0.4, leg: 0.36, arms: 0.38, plate: 0.42 },
  keyMin: 0.85, keyMax: 1.08, keyStep: 0.05,
  gap: 0.2, shiftUp: 0.08, shiftDown: 0.1, step: 0.02, stick: 0.04, seen: 0.9,
  // saturation (HSV) is kept to satKeep of the palette's at least, and a grey palette is given satMin, so its hue
  // holds against a coloured rim
  satKeep: 0.8, satMin: 0.24, satKeys: ['cloth', 'skin', 'hatColor', 'coat', 'body', 'plate', 'back', 'arms', 'leg'],
};
// materials with ramps of their own (rig.js setRamp: bronze, worked leather, the Bellfounder's): left alone
const FIXED = new Set(['#c08a3a', '#6a4630', '#c09040', '#5a3428', '#b87c58', '#3a3432']);

const lumaOf = (c) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;

// hex brought to luma t: its value scaled (hue and saturation kept), past full value a little white mixed in
// (at most 1 - satKeep of it, so it never goes pastel)
export function toLuma(hex, t) {
  const c = hexToRgb(hex), l = lumaOf(c);
  if (Math.abs(l - t) < 0.004) return hex;
  if (l < 1e-3) { const v = Math.round(t * 255); return rgbToHex(v, v, v); }
  const mx = Math.max(c[0], c[1], c[2]);
  let m = t / l;
  if (mx * m <= 255) return rgbToHex(c[0] * m, c[1] * m, c[2] * m);
  m = 255 / mx;
  const v = c.map((x) => x * m), lv = lumaOf(v), w = Math.min(1 - MOB_TONE.satKeep, Math.max(0, (t - lv) / Math.max(1e-3, 1 - lv)));
  return rgbToHex(v[0] + (255 - v[0]) * w, v[1] + (255 - v[1]) * w, v[2] + (255 - v[2]) * w);
}

// hex with a saturation (HSV) of at least s, its hue and value kept
export function saturate(hex, s) {
  const c = hexToRgb(hex), mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
  if (mx < 1 || mx === mn || (mx - mn) / mx >= s) return hex;
  const k = s * mx / (mx - mn);
  return rgbToHex(mx - (mx - c[0]) * k, mx - (mx - c[1]) * k, mx - (mx - c[2]) * k);
}

// the luma a look's body reads at, lifted (its cloth, else its body colour), under a key factor k (a share,
// `seen`, of it: the cel band and the deep lines take the rest down)
export function bodyLuma(L, k = 1) {
  const F = MOB_TONE.floor, c = L.cloth ? 'cloth' : L.body && typeof L.body === 'string' ? 'body' : null;
  return (c ? Math.max(lumaOf(hexToRgb(L[c])), F[c]) : 0.4) * k * MOB_TONE.seen;
}

// the key light's factor, quantised
export function keyFactor(key) {
  const M = MOB_TONE, k = Math.min(M.keyMax, Math.max(M.keyMin, key ?? 1));
  return Math.round(k / M.keyStep) * M.keyStep;
}
// The shift away from a wall of luma W (null: none), for a body of luma B, quantised: lighter or darker,
// whichever leaves it further from the wall; it keeps the way it went (side, 1 / -1) unless the other is clearly
// better (by `stick`), so a mob crossing a wall that is near its own value does not flip back and forth.
// Returns [shift, side].
export function wallShift(W, B, side = 0) {
  if (W == null) return [0, side];
  const M = MOB_TONE;
  const su = Math.min(M.shiftUp, Math.max(0, W + M.gap - B)), sd = Math.max(-M.shiftDown, Math.min(0, W - M.gap - B));
  const du = Math.abs(B + su - W), dd = Math.abs(W - B - sd);
  const up = side > 0 ? dd <= du + M.stick : side < 0 ? du > dd + M.stick : du >= dd;
  const s = up ? su : sd;
  return [Math.round(s / M.step) * M.step, up ? 1 : -1];
}

const looks = new WeakMap();
// L's colours, lifted to the floor, x the key factor k, shifted by s
export function mobLook(L, s = 0, k = 1) {
  if (!L) return L;
  let m = looks.get(L);
  if (!m) { m = new Map(); looks.set(L, m); }
  const id = Math.round(s * 100) + '|' + Math.round(k * 100);
  let v = m.get(id);
  if (!v) {
    v = { ...L };
    const F = MOB_TONE.floor;
    for (const c in F) {
      if (typeof L[c] !== 'string' || FIXED.has(L[c])) continue;
      const l0 = lumaOf(hexToRgb(L[c])), h = MOB_TONE.satKeys.includes(c) ? saturate(L[c], MOB_TONE.satMin) : L[c];
      v[c] = toLuma(h, Math.min(0.9, Math.max(0.04, (Math.max(l0, F[c]) + s) * k)));
    }
    m.set(id, v);
  }
  return v;
}
