// The run economy, following the roguevania level kit (reference/loot-economy.md, decoded from a
// shipped game). [m] marks the kit's measured numbers; everything else is ours.
//
// planLoot() runs once per level, after the enemies are placed and before the level is dressed, and
// writes what every source holds onto its spawn:
//   gold      budget = minGold by depth [m]; two hidden gems come off it first, then 500 per elite,
//             then about half of what is left goes to kills, and the rest lies in piles of ~350 [m]
//   currency  resonance: one pass of round(enemies x (1 +- 0.2 rand) x (1 + biome bonus) x 0.25),
//             one unit per enemy; 7 per elite; bosses 20 / 40 [m]
//   items     0 / 1 / 2 on enemies (weights 200 / 15 / 3), one healing carrier (+1 at 5%), one item
//             per elite at +2 (6% legendary), chests at +1, cursed chests at +1 upgraded [m]
//   scrolls   scroll spots are single-stat; up to 2 are two-stat scrolls
//   altar     a legendary altar with chance 0.02 + 0.15 x levels without one so far [m]
//   blueprints two passes; each type with N enemies drops one with p = 1 - (1 - chance)^N [m]
// The game reads these when an enemy dies or a chest opens (game.js, enemies.js).
import { ParkMiller } from '../core/util.js';
import { diffStep } from './world.js';

export const LOOT = {
  // gold
  minGold: [2500, 2500, 3000, 2500, 3000, 3500, 3000, 4000, 3000],   // [m] by depth 0-8 (the kit's per-level table)
  gem: { small: 100, medium: 250, big: 500, huge: 1000 },   // ours: the kit gives no gem values
  hiddenMediumChance: 0.3,                         // [m] gems in walls: one small, then 30% medium else small
  eliteGold: 500, eliteSpread: 0.1,                // [m] 500 x U(0.9, 1.1)
  minPerEnemy: 20, killShare: [0.5, 0.6], perEnemySpread: 0.05,   // [m]
  pile: 350, pileSpread: 0.1,                      // [m]
  pickupsPerEnemy: 6,                              // [m] an enemy's gold drops as up to 6 pickups
  // currency (resonance)
  currencyRatio: 0.25, currencySpread: 0.2,                        // [m] passes by difficulty: world.js
  eliteCurrency: 7, bossCurrency: { founder: 20, gaoler: 30, hierophant: 40 }, // [m] bosses 5-40, final bosses 40
  chestCurrencyChance: 0.15, chestCurrency: 5, mimicChance: 0.04, mimicCurrency: 8,   // [m]
  // items
  itemsOnEnemies: [{ v: 0, w: 200 }, { v: 1, w: 15 }, { v: 2, w: 3 }],   // [m]
  itemSplit: [{ v: 'weapon', w: 20 }, { v: 'skill', w: 20 }],          // [m] 20 : 20 (we have no trinkets)
  healExtraChance: 0.05, healSplit: [{ v: 'small', w: 100 }, { v: 'large', w: 30 }],   // [m]
  eliteLegendary: 0.06,                            // [m] one elite carries a legendary
  cursedSplit: [{ v: 'weapon', w: 3 }, { v: 'skill', w: 2 }], cursedHugeGem: 0.25,     // [m]
  bonus: { enemy: 0, healing: 0, boss: 1, chest: 1, altar: 1, elite: 2, shop: 2, cursedChest: 1, timedDoor: 2 },   // [m] item level bonus
  qualityLevels: 2,                                // [m] each quality upgrade is +2 adjusted levels
  altar: { base: 0.02, perMiss: 0.15, minDepth: 2 },   // [m] not near the entrance
  // scrolls
  twoStatMax: 2, twoStatChance: 0.4,               // [m] 0-2 two-stat scrolls per biome
  minScrolls: 3,                                   // [m] about 22 a run: 3 a biome and 2 a boss
  pairBias: [100, 10], pairBiasStep: 40,           // [m] pairs without your lowest stat 100 : 10
  // blueprints
  blueprintChance: { always: 1, common: 0.1, uncommon: 0.017, rare: 0.004, legendary: 0.0003 },   // [m]
  blueprintPasses: 2,                              // [m]
  // shops
  shopBase: { melee: 1750, ranged: 2000, shield: 1500, skill: 2000, grenade: 1800, trap: 1500, trinket: 5000 },   // [m]
  shopPerPage: 3, weaponShop: 0.5, shopStreak: 0.25,   // [m]
  itemLevelPrice: 100,                             // [m] +100 per item level above 1
  // the forge
  forge: { tierCost: [500, 3000, 10000], step: 0.05, caps: [1, 0.5, 0], reroll: [0.05, 0.08], refine: [0.025, 0.075] },   // [m] caps at difficulty 0
};

// Biome currency bonus, 0-0.8 in the kit [m]; deeper and more hidden biomes pay more.
export const BIOME_LOOT = {
  undercroft: { currencyBonus: 0 }, rookery: { currencyBonus: 0.2 }, sump: { currencyBonus: 0.4 },
  chandlery: { currencyBonus: 0.2 }, gallows: { currencyBonus: 0.5 },
  founder: { currencyBonus: 0 }, foundry: { currencyBonus: 0.4 }, reliquary: { currencyBonus: 0.8 },
  weir: { currencyBonus: 0.3 }, scriptorium: { currencyBonus: 0.8 }, gaol: { currencyBonus: 0 }, bellframe: { currencyBonus: 0.3 }, crown: { currencyBonus: 0 },
};

// Which enemy carries which blueprint, at what rarity. Bosses always drop theirs.
export const BLUEPRINTS = {
  husk: [['cleaver', 'common']], lunger: [['pike', 'common']], tallow: [['rimeflask', 'common']], spitter: [['totem', 'common']],
  archer: [['rime', 'uncommon']], warden: [['knell', 'uncommon']], chanter: [['ghoststep', 'uncommon']],
  thrall: [['cannon', 'uncommon']], gloomwing: [['lash', 'uncommon']], skitter: [],
};
export const BOSS_BLUEPRINT = { founder: 'maul', gaoler: 'lash' };

// [m] below 10 round up; below 500 to 10; below 5,000 to 50; otherwise to 100
export const prettify = (x) => (x < 10 ? Math.ceil(x) : x < 500 ? Math.round(x / 10) * 10 : x < 5000 ? Math.round(x / 50) * 50 : Math.round(x / 100) * 100);
// [m] price = prettify(base x (1 + sum of affix cost impacts) + 100 x (itemLevel - 1))
export const priceOf = (base, affixCost, itemLevel) => prettify(Math.round(base * (1 + affixCost) + LOOT.itemLevelPrice * (itemLevel - 1)));
// [m] about 1 + 0.75 x depth, plus the difficulty step's extra loot level
export const lootLevelAt = (depth, difficulty = 0) => Math.round(1 + 0.75 * depth) + diffStep('extraLootLevel', difficulty);
export const depthOf = (biome) => Math.max(0, biome.depth || 0);
export const minGoldAt = (depth) => LOOT.minGold[Math.min(LOOT.minGold.length - 1, depth)];
// Gold piles in pickups: up to 6 per enemy.
export const goldPickups = (amount) => Math.max(1, Math.min(LOOT.pickupsPerEnemy, Math.round(amount / 6)));
// The chance each forge tier gives an item one more quality step, from the steps bought.
export const forgeChances = (steps = [0, 0, 0]) => LOOT.forge.caps.map((cap, k) => Math.min(cap, (steps[k] || 0) * LOOT.forge.step));
export const forgeStepCost = (k) => Math.round(LOOT.forge.tierCost[k] * LOOT.forge.step);

const U = (rng, spread) => 1 - spread + 2 * spread * rng.next();
const weighted = (rng, list) => { let t = 0; for (const o of list) t += o.w; let r = rng.next() * t; for (const o of list) { r -= o.w; if (r < 0) return o.v; } return list[list.length - 1].v; };

// ctx: { found: blueprint ids already found, altarMisses, floorSpot(level, room, rng, spawns) }
export function planLoot(level, biome, seed, ctx = {}) {
  const rng = new ParkMiller(((seed ^ 0x10075) >>> 0) + 1);
  const difficulty = ctx.difficulty || 0;
  // a rest stop pays at the depth of the level before it
  const depth = biome.rest ? Math.max(0, ctx.restDepth || 0) : depthOf(biome), lootLevel = lootLevelAt(depth, difficulty), minGold = minGoldAt(depth);
  const out = level.loot = {
    depth, lootLevel, minGold,
    gold: { gems: 0, elites: 0, enemies: 0, perEnemy: 0, piles: 0, pileCount: 0, boss: 0 },
    currency: { enemies: 0, elites: 0, boss: 0, chests: 0 },
    items: [], blueprints: [], twoStat: 0, altar: false, altarChance: 0,
  };
  const spawns = level.spawns;
  const timedRoom = new Set(level.rooms.filter((r) => (r.flags || []).includes('timed')).map((r) => r.id));
  // [m] a chest behind a timed door holds +2 item levels
  const chestLevel = (s) => lootLevel + (timedRoom.has(s.room) ? LOOT.bonus.timedDoor : LOOT.bonus.chest);
  if (biome.rest) {
    // the rest stop has no gold budget: only the chests behind its challenge door
    out.minGold = 0;
    for (const s of spawns) if (s.type === 'chest') { s.item = weighted(rng, LOOT.itemSplit); s.level = chestLevel(s); s.currency = 0; out.items.push({ src: 'timed', item: s.item, level: s.level }); }
    return out;
  }
  const mobs = spawns.filter((s) => s.type === 'enemy');
  const elites = mobs.filter((s) => s.elite), regular = mobs.filter((s) => !s.elite);
  for (const m of mobs) { m.gold = 0; m.currency = 0; m.carry = []; }
  const drop = new Set();
  let budget = minGold;

  const boss = spawns.find((s) => s.type === 'boss');
  if (boss) {
    // [m] boss levels put the whole budget on the boss as gems, a third in each size
    boss.gems = [];
    for (const size of ['small', 'medium', 'big']) {
      const n = Math.floor(budget / (3 * LOOT.gem[size]));
      for (let i = 0; i < n; i++) { boss.gems.push(size); out.gold.boss += LOOT.gem[size]; }
    }
    boss.currency = LOOT.bossCurrency[boss.boss] ?? 20; out.currency.boss = boss.currency;
    boss.blueprint = BOSS_BLUEPRINT[boss.boss] && !(ctx.found || []).includes(BOSS_BLUEPRINT[boss.boss]) ? BOSS_BLUEPRINT[boss.boss] : null;
    if (boss.blueprint) out.blueprints.push(boss.blueprint);
    boss.lootLevel = lootLevel + LOOT.bonus.boss;
    for (const s of spawns) if (s.type === 'brass' || s.type === 'gem') drop.add(s);
    budget = 0;
  } else {
    // 1. hidden gems come off the budget first
    const gems = rng.shuffle(spawns.filter((s) => s.type === 'gem'));
    gems.forEach((s, i) => {
      if (i > 1) { drop.add(s); return; }
      s.size = i === 0 ? 'small' : rng.chance(LOOT.hiddenMediumChance) ? 'medium' : 'small';
      s.amount = LOOT.gem[s.size]; budget -= s.amount; out.gold.gems += s.amount;
    });
    // 2. elites
    for (const e of elites) { e.gold = Math.round(LOOT.eliteGold * U(rng, LOOT.eliteSpread)); budget -= e.gold; out.gold.elites += e.gold; }
    // 3. about half of what is left goes to kills
    if (regular.length) {
      const share = LOOT.killShare[0] + (LOOT.killShare[1] - LOOT.killShare[0]) * rng.next();
      // the kit's 20-a-kill floor, but never past the budget (a crowded high-difficulty level)
      const per = Math.min(Math.max(LOOT.minPerEnemy, Math.round(budget * share / (regular.length + elites.length))),
        Math.floor(Math.max(0, budget) / (regular.length * (1 + LOOT.perEnemySpread))));
      out.gold.perEnemy = per;
      for (const m of regular) { m.gold = Math.round(per * U(rng, LOOT.perEnemySpread)); budget -= m.gold; out.gold.enemies += m.gold; }
    }
    // 4. the rest lies in piles of about 350, on the rooms' brass spots first, then in random rooms
    const spots = rng.shuffle(spawns.filter((s) => s.type === 'brass'));
    let n = budget > 0 ? Math.max(1, Math.round(budget / (LOOT.pile * U(rng, LOOT.pileSpread)))) : 0;
    const rooms = level.rooms.filter((r) => r.role !== 'secret' && r.role !== 'shop' && r.role !== 'boss');
    const piles = [];
    for (let i = 0; i < n; i++) {
      let s = spots[i];
      if (!s && ctx.floorSpot && rooms.length) {
        for (let k = 0; k < 8 && !s; k++) {
          const room = rng.pick(rooms), c = ctx.floorSpot(level, room, rng, spawns, true);
          if (c) { s = { type: 'brass', x: (c.x + 0.5) * 24, y: (c.y + 1) * 24, room: room.id, pile: true }; spawns.push(s); }
        }
      }
      if (s) piles.push(s);
    }
    for (let i = piles.length; i < spots.length; i++) drop.add(spots[i]);
    if (piles.length) {
      const each = Math.floor(budget / piles.length);
      piles.forEach((s, i) => { s.amount = i === piles.length - 1 ? budget - each * (piles.length - 1) : each; });
      out.gold.piles = budget; out.gold.pileCount = piles.length;
    }
  }
  out.gold.total = out.gold.gems + out.gold.elites + out.gold.enemies + out.gold.piles + out.gold.boss;

  // currency: one unit to each of round(N x ...) different enemies, per pass
  const bonus = (BIOME_LOOT[biome.id] || {}).currencyBonus || 0;
  for (let p = 0; p < diffStep('currencyPasses', difficulty) && regular.length; p++) {
    const k = Math.round(regular.length * (1 + (rng.chance(0.5) ? 1 : -1) * LOOT.currencySpread * rng.next()) * (1 + bonus) * LOOT.currencyRatio);
    const order = rng.shuffle(regular.slice());
    for (let i = 0; i < k; i++) { order[i % order.length].currency++; out.currency.enemies++; }
  }
  for (const e of elites) { e.currency = LOOT.eliteCurrency; out.currency.elites += e.currency; }

  // items carried by enemies
  if (regular.length) {
    const k = weighted(rng, LOOT.itemsOnEnemies), order = rng.shuffle(regular.slice());
    for (let i = 0; i < k && i < order.length; i++) {
      const c = { item: weighted(rng, LOOT.itemSplit), level: lootLevel + LOOT.bonus.enemy };
      order[i].carry.push(c); out.items.push({ src: 'enemy', ...c });
    }
    const heals = 1 + (rng.chance(LOOT.healExtraChance) ? 1 : 0);
    for (let i = 0; i < heals; i++) { const c = { food: weighted(rng, LOOT.healSplit) }; rng.pick(regular).carry.push(c); out.items.push({ src: 'healing', ...c }); }
  }
  const legend = elites.length && rng.chance(LOOT.eliteLegendary) ? rng.pick(elites) : null;
  for (const e of elites) {
    const c = { item: 'weapon', level: lootLevel + LOOT.bonus.elite, legendary: e === legend };
    e.carry.push(c); out.items.push({ src: 'elite', ...c });
  }

  // chests
  for (const s of spawns) {
    if (s.type === 'chest') {
      s.item = weighted(rng, LOOT.itemSplit); s.level = chestLevel(s); s.currency = 0;
      if (rng.chance(LOOT.mimicChance)) { s.mimic = true; s.currency = LOOT.mimicCurrency; } else if (rng.chance(LOOT.chestCurrencyChance)) s.currency = LOOT.chestCurrency;
      out.currency.chests += s.currency; out.items.push({ src: s.mimic ? 'mimic' : timedRoom.has(s.room) ? 'timed' : 'chest', item: s.item, level: s.level });
    } else if (s.type === 'cursedChest') {
      s.item = weighted(rng, LOOT.cursedSplit); s.level = lootLevel + LOOT.bonus.cursedChest; s.quality = 1;
      s.gem = rng.chance(LOOT.cursedHugeGem) ? 'huge' : 'big';
      out.items.push({ src: 'cursed', item: s.item, level: s.level, quality: 1 });
    } else if (s.type === 'shopItem') s.level = lootLevel + LOOT.bonus.shop;
  }

  // [m] a difficulty step adds one more stat scroll to a biome, on a floor in a random room
  out.bonusScroll = false;
  if (biome.bonusScrollFrom && difficulty >= biome.bonusScrollFrom && ctx.floorSpot) {
    const rooms = rng.shuffle(level.rooms.filter((r) => r.role === 'combat' || r.role === 'treasure' || r.role === 'vault'));
    for (const room of rooms) {
      const c = ctx.floorSpot(level, room, rng, spawns);
      if (c) { spawns.push({ type: 'scroll', x: (c.x + 0.5) * 24, y: (c.y + 1) * 24, room: room.id, bonus: true }); out.bonusScroll = true; break; }
    }
  }
  // [m] a run carries about 22 scrolls (13 single + 9 two-stat): with two from each boss, a biome needs
  // at least 3, so a biome whose rooms hold fewer gets the rest on floors in random rooms
  if (!boss && !biome.rest && ctx.floorSpot) {
    const rooms = rng.shuffle(level.rooms.filter((r) => r.role === 'combat' || r.role === 'treasure' || r.role === 'vault'));
    for (const room of rooms) {
      if (spawns.filter((q) => q.type === 'scroll').length >= LOOT.minScrolls) break;
      const c = ctx.floorSpot(level, room, rng, spawns);
      if (c) spawns.push({ type: 'scroll', x: (c.x + 0.5) * 24, y: (c.y + 1) * 24, room: room.id });
    }
  }
  out.scrolls = spawns.filter((q) => q.type === 'scroll').length;
  // scrolls: up to two of the spots hold a two-stat scroll
  for (const s of rng.shuffle(spawns.filter((q) => q.type === 'scroll'))) {
    if (out.twoStat < LOOT.twoStatMax && rng.chance(LOOT.twoStatChance)) { s.two = true; out.twoStat++; }
  }

  // the legendary altar: a combat room with platforms, away from the entrance
  if (!boss && ctx.floorSpot) {
    out.altarChance = Math.min(1, LOOT.altar.base + LOOT.altar.perMiss * (ctx.altarMisses || 0));
    if (rng.chance(out.altarChance)) {
      // a combat room that got enemies has platforms of 4+ cells
      const cands = rng.shuffle(level.rooms.filter((r) => r.role === 'combat' && r.depth >= LOOT.altar.minDepth && r.enemies > 0));
      for (const room of cands) {
        const c = ctx.floorSpot(level, room, rng, spawns);
        if (!c) continue;
        spawns.push({ type: 'altar', x: (c.x + 0.5) * 24, y: (c.y + 1) * 24, room: room.id, level: lootLevel + LOOT.bonus.altar });
        out.altar = true; out.items.push({ src: 'altar', item: 'weapon', level: lootLevel + LOOT.bonus.altar, legendary: true });
        break;
      }
    }
  }

  // blueprints: two passes; in each, the types in a random order, and the first that hits drops
  const byType = new Map();
  for (const m of mobs) { if (!byType.has(m.enemy)) byType.set(m.enemy, []); byType.get(m.enemy).push(m); }
  const taken = new Set(ctx.found || []);
  for (let pass = 0; pass < LOOT.blueprintPasses; pass++) {
    let hit = false;
    for (const type of rng.shuffle([...byType.keys()])) {
      for (const [id, rarity] of BLUEPRINTS[type] || []) {
        if (taken.has(id)) continue;
        const N = byType.get(type).length, p = 1 - Math.pow(1 - LOOT.blueprintChance[rarity], N);
        const free = byType.get(type).filter((q) => !q.blueprint);
        if (!free.length || !rng.chance(p)) continue;
        const m = rng.pick(free);
        m.blueprint = id; taken.add(id); out.blueprints.push(id); hit = true;
        break;
      }
      if (hit) break;
    }
  }

  level.spawns = spawns.filter((s) => !drop.has(s));
  return out;
}
