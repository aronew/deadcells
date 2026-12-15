// Combat and scaling, following the roguevania level kit (reference/combat-and-scaling.md, decoded
// from a shipped game). [m] marks the kit's measured numbers. Every hit in the game goes through these:
//
//   base    = power x U(0.9, 1.1)
//   dmgMul  = 1 + item damage bonus (item level and quality)
//   bonus   = 1 + target bonuses + source bonuses (they add, they do not multiply)
//   raw     = base x dmgMul x bonus x (crit ? 2 x strike crit multiplier : 1)
//   final   = round(raw scaled to the tier) - armour, at least 1
//
// Tiers rise about 3 a depth (1 at the start, 27 at the crown, world.js). The hero's own damage tier
// is the scroll tier of the weapon's best stat; enemies take their level's tier plus extra tiers deeper
// into the level. Hero damage, enemy life and enemy damage follow three different curves, and the
// hero's health answers the steepest one: each stat's scrolls multiply it.

export const SCALE = {
  hero: (t) => Math.pow(1.15, Math.max(0, t - 1)),                                     // [m]
  mobDamage: (t) => Math.pow(1.09, Math.max(0, t - 1)) * (1 + 0.55 * Math.max(0, t - 1)),  // [m]
  mobLife: (t) => Math.pow(1.08, Math.max(0, t - 1)) * (1 + 0.12 * Math.max(0, t - 1)),    // [m]
};

// [m] hero life = 100 x L_fervor x L_cunning x L_resolve. Each scroll adds less than the one before:
// the first adds +0.65 / +0.5 / +0.7 and the gain falls in a straight line to 0 at tier 35 / 25 / 60.
// (The kit's might, cunning and grit are our Fervor, Cunning and Resolve.)
export const HERO_LIFE = 100;
export const LIFE_CURVE = { fervor: { start: 0.65, cap: 35 }, cunning: { start: 0.5, cap: 25 }, resolve: { start: 0.7, cap: 60 } };
const lifeCache = {};
export function lifeMult(stat, tier) {
  const c = LIFE_CURVE[stat], memo = lifeCache[stat] || (lifeCache[stat] = [0, 1]);
  for (let t = memo.length; t <= tier; t++) memo[t] = memo[t - 1] + (t - 1 > c.cap ? 0 : c.start - (t - 2) / (c.cap - 1) * c.start);
  return memo[Math.max(1, tier)];
}
// stats: scrolls read per stat (0 = tier 1)
export const heroLife = (stats) => HERO_LIFE * lifeMult('fervor', 1 + (stats.fervor || 0)) * lifeMult('cunning', 1 + (stats.cunning || 0)) * lifeMult('resolve', 1 + (stats.resolve || 0));

// [m] the item damage bonus: 0.25 a stat bonus plus 0.75 x (adjusted level - 1) / 18. +33% at level
// 3, +67% at 5, +125% at 7, +192% at 11. Quality upgrades count 2 levels each (items.js adjLevel).
export const statBonusCount = (adj) => Math.floor(adj / 3) + Math.floor((adj - 1) / 3);
export const itemDamageBonus = (adj) => 0.25 * statBonusCount(adj) + 0.75 * (adj - 1) / 18;

export const rollPower = (power, rand = Math.random) => power * (0.9 + 0.2 * rand());   // [m] U(0.9, 1.1)

export const CRIT = { base: 2 };                     // [m] x2 times the strike's own multiplier
export const DEFENCE = {
  reduceCap: 0.3,                                    // [m] the hero never cuts more than 30% of a blow
  trapCap: 0.3,                                      // [m] a trap never takes more than 30% of max life in one hit
  fall: 30,                                          // [m] a fatal fall: 30, scaled like enemy damage
};
export const FLASK = { heal: 0.6, cast: 0.67, cooldown: 0.5 };   // [m] 60% of max life, 0.67 s to drink
// [m] rally: after 1.2 s without a hit, the next hit opens a pool at your life before it; 80% of each
// hit can be won back; every weapon hit heals min(damage x 0.12, 20% of max life); after a 0.3 s grace
// the pool drains 8% of max life a second.
export const RALLY = { openAfter: 1.2, kept: 0.8, regain: 0.12, regainCap: 0.2, grace: 0.3, drain: 0.08 };
// [m] breach: only while an enemy winds up, breach += damage x (1 + strike breach bonus), x 0.08 on
// elites; at 100 it is interrupted, stunned 1.4 s, with 0.3 s of slow motion.
export const BREACH = { at: 100, stun: 1.4, decay: 20, elite: 0.08, slow: 0.3 };

// The kit's DPS formula for a weapon's chain: sum(power) / sum(charge + lock after); a single strike
// is power / (charge + max(cooldown, lock after)). Our moves: charge = hit start, lock after = t - hit end.
export function moveDps(moves) {
  const pw = moves.reduce((a, m) => a + m.dmg * (m.shot && m.shot.count ? m.shot.count : 1), 0);
  if (moves.length === 1) { const m = moves[0]; return pw / (m.hit[0] + Math.max(m.cd || 0, m.t - m.hit[1])); }
  return pw / moves.reduce((a, m) => a + m.hit[0] + (m.t - m.hit[1]), 0);
}
// [m] the kit's weapon categories: DPS min / median / max at tier 1 with a level-1 item
export const DPS_BANDS = {
  melee: [0, 126, 618], heavy: [85, 158, 250], dual: [55, 117, 217], bow: [9, 78, 382], crossbow: [4, 86, 280], shield: [41, 70, 243],
};
