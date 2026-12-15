// Level structure: a tree of room nodes, built by a per-biome script before any geometry exists.
// It follows the roguevania level kit's structure API (reference/biome-scripts.md), decoded from a
// shipped game:
//
//   node / cross               make nodes (a cross becomes a split once it has 2+ children)
//   a.chain(b)                 b becomes a child of a
//   addBefore / addAfter       insert above a node / between a node and its first child
//   listBetween(s, ends, min)  nodes on the paths from s to each end (s excluded, end included), depth >= min
//   addBetween                 addBefore on ONE uniformly random node of that list: inline, the player must cross it
//   branchBetween              addBetween a new cross and hang the room under it: a dead end
//   branchOrAddBetween         1 in 3 a branch, otherwise inline (the measured `rng % 3 == 0`)
//   addRooms(type, n, ...)     shuffle the slot list once; room i goes before slot i % slots, so a batch spreads out
//   addEliteRoom(p)            with chance p, one elite room inline before a random indoor node at depth >= 2
//   addTeleports(2)            crosses become teleporters, then every room ends within 2 rooms of one
//   addTrialRoom(p)            with chance p, a combat room becomes an arena whose doors lock until it is cleared
//   addTimedBranch(min)        a cross gets a timed door, then a treasure room behind it with two chests
//   addTollBranches(list, d)   hidden branches behind toll doors (difficulty >= n): 0-2 combat rooms, then a chest
//   addStory(lore)             the essential story rooms, then one weighted pick by rarity (100 / 25 / 3)
//
// Because rooms are only ever inserted between named nodes, the spine (entrance -> cross -> exits)
// always survives and every exit stays reachable.
//
// Node types (the kit's names in brackets): entrance, exit, combat, cross [Corridor], teleport,
// treasure, vault [PaidTreasure], cursed [CursedTreasure], shop, elite [EliteRoom], boss, timed [TimedDoor],
// story [Story], and the rest stop's rooms: rest_entrance, rest_forge, rest_collector [Merchant],
// rest_shop [Shop], rest_fountain [Healing], rest_exit.
//
// Node flags: 'trial' (locks until cleared), 'timed' (the treasure behind a timed door), 'hidden'
// (behind a toll door: no teleporter is placed for it, as the kit skips hidden nodes).

import { diffStep } from './world.js';

// Rooms a teleporter goes in front of, and rooms it goes behind when they are leaves (kit pass 2).
// [m] pass 2 places nothing for story, special, elite, timed or paid rooms (pass 3 still covers them)
const DEST = new Set(['shop', 'treasure', 'cursed', 'exit', 'boss']);
const LEAF_TP = new Set(['combat', 'cross', 'entrance']);
// Rooms whose templates already carry a teleporter statue.
export const HAS_TELEPORTER = new Set(['teleport', 'entrance', 'exit']);
// the cross in front of a toll door: a hall, which always has side links
const HALLS = { hall: 1 };

export class Node {
  constructor(s, type, opts = {}) {
    this.s = s; this.type = type; this.id = opts.id || null;
    this.children = []; this.parent = null;
    this.exit = opts.exit ?? -1; this.gate = opts.gate || null;
    this.flags = new Set(opts.flags || []);
    this.data = opts.data || {};                       // what the room holds: lore id, minutes, toll step
    this.constraint = opts.constraint || null;         // overrides the biome's join rule for this node
    this.sideOnly = !!opts.sideOnly;                   // only templates whose links are all side links
    this.kinds = opts.kinds || null;                   // template kinds, in place of the biome's
    s.all.push(this);
    if (this.id) s.byId[this.id] = this;
  }
  setParent(p) {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = p;
    if (p) p.children.push(this);
    return this;
  }
  chain(n) { n.setParent(this); return n; }
  depth() { let d = 0; for (let n = this; n.parent; n = n.parent) d++; return d; }
}

export class Struct {
  constructor(rng) { this.rng = rng; this.all = []; this.byId = {}; this.root = null; this.noTeleport = false; }
  node(type, opts) { const n = new Node(this, type, opts); if (!this.root) this.root = n; return n; }
  cross(id, opts = {}) { return this.node('cross', { id, ...opts }); }
  get(ref) { if (ref instanceof Node) return ref; const n = this.byId[ref]; if (!n) throw new Error('no node ' + ref); return n; }

  listBetween(start, ends, minDist = 0) {
    const s = this.get(start), out = [];
    for (const e of [].concat(ends)) {
      const path = [];
      let n = this.get(e);
      while (n && n !== s) { path.push(n); n = n.parent; }
      if (n !== s) throw new Error('start is not an ancestor of ' + e);
      for (const k of path.reverse()) if (k.depth() >= minDist && !out.includes(k)) out.push(k);
    }
    return out;
  }
  addBefore(n, ref) {
    const r = this.get(ref), p = r.parent;
    if (p) { const i = p.children.indexOf(r); p.children.splice(i, 1, n); n.parent = p; } else this.root = n;
    r.parent = null; r.setParent(n);
    return n;
  }
  addAfter(n, ref) {
    const r = this.get(ref), c = r.children[0];
    n.setParent(r);
    if (c) c.setParent(n);
    return n;
  }
  addBetween(n, start, ends, minDist = 0) {
    const L = this.listBetween(start, ends, minDist);
    if (!L.length) { this.drop(n); return null; }
    return this.addBefore(n, this.rng.pick(L));
  }
  branchBetween(n, start, ends, minDist = 0) {
    const c = this.cross();
    if (!this.addBetween(c, start, ends, minDist)) { this.drop(n); return null; }
    n.setParent(c);
    return n;
  }
  branchOrAddBetween(n, start, ends, minDist = 0) {
    return this.rng.int(0, 2) === 0 ? this.branchBetween(n, start, ends, minDist) : this.addBetween(n, start, ends, minDist);
  }
  addRooms(type, count, start, ends, minDist = 0) {
    const L = this.rng.shuffle(this.listBetween(start, ends, minDist));
    const out = [];
    if (!L.length) return out;
    for (let i = 0; i < count; i++) out.push(this.addBefore(this.node(type), L[i % L.length]));
    return out;
  }
  drop(n) { const i = this.all.indexOf(n); if (i >= 0) this.all.splice(i, 1); }

  // undirected tree distance to the nearest node passing the test (999 if none)
  distanceTo(n, test) {
    const seen = new Set([n]);
    let q = [n], d = 0;
    while (q.length) {
      const nq = [];
      for (const k of q) {
        if (test(k)) return d;
        for (const m of [k.parent, ...k.children]) if (m && !seen.has(m)) { seen.add(m); nq.push(m); }
      }
      q = nq; d++;
    }
    return 999;
  }
  teleDistance(n) { return this.distanceTo(n, (k) => HAS_TELEPORTER.has(k.type)); }

  // The kit's three passes; afterwards every room is within maxDist rooms of a teleporter.
  addTeleports(maxDist = 2) {
    if (this.noTeleport) return;
    const byDepth = () => this.all.filter((n) => !n.flags.has('hidden')).sort((a, b) => a.depth() - b.depth());
    for (const n of byDepth()) if (n.type === 'cross' && n.children.length >= 2 && this.teleDistance(n) >= 2) n.type = 'teleport';
    for (const n of byDepth()) {
      if (this.teleDistance(n) <= maxDist) continue;
      if (n.flags.has('timed')) continue;
      if (DEST.has(n.type) && n.parent) this.addBefore(this.node('teleport'), n);
      else if (LEAF_TP.has(n.type) && !n.children.length) this.addAfter(this.node('teleport'), n);
    }
    for (const n of byDepth()) if (n.parent && this.teleDistance(n) > maxDist) this.addBefore(this.node('teleport'), n);
  }

  // Nodes on the way from the entrance to any exit.
  mainPath() {
    const on = new Set();
    for (const e of this.all) if (e.type === 'exit') for (let n = e; n; n = n.parent) on.add(n);
    return on;
  }
  // In an outdoor biome the path to the first exit runs along the skyline.
  outsidePath() {
    const on = new Set();
    const e = this.all.find((k) => k.type === 'exit' && k.exit === 0);
    for (let n = e; n; n = n.parent) on.add(n);
    return on;
  }

  addEliteRoom(chance, outdoor) {
    if (!this.rng.chance(chance)) return null;
    const outside = outdoor ? this.outsidePath() : new Set();
    const C = this.all.filter((n) => n.parent && n.depth() >= 2 && !outside.has(n) && !n.flags.has('hidden'));
    if (!C.length) return null;
    return this.addBefore(this.node('elite'), this.rng.pick(C));
  }

  // [m] triggered doors: a random combat room on the main path becomes an arena that locks until it
  // is cleared. Its template must have side links only, so every way out can be barred.
  addTrialRoom(chance, outdoor) {
    if (!chance || !this.rng.chance(chance)) return null;
    const main = this.mainPath(), outside = outdoor ? this.outsidePath() : new Set();
    const C = this.all.filter((n) => n.type === 'combat' && main.has(n) && n.depth() >= 2 && !outside.has(n) && n.children.length <= 1);
    if (!C.length) return null;
    const n = this.rng.pick(C);
    n.flags.add('trial'); n.sideOnly = true;
    return n;
  }

  // [m] a timed door branch: a new cross, then the door room, then the treasure behind it (the kit's
  // multi-chest: two chests). The door shuts for good once the run clock passes `minutes`.
  addTimedBranch(minutes, start, ends, minDist = 1, opts = {}) {
    // the door room's links say which side is past the bars (templates.js); the treasure behind it
    // comes in from the side
    const door = this.node('timed', { data: { minutes, ...opts } });
    const room = this.node('treasure', { flags: ['timed'], constraint: 'HorizontalOnly' });
    if (!this.branchBetween(door, start, ends, minDist)) { this.drop(room); return null; }
    door.chain(room);
    return door;
  }

  // [m] hidden doors behind a toll (a difficulty step): each needs difficulty >= n and holds 0, 1 or
  // 2 combat rooms (weights 15 / 8 / 1), then the reward. A cross goes in front of each, and no two
  // doors sit within 3 rooms of each other.
  addTollBranches(steps, difficulty, start, ends, minDist = 2) {
    const made = [];
    for (const n of steps || []) {
      if (difficulty < n) continue;
      const slots = this.rng.shuffle(this.listBetween(start, ends, minDist))
        .filter((k) => !k.flags.has('hidden') && this.distanceTo(k, (m) => m.data.toll !== undefined) > 3);
      if (!slots.length) continue;
      const c = this.addBefore(this.cross(null, { kinds: HALLS }), slots[0]);
      const inner = this.rng.weighted([{ v: 0, w: 15 }, { v: 1, w: 8 }, { v: 2, w: 1 }]).v;
      let at = c, first = null;
      for (let k = 0; k <= inner; k++) {
        const room = this.node(k < inner ? 'combat' : 'treasure', { flags: ['hidden'] });
        if (!first) { first = room; room.data.toll = n; room.constraint = 'HorizontalOnly'; }
        at = at.chain(room);
      }
      made.push(first);
    }
    return made;
  }

  // [m] story rooms: every essential one, then one weighted pick by rarity (100 / 25 / 3), at depth
  // >= 3, inline or on a side branch (branchOrAddBetween; outdoors inline on the skyline).
  addStory(lore, start, ends, outdoor) {
    if (!lore || !lore.length) return [];
    const W = { common: 100, rare: 25, legendary: 3 };
    const picks = lore.filter((l) => l.rarity === 'essential');
    const pool = lore.filter((l) => W[l.rarity]);
    if (pool.length) picks.push(this.rng.weighted(pool.map((l) => ({ v: l, w: W[l.rarity] }))).v);
    const out = [];
    for (const l of picks) {
      // outdoors it is a skyline room (an open span) inline on the way, with the stone on its floor
      const n = this.node('story', { data: { lore: l.id }, kinds: outdoor ? { span: 1 } : null });
      if (this[outdoor ? 'addBetween' : 'branchOrAddBetween'](n, start, ends, 3)) out.push(n);
    }
    return out;
  }
  count(type) { return this.all.filter((n) => n.type === type).length; }
}

// The biome script, in the kit's build order [m]:
//   1. main rooms       entrance -> cross -> exit 0, plus one more exit off the cross for each extra exit
//                       (a gated exit room is its own gate)
//   2. secondary rooms  combat rooms spread along the spine, reward rooms inline 2/3 of the time and on a
//                       dead end 1/3; at high difficulty extra combat rooms (the kit's step 9)
//   3. triggered doors  a combat room becomes an arena that locks until cleared (script.trial)
//   4. elite room       at most one
//   5. timed doors      a cross, a timed door, a treasure behind it (script.timed: minutes)
//   7. finalize         hidden branches behind toll doors (script.tolls: the difficulty each needs)
//   8. story rooms      essential, then one weighted pick (script.lore)
//   6. teleporters      run last here, so every room but the hidden ones ends within 2 rooms of one
// Boss levels are fixed paths with no teleporters; the rest stop has its own fixed path (restTree).
// difficulty: an exit with minDifficulty above it is not built (world.js); exit rooms keep their index
export function buildTree(biome, rng, difficulty = 0, ctx = {}) {
  const s = new Struct(rng);
  if (biome.rest) return restTree(s, biome, ctx);
  if (biome.fixed) {
    s.noTeleport = true;
    let prev = null;
    for (const step of biome.fixed) {
      const n = s.node(step.role, { exit: step.role === 'boss' ? 0 : -1 });
      if (prev) prev.chain(n);
      prev = n;
    }
    return s;
  }
  const sc = biome.script;
  // 1. main rooms
  const start = s.node('entrance', { id: 'start' });
  const x = start.chain(s.cross('cross'));
  const live = biome.exits.map((ex, i) => ({ ex, i })).filter((o) => (o.ex.minDifficulty || 0) <= difficulty);
  // an outdoor biome's spine is the skyline, one room wide: its other exits drop below it later
  const below = biome.outdoor ? live.filter((o) => o.i > 0) : [];
  const ends = live.filter((o) => !below.includes(o))
    .map(({ ex, i }) => { x.chain(s.node('exit', { id: 'exit' + i, exit: i, gate: ex.gate || null })); return 'exit' + i; });
  // 2. secondary rooms
  s.addRooms('combat', rng.int(sc.combat[0], sc.combat[1]), 'start', ends, 1);
  for (const r of sc.rewards) {
    const n = Array.isArray(r.count) ? rng.int(r.count[0], r.count[1]) : (r.count ?? 1);
    for (let i = 0; i < n; i++) {
      if (r.chance !== undefined && !rng.chance(r.chance)) continue;
      const op = r.op || 'branchOrAddBetween';
      s[op](s.node(r.type), 'start', ends, r.minDist ?? 1);
    }
  }
  if (below.length) {
    // each hangs off its own skyline room, a combat room then the exit, like a dead end that goes on
    const spine = rng.shuffle([...s.mainPath()].filter((n) => n.type === 'combat' && n.children.length === 1));
    below.forEach(({ ex, i }, k) => {
      const at = spine[k % Math.max(1, spine.length)] || x;
      at.chain(s.node('combat')).chain(s.node('exit', { id: 'exit' + i, exit: i, gate: ex.gate || null }));
    });
  }
  // [m] high difficulty adds rooms (the kit's step 9, run here so the teleporter rule still covers them)
  s.addRooms('combat', diffStep('extraRooms', difficulty), 'start', ends, 1);
  // 3. triggered doors
  s.addTrialRoom(sc.trial ?? 0, biome.outdoor);
  // 4. elite room
  if (!s.addEliteRoom(sc.eliteRoom ?? 0, biome.outdoor) && biome.guardianSigil) {
    // the guardian carries a sigil the world graph needs: it must exist, so fall back to a dead end
    s.branchBetween(s.node('elite'), 'start', ends, 2);
  }
  // 5. timed doors (indoors: the door bars a side link)
  if (sc.timed && !biome.outdoor) s.addTimedBranch(sc.timed, 'start', ends, 1);
  // 7. hidden branches behind toll doors
  if (!biome.outdoor) s.addTollBranches(sc.tolls, difficulty, 'start', ends, 2);
  // 8. story rooms
  s.addStory(biome.lore, 'start', ends, biome.outdoor);
  // 6. teleporters
  s.addTeleports(2);
  return s;
}

// [m] The rest stop: a fixed path, entrance -> forge -> collector (spends resonance on permanent
// unlocks) -> perk shop -> healing fountain -> exit, with no teleporters. Inline after the entrance a
// challenge door: a timed door that stays open only if the level before was cleared in time
// (2-8 minutes by depth: restMinutes in world.js; the game opens or bars it when the stop is loaded).
// The kit's bank and perfect-kill door are not in this game.
function restTree(s, biome, ctx) {
  s.noTeleport = true;
  const start = s.node('rest_entrance', { id: 'start' });
  let at = start;
  for (const t of ['rest_forge', 'rest_collector', 'rest_shop', 'rest_fountain']) at = at.chain(s.node(t));
  at.chain(s.node('rest_exit', { id: 'exit' }));
  const door = start.chain(s.node('timed', { data: { minutes: ctx.restMinutes ?? 2, rest: true } }));
  door.chain(s.node('treasure', { flags: ['timed'] }));
  return s;
}
