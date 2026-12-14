// Level generation: a hybrid of hand-made rooms and a per-biome graph script.
//
//   1. graph   - the biome blueprint grows a tree: entrance -> spine -> exit, then extra exits,
//                reward branches and filler combat rooms. Link rules (which way a child may
//                attach) give each biome its shape.
//   2. layout  - every node is matched to a hand-authored template whose doors fit, placed so
//                the doors line up, with backtracking on overlap. Nothing is carved at random.
//   3. compile - rooms are stamped into one tile grid, used doors become connectors, unused
//                doors are sealed, secret closets are hung behind breakable walls.
//   4. populate- enemies come from a budget per combat room, rewards from fixed quotas.
//
// Pure data in, pure data out (no DOM), so it runs in Node for the validator.
import { RNG } from '../core/util.js';
import {
  T, EMPTY, SOLID, ONEWAY, LADDER, LADDER_TOP, SPIKE, BREAKABLE, CRACKED,
  isSolidTile, isOneWayTile, isLadderTile, F_BACK, F_SECRET, F_LIQUID, F_VINE, GLYPH_TILE,
} from './tiles.js';
import { ROOM_DEFS } from './templates.js';

const OPP = { L: 'R', R: 'L', U: 'D', D: 'U' };
const DOOR_GLYPH = { '<': 'L', '>': 'R', A: 'U', V: 'D' };
export const DOOR_SIZE = 4;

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
      if (c in GLYPH_TILE) {
        tiles[i] = GLYPH_TILE[c];
        if (c === '.' || c === '=' || c === 'H' || c === '^' || c === '~') flags[i] |= F_BACK;
        if (c === '~') flags[i] |= F_LIQUID;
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
  // doors: contiguous runs on each border
  const run = (len, get, dir) => {
    let s = -1;
    for (let k = 0; k <= len; k++) {
      const on = k < len && DOOR_GLYPH[get(k)] === dir;
      if (on && s < 0) s = k;
      if (!on && s >= 0) {
        if (k - s !== DOOR_SIZE) throw new Error(`template ${def.id}: ${dir} door of size ${k - s} (must be ${DOOR_SIZE})`);
        doors.push({ dir, pos: s });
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
  return {
    id: def.id + (flipped ? '~' : ''), base: def.id, flipped, kind: def.kind, w, h, tiles, flags, markers, doors,
    open: !!def.open, weight: def.weight ?? 1, biomes: def.biomes || null, gate: def.gate || null,
    outdoorOnly: !!def.outdoorOnly, bossOnly: !!def.bossOnly, rows,
  };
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

function poolFor(biome, node) {
  const lib = templateLibrary();
  return lib.filter((t) => {
    if (!node.kinds.includes(t.kind)) return false;
    if (t.biomes && !t.biomes.includes(biome.id)) return false;
    if (t.bossOnly !== !!(biome.boss && node.role === 'entrance')) return false;
    if (t.open && !biome.outdoor) return false;
    if (t.outdoorOnly && !biome.outdoor) return false;
    if (biome.outdoor && (node.role === 'entrance' || (node.role === 'exit' && node.main)) && !t.open) return false;
    if ((node.gate || null) !== t.gate) return false;
    return true;
  });
}

// ------------------------------------------------------------------ graph
function buildGraph(biome, rng) {
  const nodes = [];
  const add = (role, kinds, parent, extra = {}) => {
    const n = { id: nodes.length, role, kinds, parent: parent ? parent.id : -1, children: [], main: false, depth: parent ? parent.depth + 1 : 0, link: null, ...extra };
    nodes.push(n);
    if (parent) parent.children.push(n.id);
    return n;
  };
  if (biome.fixed) {                    // boss levels and the rest area: a fixed handful of rooms
    let prev = null;
    for (const step of biome.fixed) prev = add(step.role, step.kinds, prev, { main: true, link: step.link || { R: 1 } });
    return nodes;
  }
  const sp = biome.spine;
  const pickKind = (prevKind, i, n) => {
    const opts = Object.entries(sp.kinds).map(([k, w]) => ({ k, w: (k === prevKind && k !== 'hall' && k !== 'span') ? w * 0.25 : w }));
    return rng.weighted(opts).k;
  };
  // --- phase 1: the spine
  const entrance = add('entrance', ['entrance'], null, { main: true });
  const len = rng.int(sp.len[0], sp.len[1]);
  let prev = entrance, prevKind = '';
  const spine = [entrance];
  let arenaUsed = false;
  for (let i = 0; i < len; i++) {
    let k = pickKind(prevKind, i, len);
    if (k === 'arena' && (arenaUsed || i < 2)) k = sp.kinds.span ? 'span' : 'hall';
    if (k === 'arena') arenaUsed = true;
    prevKind = k;
    prev = add('path', [k], prev, { main: true, link: sp.link });
    spine.push(prev);
  }
  const exit0 = biome.exits[0];
  const exitNode = add('exit', ['exit'], prev, { main: true, link: sp.exitLink || sp.link, exit: 0, gate: exit0.gate || null });
  // --- phase 2: branches (extra exits first, then rewards, then filler)
  const br = biome.branch;
  const load = new Map();             // branches already hanging off a spine node
  const attachPoint = (zone) => {
    // zone: [from,to] fractions along the spine. Prefer nodes with no branch yet.
    const a = Math.max(1, Math.floor(zone[0] * (spine.length - 1))), b = Math.max(a, Math.round(zone[1] * (spine.length - 1)));
    const cand = [];
    for (let i = a; i <= b && i < spine.length; i++) cand.push(spine[i]);
    return rng.weighted(cand, (n) => 1 / (1 + 4 * (load.get(n.id) || 0)));
  };
  const grow = (from, pathLen, endRole, endKinds, extra = {}) => {
    load.set(from.id, (load.get(from.id) || 0) + 1);
    let p = from;
    for (let i = 0; i < pathLen; i++) {
      const k = rng.weighted(Object.entries(br.kinds).map(([k2, w]) => ({ k: k2, w }))).k;
      p = add('path', [k], p, { link: i === 0 ? (br.firstLink || br.link) : br.link });
    }
    return add(endRole, endKinds, p, { link: pathLen === 0 ? (br.firstLink || br.link) : br.link, ...extra });
  };
  for (let e = 1; e < biome.exits.length; e++) {
    const ex = biome.exits[e];
    grow(attachPoint(ex.zone || [0.4, 0.9]), rng.int(ex.path[0], ex.path[1]), 'exit', ['exit'], { exit: e, gate: ex.gate || null });
  }
  for (const b of biome.rewards) {
    const count = Array.isArray(b.count) ? rng.int(b.count[0], b.count[1]) : (b.count ?? 1);
    for (let c = 0; c < count; c++) {
      if (b.chance !== undefined && !rng.chance(b.chance)) continue;
      grow(attachPoint(b.zone || [0.1, 1]), rng.int(b.path[0], b.path[1]), b.role, [b.role], { optional: !!b.optional });
    }
  }
  return nodes;
}

// ------------------------------------------------------------------ layout
function rectsHit(a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }

function doorWorld(room, d) {           // top-left cell of the door in level coordinates
  if (d.dir === 'L') return { x: room.x, y: room.y + d.pos };
  if (d.dir === 'R') return { x: room.x + room.w - 1, y: room.y + d.pos };
  if (d.dir === 'U') return { x: room.x + d.pos, y: room.y };
  return { x: room.x + d.pos, y: room.y + room.h - 1 };
}

// Can the free doors serve every child of this node (each child needs its own door in a
// direction its link rule allows)?
function canServe(freeDirs, childLinks) {
  if (childLinks.length === 0) return true;
  const used = new Array(freeDirs.length).fill(false);
  const order = childLinks.slice().sort((a, b) => Object.keys(a).length - Object.keys(b).length);
  const rec = (i) => {
    if (i === order.length) return true;
    for (let d = 0; d < freeDirs.length; d++) {
      if (used[d] || !(order[i][freeDirs[d]] > 0)) continue;
      used[d] = true;
      if (rec(i + 1)) return true;
      used[d] = false;
    }
    return false;
  };
  return rec(0);
}

function tryLayout(biome, nodes, rng) {
  const rooms = new Array(nodes.length).fill(null);
  const placed = [];
  const useCount = new Map();
  let budget = 6000;

  const fits = (r) => {
    for (const o of placed) {
      if (rectsHit(r, o)) return false;
      // never stack a room on top of an open-air room: it would roof over the sky
      const overlapX = r.x < o.x + o.w && r.x + r.w > o.x;
      if (overlapX && ((o.tpl.open && r.y + r.h <= o.y) || (r.tpl.open && o.y + o.h <= r.y))) return false;
    }
    return true;
  };

  const candidatesFor = (node) => {
    const pool = poolFor(biome, node);
    const childLinks = node.children.map((c) => nodes[c].link);
    const out = [];
    if (node.parent < 0) {
      for (const t of pool) {
        if (!canServe(t.doors.map((d) => d.dir), childLinks)) continue;
        out.push({ t, x: 0, y: 0, entry: -1, pdoor: -1, w: t.weight });
      }
      return out;
    }
    const P = rooms[node.parent];
    // doors the parent must keep for its other, not yet placed, children
    const siblings = nodes[node.parent].children.filter((c) => c !== node.id && !rooms[c]).map((c) => nodes[c].link);
    P.tpl.doors.forEach((pd, pi) => {
      if (P.use[pi] !== -1) return;
      const wDir = node.link[pd.dir] || 0;
      if (wDir <= 0) return;
      const freeAfter = P.tpl.doors.filter((_, k) => k !== pi && P.use[k] === -1).map((d) => d.dir);
      if (!canServe(freeAfter, siblings)) return;
      const pw = doorWorld(P, pd);
      for (const t of pool) {
        t.doors.forEach((cd, ci) => {
          if (cd.dir !== OPP[pd.dir]) return;
          const free = t.doors.filter((_, k) => k !== ci).map((d) => d.dir);
          if (!canServe(free, childLinks)) return;
          let x, y;
          if (pd.dir === 'R') { x = P.x + P.w; y = pw.y - cd.pos; }
          else if (pd.dir === 'L') { x = P.x - t.w; y = pw.y - cd.pos; }
          else if (pd.dir === 'D') { x = pw.x - cd.pos; y = P.y + P.h; }
          else { x = pw.x - cd.pos; y = P.y - t.h; }
          const seen = useCount.get(t.base) || 0;
          // dead ends want few spare doors; junctions want exactly enough
          const spare = t.doors.length - 1 - node.children.length;
          const w = t.weight * (t.biomes ? 2.4 : 1) * wDir / (1 + 2.5 * seen) / (1 + 0.35 * spare);
          out.push({ t, x, y, entry: ci, pdoor: pi, w });
        });
      }
    });
    return out;
  };

  // spine first (so it gets the preferred directions), then branches
  const order = [];
  const visit = (id) => {
    order.push(id);
    const kids = nodes[id].children.slice().sort((a, b) => (nodes[b].main ? 1 : 0) - (nodes[a].main ? 1 : 0));
    for (const k of kids) if (nodes[k].main) visit(k);
  };
  visit(0);
  const branchRoots = [];
  for (const n of nodes) if (!n.main) branchRoots.push(n.id);
  // branch nodes in creation order already have parents before children
  for (const id of branchRoots) order.push(id);

  const place = (oi) => {
    if (oi === order.length) return true;
    const node = nodes[order[oi]];
    const cands = candidatesFor(node);
    // weighted order without replacement
    const tries = Math.min(cands.length, node.main ? 10 : 14);
    for (let k = 0; k < tries; k++) {
      if (--budget < 0) return false;
      const c = rng.weighted(cands);
      if (!c || c.w <= 0) break;
      c.w = 0;
      const r = { node: node.id, tpl: c.t, x: c.x, y: c.y, w: c.t.w, h: c.t.h, use: c.t.doors.map(() => -1) };
      if (!fits(r)) continue;
      rooms[node.id] = r; placed.push(r);
      useCount.set(c.t.base, (useCount.get(c.t.base) || 0) + 1);
      if (c.entry >= 0) { r.use[c.entry] = node.parent; rooms[node.parent].use[c.pdoor] = node.id; }
      if (place(oi + 1)) return true;
      // undo
      placed.pop(); rooms[node.id] = null;
      useCount.set(c.t.base, useCount.get(c.t.base) - 1);
      if (c.entry >= 0) rooms[node.parent].use[c.pdoor] = -1;
    }
    // optional branch ends may simply be dropped
    if (node.optional && node.children.length === 0) { node.dropped = true; return place(oi + 1); }
    return false;
  };
  if (!place(0)) return null;
  return rooms;
}

// ------------------------------------------------------------------ compile
function compile(biome, nodes, rooms, rng, opts) {
  const live = rooms.filter(Boolean);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of live) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
  const mx = 14, myTop = biome.outdoor ? 16 : 9, myBot = 9;
  // room for secret closets hung on the outside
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

  const stamp = (r, ri) => {
    const t = r.tpl;
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
      const i = idx(r.x + x, r.y + y);
      tiles[i] = t.tiles[y * t.w + x]; flags[i] = t.flags[y * t.w + x]; roomAt[i] = ri;
    }
  };
  const sealDoor = (r, d) => {
    const p = doorWorld(r, d);
    for (let k = 0; k < DOOR_SIZE; k++) {
      const cx = p.x + (d.dir === 'U' || d.dir === 'D' ? k : 0), cy = p.y + (d.dir === 'L' || d.dir === 'R' ? k : 0);
      if (r.tpl.open && (d.dir === 'L' || d.dir === 'R')) continue;      // open sides stay open air
      tiles[idx(cx, cy)] = SOLID; flags[idx(cx, cy)] = 0;
    }
    if (d.dir === 'U') {
      // the ladder that served this door goes too
      for (let k = 1; k <= 2; k++) for (let cy = p.y + 1; cy < r.y + r.h; cy++) {
        const i = idx(p.x + k, cy);
        if (tiles[i] === LADDER) tiles[i] = EMPTY; else break;
      }
    }
  };
  const openDoor = (r, d) => {
    const p = doorWorld(r, d);
    if (d.dir === 'D') {
      const row = [ONEWAY, LADDER_TOP, LADDER_TOP, ONEWAY];
      for (let k = 0; k < 4; k++) { tiles[idx(p.x + k, p.y)] = row[k]; flags[idx(p.x + k, p.y)] |= F_BACK; }
    } else if (d.dir === 'U') {
      const row = [EMPTY, LADDER, LADDER, EMPTY];
      for (let k = 0; k < 4; k++) { tiles[idx(p.x + k, p.y)] = row[k]; flags[idx(p.x + k, p.y)] |= F_BACK; }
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
      secret: false, visited: false,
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
      level.links.push({ a: remap.get(other), b: ri, dir: OPP[d.dir], x: p.x, y: p.y, vertical: d.dir === 'U' || d.dir === 'D' });
    });
  });

  // secret closets behind unused side doors
  const closets = templateLibrary().filter((t) => t.kind === 'secret');
  let wantSecrets = biome.secrets ? rng.int(biome.secrets[0], biome.secrets[1]) : 0;
  const hosts = rng.shuffle(live.map((r, ri) => ({ r, ri })).filter(({ r }) => !r.tpl.open && !['entrance', 'lull', 'boss', 'secret'].includes(r.tpl.kind)));
  const occupied = live.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h, tpl: r.tpl }));
  for (const { r, ri } of hosts) {
    if (wantSecrets <= 0) break;
    for (let di = 0; di < r.tpl.doors.length && wantSecrets > 0; di++) {
      const d = r.tpl.doors[di];
      if (r.use[di] !== -1 || (d.dir !== 'L' && d.dir !== 'R')) continue;
      const opts2 = rng.shuffle(closets.filter((t) => t.doors[0].dir === OPP[d.dir]));
      for (const t of opts2) {
        const cd = t.doors[0];
        const pw = doorWorld(r, d);
        const c = { x: d.dir === 'R' ? r.x + r.w : r.x - t.w, y: pw.y - cd.pos, w: t.w, h: t.h, tpl: t };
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
        for (let k = 0; k < DOOR_SIZE; k++) { const i = idx(pw.x, pw.y + k); tiles[i] = BREAKABLE; flags[i] = F_BACK; }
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
  const roster = biome.roster || [];
  const rosterFor = (glyph) => roster.filter((e) => e.spots.includes(glyph));
  let enemyCount = 0;

  for (const room of level.rooms) {
    const ms = byRoom.get(room.id) || [];
    for (const m of ms) {
      const p = world(m);
      switch (m.g) {
        case 'P': level.playerStart = p; level.playerStartCell = { x: m.x, y: m.y }; break;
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
        case 'c': spawns.push({ type: 'chest', ...p, room: room.id, level: tier + 1 }); break;
        case 's': spawns.push({ type: 'scroll', ...p, room: room.id }); break;
        case 'C': spawns.push({ type: 'cursedChest', ...p, room: room.id, level: tier + 1 }); break;
        case '$': spawns.push({ type: 'merchant', ...p, room: room.id }); break;
        case 'm': spawns.push({ type: 'shopItem', ...p, room: room.id, level: tier }); break;
        case 'b': spawns.push({ type: 'brass', ...p, room: room.id, amount: rng.int(8, 16) * tier }); break;
        case 'j': spawns.push({ type: 'gem', ...p, room: room.id, amount: rng.int(40, 70) * tier }); break;
        case 'o': spawns.push({ type: 'urn', ...p, room: room.id, loot: rng.weighted([{ v: 'none', w: 3 }, { v: 'brass', w: 4 }, { v: 'food', w: 1.4 }]).v }); break;
        case 'F': spawns.push({ type: 'food', ...p, room: room.id }); break;
        case 'r': spawns.push({ type: 'root', ...p, room: room.id, cx: m.x, cy: m.y }); break;
        case 'N': spawns.push({ type: 'tuner', ...p, room: room.id }); break;
        case 'Q': spawns.push({ type: 'riteAltar', ...p, room: room.id }); break;
        case 'G': spawns.push({ type: 'forge', ...p, room: room.id }); break;
        case 'U': spawns.push({ type: 'fountain', ...p, room: room.id }); break;
        case 'B': spawns.push({ type: 'boss', ...p, room: room.id, boss: biome.boss }); break;
        case 'E': spawns.push({ type: 'enemy', ...p, room: room.id, enemy: biome.elite || (roster[0] && roster[0].type), elite: true, tier, guardian: biome.guardianSigil || null }); enemyCount++; break;
        default: break;
      }
    }
    // --- enemies: a budget per combat room, spent on the designer's marked spots
    const combat = ['hall', 'shaft', 'arena', 'span', 'vault'].includes(room.kind);
    if (!combat || !roster.length) continue;
    const spots = rng.shuffle(ms.filter((m) => 'eahfgi'.includes(m.g)));
    if (!spots.length) continue;
    let floor = 0;
    for (let x = room.x + 1; x < room.x + room.w - 1; x++) for (let y = room.y + 1; y < room.y + room.h - 1; y++) if (standableCell(level, x, y)) floor++;
    let budget = (floor / biome.tilesPerEnemy) * rng.float(0.8, 1.2);
    if (room.depth <= 1) budget = Math.min(budget, 2);
    if (room.kind === 'vault') budget = Math.min(budget, 2);
    const caps = {};
    let placedHere = 0;
    for (const m of spots) {
      if (budget < 0.5) break;
      // what else could live here? The marker is the designer's wish; the geometry around it
      // says which other kinds of enemy would also work on this spot.
      const extra = spotClasses(level, m);
      const opts = [];
      for (const e of roster) {
        if ((caps[e.type] || 0) >= (e.maxPerRoom ?? 3) || (room.depth <= 1 && e.late)) continue;
        if (e.spots.includes(m.g)) opts.push({ e, w: e.w, cls: m.g });
        else { const c = [...e.spots].find((q) => extra.includes(q)); if (c) opts.push({ e, w: e.w * (c === 'g' ? 0.2 : 0.45), cls: c }); }
      }
      if (!opts.length) continue;
      const pick = rng.weighted(opts), e = pick.e, cls = pick.cls;
      caps[e.type] = (caps[e.type] || 0) + 1;
      budget -= e.cost ?? 1;
      const p = world(m);
      const n = cls === 'g' ? rng.int(2, 3) : 1;
      const lift = cls === 'f' && m.g !== 'f' ? T * 2.6 : 0;
      for (let k = 0; k < n; k++) {
        spawns.push({ type: 'enemy', x: p.x + (k - (n - 1) / 2) * 16, y: p.y - lift, room: room.id, enemy: e.type, elite: false, tier, perch: m.g === 'a', air: cls === 'f', ceiling: cls === 'i' });
        enemyCount++;
      }
      placedHere++;
    }
    room.enemies = placedHere;
  }

  // teleporters at junctions and deep dead ends, so no room is far from one
  const hasTele = new Set(spawns.filter((s) => s.type === 'teleporter').map((s) => s.room));
  const near = new Map();
  for (const l of level.links) { for (const [u, v] of [[l.a, l.b], [l.b, l.a]]) { if (!near.has(u)) near.set(u, []); near.get(u).push(v); } }
  // rooms away from the nearest waystone (capped)
  const teleDist = (from) => {
    const seen = new Set([from]); let ring = [from];
    for (let d = 0; d < 4; d++) {
      if (ring.some((r) => hasTele.has(r))) return d;
      const next = [];
      for (const r of ring) for (const q of near.get(r) || []) if (!seen.has(q)) { seen.add(q); next.push(q); }
      ring = next;
    }
    return 4;
  };
  for (const room of [...level.rooms].sort((p, q) => p.depth - q.depth)) {
    if (hasTele.has(room.id) || room.secret || room.open && room.doors.length < 3) continue;
    const junction = room.doors.filter((d) => !d.secret).length >= 3;
    const deadEnd = ['treasure', 'vault', 'cursed', 'shop', 'elite'].includes(room.kind) && room.depth >= 4;
    if (!junction && !deadEnd) continue;
    if (teleDist(room.id) < (deadEnd ? 3 : 4)) continue;
    const spot = findFloorSpot(level, room, rng, spawns);
    if (spot) { spawns.push({ type: 'teleporter', x: (spot.x + 0.5) * T, y: (spot.y + 1) * T, room: room.id }); hasTele.add(room.id); }
  }
  // doors in indoor side links
  for (const l of level.links) {
    if (l.vertical) continue;
    const A = level.rooms[l.a], B = level.rooms[l.b];
    if (A.open || B.open || A.kind === 'lull' || B.kind === 'lull') continue;
    const bossDoor = B.kind === 'boss' || A.kind === 'boss';
    if (!bossDoor && !rng.chance(biome.doorChance ?? 0.45)) continue;
    // the seam between the two rooms
    const seamX = (l.dir === 'R' ? l.x : l.x + 1) * T;
    spawns.push({ type: bossDoor ? 'bossDoor' : 'door', x: seamX, y: (l.y + DOOR_SIZE) * T, room: l.b, roomA: l.a });
  }
  level.spawns = spawns;
  level.enemyCount = enemyCount;
}

// Other enemy classes a marked spot could host, read off the geometry: open headroom suits a
// flyer, a broad flat floor suits a heavy or a swarm, a ceiling a few tiles up suits a spitter.
function spotClasses(level, m) {
  if (m.g !== 'e' && m.g !== 'a') return '';
  const W = level.w, at = (x, y) => (x < 0 || y < 0 || x >= W || y >= level.h ? SOLID : level.tiles[y * W + x]);
  const clear = (x, y) => at(x, y) === EMPTY && !(level.flags[y * W + x] & (F_LIQUID | F_SECRET));
  let head = 0;
  while (head < 12 && clear(m.x, m.y - 1 - head)) head++;
  let out = '';
  if (head >= 4 && clear(m.x - 1, m.y - 3) && clear(m.x + 1, m.y - 3)) out += 'f';
  if (m.g === 'e') {
    const flat = (dx) => clear(m.x + dx, m.y) && isSolidTile(at(m.x + dx, m.y + 1));
    if (flat(-1) && flat(1)) { out += 'g'; if (flat(-2) && flat(2) && head >= 3) out += 'h'; }
    if (head >= 4 && head <= 9 && isSolidTile(at(m.x, m.y - 1 - head))) out += 'i';
  }
  return out;
}

// A flat, clear stretch of floor away from other fixtures.
export function findFloorSpot(level, room, rng, spawns = []) {
  const cands = [];
  for (let y = room.y + 2; y < room.y + room.h - 1; y++) for (let x = room.x + 3; x < room.x + room.w - 3; x++) {
    if (!standableCell(level, x, y) || !standableCell(level, x - 1, y) || !standableCell(level, x + 1, y)) continue;
    const dn = level.tiles[(y + 1) * level.w + x];
    if (!isSolidTile(dn)) continue;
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
  for (let attempt = 0; attempt < 400; attempt++) {
    const rng = new RNG((seed + attempt * 7919) >>> 0);
    let nodes;
    try { nodes = buildGraph(biome, rng); } catch (e) { lastErr = e.message; continue; }
    const rooms = tryLayout(biome, nodes, rng);
    if (!rooms) { lastErr = 'layout failed'; continue; }
    const level = compile(biome, nodes, rooms, rng, { seed });
    populate(biome, level, rng, ctx);
    if (!level.playerStart) { lastErr = 'no player start'; continue; }
    if (level.exits.length < biome.exits.length && !biome.boss) {
      // a gated exit may be dropped only if it was optional; otherwise retry
      const need = biome.exits.filter((e) => !e.optional).length;
      if (level.exits.length < need) { lastErr = 'missing exit'; continue; }
    }
    applySigils(level, ctx.sigils || {});
    level.attempts = attempt + 1;
    level.nodeCount = nodes.length;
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
  const G = { [EMPTY]: ' ', [SOLID]: '#', [ONEWAY]: '=', [LADDER]: 'H', [LADDER_TOP]: 'T', [SPIKE]: '^', [BREAKABLE]: '%', [CRACKED]: '_' };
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
