// The dressing (what stands, hangs, grows and is scattered where) is decided once per level by
// src/world/decor.js, following the roguevania kit's visuals rules; this file only draws it.
// Terrain rendering. In front of the play: the rock, its outline baked from the tile grid (the solid tiles
// blurred into a soft field, the edge where that field crosses one half, pushed in and out by noise: walls
// and ceilings wobble like hewn rock, convex corners round off, floors stay almost level so feet sit where
// the collision is), then coloured once: a dark core in the biome's deep colour, stone courses near its
// faces, a pale worn edge and a lit lip on every top. Grass, roots, stalactites and moss grow out of the
// edges in a dark plant shade; spikes are dark timber; platforms, braces and foliage are the painted play kit,
// tinted to the level and painted down since nothing lights them. Behind the play: a masonry back wall on every
// back-wall cell, with the decor pass's holes left open, then a soft shade near the rock and the dressing
// (stamps, the painted wall pieces, furniture, what hangs from ceilings), and ladders and vines. Chunks are
// baked lazily and cached.
import { T, EMPTY, SPIKE, BREAKABLE, CRACKED, isSolidTile, isDrawnSolid, isLadderTile, isOneWayTile,
  F_SECRET, F_LIQUID, F_VINE, F_BACK } from '../world/tiles.js';
import { CHUNK } from '../world/level.js';
import { K } from '../world/decor.js';
import { hexToRgb, hash2, mixHex } from '../core/util.js';
import { art, makeCanvas } from './art.js';
import { makeRamp, gradeCanvas } from './background.js';


const TAU = Math.PI * 2;
const INK = '#000000';                 // the silhouette: true black

// The silhouette kit by backdrop kit: which platform decks, what stands on floors and what hangs from
// ceilings. Floor pieces listed in FRONT are small enough to sit in the play layer itself.
const LEDGES = { hall: ['beam', 'stone'], ruins: ['beam', 'stone'], works: ['grate', 'beam'], forge: ['grate', 'beam'], nave: ['stone', 'beam'] };
const FLOOR_KIT = {
  hall: ['grave', 'bones', 'stump', 'statue', 'rubble', 'grass', 'fern'],
  ruins: ['grass', 'reeds', 'fence', 'rubble', 'stump', 'sapling', 'thorns'],
  works: ['rubble', 'bones', 'cage_down', 'reeds', 'fern'],
  forge: ['rubble', 'cage_down', 'stump', 'bones'],
  nave: ['statue', 'grave', 'stump', 'rubble', 'bones'],
};
const CEIL_KIT = {
  hall: ['roots', 'moss', 'vines', 'hook', 'cage', 'stalactites'],
  ruins: ['banner', 'vines', 'beam', 'moss'],
  works: ['roots', 'moss', 'hook', 'stalactites', 'vines'],
  forge: ['hook', 'cage', 'beam', 'banner'],
  nave: ['banner', 'cage', 'hook', 'moss'],
};
// Back-wall masonry by kit: big rough blocks in the halls, small bricks in the drains and works, tall
// dressed ashlar in the nave, weathered blocks on the ramparts.
const WALL_STYLE = {
  hall: { course: 14, slot: 44, split: 0.6, vary: 0.5, moss: 0.05, hiShare: 0.35 },
  ruins: { course: 13, slot: 38, split: 0.55, vary: 0.6, moss: 0.1, hiShare: 0.4 },
  works: { course: 9, slot: 24, split: 0.1, vary: 0.4, moss: 0.08, hiShare: 0.3 },
  forge: { course: 9, slot: 26, split: 0.15, vary: 0.45, moss: 0, hiShare: 0.3 },
  nave: { course: 18, slot: 46, split: 0.45, vary: 0.4, moss: 0.03, hiShare: 0.35 },
};
// Each biome builds its back wall from its own material, so no two interiors are the same brick room in a
// tint: the pattern (rows of blocks, plates, boards, panels...), what breaks the wall up every 8-12 cells
// (breaker: buttresses, columns, iron girders, timber posts, bookcases, at the kit's furniture minimum of
// a pillar's 3x4 cells or near it) and what spans two breakers (an arch under the ceiling, iron
// cross-bracing, timber trusses).
const BIOME_WALL = {
  undercroft: { pattern: 'brick', breaker: 'buttress', span: 'arch' },
  lull: { pattern: 'ashlar', breaker: 'column', span: 'arch' },
  chandlery: { pattern: 'halftimber', breaker: 'post' },
  bellframe: { pattern: 'boards', breaker: 'post', span: 'truss' },
  sump: { pattern: 'sewer', breaker: 'buttress', span: 'arch' },
  weir: { pattern: 'sewer', big: true, breaker: 'buttress', span: 'arch' },
  gaol: { pattern: 'plates', breaker: 'girder', span: 'bracing' },
  founder: { pattern: 'plates', slag: true, breaker: 'girder', span: 'bracing' },
  foundry: { pattern: 'plates', slag: true, small: true, breaker: 'girder', span: 'bracing' },
  reliquary: { pattern: 'ashlar', gilt: true, breaker: 'column', span: 'arch' },
  scriptorium: { pattern: 'panels', breaker: 'bookcase' },
  crown: { pattern: 'ashlar', gilt: true, big: true, breaker: 'column', span: 'arch' },
  rookery: { pattern: 'brick', breaker: 'buttress' },
  gallows: { pattern: 'brick', breaker: 'buttress' },
};
// The rows each pattern is laid in, repeating down the wall: height, slot width, how often a slot splits
// in two, how far alternate rows are shifted (share of a slot), and the kind of piece the row holds.
function wallRows(S) {
  switch (S.pattern) {
    case 'ashlar': { const h = S.big ? 30 : 24, s = S.big ? 78 : 62; return [{ h, slot: s, split: 0.45, stagger: 0.5 }, { h, slot: s, split: 0.45, stagger: 0 }, { h, slot: s, split: 0.45, stagger: 0.5 }, { h: 10, slot: 96, kind: 'band' }]; }
    case 'plates': { const h = S.small ? 30 : 40, s = S.small ? 40 : 52; return [{ h, slot: s, split: 0, stagger: 0.5, kind: 'plate' }]; }
    case 'boards': return [{ h: 132, slot: 13, split: 0.75, stagger: 0, kind: 'board' }, { h: 14, slot: 96, kind: 'beam' }];
    case 'panels': return [{ h: 66, slot: 46, split: 0, stagger: 0, kind: 'panel' }, { h: 10, slot: 96, kind: 'rail' }];
    case 'halftimber': return [{ h: 64, slot: 64, split: 0, stagger: 0.5, kind: 'plaster' }];
    case 'sewer': { const h = S.big ? 20 : 15, s = S.big ? 34 : 26, r = { h, slot: s, split: 0.5, stagger: 0.5, kind: 'stone' }; return [r, r, r, r, r, { h: 14, slot: 96, kind: 'channel' }]; }
    // rough granite, 48 x 24 with a 2 px joint, banded with riveted iron every third course
    case 'granite': { const r = { h: 24, slot: 48, split: 0.2, stagger: 0.5, kind: 'granite' }; return [r, r, r, { h: 8, slot: 96, kind: 'strap' }]; }
    // clay brick, 24 x 12 in Flemish bond (a stretcher and a header in each slot), in a pale sandy joint
    case 'claybrick': return [{ h: 12, slot: 36, split: 0, stagger: 0.5, kind: 'flemish' }];
    // wet dressed stone, two courses and a projecting sill that sheds the water
    case 'wetashlar': { const r = { h: 30, slot: 70, split: 0.3, stagger: 0.5, kind: 'wet' }; return [r, r, { h: 12, slot: 96, kind: 'sill' }]; }
    // the ramparts: weathered blocks in courses of three heights, streaked by the birds
    case 'rampart': return [{ h: 20, slot: 42, split: 0.5, stagger: 0.5, kind: 'weather' }, { h: 14, slot: 30, split: 0.45, stagger: 0.5, kind: 'weather' }, { h: 24, slot: 54, split: 0.5, stagger: 0.5, kind: 'weather' }];
    // knapped flints in lime, laced every few courses with two courses of thin brick
    case 'flint': { const r = { h: 10, slot: 12, split: 0, stagger: 0.5, kind: 'flint' }, l = { h: 6, slot: 22, split: 0, stagger: 0.5, kind: 'lacing' }; return [r, r, r, r, l, l]; }
    // a timber frame: bays of plank infill between posts and rails, every other one braced
    case 'timberframe': return [{ h: 72, slot: 96, split: 0, stagger: 0, kind: 'bay' }];
    // lime plaster over a stone dado, a timber rail between
    case 'plaster': return [{ h: 66, slot: 132, split: 0, stagger: 0.5, kind: 'lime' }, { h: 10, slot: 96, kind: 'rail' }, { h: 20, slot: 44, split: 0.4, stagger: 0.5, kind: 'block' }];
    default: return [{ h: S.course, slot: S.slot, split: S.split, stagger: 0.5 }];
  }
}
// The wall's colours from the biome palette: a five-step ramp from near the deep shadow up to the wall
// tone, kept low in saturation and dark, so the wall reads as stone in coloured light and the lamps make
// the pools of light on it, not the wall itself. Wood, plaster, iron, gilt and slag lean the same ramp
// toward what they are made of.
function wallColours(p, S) {
  const grey = (hex, k) => { const [r, g, b] = hexToRgb(hex), l = 0.299 * r + 0.587 * g + 0.114 * b; return mixHex(hex, '#' + [l, l, l].map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), k); };
  const lo = grey(mixHex(p.wallLo || p.wall, p.deep, 0.35), 0.3), mid = grey(mixHex(p.wall, p.deep, 0.15), 0.35), hi = grey(mixHex(p.wallHi || p.wall, p.haze, 0.1), 0.35);
  let ramp = [mixHex(lo, p.deep, 0.5), mixHex(lo, p.deep, 0.2), lo, mixHex(lo, mid, 0.5), mid];
  let wood = ramp.map((c, i) => mixHex(c, ['#1e120a', '#2e1d10', '#3e2816', '#4e341e', '#5e4026'][i], 0.42));
  let mortar = mixHex(lo, p.deep, 0.75), lo2 = mixHex(lo, p.deep, 0.55), hiE = mixHex(mid, hi, 0.5), hi2 = hi;
  // a material with tones of its own (biomes.js surface.wall.tones: [dark, light]) lays its ramp between
  // them, the light end held for the lit edges
  if (S.tones) {
    const [a, b] = S.tones;
    ramp = [mixHex(a, '#000000', 0.45), mixHex(a, '#000000', 0.2), a, mixHex(a, b, 0.25), mixHex(a, b, 0.45)];
    mortar = S.mortarTone || mixHex(a, '#000000', 0.55); lo2 = mixHex(a, '#000000', 0.4); hiE = mixHex(a, b, 0.62); hi2 = mixHex(a, b, 0.82);
    if (S.pattern === 'timberframe') wood = ramp.slice();
  }
  return {
    ramp, mortar, lo: lo2, hi: hiE, hi2,
    crack: mixHex(lo, p.deep, 0.85), moss: mixHex(mixHex(mid, p.glow || p.rim, 0.3), '#1c2a10', 0.35), inner: mixHex(p.deep, '#000000', 0.35),
    wood, woodHi: mixHex(wood[4], hi, 0.45), woodLo: mixHex(wood[0], p.deep, 0.4),
    plaster: [mixHex(mid, '#bfae90', 0.28), mixHex(hi, '#d8c8a8', 0.3), mixHex(hi, '#efe2c4', 0.38)],
    iron: ramp.map((c) => mixHex(c, '#3a4048', 0.25)), rivet: mixHex(hi, '#ffffff', 0.2), rust: mixHex(lo, '#4a2210', 0.4),
    gilt: mixHex(mixHex(p.accent || p.torch || '#ffd76a', '#c89a3a', 0.4), mid, 0.25), slag: mixHex(p.glow || '#ff6a1a', '#ffb040', 0.3),
    slime: mixHex(mixHex(p.glow || p.rim, mid, 0.55), '#14240a', 0.3),
    books: ['#5a2820', '#24402e', '#4e4022', '#33284a', '#5a3a1c'].map((c) => mixHex(c, mid, 0.35)),
    // the materials' own: a wet film, birds' lime, brick lacing, limewash
    wet: mixHex(hi2, '#e8f4f0', 0.35), guano: mixHex(hi2, '#e4e0d0', 0.55),
    lace: [mixHex(ramp[2], '#5a2a22', 0.45), mixHex(ramp[3], '#7a3a2a', 0.45), mixHex(ramp[4], '#9a5a44', 0.45)],
    lime: [mixHex(ramp[3], hi2, 0.35), mixHex(ramp[4], hi2, 0.45), mixHex(ramp[4], hi2, 0.7)],
  };
}
// The rock in front of the play: a near-black core in the biome's deep colour, stone courses that show
// near its faces, a pale worn edge, and a lip on every top you can stand on. Plants are a shade of the
// deep colour leaning to the biome's rim light; platforms and braces are dark timber caught by the torches.
function rockColours(p) {
  const grey = (hex, k) => { const [r, g, b] = hexToRgb(hex), l = 0.299 * r + 0.587 * g + 0.114 * b; return mixHex(hex, '#' + [l, l, l].map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), k); };
  const fill = mixHex(p.deep, '#000000', 0.5);
  const mid = grey(mixHex(p.wallLo || p.wall, p.deep, 0.5), 0.35), edge = grey(mixHex(p.wall, p.wallHi || p.wall, 0.35), 0.4);
  const lip = mixHex(mixHex(edge, p.rim, 0.22), '#000000', 0.05), plant = mixHex(mixHex(p.deep, '#000000', 0.15), p.rim, 0.2);
  const wood = mixHex(mixHex('#3b2c22', p.deep, 0.4), '#000000', 0.15);
  const core = mixHex(p.deep, '#000000', ROCK_CORE_DARK);
  const c = (h) => hexToRgb(h);
  return {
    fill, core: c(core), mid: c(mid), edge: c(mixHex(edge, p.deep, 0.15)), lip: c(lip), lipHi: c(mixHex(lip, p.rim, 0.4)),
    // the ground lip: a top lit in the biome's light colour, a stone body, a dark underside
    lipTop: c(mixHex(mixHex(lip, p.rim, 0.72), '#ffffff', 0.08)), lipTop2: c(mixHex(lip, p.rim, 0.38)), lipBody: c(mixHex(lip, p.deep, 0.18)),
    lipSeam: c(mixHex(lip, core, 0.62)), lipUnder: c(mixHex(core, '#000000', 0.35)), capSide: c(mixHex(lip, p.rim, 0.3)),
    // the strip under a ceiling: an edge catching a little bounce light, darker stones above it
    ceilEdge: c(mixHex(mixHex(edge, p.rim, 0.14), p.deep, 0.2)), ceilBody: c(mixHex(mid, core, 0.25)), ceilSeam: c(mixHex(core, '#000000', 0.3)),
    // the rock's own fill, unlike the brick of the back wall: dark stone in two tones, cracks, and the
    // biome's fog it sinks into the deeper it goes
    rockLo: c(mixHex(core, mid, 0.1)), rockHi: c(mixHex(core, mid, 0.42)), crack: c(mixHex(core, '#000000', 0.55)), crackHi: c(mixHex(core, mid, 0.7)),
    fog: c(mixHex(mixHex(p.haze, p.deep, 0.62), core, 0.25)),
    plant: c(plant), plantHi: c(mixHex(plant, p.rim, 0.35)), wood: c(wood), woodHi: c(mixHex(wood, p.torch || '#ffb060', 0.3)), woodLo: c(mixHex(wood, '#000000', 0.5)),
  };
}
// The rock's colours packed for direct 32-bit writes (little-endian RGBA), with 32-step ramps from the
// core to the stone and to the edge.
const pack = (c) => (255 << 24 | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0])) >>> 0;
const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
function rockLut(C) {
  const mix = mix3;
  const ramp = (a, b) => { const r = new Uint32Array(32); for (let i = 0; i < 32; i++) r[i] = pack(mix(a, b, i / 31)); return r; };
  // the fill: 32 tones of the rock by 8 steps of fog
  const fill = new Uint32Array(32 * 8);
  for (let f = 0; f < 8; f++) for (let k = 0; k < 32; k++) fill[f * 32 + k] = pack(mix(mix(C.rockLo, C.rockHi, k / 31), C.fog, f / 7 * ROCK_FOG));
  const fogged = (c) => { const r = new Uint32Array(8); for (let f = 0; f < 8; f++) r[f] = pack(mix(c, C.fog, f / 7 * ROCK_FOG)); return r; };
  return {
    core: pack(C.core), edge: pack(C.edge), lip: pack(C.lip), lipHi: pack(C.lipHi), lipLo: pack(mix(C.lip, C.edge, 0.45)),
    lipTop: ramp(C.lipBody, C.lipTop), lipTop2: pack(C.lipTop2), lipBody: ramp(C.lipSeam, C.lipBody), lipSeam: pack(C.lipSeam), lipUnder: pack(C.lipUnder), capSide: pack(C.capSide),
    ceilEdge: pack(C.ceilEdge), ceilBody: ramp(C.ceilSeam, C.ceilBody), ceilSeam: pack(C.ceilSeam),
    fill, crack: fogged(C.crack), crackHi: fogged(C.crackHi),
    plant: pack(C.plant), plantHi: pack(C.plantHi), toMid: ramp(C.core, C.mid), toEdge: ramp(C.core, C.edge),
  };
}

// ---------------------------------------------------------------- the rock's material, per biome
// The face of the rock (biomes.js `surface.rock`): its two tones, a dark and a light, become a five-stop
// ramp (mortar, dark, mid, light, a lit top leaning to the biome's light); the face pattern picks a place on
// it per pixel. The deeper the rock, the more the ramp sinks toward its dark stop and the less it varies, so
// the band along every face reads as built stone and the mass behind it as quieter rock, never black,
// until the cut-away (DEEP) where the depth beyond shows through. Lips (the tops you stand on) have their
// own small palettes by kind: stone slabs, planks, an iron band, a soldier course of bricks, marble and gilt.
const LIP_WOOD = ['#1e1208', '#3e2814', '#5e4024', '#8a6238', '#c49462'];
const LIP_IRON = ['#14181c', '#2a3036', '#4a545c', '#7a8690', '#c4ccd2'];
const LIP_MARBLE = ['#3a4448', '#6e7a7c', '#a4aca8', '#cacec6', '#f0eee2'];
const GILT = '#d8a84a', SLAG_CORE = '#ff8a2a', SLAG_HOT = '#ffd28a', SLAG_CRUST = '#6a1a08';
function rockMaterial(p, R) {
  const grey = (hex, k) => { const [r, g, b] = hexToRgb(hex), l = Math.round(0.299 * r + 0.587 * g + 0.114 * b); return mixHex(hex, '#' + [l, l, l].map((v) => v.toString(16).padStart(2, '0')).join(''), k); };
  const t = R.tones || [mixHex(p.deep, p.wallLo || p.wall, 0.5), mixHex(p.wallHi || p.wall, p.haze, 0.25)];
  // the rock sits a step under the lit back wall: its light tone is held down and both are greyed a little
  // (a dark body, so it stands in front of the wall, but a lit top on every piece and a deep joint, so the
  // material reads in two values)
  const lo = grey(mixHex(t[0], '#000000', 0.22), 0.2), hi = grey(mixHex(t[0], t[1], 0.74), 0.28), mid = mixHex(lo, hi, 0.42), rim = p.rim || '#ffffff';
  const mortar = R.mortarTone ? mixHex(R.mortarTone, '#000000', 0.25) : mixHex(lo, '#000000', 0.6);
  const top = mixHex(mixHex(hi, rim, 0.34), '#ffffff', 0.16);
  const C = (h) => hexToRgb(h), stops = [mortar, lo, mid, hi, top].map(C);
  const at = (v) => { const s = v * 4, i = Math.min(3, Math.floor(s)); return mix3(stops[i], stops[i + 1], s - i); };
  // the face: 32 places on the ramp by 8 steps of depth (deeper: toward a dim, flat stone, keeping a
  // little texture; the floor of it stays well above black)
  const dim = mix3(C(lo), C(mid), 0.22), face = new Uint32Array(32 * 8), quiet = R.quiet ?? ({ hewn: 0.5, strata: 0.45, rubble: 0.45 }[R.face] || 0.38);
  // the patterns' values are spread about the body's tone first, so a joint goes to the deep stop and a
  // lit top to the high one (a luma contrast of about 20% across a piece)
  const spread = (v) => Math.max(0, Math.min(1, 0.28 + (v - 0.38) * (R.spread ?? 1.45)));
  for (let f = 0; f < 8; f++) for (let k = 0; k < 32; k++) face[f * 32 + k] = pack(mix3(at(spread(k / 31)), dim, (f / 7) * quiet));
  const lipPal = (L) => L.map((h) => pack(C(h)));
  const stone = [mixHex(lo, '#000000', 0.35), mixHex(lo, mid, 0.4), mixHex(mid, hi, 0.4), mixHex(hi, rim, 0.38), mixHex(mixHex(hi, rim, 0.7), '#ffffff', 0.12)];
  const tint = (L, k) => L.map((h) => mixHex(h, mid, k));
  const lips = {
    slab: stone, capstone: stone, wet: stone, moulding: stone,
    plank: tint(LIP_WOOD, 0.12), iron: tint(LIP_IRON, 0.1), marble: tint(LIP_MARBLE, 0.08),
    soldier: [mixHex(mortar, '#000000', 0.2), lo, mid, hi, mixHex(hi, rim, 0.45)],
  };
  return {
    face, ramp: stops,
    edge: pack(C(mixHex(mixHex(hi, rim, 0.22), '#ffffff', 0.06))), edge2: pack(C(mixHex(hi, lo, 0.3))), edgeDark: pack(C(mixHex(lo, '#000000', 0.4))),
    // the back of the rock band, where it stops against the depth beyond: a dark line, then a lighter rim
    backLine: pack(C(mixHex(lo, '#000000', 0.5))), backRim: pack(C(mixHex(mid, hi, 0.35))), backRim2: pack(C(mixHex(lo, mid, 0.6))),
    // the shadow the band throws on the depth beyond, in three steps
    backShade: [0.55, 0.36, 0.18].map((a) => { const [r, g, b] = C(mixHex(p.deep || lo, '#000000', 0.4)); return ((Math.round(a * 255) << 24) | (b << 16) | (g << 8) | r) >>> 0; }),
    ceilEdge: pack(C(mixHex(mid, rim, 0.18))), ceilBody: pack(C(mixHex(lo, mid, 0.35))), ceilSeam: pack(C(mixHex(lo, '#000000', 0.35))),
    lip: lipPal(lips[R.lip] || stone), lipKind: R.lip || 'slab',
    gilt: pack(C(GILT)), crust: pack(C(SLAG_CRUST)), core: pack(C(SLAG_CORE)), hot: pack(C(SLAG_HOT)),
    rivet: pack(C(mixHex(hi, '#ffffff', 0.35))), wet: pack(C(mixHex(mixHex(hi, '#ffffff', 0.5), rim, 0.2))),
  };
}
const FRONT = new Set(['grass', 'fern', 'reeds', 'thorns']);
// how far the coloured kit is pulled onto the level's ramp (the kit's props grade is 0.2; ours are painted
// grey, so they take most of their colour from it), and how dark the unlit pieces in front are kept
// the ring of rim stones round a hole in the back wall (px deep at most; each stone is 6 px shallower or not)
const RIM_W = 22;
// the rock's core: how far its deep colour is taken toward black, and how strongly its faint inner courses show
const ROCK_CORE_DARK = 0.3, ROCK_CORE_TEX = 0.26;
// how far the rock sinks into the biome's fog at its deepest (px into it: from FOG_NEAR to FOG_FAR from
// the nearest face); the band of hewn stones at its faces (px)
const ROCK_FOG = 0.34, FOG_NEAR = 26, FOG_FAR = 190, FACE_BAND = 15;
// the cut-away: past this far into the rock (px from the nearest open cell, pushed in and out by DEEP_WOB)
// the rock is not drawn and the depth beyond shows through it (Terrain.drawDeep); the face's texture
// quietens over FACE_NEAR..DEEP
const DEEP = 80, DEEP_WOB = 14, FACE_NEAR = 18;
const KIT_GRADE = 0.45, FRONT_DARK = 0.55, BACK_DARK = 0.7, SPIKE_DARK = 0.95;
const PAD = T, CPX = CHUNK * T;        // margin so every chunk sees the rock around it
const W = CPX + PAD * 2;               // the work canvas, chunk plus margin

// ---------------------------------------------------------------- noise
// Value noise on a lattice, sampled once per chunk and per octave, then read bilinearly per pixel.
// (a lattice may be stretched: periods across and down)
function lattice(x0, y0, period, seed, periodY = period) {
  const gx0 = Math.floor(x0 / period) - 1, gy0 = Math.floor(y0 / periodY) - 1, n = Math.ceil(W / Math.min(period, periodY)) + 4;
  const v = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) v[j * n + i] = hash2(gx0 + i, gy0 + j, seed) * 2 - 1;
  return { v, n, gx0, gy0, period, ipx: 1 / period, ipy: 1 / periodY };
}
function sample(L, wx, wy) {
  const fx = wx * L.ipx - L.gx0, fy = wy * L.ipy - L.gy0;
  const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), n = L.n, o = iy * n + ix, v = L.v;
  const a = v[o] + (v[o + 1] - v[o]) * sx, b = v[o + n] + (v[o + n + 1] - v[o + n]) * sx;
  return a + (b - a) * sy;
}

// Smooth value noise at a world point, 0..1 (for slow variation across a wall).
function smooth(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

// Box blur in place, horizontal then vertical, radius r.
function blur(src, tmp, r) {
  const k = 1 / (r * 2 + 1);
  for (let y = 0; y < W; y++) {
    const row = y * W; let s = 0;
    for (let x = -r; x <= r; x++) s += src[row + Math.min(W - 1, Math.max(0, x))];
    for (let x = 0; x < W; x++) {
      tmp[row + x] = s * k;
      s += src[row + Math.min(W - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(W - 1, Math.max(0, y)) * W + x];
    for (let y = 0; y < W; y++) {
      src[y * W + x] = s * k;
      s += tmp[Math.min(W - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
    }
  }
}

export class Terrain {
  constructor(level, palette) {
    this.level = level; this.pal = palette;
    this.rim = palette.rim;
    this.chunks = new Map();
    this.tmp = makeCanvas(W, W);
    this.tctx = this.tmp.getContext('2d', { willReadFrequently: true });
    this.tmp2 = makeCanvas(W, W); this.tctx2 = this.tmp2.getContext('2d', { willReadFrequently: true });
    this.rock = new Uint8Array(W * W); this.dist = new Uint8Array(W * W);
    this.deepMask = new Uint8Array(W * W); this.glowMask = new Uint8Array(W * W);
    this.runU = new Uint8Array(W * W); this.runD = new Uint8Array(W * W); this.runL = new Uint8Array(W * W); this.runR = new Uint8Array(W * W);
    this.tileDepth = new Float32Array((W / T + (Math.ceil(FOG_FAR / T) + 1) * 2) ** 2);
    this.field = new Float32Array(W * W); this.work = new Float32Array(W * W);
    this.shadeCv = makeCanvas(CHUNK + 2, CHUNK + 2);
    this.seed = (level.seed & 1023) + 11;
    this.outdoor = level.outdoor;
    const kit = this.kitName = palette.kit in LEDGES ? palette.kit : 'hall';
    this.ledges = LEDGES[kit]; this.floorKit = FLOOR_KIT[kit]; this.ceilKit = CEIL_KIT[kit];
    // dressing behind the play is a shade lighter than the rock
    this.backInk = mixHex(palette.deep, INK, 0.3);
    // the back wall: the kit's brick (course height, slot width, how often a slot splits in two, how much
    // the blocks' shades vary, moss), then the biome's own material, breaker and span over it
    // what the biome is built of (biomes.js `surface`): the back wall, the rock's face and lip, the platforms
    const surf = this.surf = (level.biomeDef && level.biomeDef.surface) || {};
    this.wallStyle = { ...(WALL_STYLE[kit] || WALL_STYLE.hall), ...(BIOME_WALL[(level.biomeDef && level.biomeDef.id) || level.biome] || {}), ...(surf.wall || {}), ...((level.biomeDef && level.biomeDef.visuals || {}).wall || {}) };
    this.wallRows = wallRows(this.wallStyle); this.wallCycle = this.wallRows.reduce((n, r) => n + r.h, 0);
    this.wallCols = wallColours(palette, this.wallStyle);
    this.rockCols = rockColours(palette);
    this.rockStyle = { face: 'hewn', lip: 'slab', ...(surf.rock || {}) };
    this.rockMat = rockMaterial(palette, this.rockStyle);
    this.deckKind = surf.deck || null;
    this.ink = mixHex(...(this.rockStyle.tones || [this.rockCols.fill, this.rockCols.fill]), 0.15);
    this.tinted = new Map();
    // the coloured kit is painted in neutral greys; each level tints it along a ramp of its own colours
    this.graded = new Map();
    {
      // the ramp runs through the wall's colours, half greyed so the painted wood, iron and stone still
      // read as themselves, up to a pale stop that leans to the torchlight
      const g = (h) => { const [r, gg, bb] = hexToRgb(h), l = Math.round(0.299 * r + 0.587 * gg + 0.114 * bb); return mixHex(h, '#' + [l, l, l].map((v) => v.toString(16).padStart(2, '0')).join(''), 0.5); };
      const wl = palette.wallLo || palette.wall, wh = palette.wallHi || palette.wall;
      this.kitRamp = makeRamp([g(palette.deep), g(wl), g(palette.wall), g(wh), g(mixHex(wh, palette.torch || '#ffb060', 0.35))]);
    }
    // the level's dressing, filed by every chunk each piece reaches into
    this.dec = level.decor || null;
    this.buckets = new Map();
    if (this.dec) this.fileDecor(this.dec);
    this.breakers = this.planBreakers();
    this.hasHoles = !!(this.dec && this.dec.hole && this.dec.hole.some((v) => v));
    if (this.hasHoles) this.findHoles();
  }

  // the holes in the back wall as openings: the cells of each (4-connected, as marching squares joins
  // them), its middle and box in px, and how many rim stones go round it
  findHoles() {
    const L = this.level, Wt = L.w, H = this.dec.hole, lab = this.holeLab = new Int32Array(Wt * L.h).fill(-1);
    const comps = this.holeComps = [];
    for (let i0 = 0; i0 < H.length; i0++) {
      if (!H[i0] || lab[i0] >= 0) continue;
      const id = comps.length, st = [i0];
      let n = 0, sx = 0, sy = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      lab[i0] = id;
      while (st.length) {
        const i = st.pop(), x = i % Wt, y = (i / Wt) | 0;
        n++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy, k = ny * Wt + nx;
          if (nx < 0 || ny < 0 || nx >= Wt || ny >= L.h || !H[k] || lab[k] >= 0) continue;
          lab[k] = id; st.push(k);
        }
      }
      const r = Math.sqrt(n / Math.PI) * T + RIM_W * 0.5;
      comps.push({
        cx: (sx / n + 0.5) * T, cy: (sy / n + 0.5) * T, x0: x0 * T, y0: y0 * T, x1: (x1 + 1) * T, y1: (y1 + 1) * T, cells: n,
        n: Math.max(7, Math.round(TAU * r / 19)), ph: hash2(x0, y0, this.seed + 65), seed: (x0 * 73856093) ^ (y0 * 19349663),
      });
    }
  }
  holeCompAt(gx, gy) { const v = this.holeLab[gy * this.level.w + gx]; return v < 0 ? 0 : v; }

  fileDecor(D) {
    const add = (kind, it, x0, y0, x1, y1) => {
      for (let cy = Math.floor(y0 / CPX); cy <= Math.floor(y1 / CPX); cy++) for (let cx = Math.floor(x0 / CPX); cx <= Math.floor(x1 / CPX); cx++) {
        const k = cx + ',' + cy;
        let b = this.buckets.get(k); if (!b) { b = {}; this.buckets.set(k, b); }
        (b[kind] || (b[kind] = [])).push(it);
      }
    };
    for (const it of D.stamps) add('stamps', it, it.x * T, it.y * T, (it.x + it.size) * T, (it.y + it.size) * T);
    for (const it of D.arches || []) add('arches', it, it.x - it.w * T, it.y - (it.h + 1) * T, it.x + it.w * T, it.y + 4);
    for (const it of D.wallJunk) add('wallJunk', it, it.x - it.size * T, it.y - it.size * T, it.x + it.size * T, it.y + it.size * T);
    for (const it of D.furniture) add('furniture', it, it.x - 2 * T, it.y - 3 * T, it.x + 2 * T, it.y + 4);
    for (const it of D.floorJunk) add('floorJunk', it, it.x - 2 * T, it.y - 2 * T, it.x + 2 * T, it.y + 4);
    for (const it of D.ceil) add('ceil', it, it.x - 2 * T, it.y - 4, it.x + 2 * T, it.y + 5 * T);
    for (const it of D.veg) add('veg', it, it.x - 2 * T, it.y - 2 * T, it.x + 2 * T, it.y + T);
    for (const it of D.ivy) add('ivy', it, it.x - T, it.y - 4, it.x + T, it.y + 2 * T);
    for (const it of D.leaves) add('leaves', it, it.x * T - T, it.y * T - T, (it.x + 2) * T, (it.y + 2) * T);
    for (const it of D.beams) add('beams', it, it.wall - 8 * T, it.top - 4, it.wall + 8 * T, it.top + 8 * T);
  }
  bucket(cx, cy) { return this.buckets.get(cx + ',' + cy) || {}; }

  // A kit piece in the back-dressing colour, made once.
  tint(key) {
    let c = this.tinted.get(key);
    if (c === undefined) {
      const im = art('ink/' + key);
      c = null;
      if (im) {
        c = makeCanvas(im.width, im.height);
        const x = c.getContext('2d');
        x.drawImage(im, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = this.backInk; x.fillRect(0, 0, im.width, im.height);
      }
      this.tinted.set(key, c);
    }
    return c;
  }

  // A piece of the coloured kit (kit/..., wall/...), tinted to this level once: graded along the level's
  // ramp by KIT_GRADE, and darkened by k (the pieces in front of the play are not lit, so they are
  // painted down to where the light map would leave them).
  kit(key, k = 1) {
    const id = key + '|' + k;
    let c = this.graded.get(id);
    if (c === undefined) {
      const im = art(key);
      c = null;
      if (im) {
        c = makeCanvas(im.width, im.height);
        const x = c.getContext('2d');
        x.drawImage(im, 0, 0);
        gradeCanvas(c, this.kitRamp, KIT_GRADE);
        if (k < 1) { x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 1 - k; x.fillStyle = '#000000'; x.fillRect(0, 0, c.width, c.height); }
      }
      this.graded.set(id, c);
    }
    return c;
  }
  // the coloured piece for a wall-junk kind: this kit's own, else the first kit that paints one
  wallArt(kind) { const k = this.wallKey(kind); return k ? this.kit(k, BACK_DARK) : null; }
  wallKey(kind) {
    for (const k of [this.kitName, 'hall', 'nave', 'ruins', 'works', 'forge']) if (art('wall/' + k + '_' + kind)) return 'wall/' + k + '_' + kind;
    return null;
  }

  solid(x, y) {
    const L = this.level;
    if (x < 0 || y < 0 || x >= L.w || y >= L.h) return true;
    const i = y * L.w + x;
    return isDrawnSolid(L.tiles[i]) || (L.flags[i] & F_SECRET) !== 0;   // invisible walls and roll gaps are not drawn
  }
  open(x, y) { return !this.solid(x, y); }

  chunk(cx, cy) {
    const k = cx + ',' + cy;
    const ver = this.level.chunkVersion.get(k) || 0;
    let ch = this.chunks.get(k);
    if (!ch) { ch = { back: makeCanvas(CPX, CPX), front: makeCanvas(CPX, CPX), ver: -1 }; this.chunks.set(k, ch); }
    if (ch.ver !== ver) { this.bake(cx, cy, ch); ch.ver = ver; }
    return ch;
  }

  draw(ctx, layer, camX, camY, vw, vh) {
    const L = this.level;
    const c0 = Math.max(0, Math.floor(camX / CPX)), c1 = Math.min(Math.ceil(L.w / CHUNK) - 1, Math.floor((camX + vw) / CPX));
    const r0 = Math.max(0, Math.floor(camY / CPX)), r1 = Math.min(Math.ceil(L.h / CHUNK) - 1, Math.floor((camY + vh) / CPX));
    if (layer === 'front') for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) this.chunk(cx, cy);
    // the depth beyond the rock, where it is cut away and past the level's edge, under the rock itself
    if (layer === 'front') this.drawDeep(ctx, camX, camY, vw, vh, c0, c1, r0, r1);
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const ch = this.chunk(cx, cy);
      ctx.drawImage(layer === 'back' ? ch.back : ch.front, cx * CPX - camX, cy * CPX - camY);
    }
    if (layer === 'front') this.drawGlow(ctx, camX, camY, c0, c1, r0, r1, 'glowF');
  }

  // The depth beyond the rock: where the rock is cut away (colourRock, past DEEP) and beyond the level's
  // edges, the biome's own backdrop shows, darkened, greyed and sliding at the near backdrop's rate
  // (Background.drawDeep), the way Dead Cells cuts its rock away to the scenery behind it. The masks of the
  // chunks in view are gathered on a canvas the size of the screen and the backdrop is painted into them.
  drawDeep(ctx, camX, camY, vw, vh, c0, c1, r0, r1) {
    const L = this.level, cw = ctx.canvas.width, chh = ctx.canvas.height;
    if (!this.deepCv || this.deepCv.width !== cw || this.deepCv.height !== chh) this.deepCv = makeCanvas(cw, chh);
    const dx = this.deepCv.getContext('2d');
    dx.setTransform(1, 0, 0, 1, 0, 0); dx.globalCompositeOperation = 'source-over'; dx.globalAlpha = 1; dx.clearRect(0, 0, cw, chh);
    let any = false;
    dx.fillStyle = '#ffffff';
    if (camX < 0) { dx.fillRect(0, 0, Math.ceil(-camX), vh); any = true; }
    if (camY < 0) { dx.fillRect(0, 0, vw, Math.ceil(-camY)); any = true; }
    if (camX + vw > L.pxW) { dx.fillRect(Math.floor(L.pxW - camX), 0, vw, vh); any = true; }
    if (camY + vh > L.pxH) { dx.fillRect(0, Math.floor(L.pxH - camY), vw, vh); any = true; }
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const ch = this.chunks.get(cx + ',' + cy);
      if (ch && ch.deep) { dx.drawImage(ch.deep, cx * CPX - camX, cy * CPX - camY); any = true; }
    }
    if (!any) return;
    const bg = this.bgRef;
    if (bg && bg.drawDeep) bg.drawDeep(dx, camX, camY, cw, chh, L.pxW, L.pxH);
    else { dx.globalCompositeOperation = 'source-in'; dx.fillStyle = this.ink; dx.fillRect(0, 0, cw, chh); }
    dx.globalCompositeOperation = 'source-over'; dx.globalAlpha = 1;
    ctx.drawImage(this.deepCv, 0, 0);
  }

  // The back wall's slag seams, glowing over the light map, less what stands in front of them (the props).
  drawWallGlow(ctx, ox, oy, vw, vh, front) {
    if (!this.wallStyle.slag) return;
    const L = this.level;
    const c0 = Math.max(0, Math.floor(ox / CPX)), c1 = Math.min(Math.ceil(L.w / CHUNK) - 1, Math.floor((ox + vw) / CPX));
    const r0 = Math.max(0, Math.floor(oy / CPX)), r1 = Math.min(Math.ceil(L.h / CHUNK) - 1, Math.floor((oy + vh) / CPX));
    let any = false;
    for (let cy = r0; cy <= r1 && !any; cy++) for (let cx = c0; cx <= c1; cx++) { const ch = this.chunks.get(cx + ',' + cy); if (ch && ch.glowB) { any = true; break; } }
    if (!any) return;
    const cw = ctx.canvas.width, chh = ctx.canvas.height;
    if (!this.glowCv || this.glowCv.width !== cw || this.glowCv.height !== chh) this.glowCv = makeCanvas(cw, chh);
    const gx = this.glowCv.getContext('2d');
    gx.setTransform(1, 0, 0, 1, 0, 0); gx.globalCompositeOperation = 'source-over'; gx.globalAlpha = 1; gx.clearRect(0, 0, cw, chh);
    this.drawGlow(gx, ox, oy, c0, c1, r0, r1, 'glowB', 1.6);
    if (front) { gx.globalCompositeOperation = 'destination-out'; gx.globalAlpha = 1; gx.drawImage(front, 0, 0); gx.globalCompositeOperation = 'source-over'; }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(this.glowCv, 0, 0); ctx.restore();
  }

  // The slag's glowing core, breathing slowly (0.7 to 1 over about 1.5 s, each chunk a little out of step),
  // added over what is already drawn: in the rock (glowF, after the rock) and in the back wall's seams
  // (glowB, after the light map, which would otherwise dim it).
  drawGlow(ctx, camX, camY, c0, c1, r0, r1, key, gain = 1) {
    const t = (this.bgRef && this.bgRef.t) || 0;
    let saved = false;
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const ch = this.chunks.get(cx + ',' + cy), g = ch && ch[key];
      if (!g) continue;
      if (!saved) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter'; saved = true; }
      const ph = hash2(cx, cy, 977) * TAU;
      ctx.globalAlpha = Math.min(1, gain * (0.42 + 0.16 * Math.sin(t * 4.2 + ph) + 0.1 * Math.sin(t * 1.3 + ph * 2)));
      ctx.drawImage(g, cx * CPX - camX, cy * CPX - camY);
    }
    if (saved) ctx.restore();
  }

  // Bake one stale chunk in the ring just outside the view, so walking never pays for a bake mid-stride.
  prewarm(camX, camY, vw, vh) {
    const L = this.level;
    const c0 = Math.max(0, Math.floor(camX / CPX) - 1), c1 = Math.min(Math.ceil(L.w / CHUNK) - 1, Math.floor((camX + vw) / CPX) + 1);
    const r0 = Math.max(0, Math.floor(camY / CPX) - 1), r1 = Math.min(Math.ceil(L.h / CHUNK) - 1, Math.floor((camY + vh) / CPX) + 1);
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const k = cx + ',' + cy, ch = this.chunks.get(k);
      if (!ch || ch.ver !== (L.chunkVersion.get(k) || 0)) { this.chunk(cx, cy); return true; }
    }
    return false;
  }

  bake(cx, cy, ch) {
    this.bakeBack(cx, cy, ch);
    this.bakeFront(cx, cy, ch);
    // the kit's colour grading, once per bake (the renderer sets the biome's ramp and the layer scales)
    if (this.grade) { gradeCanvas(ch.back, this.grade.ramp, this.grade.back); gradeCanvas(ch.front, this.grade.ramp, this.grade.front); }
  }

  // ------------------------------------------------------------ behind the actors
  // A soft shade gathering toward the rock, the dressing just behind the play, then the black things
  // that hang in the open: ladders and vines.
  bakeBack(cx, cy, ch) {
    const L = this.level, p = this.pal, Wt = L.w;
    const x0 = cx * CHUNK, y0 = cy * CHUNK, ox = x0 * T, oy = y0 * T;
    const b = ch.back.getContext('2d');
    b.clearRect(0, 0, CPX, CPX);
    ch.holes = this.masonry(b, x0, y0, ox, oy, ch.holes) || null;
    {
      const n = CHUNK + 2, sc = this.shadeCv.getContext('2d'), img = sc.createImageData(n, n), d = img.data, dc = hexToRgb(p.deep);
      for (let yy = 0; yy < n; yy++) for (let xx = 0; xx < n; xx++) {
        const gx = x0 - 1 + xx, gy = y0 - 1 + yy;
        let a;
        if (this.solid(gx, gy)) a = 0.5;
        else {
          a = this.solid(gx, gy - 1) ? 0.3 : this.solid(gx, gy - 2) ? 0.14 : 0;
          // the shadow a platform throws on the wall under it
          if (isOneWayTile(L.tile(gx, gy - 1))) a = Math.max(a, 0.34); else if (isOneWayTile(L.tile(gx, gy - 2))) a = Math.max(a, 0.12);
          const side = this.solid(gx - 1, gy) || this.solid(gx + 1, gy) ? 0.2 : 0;
          a = Math.max(a, side);
        }
        const o = (yy * n + xx) * 4;
        d[o] = dc[0]; d[o + 1] = dc[1]; d[o + 2] = dc[2]; d[o + 3] = Math.round(a * 255);
      }
      sc.putImageData(img, 0, 0);
      b.imageSmoothingEnabled = true;
      b.drawImage(this.shadeCv, -T, -T, n * T, n * T);
      b.imageSmoothingEnabled = false;
    }
    this.backDressing(b, cx, cy, ox, oy);
    b.fillStyle = INK; b.strokeStyle = INK;
    const done = new Set();
    for (let y = y0 - 1; y < y0 + CHUNK + 1; y++) for (let x = x0 - 1; x < x0 + CHUNK + 1; x++) {
      if (x < 0 || y < 0 || x >= L.w || y >= L.h) continue;
      const i = y * Wt + x, t = L.tiles[i];
      if (L.flags[i] & F_SECRET || !isLadderTile(t)) continue;
      const px = x * T - ox, py = y * T - oy;
      if (L.flags[i] & F_VINE) { this.vine(b, x, y, px, py); continue; }
      // a ladder is drawn whole from its top-left tile: as wide as the ladder tiles side by side
      let xs = x, ys = y;
      while (isLadderTile(L.tile(xs - 1, y)) && !(L.flag(xs - 1, y) & F_VINE)) xs--;
      while (isLadderTile(L.tile(xs, ys - 1)) && !(L.flag(xs, ys - 1) & F_VINE)) ys--;
      const key = xs + ',' + ys;
      if (done.has(key)) continue;
      done.add(key);
      let k = 1, m = 1;
      while (isLadderTile(L.tile(xs + k, ys)) && !(L.flag(xs + k, ys) & F_VINE)) k++;
      while (isLadderTile(L.tile(xs, ys + m)) && !(L.flag(xs, ys + m) & F_VINE)) m++;
      this.ladderArt(b, xs * T - ox, ys * T - oy, k, m, xs, ys);
    }
    // the slag in the wall's seams, picked out by its colour (what was drawn over it has covered it)
    ch.glowB = this.wallStyle.slag ? this.slagGlow(ch.back, ch.glowB) : null;
  }
  slagGlow(src, c) {
    const s = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, CPX, CPX).data, [r, g, bl] = hexToRgb(SLAG_CORE), [r2, g2, b2] = hexToRgb(SLAG_HOT);
    const m = new Uint8Array(CPX * CPX);
    let any = false;
    for (let i = 0, o = 0; i < m.length; i++, o += 4) if (s[o + 3] === 255 && ((s[o] === r && s[o + 1] === g && s[o + 2] === bl) || (s[o] === r2 && s[o + 1] === g2 && s[o + 2] === b2))) { m[i] = 1; any = true; }
    if (!any) return null;
    if (!c) c = makeCanvas(CPX, CPX);
    const x = c.getContext('2d'), img = x.createImageData(CPX, CPX), d = img.data;
    for (let y = 0; y < CPX; y++) for (let xx = 0; xx < CPX; xx++) {
      const i = y * CPX + xx;
      let a = m[i] ? 255 : 0;
      if (!a && ((xx > 0 && m[i - 1]) || (xx < CPX - 1 && m[i + 1]) || (y > 0 && m[i - CPX]) || (y < CPX - 1 && m[i + CPX]))) a = 90;
      if (!a) continue;
      const o = i * 4; d[o] = r; d[o + 1] = g; d[o + 2] = bl; d[o + 3] = a;
    }
    x.putImageData(img, 0, 0);
    return c;
  }

  // The back wall, in the biome's own material (BIOME_WALL): rows of brick or dressed ashlar with string
  // courses, sewer stones with slimy channels, riveted iron plates, plank walls on timber beams, carved
  // panels and rails, or plaster in a timber frame. Each piece has its own shade, a lit top edge and a
  // shadowed foot, chips, cracks and specks; a slow grime field darkens whole patches. Every 8-12 cells
  // a breaker stands floor to ceiling (buttress, column, girder, post, bookcase), and where two share a
  // ceiling a span joins them (a blind arch over a recessed bay, a timber truss, iron cross-bracing), so a
  // long wall reads as built rather than as wallpaper. Holes from the decor pass are cut through it
  // last, hard-edged and ringed with rim stones (holeCut). The light map lights all of it (lighting.applyBack).
  masonry(b, x0, y0, ox, oy, mask) {
    const L = this.level, S = this.wallStyle, Wt = L.w, D = this.dec;
    const hole = D ? D.hole : null, seed = this.seed;
    // wall here, holes and all (the openings are cut through it afterwards, holeCut)
    const wallAt = (gx, gy) => {
      if (gx < 0 || gy < 0 || gx >= Wt || gy >= L.h) return false;
      const i = gy * Wt + gx;
      if (L.flags[i] & F_BACK) return true;
      // rock with back wall beside it: carry the wall under its edge, so the rock's ragged rim never shows the backdrop
      if (!isSolidTile(L.tiles[i])) return false;
      for (let k = 0; k < 9; k++) {
        const nx = gx + (k % 3) - 1, ny = gy + ((k / 3) | 0) - 1;
        if (nx >= 0 && ny >= 0 && nx < Wt && ny < L.h && (L.flags[ny * Wt + nx] & F_BACK) && !(hole && hole[ny * Wt + nx])) return true;
      }
      return false;
    };
    // the decor pass's hole cells; the openings themselves are cut after the wall is laid (holeCut)
    const hv = (gx, gy) => (hole && gx >= 0 && gy >= 0 && gx < Wt && gy < L.h && hole[gy * Wt + gx]) ? 1 : 0;
    // quick out: no wall anywhere in this chunk
    let any = false;
    for (let gy = y0 - 1; gy <= y0 + CHUNK && !any; gy++) for (let gx = x0 - 1; gx <= x0 + CHUNK && !any; gx++) any = wallAt(gx, gy);
    if (!any) return;
    let hasHole = false;
    if (hole) for (let gy = y0 - 2; gy <= y0 + CHUNK + 1 && !hasHole; gy++) for (let gx = x0 - 2; gx <= x0 + CHUNK + 1 && !hasHole; gx++) hasHole = hv(gx, gy) === 1;
    const C = this.wallCols, rows = this.wallRows, cyc = this.wallCycle, nR = rows.length, brick = !S.pattern || S.pattern === 'brick';
    const grime = (wx, wy) => smooth(wx / 150, wy / 110, seed + 5) * 0.65 + smooth(wx / 47, wy / 39, seed + 6) * 0.35;
    for (let k = Math.floor((oy - 2) / cyc), k1 = Math.floor((oy + CPX + 2) / cyc); k <= k1; k++) {
      let by = k * cyc;
      for (let i = 0; i < nR; i++) {
        const R = rows[i], bh = R.h, ri = k * nR + i, ry = by;
        by += bh;
        if (ry + bh < oy - 2 || ry > oy + CPX + 2) continue;
        const slot = R.slot, kind = R.kind || 'block';
        const shift = Math.round((ri & 1) * slot * (R.stagger || 0) + (R.kind ? 0 : (hash2(ri, 3, seed) - 0.5) * 6));
        const j0 = Math.floor((ox - shift) / slot) - 1, j1 = Math.floor((ox + CPX - shift) / slot) + 1;
        for (let j = j0; j <= j1; j++) {
          const sx = j * slot + shift, h = hash2(j, ri, seed + 17);
          // one piece across the slot, or two split somewhere in the middle third
          const cut = R.split && h < R.split ? Math.round(slot * (0.36 + hash2(j, ri, seed + 18) * 0.28)) : slot;
          for (let q = 0; q < (cut < slot ? 2 : 1); q++) {
            const bx = q ? sx + cut : sx, bw = cut < slot ? (q ? slot - cut : cut) : slot;
            const big = bh > 30 || bw > 40;
            const cx = Math.floor((bx + bw / 2) / T), cy = Math.floor((ry + bh / 2) / T);
            if (brick) {
              if (!wallAt(cx, cy)) continue;
              // blocks on the rim of a wall that just stops (no back wall beyond): some fall out, so the edge is ragged
              const corners = [wallAt(Math.floor(bx / T), Math.floor(ry / T)), wallAt(Math.floor((bx + bw - 1) / T), Math.floor(ry / T)),
                wallAt(Math.floor(bx / T), Math.floor((ry + bh - 1) / T)), wallAt(Math.floor((bx + bw - 1) / T), Math.floor((ry + bh - 1) / T))];
              if (corners.some((c) => !c) && hash2(bx, ry, seed + 19) < 0.55) continue;
            } else if (!wallAt(cx, cy) && !(big && (wallAt(Math.floor((bx + 3) / T), Math.floor((ry + 3) / T)) || wallAt(Math.floor((bx + bw - 4) / T), Math.floor((ry + 3) / T))
              || wallAt(Math.floor((bx + 3) / T), Math.floor((ry + bh - 4) / T)) || wallAt(Math.floor((bx + bw - 4) / T), Math.floor((ry + bh - 4) / T))))) continue;
            const u = hash2(bx, ry, seed + 20), g = grime(bx + bw / 2, ry);
            // the piece's tone: its own shade, darkened in grimy patches
            const tone = Math.max(0, Math.min(1, 0.55 + (u - 0.5) * S.vary - (g - 0.5) * 1.4));
            this.wallBlock(b, kind, bx - ox, ry - oy, bw, bh, tone, u, bx, ry, i);
          }
        }
      }
    }
    // big pieces overhang the cells they start in: trim them back to the wall's cells
    if (!brick) for (let gy = y0 - 1; gy <= y0 + CHUNK; gy++) for (let gx = x0 - 1; gx <= x0 + CHUNK; gx++) if (!wallAt(gx, gy)) b.clearRect(gx * T - ox, gy * T - oy, T, T);
    // breakers and the spans between them, then the patched and damaged squares the decor pass stamped
    const B = this.breakers;
    for (const s of B.spans) if (s.x1 > ox - 8 && s.x0 < ox + CPX + 8 && s.bot > oy && s.top - 16 < oy + CPX) this.wallSpan(b, s, ox, oy);
    for (const p of B.posts) if (p.x + p.w + 40 > ox && p.x - 40 < ox + CPX && p.bot + 12 > oy && p.top - 16 < oy + CPX) this.wallBreaker(b, p, ox, oy);
    if (D) for (const s of this.bucket(Math.floor(x0 / CHUNK), Math.floor(y0 / CHUNK)).stamps || []) this.stamp(b, s, ox, oy);
    if (!hasHole) return null;
    return this.holeCut(b, x0, y0, ox, oy, mask, wallAt, hv);
  }

  // The openings, hard-edged on the pixel grid: marching squares over the hole cells, sampled at the cell
  // centres, so the edge runs along the cell borders and a corner is cut at 45 degrees (a 4-bit mask of
  // the four cells round each point picks the case). Round each opening a ring of rim stones a cell deep,
  // voussoirs set round its middle, each with its own shade, a lit top edge and mortar between them;
  // inside it, a 4-px shadow the rim throws on the view beyond (deepest under the top edge). Returns the
  // mask of the opening (Terrain.drawHoles lays the vista into it); the shadow is kept on the chunk.
  holeCut(b, x0, y0, ox, oy, mask, wallAt, hv) {
    const C = this.wallCols, M = RIM_W + 2, N = CPX + M * 2, comps = this.holeComps;
    const comp = (gx, gy) => this.holeCompAt(gx, gy);
    // which cells of the 4 round a pixel are holes, and is the pixel inside the contour
    const openAt = (wx, wy) => {
      const u = (wx + 0.5) / T - 0.5, v = (wy + 0.5) / T - 0.5, i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
      const a = hv(i, j), bb = hv(i + 1, j), c = hv(i, j + 1), d = hv(i + 1, j + 1), code = a | (bb << 1) | (c << 2) | (d << 3);
      if (!code) return 0;
      const ka = fx + fy < 0.5, kb = 1 - fx + fy < 0.5, kc = fx + 1 - fy < 0.5, kd = 2 - fx - fy < 0.5;
      let inside;
      switch (code) {
        case 15: inside = true; break;
        case 1: inside = ka; break; case 2: inside = kb; break; case 4: inside = kc; break; case 8: inside = kd; break;
        case 3: inside = fy < 0.5; break; case 12: inside = fy >= 0.5; break; case 5: inside = fx < 0.5; break; case 10: inside = fx >= 0.5; break;
        case 9: inside = ka || kd; break; case 6: inside = kb || kc; break;
        case 14: inside = !ka; break; case 13: inside = !kb; break; case 11: inside = !kc; break; case 7: inside = !kd; break;
      }
      if (!inside) return 0;
      return 1 + (a ? comp(i, j) : bb ? comp(i + 1, j) : c ? comp(i, j + 1) : comp(i + 1, j + 1));
    };
    // the opening over the chunk and a margin round it, and each wall pixel's distance from it (chamfer
    // 3-4), carrying which opening is nearest
    const op = new Int32Array(N * N), dist = new Uint16Array(N * N), lab = new Int32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, o = openAt(ox - M + i, oy - M + j);
      op[k] = o; lab[k] = o; dist[k] = o ? 0 : 65000;
    }
    const relax = (k, n, w) => { const v = dist[n] + w; if (v < dist[k]) { dist[k] = v; lab[k] = lab[n]; } };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      if (i > 0) relax(k, k - 1, 3);
      if (j > 0) { relax(k, k - N, 3); if (i > 0) relax(k, k - N - 1, 4); if (i < N - 1) relax(k, k - N + 1, 4); }
    }
    for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) {
      const k = j * N + i;
      if (i < N - 1) relax(k, k + 1, 3);
      if (j < N - 1) { relax(k, k + N, 3); if (i < N - 1) relax(k, k + N + 1, 4); if (i > 0) relax(k, k + N - 1, 4); }
    }
    // the rim stones: the ring round each opening cut into voussoirs by angle round its middle
    const stoneAt = (wx, wy, l) => {
      const H = comps[l - 1]; if (!H) return null;
      const dx = wx + 0.5 - H.cx, dy = wy + 0.5 - H.cy, r = Math.hypot(dx, dy), ang = Math.atan2(dy, dx) + Math.PI;
      const f = (ang / TAU) * H.n + H.ph, idx = Math.floor(f), fr = f - idx, arc = Math.min(fr, 1 - fr) * TAU * r / H.n;
      return { idx: ((idx % H.n) + H.n) % H.n, arc, depth: RIM_W - 8 + hash2(idx, l, this.seed + 61) * 8 };
    };
    // which stone each pixel of the chunk (and a row either side) belongs to: 0 none, -1 mortar, else 1 + its index
    const SW = CPX, SH2 = CPX + 2, sid = new Int32Array(SW * SH2);
    let any = false;
    for (let j = -1; j <= CPX; j++) for (let i = 0; i < CPX; i++) {
      const k = (j + M) * N + i + M;
      if (op[k]) { if (j >= 0 && j < CPX) any = true; continue; }
      if (dist[k] > RIM_W * 3) continue;
      if (!wallAt(Math.floor((ox + i) / T), Math.floor((oy + j) / T))) continue;
      const st = stoneAt(ox + i, oy + j, lab[k]);
      if (!st || dist[k] > st.depth * 3) continue;
      sid[(j + 1) * SW + i] = st.arc < 1 || dist[k] > st.depth * 3 - 3 ? -1 : 1 + st.idx + lab[k] * 64;
    }
    const img = b.getImageData(0, 0, CPX, CPX), d = img.data;
    const R5 = C.ramp.map(hexToRgb), top = hexToRgb(C.hi2), top2 = hexToRgb(C.hi), mort = hexToRgb(C.mortar), foot = hexToRgb(C.lo);
    for (let j = 0; j < CPX; j++) for (let i = 0; i < CPX; i++) {
      const o = (j * CPX + i) * 4, k = (j + M) * N + i + M;
      if (op[k]) { d[o + 3] = 0; continue; }
      const v = sid[(j + 1) * SW + i];
      if (!v) continue;
      let c;
      if (v < 0) c = mort;
      else {
        const up = sid[j * SW + i], dn = sid[(j + 2) * SW + i], h = hash2(v, this.seed, 63);
        if (up !== v) c = h < 0.5 ? top : top2;                 // the stone's lit top edge
        else if (dn !== v || (i + 1 < CPX && sid[(j + 1) * SW + i + 1] !== v)) c = foot;   // its shadowed foot and right side
        else {
          const ti = 2 + Math.floor(h * 2.99), n = hash2(ox + i, oy + j, this.seed + 64);
          c = R5[n < 0.08 ? ti - 1 : n > 0.95 ? Math.min(4, ti + 1) : ti];
        }
      }
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    }
    b.putImageData(img, 0, 0);
    if (!any) return null;
    // the mask of the opening, and the rim's shadow on what shows through it
    if (!mask) mask = makeCanvas(CPX, CPX);
    const mx = mask.getContext('2d'), mi = mx.createImageData(CPX, CPX), md = mi.data;
    const sh = hexToRgb(C.inner), SH = [0.62, 0.46, 0.3, 0.15];
    const shade = makeCanvas(CPX, CPX), sx = shade.getContext('2d'), si = sx.createImageData(CPX, CPX), sd = si.data;
    const isOp = (i, j) => op[(j + M) * N + i + M] !== 0;
    for (let j = 0; j < CPX; j++) for (let i = 0; i < CPX; i++) {
      if (!isOp(i, j)) continue;
      const o = (j * CPX + i) * 4;
      md[o] = md[o + 1] = md[o + 2] = md[o + 3] = 255;
      let up = 9, side = 9, dn = 9;
      for (let q = 1; q <= 4; q++) { if (up > 4 && !isOp(i, j - q)) up = q; if (dn > 4 && !isOp(i, j + q)) dn = q; if (side > 4 && (!isOp(i - q, j) || !isOp(i + q, j))) side = q; }
      const a = Math.max(up <= 4 ? SH[up - 1] : 0, side <= 4 ? SH[side - 1] * 0.7 : 0, dn <= 4 ? SH[dn - 1] * 0.35 : 0);
      if (a > 0) { sd[o] = sh[0]; sd[o + 1] = sh[1]; sd[o + 2] = sh[2]; sd[o + 3] = Math.round(a * 255); }
    }
    mx.putImageData(mi, 0, 0); sx.putImageData(si, 0, 0);
    mask.shade = shade;
    return mask;
  }

  // The view through the holes in the back wall, after the props and the lamps' wash (which lights the
  // wall, not the space beyond it): the masks of the openings in view, less what stands in front of
  // them (the props, the hot cores of the flames), the vista painted into them by the backdrop
  // (Background.paintVista: a void, a hall beyond, a lit pier just behind the wall), then the shadow the
  // rim stones throw on it.
  drawHoles(ctx, ox, oy, vw, vh, bg, front, lights) {
    if (bg) this.bgRef = bg;
    this.drawWallGlow(ctx, ox, oy, vw, vh, front);
    if (!bg || !this.hasHoles) return;
    const list = [];
    for (const H of this.holeComps) if (H.x1 + RIM_W > ox && H.x0 - RIM_W < ox + vw && H.y1 + RIM_W > oy && H.y0 - RIM_W < oy + vh) list.push(H);
    if (!list.length) return;
    const L = this.level, cw = ctx.canvas.width, chh = ctx.canvas.height;
    const c0 = Math.max(0, Math.floor(ox / CPX)), c1 = Math.min(Math.ceil(L.w / CHUNK) - 1, Math.floor((ox + vw) / CPX));
    const r0 = Math.max(0, Math.floor(oy / CPX)), r1 = Math.min(Math.ceil(L.h / CHUNK) - 1, Math.floor((oy + vh) / CPX));
    const fit = (c) => { if (!c || c.width !== cw || c.height !== chh) c = makeCanvas(cw, chh); return c; };
    this.holeCv = fit(this.holeCv); this.vistaCv = fit(this.vistaCv);
    const mx = this.holeCv.getContext('2d'), vx = this.vistaCv.getContext('2d');
    mx.setTransform(1, 0, 0, 1, 0, 0); mx.clearRect(0, 0, cw, chh);
    let any = false;
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const ch = this.chunks.get(cx + ',' + cy);
      if (ch && ch.holes) { mx.drawImage(ch.holes, cx * CPX - ox, cy * CPX - oy); any = true; }
    }
    if (!any) return;
    vx.setTransform(1, 0, 0, 1, 0, 0); vx.globalAlpha = 1; vx.globalCompositeOperation = 'source-over'; vx.clearRect(0, 0, cw, chh);
    bg.paintVista(vx, ox, oy, vw, vh, list, this.wallCols);
    vx.globalCompositeOperation = 'destination-in'; vx.drawImage(this.holeCv, 0, 0);
    vx.globalCompositeOperation = 'source-over';
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const ch = this.chunks.get(cx + ',' + cy);
      if (ch && ch.holes && ch.holes.shade) vx.drawImage(ch.holes.shade, cx * CPX - ox, cy * CPX - oy);
    }
    if (front) { vx.globalCompositeOperation = 'destination-out'; vx.drawImage(front, 0, 0); }
    // a flame hung in front of an opening still glows over it
    vx.globalCompositeOperation = 'source-atop';
    if (lights) for (const l of lights) {
      if (!l.flame || !(l.i > 0) || !l.color) continue;
      const x = l.x - ox, y = l.y - oy, R = 26;
      if (x + R < 0 || y + R < 0 || x - R > vw || y - R > vh) continue;
      const [r, gg, b] = hexToRgb(mixHex(l.color, '#ffffff', 0.3)), g = vx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, `rgba(${r},${gg},${b},0.5)`); g.addColorStop(0.35, `rgba(${r},${gg},${b},0.16)`); g.addColorStop(1, `rgba(${r},${gg},${b},0)`);
      vx.fillStyle = g; vx.fillRect(x - R, y - R, R * 2, R * 2);
    }
    vx.globalCompositeOperation = 'source-over';
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(this.vistaCv, 0, 0); ctx.restore();
  }


  // Where the breakers stand: every 8-12 cells along the level, on a run of open back wall at least 4
  // cells tall with a floor under it, nudged a cell or two to miss doors, ladders and the wall's dressing;
  // and the spans between neighbours that share a ceiling. Planned once per level.
  planBreakers() {
    const L = this.level, D = this.dec, S = this.wallStyle, out = { posts: [], spans: [] };
    if (!S.breaker || !D) return out;
    const W = { buttress: 40, column: 34, girder: 30, post: 18, bookcase: 72, cell: 64, mould: 60 }[S.breaker] || 32, Wt = L.w;
    const BLOCK = K.Door | K.Ladder | K.LadderTop | K.NoDeco | K.Secret | K.Water;
    // what may hang on a breaker (rings, chains, sconces, shields, cracks) and what may not (openings and
    // the big wall pieces, the set pieces standing on the floor)
    const BIG = new Set(['window', 'bars', 'niche', 'shelf', 'tapestry', 'grate', 'pipes', 'gear']);
    const big = [];
    for (const j of D.wallJunk) if (BIG.has(j.kind)) big.push([j.x - j.size * T / 2, j.y - j.size * T / 2, j.x + j.size * T / 2, j.y + j.size * T / 2]);
    for (const a of D.arches || []) big.push([a.x - a.w * T / 2, a.y - (a.h + 1) * T, a.x + a.w * T / 2, a.y]);
    const clash = (x0, y0, x1, y1) => big.some((r) => r[0] < x1 + 8 && r[2] > x0 - 8 && r[1] < y1 && r[3] > y0);
    const free = (x, y) => {
      if (x < 0 || y < 0 || x >= Wt || y >= L.h) return false;
      const i = y * Wt + x;
      return (L.flags[i] & F_BACK) !== 0 && !D.hole[i] && !this.solid(x, y) && !isLadderTile(L.tiles[i]);
    };
    const cols = (px) => [Math.floor(px / T), Math.floor((px + W - 1) / T)];
    const freeRow = (c0, c1, y) => { for (let c = c0; c <= c1; c++) if (!free(c, y)) return false; return true; };
    const runAt = (px, gy) => {
      const [c0, c1] = cols(px);
      if (!freeRow(c0, c1, gy)) return null;
      let g0 = gy, g1 = gy;
      while (g0 > 0 && freeRow(c0, c1, g0 - 1)) g0--;
      while (g1 < L.h - 1 && freeRow(c0, c1, g1 + 1)) g1++;
      if (g1 - g0 + 1 < 4) return null;
      for (let c = c0; c <= c1; c++) if (!this.solid(c, g1 + 1)) return null;          // it stands on a floor
      const reach = S.breaker === 'bookcase' || S.breaker === 'cell' || S.breaker === 'mould' ? Math.max(g0, g1 - 5) : g0;
      for (let y = reach; y <= g1; y++) for (let c = c0; c <= c1; c++) if (D.flags[y * Wt + c] & BLOCK) return null;
      if (clash(px - 8, reach * T, px + W + 8, (g1 + 1) * T)) return null;
      let ceil = true;
      for (let c = c0; c <= c1; c++) if (!this.solid(c, g0 - 1)) ceil = false;
      return { x: px, w: W, top: g0 * T, bot: (g1 + 1) * T, ceil, g0, g1 };
    };
    const seq = [];
    for (let x = 3 + Math.floor(hash2(this.seed, 1, 301) * 6); x < Wt - 2; x += 8 + Math.floor(hash2(x, this.seed, 302) * 5)) seq.push(x);
    for (const gx of seq) {
      const base = gx * T + T / 2 - W / 2, [c0, c1] = cols(base);
      for (let gy = 1; gy < L.h - 1; gy++) {
        if (!freeRow(c0, c1, gy) || freeRow(c0, c1, gy - 1)) continue;       // the top of each run in this column
        let g1 = gy; while (g1 < L.h - 1 && freeRow(c0, c1, g1 + 1)) g1++;
        const mid = (gy + g1) >> 1;
        for (const s of [0, 1, -1, 2, -2, 3, -3]) {
          const p = runAt(base + s * T, Math.min(g1, Math.max(gy, mid)));
          if (p && !out.posts.some((o) => Math.abs(o.x - p.x) < 6 * T && o.top < p.bot && p.top < o.bot)) { p.seq = gx; out.posts.push(p); break; }
        }
        gy = g1;
      }
    }
    // spans: from each breaker to the next one along that shares its ceiling, if the wall between is whole
    if (S.span) for (const A of out.posts) {
      if (!A.ceil) continue;
      let B = null;
      for (const P of out.posts) if (P !== A && P.ceil && P.top === A.top && P.x > A.x && (!B || P.x < B.x)) B = P;
      if (!B) continue;
      const x0 = A.x + A.w, x1 = B.x;
      if (x1 - x0 < 4 * T || x1 - x0 > 17 * T || Math.min(A.bot, B.bot) - A.top < 5 * T) continue;
      let ok = true;
      for (let c = Math.floor(x0 / T); c <= Math.floor((x1 - 1) / T) && ok; c++) for (let y = A.g0; y <= A.g0 + 2 && ok; y++) ok = free(c, y) && !(D.flags[y * Wt + c] & (K.Door | K.Ladder | K.NoDeco));
      if (ok) out.spans.push({ x0, x1, top: A.top, bot: Math.min(A.bot, B.bot) });
    }
    return out;
  }

  // One piece of the back wall in the biome's material, at (x, y) on the chunk, w x h; tone 0..1 is its
  // shade, u a hash of it, (wx, wy) its place in the world, row its row in the pattern.
  wallBlock(b, kind, x, y, w, h, tone, u, wx, wy, row) {
    const S = this.wallStyle, C = this.wallCols, seed = this.seed, R5 = C.ramp, ti = Math.min(4, Math.round(tone * 4));
    const F = (c, a, bb, cc, dd) => { b.fillStyle = c; b.fillRect(a, bb, cc, dd); };
    const H = (k) => hash2(wx, wy + k * 7, seed + 60 + k);
    const rivet = (rx, ry, top) => { F(C.rivet, rx, ry, 1, 1); F(top, rx + 1, ry, 1, 1); F(C.lo, rx, ry + 1, 2, 1); };
    const nail = (nx, ny) => { F(C.rivet, nx, ny, 1, 1); F(C.woodLo, nx, ny + 1, 1, 1); };
    switch (kind) {
      case 'block': case 'stone': {
        F(C.mortar, x, y, w, h); F(R5[ti], x + 1, y + 1, w - 1, h - 1);
        if (S.pattern === 'ashlar') {
          // dressed stone: a bevel all round and a tooled face
          F(C.hi, x + 1, y + 1, w - 2, 1); F(C.hi, x + 1, y + 1, 1, h - 2);
          if (tone > 0.4) F(C.hi2, x + 2, y + 1, Math.max(2, (w * 0.4) | 0), 1);
          F(C.lo, x + 2, y + h - 2, w - 2, 2); F(C.lo, x + w - 2, y + 2, 2, h - 3);
          for (let yy = y + 4; yy < y + h - 4; yy += 3) if (hash2(wx, yy, seed + 31) < 0.45) F(R5[Math.max(0, ti - 1)], x + 4 + ((hash2(wx, yy, seed + 32) * 8) | 0), yy, (w * (0.25 + hash2(wx, yy, seed + 33) * 0.35)) | 0, 1);
        } else if (kind === 'stone') {
          // a sewer stone: rounded off, wet along its foot
          for (const [a, c] of [[x + 1, y + 1], [x + w - 1, y + 1], [x + 1, y + h - 1], [x + w - 1, y + h - 1]]) F(C.mortar, a, c, 1, 1);
          F(C.hi, x + 2, y + 1, w - 3, 1); F(C.lo, x + 2, y + h - 1, w - 3, 1); F(C.lo, x + w - 1, y + 2, 1, h - 3);
          if (row === 0) {
            // just under a channel: slime run down from its lip
            F(C.slime, x + 1, y + 1, w - 1, 2);
            for (let k = 0; k < 3; k++) F(C.slime, x + 2 + ((H(k) * (w - 4)) | 0), y + 3, 1, 2 + ((H(k + 3) * (h - 5)) | 0));
          } else if (u < 0.22) { F(C.slime, x + 2, y + h - 3, w - 3, 2); F(C.slime, x + 3 + ((H(1) * (w - 6)) | 0), y + h - 5, 2, 2); }
        } else {
          if (hash2(wx, wy, seed + 29) < S.hiShare) { F(C.hi, x + 1, y + 1, w - 2, 1); if (tone > 0.5) F(C.hi2, x + 2, y + 1, Math.max(1, (w * 0.3) | 0), 1); }
          F(C.lo, x + 1, y + h - 1, w - 1, 1); F(C.lo, x + w - 1, y + 2, 1, h - 2);
        }
        // specks of wear
        for (let k = 0, n = 1 + ((u * 4) | 0); k < n; k++) {
          const px = x + 2 + ((hash2(wx, wy + k, seed + 21) * (w - 4)) | 0), py = y + 2 + ((hash2(wx + k, wy, seed + 22) * (h - 4)) | 0);
          F(k & 1 ? C.hi : C.lo, px, py, 1, 1);
        }
        // a chipped corner, a crack, a tuft of moss along the top
        const v = hash2(wx, wy, seed + 23);
        if (v < 0.14) { const right = v < 0.07; F(C.mortar, right ? x + w - 3 : x + 1, y + 1, 2, 2); F(C.mortar, right ? x + w - 2 : x + 1, y + 3, 1, 1); }
        else if (v > 0.93 && w > 10) {
          b.fillStyle = C.crack; let px = x + 3 + ((hash2(wx, wy, seed + 24) * (w - 6)) | 0);
          for (let py = y + 1; py < y + h - 1; py++) { b.fillRect(px, py, 1, 1); if (hash2(px, py, seed + 25) < 0.4) px += hash2(px, py, seed + 26) < 0.5 ? -1 : 1; }
        }
        if (S.moss && hash2(wx, wy, seed + 27) < S.moss) { const mw = 3 + ((hash2(wx, wy, seed + 28) * (w - 4)) | 0); F(C.moss, x + 1, y, mw, 2); F(C.moss, x + 2, y + 2, Math.max(1, mw - 3), 1); }
        break;
      }
      case 'band': {
        // a string course: a moulded band of long stones
        F(C.mortar, x, y, w, h); F(R5[3], x, y + 1, w, h - 3); F(C.hi2, x, y + 1, w, 1); F(C.hi, x, y + 2, w, 1); F(C.lo, x, y + h - 3, w, 1);
        F(R5[2], x, y + 5, w, 1);
        if (S.gilt) F(C.gilt, x, y + 4, w, 1);
        F(C.mortar, x, y + 1, 1, h - 2);
        break;
      }
      case 'channel': {
        // a channel along the sewer wall: a lipped stone ledge over a dark, wet recess
        F(C.inner, x, y, w, h);
        F(C.hi2, x, y, w, 1); F(C.hi, x, y + 1, w, 2); F(C.lo, x, y + 3, w, 1); F(C.mortar, x, y + 4, w, 2);
        F(C.lo, x, y + h - 1, w, 1); F(C.mortar, x, y, 1, 4);
        for (let k = 0; k < 6; k++) F(C.slime, x + 2 + ((H(k) * (w - 4)) | 0), y + 4, 1, 2 + ((H(k + 6) * 6) | 0));
        break;
      }
      case 'plate': {
        // a riveted iron plate, some pressed with a panel, rust running from a rivet; soot in the foundries
        const I = C.iron;
        F(C.mortar, x, y, w, h); F(I[ti], x + 1, y + 1, w - 2, h - 2);
        F(C.hi, x + 1, y + 1, w - 2, 1); F(I[Math.min(4, ti + 1)], x + 1, y + 2, 1, h - 3);
        F(C.lo, x + 1, y + h - 2, w - 2, 1); F(C.lo, x + w - 2, y + 2, 1, h - 3);
        if (u > 0.55 && w > 20 && h > 20) { const px = x + 7, py = y + 8, pw = w - 14, ph = h - 16; F(C.lo, px, py, pw, 1); F(C.lo, px, py, 1, ph); F(C.hi, px + 1, py + ph - 1, pw - 1, 1); F(C.hi, px + pw - 1, py + 1, 1, ph - 1); }
        for (let rx = x + 3; rx <= x + w - 5; rx += 8) { rivet(rx, y + 3, I[4]); rivet(rx, y + h - 5, I[4]); }
        if (H(1) < 0.4) { const rx = x + 3 + 8 * ((H(2) * Math.max(1, (w - 8) / 8)) | 0), len = 5 + ((H(3) * (h - 12)) | 0); F(C.rust, rx, y + h - 3 - len, 1, len); F(C.rust, rx + 1, y + h - 3 - len, 1, (len * 0.5) | 0); }
        if (S.slag && H(7) < 0.14 && w > 12) {
          // a slag seam along the plate's foot: a crust either side of the glowing core (its core pixels
          // are picked out after the bake for the glow, bakeBack)
          F(SLAG_CRUST, x, y + h - 4, w, 4);
          // the core runs hot in stretches, crusted over between them
          for (let k = x + 1; k < x + w - 1;) { const run = 3 + ((hash2(k, wy, seed + 147) * 12) | 0), e = Math.min(x + w - 1, k + run); if (hash2(k, wy, seed + 148) < 0.68) { F(SLAG_CORE, k, y + h - 3, e - k, 2); if (run > 8) F(SLAG_HOT, k + 2, y + h - 3, 2, 1); } k = e + 1; }
          if (H(9) < 0.3) { F(SLAG_CRUST, x + w - 4, y + 2, 4, h - 4); F(SLAG_CORE, x + w - 3, y + 5, 2, h - 12); }
        }
        if (S.slag && u < 0.32) { b.globalAlpha = 0.5; F(C.mortar, x + 1, y + 1, w - 2, (h * 0.35) | 0); b.globalAlpha = 0.25; F(C.mortar, x + 1, y + 1 + ((h * 0.35) | 0), w - 2, (h * 0.25) | 0); b.globalAlpha = 1; }
        if (H(4) < 0.2) { const dx = x + 5 + ((H(5) * (w - 12)) | 0), dy = y + 6 + ((H(6) * (h - 14)) | 0); F(C.lo, dx, dy, 3, 1); F(C.hi, dx, dy + 1, 3, 1); }
        break;
      }
      case 'board': {
        // a plank, its grain running up it, nailed at top and foot, a knot, now and then a butt joint
        const Wd = C.wood, dk = Wd[Math.max(0, ti - 1)];
        F(C.woodLo, x, y, w, h); F(Wd[ti], x + 1, y, w - 1, h);
        F(C.woodHi, x + 1, y, 1, h); F(dk, x + w - 1, y, 1, h); F(Wd[0], x + 1, y, w - 1, 2);
        for (let gx = x + 3; gx < x + w - 2; gx += 2 + ((hash2(gx, wy, seed + 36) * 3) | 0)) { const g0 = (hash2(gx, wy, seed + 37) * h) | 0, gl = 10 + ((hash2(gx, wy, seed + 38) * h * 0.6) | 0); F(dk, gx, y + g0, 1, Math.min(gl, h - g0)); }
        if (u < 0.25 && w > 7) { const kx = x + 2 + ((H(1) * (w - 6)) | 0), ky = y + 8 + ((H(2) * (h - 16)) | 0); F(Wd[Math.min(4, ti + 1)], kx - 1, ky - 1, 5, 1); F(C.woodLo, kx, ky, 3, 2); F(Wd[Math.min(4, ti + 1)], kx - 1, ky + 2, 5, 1); }
        if (H(3) < 0.45) { const jy = y + 20 + ((H(4) * (h - 40)) | 0); F(C.woodLo, x + 1, jy, w - 1, 1); F(C.woodHi, x + 1, jy + 1, w - 1, 1); nail(x + 3, jy - 4); nail(x + w - 4, jy + 3); }
        nail(x + 3, y + 4); nail(x + w - 4, y + h - 5);
        if (H(5) < 0.05) {
          // a board gone: the dark behind, splintered at both ends
          F(C.inner, x + 1, y + 6, w - 1, h - 12);
          for (let k = 1; k < w; k += 2) { F(Wd[ti], x + k, y + 6, 2, 1 + ((H(6 + k) * 5) | 0)); F(Wd[ti], x + k, y + h - 7 - ((H(16 + k) * 5) | 0), 2, 6); }
        }
        break;
      }
      case 'beam': {
        // a timber beam the planks are nailed to, pegged at each joint
        const Wd = C.wood;
        F(Wd[3], x, y, w, h); F(C.woodHi, x, y, w, 1); F(Wd[4], x, y + 1, w, 1); F(Wd[1], x, y + h - 3, w, 1); F(C.woodLo, x, y + h - 2, w, 2);
        for (let k = 0; k < 5; k++) F(Wd[2], x + ((H(k) * w) | 0), y + 3 + ((H(k + 5) * (h - 7)) | 0), 6 + ((H(k + 10) * 16) | 0), 1);
        F(C.woodLo, x, y, 1, h);
        for (const px of [x + 4, x + w - 6]) { F(C.woodLo, px, y + 5, 2, 2); F(C.woodHi, px, y + 5, 1, 1); }
        break;
      }
      case 'panel': {
        // carved wainscot: stiles and rails round a sunk field with a raised centre
        const Wd = C.wood;
        F(C.woodLo, x, y, w, h); F(Wd[3], x + 1, y + 1, w - 1, h - 1);
        F(C.woodHi, x + 1, y + 1, w - 2, 1); F(C.woodHi, x + 1, y + 1, 1, h - 2);
        const fx = x + 6, fy = y + 7, fw = w - 12, fh = h - 14;
        F(Wd[1], fx, fy, fw, fh); F(Wd[0], fx, fy, fw, 2); F(Wd[0], fx, fy, 2, fh); F(Wd[4], fx, fy + fh - 1, fw, 1); F(Wd[4], fx + fw - 1, fy, 1, fh);
        const rx = fx + 5, ry = fy + 6, rw = fw - 10, rh = fh - 12;
        if (rw > 4 && rh > 4) {
          F(Wd[ti > 2 ? 3 : 2], rx, ry, rw, rh); F(C.woodHi, rx, ry, rw, 1); F(C.woodHi, rx, ry, 1, rh); F(C.woodLo, rx, ry + rh - 1, rw, 1); F(C.woodLo, rx + rw - 1, ry, 1, rh);
          // a carved lozenge on some
          if (u < 0.3) { const mx = rx + (rw >> 1), my = ry + (rh >> 1); for (let k = 0; k < 5; k++) { F(Wd[1], mx - k, my - 5 + k, 1, 1); F(Wd[1], mx + k, my - 5 + k, 1, 1); F(C.woodHi, mx - k, my + 5 - k, 1, 1); F(C.woodHi, mx + k, my + 5 - k, 1, 1); } }
        }
        for (let k = 0; k < 3; k++) F(Wd[2], x + 2 + ((H(k) * 3) | 0), y + 4 + ((H(k + 3) * (h - 20)) | 0), 1, 8 + ((H(k + 6) * 10) | 0));
        break;
      }
      case 'rail': {
        // the moulded rail between panel rows, with a row of dentils
        const Wd = C.wood;
        F(Wd[3], x, y, w, h); F(C.woodHi, x, y, w, 1); F(Wd[4], x, y + 1, w, 1); F(Wd[1], x, y + h - 3, w, 2); F(C.woodLo, x, y + h - 1, w, 1);
        for (let dx = x + 2; dx < x + w - 2; dx += 5) { F(Wd[1], dx, y + 3, 2, 2); F(Wd[4], dx, y + 5, 2, 1); }
        if (S.gilt) F(C.gilt, x, y + 2, w, 1);
        break;
      }
      case 'plaster': {
        // half-timbering: a square of plaster in its timber frame, stained, cracked, fallen to the brick in
        // places, every other square braced corner to corner
        const P = C.plaster, Wd = C.wood;
        F(P[tone > 0.62 ? 1 : 0], x, y, w, h);
        for (let k = 0; k < 7; k++) F(P[H(k) < 0.5 ? 0 : (tone > 0.5 ? 2 : 1)], x + 7 + ((H(k + 7) * (w - 18)) | 0), y + 7 + ((H(k + 14) * (h - 14)) | 0), 3 + ((H(k + 21) * 9) | 0), 2 + ((H(k + 28) * 3) | 0));
        if (u < 0.45) { b.globalAlpha = 0.3; F(C.mortar, x + 9 + ((H(35) * (w - 24)) | 0), y + 7, 3 + ((H(36) * 6) | 0), 8 + ((H(37) * 30) | 0)); b.globalAlpha = 1; }
        if (H(38) < 0.5) { b.fillStyle = mixHex(P[0], C.mortar, 0.6); let px = x + 12 + ((H(39) * (w - 24)) | 0); for (let py = y + 8; py < y + 8 + 10 + H(40) * 20; py++) { b.fillRect(px, py, 1, 1); if (hash2(px, py, seed + 41) < 0.45) px += hash2(px, py, seed + 42) < 0.5 ? -1 : 1; } }
        if (H(43) < 0.12) this.brickPatch(b, x + 10 + ((H(44) * (w - 34)) | 0), y + 10 + ((H(45) * (h - 30)) | 0), 16 + ((H(46) * 10) | 0), 12 + ((H(47) * 8) | 0), wx);
        const timber = (a, c, tw, th) => { F(C.woodLo, a, c, tw, th); F(Wd[1], a + 1, c + 1, tw - 2, th - 2); F(Wd[2], a + 1, c + 1, tw > th ? tw - 2 : 1, tw > th ? 1 : th - 2); };
        const flip = ((Math.floor(wx / w) + Math.floor(wy / h)) & 1) === 1;
        if (((Math.floor(wx / w) * 3 + Math.floor(wy / h)) % 2) === 0) this.bar(b, flip ? x + w : x + 7, y + h, flip ? x + 7 : x + w, y + 7, 6, Wd[1], Wd[2], C.woodLo);
        timber(x, y, 7, h); timber(x, y, w, 7);
        F(C.woodLo, x + 7, y + 7, w - 7, 1);
        for (const [a, c] of [[x + 2, y + 2], [x + 2, y + h - 4]]) { F(C.rivet, a + 1, c, 1, 1); }
        break;
      }
      case 'granite': {
        // rough granite, pitched faced: a 2 px joint, the face bulging (lighter high and left, a shadow low
        // and right), the arrises knocked off, a broken lit top edge and the stone's crystals as light and
        // dark flecks; rust run down from the iron band over it
        const bx = x + 1, by = y + 1, bw = w - 2, bh = h - 2, up = R5[Math.min(4, ti + 1)];
        F(C.mortar, x, y, w, h); F(R5[ti], bx, by, bw, bh);
        F(up, bx + 2, by + 2, bw - 7, bh - 8); F(R5[Math.min(4, ti + 2)], bx + 3, by + 2, (bw * 0.35) | 0, 2);
        F(C.lo, bx + 1, by + bh - 3, bw - 1, 3); F(C.lo, bx + bw - 3, by + 2, 3, bh - 2); F(R5[0], bx + 2, by + bh - 1, bw - 2, 1);
        for (let k = bx + 1; k < bx + bw - 3;) { const run = 3 + ((hash2(k, wy, seed + 140) * 10) | 0); if (hash2(k, wy, seed + 141) < 0.72) F(C.hi, k, by, Math.min(run, bx + bw - 3 - k), 1); k += run + 1; }
        F(C.hi, bx, by + 1, 1, (bh * 0.6) | 0);
        for (let q = 0; q < 4; q++) if (H(10 + q) < 0.55) { const cx2 = q & 1 ? bx + bw - 3 : bx, cy2 = q & 2 ? by + bh - 3 : by; F(C.mortar, cx2, cy2, 3, 2); F(C.mortar, q & 1 ? cx2 + 1 : cx2, q & 2 ? cy2 - 1 : cy2 + 2, 2, 1); }
        for (let k = 0, nf = (bw * bh / 22) | 0; k < nf; k++) {
          const fx = bx + 2 + ((hash2(wx + k, wy, seed + 142) * (bw - 5)) | 0), fy = by + 2 + ((hash2(wx, wy + k, seed + 143) * (bh - 5)) | 0), v = hash2(fx, fy, seed + 144);
          F(v < 0.4 ? C.mortar : v < 0.7 ? R5[Math.max(0, ti - 1)] : v < 0.93 ? C.hi : C.hi2, fx, fy, 1, 1);
        }
        if (H(15) < 0.18 && bw > 20) { b.fillStyle = C.mortar; let px = bx + 6 + ((H(16) * (bw - 12)) | 0); for (let py = by + 1; py < by + bh - 1; py++) { b.fillRect(px, py, 1, 1); if (hash2(px, py, seed + 145) < 0.45) px += hash2(px, py, seed + 146) < 0.5 ? -1 : 1; } }
        if (row === 0 && H(17) < 0.45) { const rx = bx + 4 + ((H(18) * (bw - 8)) | 0), len = 4 + ((H(19) * (bh - 4)) | 0); F(C.rust, rx, by, 2, len); F(C.rust, rx + 2, by, 1, (len * 0.4) | 0); }
        break;
      }
      case 'strap': {
        // the iron band across the granite: a riveted flat bar, butt-jointed, lit on its top, a shadow under it
        const I = C.iron;
        F(C.inner, x, y, w, h); F(I[3], x, y + 1, w, h - 3); F(C.hi2, x, y + 1, w, 1); F(I[4], x, y + 2, w, 1); F(C.lo, x, y + h - 3, w, 1);
        F(C.lo, x, y + 1, 1, h - 3); F(I[4], x + 1, y + 1, 1, h - 3);
        for (let rx = x + 5; rx < x + w - 3; rx += 12) rivet(rx, y + 3, I[4]);
        if (H(20) < 0.5) { const rx = x + 8 + ((H(21) * (w - 16)) | 0); F(C.rust, rx, y + 4, 3, 2); }
        break;
      }
      case 'flemish': {
        // Flemish bond: a stretcher and a header in each slot, the headers' burnt ends darker, in a pale
        // sandy joint; each brick lit along its top, shadowed at its foot, a fire-flash or a spall on some
        const tone2 = Math.max(0, ti - 2), hd = mixHex(R5[tone2], C.inner, 0.3), st = R5[Math.max(2, ti)];
        F(C.mortar, x, y, w, h);
        const brick = (bx, bw2, col, k) => {
          F(col, bx, y + 1, bw2, h - 1);
          if (H(30 + k) < 0.7) F(col === hd ? R5[Math.min(4, tone2 + 1)] : C.hi, bx, y + 1, bw2 - 1, 1);
          F(R5[0], bx, y + h - 1, bw2, 1); F(R5[Math.max(0, ti - 1)], bx + bw2 - 1, y + 2, 1, h - 3);
          if (H(32 + k) < 0.25) F(C.lo, bx + 2 + ((H(34 + k) * (bw2 - 6)) | 0), y + 3 + ((H(36 + k) * 4) | 0), 3, 2);
          if (H(38 + k) < 0.3) F(C.hi2, bx + 2 + ((H(40 + k) * (bw2 - 4)) | 0), y + 4, 1, 1);
        };
        brick(x + 1, 23, st, 0); brick(x + 25, w - 25, hd, 1);
        break;
      }
      case 'wet': {
        // wet dressed stone: a bevel, a sheen line just under the top where the film of water catches the
        // light, drip streaks run down from the joint (heavier under the sill), weed along the foot
        F(C.mortar, x, y, w, h); F(R5[ti], x + 1, y + 1, w - 1, h - 1);
        F(C.hi, x + 1, y + 1, w - 2, 1); F(C.lo, x + 1, y + h - 2, w - 1, 2); F(C.lo, x + w - 2, y + 2, 1, h - 3);
        for (let k = x + 2; k < x + w - 3;) { const run = 4 + ((hash2(k, wy, seed + 150) * 14) | 0); if (hash2(k, wy, seed + 151) < 0.6) F(C.wet, k, y + 3, Math.min(run, x + w - 3 - k), 1); k += run + 2; }
        const nd = row === 0 ? 5 : 2 + ((u * 2) | 0), dk = R5[Math.max(0, ti - 2)];
        for (let k = 0; k < nd; k++) {
          const dx = x + 3 + ((H(50 + k) * (w - 6)) | 0), len = 5 + ((H(60 + k) * (h - 8)) | 0);
          F(dk, dx, y + 1, 1, len); F(R5[Math.max(0, ti - 1)], dx + 1, y + 1, 1, (len * 0.55) | 0); F(C.wet, dx, y + 1 + len, 1, 1);
        }
        if (row === 1 && u < 0.5) { F(C.slime, x + 1, y + h - 4, w - 1, 2); for (let k = 0; k < 3; k++) F(C.slime, x + 2 + ((H(70 + k) * (w - 4)) | 0), y + h - 6, 2, 2); }
        break;
      }
      case 'sill': {
        // a projecting sill that sheds the water: a lit wet top, its front face, a drip groove, the dark
        // under it, a drop hanging here and there
        F(C.inner, x, y, w, h); F(R5[4], x, y, w, h - 4); F(C.wet, x, y, w, 1); F(C.hi2, x, y + 1, w, 1); F(C.hi, x, y + 2, w, 1);
        F(R5[2], x, y + h - 6, w, 1); F(C.lo, x, y + h - 5, w, 1); F(C.mortar, x, y, 1, h - 4);
        for (let k = 0; k < 4; k++) if (H(80 + k) < 0.6) { const dx = x + 4 + ((H(84 + k) * (w - 8)) | 0); F(C.wet, dx, y + h - 4, 1, 1 + ((H(88 + k) * 3) | 0)); }
        break;
      }
      case 'weather': {
        // weathered ramparts: the softer beds eaten back (a groove across some blocks), the arrises rounded,
        // lichen in spots, and the birds' lime streaked pale down the faces under the ledges they sit on
        F(C.mortar, x, y, w, h); F(R5[ti], x + 1, y + 1, w - 1, h - 1);
        for (const [a, c] of [[x + 1, y + 1], [x + w - 1, y + 1], [x + 1, y + h - 1], [x + w - 1, y + h - 1]]) F(C.mortar, a, c, 1, 1);
        F(C.hi, x + 2, y + 1, w - 4, 1); if (tone > 0.45) F(C.hi2, x + 3, y + 1, (w * 0.35) | 0, 1);
        F(C.lo, x + 2, y + h - 1, w - 3, 1); F(C.lo, x + w - 1, y + 2, 1, h - 3);
        if (H(90) < 0.4 && h > 12) { const gy = y + 4 + ((H(91) * (h - 9)) | 0); F(R5[Math.max(0, ti - 2)], x + 2, gy, w - 4, 1); F(C.hi, x + 2, gy + 1, w - 4, 1); }
        for (let k = 0, n = 2 + ((u * 3) | 0); k < n; k++) { const px = x + 2 + ((hash2(wx + k, wy, seed + 152) * (w - 4)) | 0), py = y + 2 + ((hash2(wx, wy + k, seed + 153) * (h - 4)) | 0); F(k & 1 ? C.lo : C.hi, px, py, 1, 1); }
        if (H(92) < 0.18) { const lx = x + 3 + ((H(93) * (w - 8)) | 0), ly = y + 2 + ((H(94) * (h - 6)) | 0); F(C.moss, lx, ly, 3, 2); F(C.moss, lx + 1, ly + 2, 2, 1); }
        if (u < 0.3) {
          const gu = C.guano, gx = x + 3 + ((H(95) * (w - 8)) | 0);
          F(gu, gx - 1, y + 1, 4, 1);
          for (let k = 0; k < 3; k++) { const sx = gx + k - 1 + ((H(96 + k) * 2) | 0), len = 3 + ((H(99 + k) * (h - 3)) | 0); F(gu, sx, y + 1, 1, len); }
        }
        break;
      }
      case 'flint': {
        // a knapped flint set in lime: the pale joint round it, the nodule dark and glassy, its knocked-off
        // corners, a pale crust of cortex along one edge of some and a glint on the split face
        F(C.mortar, x, y, w, h);
        const fw = w - 2 - ((H(1) * 3) | 0), fh = h - 2 - ((H(2) * 3) | 0), fx = x + 1 + ((H(3) * (w - 1 - fw)) | 0), fy = y + 1 + ((H(4) * (h - 1 - fh)) | 0);
        const body = R5[ti < 2 ? 0 : ti < 4 ? 1 : 2];
        F(body, fx, fy, fw, fh);
        for (let q = 0; q < 4; q++) if (H(5 + q) < 0.6) F(C.mortar, q & 1 ? fx + fw - 1 : fx, q & 2 ? fy + fh - 1 : fy, 1, 1);
        if (u < 0.45) F(C.hi, fx + 1, fy, fw - 2, 1); else if (u > 0.8) F(C.hi, fx, fy + 1, 1, fh - 2);
        F(C.hi2, fx + 1 + ((H(9) * Math.max(1, fw - 3)) | 0), fy + 1 + ((H(10) * Math.max(1, fh - 3)) | 0), 1, 1);
        F(R5[0], fx + 1, fy + fh - 1, fw - 1, 1);
        break;
      }
      case 'lacing': {
        // a course of thin brick laced through the flint, in a warmer tone
        F(C.mortar, x, y, w, h); F(C.lace[ti > 2 ? 1 : 0], x + 1, y + 1, w - 1, h - 1); F(C.lace[2], x + 1, y + 1, w - 2, 1); F(R5[0], x + 1, y + h - 1, w - 1, 1);
        break;
      }
      case 'bay': {
        // a bay of the bell frame: a post on its left, a rail along its top, upright boards between (set
        // back, in shadow under the rail), a brace corner to corner in every other bay, an iron strap where
        // post meets rail
        const Wd = C.wood, I = C.iron, P = 11, iy = y + P, ih = h - P;
        F(C.woodLo, x, y, w, h);
        for (let px = x + P, k = 0; px < x + w; px += 9, k++) {
          const bw2 = Math.min(8, x + w - px), col = Wd[1 + ((hash2(px, wy, seed + 160) * 2.2) | 0)];
          F(col, px, iy, bw2, ih); F(Wd[3], px, iy, 1, ih);
          for (let g = 0; g < 2; g++) { const gx = px + 2 + ((hash2(px, wy + g, seed + 161) * Math.max(1, bw2 - 3)) | 0), g0 = iy + ((hash2(px, g, seed + 162) * ih * 0.5) | 0); F(Wd[0], gx, g0, 1, 8 + ((hash2(px, g, seed + 163) * ih * 0.5) | 0)); }
          nail(px + 3, iy + 4); nail(px + 3, y + h - 4);
        }
        b.globalAlpha = 0.5; F(C.woodLo, x + P, iy, w - P, 5); b.globalAlpha = 1;
        if (((Math.floor(wx / w) + Math.floor(wy / h)) & 1) === 0) this.bar(b, x + P, y + h - 1, x + w - 8, iy, 8, Wd[3], C.woodHi, C.woodLo);
        else this.bar(b, x + w - 8, y + h - 1, x + P, iy, 8, Wd[3], C.woodHi, C.woodLo);
        const timber = (a, c, tw, th) => {
          F(C.woodLo, a, c, tw, th); F(Wd[3], a + 1, c + 1, tw - 2, th - 2); F(C.woodHi, a + 1, c + 1, tw > th ? tw - 2 : 1, tw > th ? 1 : th - 2); F(Wd[4], a + 2, c + 2, tw > th ? tw - 4 : 1, tw > th ? 1 : th - 4);
          for (let k = 0; k < 3; k++) { const along = hash2(a + k, c, seed + 164); if (tw > th) F(Wd[1], a + ((along * tw * 0.8) | 0), c + 3 + k * 2, 6 + ((hash2(a, c + k, seed + 165) * 14) | 0), 1); else F(Wd[1], a + 3 + k * 2, c + ((along * th * 0.8) | 0), 1, 6 + ((hash2(a, c + k, seed + 165) * 14) | 0)); }
        };
        timber(x, y, P, h); timber(x, y, w, P);
        F(I[2], x - 2, y + 2, 18, 6); F(I[2], x + 2, y - 2, 6, 18); F(C.hi, x - 2, y + 2, 18, 1); F(C.rivet, x + 4, y + 4, 1, 1); F(C.rivet, x + 12, y + 4, 1, 1); F(C.rivet, x + 4, y + 12, 1, 1);
        break;
      }
      case 'lime': {
        // limewash over rubble: a pale soft field in a few washes, a tide-mark of damp and grime rising
        // from the dado, hairline cracks, here and there fallen away to the stones beneath
        const P = C.lime;
        F(P[1], x, y, w, h);
        for (let k = 0; k < 9; k++) F(P[H(k) < 0.45 ? 0 : 2], x + ((H(k + 9) * (w - 10)) | 0), y + ((H(k + 18) * (h - 6)) | 0), 6 + ((H(k + 27) * 22) | 0), 2 + ((H(k + 36) * 5) | 0));
        b.globalAlpha = 0.45; F(C.mortar, x, y + h - 10, w, 10); b.globalAlpha = 0.25; F(C.mortar, x, y + h - 18, w, 8); b.globalAlpha = 1;
        for (let k = 0; k < 5; k++) { const sx = x + ((H(45 + k) * w) | 0); b.globalAlpha = 0.35; F(C.mortar, sx, y + h - 18 - ((H(50 + k) * 16) | 0), 1 + ((H(55 + k) * 3) | 0), 18); b.globalAlpha = 1; }
        if (H(60) < 0.6) { b.fillStyle = C.lo; let px = x + 10 + ((H(61) * (w - 20)) | 0); for (let py = y + 4 + ((H(62) * 10) | 0), e = py + 14 + H(63) * 30; py < e; py++) { b.fillRect(px, py, 1, 1); if (hash2(px, py, seed + 170) < 0.45) px += hash2(px, py, seed + 171) < 0.5 ? -1 : 1; } }
        if (H(64) < 0.3) this.brickPatch(b, x + 10 + ((H(65) * (w - 40)) | 0), y + 8 + ((H(66) * (h - 30)) | 0), 20 + ((H(67) * 14) | 0), 14 + ((H(68) * 8) | 0), wx);
        break;
      }
      default: break;
    }
  }

  // A thick straight bar in pixels: a lit top or left edge, a shadowed bottom or right one.
  bar(b, x0, y0, x1, y1, th, body, hi, lo) {
    const dx = x1 - x0, dy = y1 - y0, n = Math.max(1, Math.round(Math.max(Math.abs(dx), Math.abs(dy)))), horiz = Math.abs(dx) >= Math.abs(dy);
    for (let s = 0; s <= n; s++) {
      const x = Math.round(x0 + dx * s / n), y = Math.round(y0 + dy * s / n);
      if (horiz) { b.fillStyle = body; b.fillRect(x, y, 1, th); if (hi) { b.fillStyle = hi; b.fillRect(x, y, 1, 1); } if (lo) { b.fillStyle = lo; b.fillRect(x, y + th - 1, 1, 1); } }
      else { b.fillStyle = body; b.fillRect(x, y, th, 1); if (hi) { b.fillStyle = hi; b.fillRect(x, y, 1, 1); } if (lo) { b.fillStyle = lo; b.fillRect(x + th - 1, y, 1, 1); } }
    }
  }
  // A rough patch of small bricks where a skin of plaster or a facing stone has come away.
  brickPatch(b, x, y, w, h, seed) {
    const C = this.wallCols, cx = x + w / 2, cy = y + h / 2, pat = this.wallStyle.pattern, lift = !pat || pat === 'brick' ? 1 : 2;
    const tones = pat === 'halftimber' ? [2, 3, 4].map((i) => mixHex(C.ramp[i], ['#5a2818', '#6e3420', '#824028'][i - 2], 0.4)) : [lift, lift + 1, lift + 2].map((i) => C.ramp[Math.min(4, i)]);
    for (let r = 0, yy = y; yy < y + h; yy += 5, r++) {
      const dy = (yy + 2.5 - cy) / (h / 2), hw = (w / 2) * Math.sqrt(Math.max(0, 1 - dy * dy)) * (0.8 + hash2(r, seed, 71) * 0.35);
      if (hw < 3) continue;
      const l = Math.round(cx - hw), rr = Math.round(cx + hw);
      b.fillStyle = C.mortar; b.fillRect(l, yy, rr - l, 5);
      for (let bx = l - ((r & 1) * 4); bx < rr; bx += 9) {
        const a = Math.max(l + 1, bx + 1), e = Math.min(rr - 1, bx + 8);
        if (e <= a) continue;
        b.fillStyle = tones[(hash2(bx, yy, seed + 72) * 2.99) | 0]; b.fillRect(a, yy + 1, e - a, 4);
      }
      if (r === 0) { b.fillStyle = C.inner; b.fillRect(l, yy, rr - l, 1); }
    }
    b.fillStyle = C.hi; b.fillRect(Math.round(cx - w * 0.3), y + h - 1, Math.round(w * 0.6), 1);
  }

  // A breaker, floor to ceiling (a bookcase stands only on the floor). p: its world box from planBreakers.
  wallBreaker(b, p, ox, oy) {
    const S = this.wallStyle, C = this.wallCols, R5 = C.ramp, I = C.iron, Wd = C.wood, seed = this.seed;
    const F = (c, a, bb, cc, dd) => { b.fillStyle = c; b.fillRect(a, bb, cc, dd); };
    const x = p.x - ox, w = p.w, top = p.top - oy - (p.ceil ? 12 : 0), bot = p.bot - oy, H = bot - top;
    const hh = (k) => hash2(p.x, p.top + k * 13, seed + 80 + k);
    switch (S.breaker) {
      case 'buttress': {
        // a stone buttress: coursed blocks, a lit front, a side face in shadow, stepped back halfway up
        const set = bot - Math.round((p.bot - p.top) * 0.55);
        for (let y = bot - 10, r = 0; y > top - 12; y -= 12, r++) {
          const yy = Math.max(top, y - 12), ch = y - yy, fw = yy + ch <= set ? w - 8 : w;
          if (ch <= 0) break;
          F(C.mortar, x, yy, fw, ch);
          F(R5[hash2(p.x, r, seed + 50) < 0.5 ? 4 : 3], x + 1, yy + 1, fw - 8, ch - 1);
          F(C.lo, x + fw - 7, yy + 1, 6, ch - 1); F(R5[1], x + fw - 2, yy + 1, 1, ch - 1);
          F(C.hi, x + 1, yy + 1, fw - 9, 1); F(C.hi2, x + 1, yy + 1, 1, ch - 1);
          if (r & 1) F(C.mortar, x + (((fw - 8) * 0.45) | 0), yy, 1, ch);
          if (hash2(p.x, r, seed + 51) < 0.3) F(C.lo, x + 4 + ((hash2(p.x, r, seed + 52) * (fw - 16)) | 0), yy + 3, 2, 1);
        }
        // the weathered slope where it steps back
        for (let k = 0; k < 6; k++) F(k < 1 ? C.hi2 : k < 3 ? C.hi : R5[4], x + w - 8, set - 6 + k, Math.round((k + 1) * 8 / 6), 1);
        F(C.mortar, x - 4, bot - 10, w + 8, 12); F(R5[4], x - 3, bot - 9, w + 6, 11); F(C.hi, x - 3, bot - 9, w + 6, 1); F(C.lo, x + w - 3, bot - 8, 6, 10);
        break;
      }
      case 'column': {
        // a fluted column on a moulded base under a capital, shaded round
        const sh = [C.lo, R5[2], R5[3], R5[4], C.hi], s0 = top + 14, s1 = bot - 12;
        for (let k = 0; k < w; k++) {
          const t = (k + 0.5) / w, v = Math.cos((t - 0.32) * Math.PI * 0.95), idx = Math.max(0, Math.min(4, Math.round((v + 0.5) / 1.5 * 4)));
          const fl = (k % 5) === 4 && k > 1 && k < w - 2;
          F(fl ? sh[Math.max(0, idx - 1)] : sh[idx], x + k, s0, 1, s1 - s0);
        }
        F(C.mortar, x - 1, s0, 1, s1 - s0); F(C.mortar, x + w, s0, 1, s1 - s0);
        for (let y = s0 + 30 + ((hh(1) * 12) | 0); y < s1 - 8; y += 34 + ((hash2(p.x, y, seed + 53) * 10) | 0)) { F(C.mortar, x, y, w, 1); F(C.hi, x + 2, y + 1, (w * 0.4) | 0, 1); }
        // capital: abacus against the ceiling, echinus, necking
        F(C.mortar, x - 7, top - 10, w + 14, 17); F(R5[4], x - 6, top - 10, w + 12, 16); F(C.lo, x - 6, top + 5, w + 12, 1);
        F(C.mortar, x - 4, top + 6, w + 8, 7); F(R5[4], x - 3, top + 6, w + 6, 6); F(C.hi, x - 3, top + 6, w + 6, 1); F(C.lo, x - 3, top + 11, w + 6, 1);
        F(C.mortar, x, top + 12, w, 2);
        if (S.gilt) { F(C.gilt, x - 6, top + 2, w + 12, 1); F(C.gilt, x, top + 13, w, 1); F(C.gilt, x - 3, bot - 11, w + 6, 1); }
        // base: torus on a plinth
        F(C.mortar, x - 4, bot - 13, w + 8, 6); F(R5[4], x - 3, bot - 12, w + 6, 5); F(C.hi, x - 3, bot - 12, w + 6, 1); F(C.lo, x - 3, bot - 8, w + 6, 1);
        F(C.mortar, x - 7, bot - 7, w + 14, 11); F(R5[3], x - 6, bot - 6, w + 12, 10); F(C.hi, x - 6, bot - 6, w + 12, 1); F(C.lo, x + w, bot - 5, 6, 9);
        break;
      }
      case 'girder': {
        // an iron I-beam: flanges lit and riveted, the web set back, stiffeners every few cells, a shoe
        F(C.mortar, x - 1, top - 10, w + 2, H + 14); F(mixHex(I[0], C.mortar, 0.5), x + 6, top - 10, w - 12, H + 14); F(C.mortar, x + 6, top - 10, 2, H + 14);
        for (const fx of [x, x + w - 6]) {
          F(I[4], fx, top - 10, 6, H + 14); F(C.hi2, fx, top - 10, 1, H + 14); F(C.hi, fx + 1, top - 10, 1, H + 14); F(C.lo, fx + 5, top - 10, 1, H + 14);
          for (let y = top - 6; y < bot; y += 9) { F(C.rivet, fx + 2, y, 1, 1); F(I[4], fx + 3, y, 1, 1); F(C.lo, fx + 2, y + 1, 2, 1); }
        }
        for (let y = top + 3 * T; y < bot - 2 * T; y += 3 * T) { F(I[3], x + 6, y, w - 12, 3); F(C.hi, x + 6, y, w - 12, 1); F(C.lo, x + 6, y + 3, w - 12, 1); }
        if (hh(2) < 0.6) { const rx = x + 2 + (hh(3) < 0.5 ? 0 : w - 6), y0 = top + ((hh(4) * H * 0.6) | 0); F(C.rust, rx, y0, 1, 14 + ((hh(5) * 30) | 0)); }
        F(C.mortar, x - 7, bot - 9, w + 14, 13); F(I[2], x - 6, bot - 8, w + 12, 12); F(C.hi, x - 6, bot - 8, w + 12, 1);
        for (let rx = x - 3; rx < x + w + 4; rx += 7) { F(C.rivet, rx, bot - 5, 1, 1); F(C.lo, rx, bot - 4, 2, 1); }
        if (p.ceil) { F(C.mortar, x - 7, top + 4, w + 14, 9); F(I[2], x - 6, top + 4, w + 12, 8); F(C.lo, x - 6, top + 11, w + 12, 1); }
        break;
      }
      case 'post': {
        // a squared timber post with iron bands, knee braces up into the ceiling beam, on a stone pad
        F(C.woodLo, x - 1, top - 10, w + 2, H + 14); F(Wd[2], x, top - 10, w, H + 14); F(C.woodHi, x, top - 10, 2, H + 14); F(Wd[0], x + w - 4, top - 10, 4, H + 14);
        for (let k = 0; k < 6; k++) { const gx = x + 3 + ((hh(k) * (w - 8)) | 0), g0 = top + ((hh(k + 6) * H) | 0); F(Wd[1], gx, g0, 1, Math.min(bot - g0, 14 + ((hh(k + 12) * 40) | 0))); }
        for (let y = bot - 2 * T; y > top + T; y -= 3 * T) { F(I[2], x - 1, y, w + 2, 4); F(C.hi, x - 1, y, w + 2, 1); F(C.rivet, x + 3, y + 2, 1, 1); F(C.rivet, x + w - 4, y + 2, 1, 1); }
        if (p.ceil) {
          const by = p.top - oy;
          this.bar(b, x + w, by + 34, x + w + 34, by, 6, Wd[2], C.woodHi, C.woodLo);
          this.bar(b, x - 1, by + 34, x - 35, by, 6, Wd[2], C.woodHi, C.woodLo);
          F(C.woodLo, x - 40, by - 2, w + 80, 9); F(Wd[3], x - 40, by - 2, w + 80, 7); F(C.woodHi, x - 40, by + 4, w + 80, 1);
        }
        F(C.mortar, x - 5, bot - 7, w + 10, 11); F(R5[4], x - 4, bot - 6, w + 8, 10); F(C.hi, x - 4, bot - 6, w + 8, 1);
        break;
      }
      case 'bookcase': {
        // a bookcase on the floor: cornice, shelves, rows of books in muted bindings, a gap or a leaning one
        const tall = p.bot - p.top <= 7 * T ? H : Math.min(H, 5 * T), y0 = bot - tall;
        F(C.woodLo, x - 4, y0 - 1, w + 8, tall + 5);
        F(mixHex(Wd[0], C.inner, 0.4), x + 5, y0 + 8, w - 10, tall - 8);
        let sy = y0 + 8, n = 0;
        while (sy + 20 < bot - 4) {
          const s1 = sy + 20;
          for (let bx = x + 6; bx < x + w - 7;) {
            const k = hash2(bx, s1, seed + 90 + n);
            if (k < 0.07) { bx += 5; continue; }
            const bw = 3 + ((hash2(bx, s1, seed + 91) * 4) | 0), bh = 11 + ((hash2(bx, s1, seed + 92) * 8) | 0), col = C.books[(hash2(bx, s1, seed + 93) * C.books.length) | 0];
            const ww = Math.min(bw, x + w - 7 - bx);
            F(col, bx, s1 - bh, ww, bh); F(mixHex(col, '#ffffff', 0.18), bx, s1 - bh, ww, 1); F(mixHex(col, '#000000', 0.35), bx, s1 - bh + 3, ww, 1); F(mixHex(col, '#000000', 0.25), bx + ww - 1, s1 - bh, 1, bh);
            if (k > 0.9) F(C.gilt, bx, s1 - bh + 6, ww, 1);
            bx += ww + (k < 0.3 ? 1 : 0);
          }
          F(Wd[3], x + 5, s1, w - 10, 3); F(C.woodHi, x + 5, s1, w - 10, 1); F(C.woodLo, x + 5, s1 + 3, w - 10, 1);
          sy = s1 + 3; n++;
        }
        for (const sx of [x, x + w - 5]) { F(Wd[3], sx, y0, 5, tall + 4); F(sx === x ? C.woodHi : C.woodLo, sx === x ? sx : sx + 4, y0, 1, tall + 4); }
        F(Wd[3], x - 3, y0, w + 6, 8); F(C.woodHi, x - 3, y0, w + 6, 1); F(Wd[4], x - 3, y0 + 1, w + 6, 1); F(C.woodLo, x - 3, y0 + 7, w + 6, 1);
        F(Wd[2], x - 2, bot - 4, w + 4, 8); F(C.woodHi, x - 2, bot - 4, w + 4, 1);
        break;
      }
      case 'cell': {
        // a cell let into the gaol wall: a dressed granite surround and lintel, the dark behind with its
        // back wall faint in it, iron bars leaded into sill and lintel, two cross bands, straw on its floor
        const I = C.iron, tall = Math.min(H, 4 * T + 8), y0 = bot - tall;
        const ix = x + 8, iw = w - 16, iy = y0 + 11, ih = bot - 6 - iy;
        F(C.mortar, x - 2, y0 - 2, w + 4, tall + 2);
        F(C.inner, ix, iy, iw, ih);
        b.globalAlpha = 0.4; for (let yy = iy + 10; yy < iy + ih; yy += 12) { F(R5[1], ix, yy, iw, 1); for (let xx = ix + ((yy / 12 & 1) ? 6 : 18); xx < ix + iw; xx += 24) F(R5[1], xx, yy - 11, 1, 11); } b.globalAlpha = 1;
        for (let k = 0; k < 14; k++) F(k & 1 ? C.wood[3] : C.wood[2], ix + ((hh(k) * (iw - 6)) | 0), bot - 7 - ((hh(k + 14) * 3) | 0), 3 + ((hh(k + 28) * 6) | 0), 1);
        for (let yy = iy, r = 0; yy < bot - 6; yy += 14, r++) for (const sx of [x - 1, x + w - 8]) {
          const hgt = Math.min(13, bot - 6 - yy);
          F(R5[(r + (sx > x ? 1 : 0)) & 1 ? 4 : 3], sx, yy + 1, 9, hgt); F(C.hi, sx, yy + 1, 9, 1); F(C.hi2, sx, yy + 1, 1, hgt); F(C.lo, sx + 8, yy + 2, 1, hgt - 1);
        }
        F(R5[4], x - 2, y0 - 1, w + 4, 11); F(C.hi2, x - 2, y0 - 1, w + 4, 1); F(C.hi, x - 2, y0, w + 4, 1); F(C.lo, x - 2, y0 + 9, w + 4, 2);
        F(C.mortar, x + ((w / 3) | 0), y0 - 1, 1, 10); F(C.mortar, x + ((w * 2 / 3) | 0), y0 - 1, 1, 10);
        for (let bx = ix + 3; bx < ix + iw - 1; bx += 6) { F(I[1], bx, iy, 2, ih); F(I[4], bx, iy, 1, ih); F(C.rust, bx + 1, iy + ih - 6, 1, 6); }
        for (const by of [iy + 9, iy + ih - 20]) { F(I[2], ix, by, iw, 3); F(C.hi, ix, by, iw, 1); F(C.lo, ix, by + 3, iw, 1); for (let bx = ix + 3; bx < ix + iw - 1; bx += 6) F(C.rivet, bx, by + 1, 1, 1); }
        F(I[3], ix + iw - 4, iy + ((ih / 2) | 0) - 4, 5, 9); F(C.rivet, ix + iw - 2, iy + ((ih / 2) | 0), 1, 1);
        F(C.mortar, x - 4, bot - 7, w + 8, 8); F(R5[4], x - 3, bot - 6, w + 6, 7); F(C.hi2, x - 3, bot - 6, w + 6, 1); F(C.lo, x - 3, bot - 1, w + 6, 1);
        break;
      }
      case 'mould': {
        // a bell-mould niche: an arched recess in the brick, its ring of rubbed bricks, and in it the clay
        // cope of a bell, banded with iron, standing on a brick plinth
        const tall = Math.min(H, 4 * T + 12), y0 = bot - tall, cx = x + w / 2, r = w / 2 - 6, ys = y0 + r + 6;
        const hw = (y, rr) => (y < ys ? Math.sqrt(Math.max(0, rr * rr - (ys - y) * (ys - y))) : rr);
        for (let y = Math.ceil(ys - r - 6); y < bot; y++) {
          const wo = hw(y, r + 6); if (wo <= 0) continue;
          F(C.mortar, Math.round(cx - wo), y, Math.round(wo * 2), 1);
        }
        for (let y = Math.ceil(ys - r - 5); y < bot; y++) {
          const wo = hw(y, r + 5), wi = y < ys - r ? -1 : hw(y, r);
          if (wo <= 0) continue;
          const col = y < ys ? R5[3] : R5[2];
          if (wi < 0) F(col, Math.round(cx - wo), y, Math.round(wo * 2), 1);
          else { F(col, Math.round(cx - wo), y, Math.round(wo - wi), 1); F(col, Math.round(cx + wi), y, Math.round(wo - wi), 1); F(C.inner, Math.round(cx - wi), y, Math.round(wi * 2), 1); }
        }
        for (let k = 1; k < 9; k++) { const th = Math.PI * k / 9, c = Math.cos(th), sn = Math.sin(th); for (let q = 0; q <= 5; q++) F(C.mortar, Math.round(cx - c * (r + q)), Math.round(ys - sn * (r + q)), 1, 1); }
        for (let y = ys + 6; y < bot - 2; y += 6) { F(C.mortar, Math.round(cx - r - 5), y, 5, 1); F(C.mortar, Math.round(cx + r), y, 5, 1); }
        F(C.hi, Math.round(cx - r - 5), ys, 1, bot - ys);
        // the cope: a bell's profile, lit from the left, two iron hoops and the crown's lifting eye
        const clay = C.lace[2], clayHi = mixHex(C.lace[2], C.hi2, 0.5), clayLo = C.lace[0], I = C.iron;
        const base = bot - 8, bh = Math.min(48, Math.round((base - (ys - r + 8)) * 0.85)), top2 = base - bh;
        for (let yy = 0; yy < bh; yy++) {
          const t2 = yy / bh, half2 = Math.max(3, (0.34 + 0.16 * t2 + 0.48 * t2 * t2 * t2) * (r - 2)), lx = Math.round(cx - half2), ww = Math.round(half2 * 2);
          F(clayLo, lx, top2 + yy, ww, 1); F(clay, lx + 1, top2 + yy, Math.round(ww * 0.62), 1); F(clayHi, lx + 2, top2 + yy, 2, 1);
        }
        F(clayLo, Math.round(cx - r + 1), base - 2, Math.round((r - 1) * 2), 2);
        for (const t2 of [0.28, 0.66]) { const yy = top2 + Math.round(bh * t2), half2 = (0.34 + 0.16 * t2 + 0.48 * t2 * t2 * t2) * (r - 2) + 1; F(I[2], Math.round(cx - half2), yy, Math.round(half2 * 2), 3); F(C.hi, Math.round(cx - half2), yy, Math.round(half2), 1); }
        F(clayLo, Math.round(cx - 4), top2 - 6, 8, 6); F(clay, Math.round(cx - 3), top2 - 6, 4, 5); F(C.inner, Math.round(cx - 1), top2 - 4, 2, 2);
        F(C.mortar, Math.round(cx - r - 6), base, Math.round(r * 2 + 12), 9); F(R5[3], Math.round(cx - r - 5), base + 1, Math.round(r * 2 + 10), 7); F(C.hi, Math.round(cx - r - 5), base + 1, Math.round(r * 2 + 10), 1);
        for (let k = 0; k < 4; k++) F(C.mortar, Math.round(cx - r - 5 + (r * 2 + 10) * (k + 0.5) / 4), base + 1, 1, 4);
        break;
      }
      default: break;
    }
  }

  // What joins two breakers under a shared ceiling: a blind arch over a recessed bay, a timber truss, or
  // iron cross-bracing. s: { x0, x1, top, bot } in world px.
  wallSpan(b, s, ox, oy) {
    const S = this.wallStyle, C = this.wallCols, R5 = C.ramp, I = C.iron, Wd = C.wood;
    const F = (c, a, bb, cc, dd) => { b.fillStyle = c; b.fillRect(a, bb, cc, dd); };
    const x0 = s.x0 - ox, x1 = s.x1 - ox, top = s.top - oy, bot = s.bot - oy, cx = (x0 + x1) / 2, a = (x1 - x0) / 2;
    if (S.span === 'arch') {
      const rise = Math.round(Math.min(56, Math.max(30, (s.bot - s.top) * 0.3))), ys = top + 4 + rise, ai = a - 10, bi = rise - 10;
      const half = (A, Bv, y) => { const t = (y - ys) / Bv; return t < -1 ? -1 : A * Math.sqrt(Math.max(0, 1 - t * t)); };
      // the bay under the arch, set back: shaded, more under the arch's soffit and beside the breakers
      b.globalAlpha = 0.24; b.fillStyle = C.inner;
      for (let y = ys - bi; y < bot; y++) { const hw = y < ys ? half(ai, bi, y) : ai; if (hw > 0) b.fillRect(Math.round(cx - hw), y, Math.round(hw * 2), 1); }
      for (let y = ys - bi; y < ys + 6; y++) {
        const hw = y < ys ? half(ai, bi, y) : ai, hs = half(ai, bi, y - 6);
        if (hw <= 0) continue;
        if (hs <= 0) b.fillRect(Math.round(cx - hw), y, Math.round(hw * 2), 1);
        else { b.fillRect(Math.round(cx - hw), y, Math.max(1, Math.round(hw - hs + 2)), 1); b.fillRect(Math.round(cx + hs - 2), y, Math.max(1, Math.round(hw - hs + 2)), 1); }
      }
      b.fillRect(x0, ys, 5, bot - ys); b.fillRect(x1 - 5, ys, 5, bot - ys);
      b.globalAlpha = 1;
      // the ring of voussoirs: lit on its back, shadowed on its soffit
      const ring = (A0, B0, A1, B1, col) => {
        b.fillStyle = col;
        for (let y = Math.ceil(ys - B0); y <= ys; y++) {
          const wo = half(A0, B0, y); if (wo < 0) continue;
          const wi = half(A1, B1, y);
          if (wi < 0) b.fillRect(Math.round(cx - wo), y, Math.round(wo * 2), 1);
          else { b.fillRect(Math.round(cx - wo), y, Math.round(wo - wi), 1); b.fillRect(Math.round(cx + wi), y, Math.round(wo - wi), 1); }
        }
      };
      ring(a + 1, rise + 1, ai - 1, bi - 1, C.mortar);
      ring(a, rise, ai, bi, C.hi);
      ring(a - 2, rise - 2, ai, bi, R5[4]);
      ring(ai + 1, bi + 1, ai, bi, C.lo);
      const n = Math.max(5, Math.round(Math.PI * (a - 5) / 15)) | 1;
      for (let k = 1; k < n; k++) {
        const th = Math.PI * k / n, c = Math.cos(th), sn = Math.sin(th);
        for (let r = 0; r <= 10; r++) { const A = ai + r, Bv = bi + r; F(C.mortar, Math.round(cx - c * A), Math.round(ys - sn * Bv), 1, 1); }
      }
      // keystone
      F(C.mortar, Math.round(cx - 5), top + 3, 11, 12); F(C.hi, Math.round(cx - 4), top + 3, 9, 11); F(R5[4], Math.round(cx - 3), top + 5, 7, 8);
      if (S.gilt) F(C.gilt, Math.round(cx - 3), top + 9, 7, 1);
      // springers on the breakers
      for (const sx of [x0 - 2, x1 - 6]) { F(C.mortar, sx, ys - 1, 8, 7); F(R5[4], sx, ys, 8, 5); F(C.hi, sx, ys, 8, 1); }
    } else if (S.span === 'truss') {
      // a tie beam, a king post and two struts up to the ridge, strapped with iron
      const ty = top + 34;
      this.bar(b, x0, ty, cx - 5, top - 2, 7, Wd[2], C.woodHi, C.woodLo);
      this.bar(b, x1, ty, cx + 5, top - 2, 7, Wd[2], C.woodHi, C.woodLo);
      F(C.woodLo, Math.round(cx - 6), top - 8, 12, ty - top + 8); F(Wd[2], Math.round(cx - 5), top - 8, 10, ty - top + 8); F(C.woodHi, Math.round(cx - 5), top - 8, 1, ty - top + 8);
      F(C.woodLo, x0, ty - 1, x1 - x0, 13); F(Wd[2], x0, ty, x1 - x0, 11); F(C.woodHi, x0, ty, x1 - x0, 1); F(Wd[3], x0, ty + 1, x1 - x0, 1); F(Wd[0], x0, ty + 9, x1 - x0, 2);
      for (let k = 0; k < 6; k++) F(Wd[1], x0 + (((x1 - x0) * hash2(s.x0, k, 95)) | 0), ty + 3 + ((hash2(s.x0, k, 96) * 5) | 0), 10 + ((hash2(s.x0, k, 97) * 20) | 0), 1);
      F(I[2], Math.round(cx - 8), ty - 3, 16, 5); F(C.hi, Math.round(cx - 8), ty - 3, 16, 1); F(C.rivet, Math.round(cx - 5), ty - 1, 1, 1); F(C.rivet, Math.round(cx + 4), ty - 1, 1, 1);
      // a hanging rope now and then
      if (hash2(s.x0, 1, 98) < 0.5) { const rx = Math.round(x0 + (x1 - x0) * (0.25 + hash2(s.x0, 2, 99) * 0.5)); F(Wd[1], rx, ty + 11, 1, 20 + ((hash2(s.x0, 3, 99) * 30) | 0)); }
    } else if (S.span === 'bracing') {
      // a riveted strut under the ceiling and a cross of flat bars below it, a gusset where they meet
      const sy = top + 26;
      F(C.mortar, x0, sy - 1, x1 - x0, 10); F(I[3], x0, sy, x1 - x0, 8); F(C.hi, x0, sy, x1 - x0, 1); F(C.lo, x0, sy + 7, x1 - x0, 1);
      for (let rx = x0 + 4; rx < x1 - 3; rx += 10) { F(C.rivet, rx, sy + 3, 1, 1); F(C.lo, rx, sy + 4, 2, 1); }
      const hX = Math.min(3.5 * T, bot - top - 3.5 * T);
      if (hX >= 2 * T) {
        this.bar(b, x0, sy + 8, x1 - 4, sy + 8 + hX, 4, I[2], C.hi, C.lo);
        this.bar(b, x1 - 4, sy + 8, x0, sy + 8 + hX, 4, I[2], C.hi, C.lo);
        const gy = Math.round(sy + 8 + hX / 2);
        F(C.mortar, Math.round(cx - 6), gy - 6, 13, 13); F(I[3], Math.round(cx - 5), gy - 5, 11, 11); F(C.hi, Math.round(cx - 5), gy - 5, 11, 1);
        F(C.rivet, Math.round(cx - 2), gy - 2, 1, 1); F(C.rivet, Math.round(cx + 2), gy + 2, 1, 1);
      }
    }
  }

  // The painted ladder, stretched to the ladder's width and stacked down its height.
  ladderArt(b, px, py, k, m, xs, ys) {
    const im = this.kit('kit/ladder', BACK_DARK) || art('ink/ladder');
    if (!im) { for (let j = 0; j < m; j++) for (let i = 0; i < k; i++) this.ladder(b, xs + i, ys + j, px + i * T, py + j * T); return; }
    const w = k * T - 4, h0 = 4, h1 = im.height - 4, seg = h1 - h0, H = m * T;
    b.save(); b.beginPath(); b.rect(px, py - 2, k * T, H + 2); b.clip();
    for (let y = -((hash2(xs, ys, 7) * seg) | 0); y < H; y += seg) b.drawImage(im, 0, h0, im.width, seg, px + 2, py + y, w, seg);
    b.restore();
  }

  // Behind the play, from the decor pass: masonry stamps on the back wall, wall junk, the zone furniture,
  // floor junk and what hangs from ceilings, all a shade lighter than the rock.
  backDressing(b, cx, cy, ox, oy) {
    if (!this.dec) return;
    const B = this.bucket(cx, cy), ink = this.backInk;
    b.save(); b.translate(-ox, -oy);
    b.fillStyle = ink; b.strokeStyle = ink;
    b.globalAlpha = 1; b.fillStyle = ink; b.strokeStyle = ink;
    // the big set pieces, standing on the floor
    for (const a of B.arches || []) {
      const im = this.kit('arch/' + a.key, BACK_DARK); if (!im) continue;
      this.drawPiece(b, im, a.x - im.width / 2, a.y + 1 - im.height, im.width, im.height, a.flip);
    }
    for (const w of B.wallJunk || []) {
      const im = this.wallArt(w.kind);
      if (im) { this.drawPiece(b, im, w.x - im.width / 2, w.y - im.height / 2, im.width, im.height, w.flip && w.kind !== 'window'); continue; }
      b.globalAlpha = 0.7; this.wallPiece(b, w); b.globalAlpha = 1;
    }
    for (const c of B.ceil || []) {
      const im = this.kit('kit/' + c.key, BACK_DARK) || this.tint(c.key); if (!im) continue;
      const w = Math.round(im.width * c.scale), h = Math.round(Math.min(im.height * c.scale, (c.clear - 1.5) * T));
      this.drawPiece(b, im, c.x - w / 2, c.y - 3, w, h, c.flip);
    }
    for (const f of B.furniture || []) {
      const im = this.kit('kit/' + f.key, BACK_DARK) || this.tint(f.key); if (!im) continue;
      const w = Math.round(im.width * f.scale), h = Math.round(im.height * f.scale);
      this.drawPiece(b, im, f.x - w / 2, f.y + 2 - h, w, h, f.flip);
    }
    for (const j of B.floorJunk || []) this.floorPiece(b, j);
    b.restore();
  }
  // A square the decor pass stamped on the back wall: damage or a repair in the wall's own material.
  // Bricks are knocked out of their courses, facings come away to the rough brick core, iron is patched
  // with a riveted plate, planks are gone or boarded over, a carved panel is split or missing.
  stamp(b, s, ox, oy) {
    const S = this.wallStyle, C = this.wallCols, n = s.size, X = s.x * T, Y = s.y * T, sz = n * T, x = X - ox, y = Y - oy;
    const H = (k) => hash2(s.seed, k, 233), F = (c, a, bb, cc, dd) => { b.fillStyle = c; b.fillRect(a, bb, cc, dd); };
    if (n < 2 && H(0) < 0.5) return;
    b.save(); b.beginPath(); b.rect(x, y, sz, sz); b.clip();
    switch (S.pattern) {
      case 'plates': {
        const I = C.iron, pw = Math.round(sz * (0.5 + H(1) * 0.3)), ph = Math.round(sz * (0.45 + H(2) * 0.3));
        const px = x + Math.round((sz - pw) * H(3)), py = y + Math.round((sz - ph - 10) * H(4));
        F(C.mortar, px + 2, py + 2, pw, ph); F(I[3], px, py, pw, ph); F(C.hi, px, py, pw, 1); F(C.lo, px, py + ph - 1, pw, 1); F(C.lo, px + pw - 1, py, 1, ph);
        for (let rx = px + 2; rx < px + pw - 2; rx += 6) { F(C.rivet, rx, py + 2, 1, 1); F(C.rivet, rx, py + ph - 3, 1, 1); }
        for (let ry = py + 8; ry < py + ph - 6; ry += 6) { F(C.rivet, px + 2, ry, 1, 1); F(C.rivet, px + pw - 3, ry, 1, 1); }
        for (let k = 0; k < 2; k++) F(C.rust, px + 3 + ((H(5 + k) * (pw - 6)) | 0), py + ph, 1, 5 + ((H(7 + k) * 10) | 0));
        break;
      }
      case 'boards': {
        const Wd = C.wood, gx = x + 4 + ((H(1) * (sz - 16)) | 0);
        F(C.inner, gx, y + 4, 7 + ((H(2) * 6) | 0), sz - 8);
        const ya = y + sz * (0.2 + H(3) * 0.25), yb = y + sz * (0.55 + H(5) * 0.25);
        this.bar(b, x + 2, ya, x + sz - 3, yb, 7, Wd[3], C.woodHi, C.woodLo);
        F(C.rivet, x + 5, Math.round(ya + 3), 1, 1); F(C.rivet, x + sz - 6, Math.round(yb + 3), 1, 1);
        break;
      }
      case 'panels': {
        // the panels whose middles fall in the square: split along the grain, or gone to the dark
        const Wd = C.wood;
        for (let py = Math.floor(Y / 76) * 76; py < Y + sz; py += 76) for (let px = Math.floor(X / 46) * 46; px < X + sz; px += 46) {
          if (px + 23 < X || px + 23 >= X + sz || py + 33 < Y || py + 33 >= Y + sz) continue;
          const k = hash2(px, py, s.seed), fx = px + 6 - ox, fy = py + 7 - oy;
          if (k < 0.4) {
            F(C.inner, fx, fy, 34, 52);
            for (let t = 0; t < 34; t += 2) { F(Wd[1], fx + t, fy, 2, 1 + ((hash2(px + t, py, 7) * 6) | 0)); F(Wd[1], fx + t, fy + 52 - 1 - ((hash2(px + t, py, 8) * 6) | 0), 2, 7); }
          } else if (k < 0.8) {
            let cx = fx + 8 + ((hash2(px, py, 9) * 18) | 0);
            for (let t = 0; t < 52; t++) { F(C.woodLo, cx, fy + t, 1, 1); F(Wd[4], cx + 1, fy + t, 1, 1); if (hash2(cx, t, 10) < 0.3) cx += hash2(cx, t, 11) < 0.5 ? -1 : 1; }
          }
        }
        break;
      }
      case 'brick': case undefined: {
        // bricks knocked out of their courses: the dark behind, the lit top of the brick below each
        const ch = S.course, slot = S.slot, seed = this.seed;
        for (let k = 0, m = 1 + n * 2; k < m; k++) {
          const wy = Y + H(10 + k) * sz, r = Math.floor(wy / ch), shift = Math.round((r & 1) * slot * 0.5 + (hash2(r, 3, seed) - 0.5) * 6);
          const j = Math.floor((X + H(30 + k) * sz - shift) / slot), sx = j * slot + shift, by = r * ch;
          const cut = hash2(j, r, seed + 17) < S.split ? Math.round(slot * (0.36 + hash2(j, r, seed + 18) * 0.28)) : slot;
          const [bx, bw] = cut < slot && H(50 + k) < 0.5 ? [sx + cut, slot - cut] : [sx, cut];
          F(C.inner, bx + 1 - ox, by + 1 - oy, bw - 1, ch - 1); F(C.hi, bx + 1 - ox, by + ch - oy, bw - 1, 1);
        }
        break;
      }
      default: {
        if (H(1) < 0.35) break;
        const w = Math.min(34, Math.round(sz * (0.6 + H(2) * 0.3))), h = Math.min(24, Math.round(sz * (0.5 + H(3) * 0.35)));
        this.brickPatch(b, x + Math.round((sz - w) * H(4)), y + Math.round((sz - h) * H(5)), w, h, s.seed);
      }
    }
    b.restore();
  }
  // Wall junk, drawn from shapes: rings, plaques, cracks, vents, gears, shelves, barred windows, chains,
  // pipes, shields, niches, tapestries and grates.
  wallPiece(b, w) {
    const x = Math.round(w.x), y = Math.round(w.y), S = w.size * T, h = (k) => hash2(w.seed, k, 211);
    const R = (a, c, d, e) => b.fillRect(Math.round(a), Math.round(c), Math.round(d), Math.round(e));
    b.lineWidth = 2;
    switch (w.kind) {
      case 'ring': R(x - 3, y - 7, 6, 4); b.beginPath(); b.arc(x, y + 2, 5, 0, TAU); b.stroke(); break;
      case 'sconce': { const f = w.flip ? -1 : 1; R(x - 3, y + 2, 6, 3); b.lineWidth = 2; b.beginPath(); b.moveTo(x, y + 3); b.quadraticCurveTo(x + f * 7, y + 2, x + f * 7, y - 4); b.stroke(); R(x + f * 7 - 3, y - 5, 6, 2); R(x + f * 7 - 1, y - 11, 3, 6); break; }
      case 'crack': { b.lineWidth = 1; b.beginPath(); let cx = x - 6 + h(1) * 4, cy = y - 10; b.moveTo(cx, cy); for (let k = 0; k < 4; k++) { cx += (h(2 + k) - 0.5) * 9; cy += 5; b.lineTo(cx, cy); } b.stroke(); break; }
      case 'vent': { b.lineWidth = 2; for (let k = -6; k <= 6; k += 4) R(x + k - 1, y - 7, 2, 14); R(x - 8, y - 9, 16, 2); R(x - 8, y + 7, 16, 2); break; }
      case 'gear': { const r = S * 0.3; b.beginPath(); b.arc(x, y, r, 0, TAU); b.fill(); for (let k = 0; k < 8; k++) { const a = k / 8 * TAU + h(1); R(x + Math.cos(a) * r - 3, y + Math.sin(a) * r - 3, 6, 6); } break; }
      case 'shelf': { R(x - S / 2 + 4, y + 4, S - 8, 3); R(x - S / 2 + 7, y + 7, 2, 5); R(x + S / 2 - 9, y + 7, 2, 5); let px = x - S / 2 + 8; for (let k = 0; k < 4 && px < x + S / 2 - 8; k++) { const ph = 5 + h(k) * 9, pw = 3 + h(k + 9) * 5; if (h(k + 20) < 0.5) { b.beginPath(); b.ellipse(px + pw / 2, y + 4 - ph / 2, pw / 2 + 1, ph / 2, 0, 0, TAU); b.fill(); } else R(px, y + 4 - ph, pw, ph); px += pw + 3; } break; }
      case 'window': { const ww = S * 0.5, wh = S * 0.7, x0 = x - ww / 2, y0 = y - wh / 2; b.lineWidth = 3; b.strokeRect(Math.round(x0), Math.round(y0), Math.round(ww), Math.round(wh)); for (let k = 1; k < 3; k++) R(x0 + k * ww / 3 - 1, y0, 2, wh); R(x0 - 3, y0 + wh, ww + 6, 3); break; }
      case 'chains': for (const dx of [-8, 7]) { const len = S * (0.5 + h(dx + 20) * 0.5); for (let yy = y - S / 2; yy < y - S / 2 + len; yy += 5) R(x + dx - 1, yy, 3, 4); } break;
      case 'pipes': {
        const y0 = y - S * 0.3, vx = x + (w.flip ? -S * 0.25 : S * 0.25);
        R(x - S / 2, y0, S, 5); R(vx - 2.5, y0, 5, S * 0.75);
        for (const fx of [x - S / 2 + 1, x + S / 2 - 4]) R(fx, y0 - 2, 3, 9);
        R(vx - 4.5, y0 + S * 0.75 - 3, 9, 3); R(vx - 4.5, y0 + S * 0.35, 9, 3);
        b.lineWidth = 2; b.beginPath(); b.arc(x - S * 0.15, y0 - 4, 4, 0, TAU); b.stroke(); R(x - S * 0.15 - 1, y0 - 4, 2, 5);
        break;
      }
      case 'shield': b.beginPath(); b.moveTo(x - 10, y - 12); b.lineTo(x + 10, y - 12); b.lineTo(x + 10, y + 1); b.quadraticCurveTo(x + 8, y + 10, x, y + 14); b.quadraticCurveTo(x - 8, y + 10, x - 10, y + 1); b.closePath(); b.fill(); R(x - 14, y - 4, 28, 2); break;
      case 'niche': { const ww = S * 0.42, base = y + S * 0.35, top = y - S * 0.2; b.lineWidth = 4; b.beginPath(); b.moveTo(x - ww / 2, base); b.lineTo(x - ww / 2, top); b.arc(x, top, ww / 2, Math.PI, 0); b.lineTo(x + ww / 2, base); b.stroke(); R(x - ww / 2 - 6, base, ww + 12, 4); b.beginPath(); b.ellipse(x, base - 7, 5, 7, 0, 0, TAU); b.fill(); R(x - 3, base - 17, 6, 4); break; }
      case 'tapestry': { const im = this.tint('banner'); if (im) this.drawPiece(b, im, x - im.width / 2, y - S / 2, im.width, Math.min(im.height, S), w.flip); break; }
      case 'grate': { const r = S * 0.34; b.lineWidth = 4; b.beginPath(); b.arc(x, y, r, 0, TAU); b.stroke(); b.lineWidth = 2; for (let k = -r + 6; k < r; k += 7) { const hh = Math.sqrt(Math.max(0, r * r - k * k)); R(x + k - 1, y - hh, 2, hh * 2); } break; }
      default: break;
    }
  }
  // Floor junk: ink pieces where the kit has them, else small shapes standing on the floor.
  floorPiece(b, j) {
    const im = (j.key === 'rubble' || j.key === 'bones') ? this.kit('kit/' + j.key, BACK_DARK) || this.tint(j.key) : null;
    const x = Math.round(j.x), y = j.y + 1, h = (k) => hash2(j.seed, k, 223);
    const R = (a, c, d, e) => b.fillRect(Math.round(a), Math.round(c), Math.round(d), Math.round(e));
    if (im) { const w = Math.round(im.width * j.scale), hh = Math.round(im.height * j.scale); this.drawPiece(b, im, x - w / 2, y + 1 - hh, w, hh, j.flip); return; }
    switch (j.key) {
      case 'pebbles': for (let k = 0; k < 3; k++) { b.beginPath(); b.ellipse(x - 6 + k * 6 + h(k) * 2, y - 2, 2 + h(k + 3) * 2, 2 + h(k + 6) * 1.5, 0, Math.PI, 0); b.fill(); } break;
      case 'skull': b.beginPath(); b.arc(x, y - 5, 4.5, 0, TAU); b.fill(); R(x - 3, y - 2, 6, 2); break;
      case 'pot': b.beginPath(); b.ellipse(x, y - 6, 5, 6, 0, 0, TAU); b.fill(); R(x - 3, y - 13, 6, 3); break;
      case 'plank': b.save(); b.translate(x, y - 2); b.rotate((h(1) - 0.5) * 0.5); R(-12, -2, 24, 3); b.restore(); break;
      case 'ingot': R(x - 6, y - 4, 12, 4); R(x - 4, y - 7, 9, 3); break;
      case 'candles': for (let k = 0; k < 3; k++) R(x - 5 + k * 4, y - 4 - h(k) * 7, 2, 4 + h(k) * 7); break;
      default: break;
    }
  }
  drawPiece(b, c, x, y, w, h, flip) {
    x = Math.round(x); y = Math.round(y);       // (callers draw in world space; the canvas clips)
    if (flip) { b.save(); b.translate(x + w, 0); b.scale(-1, 1); b.drawImage(c, 0, y, w, h); b.restore(); }
    else b.drawImage(c, x, y, w, h);
  }

  ladder(b, x, y, px, py) {
    const L = this.level;
    const leftL = isLadderTile(L.tile(x - 1, y)), rightL = isLadderTile(L.tile(x + 1, y));
    const wob = (k) => Math.round((hash2(x, y * 7 + k, 91) - 0.5) * 1.2);
    if (!leftL) b.fillRect(px + 4 + wob(0), py, 3, T);
    if (!rightL) b.fillRect(px + T - 7 + wob(1), py, 3, T);
    for (let k = 0; k < 3; k++) {
      const ry = py + 2 + k * 8 + wob(2 + k);
      b.fillRect(px + (leftL ? 0 : 5), ry, T - (leftL ? 0 : 5) - (rightL ? 0 : 5), 2);
    }
    // a lashing at each rung end now and then
    if (hash2(x, y, 93) < 0.4) { b.fillRect(px + 3, py + 9, 5, 3); b.fillRect(px + T - 8, py + 17, 5, 3); }
  }

  vine(b, x, y, px, py) {
    b.lineWidth = 3; b.lineCap = 'round';
    const sw = (k) => Math.sin((y + k) * 1.7 + x) * 4;
    b.beginPath(); b.moveTo(px + 12 + sw(0), py); b.quadraticCurveTo(px + 12 + sw(0.5) * 1.6, py + 12, px + 12 + sw(1), py + T); b.stroke();
    for (let k = 0; k < 3; k++) {
      const s = hash2(x, y * 3 + k, 2) < 0.5 ? -1 : 1, lx = px + 12 + sw(k / 3) + s * 4, ly = py + 4 + k * 8;
      b.beginPath(); b.ellipse(lx, ly, 4, 2, s * 0.6, 0, 6.3); b.fill();
    }
  }

  // ------------------------------------------------------------ the silhouette
  bakeFront(cx, cy, ch) {
    const L = this.level;
    const x0 = cx * CHUNK, y0 = cy * CHUNK, ox = x0 * T - PAD, oy = y0 * T - PAD;    // world px of the work canvas origin
    const F = this.field, M = this.work;
    // 1. the tile mask at pixel scale
    F.fill(0);
    const tx0 = x0 - 1, ty0 = y0 - 1, n = CHUNK + 2;
    for (let ty = ty0; ty < ty0 + n; ty++) for (let tx = tx0; tx < tx0 + n; tx++) {
      if (!this.solid(tx, ty)) continue;
      const sx = (tx - tx0) * T, sy = (ty - ty0) * T;
      for (let yy = sy; yy < sy + T; yy++) F.fill(1, yy * W + sx, yy * W + sx + T);
    }
    // 2. soften it: convex corners round off, inner corners fill in
    blur(F, M, 7); blur(F, M, 6);
    // 3. the edge: where the field crosses a half, pushed around by noise. Floors barely move.
    const s = this.seed;
    const n1 = lattice(ox, oy, 56, s), n2 = lattice(ox, oy, 19, s + 1), n3 = lattice(ox, oy, 7, s + 2);
    const t = this.tctx, img = t.createImageData(W, W), d = img.data, RK = this.rock;
    RK.fill(0);
    for (let y = 1; y < W - 1; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, f = F[i];
      let on;
      if (f > 0.78) on = true;                                // deep enough in the rock: always solid
      else if (f < 0.18) on = false;
      else {
        // which way the edge faces: floors barely move, walls a little, ceilings a lot; bites into
        // the rock go deeper than bulges out of it, so nothing grows into where he walks
        const gy = F[i + W] - F[i - W], gx = F[i + 1] - F[i - 1], k = 16;
        const floor = Math.min(1, Math.max(0, gy * k)), ceil = Math.min(1, Math.max(0, -gy * k)), wall = Math.min(1, Math.abs(gx) * k);
        const wx = x + ox, wy = y + oy;
        const nz = sample(n1, wx, wy) * 0.56 + sample(n2, wx, wy) * 0.3 + sample(n3, wx, wy) * 0.18;
        const flat = 1 - floor * 0.92;
        const ampOut = flat * (0.08 + wall * 0.36 + ceil * 0.7), ampIn = flat * (0.14 + wall * 0.85 + ceil * 0.85);
        on = f - 0.5 + nz * (nz > 0 ? ampOut : ampIn) > 0;
      }
      if (on) { d[i * 4 + 3] = 255; RK[i] = 1; }
    }
    t.putImageData(img, 0, 0);
    const t2 = this.tctx2; t2.clearRect(0, 0, W, W); t2.fillStyle = INK; t2.strokeStyle = INK; this.timber = false;
    // 4. what grows on the edges (on the rock's canvas), and the timber and iron (on the second)
    t.fillStyle = INK; t.strokeStyle = INK;
    const p = this.pal, growth = p.growth ?? 0.62, runs = new Set(), ledges = [], spikes = [];
    this.frontDressing(t, cx, cy, ox, oy);
    t.fillStyle = INK; t.strokeStyle = INK;
    for (let y = y0 - 1; y <= y0 + CHUNK; y++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
      if (x < 0 || y < 0 || x >= L.w || y >= L.h) continue;
      const i = y * L.w + x, tile = L.tiles[i];
      if (L.flags[i] & F_SECRET) continue;
      const px = x * T - ox, py = y * T - oy;
      if (isOneWayTile(tile)) {
        // a platform is drawn whole from where its run of one-way tiles starts
        let xs = x; while (isOneWayTile(L.tile(xs - 1, y))) xs--;
        const key = xs + ',' + y;
        if (!runs.has(key)) { runs.add(key); let n = 1; while (isOneWayTile(L.tile(xs + n, y))) n++; ledges.push([xs, y, n]); this.timber = true; }
      }
      else if (tile === SPIKE) { if (this.spikeArt(x, y)) spikes.push([x, y, px, py]); else this.spikes(t2, x, y, px, py); this.timber = true; }
      else if (tile === EMPTY && this.solid(x, y + 1) && !(L.flags[i] & F_LIQUID) && (!this.dec || this.dec.floorStamp[i])) this.floorGrowth(t, x, y, px, py, growth);
      if (!this.solid(x, y) && this.solid(x, y - 1) && !isOneWayTile(tile)) this.ceilingGrowth(t, x, y, px, py);
      if (!this.dec && !this.solid(x, y) && !isOneWayTile(tile) && hash2(x, y, 140) < 0.22) {
        if (this.solid(x - 1, y)) this.wallGrowth(t, x, y, px, py, 1);
        else if (this.solid(x + 1, y)) this.wallGrowth(t, x, y, px + T, py, -1);
      }
    }
    const deck = this.deckKind;
    if (!deck) for (const [xs, y, n] of ledges) if (!this.ledgeArt(xs, y)) this.ledge(t2, xs, y, n, ox, oy, true);
    // 5. one hard edge (whatever the paths half-covered becomes solid or nothing), then the colour
    const got = this.colourRock(t, ox, oy);
    ch.deep = got.deep ? this.maskCanvas(ch.deep, this.deepMask, '#ffffff', 0) : null;
    ch.glowF = got.glow ? this.maskCanvas(ch.glowF, this.glowMask, SLAG_CORE, 0.45) : null;
    this.colourTimber(t2);
    // the coloured pieces go on after the silhouettes are coloured: platforms, braces and foliage
    if (deck === 'chain') {
      // planks below the chunk whose chains rise into it
      for (let y = y0 + CHUNK + 1; y <= Math.min(L.h - 1, y0 + CHUNK + 10); y++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
        if (x < 0 || x >= L.w || !isOneWayTile(L.tile(x, y)) || isOneWayTile(L.tile(x - 1, y)) || (L.flag(x, y) & F_SECRET)) continue;
        let n = 1; while (isOneWayTile(L.tile(x + n, y))) n++;
        this.deckChains(t2, x, y, x * T - ox - 1, y * T - oy - 1, n * T + 2, oy);
      }
    }
    for (const [xs, y, n] of ledges) {
      if (deck && this.deckDraw(t2, deck, xs, y, n, xs * T - ox - 1, y * T - oy - 1, n * T + 2, oy)) continue;
      if (this.ledgeArt(xs, y)) this.ledge(t2, xs, y, n, ox, oy);
    }
    // painted spike clusters, one a cell, sunk a little into the floor, flipped now and then
    for (const [x, y, px, py] of spikes) { const im = this.spikeArt(x, y); this.drawPiece(t2, im, px + T / 2 - im.width / 2, py + T + 2 - im.height, im.width, im.height, hash2(x, y, 54) < 0.5); }
    this.frontKit(t, t2, cx, cy, ox, oy);
    // 6. the few things that must read on black: spike points and weak rock
    const glint = mixHex(p.rim, '#ffffff', 0.25), crack = mixHex(p.rim, INK, 0.55);
    for (let y = y0 - 1; y <= y0 + CHUNK; y++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
      const tile = L.tile(x, y);
      if (L.flag(x, y) & F_SECRET) continue;
      const px = x * T - ox, py = y * T - oy;
      if (tile === SPIKE && !this.spikeArt(x, y)) {
        t.fillStyle = glint;
        for (let k = 0; k < 3; k++) { const sx = px + 4 + k * 8, hh = 12 + ((hash2(x * 3 + k, y, 51) * 5) | 0); t.fillRect(sx, py + T - hh, 1, 4); }
      } else if (tile === BREAKABLE || tile === CRACKED) {
        t.strokeStyle = crack; t.lineWidth = 1;
        t.beginPath();
        let lx = px + 4 + hash2(x, y, 31) * 6, ly = py + 1;
        t.moveTo(lx, ly);
        for (let k = 1; k <= 4; k++) { lx += (hash2(x, y, 32 + k) - 0.5) * 12; ly = py + k * 5.5; t.lineTo(Math.round(lx) + 0.5, Math.round(ly) + 0.5); }
        t.moveTo(px + 14.5, py + 5.5); t.lineTo(px + 19.5, py + 11.5); t.lineTo(px + 16.5, py + 19.5);
        t.stroke();
      }
    }
    const f = ch.front.getContext('2d');
    f.clearRect(0, 0, CPX, CPX);
    // timber first, so platform ends run into the rock rather than over it
    if (this.timber) f.drawImage(this.tmp2, -PAD, -PAD);
    f.drawImage(this.tmp, -PAD, -PAD);
  }

  // A mask of the work canvas (W x W, a byte a pixel) cut to the chunk as a canvas in one colour, with a
  // halo of `halo` alpha one pixel round it; null when none of it falls inside the chunk.
  maskCanvas(c, mask, col, halo) {
    let any = false;
    for (let y = PAD; y < PAD + CPX && !any; y++) for (let x = PAD, i = y * W + PAD; x < PAD + CPX; x++, i++) if (mask[i]) { any = true; break; }
    if (!any) return null;
    if (!c) c = makeCanvas(CPX, CPX);
    const x = c.getContext('2d'), img = x.createImageData(CPX, CPX), d = img.data, [r, g, b] = hexToRgb(col), ha = Math.round(halo * 255);
    for (let y = 0; y < CPX; y++) for (let xx = 0; xx < CPX; xx++) {
      const i = (y + PAD) * W + xx + PAD, o = (y * CPX + xx) * 4;
      let a = mask[i];
      if (!a && ha && (mask[i - 1] || mask[i + 1] || mask[i - W] || mask[i + W])) a = ha;
      if (!a) continue;
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a;
    }
    x.putImageData(img, 0, 0);
    return c;
  }

  // The rock's colour, pixel by pixel, in the biome's own material (biomes.js surface.rock), in five parts:
  // - a ground lip on every top you can stand on, by kind (stone slabs or capstones, planks, a riveted iron
  //   band, a soldier course of bricks, marble with a gilt line, a moulded slab, wet stone with a sheen),
  //   wrapping down the side as an end cap where the top turns into a drop;
  // - a ceiling strip under every overhang: an edge catching a little bounce light, darker stones above;
  // - a worn edge along every other face, and the material's face behind it: hewn stones, courses of
  //   blocks (rough granite, brick in Flemish bond, ashlar, wet with drips), strata, flint cobbles, iron
  //   plates (with slag running in some seams), rubble or stacked timber, each piece in two values with a
  //   lit top, quietening the deeper it lies (measured on the tile grid, so chunks agree);
  // - past DEEP into the rock (pushed about by a slow noise) the rock stops: a dark line and a lighter rim
  //   on the back of the band, then nothing, so the depth beyond shows through (Terrain.drawDeep). The
  //   cut-away is written to this.deepMask, the slag's glowing core to this.glowMask; returns which it has.
  // Anything opaque that is not rock (grass, roots, moss, ivy) is a plant: dark, its upper edges lit.
  colourRock(t, ox, oy) {
    const im = t.getImageData(0, 0, W, W), q = im.data, q32 = new Uint32Array(q.buffer), RK = this.rock, Dd = this.dist, seed = this.seed;
    const n = W * W, P = this.rockLut || (this.rockLut = rockLut(this.rockCols)), M = this.rockMat, R = this.rockStyle;
    // distance to the air (a chamfer pass, capped), from the rock alone, so grass does not push the lip down
    for (let i = 0; i < n; i++) Dd[i] = RK[i] ? 40 : 0;
    for (let y = 1; y < W; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (Dd[i]) { let v = Dd[i]; const a = Dd[i - 1] + 1, b = Dd[i - W] + 1, c = Dd[i - W - 1] + 1, d = Dd[i - W + 1] + 1; if (a < v) v = a; if (b < v) v = b; if (c < v) v = c; if (d < v) v = d; Dd[i] = v; } }
    for (let y = W - 2; y >= 0; y--) for (let x = W - 2; x >= 1; x--) { const i = y * W + x; if (Dd[i]) { let v = Dd[i]; const a = Dd[i + 1] + 1, b = Dd[i + W] + 1, c = Dd[i + W + 1] + 1, d = Dd[i + W - 1] + 1; if (a < v) v = a; if (b < v) v = b; if (c < v) v = c; if (d < v) v = d; Dd[i] = v; } }
    // runs of rock: how far it is to the air straight up, down, left and right
    const U = this.runU, Dn = this.runD, Lf = this.runL, Rt = this.runR;
    for (let x = 0; x < W; x++) {
      let r = 0; for (let i = x; i < n; i += W) { r = RK[i] ? (r < 255 ? r + 1 : 255) : 0; U[i] = r; }
      r = 0; for (let i = n - W + x; i >= 0; i -= W) { r = RK[i] ? (r < 255 ? r + 1 : 255) : 0; Dn[i] = r; }
    }
    for (let y = 0; y < W; y++) {
      const row = y * W; let r = 0;
      for (let x = 0; x < W; x++) { const i = row + x; r = RK[i] ? (r < 255 ? r + 1 : 255) : 0; Lf[i] = r; }
      r = 0; for (let x = W - 1; x >= 0; x--) { const i = row + x; r = RK[i] ? (r < 255 ? r + 1 : 255) : 0; Rt[i] = r; }
    }
    // depth into the rock on the tile grid (so chunks agree): a chamfer distance from each cell's centre to
    // the nearest open cell, over the chunk and a margin as wide as the fog reaches, read bilinearly
    const nt = W / T, CAP = Math.ceil(FOG_FAR / T) + 1, nm = nt + CAP * 2, TD = this.tileDepth;
    const tx0 = Math.round(ox / T) - CAP, ty0 = Math.round(oy / T) - CAP;
    for (let j = 0; j < nm; j++) for (let i = 0; i < nm; i++) TD[j * nm + i] = this.solid(tx0 + i, ty0 + j) ? 999 : 0;
    const D1 = T, D2 = T * 1.414;
    for (let j = 1; j < nm; j++) for (let i = 1; i < nm - 1; i++) { const o = j * nm + i; let v = TD[o]; if (!v) continue; v = Math.min(v, TD[o - 1] + D1, TD[o - nm] + D1, TD[o - nm - 1] + D2, TD[o - nm + 1] + D2); TD[o] = v; }
    for (let j = nm - 2; j >= 0; j--) for (let i = nm - 2; i >= 1; i--) { const o = j * nm + i; let v = TD[o]; if (!v) continue; v = Math.min(v, TD[o + 1] + D1, TD[o + nm] + D1, TD[o + nm + 1] + D2, TD[o + nm - 1] + D2); TD[o] = v; }
    const depthAt = (x, y) => {
      const fx = x / T - 0.5 + CAP, fy = y / T - 0.5 + CAP, i0 = fx | 0, j0 = fy | 0, tx = fx - i0, ty = fy - j0, o = j0 * nm + i0;
      const a = TD[o] + (TD[o + 1] - TD[o]) * tx, b = TD[o + nm] + (TD[o + nm + 1] - TD[o + nm]) * tx;
      return a + (b - a) * ty - T / 2;
    };
    const DM = this.deepMask, GM = this.glowMask; DM.fill(0); GM.fill(0);
    let anyDeep = false, anyGlow = false;
    // the line of the cut-away, wandering like a broken edge
    const nw = lattice(ox, oy, 53, seed + 70), nw2 = lattice(ox, oy, 13, seed + 71);
    const face = this.facePattern(R, ox, oy), lip = this.lipPattern(R, M);
    const LIPD = { slab: [4, 3], capstone: [6, 2], wet: [4, 3], plank: [5, 1], iron: [6, 1], soldier: [9, 1], marble: [6, 1], moulding: [7, 1] }[M.lipKind] || [4, 3];
    const SEG = { capstone: 27, plank: 26, iron: 46, soldier: 7, marble: 41, moulding: 33 }[M.lipKind] || 13, SEGJ = SEG > 10 ? 5 : 0;
    const lipSeg = (wx) => { let k = Math.floor(wx / SEG); if (wx < k * SEG + ((hash2(k, 5, seed) * SEGJ) | 0)) k--; return k; };
    const LP = M.lip;
    for (let y = 0; y < W; y++) {
      const wy = y + oy;
      for (let x = 0, i = y * W; x < W; x++, i++) {
        if (!RK[i]) {
          if (q[i * 4 + 3] < 110) { q32[i] = 0; continue; }
          q32[i] = i < W || q[(i - W) * 4 + 3] < 110 ? P.plantHi : P.plant;
          continue;
        }
        const dd = Dd[i], u = U[i], dn = Dn[i], sd = Lf[i] < Rt[i] ? Lf[i] : Rt[i], wx = x + ox;
        // ---- the ground lip, and its end cap where the top turns down into a drop
        if (u <= 10) {
          const k = lipSeg(wx), depth = LIPD[0] + ((hash2(k, 6, seed) * LIPD[1]) | 0);
          if (sd <= 2 && u <= depth + 5) {
            q32[i] = u <= 1 ? LP[4] : u >= depth + 4 ? LP[0] : sd === 1 ? LP[3] : LP[2];
            continue;
          }
          if (u <= depth + 1) {
            const s0 = k * SEG + ((hash2(k, 5, seed) * SEGJ) | 0), v = lip(u, depth, wx, wx - s0, k, sd);
            if (v >= 0) q32[i] = LP[v];
            else if (v === -1) q32[i] = M.crust;
            else if (v === -2) { q32[i] = M.core; GM[i] = 255; anyGlow = true; }
            else if (v === -3) q32[i] = M.gilt;
            else q32[i] = v === -5 ? M.wet : M.rivet;
            continue;
          }
        }
        // ---- the strip under a ceiling
        if (dn <= 3 && u > 10) {
          if (dn === 1) { q32[i] = M.ceilEdge; continue; }
          const k = Math.floor((wx + (hash2(Math.floor(wx / 10), 9, seed) * 3 | 0)) / 10);
          q32[i] = dn === 3 || ((wx - k * 10) === 0 && sd > 3) ? M.ceilSeam : M.ceilBody;
          continue;
        }
        if (dd <= 1) { q32[i] = M.edge; continue; }
        // ---- the cut-away: past DEEP the rock is not drawn
        let dep = depthAt(x, y); if (dd > dep) dep = dd;
        const D = dep - DEEP - (sample(nw, wx, wy) * 0.75 + sample(nw2, wx, wy) * 0.25) * DEEP_WOB;
        if (D > 0) { q32[i] = D < 9 ? M.backShade[D < 3 ? 0 : D < 6 ? 1 : 2] : 0; DM[i] = 255; anyDeep = true; continue; }
        if (D > -1.5) { q32[i] = M.backLine; continue; }
        if (D > -3.5) { q32[i] = M.backRim; continue; }
        if (D > -5) { q32[i] = M.backRim2; continue; }
        if (dd === 2) { q32[i] = M.edge2; continue; }
        // ---- the face, quietening with depth
        const v = face(wx, wy, dd);
        if (v < 0) { if (v === -2) { q32[i] = M.core; GM[i] = 255; anyGlow = true; } else q32[i] = v === -3 ? M.rivet : M.crust; continue; }
        let fz = (dep - FACE_NEAR) / (DEEP - FACE_NEAR); fz = fz <= 0 ? 0 : fz >= 1 ? 7 : ((fz * (2 - fz)) * 7 + 0.5) | 0;
        q32[i] = M.face[fz * 32 + (v <= 0 ? 0 : v >= 1 ? 31 : (v * 31 + 0.5) | 0)];
      }
    }
    t.putImageData(im, 0, 0);
    return { deep: anyDeep, glow: anyGlow };
  }

  // The rock's face pattern for a chunk: (wx, wy, dd) -> a place on the material's ramp, 0 (mortar) to 1
  // (a lit top), or a special: -1 slag crust, -2 slag core, -3 a rivet head.
  facePattern(R, ox, oy) {
    const seed = this.seed + 400, H = hash2;
    const ng = lattice(ox, oy, 5, seed + 1), nb = lattice(ox, oy, 47, seed + 2);
    // two values inside every piece: small patches a step lighter or darker
    const two = (wx, wy) => { const m = sample(ng, wx, wy); return m > 0.42 ? 0.11 : m < -0.5 ? -0.12 : 0; };
    const big = (wx, wy) => sample(nb, wx, wy) * 0.08;
    const clamp01 = (v) => (v < 0.06 ? 0.06 : v > 1 ? 1 : v);
    switch (R.face) {
      case 'courses': {
        const bw = R.bw || 32, bh = R.bh || 16, mw = R.mortar ?? 1, flem = R.bond === 'flemish', wet = R.wet || 0, rough = R.rough || 0;
        return (wx, wy) => {
          const r = Math.floor(wy / bh), ly = wy - r * bh;
          const shift = ((r & 1) * bw * (flem ? 0.75 : 0.5) + (H(r, 3, seed) - 0.5) * 8) | 0;
          let j, lx, w;
          if (flem) { const unit = bw * 1.5, k = Math.floor((wx - shift) / unit), lu = wx - shift - k * unit; if (lu < bw) { j = k * 2; lx = lu; w = bw; } else { j = k * 2 + 1; lx = lu - bw; w = bw / 2; } }
          else {
            j = Math.floor((wx - shift) / bw); lx = wx - shift - j * bw; w = bw;
            if (H(j, r, seed + 17) < 0.28) { const cut = Math.round(bw * (0.38 + H(j, r, seed + 18) * 0.24)); if (lx >= cut) { lx -= cut; w = bw - cut; j += 7919; } else w = cut; }
          }
          // rough blocks: the joints wander a pixel, corners chip off
          let m = mw;
          if (rough) { const e = H(wx >> 2, r, seed + 41); m = mw + (e < 0.25 ? 1 : 0); if (lx < 3 && ly < 3 && lx + ly < 3 + (H(j, r, seed + 42) < 0.5 ? 1 : 0)) return 0; if (lx > w - 3 && ly > bh - 3 && H(j, r, seed + 43) < 0.4) return 0; }
          if (ly < m || lx < m) return 0;
          const hj = H(j, r, seed + 20);
          let v = 0.38 + (hj - 0.5) * 0.34 + big(wx, wy);
          if (flem && w < bw) v -= 0.12;                                   // the headers burnt darker
          if (ly < m + 1) v += 0.3; else if (ly < m + 2) v += 0.1;          // a lit top
          if (lx < m + 1) v += 0.1;
          if (ly >= bh - 1) v -= 0.2; if (lx >= w - 1) v -= 0.14;           // a shadowed foot and right side
          v += two(wx, wy);
          if (rough && H(wx, wy, seed + 44) < 0.05) v += 0.16;              // the granite's sparkle
          if (wet) {
            // drips down from the joint above, and the stone darker and wet toward its foot
            const c = wx >> 1, hd = H(c, r, seed + 50);
            if (hd < 0.1 * wet && ly < 2 + H(c, r, seed + 51) * bh) v -= 0.2;
            if (ly > bh - 4) v -= 0.08;
            if (ly === m + 1 && H(wx >> 3, r, seed + 52) < 0.5) v += 0.14;    // a wet sheen on its top
          }
          return clamp01(v);
        };
      }
      case 'strata': {
        // layers of soft stone laid down level, bending gently, split by joints, each layer lit on its top
        const nS = lattice(ox, oy, 90, seed + 5);
        return (wx, wy) => {
          const yy = wy + sample(nS, wx, wy) * 12, b = Math.floor(yy / 11), lb = yy - b * 11;
          if (lb < 1) return 0.02;
          const jw = 36 + ((H(b, 9, seed) * 40) | 0), jo = (H(b, 10, seed) * jw) | 0, jx = (wx + jo) % jw;
          if (jx < 1 && H(Math.floor((wx + jo) / jw), b, seed + 11) < 0.7) return 0.04;
          let v = 0.36 + (H(b, 7, seed) - 0.5) * 0.36 + big(wx, wy) + two(wx, wy);
          if (lb < 2) v += 0.28; else if (lb > 9) v -= 0.14;
          if (jx < 2) v += 0.08;
          return clamp01(v);
        };
      }
      case 'cobble': {
        // knapped flints set in a pale lime mortar: dark, glossy, rounded, each with a glint on its shoulder
        const SC = 11;
        return (wx, wy) => {
          const gx = Math.floor(wx / SC), gy = Math.floor(wy / SC);
          let d1 = 1e9, id = 0, fxB = 0, fyB = 0, rB = 0;
          for (let jy = -1; jy <= 1; jy++) for (let jx = -1; jx <= 1; jx++) {
            const cx = gx + jx, cy = gy + jy, fx = (cx + 0.2 + H(cx, cy, seed + 60) * 0.6) * SC - wx, fy = (cy + 0.2 + H(cx, cy, seed + 61) * 0.6) * SC - wy;
            const rr = 4.2 + H(cx, cy, seed + 62) * 1.8, d = Math.sqrt(fx * fx * 0.85 + fy * fy) / rr;
            if (d < d1) { d1 = d; id = cx * 7919 + cy; fxB = fx; fyB = fy; rB = rr; }
          }
          if (d1 > 1) return two(wx, wy) > 0 ? 0.04 : 0;
          let v = 0.3 + H(id, 3, seed) * 0.3;
          if (fyB > rB * 0.35 && fxB > -rB * 0.2 && d1 > 0.45) v += 0.42;    // the glint up on its shoulder (light from above)
          else if (fyB < -rB * 0.4) v -= 0.14;
          if (d1 > 0.85) v -= 0.1;
          return clamp01(v);
        };
      }
      case 'plates': {
        // riveted iron plates in staggered rows; some seams run with slag
        const bw = R.bw || 44, bh = R.bh || 30, slag = !!R.slag;
        return (wx, wy, dd) => {
          const r = Math.floor(wy / bh), ly = wy - r * bh, shift = (r & 1) * (bw >> 1), j = Math.floor((wx - shift) / bw), lx = wx - shift - j * bw;
          // a channel of slag along the foot of some plates (a plate's width long), now and then down a side
          if (slag && dd < 64) {
            if (H(j, r, seed + 70) < 0.13 && ly >= bh - 3 && lx >= 1) return ly === bh - 2 && H(wx >> 2, r, seed + 73) < 0.7 ? -2 : -1;
            if (H(j, r, seed + 71) < 0.06 && lx >= bw - 3 && ly >= 1) return lx === bw - 2 && H(wy >> 2, j, seed + 74) < 0.7 ? -2 : -1;
          }
          if (ly < 2 || lx < 2) return ly < 1 || lx < 1 ? 0 : 0.12;
          const hj = H(j, r, seed + 72);
          let v = 0.38 + (hj - 0.5) * 0.3 + big(wx, wy);
          if (ly === 2) v += 0.32; if (lx === 2) v += 0.14; if (ly >= bh - 1) v -= 0.22; if (lx >= bw - 1) v -= 0.16;
          // rivets every 7 px, 3 px in from the edges
          if ((ly === 4 || ly === bh - 4) && ((lx - 4) % 7) === 0 && lx < bw - 3) return -3;
          if ((ly === 5 || ly === bh - 3) && ((lx - 4) % 7) === 0 && lx < bw - 3) return 0.05;
          // a pressed panel in some, a scar or a streak of rust
          if (hj > 0.6 && lx > 7 && lx < bw - 7 && ly > 8 && ly < bh - 7) { if (ly === 9 || lx === 8) v -= 0.16; else if (ly === bh - 8 || lx === bw - 8) v += 0.14; }
          v += two(wx, wy) * 0.8;
          return clamp01(v);
        };
      }
      case 'rubble': {
        // rough rubble of all sizes in a deep mortar
        const SC = 17;
        return (wx, wy) => {
          const gx = Math.floor(wx / SC), gy = Math.floor(wy / SC);
          let d1 = 1e9, d2 = 1e9, id = 0, cyF = 0;
          for (let jy = -1; jy <= 1; jy++) for (let jx = -1; jx <= 1; jx++) {
            const cx = gx + jx, cy = gy + jy, fx = (cx + 0.1 + H(cx, cy, seed + 80) * 0.8) * SC - wx, fy = (cy + 0.1 + H(cx, cy, seed + 81) * 0.8) * SC - wy;
            const d = fx * fx + fy * fy * 1.4;
            if (d < d1) { d2 = d1; d1 = d; id = cx * 7919 + cy; cyF = fy; } else if (d < d2) d2 = d;
          }
          const gap = Math.sqrt(d2) - Math.sqrt(d1);
          if (gap < 1.8) return 0;
          let v = 0.26 + H(id, 3, seed) * 0.38 + two(wx, wy);
          if (gap < 3.2 && cyF > 2) v += 0.26; else if (gap < 3 && cyF < -2) v -= 0.14;
          return clamp01(v);
        };
      }
      case 'timber': {
        // squared timbers stacked on their sides: grain along them, butt joints, an iron dog across a joint
        return (wx, wy) => {
          let r = Math.floor(wy / 20), ly = wy - r * 20;
          const len = 70 + ((H(r, 1, seed + 90) * 70) | 0), off = (H(r, 2, seed + 90) * len) | 0, j = Math.floor((wx + off) / len), lx = wx + off - j * len;
          if (ly < 1 || lx < 1) return 0;
          let v = 0.38 + (H(j, r, seed + 91) - 0.5) * 0.3;
          if (ly === 1) v += 0.32; else if (ly === 2) v += 0.1; else if (ly >= 18) v -= 0.22;
          if (lx >= len - 1) v -= 0.16;
          // the grain: long thin lines, now darker, now lighter
          const g = Math.floor((ly + Math.sin((wx + j * 31) / 23) * 1.6) / 2.5);
          const gh = H(g, j * 13 + r, seed + 92);
          if (gh < 0.28) v -= 0.12; else if (gh > 0.86) v += 0.08;
          // a knot now and then
          const kx = (H(j, r, seed + 93) * (len - 20) + 10) | 0, ky = 6 + ((H(j, r, seed + 94) * 8) | 0);
          if (H(j, r, seed + 95) < 0.4) { const d = Math.hypot((lx - kx) * 0.7, ly - ky); if (d < 2.5) v -= 0.22; else if (d < 3.5) v += 0.1; }
          // an iron dog over some joints
          if (lx < 4 && ly > 4 && ly < 9 && H(j, r, seed + 96) < 0.5) return ly === 5 ? -3 : 0.1;
          return clamp01(v);
        };
      }
      default: {
        // hewn stones: irregular, from a cellular noise, lit on their tops
        const SC = 15;
        return (wx, wy) => {
          const gx = Math.floor(wx / SC), gy = Math.floor(wy / SC);
          let d1 = 1e9, d2 = 1e9, id = 0, cyF = 0;
          for (let jy = -1; jy <= 1; jy++) for (let jx = -1; jx <= 1; jx++) {
            const cx = gx + jx, cy = gy + jy;
            const fx = (cx + 0.15 + H(cx, cy, seed + 60) * 0.7) * SC - wx, fy = (cy + 0.15 + H(cx, cy, seed + 61) * 0.7) * SC - wy;
            const d = fx * fx + fy * fy * 1.6;
            if (d < d1) { d2 = d1; d1 = d; id = cx * 7919 + cy; cyF = fy; } else if (d < d2) d2 = d;
          }
          const gap = Math.sqrt(d2) - Math.sqrt(d1);
          if (gap < 1.4) return 0.02;
          let v = 0.28 + H(id, 3, seed) * 0.3 + two(wx, wy) + big(wx, wy);
          if (gap < 3 && cyF > 2) v += 0.24; else if (gap < 2.6 && cyF < -2) v -= 0.12;
          return clamp01(v);
        };
      }
    }
  }

  // The lip's pattern by kind: (u px down from the top, the lip's depth, wx, x into its segment, the segment,
  // px from a side) -> an index into the lip's five tones (0 under .. 4 lit top), or a special: -1 slag
  // crust, -2 slag core, -3 gilt, -4 a rivet or nail head.
  lipPattern(R, M) {
    const seed = this.seed + 500, H = hash2, slag = !!R.slag, kind = M.lipKind;
    switch (kind) {
      case 'plank': return (u, depth, wx, lx, k) => {
        if (lx === 0) return u <= 1 ? 2 : 0;                         // the gap between two boards
        if (u >= depth + 1) return 0; if (u === depth) return 1;
        if (lx === 2 && u === 3) return -4;                           // a nail at the board's end
        if (u === 1) return 4; if (u === 2) return 3;
        const g = H(wx >> 2, u, seed + k) < 0.3;
        return g ? 1 : (H(k, 3, seed) < 0.5 ? 2 : 3);
      };
      case 'iron': return (u, depth, wx, lx, k) => {
        if (u >= depth + 1) return 0;
        if (lx === 0 && u > 2) return 0;
        if (u === 1) return 4; if (u === 2) return 3; if (u === 3) return 1;
        if (slag && H(k, 2, seed) < 0.22 && u >= 3 && u <= 5 && lx > 3 && lx < 40) return u === 4 ? -2 : -1;
        if (u === 4 && (lx % 9) === 4) return -4;
        if (u === 5 && (lx % 9) === 4) return 0;
        return u === depth ? 1 : 2;
      };
      case 'soldier': return (u, depth, wx, lx, k) => {
        if (u >= depth) return 0;
        if (lx === 0) return u <= 1 ? 3 : 0;
        if (u === 1) return 4; if (u === 2) return 3;
        const h = H(k, 4, seed); let v = h < 0.25 ? 1 : h > 0.8 ? 3 : 2;
        if (lx === 6 || u === depth - 1) v = Math.max(1, v - 1);
        return v;
      };
      case 'marble': return (u, depth, wx, lx, k) => {
        if (u >= depth + 1) return 0;
        if (lx === 0 && u > 1) return 1;
        if (u === 1) return 4; if (u === 2) return 3; if (u === depth - 1) return -3; if (u === depth) return 1;
        const vein = Math.abs(Math.sin((wx + u * 3) / 7 + k)) < 0.18;
        return vein ? 2 : 3;
      };
      case 'moulding': return (u, depth, wx, lx) => {
        if (u >= depth + 1) return 0;
        if (lx === 0 && u > 2) return 1;
        return [4, 4, 3, 1, 3, 2, 2, 1][Math.min(7, u)];
      };
      default: return (u, depth, wx, lx, k) => {
        // stone slabs (capstones bigger and rounded at the joints; wet ones with a sheen on top)
        const seam = lx === 0, cap = kind === 'capstone';
        if (u >= depth) return 0;
        if (u === 1) return seam ? 2 : (cap && (lx === 1 || lx === 26) ? 3 : kind === 'wet' && H(wx >> 2, k, seed) < 0.6 ? -5 : 4);
        if (seam) return 1;
        if (u === 2) return 3;
        const tone = H(k, 7, seed);
        return H(wx, u, seed + 8) < 0.06 ? 1 : (u === 3 ? 3 : tone < 0.45 ? 2 : 3);
      };
    }
  }
  // Platforms, braces and spikes: dark timber, a lit top edge and a shadowed underside.
  colourTimber(t2) {
    if (!this.timber) return;
    const im = t2.getImageData(0, 0, W, W), q = im.data, C = this.rockCols;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      if (q[o + 3] < 110) { q[o + 3] = 0; continue; }
      const up = y > 0 && q[o - W * 4 + 3] >= 110, down = y < W - 1 && q[o + W * 4 + 3] >= 110;
      const c = !up ? C.woodHi : !down ? C.woodLo : C.wood;
      q[o] = c[0]; q[o + 1] = c[1]; q[o + 2] = c[2]; q[o + 3] = 255;
    }
    t2.putImageData(im, 0, 0);
  }

  // A platform from the kit for a run of n one-way tiles: its two ends, and as much of its middle as
  // the run needs. Which deck it is depends on the biome and the run.
  // The painted deck in colour, else (inked) its silhouette, which colourTimber then colours; with neither,
  // a deck drawn from shapes.
  spikeArt(x, y) { return this.kit('kit/spike_' + ((hash2(x, y, 53) * 8) | 0), SPIKE_DARK); }
  ledgeArt(xs, y) { return this.kit('kit/ledge_' + this.ledges[(hash2(xs, y, 77) * this.ledges.length) | 0], FRONT_DARK); }
  ledge(t, xs, y, n, ox, oy, inked) {
    const kind = this.ledges[(hash2(xs, y, 77) * this.ledges.length) | 0];
    const im = inked ? art('ink/ledge_' + kind) : this.ledgeArt(xs, y);
    if (!im) { for (let k = 0; k < n; k++) this.deck(t, xs + k, y, (xs + k) * T - ox, y * T - oy); return; }
    const W2 = n * T + 2, x0 = xs * T - ox - 1, top = y * T - oy - 1, iw = im.width, h = im.height;
    if (W2 <= iw) {
      const a = W2 >> 1;
      t.drawImage(im, 0, 0, a, h, x0, top, a, h);
      t.drawImage(im, iw - (W2 - a), 0, W2 - a, h, x0 + a, top, W2 - a, h);
    } else {
      const cap = 40, mid = iw - cap * 2, end = x0 + W2 - cap;
      t.drawImage(im, 0, 0, cap, h, x0, top, cap, h);
      for (let x = x0 + cap; x < end; x += mid) { const w = Math.min(mid, end - x); t.drawImage(im, cap, 0, w, h, x, top, w, h); }
      t.drawImage(im, iw - cap, 0, cap, h, end, top, cap, h);
    }
  }

  // The platform's colours, from what the biome is built of: its stone (the rock's tones, a step lighter
  // than the rock so a platform reads in front of it), timber, iron, marble, gilt, slime and rope.
  deckColours() {
    if (this.dk) return this.dk;
    const p = this.pal, R = this.rockStyle, rim = p.rim || '#ffffff';
    const grey = (hex, k) => { const [r, g, b] = hexToRgb(hex), l = Math.round(0.299 * r + 0.587 * g + 0.114 * b); return mixHex(hex, '#' + [l, l, l].map((v) => v.toString(16).padStart(2, '0')).join(''), k); };
    const t = R.tones || [mixHex(p.deep, p.wallLo || p.wall, 0.5), mixHex(p.wallHi || p.wall, p.haze, 0.25)];
    const lo = grey(t[0], 0.15), hi = grey(mixHex(t[0], t[1], 0.92), 0.2), mid = mixHex(lo, hi, 0.5);
    const tint = (L, k) => L.map((h) => mixHex(h, mid, k));
    const glow = p.glow || p.rim || '#88aa44';
    return (this.dk = {
      stone: [mixHex(lo, '#000000', 0.5), lo, mid, hi, mixHex(mixHex(hi, rim, 0.4), '#ffffff', 0.18)],
      wood: tint(LIP_WOOD, 0.1), iron: tint(LIP_IRON, 0.08), marble: tint(LIP_MARBLE, 0.05),
      gilt: GILT, giltHi: '#ffe7a0', giltLo: mixHex(GILT, '#3a2208', 0.55),
      slime: [mixHex(mixHex(glow, '#1e3a0c', 0.65), '#000000', 0.35), mixHex(mixHex(glow, '#3e6a16', 0.6), '#000000', 0.2), mixHex(mixHex(glow, '#9ac46a', 0.5), '#000000', 0.12)],
      rope: ['#2e2416', '#5e4e30', '#8e7a50'].map((h) => mixHex(h, mid, 0.15)),
      ink: mixHex(lo, '#000000', 0.75),
    });
  }

  // The chains a hung plank (deck 'chain') hangs from, up to the ceiling if there is one within 9 cells,
  // else a pair of iron knees under its ends. Drawn for planks in the chunk and below it, so a chain runs
  // on across a chunk's top edge.
  deckChains(t, xs, y, x0, top, W2, oy) {
    const I = this.deckColours().iron, ink = this.deckColours().ink;
    const F = (c, a, b, w, h) => { t.fillStyle = c; t.fillRect(a, b, w, h); };
    for (const sx of [x0 + 7, x0 + W2 - 8]) {
      const gx = Math.floor((sx + xs * T - 1 - x0) / T);
      let k = 0; while (k < 9 && !this.solid(gx, y - 1 - k)) k++;
      if (k < 9) {
        const ceil = Math.max(0, (y - k) * T - oy);
        for (let j = 0, cyy = top - 1; cyy > ceil; j++, cyy -= 4) {
          if (cyy - 5 > W) continue;
          if (j & 1) { F(I[0], sx - 1, cyy - 5, 3, 5); F(I[3], sx - 1, cyy - 5, 1, 4); F(ink, sx, cyy - 4, 1, 3); }
          else { F(I[0], sx, cyy - 5, 1, 5); F(I[3], sx, cyy - 5, 1, 1); }
        }
      } else if (top < W) {
        const d = sx < x0 + W2 / 2 ? 1 : -1;
        for (let q = 0; q < 9; q++) F(I[1], sx + d * q - (d < 0 ? 1 : 0), top + 9 + q, 2, 1);
      }
    }
  }

  // A platform in the biome's own build (biomes.js surface.deck), drawn whole across a run of n one-way
  // cells from (x0, top), W2 wide: a stone corbel slab, a lashed plank, a slimy slab, a brick corbel, a
  // lattice girder, a tracery shelf, a timber trestle, a chain-hung plank, a carved shelf, an iron grate,
  // a strapped bell-beam or a marble slab with gilt caps. Every one has a lit top edge you stand on, a
  // shadowed underside and something under it that says how it is held up.
  deckDraw(t, kind, xs, y, n, x0, top, W2, oy) {
    const C = this.deckColours(), S = C.stone, Wd = C.wood, I = C.iron, seed = this.seed;
    const F = (c, a, b, w, h) => { if (w > 0 && h > 0) { t.fillStyle = c; t.fillRect(a, b, w, h); } };
    const hs = (k, j = 0) => hash2(xs * 7 + j, y, seed + 500 + k);
    const x1 = x0 + W2;
    // butt joints along a run: each piece 'a'..'b' px long
    const joints = (a, b, k) => { const out = []; for (let x = x0 + 4 + ((hs(k) * a) | 0), j = 0; x < x1 - 6; x += a + ((hs(k + 1, j++) * (b - a)) | 0)) out.push(x); return out; };
    // where the supports go: in from each end, and every so often between
    const supports = (inset, every) => { const out = [x0 + inset], m = Math.max(0, Math.round((W2 - inset * 2) / every)); for (let k = 1; k < m; k++) out.push(Math.round(x0 + inset + (W2 - inset * 2) * k / m)); if (W2 > inset * 2 + 8) out.push(x1 - inset); return out; };
    const plank = (yy, h, P, k) => {
      F(P[1], x0, yy, W2, h); F(P[2], x0, yy + 1, W2, h - 2); F(P[4], x0, yy, W2, 1); F(P[3], x0, yy + 1, W2, 1); F(P[0], x0, yy + h - 1, W2, 1);
      for (let x = x0 + 3; x < x1 - 3; x += 3 + ((hash2(x, y, seed + 510 + k) * 9) | 0)) F(P[1], x, yy + 2 + ((hash2(x, y, seed + 511) * Math.max(1, h - 4)) | 0), 3 + ((hash2(x, y, seed + 512) * 8) | 0), 1);
      for (const j of joints(26, 48, k)) { F(P[0], j, yy + 1, 1, h - 1); F(P[3], j + 1, yy + 1, 1, h - 2); F(C.ink, j - 3, yy + 2, 1, 1); F(C.ink, j + 3, yy + h - 3, 1, 1); }
      F(P[0], x0, yy, 1, h); F(P[0], x1 - 1, yy, 1, h); F(P[3], x0 + 1, yy + 1, 1, h - 2);
    };
    switch (kind) {
      case 'corbel': {
        // a stone slab on stepped corbels
        F(S[0], x0, top, W2, 9); F(S[2], x0 + 1, top + 1, W2 - 2, 7); F(S[4], x0, top, W2, 1); F(S[3], x0 + 1, top + 1, W2 - 2, 1); F(S[1], x0 + 1, top + 6, W2 - 2, 2);
        for (const j of joints(30, 44, 1)) { F(S[0], j, top + 1, 1, 8); F(S[3], j + 1, top + 2, 1, 5); }
        for (let x = x0 + 2; x < x1 - 2; x += 2 + ((hash2(x, y, seed + 520) * 6) | 0)) if (hash2(x, y, seed + 521) < 0.4) F(hash2(x, y, seed + 522) < 0.5 ? S[1] : S[3], x, top + 3 + ((hash2(x, y, seed + 523) * 3) | 0), 1, 1);
        for (const sx of supports(4, 72)) for (let k = 0; k < 3; k++) {
          const w = 14 - k * 4, bx = sx === x0 + 4 ? sx : sx >= x1 - 4 ? sx - w : sx - (w >> 1), by = top + 9 + k * 4;
          F(S[0], bx, by, w, 4); F(S[2], bx + 1, by, w - 2, 3); F(S[3], bx + 1, by, w - 2, 1); F(S[1], bx + w - 2, by, 1, 3);
        }
        break;
      }
      case 'plank': {
        // two boards on a joist, lashed with rope at the ends and every few cells
        plank(top, 6, Wd, 2);
        F(Wd[0], x0 + 3, top + 6, W2 - 6, 5); F(Wd[2], x0 + 4, top + 6, W2 - 8, 3); F(Wd[3], x0 + 4, top + 6, W2 - 8, 1); F(Wd[0], x0 + 3, top + 10, W2 - 6, 1);
        for (const sx of supports(6, 60)) {
          const R2 = C.rope, rx = sx - 2;
          F(R2[0], rx - 1, top - 1, 7, 13);
          for (let k = 0; k < 12; k += 2) { F(R2[2], rx, top + k, 5, 1); F(R2[1], rx, top + k + 1, 5, 1); }
          F(R2[1], rx + 2, top + 12, 1, 3 + ((hash2(sx, y, seed + 530) * 4) | 0));
        }
        break;
      }
      case 'slimy': {
        // a slab of wet stone, moss along its top, slime hanging off its underside
        const M = C.slime;
        F(S[0], x0, top, W2, 10); F(S[2], x0 + 1, top + 1, W2 - 2, 7); F(S[4], x0 + 1, top, W2 - 2, 1); F(S[3], x0 + 1, top + 1, W2 - 2, 1); F(S[1], x0 + 1, top + 6, W2 - 2, 3);
        for (const j of joints(34, 50, 3)) { F(S[0], j, top + 1, 1, 9); F(S[3], j + 1, top + 2, 1, 4); }
        for (let x = x0 + 1; x < x1 - 1;) { const run = 3 + ((hash2(x, y, seed + 540) * 12) | 0); if (hash2(x, y, seed + 541) < 0.65) { F(M[1], x, top, Math.min(run, x1 - 1 - x), 2); F(M[2], x + 1, top, Math.max(1, Math.min(run, x1 - 1 - x) - 2), 1); if (run > 8) F(M[1], x + 2, top - 1, 2, 1); } x += run + 1; }
        for (let x = x0 + 3; x < x1 - 3; x += 3 + ((hash2(x, y, seed + 542) * 7) | 0)) {
          const len = 2 + ((hash2(x, y, seed + 543) * 9) | 0);
          F(M[0], x, top + 10, hash2(x, y, seed + 544) < 0.3 ? 2 : 1, len); F(M[2], x, top + 10 + len, 1, 1);
        }
        F(M[0], x0 + 1, top + 8, W2 - 2, 2);
        break;
      }
      case 'brickcorbel': {
        // a soldier course of brick, stood on end, over brick corbels stepped out of the wall
        F(S[0], x0, top, W2, 10);
        for (let x = x0 + 1, k = 0; x < x1 - 1; x += 6, k++) { const c = S[hash2(x, y, seed + 550) < 0.3 ? 1 : 2], w = Math.min(5, x1 - 1 - x); F(c, x, top + 1, w, 8); F(S[4], x, top, w, 1); F(S[3], x, top + 1, w, 1); F(S[0], x, top + 8, w, 1); }
        for (const sx of supports(3, 84)) for (let k = 0; k < 3; k++) {
          const w = 18 - k * 6, bx = sx === x0 + 3 ? sx : sx >= x1 - 3 ? sx - w : sx - (w >> 1), by = top + 10 + k * 5;
          F(S[0], bx, by, w, 5);
          for (let bb = bx + 1; bb < bx + w - 1; bb += 6) { F(S[2], bb, by, Math.min(5, bx + w - 1 - bb), 4); F(S[3], bb, by, Math.min(5, bx + w - 1 - bb), 1); }
        }
        break;
      }
      case 'girder': {
        // a riveted lattice girder: a top chord you stand on, a bottom chord, the lattice between them
        F(I[0], x0, top, W2, 5); F(I[2], x0, top + 1, W2, 3); F(I[4], x0, top, W2, 1); F(I[3], x0, top + 1, W2, 1);
        F(I[0], x0 + 2, top + 14, W2 - 4, 4); F(I[2], x0 + 2, top + 14, W2 - 4, 2); F(I[3], x0 + 2, top + 14, W2 - 4, 1);
        const P = 12;
        for (let x = x0 + 2; x < x1 - 2; x += P) {
          for (let k = 0; k < 9; k++) { const a = Math.round(x + k * (P / 2) / 9), b = Math.round(x + P - k * (P / 2) / 9); if (a < x1 - 2) { F(I[1], a, top + 5 + k, 2, 1); F(I[3], a, top + 5 + k, 1, 1); } if (b < x1 - 2) { F(I[1], b, top + 5 + k, 2, 1); F(I[3], b, top + 5 + k, 1, 1); } }
          F(C.ink, x, top + 2, 1, 1); F(I[4], x, top + 1, 1, 1); F(C.ink, x + (P >> 1), top + 15, 1, 1); F(I[4], x + (P >> 1), top + 14, 1, 1);
        }
        F(I[0], x0, top, 2, 18); F(I[3], x0, top, 1, 18); F(I[0], x1 - 2, top, 2, 18);
        break;
      }
      case 'tracery': {
        // a moulded stone shelf, openwork tracery under it: pointed lights with a trefoil head
        F(S[0], x0, top, W2, 8); F(S[2], x0 + 1, top + 1, W2 - 2, 6); F(S[4], x0, top, W2, 1); F(S[3], x0, top + 1, W2, 1); F(C.giltLo, x0 + 1, top + 4, W2 - 2, 1); F(S[1], x0 + 1, top + 6, W2 - 2, 1);
        const by = top + 8, bh = 12, P = 12;
        F(S[0], x0 + 2, by, W2 - 4, bh); F(S[2], x0 + 3, by, W2 - 6, bh - 1); F(S[1], x0 + 3, by + bh - 2, W2 - 6, 1);
        for (let x = x0 + 5; x + 8 <= x1 - 4; x += P) {
          // a lancet: an opening 6 wide, its head pointed, a trefoil cusp in the head
          const ox2 = x + 1;
          t.clearRect(ox2, by + 4, 6, bh - 6); t.clearRect(ox2 + 1, by + 3, 4, 1); t.clearRect(ox2 + 2, by + 2, 2, 1);
          F(S[2], ox2, by + 5, 1, 1); F(S[2], ox2 + 5, by + 5, 1, 1);
          F(S[1], ox2 - 1, by + 2, 1, bh - 4); F(S[3], ox2 + 6, by + 3, 1, bh - 5);
        }
        break;
      }
      case 'trestle': {
        // a plank deck on a trestle: a ledger under it, crossed legs to a foot rail at the ends and between
        plank(top, 5, Wd, 4);
        F(Wd[0], x0 + 2, top + 5, W2 - 4, 3); F(Wd[2], x0 + 3, top + 5, W2 - 6, 1);
        F(Wd[0], x0 + 4, top + 19, W2 - 8, 3); F(Wd[2], x0 + 5, top + 19, W2 - 10, 1);
        for (const sx of supports(8, 54)) {
          for (const d of [-1, 1]) this.bar(t, sx - 7 * d, top + 8, sx + 7 * d, top + 19, 3, Wd[1], Wd[3], Wd[0]);
          F(Wd[0], sx - 1, top + 12, 3, 3); F(C.iron[3], sx, top + 13, 1, 1);
        }
        break;
      }
      case 'chain': {
        // a strapped plank hung on chains from the ceiling (if there is one near), else on iron knees
        plank(top, 7, Wd, 5);
        F(Wd[0], x0 + 1, top + 7, W2 - 2, 2);
        for (const sx of [x0 + 7, x1 - 8]) { F(I[1], sx - 3, top - 1, 7, 10); F(I[3], sx - 3, top - 1, 7, 1); F(I[4], sx - 2, top + 1, 1, 1); F(I[4], sx + 2, top + 6, 1, 1); }
        this.deckChains(t, xs, y, x0, top, W2, oy);
        break;
      }
      case 'shelf': { R(x - S / 2 + 4, y + 4, S - 8, 3); R(x - S / 2 + 7, y + 7, 2, 5); R(x + S / 2 - 9, y + 7, 2, 5); let px = x - S / 2 + 8; for (let k = 0; k < 4 && px < x + S / 2 - 8; k++) { const ph = 5 + h(k) * 9, pw = 3 + h(k + 9) * 5; if (h(k + 20) < 0.5) { b.beginPath(); b.ellipse(px + pw / 2, y + 4 - ph / 2, pw / 2 + 1, ph / 2, 0, 0, TAU); b.fill(); } else R(px, y + 4 - ph, pw, ph); px += pw + 3; } break; }
      case 'window': { const ww = S * 0.5, wh = S * 0.7, x0 = x - ww / 2, y0 = y - wh / 2; b.lineWidth = 3; b.strokeRect(Math.round(x0), Math.round(y0), Math.round(ww), Math.round(wh)); for (let k = 1; k < 3; k++) R(x0 + k * ww / 3 - 1, y0, 2, wh); R(x0 - 3, y0 + wh, ww + 6, 3); break; }
      case 'chains': for (const dx of [-8, 7]) { const len = S * (0.5 + h(dx + 20) * 0.5); for (let yy = y - S / 2; yy < y - S / 2 + len; yy += 5) R(x + dx - 1, yy, 3, 4); } break;
      case 'pipes': {
        const y0 = y - S * 0.3, vx = x + (w.flip ? -S * 0.25 : S * 0.25);
        R(x - S / 2, y0, S, 5); R(vx - 2.5, y0, 5, S * 0.75);
        for (const fx of [x - S / 2 + 1, x + S / 2 - 4]) R(fx, y0 - 2, 3, 9);
        R(vx - 4.5, y0 + S * 0.75 - 3, 9, 3); R(vx - 4.5, y0 + S * 0.35, 9, 3);
        b.lineWidth = 2; b.beginPath(); b.arc(x - S * 0.15, y0 - 4, 4, 0, TAU); b.stroke(); R(x - S * 0.15 - 1, y0 - 4, 2, 5);
        break;
      }
      case 'shield': b.beginPath(); b.moveTo(x - 10, y - 12); b.lineTo(x + 10, y - 12); b.lineTo(x + 10, y + 1); b.quadraticCurveTo(x + 8, y + 10, x, y + 14); b.quadraticCurveTo(x - 8, y + 10, x - 10, y + 1); b.closePath(); b.fill(); R(x - 14, y - 4, 28, 2); break;
      case 'niche': { const ww = S * 0.42, base = y + S * 0.35, top = y - S * 0.2; b.lineWidth = 4; b.beginPath(); b.moveTo(x - ww / 2, base); b.lineTo(x - ww / 2, top); b.arc(x, top, ww / 2, Math.PI, 0); b.lineTo(x + ww / 2, base); b.stroke(); R(x - ww / 2 - 6, base, ww + 12, 4); b.beginPath(); b.ellipse(x, base - 7, 5, 7, 0, 0, TAU); b.fill(); R(x - 3, base - 17, 6, 4); break; }
      case 'tapestry': { const im = this.tint('banner'); if (im) this.drawPiece(b, im, x - im.width / 2, y - S / 2, im.width, Math.min(im.height, S), w.flip); break; }
      case 'grate': { const r = S * 0.34; b.lineWidth = 4; b.beginPath(); b.arc(x, y, r, 0, TAU); b.stroke(); b.lineWidth = 2; for (let k = -r + 6; k < r; k += 7) { const hh = Math.sqrt(Math.max(0, r * r - k * k)); R(x + k - 1, y - hh, 2, hh * 2); } break; }
      default: break;
    }
  }
  // Floor junk: ink pieces where the kit has them, else small shapes standing on the floor.
  floorPiece(b, j) {
    const im = (j.key === 'rubble' || j.key === 'bones') ? this.kit('kit/' + j.key, BACK_DARK) || this.tint(j.key) : null;
    const x = Math.round(j.x), y = j.y + 1, h = (k) => hash2(j.seed, k, 223);
    const R = (a, c, d, e) => b.fillRect(Math.round(a), Math.round(c), Math.round(d), Math.round(e));
    if (im) { const w = Math.round(im.width * j.scale), hh = Math.round(im.height * j.scale); this.drawPiece(b, im, x - w / 2, y + 1 - hh, w, hh, j.flip); return; }
    switch (j.key) {
      case 'pebbles': for (let k = 0; k < 3; k++) { b.beginPath(); b.ellipse(x - 6 + k * 6 + h(k) * 2, y - 2, 2 + h(k + 3) * 2, 2 + h(k + 6) * 1.5, 0, Math.PI, 0); b.fill(); } break;
      case 'skull': b.beginPath(); b.arc(x, y - 5, 4.5, 0, TAU); b.fill(); R(x - 3, y - 2, 6, 2); break;
      case 'pot': b.beginPath(); b.ellipse(x, y - 6, 5, 6, 0, 0, TAU); b.fill(); R(x - 3, y - 13, 6, 3); break;
      case 'plank': b.save(); b.translate(x, y - 2); b.rotate((h(1) - 0.5) * 0.5); R(-12, -2, 24, 3); b.restore(); break;
      case 'ingot': R(x - 6, y - 4, 12, 4); R(x - 4, y - 7, 9, 3); break;
      case 'candles': for (let k = 0; k < 3; k++) R(x - 5 + k * 4, y - 4 - h(k) * 7, 2, 4 + h(k) * 7); break;
      default: break;
    }
  }
  drawPiece(b, c, x, y, w, h, flip) {
    x = Math.round(x); y = Math.round(y);       // (callers draw in world space; the canvas clips)
    if (flip) { b.save(); b.translate(x + w, 0); b.scale(-1, 1); b.drawImage(c, 0, y, w, h); b.restore(); }
    else b.drawImage(c, x, y, w, h);
  }

  ladder(b, x, y, px, py) {
    const L = this.level;
    const leftL = isLadderTile(L.tile(x - 1, y)), rightL = isLadderTile(L.tile(x + 1, y));
    const wob = (k) => Math.round((hash2(x, y * 7 + k, 91) - 0.5) * 1.2);
    if (!leftL) b.fillRect(px + 4 + wob(0), py, 3, T);
    if (!rightL) b.fillRect(px + T - 7 + wob(1), py, 3, T);
    for (let k = 0; k < 3; k++) {
      const ry = py + 2 + k * 8 + wob(2 + k);
      b.fillRect(px + (leftL ? 0 : 5), ry, T - (leftL ? 0 : 5) - (rightL ? 0 : 5), 2);
    }
    // a lashing at each rung end now and then
    if (hash2(x, y, 93) < 0.4) { b.fillRect(px + 3, py + 9, 5, 3); b.fillRect(px + T - 8, py + 17, 5, 3); }
  }

  vine(b, x, y, px, py) {
    b.lineWidth = 3; b.lineCap = 'round';
    const sw = (k) => Math.sin((y + k) * 1.7 + x) * 4;
    b.beginPath(); b.moveTo(px + 12 + sw(0), py); b.quadraticCurveTo(px + 12 + sw(0.5) * 1.6, py + 12, px + 12 + sw(1), py + T); b.stroke();
    for (let k = 0; k < 3; k++) {
      const s = hash2(x, y * 3 + k, 2) < 0.5 ? -1 : 1, lx = px + 12 + sw(k / 3) + s * 4, ly = py + 4 + k * 8;
      b.beginPath(); b.ellipse(lx, ly, 4, 2, s * 0.6, 0, 6.3); b.fill();
    }
  }

  // ------------------------------------------------------------ the silhouette
  bakeFront(cx, cy, ch) {
    const L = this.level;
    const x0 = cx * CHUNK, y0 = cy * CHUNK, ox = x0 * T - PAD, oy = y0 * T - PAD;    // world px of the work canvas origin
    const F = this.field, M = this.work;
    // 1. the tile mask at pixel scale
    F.fill(0);
    const tx0 = x0 - 1, ty0 = y0 - 1, n = CHUNK + 2;
    for (let ty = ty0; ty < ty0 + n; ty++) for (let tx = tx0; tx < tx0 + n; tx++) {
      if (!this.solid(tx, ty)) continue;
      const sx = (tx - tx0) * T, sy = (ty - ty0) * T;
      for (let yy = sy; yy < sy + T; yy++) F.fill(1, yy * W + sx, yy * W + sx + T);
    }
    // 2. soften it: convex corners round off, inner corners fill in
    blur(F, M, 7); blur(F, M, 6);
    // 3. the edge: where the field crosses a half, pushed around by noise. Floors barely move.
    const s = this.seed;
    const n1 = lattice(ox, oy, 56, s), n2 = lattice(ox, oy, 19, s + 1), n3 = lattice(ox, oy, 7, s + 2);
    const t = this.tctx, img = t.createImageData(W, W), d = img.data, RK = this.rock;
    RK.fill(0);
    for (let y = 1; y < W - 1; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, f = F[i];
      let on;
      if (f > 0.78) on = true;                                // deep enough in the rock: always solid
      else if (f < 0.18) on = false;
      else {
        // which way the edge faces: floors barely move, walls a little, ceilings a lot; bites into
        // the rock go deeper than bulges out of it, so nothing grows into where he walks
        const gy = F[i + W] - F[i - W], gx = F[i + 1] - F[i - 1], k = 16;
        const floor = Math.min(1, Math.max(0, gy * k)), ceil = Math.min(1, Math.max(0, -gy * k)), wall = Math.min(1, Math.abs(gx) * k);
        const wx = x + ox, wy = y + oy;
        const nz = sample(n1, wx, wy) * 0.56 + sample(n2, wx, wy) * 0.3 + sample(n3, wx, wy) * 0.18;
        const flat = 1 - floor * 0.92;
        const ampOut = flat * (0.08 + wall * 0.36 + ceil * 0.7), ampIn = flat * (0.14 + wall * 0.85 + ceil * 0.85);
        on = f - 0.5 + nz * (nz > 0 ? ampOut : ampIn) > 0;
      }
      if (on) { d[i * 4 + 3] = 255; RK[i] = 1; }
    }
    t.putImageData(img, 0, 0);
    const t2 = this.tctx2; t2.clearRect(0, 0, W, W); t2.fillStyle = INK; t2.strokeStyle = INK; this.timber = false;
    // 4. what grows on the edges (on the rock's canvas), and the timber and iron (on the second)
    t.fillStyle = INK; t.strokeStyle = INK;
    const p = this.pal, growth = p.growth ?? 0.62, runs = new Set(), ledges = [], spikes = [];
    this.frontDressing(t, cx, cy, ox, oy);
    t.fillStyle = INK; t.strokeStyle = INK;
    for (let y = y0 - 1; y <= y0 + CHUNK; y++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
      if (x < 0 || y < 0 || x >= L.w || y >= L.h) continue;
      const i = y * L.w + x, tile = L.tiles[i];
      if (L.flags[i] & F_SECRET) continue;
      const px = x * T - ox, py = y * T - oy;
      if (isOneWayTile(tile)) {
        // a platform is drawn whole from where its run of one-way tiles starts
        let xs = x; while (isOneWayTile(L.tile(xs - 1, y))) xs--;
        const key = xs + ',' + y;
        if (!runs.has(key)) { runs.add(key); let n = 1; while (isOneWayTile(L.tile(xs + n, y))) n++; ledges.push([xs, y, n]); this.timber = true; }
      }
      else if (tile === SPIKE) { if (this.spikeArt(x, y)) spikes.push([x, y, px, py]); else this.spikes(t2, x, y, px, py); this.timber = true; }
      else if (tile === EMPTY && this.solid(x, y + 1) && !(L.flags[i] & F_LIQUID) && (!this.dec || this.dec.floorStamp[i])) this.floorGrowth(t, x, y, px, py, growth);
      if (!this.solid(x, y) && this.solid(x, y - 1) && !isOneWayTile(tile)) this.ceilingGrowth(t, x, y, px, py);
      if (!this.dec && !this.solid(x, y) && !isOneWayTile(tile) && hash2(x, y, 140) < 0.22) {
        if (this.solid(x - 1, y)) this.wallGrowth(t, x, y, px, py, 1);
        else if (this.solid(x + 1, y)) this.wallGrowth(t, x, y, px + T, py, -1);
      }
    }
    const deck = this.deckKind;
    if (!deck) for (const [xs, y, n] of ledges) if (!this.ledgeArt(xs, y)) this.ledge(t2, xs, y, n, ox, oy, true);
    // 5. one hard edge (whatever the paths half-covered becomes solid or nothing), then the colour
    const got = this.colourRock(t, ox, oy);
    ch.deep = got.deep ? this.maskCanvas(ch.deep, this.deepMask, '#ffffff', 0) : null;
    ch.glowF = got.glow ? this.maskCanvas(ch.glowF, this.glowMask, SLAG_CORE, 0.45) : null;
    this.colourTimber(t2);
    // the coloured pieces go on after the silhouettes are coloured: platforms, braces and foliage
    if (deck === 'chain') {
      // planks below the chunk whose chains rise into it
      for (let y = y0 + CHUNK + 1; y <= Math.min(L.h - 1, y0 + CHUNK + 10); y++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
        if (x < 0 || x >= L.w || !isOneWayTile(L.tile(x, y)) || isOneWayTile(L.tile(x - 1, y)) || (L.flag(x, y) & F_SECRET)) continue;
        let n = 1; while (isOneWayTile(L.tile(x + n, y))) n++;
        this.deckChains(t2, x, y, x * T - ox - 1, y * T - oy - 1, n * T + 2, oy);
      }
    }
    for (const [xs, y, n] of ledges) {
      if (deck && this.deckDraw(t2, deck, xs, y, n, xs * T - ox - 1, y * T - oy - 1, n * T + 2, oy)) continue;
      if (this.ledgeArt(xs, y)) this.ledge(t2, xs, y, n, ox, oy);
    }
    // painted spike clusters, one a cell, sunk a little into the floor, flipped now and then
    for (const [x, y, px, py] of spikes) { const im = this.spikeArt(x, y); this.drawPiece(t2, im, px + T / 2 - im.width / 2, py + T + 2 - im.height, im.width, im.height, hash2(x, y, 54) < 0.5); }
    this.frontKit(t, t2, cx, cy, ox, oy);
    // 6. the few things that must read on black: spike points and weak rock
    const glint = mixHex(p.rim, '#ffffff', 0.25), crack = mixHex(p.rim, INK, 0.55);
    for (let y = y0 - 1; y <= y0 + CHUNK; y++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
      const tile = L.tile(x, y);
      if (L.flag(x, y) & F_SECRET) continue;
      const px = x * T - ox, py = y * T - oy;
      if (tile === SPIKE && !this.spikeArt(x, y)) {
        t.fillStyle = glint;
        for (let k = 0; k < 3; k++) { const sx = px + 4 + k * 8, hh = 12 + ((hash2(x * 3 + k, y, 51) * 5) | 0); t.fillRect(sx, py + T - hh, 1, 4); }
      } else if (tile === BREAKABLE || tile === CRACKED) {
        t.strokeStyle = crack; t.lineWidth = 1;
        t.beginPath();
        let lx = px + 4 + hash2(x, y, 31) * 6, ly = py + 1;
        t.moveTo(lx, ly);
        for (let k = 1; k <= 4; k++) { lx += (hash2(x, y, 32 + k) - 0.5) * 12; ly = py + k * 5.5; t.lineTo(Math.round(lx) + 0.5, Math.round(ly) + 0.5); }
        t.moveTo(px + 14.5, py + 5.5); t.lineTo(px + 19.5, py + 11.5); t.lineTo(px + 16.5, py + 19.5);
        t.stroke();
      }
    }
    const f = ch.front.getContext('2d');
    f.clearRect(0, 0, CPX, CPX);
    // timber first, so platform ends run into the rock rather than over it
    if (this.timber) f.drawImage(this.tmp2, -PAD, -PAD);
    f.drawImage(this.tmp, -PAD, -PAD);
  }

  // A mask of the work canvas (W x W, a byte a pixel) cut to the chunk as a canvas in one colour, with a
  // halo of `halo` alpha one pixel round it; null when none of it falls inside the chunk.
  maskCanvas(c, mask, col, halo) {
    let any = false;
    for (let y = PAD; y < PAD + CPX && !any; y++) for (let x = PAD, i = y * W + PAD; x < PAD + CPX; x++, i++) if (mask[i]) { any = true; break; }
    if (!any) return null;
    if (!c) c = makeCanvas(CPX, CPX);
    const x = c.getContext('2d'), img = x.createImageData(CPX, CPX), d = img.data, [r, g, b] = hexToRgb(col), ha = Math.round(halo * 255);
    for (let y = 0; y < CPX; y++) for (let xx = 0; xx < CPX; xx++) {
      const i = (y + PAD) * W + xx + PAD, o = (y * CPX + xx) * 4;
      let a = mask[i];
      if (!a && ha && (mask[i - 1] || mask[i + 1] || mask[i - W] || mask[i + W])) a = ha;
      if (!a) continue;
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a;
    }
    x.putImageData(img, 0, 0);
    return c;
  }

  // The rock's colour, pixel by pixel, in the biome's own material (biomes.js surface.rock), in five parts:
  // - a ground lip on every top you can stand on, by kind (stone slabs or capstones, planks, a riveted iron
  //   band, a soldier course of bricks, marble with a gilt line, a moulded slab, wet stone with a sheen),
  //   wrapping down the side as an end cap where the top turns into a drop;
  // - a ceiling strip under every overhang: an edge catching a little bounce light, darker stones above;
  // - a worn edge along every other face, and the material's face behind it: hewn stones, courses of
  //   blocks (rough granite, brick in Flemish bond, ashlar, wet with drips), strata, flint cobbles, iron
  //   plates (with slag running in some seams), rubble or stacked timber, each piece in two values with a
  //   lit top, quietening the deeper it lies (measured on the tile grid, so chunks agree);
  // - past DEEP into the rock (pushed about by a slow noise) the rock stops: a dark line and a lighter rim
  //   on the back of the band, then nothing, so the depth beyond shows through (Terrain.drawDeep). The
  //   cut-away is written to this.deepMask, the slag's glowing core to this.glowMask; returns which it has.
  // Anything opaque that is not rock (grass, roots, moss, ivy) is a plant: dark, its upper edges lit.
  colourRock(t, ox, oy) {
    const im = t.getImageData(0, 0, W, W), q = im.data, q32 = new Uint32Array(q.buffer), RK = this.rock, Dd = this.dist, seed = this.seed;
    const n = W * W, P = this.rockLut || (this.rockLut = rockLut(this.rockCols)), M = this.rockMat, R = this.rockStyle;
    // distance to the air (a chamfer pass, capped), from the rock alone, so grass does not push the lip down
    for (let i = 0; i < n; i++) Dd[i] = RK[i] ? 40 : 0;
    for (let y = 1; y < W; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (Dd[i]) { let v = Dd[i]; const a = Dd[i - 1] + 1, b = Dd[i - W] + 1, c = Dd[i - W - 1] + 1, d = Dd[i - W + 1] + 1; if (a < v) v = a; if (b < v) v = b; if (c < v) v = c; if (d < v) v = d; Dd[i] = v; } }
    for (let y = W - 2; y >= 0; y--) for (let x = W - 2; x >= 1; x--) { const i = y * W + x; if (Dd[i]) { let v = Dd[i]; const a = Dd[i + 1] + 1, b = Dd[i + W] + 1, c = Dd[i + W + 1] + 1, d = Dd[i + W - 1] + 1; if (a < v) v = a; if (b < v) v = b; if (c < v) v = c; if (d < v) v = d; Dd[i] = v; } }
    // runs of rock: how far it is to the air straight up, down, left and right
    const U = this.runU, Dn = this.runD, Lf = this.runL, Rt = this.runR;
    for (let x = 0; x < W; x++) {
      let r = 0; for (let i = x; i < n; i += W) { r = RK[i] ? (r < 255 ? r + 1 : 255) : 0; U[i] = r; }
      r = 0; for (let i = n - W + x; i >= 0; i -= W) { r = RK[i] ? (r < 255 ? r + 1 : 255) : 0; Dn[i] = r; }
    }
    for (let y = 0; y < W; y++) {
      const row = y * W; let r = 0;
      for (let x = 0; x < W; x++) { const i = row + x; r = RK[i] ? (r < 255 ? r + 1 : 255) : 0; Lf[i] = r; }
      r = 0; for (let x = W - 1; x >= 0; x--) { const i = row + x; r = RK[i] ? (r < 255 ? r + 1 : 255) : 0; Rt[i] = r; }
    }
    // depth into the rock on the tile grid (so chunks agree): a chamfer distance from each cell's centre to
    // the nearest open cell, over the chunk and a margin as wide as the fog reaches, read bilinearly
    const nt = W / T, CAP = Math.ceil(FOG_FAR / T) + 1, nm = nt + CAP * 2, TD = this.tileDepth;
    const tx0 = Math.round(ox / T) - CAP, ty0 = Math.round(oy / T) - CAP;
    for (let j = 0; j < nm; j++) for (let i = 0; i < nm; i++) TD[j * nm + i] = this.solid(tx0 + i, ty0 + j) ? 999 : 0;
    const D1 = T, D2 = T * 1.414;
    for (let j = 1; j < nm; j++) for (let i = 1; i < nm - 1; i++) { const o = j * nm + i; let v = TD[o]; if (!v) continue; v = Math.min(v, TD[o - 1] + D1, TD[o - nm] + D1, TD[o - nm - 1] + D2, TD[o - nm + 1] + D2); TD[o] = v; }
    for (let j = nm - 2; j >= 0; j--) for (let i = nm - 2; i >= 1; i--) { const o = j * nm + i; let v = TD[o]; if (!v) continue; v = Math.min(v, TD[o + 1] + D1, TD[o + nm] + D1, TD[o + nm + 1] + D2, TD[o + nm - 1] + D2); TD[o] = v; }
    const depthAt = (x, y) => {
      const fx = x / T - 0.5 + CAP, fy = y / T - 0.5 + CAP, i0 = fx | 0, j0 = fy | 0, tx = fx - i0, ty = fy - j0, o = j0 * nm + i0;
      const a = TD[o] + (TD[o + 1] - TD[o]) * tx, b = TD[o + nm] + (TD[o + nm + 1] - TD[o + nm]) * tx;
      return a + (b - a) * ty - T / 2;
    };
    const DM = this.deepMask, GM = this.glowMask; DM.fill(0); GM.fill(0);
    let anyDeep = false, anyGlow = false;
    // the line of the cut-away, wandering like a broken edge
    const nw = lattice(ox, oy, 53, seed + 70), nw2 = lattice(ox, oy, 13, seed + 71);
    const face = this.facePattern(R, ox, oy), lip = this.lipPattern(R, M);
    const LIPD = { slab: [4, 3], capstone: [6, 2], wet: [4, 3], plank: [5, 1], iron: [6, 1], soldier: [9, 1], marble: [6, 1], moulding: [7, 1] }[M.lipKind] || [4, 3];
    const SEG = { capstone: 27, plank: 26, iron: 46, soldier: 7, marble: 41, moulding: 33 }[M.lipKind] || 13, SEGJ = SEG > 10 ? 5 : 0;
    const lipSeg = (wx) => { let k = Math.floor(wx / SEG); if (wx < k * SEG + ((hash2(k, 5, seed) * SEGJ) | 0)) k--; return k; };
    const LP = M.lip;
    for (let y = 0; y < W; y++) {
      const wy = y + oy;
      for (let x = 0, i = y * W; x < W; x++, i++) {
        if (!RK[i]) {
          if (q[i * 4 + 3] < 110) { q32[i] = 0; continue; }
          q32[i] = i < W || q[(i - W) * 4 + 3] < 110 ? P.plantHi : P.plant;
          continue;
        }
        const dd = Dd[i], u = U[i], dn = Dn[i], sd = Lf[i] < Rt[i] ? Lf[i] : Rt[i], wx = x + ox;
        // ---- the ground lip, and its end cap where the top turns down into a drop
        if (u <= 10) {
          const k = lipSeg(wx), depth = LIPD[0] + ((hash2(k, 6, seed) * LIPD[1]) | 0);
          if (sd <= 2 && u <= depth + 5) {
            q32[i] = u <= 1 ? LP[4] : u >= depth + 4 ? LP[0] : sd === 1 ? LP[3] : LP[2];
            continue;
          }
          if (u <= depth + 1) {
            const s0 = k * SEG + ((hash2(k, 5, seed) * SEGJ) | 0), v = lip(u, depth, wx, wx - s0, k, sd);
            if (v >= 0) q32[i] = LP[v];
            else if (v === -1) q32[i] = M.crust;
            else if (v === -2) { q32[i] = M.core; GM[i] = 255; anyGlow = true; }
            else if (v === -3) q32[i] = M.gilt;
            else q32[i] = v === -5 ? M.wet : M.rivet;
            continue;
          }
        }
        // ---- the strip under a ceiling
        if (dn <= 3 && u > 10) {
          if (dn === 1) { q32[i] = M.ceilEdge; continue; }
          const k = Math.floor((wx + (hash2(Math.floor(wx / 10), 9, seed) * 3 | 0)) / 10);
          q32[i] = dn === 3 || ((wx - k * 10) === 0 && sd > 3) ? M.ceilSeam : M.ceilBody;
          continue;
        }
        if (dd <= 1) { q32[i] = M.edge; continue; }
        // ---- the cut-away: past DEEP the rock is not drawn
        let dep = depthAt(x, y); if (dd > dep) dep = dd;
        const D = dep - DEEP - (sample(nw, wx, wy) * 0.75 + sample(nw2, wx, wy) * 0.25) * DEEP_WOB;
        if (D > 0) { q32[i] = D < 9 ? M.backShade[D < 3 ? 0 : D < 6 ? 1 : 2] : 0; DM[i] = 255; anyDeep = true; continue; }
        if (D > -1.5) { q32[i] = M.backLine; continue; }
        if (D > -3.5) { q32[i] = M.backRim; continue; }
        if (D > -5) { q32[i] = M.backRim2; continue; }
        if (dd === 2) { q32[i] = M.edge2; continue; }
        // ---- the face, quietening with depth
        const v = face(wx, wy, dd);
        if (v < 0) { if (v === -2) { q32[i] = M.core; GM[i] = 255; anyGlow = true; } else q32[i] = v === -3 ? M.rivet : M.crust; continue; }
        let fz = (dep - FACE_NEAR) / (DEEP - FACE_NEAR); fz = fz <= 0 ? 0 : fz >= 1 ? 7 : ((fz * (2 - fz)) * 7 + 0.5) | 0;
        q32[i] = M.face[fz * 32 + (v <= 0 ? 0 : v >= 1 ? 31 : (v * 31 + 0.5) | 0)];
      }
    }
    t.putImageData(im, 0, 0);
    return { deep: anyDeep, glow: anyGlow };
  }

  // The rock's face pattern for a chunk: (wx, wy, dd) -> a place on the material's ramp, 0 (mortar) to 1
  // (a lit top), or a special: -1 slag crust, -2 slag core, -3 a rivet head.
  facePattern(R, ox, oy) {
    const seed = this.seed + 400, H = hash2;
    const ng = lattice(ox, oy, 5, seed + 1), nb = lattice(ox, oy, 47, seed + 2);
    // two values inside every piece: small patches a step lighter or darker
    const two = (wx, wy) => { const m = sample(ng, wx, wy); return m > 0.42 ? 0.11 : m < -0.5 ? -0.12 : 0; };
    const big = (wx, wy) => sample(nb, wx, wy) * 0.08;
    const clamp01 = (v) => (v < 0.06 ? 0.06 : v > 1 ? 1 : v);
    switch (R.face) {
      case 'courses': {
        const bw = R.bw || 32, bh = R.bh || 16, mw = R.mortar ?? 1, flem = R.bond === 'flemish', wet = R.wet || 0, rough = R.rough || 0;
        return (wx, wy) => {
          const r = Math.floor(wy / bh), ly = wy - r * bh;
          const shift = ((r & 1) * bw * (flem ? 0.75 : 0.5) + (H(r, 3, seed) - 0.5) * 8) | 0;
          let j, lx, w;
          if (flem) { const unit = bw * 1.5, k = Math.floor((wx - shift) / unit), lu = wx - shift - k * unit; if (lu < bw) { j = k * 2; lx = lu; w = bw; } else { j = k * 2 + 1; lx = lu - bw; w = bw / 2; } }
          else {
            j = Math.floor((wx - shift) / bw); lx = wx - shift - j * bw; w = bw;
            if (H(j, r, seed + 17) < 0.28) { const cut = Math.round(bw * (0.38 + H(j, r, seed + 18) * 0.24)); if (lx >= cut) { lx -= cut; w = bw - cut; j += 7919; } else w = cut; }
          }
          // rough blocks: the joints wander a pixel, corners chip off
          let m = mw;
          if (rough) { const e = H(wx >> 2, r, seed + 41); m = mw + (e < 0.25 ? 1 : 0); if (lx < 3 && ly < 3 && lx + ly < 3 + (H(j, r, seed + 42) < 0.5 ? 1 : 0)) return 0; if (lx > w - 3 && ly > bh - 3 && H(j, r, seed + 43) < 0.4) return 0; }
          if (ly < m || lx < m) return 0;
          const hj = H(j, r, seed + 20);
          let v = 0.38 + (hj - 0.5) * 0.34 + big(wx, wy);
          if (flem && w < bw) v -= 0.12;                                   // the headers burnt darker
          if (ly < m + 1) v += 0.3; else if (ly < m + 2) v += 0.1;          // a lit top
          if (lx < m + 1) v += 0.1;
          if (ly >= bh - 1) v -= 0.2; if (lx >= w - 1) v -= 0.14;           // a shadowed foot and right side
          v += two(wx, wy);
          if (rough && H(wx, wy, seed + 44) < 0.05) v += 0.16;              // the granite's sparkle
          if (wet) {
            // drips down from the joint above, and the stone darker and wet toward its foot
            const c = wx >> 1, hd = H(c, r, seed + 50);
            if (hd < 0.1 * wet && ly < 2 + H(c, r, seed + 51) * bh) v -= 0.2;
            if (ly > bh - 4) v -= 0.08;
            if (ly === m + 1 && H(wx >> 3, r, seed + 52) < 0.5) v += 0.14;    // a wet sheen on its top
          }
          return clamp01(v);
        };
      }
      case 'strata': {
        // layers of soft stone laid down level, bending gently, split by joints, each layer lit on its top
        const nS = lattice(ox, oy, 90, seed + 5);
        return (wx, wy) => {
          const yy = wy + sample(nS, wx, wy) * 12, b = Math.floor(yy / 11), lb = yy - b * 11;
          if (lb < 1) return 0.02;
          const jw = 36 + ((H(b, 9, seed) * 40) | 0), jo = (H(b, 10, seed) * jw) | 0, jx = (wx + jo) % jw;
          if (jx < 1 && H(Math.floor((wx + jo) / jw), b, seed + 11) < 0.7) return 0.04;
          let v = 0.36 + (H(b, 7, seed) - 0.5) * 0.36 + big(wx, wy) + two(wx, wy);
          if (lb < 2) v += 0.28; else if (lb > 9) v -= 0.14;
          if (jx < 2) v += 0.08;
          return clamp01(v);
        };
      }
      case 'cobble': {
        // knapped flints set in a pale lime mortar: dark, glossy, rounded, each with a glint on its shoulder
        const SC = 11;
        return (wx, wy) => {
          const gx = Math.floor(wx / SC), gy = Math.floor(wy / SC);
          let d1 = 1e9, id = 0, fxB = 0, fyB = 0, rB = 0;
          for (let jy = -1; jy <= 1; jy++) for (let jx = -1; jx <= 1; jx++) {
            const cx = gx + jx, cy = gy + jy, fx = (cx + 0.2 + H(cx, cy, seed + 60) * 0.6) * SC - wx, fy = (cy + 0.2 + H(cx, cy, seed + 61) * 0.6) * SC - wy;
            const rr = 4.2 + H(cx, cy, seed + 62) * 1.8, d = Math.sqrt(fx * fx * 0.85 + fy * fy) / rr;
            if (d < d1) { d1 = d; id = cx * 7919 + cy; fxB = fx; fyB = fy; rB = rr; }
          }
          if (d1 > 1) return two(wx, wy) > 0 ? 0.04 : 0;
          let v = 0.3 + H(id, 3, seed) * 0.3;
          if (fyB > rB * 0.35 && fxB > -rB * 0.2 && d1 > 0.45) v += 0.42;    // the glint up on its shoulder (light from above)
          else if (fyB < -rB * 0.4) v -= 0.14;
          if (d1 > 0.85) v -= 0.1;
          return clamp01(v);
        };
      }
      case 'plates': {
        // riveted iron plates in staggered rows; some seams run with slag
        const bw = R.bw || 44, bh = R.bh || 30, slag = !!R.slag;
        return (wx, wy, dd) => {
          const r = Math.floor(wy / bh), ly = wy - r * bh, shift = (r & 1) * (bw >> 1), j = Math.floor((wx - shift) / bw), lx = wx - shift - j * bw;
          // a channel of slag along the foot of some plates (a plate's width long), now and then down a side
          if (slag && dd < 64) {
            if (H(j, r, seed + 70) < 0.13 && ly >= bh - 3 && lx >= 1) return ly === bh - 2 && H(wx >> 2, r, seed + 73) < 0.7 ? -2 : -1;
            if (H(j, r, seed + 71) < 0.06 && lx >= bw - 3 && ly >= 1) return lx === bw - 2 && H(wy >> 2, j, seed + 74) < 0.7 ? -2 : -1;
          }
          if (ly < 2 || lx < 2) return ly < 1 || lx < 1 ? 0 : 0.12;
          const hj = H(j, r, seed + 72);
          let v = 0.38 + (hj - 0.5) * 0.3 + big(wx, wy);
          if (ly === 2) v += 0.32; if (lx === 2) v += 0.14; if (ly >= bh - 1) v -= 0.22; if (lx >= bw - 1) v -= 0.16;
          // rivets every 7 px, 3 px in from the edges
          if ((ly === 4 || ly === bh - 4) && ((lx - 4) % 7) === 0 && lx < bw - 3) return -3;
          if ((ly === 5 || ly === bh - 3) && ((lx - 4) % 7) === 0 && lx < bw - 3) return 0.05;
          // a pressed panel in some, a scar or a streak of rust
          if (hj > 0.6 && lx > 7 && lx < bw - 7 && ly > 8 && ly < bh - 7) { if (ly === 9 || lx === 8) v -= 0.16; else if (ly === bh - 8 || lx === bw - 8) v += 0.14; }
          v += two(wx, wy) * 0.8;
          return clamp01(v);
        };
      }
      case 'rubble': {
        // rough rubble of all sizes in a deep mortar
        const SC = 17;
        return (wx, wy) => {
          const gx = Math.floor(wx / SC), gy = Math.floor(wy / SC);
          let d1 = 1e9, d2 = 1e9, id = 0, cyF = 0;
          for (let jy = -1; jy <= 1; jy++) for (let jx = -1; jx <= 1; jx++) {
            const cx = gx + jx, cy = gy + jy, fx = (cx + 0.1 + H(cx, cy, seed + 80) * 0.8) * SC - wx, fy = (cy + 0.1 + H(cx, cy, seed + 81) * 0.8) * SC - wy;
            const d = fx * fx + fy * fy * 1.4;
            if (d < d1) { d2 = d1; d1 = d; id = cx * 7919 + cy; cyF = fy; } else if (d < d2) d2 = d;
          }
          const gap = Math.sqrt(d2) - Math.sqrt(d1);
          if (gap < 1.8) return 0;
          let v = 0.26 + H(id, 3, seed) * 0.38 + two(wx, wy);
          if (gap < 3.2 && cyF > 2) v += 0.26; else if (gap < 3 && cyF < -2) v -= 0.14;
          return clamp01(v);
        };
      }
      case 'timber': {
        // squared timbers stacked on their sides: grain along them, butt joints, an iron dog across a joint
        return (wx, wy) => {
          let r = Math.floor(wy / 20), ly = wy - r * 20;
          const len = 70 + ((H(r, 1, seed + 90) * 70) | 0), off = (H(r, 2, seed + 90) * len) | 0, j = Math.floor((wx + off) / len), lx = wx + off - j * len;
          if (ly < 1 || lx < 1) return 0;
          let v = 0.38 + (H(j, r, seed + 91) - 0.5) * 0.3;
          if (ly === 1) v += 0.32; else if (ly === 2) v += 0.1; else if (ly >= 18) v -= 0.22;
          if (lx >= len - 1) v -= 0.16;
          // the grain: long thin lines, now darker, now lighter
          const g = Math.floor((ly + Math.sin((wx + j * 31) / 23) * 1.6) / 2.5);
          const gh = H(g, j * 13 + r, seed + 92);
          if (gh < 0.28) v -= 0.12; else if (gh > 0.86) v += 0.08;
          // a knot now and then
          const kx = (H(j, r, seed + 93) * (len - 20) + 10) | 0, ky = 6 + ((H(j, r, seed + 94) * 8) | 0);
          if (H(j, r, seed + 95) < 0.4) { const d = Math.hypot((lx - kx) * 0.7, ly - ky); if (d < 2.5) v -= 0.22; else if (d < 3.5) v += 0.1; }
          // an iron dog over some joints
          if (lx < 4 && ly > 4 && ly < 9 && H(j, r, seed + 96) < 0.5) return ly === 5 ? -3 : 0.1;
          return clamp01(v);
        };
      }
      default: {
        // hewn stones: irregular, from a cellular noise, lit on their tops
        const SC = 15;
        return (wx, wy) => {
          const gx = Math.floor(wx / SC), gy = Math.floor(wy / SC);
          let d1 = 1e9, d2 = 1e9, id = 0, cyF = 0;
          for (let jy = -1; jy <= 1; jy++) for (let jx = -1; jx <= 1; jx++) {
            const cx = gx + jx, cy = gy + jy;
            const fx = (cx + 0.15 + H(cx, cy, seed + 60) * 0.7) * SC - wx, fy = (cy + 0.15 + H(cx, cy, seed + 61) * 0.7) * SC - wy;
            const d = fx * fx + fy * fy * 1.6;
            if (d < d1) { d2 = d1; d1 = d; id = cx * 7919 + cy; cyF = fy; } else if (d < d2) d2 = d;
          }
          const gap = Math.sqrt(d2) - Math.sqrt(d1);
          if (gap < 1.4) return 0.02;
          let v = 0.28 + H(id, 3, seed) * 0.3 + two(wx, wy) + big(wx, wy);
          if (gap < 3 && cyF > 2) v += 0.24; else if (gap < 2.6 && cyF < -2) v -= 0.12;
          return clamp01(v);
        };
      }
    }
  }

  // The lip's pattern by kind: (u px down from the top, the lip's depth, wx, x into its segment, the segment,
  // px from a side) -> an index into the lip's five tones (0 under .. 4 lit top), or a special: -1 slag
  // crust, -2 slag core, -3 gilt, -4 a rivet or nail head.
  lipPattern(R, M) {
    const seed = this.seed + 500, H = hash2, slag = !!R.slag, kind = M.lipKind;
    switch (kind) {
      case 'plank': return (u, depth, wx, lx, k) => {
        if (lx === 0) return u <= 1 ? 2 : 0;                         // the gap between two boards
        if (u >= depth + 1) return 0; if (u === depth) return 1;
        if (lx === 2 && u === 3) return -4;                           // a nail at the board's end
        if (u === 1) return 4; if (u === 2) return 3;
        const g = H(wx >> 2, u, seed + k) < 0.3;
        return g ? 1 : (H(k, 3, seed) < 0.5 ? 2 : 3);
      };
      case 'iron': return (u, depth, wx, lx, k) => {
        if (u >= depth + 1) return 0;
        if (lx === 0 && u > 2) return 0;
        if (u === 1) return 4; if (u === 2) return 3; if (u === 3) return 1;
        if (slag && H(k, 2, seed) < 0.22 && u >= 3 && u <= 5 && lx > 3 && lx < 40) return u === 4 ? -2 : -1;
        if (u === 4 && (lx % 9) === 4) return -4;
        if (u === 5 && (lx % 9) === 4) return 0;
        return u === depth ? 1 : 2;
      };
      case 'soldier': return (u, depth, wx, lx, k) => {
        if (u >= depth) return 0;
        if (lx === 0) return u <= 1 ? 3 : 0;
        if (u === 1) return 4; if (u === 2) return 3;
        const h = H(k, 4, seed); let v = h < 0.25 ? 1 : h > 0.8 ? 3 : 2;
        if (lx === 6 || u === depth - 1) v = Math.max(1, v - 1);
        return v;
      };
      case 'marble': return (u, depth, wx, lx, k) => {
        if (u >= depth + 1) return 0;
        if (lx === 0 && u > 1) return 1;
        if (u === 1) return 4; if (u === 2) return 3; if (u === depth - 1) return -3; if (u === depth) return 1;
        const vein = Math.abs(Math.sin((wx + u * 3) / 7 + k)) < 0.18;
        return vein ? 2 : 3;
      };
      case 'moulding': return (u, depth, wx, lx) => {
        if (u >= depth + 1) return 0;
        if (lx === 0 && u > 2) return 1;
        return [4, 4, 3, 1, 3, 2, 2, 1][Math.min(7, u)];
      };
      default: return (u, depth, wx, lx, k) => {
        // stone slabs (capstones bigger and rounded at the joints; wet ones with a sheen on top)
        const seam = lx === 0, cap = kind === 'capstone';
        if (u >= depth) return 0;
        if (u === 1) return seam ? 2 : (cap && (lx === 1 || lx === 26) ? 3 : kind === 'wet' && H(wx >> 2, k, seed) < 0.6 ? -5 : 4);
        if (seam) return 1;
        if (u === 2) return 3;
        const tone = H(k, 7, seed);
        return H(wx, u, seed + 8) < 0.06 ? 1 : (u === 3 ? 3 : tone < 0.45 ? 2 : 3);
      };
    }
  }
  // Platforms, braces and spikes: dark timber, a lit top edge and a shadowed underside.
  colourTimber(t2) {
    if (!this.timber) return;
    const im = t2.getImageData(0, 0, W, W), q = im.data, C = this.rockCols;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      if (q[o + 3] < 110) { q[o + 3] = 0; continue; }
      const up = y > 0 && q[o - W * 4 + 3] >= 110, down = y < W - 1 && q[o + W * 4 + 3] >= 110;
      const c = !up ? C.woodHi : !down ? C.woodLo : C.wood;
      q[o] = c[0]; q[o + 1] = c[1]; q[o + 2] = c[2]; q[o + 3] = 255;
    }
    t2.putImageData(im, 0, 0);
  }

  // A platform from the kit for a run of n one-way tiles: its two ends, and as much of its middle as
  // the run needs. Which deck it is depends on the biome and the run.
  // The painted deck in colour, else (inked) its silhouette, which colourTimber then colours; with neither,
  // a deck drawn from shapes.
  spikeArt(x, y) { return this.kit('kit/spike_' + ((hash2(x, y, 53) * 8) | 0), SPIKE_DARK); }
  ledgeArt(xs, y) { return this.kit('kit/ledge_' + this.ledges[(hash2(xs, y, 77) * this.ledges.length) | 0], FRONT_DARK); }
  ledge(t, xs, y, n, ox, oy, inked) {
    const kind = this.ledges[(hash2(xs, y, 77) * this.ledges.length) | 0];
    const im = inked ? art('ink/ledge_' + kind) : this.ledgeArt(xs, y);
    if (!im) { for (let k = 0; k < n; k++) this.deck(t, xs + k, y, (xs + k) * T - ox, y * T - oy); return; }
    const W2 = n * T + 2, x0 = xs * T - ox - 1, top = y * T - oy - 1, iw = im.width, h = im.height;
    if (W2 <= iw) {
      const a = W2 >> 1;
      t.drawImage(im, 0, 0, a, h, x0, top, a, h);
      t.drawImage(im, iw - (W2 - a), 0, W2 - a, h, x0 + a, top, W2 - a, h);
    } else {
      const cap = 40, mid = iw - cap * 2, end = x0 + W2 - cap;
      t.drawImage(im, 0, 0, cap, h, x0, top, cap, h);
      for (let x = x0 + cap; x < end; x += mid) { const w = Math.min(mid, end - x); t.drawImage(im, cap, 0, w, h, x, top, w, h); }
      t.drawImage(im, iw - cap, 0, cap, h, end, top, cap, h);
    }
  }

  // The platform's colours, from what the biome is built of: its stone (the rock's tones, a step lighter
  // than the rock so a platform reads in front of it), timber, iron, marble, gilt, slime and rope.
  deckColours() {
    if (this.dk) return this.dk;
    const p = this.pal, R = this.rockStyle, rim = p.rim || '#ffffff';
    const grey = (hex, k) => { const [r, g, b] = hexToRgb(hex), l = Math.round(0.299 * r + 0.587 * g + 0.114 * b); return mixHex(hex, '#' + [l, l, l].map((v) => v.toString(16).padStart(2, '0')).join(''), k); };
    const t = R.tones || [mixHex(p.deep, p.wallLo || p.wall, 0.5), mixHex(p.wallHi || p.wall, p.haze, 0.25)];
    const lo = grey(t[0], 0.15), hi = grey(mixHex(t[0], t[1], 0.92), 0.2), mid = mixHex(lo, hi, 0.5);
    const tint = (L, k) => L.map((h) => mixHex(h, mid, k));
    const glow = p.glow || p.rim || '#88aa44';
    return (this.dk = {
      stone: [mixHex(lo, '#000000', 0.5), lo, mid, hi, mixHex(mixHex(hi, rim, 0.4), '#ffffff', 0.18)],
      wood: tint(LIP_WOOD, 0.1), iron: tint(LIP_IRON, 0.08), marble: tint(LIP_MARBLE, 0.05),
      gilt: GILT, giltHi: '#ffe7a0', giltLo: mixHex(GILT, '#3a2208', 0.55),
      slime: [mixHex(mixHex(glow, '#1e3a0c', 0.65), '#000000', 0.35), mixHex(mixHex(glow, '#3e6a16', 0.6), '#000000', 0.2), mixHex(mixHex(glow, '#9ac46a', 0.5), '#000000', 0.12)],
      rope: ['#2e2416', '#5e4e30', '#8e7a50'].map((h) => mixHex(h, mid, 0.15)),
      ink: mixHex(lo, '#000000', 0.75),
    });
  }

  // The chains a hung plank (deck 'chain') hangs from, up to the ceiling if there is one within 9 cells,
  // else a pair of iron knees under its ends. Drawn for planks in the chunk and below it, so a chain runs
  // on across a chunk's top edge.
  deckChains(t, xs, y, x0, top, W2, oy) {
    const I = this.deckColours().iron, ink = this.deckColours().ink;
    const F = (c, a, b, w, h) => { t.fillStyle = c; t.fillRect(a, b, w, h); };
    for (const sx of [x0 + 7, x0 + W2 - 8]) {
      const gx = Math.floor((sx + xs * T - 1 - x0) / T);
      let k = 0; while (k < 9 && !this.solid(gx, y - 1 - k)) k++;
      if (k < 9) {
        const ceil = Math.max(0, (y - k) * T - oy);
        for (let j = 0, cyy = top - 1; cyy > ceil; j++, cyy -= 4) {
          if (cyy - 5 > W) continue;
          if (j & 1) { F(I[0], sx - 1, cyy - 5, 3, 5); F(I[3], sx - 1, cyy - 5, 1, 4); F(ink, sx, cyy - 4, 1, 3); }
          else { F(I[0], sx, cyy - 5, 1, 5); F(I[3], sx, cyy - 5, 1, 1); }
        }
      } else if (top < W) {
        const d = sx < x0 + W2 / 2 ? 1 : -1;
        for (let q = 0; q < 9; q++) F(I[1], sx + d * q - (d < 0 ? 1 : 0), top + 9 + q, 2, 1);
      }
    }
  }

  // A platform in the biome's own build (biomes.js surface.deck), drawn whole across a run of n one-way
  // cells from (x0, top), W2 wide: a stone corbel slab, a lashed plank, a slimy slab, a brick corbel, a
  // lattice girder, a tracery shelf, a timber trestle, a chain-hung plank, a carved shelf, an iron grate,
  // a strapped bell-beam or a marble slab with gilt caps. Every one has a lit top edge you stand on, a
  // shadowed underside and something under it that says how it is held up.
  deckDraw(t, kind, xs, y, n, x0, top, W2, oy) {
    const C = this.deckColours(), S = C.stone, Wd = C.wood, I = C.iron, seed = this.seed;
    const F = (c, a, b, w, h) => { if (w > 0 && h > 0) { t.fillStyle = c; t.fillRect(a, b, w, h); } };
    const hs = (k, j = 0) => hash2(xs * 7 + j, y, seed + 500 + k);
    const x1 = x0 + W2;
    // butt joints along a run: each piece 'a'..'b' px long
    const joints = (a, b, k) => { const out = []; for (let x = x0 + 4 + ((hs(k) * a) | 0), j = 0; x < x1 - 6; x += a + ((hs(k + 1, j++) * (b - a)) | 0)) out.push(x); return out; };
    // where the supports go: in from each end, and every so often between
    const supports = (inset, every) => { const out = [x0 + inset], m = Math.max(0, Math.round((W2 - inset * 2) / every)); for (let k = 1; k < m; k++) out.push(Math.round(x0 + inset + (W2 - inset * 2) * k / m)); if (W2 > inset * 2 + 8) out.push(x1 - inset); return out; };
    const plank = (yy, h, P, k) => {
      F(P[1], x0, yy, W2, h); F(P[2], x0, yy + 1, W2, h - 2); F(P[4], x0, yy, W2, 1); F(P[3], x0, yy + 1, W2, 1); F(P[0], x0, yy + h - 1, W2, 1);
      for (let x = x0 + 3; x < x1 - 3; x += 3 + ((hash2(x, y, seed + 510 + k) * 9) | 0)) F(P[1], x, yy + 2 + ((hash2(x, y, seed + 511) * Math.max(1, h - 4)) | 0), 3 + ((hash2(x, y, seed + 512) * 8) | 0), 1);
      for (const j of joints(26, 48, k)) { F(P[0], j, yy + 1, 1, h - 1); F(P[3], j + 1, yy + 1, 1, h - 2); F(C.ink, j - 3, yy + 2, 1, 1); F(C.ink, j + 3, yy + h - 3, 1, 1); }
      F(P[0], x0, yy, 1, h); F(P[0], x1 - 1, yy, 1, h); F(P[3], x0 + 1, yy + 1, 1, h - 2);
    };
    switch (kind) {
      case 'corbel': {
        // a stone slab on stepped corbels
        F(S[0], x0, top, W2, 9); F(S[2], x0 + 1, top + 1, W2 - 2, 7); F(S[4], x0, top, W2, 1); F(S[3], x0 + 1, top + 1, W2 - 2, 1); F(S[1], x0 + 1, top + 6, W2 - 2, 2);
        for (const j of joints(30, 44, 1)) { F(S[0], j, top + 1, 1, 8); F(S[3], j + 1, top + 2, 1, 5); }
        for (let x = x0 + 2; x < x1 - 2; x += 2 + ((hash2(x, y, seed + 520) * 6) | 0)) if (hash2(x, y, seed + 521) < 0.4) F(hash2(x, y, seed + 522) < 0.5 ? S[1] : S[3], x, top + 3 + ((hash2(x, y, seed + 523) * 3) | 0), 1, 1);
        for (const sx of supports(4, 72)) for (let k = 0; k < 3; k++) {
          const w = 14 - k * 4, bx = sx === x0 + 4 ? sx : sx >= x1 - 4 ? sx - w : sx - (w >> 1), by = top + 9 + k * 4;
          F(S[0], bx, by, w, 4); F(S[2], bx + 1, by, w - 2, 3); F(S[3], bx + 1, by, w - 2, 1); F(S[1], bx + w - 2, by, 1, 3);
        }
        break;
      }
      case 'plank': {
        // two boards on a joist, lashed with rope at the ends and every few cells
        plank(top, 6, Wd, 2);
        F(Wd[0], x0 + 3, top + 6, W2 - 6, 5); F(Wd[2], x0 + 4, top + 6, W2 - 8, 3); F(Wd[3], x0 + 4, top + 6, W2 - 8, 1); F(Wd[0], x0 + 3, top + 10, W2 - 6, 1);
        for (const sx of supports(6, 60)) {
          const R2 = C.rope, rx = sx - 2;
          F(R2[0], rx - 1, top - 1, 7, 13);
          for (let k = 0; k < 12; k += 2) { F(R2[2], rx, top + k, 5, 1); F(R2[1], rx, top + k + 1, 5, 1); }
          F(R2[1], rx + 2, top + 12, 1, 3 + ((hash2(sx, y, seed + 530) * 4) | 0));
        }
        break;
      }
      case 'slimy': {
        // a slab of wet stone, moss along its top, slime hanging off its underside
        const M = C.slime;
        F(S[0], x0, top, W2, 10); F(S[2], x0 + 1, top + 1, W2 - 2, 7); F(S[4], x0 + 1, top, W2 - 2, 1); F(S[3], x0 + 1, top + 1, W2 - 2, 1); F(S[1], x0 + 1, top + 6, W2 - 2, 3);
        for (const j of joints(34, 50, 3)) { F(S[0], j, top + 1, 1, 9); F(S[3], j + 1, top + 2, 1, 4); }
        for (let x = x0 + 1; x < x1 - 1;) { const run = 3 + ((hash2(x, y, seed + 540) * 12) | 0); if (hash2(x, y, seed + 541) < 0.65) { F(M[1], x, top, Math.min(run, x1 - 1 - x), 2); F(M[2], x + 1, top, Math.max(1, Math.min(run, x1 - 1 - x) - 2), 1); if (run > 8) F(M[1], x + 2, top - 1, 2, 1); } x += run + 1; }
        for (let x = x0 + 3; x < x1 - 3; x += 3 + ((hash2(x, y, seed + 542) * 7) | 0)) {
          const len = 2 + ((hash2(x, y, seed + 543) * 9) | 0);
          F(M[0], x, top + 10, hash2(x, y, seed + 544) < 0.3 ? 2 : 1, len); F(M[2], x, top + 10 + len, 1, 1);
        }
        F(M[0], x0 + 1, top + 8, W2 - 2, 2);
        break;
      }
      case 'brickcorbel': {
        // a soldier course of brick, stood on end, over brick corbels stepped out of the wall
        F(S[0], x0, top, W2, 10);
        for (let x = x0 + 1, k = 0; x < x1 - 1; x += 6, k++) { const c = S[hash2(x, y, seed + 550) < 0.3 ? 1 : 2], w = Math.min(5, x1 - 1 - x); F(c, x, top + 1, w, 8); F(S[4], x, top, w, 1); F(S[3], x, top + 1, w, 1); F(S[0], x, top + 8, w, 1); }
        for (const sx of supports(3, 84)) for (let k = 0; k < 3; k++) {
          const w = 18 - k * 6, bx = sx === x0 + 3 ? sx : sx >= x1 - 3 ? sx - w : sx - (w >> 1), by = top + 10 + k * 5;
          F(S[0], bx, by, w, 5);
          for (let bb = bx + 1; bb < bx + w - 1; bb += 6) { F(S[2], bb, by, Math.min(5, bx + w - 1 - bb), 4); F(S[3], bb, by, Math.min(5, bx + w - 1 - bb), 1); }
        }
        break;
      }
      case 'girder': {
        // a riveted lattice girder: a top chord you stand on, a bottom chord, the lattice between them
        F(I[0], x0, top, W2, 5); F(I[2], x0, top + 1, W2, 3); F(I[4], x0, top, W2, 1); F(I[3], x0, top + 1, W2, 1);
        F(I[0], x0 + 2, top + 14, W2 - 4, 4); F(I[2], x0 + 2, top + 14, W2 - 4, 2); F(I[3], x0 + 2, top + 14, W2 - 4, 1);
        const P = 12;
        for (let x = x0 + 2; x < x1 - 2; x += P) {
          for (let k = 0; k < 9; k++) { const a = Math.round(x + k * (P / 2) / 9), b = Math.round(x + P - k * (P / 2) / 9); if (a < x1 - 2) { F(I[1], a, top + 5 + k, 2, 1); F(I[3], a, top + 5 + k, 1, 1); } if (b < x1 - 2) { F(I[1], b, top + 5 + k, 2, 1); F(I[3], b, top + 5 + k, 1, 1); } }
          F(C.ink, x, top + 2, 1, 1); F(I[4], x, top + 1, 1, 1); F(C.ink, x + (P >> 1), top + 15, 1, 1); F(I[4], x + (P >> 1), top + 14, 1, 1);
        }
        F(I[0], x0, top, 2, 18); F(I[3], x0, top, 1, 18); F(I[0], x1 - 2, top, 2, 18);
        break;
      }
      case 'tracery': {
        // a moulded stone shelf, openwork tracery under it: pointed lights with a trefoil head
        F(S[0], x0, top, W2, 8); F(S[2], x0 + 1, top + 1, W2 - 2, 6); F(S[4], x0, top, W2, 1); F(S[3], x0, top + 1, W2, 1); F(C.giltLo, x0 + 1, top + 4, W2 - 2, 1); F(S[1], x0 + 1, top + 6, W2 - 2, 1);
        const by = top + 8, bh = 12, P = 12;
        F(S[0], x0 + 2, by, W2 - 4, bh); F(S[2], x0 + 3, by, W2 - 6, bh - 1); F(S[1], x0 + 3, by + bh - 2, W2 - 6, 1);
        for (let x = x0 + 5; x + 8 <= x1 - 4; x += P) {
          // a lancet: an opening 6 wide, its head pointed, a trefoil cusp in the head
          const ox2 = x + 1;
          t.clearRect(ox2, by + 4, 6, bh - 6); t.clearRect(ox2 + 1, by + 3, 4, 1); t.clearRect(ox2 + 2, by + 2, 2, 1);
          F(S[2], ox2, by + 5, 1, 1); F(S[2], ox2 + 5, by + 5, 1, 1);
          F(S[1], ox2 - 1, by + 2, 1, bh - 4); F(S[3], ox2 + 6, by + 3, 1, bh - 5);
        }
        break;
      }
      case 'trestle': {
        // a plank deck on a trestle: a ledger under it, crossed legs to a foot rail at the ends and between
        plank(top, 5, Wd, 4);
        F(Wd[0], x0 + 2, top + 5, W2 - 4, 3); F(Wd[2], x0 + 3, top + 5, W2 - 6, 1);
        F(Wd[0], x0 + 4, top + 19, W2 - 8, 3); F(Wd[2], x0 + 5, top + 19, W2 - 10, 1);
        for (const sx of supports(8, 54)) {
          for (const d of [-1, 1]) this.bar(t, sx - 7 * d, top + 8, sx + 7 * d, top + 19, 3, Wd[1], Wd[3], Wd[0]);
          F(Wd[0], sx - 1, top + 12, 3, 3); F(C.iron[3], sx, top + 13, 1, 1);
        }
        break;
      }
      case 'chain': {
        // a strapped plank hung on chains from the ceiling (if there is one near), else on iron knees
        plank(top, 7, Wd, 5);
        F(Wd[0], x0 + 1, top + 7, W2 - 2, 2);
        const ends = [x0 + 7, x1 - 8];
        for (const sx of ends) {
          F(I[1], sx - 3, top - 1, 7, 10); F(I[3], sx - 3, top - 1, 7, 1); F(I[4], sx - 2, top + 1, 1, 1); F(I[4], sx + 2, top + 6, 1, 1);
          const gx = Math.floor((sx + xs * T - 1 - x0) / T);
          let k = 0; while (k < 9 && !this.solid(gx, y - 1 - k)) k++;
          if (k < 9) {
            // the links, up to the ceiling's underside (or the top of the work canvas)
            const ceil = Math.max(0, (y - k) * T - oy);
            for (let j = 0, cyy = top - 1; cyy > ceil; j++, cyy -= 4) {
              if (j & 1) { F(I[0], sx - 1, cyy - 5, 3, 5); F(I[3], sx - 1, cyy - 5, 1, 4); F(C.ink, sx, cyy - 4, 1, 3); }
              else { F(I[0], sx, cyy - 5, 1, 5); F(I[3], sx, cyy - 5, 1, 1); }
            }
          } else {
            for (let k = 0; k < 9; k++) { const d = sx < x0 + W2 / 2 ? 1 : -1; F(I[1], sx + d * k - (d < 0 ? 1 : 0), top + 9 + k, 2, 1); }
          }
        }
        break;
      }
      case 'shelf': {
        // a moulded oak shelf on carved scroll consoles
        F(Wd[0], x0, top, W2, 7); F(Wd[2], x0 + 1, top + 1, W2 - 2, 4); F(Wd[4], x0, top, W2, 1); F(Wd[3], x0, top + 1, W2, 1); F(Wd[1], x0 + 1, top + 4, W2 - 2, 1); F(Wd[3], x0 + 1, top + 5, W2 - 2, 1);
        for (const sx of supports(6, 60)) {
          const cx2 = sx - 2;
          // a console: a block under the shelf curling in to a scroll at its foot
          F(Wd[0], cx2 - 1, top + 7, 7, 4); F(Wd[2], cx2, top + 7, 5, 3); F(Wd[3], cx2, top + 7, 5, 1);
          F(Wd[0], cx2, top + 11, 5, 5); F(Wd[2], cx2 + 1, top + 11, 3, 4);
          F(Wd[0], cx2 + 1, top + 16, 3, 3); F(Wd[3], cx2 + 2, top + 16, 1, 1); F(Wd[0], cx2 + 3, top + 18, 3, 2); F(Wd[3], cx2 + 4, top + 18, 1, 1);
          F(C.gilt, cx2 + 2, top + 9, 1, 1);
        }
        break;
      }
      case 'grate': {
        // a cast-iron grate, see-through between its bars, on triangular knees
        F(I[0], x0, top, W2, 8); F(I[2], x0, top + 1, W2, 1); F(I[4], x0, top, W2, 1); F(I[1], x0, top + 6, W2, 2);
        for (let x = x0 + 3; x < x1 - 4; x += 4) { t.clearRect(x, top + 2, 2, 4); }
        for (let x = x0 + 2; x < x1 - 3; x += 4) F(I[3], x, top + 2, 1, 4);
        for (let x = x0 + 24; x < x1 - 10; x += 24) { F(I[0], x, top + 1, 2, 7); F(I[3], x, top + 1, 1, 6); }
        for (const sx of [x0 + 3, x1 - 13]) { const d = sx === x0 + 3 ? 1 : -1, bx = d > 0 ? sx : sx + 10; for (let k = 0; k < 10; k++) { const w = 10 - k; F(I[1], d > 0 ? bx : bx - w, top + 8 + k, w, 1); F(I[3], d > 0 ? bx : bx - w, top + 8 + k, 1, 1); } F(C.ink, bx + (d > 0 ? 2 : -3), top + 10, 1, 1); }
        break;
      }
      case 'bellbeam': {
        // a heavy oak beam from the bell frame: strapped with iron, bolted, a hook under it now and then
        F(Wd[0], x0, top, W2, 13); F(Wd[2], x0 + 1, top + 1, W2 - 2, 10); F(Wd[4], x0, top, W2, 1); F(Wd[3], x0 + 1, top + 1, W2 - 2, 1); F(Wd[1], x0 + 1, top + 9, W2 - 2, 3);
        for (let x = x0 + 2; x < x1 - 4; x += 2 + ((hash2(x, y, seed + 560) * 5) | 0)) F(Wd[1], x, top + 3 + ((hash2(x, y, seed + 561) * 6) | 0), 4 + ((hash2(x, y, seed + 562) * 14) | 0), 1);
        for (const sx of supports(9, 40)) { F(I[1], sx - 2, top - 1, 5, 15); F(I[3], sx - 2, top - 1, 5, 1); F(I[2], sx - 2, top, 1, 14); F(I[4], sx, top + 3, 1, 1); F(I[4], sx, top + 9, 1, 1); }
        if (W2 > 60 && hs(9) < 0.6) { const hx = x0 + ((W2 * (0.3 + hs(10) * 0.4)) | 0); F(I[1], hx, top + 13, 2, 4); F(I[1], hx - 2, top + 16, 2, 3); F(I[1], hx - 2, top + 18, 5, 1); F(I[3], hx, top + 13, 1, 3); }
        break;
      }
      case 'marble': {
        // a slab of white marble, veined, a moulding under its lip, gilt caps at both ends
        const Mb = C.marble;
        F(Mb[1], x0, top, W2, 9); F(Mb[3], x0 + 1, top + 1, W2 - 2, 5); F(Mb[4], x0, top, W2, 1); F(Mb[2], x0 + 1, top + 5, W2 - 2, 1); F(Mb[1], x0 + 1, top + 6, W2 - 2, 2);
        for (let k = 0; k < Math.max(1, W2 / 30); k++) { let vx = x0 + 8 + ((hs(20 + k) * (W2 - 16)) | 0); for (let yy = top + 1; yy < top + 7; yy++) { F(Mb[2], vx, yy, 1, 1); vx += hash2(vx, yy, seed + 570) < 0.6 ? 1 : 0; } }
        F(Mb[0], x0 + 3, top + 9, W2 - 6, 3); F(Mb[2], x0 + 3, top + 9, W2 - 6, 1); F(Mb[0], x0 + 6, top + 12, W2 - 12, 1);
        for (const ex of [x0, x1 - 7]) { F(C.giltLo, ex, top, 7, 12); F(C.gilt, ex + 1, top, 5, 10); F(C.giltHi, ex + 1, top, 5, 1); F(C.giltLo, ex + 2, top + 4, 3, 3); F(C.giltHi, ex + 3, top + 5, 1, 1); }
        break;
      }
      default: return false;
    }
    return true;
  }

  // In the play layer, from the decor pass: foliage on vegetation cells (a little turned and scaled),
  // moss under them, ivy down wall faces, leaves on platforms, and braces across big inner corners.
  frontDressing(t, cx, cy, ox, oy) {
    if (!this.dec) return;
    const B = this.bucket(cx, cy);
    t.save(); t.translate(-ox, -oy); t.fillStyle = INK; t.strokeStyle = INK;
    for (const v of B.veg || []) {
      if (v.kind === 'moss') { for (let k = -5; k <= 5; k += 1.5) this.strand(t, v.x + k, v.y - 2, (hash2(v.seed, k * 3, 5) - 0.5) * 3, 2 + v.len * Math.cos(k / 6 * Math.PI / 2) * hash2(v.seed, k * 7, 6), 1.1); continue; }
      if (this.kit('kit/' + v.key)) continue;           // drawn in colour by frontKit
      const im = art('ink/' + v.key); if (!im) continue;
      const w = Math.round(im.width * v.scale * 0.8), h = Math.round(im.height * v.scale * 0.8);
      t.save(); t.translate(Math.round(v.x), v.y + 3); t.rotate(v.rot); if (v.flip) t.scale(-1, 1);
      t.drawImage(im, -w / 2, -h, w, h); t.restore();
    }
    for (const w of B.ivy || []) this.wallGrowth(t, w.seed, w.y, w.x, w.y, w.dir, w.len);
    for (const l of B.leaves || []) for (let k = 0; k < l.n; k++) {
      const lx = l.x * T + 3 + hash2(l.seed, k, 7) * (T - 6), ly = l.y * T + 6 + hash2(l.seed, k, 8) * 3, s = hash2(l.seed, k, 9) < 0.5 ? -1 : 1;
      this.strand(t, lx, ly, s * 2, 4 + hash2(l.seed, k, 10) * 8, 1.2);
      t.beginPath(); t.ellipse(lx + s * 2, ly + 5 + hash2(l.seed, k, 11) * 5, 2.4, 1.4, s * 0.7, 0, TAU); t.fill();
    }
    t.restore();
    const t2 = this.tctx2;
    t2.save(); t2.translate(-ox, -oy); t2.fillStyle = INK; t2.strokeStyle = INK;
    for (const c of B.beams || []) { if (!this.kit('kit/brace_small')) this.brace(t2, c); this.timber = true; }
    t2.restore();
  }
  // The coloured pieces of the play layer, put on after the silhouettes are coloured: foliage on the rock
  // (tinted like the rest of the kit, darkened as the rock is) and timber braces in the inner corners.
  frontKit(t, t2, cx, cy, ox, oy) {
    if (!this.dec) return;
    const B = this.bucket(cx, cy);
    t.save(); t.translate(-ox, -oy);
    for (const v of B.veg || []) {
      if (v.kind === 'moss') continue;
      const im = this.kit('kit/' + v.key, FRONT_DARK); if (!im) continue;
      const w = Math.round(im.width * v.scale * 0.8), h = Math.round(im.height * v.scale * 0.8);
      t.save(); t.translate(Math.round(v.x), v.y + 3); t.rotate(v.rot); if (v.flip) t.scale(-1, 1);
      t.drawImage(im, -w / 2, -h, w, h); t.restore();
    }
    t.restore();
    t2.save(); t2.translate(-ox, -oy);
    for (const c of B.beams || []) {
      const im = this.kit(c.big ? 'kit/brace_big' : 'kit/brace_small', FRONT_DARK); if (!im) continue;
      // painted with its post on the left: turned round for a wall on the right
      this.drawPiece(t2, im, c.dir > 0 ? c.wall - 3 : c.wall - im.width + 3, c.top - 3, im.width, im.height, c.dir < 0);
    }
    t2.restore();
  }
  // A timber brace across an inner corner: a diagonal strut from the wall to the ceiling, with a bracket.
  brace(t, c) {
    const L = c.big ? 2.3 * T : 1.4 * T, d = c.dir, wx = c.wall, ty = c.top, w = c.big ? 5 : 4;
    t.save(); t.lineCap = 'butt';
    t.lineWidth = w; t.beginPath(); t.moveTo(wx, ty + L); t.lineTo(wx + d * L, ty); t.stroke();
    t.lineWidth = 3; t.beginPath(); t.moveTo(wx, ty + 2); t.lineTo(wx + d * (L + 4), ty + 2); t.stroke();
    t.beginPath(); t.moveTo(wx + 2 * d, ty); t.lineTo(wx + 2 * d, ty + L + 4); t.stroke();
    // pegs where the strut meets the beams
    t.fillRect(Math.round(wx + d * L - (d > 0 ? 3 : 0)), ty, 3, 5); t.fillRect(Math.round(wx + (d > 0 ? 0 : -5)), Math.round(ty + L - 3), 5, 3);
    t.restore();
  }

  // A timber deck (used only when the kit is missing): boards with gaps and a beam under them.
  deck(t, x, y, px, py) {
    const L = this.level;
    const lp = isOneWayTile(L.tile(x - 1, y)), rp = isOneWayTile(L.tile(x + 1, y));
    const wob = (k) => (hash2(x, y, 41 + k) < 0.3 ? 1 : 0);
    for (let k = 0; k < 4; k++) {
      const bx = px + k * 6, top = py - wob(k);
      t.fillRect(bx, top, 5, 5 + wob(k + 4));
    }
    t.fillRect(px, py + 2, T, 2);                         // the boards meet over a stringer
    t.fillRect(px, py + 7, T, 2);                         // the beam below
    t.fillRect(px + 3, py + 5, 2, 3); t.fillRect(px + 15, py + 5, 2, 3);
    if (!lp && !this.solid(x - 1, y)) { t.fillRect(px - 1, py - 2, 3, 12); t.fillRect(px - 2, py + 9, 5, 2); }
    if (!rp && !this.solid(x + 1, y)) { t.fillRect(px + T - 2, py - 2, 3, 12); t.fillRect(px + T - 3, py + 9, 5, 2); }
    // a rag or a coil of rope over the side now and then
    if (hash2(x, y, 47) < 0.18) { const rx = px + 6 + ((hash2(x, y, 48) * 10) | 0); t.fillRect(rx, py + 9, 2, 4 + ((hash2(x, y, 49) * 6) | 0)); }
  }

  spikes(t, x, y, px, py) {
    for (let k = 0; k < 3; k++) {
      const sx = px + 4 + k * 8, hh = 13 + ((hash2(x * 3 + k, y, 51) * 5) | 0), lean = (hash2(x, y * 3 + k, 52) - 0.5) * 3;
      t.beginPath(); t.moveTo(sx - 4, py + T + 2); t.lineTo(sx + lean, py + T - hh - 1); t.lineTo(sx + 4, py + T + 2); t.closePath(); t.fill();
    }
  }

  // Grass in tufts of tapered, curving blades; now and then a pebble, a fern or a stalk.
  floorGrowth(t, x, y, px, py, growth) {
    const h = hash2(x, y, 61), base = py + T + 1;
    if (h < growth) {
      const clumps = 2 + ((h * 97) | 0) % 2;
      for (let c = 0; c < clumps; c++) {
        const cx = px + 3 + hash2(x, y, 60 + c) * 18, nb = 3 + ((hash2(x, y, 63 + c) * 5) | 0);
        for (let k = 0; k < nb; k++) {
          const bx = cx + (k - nb / 2) * 1.6, tall = 3 + hash2(x * 5 + k, y, 66 + c) * (k === (nb >> 1) ? 11 : 7);
          const lean = (k - nb / 2) * 0.9 + (hash2(x, y * 9 + k, 69) - 0.5) * 3;
          this.blade(t, bx, base, lean, tall, 1.6);
        }
      }
    }
    const r = hash2(x, y, 72);
    if (r < 0.09) { t.beginPath(); t.ellipse(px + 4 + r * 160, base - 1, 2.5 + r * 12, 2 + r * 8, 0, Math.PI, 0); t.fill(); }
    else if (r > 0.94) this.fern(t, px + 12, base, hash2(x, y, 73) < 0.5 ? -1 : 1);
    else if (r > 0.9) {                                   // a tall stalk with a seed head
      const sx = px + 6 + (r - 0.9) * 300, tall = 12 + (r - 0.9) * 200;
      this.blade(t, sx, base, 2, tall, 1.4);
      t.beginPath(); t.ellipse(sx + 2, base - tall, 1.6, 3, 0.3, 0, 6.3); t.fill();
    }
  }
  blade(t, bx, base, lean, tall, w) {
    t.beginPath();
    t.moveTo(bx - w / 2, base);
    t.quadraticCurveTo(bx - w / 4 + lean * 0.3, base - tall * 0.6, bx + lean, base - tall);
    t.quadraticCurveTo(bx + w / 4 + lean * 0.3, base - tall * 0.6, bx + w / 2, base);
    t.closePath(); t.fill();
  }
  fern(t, fx, base, dir) {
    for (let f = 0; f < 4; f++) {
      const ang = -Math.PI / 2 + dir * (0.25 + f * 0.32), len = 13 - f * 2;
      const ex = fx + Math.cos(ang) * len, ey = base + Math.sin(ang) * len;
      t.lineWidth = 1.4; t.beginPath(); t.moveTo(fx, base); t.quadraticCurveTo(fx + Math.cos(ang) * len * 0.5, base + Math.sin(ang) * len * 0.3 - 3, ex, ey); t.stroke();
      for (let l = 2; l < 6; l++) {
        const k = l / 6, lx = fx + (ex - fx) * k, ly = base + (ey - base) * k - Math.sin(k * Math.PI) * 3;
        t.beginPath(); t.ellipse(lx, ly - 1.5, 1.2, 2.6 - k, ang + 1.2, 0, 6.3); t.fill();
      }
    }
  }

  // Under ceilings: roots and creepers, stalactites, beards of moss.
  ceilingGrowth(t, x, y, px, py) {
    const h = hash2(x, y, 81);
    const top = py - 3;
    if (h < 0.34) {                                       // roots: curving strands, some forking
      const nr = 1 + ((h * 40) | 0) % 3;
      for (let k = 0; k < nr; k++) {
        const rx = px + 3 + hash2(x, y, 82 + k) * 18, len = 6 + hash2(x, y, 85 + k) * (k === 0 ? 26 : 14), sway = (hash2(x, y, 88 + k) - 0.5) * 10;
        this.strand(t, rx, top, sway, len, 2.2);
        if (len > 18) this.strand(t, rx + sway * 0.4, top + len * 0.5, sway * 0.8 + 3, len * 0.4, 1.3);
        if (hash2(x, y, 91 + k) < 0.4) { t.beginPath(); t.ellipse(rx + sway, top + len, 1.8, 2.8, 0.4, 0, 6.3); t.fill(); }
      }
    } else if (h < 0.5) {                                 // stalactites
      const ns = 2 + ((h * 60) | 0) % 2;
      for (let k = 0; k < ns; k++) {
        const sx = px + 2 + hash2(x, y, 95 + k) * 20, len = 4 + hash2(x, y, 98 + k) * 10, w = 2 + len * 0.25;
        t.beginPath(); t.moveTo(sx - w, top); t.lineTo(sx + (hash2(x, y, 99 + k) - 0.5) * 2, top + len + 3); t.lineTo(sx + w, top); t.closePath(); t.fill();
      }
    } else if (h < 0.62) {                                // a beard of moss
      const mx = px + 2 + hash2(x, y, 102) * 8, mw = 8 + hash2(x, y, 103) * 10;
      for (let k = 0; k < mw; k += 1.5) this.strand(t, mx + k, top, (hash2(x * 3, y + k, 104) - 0.5) * 3, 3 + hash2(x + k, y, 105) * 9 * Math.sin((k / mw) * Math.PI), 1.1);
    }
  }
  strand(t, sx, sy, sway, len, w) {
    t.beginPath();
    t.moveTo(sx - w / 2, sy);
    t.quadraticCurveTo(sx + sway * 0.2 - w / 4, sy + len * 0.55, sx + sway, sy + len);
    t.quadraticCurveTo(sx + sway * 0.2 + w / 4, sy + len * 0.55, sx + w / 2, sy);
    t.closePath(); t.fill();
  }

  // Ivy clinging to a wall: a stem down the face with leaves.
  wallGrowth(t, x, y, wx, py, dir, len = 10 + hash2(x, y, 141) * 22) {
    const sy = py + hash2(x, y, 142) * 6;
    t.lineWidth = 1.3; t.beginPath(); t.moveTo(wx, sy); t.quadraticCurveTo(wx + dir * 5, sy + len * 0.5, wx + dir * 2, sy + len); t.stroke();
    for (let l = 3; l < len; l += 4) {
      const k = l / len, lx = wx + dir * (2 + Math.sin(k * Math.PI) * 3);
      t.beginPath(); t.ellipse(lx + dir * 2, sy + l, 2.2, 1.4, dir * 0.6, 0, 6.3); t.fill();
    }
  }
}
