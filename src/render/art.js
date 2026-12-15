// Painted art: backdrops, props, pickups, icons and UI frames made for the game and processed by
// tools/process_art.py. The bundler inlines them; the dev server serves them from assets/art.
// Every user of art() keeps a drawn fallback, so the game still runs if an image is missing.
import { ART_KEYS, ART_INLINE } from '../gen/art.js';

const images = new Map();

export async function loadArt() {
  await Promise.all(ART_KEYS.map(async (k) => {
    const img = new Image();
    img.src = ART_INLINE ? ART_INLINE[k] : 'assets/art/' + k + '.webp';
    try { await img.decode(); images.set(k, img); } catch (e) { /* fall back to drawing it */ }
  }));
}

// A blank canvas (here, with no imports of its own, so every module can share it without a cycle).
export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function art(k) { return images.get(k) || null; }

// Draw a sprite anchored at (x, y): ax/ay pick the anchor (0.5, 1 = bottom centre). Scale s.
// Returns false when the image is missing, so the caller can draw its fallback.
export function sprite(ctx, k, x, y, s = 1, ax = 0.5, ay = 1, flip = false) {
  const im = images.get(k);
  if (!im) return false;
  const w = Math.round(im.width * s), h = Math.round(im.height * s);
  if (flip) { ctx.save(); ctx.translate(Math.round(x), 0); ctx.scale(-1, 1); ctx.drawImage(im, Math.round(-w * ax), Math.round(y - h * ay), w, h); ctx.restore(); }
  else ctx.drawImage(im, Math.round(x - w * ax), Math.round(y - h * ay), w, h);
  return true;
}

// The art key for an item's picture: weapons by what is held, skills by what they do.
export function itemArtKey(item) {
  const d = item.def;
  if (d.kind === 'shield') return 'buckler';
  if (d.kind === 'skill') return d.use;
  return d.hold;
}
