#!/usr/bin/env node
// Prompts for the coloured play kit: platform decks, the ladder, corner braces, what hangs from ceilings
// and stands on floors, the pieces fixed to the back walls (one sheet per decor kit), and the shop. They
// replace the black silhouette kit of tools/props/kit.mjs.
//
// The rooms of the games this one learns from are dressed in painted, coloured pieces that sit in the
// level's light and colour: a window on the back wall is lit by the torch beside it and is as blue as the
// rest of the crypt. So the pieces are painted once in neutral, desaturated stone, wood and iron, and the
// game grades each one through the level's colour ramp and lights it (src/render/terrain.js), which makes
// one set serve every level.
//   node tools/props/playkit.mjs > requests.json     (then python3 -I tools/process_art.py <dir>)

const NEUTRAL = [
  'A sheet of separate sprites for a 2D side-scrolling action platformer, in the look of the best modern pixel-art',
  'action games: hand-painted, chunky readable shapes, simple flat shading in three or four tones, soft light from',
  'the upper left, crisp clean edges, a little wear and chipping. Painted in NEUTRAL, DESATURATED colours only:',
  'weathered grey stone, dark grey-brown wood, dark iron, dull bone and faded grey cloth, in middle to dark values,',
  'with no saturated colour and no glow, because the game tints every piece to the colours of each level.',
  'Strict side view (orthographic), as seen face on. Fully transparent background: no ground line, no floor, no',
  'cast shadow, no wall or backdrop behind the pieces. The pieces never touch or overlap each other: wide',
  'transparent gaps between them. No text, labels, letters or numbers.',
].join(' ');

const PROP = [
  'A sprite for a 2D side-scrolling action platformer, in the look of the best modern pixel-art action games:',
  'hand-painted, chunky readable shapes, simple shading in a few tones, crisp clean edges. Muted, slightly',
  'desaturated colours in middle to dark values, so it sits in a dim dungeon lit by torches. Strict side view',
  '(orthographic). Fully transparent background: no ground line, no floor, no cast shadow, no backdrop, no frame.',
  'No text, letters, numbers, logos or watermarks.',
].join(' ');

const GRID = (cols, rows) => `The pieces are laid out in a grid of ${cols} columns and ${rows} rows, one piece centred in each cell, in reading order (left to right, then the next row).`;

export const PLAYKIT = [
  { id: 'kit_ledges', size: '2048x1024', text: `${NEUTRAL}
Three long horizontal platform pieces stacked from top to bottom, each running nearly the full width of the image and about one tenth as tall as it is long, evenly spaced with wide transparent gaps between the rows. Each has a finished end at its left and at its right, and an even, plain middle that could repeat. The flat top surface is where a character stands.
1. a wooden walkway: a deck of thick planks on a heavy beam, with a short diagonal brace under each end and a few nail heads;
2. a stone ledge: one long slab of dressed stone with a chamfered top edge, a ragged broken underside and the ends cut square;
3. an iron grate walkway: a riveted flat iron frame with a lattice of crossed bars under the deck.` },
  { id: 'kit_ladder', size: '1024x1536', text: `${NEUTRAL}
One long wooden ladder standing straight up and filling the full height of the image, centred, about one fifth as wide as the image: two straight side rails and evenly spaced round rungs, the same distance apart all the way up so it can repeat, with a rope lashing at a few joints.` },
  { id: 'kit_hang', size: '2048x1024', text: `${NEUTRAL}
Eight separate objects that hang down from a ceiling, in a single row of eight from left to right, each starting at the very top edge of the image and hanging down to a different length, with wide gaps between them:
1. a long tangle of hanging roots; 2. a clump of hanging moss with ragged strands; 3. a cluster of rock stalactites; 4. an iron chain ending in a meat hook; 5. a small iron cage hanging on a chain; 6. a torn cloth banner hanging from a short pole; 7. long hanging vines with small leaves; 8. a broken wooden beam end with a coil of rope dangling from it.` },
  { id: 'kit_floor', size: '2048x1024', text: `${NEUTRAL}
${GRID(4, 3)} Every piece stands on an invisible floor line at the bottom of its cell, and they are of varied heights:
a tall clump of wild grass; a low fern; a small leaning gravestone; a pile of skulls and bones; a broken stone column stump; a thorny bush; a toppled iron cage lying on its side; a cluster of tall reeds; a heap of rubble and broken bricks; a short broken wooden stake fence; a small hooded stone statue on a plinth; a dead twisted sapling.` },
  { id: 'kit_braces', size: '2048x1024', text: `${NEUTRAL}
Two separate timber corner braces side by side, with a wide gap between them, each made to be fixed into the top-left corner where a wall meets a ceiling: a horizontal beam along the top, a vertical post down the left side, and a diagonal strut between them, held with iron straps and big nail heads. The left one is small and light; the right one is twice the size, heavy and squared. Each fits inside a square, with its beam along the top edge of that square and its post along the left edge.` },
  // the back-wall pieces, one sheet per decor kit; process_art.py fits each into its size in cells
  { id: 'wall_hall', size: '2048x1024', text: `${NEUTRAL}
Eight separate pieces that are fixed flat to an old stone crypt wall (only the pieces, no wall around them). ${GRID(4, 2)}
a tall narrow arched window with iron bars, the glass a flat pale grey; an arched stone niche holding a funeral urn and two candle stubs; a pair of iron wall shackles on short chains; a heavy iron ring on a square plate; an iron wall bracket for a torch, without a torch; a stone shelf holding skulls and bones; a broken patch of plaster with the bricks showing through it; a long tattered tapestry hanging from a rod.` },
  { id: 'wall_works', size: '2048x1024', text: `${NEUTRAL}
Eight separate pieces that are fixed flat to the wall of an old drain and pump works (only the pieces, no wall around them). ${GRID(4, 2)}
a louvred iron vent; a short run of riveted iron pipe with flanges, an elbow and a valve wheel; a round iron sewer grate in a ring of stone; a pressure gauge on a short pipe; a pair of iron chains hanging in loops; a heavy iron ring on a plate; a wooden shelf with stoneware jars and bottles; a damp stain of moss and dripping slime.` },
  { id: 'wall_forge', size: '2048x1024', text: `${NEUTRAL}
Eight separate pieces that are fixed flat to the wall of an old foundry (only the pieces, no wall around them). ${GRID(4, 2)}
a louvred iron vent; a large iron cog wheel; a pair of iron chains hanging in loops; a short run of riveted pipe with an elbow and a valve wheel; a tool rack holding tongs, hammers and a ladle; a round iron furnace grate in a ring of firebrick; a cracked patch of wall with soot; a riveted iron plate with bolts.` },
  { id: 'wall_nave', size: '2048x1024', text: `${NEUTRAL}
Eight separate pieces that are fixed flat to the wall of an old church nave (only the pieces, no wall around them). ${GRID(4, 2)}
a tall pointed lancet window of leaded glass, the glass flat grey panes; an arched niche holding a small hooded saint statue; a heraldic shield with two crossed swords behind it; a stone shelf of candles and a small book; an iron wall bracket for a torch, without a torch; a long hanging banner with a pointed tail; a carved stone memorial plaque, blank; a crack in the wall with a fallen chip of stone.` },
  { id: 'wall_ruins', size: '2048x1024', text: `${NEUTRAL}
Eight separate pieces that are fixed flat to the outer wall of an old castle rampart (only the pieces, no wall around them). ${GRID(4, 2)}
a narrow arrow-slit window in a stone frame; a round wooden shield with an iron boss; an iron wall bracket for a torch, without a torch; a long torn pennant hanging from a short pole; a crack in the wall with a tuft of ivy; a small barred window; a heavy iron ring on a plate; a carved stone crest, worn smooth.` },
  // big set pieces that stand on a floor against the back wall, a room's centrepiece; the recess inside each
  // is painted dark, and nothing of the wall around it is painted
  { id: 'wall_arch_a', size: '2048x1024', text: `${NEUTRAL}
Four separate large architectural pieces that stand on a floor against a dungeon's back wall, in a single row of four from left to right, each about twice as tall as it is wide and standing on an invisible floor line at the bottom of the image, with wide transparent gaps between them. Only the piece itself is painted: no wall, bricks or floor around or behind it. The recess inside each is painted as deep shadow.
1. a great round-topped stone archway of big dressed blocks with a keystone, opening onto a deep dark passage, two worn steps at its foot;
2. a tall arched burial alcove: stone shelves stacked inside it holding skulls and bones, and a stone coffin lying at its foot;
3. a tall pointed gothic arch with carved mouldings, a hooded stone saint on a plinth standing in its dark recess;
4. an arcade bay: two slender stone columns with carved capitals carrying a pointed arch over a dark empty recess.` },
  { id: 'wall_arch_b', size: '2048x1024', text: `${NEUTRAL}
Four separate large architectural pieces that stand on a floor against a dungeon's back wall, in a single row of four from left to right, each about as tall as it is wide or a little taller, standing on an invisible floor line at the bottom of the image, with wide transparent gaps between them. Only the piece itself is painted: no wall, bricks or floor around or behind it. The recess inside each is painted as deep shadow.
1. a huge round brick culvert mouth with a heavy rusted iron grate across it and slime dripping from its lip;
2. a riveted iron sluice gate set in a heavy stone frame, with a big iron wheel and a toothed rack above it;
3. a great brick furnace arch with a dark cold mouth, iron doors hanging open, and a chain hoist above it;
4. a crumbling stone archway, half of its arch fallen away, broken blocks at its foot and ivy trailing from it.` },
  // the doors: a heavy door seen on edge, turning and face on (the game turns it as it swings open), the
  // boss door's portcullis, and the stone frame drawn on the wall around every door
  { id: 'doors_kit', size: '2048x1024', text: `${PROP}
Five separate pieces in a single row of five from left to right, each filling most of the height of the image and standing on an invisible floor line at the bottom, with wide transparent gaps between them. Weathered dark grey-brown oak planks, blackened iron straps, studs and hinges, muted and dark, nothing orange.
1. a heavy iron-bound wooden door seen exactly edge on: a narrow upright strip, as thick as the door, with the ends of its iron straps;
2. the same door turned two thirds of the way toward us, seen at a steep angle, narrow and foreshortened;
3. the same door seen straight on: tall planks, three iron straps with big hinges on its left side, an iron ring handle;
4. a heavy iron portcullis: a grid of thick iron bars with pointed tips at the bottom;
5. a stone doorway frame: two upright jambs of dressed stone and a flat lintel with a keystone across their top, the whole middle open and empty (fully transparent).` },
  { id: 'spikes_kit', size: '2048x1024', text: `${NEUTRAL}
${GRID(4, 2)} Eight separate clusters of floor spikes, each standing on an invisible floor line at the bottom of its cell and about twice as wide as it is tall: three or four sharp iron spikes of slightly different heights rising from a low riveted iron base strip, some bent, nicked and stained dark at the tips.` },
  // the shop: a pitch set against the back wall, and the trader standing in front of it
  { id: 'shop_pitch', size: '2048x1024', text: `${PROP}
A travelling trader's pitch set up against a dungeon wall, seen face on: a large patched canvas awning stretched out from the wall on two tall crooked wooden poles and ropes, sagging in the middle, its front edge cut into a ragged fringe, in faded dusky violet and teal cloth; under it a long low wooden counter with goods laid out on it (bottles, pouches, rolled scrolls, a small strongbox), a few bundles of herbs and two unlit glass lanterns hanging from the awning's frame, and a wooden weapon rack with two swords at one end. Nobody is there: no people or creatures. About two and a half times as wide as it is tall.` },
  { id: 'merchant', size: '1024x1536', text: `${PROP}
An original character design: a wandering trader standing upright, full figure, seen from the side and facing left, filling most of the height of the image. Tall and thin, wrapped in layers of ragged dusky-violet robes and a deep wide hood that hides the face in shadow apart from two small glinting pale eyes, a long scarf, one hand resting on a tall crooked walking staff with a small lantern hanging from its top, and a huge overstuffed pack of goods on the back, hung with pots, bottles and pouches. Calm, patient, a little mysterious.` },
];

if (import.meta.url === `file://${process.argv[1]}`) {
  const only = process.argv[2] ? process.argv[2].split(',') : null;
  console.log(JSON.stringify(PLAYKIT.filter((k) => !only || only.includes(k.id)).map((k, i) => ({
    index: i, id: k.id, params: { model: 'auto', size: k.size, resolution: '2k', quality: 'high', background: 'transparent', prompt: k.text },
  }))));
}
