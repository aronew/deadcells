// The world: a fixed graph of biomes, each with its own script (the roguevania level kit's shape:
// see struct.js for what the numbers mean), palette and enemy roster.
//   script.combat       combat rooms spread along the spine (addRooms)
//   script.kinds        template kinds that play combat, cross and teleporter rooms on the main path
//   script.branchKinds  the same off the main path
//   script.*Constraint  which side the parent may join a room from (kit constraint names)
//   script.rewards      reward rooms; op defaults to branchOrAddBetween (inline 2/3, dead end 1/3)
//   script.eliteRoom    chance of an elite room; eliteWander the chance of a wandering elite instead
//   script.density      enemy density (0.55-1.2 in the kit); extraTiers the tier gained by the far end
//   roster              rows in order, signature enemy first; qf is the quantity factor Levels inside a biome are different every
// run; the route between biomes is fixed, and some exits need a permanent sigil.

export const BIOMES = {
  undercroft: {
    id: 'undercroft', name: 'The Undercroft', blurb: 'Where the drowned are shelved.', tier: 1,
    // first biome: ~6 combat rooms, a shop, a chest and two scroll vaults, inline 2/3 of the time
    script: {
      combat: [6, 7], kinds: { hall: 6, shaft: 1.4, arena: 1 }, branchKinds: { hall: 3, shaft: 2 },
      mainConstraint: 'NeverLeft',
      rewards: [
        { type: 'treasure', minDist: 2 }, { type: 'treasure', chance: 0.05 },
        { type: 'shop' }, { type: 'vault', count: 2 }, { type: 'cursed', chance: 0.1, minDist: 2 },
      ],
      eliteRoom: 0.05, eliteWander: 0.25, density: 0.8, extraTiers: 0.5,
    },
    exits: [{ to: 'rookery' }, { to: 'sump', gate: 'rootcall' }],
    secrets: [1, 2], doorChance: 0.5,
    roster: [
      { type: 'husk', qf: 6 },
      { type: 'archer', qf: 5, maxPerRoom: 2 },
      { type: 'skitter', qf: 3.8 },
      { type: 'gloomwing', qf: 2 },
      { type: 'spitter', qf: 2 },
      { type: 'warden', qf: 1.5, maxPerRoom: 1, late: true },
    ],
    elite: 'husk',
    palette: {
      sky: ['#0d1c66', '#2450d8', '#4f93f6'], layers: ['#3a72ea', '#2248c4', '#162e90'], shaft: '#a8d0ff', haze: '#7fb4ff', kit: 'hall',
      wall: '#13246e', wallHi: '#1e3899', wallLo: '#0e1b56', deep: '#060b2c',
      stone: '#0b0d12', brick: '#1c212b', rim: '#62e6cc', torch: '#ffb45e', glow: '#58d6c9', accent: '#58d6c9', motes: 'dust',
    },
    music: { root: 50, scale: 'aeolian', bpm: 84 },
  },

  rookery: {
    id: 'rookery', name: 'Rookery Heights', blurb: 'The wall-walks, and what nests on them.', tier: 2, outdoor: true,
    // outdoor: the spine runs right along the skyline; every reward hangs on a dead end below it
    script: {
      combat: [7, 8], branchKinds: { hall: 2, shaft: 3 },
      mainConstraint: 'HorizontalLevelDirOnly',
      rewards: [
        { type: 'treasure', op: 'branchBetween' }, { type: 'vault', count: 2, op: 'branchBetween' },
        { type: 'shop', op: 'branchBetween' }, { type: 'cursed', chance: 0.35, op: 'branchBetween', minDist: 2 },
      ],
      eliteRoom: 1, density: 0.9, extraTiers: 0.75,
    },
    exits: [{ to: 'founder' }],
    secrets: [1, 2], doorChance: 0.4,
    roster: [
      { type: 'archer', qf: 7, maxPerRoom: 2 },
      { type: 'gloomwing', qf: 6.5 },
      { type: 'lunger', qf: 4 },
      { type: 'skitter', qf: 3 },
      { type: 'warden', qf: 3, maxPerRoom: 1 },
      { type: 'tallow', qf: 2.5, maxPerRoom: 1 },
      { type: 'husk', qf: 2 },
      { type: 'spitter', qf: 2 },
    ],
    elite: 'warden', guardianSigil: 'rootcall',
    palette: {
      sky: ['#ee4450', '#ff8a48', '#ffd676'], layers: ['#f29078', '#c4566c', '#7c3258'], shaft: '#ffe6a8', haze: '#ffb486', kit: 'ruins', orb: '#fff1b8',
      wall: '#5c2449', wallHi: '#7a325c', wallLo: '#431a38', deep: '#1c0a1c',
      stone: '#0b0d12', brick: '#1c212b', rim: '#ffb648', torch: '#ffc070', glow: '#ffd28a', accent: '#ffb070', motes: 'feathers',
    },
    music: { root: 52, scale: 'dorian', bpm: 96 },
  },

  sump: {
    id: 'sump', name: 'The Sump', blurb: 'Everything the city forgot drains here.', tier: 2,
    // it drains downward: the spine never climbs
    script: {
      combat: [8, 10], kinds: { hall: 5, shaft: 3, arena: 0.6 }, branchKinds: { hall: 3, shaft: 2 },
      mainConstraint: 'NeverUp',
      rewards: [
        { type: 'treasure', minDist: 2 }, { type: 'vault', count: 3 }, { type: 'shop' },
        { type: 'cursed', chance: 0.6, minDist: 2 },
      ],
      eliteRoom: 1, density: 1, extraTiers: 0.75,
    },
    exits: [{ to: 'founder' }],
    secrets: [2, 3], doorChance: 0.35,
    roster: [
      { type: 'spitter', qf: 6 },
      { type: 'skitter', qf: 6 },
      { type: 'husk', qf: 4 },
      { type: 'tallow', qf: 4, maxPerRoom: 1 },
      { type: 'chanter', qf: 2.5, maxPerRoom: 1, late: true },
      { type: 'lunger', qf: 2 },
      { type: 'warden', qf: 2, maxPerRoom: 1 },
      { type: 'gloomwing', qf: 2 },
    ],
    elite: 'tallow', guardianSigil: 'breaker',
    palette: {
      sky: ['#0a300e', '#2a8216', '#92d82a'], layers: ['#4aa41f', '#226c14', '#12460e'], shaft: '#ccff80', haze: '#9ee84c', kit: 'works',
      wall: '#103a10', wallHi: '#1b5618', wallLo: '#0a290a', deep: '#041304',
      stone: '#0b0d12', brick: '#1c212b', rim: '#b6f23e', torch: '#ff8c3c', glow: '#9dff6a', accent: '#9dff6a', motes: 'spores', liquid: '#7fe02a',
    },
    music: { root: 47, scale: 'phrygian', bpm: 78 },
  },

  founder: {
    id: 'founder', name: 'The Casting Floor', blurb: 'The Bellfounder is still at work.', tier: 3, boss: 'founder',
    fixed: [
      { role: 'entrance', kinds: ['entrance'] },
      { role: 'boss', kinds: ['boss'], link: { R: 1 } },
    ],
    exits: [{ to: 'foundry' }, { to: 'reliquary', gate: 'breaker' }],
    roster: [],
    palette: {
      sky: ['#2e081a', '#a01c2e', '#ff6c3a'], layers: ['#d84a2a', '#8c1c22', '#521018'], shaft: '#ffb070', haze: '#ff7a48', kit: 'forge',
      wall: '#48101c', wallHi: '#641828', wallLo: '#320b15', deep: '#150508',
      stone: '#0b0d12', brick: '#1c212b', rim: '#ff9848', torch: '#ffd070', glow: '#ff7a2a', accent: '#ff8a3a', motes: 'embers',
    },
    music: { root: 45, scale: 'phrygian', bpm: 132, boss: true },
  },

  foundry: {
    id: 'foundry', name: 'The Foundry', blurb: 'Brass does not rest. Neither do its makers.', tier: 4,
    // it climbs: the spine never drops
    script: {
      combat: [8, 9], kinds: { shaft: 5, hall: 3, arena: 0.8 }, branchKinds: { hall: 4, shaft: 1 },
      mainConstraint: 'NeverDown',
      rewards: [
        { type: 'treasure', minDist: 2 }, { type: 'vault', count: 3 }, { type: 'shop' },
        { type: 'cursed', chance: 0.5, minDist: 2 },
      ],
      eliteRoom: 0.7, eliteWander: 0.6, density: 1.05, extraTiers: 0.75,
    },
    exits: [{ to: 'crown' }],
    secrets: [1, 2], doorChance: 0.4,
    roster: [
      { type: 'lunger', qf: 5 },
      { type: 'tallow', qf: 4, maxPerRoom: 2 },
      { type: 'gloomwing', qf: 4 },
      { type: 'thrall', qf: 3, maxPerRoom: 1 },
      { type: 'archer', qf: 3, maxPerRoom: 2 },
      { type: 'warden', qf: 3, maxPerRoom: 1 },
      { type: 'skitter', qf: 3 },
      { type: 'spitter', qf: 3 },
      { type: 'husk', qf: 2 },
    ],
    elite: 'thrall',
    palette: {
      sky: ['#380c0e', '#b22e14', '#ff8e2c'], layers: ['#dc581c', '#8c2412', '#54150e'], shaft: '#ffc878', haze: '#ff8642', kit: 'forge',
      wall: '#4c1610', wallHi: '#681f15', wallLo: '#360f0c', deep: '#170706',
      stone: '#0b0d12', brick: '#1c212b', rim: '#ffa642', torch: '#ffd070', glow: '#ff6a1a', accent: '#ff8a3a', motes: 'embers',
    },
    music: { root: 48, scale: 'harmonic', bpm: 104 },
  },

  reliquary: {
    id: 'reliquary', name: 'The Reliquary', blurb: 'Saints under glass, and their keepers.', tier: 4,
    script: {
      combat: [9, 11], kinds: { hall: 6, shaft: 2, arena: 1.2 }, branchKinds: { hall: 3, shaft: 2 },
      rewards: [
        { type: 'treasure', count: 2, minDist: 2 }, { type: 'vault', count: 3 }, { type: 'shop', count: 2 },
        { type: 'cursed', chance: 0.8, minDist: 2 },
      ],
      eliteRoom: 0.7, eliteWander: 0.6, density: 1.1, extraTiers: 0.75,
    },
    exits: [{ to: 'crown' }],
    secrets: [3, 4], doorChance: 0.6,
    roster: [
      { type: 'chanter', qf: 5, maxPerRoom: 1 },
      { type: 'skitter', qf: 5 },
      { type: 'warden', qf: 4, maxPerRoom: 2 },
      { type: 'archer', qf: 4, maxPerRoom: 2 },
      { type: 'husk', qf: 3 },
      { type: 'lunger', qf: 3 },
      { type: 'gloomwing', qf: 3 },
      { type: 'thrall', qf: 2, maxPerRoom: 1 },
      { type: 'spitter', qf: 2 },
    ],
    elite: 'chanter',
    palette: {
      sky: ['#1e0b58', '#6a2cca', '#c46ef2'], layers: ['#9c54e2', '#5c26aa', '#391772'], shaft: '#e6baff', haze: '#ca94ff', kit: 'nave',
      wall: '#2d1366', wallHi: '#3f1c88', wallLo: '#1f0d4a', deep: '#0c0524',
      stone: '#0b0d12', brick: '#1c212b', rim: '#f48ee2', torch: '#ffd27a', glow: '#c08aff', accent: '#c08aff', motes: 'dust',
    },
    music: { root: 49, scale: 'aeolian', bpm: 88 },
  },

  crown: {
    id: 'crown', name: 'The Belfry Crown', blurb: 'The Great Bell, and the one who rings it.', tier: 5, boss: 'hierophant', final: true,
    fixed: [
      { role: 'entrance', kinds: ['entrance'] },
      { role: 'boss', kinds: ['boss'], link: { R: 1 } },
    ],
    exits: [{ to: 'victory' }],
    roster: [],
    palette: {
      sky: ['#05153a', '#0e5a8c', '#5cd4da'], layers: ['#3a9cba', '#16627e', '#0c3c56'], shaft: '#c4faff', haze: '#84e2ea', kit: 'ruins', orb: '#eaffff', stars: true,
      wall: '#0e3552', wallHi: '#174a6c', wallLo: '#0a253a', deep: '#04101c',
      stone: '#0b0d12', brick: '#1c212b', rim: '#8cf2e2', torch: '#a0e8ff', glow: '#7ab0ff', accent: '#ffd76a', motes: 'dust',
    },
    music: { root: 44, scale: 'harmonic', bpm: 140, boss: true },
  },

  lull: {
    id: 'lull', name: 'The Lull', blurb: 'Between tolls, the bell is quiet.', tier: 0, rest: true,
    fixed: [{ role: 'lull', kinds: ['lull'] }],
    exits: [{ to: null }, { to: null }],
    roster: [],
    palette: {
      sky: ['#0a2e40', '#1c808a', '#8ee2ba'], layers: ['#4ab2a2', '#1e6e76', '#104852'], shaft: '#d4ffea', haze: '#94eaca', kit: 'hall',
      wall: '#103d4a', wallHi: '#195464', wallLo: '#0a2b36', deep: '#04151a',
      stone: '#0b0d12', brick: '#1c212b', rim: '#a4f2c4', torch: '#ffe0a0', glow: '#58d6c9', accent: '#58d6c9', motes: 'dust',
    },
    music: { root: 50, scale: 'lydian', bpm: 60, calm: true },
  },
};

export const FIRST_BIOME = 'undercroft';

// Depth of each biome on the route, for the run summary.
export const BIOME_ORDER = ['undercroft', 'rookery', 'sump', 'founder', 'foundry', 'reliquary', 'crown'];
export const BIOME_STAGE = { undercroft: 1, rookery: 2, sump: 2, founder: 3, foundry: 4, reliquary: 4, crown: 5 };

// Level dressing per biome (src/world/decor.js), inside the kit's measured ranges: floor junk density
// (p25-p75 0.45-0.8), wall junk density (0.25-0.5), vegetation (0-0.45, up to 0.9), floor stamps (0.7-1),
// the wall-stamp noise threshold (0.34 base, 0.5-1 per biome), the junk mode, and weather.
const VISUALS = {
  undercroft: { floorJunk: 0.6, wallJunk: 0.4, vegetation: 0.3, floorStamps: 1, wallStamp: 0.34 },
  rookery: { floorJunk: 0.45, wallJunk: 0.25, vegetation: 0.45, floorStamps: 1, wallStamp: 0.34, junkMode: 'insideOutside' },
  sump: { floorJunk: 0.5, wallJunk: 0.4, vegetation: 0.6, floorStamps: 1, wallStamp: 0.34 },
  founder: { floorJunk: 0.45, wallJunk: 0.25, vegetation: 0, floorStamps: 0.7, wallStamp: 0.34 },
  foundry: { floorJunk: 0.8, wallJunk: 0.5, vegetation: 0.05, floorStamps: 0.7, wallStamp: 0.34 },
  reliquary: { floorJunk: 0.6, wallJunk: 0.5, vegetation: 0.15, floorStamps: 0.85, wallStamp: 0.34 },
  crown: { floorJunk: 0.45, wallJunk: 0.25, vegetation: 0.2, floorStamps: 1, wallStamp: 0.34, junkMode: 'insideOutside', weather: 'storm' },
  lull: { floorJunk: 0.45, wallJunk: 0.25, vegetation: 0.45, floorStamps: 1, wallStamp: 0.34 },
};
for (const [id, v] of Object.entries(VISUALS)) if (BIOMES[id]) BIOMES[id].visuals = v;
