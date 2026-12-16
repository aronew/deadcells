# Tollbound

An original roguevania action-platformer for the browser. A drowned belfry-citadel reshuffles itself every time
you die; you play the Sexton, climbing it to silence the bell.

It is built in the tradition of permadeath action-platformers with pattern-based combat and branching biome
routes. The name, hero, world, enemies, bosses, items and art are its own.

**Look.** Rooms are walled in, in the manner of the dark, lamp-lit roguevanias this game learns from. Indoors, every
room has a **back wall** of masonry behind the play (big rough blocks in the halls, small bricks in the drains and
works, tall ashlar with pilasters in the nave), each block shaded, chipped, cracked or mossed on its own and darkened
in grimy patches. The ambient light is low, so the wall sits in shadow and each lamp throws a pool of light on it.
Combat rooms have ragged **holes** broken through the wall where the painted backdrop shows (`src/world/decor.js`,
step 3b; in the two prison-like levels only every second combat room, `holeEvery` in `src/world/biomes.js`).
The decor pass marks whole cells; the bake turns them into a smooth field broken up by noise, so blocks well inside
fall out whole along their mortar and blocks on the rim are snapped off raggedly. Each broken block top catches the
light, the faces above and beside an opening are dark, and the view through is dimmed by over half toward the deep shadow
(more under the top edge, `HOLE_DIM`), so it reads as far behind the wall rather than as a bright patch.
The **rock** in front is not black: a dark core in the biome's deep colour (taken 30% toward black,
`ROCK_CORE_DARK`) laid in big faint courses twice the size of the ones at the face, with slow patches of grime, so
a mass of rock reads as built stone rather than a void; stone courses that show near its faces,
a pale worn edge and a lit lip on every top you can stand on, its outline baked from the tile grid with edges pushed
by noise (floors stay true to the collision). Grass, roots and moss are a dark shade of the biome's rim
light; platforms and braces are dark timber with a lit top. Behind it all, three painted colour layers for each of
the fourteen levels, most of them interiors (a drowned crypt, cisterns, brass works, a casting hall, a reliquary nave,
a wax works, a weir, a library, a debtors' prison, a bell tower, a flooded chapel) and three open to the sky (the
ramparts at sunset, the gallows at dusk and the roofs at night). They are painted soft on purpose: big simple shapes
stepping back into coloured haze, one narrow palette per place with only the lights saturated, never black. The game
takes the last edge off each and sinks it a little into the biome's haze by its distance (`atmosphere` in
`src/render/background.js`), so the far plane is pale, the near one dark and quiet, and the detail and contrast belong
to the play space, with mist between the layers and lamps that glow and flicker. The hero, enemies and sound
are still drawn and synthesised in code; the hero has a prompt book for his drawn sprites (see **The hero** below).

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

Down + jump drops through a platform. Down + attack in the air, or down twice, is a plunge.

## Movement

The hero follows the kit's movement rules (`src/game/tuning.js`, `src/game/kinematics.js`). The kit's numbers are
per step at 30 steps a second; the game ticks at 60 Hz, so every per-step factor is converted to a per-tick one and
the jump impulses are fitted to land on the kit's own simulated numbers.

- **Snappy, not floaty.** X friction 0.3 a step, so there is no slide; the run eases in over half a second and
  starts over when you change direction. Top speed 9.9 cells a second (237 px/s), with full air control.
- **A short, fast jump.** Apex 1.95 cells with a full hold (1.24 tapped) in 0.57 s; holding adds height for the
  first 0.1 s and letting go cuts nothing. The double jump has no hold and tops out at 3.85 cells. Coyote time
  0.12 s, and no jump buffer: the press has to land when a jump is allowed.
- **Falls cost a stun, not health.** Gravity and drag settle the fall at 19.5 cells a second. Landing from more
  than 2 floors (12 cells) stuns you for 1 s, from more than 3 floors for 2 s; rolling as you land counts the
  height x0.65. After falling 1.7 floors you can no longer double jump or catch a ledge, and the air speed halves.
- **The automatic mantle** catches any solid ledge your hands reach (never a one-way platform), and running into a
  one-cell step hops it. So one jump climbs 3 cells and a double jump 5; taller storeys have stepping platforms.
- **The roll** lasts 0.4 s, is invulnerable throughout, carries about 6 cells (less in the air), runs on while you
  are inside an enemy, and is buffered for 0.3 s with a 0.37 s cooldown. A blow dodged in its first 0.25 s is a
  perfect dodge.
- **Ladders** climb at 16.5 cells a second (faster for the first 0.3 s). Jumping off up, down or sideways locks
  you out of grabbing a ladder for 0.25, 0.35 or 0.4 s.
- **The plunge** needs 1.5 cells of air below, drops through one-way platforms at 1.5x gravity, and hits 35 power
  in a cell's radius, or 90 in two cells after a fall of a floor or more (x1.5 from 2.5 floors). It breaks weak
  floors; cracked ones need the Breaker sigil.
- **Knockback** is its own velocity that decays more slowly than the run, so a hit still shoves you.
- **Speed combo:** kills in quick succession speed you up, x1.2 after 4.5 and x1.4 after 9. The kit does not say
  how fast the streak fades; here it loses half a kill a second.

The level validator replays exactly this controller (`src/world/reach.js`), including running starts and the
mantle, so every room is proven traversable with the real jump. The loop runs at a fixed 60 Hz and interpolates
between ticks on high-refresh screens; the camera holds the hero on whole pixels and moves by sub-pixels so nothing
shimmers.

## How a run works

- **Permadeath.** No checkpoints. Death sends you back to the Undercroft with nothing but what you banked.
- **Combat is pattern reading.** Every enemy attack is windup, strike, recovery. A yellow flash can be parried or
  rolled; a red one can only be rolled. The roll has invulnerability frames. Hitting back soon after being hurt
  wins part of the lost health back.
- **Every weapon has its own rule.** The Tide Sabre crits on the last blow of its combo, Gutter Fangs crit from
  behind, the Pike crits enemies pinned to a wall, the Lash at its tip, the Maul crits stunned enemies, and so on. Ranged weapons refill their
  ammunition when you land melee hits.
- **Builds.** Scrolls raise Fervor, Cunning or Resolve; each item scales with one or two of them, and the three
  multiply your health, so spreading scrolls keeps you alive (see **How combat scales**). Items have levels,
  four rarities and rolled affixes. Rites (one per rest stop) change how you play for the rest of the life.
- **Between biomes** you walk through the Lull, a short path of quiet rooms: the anvil (refine or reroll an item
  for brass), the Tuner (bank resonance for permanent unlocks: the forge's upgrade chances, more flasks, and the
  gear whose blueprints you have found), the rite altar, the fountain, then the next portal. A challenge door off
  the first room opens only if you cleared the level before quickly enough.
- **Routes branch.** Nine layers, about six biomes and three bosses a run: the Undercroft; Rookery Heights or the
  Sump; the Chandlery or the Gallows Walk; the Bellfounder; the Foundry or the Reliquary; the Weir or the
  Scriptorium; the Gaoler; the Bellframe; the Belfry Crown. Sigils from elite guardians open direct roads, and
  higher tolls open more (see **How the world is laid out**). Sigils also grow vines and break cracked floors in
  levels you have already seen.
- **Tolls.** Beating the Belfry Crown opens the next of six difficulty steps, chosen on the title screen with
  left and right.
- **Secrets.** Cracked walls hide rooms. Cursed chests pay well and make the next blow fatal until ten kills
  lift the curse. A **timed door** stays open only for the first minutes of the run (the clock is on the HUD),
  with two richer chests behind it. Some arenas **bar their doors** until you clear them. At higher tolls, **toll
  doors** lead to hidden branches with a chest at the end. **Lore stones** in story rooms tell the citadel's
  story; the ones you have read are remembered.

## How levels are built

The generator follows the roguevania level kit: hand-made rooms, stitched together by a seeded script.

1. A fixed **world graph** of biomes with gated edges (`src/world/biomes.js`), a rest stop (the Lull) between
   biomes, and boss levels as chokepoints.
2. Each biome has a **script** (`src/world/struct.js`) that builds a room tree before any geometry exists: a spine
   of entrance, crossing and exits (a gated exit is its own gate), combat rooms spread along it, and reward rooms
   (chest, scroll vault, shop, cursed chest) placed inline two times in three and on a dead end one time in three.
   Then the kit's later steps, in its order (see **How biome scripts run**), and teleporters last, so that no room
   is ever more than 2 rooms from one.
3. Rooms come from **92 hand-drawn templates** (`src/world/templates.js`) and **80 generated combat rooms**
   (`src/world/templates_gen.js`, see below), all under one door contract and mirrored for variety. Combat rooms
   carry **random blocks** (`+` solid that may appear, `-` solid that may vanish), each applied with 50%. The **stitcher** places the tree breadth first: each room tries combinations of its free doors
   for its children, each child takes a template whose door faces its parent's, no two rooms overlap, and each
   reuse of a template costs 200 points. If a later sibling then finds no room, the earlier ones fall back to their
   next-best templates (up to 10 each) before that combination is dropped. A dead end restarts the map, up to 2048 tries, and the best of 5 maps
   (fewest repeated rooms) wins.
4. The rooms are merged into one grid with a 15-cell border; unused doors are walled over and secret closets hang
   behind breakable walls.
5. **Enemies** follow the kit's placement (`src/world/mobs.js`). They stand on floor runs of 4+ cells in combat
   rooms only; a no-enemy zone (template glyph `x`, here inside a doorway) cuts a run. Each platform holds
   `max(1, round(width / 6 x (0.6 + 0.4 x density)))`, each room `(2 + 0.55 x platforms + total width / 30) x density`,
   and the level the sum of its rooms, raised to a floor of 32 in the first biome. Density is 0.55-1.2 plus up to
   0.1 by difficulty. The roster rows take their share of that total in order, the signature enemy first, so it
   picks platforms first. Each row is held to its own limits: width and headroom, the room budget still open,
   per-room and per-platform caps, spacing from its own kind (chanters keep 16 cells apart), a number of combat
   rooms on the way in, difficulty steps, and for ceiling enemies a ceiling over every column. Wide, empty platforms
   score best, so enemies spread out; skitters come in packs of 2-3. Tiers rise from the entrance to the far end. A
   level has either an elite room, whose shrine raises any roster enemy that can be elite, or sometimes a wandering
   elite 3+ rooms in, plus extra elites at the higher tolls.
6. One seeded Park–Miller generator drives every choice, so a seed always rebuilds the same level.
7. A **movement search using the real player physics** proves that the exit, every door and every piece of loot
   can be reached with the abilities you hold, and checks the teleporter rule.

```bash
npm test
```

runs the template checks (every room with its random blocks all off and all on) and generates levels for every
biome through that proof. `node tests/gen.mjs all` builds 60 levels per biome and prints room and enemy counts.

## How biome scripts run

Every biome script follows the kit's build order (`src/world/struct.js`, numbers in `src/world/biomes.js`):

1. **Main rooms**: entrance, crossing, exits.
2. **Secondary rooms**: combat rooms along the spine and the reward rooms. At the Fourth and Fifth Tolls one extra
   combat room, at the Last Toll two (the kit's difficulty step, run here before teleporters so the 2-room rule
   still covers them).
3. **Triggered doors.** In most indoor biomes a main-path combat room at depth 2+ becomes a trial arena (chance
   0.5-0.7). Its template has side links only. When you step in while enemies stand in it, bars drop on every
   link, and they rise when the room is clear.
4. **Elite room**: at most one, never outdoors or behind a toll door.
5. **Timed doors.** A new crossing gets a short door room, 7-9 cells tall, and a treasure room behind it with two
   chests at +2 item levels. The bars stay up until the run clock passes the biome's minutes: 2 in the
   Undercroft, rising to 30 in the Bellframe. Once you are through, they stay up.
6. **Finalize: toll doors.** For each step listed in the biome's `tolls` that the run's toll reaches, a crossing
   and a hidden branch: 0, 1 or 2 combat rooms (weights 15 / 8 / 1), then a chest, no two within 3 rooms. The kit
   places no teleporter for a hidden branch.
7. **Story rooms.** Every essential lore entry (the Bellframe has one), then one weighted pick by rarity (common
   100, rare 25, legendary 3) from the biome's list in `src/world/lore.js`, at depth 3 or more: inline or on a dead
   end indoors, a skyline room outdoors. Each holds a lore stone.
8. **Teleporters**: crossings first, then before destination rooms and after dead ends (nothing for timed or paid
   rooms, as in the kit), then anything still too far.

The **rest stop** is the kit's fixed path with no teleporters: entrance, forge, collector (the Tuner), perk shop
(the rite altar), fountain, exit. A timed challenge door hangs off the entrance. It opens if the level before was
cleared within 2-8 minutes (2 + depth). The kit's bank and perfect-kill door are not in this game.

`tests/validate.mjs` builds 150 trees per biome at the lowest and highest toll and checks every rule above, plus
the kit's content bands:

| | kit | ours |
|---|---|---|
| main path after teleporters | 15-30 rooms | 17-28 |
| shops | 1-3 | 1-2 |
| chests | 1-2 | 1-2 |
| paid chests (scroll vaults) | 0-2 | 2 (cut from 3) |
| cursed chests expected | 0.05-1.1 | 0.1-0.8 |
| rewards inline (indoors) | about 2/3 | 65-67% |

The kit's biomes have 2-4 exits. Five of ours keep one, as the world graph was laid out earlier, and the
validator notes them. The kit's +0.1 cursed-chest chance per "cursed level" has no counterpart here, because a run
has no cursed level.

## How rooms are drawn

Rooms follow the kit's template rules (`reference/room-templates.md`, `reference/room-atlas.md`).

- **Cells.** Each glyph is one 24 px cell: rock `#`, air `.`, one-way `=`, ladder `H`, spikes `^`, and two cells
  that are solid but special. A **roll gap** `r` is a 1-tall passage at the foot of a thin wall: walking, standing
  and jumping are blocked there, and only the dodge roll carries the hero through (enemies never follow). An
  **invisible wall** `i` is solid and never drawn. The loader refuses a 1-tall slot between rock that is not marked
  as a roll gap, a roll gap wider than one roll crosses (4 cells) or walled at an end, and a ladder on the top or
  bottom row.
- **Links.** A side door is 5 cells tall and stands on a floor that runs straight in through it; a top or bottom
  shaft is 5 cells wide with the ladder in its middle column. Two links join only when their sizes match. A side
  link anchors on its bottom cell, a top or bottom link on its left cell. Each link has a kind: `enter` takes the
  room's parent, `exit` its children, `either` both (set per door in a template's `links`; entrances only lead out
  and exits only lead in). Doors no room uses are walled over.
- **Proof.** `src/world/roomcheck.js` checks every template the same way, hand-drawn or generated: every link
  reaches every other link with the real movement physics (rolls through roll gaps included), with all random
  blocks off and with all of them on; no pit traps the hero; markers stand on floors; spikes sit on rock.
- **The generated library.** `node tools/roomgen.mjs --seed 7 --count 48 --span 32` builds original combat rooms
  to the kit's measured Combat numbers (`src/world/atlas.js`): 48 indoor halls and shafts for every biome, and 32
  open-air spans (sky above, no roof, no top links) for the outdoor biomes. It stacks storeys 5-9 rows apart with a rock mass on top,
  builds each upper floor from rock runs and one-way runs with gaps, puts ladders through some gaps and one-way or
  rock steps in the rest, picks a measured link combination (LR, BLRT, BT, LRT...) with kinds 36/32/32
  exit/enter/either, cuts roll gaps into about 42% of rooms, and scatters about 3 add blocks and the odd del block.
  Each room is kept only if it passes the proof (80 kept of 93 built). Sizes are stratified over the library so
  it follows the atlas: the rooms measure 28/37/49 wide and 21/30/36 tall (p25/p50/p75; the kit's are 28/37/50 and
  21/30/36), 44% carry a roll gap, and the link kinds come out 33/31/36 exit/enter/either. Every biome now has
  43-74 combat templates (the kit asks for 40+). The rooms are frozen into the source, so the game never runs the
  generator, and the same seed rebuilds the same file.
- **The atlas check.** `npm test` measures the library the way the kit measured its rooms (size, air share,
  one-ways, ladders, floor runs, headroom, add blocks, roll-gap share) and fails if a combat median leaves the
  kit's p10..p90 band. It lists special rooms that sit outside their band as notes, because the kit keeps those
  small and fixed.
- **Special rooms** are sized to their own atlas rows. Entrances run about 30 x 20 and exits 28 x 22, much of it
  rock, as the kit's are (air 0.4-0.6). Treasure and cursed rooms are about 24 x 12 (between the kit's p10 and p25: bigger ones crowd the outdoor
  biomes, whose rewards all hang below the skyline), shops 34 x 16 with a one-way
  balcony, elite rooms 30 x 15 with at most two one-ways, and secret closets 13 x 10. The boss arena keeps its
  fighting floor and gains a rock roof (42 x 23). The Lull is now six rooms of 24-30 x 13-16, one fixture each.
  Timed door rooms (11-14 x 7-9) and six story rooms (20-30 x 10-16) follow their atlas rows. Every special room now sits inside its type's p10..p90 band.

## How the world is laid out

The run follows the level kit's world graph (`src/world/world.js`, with each biome's `depth` and `exits` in
`src/world/biomes.js`). `tests/validate.mjs` checks every rule below.

| Depth | Layer | Levels |
| --- | --- | --- |
| 0 | start | Undercroft |
| 1 | early | Rookery Heights, the Sump |
| 2 | early | the Chandlery, the Gallows Walk |
| 3 | boss | the Bellfounder |
| 4 | mid | the Foundry, the Reliquary |
| 5 | mid | the Weir, the Scriptorium |
| 6 | boss | the Iron Gaol (the Gaoler) |
| 7 | late | the Bellframe |
| 8 | final boss | the Belfry Crown |

- **Exits.** Each biome has 2-4 exits into the next layer, or 1-2 into a boss. A boss fans out to every biome of
  the next band. Rookery Heights also links sideways to the Sump, and the Foundry to the Reliquary.
- **Gates are shortcuts.** The first exit is always open, and every biome keeps an open way in. Of the extra
  exits about half are locked. The Sigil of Rootcall (from the Rookery's guardian) opens the Undercroft's road to
  the Sump and the Foundry's to the Scriptorium; the Sigil of the Breaker (from the Sump's guardian) opens the
  Bellfounder's road to the Reliquary. Before you hold them, the Rookery's side door reaches the Sump and the
  Foundry's reaches the Reliquary. Two more roads wait for a difficulty step: the Sump to the Chandlery from the
  Second Toll, the Reliquary to the Weir from the Third.
- **A rest stop on every edge.** The Lull sits between every two levels.
- **Per-level numbers.** Enemy density stays at 0.55-1.2 and does not climb with depth. Danger comes from the
  tier instead: about +3 a depth, from 1 at the start to 27 at the crown, plus 0-7 more toward a level's far end
  (see **How combat scales**). Loot
  level is 1 + 0.75 a depth, and each biome has either an elite room or wandering elites, rarely both.
- **Difficulty steps** (the tolls), each opened by beating the crown on the one before:

| Toll | Loot level | Resonance passes | Density | Elites | Fountain | Also |
| --- | --- | --- | --- | --- | --- | --- |
| First | +0 | 1 | +0 | +0 | flask and half your health | |
| Second | +0 | 1 | +0.05 | +0 | flask only | a new road; new enemies join some rosters |
| Third | +0 | 2 | +0.1 | +0 | flask only | another new road and more new enemies; a bonus scroll in early biomes |
| Fourth | +1 | 2 | +0.1 | +1 | one draught | a bonus scroll in every biome |
| Fifth | +3 | 3 | +0.1 | +2 | dry | |
| Last | +3 | 3 | +0.1 | +2 | dry | |

  The Tuner sells a fourth flask (the kit's 0-4 charges).

## How combat scales

The numbers follow the level kit's combat rules (`src/game/scaling.js`). `tests/validate.mjs` checks the curves,
the life tables and every weapon's DPS.

- **One damage formula.** A hit is the move's power x a 0.9-1.1 roll x the item bonus x the hero's tier, then the
  bonuses (affixes, rites, rage), which add up rather than multiply. A crit is x2 times the move's own crit
  multiplier: 1.5 for the Pike, Lash, Needle and Rime Sigil, 1.5 then 2 for the Maul, 2 for the Rook Bow. Keen adds
  0.35 to that multiplier.
- **Tiers.** Enemies take their level's tier (Undercroft 1, Rookery Heights 3, the Chandlery 7, the Bellfounder 12,
  the Foundry 14, the Weir 19, the Gaoler 22, the Bellframe 24, the crown 27), plus up to 2-7 more deeper into the
  level. Your own damage tier is 1 + the scrolls read in the weapon's best stat.

| Tier | Your damage | Enemy damage | Enemy life |
| --- | --- | --- | --- |
| 1 | x1 | x1 | x1 |
| 5 | x1.75 | x4.5 | x2 |
| 10 | x3.5 | x12.9 | x4.2 |
| 20 | x14.2 | x58.9 | x14.2 |

- **Health answers enemy damage.** Health is 100 x a multiplier for each stat, and the three multiply. The first
  scroll adds +0.65 (Fervor), +0.5 (Cunning) or +0.7 (Resolve), and each scroll after adds a little less. Four in each
  stat gives about 3,700 health; all twelve in one gives about 750. A run hands out about 22 scrolls: at least 3 in
  every biome and 2 from each boss. With them, a regular enemy's blow costs about 5-15% of your health at every
  depth.
- **Items.** Level and quality add damage: +33% at level 3, +67% at 5, +125% at 7, +192% at 11, with each
  quality upgrade worth two levels. Rarity is worth its affixes only.
- **Weapons** sit in the kit's archetype bands (its DPS formula, at tier 1):

| Weapon | Kit archetype | DPS |
| --- | --- | --- |
| Tide Sabre | starter blade (25 / 30 / 40) | 136 |
| Gutter Fangs | dual blades | 130 |
| Verger's Needle | fast blade with a crit opener | 163 |
| Tallow Cleaver | charged blade | 139 |
| Bellrope Lash | long reach | 135 |
| Bargeman's Pike | spear | 209 |
| Founder's Maul | heavy two-hander (95 / 150) | 201 |
| Rook Bow, Sparrow Knives, Rime Sigil | bow / thrown | 67-80 |
| Smelter's Hand-cannon | crossbow | 140 |

- **Enemies** start at the kit's archetype numbers: 100-150 life for most, 30-40 for flyers and swarmers, 200-300 for
  shielders and brutes, and blows of 10-15 (20 for a brute). An elite has +420 base life and one more tier. Bosses
  carry 10-70% more life from the Second Toll, and elites 20-60% more from the Third.
- **Flask, rally, breach.** The flask takes 0.67 s to drink and heals 60%, with 0.5 s before the next. After 1.2 s
  unhurt, a hit opens a rally pool at your life before it: 80% of each blow can be won back, every weapon hit heals
  12% of its damage (at most 20% of your health), and the pool drains 8% of your health a second after 0.3 s.
  Damage dealt while an enemy winds up builds breach (x2 for the Maul, x0.08 on elites); at 100 it is stunned
  for 1.4 s. Touching an enemy only pushes you. Damage reduction never passes 30%, and a trap never takes more than 30%
  of your health in one hit.

## Combat feel

Every melee hit is sold in layers:

- **The blade trail** is sampled from the real swing angle every tick and drawn as a tapering ribbon (glow, body,
  white core) in the weapon's colour: steel blue, burning orange, frost, bleed red, or gold for a legendary.
- **The cut lands when the blade is in front.** An arc's hit waits until the swing has come round past the shoulder,
  so the freeze frame always shows the blade crossing the enemy, never the wind-up.
- **The impact** is a flash along the line of the cut, crossed by a short spike (gold for a crit), while the victim
  jitters through the hit-stop.
- **Finishers** (the last cut of a string, heavy swings) bump the camera and slow time for a moment; **kills** freeze
  a little longer, ring out, and burst.
- **Sound** layers a pitched whoosh per cut (rising through the string, lower for heavy weapons) with a thump and a
  knock on contact, a ringing crit, and a low slam on a kill.

## How loot is shared out

`src/world/loot.js` follows the kit's loot and economy rules. When a level is built, after its enemies are placed,
it decides what every source holds and writes it on the spawn; the game only reads it back when something dies or
opens. The numbers are the kit's measured ones unless noted.

- **Brass (gold).** Each level has a budget: 2,500 in the Undercroft, 3,000 in the second biome and at the
  Bellfounder, 3,500 in the fourth, 4,000 at the Crown. The two hidden gems come off it first (a small one, then
  30% medium, else small), each elite takes 500 ±10%, about half of what is left is split between the other
  kills (at least 20 each, ±5%), and the rest lies in piles of about 350, on the rooms' brass spots first and
  then in random rooms. Kill everything and pick everything up, and you have exactly the budget. In a boss level
  the whole budget bursts out of the boss as gems, a third in each size. Urns hold food or nothing.
- **Resonance (the meta-currency).** About one per four kills: one pass of round(enemies × (1 ± 0.2) × (1 +
  biome bonus) × 0.25), one unit per enemy. The biome bonus is 0 to 0.8 (the Reliquary pays most). Elites hold
  7, the Bellfounder 20 and the Hierophant 40. A chest has a 15% chance of 5 more.
- **Items and item level.** Loot level is round(1 + 0.75 × depth), so 1 to 4 over a run. Every source adds its
  bonus: kills +0, chests +1, the boss +1, the legendary altar +1, elites +2, shops +2. Enemies carry 0, 1 or 2
  items (weights 200 / 15 / 3, weapons and skills even). One enemy carries food (two at 5%, large food 30 in
  130). Every elite carries a weapon, and at 6% one of them carries a relic. A chest gives one item (weapon or
  skill, even); 4% of chests are mimics that snap when opened and also hold 8 resonance. A cursed chest gives a
  weapon or skill (3 : 2) upgraded once, a stat scroll and a big gem (a huge one at 25%).
- **Quality.** An upgrade fights as two item levels higher and shows as a `+` after the name. Cursed chests give
  one. The forge gives the rest.
- **Scrolls.** Every scroll spot holds a single scroll (any stat); up to two per level are two-stat scrolls that
  offer a pair. The pair avoids your lowest stat 100 : 10, and each time it does not, the other side gains 40.
- **The legendary altar.** A relic at +1 on a pedestal, in a combat room at least two rooms from the entrance,
  with chance 0.02 + 0.15 × levels without one so far.
- **Blueprints.** Each item outside the starting pool belongs to one enemy type as common (0.1) or uncommon
  (0.017); the Bellfounder always drops the Maul. Each level makes two passes, and in each a type with N enemies
  drops its blueprint with p = 1 − (1 − chance)^N, so at most two a level. A found blueprint is saved at once,
  and the Tuner can then make the item for resonance. Blueprints you have found never drop again.
- **Shops.** A shop sells weapons with chance 0.5 + 0.25 × streak, else skills; the streak moves against the
  kind just picked. Price = prettify(base × (1 + affix costs) + 100 × (item level − 1)). Base prices are 1,750
  melee, 2,000 ranged, 1,500 shield, 2,000 skill, 1,800 grenade (Firepot, Rime Flask) and 1,500 trap (Snare,
  Totem). Each affix has a cost of 0.1 to 0.6 (ours, inside the kit's −0.3 to 1.5). prettify rounds to 10 under
  500, to 50 under 5,000, else to 100. A biome's brass buys about one shop item.
- **The forge.** At the Tuner, for resonance: three tiers worth 500 / 3,000 / 10,000 bought in 5% steps (25,
  150 and 500 a step). Tier I is the chance that shop and found gear rolls one quality up (to 100%), tier II the
  chance of a second (to 50%); tier III stays shut, as at the kit's lowest difficulty. At the anvil, for brass:
  refining (+1 level) costs 2.5%, 5%, then 7.5% of the item's shop price, three times at most, and rerolling
  its affixes costs 5%, rising 1% a time to 8%.

Not taken from the kit: food shops, shop restocks, paid chests and toll or currency doors (the game has no such
rooms), trinkets, difficulty levels, and boss quarter scrolls. What refining and rerolling do is our reading of
the kit, which gives only their costs. `node tests/validate.mjs` checks that every level spends its budget
exactly, that each source holds what the rules give it, and that a seed always gives the same loot.

## How levels are dressed

The rooms carry only collision and markers. `src/world/decor.js` dresses every level once, when it is built, by the
roguevania kit's visuals rules, so any mix of templates comes out dressed. It reads the merged grid in the kit's
order, and big pieces claim their cells before small ones fill in what is left:

- **Cell flags** for every cell (on the ground, under a ceiling, near a wall, at a cliff edge, door, ladder, water,
  back wall). Doors and the 2 cells above them, loot, and anything you can use (with 3 cells around it) are kept
  clear, as is a 10x5 box at the start and at each exit. A **treasure room** is left bare: its chest stands
  alone between two torches 7 cells out and 4 up, under a soft light.
- **Decor zones**: stretches of floor exactly 5 cells tall and 3+ wide, split where the back wall starts or stops.
  Each may get **furniture** (graves, statues, fences, cages, stumps by biome), repeated evenly along it; then
  **floor junk**: the zone filled with shuffled pieces, a share dropped by the biome's density; then **wall junk**
  (barred windows, niches, tapestries, shields, shelves, chains, vents, gears, pipes, grates and more, each kit
  its own set) on an area budget, at points spread by Lloyd relaxation. They are painted pieces now, not scribbles,
  so the budget is about half what it was and leans to the bigger, 2- and 3-cell pieces. Before all that, 40% of
  indoor zones with a back wall try (4 times) to fit one **set piece**: a big archway, alcove or bay standing on
  the zone's floor, 3-5 cells wide and 4-7 tall (`ARCHES` in `src/world/decor.js`), chosen by kit: arches and
  shelved alcoves in the crypt, gothic bays and arcades in the nave, culverts and sluice gates in the drain works,
  furnace mouths and arches in the foundry, broken arches and arcades on the ramparts. Its whole footprint must be free back wall.
- **Masonry stamps** on free back wall where a noise field falls under a threshold; **ceiling pieces** on runs of
  ceiling (5+ cells take a long one, 3+ a middling one, 2+ a short one); **grass lips** along floors; **plants**
  where a vegetation noise passes the biome's share: foliage on top, moss beneath, ivy down walls and leaves on
  platforms; braces across inner corners with 3x3 cells of air (bigger ones, with a light, at 6x6).
- **Foreground silhouettes** (`src/render/foreground.js`): now and then a column, a pipe, a chain, roots, a
  banner or a clump of weeds (by kit; weeds, vines and banners outdoors) stands between the camera and the play.
  Each is anchored to a real floor or ceiling, in one open span of 5-16 cells in some columns 12-26 cells apart,
  but sits on a nearer plane: 1.45 times bigger and sliding 1.45 times faster about the middle of the view. They
  are near-black in the biome's deep colour, blurred 1.4 px as out of focus, with a faint rim of the biome's
  light, and fade to 30% while the hero is behind one.
- **Ground smoke**, a drifting strip along every floor run of 4+ cells, and **water** in four drifting surface
  layers with a light on its surface.
- **Lights** by the kit's presets: torches 160 px, hanging lanterns 200 px (they swing), candles 115 px at ladder
  feet (96 px apart), a highlight at every cliff edge, exits tinted by where they lead, teleporters dim blue until
  woken and orange-red after, the fountain bright until you drink, elites carrying a red light, and the hero his
  own. Torches keep 144 px apart; a quarter of the lights flicker.
- **Critters**, harmless and black: rats on indoor floors, crows on outdoor ones (they take off when you come
  close), and bat nests in big open spaces. The Belfry Crown gets **lightning**: bursts of 3-7 flashes every 3-7 s.
- The painted backdrops slide at the kit's scroll factors (far 0.12, middle 0.45, near 0.8) and are colour graded
  through a ramp made from the biome's palette. The kit grades backgrounds at full strength; these backdrops are
  fully painted, so the ramp is blended at 0.35 to keep their colour.

Each biome's numbers (floor and wall junk density, vegetation, grass, stamps, junk mode, weather) are in
`VISUALS` at the end of `src/world/biomes.js`, inside the kit's measured ranges. `npm test` checks that no piece
sits on a door, ladder, water or kept-clear cell, that none overlap, that treasure rooms stay bare, that torches
keep their spacing and that candles stand on a floor.

## How levels are lit

`src/render/lighting.js` follows the kit's lighting rules: a dark scene lit by point lights, with the rock casting
shadows. Every frame:

- **The light map** starts from the biome's **ambient** light (`rgb/255 x ambientScale`, 1.3 by default) wherever
  there is a back wall; out in the open (the Rookery's skyline) the sky is left unlit. Every light is added on
  top: `intensity x falloff`, where the falloff is flat out to half the radius and then fades in a straight line
  to the edge (the kit's decayStart 0.5, decayPower 1). A light sits 0.4 deep, so it hangs 66 px in front of the
  back walls (depth 1.0) and lights them a little more softly than the props (0.36) beside it.
- **Shadows**: every rock face that faces a light blocks it, and one-way platforms cast from a quarter-cell below
  their top, so a torch lights its own room and not the one behind the wall. Standing lights cut their shadow
  mask once and keep it; the hero's light is cut every frame.
- **What gets lit**: the back walls (painted backdrop, masonry and the dressing behind the play) and the props are
  multiplied by the map. The ambient is pulled 20% toward a cool blue and brought to a luma of 0.36, and a light adds half its intensity, so the
  walls sit in shadow between lamps. The rock in front is unlit (the kit's front walls), coloured once when it
  is baked. **Depth fog** (`depth x fogScale x (1 - light
  x noise)`) hangs over the back walls at full weight and over the props at 0.36; lit areas cut through it, and
  a slowly drifting noise breaks it up.
- **Characters** are not graded or fogged; they get the kit's **two-band toon shading** instead. An actor in a
  light keeps its colours, with a dark band (33% of the biome's toon shadow colour) on the side away from the
  brightest light. An actor out of every light sits wholly in the dark band.
- **The lights**, at the kit's radius and intensity:

  | Light | Radius / intensity |
  |---|---|
  | Torch | 160 px / 2 |
  | Swinging lantern | 200 px / 1.8 |
  | Candle at a ladder's foot | 115 px / 4 |
  | Forge brazier | 200 px / 2 |
  | Treasure fill (6 cells up) | 160 px / 0.8 |
  | Hero | 250 px / 1 |
  | Exit (destination's colour) | 140 px / 1.5 |
  | Teleporter | 200 px / 0.7 blue, then 240 px / 4 orange-red once woken |
  | Elite shrine | 160 px / 2 |
  | Fountain | 250 px / 2, then 200 px / 0.5 once drunk |
  | Legendary altar (gold, flickering) | 160 px / 2.2 |
  | Elites (red) | 240 px / 1.8 |
  | Glowing enemies | 5 cells / 1 |
  | Shots | 5 cells / 1.2 |
  | Brass drops | 100 px / 6 |
  | Gems | 11 cells |
  | Window (the biome's shaft colour, steady) | 150 px / 0.9 |

  Lights that ride on actors follow them with a lerp that quickens with speed, and fade x0.97 a frame when the
  actor dies. A quarter of the decor lights flicker by the kit's formula (`base + (cos(t x 0.05 + phase) + 1) x
  0.05 + noise x 0.06 + 0.16`, phase = the light's index, so neighbours are a radian apart). Window light is
  daylight and never flickers (it is left out of that quarter, as water is). A lightning flash is a flat wash
  over every lit layer.
- **Daylight through windows** (`src/render/windows.js`): every barred or glazed window on a back wall glows
  where it is painted as pale glass or as a dark opening (not its frame or bars), brightest at its middle, with
  a soft halo on the wall around it; three slanted shafts fall from it 170-260 px across the room, each
  breathing slowly on its own, with dust drifting down them. The shafts lean the same way all through a level,
  go over the actors and under the rock in front, which cuts them off, and are added in the biome's shaft colour.
- **Warm glow**: the map stops at 1, so on its own a lamp can only bring the wall back up to its painted colours.
  Every warm light (orange to yellow: lamps, braziers, fire, gold) also adds a soft peaked glow of its own colour
  over the wall and props (alpha 0.2 x intensity, at most 0.42, over 65% of its radius) and a hot 18 px core, under
  the characters and the rock in front. With the cooler ambient, that gives the warm-pools-in-cool-shadow contrast
  the reference games are lit by (`LIGHT.cool`, `LIGHT.bloom` in `src/render/lighting.js`).
- **Calibration**: the kit's art is drawn dark and brought up by its lights; these backdrops are painted already
  lit, and the walls in front of them are not. So the ambient is brought to a luma of 0.36 and each intensity adds
  half of itself, which leaves the walls in shadow and brings a torch's pool back up to the painting's own colours.
  The map stops at 1. Each biome can set its own `ambient`,
  `ambientScale`, `ambientLuma`, `fogScale`, `fog` and `toon` in `VISUALS`.

`npm test` checks the presets against the kit, the falloff and depth offset, that light stops at a wall and
falls under a one-way, and, on every built level: a highlight 1.5 cells under each cliff edge, treasure torches
4 up and within 7 cells, candles 96 px apart, no light inside rock, and that a quarter of the decor lights flicker.

## How enemies think

Mobs share one brain (`src/game/enemies.js`), built to the roguevania kit's enemy AI rules:

- **Seeing.** A mob sees 15 cells ahead and 7 behind, from 2 rows above it to 1 below, with a clear line of sight.
  Each second it sees you adds 3 threat (less if you are on another row); being hit adds the damage, and a touch
  adds 15. At 1 threat (about a third of a second) you are its target. It forgets you about 3 s after losing
  sight, or at once if you get 15 cells away.
- **Moving.** Until then it paces its platform end to end. Every mob takes a moment to turn round (0.2 s for a
  Cantor, 1 s for a Kiln Thrall), which is the window for a hit in the back. There is no path-finder: walkers only
  chase along their own floor.
- **Attacking.** Skills are tried in a fixed order and the first that reaches you is used. Where it lands and which
  way it faces are fixed when the wind-up starts, so rolling out of it works. The "!" and its sound come 0.32 s
  before the hit, also at the screen edge for a mob off screen. Cooldowns start after the recovery, with 1 s between
  any two attacks. Mobs of the same kind within 25 cells hold off so a pack swings in turn.
- **Hit reactions.** A hit makes a mob flinch for at most 0.1 s (less for each hit in a row). The flinch stops it
  starting an attack but never cancels a wind-up, and there is none in the last 0.52 s of a wind-up or just after.
  Damage dealt during a wind-up fills **breach**: at 100 (about 45% of its life) the attack is broken, with a 1.4 s
  stun and a beat of slow motion. Touching a mob does no damage: it only shoves you.
- **Elites** barely move when hit. At 55% life they enrage once, stunning themselves for 1 s and throwing you
  back, and from then on they blink behind you when you get away.
- **Bosses** deal their attacks from a shuffled deck, never the same one twice in a row, and wait 1 s when
  everything is cooling down. Their phase changes still play out in full.

## Art

The backdrops, doors, props, pickups, item and rite icons, HUD frames, menu panels, logo and title key art were
generated for the game with Higgsfield and processed for it by `tools/process_art.py`:

- **Backdrops**: three painted layers per biome in `assets/art/bg/` (`far` an opaque scene, `mid` and `near`
  cut out on transparency), from the prompts in `tools/backdrop/painted.mjs` (`node tools/backdrop/painted.mjs far`
  prints them). The `mid` and `near` layers are cut-outs of separate objects; made with the `far` layer as a reference
  they keep its light, but about half came back as whole repainted scenes and were redone without it. The importer
  prints each layer's cover, which is how to catch that (a cut-out covers 15-40%). The importer darkens
  the bodies of the nearer layers but keeps their lit rims. The game lays mist between them, finds each warm lamp
  and gives it a flickering halo, and repeats each layer as a mirrored pair at 8%, 20% and 38% of the camera's speed.
- **Play kit**: `assets/art/kit/` and `assets/art/wall/`, from the prompts in `tools/props/playkit.mjs`
  (`node tools/props/playkit.mjs` prints them): platform decks (timber walkway, stone slab, iron grate), a
  ladder, small and big corner braces, eight things that hang from ceilings, twelve that stand on floors, and five
  sets of eight things fixed to back walls (crypt, drain works, foundry, nave and rampart), two sheets of big
  wall set pieces (`assets/art/arch/`), the door in its turns with its stone frame (cut down to an edge-on jamb in game) and the portcullis, and eight
  clusters of floor spikes. Sixteen images in all.
  They are painted once in neutral greys and tinted by each level along a ramp of its own wall colours, half
  greyed so wood, iron and stone still read as themselves. The terrain bake draws a run of one-way tiles as one
  deck (two end caps and as much middle as the run needs), a ladder whole from its top, a brace into each big inner
  corner, and the rest where the decor pass put them. What is behind the play goes into the back bake and is lit
  and fogged with the wall; what is in front is not lit, so it is painted down to about half brightness instead.
  Spikes are drawn as one of the eight clusters per spike tile (picked and mirrored by a hash of the cell), seated
  2 px into the floor and kept near full brightness so they read as a hazard.
  The older black silhouettes in `assets/art/ink/` (`tools/props/kit.mjs`) are the fallback.
- **Props**: the oak door on its stone jamb (seen on edge while shut, as is the jamb, since the wall the doorway is cut through
  runs away from us; it turns toward you as it swings open, or bursts into
  shards of itself when struck hard), the ring gate (a turning tunnel of light once woken), hanging lanterns and
  wall sconces; boss doors drop a portcullis. The **shop** is a trader's pitch set against the back wall (an awning
  on poles over a counter of goods, drawn darker than the props so it reads as part of the wall), with the hooded
  trader standing beside it as a sprite of their own, turned toward you; the older all-in-one stall is the fallback.
- **Sprites**: sheets are sliced into single images by finding each object's outline, then scaled to the size the
  game uses (`icon/` for the HUD and menus, `prop/` and `pick/` at world size).
- **Interface**: frames are kept at twice their on-screen size so they stay sharp on the full-resolution HUD canvas.
  The health and boss bars stretch between fixed end caps; menus use the panel nine-sliced.

Run `python3 tools/process_art.py <folder of original PNGs>` to rebuild `assets/art/` and `src/gen/art.js` (needs
Pillow and NumPy). `npm run build` inlines every image into `dist/tollbound.html`. Every drawing call that uses art
keeps its drawn fallback, so the game still runs if an image is missing.

## The hero

`docs/hero-book.html` is the hero's motion book, drawn for the saffron-and-charcoal design: 19 prompt cards for
GPT Sol (a key-pose sheet, then 18 animation sheets, 156 drawings), each with a copy button, the images to attach
(`assets/hero/reference.png`, and `assets/hero/turnaround.png` for the sabre cards), a checklist and ready-made
follow-ups for when a sheet falls short. Every animation is timed to the game at 60 ticks a second. The cards are
data in `tools/hero/motion.mjs`; `node tools/hero/build-book.mjs` rebuilds the page and `assets/hero/motion.json`.

- He runs low with his arms swept back, and every attack card carries an attack standard: a deep wind-up twisted
  away from the target, a contact drawing that is his longest, lowest pose with his whole body behind the weapon,
  and a follow-through that over-rotates. The sabre cuts get six drawings each; the finisher is a leaping cleave.
- A turn-and-stop card (H4) gives him a skid when he reverses at full speed and a brake when he lets go; the game
  plays them over the slide its physics already does.
- The sheets draw only the scarf's wrap: the game draws its two tails, so they follow his real movement.
- The sabre sheets draw his own sword. Every other weapon sheet puts a flat cyan bar in his fist instead; the importer
  records where it is and which way it points and removes it, and the game draws the maul, the pike, the bow or the
  buckler there. Attack sheets name the drawing where the blow lands, so one sheet is retimed to each weapon's hit.
- Drop a finished sheet in `assets/hero/sol/` under the name on its card and run `python3 -I tools/hero/prep.py`. It
  squares the grid, removes a flat background, scales him to the idle sheet, sets his soles on the ground line,
  shrinks each cell 8 times, snaps it to his palette, and writes `assets/art/hero/<animation>.webp` and
  `src/gen/hero.js` (with his colours, `HERO_LOOK`, which the stand-in figure and the scarf tails use). Previews go to
  `assets/hero/preview/`. Only the sheets you name are re-imported, e.g. `python3 -I tools/hero/prep.py hero_cuts`.
- The game's frames come from the finished pack of his sheets (19 sheets of 512-px cells drawn to one pivot, with
  `Sexton.json`: each frame's scarf knot, hands and weapon marker, and every clip's timing). Put the pack in
  `assets/hero/sol_pack/` (git ignores it, like the other source sheets) and run
  `python3 -I tools/hero/import_pack.py`. Nothing is guessed: each cell is shrunk 8 times about its pivot and snapped
  to his palette, the scarf knot is where the game ties on the tails, the marker's grip and direction are where it
  draws the weapon (read off the clean sheets, so no cyan is left), and the roll and somersault use the pack's
  in-between versions. All 32 animations come from it, the skid and the brake included.
- The frames in the game now come from the **pixel-art revision** of the pack: thin coloured edges instead of a heavy
  outline, silver hair, charcoal clothes and a saffron scarf the sheets draw whole (so the game adds no tails). That
  pack carries no scarf knots, weapon markers or in-betweens, so the importer reads the weapon grip off each cyan bar
  (the end in his glove is the grip), paints the bar out from the colours round it, takes the roll and the
  somersault from the pack's own clips, and keeps the thin sabre blade alive when it shrinks the cut sheets.
- `src/render/hero.js` plays a drawn animation wherever one exists and falls back to the stand-in figure for the
  rest. The death plays by physics: the first three drawings while he is thrown, the last two once he lands.

## Layout

```
index.html            page shell and touch-control styles
src/main.js           boot, fixed 60 Hz loop, scaling, touch controls
src/core/             input (keyboard, gamepad, touch), audio (synthesised), utilities
src/world/            tiles, room templates (hand-drawn and generated), room atlas and room check, biomes, lore,
                      biome scripts (struct), level generator, loot plan, decor, reachability proof
src/game/             player, combat, enemies, bosses, items, props, physics
src/render/           terrain bake, lighting, backgrounds, art loader, character rigs, the drawn hero
src/gen/art.js        list of the processed images (written by tools/process_art.py)
src/gen/hero.js       the hero's drawn animations: timing and anchors (written by tools/hero/import_pack.py)
assets/art/           processed backdrops, doors, props, pickups, icons, interface art, hero frames
assets/hero/          the hero's references, motion timing, and the Sol sheets (sol/)
docs/hero-book.html   the hero's motion book (written by tools/hero/build-book.mjs)
src/ui/hud.js         HUD, menus, map, title and end screens
tools/                dev server, single-file bundler, combat-room generator, art processor, backdrop and prop
                      prompts, hero book
tests/                generator validation
```

Progress is saved in the browser's local storage under `tollbound.save.v1`.
