// Level dressing, following the roguevania kit's visuals rules (reference/visuals.md). The rooms carry only
// collision and markers; everything decorative is placed here at load time from the merged grid, so any
// template in any combination comes out dressed. The renderer draws what this module decides.
//
// Kit order: cell flags -> floor stamps -> room set pieces and exclusions -> decor zones -> front corners ->
// zone furniture, then junk -> wall stamps and ceiling stamps -> vegetation, smoke, water, cliff glow ->
// lights and decor entities (torches, candles) -> critters. Big pieces claim cells first by setting flags;
// junk takes what is left; edge growth goes last. Every placement checks the flags of every cell it covers.
import { T, SPIKE, isSolidTile, isDrawnSolid, isOneWayTile, isLadderTile, F_BACK, F_SECRET, F_LIQUID } from './tiles.js';
import { ParkMiller } from '../core/util.js';

// ---- the kit's cell flags (the useful ones)
export const K = {
  Collision: 1 << 0, OneWay: 1 << 1, Ladder: 1 << 2, LadderTop: 1 << 3, Water: 1 << 4, Spike: 1 << 5,
  OnGround: 1 << 6, OnOneWay: 1 << 7, UnderOneWay: 1 << 8, Ceiling: 1 << 9, NearWall: 1 << 10, NearCliff: 1 << 11,
  StonePlatform: 1 << 12, Door: 1 << 13, BgWall: 1 << 14,
  Decorated: 1 << 15, WallUsed: 1 << 16, GroundUsed: 1 << 17, WallStamped: 1 << 18, FloorStamped: 1 << 19, CeilingStamped: 1 << 20,
  NoDeco: 1 << 21, NoSmoke: 1 << 22, Secret: 1 << 23, BgWallHole: 1 << 24,
  // within 2 cells of where a mob or the boss starts: nothing taller than 12 px stands on its floor there
  FightLane: 1 << 25,
};

// The kit's numbers (data/visuals.json) and the biome defaults; a biome overrides them in `visuals`.
export const KIT = {
  defaults: { floorJunk: 0.6, wallJunk: 0.22, vegetation: 0.2, floorStamps: 1, wallStamp: 0.34, junkMode: 'same' },
  zone: { height: 5, minWidth: 3 },
  junkRelax: 6, junkInsetPx: 6, wallJunkWeights: [4, 3, 2],
  // a zone with back wall may get one big set piece standing on its floor (an archway, an alcove...), if it
  // is wide enough to keep a cell of wall either side and the wall is free up to the piece's height
  setPiece: { chance: 0.4, tries: 4 },
  wallStamps: { sizes: [6, 4, 3, 2, 1], scale: 0.3, octaves: 3 },
  ceilingStamps: { scale: 0.15, octaves: 4, threshold: 0.5, big: 5, medium: 3, small: 2, mirror: 0.5 },
  floorStampNoise: { freqs: [1, 2, 4, 8, 16, 32], weights: [0.2, 0.5, 1, 0.7, 0.5, 0.4] },
  vegetation: { scale: 0.2, octaves: 4, foliage: 0.85, moss: 0.65, leaves: 0.85, leavesPer: [2, 3], size: [0.75, 1], rot: 0.2 },
  smokeMinRun: 4,
  corners: { min: 3, big: 6, scan: 8 },
  light: {
    torch: { r: 160, i: 2 }, lantern: { r: 200, i: 1.8 }, candle: { r: 115, i: 4 }, brazier: { r: 200, i: 2 }, fill: { r: 160, i: 0.8 },
    hero: { r: 250, i: 1 }, highlight: { r: 72, i: 0.7, depth: 0.9 }, elite: { r: 240, i: 1.8 }, exit: { r: 140, i: 1.5 },
    // the glow under a ledge's end (the kit's highlight at every NearCliff cell): bright at the lip and
    // falling off fast (a preset may name its decay: here from the centre, squared), so it marks the drop
    // without flooding the wall; kept out of the bloom (renderer)
    cliff: { r: 120, i: 1.2, depth: 0.9, decay: [0, 2] },
    teleport: { r: 200, i: 0.7 }, teleportOn: { r: 240, i: 4 }, eliteShrine: { r: 160, i: 2 }, shop: { r: 160, i: 0.8 },
    fountain: { r: 250, i: 2 }, fountainEmpty: { r: 200, i: 0.5 }, currency: { r: 100, i: 6 }, rare: { r: 200, i: 7 }, legendary: { r: 160, i: 2.2 },
    itemAltar: { r: 65, i: 2.2 }, boss: { r: 300, i: 5 }, bossOff: { r: 150, i: 3 },
    // the biomes' accent glows (fungus, coolant, crystal): inside the measured preset range (radius p25-p75
    // 100-200 px, intensity 1.5-3)
    glow: { r: 150, i: 1.6 },
  },
  flickerShare: 0.25, decorLightSpacing: 144, candleSpacing: 96, accentSpacing: 192, accentCells: 200,
};
// A light's intensity as the alpha the renderer screens its light sprite with (a torch, intensity 2, is 0.95).
export const lightAlpha = (i) => Math.min(1.1, 0.25 + 0.35 * i);
// The kit's flicker: base + (cos(t*0.05 + phase) + 1)*0.05 + rand*0.06 + 0.16, with t in 60 Hz ticks.
export function flicker(base, t, phase) { return base + (Math.cos(t * 60 * 0.05 + phase) + 1) * 0.05 + Math.random() * 0.06 + 0.16; }

// The silhouette pieces by backdrop kit: furniture claims a zone (footprint in cells, spacing for repeats),
// floor junk fills what is left, ceiling pieces hang by size, foliage grows on vegetation cells.
const FURNITURE = {
  grave: { w: 2, h: 1, space: 4 }, statue: { w: 2, h: 2, space: 7 }, fence: { w: 2, h: 1, space: 2 },
  cage_down: { w: 2, h: 1, space: 6 }, stump: { w: 2, h: 1, space: 5 }, sapling: { w: 2, h: 2, space: 5 },
};
// a boss arena's own lamps burn at this share, so the altar's pool and the furnace mouths carry the room
const BOSS_LAMP_DIM = 0.5;
const KITS = {
  hall: { furniture: ['grave', 'statue'], floor: ['rubble', 'bones', 'pebbles', 'skull', 'pot'], outdoor: ['rubble', 'pebbles'], ceil: { big: ['roots', 'vines', 'hook'], medium: ['cage', 'moss'], small: ['stalactites', 'moss'] }, foliage: ['grass', 'fern'], wall: ['ring', 'sconce', 'crack', 'shelf', 'niche', 'chains', 'tapestry', 'window'] },
  ruins: { furniture: ['fence', 'stump', 'sapling'], floor: ['rubble', 'pebbles', 'plank'], outdoor: ['rubble', 'pebbles', 'plank'], ceil: { big: ['banner', 'vines'], medium: ['beam', 'moss'], small: ['moss'] }, foliage: ['grass', 'reeds', 'thorns', 'fern'], wall: ['crack', 'window', 'sconce', 'tapestry', 'shield', 'ring', 'plaque', 'bars'] },
  works: { furniture: ['cage_down', 'stump'], floor: ['rubble', 'bones', 'pebbles', 'pot'], outdoor: ['rubble', 'pebbles'], ceil: { big: ['roots', 'vines', 'hook'], medium: ['moss'], small: ['stalactites', 'moss'] }, foliage: ['reeds', 'fern', 'grass'], wall: ['vent', 'ring', 'crack', 'pipes', 'chains', 'grate', 'gauge', 'shelf'] },
  forge: { furniture: ['cage_down', 'stump'], floor: ['rubble', 'bones', 'ingot', 'pebbles'], outdoor: ['rubble'], ceil: { big: ['hook', 'banner'], medium: ['cage', 'beam'], small: ['hook'] }, foliage: ['thorns'], wall: ['vent', 'gear', 'chains', 'pipes', 'shelf', 'grate', 'crack', 'plaque'] },
  nave: { furniture: ['statue', 'grave'], floor: ['rubble', 'bones', 'candles', 'pot', 'skull'], outdoor: ['rubble'], ceil: { big: ['banner', 'hook'], medium: ['cage', 'moss'], small: ['moss'] }, foliage: ['fern', 'grass'], wall: ['sconce', 'niche', 'tapestry', 'shield', 'window', 'shelf', 'crack', 'plaque'] },
};
// floor junk footprints in cells (pieces drawn from the ink kit are wider than the procedural ones)
const JUNK_W = { rubble: 2, bones: 2, pebbles: 1, skull: 1, pot: 1, plank: 2, ingot: 1, candles: 1 };
// the big set pieces by kit, and their footprint in cells (wide, tall)
const ARCH_KIT = { hall: ['arch', 'alcove'], nave: ['gothic', 'arcade', 'alcove'], works: ['culvert', 'sluice'], forge: ['furnace', 'arch'], ruins: ['ruin', 'arcade'] };
export const ARCHES = { arch: [4, 6], alcove: [4, 6], gothic: [3, 7], arcade: [3, 6], culvert: [4, 4], sluice: [3, 5], furnace: [5, 5], ruin: [5, 5] };
const WALL_SIZE = { ring: 1, sconce: 1, plaque: 1, crack: 1, vent: 1, gauge: 1, gear: 2, shelf: 2, chains: 2, pipes: 2, shield: 2, bars: 2, window: 3, niche: 3, tapestry: 3, grate: 3 };

// ---- noise: smooth value noise summed over octaves, normalised to 0..1 (the kit's stand-in for Perlin)
function makeNoise(seed) {
  const h = (x, y) => { let n = (x * 374761393 + y * 668265263 + seed * 982451653) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const s = (t) => t * t * (3 - 2 * t);
  const v = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = s(x - xi), fy = s(y - yi);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const n2 = (x, y, scale, oct) => { let sum = 0, amp = 1, tot = 0, f = scale; for (let o = 0; o < oct; o++) { sum += v(x * f + o * 17.3, y * f) * amp; tot += amp; amp *= 0.5; f *= 2; } return sum / tot; };
  // the floor stamps' 1D noise: frequencies 1..32 over a run, weighted
  const n1 = (x, row) => {
    let sum = 0, tot = 0;
    KIT.floorStampNoise.freqs.forEach((f, k) => { const w = KIT.floorStampNoise.weights[k]; sum += v(x * f / 64, row * 7 + k * 31) * w; tot += w; });
    return sum / tot;
  };
  return { n2, n1 };
}

// the biomes out on the walls, where gallows stand along the floors
const GALLOWS = new Set(['gallows']);

// Each biome's own fixtures (drawn by render/dress.js, as 'dress' props): what stands on the floors of its
// rooms (ground; open: out under the sky), hangs on its back walls (wall) and from its ceilings (ceil).
// Pieces claim their cells before the generic furniture and junk, so those fill in round them.
const DRESS = {
  undercroft: { ground: ['coffin', 'urns', 'urns', 'coffin'], wall: ['loculus'] },
  rookery: { ground: ['crate', 'nest'], open: ['nest', 'perch', 'nest', 'crate'] },
  sump: { ground: ['barrel', 'barrel'], wall: ['pipe'] },
  founder: { ground: ['mould', 'bell', 'clay', 'tools', 'mould'] },
  foundry: { ground: ['crucible', 'slagcart', 'ingots', 'crucible'], ceil: ['chain'] },
  reliquary: { ground: ['case', 'candles', 'kneeler', 'case'] },
  chandlery: { ground: ['vat', 'tallow', 'vat'], wall: ['rack'] },
  gallows: { ground: ['barrel', 'notice'], open: ['gibbet', 'notice', 'barrel', 'gibbet'] },
  weir: { ground: ['sluice', 'sluice', 'barrel'], ceil: ['moss'], wallChance: 0 },
  gaol: { ground: ['straw', 'celldoor', 'cellbars', 'bucket', 'straw', 'cellbars'], wall: ['bars', 'shackles'] },
  bellframe: { ground: ['rope', 'timber', 'smallbell'], wall: ['pulley'] },
  crown: { ground: ['hammer', 'smallbell', 'rope'] },
  lull: { ground: ['bench', 'barrel'] },
};
// each piece's cells (wide, tall); its picture fits inside them
const DRESS_SIZE = {
  straw: [2, 1], celldoor: [2, 3], cellbars: [2, 4], bucket: [1, 1], bars: [2, 2], shackles: [1, 2], mould: [3, 2], bell: [2, 2], clay: [2, 1], tools: [1, 3],
  crucible: [2, 2], slagcart: [3, 2], ingots: [2, 1], sluice: [3, 3], moss: [2, 2], loculus: [3, 2], coffin: [3, 1], urns: [2, 1],
  nest: [2, 1], perch: [1, 3], crate: [1, 1], barrel: [1, 2], pipe: [2, 2], grate: [2, 2], case: [2, 2], candles: [1, 2], kneeler: [2, 1],
  vat: [3, 2], tallow: [2, 1], rack: [3, 2], gibbet: [2, 4], notice: [1, 3], rope: [2, 1], timber: [3, 1], smallbell: [2, 2], pulley: [1, 3],
  hammer: [1, 3], bench: [2, 1], chain: [1, 1],
};

// the biome's fixtures no taller than 12 px, which may stand in a fight lane
const LOW_DRESS = new Set(['straw', 'clay', 'rope', 'ingots', 'hoard']);
// where each fixture the wall pass uses hangs: on the wall (centre) or on the floor (bottom centre)
const DRESS_AT = { mould: 'ground', bell: 'ground', bars: 'wall', shackles: 'wall', pipe: 'wall', pulley: 'wall', rack: 'wall', loculus: 'wall' };

// ---- what breaks up a bare stretch of back wall (step 9b), by biome, in the order each is tried:
//   pilaster       a pilaster, post or girder from the floor to the ceiling, in the biome's build (mat)
//   arch:KEY       one of the kit's big set pieces standing on the floor (ARCHES)
//   kit:KIND       a painted kit piece on the wall (WALL_SIZE)
//   dress:KIND     one of the biome's own fixtures (DRESS_SIZE, DRESS_AT)
//   banner         a pair of banners or one, in the biome's cloth (cloth), hung from a rod or the ceiling
//   beam           a timber or iron beam across the wall on corbels
//   coolbell       a bell cooling on a chain from the ceiling (the Bellfounder)
//   hungbell       a bell in its headstock with its wheel and rope (the Bellframe): one a room
//   hole           an opening in the back wall to the halls behind (combat rooms only)
// small: what is tried when nothing bigger fits.
const FEATURES = {
  undercroft: { mat: 'stone', cloth: 'velvet', deck: ['pilaster', 'arch:alcove', 'kit:niche', 'banner', 'kit:tapestry', 'arch:arch', 'dress:loculus'], small: ['kit:ring', 'kit:chains', 'kit:shelf'] },
  rookery: { mat: 'rampart', cloth: 'ochre', deck: ['pilaster', 'arch:ruin', 'banner', 'kit:shield', 'beam', 'kit:tapestry'], small: ['kit:ring', 'kit:plaque', 'kit:shield'] },
  sump: { mat: 'brick', deck: ['pilaster', 'arch:culvert', 'dress:pipe', 'kit:grate', 'kit:pipes', 'arch:sluice'], small: ['kit:vent', 'kit:ring', 'kit:gauge'] },
  founder: { mat: 'brick', cloth: 'ochre', deck: ['dress:mould', 'coolbell', 'pilaster', 'dress:bell', 'beam', 'kit:chains', 'coolbell'], small: ['kit:chains', 'kit:vent', 'kit:plaque'] },
  foundry: { mat: 'iron', deck: ['pilaster', 'arch:furnace', 'kit:pipes', 'kit:gear', 'beam', 'kit:grate'], small: ['kit:vent', 'kit:gear', 'kit:plaque'], beam: 'iron' },
  reliquary: { mat: 'marble', gilt: true, cloth: 'violet', deck: ['arch:gothic', 'pilaster', 'kit:niche', 'banner', 'arch:arcade', 'kit:tapestry'], small: ['kit:plaque', 'kit:shield', 'kit:shelf'] },
  chandlery: { mat: 'wood', cloth: 'ochre', deck: ['dress:rack', 'beam', 'pilaster', 'kit:shelf', 'banner', 'dress:rack'], small: ['kit:shelf', 'kit:ring', 'kit:chains'] },
  gallows: { mat: 'flint', cloth: 'navy', deck: ['pilaster', 'arch:ruin', 'banner', 'beam', 'kit:shield'], small: ['kit:ring', 'kit:plaque'] },
  weir: { mat: 'stone', deck: ['arch:sluice', 'pilaster', 'arch:culvert', 'kit:grate', 'kit:pipes'], small: ['kit:ring', 'kit:vent', 'kit:gauge'] },
  scriptorium: { mat: 'wood', cloth: 'velvet', deck: ['arch:gothic', 'kit:niche', 'hole', 'banner', 'kit:tapestry', 'arch:arcade'], small: ['kit:plaque', 'kit:shield', 'kit:sconce'] },
  gaol: { mat: 'granite', deck: ['pilaster', 'dress:bars', 'dress:shackles', 'kit:chains', 'kit:grate', 'hole'], small: ['kit:ring', 'kit:chains', 'kit:plaque'] },
  bellframe: { mat: 'wood', cloth: 'ochre', deck: ['hungbell', 'beam', 'dress:pulley', 'pilaster', 'banner', 'kit:chains'], small: ['kit:chains', 'kit:ring', 'kit:plaque'] },
  crown: { mat: 'marble', gilt: true, cloth: 'navy', deck: ['pilaster', 'arch:arcade', 'banner', 'kit:shield', 'arch:gothic', 'kit:tapestry'], small: ['kit:shield', 'kit:plaque', 'kit:ring'] },
  lull: { mat: 'stone', cloth: 'teal', deck: ['arch:arch', 'banner', 'pilaster', 'kit:tapestry', 'arch:alcove'], small: ['kit:ring', 'kit:plaque', 'kit:sconce'] },
};
// the pilaster's width in px by its build
const PILASTER_W = { wood: 26, iron: 28, stone: 32, brick: 32, marble: 30, granite: 34, rampart: 34, flint: 32 };
// Wall stamps: the masonry stamps the renderer paints itself suit only these walls (knocked-out bricks on
// brick, a lifted plate, split panels, the brick under the plaster); every other biome takes a deck of
// its own, drawn as 'decal' props (render/dress.js decalArt). At most 2 to a screen, 8+ cells apart.
const TERRAIN_STAMPS = new Set(['undercroft', 'foundry', 'scriptorium', 'chandlery', 'lull']);
const DECALS = {
  rookery: ['spall', 'lichen', 'moss'], sump: ['stain', 'efflor', 'moss'], founder: ['soot', 'efflor', 'spall'],
  reliquary: ['fresco', 'spall', 'crack'], gallows: ['lichen', 'crack', 'spall'], weir: ['stain', 'moss', 'efflor'],
  gaol: ['tally', 'spall', 'stain'], bellframe: ['plate', 'split', 'plate'], crown: ['spall', 'crack', 'stain'],
};
// the wall junk the renderer keeps (the windows' glass and rays, cracks in the wall itself, sconces);
// the rest goes on the props layer, so it is lit like a prop and not fogged to a ghost
const TERRAIN_JUNK = new Set(['window', 'bars', 'crack', 'sconce']);
// and the pieces a breaker may not stand on
const BIG_JUNK = new Set(['window', 'bars', 'niche', 'shelf', 'tapestry', 'grate', 'pipes', 'gear']);
// the Bellframe hangs lanterns from its beams: one every ~12 cells of ceiling, 2-3 cells down
const HANG_LANTERNS = { bellframe: 12 };

export function dressLevel(level, biome, seed = level.seed) {
  const W = level.w, H = level.h, rng = new ParkMiller(((seed * 7919) ^ 0x5eed) >>> 0 || 1);
  const N = makeNoise(rng.int(1, 1e6));
  // A noise field over the whole grid, ranked so its values spread evenly over 0..1: a threshold of 0.8 then
  // keeps a fifth of the cells, the way a full-range Perlin field would.
  const field = (dx, scale, oct) => {
    const vals = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) vals[y * W + x] = N.n2(x + dx, y, scale, oct);
    const order = Array.from(vals.keys()).sort((a, b) => vals[a] - vals[b]), out = new Float32Array(W * H);
    order.forEach((k, r) => { out[k] = r / (order.length - 1); });
    return (x, y) => out[y * W + x];
  };
  const V = { ...KIT.defaults, ...(biome.visuals || {}) };
  const pal = biome.palette || {};
  const kit = KITS[pal.kit] || KITS.hall;
  const F = new Uint32Array(W * H);
  const id = (x, y) => y * W + x;
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const f = (x, y) => (inside(x, y) ? F[id(x, y)] : K.Collision);
  const set = (x, y, b) => { if (inside(x, y)) F[id(x, y)] |= b; };
  const tile = (x, y) => (inside(x, y) ? level.tiles[id(x, y)] : 1);
  const solid = (x, y) => isDrawnSolid(tile(x, y));
  const standOn = (x, y) => solid(x, y) || isOneWayTile(tile(x, y));
  const room = (x, y) => (inside(x, y) ? level.rooms[level.roomAt[id(x, y)]] : null);
  const out = {
    flags: F, furniture: [], floorJunk: [], wallJunk: [], arches: [], stamps: [], ceil: [], veg: [], ivy: [], leaves: [], beams: [],
    smoke: [], water: [], puddles: [], lights: [], floorStamp: new Uint8Array(W * H), hole: new Uint8Array(W * H), critters: { rats: [], crows: [], nests: [] }, zones: [], stats: {},
    treasure: [],
  };
  // the back props (the wall's features, the set pieces, the kit's painted pieces, the decals): drawn
  // before every other prop (they go first in the spawns), each with its cells reserved from the
  // renderer's breakers (an arch entry the renderer has no picture for)
  const decals = [], feat = [];
  const reserve = (x0, y0, w, h) => out.arches.push({ key: 'reserved', x: (x0 + w / 2) * T, y: (y0 + h) * T, w, h: h - 1 });
  // a row of floor cells some of which are in a fight lane
  const inLane = (x0, y, w) => { for (let dx = 0; dx < w; dx++) if (f(x0 + dx, y) & K.FightLane) return true; return false; };

  // ---- 1. cell flags
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = id(x, y), t = level.tiles[i], fl = level.flags[i];
    let b = 0;
    if (isDrawnSolid(t)) b |= K.Collision;
    else if (isSolidTile(t)) b |= K.NoDeco;          // roll gaps and invisible walls: drawn as open air, never dressed
    if (isOneWayTile(t)) b |= K.OneWay;
    if (isLadderTile(t)) b |= K.Ladder;
    if (t === 4) b |= K.LadderTop;
    if (t === SPIKE) b |= K.Spike | K.NoDeco;
    if (fl & F_LIQUID) b |= K.Water;
    if (fl & F_SECRET) b |= K.Secret | K.NoDeco;
    if (!isDrawnSolid(t)) {
      if ((fl & F_BACK) && level.roomAt[i] >= 0) b |= K.BgWall;
      if (solid(x, y + 1)) b |= K.OnGround; else if (isOneWayTile(tile(x, y + 1))) b |= K.OnOneWay;
      if (solid(x, y - 1)) b |= K.Ceiling;
      if (isOneWayTile(tile(x, y - 1))) b |= K.UnderOneWay;
      if (solid(x - 1, y) || solid(x + 1, y)) b |= K.NearWall;
      // floor next to a drop of 2 cells or more
      if ((b & (K.OnGround | K.OnOneWay)) && [-1, 1].some((d) => !standOn(x + d, y + 1) && !standOn(x + d, y + 2) && !solid(x + d, y))) b |= K.NearCliff;
    }
    if (isOneWayTile(t) && !solid(x, y + 1) && !solid(x, y + 2)) b |= K.StonePlatform;
    F[i] |= b;
  }
  // doors: the cell and the 2 above; exits and links alike
  const doorAt = (cx, cy) => { for (let k = 0; k <= 2; k++) set(cx, cy - k, K.Door | K.NoDeco | K.NoSmoke); };
  for (const e of level.exits) { const cx = Math.floor(e.x / T), cy = Math.floor(e.y / T) - 1; for (let dx = -1; dx <= 1; dx++) doorAt(cx + dx, cy); }
  for (const s of level.spawns) {
    const cx = Math.floor(s.x / T), cy = Math.floor((s.y - 1) / T);
    if (s.type === 'door' || s.type === 'bossDoor') { for (const dx of [-1, 0]) for (let k = 0; k < 5; k++) set(cx + dx, cy - k, K.Door | K.NoDeco | K.NoSmoke); continue; }
    // a mob's or the boss's start: its fight lane
    if (s.type === 'enemy' || s.type === 'boss') for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, K.FightLane);
    if (s.type === 'enemy' || s.type === 'torch' || s.type === 'chain' || s.type === 'window') continue;
    // examinable objects: their rect + 3 cells each side + 2 up; loot: the cell and the one above
    const big = ['teleporter', 'merchant', 'forge', 'fountain', 'riteAltar', 'tuner', 'boss', 'shopItem', 'chest', 'cursedChest', 'altar'].includes(s.type);
    const r = big ? 3 : 0, up = big ? 4 : 1;
    for (let dy = 0; dy <= up; dy++) for (let dx = -r; dx <= r; dx++) set(cx + dx, cy - dy, K.NoDeco | (big ? K.NoSmoke : 0));
  }
  // the hero's start and every exit get a 10x5 box for their equipment
  // (its top two rows stay open to what hangs on the wall: step 9b may use them)
  const softBox = new Uint8Array(W * H);
  const box = (cx, cy) => { for (let dy = 0; dy < 5; dy++) for (let dx = -5; dx < 5; dx++) { set(cx + dx, cy - dy, K.NoDeco); if (dy >= 3 && inside(cx + dx, cy - dy)) softBox[id(cx + dx, cy - dy)] = 1; } };
  if (level.playerStartCell) box(level.playerStartCell.x, level.playerStartCell.y);
  for (const e of level.exits) box(Math.floor(e.x / T), Math.floor(e.y / T) - 1);

  // ---- 2. floor stamps: grass lips along floor runs, where the 1D noise is under the biome's chance
  for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) {
    if (!(f(x, y) & K.OnGround) || (f(x, y) & (K.Water | K.Door))) continue;
    if (N.n1(x, y) < V.floorStamps * 0.95 + 0.04) { out.floorStamp[id(x, y)] = 1; set(x, y, K.FloorStamped); }
  }

  // ---- 3. room set pieces and exclusions
  const spawnsByRoom = new Map();
  for (const s of level.spawns) { if (!spawnsByRoom.has(s.room)) spawnsByRoom.set(s.room, []); spawnsByRoom.get(s.room).push(s); }
  const newSpawns = [];
  for (const r of level.rooms) {
    const ss = spawnsByRoom.get(r.id) || [];
    if (r.role === 'treasure') {
      // the whole room is NoDeco: the chest stands alone between two torches, with a soft fill above it
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) set(x, y, K.NoDeco | K.NoSmoke);
      const chest = ss.find((s) => s.type === 'chest' || s.type === 'cursedChest');
      // only its own two torches: the template's lamps go (step 10), and the chest stands twice the size
      // on a plinth (props.js)
      for (const s of ss) if ((s.type === 'torch' && !s.kit) || s.type === 'chain' || s.type === 'dress') s.drop = true;
      out.treasure.push({ x0: r.x * T, y0: r.y * T, x1: (r.x + r.w) * T, y1: (r.y + r.h) * T, room: r.id });
      if (chest) {
        chest.grand = true;
        const cx = Math.floor(chest.x / T), cy = Math.floor((chest.y - 1) / T);
        // and the screen round it, whatever room it reaches into: only the plinth, the chest, its two
        // torches and a few coins on the floor
        for (let y = cy - 9; y <= cy + 3; y++) for (let x = cx - 13; x <= cx + 13; x++) set(x, y, K.NoDeco | K.NoSmoke);
        out.treasure.push({ x0: (cx - 13) * T, y0: (cy - 9) * T, x1: (cx + 14) * T, y1: (cy + 4) * T, room: r.id });
        for (const [d, k] of [[-3, 1], [3, 2], [-5, 3]]) {
          const x = cx + d;
          if (k === 3 && (cx * 7 + cy) % 2) continue;
          if (!inside(x, cy) || solid(x, cy) || !solid(x, cy + 1) || (f(x, cy) & (K.Water | K.Door | K.Ladder))) continue;
          level.spawns.push({ type: 'dress', kind: 'hoard', x: (x + 0.5) * T, y: (cy + 1) * T, seed: (cx * 31 + k * 7) & 4095, flip: d > 0, room: r.id });
        }
        for (const d of [-7, 7]) {
          let tx = cx + d; const ty = cy - 4;
          while (tx !== cx && (!inside(tx, ty) || solid(tx, ty) || room(tx, ty) !== r)) tx -= Math.sign(d);
          if (tx !== cx) newSpawns.push({ type: 'torch', x: (tx + 0.5) * T, y: (ty + 0.5) * T, room: r.id, kit: 'treasure' });
        }
        // the fill hangs 6 cells up, or as high as the room's air allows
        let fy = cy - 5; while (fy < cy && solid(cx, fy)) fy++;
        out.lights.push({ x: chest.x, y: fy === cy - 5 ? chest.y - 6 * T : (fy + 0.5) * T, ...lightOf('fill', pal.torch), why: 'treasure fill' });
      }
    }
    if (r.role === 'elite') {
      for (const s of ss) if (s.type === 'enemy' && s.elite) out.lights.push({ x: s.x, y: s.y - T, ...lightOf('eliteShrine', '#ff5a2a'), why: 'elite shrine', room: r.id, elite: true });
    }
    if (r.role === 'shop' || r.role === 'vault' || r.role === 'cursed' || r.kind === 'boss') {
      for (const s of ss) if (['merchant', 'shopItem', 'cursedChest', 'chest', 'boss'].includes(s.type)) {
        const cx = Math.floor(s.x / T), cy = Math.floor((s.y - 1) / T);
        for (let dy = 0; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) set(cx + dx, cy - dy, K.NoDeco);
      }
    }
  }

  // ---- 3b. back-wall holes [m]: combat rooms only, and in the prison-like biomes (visuals.holeEvery 2)
  // every second one. Voronoi points over the room's interior, relaxed 3 times, each carving a ragged
  // opening where the painted backdrop shows through. The kit carves 5 cells around w*h*0.02 points; at
  // this game's room sizes that reads as a sieve, so here a room gets one opening per ~220 cells, each a
  // noisy disc 2.4-4.6 cells across.
  // Never on doors, ladders, set pieces or within a cell of the rock, so the wall always frames the hole.
  {
    const hr = new ParkMiller(((seed * 104729) ^ 0x401e) >>> 0 || 1);
    let nth = 0;
    for (const r of level.rooms) {
      if (r.role !== 'combat') continue;
      if ((nth++ % (V.holeEvery || 1)) !== 0) continue;
      const n = Math.max(1, Math.round(r.w * r.h / 220));
      const x0 = (r.x + 2) * T, x1 = (r.x + r.w - 2) * T, y0 = (r.y + 2) * T, y1 = (r.y + r.h - 2) * T;
      if (x1 <= x0 || y1 <= y0) continue;
      const pts = []; for (let i = 0; i < n; i++) pts.push([x0 + hr.next() * (x1 - x0), y0 + hr.next() * (y1 - y0)]);
      lloyd(pts, x0, y0, x1, y1, 3);
      for (const [px, py] of pts) {
        const cx = Math.floor(px / T), cy = Math.floor(py / T), rad = 2.4 + hr.next() * 2.2, sq = 0.6 + hr.next() * 0.5, cut = [];
        for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
          const x = cx + dx, y = cy + dy, v = f(x, y);
          if (Math.hypot(dx, dy / sq) > rad + (N.n2(x * 3, y * 3, 0.9, 1) - 0.5) * 1.6) continue;
          if (!(v & K.BgWall) || (v & (K.NoDeco | K.Door | K.Ladder | K.LadderTop | K.Water | K.Secret))) continue;
          if (room(x, y) !== r) continue;
          let near = false;
          for (let k = 0; k < 9 && !near; k++) near = !!(f(x + (k % 3) - 1, y + ((k / 3) | 0) - 1) & K.Collision);
          if (near) continue;
          cut.push(id(x, y));
        }
        // too small to read as an opening (a cramped spot): leave the wall whole
        if (cut.length < 7) continue;
        for (const i of cut) { F[i] |= K.BgWallHole; out.hole[i] = 1; }
      }
    }
  }

  // ---- 4. decor zones: ground zones exactly 5 tall and 3+ wide, with the same back-wall state
  const zoneCell = (x, y) => {
    const v = f(x, y);
    if (!(v & K.OnGround) || (v & (K.Door | K.Ladder | K.NoDeco | K.Water | K.Decorated))) return false;
    for (let k = 1; k < KIT.zone.height; k++) { const u = f(x, y - k); if (u & (K.Collision | K.NoDeco | K.Door | K.Ladder | K.OneWay)) return false; }
    return true;
  };
  for (let y = 1; y < H; y++) {
    let x0 = -1, back = 0;
    for (let x = 0; x <= W; x++) {
      const ok = x < W && zoneCell(x, y), bk = x < W ? (f(x, y) & K.BgWall) : -1;
      if (ok && x0 >= 0 && bk !== back) { closeZone(x0, x, y, back); x0 = -1; }
      if (ok && x0 < 0) { x0 = x; back = bk; }
      if (!ok && x0 >= 0) { closeZone(x0, x, y, back); x0 = -1; }
    }
  }
  function closeZone(x0, x1, y, back) {
    const w = x1 - x0;
    if (w < KIT.zone.minWidth) return;
    const z = { x: x0, y: y - KIT.zone.height + 1, w, h: KIT.zone.height, floor: y, back: !!back, room: level.roomAt[id(x0, y)] };
    out.zones.push(z);
  }

  // ---- 5. front corners: a brace across inner corners with 3x3 or more of air, a big one with a highlight at 6x6
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (solid(x, y) || !solid(x, y - 1) || (f(x, y) & (K.NoDeco | K.Door | K.Ladder))) continue;
    for (const dir of [-1, 1]) {
      if (!solid(x - dir, y) || !solid(x + dir, y - 1)) continue;
      let w = 0; while (w < KIT.corners.scan && !solid(x + dir * w, y) && solid(x + dir * w, y - 1)) w++;
      let h = 0; while (h < KIT.corners.scan && !solid(x, y + h) && solid(x - dir, y + h)) h++;
      if (w < KIT.corners.min || h < KIT.corners.min) continue;
      let clear = true;
      for (let j = 0; j < 3 && clear; j++) for (let i = 0; i < 3 && clear; i++) if (solid(x + dir * i, y + j) || (f(x + dir * i, y + j) & (K.Door | K.Ladder | K.OneWay))) clear = false;
      if (!clear) continue;
      const big = w >= KIT.corners.big && h >= KIT.corners.big;
      out.beams.push({ x, y, dir, big, wall: dir > 0 ? x * T : (x + 1) * T, top: y * T });
      if (big) out.lights.push({ x: (x + dir * 2.5 + 0.5) * T, y: (y + 3) * T, ...lightOf('highlight', pal.glow), why: 'overhang' });
    }
  }

  // ---- 5b. the biome's own fixtures (DRESS), from their own generator so the rest of the dressing keeps
  //          its numbers: up to two on a zone's floor (one per 7 cells), one on its back wall, and a few
  //          hung from the ceilings; never in treasure rooms or secret pockets
  const DS = DRESS[biome.id] || null;
  if (DS) {
    const dr = new ParkMiller(((seed * 40503) ^ 0xd2e55) >>> 0 || 1);
    const skip = (r) => !r || r.role === 'treasure' || r.role === 'secret';
    const push = (kind, x, y, room) => level.spawns.push({ type: 'dress', kind, x, y, seed: dr.int(0, 9999), flip: dr.chance(0.5), room });
    for (const z of out.zones) {
      if (skip(level.rooms[z.room])) continue;
      const list = z.back ? DS.ground : DS.open;
      for (let k = 0, n = list ? Math.min(2, Math.floor(z.w / 7)) : 0; k < n; k++) {
        if (!dr.chance(0.75)) continue;
        const kind = dr.pick(list), [w, h] = DRESS_SIZE[kind];
        if (w + 1 > z.w) continue;
        for (let t = 0; t < 5; t++) {
          const cx = z.x + dr.int(0, z.w - w);
          if (!freeRow(cx, z.floor, w, h) || (!LOW_DRESS.has(kind) && inLane(cx, z.floor, w))) continue;
          claim(cx, z.floor, w, h, K.GroundUsed | K.Decorated | K.WallUsed);
          push(kind, (cx + w / 2) * T, (z.floor + 1) * T, z.room);
          break;
        }
      }
      if (z.back && DS.wall && dr.chance(DS.wallChance ?? 0.55)) {
        const kind = dr.pick(DS.wall), [w, h] = DRESS_SIZE[kind];
        for (let t = 0; t < 5 && w + 1 <= z.w; t++) {
          const cx = z.x + dr.int(0, z.w - w), cy = z.floor - h;
          if (!freeArch(cx, cy, w, h)) continue;
          claim(cx, cy + h - 1, w, h, K.WallUsed);
          push(kind, (cx + w / 2) * T, (cy + h / 2) * T, z.room);
          break;
        }
      }
    }
    // from the ceilings: one per ~160 cells of room (3 at most), 6 cells apart, over 3 cells of clear air
    if (DS.ceil) for (const r of level.rooms) {
      if (skip(r) || r.open) continue;
      const want = Math.min(3, Math.round(r.w * r.h / 160)), got = [];
      const cands = [];
      for (let y = r.y + 1; y < r.y + r.h - 3; y++) for (let x = r.x + 1; x < r.x + r.w - 2; x++) {
        if (room(x, y) !== r) continue;
        let ok = true;
        for (let dx = 0; dx < 2 && ok; dx++) {
          const v = f(x + dx, y);
          if (!(v & K.Ceiling) || !(v & K.BgWall) || (v & (K.NoDeco | K.Door | K.Ladder | K.WallUsed | K.Water | K.OneWay))) ok = false;
          for (let k = 1; k <= 3 && ok; k++) if (f(x + dx, y + k) & (K.Collision | K.Door | K.Ladder | K.OneWay | K.NoDeco)) ok = false;
        }
        if (ok) cands.push([x, y]);
      }
      for (const [x, y] of dr.shuffle(cands)) {
        if (got.length >= want) break;
        if (got.some(([gx, gy]) => Math.abs(gx - x) < 6 && Math.abs(gy - y) < 4)) continue;
        got.push([x, y]);
        const kind = dr.pick(DS.ceil);
        if (kind === 'chain') { level.spawns.push({ type: 'chain', x: (x + 0.5) * T, y: y * T, room: r.id, len: dr.int(2, 4) }); continue; }
        claim(x, y + 1, 2, 2, K.WallUsed | K.CeilingStamped);
        push(kind, (x + 1) * T, y * T, r.id);
      }
    }
  }

  // ---- 6. per zone: furniture claims first, then floor junk, then wall junk (by the junk mode)
  const deckFloor = (z) => {
    const m = V.junkMode;
    if (m === 'none') return null;
    if (!z.back) return m === 'inside' ? null : m === 'insideOutside' ? kit.outdoor : kit.floor;
    return kit.floor;
  };
  const arches = ARCH_KIT[pal.kit] || ARCH_KIT.hall;
  for (const z of out.zones) {
    const deck = deckFloor(z);
    // a big set piece on the zone's floor, against the wall, before anything else claims it
    if (z.back && !level.outdoor && rng.chance(KIT.setPiece.chance)) {
      const key = rng.pick(arches), [w, h] = ARCHES[key];
      for (let t = 0; t < KIT.setPiece.tries && z.w >= w + 2; t++) {
        const cx = z.x + 1 + rng.int(0, z.w - w - 2), cy = z.floor - h + 1;
        if (!freeArch(cx, cy, w, h) || inLane(cx, z.floor, w)) continue;
        claim(cx, z.floor, w, h, K.WallUsed);
        feat.push({ type: 'kitpiece', key: 'arch/' + key, x: (cx + w / 2) * T, y: (z.floor + 1) * T, at: 'ground', flip: key !== 'ruin' && rng.chance(0.5), room: z.room });
        reserve(cx, cy, w, h);
        break;
      }
    }
    // furniture: by zone size, repeated evenly with n = floor(W / space)
    if (kit.furniture.length && z.w >= 4 && rng.chance(DS && DS.ground ? 0.25 : 0.45)) {
      const fits = kit.furniture.filter((k) => FURNITURE[k].w + 2 <= z.w && FURNITURE[k].h <= z.h - 2 && (z.back || k !== 'statue'));
      if (fits.length) {
        const key = rng.pick(fits), P = FURNITURE[key], n = Math.max(1, Math.floor(z.w / P.space)), flip = rng.chance(0.5);
        for (let k = 0; k < n; k++) {
          const cx = z.x + Math.floor((k + 0.5) * z.w / n - P.w / 2);
          if (!freeRow(cx, z.floor, P.w, P.h, K.FightLane)) continue;
          claim(cx, z.floor, P.w, P.h, K.GroundUsed | K.Decorated | K.WallUsed);
          // (on the props layer: lit like a prop, not fogged into the wall)
          feat.push({ type: 'kitpiece', key: 'kit/' + key, x: (cx + P.w / 2) * T, y: (z.floor + 1) * T, at: 'ground', scale: 0.9 + rng.next() * 0.2, flip: key === 'fence' ? flip : rng.chance(0.5), room: z.room });
        }
      }
    }
    // floor junk: fill the width with shuffled pieces, then drop floor((1 - density) * n) of them
    if (deck && V.floorJunk > 0) {
      const pieces = []; let x = z.x;
      const bag = rng.shuffle(deck.slice());
      let bi = 0;
      while (x < z.x + z.w) { const key = bag[bi++ % bag.length], w = JUNK_W[key] || 1; if (x + w > z.x + z.w) break; pieces.push({ key, x, w }); x += w; if (bi % bag.length === 0) rng.shuffle(bag); }
      const drop = Math.floor((1 - V.floorJunk) * pieces.length);
      for (const p of rng.shuffle(pieces).slice(drop)) {
        if (!freeRow(p.x, z.floor, p.w, 1, K.GroundUsed)) continue;
        if ((p.key === 'rubble' || p.key === 'bones' || p.key === 'pot') && inLane(p.x, z.floor, p.w)) continue;   // taller than 12 px
        claim(p.x, z.floor, p.w, 1, K.GroundUsed);
        out.floorJunk.push({ key: p.key, x: (p.x + p.w / 2) * T + (rng.next() - 0.5) * 6, y: (z.floor + 1) * T, w: p.w, scale: 0.8 + rng.next() * 0.25, flip: rng.chance(0.5), seed: rng.int(0, 9999) });
      }
    }
  }
  function freeRow(x0, floor, w, h, extra = 0) {
    for (let dx = 0; dx < w; dx++) {
      if (!(f(x0 + dx, floor) & K.OnGround)) return false;
      for (let dy = 0; dy < h; dy++) if (f(x0 + dx, floor - dy) & (K.Collision | K.NoDeco | K.Door | K.Ladder | K.Water | K.GroundUsed | K.Decorated | extra)) return false;
    }
    return true;
  }
  function freeArch(x0, y0, w, h) {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
      const v = f(x0 + dx, y0 + dy);
      if (!(v & K.BgWall) || (v & (K.Water | K.WallUsed | K.Door | K.Ladder | K.LadderTop | K.Collision | K.NoDeco | K.OneWay | K.BgWallHole))) return false;
    }
    return true;
  }
  function freeWall(x0, y0, s) {
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) {
      const v = f(x0 + dx, y0 + dy);
      if (!(v & K.BgWall) || (v & (K.Water | K.WallUsed | K.Door | K.Ladder | K.LadderTop | K.Collision | K.NoDeco | K.OneWay | K.BgWallHole))) return false;
    }
    return true;
  }
  function claim(x0, floor, w, h, b) { for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < h; dy++) set(x0 + dx, floor - dy, b); }

  // ---- 7. (the wall stamps go last, after the wall's features: step 9c)
  // ceiling stamps: runs of ceiling where the noise is over 0.5; 5+ cells take a big piece, 3+ a medium, 2+ a small
  const C = KIT.ceilingStamps, ceilNoise = field(500, C.scale, C.octaves);
  for (let y = 1; y < H; y++) {
    let x0 = -1;
    for (let x = 0; x <= W; x++) {
      const v = x < W ? f(x, y) : 0;
      const ok = x < W && (v & K.Ceiling) && !(v & (K.NoDeco | K.Door | K.Ladder | K.CeilingStamped)) && ceilNoise(x, y) >= C.threshold;
      if (ok && x0 < 0) x0 = x;
      if (!ok && x0 >= 0) {
        const n = x - x0, sz = n >= C.big ? 'big' : n >= C.medium ? 'medium' : n >= C.small ? 'small' : null;
        if (sz) {
          const key = rng.pick(kit.ceil[sz]), cx = x0 + Math.floor(n / 2);
          let clear = 0; while (clear < 8 && !solid(cx, y + clear) && !(f(cx, y + clear) & K.OneWay)) clear++;
          if (clear >= 3) {
            out.ceil.push({ key, x: (cx + (n % 2 ? 0.5 : 0)) * T, y: y * T, size: sz, clear, scale: 0.8 + rng.next() * 0.3, flip: rng.chance(C.mirror) });
            for (let i = x0; i < x; i++) set(i, y, K.CeilingStamped);
          }
        }
        x0 = -1;
      }
    }
  }

  // ---- 8. vegetation: where the noise is at least 1 - vegetation, on visible solid cells: foliage on top
  //         (85%), moss below (65%), ivy on the wall face, and 2-3 leaves on a one-way (85%)
  const VG = KIT.vegetation, veg = V.vegetation, vegNoise = field(999, VG.scale, VG.octaves);
  for (let y = 1; y < H - 1; y++) for (let x = 0; x < W; x++) {
    const t = tile(x, y);
    if (vegNoise(x, y) < 1 - veg) continue;
    if (isOneWayTile(t)) {
      if (rng.chance(VG.leaves) && !(f(x, y - 1) & K.NoDeco)) out.leaves.push({ x, y, n: rng.int(VG.leavesPer[0], VG.leavesPer[1]), seed: rng.int(0, 9999) });
      continue;
    }
    if (!isDrawnSolid(t) || (level.flags[id(x, y)] & F_SECRET)) continue;
    const up = f(x, y - 1), dn = f(x, y + 1);
    if (!(up & (K.Collision | K.NoDeco | K.Water | K.Ladder | K.Door)) && room(x, y - 1) && rng.chance(VG.foliage)) {
      out.veg.push({ kind: 'foliage', key: rng.pick(kit.foliage), x: (x + 0.5) * T + (rng.next() - 0.5) * 8, y: y * T, scale: VG.size[0] + rng.next() * (VG.size[1] - VG.size[0]), rot: (rng.next() * 2 - 1) * VG.rot, flip: rng.chance(0.5) });
    }
    if (!(dn & (K.Collision | K.NoDeco | K.Water | K.Ladder | K.Door | K.CeilingStamped)) && room(x, y + 1) && rng.chance(VG.moss)) {
      out.veg.push({ kind: 'moss', x: (x + 0.5) * T, y: (y + 1) * T, len: 4 + rng.next() * 12, seed: rng.int(0, 9999) });
    }
    for (const d of [-1, 1]) {
      const v = f(x + d, y);
      if (!(v & (K.Collision | K.NoDeco | K.Ladder | K.Door | K.OneWay)) && room(x + d, y) && rng.chance(0.3)) out.ivy.push({ x: d > 0 ? (x + 1) * T : x * T, y: y * T, dir: d, len: 10 + rng.next() * 22, seed: rng.int(0, 9999) });
    }
  }

  // ---- 9. ground smoke: one stretched cloud strip per floor run of 4+ cells with no door
  for (let y = 1; y < H; y++) {
    let x0 = -1;
    for (let x = 0; x <= W; x++) {
      const v = x < W ? f(x, y) : 0;
      const ok = x < W && (v & (K.OnGround | K.OnOneWay)) && !(v & (K.Door | K.NoSmoke | K.Water | K.Secret));
      if (ok && x0 < 0) x0 = x;
      if (!ok && x0 >= 0) { if (x - x0 >= KIT.smokeMinRun) out.smoke.push({ x: x0, y, w: x - x0, ph: rng.next() * 6.28 }); x0 = -1; }
    }
  }
  // water: the surface cells of each pool, each with its own light (softer than the old one in two, as
  // there are twice as many)
  for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) {
    if ((f(x, y) & K.Water) && !(f(x, y - 1) & K.Water)) {
      out.water.push({ x, y });
      out.lights.push({ x: (x + 0.5) * T, y: y * T + 6, r: 44, i: 0.3, a: 0.22, depth: 0.9, color: pal.liquid || pal.glow, flicker: false, why: 'water' });
    }
  }
  // shallow standing water in the drains (visuals.puddles): every floor hollow 2-24 cells wide with rock
  // rising on both sides fills with it, deeper the wider the hollow; and on the long flat floors a thin
  // film lies here and there, 3-7 cells long, tapering to nothing at its ends. Drawn over the floor; only
  // a picture, so the floor, its collision and everything standing on it stay as they are. Each surface
  // cell has a soft light in the liquid's colour. Its own rng, so nothing else moves.
  if (V.puddles) {
    const pr = new ParkMiller(((seed * 6151) ^ 0x7d1e) >>> 0 || 1);
    const wet = (x, y) => x >= 0 && x < W && solid(x, y) && !solid(x, y - 1) && !isOneWayTile(tile(x, y - 1)) && tile(x, y - 1) !== SPIKE && !isLadderTile(tile(x, y - 1))
      && !(f(x, y - 1) & (K.Door | K.Water | K.Secret | K.NoDeco | K.LadderTop));
    const add = (q) => {
      out.puddles.push(q);
      for (let x = q.x0; x <= q.x1; x++) out.lights.push({ x: (x + 0.5) * T, y: q.y * T - Math.max(2, q.depth - 2), r: 40, i: 0.26, a: 0.2, depth: 0.9, color: pal.liquid || pal.glow, flicker: false, why: 'water' });
    };
    for (let y = 2; y < H; y++) {
      let x0 = -1;
      for (let x = 0; x <= W; x++) {
        const ok = x < W && wet(x, y);
        if (ok && x0 < 0) x0 = x;
        if (!ok && x0 >= 0) {
          const n = x - x0;
          if (n >= 2 && n <= 24 && solid(x0 - 1, y - 1) && solid(x, y - 1)) add({ x0, x1: x - 1, y, depth: Math.min(11, 5 + pr.int(0, 3) + (n >> 3)), ph: pr.next() * 6.28 });
          else if (n >= 10) {
            // a long flat floor: a film every dozen cells or so, clear of the run's ends
            for (let a = x0 + 2 + pr.int(0, 4); a + 3 <= x - 2; ) {
              const len = 3 + pr.int(0, 4), b = Math.min(x - 3, a + len - 1);
              if (b - a >= 2 && pr.chance(0.7)) add({ x0: a, x1: b, y, depth: 4 + pr.int(0, 1), ph: pr.next() * 6.28, flat: true });
              a = b + 8 + pr.int(0, 8);
            }
          }
          x0 = -1;
        }
      }
    }
    // the films on the open floors first (a spot you can walk up to from either side), the longest first
    out.puddles.sort((a, b) => (b.flat ? 1 : 0) - (a.flat ? 1 : 0) || (b.x1 - b.x0) - (a.x1 - a.x0));
  }
  // gallows out on the walls (GALLOWS biomes): a post 5-7 cells high on an open floor, an arm 2.5-3.5
  // cells out with a brace under it, and a lantern hung from the arm's end, every 9-13 cells along the
  // long floors so a screen holds two or three; they stand behind the play (render/gallows.js), and
  // their lanterns are lamps like any other (a quarter flicker). Its own rng, so nothing else moves.
  out.gallows = [];
  if (GALLOWS.has(biome.id)) {
    const gr = new ParkMiller(((seed * 2789) ^ 0x3a61) >>> 0 || 1);
    const clear = (x, y) => inside(x, y) && !solid(x, y) && !isOneWayTile(tile(x, y)) && !isLadderTile(tile(x, y))
      && !(f(x, y) & (K.Collision | K.NoDeco | K.Door | K.Ladder | K.LadderTop | K.Secret | K.Water));
    const floor = (x, y) => solid(x, y) && clear(x, y - 1);
    for (let y = 8; y < H; y++) {
      let x0 = -1;
      for (let x = 0; x <= W; x++) {
        const ok = x < W && floor(x, y);
        if (ok && x0 < 0) x0 = x;
        if (!ok && x0 >= 0) {
          for (let a = x0 + 1 + gr.int(0, 3); a <= x - 2; ) {
            const hc = 5 + gr.int(0, 2), dir = gr.chance(0.5) ? 1 : -1, arm = 2.5 + gr.next(), len = 26 + gr.int(0, 20);
            const ac = Math.ceil(arm), lx = a + dir * Math.round(arm * 0.85);
            let fits = lx >= x0 && lx < x && !(f(a, y - 1) & K.FightLane);
            for (let k = 1; k <= hc + 1 && fits; k++) fits = clear(a, y - k);
            for (let k = 1; k <= ac && fits; k++) fits = clear(a + dir * k, y - hc) && clear(a + dir * k, y - hc - 1) && clear(a + dir * k, y - hc + 1);
            for (let k = 1; k < hc && fits; k++) fits = clear(lx, y - k);
            if (fits) {
              const px = (a + 0.5) * T, top = y * T - hc * T, lxp = px + dir * arm * T * 0.85, ly = top + 6 + len;
              out.gallows.push({ x: px, y: y * T, top, dir, arm: arm * T, lantern: { x: lxp, top: top + 6, y: ly }, seed: gr.int(0, 1e6) });
              out.lights.push({ x: lxp, y: ly - 8, ...lightOf('lantern', pal.torch), why: 'gallows lantern', flicker: gr.chance(KIT.flickerShare) });
              a += 9 + gr.int(0, 4);
            } else a += 2;
          }
          x0 = -1;
        }
      }
    }
  }
  // high windows for the god rays (visuals.windows): in the rooms of the belfry, the bellframe and the
  // scriptorium, one window a dozen cells of wall up under the ceiling, with the steady window light
  // the wall-junk windows get; claimed like any wall piece, after the rest of the dressing has its pick.
  if (V.windows) {
    const wr = new ParkMiller(((seed * 3571) ^ 0x60d5) >>> 0 || 1), wins = out.wallJunk.filter((w) => w.kind === 'window' || w.kind === 'bars');
    const freeHigh = (x0, y0, s) => {
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) {
        const v = f(x0 + dx, y0 + dy);
        if (!(v & K.BgWall) || (v & (K.Water | K.WallUsed | K.WallStamped | K.Door | K.Ladder | K.LadderTop | K.Collision | K.NoDeco | K.OneWay | K.BgWallHole | K.Secret))) return false;
      }
      return true;
    };
    for (const r of level.rooms) {
      if (r.open || r.role === 'treasure' || r.role === 'secret' || r.w < 10 || r.h < 8) continue;
      const want = r.w >= 28 ? 2 : 1;
      for (let k = 0, got = 0; k < 24 && got < want; k++) {
        const cx = r.x + 2 + wr.int(0, Math.max(0, r.w - 7)), cy = r.y + 1 + wr.int(0, 2), s = 3;
        if (!freeHigh(cx, cy, s)) continue;
        // the room opens below it, so its light has somewhere to fall
        let room4 = true;
        for (let dy = s; dy < s + 4 && room4; dy++) if (f(cx + 1, cy + dy) & K.Collision) room4 = false;
        if (!room4) continue;
        const px = (cx + s / 2) * T, py = (cy + s / 2) * T;
        if (wins.some((w) => Math.abs(w.x - px) < 10 * T && Math.abs(w.y - py) < 6 * T)) continue;
        claim(cx, cy + s - 1, s, s, K.WallUsed);
        const w = { kind: 'window', x: px, y: py, size: s, flip: false, seed: wr.int(0, 9999) };
        out.wallJunk.push(w); wins.push(w); got++;
        out.lights.push({ x: px, y: py, r: 150, i: 0.9, a: lightAlpha(0.9), depth: 0.9, color: pal.shaft || pal.haze, flicker: false, why: 'window' });
      }
    }
  }
  // the kit's painted wall pieces placed so far, so none repeats within 10 cells (a row of skull shelves)
  const kitUsed = [];
  const kitRepeats = (kind, cx, cy) => kitUsed.some((u) => u.kind === kind && Math.abs(u.x - cx) < 10 && Math.abs(u.y - cy) < 7);
  // ---- 9b. the bare back wall broken up: in each room the largest free stretch of wall (3x3 cells or more)
  //          takes one of the biome's features (FEATURES), until none over 30 cells is left, the way a
  //          hand-built level puts a pier, an arch, a niche or a banner every few metres. First the set
  //          pieces of the Bellfounder's arena and the Bellframe's lanterns, which the rest fit round.
  //          Their own generator, so the rest of the dressing keeps its numbers.
  {
    const FE = FEATURES[biome.id] || FEATURES.undercroft;
    const fr = new ParkMiller(((seed * 69069) ^ 0xfea7) >>> 0 || 1);
    // the Bellfounder's arena: a furnace mouth at either end of the pit floor (3x2 cells, its own fire),
    // a casting pit in the floor between them, and three bells cooling (two on chains at two heights, one
    // on the ledge)
    if (biome.id === 'founder') for (const r of level.rooms) {
      if (r.kind !== 'boss') continue;
      const b = level.spawns.find((q) => q.type === 'boss' && q.room === r.id); if (!b) continue;
      const cx = Math.floor(b.x / T), fy = Math.floor((b.y - 1) / T);
      let xl = cx, xr = cx;
      while (xl > r.x + 1 && !solid(xl - 1, fy) && solid(xl - 1, fy + 1)) xl--;
      while (xr < r.x + r.w - 2 && !solid(xr + 1, fy) && solid(xr + 1, fy + 1)) xr++;
      if (xr - xl < 12) continue;
      r.furnaces = true;
      for (const [x0, flip] of [[xl, false], [xr - 2, true]]) {
        level.spawns.push({ type: 'furnaceMouth', x: (x0 + 1.5) * T, y: (fy + 1) * T, room: r.id, seed: fr.int(0, 9999), flip, phase: x0 });
        claim(x0, fy, 3, 2, K.WallUsed | K.GroundUsed | K.Decorated);
      }
      // the pit: 5 cells of the floor on the far side of the boss from the arena's middle
      const px = cx > (xl + xr) / 2 ? xl + 4 : xr - 8;
      level.spawns.push({ type: 'mouldPit', x: (px + 2.5) * T, y: (fy + 1) * T, room: r.id, seed: fr.int(0, 9999) });
      claim(px, fy, 5, 1, K.GroundUsed | K.Decorated);
      // the hung bells take the places of the arena's two nearest ceiling chains, else a third of the way in
      const chains = level.spawns.filter((q) => q.type === 'chain' && q.room === r.id).sort((a, c) => Math.abs(a.x - b.x) - Math.abs(c.x - b.x)).slice(0, 2);
      const spots = chains.length === 2 ? chains.map((q) => q.x / T) : [xl + (xr - xl) * 0.3, xl + (xr - xl) * 0.72];
      for (const q of chains) q.drop = true;
      spots.sort((a, c) => a - c).forEach((sx, k) => {
        // away from the ceiling's middle block and its lamps, a little
        let x = Math.round(sx - 1.5);
        let top = fy; while (top > r.y && !solid(x + 1, top - 1)) top--;
        const bw = 72 + k * 6, ch = k ? 3 * T + 8 : T + 4, hh = Math.ceil((ch + Math.round(bw * 0.95) + 12) / T);
        feat.push({ type: 'dress', kind: 'coolbell', x: (x + 1.5) * T + (k ? 12 : -12), y: top * T, sz: [bw, ch], mat: 'hot', seed: fr.int(0, 9999), flip: false, room: r.id });
        claim(x - 1, top + hh - 1, 5, hh, K.WallUsed);
      });
      // and one standing on the ledge by the way in
      for (let x = r.x + 5; x < r.x + 12; x++) {
        let y = r.y + 1; while (y < fy && !(f(x, y) & K.OnGround)) y++;
        if (y >= fy || (f(x, y) & (K.NoDeco | K.Door)) || (f(x + 2, y) & (K.NoDeco | K.Door)) || !(f(x + 2, y) & K.OnGround)) continue;
        feat.push({ type: 'dress', kind: 'castbell', x: (x + 1.5) * T, y: (y + 1) * T, sz: [66, 0], mat: 'hot', seed: fr.int(0, 9999), flip: false, room: r.id });
        claim(x, y, 3, 3, K.WallUsed | K.GroundUsed | K.Decorated);
        break;
      }
    }
    // the Bellframe's lanterns: one every HANG_LANTERNS cells of ceiling, 2-3 cells under it, as far from
    // the other lamps as decor lights keep
    const every = HANG_LANTERNS[biome.id];
    if (every) {
      const lamps = level.spawns.filter((q) => q.type === 'torch' && !q.drop);
      for (const r of level.rooms) {
        if (r.open || ['treasure', 'secret', 'shop', 'vault', 'cursed'].includes(r.role) || r.kind === 'boss') continue;
        for (let x = r.x + 3 + (r.id % 5); x < r.x + r.w - 2; x += every) {
          for (let y = r.y + 1; y < r.y + r.h - 4; y++) {
            if (room(x, y) !== r || !solid(x, y - 1) || solid(x, y)) continue;
            const ly = y + 2 + ((x + y) % 2);
            let ok = true;
            for (let k = 0; k <= ly - y + 1 && ok; k++) { const v = f(x, y + k); ok = (v & K.BgWall) && !(v & (K.Collision | K.OneWay | K.Ladder | K.LadderTop | K.Door | K.NoDeco | K.WallUsed | K.Water)); }
            if (!ok) continue;
            const px = (x + 0.5) * T, py = (ly + 0.5) * T;
            if (lamps.some((q) => Math.hypot(q.x - px, q.y - py) < KIT.decorLightSpacing + 8)) continue;
            const sp = { type: 'torch', x: px, y: py, room: r.id, kit: 'lantern' };
            lamps.push(sp); level.spawns.push(sp);
            break;
          }
        }
      }
    }

    const tried = new Uint8Array(W * H), TN = new Uint8Array(W * H), DBG = globalThis.__pierDbg;
    // the lamps' cells stay clear (step 10 drops a lamp on used wall)
    for (const s of level.spawns) if (s.type === 'torch' && !s.drop) {
      const cx = Math.floor(s.x / T), cy = Math.floor(s.y / T);
      for (let dy = -2; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inside(cx + dx, cy + dy)) TN[id(cx + dx, cy + dy)] = 1;
    }
    let R = null;
    const BLOCK = K.Collision | K.OneWay | K.Ladder | K.LadderTop | K.Water | K.Secret | K.BgWallHole | K.WallUsed | K.Door | K.NoDeco | K.Spike | K.CeilingStamped;
    const free = (x, y) => inside(x, y) && (F[id(x, y)] & K.BgWall) && !(F[id(x, y)] & (softBox[id(x, y)] ? BLOCK & ~K.NoDeco : BLOCK)) && !TN[id(x, y)] && room(x, y) === R;
    const bare = (x, y) => free(x, y) && !(F[id(x, y)] & (K.WallStamped | K.Decorated | K.GroundUsed)) && !tried[id(x, y)];
    const freeBox = (x0, y0, w, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (!free(x, y) || (F[id(x, y)] & (K.Decorated | K.GroundUsed))) return false; return true; };
    // a floor a pier or an arch may take: free, nothing big on it (its junk is cleared away)
    const floorFree = (x0, y, w) => { for (let x = x0; x < x0 + w; x++) if (!free(x, y) || (F[id(x, y)] & K.Decorated) || softBox[id(x, y)]) return false; return true; };
    const takeFloor = (x0, y, w) => {
      out.floorJunk = out.floorJunk.filter((j) => { if (j.y !== (y + 1) * T) return true; const a = Math.round(j.x / T - j.w / 2); return a + j.w <= x0 || a >= x0 + w; });
      claim(x0, y, w, 1, K.GroundUsed | K.Decorated);
    };
    // the largest stretch of bare wall in the room at least 3 cells each way (the largest rectangle under
    // each row's histogram of bare cells above it)
    const best = () => {
      const r = R, hgt = new Int16Array(r.w + 1);
      let B = null;
      for (let y = r.y; y < r.y + r.h; y++) {
        for (let i = 0; i < r.w; i++) hgt[i] = bare(r.x + i, y) ? hgt[i] + 1 : 0;
        const st = [];
        for (let i = 0; i <= r.w; i++) {
          const hh = i < r.w ? hgt[i] : 0;
          while (st.length && hgt[st[st.length - 1]] >= hh) {
            const hb = hgt[st.pop()], l = st.length ? st[st.length - 1] + 1 : 0, w = i - l;
            if (hb >= 3 && w >= 3 && (!B || hb * w > B.a)) B = { x: r.x + l, y: y - hb + 1, w, h: hb, a: hb * w };
          }
          st.push(i);
        }
        hgt[r.w] = 0;
      }
      return B;
    };
    // where along the stretch a piece w cells wide may go: its middle first
    const xs = (B, w) => { const c = B.x + Math.floor((B.w - w) / 2), o = [c]; for (const d of [-2, 2, -4, 4, -6, 6]) { const v = c + d; if (v >= B.x && v + w <= B.x + B.w) o.push(v); } return o; };
    // the floor under a stretch: the first row from its bottom down with ground under all w columns
    const floorUnder = (x0, w, yb) => {
      for (let y = yb; y < yb + 4 && y < H; y++) {
        let all = true; for (let dx = 0; dx < w && all; dx++) all = !!(f(x0 + dx, y) & K.OnGround);
        if (all) return y;
        for (let dx = 0; dx < w; dx++) if (!free(x0 + dx, y)) { if (DBG) { const v = f(x0 + dx, y); const k = v & K.Collision ? 'coll' : v & K.OneWay ? 'oneway' : v & K.WallUsed ? 'used' : v & K.NoDeco ? 'nodeco' : v & K.Ladder ? 'ladder' : TN[id(x0 + dx, y)] ? 'torch' : v & K.BgWallHole ? 'hole' : v & K.Water ? 'water' : !(v & K.BgWall) ? 'nobg' : 'other'; DBG.nf[k] = (DBG.nf[k] || 0) + 1; } return -1; }
      }
      if (DBG) DBG.nf.limit = (DBG.nf.limit || 0) + 1;
      return -1;
    };
    const piers = [];
    const placePilaster = (B) => {
      const pw = PILASTER_W[FE.mat] || 32;
      for (const cx of xs(B, 2)) {
        if (piers.some((p) => Math.abs(p.x - cx) < 7 && p.y0 <= B.y + B.h && B.y <= p.y1)) { if (DBG) DBG.near++; continue; }
        const fl = floorUnder(cx, 2, B.y + B.h - 1);
        if (fl < 0) { if (DBG) DBG.nofloor++; continue; }
        if (inLane(cx, fl, 2)) { if (DBG) DBG.lane++; continue; }
        if (!floorFree(cx, fl, 2)) { if (DBG) DBG.floorbusy++; continue; }
        let top = fl; while (top > fl - 14 && freeBox(cx, top - 1, 2, 1)) top--;
        const hc = fl - top + 1;
        if (hc < 4 || top > B.y + B.h - 2) { if (DBG) DBG.short++; continue; }
        const roof = solid(cx, top - 1) && solid(cx + 1, top - 1), shelf = isOneWayTile(tile(cx, top - 1)) && isOneWayTile(tile(cx + 1, top - 1));
        if (!roof && !shelf && hc < 14) { if (DBG) { DBG.noroof++; const v = f(cx, top - 1); DBG.why[v & K.WallUsed ? 'used' : v & K.CeilingStamped ? 'ceilst' : TN[id(cx, top - 1)] ? 'torch' : v & K.BgWallHole ? 'hole' : v & K.OneWay ? 'oneway' : v & K.Decorated ? 'deco' : v & K.NoDeco ? 'nodeco' : !(v & K.BgWall) ? 'nobg' : room(cx, top - 1) !== R ? 'room' : 'other'] = (DBG.why[v & K.WallUsed ? 'used' : v & K.CeilingStamped ? 'ceilst' : TN[id(cx, top - 1)] ? 'torch' : v & K.BgWallHole ? 'hole' : v & K.OneWay ? 'oneway' : v & K.Decorated ? 'deco' : v & K.NoDeco ? 'nodeco' : !(v & K.BgWall) ? 'nobg' : room(cx, top - 1) !== R ? 'room' : 'other'] || 0) + 1; } continue; }
        if (DBG) DBG.ok++;
        const ph = roof ? hc * T + 3 : shelf ? hc * T : 7 * T, hh = Math.min(hc, Math.ceil(ph / T));
        claim(cx, fl, 2, hh, K.WallUsed); takeFloor(cx, fl, 2);
        reserve(cx, fl - hh + 1, 2, hh);
        piers.push({ x: cx, y0: fl - hh + 1, y1: fl });
        feat.push({ type: 'dress', kind: 'pilaster', x: (cx + 1) * T, y: (fl + 1) * T, sz: [pw, ph], mat: FE.mat, gilt: !!FE.gilt, seed: fr.int(0, 9999), flip: false, room: R.id });
        return true;
      }
      return false;
    };
    const placeArch = (B, key) => {
      const [w, h] = ARCHES[key];
      if (!w || B.w < w) return false;
      for (const cx of xs(B, w)) {
        const fl = floorUnder(cx, w, B.y + B.h - 1);
        if (fl < 0 || fl - h + 1 > B.y + B.h - 2 || inLane(cx, fl, w) || !freeBox(cx, fl - h + 1, w, h - 1) || !floorFree(cx, fl, w)) continue;
        claim(cx, fl, w, h, K.WallUsed); takeFloor(cx, fl, w);
        reserve(cx, fl - h + 1, w, h);
        feat.push({ type: 'kitpiece', key: 'arch/' + key, x: (cx + w / 2) * T, y: (fl + 1) * T, at: 'ground', flip: key !== 'ruin' && fr.chance(0.5), room: R.id });
        return true;
      }
      return false;
    };
    const placeWall = (B, kind) => {
      const s = WALL_SIZE[kind] || 2;
      if (B.w < s || B.h < s) return false;
      // a little under the middle of the stretch: about head height on a wall that reaches the floor
      const cy = B.y + Math.ceil((B.h - s) / 2);
      for (const cx of xs(B, s)) {
        if (!freeBox(cx, cy, s, s) || kitRepeats(kind, cx, cy)) continue;
        claim(cx, cy + s - 1, s, s, K.WallUsed);
        kitUsed.push({ kind, x: cx, y: cy });
        if (BIG_JUNK.has(kind)) reserve(cx, cy, s, s);
        feat.push({ type: 'kitpiece', key: 'wall:' + kind, x: (cx + s / 2) * T, y: (cy + s / 2) * T, at: 'wall', flip: fr.chance(0.5), room: R.id });
        return true;
      }
      return false;
    };
    const placeDress = (B, kind) => {
      const [w, h] = DRESS_SIZE[kind] || [2, 2], at = DRESS_AT[kind] || 'wall';
      if (B.w < w || B.h < h) return false;
      for (const cx of xs(B, w)) {
        if (kitRepeats('d:' + kind, cx, B.y + (B.h >> 1))) continue;
        kitUsed.push({ kind: 'd:' + kind, x: cx, y: B.y + (B.h >> 1) });
        if (at === 'ground') {
          const fl = floorUnder(cx, w, B.y + B.h - 1);
          if (fl < 0 || fl - h + 1 > B.y + B.h - 2 || (!LOW_DRESS.has(kind) && inLane(cx, fl, w)) || !freeBox(cx, fl - h + 1, w, h)) continue;
          claim(cx, fl, w, h, K.WallUsed | K.Decorated); claim(cx, fl, w, 1, K.GroundUsed);
          feat.push({ type: 'dress', kind, x: (cx + w / 2) * T, y: (fl + 1) * T, seed: fr.int(0, 9999), flip: fr.chance(0.5), room: R.id });
          return true;
        }
        const cy = B.y + Math.ceil((B.h - h) / 2);
        if (!freeBox(cx, cy, w, h)) continue;
        claim(cx, cy + h - 1, w, h, K.WallUsed);
        feat.push({ type: 'dress', kind, x: (cx + w / 2) * T, y: (cy + h / 2) * T, seed: fr.int(0, 9999), flip: fr.chance(0.5), room: R.id });
        return true;
      }
      return false;
    };
    // banners: a pair on a wide stretch, else one; from the ceiling when the stretch reaches it, else from
    // a rod a little under its top
    const placeBanner = (B) => {
      if (!FE.cloth || B.h < 3) return false;
      const mid = B.x + Math.floor(B.w / 2), cols = B.w >= 8 ? [mid - 3, mid + 1] : [mid - 1];
      const roof = cols.every((c) => solid(c, B.y - 1) && solid(c + 1, B.y - 1)), hc = Math.min(4, roof ? B.h : B.h - 1);
      if (hc < 3) return false;
      for (const c of cols) if (!freeBox(c, B.y, 2, hc)) return false;
      const cloth = 22 + fr.int(0, 3) * 2, len = hc * T - (roof ? 6 : 14), k = fr.int(0, 9999);
      for (const c of cols) {
        claim(c, B.y + hc - 1, 2, hc, K.WallUsed);
        feat.push({ type: 'dress', kind: 'banner', x: (c + 1) * T, y: B.y * T + (roof ? 0 : 8), sz: [cloth, len], mat: FE.cloth, seed: k, flip: false, room: R.id });
      }
      return true;
    };
    const placeBeam = (B) => {
      if (B.w < 6) return false;
      const w = Math.min(B.w - 2, 4 + fr.int(0, 2)), cx = B.x + Math.floor((B.w - w) / 2), cy = B.y + Math.min(2, B.h - 2);
      if (!freeBox(cx, cy, w, 1)) return false;
      claim(cx, cy, w, 1, K.WallUsed);
      feat.push({ type: 'dress', kind: 'beam', x: (cx + w / 2) * T, y: (cy + 0.5) * T, sz: [w * T - 4, 0], mat: FE.beam || (FE.mat === 'iron' ? 'iron' : 'wood'), seed: fr.int(0, 9999), flip: false, room: R.id });
      return true;
    };
    const roofOver = (x0, w, y) => { for (let dx = 0; dx < w; dx++) if (!solid(x0 + dx, y - 1)) return false; return true; };
    const placeCoolbell = (B) => {
      if (B.w < 3 || B.h < 4) return false;
      for (const cx of xs(B, 3)) {
        if (!roofOver(cx, 3, B.y)) continue;
        const bw = 44 + fr.int(0, 4) * 3, bellH = Math.round(bw * 0.95) + 9, room4 = (B.h - 1) * T - bellH;
        if (room4 < 6) continue;
        const ch = 6 + fr.int(0, Math.min(room4 - 6, 2 * T)), hh = Math.ceil((ch + bellH) / T);
        if (!freeBox(cx, B.y, 3, hh)) continue;
        claim(cx, B.y + hh - 1, 3, hh, K.WallUsed);
        feat.push({ type: 'dress', kind: 'coolbell', x: (cx + 1.5) * T, y: B.y * T, sz: [bw, ch], mat: fr.chance(0.5) ? 'hot' : '', seed: fr.int(0, 9999), flip: false, room: R.id });
        return true;
      }
      return false;
    };
    const belled = new Set();
    const placeHungbell = (B) => {
      if (belled.has(R.id) || B.w < 5 || B.h < 5) return false;
      for (const cx of xs(B, 5)) {
        if (!roofOver(cx + 1, 3, B.y)) continue;
        const Wp = 112, ch = 4 + fr.int(0, 8), bottom = ch + 8 + 3 + Math.round(Wp * 0.58 * 0.92) + 10, hh = Math.ceil(bottom / T);
        if (hh > B.h || !freeBox(cx, B.y, 5, hh)) continue;
        // the rope runs down to the floor if the stretch reaches it
        const rope = Math.max(bottom + 14, B.h * T - 3);
        claim(cx, B.y + hh - 1, 5, hh, K.WallUsed);
        belled.add(R.id);
        feat.push({ type: 'dress', kind: 'hungbell', x: (cx + 2.5) * T, y: B.y * T, sz: [Wp, ch, rope], seed: fr.int(0, 9999), flip: fr.chance(0.5), room: R.id });
        return true;
      }
      return false;
    };
    // an opening to the halls behind, the way step 3b cuts them, inside the stretch and a cell clear of rock
    const placeHole = (B) => {
      if (R.role !== 'combat' || B.w < 5 || B.h < 5) return false;
      const cx = B.x + B.w / 2, cy = B.y + B.h / 2, rad = Math.min(4.6, Math.min(B.w, B.h) / 2 - 0.4), cut = [];
      if (rad < 2.2) return false;
      for (let y = B.y; y < B.y + B.h; y++) for (let x = B.x; x < B.x + B.w; x++) {
        if (Math.hypot(x + 0.5 - cx, (y + 0.5 - cy) / 0.85) > rad + (N.n2(x * 3, y * 3, 0.9, 1) - 0.5) * 1.2 || !bare(x, y)) continue;
        let near = false;
        for (let k = 0; k < 9 && !near; k++) near = !!(f(x + (k % 3) - 1, y + ((k / 3) | 0) - 1) & (K.Collision | K.Door | K.Ladder | K.OneWay));
        if (!near) cut.push(id(x, y));
      }
      if (cut.length < 9) return false;
      for (const i of cut) { F[i] |= K.BgWallHole; out.hole[i] = 1; }
      // its rim stones keep a cell clear of the wall's pieces
      for (const i of cut) for (const d of [-1, 1, -W, W]) if (!out.hole[i + d]) tried[i + d] = 1;
      return true;
    };
    const tryKind = (k, B) => {
      switch (k) {
        case 'pilaster': return placePilaster(B);
        case 'banner': return placeBanner(B);
        case 'beam': return placeBeam(B);
        case 'coolbell': return placeCoolbell(B);
        case 'hungbell': return placeHungbell(B);
        case 'hole': return placeHole(B);
      }
      const [t, v] = k.split(':');
      return t === 'arch' ? placeArch(B, v) : t === 'kit' ? placeWall(B, v) : t === 'dress' ? placeDress(B, v) : false;
    };
    // the Bellframe's bells: one to every ~22 cells of ceiling with room under it, the rope down to the floor
    if (FE.deck.includes('hungbell')) for (const r of level.rooms) {
      if (['treasure', 'secret', 'shop'].includes(r.role) || r.kind === 'boss' || r.open || r.w < 9 || r.h < 7) continue;
      R = r;
      let last = -99;
      for (let x = r.x + 2 + (r.id % 4); x < r.x + r.w - 6; x += 2) {
        if (x - last < 22) continue;
        for (let y = r.y + 1; y < r.y + r.h - 5; y++) {
          if (!roofOver(x + 1, 3, y) || !freeBox(x, y, 5, 1)) continue;
          let hd = 0; while (hd < 14 && freeBox(x, y + hd, 5, 1)) hd++;
          if (DBG) DBG.bell = (DBG.bell || 0) + 1;
          if (hd < 5) continue;
          belled.delete(r.id);
          if (placeHungbell({ x, y, w: 5, h: hd, a: 5 * hd })) { last = x; break; }
        }
      }
    }
    // first a rhythm along the floors: every 13-17 cells a pier, a set piece or a fixture standing on it
    const GROUND = FE.deck.filter((k) => k === 'pilaster' || k.startsWith('arch:') || (k.startsWith('dress:') && DRESS_AT[k.slice(6)] === 'ground'));
    if (GROUND.length) for (const r of level.rooms) {
      if (r.role === 'treasure' || r.role === 'secret' || r.kind === 'boss' || r.w < 8 || r.h < 5) continue;
      R = r;
      let turn = (r.id * 3) % GROUND.length;
      for (let y = r.y + 1; y < r.y + r.h; y++) {
        for (let x = r.x + 2 + (r.id + y) % 5; x < r.x + r.w - 2;) {
          if (!(f(x, y) & K.OnGround) || !free(x, y)) { x++; continue; }
          const B = { x: x - 3, y: y - 6, w: 8, h: 7 };
          let ok = false;
          for (let k = 0; k < GROUND.length && !ok; k++) if (tryKind(GROUND[(turn + k) % GROUND.length], B)) { ok = true; turn = (turn + k + 1) % GROUND.length; }
          x += ok ? 13 + fr.int(0, 4) : 3;
        }
      }
    }
    for (const r of level.rooms) {
      if (r.role === 'treasure' || r.role === 'secret' || r.w < 4 || r.h < 4) continue;
      R = r;
      let turn = (r.id * 7) % FE.deck.length, last = '';
      for (let it = 0; it < 48; it++) {
        const B = best();
        if (!B || B.a <= 24) break;
        const key = B.x + ',' + B.y + ',' + B.w + ',' + B.h;
        let ok = false;
        if (key !== last) {
          for (let k = 0; k < FE.deck.length && !ok; k++) if (tryKind(FE.deck[(turn + k) % FE.deck.length], B)) { ok = true; turn = (turn + k + 1) % FE.deck.length; }
          for (let k = 0; k < FE.small.length && !ok; k++) ok = tryKind(FE.small[(it + k) % FE.small.length], B);
        }
        last = key;
        if (!ok) {
          // nothing fits this stretch: leave a strip down its middle bare and look at the halves
          const mx = B.x + (B.w >> 1), my = B.y + (B.h >> 1);
          if (B.w >= B.h) for (let y = B.y; y < B.y + B.h; y++) tried[id(mx, y)] = 1;
          else for (let x = B.x; x < B.x + B.w; x++) tried[id(x, my)] = 1;
        }
      }
    }
  }

  // ---- 9b'. per zone, the wall junk (by the junk mode) on what the wall's features left
  for (const z of out.zones) {
    // wall junk: an area budget W*H*density, at Voronoi points inset 6 px and Lloyd-relaxed 6 times
    if (z.back && V.wallJunk > 0 && kit.wall.length) {
      let budget = z.w * (z.h - 1) * V.wallJunk;
      const x0 = z.x * T + KIT.junkInsetPx, x1 = (z.x + z.w) * T - KIT.junkInsetPx, y0 = z.y * T + KIT.junkInsetPx, y1 = z.floor * T - KIT.junkInsetPx;
      const pts = []; for (let i = 0, n = Math.max(1, Math.ceil(budget)); i < n; i++) pts.push([x0 + rng.next() * (x1 - x0), y0 + rng.next() * (y1 - y0)]);
      lloyd(pts, x0, y0, x1, y1, KIT.junkRelax);
      for (const p of pts) {
        if (budget <= 0) break;
        const want = rng.weighted([{ v: 1, w: KIT.wallJunkWeights[0] }, { v: 2, w: KIT.wallJunkWeights[1] }, { v: 3, w: KIT.wallJunkWeights[2] }]).v;
        const kinds = kit.wall.filter((k) => WALL_SIZE[k] === want);
        const kind = kinds.length ? rng.pick(kinds) : rng.pick(kit.wall), s = WALL_SIZE[kind];
        const cx = Math.floor(p[0] / T - s / 2 + 0.5), cy = Math.floor(p[1] / T - s / 2 + 0.5);
        if (!freeWall(cx, cy, s)) continue;
        if (!TERRAIN_JUNK.has(kind)) { if (kitRepeats(kind, cx, cy)) continue; kitUsed.push({ kind, x: cx, y: cy }); }
        claim(cx, cy + s - 1, s, s, K.WallUsed);
        const wj = { kind, x: (cx + s / 2) * T, y: (cy + s / 2) * T, size: s, flip: rng.chance(0.5), seed: rng.int(0, 9999) };
        if ((kind === 'window' || kind === 'bars') && out.wallJunk.some((w) => (w.kind === 'window' || w.kind === 'bars') && Math.abs(w.x - wj.x) < 10 * T && Math.abs(w.y - wj.y) < 6 * T)) continue;
        if (TERRAIN_JUNK.has(kind)) out.wallJunk.push(wj);
        else { feat.push({ type: 'kitpiece', key: 'wall:' + kind, x: wj.x, y: wj.y, at: 'wall', flip: wj.flip, room: z.room }); if (BIG_JUNK.has(kind)) reserve(cx, cy, s, s); }
        // a window lets the day in: a steady cool light on the wall around it (the renderer adds its shafts)
        if (kind === 'window' || kind === 'bars') out.lights.push({ x: (cx + s / 2) * T, y: (cy + s / 2) * T, r: 150, i: 0.9, a: lightAlpha(0.9), depth: 0.9, color: pal.shaft || pal.haze, flicker: false, why: 'window' });
        budget -= s * s;
      }
    }
  }

  // ---- 9c. wall stamps: squares of 6, 4 and 3 cells on the wall still free where the noise is under the
  //          threshold, at most 2 to a screen and 8+ cells apart; the renderer's masonry stamps where they
  //          suit the wall (TERRAIN_STAMPS), else a decal from the biome's own deck
  {
    const stampNoise = field(0, KIT.wallStamps.scale, KIT.wallStamps.octaves), placed = [];
    const deck = DECALS[biome.id], own = TERRAIN_STAMPS.has(biome.id) || !deck;
    for (const s of own ? [6, 4, 3] : [4, 3]) for (let y = 0; y + s <= H; y += s) for (let x = 0; x + s <= W; x += s) {
      if (stampNoise(Math.min(W - 1, x + (s >> 1)), Math.min(H - 1, y + (s >> 1))) >= V.wallStamp) continue;
      let ok = true;
      for (let j = 0; j < s && ok; j++) for (let i = 0; i < s && ok; i++) { const v = f(x + i, y + j); ok = (v & K.BgWall) && !(v & (K.WallUsed | K.WallStamped | K.NoDeco | K.Ladder | K.Door | K.BgWallHole | K.OneWay | K.Water)); }
      if (!ok || !rng.chance(0.7)) continue;
      const mx = x + s / 2, my = y + s / 2;
      if (placed.some((p) => Math.hypot(p.x - mx, p.y - my) < 8 + (p.s + s) / 2)) continue;
      if (placed.filter((p) => Math.abs(p.x - mx) < 27 && Math.abs(p.y - my) < 15).length >= 2) continue;
      placed.push({ x: mx, y: my, s });
      if (own) out.stamps.push({ x, y, size: s, seed: rng.int(0, 9999) });
      else decals.push({ type: 'decal', kind: deck[rng.int(0, deck.length - 1)], x: mx * T, y: my * T, w: s, h: s, seed: rng.int(0, 9999), room: level.roomAt[id(x, y)] });
      for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) set(x + i, y + j, K.WallStamped);
    }
  }

  // a highlight at every cliff-edge cell, 1.5 cells down, so drop-offs read
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!(f(x, y) & K.NearCliff) || (f(x, y) & K.Secret)) continue;
    const d = standOn(x - 1, y + 1) ? 1 : -1;
    out.lights.push({ x: (x + 0.5 + d * 0.5) * T, y: (y + 1.5) * T, ...lightOf('cliff', pal.rim), why: 'cliff edge' });
  }

  // ---- 10. decor entities: template torches keep 144 px apart and never sit on used wall, rock or
  //          ladders; candles stand at ladder feet, 96 px apart
  const kept = [];
  const quiet = (s) => out.treasure.some((q) => s.x >= q.x0 && s.x < q.x1 && s.y >= q.y0 && s.y < q.y1);
  level.spawns = level.spawns.filter((s) => {
    if (s.drop) return false;
    if (s.type === 'chain' && quiet(s)) return false;
    if (s.type !== 'torch') return true;
    // a lamp in a fight lane may hang or go on the wall, never stand on the floor
    { const fx = Math.floor(s.x / T); let fy = Math.floor(s.y / T); while (fy < H - 1 && fy < Math.floor(s.y / T) + 6 && !solid(fx, fy + 1)) fy++; if (f(fx, fy) & K.FightLane) s.noFloor = true; }
    const cx = Math.floor(s.x / T), cy = Math.floor(s.y / T);
    if (f(cx, cy) & (K.Collision | K.Ladder | K.WallUsed)) return false;
    if (kept.some((k) => Math.hypot(k.x - s.x, k.y - s.y) < KIT.decorLightSpacing)) return false;
    kept.push(s); set(cx, cy, K.WallUsed); return true;
  });
  for (const s of newSpawns) { if (!kept.some((k) => Math.hypot(k.x - s.x, k.y - s.y) < KIT.decorLightSpacing * 0.5)) { kept.push(s); level.spawns.push(s); } }
  const candles = [], candleSpawns = [];
  for (let y = 1; y < H - 1; y++) for (let x = 0; x < W; x++) {
    if (!isLadderTile(tile(x, y)) || isLadderTile(tile(x, y + 1)) || !standOn(x, y + 1)) continue;
    for (const d of [1, -1]) {
      const cx = x + d;
      if (!(f(cx, y) & K.OnGround) || (f(cx, y) & (K.NoDeco | K.Water | K.GroundUsed | K.Door | K.Ladder | K.Secret))) continue;
      const px = (cx + 0.5) * T + d * -4, py = (y + 1) * T;
      if (candles.some((c) => Math.hypot(c.x - px, c.y - py) < KIT.candleSpacing)) break;
      candles.push({ x: px, y: py }); set(cx, y, K.GroundUsed);
      const sp = { type: 'candle', x: px, y: py, room: level.roomAt[id(cx, y)] };
      level.spawns.push(sp); candleSpawns.push(sp);
      break;
    }
  }
  // ---- 10a. out in the open, where no template hangs a lamp, a biome may stand lanterns on posts along
  //          its floors (the Gallows Walk: warm lights to anchor a storm-grey scene), n cells apart and
  //          as far from the other lamps as decor lights keep
  if (V.outdoorLanterns) {
    const n = V.outdoorLanterns, bad = K.Door | K.NoDeco | K.Water | K.GroundUsed | K.Ladder | K.LadderTop | K.Secret | K.Spike | K.NearCliff | K.BgWall | K.OneWay | K.Collision | K.FightLane;
    for (let y = 2; y < H - 1; y++) {
      let run = 0;
      for (let x = 1; x < W - 1; x++) {
        const v = f(x, y), r = room(x, y);
        const ok = (v & K.OnGround) && !(v & bad) && r && r.open && !['treasure', 'secret', 'shop', 'vault', 'cursed'].includes(r.role) && r.kind !== 'boss'
          && !(f(x, y - 1) & (K.Collision | K.OneWay)) && !(f(x, y - 2) & (K.Collision | K.OneWay)) && !(f(x, y - 3) & (K.Collision | K.OneWay));
        run = ok ? run + 1 : 0;
        if (run < Math.ceil(n / 2) || (run - Math.ceil(n / 2)) % n) continue;
        const px = (x + 0.5) * T, py = (y - 1.5) * T;
        if (kept.some((k) => Math.hypot(k.x - px, k.y - py) < KIT.decorLightSpacing)) continue;
        const sp = { type: 'torch', x: px, y: py, room: level.roomAt[id(x, y)], kit: 'post' };
        kept.push(sp); level.spawns.push(sp); set(x, y, K.GroundUsed);
      }
    }
  }
  // ---- 10b. the biome's accent light: one complementary colour (green sewer, magenta fungus; brown
  //          foundry, cyan coolant), a few small glowing things a room, as far from the lamps and each
  //          other as decor lights keep (accentSpacing, inside the kit's 144-240 px). Their own generator,
  //          so the rest of the dressing comes out as it did.
  const ar = new ParkMiller(((seed * 2654435761) ^ 0xacce5) >>> 0 || 1), glims = [];
  const AC = V.accent, lamps = [...kept, ...candles];
  if (AC) {
    const free = (v) => !(v & (K.Collision | K.NoDeco | K.Door | K.Ladder | K.LadderTop | K.Water | K.Secret | K.GroundUsed | K.Spike | K.OneWay));
    const clearUp = (x, y, n) => { for (let k = 1; k <= n; k++) if (!free(f(x, y - k)) || (f(x, y - k) & K.WallUsed)) return false; return true; };
    for (const r of level.rooms) {
      if (['treasure', 'secret', 'shop', 'vault', 'cursed'].includes(r.role) || r.kind === 'boss' || r.open) continue;
      const cands = [];
      for (let y = r.y + 1; y < r.y + r.h - 1; y++) for (let x = r.x + 1; x < r.x + r.w - 1; x++) {
        if (room(x, y) !== r) continue;
        const v = f(x, y);
        if (!free(v) || !(v & K.BgWall)) continue;
        switch (AC.kind) {
          case 'fungus':
            if ((v & K.OnGround) && (v & K.NearWall) && !(v & K.FightLane) && clearUp(x, y, 1)) cands.push({ x, y, up: 1 });
            else if ((v & K.Ceiling) && free(f(x, y + 1)) && free(f(x, y + 2)) && !(v & K.CeilingStamped)) cands.push({ x, y, up: -1 });
            break;
          case 'crystal': case 'brazier':
            if ((v & K.OnGround) && !(v & K.FightLane) && free(f(x - 1, y)) && free(f(x + 1, y)) && clearUp(x, y, 1) && !(v & K.NearCliff)) cands.push({ x, y, up: 1 });
            break;
          case 'coolant':
            if ((v & K.OnGround) && !(v & K.FightLane) && !(v & (K.WallUsed | K.BgWallHole)) && clearUp(x, y, 1) && (f(x, y - 1) & K.BgWall) && !(f(x, y - 1) & K.BgWallHole)) cands.push({ x, y, up: 1 });
            break;
          case 'ghost': {
            if (!(v & K.NearWall) || (v & K.WallUsed) || !(f(x, y + 2) & K.OnGround) || !free(f(x, y + 1))) break;
            const side = solid(x - 1, y) ? -1 : solid(x + 1, y) ? 1 : 0;
            if (side) cands.push({ x, y, side });
            break;
          }
        }
      }
      // (fungus grows in clusters of clusters: two a room at the least, 8+ cells apart)
      const want = Math.min(AC.max ?? 3, Math.max(AC.kind === 'fungus' ? 2 : 1, Math.round(r.w * r.h / (AC.cells ?? KIT.accentCells))));
      let n = 0;
      for (const c of ar.shuffle(cands)) {
        const px = (c.x + 0.5) * T, py = c.up === -1 ? c.y * T : c.up === 1 ? (c.y + 1) * T : (c.y + 0.5) * T;
        if (lamps.some((k) => Math.hypot(k.x - px, k.y - py) < KIT.accentSpacing) || glims.some((k) => Math.hypot(k.x - px, k.y - py) < KIT.accentSpacing)) continue;
        const sp = { type: 'glim', kind: AC.kind, color: AC.color, x: px, y: py, room: r.id, up: c.up || 0, side: c.side || 0, wx: c.side > 0 ? (c.x + 1) * T : c.x * T, ...(AC.r ? { r: AC.r, i: AC.i } : {}) };
        glims.push(sp); level.spawns.push(sp); set(c.x, c.y, K.GroundUsed | K.WallUsed);
        if (++n >= want) break;
      }
    }
  }
  // ---- 10c. the boss altar: a great fire over the arena, 300 px / 5 once the fight is on, 150 / 3 before
  for (const r of level.rooms) {
    if (r.kind !== 'boss') continue;
    const b = level.spawns.find((q) => q.type === 'boss' && q.room === r.id); if (!b) continue;
    const cx = Math.floor(b.x / T), fy = Math.floor((b.y - 1) / T);
    let cy = fy; while (cy > fy - 14 && !solid(cx, cy - 1)) cy--;
    const ceil = solid(cx, cy - 1) ? cy * T : 0, ly = ceil ? Math.min((fy - 3) * T, Math.max(ceil + 3.5 * T, (fy - 6) * T)) : (fy - 6) * T;   // low enough to be seen
    level.spawns.push({ type: 'bossFire', x: (cx + 0.5) * T, y: ly, ceil, room: r.id });
    // and a furnace mouth at either end of the arena floor: braziers, the kit's 200 / 2, flickering, so
    // the arena is lit from its edges as well as from the altar over it (a pool, not one flat sheet)
    let xl = cx, xr = cx;
    while (xl > r.x + 1 && !solid(xl - 1, fy) && solid(xl - 1, fy + 1)) xl--;
    while (xr < r.x + r.w - 2 && !solid(xr + 1, fy) && solid(xr + 1, fy + 1)) xr++;
    // the arena's own lamps are turned down, so the altar's pool and the furnace mouths carry it
    for (const q of level.spawns) if (q.type === 'torch' && !q.kit && q.room === r.id) q.dim = BOSS_LAMP_DIM;
    // (the Bellfounder's arena has furnace mouths of its own, step 9b)
    for (const x of xr - xl >= 10 && !r.furnaces ? [xl + 1, xr - 1] : []) {
      const px = (x + 0.5) * T, py = (fy + 0.5) * T;
      if (level.spawns.some((q) => q.type === 'torch' && Math.hypot(q.x - px, q.y - py) < KIT.decorLightSpacing)) continue;
      level.spawns.push({ type: 'torch', x: px, y: py, room: r.id, kit: 'furnace', flicker: true, phase: x });
    }
  }
  // a quarter of the decor lights flicker; their phase is their index, so neighbours sit 1 radian apart
  out.lights.forEach((l, i) => { l.phase = i; l.flicker = l.flicker ?? (l.why !== 'water' && rng.chance(KIT.flickerShare)); });
  // and so do a quarter of the lamps, numbered on after them
  [...kept, ...candleSpawns, ...glims].forEach((s, i) => { s.phase = out.lights.length + i; s.flicker = ar.chance(KIT.flickerShare); });

  // ---- 11. critters: rats on indoor floors, crows on outdoor ones, bat nests in big open air
  const runs = [];
  for (let y = 1; y < H; y++) {
    let x0 = -1;
    for (let x = 0; x <= W; x++) {
      const v = x < W ? f(x, y) : 0;
      const ok = x < W && (v & (K.OnGround | K.OnOneWay)) && !(v & (K.Door | K.Water | K.Secret | K.Spike)) && !(f(x, y - 1) & K.Collision);
      if (ok && x0 < 0) x0 = x;
      if (!ok && x0 >= 0) { if (x - x0 >= 4) runs.push({ x0, x1: x - 1, y, room: level.roomAt[id(x0, y)] }); x0 = -1; }
    }
  }
  const byRoom = new Map();
  for (const r of runs) { if (r.room < 0) continue; if (!byRoom.has(r.room)) byRoom.set(r.room, []); byRoom.get(r.room).push(r); }
  for (const [ri, rs] of byRoom) {
    const R = level.rooms[ri];
    if (R.role === 'treasure' || R.role === 'secret' || R.kind === 'boss') continue;
    if (R.open) {
      for (const p of rng.shuffle(rs.slice()).slice(0, rng.int(0, 3))) {
        const w = p.x1 - p.x0 + 1, n = w <= 6 ? rng.int(2, 6) : w <= 10 ? rng.int(5, 8) : rng.int(10, 15);
        for (let k = 0; k < n; k++) out.critters.crows.push({ x: (p.x0 + 0.5 + rng.next() * (w - 1)) * T, y: (p.y + 1) * T, x0: p.x0 * T, x1: (p.x1 + 1) * T, seed: rng.int(0, 9999) });
      }
    } else {
      for (const p of rs) {
        const w = p.x1 - p.x0 + 1, n = w < 15 ? rng.int(0, 1) : rng.int(0, 2);
        for (let k = 0; k < n; k++) out.critters.rats.push({ x: (p.x0 + 0.5 + rng.next() * (w - 1)) * T, y: (p.y + 1) * T, x0: (p.x0 + 0.3) * T, x1: (p.x1 + 0.7) * T, seed: rng.int(0, 9999) });
      }
    }
  }
  // bat nests: round(0.2 * rooms) +- 1, each in a clear disc 7 cells across the radius
  const want = Math.max(0, Math.round(0.2 * level.rooms.length) + rng.int(-1, 1)), cands = [];
  for (let y = 8; y < H - 8; y += 2) for (let x = 8; x < W - 8; x += 2) {
    if (f(x, y) & (K.Collision | K.Secret) || level.roomAt[id(x, y)] < 0) continue;
    let ok = true;
    for (let dy = -7; dy <= 7 && ok; dy++) for (let dx = -7; dx <= 7 && ok; dx++) if (dx * dx + dy * dy <= 49 && (f(x + dx, y + dy) & (K.Collision | K.OneWay))) ok = false;
    if (ok) cands.push({ x, y });
  }
  for (const c of rng.shuffle(cands)) {
    if (out.critters.nests.length >= want) break;
    if (out.critters.nests.some((n) => Math.hypot(n.cx - c.x, n.cy - c.y) < 20)) continue;
    out.critters.nests.push({ cx: c.x, cy: c.y, x: (c.x + 0.5) * T, y: (c.y + 0.5) * T, n: rng.int(20, 25), seed: rng.int(0, 9999) });
  }

  // the back props first, so every other prop and pickup draws over them: the decals on the wall, then
  // the wall's features and set pieces
  level.spawns.unshift(...decals, ...feat);

  out.stats = {
    features: feat.length, decals: decals.length,
    zones: out.zones.length, furniture: out.furniture.length, floorJunk: out.floorJunk.length, wallJunk: out.wallJunk.length, arches: out.arches.length,
    stamps: out.stamps.length, ceil: out.ceil.length, veg: out.veg.length, ivy: out.ivy.length, leaves: out.leaves.length, beams: out.beams.length,
    smoke: out.smoke.length, lights: out.lights.length, candles: candles.length, torches: kept.length,
    rats: out.critters.rats.length, crows: out.critters.crows.length, nests: out.critters.nests.length,
  };
  level.decor = out;
  return out;
}

function lightOf(preset, color) { const P = KIT.light[preset]; return { r: P.r, i: P.i, a: lightAlpha(P.i), color: color || '#ffffff', ...(P.depth ? { depth: P.depth } : {}), ...(P.decay ? { decay: P.decay } : {}) }; }

// Lloyd relaxation in a rectangle: each point moves to the centroid of its Voronoi cell, found on a 4-px grid.
function lloyd(pts, x0, y0, x1, y1, steps) {
  if (pts.length < 2 || x1 <= x0 || y1 <= y0) return;
  for (let s = 0; s < steps; s++) {
    const sx = new Float64Array(pts.length), sy = new Float64Array(pts.length), n = new Float64Array(pts.length);
    for (let y = y0; y <= y1; y += 6) for (let x = x0; x <= x1; x += 6) {
      let best = 0, bd = Infinity;
      for (let i = 0; i < pts.length; i++) { const dx = pts[i][0] - x, dy = pts[i][1] - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
      sx[best] += x; sy[best] += y; n[best]++;
    }
    for (let i = 0; i < pts.length; i++) if (n[i]) { pts[i][0] = sx[i] / n[i]; pts[i][1] = sy[i] / n[i]; }
  }
}

