# Tollbound

An original roguevania action-platformer for the browser. A drowned belfry-citadel reshuffles itself every time
you die; you play the Sexton, climbing it to silence the bell.

It is built in the tradition of permadeath action-platformers with pattern-based combat and branching biome
routes. The name, hero, world, enemies, bosses, items and art are its own.

**Look.** Three depth planes: the terrain is a near-black silhouette drawn with the 16-tile corner-matched set in
`assets/source_tiles`, in that set's own colours, with only a thin lit rim and grass on surfaces that face up; behind
the play space stand piers, arches and stretches of saturated wall; behind those, painted parallax layers per biome
(blue vaults, sunset ramparts, toxic sump, red foundry, violet reliquary, moonlit crown, overgrown cloister). Lamps
glow behind the actors so the silhouette stays clean. Characters and sound are drawn and synthesised in code for
now; see **Art** below for everything else.

No dependencies, no build step needed to play: plain ES modules and a 2D canvas.

## Play

```bash
npm start
```

Then open http://localhost:8080. Or build one self-contained file you can open straight from disk or host anywhere:

```bash
npm run build
```

This writes `dist/tollbound.html`.

## Controls

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Move, climb, look | A D / arrows, W S | Stick | Pad |
| Jump (twice in the air) | Space | A | JUMP |
| Roll through attacks | Shift | B | ROLL |
| Weapons (hold a shield to block, tap in time to parry) | J, K | X, Y | ATK, ALT |
| Skills | Q, R | LT, RT | S1, S2 |
| Heal | F | LB | HEAL |
| Interact | E | RB | USE |
| Map | Tab | Back | MAP |
| Pause | Esc | Start | II |

Down + jump drops through a platform. Down + jump (or down + attack) in the air is a plunge.

## Movement

Run 216 px/s (9 tiles a second) with near-instant acceleration, a jump that peaks at 3.5 tiles in 0.3 s and falls
faster than it rises, variable height on release, a double jump, coyote time and a jump buffer, strong air control,
a 0.34 s roll with invulnerability, ledge mantling, and a corner nudge that slides you past a ceiling edge you
clip by a few pixels. Once a blow has landed, pushing a direction cancels the follow-through. The loop runs at a
fixed 60 Hz and interpolates between ticks on high-refresh screens; the camera holds the hero on whole pixels and
moves by sub-pixels so nothing shimmers.

## How a run works

- **Permadeath.** No checkpoints. Death sends you back to the Undercroft with nothing but what you banked.
- **Combat is pattern reading.** Every enemy attack is windup, strike, recovery. A yellow flash can be parried or
  rolled; a red one can only be rolled. The roll has invulnerability frames. Hitting back soon after being hurt
  wins part of the lost health back.
- **Every weapon has its own rule.** The Tide Sabre crits on the last blow of its combo, Gutter Fangs crit from
  behind, the Pike crits at the tip, the Maul crits staggered enemies, and so on. Ranged weapons refill their
  ammunition when you land melee hits.
- **Builds.** Scrolls raise Fervor, Cunning or Resolve; each item scales with one or two of them. Items have levels,
  four rarities and rolled affixes. Rites (one per rest stop) change how you play for the rest of the life.
- **Between biomes** you reach the Lull: refill the flask, bank resonance with the Tuner for permanent unlocks,
  take a rite, temper an item at the forge, then pick the next portal.
- **Routes branch.** Undercroft, then Rookery Heights or the Sump, then the Bellfounder, then the Foundry or the
  Reliquary, then the Belfry Crown. The second road of each fork is sealed until you take a sigil from an elite
  guardian on the road before it, so dying opens new ground. Sigils also grow vines and break cracked floors in
  levels you have already seen.
- **Secrets.** Cracked walls hide rooms. Cursed chests pay well and make the next blow fatal until ten kills
  lift the curse.

## How levels are built

The generator follows the "handcrafted pieces, procedural assembly" method:

1. A fixed **world graph** of biomes with gated edges (`src/world/biomes.js`).
2. Each biome has a **blueprint**: how long its main path is, how much it climbs or sprawls, how many side
   branches there are and what they hold (treasure, shop, elite, cursed chest, secret closets).
3. Rooms come from **73 hand-drawn templates** (`src/world/templates.js`) with a door contract, so any two rooms
   that should connect do. Templates are mirrored for variety and weighted toward the biome they were drawn for.
4. A backtracking layout places the rooms, then enemies are budgeted by floor area and matched to the kind of
   ground they need (open floor, ledges, ceilings, open air).
5. A **movement search using the real player physics** proves that the exit, every door and every piece of loot
   can be reached with the abilities you hold. Levels that fail are thrown away.

```bash
npm test
```

runs the template checks and generates levels for every biome through that proof.

## Art

The backdrops, props, pickups, item and rite icons, HUD frames, menu panels, logo and title key art were generated
for the game with Higgsfield and processed for it by `tools/process_art.py`:

- **Backdrops**: three layers per biome in `assets/art/bg/` (`far` is an opaque vista; `mid` and `near` are cut-out
  architecture, darkened toward the viewer). The vista spans the whole level and pans by at most 6% of the camera so
  its edges never show; the two nearer layers repeat as mirrored pairs at 17% and 34%. The Casting Floor has its own
  vista and borrows the Foundry's nearer layers.
- **Sprites**: sheets are sliced into single images by finding each object's outline, then scaled to the size the
  game uses (`icon/` for the HUD and menus, `prop/` and `pick/` at world size).
- **Interface**: frames are kept at twice their on-screen size so they stay sharp on the full-resolution HUD canvas.
  The health and boss bars stretch between fixed end caps; menus use the panel nine-sliced.

Run `python3 tools/process_art.py <folder of original PNGs>` to rebuild `assets/art/` and `src/gen/art.js` (needs
Pillow and NumPy). `npm run build` inlines every image into `dist/tollbound.html`. Every drawing call that uses art
keeps its drawn fallback, so the game still runs if an image is missing. The hero, enemies and bosses are still drawn
by the rigs in `src/render/rig.js`.

## Layout

```
index.html            page shell and touch-control styles
src/main.js           boot, fixed 60 Hz loop, scaling, touch controls
src/core/             input (keyboard, gamepad, touch), audio (synthesised), utilities
src/world/            tiles, room templates, biomes, level generator, reachability proof
src/game/             player, combat, enemies, bosses, items, props, physics
src/render/           terrain bake, lighting, backgrounds, painted art loader, procedural character rigs
src/gen/art.js        list of the processed images (written by tools/process_art.py)
assets/art/           processed backdrops, props, pickups, icons and interface art
src/ui/hud.js         HUD, menus, map, title and end screens
tools/                dev server, single-file bundler, tile atlas builder, art processor
tests/                generator validation
```

Progress is saved in the browser's local storage under `tollbound.save.v1`.
