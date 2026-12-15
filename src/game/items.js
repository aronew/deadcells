// Gear: weapons, shields and skills. Every weapon has its own move set (frame data) and its own
// rule for critical hits - that rule is the weapon's identity and tells you how to play it.
// Powers follow the roguevania kit's weapon archetypes (scaling.js): a fast blade 25-55 a hit, a heavy
// weapon 100-250 with long charges and x1.5-2 crits, a spear that front-loads its charge; each weapon's
// DPS (the kit's formula) sits in its category's measured band, and a crit is x2 x the move's critMul.
import { T } from '../world/tiles.js';
import { LOOT, priceOf } from '../world/loot.js';
import { SCALE, itemDamageBonus } from './scaling.js';

export const STATS = {
  // the kit's might, cunning and grit: each scroll raises the stat's tier, which sets the damage of
  // its gear (x1.15 a tier) and multiplies your health (scaling.js)
  fervor: { name: 'Fervor', color: '#f0604c', blurb: 'Blades and fury.' },
  cunning: { name: 'Cunning', color: '#b684f5', blurb: 'Range, traps and tricks.' },
  resolve: { name: 'Resolve', color: '#6ad08a', blurb: 'Weight, shields and staying power.' },
};
export const RARITY = [
  // rarity is worth its affixes; damage comes from level and quality alone (the kit's item bonus)
  { id: 'plain', name: 'Plain', color: '#aeb8c6', affixes: 0 },
  { id: 'fine', name: 'Fine', color: '#58d6c9', affixes: 1 },
  { id: 'rare', name: 'Rare', color: '#b684f5', affixes: 2 },
  { id: 'relic', name: 'Relic', color: '#ffd76a', affixes: 3 },
];

const behind = (p, e) => e.facing === Math.sign(e.x - p.x) && !e.def.noBack;
const disabled = (e) => e.stun > 0 || e.st.frozen > 0 || e.st.root > 0;

// Angles: 0 forward, negative up, positive down.
export const ITEMS = {
  // ------------------------------------------------------------ melee
  sabre: {
    name: 'Tide Sabre', kind: 'melee', stats: ['fervor'], hold: 'sabre', tier: 0,
    blurb: 'Three clean cuts.', critText: 'The third cut always crits.',
    crit: (c) => c.moveIndex === 2,
    moves: [
      { t: 0.27, hit: [0.07, 0.15], dmg: 25, reach: 38, a0: -2.2, a1: 0.9, lunge: 80, poise: 25 },
      { t: 0.27, hit: [0.07, 0.15], dmg: 30, reach: 38, a0: 1.1, a1: -2.0, lunge: 80, poise: 25 },
      { t: 0.42, hit: [0.14, 0.24], dmg: 40, reach: 44, a0: -2.5, a1: 1.2, lunge: 130, poise: 50, big: true },
    ],
  },
  fangs: {
    name: 'Gutter Fangs', kind: 'melee', cat: 'dual', stats: ['fervor', 'cunning'], hold: 'fangs', tier: 1,
    blurb: 'A flurry of short stabs.', critText: 'Crits when you strike from behind.',
    crit: (c) => behind(c.player, c.enemy),
    moves: [
      { t: 0.23, hit: [0.04, 0.1], dmg: 22, reach: 28, a0: -1.2, a1: 0.7, lunge: 60, poise: 10 },
      { t: 0.23, hit: [0.04, 0.1], dmg: 22, reach: 28, a0: 0.9, a1: -1.0, lunge: 60, poise: 10 },
      { t: 0.23, hit: [0.04, 0.1], dmg: 24, reach: 28, a0: -1.2, a1: 0.7, lunge: 60, poise: 10 },
      { t: 0.4, hit: [0.1, 0.18], dmg: 40, reach: 34, a0: -2.0, a1: 1.3, lunge: 140, poise: 30, big: true },
    ],
  },
  maul: {
    name: "Founder's Maul", kind: 'melee', cat: 'heavy', stats: ['resolve'], hold: 'maul', tier: 2,
    blurb: 'Slow, and it ends arguments. Breaks guards.', critText: 'Crits stunned, frozen or snared enemies.',
    crit: (c) => disabled(c.enemy),
    moves: [
      { t: 0.62, hit: [0.26, 0.36], dmg: 95, critMul: 1.5, reach: 46, a0: -2.7, a1: 1.3, lunge: 60, poise: 95, heavy: true, twoHand: true, breach: true, big: true },
      { t: 0.8, hit: [0.36, 0.46], dmg: 150, critMul: 2, reach: 50, a0: -3.0, a1: 1.5, lunge: 90, poise: 150, heavy: true, twoHand: true, breach: true, big: true, quake: 64 },
    ],
  },
  pike: {
    name: "Bargeman's Pike", kind: 'melee', stats: ['resolve', 'fervor'], hold: 'pike', tier: 1,
    blurb: 'Long thrusts that run enemies through.', critText: 'Crits enemies pinned against a wall.',
    crit: (c) => c.pinned,
    moves: [
      { t: 0.36, hit: [0.12, 0.2], dmg: 55, critMul: 1.5, reach: 64, anim: 'thrust', lunge: 50, poise: 30, thin: true },
      { t: 0.36, hit: [0.12, 0.2], dmg: 60, critMul: 1.5, reach: 64, anim: 'thrust', lunge: 50, poise: 30, thin: true, aim: -0.25 },
      { t: 0.52, hit: [0.2, 0.3], dmg: 90, critMul: 1.5, reach: 72, anim: 'thrust', lunge: 190, poise: 60, thin: true, big: true, push: 260 },
    ],
  },
  lash: {
    name: 'Bellrope Lash', kind: 'melee', stats: ['cunning'], hold: 'lash', tier: 2,
    blurb: 'Reaches across the room and past any shield.', critText: 'Crits at the very tip.',
    crit: (c) => c.dist > c.move.reach * 0.66,
    moves: [
      { t: 0.46, hit: [0.18, 0.26], dmg: 50, critMul: 1.5, reach: 112, anim: 'whip', a0: -2.2, a1: 0.2, poise: 20, ignoreShield: true, thin: true },
      { t: 0.5, hit: [0.2, 0.28], dmg: 58, critMul: 1.5, reach: 118, anim: 'whip', a0: -2.6, a1: 0.3, poise: 30, ignoreShield: true, thin: true, big: true },
    ],
  },
  needle: {
    name: "Verger's Needle", kind: 'melee', stats: ['fervor'], hold: 'needle', tier: 1,
    blurb: 'Quick thrusts. Rewards footwork.', critText: 'Crits for a moment after a roll or a parry.',
    crit: (c) => c.player.afterRoll > 0 || c.player.riposte > 0,
    moves: [
      { t: 0.22, hit: [0.05, 0.11], dmg: 28, critMul: 1.5, reach: 48, anim: 'thrust', lunge: 70, poise: 15, thin: true },
      { t: 0.22, hit: [0.05, 0.11], dmg: 28, critMul: 1.5, reach: 48, anim: 'thrust', lunge: 70, poise: 15, thin: true, aim: -0.2 },
      { t: 0.34, hit: [0.09, 0.16], dmg: 40, critMul: 1.5, reach: 54, anim: 'thrust', lunge: 150, poise: 30, thin: true, big: true },
    ],
  },
  cleaver: {
    name: 'Tallow Cleaver', kind: 'melee', stats: ['fervor', 'resolve'], hold: 'cleaver', tier: 1,
    blurb: 'Opens wounds that keep bleeding.', critText: 'Crits enemies below 40% health.',
    crit: (c) => c.enemy.hp < c.enemy.maxHp * 0.4,
    moves: [
      { t: 0.38, hit: [0.12, 0.2], dmg: 42, reach: 36, a0: -2.3, a1: 1.1, lunge: 70, poise: 40, status: { bleed: 1 } },
      { t: 0.5, hit: [0.18, 0.28], dmg: 55, reach: 38, a0: -2.8, a1: 1.3, lunge: 110, poise: 60, status: { bleed: 2 }, big: true },
    ],
  },
  // ------------------------------------------------------------ ranged (ammo comes back when you land melee hits)
  bow: {
    name: 'Rook Bow', kind: 'ranged', cat: 'bow', stats: ['cunning'], hold: 'bow', tier: 0, ammo: 6,
    blurb: 'A patient weapon.', critText: 'Crits from more than six tiles away.',
    crit: (c) => c.dist > T * 6,
    moves: [{ t: 0.42, hit: [0.2, 0.2], dmg: 32, critMul: 2, anim: 'shoot', bow: true, twoHand: true, shot: { kind: 'arrow', speed: 540, gravity: 220, life: 1.4 } }],
  },
  knives: {
    name: 'Sparrow Knives', kind: 'ranged', cat: 'bow', stats: ['cunning', 'fervor'], hold: 'knives', tier: 1, ammo: 8,
    blurb: 'Fast, light, and they open veins.', critText: 'Crits bleeding enemies.',
    crit: (c) => c.enemy.st.bleed > 0,
    moves: [{ t: 0.2, hit: [0.06, 0.06], dmg: 16, anim: 'shoot', shot: { kind: 'knife', speed: 480, gravity: 120, life: 0.9, status: { bleed: 1 } } }],
  },
  cannon: {
    name: "Smelter's Hand-cannon", kind: 'ranged', cat: 'crossbow', stats: ['cunning', 'resolve'], hold: 'cannon', tier: 2, ammo: 3,
    blurb: 'A fistful of hot slag. Kicks like a mule.', critText: 'Crits at point-blank range.',
    crit: (c) => c.dist < 44,
    moves: [{ t: 0.6, hit: [0.12, 0.12], dmg: 14, anim: 'shoot', recoil: 210, shot: { kind: 'slag', speed: 520, gravity: 0, life: 0.26, count: 6, spread: 0.42, kb: 260, poise: 30 } }],
  },
  rime: {
    name: 'Rime Sigil', kind: 'ranged', cat: 'bow', stats: ['cunning'], hold: 'rime', tier: 2, ammo: 5,
    blurb: 'A bolt of cold that slows, then freezes.', critText: 'Crits frozen enemies.',
    crit: (c) => c.enemy.st.frozen > 0,
    moves: [{ t: 0.36, hit: [0.14, 0.14], dmg: 24, critMul: 1.5, anim: 'shoot', shot: { kind: 'rime', speed: 400, gravity: 0, life: 1.1, status: { frost: 1 }, pierce: 1 } }],
  },
  // ------------------------------------------------------------ shield
  buckler: {
    name: "Warden's Buckler", kind: 'shield', stats: ['resolve'], hold: 'buckler', tier: 0,
    blurb: 'Hold to block. Raise it just in time to parry.', critText: 'A parry stuns, turns arrows back and sets up a critical riposte.',
    parry: 0.2, block: 0.75,
  },
  // ------------------------------------------------------------ skills (cooldowns; melee hits shorten them)
  firepot: {
    name: 'Wax Firepot', kind: 'skill', shop: 'grenade', stats: ['cunning', 'fervor'], tier: 0, cd: 9, dmg: 38,
    blurb: 'Lobbed pot. Bursts, burns, and leaves the floor alight.', use: 'firepot',
  },
  rimeflask: {
    name: 'Rime Flask', kind: 'skill', shop: 'grenade', stats: ['cunning'], tier: 1, cd: 11, dmg: 12,
    blurb: 'Freezes everything in the blast solid.', use: 'rimeflask',
  },
  snare: {
    name: 'Jaw Snare', kind: 'skill', shop: 'trap', stats: ['resolve', 'cunning'], tier: 0, cd: 8, dmg: 44,
    blurb: 'Set it down. The first thing to step in is held and bled.', use: 'snare',
  },
  totem: {
    name: 'Chime Totem', kind: 'skill', shop: 'trap', stats: ['cunning'], tier: 2, cd: 14, dmg: 13,
    blurb: 'Plants a chime that spits darts at whatever comes near.', use: 'totem',
  },
  ghoststep: {
    name: 'Ghoststep', kind: 'skill', stats: ['fervor'], tier: 1, cd: 6, dmg: 0,
    blurb: 'Vanish and reappear behind your prey. Your next hit crits.', use: 'ghoststep',
  },
  knell: {
    name: 'Knell', kind: 'skill', stats: ['resolve'], tier: 1, cd: 12, dmg: 26,
    blurb: 'One toll. Everything near you is thrown back, stunned and disarmed of its shots.', use: 'knell',
  },
};
for (const id in ITEMS) ITEMS[id].id = id;

// cost: the affix's impact on the shop price; the kit measures -0.3 to +1.5, median 0.3 [m]
export const AFFIXES = {
  brutal: { text: '+20% damage', cost: 0.5, for: ['melee', 'ranged', 'skill'] },
  keen: { text: 'Critical hits deal 35% more', cost: 0.4, for: ['melee', 'ranged'] },
  vsBleed: { text: '+40% damage to bleeding enemies', cost: 0.2, for: ['melee', 'ranged', 'skill'] },
  vsBurn: { text: '+40% damage to burning enemies', cost: 0.2, for: ['melee', 'ranged', 'skill'] },
  vsFrost: { text: '+40% damage to chilled enemies', cost: 0.2, for: ['melee', 'ranged', 'skill'] },
  addBleed: { text: 'Hits open a bleeding wound', cost: 0.3, for: ['melee', 'ranged'], not: ['cleaver', 'knives'] },
  addBurn: { text: 'Hits set enemies alight', cost: 0.35, for: ['melee', 'ranged'] },
  addFrost: { text: 'Hits chill enemies', cost: 0.35, for: ['melee'], not: ['rime'] },
  leech: { text: 'Kills restore 2% health', cost: 0.4, for: ['melee', 'ranged'] },
  shatter: { text: 'Victims burst, hurting those nearby', cost: 0.6, for: ['melee', 'ranged', 'skill'] },
  gilded: { text: 'Victims drop 50% more brass', cost: 0.3, for: ['melee', 'ranged', 'skill', 'shield'] },
  quiver: { text: '+2 ammunition', cost: 0.1, for: ['ranged'] },
  pierce: { text: 'Shots pass through enemies', cost: 0.4, for: ['ranged'], not: ['cannon'] },
  swift: { text: '-20% cooldown', cost: 0.5, for: ['skill'] },
  thorns: { text: 'Blocked blows hurt the attacker', cost: 0.2, for: ['shield'] },
  bastion: { text: 'Blocks absorb 90% of damage', cost: 0.45, for: ['shield'] },
  resound: { text: 'A parry releases a stunning shockwave', cost: 0.6, for: ['shield'] },
  recharge: { text: 'Melee kills restore 2 ammunition', cost: 0.2, for: ['melee'] },
};

let UID = 1;
// [m] an item's damage multiplier: 1 + the kit's item damage bonus at its adjusted level
export const itemMult = (item) => 1 + itemDamageBonus(adjLevel(item));
// Quality: each upgrade (the forge, a cursed chest) is worth 2 item levels in combat [m].
export const adjLevel = (item) => (item ? item.level + LOOT.qualityLevels * (item.quality || 0) : 1);
// What a shop asks: prettify(base x (1 + affix costs) + 100 x (level - 1)) [m]
export function itemPrice(item) {
  const base = LOOT.shopBase[item.def.shop || item.def.kind] || 2000;
  return priceOf(base, item.affixes.reduce((a, k) => a + (AFFIXES[k].cost || 0), 0), item.level);
}

export function makeItem(id, level = 1, rarity = 0, rng = null, forced = null) {
  const def = ITEMS[id];
  const item = { uid: UID++, id, def, level, rarity, quality: 0, affixes: [], ammo: 0, ammoMax: 0, cd: 0, regenT: 0 };
  const n = RARITY[rarity].affixes;
  const pool = Object.keys(AFFIXES).filter((a) => AFFIXES[a].for.includes(def.kind) && !(AFFIXES[a].not || []).includes(id));
  const pick = () => pool.splice(rng ? rng.int(0, pool.length - 1) : Math.floor(Math.random() * pool.length), 1)[0];
  if (forced) for (const a of forced) { item.affixes.push(a); const i = pool.indexOf(a); if (i >= 0) pool.splice(i, 1); }
  while (item.affixes.length < n && pool.length) item.affixes.push(pick());
  if (def.ammo) { item.ammoMax = def.ammo + (item.affixes.includes('quiver') ? 2 : 0); item.ammo = item.ammoMax; }
  return item;
}
export const hasAffix = (item, a) => !!item && item.affixes.includes(a);

export function itemCooldown(item, player) {
  let cd = item.def.cd;
  if (hasAffix(item, 'swift')) cd *= 0.8;
  if (player && player.perks.has('quickhands')) cd *= 0.75;
  return cd;
}

// Shown on the item card: damage of the opening move at the player's current stats (before the
// kit's 0.9-1.1 roll).
export function itemPower(item, player) {
  const d = item.def;
  const base = d.moves ? d.moves[0].dmg * (d.moves[0].shot && d.moves[0].shot.count ? d.moves[0].shot.count : 1) : (d.dmg || 0);
  return Math.round(base * itemMult(item) * (player ? player.statMult(d.stats) : 1) * (1 + (hasAffix(item, 'brutal') ? 0.2 : 0)));
}

export const KINDS = { weapon: ['melee', 'ranged', 'shield'], skill: ['skill'], any: ['melee', 'ranged', 'shield', 'skill'] };
// opts: kinds | group ('weapon', 'skill'), exclude, luck, minRarity, legendary, quality (upgrades it
// always has), forge (the chance of each further upgrade, from the forge)
export function rollLoot(rng, pool, level, opts = {}) {
  const kinds = opts.kinds || KINDS[opts.group || 'any'];
  let cands = pool.filter((id) => kinds.includes(ITEMS[id].kind) && !(opts.exclude || []).includes(id));
  if (!cands.length) cands = pool.filter((id) => kinds.includes(ITEMS[id].kind));
  const id = cands.length ? rng.pick(cands) : 'sabre';
  const r = rng.next() + (opts.luck || 0);
  const rarity = opts.legendary ? 3 : r > 0.985 ? 3 : r > 0.86 ? 2 : r > 0.5 ? 1 : 0;
  const item = makeItem(id, Math.max(1, level), Math.max(rarity, opts.minRarity || 0), rng);
  item.quality = opts.quality || 0;
  for (const c of opts.forge || []) { if (rng.next() < c) item.quality++; else break; }
  return item;
}

// Passive boons chosen at the rest area between biomes.
export const RITES = {
  gravedue: { name: "Gravedigger's Due", text: 'Melee kills restore 3% of your health.' },
  secondwind: { name: 'Second Wind', text: 'Once per biome, a killing blow leaves you standing at a quarter health.' },
  tailwind: { name: 'Tailwind', text: 'Move 12% faster. A kill makes it 35% for five seconds.' },
  opening: { name: 'Opening Toll', text: 'Your first hit on an unhurt enemy deals +60% damage.' },
  quickhands: { name: 'Quick Hands', text: 'Skill cooldowns are 25% shorter.' },
  deepquiver: { name: 'Deep Quiver', text: 'Ranged weapons hold 2 more shots and refill twice as fast.' },
  tempered: { name: 'Tempered', text: 'Take 15% less damage. Lost health stays recoverable twice as long.' },
  bloodletter: { name: 'Bloodletter', text: 'Bleeding deals 60% more damage and spreads when its victim dies.' },
  kindling: { name: 'Kindling', text: 'Burning enemies take 25% more damage from everything.' },
  counterweight: { name: 'Counterweight', text: 'A parry or a perfect dodge refreshes your skills by 3 seconds.' },
  glassbell: { name: 'Glass Bell', text: 'Deal 30% more damage. Your maximum health is 25% lower.' },
  scavenger: { name: 'Scavenger', text: 'Find 35% more brass. Food restores twice as much.' },
  momentum: { name: 'Momentum', text: 'Each hit in a combo deals 6% more than the last (up to 30%).' },
  ironhide: { name: 'Stone Skin', text: 'Being hit grants a shield worth 10% of your health for 4 seconds (10s cooldown).' },
};
for (const id in RITES) RITES[id].id = id;
