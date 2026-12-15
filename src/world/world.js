// The world graph, following the roguevania level kit (reference/world-graph.md, decoded from a
// shipped game). [m] marks the kit's measured rules.
//
//   layers   depth 0 the start biome, 1-2 early biomes, 3 a boss, 4-5 mid biomes, 6 a boss, 7 late
//            biomes, 8 the final boss [m]; a run visits about 5 biomes and 3 bosses
//   exits    each biome has 2-4 exits into the next layer, or 1-2 into a boss; a boss fans out to every
//            biome of the next band; one early biome also links sideways to its neighbour [m]
//   gates    the first exit is always open; about half the extra ones are locked by a permanent key (our
//            sigils) or a difficulty step, and every biome keeps at least one open way in [m]
//   rests    a rest stop (the Lull) on every edge
//   difficulty  six steps, each unlocked by beating the final boss on the one before [m]
// The biomes themselves, with their depth and exits, live in biomes.js; this file reads them as a
// graph, holds the difficulty table and checks the kit's rules (tests/validate.mjs).
import { BIOMES, FIRST_BIOME } from './biomes.js';

export const LAYERS = ['start', 'early', 'early-mid', 'boss', 'mid', 'mid-late', 'boss', 'late', 'final boss'];
export const KEYS = { rootcall: 'climb', breaker: 'smash floors' };   // our sigils, in the kit's key terms

// [m] the six difficulty steps; names are ours
export const DIFFICULTY = {
  names: ['First Toll', 'Second Toll', 'Third Toll', 'Fourth Toll', 'Fifth Toll', 'Last Toll'],
  extraLootLevel: [0, 0, 0, 1, 3, 3],
  currencyPasses: [1, 1, 2, 2, 3, 3],
  extraDensity: [0, 0.05, 0.1, 0.1, 0.1, 0.1],
  extraElites: [0, 0, 0, 1, 2, 2],
  // [m] extra rooms at high difficulty (the kit's build step 9); the count is ours
  extraRooms: [0, 0, 0, 1, 1, 2],
  // the rest stop's fountain: 0 intact, 1-2 broken but refills the flask, 3 a small refill, 4+ dry
  fountain: [0, 1, 2, 3, 4, 4],
  // [m] extra life at high difficulty: elites 0.2-0.6, bosses 0.1-0.7
  eliteLife: [0, 0, 0.2, 0.3, 0.45, 0.6],
  bossLife: [0, 0.1, 0.25, 0.4, 0.55, 0.7],
};
export const MAX_DIFFICULTY = 5;
// [m] the rest stop's challenge door: 2-8 minutes, here by the depth of the level before it
export const restMinutes = (depth) => Math.max(2, Math.min(8, 2 + depth));
export const diffStep = (table, d) => DIFFICULTY[table][Math.max(0, Math.min(MAX_DIFFICULTY, d | 0))];

// The exits a biome has at a difficulty step: an exit with minDifficulty only exists from that step.
export function exitsAt(biome, difficulty = 0) {
  return biome.exits.map((e, index) => ({ ...e, index })).filter((e) => (e.minDifficulty || 0) <= difficulty);
}

export function worldGraph(difficulty = MAX_DIFFICULTY) {
  const nodes = Object.values(BIOMES).filter((b) => !b.rest);
  const edges = [];
  for (const b of nodes) {
    for (const e of exitsAt(b, difficulty)) {
      if (!BIOMES[e.to]) continue;
      edges.push({ from: b.id, to: e.to, index: e.index, side: !!e.side, lock: e.gate ? 'key:' + e.gate : e.minDifficulty ? 'difficulty:' + e.minDifficulty : null });
    }
  }
  const layers = [];
  for (const b of nodes) (layers[b.depth] = layers[b.depth] || []).push(b.id);
  return { nodes, edges, layers };
}

// The kit's rules, as a list of problems (empty when the graph follows them).
export function checkWorld() {
  const out = [], G = worldGraph(), { layers, edges } = G;
  const kind = (id) => (BIOMES[id].final ? 'final' : BIOMES[id].boss ? 'boss' : 'biome');
  if (layers.length !== 9) out.push(`${layers.length} layers, the kit has 9 (0-8)`);
  if (!layers[0] || layers[0].length !== 1 || layers[0][0] !== FIRST_BIOME) out.push('depth 0 must hold only the start biome');
  [3, 6, 8].forEach((d) => { if (!(layers[d] || []).every((id) => BIOMES[id].boss)) out.push(`depth ${d} must hold only bosses`); });
  [1, 2, 4, 5, 7].forEach((d) => { if (!(layers[d] || []).length || layers[d].some((id) => BIOMES[id].boss)) out.push(`depth ${d} must hold biomes and no boss`); });
  if (!BIOMES[layers[8]?.[0]]?.final) out.push('depth 8 must be the final boss');
  for (const b of G.nodes) {
    const ex = edges.filter((e) => e.from === b.id), fwd = ex.filter((e) => !e.side), side = ex.filter((e) => e.side);
    if (b.final) { if (ex.length) out.push(`${b.id}: the final boss has exits`); continue; }
    for (const e of fwd) if (BIOMES[e.to].depth !== b.depth + 1) out.push(`${b.id} -> ${e.to} skips a layer`);
    for (const e of side) if (BIOMES[e.to].depth !== b.depth || b.boss) out.push(`${b.id} -> ${e.to} is not a sideways link in one layer`);
    const next = layers[b.depth + 1] || [];
    if (b.boss) { if (fwd.length !== next.length) out.push(`${b.id}: a boss must fan out to every biome of the next band`); }
    else if (kind(next[0]) !== 'biome') { if (fwd.length < 1 || fwd.length > 2) out.push(`${b.id}: ${fwd.length} exits into a boss (1-2)`); }
    else if (ex.length < 2 || ex.length > 4) out.push(`${b.id}: ${ex.length} exits (2-4)`);
    if (ex[0] && ex[0].lock) out.push(`${b.id}: its first exit is locked`);
    if (b.depth > 0 && !edges.some((e) => e.to === b.id && !e.lock)) out.push(`${b.id}: no open way in`);
  }
  const extra = edges.filter((e) => e.index > 0), locked = extra.filter((e) => e.lock);
  if (extra.length && (locked.length / extra.length < 0.3 || locked.length / extra.length > 0.7)) out.push(`${locked.length} of ${extra.length} extra exits locked (about half)`);
  if (edges.filter((e) => e.side).length > 2) out.push('too many sideways links');
  return out;
}

// The routes of one run at a difficulty, with every sigil: how many biomes and bosses each visits.
export function runLengths(difficulty = 0) {
  const G = worldGraph(difficulty), lens = [];
  const walk = (id, seen, biomes, bosses) => {
    const b = BIOMES[id];
    if (b.boss) bosses++; else biomes++;
    if (b.final) { lens.push({ biomes, bosses }); return; }
    for (const e of G.edges.filter((q) => q.from === id && !seen.has(q.to))) walk(e.to, new Set([...seen, e.to]), biomes, bosses);
  };
  walk(FIRST_BIOME, new Set([FIRST_BIOME]), 0, 0);
  return lens;
}
