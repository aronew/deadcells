// Foreground silhouettes: things between the camera and the play, as in the games this one learns from,
// where a column, a hanging chain or a clump of weeds slides past in front of the room now and then and
// gives it depth. Each is anchored to the real geometry (a ceiling it hangs from, a floor it stands on,
// both for a column), but lives on a nearer plane: it is drawn K times bigger and slides K times faster
// than the play, about the middle of the view, so it lines up with what it hangs from only when that is
// in the middle. They are near-black in the level's deep colour, softly blurred (out of focus) with a faint
// rim of the level's light on their lit side, sparse (one every 300-650 px of a level, in some of the open
// spans there), and they fade to a ghost while the hero is behind one.
import { T, isDrawnSolid } from '../world/tiles.js';
import { hash2, mixHex } from '../core/util.js';
import { makeCanvas } from './terrain.js';
import { art } from './art.js';

const K = 1.45;                 // how much nearer: bigger, and sliding faster, by this much
const BLUR = 1.4;               // px, out of focus
const STEP = [12, 26];          // cells between the columns where pieces may be placed
const SPAN = [5, 16];           // open spans (cells, floor to ceiling) that take one
const FADE = 0.3;               // how much of a piece is left while the hero is behind it

// what each kit puts in front, by weight; the hanging and standing ones are the silhouette kit's pieces
const FG_KIT = {
  hall: [['pillar', 3], ['chain', 3], ['hang:roots', 2], ['hang:cage', 1], ['stand:fern', 1]],
  ruins: [['stand:grass', 3], ['stand:reeds', 2], ['hang:vines', 2], ['hang:banner', 2], ['pillar', 1]],
  works: [['pipe', 3], ['chain', 2], ['hang:roots', 2], ['hang:vines', 1], ['stand:reeds', 1]],
  forge: [['pipe', 2], ['chain', 3], ['hang:hook', 2], ['pillar', 2]],
  nave: [['pillar', 4], ['hang:banner', 2], ['chain', 2], ['hang:cage', 1]],
};
const OUTDOOR = [['stand:grass', 3], ['stand:reeds', 2], ['stand:thorns', 1], ['hang:vines', 2], ['hang:banner', 1]];

export class Foreground {
  constructor(level, pal) {
    this.level = level;
    this.ink = mixHex(mixHex(pal.deep, '#000000', 0.55), pal.haze || pal.deep, 0.04);
    this.rimCol = mixHex(pal.rim || '#ffffff', this.ink, 0.45);
    this.cache = new Map();
    this.items = this.place(level, level.outdoor ? OUTDOOR : FG_KIT[pal.kit] || FG_KIT.hall);
  }

  place(L, table) {
    const items = [], seed = (L.seed & 4095) + 7, total = table.reduce((s, e) => s + e[1], 0);
    const open = (x, y) => x >= 0 && y >= 0 && x < L.w && y < L.h && !isDrawnSolid(L.tiles[y * L.w + x]);
    let x = 3 + ((hash2(seed, 1, 501) * STEP[0]) | 0), n = 0;
    while (x < L.w - 3) {
      // the open spans of this column, floor to ceiling
      for (let y = 1; y < L.h - 1; y++) {
        if (!open(x, y) || open(x, y - 1)) continue;
        let b = y; while (b + 1 < L.h && open(x, b + 1)) b++;
        const len = b - y + 1;
        if (len >= SPAN[0] && len <= SPAN[1] && !open(x, b + 1) && hash2(x, y, seed + 502) < 0.6) {
          let r = hash2(x, y, seed + 503) * total, kind = table[0][0];
          for (const [k, w] of table) { if ((r -= w) < 0) { kind = k; break; } }
          items.push({ kind, x: (x + 0.5) * T, top: y * T, bottom: (b + 1) * T, seed: (x * 31 + y * 17 + n++) & 4095, a: 1 });
        }
        y = b;
      }
      x += STEP[0] + ((hash2(x, seed, 504) * (STEP[1] - STEP[0])) | 0);
    }
    return items;
  }

  // a piece drawn once, at its size on the nearer plane, blurred, with its rim
  piece(it) {
    const tall = it.kind === 'pillar' || it.kind === 'pipe';
    const id = tall ? it.kind + ':' + (it.bottom - it.top) : it.kind === 'chain' ? 'chain:' + (it.seed % 3) : it.kind;
    let c = this.cache.get(id);
    if (c !== undefined) return c;
    const shape = this.shape(it, tall);
    c = null;
    if (shape) {
      const pad = 4, w = shape.width + pad * 2, h = shape.height + pad * 2;
      // the rim: the shape less itself moved down and away from the light
      const rim = makeCanvas(w, h), r = rim.getContext('2d');
      r.drawImage(shape, pad, pad); r.globalCompositeOperation = 'destination-out'; r.drawImage(shape, pad + 2, pad + 1);
      r.globalCompositeOperation = 'source-in'; r.fillStyle = this.rimCol; r.fillRect(0, 0, w, h);
      const flat = makeCanvas(w, h), f = flat.getContext('2d');
      f.drawImage(shape, pad, pad); f.globalCompositeOperation = 'source-in'; f.fillStyle = this.ink; f.fillRect(0, 0, w, h);
      f.globalCompositeOperation = 'source-over'; f.globalAlpha = 0.55; f.drawImage(rim, 0, 0);
      // a column's flutes and a pipe's sheen: faint lit lines down the shaft
      if (tall) {
        const cx = pad + shape.width / 2, y0 = pad + 26, y1 = pad + shape.height - 26;
        f.globalAlpha = 0.22; f.fillStyle = this.rimCol;
        if (it.kind === 'pillar') for (const dx of [-14, -4, 6]) f.fillRect(cx + dx, y0, 2, y1 - y0);
        else f.fillRect(cx - 8, pad, 3, shape.height);
      }
      c = makeCanvas(w, h);
      const x = c.getContext('2d');
      x.filter = `blur(${BLUR}px)`; x.drawImage(flat, 0, 0); x.filter = 'none';
      c.pad = pad;
    }
    this.cache.set(id, c);
    return c;
  }
  // the bare outline, opaque, at the nearer plane's size
  shape(it, tall) {
    if (tall) {
      const H = Math.round((it.bottom - it.top) * K), pipe = it.kind === 'pipe', W = pipe ? 34 : 60, sw = pipe ? 24 : 42;
      const c = makeCanvas(W, H), x = c.getContext('2d'); x.fillStyle = '#000';
      const cx = W / 2;
      x.fillRect(cx - sw / 2, 0, sw, H);
      if (pipe) for (let y = 40; y < H - 20; y += 110) x.fillRect(0, y, W, 8);     // flanges
      else {
        x.fillRect(0, 0, W, 12); x.fillRect(4, 12, W - 8, 8);                  // capital
        x.fillRect(0, H - 12, W, 12); x.fillRect(4, H - 20, W - 8, 8);          // base
      }
      return c;
    }
    if (it.kind === 'chain') {
      const H = Math.round((70 + (it.seed % 3) * 45) * K), c = makeCanvas(24, H + 24), x = c.getContext('2d');
      x.strokeStyle = '#000'; x.fillStyle = '#000'; x.lineWidth = 4;
      for (let y = 0, k = 0; y < H; y += 13, k++) {
        if (k & 1) x.fillRect(10, y, 4, 17);
        else { x.beginPath(); x.ellipse(12, y + 8, 6, 9, 0, 0, Math.PI * 2); x.stroke(); }
      }
      x.lineWidth = 5; x.beginPath(); x.arc(12, H + 8, 8, 0, Math.PI); x.stroke();   // a hook at its end
      return c;
    }
    const [mode, key] = it.kind.split(':'), im = art('ink/' + key);
    if (!im) return null;
    const s = (mode === 'stand' ? 2.4 : 2) * K, c = makeCanvas(Math.round(im.width * s), Math.round(im.height * s));
    const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.drawImage(im, 0, 0, c.width, c.height);
    return c;
  }

  draw(ctx, ox, oy, vw, vh, hero) {
    if (!this.items.length) return;
    const cx = ox + vw / 2, cy = oy + vh / 2, hx = hero ? hero.x - ox : -1e9, hy = hero ? hero.y - oy - 20 : -1e9;
    const sx = (wx) => (wx - cx) * K + vw / 2, sy = (wy) => (wy - cy) * K + vh / 2;
    ctx.save();
    for (const it of this.items) {
      // quick cull on the plane itself before anything is drawn or made
      const px = sx(it.x);
      if (px < -120 || px > vw + 120) continue;
      const top = sy(it.top), bot = sy(it.bottom);
      if (bot < -40 || top > vh + 40) continue;
      const c = this.piece(it); if (!c) continue;
      const stand = it.kind.startsWith('stand:'), w = c.width, h = c.height, p = c.pad;
      const x0 = Math.round(px - w / 2), y0 = Math.round(stand ? bot - h + p + 6 : top - p);
      if (y0 > vh || y0 + h < 0) continue;
      const behind = hx > x0 - 6 && hx < x0 + w + 6 && hy > y0 - 10 && hy < y0 + h + 30;
      it.a += ((behind ? FADE : 1) - it.a) * 0.15;
      ctx.globalAlpha = it.a;
      if (hash2(it.seed, 1, 505) < 0.5) { ctx.save(); ctx.translate(x0 + w, 0); ctx.scale(-1, 1); ctx.drawImage(c, 0, y0); ctx.restore(); }
      else ctx.drawImage(c, x0, y0);
    }
    ctx.restore();
  }
}
