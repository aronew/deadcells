#!/usr/bin/env node
// Builds ORIGINAL combat rooms to the level kit's measured Combat numbers (reference/room-atlas.md) and
// freezes them into src/world/templates_gen.js. The game never runs this: the rooms it keeps are plain
// templates, proven like the hand-made ones.
//
//   node tools/roomgen.mjs [--count 48] [--span 32] [--seed 7] [--out src/world/templates_gen.js]
//
// --count indoor rooms (halls and shafts, every biome) and --span open-air rooms (the outdoor biomes'
// combat rooms: sky above, no top links, no roof).
//
// A room is built bottom up:
//   storeys      standing rows 5-9 apart (the measured headroom), the top storey under a rock mass so
//                the air share stays near the measured 0.70
//   floors       each upper storey is a slab of rock runs and one-way runs with gaps between them
//   ladders      through some gaps (median 1 a room), from the slab down to the floor below
//   steps        one-way steps in the other gaps, so a double jump climbs every storey
//   links        a measured side combination (LR, BLRT, BT, LRT...): side doors 5 tall standing on a floor,
//                top and bottom shafts 5 wide with a ladder in the middle column; kinds enter 32% /
//                either 32% / exit 36%, keeping a way in and a way out
//   roll gaps    in 42% of rooms: a thin wall from a floor up to the slab above with a 1-tall passage
//                at its foot that only the dodge roll passes ('r')
//   blocks       random add blocks on floors (median 3) and del blocks in slabs, each applying with 50%
//   dressing     torches, chains, urns and the odd brass coin
// Every room must pass src/world/roomcheck.js (the same check tests/validate.mjs runs): every link
// reaches every other link with all random blocks off and with all of them on, no pit traps the
// hero, and the door contract holds. Rooms that fail are thrown away and the next one is built.
import fs from 'fs';
import { RNG } from '../src/core/util.js';
import { checkRoom } from '../src/world/roomcheck.js';
import { ATLAS, LINK_KINDS } from '../src/world/atlas.js';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const COUNT = Number(opt('--count', 48)), SPAN = Number(opt('--span', 32)), SEED = Number(opt('--seed', 7));
const OUT = opt('--out', new URL('../src/world/templates_gen.js', import.meta.url).pathname);

// [m] the kit's Combat row (src/world/atlas.js) plus the generator-only numbers: p10 p25 p50 p75 p90
export const COMBAT = {
  w: ATLAS.Combat.w, h: ATLAS.Combat.h, air: ATLAS.Combat.air, ladders: ATLAS.Combat.ladders, add: ATLAS.Combat.add,
  oneWayLength: [1, 2, 4, 6, 9], del: [0, 0, 0, 2, 3], rollGapRooms: ATLAS.Combat.roll, rollGapCells: [1, 2, 3, 5, 9],
  linkKind: LINK_KINDS,
};
// [m] side combinations of combat rooms (the common ones; a side holds at most two links)
const COMBOS = { LR: 22.4, BLRT: 7.4, BT: 6.4, LRT: 5.9, BLLRRT: 4.4, BLR: 3.1, LRTT: 2.7, LLRR: 2.5, LLR: 2.5, BLRRT: 2.4, BLLRR: 1.7, BLRR: 1.6, BBLR: 1.8 };
const DOOR = 5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// a value from the measured quantiles; the four bands between p10..p90 hold 15/25/25/15% of rooms
const q = (Q, rng) => {
  const i = rng.weighted([0, 1, 2, 3].map((k) => ({ k, w: [15, 25, 25, 15][k] }))).k;
  return Q[i] + (Q[i + 1] - Q[i]) * rng.next();
};

// the value at quantile u (0..1) of a p10/p25/p50/p75/p90 row, straight lines between and flat outside
const qAt = (Q, u) => {
  const P = [0.1, 0.25, 0.5, 0.75, 0.9];
  if (u <= P[0]) return Q[0];
  for (let i = 0; i < 4; i++) if (u <= P[i + 1]) return Q[i] + ((Q[i + 1] - Q[i]) * (u - P[i])) / (P[i + 1] - P[i]);
  return Q[4];
};

// uw, uh: the room's size quantiles, stratified over the library so its sizes follow the atlas
function build(rng, uw, uh, outdoor = false) {
  const w = clamp(Math.round(qAt(COMBAT.w, uw)), 28, 50), h = clamp(Math.round(qAt(COMBAT.h, uh)), 18, 36);
  const g = Array.from({ length: h }, () => Array(w).fill('#'));
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? '#' : g[y][x]);
  const set = (x, y, c) => { if (x > 0 && y > 0 && x < w - 1 && y < h - 1) g[y][x] = c; };
  const setB = (x, y, c) => { if (x >= 0 && y >= 0 && x < w && y < h) g[y][x] = c; };   // may touch the border
  const keep = new Set();                      // cells later steps must leave alone (doors, shafts, ladders)
  const K = (x, y) => y * w + x;

  // storeys, bottom up: standing rows
  const base = h - 2, floors = [base];
  for (;;) {
    const sp = rng.weighted([{ v: 5, w: 1 }, { v: 6, w: 2 }, { v: 7, w: 3 }, { v: 8, w: 3 }, { v: 9, w: 2 }]).v;
    const y = floors[floors.length - 1] - sp;
    if (y < 5) break;
    floors.push(y);
  }
  if (floors.length < 2) return null;
  const top = floors[floors.length - 1];
  // the rock mass over the top storey: aim at the sampled air share
  const airT = q(COMBAT.air, rng);
  const ceil = outdoor ? 1 : clamp(Math.round(base + 1 - airT * (h - 2) * (w - 2) / (w - 2)), 1, Math.max(1, top - 5));
  for (let y = ceil; y <= base; y++) for (let x = 1; x < w - 1; x++) set(x, y, '.');
  // a ragged ceiling
  if (ceil > 1 && !outdoor) for (let x = 1; x < w - 1; x++) if (rng.chance(0.12)) { const L = rng.int(2, 6), d = rng.int(1, 2); for (let i = 0; i < L; i++) for (let j = 0; j < d; j++) set(x + i, ceil + j, '#'); x += L; }
  // wall teeth: the side walls step in by 1-2 cells on some storeys
  for (let k = 0; k < floors.length; k++) {
    const y0 = k + 1 < floors.length ? floors[k + 1] + 1 : ceil;    // up into the slab above: no ledge on top
    for (const side of [0, 1]) {
      if (!rng.chance(0.4)) continue;
      const th = rng.int(1, 2);
      for (let y = y0; y <= floors[k]; y++) for (let i = 0; i < th; i++) set(side ? w - 2 - i : 1 + i, y, '#');
    }
  }

  // an open-air room has the sky above it: no top links
  const combo = rng.weighted(Object.entries(COMBOS).filter(([c]) => !outdoor || !c.includes('T')).map(([c, wt]) => ({ c, w: wt }))).c;

  // slabs: runs of rock and one-way with gaps
  const gaps = [];
  let oneWays = 0;
  for (let k = 1; k < floors.length; k++) {
    const r = floors[k] + 1, below = floors[k - 1];
    let x = rng.chance(0.6) ? 1 : 1 + rng.int(2, 4), n = 0;
    if (x > 1) gaps.push({ k, x: 1, len: x - 1, r, below });
    while (x < w - 2) {
      const roll = rng.next();
      let L;
      if (roll < 0.62) {
        L = rng.int(8, 20);
        if (x + L >= w - 6 && rng.chance(0.6)) L = w - 1 - x;
        const thick = rng.chance(0.3) && r + 1 < below - 3 ? 2 : 1;
        for (let i = 0; i < L && x + i < w - 1; i++) for (let t = 0; t < thick; t++) set(x + i, r + t, '#');
      } else if (roll < 0.85) {
        L = clamp(Math.round(q(COMBAT.oneWayLength, rng)), 4, 9);
        for (let i = 0; i < L && x + i < w - 1; i++) set(x + i, r, '=');
        oneWays++;
      } else L = 0;
      x += L; n++;
      if (x >= w - 2) break;
      const G = Math.min(rng.int(3, 5), w - 1 - x);
      gaps.push({ k, x, len: G, r, below });
      x += G;
    }
  }

  // ladders: through a gap, beside a slab run, from the slab row down to the floor below
  // [m] ladders per room counts the ladder under a top door too
  const nLad = clamp(Math.round(q(COMBAT.ladders, rng)) - [...combo].filter((c) => c === 'T').length, 0, 2);
  const ladderGaps = new Set();
  for (const gp of rng.shuffle(gaps.slice())) {
    if (ladderGaps.size >= nLad) break;
    const leftRun = '#='.includes(at(gp.x - 1, gp.r)) && gp.x > 1, rightRun = '#='.includes(at(gp.x + gp.len, gp.r)) && gp.x + gp.len < w - 1;
    if (!leftRun && !rightRun) continue;
    const x = leftRun ? gp.x : gp.x + gp.len - 1;
    let ok = true;
    for (let y = gp.r; y <= gp.below; y++) if (at(x, y) !== '.') ok = false;
    if (!ok || '#='.includes(at(x, gp.below + 1)) === false) continue;
    for (let y = gp.r; y <= gp.below; y++) { set(x, y, 'H'); keep.add(K(x, y)); }
    ladderGaps.add(gp);
  }

  // steps: one-way platforms in the other gaps, at most a double jump apart
  const ladderSlab = new Set([...ladderGaps].map((gp) => gp.k));
  for (const gp of gaps) {
    if (ladderGaps.has(gp) || gp.len < 2 || (ladderSlab.has(gp.k) && rng.chance(0.7))) continue;
    const rise = gp.below + 1 - gp.r, n = Math.ceil(rise / 3.4) - 1;
    let side = rng.chance(0.5) ? -1 : 1;
    for (let j = 1; j <= n; j++) {
      const y = gp.below + 1 - Math.round((j * rise) / (n + 1));
      const L = rng.int(3, 6);
      const x0 = side < 0 ? gp.x - L + 2 : gp.x + gp.len - 2;
      // a rock step only where it leaves at least two rows of air under it (never a 1-tall slot)
      const c = y <= gp.below - 2 && rng.chance(0.55) ? '#' : '=';
      let laid = 0;
      for (let i = 0; i < L; i++) {
        const x = x0 + i;
        if (at(x, y) === '.' && at(x, y - 1) === '.' && at(x, y - 2) === '.' && at(x, y + 1) !== 'H' && (c === '=' || at(x, y + 1) === '.')) { set(x, y, c); laid++; }
      }
      if (laid && c === '=') oneWays++;
      side = -side;
    }
  }

  // links
  const doors = [];
  const sideRows = { L: [], R: [] }, shaftCols = [];
  for (const sd of combo) {
    if (sd === 'L' || sd === 'R') {
      const xEdge = sd === 'L' ? 0 : w - 1, dir = sd === 'L' ? 1 : -1;
      const choices = floors.filter((fy) => fy - (DOOR - 1) >= Math.max(1, ceil) && !sideRows[sd].some((p) => Math.abs(p - fy) < 7)
        && [0, 1, 2, 3].every((i) => !keep.has(K(xEdge + dir * i, fy + 1))) && [...Array(DOOR).keys()].every((j) => [1, 2, 3].every((i) => at(xEdge + dir * i, fy - j) !== 'H')));
      if (!choices.length) return null;
      const fy = rng.pick(choices);
      sideRows[sd].push(fy);
      for (let j = 0; j < DOOR; j++) {
        setB(xEdge, fy - j, sd === 'L' ? '<' : '>');
        for (let i = 1; i <= 3; i++) { set(xEdge + dir * i, fy - j, '.'); keep.add(K(xEdge + dir * i, fy - j)); }
      }
      for (let i = 0; i <= 3; i++) { setB(xEdge + dir * i, fy + 1, '#'); keep.add(K(xEdge + dir * i, fy + 1)); }
      doors.push({ side: sd, at: fy });
    } else {
      const xs = [];
      for (let x = 5; x <= w - 10; x++) if (!shaftCols.some((p) => Math.abs(p - x) < 9)) xs.push(x);
      if (!xs.length) return null;
      const x0 = rng.pick(xs);
      if ([0, 1, 2, 3, 4].some((i) => keep.has(K(x0 + i, sd === 'T' ? 1 : h - 2)))) return null;
      shaftCols.push(x0);
      if (sd === 'T') {
        for (let i = 0; i < DOOR; i++) { setB(x0 + i, 0, 'A'); for (let y = 1; y <= ceil; y++) { set(x0 + i, y, '.'); keep.add(K(x0 + i, y)); } }
        // the ladder under the middle column, down to the first floor
        const lx = x0 + 2;
        let y = 1;
        for (; y < h - 1; y++) {
          if (at(lx, y) === '#') break;
          set(lx, y, 'H'); keep.add(K(lx, y));
          if ('#='.includes(at(lx, y + 1))) break;
        }
        if (y >= h - 2 && !'#='.includes(at(lx, y + 1))) return null;
      } else {
        for (let i = 0; i < DOOR; i++) { setB(x0 + i, h - 1, 'V'); keep.add(K(x0 + i, h - 2)); }
      }
      doors.push({ side: sd === 'T' ? 'U' : 'D', at: x0 });
    }
  }
  if (doors.length < 2) return null;

  // roll gaps
  const rollCols = new Set();
  // tried a little more often than the measured 42%, because some rooms have no spot for one
  if (rng.chance(Math.min(1, COMBAT.rollGapRooms * 1.05))) {
    let left = clamp(Math.round(q(COMBAT.rollGapCells, rng)), 1, 5);
    for (let guard = 0; left > 0 && guard < 40; guard++) {
      const fy = rng.pick(floors), gw = Math.min(left, rng.chance(0.7) ? rng.int(1, 2) : rng.int(3, 4));
      const x0 = rng.int(5, w - 6 - gw);
      let ok = at(x0 - 1, fy) === '.' && at(x0 + gw, fy) === '.' && !keep.has(K(x0 - 1, fy)) && !keep.has(K(x0 + gw, fy));
      for (let i = 0; i < gw && ok; i++) ok = at(x0 + i, fy) === '.' && at(x0 + i, fy + 1) === '#' && !keep.has(K(x0 + i, fy));
      for (let i = -2; i < gw + 2 && ok; i++) for (let y = fy - 6; y <= fy + 1; y++) if (at(x0 + i, y) === 'H') ok = false;
      if (!ok) continue;
      let topY = fy - 1;
      while (topY > 0 && at(x0, topY) === '.' && fy - topY < 10) topY--;
      if (fy - topY < 3 || (outdoor && topY === 0)) continue;     // outdoors a wall ends under a slab, never at the sky line
      for (let i = 0; i < gw && ok; i++) {
        if (at(x0 + i, topY) !== '#') ok = false;
        for (let y = topY + 1; y < fy && ok; y++) if (at(x0 + i, y) !== '.' || keep.has(K(x0 + i, y))) ok = false;
      }
      if (!ok) continue;
      for (let i = 0; i < gw; i++) {
        set(x0 + i, fy, 'r'); keep.add(K(x0 + i, fy));
        for (let y = topY; y < fy; y++) { if (y > topY) set(x0 + i, y, '#'); keep.add(K(x0 + i, y)); }
        rollCols.add(x0 + i);
      }
      left -= gw;
    }
  }

  // random add blocks on floors: over air, with two rows of air above them
  const nAdd = clamp(Math.round(q(COMBAT.add, rng)), 0, 6);
  let adds = 0, dels = 0;
  for (let guard = 0; adds < nAdd && guard < 60; guard++) {
    const fy = rng.pick(floors), bw = rng.int(2, 4), bh = rng.int(1, 3);
    const bx = rng.int(2, w - 3 - bw);
    let ok = true;
    for (let x = bx - 1; x <= bx + bw && ok; x++) for (let y = fy - bh - 1; y <= fy; y++) {
      const inside = x >= bx && x < bx + bw && y > fy - bh;
      if (at(x, y) !== '.' || keep.has(K(x, y))) { if (inside || y < fy - bh + 1) ok = false; }
    }
    for (let x = bx; x < bx + bw && ok; x++) if (!'#='.includes(at(x, fy + 1)) || keep.has(K(x, fy + 1))) ok = false;
    if (!ok) continue;
    for (let x = bx; x < bx + bw; x++) for (let y = fy - bh + 1; y <= fy; y++) { set(x, y, '+'); keep.add(K(x, y)); }
    adds++;
  }
  // random del blocks: holes in slab rock runs
  const nDel = clamp(Math.round(q(COMBAT.del, rng)), 0, 3);
  for (let guard = 0; dels < nDel && guard < 40; guard++) {
    const k = rng.int(1, floors.length - 1), r = floors[k] + 1, bw = rng.int(1, 3), bx = rng.int(3, w - 4 - bw);
    let ok = true;
    for (let x = bx; x < bx + bw && ok; x++) ok = at(x, r) === '#' && at(x, r + 1) === '.' && at(x, r - 1) === '.' && !keep.has(K(x, r)) && !rollCols.has(x);
    if (!ok) continue;
    for (let x = bx; x < bx + bw; x++) { set(x, r, '-'); keep.add(K(x, r)); }
    dels++;
  }

  // no unmarked 1-tall slots between rock (the loader refuses them): fill them
  const hard = (c) => c === '#' || c === '-';
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    if (at(x, y) === '.' && hard(at(x, y - 1)) && hard(at(x, y + 1))) { if (keep.has(K(x, y))) return null; set(x, y, '#'); }
  }

  // dressing
  const air = (x, y) => at(x, y) === '.' && !keep.has(K(x, y));
  for (let n = outdoor ? 0 : rng.int(2, 4), guard = 0; n > 0 && guard < 50; guard++) {
    const fy = rng.pick(floors), x = rng.int(2, w - 3), y = fy - rng.int(2, 3);
    if (air(x, y) && air(x, y + 1)) { set(x, y, 't'); n--; }
  }
  for (let n = outdoor ? 0 : rng.int(0, 2), guard = 0; n > 0 && guard < 50; guard++) {
    const x = rng.int(2, w - 3), y = rng.int(2, h - 4);
    if (air(x, y) && at(x, y - 1) === '#' && air(x, y + 1) && air(x, y + 2)) { set(x, y, 'k'); n--; }
  }
  const floorCell = (x, y) => air(x, y) && at(x, y + 1) === '#' && air(x, y - 1);
  if (rng.chance(0.35)) for (let guard = 0; guard < 40; guard++) { const fy = rng.pick(floors), x = rng.int(2, w - 3); if (floorCell(x, fy)) { set(x, fy, 'o'); break; } }
  if (rng.chance(0.2)) for (let guard = 0; guard < 40; guard++) { const fy = rng.pick(floors), x = rng.int(2, w - 3); if (floorCell(x, fy)) { set(x, fy, 'b'); break; } }

  // link kinds [m]: keep a way in and a way out
  const order = { L: [], R: [], U: [], D: [] };
  for (const d of doors) order[d.side].push(d);
  const links = {};
  const kinds = [];
  for (const sd of ['L', 'R', 'U', 'D']) {
    order[sd].sort((a, b) => a.at - b.at).forEach((d, i) => {
      const kd = rng.weighted(Object.entries(COMBAT.linkKind).map(([v, wt]) => ({ v, w: wt }))).v;
      kinds.push([sd + i, kd]);
    });
  }
  if (!kinds.some(([, k]) => k !== 'exit')) kinds[0][1] = 'enter';
  if (!kinds.some(([, k]) => k !== 'enter')) kinds[kinds.length - 1][1] = 'exit';
  for (const [key, kd] of kinds) links[key] = kd;
  const vertical = doors.filter((d) => d.side === 'U' || d.side === 'D').length;
  const kind = outdoor ? 'span' : vertical && (vertical >= doors.length - vertical || h > w * 0.85) ? 'shaft' : 'hall';
  // open air: sky behind every air cell, and no roof over the room
  if (outdoor) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y][x] === '.') g[y][x] = ',';
    for (let x = 1; x < w - 1; x++) if (g[1][x] !== '#') g[0][x] = ',';
  }
  return { kind, open: outdoor, links, rows: g.map((r) => r.join('')), stats: { w, h, storeys: floors.length, oneWays, adds, dels, roll: rollCols.size, ladders: nLad, combo } };
}

// ---- main
const rng = new RNG(SEED);
const kept = [];
let tried = 0;
const t0 = Date.now();
const counts = { hall: 0, shaft: 0, span: 0 };
const strata = (n) => rng.shuffle(Array.from({ length: n }, (_, i) => (i + 0.5) / n));
const UW = strata(COUNT), UH = strata(COUNT), SW = strata(SPAN), SH = strata(SPAN);
const TOTAL = COUNT + SPAN;
while (kept.length < TOTAL && tried < TOTAL * 40) {
  tried++;
  const outdoor = kept.length >= COUNT, j = outdoor ? kept.length - COUNT : kept.length;
  const r = outdoor ? build(rng, SW[j], SH[j], true) : build(rng, UW[j], UH[j]);
  if (!r) continue;
  const id = `gen_${r.kind}_${String(counts[r.kind] + 1).padStart(2, '0')}`;
  const def = { id, kind: r.kind, open: r.open, links: r.links, generated: true, rows: r.rows };
  const problems = [];
  try { checkRoom(def, { err: (i, m) => problems.push(m), warn: (i, m) => problems.push(m) }); } catch (e) { problems.push(e.message); }
  if (problems.length) { if (args.includes('--why')) process.stderr.write(`  x ${r.stats.w}x${r.stats.h} ${r.stats.combo}: ${problems[0]}${problems.length > 1 ? ` (+${problems.length - 1})` : ''}\n`); continue; }
  counts[r.kind]++;
  kept.push({ def, stats: r.stats });
  process.stderr.write(`  ${id} ${r.stats.w}x${r.stats.h} ${r.stats.combo} storeys ${r.stats.storeys} one-ways ${r.stats.oneWays} adds ${r.stats.adds} roll ${r.stats.roll}  (${tried} built, ${((Date.now() - t0) / 1000).toFixed(0)}s)\n`);
}
if (kept.length < TOTAL) { console.error(`only ${kept.length} of ${TOTAL} rooms passed after ${tried} tries`); process.exit(1); }

const esc = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
let out = `// Generated by tools/roomgen.mjs --seed ${SEED} --count ${COUNT} --span ${SPAN}: original combat rooms (indoor halls and
// shafts, and open-air spans for the outdoor biomes) built to the level kit's
// measured Combat numbers and each proven by src/world/roomcheck.js. Do not edit by hand: change the
// generator (or its seed) and run it again. ${tried} rooms were built to keep these ${kept.length}.
// Glyphs as in templates.js.

const G = [];
function room(id, meta, rows) { G.push({ id, ...meta, generated: true, rows }); }
`;
for (const { def } of kept) {
  out += `\nroom('${def.id}', { kind: '${def.kind}', ${def.open ? 'open: true, ' : ''}links: ${JSON.stringify(def.links).replace(/"/g, "'").replace(/,/g, ', ').replace(/:/g, ': ')} }, [\n`;
  for (const row of def.rows) out += `  '${esc(row)}',\n`;
  out += ']);\n';
}
out += '\nexport const GEN_DEFS = G;\n';
fs.writeFileSync(OUT, out);
console.log(`wrote ${kept.length} rooms to ${OUT} (${tried} built, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
