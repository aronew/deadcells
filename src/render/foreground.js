// Foreground silhouettes: things between the camera and the play, as in the games this one learns from,
// where a column, a hanging chain or banner, or a heap of rubble slides past in front of the room and gives
// it depth. Each is anchored to the real geometry (a ceiling it hangs from, a floor it stands on, both for
// a column), but lives on a nearer plane: it is drawn K times bigger and slides K times faster than the
// play, about the middle of the view, so it lines up with what it hangs from only when that is in the
// middle. The kit's numbers: hanging pieces and columns scroll at 1.0125-1.05, rocks and rubble along the
// floors at 1.08-1.24, two to four pieces a screen. They are near-black in the level's deep colour, a
// little out of focus (more the nearer they are), with a faint rim of the level's light on their lit
// side, and they fade to 40% while the hero is behind one.
import { T, isDrawnSolid } from '../world/tiles.js';
import { hash2, mixHex } from '../core/util.js';
import { makeCanvas, art } from './art.js';

const NEAR = [1.0125, 1.05];    // hanging pieces and columns: how much nearer (bigger, and sliding faster)
const ROCK = [1.08, 1.24];      // rocks and rubble along the floors
const STEP = [7, 12];           // cells between the columns where pieces may be placed: 2-4 a screen
const SPAN = [4, 18];           // open spans (cells, floor to ceiling) that take one
const FADE = 0.4;               // how much of a piece is left while the hero is behind it

// what each kit puts in front, by weight; the hanging and standing ones are the silhouette kit's pieces
const FG_KIT = {
  hall: [['pillar', 3], ['chain', 3], ['hang:roots', 1], ['hang:cage', 1], ['hang:banner', 1], ['rocks', 3]],
  ruins: [['stand:grass', 2], ['stand:reeds', 2], ['hang:vines', 2], ['hang:banner', 2], ['pillar', 1], ['rocks', 3]],
  works: [['pipe', 3], ['chain', 2], ['hang:roots', 2], ['hang:vines', 1], ['rocks', 3]],
  forge: [['pipe', 2], ['chain', 3], ['hang:hook', 2], ['pillar', 2], ['rocks', 3]],
  nave: [['pillar', 4], ['hang:banner', 3], ['chain', 2], ['hang:cage', 1], ['rocks', 2]],
};
const OUTDOOR = [['stand:grass', 3], ['stand:reeds', 2], ['stand:thorns', 1], ['hang:vines', 2], ['hang:banner', 1], ['rocks', 3]];

export class Foreground {
  constructor(level, pal) {
    this.level = level;
    this.ink = mixHex(mixHex(pal.deep, '#000000', 0.7), pal.haze || pal.deep, 0.03);
    this.rimCol = mixHex(pal.rim || '#ffffff', this.ink, 0.5);
    this.cache = new Map();
    this.items = this.place(level, level.outdoor ? OUTDOOR : FG_KIT[pal.kit] || FG_KIT.hall);
  }

  place(L, table) {
    const items = [], seed = (L.seed & 4095) + 7;
    // never in front of a window: its glass and its shafts are the room's light
    const wins = ((L.decor && L.decor.wallJunk) || []).filter((w) => w.kind === 'window' || w.kind === 'bars');
    const byWindow = (px, top, bot) => wins.some((w) => Math.abs(w.x - px) < (w.size + 4) * T && w.y > top - 2 * T && w.y < bot + 8 * T);
    const open = (x, y) => x >= 0 && y >= 0 && x < L.w && y < L.h && !isDrawnSolid(L.tiles[y * L.w + x]);
    const pick = (tab, r) => { const total = tab.reduce((s, e) => s + e[1], 0); r *= total; for (const [k, w] of tab) if ((r -= w) < 0) return k; return tab[0][0]; };
    let x = 3 + ((hash2(seed, 1, 501) * STEP[0]) | 0), n = 0;
    while (x < L.w - 3) {
      // the open spans of this column, floor to ceiling
      for (let y = 1; y < L.h - 1; y++) {
        if (!open(x, y) || open(x, y - 1)) continue;
        let b = y; while (b + 1 < L.h && open(x, b + 1)) b++;
        const len = b - y + 1, floor = !open(x, b + 1);
        if (len >= SPAN[0] && hash2(x, y, seed + 502) < 0.75) {
          // a shaft too tall for a column takes a hanging piece or rocks; a floorless one only hangs
          const tab = table.filter(([k]) => (floor || !(k === 'rocks' || k === 'pillar' || k === 'pipe' || k.startsWith('stand:'))) && (len <= SPAN[1] || !(k === 'pillar' || k === 'pipe')));
          if (tab.length && !byWindow((x + 0.5) * T, y * T, (b + 1) * T)) {
            const kind = pick(tab, hash2(x, y, seed + 503)), rock = kind === 'rocks' || kind.startsWith('stand:'), R = rock ? ROCK : NEAR;
            const k = R[0] + hash2(x, y, seed + 506) * (R[1] - R[0]);
            items.push({ kind, k, x: (x + 0.5) * T, top: y * T, bottom: (b + 1) * T, seed: (x * 31 + y * 17 + n++) & 4095, a: 1 });
          }
        }
        y = b;
      }
      x += STEP[0] + ((hash2(x, seed, 504) * (STEP[1] - STEP[0] + 1)) | 0);
    }
    return items;
  }

  // a piece drawn once, at its size on its plane, softened by how near it is, with its rim
  piece(it) {
    const tall = it.kind === 'pillar' || it.kind === 'pipe';
    const kq = Math.round(it.k * 40);
    const id = (tall ? it.kind + ':' + (it.bottom - it.top) : it.kind === 'chain' ? 'chain:' + (it.seed % 3) : it.kind === 'rocks' ? 'rocks:' + (it.seed % 5) : it.kind) + '@' + kq;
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
      f.globalCompositeOperation = 'source-over'; f.globalAlpha = 0.5; f.drawImage(rim, 0, 0);
      // a column's flutes and a pipe's sheen: faint lit lines down the shaft
      if (tall) {
        const cx = pad + shape.width / 2, y0 = pad + 26, y1 = pad + shape.height - 26;
        f.globalAlpha = 0.16; f.fillStyle = this.rimCol;
        if (it.kind === 'pillar') for (const dx of [-15, -7, 1, 9]) f.fillRect(cx + dx, y0, 1, y1 - y0);
        else f.fillRect(cx - 8, pad, 3, shape.height);
      }
      c = makeCanvas(w, h);
      const x = c.getContext('2d');
      // out of focus by how near: barely for the hanging plane, more for the rocks right by the camera
      x.filter = `blur(${(0.35 + (it.k - 1) * 4).toFixed(2)}px)`; x.drawImage(flat, 0, 0); x.filter = 'none';
      c.pad = pad;
    }
    this.cache.set(id, c);
    return c;
  }
  // the bare outline, opaque, at its plane's size
  shape(it, tall) {
    const K = it.k;
    if (tall) {
      const H = Math.round((it.bottom - it.top) * K), pipe = it.kind === 'pipe', W = pipe ? 34 : 56, sw = pipe ? 24 : 40;
      const c = makeCanvas(W, H), x = c.getContext('2d'); x.fillStyle = '#000';
      const cx = W / 2;
      x.fillRect(cx - sw / 2, 0, sw, H);
      if (pipe) for (let y = 40; y < H - 20; y += 110) x.fillRect(0, y, W, 8);     // flanges
      else {
        x.fillRect(0, 0, W, 10); x.fillRect(4, 10, W - 8, 7);                  // capital
        x.fillRect(0, H - 10, W, 10); x.fillRect(4, H - 17, W - 8, 7);          // base
        // a break in the shaft now and then, a drum knocked askew
        if (hash2(it.seed, 3, 507) < 0.4) { const y = Math.round(H * (0.3 + hash2(it.seed, 4, 507) * 0.4)); x.clearRect(cx - sw / 2, y, sw, 2); x.fillRect(cx - sw / 2 - 2, y + 2, sw + 3, 3); }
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
    if (it.kind === 'rocks') {
      // a heap of broken stone: three to five boulders of mixed size shouldered together on a low bed, a
      // squared block or two perched on them, weeds between
      const v = it.seed % 5, h = (j) => hash2(v, j, 509);
      const W = Math.round((70 + h(0) * 70) * K), H = Math.round((26 + h(1) * 22) * K), c = makeCanvas(W, H + 30), x = c.getContext('2d');
      const base = H + 30;
      x.fillStyle = '#000';
      x.fillRect(0, base - H * 0.3, W, H * 0.3);
      const nb = 3 + Math.floor(h(2) * 3);
      for (let k = 0; k < nb; k++) {
        // the biggest in the middle, the others smaller to the sides, each a lumpy polygon
        const t = (k + 0.5) / nb, mid = 1 - Math.abs(t - 0.5) * 1.3, r = H * (0.35 + 0.4 * mid) * (0.75 + h(10 + k) * 0.5);
        const bx = W * (0.08 + t * 0.84) + (h(20 + k) - 0.5) * W * 0.08, by = base - r * (0.55 + h(30 + k) * 0.25);
        x.beginPath();
        for (let i = 0, m = 7; i < m; i++) {
          const a = (i / m) * Math.PI * 2 + h(40 + k) * 0.8, rr = r * (0.78 + h(50 + k * 7 + i) * 0.3);
          x.lineTo(bx + Math.cos(a) * rr * 1.15, Math.min(base, by + Math.sin(a) * rr));
        }
        x.closePath(); x.fill();
      }
      for (let k = 0, nk = 1 + Math.floor(h(3) * 2); k < nk; k++) {
        const bw = (12 + h(60 + k) * 14) * K, bh = (8 + h(61 + k) * 8) * K, bx = W * (0.3 + h(62 + k) * 0.4), by = base - H * (0.75 + h(63 + k) * 0.25);
        x.save(); x.translate(bx, by); x.rotate((h(64 + k) - 0.5) * 0.7); x.fillRect(-bw / 2, -bh / 2, bw, bh); x.restore();
      }
      for (let k = 0; k < 4; k++) {
        const gx = W * (0.1 + h(80 + k) * 0.8), gy = base - H * (0.45 + 0.3 * (1 - Math.abs(h(80 + k) - 0.5) * 2)), len = (8 + h(90 + k) * 16) * K, lean = (h(100 + k) - 0.5) * 10;
        x.beginPath(); x.moveTo(gx - 2, gy + 4); x.lineTo(gx + lean, gy - len); x.lineTo(gx + 2, gy + 4); x.closePath(); x.fill();
      }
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
    ctx.save();
    for (const it of this.items) {
      // quick cull on the plane itself before anything is drawn or made
      const K = it.k, px = (it.x - cx) * K + vw / 2;
      if (px < -160 || px > vw + 160) continue;
      const top = (it.top - cy) * K + vh / 2, bot = (it.bottom - cy) * K + vh / 2;
      if (bot < -40 || top > vh + 80) continue;
      const c = this.piece(it); if (!c) continue;
      const stand = it.kind.startsWith('stand:') || it.kind === 'rocks', w = c.width, h = c.height, p = c.pad;
      // what stands on a floor keeps near it (a third of the plane's vertical slide, or a floor low in the
      // view would swallow it), and a heap of rocks rises 60% of its mound over the floor's lip
      const fy = stand ? it.bottom - oy + (bot - (it.bottom - oy)) * 0.35 : 0;
      const x0 = Math.round(px - w / 2), y0 = Math.round(!stand ? top - p : it.kind === 'rocks' ? fy + 0.4 * (h - 30 - 2 * p) - h + p : fy - h + p + 6);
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
