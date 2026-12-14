# Tollbound

An original roguevania action-platformer for the browser. A drowned belfry-citadel reshuffles itself every time
you die; you play the Sexton, climbing it to silence the bell.

It is built in the tradition of permadeath action-platformers with pattern-based combat and branching biome
routes. The name, hero, world, enemies, bosses, items and art are its own. The stone terrain is baked from the
16-tile corner-matched tile set in `assets/source_tiles`.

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

## Layout

```
index.html            page shell and touch-control styles
src/main.js           boot, fixed 60 Hz loop, scaling, touch controls
src/core/             input (keyboard, gamepad, touch), audio (synthesised), utilities
src/world/            tiles, room templates, biomes, level generator, reachability proof
src/game/             player, combat, enemies, bosses, items, props, physics
src/render/           terrain bake, lighting, backgrounds, procedural character rigs
src/ui/hud.js         HUD, menus, map, title and end screens
tools/                dev server, single-file bundler, tile atlas builder
tests/                generator validation
```

Progress is saved in the browser's local storage under `tollbound.save.v1`.
