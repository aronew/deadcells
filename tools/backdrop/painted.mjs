#!/usr/bin/env node
// The backdrop prompts, painted in full colour. Every place has three depth layers that the game slides at
// different speeds behind a play area drawn as pure black silhouettes: a far layer painted edge to edge
// (the brightest, haziest plane, where the light comes from), a middle layer and a near layer on
// transparent backgrounds that step darker toward the viewer. The far layer is made first; the other two
// are made with it attached, so the light and palette carry through.
//   node tools/backdrop/painted.mjs far                prints the far-layer requests as JSON
//   node tools/backdrop/painted.mjs mid undercroft     one place
// Save the results as <id>_<layer>.png and run python3 -I tools/process_art.py <dir> to bring them in.

export const PLACES = [
  { id: 'undercroft', view: 'indoor', name: 'a drowned crypt beneath a hill citadel',
    hue: 'cold deep blues and blue-teal, with warm amber candle and lantern light as the only warm colour', shadow: 'deep navy blue', light: 'pale blue-white moonlight and amber candlelight',
    far: 'The back wall of a vast drowned crypt: towering round arches in two tiers, the lower ones half under still deep-blue water, rows of burial niches holding wrapped bodies on stone shelves, three tall barred windows high up letting in long shafts of cold blue-white moonlight, rippling water-light on the stone, mist lying on the water along the bottom.',
    mid: 'Free-standing crypt walls with stacked burial niches, urns and a few amber candles; a broken stone staircase that climbs and stops in mid-air; an arch with a half-fallen iron gate; two iron cages hanging on long chains from the top edge at different heights.',
    near: 'Two thick round stone pillars running from the top edge to the bottom edge, ancient and cracked, with tangled roots hanging from above and one heavy chain with a hook.' },
  { id: 'rookery', view: 'outdoor', name: 'the outer ramparts of a hill citadel at sunset',
    hue: 'a blazing sunset: crimson, coral, orange and gold in the sky, plum and purple in the shadows', shadow: 'plum purple', light: 'low golden sunlight',
    far: 'A huge sunset sky with layered, sculpted clouds lit gold and pink, a low blazing sun near the middle; along a far ridge, the distant ramparts of the citadel: crenellated walls stepping up and down the hill, slim towers with tall conical roofs of very different heights, one broken halfway, a long arched bridge between two towers, a few tiny lit windows.',
    mid: 'Closer battlements: a crenellated wall-walk with crooked timber galleries jutting out on beams, a wooden crane arm with a rope and a hanging basket, three tall poles topped with huge round stick nests, torn pennants streaming in the wind.',
    near: 'Two tall broken stone wall ends rising from the bottom edge, ragged at the top; a timber scaffold of poles and planks; ropes and a torn net sagging down from the top edge with a big stick nest caught in it.' },
  { id: 'sump', view: 'indoor', name: 'the drains and cisterns under the citadel',
    hue: 'toxic acid greens, lime and murky olive, with warm orange lantern light as the only warm colour', shadow: 'deep bottle green', light: 'sickly glowing green light rising from the water, and a few orange lanterns',
    far: 'The back wall of a colossal brick cistern: tiers of tall aqueduct arches on thick piers, huge round drain mouths with iron grates pouring glowing green water in waterfalls, green light rising from below, thick mist over the water along the bottom.',
    mid: 'Huge riveted iron pipes bending down from the top edge with flanges and a big wheel valve; a raised sluice gate in a timber frame hanging on two chains; a plank walkway on trestles; a heap of barrels; slime dripping in long strands.',
    near: 'Two fat brick piers from the top edge to the bottom edge, one bulging and cracked and wet with slime; a huge broken pipe hanging from the top edge, dripping; long strands of slime and roots.' },
  { id: 'founder', view: 'indoor', name: 'a vast casting hall where one giant furnace never cools',
    hue: 'deep blood red and crimson, with molten orange, yellow and white-hot light', shadow: 'dark oxblood red', light: 'white-hot and orange furnace glow from below and behind',
    far: 'The back wall of a vast casting hall, dominated by one enormous furnace in the middle whose wide arched mouth blazes with white-hot light; stepped masonry buttresses either side; channels of glowing molten metal running down the wall; heat shimmer, drifting sparks and smoke rising.',
    mid: 'A huge crane gantry on two lattice legs crossing most of the width, holding a giant square mould frame on four chains; stepped zigzag pouring channels glowing with molten metal; racks of cooling ingots.',
    near: 'Two massive stone columns banded with iron from the top edge to the bottom edge; heavy chains and hooks; one huge pair of tongs hanging from the top edge.' },
  { id: 'foundry', view: 'indoor', name: 'brass works that never stopped',
    hue: 'furnace orange, amber and rust brown, with cool teal-grey shadows for contrast', shadow: 'dark rust brown and teal-grey', light: 'yellow-white furnace light and hot orange glow',
    far: 'The back wall of a great foundry hall: three tall furnace stacks with glowing round bellies and banded chimneys running off the top edge, iron gantries crossing between them, brick panels framed by iron beams, furnace mouths pouring warm light, steam and smoke drifting high up.',
    mid: 'Two giant brass gear wheels on a timber frame, one partly behind the other; a pouring ladle hanging from a crane beam on chains; racks of stacked ingots and moulds; a conveyor on trestles.',
    near: 'Two heavy riveted iron columns from the top edge to the bottom edge with angle brackets; thick chains with hooks and a pair of long tongs hanging from the top edge.' },
  { id: 'reliquary', view: 'indoor', name: 'a tall nave where saints are kept under glass',
    hue: 'deep violet, magenta and indigo, with candle gold and jewel-toned stained glass', shadow: 'deep indigo violet', light: 'rose and violet light through stained glass, and candle gold',
    far: 'The back wall of a towering gothic nave: a row of enormous pointed stained-glass windows of slightly different widths glowing violet, rose and gold, thick piers between them, a broken upper gallery of small arches, light pouring in long diagonal rays through the haze.',
    mid: 'Tall hooded saint statues on plinths of different heights, hands folded, heads bowed; glass reliquary cases on stands with dim relics inside; tall iron candelabra holding many small candles; long narrow banners hanging from the top edge.',
    near: 'Two clustered gothic columns, each a bundle of three shafts, from the top edge to the bottom edge; a censer on a long chain hanging from the top edge; a long torn banner.' },
  { id: 'crown', view: 'outdoor', name: 'the roofs at the very top of the citadel at night',
    hue: 'night teal and deep blue, pale cyan moonlight, a few tiny warm windows', shadow: 'deep night blue', light: 'pale cyan moonlight',
    far: 'A vast night sky with a huge pale moon and drifting silver-edged clouds, faint stars; a ring of distant spires and pinnacles of very different heights, thin and sharp, two snapped off; on the tallest tower a great broken crown of pointed battlements; a few tiny warm windows.',
    mid: 'Steep roof ridges with small spikes along them, flying buttresses arcing between pier tops, stone water-spouts jutting out sideways, a timber scaffold on one roof, a broken spire lying across two roofs.',
    near: 'Two spiky pinnacle tops rising from the bottom edge; a chain hanging from the top edge; a broken buttress arm reaching in from the top edge.' },
  { id: 'lull', view: 'indoor', name: 'a small flooded chapel where nothing hunts',
    hue: 'calm teal and sea green, with soft warm yellow lantern light', shadow: 'deep teal', light: 'soft daylight through the windows and warm yellow lanterns',
    far: 'The back wall of a small, half-ruined flooded chapel: three round-headed windows and a big round window above them letting in soft beams of light, ivy hanging in large clumps, one corner of the wall fallen in to show sky, still water reflecting the light along the bottom.',
    mid: 'A tree growing up through the broken floor with its leafy canopy spreading under the roof; old pews stacked against each other; a small altar under a cloth with candles; lanterns hanging on chains with warm lights.',
    near: 'Two stone pillars wrapped in ivy from the top edge to the bottom edge; long strands of moss hanging from the top edge; one lantern on a long chain.' },
];

const STYLE = (p) => [
  'A background layer for a 2D side-scrolling action platformer. Premium hand-painted 2D game art, as in the finest modern pixel-art action games: painterly and richly detailed, bold readable shapes, saturated colour, dramatic coloured light and deep atmospheric perspective. Crisp clean edges; no blur, no photographic texture, no noise, no film grain.',
  `The place: ${p.name}. Palette: ${p.hue}.`,
  'In the game this sits behind a play area whose floors and walls are drawn as pure black silhouettes, so this picture is never black itself: even its darkest shadows are a deep saturated colour, clearly lighter than black.',
  'Strict orthographic side view, like a stage flat: no perspective floor, no vanishing point, no tilted camera, no foreground ground or floor along the bottom.',
  'The game repeats the picture sideways by mirroring it at its left and right edges, so nothing important is cut in half at those edges.',
  'No people, characters, creatures, animals or birds. No bells of any kind. No text, letters, numbers, logos, signatures, watermarks, frames or borders.',
].join('\n');

export function prompt(p, k) {
  const lines = [STYLE(p), ''];
  if (k === 'far') lines.push(
    'THIS IS THE FAR LAYER, the furthest plane. Exact canvas 2048 x 1024, painted edge to edge with no transparency.',
    p.far,
    `It is the brightest and haziest of the three layers: soft contrast, the air full of light, the main light being ${p.light}. Big calm shapes; small details only where they catch the light. The lower third melts into luminous haze.`);
  if (k === 'mid') lines.push(
    'THIS IS THE MIDDLE LAYER. Exact canvas 2048 x 1024 with a fully transparent background (alpha PNG); everything that is not one of the things below is transparent.',
    p.mid,
    `Darker, more saturated and more contrasted than the attached far layer (image A), with the most detail of the three layers. Edges that face the light catch a thin bright rim of ${p.light}. The shapes rise from the bottom edge or hang from the top edge, cover about 35 to 45 percent of the canvas and leave wide clear gaps where the far layer shows through. Match image A's style, palette and light direction exactly.`);
  if (k === 'near') lines.push(
    'THIS IS THE NEAR LAYER, just behind the play area; it moves fastest. Exact canvas 2048 x 1024 with a fully transparent background (alpha PNG); everything that is not one of the things below is transparent.',
    p.near,
    `Low-key and dark: ${/^(deep|dark)\b/.test(p.shadow) ? p.shadow : `deep ${p.shadow}`} shadow tones (never pure black) with a crisp rim of ${p.light} on the edges facing the light, and a little soft haze toward the bottom. Large simple shapes running off the top and bottom edges, covering only about 20 to 30 percent of the canvas: mostly empty air. Match the style, palette and light of the attached far layer (image A).`);
  return lines.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [k = 'far', only] = process.argv.slice(2);
  const out = PLACES.filter((p) => !only || only.split(',').includes(p.id)).map((p) => ({ id: p.id, layer: k, prompt: prompt(p, k) }));
  process.stdout.write(JSON.stringify(out, null, 1) + '\n');
}
