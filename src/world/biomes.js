// The world: a fixed graph of biomes, each with its own blueprint (how its level graph is
// grown), palette, enemy roster and reward quotas. Levels inside a biome are different every
// run; the route between biomes is fixed, and some exits need a permanent sigil.

const ANY = { R: 2, L: 2, U: 2, D: 2 };

export const BIOMES = {
  undercroft: {
    id: 'undercroft', name: 'The Undercroft', blurb: 'Where the drowned are shelved.', tier: 1,
    spine: { len: [5, 6], kinds: { hall: 6, shaft: 1.4, arena: 1 }, link: { R: 5, D: 1.6, U: 1, L: 0.25 } },
    branch: { kinds: { hall: 3, shaft: 2 }, link: ANY },
    exits: [{ to: 'rookery' }, { to: 'sump', gate: 'rootcall', path: [1, 2], zone: [0.35, 0.9] }],
    rewards: [
      { role: 'treasure', path: [0, 1], zone: [0.15, 0.7] },
      { role: 'vault', path: [0, 1], count: 2 },
      { role: 'shop', path: [0, 0], zone: [0.4, 1] },
      { role: 'cursed', path: [0, 1], chance: 0.2, optional: true },
    ],
    secrets: [1, 2], tilesPerEnemy: 13, doorChance: 0.5,
    roster: [
      { type: 'husk', w: 6, spots: 'eh' },
      { type: 'archer', w: 4, spots: 'a', maxPerRoom: 2 },
      { type: 'archer', w: 1, spots: 'e', maxPerRoom: 2, late: true },
      { type: 'skitter', w: 3, spots: 'g' },
      { type: 'skitter', w: 0.8, spots: 'e', cost: 0.6 },
      { type: 'warden', w: 1.5, spots: 'h', maxPerRoom: 1, late: true, cost: 1.6 },
      { type: 'gloomwing', w: 2, spots: 'f' },
      { type: 'spitter', w: 2, spots: 'i' },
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
    spine: { len: [6, 7], kinds: { span: 1 }, link: { R: 1 } },
    branch: { kinds: { hall: 2, shaft: 3 }, link: { R: 2, L: 2, D: 2.5, U: 0.4 }, firstLink: { D: 1 } },
    exits: [{ to: 'founder' }],
    rewards: [
      { role: 'treasure', path: [0, 1], zone: [0.1, 0.6] },
      { role: 'vault', path: [0, 1], count: 2 },
      { role: 'shop', path: [0, 0], zone: [0.3, 0.9] },
      { role: 'elite', path: [0, 1], zone: [0.5, 1] },
      { role: 'cursed', path: [0, 1], chance: 0.35, optional: true },
    ],
    secrets: [1, 2], tilesPerEnemy: 11, doorChance: 0.4,
    roster: [
      { type: 'archer', w: 5, spots: 'a', maxPerRoom: 2 },
      { type: 'archer', w: 2, spots: 'e', maxPerRoom: 2 },
      { type: 'lunger', w: 4, spots: 'eh' },
      { type: 'husk', w: 2, spots: 'e' },
      { type: 'gloomwing', w: 5, spots: 'f' },
      { type: 'gloomwing', w: 1.5, spots: 'a' },
      { type: 'tallow', w: 2.5, spots: 'a', maxPerRoom: 1 },
      { type: 'warden', w: 3, spots: 'h', maxPerRoom: 1, cost: 1.6 },
      { type: 'skitter', w: 3, spots: 'g' },
      { type: 'spitter', w: 2, spots: 'i' },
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
    spine: { len: [6, 8], kinds: { hall: 5, shaft: 3, arena: 0.6 }, link: { D: 3, R: 2.5, L: 2.5, U: 0.3 } },
    branch: { kinds: { hall: 3, shaft: 2 }, link: ANY },
    exits: [{ to: 'founder' }],
    rewards: [
      { role: 'treasure', path: [1, 2], zone: [0.1, 0.6] },
      { role: 'vault', path: [0, 2], count: 3 },
      { role: 'shop', path: [0, 1], zone: [0.3, 0.9] },
      { role: 'elite', path: [0, 1], zone: [0.5, 1] },
      { role: 'cursed', path: [0, 1], chance: 0.6, optional: true },
    ],
    secrets: [2, 3], tilesPerEnemy: 10, doorChance: 0.35,
    roster: [
      { type: 'husk', w: 4, spots: 'eh' },
      { type: 'spitter', w: 6, spots: 'i' },
      { type: 'skitter', w: 5, spots: 'g' },
      { type: 'skitter', w: 2, spots: 'e', cost: 0.6 },
      { type: 'tallow', w: 4, spots: 'a', maxPerRoom: 1 },
      { type: 'chanter', w: 2.5, spots: 'a', maxPerRoom: 1, late: true },
      { type: 'lunger', w: 2, spots: 'e' },
      { type: 'warden', w: 2, spots: 'h', maxPerRoom: 1, cost: 1.6 },
      { type: 'gloomwing', w: 2, spots: 'f' },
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
    rewards: [], roster: [], tilesPerEnemy: 99,
    palette: {
      sky: ['#2e081a', '#a01c2e', '#ff6c3a'], layers: ['#d84a2a', '#8c1c22', '#521018'], shaft: '#ffb070', haze: '#ff7a48', kit: 'forge',
      wall: '#48101c', wallHi: '#641828', wallLo: '#320b15', deep: '#150508',
      stone: '#0b0d12', brick: '#1c212b', rim: '#ff9848', torch: '#ffd070', glow: '#ff7a2a', accent: '#ff8a3a', motes: 'embers',
    },
    music: { root: 45, scale: 'phrygian', bpm: 132, boss: true },
  },

  foundry: {
    id: 'foundry', name: 'The Foundry', blurb: 'Brass does not rest. Neither do its makers.', tier: 4,
    spine: { len: [6, 7], kinds: { shaft: 5, hall: 3, arena: 0.8 }, link: { U: 5, R: 1.6, L: 1.6 }, exitLink: { U: 2, R: 2, L: 2 } },
    branch: { kinds: { hall: 4, shaft: 1 }, link: { R: 3, L: 3, U: 1, D: 1 } },
    exits: [{ to: 'crown' }],
    rewards: [
      { role: 'treasure', path: [0, 1], zone: [0.1, 0.6] },
      { role: 'vault', path: [0, 1], count: 3 },
      { role: 'shop', path: [0, 1], zone: [0.3, 0.9] },
      { role: 'elite', path: [0, 1], zone: [0.4, 1], chance: 0.7, optional: true },
      { role: 'cursed', path: [0, 1], chance: 0.5, optional: true },
    ],
    secrets: [1, 2], tilesPerEnemy: 9, doorChance: 0.4,
    roster: [
      { type: 'thrall', w: 3, spots: 'h', maxPerRoom: 1, cost: 2 },
      { type: 'lunger', w: 5, spots: 'e' },
      { type: 'husk', w: 2, spots: 'e' },
      { type: 'tallow', w: 4, spots: 'a', maxPerRoom: 2 },
      { type: 'archer', w: 3, spots: 'a', maxPerRoom: 2 },
      { type: 'gloomwing', w: 4, spots: 'f' },
      { type: 'warden', w: 3, spots: 'eh', maxPerRoom: 1, cost: 1.6 },
      { type: 'skitter', w: 3, spots: 'g' },
      { type: 'spitter', w: 3, spots: 'i' },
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
    spine: { len: [7, 8], kinds: { hall: 6, shaft: 2, arena: 1.2 }, link: { R: 3, L: 1.2, U: 1.5, D: 1.5 } },
    branch: { kinds: { hall: 3, shaft: 2 }, link: ANY },
    exits: [{ to: 'crown' }],
    rewards: [
      { role: 'treasure', path: [1, 2], zone: [0.1, 0.6], count: 2 },
      { role: 'vault', path: [0, 2], count: 3 },
      { role: 'shop', path: [0, 1], zone: [0.3, 0.9] },
      { role: 'elite', path: [0, 1], zone: [0.4, 1], chance: 0.7, optional: true },
      { role: 'cursed', path: [0, 1], chance: 0.8, optional: true },
    ],
    secrets: [3, 4], tilesPerEnemy: 9, doorChance: 0.6,
    roster: [
      { type: 'chanter', w: 5, spots: 'a', maxPerRoom: 1 },
      { type: 'warden', w: 4, spots: 'eh', maxPerRoom: 2, cost: 1.6 },
      { type: 'husk', w: 3, spots: 'e' },
      { type: 'archer', w: 4, spots: 'a', maxPerRoom: 2 },
      { type: 'skitter', w: 5, spots: 'g' },
      { type: 'lunger', w: 3, spots: 'e' },
      { type: 'thrall', w: 2, spots: 'h', maxPerRoom: 1, cost: 2 },
      { type: 'gloomwing', w: 3, spots: 'f' },
      { type: 'spitter', w: 2, spots: 'i' },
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
    rewards: [], roster: [], tilesPerEnemy: 99,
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
    rewards: [], roster: [], tilesPerEnemy: 99,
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
