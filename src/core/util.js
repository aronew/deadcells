// Small maths / random helpers shared by everything.

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
export const approach = (v, target, step) => (v < target ? Math.min(v + step, target) : Math.max(v - step, target));
export const smooth = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) * (1 - t);
export const easeOut3 = (t) => 1 - Math.pow(1 - t, 3);
export const easeIn = (t) => t * t;
export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const unlerp = (a, b, v) => clamp((v - a) / (b - a), 0, 1);
export const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
export const angLerp = (a, b, t) => {
  let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return a + d * t;
};
// Frame-rate independent exponential smoothing factor.
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

export function rectsOverlap(ax0, ay0, ax1, ay1, bx0, by0, bx1, by1) {
  return ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0;
}

// Deterministic PRNG (mulberry32) so a seed reproduces a whole level.
export class RNG {
  constructor(seed) { this.s = (seed >>> 0) || 1; }
  next() {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  float(a = 1, b) { if (b === undefined) { b = a; a = 0; } return a + this.next() * (b - a); }
  int(a, b) { return Math.floor(this.float(a, b + 1)); }           // inclusive
  chance(p) { return this.next() < p; }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  // items: [{w: weight, ...}] or pass a weight accessor
  weighted(items, wf = (it) => it.w) {
    let tot = 0;
    for (const it of items) tot += Math.max(0, wf(it));
    if (tot <= 0) return items[0];
    let r = this.next() * tot;
    for (const it of items) { r -= Math.max(0, wf(it)); if (r <= 0) return it; }
    return items[items.length - 1];
  }
  fork() { return new RNG(Math.floor(this.next() * 4294967296)); }
}

// The Park-Miller minimal standard generator the level kit measured in its source game:
//   seed = seed * 16807 % 2147483647;  float = ((seed & 0x3fffffff) % 10007) / 10007;  int(n) = (seed & 0x3fffffff) % n
// The level generator draws every random choice from one of these, so a seed always rebuilds the same level.
// Same API as RNG (int is inclusive here too).
export class ParkMiller extends RNG {
  constructor(seed) { super(1); this.s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; }
  raw() { this.s = (this.s * 16807) % 2147483647; return this.s & 0x3fffffff; }   // exact: < 2^53
  next() { return (this.raw() % 10007) / 10007; }
  int(a, b) { return b < a ? a : a + (this.raw() % (b - a + 1)); }
  pick(arr) { return arr[this.raw() % arr.length]; }
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) { const j = this.raw() % (i + 1); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  }
  fork() { return new ParkMiller(this.raw()); }
}

export function hash2(x, y, seed = 0) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Non-deterministic helpers for purely cosmetic effects.
export const rnd = (a = 1, b) => { if (b === undefined) { b = a; a = 0; } return a + Math.random() * (b - a); };
export const rndInt = (a, b) => Math.floor(rnd(a, b + 1));
export const rndPick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const rndSign = () => (Math.random() < 0.5 ? -1 : 1);

// --- colour helpers -------------------------------------------------------
export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex(r, g, b) {
  const c = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}
export function mixHex(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t));
}
export function rgba(hex, a) {
  const c = hexToRgb(hex);
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}
export function shade(hex, f) {              // f < 1 darkens, > 1 lightens
  const c = hexToRgb(hex);
  return f <= 1 ? rgbToHex(c[0] * f, c[1] * f, c[2] * f)
    : rgbToHex(lerp(c[0], 255, f - 1), lerp(c[1], 255, f - 1), lerp(c[2], 255, f - 1));
}
