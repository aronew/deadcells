// The world: a fixed graph of biomes, each with its own script (the roguevania level kit's shape:
// see struct.js for what the numbers mean), palette and enemy roster.
//   script.combat       combat rooms spread along the spine (addRooms)
//   script.kinds        template kinds that play combat, cross and teleporter rooms on the main path
//   script.branchKinds  the same off the main path
//   script.*Constraint  which side the parent may join a room from (kit constraint names)
//   script.rewards      reward rooms; op defaults to branchOrAddBetween (inline 2/3, dead end 1/3)
//   script.eliteRoom    chance of an elite room; eliteWander the chance of a wandering elite instead
//   script.trial        chance that a main-path combat room locks its doors until cleared (triggered doors)
//   script.timed        minutes on the run clock before the timed door shuts (the treasure behind it)
//   script.tolls        hidden branches behind toll doors: the difficulty step each one needs
//   lore                story rooms (lore.js): essential ones, then one pick by rarity
//   script.density      enemy density (0.55-1.2 in the kit)
//   script.minEnemies   the level's floor on the enemy total (the kit: 32 in the first biome)
//   roster              rows in order, signature enemy first; qf is the quantity factor. The kit's row
//                       limits: minDifficulty/maxDifficulty (difficulty steps), maxSpawn, maxPerRoom,
//                       maxPerPlatform, minDist (cells between two of it), minCombatBefore
//                       (combat rooms on the way in), spawnChance
//   depth               the biome's layer in the world graph (world.js); exits lead to the next layer,
//                       or sideways (side), and may need a sigil (gate) or a difficulty step (minDifficulty)
// Levels inside a biome are different every run; the world graph between them is fixed (world.js).

import { LORE } from './lore.js';

export const BIOMES = {
  undercroft: {
    id: 'undercroft', name: 'The Undercroft', blurb: 'Where the drowned are shelved.', depth: 0,
    // first biome: ~6 combat rooms, a shop, a chest and two scroll vaults, inline 2/3 of the time
    script: {
      combat: [6, 7], kinds: { hall: 6, shaft: 1.4, arena: 1 }, branchKinds: { hall: 3, shaft: 2 },
      mainConstraint: 'NeverLeft',
      rewards: [
        { type: 'treasure', minDist: 2 }, { type: 'treasure', chance: 0.05 },
        { type: 'shop' }, { type: 'vault', count: 2 }, { type: 'cursed', chance: 0.1, minDist: 2 },
      ],
      eliteRoom: 0.05, density: 0.8, minEnemies: 32,   // [m] the first biome's floor
      timed: 2,   // [m] the first biome's timed door: 2 minutes
    },
    exits: [{ to: 'rookery' }, { to: 'sump', gate: 'rootcall' }],
    secrets: [1, 2], doorChance: 0.5,
    roster: [
      { type: 'husk', qf: 6 },
      { type: 'archer', qf: 5, maxPerRoom: 2 },
      { type: 'skitter', qf: 3.8 },
      { type: 'gloomwing', qf: 2 },
      { type: 'spitter', qf: 2 },
      { type: 'warden', qf: 1.5, maxPerRoom: 1, minCombatBefore: 2 },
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
    id: 'rookery', name: 'Rookery Heights', blurb: 'The wall-walks, and what nests on them.', depth: 1, outdoor: true,
    // outdoor: the spine runs right along the skyline; every reward hangs on a dead end below it
    script: {
      combat: [7, 8], branchKinds: { hall: 2, shaft: 3 },
      mainConstraint: 'HorizontalLevelDirOnly',
      rewards: [
        { type: 'treasure', op: 'branchBetween' }, { type: 'vault', count: 2, op: 'branchBetween' },
        { type: 'shop', op: 'branchBetween' }, { type: 'cursed', chance: 0.35, op: 'branchBetween', minDist: 2 },
      ],
      eliteRoom: 1, density: 0.9,
    },
    // the kit's one sideways link: the Rookery also opens onto the Sump, its neighbour in the same layer
    exits: [{ to: 'chandlery' }, { to: 'gallows' }, { to: 'sump', side: true }],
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
    id: 'sump', name: 'The Sump', blurb: 'Everything the city forgot drains here.', depth: 1,
    // it drains downward: the spine never climbs
    script: {
      combat: [8, 10], kinds: { hall: 5, shaft: 3, arena: 0.6 }, branchKinds: { hall: 3, shaft: 2 },
      mainConstraint: 'NeverUp',
      rewards: [
        { type: 'treasure', minDist: 2 }, { type: 'vault', count: 2 }, { type: 'shop' },
        { type: 'cursed', chance: 0.6, minDist: 2 },
      ],
      eliteRoom: 1, density: 1,
      trial: 0.5, timed: 6,
    },
    exits: [{ to: 'gallows' }, { to: 'chandlery', minDifficulty: 1 }],
    secrets: [2, 3], doorChance: 0.35,
    roster: [
      { type: 'spitter', qf: 6 },
      { type: 'skitter', qf: 6 },
      { type: 'husk', qf: 4 },
      { type: 'tallow', qf: 4, maxPerRoom: 1 },
      { type: 'chanter', qf: 2.5, maxPerRoom: 1, minDist: 16, minCombatBefore: 2 },
      { type: 'lunger', qf: 2 },
      { type: 'warden', qf: 2, maxPerRoom: 1 },
      { type: 'gloomwing', qf: 2 },
    ],
    elite: 'tallow', guardianSigil: 'breaker',
    palette: {
      sky: ['#0a300e', '#2a8216', '#92d82a'], layers: ['#4aa41f', '#226c14', '#12460e'], shaft: '#ccff80', haze: '#9ee84c', kit: 'works',
      wall: '#163630', wallHi: '#244a36', wallLo: '#0e2624', deep: '#041214',
      stone: '#0b0d12', brick: '#1c212b', rim: '#c8e85a', torch: '#e8c860', glow: '#9dff6a', accent: '#9dff6a', motes: 'spores', liquid: '#7fe02a',
    },
    music: { root: 47, scale: 'phrygian', bpm: 78 },
  },

  founder: {
    id: 'founder', name: 'The Casting Floor', blurb: 'The Bellfounder is still at work.', depth: 3, boss: 'founder',
    fixed: [
      { role: 'entrance', kinds: ['entrance'] },
      { role: 'boss', kinds: ['boss'], link: { R: 1 } },
    ],
    exits: [{ to: 'foundry' }, { to: 'reliquary', gate: 'breaker' }],
    roster: [],
    palette: {
      sky: ['#2e081a', '#a01c2e', '#ff6c3a'], layers: ['#d84a2a', '#8c1c22', '#521018'], shaft: '#ffb070', haze: '#ff7a48', kit: 'forge',
      wall: '#3a1430', wallHi: '#561c32', wallLo: '#280e24', deep: '#120612',
      stone: '#0b0d12', brick: '#1c212b', rim: '#ff9848', torch: '#ffc060', glow: '#ff7a2a', accent: '#ff8a3a', motes: 'embers',
    },
    music: { root: 45, scale: 'phrygian', bpm: 132, boss: true },
  },

  foundry: {
    id: 'foundry', name: 'The Foundry', blurb: 'Brass does not rest. Neither do its makers.', depth: 4,
    // it climbs: the spine never drops
    script: {
      combat: [8, 9], kinds: { shaft: 5, hall: 3, arena: 0.8 }, branchKinds: { hall: 4, shaft: 1 },
      mainConstraint: 'NeverDown',
      rewards: [
        { type: 'treasure', minDist: 2 }, { type: 'vault', count: 2 }, { type: 'shop' },
        { type: 'cursed', chance: 0.5, minDist: 2 },
      ],
      eliteRoom: 0, eliteWander: 0.75, density: 0.95,
      trial: 0.6, timed: 17, tolls: [1, 3],
    },
    exits: [{ to: 'weir' }, { to: 'reliquary', side: true }, { to: 'scriptorium', gate: 'rootcall' }],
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
      sky: ['#090c10', '#222a30', '#c8561a'], layers: ['#4a545a', '#2a3238', '#161c22'], shaft: '#ffb070', haze: '#6a747a', kit: 'forge',
      wall: '#1c272e', wallHi: '#29363e', wallLo: '#131b21', deep: '#05080b',
      stone: '#0b0d12', brick: '#1c212b', rim: '#ff9a4a', torch: '#ff8a2a', glow: '#ff7a1a', accent: '#ff7a1a', motes: 'embers',
    },
    music: { root: 48, scale: 'harmonic', bpm: 104 },
  },

  reliquary: {
    id: 'reliquary', name: 'The Reliquary', blurb: 'Saints under glass, and their keepers.', depth: 4,
    script: {
      combat: [9, 11], kinds: { hall: 6, shaft: 2, arena: 1.2 }, branchKinds: { hall: 3, shaft: 2 },
      rewards: [
        { type: 'treasure', count: 2, minDist: 2 }, { type: 'vault', count: 2 }, { type: 'shop', count: 2 },
        { type: 'cursed', chance: 0.8, minDist: 2 },
      ],
      eliteRoom: 0.8, eliteWander: 0.2, density: 1.05,
      trial: 0.7, timed: 17, tolls: [2],
    },
    exits: [{ to: 'scriptorium' }, { to: 'weir', minDifficulty: 2 }],
    secrets: [3, 4], doorChance: 0.6,
    roster: [
      { type: 'chanter', qf: 5, maxPerRoom: 1, minDist: 16 },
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
      wall: '#2a1e52', wallHi: '#3a2a6e', wallLo: '#1c1440', deep: '#0a0820',
      stone: '#0b0d12', brick: '#1c212b', rim: '#f48ee2', torch: '#ffd27a', glow: '#c08aff', accent: '#c08aff', motes: 'dust',
    },
    music: { root: 49, scale: 'aeolian', bpm: 88 },
  },

  // ---------------------------------------------------------------- depth 2: early-mid
  chandlery: {
    id: 'chandlery', name: 'The Chandlery', blurb: 'Wax for ten thousand candles, and the hands that pour it.', depth: 2,
    // warrens of vats and drying racks; the spine never climbs
    script: {
      combat: [8, 9], kinds: { hall: 5, shaft: 2, arena: 1 }, branchKinds: { hall: 3, shaft: 2 },
      mainConstraint: 'NeverUp',
      rewards: [
        { type: 'treasure', minDist: 2 }, { type: 'vault', count: 2 }, { type: 'shop' },
        { type: 'cursed', chance: 0.3, minDist: 2 },
      ],
      eliteRoom: 0, eliteWander: 0.7, density: 1.1,
      trial: 0.5, timed: 11, tolls: [2],
    },
    exits: [{ to: 'founder' }],
    secrets: [1, 3], doorChance: 0.5,
    roster: [
      { type: 'tallow', qf: 6, maxPerRoom: 2 },
      { type: 'husk', qf: 4 },
      { type: 'skitter', qf: 3.5 },
      { type: 'archer', qf: 3, maxPerRoom: 2 },
      { type: 'spitter', qf: 2 },
      { type: 'chanter', qf: 2, maxPerRoom: 1, minDist: 16, minCombatBefore: 2 },
      { type: 'warden', qf: 1.5, maxPerRoom: 1 },
      { type: 'thrall', qf: 1.5, maxPerRoom: 1, minDifficulty: 2 },
    ],
    elite: 'tallow',
    palette: {
      sky: ['#2e1606', '#a2581a', '#ffc35a'], layers: ['#e09a3a', '#a85e1e', '#6a3612'], shaft: '#ffe2a0', haze: '#ffc070', kit: 'hall',
      wall: '#4a2a10', wallHi: '#663a16', wallLo: '#341d0b', deep: '#160b04',
      stone: '#0b0d12', brick: '#1c212b', rim: '#ffcf6a', torch: '#ffe08a', glow: '#ffc05a', accent: '#ffc05a', motes: 'embers',
    },
    music: { root: 46, scale: 'dorian', bpm: 92 },
  },

  gallows: {
    id: 'gallows', name: 'The Gallows Walk', blurb: 'The city hangs its debts out to dry.', depth: 2, outdoor: true,
    // a long wall-walk under the moon; every reward hangs below it, down shafts (the fights stay up on
    // the walls, out in the weather)
    script: {
      combat: [7, 8], branchKinds: { shaft: 3 },
      mainConstraint: 'HorizontalLevelDirOnly',
      rewards: [
        { type: 'treasure', op: 'branchBetween' }, { type: 'vault', count: 2, op: 'branchBetween' },
        { type: 'shop', op: 'branchBetween' }, { type: 'cursed', chance: 0.4, op: 'branchBetween', minDist: 2 },
      ],
      eliteRoom: 0.9, density: 0.7,
    },
    exits: [{ to: 'founder' }],
    secrets: [1, 2], doorChance: 0.4,
    roster: [
      { type: 'archer', qf: 6, maxPerRoom: 2 },
      { type: 'gloomwing', qf: 5 },
      { type: 'lunger', qf: 4 },
      { type: 'husk', qf: 3 },
      { type: 'warden', qf: 2, maxPerRoom: 1 },
      { type: 'skitter', qf: 2 },
      { type: 'chanter', qf: 1.5, maxPerRoom: 1, minDist: 16, minDifficulty: 1 },
    ],
    elite: 'lunger',
    palette: {
      sky: ['#100c2c', '#3a2e6a', '#1e1838'], layers: ['#54487e', '#2e2658', '#16122e'], shaft: '#d8d0ff', haze: '#524878', kit: 'ruins', orb: '#f0ecff', stars: true,
      wall: '#262046', wallHi: '#332a5c', wallLo: '#1a1634', deep: '#0a0818',
      stone: '#0b0d12', brick: '#1c212b', rim: '#c8baff', torch: '#ffc070', glow: '#b8a8ff', accent: '#c8b0ff', motes: 'feathers',
    },
    music: { root: 50, scale: 'aeolian', bpm: 100 },
  },

  // ---------------------------------------------------------------- depth 5: mid-late
  weir: {
    id: 'weir', name: 'The Weir', blurb: 'Where the river is taught to wait.', depth: 5,
    // sluices and gates stepping down to the floodwater
    script: {
      combat: [8, 10], kinds: { hall: 4, shaft: 3, arena: 1 }, branchKinds: { hall: 3, shaft: 2 },
      mainConstraint: 'NeverUp',
      rewards: [
        { type: 'treasure', minDist: 2 }, { type: 'vault', count: 2 }, { type: 'shop' },
        { type: 'cursed', chance: 0.5, minDist: 2 },
      ],
      eliteRoom: 0, eliteWander: 0.8, density: 0.75,
      trial: 0.5, timed: 23, tolls: [1, 4],
    },
    exits: [{ to: 'gaol' }],
    secrets: [2, 3], doorChance: 0.4,
    roster: [
      { type: 'spitter', qf: 5 },
      { type: 'lunger', qf: 4 },
      { type: 'thrall', qf: 3, maxPerRoom: 1 },
      { type: 'gloomwing', qf: 3 },
      { type: 'archer', qf: 3, maxPerRoom: 2 },
      { type: 'skitter', qf: 3 },
      { type: 'tallow', qf: 2, maxPerRoom: 1 },
      { type: 'warden', qf: 2, maxPerRoom: 1, minDifficulty: 1 },
    ],
    elite: 'thrall',
    palette: {
      sky: ['#04202a', '#0e6a7a', '#6ad8d0'], layers: ['#2a9ea4', '#126470', '#0a3e4a'], shaft: '#c4fff4', haze: '#7ae0d6', kit: 'works',
      wall: '#0c3440', wallHi: '#134858', wallLo: '#08242e', deep: '#031015',
      stone: '#0b0d12', brick: '#1c212b', rim: '#8cf2e2', torch: '#ffc070', glow: '#6ae8e0', accent: '#6ae8e0', motes: 'spores', liquid: '#3ac8d0',
    },
    music: { root: 45, scale: 'aeolian', bpm: 84 },
  },

  scriptorium: {
    id: 'scriptorium', name: 'The Scriptorium', blurb: 'Every hymn the bell has rung, copied out by hand.', depth: 5,
    script: {
      combat: [9, 11], kinds: { hall: 6, shaft: 2, arena: 1 }, branchKinds: { hall: 3, shaft: 2 },
      rewards: [
        { type: 'treasure', count: 2, minDist: 2 }, { type: 'vault', count: 2 }, { type: 'shop' },
        { type: 'cursed', chance: 0.6, minDist: 2 },
      ],
      eliteRoom: 1, eliteWander: 0.1, density: 1.15,
      trial: 0.7, timed: 23, tolls: [2, 4],
    },
    exits: [{ to: 'gaol' }],
    secrets: [3, 4], doorChance: 0.6,
    roster: [
      { type: 'chanter', qf: 5, maxPerRoom: 1, minDist: 16 },
      { type: 'archer', qf: 4, maxPerRoom: 2 },
      { type: 'warden', qf: 4, maxPerRoom: 2 },
      { type: 'husk', qf: 3 },
      { type: 'skitter', qf: 3 },
      { type: 'gloomwing', qf: 2 },
      { type: 'thrall', qf: 2, maxPerRoom: 1 },
      { type: 'tallow', qf: 1.5, maxPerRoom: 1, minDifficulty: 2 },
    ],
    elite: 'warden',
    palette: {
      sky: ['#26140a', '#8a4a24', '#f0c27a'], layers: ['#c88a4a', '#8a5226', '#542e14'], shaft: '#ffe8b8', haze: '#f0c890', kit: 'nave',
      wall: '#3a2412', wallHi: '#52331a', wallLo: '#28180c', deep: '#120a04',
      stone: '#0b0d12', brick: '#1c212b', rim: '#ff9a6a', torch: '#ffd88a', glow: '#ffb070', accent: '#e85a4a', motes: 'dust',
    },
    music: { root: 48, scale: 'dorian', bpm: 90 },
  },

  // ---------------------------------------------------------------- depth 6: boss
  gaol: {
    id: 'gaol', name: 'The Iron Gaol', blurb: 'It keeps the city\'s debtors. It means to keep you.', depth: 6, boss: 'gaoler',
    fixed: [
      { role: 'entrance', kinds: ['entrance'] },
      { role: 'boss', kinds: ['boss'], link: { R: 1 } },
    ],
    exits: [{ to: 'bellframe' }],
    roster: [],
    palette: {
      sky: ['#0a1018', '#2e4a5e', '#8aa8b8'], layers: ['#5a7a8a', '#34505e', '#1e3240'], shaft: '#d0e4f0', haze: '#90b0c0', kit: 'works',
      wall: '#1e252c', wallHi: '#2a333c', wallLo: '#141a20', deep: '#06090c',
      stone: '#0b0d12', brick: '#1c212b', rim: '#d0dce6', torch: '#ffc35a', glow: '#9ec0d8', accent: '#d8b45a', motes: 'dust',
    },
    music: { root: 43, scale: 'phrygian', bpm: 128, boss: true },
  },

  // ---------------------------------------------------------------- depth 7: late
  bellframe: {
    id: 'bellframe', name: 'The Bellframe', blurb: 'Timber and rope, all the way up to the Great Bell.', depth: 7,
    // scaffolding inside the tower: the spine only climbs
    script: {
      combat: [9, 10], kinds: { shaft: 5, hall: 3, arena: 1 }, branchKinds: { hall: 3, shaft: 2 },
      mainConstraint: 'NeverDown',
      rewards: [
        { type: 'treasure', minDist: 2 }, { type: 'vault', count: 2 }, { type: 'shop' },
        { type: 'cursed', chance: 0.5, minDist: 2 },
      ],
      eliteRoom: 0, eliteWander: 0.9, density: 0.85,
      trial: 0.6, timed: 30, tolls: [1, 3, 5],
    },
    exits: [{ to: 'crown' }],
    secrets: [1, 2], doorChance: 0.45,
    roster: [
      { type: 'gloomwing', qf: 5 },
      { type: 'archer', qf: 5, maxPerRoom: 2 },
      { type: 'lunger', qf: 4 },
      { type: 'warden', qf: 3, maxPerRoom: 1 },
      { type: 'chanter', qf: 3, maxPerRoom: 1, minDist: 16 },
      { type: 'thrall', qf: 2, maxPerRoom: 1 },
      { type: 'skitter', qf: 2 },
      { type: 'tallow', qf: 1.5, maxPerRoom: 1, minDifficulty: 1 },
    ],
    elite: 'warden',
    palette: {
      sky: ['#060c1e', '#1e3a6e', '#7aa0d8'], layers: ['#4a6eaa', '#2a4478', '#18284a'], shaft: '#d4e4ff', haze: '#98b4e8', kit: 'hall',
      wall: '#16223c', wallHi: '#1f3050', wallLo: '#0f182a', deep: '#050810',
      stone: '#0b0d12', brick: '#1c212b', rim: '#ffd27a', torch: '#ffd070', glow: '#ffcf70', accent: '#ffd76a', motes: 'dust',
    },
    music: { root: 47, scale: 'harmonic', bpm: 108 },
  },

  crown: {
    id: 'crown', name: 'The Belfry Crown', blurb: 'The Great Bell, and the one who rings it.', depth: 8, boss: 'hierophant', final: true,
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
    id: 'lull', name: 'The Lull', blurb: 'Between tolls, the bell is quiet.', depth: -1, rest: true,
    // [m] the rest stop's fixed path (struct.js restTree): entrance, forge, collector, perk shop,
    // fountain, exit, and a challenge door off the entrance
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
for (const [id, list] of Object.entries(LORE)) if (BIOMES[id]) BIOMES[id].lore = list;

// Depth of each biome on the route, for the run summary.
export const BIOME_ORDER = Object.keys(BIOMES).filter((id) => !BIOMES[id].rest).sort((a, b) => BIOMES[a].depth - BIOMES[b].depth);
// Enemy tier by depth. The kit's tiers climb about 3 a depth with a jump at each boss (1, 3-4, 6-7,
// 11-13, 12-14, 19-20, 21-22, 24, 26-27); here the same shape is scaled onto this game's own curves
// (enemies.js hpScale/dmgScale), 0.177 of our tier per kit tier, so the Crown sits at 5.6.
// [m] enemy tiers, the kit's per-level numbers (data/levels.json): the level's base tier, about +3 a
// depth, then extra tiers gained from the entrance to the far end (game/scaling.js has the curves)
export const TIERS = {
  undercroft: [1, 2], rookery: [3, 4], sump: [4, 3], chandlery: [7, 6], gallows: [6, 7], founder: [12, 0],
  foundry: [14, 4], reliquary: [13, 5], weir: [19, 4], scriptorium: [20, 4], gaol: [22, 0], bellframe: [24, 3], crown: [27, 0],
};
for (const b of Object.values(BIOMES)) {
  const [tier, extra] = TIERS[b.id] || [1, 0];
  b.tier = b.rest ? 0 : tier;
  if (b.script) b.script.extraTiers = extra;
}
// The stat scroll a difficulty step adds to a biome [m]: from step 2 ('hard') at depths 1-2, from step
// 3 ('very hard') deeper; the start biome and the bosses get none.
for (const b of Object.values(BIOMES)) if (!b.rest && !b.boss && b.depth > 0) b.bonusScrollFrom = b.depth <= 2 ? 2 : 3;

// Level dressing per biome (src/world/decor.js), inside the kit's measured ranges: floor junk density
// (p25-p75 0.45-0.8), wall junk density (0.25-0.5), vegetation (0-0.45, up to 0.9), floor stamps (0.7-1),
// the wall-stamp noise threshold (0.34 base, 0.5-1 per biome), the junk mode, weather, and holeEvery: the
// back wall is broken open in every nth combat room (every one when unset); puddles: shallow standing
// water in the floor's hollows (a picture only); windows: a high window per room for the god rays.
const VISUALS = {
  undercroft: { holeEvery: 2, floorJunk: 0.6, wallJunk: 0.22, vegetation: 0.3, floorStamps: 1, wallStamp: 0.34 },
  rookery: { floorJunk: 0.45, wallJunk: 0.14, vegetation: 0.45, floorStamps: 1, wallStamp: 0.34, junkMode: 'insideOutside' },
  sump: { floorJunk: 0.5, wallJunk: 0.22, vegetation: 0.6, floorStamps: 1, wallStamp: 0.34, puddles: true },
  founder: { floorJunk: 0.45, wallJunk: 0.14, vegetation: 0, floorStamps: 0.7, wallStamp: 0.34 },
  foundry: { floorJunk: 0.8, wallJunk: 0.28, vegetation: 0.05, floorStamps: 0.7, wallStamp: 0.34 },
  reliquary: { floorJunk: 0.6, wallJunk: 0.28, vegetation: 0.15, floorStamps: 0.85, wallStamp: 0.34 },
  chandlery: { floorJunk: 0.75, wallJunk: 0.25, vegetation: 0.05, floorStamps: 0.8, wallStamp: 0.34 },
  gallows: { floorJunk: 0.45, wallJunk: 0.14, vegetation: 0.35, floorStamps: 1, wallStamp: 0.34, junkMode: 'insideOutside' },
  weir: { floorJunk: 0.5, wallJunk: 0.22, vegetation: 0.5, floorStamps: 1, wallStamp: 0.34, puddles: true },
  scriptorium: { floorJunk: 0.7, wallJunk: 0.28, vegetation: 0.1, floorStamps: 0.85, wallStamp: 0.34, windows: true },
  gaol: { holeEvery: 2, floorJunk: 0.45, wallJunk: 0.17, vegetation: 0, floorStamps: 0.7, wallStamp: 0.34 },
  bellframe: { floorJunk: 0.55, wallJunk: 0.19, vegetation: 0.1, floorStamps: 0.8, wallStamp: 0.34, windows: true },
  crown: { floorJunk: 0.45, wallJunk: 0.14, vegetation: 0.2, floorStamps: 1, wallStamp: 0.34, junkMode: 'insideOutside', weather: 'storm', windows: true },
  lull: { floorJunk: 0.45, wallJunk: 0.14, vegetation: 0.45, floorStamps: 1, wallStamp: 0.34 },
};
for (const [id, v] of Object.entries(VISUALS)) if (BIOMES[id]) BIOMES[id].visuals = v;

// Light and colour per biome (src/render/lighting.js, the renderer, the lamps in game/props.js).
//   ramp     the kit's grading ramp: 5 stops dark to light (makeRamp puts them at luma 0.10-0.59), made to
//            cross hue so a scene is never one colour: its shadows, mids and highlights sit 80-140 deg
//            apart. No stop in 90-170 deg (green) but in the Sump; a cool stop next to a warm one is
//            blue (B > G), so the blend between them passes through grey, not green. Backdrops take it at `grade`, the back walls and the rock at the kit's playfield /
//            front-wall 0.4, characters never.
//   gradePlay how far the back walls are pulled onto the ramp when baked (the kit's playfield 0.4 by
//            default; more for the biomes whose walls are painted in one hue)
//   lightGrade / lightGradeHi  how far the light map leans to the ramp at its brightness, in the shadows
//            and in the brightest pools (lighting.js grade)
//   lightTint how far a lamp's pool recolours the wall to the lamp's own hue (lighting.js tint, 0.6):
//            less where the walls must keep their own colour under the lamps (the Foundry's cold iron)
//   ambientLuma the ambient's brightness (lighting.js, 0.36 by default; a boss room's bossAmbient 0.3)
//   green    the biome's own colour is green (the Sump): the light map's green guard is off
//   exposure the back walls' exposure, fixed (else lighting.js measures it once, from the walls in view)
//   skyRim   the rim the characters take on their upper back edge out in the open
//   shadow   the hue the ambient leans to (the ramp's dark end), shadowK how far
//   warm     the colour of the biome's flames, pulled toward the ramp's highlight end
//   accent   one complementary accent light, a small glowing thing on the walls and floors (props.js
//            'glim'): its kind and colour, and optionally a bigger pool (r, i) and more a room (cells
//            of room per accent, max)
//   outdoorLanterns  a lantern on a post every n cells along the floors out in the open (decor pass)
//   lamps    the mounts a template's lamp marker tries, in order (hang from a ceiling, on a wall, on the
//            floor below), and what stands on each: the kit's presets, lantern 200/1.8 (swinging), torch
//            160/2, candle 115/4, brazier 200/2
const LIGHTS = {
  undercroft: { ramp: ['#121836', '#24386a', '#4a5e86', '#b08a66', '#f0d8a8'], grade: 0.8, shadow: '#1e2a66', warm: '#ffa850', accent: { kind: 'brazier', color: '#ff8a3a' },
    lamps: { order: ['hang', 'wall', 'floor'], hang: 'lantern', wall: 'torch', floor: 'brazier' } },
  rookery: { ramp: ['#2a1838', '#5a2a4a', '#a04a5a', '#e08a6a', '#ffd8a0'], grade: 0.6, skyRim: '#ffc89a', shadow: '#3a2050', warm: '#ffc070', accent: { kind: 'crystal', color: '#6ae0d8' },
    lamps: { order: ['wall', 'floor', 'hang'], hang: 'lantern', wall: 'torch', floor: 'brazier' } },
  // teal shadows, moss mids, a sickly yellow where the lanterns hang, and big magenta fungus pools
  // (green is the Sump's own: the light map's green guard is off here; the fungus is a small local glow)
  sump: { ramp: ['#0b1a22', '#103a40', '#2f5a35', '#7a8a36', '#d8d27a'], grade: 0.8, gradePlay: 0.55, shadow: '#0a2c3a', warm: '#e8d070',
    lightTint: 0.45, green: true,
    accent: { kind: 'fungus', color: '#ff4ad8', cells: 120, max: 4 },
    lamps: { order: ['hang', 'wall', 'floor'], hang: 'lantern', wall: 'torch', floor: 'lantern' } },
  // plum in the shadows, oxblood, orange, a pale gold at the heart of the fire
  founder: { ramp: ['#140a1e', '#4a1a22', '#9a3a20', '#e08a3a', '#ffe39a'], grade: 0.7, gradePlay: 0.65, shadow: '#2a1240', warm: '#ffa040',
    accent: { kind: 'coolant', color: '#3ad8ff' },
    lamps: { order: ['floor', 'wall', 'hang'], hang: 'torch', wall: 'torch', floor: 'brazier' } },
  // soot and blue-grey iron: pale furnace light on cold metal (the iron keeps its colour), slag-orange in the
  // flames, the embers and the accent glims
  foundry: { ramp: ['#0d1318', '#26323a', '#5a6a6e', '#c07a44', '#ffc27a'], grade: 0.7, gradePlay: 0.55, shadow: '#16283a', warm: '#ffb888', lightGradeHi: 0.1, lightTint: 0.2,
    accent: { kind: 'coolant', color: '#ff7a1a' },
    lamps: { order: ['floor', 'hang', 'wall'], hang: 'torch', wall: 'torch', floor: 'brazier' } },
  // indigo shadows, violet and rose mids, candle gold; one violet accent, no teal
  reliquary: { ramp: ['#0e1232', '#2a2860', '#54407e', '#c08a6a', '#f4d8a0'], grade: 0.8, gradePlay: 0.5, shadow: '#141e58', warm: '#ffd27a', accent: { kind: 'crystal', color: '#8a5cff' },
    lamps: { order: ['floor', 'wall', 'hang'], hang: 'chandelier', wall: 'candle', floor: 'candle' } },
  chandlery: { ramp: ['#141428', '#2a2234', '#6a4428', '#c8842e', '#ffe0a0'], grade: 0.8, shadow: '#20203e', warm: '#ffd070', accent: { kind: 'ghost', color: '#7ab0ff' },
    lamps: { order: ['hang', 'wall', 'floor'], hang: 'chandelier', wall: 'candle', floor: 'candle' } },
  // a storm-dark sky with a value anchor low, warm lanterns on the walk (posts in the open, decor pass)
  gallows: { ramp: ['#08061a', '#221c44', '#4a3e70', '#8a7898', '#f0c890'], grade: 0.6, skyRim: '#d8d0ff', shadow: '#141038', warm: '#ffa850', accent: { kind: 'brazier', color: '#ff7a3a' },
    outdoorLanterns: 12,
    lamps: { order: ['hang', 'wall', 'floor'], hang: 'lantern', wall: 'torch', floor: 'lantern' } },
  weir: { ramp: ['#081628', '#0e2e46', '#1e5470', '#8a98a8', '#f0d8a8'], grade: 0.8, shadow: '#0a1e3a', warm: '#ffb060', accent: { kind: 'brazier', color: '#ff8a4a' },
    lamps: { order: ['hang', 'floor', 'wall'], hang: 'lantern', wall: 'torch', floor: 'lantern' } },
  scriptorium: { ramp: ['#161020', '#2e1e2c', '#74401e', '#c08048', '#f8e0b0'], grade: 0.8, shadow: '#24183a', warm: '#ffd080', accent: { kind: 'ghost', color: '#5ad0e0' },
    lamps: { order: ['wall', 'floor', 'hang'], hang: 'chandelier', wall: 'candle', floor: 'candle' } },
  // cold slate under sodium-yellow lamps
  gaol: { ramp: ['#0c1116', '#1c242c', '#3c4854', '#6d7a86', '#ffd98a'], grade: 0.8, gradePlay: 0.55, shadow: '#101c2c', warm: '#ffc35a', accent: { kind: 'brazier', color: '#ff7a30' },
    lamps: { order: ['wall', 'floor', 'hang'], hang: 'torch', wall: 'torch', floor: 'torch' } },
  bellframe: { ramp: ['#0c1028', '#1e2c50', '#3e5478', '#8a8a86', '#f0d8a0'], grade: 0.8, shadow: '#141c44', warm: '#ffc060', accent: { kind: 'brazier', color: '#ff9a40' },
    lamps: { order: ['hang', 'wall', 'floor'], hang: 'lantern', wall: 'torch', floor: 'brazier' } },
  crown: { ramp: ['#0a1420', '#18324a', '#3e5a6a', '#c89a4a', '#ffe2a0'], grade: 0.6, shadow: '#0a1640', warm: '#ffc070', accent: { kind: 'brazier', color: '#ffa040' },
    lamps: { order: ['floor', 'wall', 'hang'], hang: 'lantern', wall: 'torch', floor: 'brazier' } },
  lull: { ramp: ['#081a26', '#12364c', '#3a5a78', '#9a968a', '#f0e0b0'], grade: 0.6, shadow: '#0c2438', warm: '#ffd090', accent: { kind: 'crystal', color: '#7ae8d0' },
    lamps: { order: ['hang', 'wall', 'floor'], hang: 'lantern', wall: 'torch', floor: 'lantern' } },
};
for (const [id, v] of Object.entries(LIGHTS)) if (BIOMES[id]) BIOMES[id].visuals = { ...(BIOMES[id].visuals || {}), ...v };

// ---------------------------------------------------------------- surfaces
// What each biome is built of (src/render/terrain.js draws it; this block is only the materials, apart from
// the palettes and the light above, so each part can change without the other):
//   wall  the back wall: pattern (the rows of pieces: brick, ashlar, granite, claybrick, plates, wetashlar,
//         sewer, rampart, flint, timberframe, halftimber, plaster, panels), what breaks it up every 8-12
//         cells (breaker) and what spans two breakers (span), and its tones [dark, light] (else from the
//         palette). slag: glowing slag runs in some joints of a plate wall (no more than three seams to a
//         screen, each carrying a light: level.slagLights); gilt: a gilt line in its bands; iron: iron
//         straps. Its damage stamps go in its own material: stone and brick spall, and only a plastered
//         wall shows the brick under it (two patches to a screen at most).
//   rock  the solid rock in front of the play: its face (hewn stones, courses of blocks bw x bh with a
//         mortar of `mortar` px, strata, cobbles, plates, rubble or timber), how rough the blocks are,
//         wet (drip streaks and a sheen line), a bevel or a chamfer round each block (px), veins (the
//         share of blocks with one), a plaster skim over part of the face (its share), how much the blocks'
//         values vary, its tones [dark, light], the mortar's tone, and the ledge top (lip: slab, plank,
//         iron, soldier, marble, wet, capstone, moulding, or frieze: a carved band a cell deep). No face
//         repeats a pattern of 2 cells or less that alternates by more than 20% luma: a biome's rock reads
//         by its block size, its edges and its lip, never a graphic tile.
//   deck  the one-way platform: trestle, grate, corbel, chain, bellbeam, girder, marble, tracery, slimy,
//         plank, shelf, brickcorbel
const SURFACES = {
  undercroft: { wall: { pattern: 'brick', breaker: 'buttress', span: 'arch' },
    rock: { face: 'hewn', tones: ['#121a38', '#46588a'], lip: 'slab' }, deck: 'corbel' },
  rookery: { wall: { pattern: 'rampart', breaker: 'buttress', tones: ['#2e1a2a', '#8a5a62'] },
    rock: { face: 'strata', tones: ['#26141f', '#8e5658'], lip: 'capstone' }, deck: 'plank' },
  sump: { wall: { pattern: 'sewer', breaker: 'buttress', span: 'arch' },
    rock: { face: 'courses', bw: 14, bh: 7, mortar: 1, wet: 1, tones: ['#14281f', '#4a6c4a'], lip: 'wet' }, deck: 'slimy' },
  founder: { wall: { pattern: 'claybrick', breaker: 'mould', span: 'arch', vary: 0.9, tones: ['#3a1218', '#a8442a'] },
    rock: { face: 'courses', bw: 24, bh: 12, mortar: 1, bond: 'flemish', tones: ['#2e1014', '#8a3420'], lip: 'soldier' }, deck: 'brickcorbel' },
  foundry: { wall: { pattern: 'plates', small: true, slag: true, vary: 0.9, breaker: 'girder', span: 'bracing', tones: ['#161c22', '#6a7682'] },
    rock: { face: 'plates', bw: 44, bh: 30, slag: true, tones: ['#10161b', '#4c5862'], lip: 'iron' }, deck: 'girder' },
  reliquary: { wall: { pattern: 'ashlar', gilt: true, breaker: 'column', span: 'arch' },
    rock: { face: 'courses', bw: 24, bh: 24, mortar: 1, chamfer: 2, vary: 0.24, tones: ['#1a1436', '#5a4888'], lip: 'frieze' }, deck: 'tracery' },
  chandlery: { wall: { pattern: 'halftimber', breaker: 'post' },
    rock: { face: 'rubble', tones: ['#22140a', '#7a5430'], lip: 'plank' }, deck: 'trestle' },
  gallows: { wall: { pattern: 'flint', breaker: 'buttress', tones: ['#16142a', '#5e587e'], mortarTone: '#6a6484' },
    rock: { face: 'cobble', tones: ['#121226', '#4c4a72'], mortarTone: '#3e3a58', lip: 'slab' }, deck: 'chain' },
  weir: { wall: { pattern: 'wetashlar', breaker: 'buttress', span: 'arch', tones: ['#162624', '#6a8a80'] },
    rock: { face: 'courses', bw: 40, bh: 20, mortar: 1, wet: 2, tones: ['#10201e', '#587a70'], lip: 'wet' }, deck: 'slimy' },
  scriptorium: { wall: { pattern: 'panels', breaker: 'bookcase' },
    rock: { face: 'courses', bw: 16, bh: 8, mortar: 1, vary: 0.3, skim: 0.3, tones: ['#20120a', '#7a5034'], lip: 'plank' }, deck: 'shelf' },
  gaol: { wall: { pattern: 'granite', breaker: 'cell', vary: 0.8, tones: ['#242a32', '#6d7a86'] },
    rock: { face: 'courses', bw: 48, bh: 24, mortar: 2, rough: 1, tones: ['#1c2128', '#646f7a'], lip: 'iron' }, deck: 'grate' },
  bellframe: { wall: { pattern: 'timberframe', breaker: 'post', span: 'truss', tones: ['#26180e', '#94683e'] },
    rock: { face: 'timber', tones: ['#1c120a', '#6e4a2a'], lip: 'plank' }, deck: 'bellbeam' },
  crown: { wall: { pattern: 'ashlar', gilt: true, big: true, breaker: 'column', span: 'arch' },
    rock: { face: 'courses', bw: 48, bh: 24, mortar: 1, bevel: 2, vein: 0.33, vary: 0.2, tones: ['#16222e', '#5a6e82'], lip: 'marble' }, deck: 'marble' },
  lull: { wall: { pattern: 'plaster', breaker: 'column', span: 'arch', tones: ['#2a2420', '#b8a488'] },
    rock: { face: 'drystone', tones: ['#10262a', '#4a7a70'], lip: 'slab' }, deck: 'plank' },
};
for (const [id, s] of Object.entries(SURFACES)) if (BIOMES[id]) BIOMES[id].surface = s;
