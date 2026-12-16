// Proves every room template (and a sample of whole generated levels) with the real movement
// physics:  node tests/validate.mjs [--levels N] [--only id]
import { ROOM_DEFS } from '../src/world/templates.js';
import { parseTemplate, applyBlocks, generateLevel, growVine, DOOR_SIZE, ladderCols } from '../src/world/levelgen.js';
import { BIOMES } from '../src/world/biomes.js';
import { LOOT as ECON, BIOME_LOOT, priceOf, prettify } from '../src/world/loot.js';
import { buildReach, gridView } from '../src/world/reach.js';
import { checkRoom } from '../src/world/roomcheck.js';
import { atlasReport } from '../src/world/atlas.js';
import { checkWorld, runLengths, exitsAt, diffStep, MAX_DIFFICULTY, restMinutes } from '../src/world/world.js';
import { buildTree, HAS_TELEPORTER } from '../src/world/struct.js';
import { ParkMiller } from '../src/core/util.js';
import { LORE, LORE_BY_ID } from '../src/world/lore.js';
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

const checkTemplate = (def) => checkRoom(def, { err, warn });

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

// The biome scripts (the kit's build order and automatic rules), over many trees per biome at the
// lowest and highest difficulty: the shape of every rule, then the content bands of the decoded
// biome classes (main path 15-30 after teleporters, shops 1-3, chests 1-2, paid chests 0-2,
// cursed 0.05-1.1 expected, about 2/3 of rewards inline indoors).
if (!only) {
  console.log('== biome scripts');
  const N = 150, REWARD = new Set(['shop', 'treasure', 'vault', 'cursed']);
  for (const biome of Object.values(BIOMES)) {
    for (const d of [0, MAX_DIFFICULTY]) {
      const tag = `${biome.id}@${d}`, acc = { main: 0, shop: [9, 0], chest: [9, 0], vault: [9, 0], cursed: 0, inline: 0, side: 0, trial: 0, timed: 0, toll: 0, story: 0, extra: 0 };
      for (let k = 1; k <= N; k++) {
        const S = buildTree(biome, new ParkMiller(k * 7919 + d), d, { restMinutes: restMinutes(2) });
        const all = S.all, main = S.mainPath();
        const count = (t, f = () => true) => all.filter((n) => n.type === t && f(n)).length;
        if (biome.rest) {
          let n = S.root, path = [];
          while (n) { path.push(n.type); n = n.children.find((c) => c.type !== 'timed'); }
          if (path.join(' ') !== 'rest_entrance rest_forge rest_collector rest_shop rest_fountain rest_exit') { err(tag, `rest stop path ${path.join(' > ')}`); break; }
          const t = all.find((q) => q.type === 'timed');
          if (!t || t.parent !== S.root || !t.children[0] || !t.children[0].flags.has('timed')) err(tag, 'rest stop without its challenge door after the entrance');
          if (count('teleport')) err(tag, 'teleporters in the rest stop');
          continue;
        }
        if (biome.fixed) continue;
        // teleporters: every room but the hidden ones within 2 of one
        for (const n of all) if (!n.flags.has('hidden') && S.teleDistance(n) > 2) { err(tag, `${n.type} ${S.teleDistance(n)} rooms from a teleporter`); break; }
        // triggered doors: at most one, a main-path combat room at depth >= 2
        const trials = all.filter((n) => n.flags.has('trial'));
        if (trials.length > 1 || trials.some((n) => n.type !== 'combat' || !main.has(n) || n.depth() < 2 || !n.sideOnly)) err(tag, 'trial room off the rule');
        acc.trial += trials.length;
        // elite: at most one, depth >= 2
        if (count('elite') > 1) err(tag, `${count('elite')} elite rooms`);
        // timed: a cross, the door, a treasure behind it
        for (const t of all.filter((n) => n.type === 'timed')) {
          acc.timed++;
          const behind = t.children[0] && t.children[0].type === 'teleport' ? t.children[0].children[0] : t.children[0];
          if (!['cross', 'teleport'].includes(t.parent.type) || t.children.length !== 1 || !behind || !behind.flags.has('timed')) { err(tag, `timed door branch off the rule: ${t.parent.type} > timed > ${t.children.map((c) => c.type)}`); break; }
        }
        // toll doors: needs difficulty >= n, a cross in front, 0-2 combat rooms then the reward,
        // no two within 3 rooms
        const tolls = all.filter((n) => n.data.toll !== undefined);
        for (const t of tolls) {
          acc.toll++;
          if (t.data.toll > d) err(tag, `toll door for step ${t.data.toll} at difficulty ${d}`);
          if (!['cross', 'teleport'].includes(t.parent.type)) err(tag, 'toll door without a cross in front');
          let n = t, depth = 0;
          while (n.children.length) { if (n.type !== 'combat') break; n = n.children[0]; depth++; }
          if (n.type !== 'treasure' || depth > 2 || n.children.length) err(tag, 'toll branch is not 0-2 combat rooms then a chest');
          for (const u of tolls) if (u !== t && S.distanceTo(t, (m) => m === u) <= 3) err(tag, 'two toll doors within 3 rooms');
        }
        if (tolls.length !== (biome.script.tolls || []).filter((n) => n <= d).length && !biome.outdoor) warn(tag, `${tolls.length} toll doors of ${(biome.script.tolls || []).filter((n) => n <= d).length}`);
        // story rooms: depth >= 3, every essential one, ids from the biome's list
        const stories = all.filter((n) => n.type === 'story');
        acc.story += stories.length;
        for (const st of stories) if (st.depth() < 3 || !(biome.lore || []).some((l) => l.id === st.data.lore)) err(tag, `story room at depth ${st.depth()} with lore ${st.data.lore}`);
        for (const l of (biome.lore || []).filter((q) => q.rarity === 'essential')) if (!stories.some((st) => st.data.lore === l.id)) err(tag, `essential story ${l.id} missing`);
        // bands
        acc.main += main.size;
        for (const [key, t, f] of [['shop', 'shop'], ['chest', 'treasure', (n) => !n.flags.has('timed') && !n.flags.has('hidden')], ['vault', 'vault']]) {
          const c = count(t, f); acc[key][0] = Math.min(acc[key][0], c); acc[key][1] = Math.max(acc[key][1], c);
        }
        acc.cursed += count('cursed');
        for (const n of all) if (REWARD.has(n.type) && !n.flags.has('timed') && !n.flags.has('hidden')) main.has(n) ? acc.inline++ : acc.side++;
      }
      if (biome.rest || biome.fixed) { if (d === 0) console.log(`  ${tag.padEnd(16)} fixed path`); continue; }
      const main = acc.main / N, cursed = acc.cursed / N, inl = acc.inline / Math.max(1, acc.inline + acc.side);
      console.log(`  ${tag.padEnd(16)} main ${main.toFixed(1)}  shops ${acc.shop.join('-')}  chests ${acc.chest.join('-')}  paid ${acc.vault.join('-')}  cursed ${cursed.toFixed(2)}  inline ${(inl * 100).toFixed(0)}%  trial ${(acc.trial / N).toFixed(2)}  timed ${(acc.timed / N).toFixed(2)}  toll ${(acc.toll / N).toFixed(2)}  story ${(acc.story / N).toFixed(2)}`);
      if (main < 15 || main > 30) err(tag, `main path ${main.toFixed(1)} rooms (kit 15-30 after teleporters)`);
      if (acc.shop[0] < 1 || acc.shop[1] > 3) err(tag, `shops ${acc.shop.join('-')} (kit 1-3)`);
      if (acc.chest[0] < 1 || acc.chest[1] > 2) err(tag, `chests ${acc.chest.join('-')} (kit 1-2)`);
      if (acc.vault[1] > 2) err(tag, `paid chests up to ${acc.vault[1]} (kit 0-2)`);
      if (cursed < 0.05 || cursed > 1.1) err(tag, `cursed chests ${cursed.toFixed(2)} expected (kit 0.05-1.1)`);
      if (!biome.outdoor && (inl < 0.5 || inl > 0.8)) err(tag, `${(inl * 100).toFixed(0)}% of rewards inline (kit about 2/3)`);
      const ex = exitsAt(biome, d).length;
      if (ex < 2) console.log(`  ${''.padEnd(16)} note: ${ex} exit at difficulty ${d} (the kit's biomes have 2-4; this world graph keeps 1-exit biomes)`);
    }
  }
}

console.log('== templates');
let t0 = Date.now(), count = 0;
for (const def of ROOM_DEFS) { if (only && def.id !== only) continue; checkTemplate(def); count++; }
console.log(`${count} templates checked in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

// the library against the kit's room atlas. Combat rooms must sit inside the measured p10..p90 on every
// metric; the special rooms are reported (the kit keeps them small and fixed, and measured only a few).
if (!only) {
  console.log('== room atlas (ours p25/p50/p75 | kit p25/p50/p75)');
  const fmt = (v) => (v == null ? '-' : +(+v).toFixed(2));
  const gen = ROOM_DEFS.filter((d) => d.generated);
  for (const [label, defs, strict] of [['combat, generated', gen, true], ['every room', ROOM_DEFS, false]]) {
    let off = [];
    for (const r of atlasReport(defs)) {
      if (r.type !== 'Combat' && strict) continue;
      if (r.share) { if (r.type === 'Combat') console.log(`  ${label.padEnd(18)} ${r.type} roll-gap rooms ${(r.ours[1] * 100).toFixed(0)}% (kit ${(r.kit[0] * 100).toFixed(0)}%)`); continue; }
      if (r.type === 'Combat') console.log(`  ${label.padEnd(18)} ${r.type} ${r.key.padEnd(9)} ${r.ours.map(fmt).join('/').padEnd(16)} | ${r.kit.slice(1, 4).join('/')}${r.out ? '  <- outside p10..p90' : ''}`);
      if (r.out) off.push(r);
    }
    for (const r of off) {
      if (r.type === 'Combat') err('atlas', `${label}: combat ${r.key} median ${fmt(r.ours[1])} is outside the kit's p10..p90 ${r.kit[0]}..${r.kit[4]}`);
      else console.log(`  note  ${r.type} (${r.n}) ${r.key} median ${fmt(r.ours[1])}, kit p10..p90 ${r.kit[0]}..${r.kit[4]}`);
    }
  }
  // [kit] 40+ combat templates a biome: indoor combat nodes draw halls, shafts and arenas; an outdoor
  // biome's combat nodes draw open-air spans
  const perBiome = [];
  for (const b of Object.values(BIOMES)) {
    if (b.boss || !b.script) continue;
    const kinds = b.outdoor ? ['span'] : ['hall', 'shaft', 'arena'];
    const n = ROOM_DEFS.filter((d) => kinds.includes(d.kind) && (!d.biomes || d.biomes.includes(b.id)) && !d.gate).length;
    perBiome.push(`${b.id} ${n}`);
    if (n < 40) err('atlas', `${b.id}: ${n} combat templates; the kit asks for 40+ a biome`);
  }
  console.log(`  combat templates a biome: ${perBiome.join(', ')}`);
  const kinds = { exit: 0, enter: 0, either: 0 };
  for (const d of gen) for (const k of Object.values(d.links || {})) kinds[k]++;
  const tot = kinds.exit + kinds.enter + kinds.either;
  console.log(`  link kinds of generated rooms: exit ${(kinds.exit / tot * 100).toFixed(0)}% / enter ${(kinds.enter / tot * 100).toFixed(0)}% / either ${(kinds.either / tot * 100).toFixed(0)}% (kit 36/32/32)`);
}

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
      if (!biome.fixed && !biome.rest) {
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
        // rooms behind a toll door are a hidden sub-level: the kit places no teleporter for them
        for (const room of L.rooms) if (!room.secret && !(room.flags || []).includes('hidden') && !(dist.get(room.id) <= 2)) err(tag, `room ${room.id} (${room.base}, ${room.role}) is ${dist.get(room.id) ?? 'unreachable'} rooms from a teleporter`);
      }
      checkScriptRooms(L, biome, tag);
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
// The biome script's rooms in a built level: bars on every link of a trial arena (side links only),
// the timed door in its room with two chests behind it, a toll door on the way into each hidden
// branch, a lore stone in every story room, and the rest stop's fixtures one to a room.
function checkScriptRooms(L, biome, tag) {
  const at = (type, room) => L.spawns.filter((s) => s.type === type && s.room === room.id);
  for (const r of L.rooms) {
    const f = r.flags || [];
    if (f.includes('trial')) {
      const links = L.links.filter((l) => l.a === r.id || l.b === r.id);
      if (links.some((l) => l.vertical)) err(tag, `trial room ${r.base} has a top or bottom link`);
      if (at('trialGate', r).length !== links.length) err(tag, `trial room ${r.base}: ${at('trialGate', r).length} bars for ${links.length} links`);
    }
    if (r.role === 'timed') {
      if (at('timedDoor', r).length !== 1) err(tag, `timed room ${r.base} without its door`);
      const kids = L.links.filter((l) => l.a === r.id).map((l) => l.b);
      const behind = L.rooms.find((q) => (q.flags || []).includes('timed') && L.links.some((l) => (l.a === r.id || kids.includes(l.a)) && l.b === q.id));
      if (!behind) err(tag, `timed room ${r.base} leads to no timed treasure`);
      else if (L.spawns.filter((s) => s.type === 'chest' && s.room === behind.id).length < 2) err(tag, `timed treasure ${behind.base} holds fewer than two chests`);
    }
    if (r.data && r.data.toll !== undefined) {
      if (r.data.toll > DIFF) err(tag, `a toll door for step ${r.data.toll} at difficulty ${DIFF}`);
      if (!L.spawns.some((s) => s.type === 'tollDoor' && s.room === r.id)) err(tag, `hidden branch ${r.base} without its toll door`);
    }
    if (r.role === 'story') {
      const st = L.spawns.filter((s) => s.type === 'loreStone' && s.room === r.id);
      if (st.length !== 1 || !LORE_BY_ID[st[0].lore]) err(tag, `story room ${r.base} without a lore stone`);
      if (r.depth < 3) err(tag, `story room at depth ${r.depth} (kit: 3 or more)`);
    }
  }
  if (biome.rest) {
    for (const [role, type] of [['rest_forge', 'forge'], ['rest_collector', 'tuner'], ['rest_shop', 'riteAltar'], ['rest_fountain', 'fountain']]) {
      const r = L.rooms.find((q) => q.role === role);
      if (!r || at(type, r).length !== 1) err(tag, `rest stop: ${role} without its ${type}`);
    }
    if (L.spawns.some((s) => s.type === 'teleporter')) err(tag, 'a teleporter in the rest stop');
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
      if (d < row.minDist - 0.01) err(tag, `two ${type} ${d.toFixed(1)} cells apart (min ${row.minDist})`);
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
    if (l.why !== 'water' && l.why !== 'window') { flickerTally.all++; if (l.flicker) flickerTally.on++; }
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
  const timed = new Set(L.rooms.filter((r) => (r.flags || []).includes('timed')).map((r) => r.id));
  for (const s of L.spawns) if (s.type === 'chest' && timed.has(s.room) && (s.level !== E.lootLevel + 2 || !s.item)) err(tag, 'a timed chest off its +2 loot level');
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
    if (s.type === 'chest' && !timed.has(s.room) && (s.level !== E.lootLevel + 1 || !s.item)) err(tag, 'a chest off its +1 loot level');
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
