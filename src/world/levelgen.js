// Level generation, following the roguevania level kit (decoded from a shipped game):
//
//   1. script  - the biome script grows a room tree: entrance -> cross -> exits, combat rooms spread
//                along the spine, reward rooms inline 2/3 of the time and on a dead end 1/3, an
//                optional elite room, then teleporters so no room is more than 2 rooms from one
//                (struct.js).
//   2. stitch  - breadth first, every node gets a hand-authored template whose door matches a free
//                door of its parent; rooms may not overlap; -200 per reused template; a dead end
//                restarts the map (up to 2048 tries); the best of 5 maps (fewest repeats) is kept.
//   3. merge   - rooms are stamped into one grid with a 15-cell border, each random block applies
//                with 50%, unused doors are walled over, secret closets hang behind breakable walls.
//   4. fill    - enemies stand on platforms of 4+ cells within budgets per platform, room and
//                level, with tiers rising with depth (mobs.js); rewards come from the room markers.
//
// One seeded Park-Miller generator drives every choice, so a seed always rebuilds the same level.
// Pure data in, pure data out (no DOM), so it runs in Node for the validator.
import { ParkMiller } from '../core/util.js';
import { buildTree } from './struct.js';
import { dressLevel } from './decor.js';
import { planLoot } from './loot.js';
import { diffStep, exitsAt } from './world.js';
import { placeEnemies, ARCHETYPES } from './mobs.js';
import {
  T, EMPTY, SOLID, ONEWAY, LADDER, LADDER_TOP, SPIKE, BREAKABLE, CRACKED, ROLLGAP, INVISIBLE,
  isSolidTile, isOneWayTile, isLadderTile, F_BACK, F_SECRET, F_LIQUID, F_VINE, F_NOMOB, GLYPH_TILE,
} from './tiles.js';
import { ROOM_DEFS } from './templates.js';

const OPP = { L: 'R', R: 'L', U: 'D', D: 'U' };
// the rest stop's rooms (struct.js restTree)
export const REST_KINDS = new Set(['rest_entrance', 'rest_forge', 'rest_collector', 'rest_shop', 'rest_fountain', 'rest_exit']);
const DOOR_GLYPH = { '<': 'L', '>': 'R', A: 'U', V: 'D' };
export const DOOR_SIZE = 5;            // [m] the kit's standard opening: side doors 5 tall (80%), shafts 5 wide (72%)
export const MIN_LINK = 3, MAX_ROLL_GAP = 4;
// the ladder columns of a shaft that many cells wide: the middle one (or the middle two)
export const ladderCols = (size) => (size % 2 ? [size >> 1] : [size / 2 - 1, size / 2]);

// ------------------------------------------------------------------ templates
export function parseTemplate(def, flipped = false) {
  let rows = def.rows;
  if (flipped) {
    rows = rows.map((r) => r.split('').reverse().map((c) => (c === '<' ? '>' : c === '>' ? '<' : c)).join(''));
  }
  const h = rows.length, w = rows[0].length;
  for (const r of rows) if (r.length !== w) throw new Error(`template ${def.id}: ragged row "${r}" (${r.length} vs ${w})`);
  const tiles = new Uint8Array(w * h), flags = new Uint8Array(w * h);
  const markers = [], doors = [];
  const openAir = (c) => c === ',';
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = rows[y][x];
      const i = y * w + x;
      if (c === '+' || c === '-') {
        // random block cells: '+' is solid that may appear, '-' is solid that may vanish
        tiles[i] = c === '+' ? EMPTY : SOLID;
        if (!def.open) flags[i] |= F_BACK;
      } else if (c in GLYPH_TILE) {
        tiles[i] = GLYPH_TILE[c];
        if (c === '.' || c === '=' || c === 'H' || c === '^' || c === '~' || c === 'x' || c === 'r' || c === 'i') flags[i] |= F_BACK;
        if (c === '~') flags[i] |= F_LIQUID;
        if (c === 'x') flags[i] |= F_NOMOB;
        if ((c === '=' || c === 'H' || c === '^') && def.open) {
          // platforms/ladders/spikes outdoors take their backdrop from the neighbours
          const l = rows[y][x - 1], r = rows[y][x + 1];
          if (openAir(l) || openAir(r) || l === undefined || r === undefined) flags[i] &= ~F_BACK;
        }
      } else if (c in DOOR_GLYPH) {
        tiles[i] = EMPTY;
        if (!def.open) flags[i] |= F_BACK;
      } else {
        // marker on an empty cell; inherit the backdrop from the nearest plain neighbour
        tiles[i] = EMPTY;
        let back = !def.open;
        for (let d = 1; d < w; d++) {
          const l = rows[y][x - d], r = rows[y][x + d];
          if (l === '.' || r === '.') { back = true; break; }
          if (l === ',' || r === ',') { back = false; break; }
        }
        if (back) flags[i] |= F_BACK;
        markers.push({ g: c, x, y });
      }
    }
  }
  // links: contiguous runs on each border. Two links join only when their sizes match; a side link
  // anchors on its bottom cell (the one on the floor), a top or bottom link on its left cell.
  // kind [m]: 'enter' takes the room's parent, 'exit' its children, 'either' both. Set per side in
  // def.links ({ L: 'enter', R: 'exit' }, or 'L0' for the first door on a side); entrances only lead
  // out and exits only lead in.
  const kindOf = (dir, n) => {
    const side = flipped && (dir === 'L' || dir === 'R') ? OPP[dir] : dir, L = def.links || {};
    return L[side + n] || L[side] || (def.kind === 'entrance' ? 'exit' : def.kind === 'exit' ? 'enter' : 'either');
  };
  const run = (len, get, dir) => {
    let s = -1, n = 0;
    for (let k = 0; k <= len; k++) {
      const on = k < len && DOOR_GLYPH[get(k)] === dir;
      if (on && s < 0) s = k;
      if (!on && s >= 0) {
        if (k - s < MIN_LINK) throw new Error(`template ${def.id}: ${dir} link of size ${k - s} (at least ${MIN_LINK})`);
        doors.push({ dir, pos: s, size: k - s, kind: kindOf(dir, n++) });
        s = -1;
      }
    }
  };
  run(h, (k) => rows[k][0], 'L');
  run(h, (k) => rows[k][w - 1], 'R');
  run(w, (k) => rows[0][k], 'U');
  run(w, (k) => rows[h - 1][k], 'D');
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = rows[y][x];
    if (c in DOOR_GLYPH) {
      const ok = (c === '<' && x === 0) || (c === '>' && x === w - 1) || (c === 'A' && y === 0) || (c === 'V' && y === h - 1);
      if (!ok) throw new Error(`template ${def.id}: door glyph ${c} off the border at ${x},${y}`);
    }
  }
  // the loader's refusals [m]: no ladder on the top or bottom row; a 1-tall gap between solid cells
  // must be marked as a roll gap; a roll gap is 1 tall, in a wall, with air at both ends, short
  // enough for one roll
  const g = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? '#' : rows[y][x]);
  const hard = (c) => c === '#' || c === '%' || c === '_' || c === 'i' || c === '-';
  for (let x = 0; x < w; x++) if (rows[0][x] === 'H' || rows[h - 1][x] === 'H') throw new Error(`template ${def.id}: ladder on the ${rows[0][x] === 'H' ? 'top' : 'bottom'} row at column ${x}`);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const c = rows[y][x];
    if (c === 'r') {
      if (!hard(g(x, y - 1)) || !hard(g(x, y + 1))) throw new Error(`template ${def.id}: roll gap at ${x},${y} needs solid above and below`);
      if (g(x - 1, y) !== 'r' && g(x + 1, y) !== 'r' && (hard(g(x - 1, y)) || hard(g(x + 1, y)))) throw new Error(`template ${def.id}: roll gap at ${x},${y} is walled at an end`);
      if (g(x - 1, y) !== 'r') { let k = 0; while (g(x + k, y) === 'r') k++; if (k > MAX_ROLL_GAP) throw new Error(`template ${def.id}: roll gap at ${x},${y} is ${k} wide (one roll crosses ${MAX_ROLL_GAP})`); if (hard(g(x - 1, y)) || hard(g(x + k, y))) throw new Error(`template ${def.id}: roll gap at ${x},${y} is walled at an end`); }
    } else if (tiles[y * w + x] === EMPTY && !(c in DOOR_GLYPH) && hard(g(x, y - 1)) && hard(g(x, y + 1))) {
      throw new Error(`template ${def.id}: 1-tall gap at ${x},${y} (mark it 'r' if it is a roll gap)`);
    }
  }
  // random blocks: each 4-connected run of '+' (add) or '-' (del) cells is one block, applied with 50%
  const blocks = [];
  const seen = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const g = rows[y][x];
    if ((g !== '+' && g !== '-') || seen[y * w + x]) continue;
    const cells = [], st = [[x, y]];
    seen[y * w + x] = 1;
    while (st.length) {
      const [cx, cy] = st.pop();
      cells.push(cy * w + cx);
      for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[ny * w + nx] || rows[ny][nx] !== g) continue;
        seen[ny * w + nx] = 1; st.push([nx, ny]);
      }
    }
    blocks.push({ kind: g === '+' ? 'add' : 'del', cells });
  }
  return {
    id: def.id + (flipped ? '~' : ''), base: def.id, flipped, kind: def.kind, w, h, tiles, flags, markers, doors, blocks,
    outs: doors.filter((d) => d.kind !== 'enter').length,
    open: !!def.open, weight: def.weight ?? 1, generated: !!def.generated, biomes: def.biomes || null, gate: def.gate || null,
    outdoorOnly: !!def.outdoorOnly, bossOnly: !!def.bossOnly, rows,
  };
}

// The template with a chosen set of its random blocks applied (mask(i) -> true applies block i).
export function applyBlocks(t, mask) {
  if (!t.blocks.length) return t;
  const tiles = Uint8Array.from(t.tiles);
  t.blocks.forEach((b, bi) => {
    if (!mask(bi)) return;
    for (const i of b.cells) tiles[i] = b.kind === 'add' ? SOLID : EMPTY;
  });
  return { ...t, tiles };
}

let LIB = null;
export function templateLibrary() {
  if (LIB) return LIB;
  LIB = [];
  for (const def of ROOM_DEFS) {
    LIB.push(parseTemplate(def, false));
    if (!def.noFlip) LIB.push(parseTemplate(def, true));
  }
  return LIB;
}

// ------------------------------------------------------------------ layout (the stitcher)
// The kit's measured placer (reference/level-generation.md):
//   * the entrance gets a random template; then breadth first, every placed room tries the n-of-m
//     subsets of its free doors (plus each subset reversed, shuffled) for its n children
//   * a child takes a template of its kinds with a door on the opposite side, the doors line up, and
//     its rectangle (plus the sky an open room keeps above it) may not overlap anything placed
//   * candidates are scored -200 per earlier use of the template, minus a penalty for growing the map
//     past 90 cells; the best wins. When a later sibling then finds no room, the earlier siblings fall
//     back to their next-best candidates (up to ALTERNATIVES each; our addition, because big rooms crowd
//     each other) before the combination is given up and the next one tried; a room whose children fit
//     no combination fails the whole try, which restarts from the root
//   * up to 2048 tries per map; 5 maps from the same tree, and the one with the fewest repeated
//     templates wins
//   * [kit] biome folders on top of a shared pool: a template already used in an earlier biome of the
//     run costs CROSS_PENALTY (far less than a reuse inside the level). A shared template counts as
//     used once already, since every biome draws from the shared pool, so a biome's own rooms come
//     first; ctx.seen (template base -> uses in earlier biomes, see level.templates) adds the run's
//     real history. The entrance takes one of the biome's own entrances whenever one fits, so the
//     first screen of every biome is its own.
// Optional dead-end counts by room and children, for tuning a biome script: collectStats(true).
let STATS = null;
export function collectStats(on) { STATS = on ? {} : null; return STATS; }
export const MAX_TRIES = 2048, GENMAP_TRY = 5, BORDER = 15, ALTERNATIVES = 10;
const USE_PENALTY = 200, CROSS_PENALTY = 60, REPEAT_PENALTY = 25000, SPREAD = 90, SKY = 1000;
const CONSTRAINT = {
  All: () => true, NeverDown: (s) => s !== 'D', NeverUp: (s) => s !== 'U', NeverLeft: (s) => s !== 'L', NeverRight: (s) => s !== 'R',
  HorizontalOnly: (s) => s === 'L' || s === 'R', VerticalOnly: (s) => s === 'U' || s === 'D', HorizontalLevelDirOnly: (s) => s === 'R',
  RightOnly: (s) => s === 'R', LeftOnly: (s) => s === 'L', UpOnly: (s) => s === 'U', DownOnly: (s) => s === 'D',
};

function rectsHit(a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }

function doorWorld(room, d) {           // top-left cell of the door in level coordinates
  if (d.dir === 'L') return { x: room.x, y: room.y + d.pos };
  if (d.dir === 'R') return { x: room.x + room.w - 1, y: room.y + d.pos };
  if (d.dir === 'U') return { x: room.x + d.pos, y: room.y };
  return { x: room.x + d.pos, y: room.y + room.h - 1 };
}

// every n-of-m subset of the indices (a bitmask walk), plus each subset reversed
function exitCombos(idx, n) {
  const m = idx.length, out = [];
  if (n === 0) return [[]];
  if (n > m) return out;
  for (let v = 0; v < (1 << m); v++) {
    let bits = 0;
    for (let k = v; k; k &= k - 1) bits++;
    if (bits !== n) continue;
    const c = [];
    for (let i = 0; i < m; i++) if (v & (1 << i)) c.push(idx[i]);
    out.push(c);
    if (c.length >= 2) out.push(c.slice().reverse());
  }
  return out;
}

// The tree, flattened breadth first (the kit numbers nodes breadth first from the root), with what
// the placer needs to know about each node: which template kinds can play it and which side its
// parent may join it from.
function flattenTree(biome, s) {
  const main = s.mainPath(), outside = biome.outdoor ? s.outsidePath() : new Set();
  const sc = biome.script || {};
  const order = [], q = [s.root];
  while (q.length) { const n = q.shift(); order.push(n); q.push(...n.children); }
  const ix = new Map(order.map((n, i) => [n, i]));
  return order.map((n, i) => {
    const parent = n.parent ? ix.get(n.parent) : -1;
    const onMain = main.has(n), out = outside.has(n);
    let kinds;
    if (n.kinds) kinds = n.kinds;
    else if (n.type === 'combat' || n.type === 'cross' || n.type === 'teleport') kinds = out ? { span: 1 } : (onMain ? sc.kinds || sc.branchKinds : sc.branchKinds || sc.kinds);   // an outdoor biome's other exits run indoors
    else kinds = { [n.type]: 1 };
    let constraint = 'All';
    if (parent >= 0) {
      if (n.constraint) constraint = n.constraint;
      else if (biome.fixed || biome.rest) constraint = 'HorizontalOnly';
      else if (biome.outdoor && !out) constraint = outside.has(n.parent) ? 'DownOnly' : 'NeverUp';
      else constraint = onMain ? (sc.mainConstraint || 'All') : (sc.branchConstraint || 'All');
    }
    return {
      id: i, role: n.type, parent, children: n.children.map((c) => ix.get(c)), main: onMain || !!biome.fixed, outside: out,
      depth: n.depth(), exit: n.exit, gate: n.gate, kinds, constraint,
      flags: [...n.flags], data: n.data, sideOnly: n.sideOnly,
    };
  });
}

function poolFor(biome, node) {
  return templateLibrary().filter((t) => {
    if (!(t.kind in node.kinds)) return false;
    if (t.biomes && !t.biomes.includes(biome.id)) return false;
    if (t.bossOnly !== !!(biome.boss && node.role === 'entrance')) return false;
    if (t.open && !biome.outdoor) return false;
    if (t.outdoorOnly && !biome.outdoor) return false;
    if (biome.outdoor && (node.role === 'entrance' || (node.role === 'exit' && node.outside)) && !t.open) return false;
    if (t.open && !node.outside && node.role !== 'entrance') return false;
    if ((node.gate || null) !== t.gate) return false;
    // a room whose every way out can be barred (a trial arena)
    if (node.sideOnly && t.doors.some((d) => d.dir === 'U' || d.dir === 'D')) return false;
    return true;
  });
}

// Taste: among templates the reuse penalty treats alike, the biome's own and the heavier-weighted
// come first. Kept far below the reuse penalty so it never outweighs it.
function taste(t, node, rng) {
  const w = t.weight * (node.kinds[t.kind] || 1) * (t.biomes ? 2.4 : 1);
  return 4 * Math.pow(rng.next(), 1 / w);
}

// Uses of a template in earlier biomes of the run (see CROSS_PENALTY). seen: a Map or a plain object
// of template base -> uses, or a Set of bases.
function crossUses(t, seen) {
  let n = 0;
  if (seen instanceof Map) n = seen.get(t.base) || 0;
  else if (seen instanceof Set) n = seen.has(t.base) ? 1 : 0;
  else if (seen) n = seen[t.base] || 0;
  return t.biomes ? n : Math.max(1, n);
}

function tryMap(biome, nodes, pools, rng, seen) {
  const rooms = new Array(nodes.length).fill(null);
  const rects = [];                    // { x, y, w, h, node } rooms and the sky kept above open rooms
  const use = new Map();               // template base -> times used
  let arenas = 0;
  let box = null;
  const reserve = (r) => {
    const out = [{ x: r.x, y: r.y, w: r.w, h: r.h, node: r.node }];
    if (r.tpl.open) out.push({ x: r.x, y: r.y - SKY, w: r.w, h: SKY, node: r.node });
    return out;
  };
  const free = (r) => {
    for (const a of reserve(r)) for (const o of rects) {
      if (!rectsHit(a, o)) continue;
      // two open rooms may share sky
      if (a.h === SKY && o.h === SKY) continue;
      return false;
    }
    return true;
  };
  const put = (r) => {
    rooms[r.node] = r; rects.push(...reserve(r));
    use.set(r.tpl.base, (use.get(r.tpl.base) || 0) + 1);
    if (r.tpl.kind === 'arena') arenas++;
    box = box ? { x0: Math.min(box.x0, r.x), y0: Math.min(box.y0, r.y), x1: Math.max(box.x1, r.x + r.w), y1: Math.max(box.y1, r.y + r.h) }
      : { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
  };
  const undo = (id) => {
    const r = rooms[id];
    rooms[id] = null;
    for (let i = rects.length - 1; i >= 0; i--) if (rects[i].node === id) rects.splice(i, 1);
    use.set(r.tpl.base, use.get(r.tpl.base) - 1);
    if (r.tpl.kind === 'arena') arenas--;
    const P = rooms[nodes[id].parent];
    if (P) P.use[r.pdoor] = -1;
    // the box only ever grows within a try; a little slack after an undo is harmless
  };

  // root
  const root = nodes[0];
  const rootPool = pools[0].filter((t) => t.doors.filter((d) => d.kind !== 'enter').length >= root.children.length
    && root.children.every((c) => t.doors.some((d) => d.kind !== 'enter' && CONSTRAINT[nodes[c].constraint](d.dir))));
  if (!rootPool.length) return null;
  // the first screen of a biome is its own entrance whenever one fits
  const own = rootPool.filter((t) => t.biomes);
  const rt = rng.pick(own.length ? own : rootPool);
  put({ node: 0, tpl: rt, x: 0, y: 0, w: rt.w, h: rt.h, use: rt.doors.map(() => -1), entry: -1, pdoor: -1 });

  // every way a child can hang on the parent's door pdi, best first
  const candidatesFor = (cid, P, pdi) => {
    const node = nodes[cid], pd = P.tpl.doors[pdi];
    if (!CONSTRAINT[node.constraint](pd.dir)) return [];
    const want = OPP[pd.dir], pw = doorWorld(P, pd);
    const cands = [];
    for (const t of pools[cid]) {
      if (t.outs < node.children.length) continue;
      t.doors.forEach((cd, ci) => {
        // the child comes in through an enter (or either) link of the parent's link's size
        if (cd.dir !== want || cd.size !== pd.size || cd.kind === 'exit') return;
        if (t.outs - (cd.kind === 'either' ? 1 : 0) < node.children.length) return;
        let x, y;
        // side links line up on their bottom cells, top and bottom links on their left cells
        if (pd.dir === 'R') { x = P.x + P.w; y = pw.y + pd.size - 1 - (cd.pos + cd.size - 1); }
        else if (pd.dir === 'L') { x = P.x - t.w; y = pw.y + pd.size - 1 - (cd.pos + cd.size - 1); }
        else if (pd.dir === 'D') { x = pw.x - cd.pos; y = P.y + P.h; }
        else { x = pw.x - cd.pos; y = P.y - t.h; }
        const r = { node: cid, tpl: t, x, y, w: t.w, h: t.h };
        if (!free(r)) return;
        let score = -USE_PENALTY * ((use.get(t.base) || 0) + (t.kind === 'arena' ? arenas : 0)) - CROSS_PENALTY * crossUses(t, seen);
        if (rooms.filter(Boolean).length > 5) {
          const ex = Math.max(0, box.x0 - x, x + t.w - box.x1), ey = Math.max(0, box.y0 - y, y + t.h - box.y1);
          if (box.x1 - box.x0 + ex > SPREAD || box.y1 - box.y0 + ey > SPREAD) score -= Math.hypot(ex, ey) / 10;
        }
        score += taste(t, node, rng);
        cands.push({ r, ci, score });
      });
    }
    rng.shuffle(cands);
    cands.sort((a, b) => b.score - a.score);
    return cands;
  };
  const commit = (cid, P, pdi, c) => {
    const r = { ...c.r, use: c.r.tpl.doors.map(() => -1), entry: c.ci, pdoor: pdi };
    r.use[c.ci] = P.node;
    P.use[pdi] = cid;
    put(r);
  };
  // The children of one room, on one combination of its doors: each child takes its best candidate,
  // and when a later sibling then finds no room, the earlier ones fall back to their next best (up
  // to ALTERNATIVES each) before the combination is given up. Big rooms crowd each other; without
  // this one bad first pick throws the whole try away.
  const placeKids = (node, P, combo, k) => {
    if (k === node.children.length) return true;
    const cid = node.children[k], cs = candidatesFor(cid, P, combo[k]);
    for (let a = 0; a < Math.min(ALTERNATIVES, cs.length); a++) {
      commit(cid, P, combo[k], cs[a]);
      if (placeKids(node, P, combo, k + 1)) return true;
      undo(cid);
    }
    return false;
  };

  const q = [0];
  while (q.length) {
    const id = q.shift(), node = nodes[id], P = rooms[id];
    if (!node.children.length) continue;
    const freeDoors = P.tpl.doors.map((_, i) => i).filter((i) => P.use[i] === -1 && P.tpl.doors[i].kind !== 'enter');
    const combos = rng.shuffle(exitCombos(freeDoors, node.children.length));
    let ok = false;
    for (const combo of combos) if ((ok = placeKids(node, P, combo, 0))) break;
    if (!ok) {
      if (STATS) { const k = node.role + '>' + node.children.map((c) => nodes[c].role).join(','); STATS[k] = (STATS[k] || 0) + 1; }
      return null;
    }
    q.push(...node.children);
  }
  let rep = 0;
  for (const v of use.values()) rep = Math.max(rep, v);
  return { rooms, repeats: rep, score: -(rep - 1) * REPEAT_PENALTY };
}

// Best of GENMAP_TRY maps, each given up to MAX_TRIES tries. A map with no repeated template cannot
// be beaten, so the search stops there. seen: the run's earlier uses of each template (CROSS_PENALTY).
export function stitch(biome, nodes, rng, seen = null) {
  const pools = nodes.map((n) => poolFor(biome, n));
  let best = null, tries = 0, maps = 0;
  for (let m = 0; m < GENMAP_TRY; m++) {
    for (let t = 0; t < MAX_TRIES; t++) {
      tries++;
      const r = tryMap(biome, nodes, pools, rng, seen);
      if (!r) continue;
      maps++;
      if (!best || r.score > best.score) best = r;
      break;
    }
    if (best && best.repeats <= 1) break;
    if (!best) break;                    // 2048 dead ends in a row: this tree cannot be built
  }
  return best ? { ...best, tries, maps } : null;
}

// ------------------------------------------------------------------ compile
function compile(biome, nodes, rooms, rng, opts) {
  const live = rooms.filter(Boolean);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of live) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
  // the kit's 15-cell solid border on every side (secret closets hang into it)
  const mx = BORDER, myTop = BORDER, myBot = BORDER;
  const ox = mx - x0, oy = myTop - y0;
  for (const r of live) { r.x += ox; r.y += oy; }
  const W = x1 - x0 + mx * 2, H = y1 - y0 + myTop + myBot;
  const tiles = new Uint8Array(W * H).fill(SOLID);
  const flags = new Uint8Array(W * H);
  const roomAt = new Int16Array(W * H).fill(-1);
  const level = {
    biome: biome.id, w: W, h: H, tiles, flags, roomAt, rooms: [], markers: [], links: [], exits: [],
    playerStart: null, outdoor: !!biome.outdoor, seed: opts.seed,
  };
  const idx = (x, y) => y * W + x;

  // each random block applies with 50%: one random bitmask over the room's blocks
  const stamp = (r, ri) => {
    const mask = r.tpl.blocks.map(() => rng.chance(0.5));
    const t = applyBlocks(r.tpl, (bi) => mask[bi]);
    r.blocksOn = mask.filter(Boolean).length;
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
      const i = idx(r.x + x, r.y + y);
      tiles[i] = t.tiles[y * t.w + x]; flags[i] = t.flags[y * t.w + x]; roomAt[i] = ri;
    }
  };
  const sealDoor = (r, d) => {
    const p = doorWorld(r, d);
    for (let k = 0; k < d.size; k++) {
      const cx = p.x + (d.dir === 'U' || d.dir === 'D' ? k : 0), cy = p.y + (d.dir === 'L' || d.dir === 'R' ? k : 0);
      if (r.tpl.open && (d.dir === 'L' || d.dir === 'R')) continue;      // open sides stay open air
      tiles[idx(cx, cy)] = SOLID; flags[idx(cx, cy)] = 0;
    }
    if (d.dir === 'U') {
      // the ladder that served this door goes too
      for (const k of ladderCols(d.size)) for (let cy = p.y + 1; cy < r.y + r.h; cy++) {
        const i = idx(p.x + k, cy);
        if (tiles[i] === LADDER) tiles[i] = EMPTY; else break;
      }
    }
  };
  const openDoor = (r, d) => {
    const p = doorWorld(r, d);
    if (d.dir !== 'D' && d.dir !== 'U') return;
    const lad = ladderCols(d.size);
    for (let k = 0; k < d.size; k++) {
      const on = lad.includes(k);
      tiles[idx(p.x + k, p.y)] = d.dir === 'D' ? (on ? LADDER_TOP : ONEWAY) : (on ? LADDER : EMPTY);
      flags[idx(p.x + k, p.y)] |= F_BACK;
    }
  };

  // rooms
  const remap = new Map();
  live.forEach((r, ri) => {
    remap.set(r.node, ri);
    stamp(r, ri);
  });
  live.forEach((r, ri) => {
    const node = nodes[r.node];
    const usedDoors = [];
    r.tpl.doors.forEach((d, di) => {
      if (r.use[di] === -1) sealDoor(r, d);
      else { openDoor(r, d); usedDoors.push({ dir: d.dir, ...doorWorld(r, d), to: remap.get(r.use[di]) }); }
    });
    const room = {
      id: ri, tpl: r.tpl.id, base: r.tpl.base, kind: r.tpl.kind, role: node.role, main: node.main, depth: node.depth,
      x: r.x, y: r.y, w: r.w, h: r.h, open: r.tpl.open, doors: usedDoors, exit: node.exit ?? -1, gate: node.gate || null,
      secret: false, visited: false, flags: node.flags, data: node.data,
    };
    level.rooms.push(room);
    for (const m of r.tpl.markers) level.markers.push({ g: m.g, x: r.x + m.x, y: r.y + m.y, room: ri });
  });
  // links (one per parent/child pair), with the doorway rectangle for door props and the minimap
  live.forEach((r, ri) => {
    r.tpl.doors.forEach((d, di) => {
      const other = r.use[di];
      if (other === -1 || nodes[r.node].parent !== other) return;       // record from the child side only
      const p = doorWorld(r, d);
      level.links.push({ a: remap.get(other), b: ri, dir: OPP[d.dir], x: p.x, y: p.y, size: d.size, vertical: d.dir === 'U' || d.dir === 'D' });
    });
  });

  // secret closets behind unused side doors
  const closets = templateLibrary().filter((t) => t.kind === 'secret');
  let wantSecrets = biome.secrets ? rng.int(biome.secrets[0], biome.secrets[1]) : 0;
  const hosts = rng.shuffle(live.map((r, ri) => ({ r, ri })).filter(({ r }) => !r.tpl.open && !REST_KINDS.has(r.tpl.kind) && !['entrance', 'boss', 'secret', 'timed'].includes(r.tpl.kind)
    && !nodes[r.node].flags.includes('trial')));
  const occupied = live.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h, tpl: r.tpl }));
  for (const { r, ri } of hosts) {
    if (wantSecrets <= 0) break;
    for (let di = 0; di < r.tpl.doors.length && wantSecrets > 0; di++) {
      const d = r.tpl.doors[di];
      if (r.use[di] !== -1 || (d.dir !== 'L' && d.dir !== 'R')) continue;
      const opts2 = rng.shuffle(closets.filter((t) => t.doors[0].dir === OPP[d.dir] && t.doors[0].size === d.size));
      for (const t of opts2) {
        const cd = t.doors[0];
        const pw = doorWorld(r, d);
        const c = { x: d.dir === 'R' ? r.x + r.w : r.x - t.w, y: pw.y + d.size - 1 - (cd.pos + cd.size - 1), w: t.w, h: t.h, tpl: t };
        if (c.x < 2 || c.y < 2 || c.x + c.w > W - 2 || c.y + c.h > H - 2) continue;
        if (occupied.some((o) => rectsHit(c, o))) continue;
        // in outdoor levels closets must stay underground
        if (biome.outdoor && occupied.some((o) => o.tpl.open && c.x < o.x + o.w && c.x + c.w > o.x && c.y + c.h <= o.y)) continue;
        occupied.push(c);
        const si = level.rooms.length;
        for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
          const i = idx(c.x + x, c.y + y);
          tiles[i] = t.tiles[y * t.w + x]; flags[i] = t.flags[y * t.w + x] | F_SECRET; roomAt[i] = si;
        }
        // the doorway: the host side becomes a breakable wall, the closet side stays open
        for (let k = 0; k < d.size; k++) { const i = idx(pw.x, pw.y + k); tiles[i] = BREAKABLE; flags[i] = F_BACK; }
        level.rooms.push({ id: si, tpl: t.id, base: t.base, kind: 'secret', role: 'secret', main: false, depth: nodes[r.node].depth + 1,
          x: c.x, y: c.y, w: c.w, h: c.h, open: false, doors: [{ dir: OPP[d.dir], x: c.x + (d.dir === 'R' ? 0 : c.w - 1), y: pw.y, to: ri }], exit: -1, gate: null, secret: true, visited: false });
        level.rooms[ri].doors.push({ dir: d.dir, x: pw.x, y: pw.y, to: si, secret: true });
        for (const m of t.markers) level.markers.push({ g: m.g, x: c.x + m.x, y: c.y + m.y, room: si });
        r.use[di] = -2;
        wantSecrets--;
        break;
      }
    }
  }

  // outdoor: everything above the skyline is sky, everything else outside rooms is rock
  if (biome.outdoor) {
    const sky = new Int32Array(W).fill(-1);
    for (const r of live) if (r.tpl.open) for (let x = r.x; x < r.x + r.w; x++) sky[x] = sky[x] < 0 ? r.y : Math.min(sky[x], r.y);
    let last = -1;
    for (let x = 0; x < W; x++) { if (sky[x] >= 0) last = sky[x]; else if (last >= 0) sky[x] = last; }
    last = -1;
    for (let x = W - 1; x >= 0; x--) { if (sky[x] >= 0) last = sky[x]; else if (last >= 0) sky[x] = last; }
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) {
      const i = idx(x, y);
      if (roomAt[i] < 0 && y < sky[x]) { tiles[i] = EMPTY; flags[i] = 0; }
    }
    level.skyline = sky;
  }

  // ladders that end beside a floor become stand-on-able at the top
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = idx(x, y);
    if (tiles[i] !== LADDER || isLadderTile(tiles[i - W])) continue;
    if (isSolidTile(tiles[i - W])) continue;
    let a = x, b = x;
    while (tiles[idx(a - 1, y)] === LADDER) a--;
    while (tiles[idx(b + 1, y)] === LADDER) b++;
    const l = tiles[idx(a - 1, y)], r = tiles[idx(b + 1, y)];
    if (isSolidTile(l) || isSolidTile(r) || isOneWayTile(l) || isOneWayTile(r)) for (let k = a; k <= b; k++) tiles[idx(k, y)] = LADDER_TOP;
  }

  // pockets sealed behind breakable walls inside a template are secrets too
  markSealedPockets(level);
  return level;
}

function markSealedPockets(level) {
  const { w: W, h: H, tiles, flags, roomAt } = level;
  const seen = new Uint8Array(W * H);
  const stack = [];
  const push = (x, y) => { const i = y * W + x; if (x < 0 || y < 0 || x >= W || y >= H || seen[i] || isSolidTile(tiles[i])) return; seen[i] = 1; stack.push(i); };
  for (const r of level.rooms) if (!r.secret) for (const d of r.doors) if (!d.secret) push(d.x, d.y);
  if (level.playerStartCell) push(level.playerStartCell.x, level.playerStartCell.y);
  while (stack.length) {
    const i = stack.pop(); const x = i % W, y = (i / W) | 0;
    push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1);
  }
  for (let i = 0; i < W * H; i++) {
    if (roomAt[i] >= 0 && !seen[i] && !isSolidTile(tiles[i]) && !level.rooms[roomAt[i]].open && level.rooms.length > 1) flags[i] |= F_SECRET;
  }
}

// ------------------------------------------------------------------ populate
export function standableCell(level, x, y) {
  const t = level.tiles[y * level.w + x], up = level.tiles[(y - 1) * level.w + x], dn = level.tiles[(y + 1) * level.w + x];
  return !isSolidTile(t) && t !== SPIKE && !isSolidTile(up) && (isSolidTile(dn) || isOneWayTile(dn));
}

function populate(biome, level, rng, ctx) {
  const spawns = [];
  const byRoom = new Map();
  for (const m of level.markers) { if (!byRoom.has(m.room)) byRoom.set(m.room, []); byRoom.get(m.room).push(m); }
  const world = (m) => ({ x: (m.x + 0.5) * T, y: (m.y + 1) * T });
  const tier = biome.tier;
  // [m] difficulty steps add roster rows, enemy density and elites (world.js)
  const difficulty = ctx.difficulty || 0;
  const roster = (biome.roster || []).filter((r) => (r.minDifficulty || 0) <= difficulty && difficulty <= (r.maxDifficulty ?? 99));
  let enemyCount = 0;
  // [m] an elite shrine spawns a random active roster enemy that can be elite
  const shrineElite = () => {
    const can = roster.filter((r) => ARCHETYPES[r.type] && ARCHETYPES[r.type].elite);
    return can.length ? rng.pick(can).type : (biome.elite || (roster[0] && roster[0].type));
  };

  for (const room of level.rooms) {
    const ms = byRoom.get(room.id) || [];
    for (const m of ms) {
      const p = world(m);
      switch (m.g) {
        case 'P':
          level.playerStart = p; level.playerStartCell = { x: m.x, y: m.y };
          // he starts facing into his room, not the wall beside him
          p.facing = m.x + 0.5 < room.x + room.w / 2 ? 1 : -1;
          break;
        case 'X': level.exits.push({ ...p, index: room.exit, to: (biome.exits[room.exit] || biome.exits[0]).to, gate: room.gate, room: room.id, locked: !!biome.boss }); break;
        case '1': case '2': {
          const e = biome.exits[m.g === '1' ? 0 : 1];
          if (e) level.exits.push({ ...p, index: m.g === '1' ? 0 : 1, to: e.to, gate: e.gate || null, room: room.id, locked: false });
          break;
        }
        case 'T': spawns.push({ type: 'teleporter', ...p, room: room.id }); break;
        case 't': spawns.push({ type: 'torch', x: p.x, y: p.y - T * 0.5, room: room.id }); break;
        case 'k': spawns.push({ type: 'chain', x: p.x, y: p.y - T, room: room.id, len: rng.int(2, 5) }); break;
        case 'w': spawns.push({ type: 'window', ...p, room: room.id }); break;
        case 'c': spawns.push({ type: 'chest', ...p, room: room.id, level: 1 }); break;   // loot.js sets the level
        case 's': spawns.push({ type: 'scroll', ...p, room: room.id }); break;
        case 'C': spawns.push({ type: 'cursedChest', ...p, room: room.id, level: 1 }); break;
        case '$': spawns.push({ type: 'merchant', ...p, room: room.id }); break;
        case 'm': spawns.push({ type: 'shopItem', ...p, room: room.id, level: 1 }); break;
        // gold spots and hidden gems: loot.js sets what they hold from the level's gold budget
        case 'b': spawns.push({ type: 'brass', ...p, room: room.id, amount: 0 }); break;
        case 'j': spawns.push({ type: 'gem', ...p, room: room.id, amount: 0 }); break;
        // breakable props hold no gold: every coin comes out of the budget
        case 'o': spawns.push({ type: 'urn', ...p, room: room.id, loot: rng.weighted([{ v: 'none', w: 3 }, { v: 'food', w: 1.4 }]).v }); break;
        case 'F': spawns.push({ type: 'food', ...p, room: room.id }); break;
        case 'R': spawns.push({ type: 'root', ...p, room: room.id, cx: m.x, cy: m.y }); break;
        case 'N': spawns.push({ type: 'tuner', ...p, room: room.id }); break;
        case 'Q': spawns.push({ type: 'riteAltar', ...p, room: room.id }); break;
        case 'G': spawns.push({ type: 'forge', ...p, room: room.id }); break;
        case 'U': spawns.push({ type: 'fountain', ...p, room: room.id }); break;
        // a story room's lore stone, and the bars of a timed door (struct.js)
        case 'L': if (room.data && room.data.lore) spawns.push({ type: 'loreStone', ...p, room: room.id, lore: room.data.lore }); break;
        case 'D': if (room.role === 'timed') spawns.push({ type: 'timedDoor', x: p.x, y: p.y, room: room.id, minutes: room.data.minutes, rest: !!room.data.rest }); break;
        case 'B': spawns.push({ type: 'boss', ...p, room: room.id, boss: biome.boss }); break;
        case 'E': spawns.push({ type: 'enemy', ...p, room: room.id, enemy: shrineElite(), elite: true, tier: tier + 1 + Math.round((biome.script?.extraTiers || 0) * (room.depth || 0) / Math.max(1, ...level.rooms.map((r) => r.depth || 0))), guardian: biome.guardianSigil || null }); enemyCount++; break;
        default: break;
      }
    }
  }

  // --- enemies: the kit's platform budgets, over the combat rooms only (crosses, teleporter rooms,
  //     reward rooms and secret pockets get none; the elite and the boss come from their markers)
  if (roster.length) {
    const combat = level.rooms.filter((r) => r.role === 'combat');
    const sc = biome.script || {};
    // [m] combat rooms on the way in from the entrance, for rows gated by minCombatBefore
    const combatBefore = new Map(), start = level.rooms.find((r) => r.role === 'entrance') || level.rooms[0];
    const seen = new Set([start.id]), q = [[start, 0]];
    while (q.length) {
      const [r, n] = q.shift();
      combatBefore.set(r, n);
      const m = n + (r.role === 'combat' ? 1 : 0);
      for (const d of r.doors) if (!d.secret && !seen.has(d.to)) { seen.add(d.to); q.push([level.rooms[d.to], m]); }
    }
    const placed = placeEnemies(level, combat, rng, {
      roster, density: (sc.density ?? 1) + diffStep('extraDensity', difficulty), tier, extraTiers: sc.extraTiers ?? 0, // an elite room or a wandering elite, rarely both
      eliteWander: level.rooms.some((r) => r.role === 'elite') ? 0 : (sc.eliteWander ?? 0), extraElites: diffStep('extraElites', difficulty),
      minTotal: biome.boss || biome.rest ? 0 : sc.minEnemies || 0, combatBefore,
    });
    // no fight within 12 cells of a shop's wares or its keeper: the buy prompt never comes up mid-fight
    const shops = spawns.filter((q) => q.type === 'merchant' || q.type === 'shopItem');
    placed.mobs = placed.mobs.filter((m) => !shops.some((q) => Math.hypot(q.x - m.x, q.y - m.y) < 12 * T));
    for (const m of placed.mobs) {
      spawns.push({ type: 'enemy', x: m.x, y: m.y, room: m.room, enemy: m.enemy, elite: m.elite, tier: m.tier, air: !!m.air, ceiling: !!m.ceiling });
      enemyCount++;
    }
    for (const r of combat) r.enemies = placed.mobs.filter((m) => m.room === r.id).length;
    level.enemyBudget = placed.budget; level.enemyTotal = placed.total; level.platforms = placed.platforms;
    level.enemyRooms = combat.map((r) => ({ id: r.id, max: placed.roomMax.get(r) ?? 0, used: placed.roomUsed.get(r) ?? 0 }));
  }

  // --- teleporters: the script put a teleporter room within 2 rooms of every room; a cross that
  //     became one keeps its shape and gets the statue on a clear stretch of floor
  for (const room of level.rooms) {
    if (room.role !== 'teleport') continue;
    const spot = findFloorSpot(level, room, rng, spawns) || findFloorSpot(level, room, rng, spawns, true);
    if (!spot) throw new Error(`no floor for a teleporter in ${room.base}`);
    spawns.push({ type: 'teleporter', x: (spot.x + 0.5) * T, y: (spot.y + 1) * T, room: room.id });
  }
  // a story room drawn without a stone (an outdoor span) gets one on a clear stretch of floor
  for (const room of level.rooms) {
    if (room.role !== 'story' || spawns.some((q) => q.type === 'loreStone' && q.room === room.id)) continue;
    const spot = findFloorSpot(level, room, rng, spawns) || findFloorSpot(level, room, rng, spawns, true);
    if (spot) spawns.push({ type: 'loreStone', x: (spot.x + 0.5) * T, y: (spot.y + 1) * T, room: room.id, lore: room.data.lore });
  }
  // [m] the timed treasure is the kit's multi-chest: a second chest beside the one its template holds
  for (const room of level.rooms) {
    if (!(room.flags || []).includes('timed')) continue;
    const spot = findFloorSpot(level, room, rng, spawns) || findFloorSpot(level, room, rng, spawns, true);
    if (spot) spawns.push({ type: 'chest', x: (spot.x + 0.5) * T, y: (spot.y + 1) * T, room: room.id, level: 1 });
  }
  // doors in indoor side links: bars on every link of a trial arena (they drop while its enemies
  // live), a toll door on the link into a hidden toll branch, otherwise a plain door with the
  // biome's chance
  for (const l of level.links) {
    if (l.vertical) continue;
    const A = level.rooms[l.a], B = level.rooms[l.b];
    // the seam between the two rooms
    const seamX = (l.dir === 'R' ? l.x : l.x + 1) * T, y = (l.y + l.size) * T;
    const trial = [A, B].find((r) => (r.flags || []).includes('trial'));
    if (trial) { spawns.push({ type: 'trialGate', x: seamX, y, room: trial.id, roomA: trial === A ? l.b : l.a }); continue; }
    if (B.data && B.data.toll !== undefined) { spawns.push({ type: 'tollDoor', x: seamX, y, room: l.b, roomA: l.a, toll: B.data.toll }); continue; }
    if (A.open || B.open || REST_KINDS.has(A.kind) || REST_KINDS.has(B.kind) || A.kind === 'timed' || B.kind === 'timed') continue;
    const bossDoor = B.kind === 'boss' || A.kind === 'boss';
    if (!bossDoor && !rng.chance(biome.doorChance ?? 0.45)) continue;
    spawns.push({ type: bossDoor ? 'bossDoor' : 'door', x: seamX, y, room: l.b, roomA: l.a });
  }
  level.spawns = spawns;
  level.enemyCount = enemyCount;
}

// A flat, clear stretch of floor away from other fixtures.
export function findFloorSpot(level, room, rng, spawns = [], relaxed = false) {
  const cands = [];
  const m = relaxed ? 1 : 3;
  for (let y = room.y + 2; y < room.y + room.h - 1; y++) for (let x = room.x + m; x < room.x + room.w - m; x++) {
    if (!standableCell(level, x, y) || !standableCell(level, x - 1, y) || !standableCell(level, x + 1, y)) continue;
    const dn = level.tiles[(y + 1) * level.w + x];
    if (!isSolidTile(dn) || dn === CRACKED || dn === BREAKABLE) continue;     // never on a floor the Breaker can open
    if (level.tiles[(y - 2) * level.w + x] !== EMPTY || isLadderTile(level.tiles[y * level.w + x])) continue;
    if (level.flags[y * level.w + x] & (F_LIQUID | F_SECRET)) continue;
    const wx = (x + 0.5) * T, wy = (y + 1) * T;
    if (spawns.some((s) => s.room === room.id && Math.abs(s.x - wx) < T * 2.2 && Math.abs(s.y - wy) < T * 2)) continue;
    cands.push({ x, y });
  }
  return cands.length ? rng.pick(cands) : null;
}

// ------------------------------------------------------------------ entry point
export function generateLevel(biome, seed, ctx = {}) {
  let lastErr = 'no layout';
  // the kit regenerates a level with a new seed when no map can be made, up to 2 times; a few more
  // here, because a game must always get its level
  for (let attempt = 0; attempt < 6; attempt++) {
    const rng = new ParkMiller((seed + attempt * 7919) >>> 0);
    const difficulty = ctx.difficulty || 0;
    const tree = buildTree(biome, rng, difficulty, { restMinutes: ctx.restMinutes });
    const nodes = flattenTree(biome, tree);
    const map = stitch(biome, nodes, rng, ctx.seen);
    if (!map) { lastErr = `no map after ${MAX_TRIES} tries`; continue; }
    let level;
    try {
      level = compile(biome, nodes, map.rooms, rng, { seed });
      populate(biome, level, rng, ctx);
    } catch (e) { lastErr = e.message; continue; }
    if (!level.playerStart) { lastErr = 'no player start'; continue; }
    if (level.exits.length < exitsAt(biome, difficulty).length && !biome.boss && !biome.rest) { lastErr = 'missing exit'; continue; }
    planLoot(level, biome, seed + attempt * 7919, { found: ctx.found, altarMisses: ctx.altarMisses, difficulty, floorSpot: findFloorSpot, restDepth: ctx.restDepth });
    level.difficulty = difficulty;
    applySigils(level, ctx.sigils || {});
    dressLevel(level, biome, seed + attempt * 7919);
    level.attempts = attempt + 1;
    level.tries = map.tries;
    level.maps = map.maps;
    level.repeats = map.repeats;
    level.nodeCount = nodes.length;
    // the templates this level used (base -> rooms), for the run's history (ctx.seen of later biomes)
    level.templates = {};
    for (const r of level.rooms) if (r.base) level.templates[r.base] = (level.templates[r.base] || 0) + 1;
    return level;
  }
  throw new Error(`generateLevel(${biome.id}, ${seed}): ${lastErr}`);
}

// Permanent traversal sigils change the level when it is built.
export function applySigils(level, sigils) {
  if (sigils.rootcall) {
    for (const s of level.spawns) {
      if (s.type !== 'root' || s.grown) continue;
      growVine(level, s);
    }
  }
}
export function growVine(level, s) {
  let y = s.cy;
  const W = level.w;
  while (y > 0 && !isSolidTile(level.tiles[y * W + s.cx])) {
    const i = y * W + s.cx;
    if (level.tiles[i] === EMPTY) { level.tiles[i] = LADDER; level.flags[i] |= F_VINE; }
    y--;
  }
  s.grown = true;
}

export function levelToAscii(level) {
  const G = { [EMPTY]: ' ', [SOLID]: '#', [ONEWAY]: '=', [LADDER]: 'H', [LADDER_TOP]: 'T', [SPIKE]: '^', [BREAKABLE]: '%', [CRACKED]: '_', [ROLLGAP]: 'r', [INVISIBLE]: 'i' };
  const rows = [];
  for (let y = 0; y < level.h; y++) {
    let s = '';
    for (let x = 0; x < level.w; x++) {
      const i = y * level.w + x;
      let c = G[level.tiles[i]];
      if (c === ' ' && (level.flags[i] & F_LIQUID)) c = '~';
      else if (c === ' ' && (level.flags[i] & F_BACK)) c = '.';
      s += c;
    }
    rows.push(s);
  }
  return rows.join('\n');
}
