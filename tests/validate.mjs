// Proves every room template (and a sample of whole generated levels) with the real movement
// physics:  node tests/validate.mjs [--levels N] [--only id]
import { ROOM_DEFS } from '../src/world/templates.js';
import { parseTemplate, applyBlocks, generateLevel, growVine, DOOR_SIZE } from '../src/world/levelgen.js';
import { BIOMES } from '../src/world/biomes.js';
import { LOOT as ECON, BIOME_LOOT, priceOf, prettify } from '../src/world/loot.js';
import { buildReach, gridView } from '../src/world/reach.js';
import { checkWorld, runLengths, exitsAt, diffStep, MAX_DIFFICULTY } from '../src/world/world.js';
import { SCALE, lifeMult, heroLife, itemDamageBonus, moveDps, DPS_BANDS } from '../src/game/scaling.js';
import { ITEMS } from '../src/game/items.js';
import { ENEMY_DEFS } from '../src/game/enemies.js';
import { MOVE, TICK } from '../src/game/tuning.js';
import { stepBody, holdPush, trackFall } from '../src/game/kinematics.js';
import { T, EMPTY, SOLID, ONEWAY, LADDER, LADDER_TOP, BREAKABLE, CRACKED, SPIKE, isSolidTile, isOneWayTile, isLadderTile, F_VINE, F_NOMOB } from '../src/world/tiles.js';
import { ARCHETYPES, MIN_PLATFORM } from '../src/world/mobs.js';
import { LIGHT, falloff, zOffset, shadowSegments, occluded, lightAt } from '../src/render/lighting.js';
import { KIT as DECOR } from '../src/world/decor.js';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const nLevels = args.includes('--levels') ? Number(args[args.indexOf('--levels') + 1]) : 2;
const DIFF = args.includes('--difficulty') ? Number(args[args.indexOf('--difficulty') + 1]) : 0;
let errors = 0, warnings = 0;
const err = (id, msg) => { errors++; console.log(`  ERROR ${id}: ${msg}`); };
const warn = (id, msg) => { warnings++; console.log(`  warn  ${id}: ${msg}`); };

const MUST_REACH = 'PXTcsC$mEBNQGU12';
const LOOT = 'bjoF';

function openGrid(t, { vines = false, broken = false, cracked = false } = {}) {
  const tiles = Uint8Array.from(t.tiles), flags = Uint8Array.from(t.flags);
  const W = t.w;
  for (const d of t.doors) {
    if (d.dir === 'D') [ONEWAY, LADDER_TOP, LADDER_TOP, ONEWAY].forEach((v, k) => { tiles[(t.h - 1) * W + d.pos + k] = v; });
    if (d.dir === 'U') [EMPTY, LADDER, LADDER, EMPTY].forEach((v, k) => { tiles[d.pos + k] = v; });
  }
  if (vines) for (const m of t.markers) if (m.g === 'r') { let y = m.y; while (y > 0 && !isSolidTile(tiles[y * W + m.x])) { if (tiles[y * W + m.x] === EMPTY) tiles[y * W + m.x] = LADDER; y--; } }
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
  if (d.dir === 'L') return [{ x: 0, y: d.pos + 3 }];
  if (d.dir === 'R') return [{ x: t.w - 1, y: d.pos + 3 }];
  if (d.dir === 'U') return [{ x: d.pos + 1, y: 0, hang: true }, { x: d.pos + 2, y: 0, hang: true }];
  return [{ x: d.pos + 1, y: t.h - 2 }, { x: d.pos + 2, y: t.h - 2 }, { x: d.pos, y: t.h - 2 }, { x: d.pos + 3, y: t.h - 2 }];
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
      if (!isSolidTile(t.tiles[(d.pos + DOOR_SIZE) * t.w + x])) err(id, `${d.dir} door at row ${d.pos} has no floor under it`);
    }
    if (d.dir === 'U') for (const k of [1, 2]) if (t.tiles[t.w + d.pos + k] !== LADDER) err(id, `top door at col ${d.pos} needs a ladder under its middle columns`);
  }
  // spikes stand on rock (or on more spikes), never in the air
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) if (t.tiles[y * t.w + x] === SPIKE) {
    const dn = y + 1 < t.h ? t.tiles[(y + 1) * t.w + x] : SOLID;
    if (!isSolidTile(dn) && dn !== SPIKE) err(id, `spike at ${x},${y} has nothing under it`);
  }
  for (const m of t.markers) {
    const below = t.tiles[(m.y + 1) * t.w + m.x], above = t.tiles[(m.y - 1) * t.w + m.x];
    const grounded = isSolidTile(below) || isOneWayTile(below);
    if ('PXTcsC$mEBNQGU12bjoFehagr'.includes(m.g) && !grounded) err(id, `marker ${m.g} at ${m.x},${m.y} is not on a floor`);
    if (m.g === 'i' && !isSolidTile(above)) err(id, `spitter marker at ${m.x},${m.y} needs a ceiling above`);
    if (m.g === 'f' && grounded) warn(id, `flyer marker at ${m.x},${m.y} sits on the floor`);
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

// the world graph (the kit's world rules): layers, exits, locks, an open way into every biome
console.log('== world graph');
for (const p of checkWorld()) err('world', p);
for (let d = 0; d <= MAX_DIFFICULTY; d++) {
  const runs = runLengths(d), b = runs.map((r) => r.biomes), bosses = new Set(runs.map((r) => r.bosses));
  if (bosses.size !== 1 || !bosses.has(3)) err('world', `difficulty ${d}: a run meets ${[...bosses].join('/')} bosses, the kit has 3`);
  if (d === 0 || d === MAX_DIFFICULTY) console.log(`  difficulty ${d}: ${runs.length} routes, ${Math.min(...b)}-${Math.max(...b)} biomes and 3 bosses each`);
}

// combat and scaling (the kit's combat rules): the curves, the hero's life tables, the item bonus and
// every weapon's DPS inside its category's measured band
console.log('== combat and scaling');
{
  const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
  const curve = { 2: [1.15, 1.69, 1.21], 5: [1.749, 4.517, 2.014], 10: [3.518, 12.923, 4.158], 20: [14.232, 58.872, 14.155] };
  for (const [t, [h, md, ml]] of Object.entries(curve)) {
    if (!near(SCALE.hero(+t), h) || !near(SCALE.mobDamage(+t), md) || !near(SCALE.mobLife(+t), ml)) err('scaling', `tier ${t} off the kit's curves`);
  }
  const life = { 2: [1.65, 1.5, 1.7], 5: [3.485, 2.875, 3.729], 10: [6.162, 4.75, 6.873], 30: [12.088, 7.25, 16.483] };
  for (const [t, v] of Object.entries(life)) ['fervor', 'cunning', 'resolve'].forEach((st, i) => { if (!near(lifeMult(st, +t), v[i])) err('scaling', `${st} life at tier ${t}: ${lifeMult(st, +t).toFixed(3)} (kit ${v[i]})`); });
  if (Math.round(heroLife({ fervor: 4, cunning: 4, resolve: 4 })) < 3600 || Math.round(heroLife({ fervor: 11, cunning: 0, resolve: 0 })) > 800) err('scaling', 'spread scrolls must give far more health than stacked ones');
  [[3, 0.33], [5, 0.67], [7, 1.25], [11, 1.92], [19, 3.75]].forEach(([adj, v]) => { if (!near(itemDamageBonus(adj), v, 0.02)) err('scaling', `item bonus at ${adj}: ${itemDamageBonus(adj).toFixed(2)} (kit ${v})`); });
  const rows = [];
  for (const [id, d] of Object.entries(ITEMS)) {
    if (!d.moves) continue;
    const cat = d.cat || 'melee', [lo, , hi] = DPS_BANDS[cat], dps = moveDps(d.moves);
    if (dps < lo || dps > hi) err('weapons', `${id}: ${dps.toFixed(0)} DPS outside the kit's ${cat} band ${lo}-${hi}`);
    for (const m of d.moves) if (m.hit[0] < 0 || m.hit[1] > m.t || (m.critMul || 1) < 1 || (m.critMul || 1) > 3) err('weapons', `${id}: a move off the kit's frame rules`);
    rows.push(`${id} ${dps.toFixed(0)}`);
  }
  console.log('  weapon DPS (kit formula): ' + rows.join(', '));
  for (const [id, d] of Object.entries(ENEMY_DEFS)) if (d.hp < 20 || d.hp > 400) err('enemies', `${id}: base life ${d.hp} outside the kit's archetype range`);
  // rosters (the kit's placement rules): density 0.55-1.2, 6-11 types, the signature enemy first
  for (const b of Object.values(BIOMES)) {
    const ro = b.roster || [];
    if (!ro.length) continue;
    const dens = b.script?.density;
    if (!(dens >= 0.55 && dens <= 1.2)) err(b.id, `enemy density ${dens} outside the kit's 0.55-1.2`);
    if (ro.length < 6 || ro.length > 11) err(b.id, `${ro.length} roster rows (kit 6-11)`);
    if (ro.some((r) => r.qf > ro[0].qf)) err(b.id, 'the first roster row must be the signature enemy (the biggest qf)');
    for (const r of ro) if (!ARCHETYPES[r.type]) err(b.id, `roster type ${r.type} has no placement archetype`);
  }
}

// movement (the kit's hero envelope): play the real integrator in an empty room and compare with
// the kit's simulated numbers
console.log('== movement');
{
  const open = { w: 400, h: 400, tile: (x, y) => (y >= 300 ? SOLID : EMPTY), flag: () => 0 };
  const floorY = 300 * T;
  const flight = ({ hold = MOVE.jumpHoldTicks, dj = false, run = 0 }) => {
    const b = { x: 100 * T, y: floorY, w: MOVE.bodyW, h: MOVE.bodyH, vx: run * MOVE.runSpeed, vy: -MOVE.jumpVel, bx: 0, onGround: false,
      ramp: run ? 1 : 0, rampDir: run, holdLeft: hold, fallTop: floorY };
    let apex = 0, best = 0, t = 0, used = false;
    for (let k = 1; k < 400; k++) {
      if (dj && !used && b.vy >= 0) { b.vy = -MOVE.doubleJumpVel; b.holdLeft = 0; used = true; }
      stepBody(open, b, TICK, { dir: run });
      holdPush(b, true); trackFall(b);
      apex = Math.max(apex, (floorY - b.y) / T); t = k * TICK;
      if (b.onGround) break;
    }
    return { apex, air: t, across: Math.abs(b.x - 100 * T) / T };
  };
  const full = flight({}), tap = flight({ hold: MOVE.jumpTapTicks }), dbl = flight({ dj: true }), run = flight({ run: 1 });
  const close = (name, v, kit, tol) => { if (Math.abs(v - kit) > tol) err('movement', `${name}: ${v.toFixed(2)} (kit ${kit})`); };
  close('full jump apex (cells)', full.apex, 1.95, 0.1);
  close('tapped jump apex (cells)', tap.apex, 1.24, 0.1);
  close('double jump apex (cells)', dbl.apex, 3.85, 0.1);
  close('jump airtime (s)', full.air, 0.567, 0.04);
  close('running jump (cells)', run.across, 5.6, 0.3);
  close('run speed (cells/s)', MOVE.runSpeed / T, 9.86, 0.05);
  close('terminal fall (cells/s)', MOVE.terminalFall / T, 19.5, 0.05);
  close('roll distance (cells)', MOVE.rollAccel / (1 - MOVE.frictionX) * MOVE.rollTime / T, 5.66, 0.2);
  close('climb speed (cells/s)', MOVE.climbSpeed / T, 16.5, 0.05);
  // the envelope the room checks rely on: a full jump clears 2 cells, a double jump 3.5+, the mantle adds one
  if (full.apex < 2 - 0.05) err('movement', 'a full jump must clear a 2-cell step');
  console.log(`  apex ${full.apex.toFixed(2)} / tap ${tap.apex.toFixed(2)} / double ${dbl.apex.toFixed(2)} cells, airtime ${full.air.toFixed(3)} s, running jump ${run.across.toFixed(2)} cells`);
}

// The kit's lighting: the presets, the point-light falloff, the depth offset, and shadows that stop at
// rock and fall under one-ways.
console.log('== lighting');
{
  const KIT_PRESETS = { torch: [160, 2], lantern: [200, 1.8], candle: [115, 4], brazier: [200, 2], fill: [160, 0.8], hero: [250, 1],
    elite: [240, 1.8], exit: [140, 1.5], teleport: [200, 0.7], teleportOn: [240, 4], eliteShrine: [160, 2], fountain: [250, 2],
    fountainEmpty: [200, 0.5], currency: [100, 6], legendary: [160, 2.2] };
  for (const [k, [r, i]] of Object.entries(KIT_PRESETS)) { const P = DECOR.light[k]; if (!P || P.r !== r || P.i !== i) err('lighting', `preset ${k} is ${P?.r}/${P?.i}, the kit says ${r}/${i}`); }
  if (DECOR.flickerShare !== 0.25 || DECOR.candleSpacing !== 96 || DECOR.decorLightSpacing < 144 || DECOR.decorLightSpacing > 240) err('lighting', 'flicker share, candle or decor-light spacing off the kit');
  if (LIGHT.projectile.r !== 5 * T || LIGHT.projectile.i !== 1.2 || LIGHT.entity.r !== 5 * T || LIGHT.entity.i !== 1 || LIGHT.deathFade !== 0.97) err('lighting', 'entity / projectile lights off the kit');
  const f = [falloff(0, 100), falloff(50, 100), falloff(75, 100), falloff(100, 100)];
  if (f[0] !== 1 || f[1] !== 1 || Math.abs(f[2] - 0.5) > 1e-9 || f[3] !== 0) err('lighting', `falloff ${f.join(' ')}, the kit's decayStart 0.5 / power 1 gives 1 1 0.5 0`);
  if (Math.abs(zOffset(0.4, 1.0) - 66) > 1e-9 || zOffset(0.4, 0.36) !== 0) err('lighting', 'a light at depth 0.4 sits 66 px in front of the back walls');
  // a 12 x 8 room: floor, a wall at x = 6, a one-way at (2, 4)
  const W = 12, H = 8, tiles = new Uint8Array(W * H), flags = new Uint8Array(W * H);
  for (let x = 0; x < W; x++) tiles[7 * W + x] = SOLID;
  for (let y = 1; y < 7; y++) tiles[y * W + 6] = SOLID;
  tiles[4 * W + 2] = ONEWAY;
  const S = shadowSegments({ w: W, h: H, tiles, flags }), c = (v) => (v + 0.5) * T;
  if (!occluded(S, c(3), c(3), c(9), c(3))) err('lighting', 'light passes through a wall');
  if (occluded(S, c(3), c(3), c(4), c(5))) err('lighting', 'light blocked in open air');
  if (!occluded(S, c(2), c(2), c(2), c(6))) err('lighting', 'a one-way casts no shadow');
  if (occluded(S, c(2), c(2), c(2), 4 * T + 3)) err('lighting', 'a one-way casts from its top (the kit: 0.25 cells down)');
  const lit = lightAt(S, [{ x: c(3), y: c(3), r: 400, i: 2, luma: 1 }], c(9), c(3), 0.5), open = lightAt(S, [{ x: c(3), y: c(3), r: 400, i: 2, luma: 1 }], c(4), c(3), 0.5);
  if (lit.sum !== 0.5 || !(open.sum > 0.5)) err('lighting', 'lightAt ignores the shadow');
  console.log(`  ${S.n} casters in the test room; falloff ${f.map((v) => v.toFixed(2)).join(' ')}; back-wall offset ${zOffset()} px`);
}
const flickerTally = { on: 0, all: 0 };

console.log('== templates');
let t0 = Date.now(), count = 0;
for (const def of ROOM_DEFS) { if (only && def.id !== only) continue; checkTemplate(def); count++; }
console.log(`${count} templates checked in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

if (!only && nLevels > 0) {
  console.log('== whole levels');
  for (const biome of Object.values(BIOMES)) {
    for (let s = 1; s <= nLevels; s++) {
      const seed = 4242 + s * 977;
      const tag = `${biome.id}#${seed}`;
      let L;
      try { L = generateLevel(biome, seed, { sigils: { rootcall: true }, altarMisses: 6, difficulty: DIFF }); } catch (e) { err(tag, e.message); continue; }
      const tiles = Uint8Array.from(L.tiles);
      for (let i = 0; i < tiles.length; i++) if (tiles[i] === BREAKABLE || tiles[i] === CRACKED) tiles[i] = EMPTY;
      const g = gridView(L.w, L.h, tiles, L.flags);
      const sc = L.playerStartCell;
      const t1 = Date.now();
      const R = buildReach(g, [{ x: sc.x, y: sc.y }]);
      const cell = (o) => ({ x: Math.floor(o.x / T), y: Math.floor((o.y - 1) / T) });
      for (const e of L.exits) { const c = cell(e); if (!R.touches(c.x, c.y)) err(tag, `exit ${e.index} -> ${e.to} unreachable`); }
      for (const sp of L.spawns) {
        if (!['chest', 'scroll', 'cursedChest', 'merchant', 'shopItem', 'teleporter', 'gem', 'brass', 'food', 'tuner', 'riteAltar', 'forge', 'fountain', 'altar'].includes(sp.type)) continue;
        const c = cell(sp);
        if (!R.touches(c.x, c.y)) err(tag, `${sp.type} in room ${sp.room} (${L.rooms[sp.room].base}) unreachable`);
      }
      for (const room of L.rooms) {
        let any = false;
        for (let y = room.y; y < room.y + room.h && !any; y++) for (let x = room.x; x < room.x + room.w; x++) if (R.canStandAt(x, y)) { any = true; break; }
        if (!any) err(tag, `room ${room.id} (${room.base}) is never entered`);
      }
      const stuck = R.canReturn([{ x: sc.x, y: sc.y }]).filter((n) => !n.hang);
      if (stuck.length) err(tag, `player can get stuck at ${stuck.slice(0, 4).map((n) => `${n.x},${n.y}[${L.rooms[L.roomAt[n.y * L.w + n.x]]?.base}]`).join(' ')} (${stuck.length})`);
      // the kit's teleporter rule: every room within 2 rooms of a teleporter (not in boss levels or rest stops)
      if (!biome.fixed) {
        const near = new Map();
        for (const l of L.links) for (const [u, v] of [[l.a, l.b], [l.b, l.a]]) { if (!near.has(u)) near.set(u, []); near.get(u).push(v); }
        const dist = new Map();
        let ring = [...new Set(L.spawns.filter((sp) => sp.type === 'teleporter').map((sp) => sp.room))];
        ring.forEach((r) => dist.set(r, 0));
        for (let d = 1; ring.length; d++) {
          const next = [];
          for (const r of ring) for (const q of near.get(r) || []) if (!dist.has(q)) { dist.set(q, d); next.push(q); }
          ring = next;
        }
        for (const room of L.rooms) if (!room.secret && !(dist.get(room.id) <= 2)) err(tag, `room ${room.id} (${room.base}, ${room.role}) is ${dist.get(room.id) ?? 'unreachable'} rooms from a teleporter`);
      }
      checkDecor(L, tag);
      checkLoot(L, biome, seed, tag);
      checkPlacement(L, biome, tag);
      checkLighting(L, tag);
      // the difficulty step: its exits only, and roster rows that wait for a step stay out below it
      if (!biome.rest && !biome.fixed && L.exits.length !== exitsAt(biome, DIFF).length) err(tag, `${L.exits.length} exits at difficulty ${DIFF}, the graph has ${exitsAt(biome, DIFF).length}`);
      const late = new Set((biome.roster || []).filter((r) => (r.minDifficulty || 0) > DIFF).map((r) => r.type));
      for (const sp of L.spawns) if (sp.type === 'enemy' && late.has(sp.kind || sp.enemy)) err(tag, `${sp.kind || sp.enemy} before its difficulty step`);
      const roles = {};
      for (const room of L.rooms) roles[room.role] = (roles[room.role] || 0) + 1;
      console.log(`  ${tag.padEnd(18)} ${L.rooms.length} rooms (${Object.entries(roles).map(([k, v]) => k + ' ' + v).join(', ')}), ${L.enemyCount} enemies, max repeat ${L.repeats ?? '-'}, ${L.tries ?? '-'} tries, ${Date.now() - t1}ms`);
    }
  }
}
// Enemy placement (the kit's rules): generated enemies only in combat rooms and never in a no-enemy
// zone, each room inside its budget (the kit lets the last enemy in while the room is still under it),
// the per-room and per-platform caps and the distance rule held, wandering elites only 3+ rooms in,
// and the first biome's floor raising the total.
function checkPlacement(L, biome, tag) {
  if (!L.enemyRooms) return;
  const roomOf = new Map(L.rooms.map((r) => [r.id, r]));
  const rows = new Map((biome.roster || []).map((r) => [r.type, r]));
  const gen = L.spawns.filter((sp) => sp.type === 'enemy' && roomOf.get(sp.room)?.role === 'combat');
  for (const sp of L.spawns) if (sp.type === 'enemy' && !sp.guardian && !['combat', 'elite'].includes(roomOf.get(sp.room)?.role)) err(tag, `${sp.enemy} spawned in a ${roomOf.get(sp.room)?.role} room`);
  for (const sp of gen) {
    const cx = Math.floor(sp.x / T), cy = Math.floor((sp.y - 1) / T);
    if (!sp.air && (L.flags[cy * L.w + cx] & F_NOMOB)) err(tag, `${sp.enemy} in a no-enemy zone at ${cx},${cy}`);
  }
  const maxCost = Math.max(...Object.values(ARCHETYPES).map((a) => a.pfCost));
  for (const r of L.enemyRooms) if (r.used > 0 && r.used >= r.max + maxCost) err(tag, `room ${r.id} used ${r.used} of its ${r.max} budget`);
  const per = new Map();
  for (const sp of gen) { const k = sp.room + ':' + sp.enemy; per.set(k, (per.get(k) || 0) + 1); }
  for (const [k, n] of per) {
    const type = k.split(':')[1], row = rows.get(type), pack = ARCHETYPES[type]?.pack;
    if (row && row.maxPerRoom && n > row.maxPerRoom * (pack ? pack[1] - 1 : 1)) err(tag, `${n} ${type} in one room (max ${row.maxPerRoom})`);
  }
  for (const [type, row] of rows) if (row.minDist) {
    const at = gen.filter((sp) => sp.enemy === type);
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
      const d = Math.hypot(at[i].x - at[j].x, at[i].y - at[j].y) / T;
      if (d < row.minDist - MIN_PLATFORM && d > 0.5) err(tag, `two ${type} ${d.toFixed(1)} cells apart (min ${row.minDist})`);
    }
  }
  for (const sp of gen) if (sp.elite && (roomOf.get(sp.room).depth || 0) < 3) err(tag, `wandering elite ${sp.enemy} at depth ${roomOf.get(sp.room).depth}`);
  const floor = biome.script?.minEnemies || 0;
  if (floor && !biome.boss && L.enemyTotal < floor) err(tag, `enemy total ${L.enemyTotal} under the floor ${floor}`);
}

// The decor pass (the kit's visuals rules): nothing on doors, ladders, water or excluded cells, nothing
// overlapping, treasure rooms bare, torches 144 px apart, candles standing on a floor at a ladder's foot.
// The kit's light placement: a highlight under every cliff edge, treasure torches 7 cells out and 4 up,
// candles 96 px apart, no light point inside rock, a quarter of the decor lights flickering.
function checkLighting(L, tag) {
  const D = L.decor; if (!D) return;
  const rock = (px, py) => isSolidTile(L.tiles[Math.floor(py / T) * L.w + Math.floor(px / T)]);
  for (const l of D.lights) {
    if (!(l.i > 0)) err(tag, `${l.why} light has no intensity`);
    if (l.why !== 'cliff edge' && l.why !== 'overhang' && rock(l.x, l.y)) err(tag, `${l.why} light inside rock at ${l.x},${l.y}`);
    if (l.why !== 'water') { flickerTally.all++; if (l.flicker) flickerTally.on++; }
  }
  const cliffs = D.lights.filter((l) => l.why === 'cliff edge');
  for (const l of cliffs) if (Math.abs((l.y / T) % 1 - 0.5) > 1e-6) err(tag, `cliff highlight not 1.5 cells down at ${l.x},${l.y}`);
  const candles = L.spawns.filter((s) => s.type === 'candle');
  for (let i = 0; i < candles.length; i++) for (let j = i + 1; j < candles.length; j++) if (Math.hypot(candles[i].x - candles[j].x, candles[i].y - candles[j].y) < 96) err(tag, 'two candles closer than 96 px');
  for (const r of L.rooms.filter((r) => r.role === 'treasure')) {
    const chest = L.spawns.find((s) => s.room === r.id && (s.type === 'chest' || s.type === 'cursedChest')); if (!chest) continue;
    const cy = Math.floor((chest.y - 1) / T);
    for (const t of L.spawns.filter((s) => s.type === 'torch' && s.kit === 'treasure' && s.room === r.id)) {
      if (Math.floor(t.y / T) !== cy - 4 || Math.abs(t.x - chest.x) > 7.5 * T) err(tag, `treasure torch at ${t.x},${t.y} is not 4 up and within 7 cells`);
    }
    if (!D.lights.some((l) => l.why === 'treasure fill' && l.y >= chest.y - 6 * T && l.y < chest.y)) err(tag, 'treasure room without its fill (6 cells up, or as high as the room allows)');
  }
}

function checkDecor(L, tag) {
  const D = L.decor;
  if (!D) { err(tag, 'no decor'); return; }
  const K = { Collision: 1, Ladder: 4, Water: 16, Door: 1 << 13, NoDeco: 1 << 21 };
  const at = (x, y) => (x < 0 || y < 0 || x >= L.w || y >= L.h ? K.Collision : D.flags[y * L.w + x]);
  const room = (px, py) => L.rooms[L.roomAt[Math.floor(py / T) * L.w + Math.floor(px / T)]];
  const ground = new Set();
  for (const f of [...D.furniture, ...D.floorJunk]) {
    const cy = Math.floor((f.y - 1) / T), cx = Math.floor(f.x / T), v = at(cx, cy);
    if (v & (K.Collision | K.Ladder | K.Water | K.Door | K.NoDeco)) err(tag, `${f.key} at ${cx},${cy} sits on a blocked cell`);
    if (!(at(cx, cy + 1) & K.Collision)) err(tag, `${f.key} at ${cx},${cy} is not on the ground`);
    if (room(f.x, f.y - 1)?.role === 'treasure') err(tag, `junk in a treasure room at ${cx},${cy}`);
  }
  for (const f of D.floorJunk) { const k = Math.floor(f.x / T) + ',' + Math.floor((f.y - 1) / T); if (ground.has(k)) err(tag, `two floor pieces on ${k}`); ground.add(k); }
  const wall = new Set();
  for (const w of D.wallJunk) {
    const x0 = Math.round(w.x / T - w.size / 2), y0 = Math.round(w.y / T - w.size / 2);
    for (let j = 0; j < w.size; j++) for (let i = 0; i < w.size; i++) {
      const k = (x0 + i) + ',' + (y0 + j), v = at(x0 + i, y0 + j);
      if (wall.has(k)) err(tag, `wall pieces overlap at ${k}`);
      if (v & (K.Collision | K.Ladder | K.Water | K.Door | K.NoDeco)) err(tag, `${w.kind} covers a blocked cell at ${k}`);
      wall.add(k);
    }
  }
  const torches = L.spawns.filter((s) => s.type === 'torch' && s.kit !== 'treasure');
  for (let i = 0; i < torches.length; i++) for (let j = i + 1; j < torches.length; j++) if (Math.hypot(torches[i].x - torches[j].x, torches[i].y - torches[j].y) < 144) err(tag, 'two torches closer than 144 px');
  for (const c of L.spawns.filter((s) => s.type === 'candle')) if (!isSolidTile(L.tiles[Math.floor(c.y / T) * L.w + Math.floor(c.x / T)])) err(tag, `candle at ${c.x},${c.y} floats`);
}

// The economy (the kit's loot rules): the gold budget is spent exactly, every source holds what the
// rules give it, and the same seed gives the same loot.
function checkLoot(L, biome, seed, tag) {
  const E = L.loot;
  if (!E) { err(tag, 'no loot plan'); return; }
  if (biome.rest) return;
  const mobs = L.spawns.filter((s) => s.type === 'enemy'), boss = L.spawns.find((s) => s.type === 'boss');
  const ground = L.spawns.filter((s) => s.type === 'brass' || s.type === 'gem');
  for (const s of ground) if (!(s.amount > 0)) err(tag, `${s.type} at ${s.x},${s.y} holds nothing`);
  if (ground.filter((s) => s.type === 'gem').length > 2) err(tag, 'more than two hidden gems');
  if (boss) {
    const g = (boss.gems || []).reduce((a, k) => a + ECON.gem[k], 0);
    if (g > E.minGold || g < E.minGold - 3 * ECON.gem.big) err(tag, `boss holds ${g} brass in gems for a ${E.minGold} budget`);
    if (ground.length) err(tag, 'gold on the ground in a boss level');
  } else {
    const total = mobs.reduce((a, m) => a + m.gold, 0) + ground.reduce((a, s) => a + s.amount, 0);
    if (total !== E.minGold) err(tag, `gold placed ${total} != budget ${E.minGold}`);
    const regular = mobs.filter((m) => !m.elite);
    // a crowded level can hit the kit's 20-a-kill floor [m], which may take more than half
    if (regular.length && E.gold.perEnemy > ECON.minPerEnemy && E.gold.enemies / (E.minGold - E.gold.gems - E.gold.elites) > 0.62) err(tag, 'more than ~half the gold went to kills');
    for (const m of mobs.filter((q) => q.elite)) {
      if (m.currency !== ECON.eliteCurrency) err(tag, 'an elite without its 7 resonance');
      if (!m.carry.some((c) => c.item && c.level === E.lootLevel + 2)) err(tag, 'an elite without its +2 item');
    }
    const cur = regular.reduce((a, m) => a + m.currency, 0), passes = diffStep('currencyPasses', DIFF), want = passes * regular.length * (1 + (BIOME_LOOT[biome.id]?.currencyBonus || 0)) * ECON.currencyRatio;
    if (Math.abs(cur - want) > want * ECON.currencySpread + passes) err(tag, `${cur} resonance on ${regular.length} enemies (about ${want.toFixed(1)})`);
    if (regular.length && !regular.some((m) => m.carry.some((c) => c.food))) err(tag, 'no enemy carries food');
  }
  for (const s of L.spawns) {
    if (s.type === 'chest' && (s.level !== E.lootLevel + 1 || !s.item)) err(tag, 'a chest off its +1 loot level');
    if (s.type === 'cursedChest' && (s.level !== E.lootLevel + 1 || s.quality !== 1 || !s.gem)) err(tag, 'a cursed chest without its upgrade or gem');
    if (s.type === 'shopItem' && s.level !== E.lootLevel + 2) err(tag, 'shop stock off its +2 loot level');
    if (s.type === 'altar' && s.level !== E.lootLevel + 1) err(tag, 'an altar off its +1 loot level');
  }
  if (E.blueprints.length > (boss ? 1 : 2) || new Set(E.blueprints).size !== E.blueprints.length) err(tag, `blueprints ${E.blueprints.join(',')}`);
  if (E.twoStat > ECON.twoStatMax) err(tag, 'too many two-stat scrolls');
  if (!boss && !biome.rest && L.spawns.filter((q) => q.type === 'scroll').length < ECON.minScrolls) err(tag, `fewer than ${ECON.minScrolls} scrolls`);
  const again = generateLevel(biome, seed, { sigils: { rootcall: true }, altarMisses: 6, difficulty: DIFF }).loot;
  if (JSON.stringify(again) !== JSON.stringify(E)) err(tag, 'the same seed gave different loot');
}
// the kit's worked example: a melee weapon with two affixes (0.6) at level 5 costs 3,200
if (priceOf(1750, 0.6, 5) !== 3200) err('prices', `priceOf(1750, 0.6, 5) = ${priceOf(1750, 0.6, 5)}`);
if (prettify(7.2) !== 8 || prettify(347) !== 350 || prettify(3226) !== 3250 || prettify(6240) !== 6200) err('prices', 'prettify off the kit rule');

if (flickerTally.all) {
  const share = flickerTally.on / flickerTally.all;
  console.log(`== lighting over the levels: ${(share * 100).toFixed(1)}% of ${flickerTally.all} decor lights flicker (kit 25%)`);
  if (flickerTally.all > 200 && Math.abs(share - 0.25) > 0.05) err('lighting', `flicker share ${share.toFixed(3)}`);
}
console.log(errors ? `FAILED: ${errors} errors, ${warnings} warnings` : `OK (${warnings} warnings)`);
process.exit(errors ? 1 : 0);
