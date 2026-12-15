// Enemy placement, following the roguevania level kit (reference/enemies.md, decoded from a shipped game).
//
//   platforms: maximal runs of floor inside combat rooms, at least 4 cells wide, with their headroom;
//              a no-enemy zone (template glyph 'x') cuts a run
//   budgets:   per platform  pfMax   = max(1, round(wid / 6 * (0.6 + 0.4 * density)))
//              per room      roomMax = (2 + 0.55 * platforms + sum(width) / 30) * density
//              per level     total   = max(sum(roomMax), the level's floor)   (32 in the first biome)
//   roster:    each row, in order, gets round(total * U(0.95, 1.05) * qf / sum(qf)) enemies (at least 1,
//              at most maxSpawn), so the first row (the biome's signature enemy) picks its platforms first
//   platform:  hard limits (width, headroom, combat rooms before, room budget still open, platform budget,
//              per-room and per-platform caps, distance from its own kind, a ceiling over every column
//              for ceiling types), then the best of
//              0.6 * wid - 10 * enemies already there + rand(10), -15 if wid < 7 (+10 for small-ledge types)
//   position:  n enemies share a platform evenly, spacing (wid - 2) / n, centred, +-1 jitter; a pack of
//              min + rand(max - min) stands together
//   tiers:     level tier + extraTiers * room depth / deepest room
//   elites:    one wandering elite with chance eliteWander, plus the difficulty's extra elites;
//              candidates at depth >= 3, spread apart
//
// Templates carry no enemy markers: the generator puts every enemy. Only the elite shrine (E) and the
// boss (B) spots are fixed by hand.
import { T, SPIKE, isSolidTile, isOneWayTile, isLadderTile, F_SECRET, F_NOMOB } from './tiles.js';

export const MIN_PLATFORM = 4;

// What each of our enemies needs, in the kit's archetype terms.
//   minPf    narrowest platform it will stand on (0 for flyers)
//   pfCost   share of the platform and room budget it uses
//   head     headroom in cells it needs above the floor
//   small    a small-ledge type (perches): +10 on platforms under 7 cells, -5 on ones over 10
//   pack     [min, max): it stands in a pack of min + rand(max - min) (the kit's packSize; max exclusive)
//   fly      spawns in the air above the platform
//   ceiling  hangs from a ceiling 4-9 cells above the platform
//   elite    can be promoted to a wandering elite
export const ARCHETYPES = {
  husk:      { arch: 'melee walker', minPf: 8, pfCost: 1, head: 2, elite: true },
  lunger:    { arch: 'charger', minPf: 10, pfCost: 1, head: 2, elite: true },
  warden:    { arch: 'shielder', minPf: 10, pfCost: 1.4, head: 2, elite: true },
  thrall:    { arch: 'mini heavy', minPf: 10, pfCost: 2, head: 3, elite: true },
  archer:    { arch: 'ranged', minPf: 5, pfCost: 1, head: 2, small: true, elite: true },
  tallow:    { arch: 'bomber', minPf: 6, pfCost: 1.5, head: 2, small: true, elite: true },
  chanter:   { arch: 'support', minPf: 5, pfCost: 1.5, head: 2, small: true, elite: true },
  skitter:   { arch: 'swarm', minPf: 6, pfCost: 1, head: 1, pack: [2, 4] },
  gloomwing: { arch: 'flyer', minPf: 0, pfCost: 0.3, head: 4, fly: true },
  spitter:   { arch: 'ceiling turret', minPf: MIN_PLATFORM, pfCost: 1, head: 4, ceiling: true },
};

// Walkable floor runs in the combat rooms.
export function findPlatforms(level, rooms) {
  const { w: W, tiles, flags } = level;
  const at = (x, y) => tiles[y * W + x];
  const walkable = (x, y) => {
    const t = at(x, y);
    if (isSolidTile(t) || t === SPIKE || isLadderTile(t) || (flags[y * W + x] & (F_SECRET | F_NOMOB))) return false;
    const dn = at(x, y + 1);
    return (isSolidTile(dn) || isOneWayTile(dn)) && !isSolidTile(at(x, y - 1));
  };
  const out = [];
  for (const r of rooms) {
    for (let y = r.y + 1; y < r.y + r.h - 1; y++) {
      let x0 = -1;
      for (let x = r.x + 1; x <= r.x + r.w - 1; x++) {
        const ok = x < r.x + r.w - 1 && walkable(x, y);
        if (ok && x0 < 0) x0 = x;
        if (!ok && x0 >= 0) {
          const wid = x - x0;
          if (wid >= MIN_PLATFORM) {
            // headroom over the middle of the run, and whether it ends at a ceiling
            const mid = x0 + (wid >> 1);
            let hh = 0;
            while (y - hh > r.y && !isSolidTile(at(mid, y - hh))) hh++;
            // [m] a ceiling type needs a ceiling over every column, inside the same room and clear of no-enemy zones
            let roofed = true;
            for (let cx = x0; cx < x && roofed; cx++) {
              let k = y; while (k > r.y && !isSolidTile(at(cx, k))) { if (flags[k * W + cx] & F_NOMOB) roofed = false; k--; }
              if (!isSolidTile(at(cx, k)) || k < r.y) roofed = false;
            }
            out.push({ room: r, left: x0, wid, y, head: hh, roofed, mobs: [] });
          }
          x0 = -1;
        }
      }
    }
  }
  return out;
}

// rows, in roster order (signature enemy first):
//   { type, qf, maxSpawn?, maxPerRoom?, maxPerPlatform?, minDist? (cells between two enemies of this
//     type: platform centres when choosing, final positions after), minCombatBefore?/maxCombatBefore? (combat rooms on the way in), spawnChance? }
// o: { roster, density, tier, extraTiers, minTotal, eliteWander, extraElites, combatBefore: Map(room -> n) }
export function placeEnemies(level, rooms, rng, o) {
  const density = o.density ?? 1, levelTier = o.tier ?? 1, extraTiers = o.extraTiers ?? 0;
  const rows = o.roster.map((r) => ({ ...ARCHETYPES[r.type], ...r }));
  const P = findPlatforms(level, rooms);
  const byRoom = new Map();
  for (const p of P) { if (!byRoom.has(p.room)) byRoom.set(p.room, []); byRoom.get(p.room).push(p); }
  const pfMax = new Map(P.map((p) => [p, Math.max(1, Math.round(p.wid / 6 * (0.6 + 0.4 * density)))]));
  const roomMax = new Map(), roomUsed = new Map(), roomType = new Map();
  let total = 0;
  for (const [r, ps] of byRoom) {
    const m = (2 + 0.55 * ps.length + ps.reduce((s, p) => s + p.wid, 0) / 30) * density;
    roomMax.set(r, Math.round(m)); roomUsed.set(r, 0); roomType.set(r, {});
    total += m;
  }
  // [m] the level's floor (normal levels only)
  const budget = total;
  if (o.minTotal) total = Math.max(total, o.minTotal);
  const before = (r) => (o.combatBefore ? o.combatBefore.get(r) ?? 0 : r.depth || 0);
  const centre = (p) => p.left + p.wid / 2;
  const holding = new Map();         // type -> platforms holding it
  const sumQF = rows.reduce((s, x) => s + x.qf, 0);
  for (const row of rows) {
    let n = Math.round(total * rng.float(0.95, 1.05) * row.qf / sumQF);
    if (row.qf > 0 && n === 0) n = 1;
    if (row.maxSpawn) n = Math.min(n, row.maxSpawn);
    let list = rng.shuffle(P.slice());
    if (!holding.has(row.type)) holding.set(row.type, []);
    const mine = holding.get(row.type);
    for (let i = 0; i < n; i++) {
      if (row.spawnChance != null && rng.float() > row.spawnChance) continue;
      // [m] a platform that fails a hard limit leaves this row's list for good; the room test is the
      // kit's: the budget already used must still be under the room's maximum
      list = list.filter((p) => p.wid >= row.minPf && p.head >= row.head
        && (!row.ceiling || (p.roofed && p.head >= 4))
        && (row.minCombatBefore == null || before(p.room) >= row.minCombatBefore)
        && (row.maxCombatBefore == null || before(p.room) <= row.maxCombatBefore)
        && roomUsed.get(p.room) < roomMax.get(p.room) && pfMax.get(p) >= row.pfCost
        && (roomType.get(p.room)[row.type] || 0) < (row.maxPerRoom ?? 99)
        && p.mobs.filter((m) => m.type === row.type).length < (row.maxPerPlatform ?? 99)
        && (!row.minDist || mine.every((q) => q === p || Math.hypot(centre(q) - centre(p), q.y - p.y) >= row.minDist)));
      if (!list.length) break;
      let best = null, bs = -1e9;
      for (const p of list) {
        const s = 0.6 * p.wid - 10 * p.mobs.length + rng.int(0, 9)
          + (row.small ? (p.wid < 7 ? 10 : p.wid > 10 ? -5 : 0) : (p.wid < 7 ? -15 : 0));
        if (s > bs) { bs = s; best = p; }
      }
      best.mobs.push(row);
      if (!mine.includes(best)) mine.push(best);
      pfMax.set(best, pfMax.get(best) - row.pfCost);
      roomUsed.set(best.room, roomUsed.get(best.room) + row.pfCost);
      const rt = roomType.get(best.room); rt[row.type] = (rt[row.type] || 0) + 1;
    }
  }
  const maxD = Math.max(1, ...rooms.map((r) => r.depth || 0));
  const mobs = [];
  for (const p of P) {
    const n = p.mobs.length;
    if (!n) continue;
    const sp = (p.wid - 2) / n;
    rng.shuffle(p.mobs);
    p.mobs.forEach((row, i) => {
      const cx = Math.round(Math.floor(p.left + p.wid / 2) - (n - 1) * sp / 2 + i * sp) + (sp > 2 ? rng.int(-1, 1) : 0);
      const tier = levelTier + Math.round(extraTiers * (p.room.depth || 0) / maxD);   // [m] whole tiers
      const base = { enemy: row.type, room: p.room.id, tier, elite: false, canBeElite: !!row.elite, cx, cy: p.y, minDist: row.minDist || 0 };
      const px = (cx + 0.5) * T, floorY = (p.y + 1) * T;
      if (row.fly) mobs.push({ ...base, x: px, y: floorY - Math.min(3, p.head - 1) * T, air: true });
      else if (row.ceiling) mobs.push({ ...base, x: px, y: floorY, ceiling: true });
      else {
        const k = row.pack ? row.pack[0] + rng.int(0, Math.max(0, row.pack[1] - row.pack[0] - 1)) : 1;
        for (let j = 0; j < k; j++) mobs.push({ ...base, x: px + (j - (k - 1) / 2) * 16, y: floorY, canBeElite: j === 0 && !!row.elite });
      }
    });
  }
  // [kit] a minimum distance between enemies of the same type. The platform test above works on platform
  // centres and lets two share a platform; on the long platforms of big rooms the spread can then bring
  // them closer, so the final positions decide: a later one too close to a kept one is not placed.
  const near = {};
  for (let i = 0; i < mobs.length; i++) {
    const m = mobs[i], md = m.minDist;
    delete m.minDist;
    if (!md) continue;
    const kept = (near[m.enemy] = near[m.enemy] || []);
    if (kept.some((q) => Math.hypot(q.x - m.x, q.y - m.y) / T < md)) { mobs.splice(i--, 1); continue; }
    kept.push(m);
  }
  // wandering elites
  const nElite = (rng.chance(o.eliteWander ?? 0) ? 1 : 0) + (o.extraElites || 0);
  const elites = [];
  for (let k = 0; k < nElite; k++) {
    let best = null, bs = -1e9;
    for (const m of mobs) {
      if (!m.canBeElite || m.elite) continue;
      const r = rooms.find((q) => q.id === m.room);
      if ((r.depth || 0) < 3) continue;
      let s = rng.float();
      for (const e of elites) { const d = Math.hypot(e.cx - m.cx, e.cy - m.cy); s -= d < 10 ? 100 : d < 20 ? 20 : d < 40 ? 5 : 0; }
      if (s > bs) { bs = s; best = m; }
    }
    if (best) { best.elite = true; best.tier += 1; elites.push(best); }
  }
  return { mobs, platforms: P.length, budget: Math.round(budget), total: Math.round(total), roomMax, roomUsed };
}
