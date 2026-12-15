// The per-template contract and reach proof, shared by tests/validate.mjs and tools/roomgen.mjs:
// structural rules (doors on floors, ladders under top doors, spikes on rock, markers on floors) and the
// reach proof with the real movement physics, with every random block off and with every block on.
import { parseTemplate, applyBlocks, DOOR_SIZE, ladderCols } from './levelgen.js';
import { buildReach, gridView } from './reach.js';
import { EMPTY, ONEWAY, LADDER, LADDER_TOP, BREAKABLE, CRACKED, SPIKE, isSolidTile, isOneWayTile, isLadderTile } from './tiles.js';

let err = null, warn = null;

// checkRoom(def, { err(id, msg), warn(id, msg) }) -> reachable node count of the first variant (undefined if it did not parse)
export function checkRoom(def, report) {
  err = report.err; warn = report.warn;
  return checkTemplate(def);
}

const MUST_REACH = 'PXTcsC$mEBNQGU12LD';
const LOOT = 'bjoF';

function openGrid(t, { vines = false, broken = false, cracked = false } = {}) {
  const tiles = Uint8Array.from(t.tiles), flags = Uint8Array.from(t.flags);
  const W = t.w;
  for (const d of t.doors) {
    const lad = ladderCols(d.size);
    if (d.dir === 'D') for (let k = 0; k < d.size; k++) tiles[(t.h - 1) * W + d.pos + k] = lad.includes(k) ? LADDER_TOP : ONEWAY;
    if (d.dir === 'U') for (let k = 0; k < d.size; k++) tiles[d.pos + k] = lad.includes(k) ? LADDER : EMPTY;
  }
  if (vines) for (const m of t.markers) if (m.g === 'R') { let y = m.y; while (y > 0 && !isSolidTile(tiles[y * W + m.x])) { if (tiles[y * W + m.x] === EMPTY) tiles[y * W + m.x] = LADDER; y--; } }
  for (let i = 0; i < tiles.length; i++) {
    if (broken && tiles[i] === BREAKABLE) tiles[i] = EMPTY;
    if (cracked && tiles[i] === CRACKED) tiles[i] = EMPTY;
  }
  // ladder tops beside floors
  for (let y = 1; y < t.h - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (tiles[i] !== LADDER || isLadderTile(tiles[i - W]) || isSolidTile(tiles[i - W])) continue;
    let a = x, b = x;
    while (tiles[y * W + a - 1] === LADDER) a--;
    while (tiles[y * W + b + 1] === LADDER) b++;
    const l = tiles[y * W + a - 1], r = tiles[y * W + b + 1];
    if (isSolidTile(l) || isSolidTile(r) || isOneWayTile(l) || isOneWayTile(r)) for (let k = a; k <= b; k++) tiles[y * W + k] = LADDER_TOP;
  }
  return gridView(t.w, t.h, tiles, flags);
}

function doorNodes(t, d) {
  if (d.dir === 'L') return [{ x: 0, y: d.pos + d.size - 1 }];
  if (d.dir === 'R') return [{ x: t.w - 1, y: d.pos + d.size - 1 }];
  if (d.dir === 'U') return ladderCols(d.size).map((k) => ({ x: d.pos + k, y: 0, hang: true }));
  return Array.from({ length: d.size }, (_, k) => ({ x: d.pos + k, y: t.h - 2 }));
}
const reached = (R, nodes) => nodes.some((n) => (n.hang ? R.canHangAt(n.x, n.y) : R.canStandAt(n.x, n.y)));

// The kit's rule for random blocks: the room must work with every block off and with every block on.
function checkTemplate(def) {
  let base;
  try { base = parseTemplate(def); } catch (e) { err(def.id, e.message); return; }
  if (!base.blocks.length) return checkVariant(def, base, def.id);
  const busy = new Set();
  for (const m of base.markers) busy.add(m.y * base.w + m.x);
  for (const b of base.blocks) for (const i of b.cells) {
    if (busy.has(i)) err(def.id, `random block covers a marker at ${i % base.w},${(i / base.w) | 0}`);
    const x = i % base.w, y = (i / base.w) | 0;
    if (x === 0 || y === 0 || x === base.w - 1 || y === base.h - 1) err(def.id, `random block on the border at ${x},${y}`);
  }
  checkVariant(def, applyBlocks(base, () => false), def.id + '[blocks off]');
  return checkVariant(def, applyBlocks(base, () => true), def.id + '[blocks on]');
}

function checkVariant(def, t, id) {
  // structural rules
  for (const d of t.doors) {
    if (d.dir === 'L' || d.dir === 'R') {
      const x = d.dir === 'L' ? 0 : t.w - 1;
      // [m] a side opening stands on a floor: the floor runs straight in through the door
      if (!isSolidTile(t.tiles[(d.pos + d.size) * t.w + x])) err(id, `${d.dir} door at row ${d.pos} has no floor under it`);
    }
    if (d.size !== DOOR_SIZE) warn(id, `${d.dir} link of size ${d.size}: it joins only links of the same size`);
    if (d.dir === 'U') for (const k of ladderCols(d.size)) if (t.tiles[t.w + d.pos + k] !== LADDER) err(id, `top door at col ${d.pos} needs a ladder under its middle column`);
  }
  // spikes stand on rock (or on more spikes), never in the air
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) if (t.tiles[y * t.w + x] === SPIKE) {
    const dn = y + 1 < t.h ? t.tiles[(y + 1) * t.w + x] : SOLID;
    if (!isSolidTile(dn) && dn !== SPIKE) err(id, `spike at ${x},${y} has nothing under it`);
  }
  for (const m of t.markers) {
    const below = t.tiles[(m.y + 1) * t.w + m.x], above = t.tiles[(m.y - 1) * t.w + m.x];
    const grounded = isSolidTile(below) || isOneWayTile(below);
    if ('PXTcsC$mEBNQGU12bjoFRLD'.includes(m.g) && !grounded) err(id, `marker ${m.g} at ${m.x},${m.y} is not on a floor`);
    if ('XcsC'.includes(m.g) && isSolidTile(t.tiles[(m.y - 1) * t.w + m.x])) err(id, `marker ${m.g} at ${m.x},${m.y} has no headroom`);
  }
  const gate = def.gate || null;
  const abil = { vines: gate === 'rootcall', cracked: gate === 'breaker' };
  const g = openGrid(t, abil);
  const P = t.markers.find((m) => m.g === 'P');
  const doors = t.doors.map((d) => doorNodes(t, d));
  const starts = doors.length ? doors : [[{ x: P.x, y: P.y }]];
  let first = null;
  const all = [];
  starts.forEach((s, si) => {
    const R = buildReach(g, s);
    if (!first) first = R;
    all.push(R);
    doors.forEach((dn, di) => { if (di !== si && !reached(R, dn)) err(id, `door ${t.doors[di].dir}@${t.doors[di].pos} unreachable from door ${t.doors[si] ? t.doors[si].dir + '@' + t.doors[si].pos : 'P'}`); });
    for (const m of t.markers) if (MUST_REACH.includes(m.g) && !R.touches(m.x, m.y)) err(id, `marker ${m.g} at ${m.x},${m.y} unreachable from ${t.doors[si] ? t.doors[si].dir + '@' + t.doors[si].pos : 'P'}`);
    // no pits you cannot leave
    const goals = doors.length ? doors.flat() : [{ x: P.x, y: P.y }];
    const stuck = R.canReturn(goals).filter((n) => !n.hang);
    if (stuck.length) err(id, `can get stuck at ${stuck.slice(0, 4).map((n) => n.x + ',' + n.y).join(' ')} (${stuck.length} cells) entering by ${t.doors[si] ? t.doors[si].dir + '@' + t.doors[si].pos : 'P'}`);
  });
  // a gated exit must really be gated
  if (gate) {
    const R0 = buildReach(openGrid(t), starts[0]);
    for (const m of t.markers) if (m.g === 'X' && R0.touches(m.x, m.y)) err(id, `gated exit is reachable without the ${gate} sigil`);
  }
  // loot, including pockets behind breakable walls and under cracked floors (a Breaker bonus)
  const R2 = buildReach(openGrid(t, { ...abil, broken: true, cracked: true }), starts.flat());
  for (const m of t.markers) if (LOOT.includes(m.g) && !R2.touches(m.x, m.y)) err(id, `loot ${m.g} at ${m.x},${m.y} unreachable`);
  const stuck2 = R2.canReturn(doors.length ? doors.flat() : [{ x: P.x, y: P.y }]).filter((n) => !n.hang);
  if (stuck2.length) err(id, `secret pocket traps the player at ${stuck2.slice(0, 3).map((n) => n.x + ',' + n.y).join(' ')}`);
  return first.nodes.size;
}
