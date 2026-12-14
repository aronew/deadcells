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
      skyTop: '#0b1020', skyBot: '#1c2a44', fog: '#2a4160', wall: '#1d2536', wallHi: '#2a3550', wallLo: '#121826',
      face: '#565c74', stone: '#0b0d12', brick: '#1c212b', rim: '#5f86b8', ambient: '#93a0c6', torch: '#ffb45e', glow: '#58d6c9',
      accent: '#58d6c9', motes: 'dust',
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
      skyTop: '#161a3a', skyBot: '#b0566a', fog: '#e09a7a', wall: '#2a2238', wallHi: '#3c3050', wallLo: '#1a1526',
      face: '#6a5266', stone: '#0d0c14', brick: '#221f30', rim: '#f0a078', ambient: '#c8a6b4', torch: '#ffc070', glow: '#ffd28a',
      accent: '#ffb070', motes: 'feathers',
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
      skyTop: '#07140f', skyBot: '#173326', fog: '#2f6a4a', wall: '#16261f', wallHi: '#22392d', wallLo: '#0d1813',
      face: '#4f5f50', stone: '#090e0c', brick: '#18241e', rim: '#6fc48a', ambient: '#86b494', torch: '#c8ff7a', glow: '#9dff6a',
      accent: '#9dff6a', motes: 'spores', liquid: '#3fae5a',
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
      skyTop: '#1a0c08', skyBot: '#4a1c0c', fog: '#a04818', wall: '#2a1a14', wallHi: '#402820', wallLo: '#180e0a',
      face: '#6a4a3a', stone: '#0e0a09', brick: '#2a1c16', rim: '#ff9848', ambient: '#cc9a78', torch: '#ffa040', glow: '#ff7a2a',
      accent: '#ff8a3a', motes: 'embers',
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
      skyTop: '#170a06', skyBot: '#3c1608', fog: '#8a3a12', wall: '#291a15', wallHi: '#3e2920', wallLo: '#170e0b',
      face: '#684838', stone: '#0d0908', brick: '#281a14', rim: '#ff8a3a', ambient: '#c4927a', torch: '#ff9a3a', glow: '#ff6a1a',
      accent: '#ff8a3a', motes: 'embers',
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
      skyTop: '#120a1e', skyBot: '#2a1848', fog: '#5a3a8a', wall: '#211a33', wallHi: '#32284c', wallLo: '#130e20',
      face: '#585072', stone: '#0b0911', brick: '#201a2e', rim: '#b08af0', ambient: '#a494cc', torch: '#e0b0ff', glow: '#c08aff',
      accent: '#c08aff', motes: 'dust',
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
      skyTop: '#05060f', skyBot: '#1a2a52', fog: '#4a6ab0', wall: '#161c30', wallHi: '#222a46', wallLo: '#0c101e',
      face: '#46527a', stone: '#08090f', brick: '#1a1f30', rim: '#9ec0ff', ambient: '#98a8d4', torch: '#a0d0ff', glow: '#7ab0ff',
      accent: '#ffd76a', motes: 'dust',
    },
    music: { root: 44, scale: 'harmonic', bpm: 140, boss: true },
  },

  lull: {
    id: 'lull', name: 'The Lull', blurb: 'Between tolls, the bell is quiet.', tier: 0, rest: true,
    fixed: [{ role: 'lull', kinds: ['lull'] }],
    exits: [{ to: null }, { to: null }],
    rewards: [], roster: [], tilesPerEnemy: 99,
    palette: {
      skyTop: '#0a1018', skyBot: '#16283a', fog: '#2a5068', wall: '#182430', wallHi: '#243646', wallLo: '#0e161e',
      face: '#4a6270', stone: '#0a0d11', brick: '#1a222b', rim: '#7ac0d0', ambient: '#9cbccc', torch: '#9ae8ff', glow: '#58d6c9',
      accent: '#58d6c9', motes: 'dust',
    },
    music: { root: 50, scale: 'lydian', bpm: 60, calm: true },
  },
};

export const FIRST_BIOME = 'undercroft';

// Depth of each biome on the route, for the run summary.
export const BIOME_ORDER = ['undercroft', 'rookery', 'sump', 'founder', 'foundry', 'reliquary', 'crown'];
export const BIOME_STAGE = { undercroft: 1, rookery: 2, sump: 2, founder: 3, foundry: 4, reliquary: 4, crown: 5 };
