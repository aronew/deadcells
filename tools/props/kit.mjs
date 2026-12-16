// Prompts for the world props and the black silhouette kit (generated with the default image model on a
// transparent background, then cut up by tools/process_art.py). Usage: node tools/props/kit.mjs > requests.json
//
// Coloured props sit in front of the painted backdrops; the silhouette kit belongs to the play area,
// which is drawn in pure black, so it must be flat black with all its detail in the outline.

const STYLE = [
  'A sprite for a 2D side-scrolling action platformer. Premium hand-painted 2D game art, as in the finest modern',
  'pixel-art action games: painterly and richly detailed, bold readable silhouette, crisp clean edges, rich colour,',
  'strong warm rim light on one side and a cool fill on the other. Strict side view (orthographic), centred, with',
  'a little empty margin all round. Fully transparent background: no ground, no floor line, no cast shadow, no',
  'backdrop, no frame. No text, letters, numbers, logos or watermarks.',
].join(' ');

const INK = [
  'A sheet of separate pieces for a 2D side-scrolling action platformer whose ground, walls and platforms are drawn',
  'as solid pure black silhouettes against colourful painted backgrounds. Every piece is a flat silhouette of pure',
  'black (#000000): no interior detail, no shading, no highlights, no grey, no outline of another colour. All the',
  'detail is in the outline: chipped edges, splinters, rivets, nails and hanging bits that break up the shape.',
  'Strict side view. Fully transparent background. Pieces never touch or overlap each other. No text or labels.',
].join(' ');

export const KIT = [
  { id: 'gate', size: '1024x1536', bg: 'transparent', text: `${STYLE}
A standing travel gate: a tall upright ring of carved dark stone, a little taller than a man, standing on a low stepped stone plinth. The ring is thick and heavy, built from wedge-shaped carved blocks like an arch that closes into a full circle, with a keystone at the top carrying a small carved eye symbol; thin carved grooves along the ring glow pale teal, a few blocks are cracked and chipped, a little moss at the base. The middle of the ring is completely empty and transparent: nothing inside the ring at all.` },
  { id: 'shop', size: '1536x1024', bg: 'transparent', text: `${STYLE}
A wandering merchant's stall: a low wooden counter under a patched, faded canvas awning on crooked poles, hung with small lanterns glowing warm orange, bundles of herbs, bottles, little pouches and a rolled map. Behind the counter sits the merchant: a hunched figure wrapped in a heavy hooded cloak and a wide-brimmed hat, the face hidden in shadow except for two small glinting eyes, one gloved hand resting on a set of scales. A weapon rack with two swords and a bow leans at one side; crates, a barrel and a small chest on the ground in front. Warm lantern light from inside the stall, cool rim light outside. The whole stall is about one and a half times as wide as it is tall.` },
  { id: 'lamps', size: '1536x1024', bg: 'transparent', text: `${STYLE}
Two separate light fixtures side by side with wide empty space between them. On the left: an ornate wrought-iron hanging lantern with a pointed cap and a ring on top to hang it by, glass panes glowing warm orange around a bright candle flame, slender iron cage bars. On the right: a wall torch: an iron bracket mounted on a small back plate, holding a burning torch with a bright orange and yellow flame. Both lit from within with a warm glow on their own ironwork.` },
  { id: 'ink_ledges', size: '2048x1024', bg: 'transparent', text: `${INK}
Four long horizontal pieces stacked from top to bottom, each running nearly the full width and about one twelfth as tall as it is long, evenly spaced with wide transparent gaps between the rows:
1. a rough plank walkway: planks of uneven length with splintered ends, two cross battens underneath and nails poking out;
2. a wooden platform on a heavy beam with diagonal braces under each end and a short length of broken rope dangling from the middle;
3. a stone ledge: a slab of chipped masonry with a ragged underside and two small hanging roots;
4. an iron grate walkway: riveted flat bars with a lattice underneath and a broken chain end hanging below.` },
  { id: 'ink_floor', size: '2048x1024', bg: 'transparent', text: `${INK}
Twelve separate objects that stand on the ground, arranged in a grid of four columns and three rows, each sitting on an invisible floor line at the bottom of its cell, of varied heights: a tall clump of wild grass with seed heads; a low fern; a small leaning gravestone; a pile of skulls and bones; a broken stone column stump; a thorny bush; a toppled iron cage; a cluster of tall reeds; a heap of rubble and bricks; a wooden stake fence, broken; a hooded stone statue, small and weathered; a dead twisted sapling.` },
  { id: 'ink_ceiling', size: '2048x1024', bg: 'transparent', text: `${INK}
Eight separate objects that hang down from a ceiling, arranged in a single row of eight from left to right, each starting at the very top edge of the image and hanging down to a different length: a long tangle of roots; a clump of hanging moss with ragged strands; a cluster of sharp stalactites; a chain ending in a meat hook; a small iron cage on a chain; a torn hanging banner on a pole; long hanging vines with small leaves; a broken wooden beam end with a dangling rope.` },
  // the second dressing set: painted black on white (the model has no transparency) and keyed by luminance
  { id: 'ink_ceiling2', size: '2048x1024', bg: 'white', text: `${INK}
Eight separate objects that hang down from a ceiling, arranged in a single row of eight from left to right with wide gaps, each starting at the very top edge of the image and hanging down to a different length: 1. a ragged cobweb hanging in a sagging triangle with loose torn strands; 2. a small bronze bell hanging from a short rope with a knot; 3. a swinging censer on three thin chains; 4. a cluster of wind chimes made of bent nails and bone tubes on strings; 5. a long frayed bell-rope ending in a thick tassel; 6. bundles of drying herbs tied upside down on a stick; 7. two long chains of different lengths, one with a broken shackle; 8. a ledge of melted candle wax with long dripping wax icicles.` },
  { id: 'ink_floor2', size: '2048x1024', bg: 'white', text: `${INK}
Eight separate objects that stand on the ground, arranged in a grid of four columns and two rows with wide gaps, each sitting on an invisible floor line at the bottom of its cell, of varied heights: 1. a small cluster of mushrooms with tall thin stems and round caps; 2. a cluster of melted candles of different heights with wax pooled at the base; 3. a straw training dummy on a wooden post with a crossbar for arms; 4. a wooden weapon rack holding two spears and a sword; 5. a slanted lectern on a carved stand with an open book; 6. a large cracked bronze bell lying fallen on its side; 7. two stacked barrels with a sack leaning on them; 8. a short stone balustrade railing with five turned posts, one broken.` },
  { id: 'ink_ladder', size: '1024x1536', bg: 'transparent', text: `${INK}
One long wooden ladder standing straight up, filling the height of the image: two slightly uneven side rails and eleven rungs, rungs lashed with rope at a few joints, one rung snapped short, splinters along the rails.` },
];

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(KIT.map((k, i) => ({ index: i, id: k.id, params: { model: 'auto', size: k.size, resolution: '2k', quality: 'high', background: k.bg, prompt: k.text } }))));
}
