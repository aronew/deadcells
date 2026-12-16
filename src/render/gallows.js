// The gallows out on the walls (decor.gallows): near-black timber standing behind the play, a post with a
// stone footing, an arm with a brace under it, and a lantern on a short chain from the arm's end that
// swings 8 degrees either way on a two-second beat. The timber's top edges catch the storm sky, harder
// while lightning is up; the lantern is drawn unlit, as it is the light (its glow is the decor light's).
import { mixHex } from '../core/util.js';
import * as LAMP from './lamps.js';

const SWING = 8 * Math.PI / 180, BEAT = 2;           // radians either way, seconds a full swing
const POST = 9, ARM = 7;                              // timber widths, px

export class Gallows {
  constructor(level, pal) {
    this.items = (level.decor && level.decor.gallows) || [];
    this.wood = mixHex(pal.deep || '#0b0d14', '#000000', 0.3);
    this.rim = mixHex(this.wood, pal.rim || pal.haze || '#a0a0c0', 0.3);
    this.flashRim = mixHex(this.wood, '#ffffff', 0.7);
    this.stone = mixHex(pal.deep || '#0b0d14', '#000000', 0.25);
    this.torch = pal.torch || '#ffb060';
  }

  draw(ctx, ox, oy, vw, vh, t, flash = 0) {
    if (!this.items.length) return;
    const R = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const rim = flash > 0.15 ? this.flashRim : this.rim;
    for (const g of this.items) {
      const reach = g.arm + 40;
      if (g.x + reach < ox || g.x - reach > ox + vw || g.y < oy || g.top - 20 > oy + vh) continue;
      const x = Math.round(g.x - ox), base = Math.round(g.y - oy), top = Math.round(g.top - oy), d = g.dir, end = Math.round(x + d * g.arm);
      // the footing: two courses of stone
      R(this.stone, x - 12, base - 7, 24, 7); R(this.stone, x - 8, base - 11, 16, 4);
      R(rim, x - 8, base - 11, 16, 1); R(rim, x - 12, base - 7, 4, 1); R(rim, x + 8, base - 7, 4, 1);
      // the post, its cap, the arm and its peg
      R(this.wood, x - POST / 2, top - 4, POST, base - 11 - top + 4);
      R(this.wood, x - POST / 2 - 2, top - 7, POST + 4, 4);
      const a0 = Math.min(x - d * 4, end), a1 = Math.max(x - d * 4, end);
      R(this.wood, a0, top, a1 - a0, ARM);
      R(this.wood, end - (d > 0 ? 1 : 3), top - 3, 4, ARM + 5);
      // the brace, stepped on the pixel grid: from the post a third of the way down to the arm's middle
      const bx0 = x + d * (POST / 2), by0 = top + Math.round((base - top) * 0.32), bx1 = x + d * Math.round(g.arm * 0.55), by1 = top + ARM;
      const n = Math.max(1, Math.abs(bx1 - bx0));
      for (let i = 0; i <= n; i += 1) { const px = bx0 + d * i, py = Math.round(by0 + (by1 - by0) * (i / n)); R(this.wood, px - (d > 0 ? 0 : 4), py - 2, 5, 6); }
      // the light of the sky along the top edges
      R(rim, x - POST / 2 - 2, top - 7, POST + 4, 1); R(rim, a0, top, a1 - a0, 1); R(rim, end - (d > 0 ? 1 : 3), top - 3, 4, 1);
      // the lantern, swinging from the arm's end
      const L = g.lantern, lx = Math.round(L.x - ox), ltop = Math.round(L.top - oy), ly = Math.round(L.y - oy);
      const sw = Math.sin(t * (2 * Math.PI / BEAT) + (g.seed % 628) / 100) * SWING;
      ctx.save(); ctx.translate(lx, ltop); ctx.rotate(sw); ctx.translate(-lx, -ltop);
      R(this.wood, lx - 2, ltop - 1, 5, 2);
      LAMP.chain(ctx, lx, ltop, ly - 19);
      LAMP.lantern(ctx, lx, ly, t, this.torch);
      ctx.restore();
    }
  }
}
