// Tile vocabulary shared by the generator, the physics and the renderer.

export const T = 24;                 // tile size in world pixels

export const EMPTY = 0;
export const SOLID = 1;
export const ONEWAY = 2;             // jump-through platform (solid from above only)
export const LADDER = 3;             // climbable, not solid
export const LADDER_TOP = 4;         // ladder cell that is also a one-way platform
export const SPIKE = 5;              // floor hazard
export const BREAKABLE = 6;          // cracked wall, solid until struck
export const CRACKED = 7;            // cracked floor, solid until ground-slammed (needs the Breaker sigil)
export const ROLLGAP = 8;            // [m] roll-only gap ('r'): blocks walking, standing and jumping; only the dodge roll passes
export const INVISIBLE = 9;          // [m] invisible wall ('i'): solid, never drawn (irregular room outlines, hidden seams)

export const isSolidTile = (t) => t === SOLID || t === BREAKABLE || t === CRACKED || t === ROLLGAP || t === INVISIBLE;
// solid and drawn: the kit's "drawn wall" bit, which terrain art, decor and lighting test
export const isDrawnSolid = (t) => t === SOLID || t === BREAKABLE || t === CRACKED;
export const isOneWayTile = (t) => t === ONEWAY || t === LADDER_TOP;
export const isLadderTile = (t) => t === LADDER || t === LADDER_TOP;

// Per-cell flags (level.flags)
export const F_BACK = 1;             // interior back wall behind this cell
export const F_SECRET = 2;           // hidden until discovered
export const F_LIQUID = 4;           // brine: slows and poisons
export const F_VINE = 8;             // ladder grown by the Rootcall sigil
export const F_DARK = 16;            // extra dark (deep interior)
export const F_NOMOB = 32;           // [m] a no-enemy zone: the generator spawns no enemy here

// Template glyphs. Anything not listed here is a marker that sits on an empty interior cell.
export const GLYPH_TILE = {
  '#': SOLID, '.': EMPTY, ',': EMPTY, ' ': EMPTY, '=': ONEWAY, 'H': LADDER, '^': SPIKE, '%': BREAKABLE, '_': CRACKED, '~': EMPTY,
  'x': EMPTY,                         // [m] open floor in a no-enemy zone
  'r': ROLLGAP, 'i': INVISIBLE,       // [m] the kit's collision codes 5 and 4
};
