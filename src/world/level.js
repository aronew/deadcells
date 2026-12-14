// Runtime wrapper around a generated level: tile queries, edits, fog of war.
import { T, SOLID, EMPTY, BREAKABLE, CRACKED, F_SECRET, isSolidTile } from './tiles.js';

export const CHUNK = 16;            // tiles per render chunk

export class Level {
  constructor(data, biome) {
    Object.assign(this, data);
    this.biomeDef = biome;
    this.pxW = this.w * T; this.pxH = this.h * T;
    this.explored = new Uint8Array(this.w * this.h);
    this.blockers = [];             // dynamic solids (doors)
    this.chunkVersion = new Map();  // "cx,cy" -> counter, bumped when tiles change
    this.version = 0;
  }
  tile(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? SOLID : this.tiles[y * this.w + x]; }
  flag(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.flags[y * this.w + x]; }
  tileAtPx(px, py) { return this.tile(Math.floor(px / T), Math.floor(py / T)); }
  flagAtPx(px, py) { return this.flag(Math.floor(px / T), Math.floor(py / T)); }
  solidAtPx(px, py) { return isSolidTile(this.tileAtPx(px, py)); }
  roomIndexAtPx(px, py) {
    const x = Math.floor(px / T), y = Math.floor(py / T);
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? -1 : this.roomAt[y * this.w + x];
  }
  roomAtPx(px, py) { const i = this.roomIndexAtPx(px, py); return i >= 0 ? this.rooms[i] : null; }

  touch(x, y) {
    this.version++;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const k = `${Math.floor((x + ox) / CHUNK)},${Math.floor((y + oy) / CHUNK)}`;
      this.chunkVersion.set(k, (this.chunkVersion.get(k) || 0) + 1);
    }
  }
  setTile(x, y, t) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.tiles[y * this.w + x] = t;
    this.touch(x, y);
  }

  // Break a cracked wall (and the connected cracked cells); returns the cells removed.
  breakWall(x, y, kind = BREAKABLE) {
    const out = [];
    const stack = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop();
      if (this.tile(cx, cy) !== kind) continue;
      this.setTile(cx, cy, EMPTY);
      out.push({ x: cx, y: cy });
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    if (out.length) this.revealSecretFrom(out);
    return out;
  }

  // Flood the hidden pocket next to the opened cells and un-hide it.
  revealSecretFrom(cells) {
    const stack = [];
    for (const c of cells) stack.push([c.x + 1, c.y], [c.x - 1, c.y], [c.x, c.y + 1], [c.x, c.y - 1]);
    let n = 0;
    while (stack.length) {
      const [x, y] = stack.pop();
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
      const i = y * this.w + x;
      if (!(this.flags[i] & F_SECRET)) continue;
      this.flags[i] &= ~F_SECRET;
      n++;
      this.touch(x, y);
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    // closets are whole rooms: clear their secret state so the map shows them
    for (const r of this.rooms) if (r.secret) {
      const i = (r.y + 2) * this.w + r.x + 2;
      if (!(this.flags[i] & F_SECRET)) r.secret = false;
    }
    return n;
  }

  hiddenAtPx(px, py) { return !!(this.flagAtPx(px, py) & F_SECRET); }

  // Fog of war: reveal cells around a point, limited to the current room and doorways.
  reveal(px, py, radius = 11) {
    const cx = Math.floor(px / T), cy = Math.floor(py / T);
    const r2 = radius * radius;
    for (let y = cy - radius; y <= cy + radius; y++) for (let x = cx - radius; x <= cx + radius; x++) {
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy * 1.6 > r2) continue;
      const i = y * this.w + x;
      if (this.flags[i] & F_SECRET) continue;
      this.explored[i] = 1;
    }
    const room = this.roomAtPx(px, py);
    if (room && !room.visited) { room.visited = true; return room; }
    return null;
  }
}
