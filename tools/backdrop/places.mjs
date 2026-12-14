#!/usr/bin/env node
// The backdrop prompts. Every biome has three depth layers (far, mid, near) painted in four flat greys and
// coloured in the game by a gradient map (src/render/backdrop.js): paint the parallax in grey, colour it
// with a ramp, put coloured mist between the layers. Most places are indoors: a close wall cut by arches
// and windows, the air glowing through the openings. Two are outdoors.
//   node tools/backdrop/places.mjs far          prints the far-layer prompts as JSON
//   node tools/backdrop/places.mjs mid undercroft
// Paint with a 3:2 canvas and a transparent background; save the results as <id>_<layer>.png and run
// python3 -I tools/process_art.py <dir> to bring them into the game.

export const LAYERS = {
  far: { title: 'FAR', body: '#b4b4b4', face: '#c6c6c6', shade: '#a2a2a2', scale: 'a doorway would be 50 px tall' },
  mid: { title: 'MIDDLE', body: '#808080', face: '#949494', shade: '#6c6c6c', scale: 'a doorway would be 75 px tall', cover: 'The shapes cover no more than about 35% of the canvas; the rest is empty, transparent air.' },
  near: { title: 'NEAR', body: '#4c4c4c', face: '#5e5e5e', shade: '#3a3a3a', scale: 'full size: a doorway would be 110 px tall', cover: 'The shapes cover no more than about 22% of the canvas. Mostly empty air, so it never hides what is behind it.' },
};

const ROLE = {
  'far-indoor': 'The furthest thing you see in this hall: its back wall, standing close. A wall that fills most of the canvas, cut through by big openings where the air shows. Large calm shapes, the least detail of the three layers.',
  'far-outdoor': 'The furthest thing you see: big, simple, calm shapes along the horizon that set where we are. The least detail of the three layers.',
  mid: 'Where the eye rests: the structures that give the place its character, with the most detail of the three layers.',
  near: 'Passes just behind the player and moves fastest: a few large, plain shapes with strong silhouettes.',
};
const COVER = {
  'far-indoor': 'The wall covers about 60% of the canvas. The openings, and the space above any broken top, are empty transparent air.',
  'far-outdoor': 'The shapes cover no more than about 40% of the canvas, mostly in the lower two thirds; the rest is empty transparent air.',
};

export const PLACES = [
  { id: 'undercroft', name: 'The Undercroft', view: 'indoor', hue: 'cold deep blue, lights warm amber',
    mood: 'A drowned crypt under a hill citadel: heavy low vaults, shelves of the dead, cold water-light.',
    far: 'The back wall of a vast crypt, built of very large plain stone blocks (each 60 to 140 px wide, joints drawn as 6 px lines of the shade grey, many joints left out). A two-tier arcade of round arches: the lower arches tall and wide, two of them bricked up and one half collapsed; the upper row small and uneven. Three tall narrow windows high up with thick iron bars across their openings. All arch and window openings are holes.',
    mid: 'Free-standing slabs of wall with rows of burial niches cut into them like shelves, some niches holding long wrapped bundles; a short flight of stone stairs that climbs and stops in the air; an arch with an iron gate hanging from one hinge; two hanging iron cages on long chains that drop from the top edge to different heights.',
    near: 'Two thick round stone pillars from the top edge down to the ground band, with square plinths and plain capitals, one cracked through and patched; one heavy chain with a hook hanging from the top edge; clumps of thick roots that came through the ceiling hanging from the top edge.',
    wrong: 'in one niche a wrapped figure sits upright instead of lying down' },
  { id: 'rookery', name: 'Rookery Heights', view: 'outdoor', hue: 'sunset red and orange, lights pale gold',
    mood: 'The wall-walks on the outer ramparts of a hill citadel at sunset: wind, crooked timber galleries, big nests.',
    far: 'The citadel\'s distant outline along a ridge: long crenellated curtain walls stepping up and down the hill, slim round towers of very different heights with tall pointed conical roofs, one tower broken off halfway, one long arched bridge between two towers. A few tiny lit windows.',
    mid: 'Closer ramparts: a crenellated wall-walk with timber galleries jutting out on beams, a wooden crane arm with a rope and a hanging basket, three tall poles with large round stick nests on top, a pole with a torn pennant.',
    near: 'Two tall broken stone wall ends rising from the ground band, ragged at the top; a timber scaffold of poles and planks; ropes and a torn net that sag down from the top edge, with two big stick nests caught in them.',
    wrong: 'one nest on the poles is as big as a house and a long feathered tail hangs out of it' },
  { id: 'sump', name: 'The Sump', view: 'indoor', hue: 'acid green, lights orange',
    mood: 'The citadel\'s drains: brick cisterns, sluices, pipes, slime and sick green light.',
    far: 'The back wall of a huge brick cistern: two tiers of tall round arches on thick piers like an aqueduct, the lower arches standing in a flat waterline (the ground band is the water); round drain mouths with grates between the arches; brick shown as a few long horizontal courses in the shade grey, not every brick. All arch openings and the gaps between grate bars are holes.',
    mid: 'Large iron pipes that bend down from the top edge and run into the ground band, with flanges and one big wheel valve; a sluice gate in a timber frame, raised on two chains; a plank walkway on trestles; a heap of barrels.',
    near: 'Two fat brick piers from the top edge to the ground band, one bulging and cracked; a huge pipe that drops from the top edge and breaks off in mid-air; long strands of slime and roots dropping from the top edge in uneven clumps.',
    wrong: 'behind one grate, two small white eyes (they count among the lights)' },
  { id: 'foundry', name: 'The Foundry', view: 'indoor', hue: 'furnace orange, lights yellow-white',
    mood: 'Brass works that never stopped: furnaces, chains, gear trains, the heat coming from below.',
    far: 'The back wall of a foundry hall in large brick panels framed by iron beams: three tall furnace stacks with round bellies and banded chimneys that run off the top edge; between them, arched furnace mouths left open (holes) so the fire-lit air shows through; two iron gantries crossing between the stacks.',
    mid: 'Two big gear wheels of different sizes on a timber frame, their spokes cut out as holes, one partly hidden behind the other; a pouring ladle hanging from a crane beam on chains (the beam stops inside the canvas); racks of stacked ingots and box-shaped moulds rising from the ground band; a conveyor on trestles.',
    near: 'Two heavy riveted iron columns from the top edge to the ground band, with angle brackets; thick chains with hooks and one pair of long tongs hanging from the top edge to different heights.',
    wrong: 'on the conveyor, a row of brass masks, all facing the viewer' },
  { id: 'founder', name: 'The Casting Floor', view: 'indoor', hue: 'blood red, lights hot yellow',
    mood: 'The great casting pit where one giant furnace never cools: stepped channels, cranes, red heat.',
    far: 'The back wall of a vast casting hall: one huge furnace in the middle, a stepped mass of masonry with a wide arched mouth open (a hole) to the glowing air, flanked by tall stepped buttresses and two smaller arched furnace mouths; a row of small square vents near the top; the masonry shown as a few large blocks.',
    mid: 'A huge crane gantry on two lattice legs that crosses most of the width and stops before both side edges; hanging from it on four chains, a big square box-shaped mould frame; stepped pouring channels that come down in zigzags; cooling racks of ingots on the ground band.',
    near: 'Two massive stone columns banded with iron from the top edge to the ground band; heavy chains and hooks; one huge pair of tongs hanging from the top edge.',
    wrong: 'one hook carries a long leather apron and a mask, as if someone had just taken them off' },
  { id: 'reliquary', name: 'The Reliquary', view: 'indoor', hue: 'deep violet, lights candle gold',
    mood: 'A tall nave where saints are kept under glass: pointed windows, statues, candles, violet gloom.',
    far: 'The back wall of a tall nave: a row of very tall pointed-arch windows of slightly different widths, each split by two plain stone mullions and topped with one round opening; the window openings are holes; thick wall piers between them; a gallery of small round arches above, partly broken. Plain flat stone, almost no block lines.',
    mid: 'Tall hooded saint statues on plinths of different heights, hands folded, heads bowed; glass reliquary cases on stands (tall flat rectangles with thin frames and a small dark shape inside); tall iron candle stands with small white flames; long narrow banners hanging from the top edge.',
    near: 'Two clustered columns (each a bundle of three shafts) from the top edge to the ground band; a censer on a long chain hanging from the top edge; a long torn banner.',
    wrong: 'one statue has turned its head to face the viewer while the others look down' },
  { id: 'crown', name: 'The Crown', view: 'outdoor', hue: 'night teal, lights pale cyan',
    mood: 'The roofs at the very top of the citadel at night: spires, buttresses, a broken stone crown, wind.',
    far: 'A ring of distant spires and pinnacles of very different heights, thin and sharp, two snapped off; on the tallest tower, a great broken crown of pointed battlements; tiny lit windows.',
    mid: 'Steep roof ridges with small spikes along them, flying buttresses arcing between pier tops, stone water-spouts jutting out sideways, a timber scaffold on one roof, a broken spire lying across two roofs.',
    near: 'Two spiky pinnacle tops rising from the ground band; a chain that hangs from the top edge; a broken buttress arm that reaches in from the top edge.',
    wrong: 'one statue on a buttress is climbing down headfirst' },
  { id: 'lull', name: 'The Lull', view: 'indoor', hue: 'calm teal, lights soft warm yellow',
    mood: 'A small flooded chapel where nothing hunts: still water, moss, hanging lanterns, quiet.',
    far: 'The back wall of a small chapel of plain stone blocks: three round-headed windows and one big round window above, all openings holes; ivy hanging from the top in a few large clumps; one corner of the wall fallen in.',
    mid: 'Old benches stacked against each other, a small altar table under a cloth, hanging lanterns on chains with small white lights, a tree growing up through a broken floor, its canopy spreading under the roof.',
    near: 'Two stone pillars wrapped in ivy from the top edge to the ground band; strands of moss hanging from the top edge; one lantern on a long chain.',
    wrong: 'one bench has been set facing the wall' },
];

export function prompt(p, k) {
  const L = LAYERS[k], key = k === 'far' ? 'far-' + p.view : k;
  return [
    'STYLE AND TECHNICAL RULES',
    'This is one of three background layers for a 2D side-view action platformer. The game stacks the three layers behind the play area and slides them at different speeds (parallax). It is painted in GREY ONLY: the game colours it afterwards with a gradient map, the way a photo is tinted.',
    '',
    'Values',
    `- Exactly four flat greys: body ${L.body} (almost everything), face ${L.face} (a lighter top or side plane, in a few large flat areas), shade ${L.shade} (a darker underside, recess or joint), and pure white #ffffff only for small lights (lit windows, flames, lamps): at most 20 marks, none bigger than 16 px.`,
    '- Nothing else: no black, no outlines, no gradients, no soft shading, no texture noise, no dithering, no colour.',
    '- Do not paint sky, mist, fog, smoke, glow, light rays, rain or particles. The game adds the air and the coloured mist itself.',
    '',
    'Shapes',
    '- Flat cut-paper shapes with crisp hard edges, like the backgrounds of a modern pixel-art action platformer. Big, simple, readable silhouettes; detail only where it reads from far away.',
    '- Strict side view (flat elevation): no perspective, no vanishing point, no floor plane.',
    '- Uneven on purpose: different heights, widths and spacing; things lean, crack, sag or break off. No even repetition and no symmetry.',
    '- Nothing thinner than 6 px: the game shrinks the picture about two times.',
    '- ' + (COVER[key] || L.cover),
    '- Openings (arches, windows, the gaps between bars) are holes: fully transparent, so the air shows through them.',
    '',
    'Canvas',
    '- Landscape, 3:2. Fully transparent background (alpha PNG). If transparency is impossible: one flat pure #FF00FF background right up to every edge, with no shadow.',
    '- The bottom 70 to 110 px is a flat ground band of the body grey across the full width (it may rise and fall a little in the middle). Things stand on it.',
    '- Shapes may run off the top edge and off the left and right edges: the game mirrors the picture at its sides to repeat it.',
    `- Scale for this layer: ${L.scale}.`,
    '- No people, creatures or characters except what the layer names. No bells of any kind. No text, letters, numbers, logos, signatures, watermarks or frames.',
    '',
    `THE PLACE: ${p.name.toUpperCase()} (${p.view === 'indoor' ? 'indoors' : 'outdoors'})`,
    '- ' + p.mood,
    `- For your understanding only (do not paint colour): the game will tint it ${p.hue}.`,
    '',
    `THIS LAYER: ${L.title}`,
    '- ' + ROLE[key],
    '- Paint: ' + p[k],
    ...(k === 'mid' ? [`- Hidden among them, small and off-centre: ${p.wrong}. Same flat greys as everything else, so it is only noticed on a second look.`] : []),
    ...(k !== 'far' ? [`- The layer${k === 'near' ? 's' : ''} already painted for this place ${k === 'near' ? 'are' : 'is'} attached. Match the drawing style, but do not repeat the same shapes or put things at the same x positions: this layer shows through the gaps of the one in front.`] : []),
  ].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [k = 'far', only] = process.argv.slice(2);
  const out = PLACES.filter((p) => !only || only.split(',').includes(p.id)).map((p) => ({ id: p.id, layer: k, prompt: prompt(p, k) }));
  process.stdout.write(JSON.stringify(out, null, 1) + '\n');
}
