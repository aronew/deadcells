// The hero's motion book as data: one card per sheet that GPT Sol paints.
// tools/hero/build-book.mjs turns it into docs/hero-book.html (the prompts, one copy button per card) and
// assets/hero/motion.json (the timing that tools/hero/prep.py and the game read). Change a card here, then run:
//   node tools/hero/build-book.mjs
//
// Ticks are the game's fixed steps: 60 a second. The numbers match src/game/tuning.js (MOVE) and the weapon moves
// in src/game/items.js: a roll is 20 ticks, a ledge mantle 10, a drink 42 with the swallow on tick 25, the sabre's
// first cut 18 with the blade landing on tick 4.
//
// Every cell is 512 px. He stands 320 px tall (boot soles to the top of his ponytail) with his soles on y = 448 and
// his body centred on x = 256. Attack sheets that need room ahead of him put his body at x = 192 instead (`centre`).
// The game shrinks each cell 8 times, so he is 40 px tall beside 24 px tiles.
//
// Attack animations name their `contact` frame: the drawing where the blow lands. The game retimes an attack sheet
// to each weapon that uses it by lining that frame up with the weapon's hit, so one sheet serves a fast and a slow
// weapon alike.

export const CELL = 512, GROUND = 448, CENTRE = 256, SHRINK = 8;
const EIGHT = { cols: 4, rows: 2, words: '2048×1024 px, 4 columns × 2 rows of 512-px cells' };
const TWELVE = { cols: 4, rows: 3, words: '2048×1536 px, 4 columns × 3 rows of 512-px cells. If Sol cannot make that size, make frames 1–8 on a 2048×1024 sheet and frames 9–12 on a second one, saved with _a and _b' };

// His colours. prep.py snaps every pixel of a finished sheet to these, so all sheets match.
export const PALETTE = {
  outline: '#07090D',
  hairLight: '#EEE6E2', hair: '#B6AAB2', hairShade: '#7F727B',
  gold: '#E9B93C', goldShade: '#A8781E',
  skin: '#A9673C', skinShade: '#6A4233',
  saffron: '#E79704', saffronLight: '#F4BE45', saffronShade: '#A35F00',
  tunic: '#2C2C2F', tunicLight: '#46444B', tunicDeep: '#19181B',
  steel: '#C9CDD4', steelLight: '#EEF0F3', steelShade: '#7E838C',
  guard: '#9A9EA6', guardShade: '#63666E',
  black: '#161516', blackLight: '#2E2C30',
  trousers: '#56505B', trousersLight: '#6E6873', trousersShade: '#3A373E',
  blade: '#C9D6E2', bladeShade: '#8A9AAC',
  flask: '#58D6C9',
};
// The colour of the grip marker (see GRIP). It is never snapped: prep.py reads it and removes it.
// The colours of the stand-in figure the game draws for any animation that has no sheet yet, and of the scarf tails
// the game ties on: tools/hero/prep.py writes them into src/gen/hero.js next to the frames.
export const LOOK = { cloth: '#2c2c2f', dark: '#19181b', skin: '#a9673c', trim: '#e79704', hat: 'bare', hatColor: '#b6aab2', eye: '#eee6e2', scarf: '#e79704' };
export const MARKER = '#00FFFF';

export const CHARACTER = [
  'THE CHARACTER (match attached image A, the character reference, exactly; match the approved key-pose sheet H1 exactly when it is attached)',
  '- The Sexton: a young swordsman with dark brown skin, athletic and broad-shouldered with strong arms, quick and explosive on his feet. Serious, focused, never showy.',
  '- Size: 320 px tall from his boot soles to the top of his ponytail when standing upright, at this cell size. The same size in every cell.',
  '- Hair: thick, spiky silver-white hair (light #EEE6E2, mid #B6AAB2, shade #7F727B) with loose spiky bangs over his forehead, swept back and up into a high spiky ponytail tied with a gold ring (#E9B93C, shade #A8781E). The ponytail is his signature shape: it fans out behind and above his head and swings with every move, a frame behind his head.',
  '- Face: dark brown skin (#A9673C, shade #6A4233), a strong jaw, thick dark brows, dark focused eyes. Simple shapes: no wrinkles, no teeth, no fine detail.',
  '- Scarf: a saffron scarf (#E79704, light #F4BE45, shade #A35F00) wound thickly round his neck up to the jaw, with one short knot stub (about 30 px) at the back of his neck. DRAW ONLY THE WRAP AND THE STUB, never long tails: the game draws and animates two scarf tails itself.',
  '- Tunic: a fitted charcoal-black long-sleeved tunic (#2C2C2F, light #46444B, deep #19181B) with one saffron stripe down the centre of the chest.',
  '- Armour: a single polished steel pauldron (#C9CDD4, light #EEF0F3, shade #7E838C) of two overlapping plates on his near shoulder (the shoulder facing us). Nothing on the far shoulder.',
  '- Arms: steel-grey banded forearm guards (#9A9EA6, shade #63666E) from wrist to elbow; black gloves (#161516, light #2E2C30).',
  '- Belt: a black leather belt (#161516) with a square steel buckle (#C9CDD4) and a small saffron pouch at the near hip.',
  '- Sash: a long saffron sash (#E79704, shade #A35F00) hanging from the front of the belt down to his knees, its end ragged. It swings and trails with every move, a frame behind his hips.',
  '- Trousers: loose charcoal-grey trousers (#56505B, light #6E6873, shade #3A373E), full at the thigh and gathered into the boots at the shin.',
  '- Boots: black boots (#161516, light #2E2C30) to mid-shin with steel toe caps (#C9CDD4) and a thin hard sole.',
  '- He carries nothing: no weapon in his hands, no sheath, no scabbard, no bag. Both hands are empty. The game shows his weapon only when he attacks.',
  '- Never: a flame, fire or glow for a head; a single glowing eye; a hat, hood, mask or helmet; red, blue, navy, tan, khaki, green or purple anywhere on him; bandages; a cape; a lantern; a second pauldron.',
];

// His own sword, for the four sabre sheets.
const SABRE = '- IN THIS SHEET HE HOLDS HIS SABRE in his near hand: a slim, slightly curved, single-edged steel blade (#C9D6E2, shadow #8A9AAC) about 150 px long and 14 px wide with a sharp point, a gold knuckle-bow guard (#E9B93C, shadow #A8781E) that curls round his fist, and a black grip (#161516): about 190 px from pommel to point. It is a flat shape inside the same dark outline as everything else. No glow, no shine streak, no smear, no trail, no arc: the game adds those. The sabre is the same length in every frame and never leaves the cell: when he raises it, it lies back over his shoulder at a slant instead of standing straight up.';
export const SABRE_CHARACTER = CHARACTER.map((l) => l.startsWith('- He carries nothing') ? SABRE : l.startsWith('- Never:') ? l.replace('a lantern;', 'a lantern; a second sword or a scabbard;') : l);

// Every other weapon (a maul, a spear, a whip, a bow, knives, a shield) is drawn by the game at a marker the
// sheet puts in his fist, so one set of sheets serves them all.
const GRIP = '- IN THIS SHEET HE HOLDS A MARKER, NOT A WEAPON. In every frame the hand named in the frame closes round one straight bar of pure cyan (#00FFFF): 90 px long and 16 px thick, flat, with no outline, shading or texture, sticking out of his fist on both sides, about 25 px on the side of his little finger and about 50 px on the side of his thumb. The long end points exactly where the weapon\'s head or blade would point. The game removes the bar and draws the right weapon in its place. Never draw a real weapon, and use that cyan nowhere else on the sheet.';
export const GRIP_CHARACTER = CHARACTER.map((l) => l.startsWith('- He carries nothing') ? GRIP : l);

// The drink sheet: his flask in hand.
const FLASK = '- IN THIS SHEET HE HOLDS HIS FLASK in his near hand: a small round glass flask about 40 px across, filled with teal (#58D6C9), with a short neck and a gold cap (#E9B93C). Flat colour, no glow. He has no weapon.';
export const FLASK_CHARACTER = CHARACTER.map((l) => l.startsWith('- He carries nothing') ? FLASK : l);

const frames = (task, list) => ({ task, list });
export const anim = (name, loop, ticks, extra = {}) => ({ name, loop, ticks, ...extra });

const DRAWN = ['Your approved H1', 'A'];
const DRAWN_B = ['Your approved H1', 'A', 'B'];
export const SHEETS = [
  // ------------------------------------------------------------------------------------------------ first
  {
    id: 'H1', group: 'keys', file: 'hero_keys', title: 'Key poses', size: EIGHT, reference: true, attach: ['A'],
    about: 'Locks his look and proportions before any animation. Make it first; once you like it, attach it to every other card.',
    ...frames('TASK: a key-pose sheet of the character in strict side view facing right, one pose per cell, all at the same scale. In cells 1–3, 7 and 8 his soles are on the ground line; in cells 4–6 he is in the air.', [
      'Ready: a grounded fighter\'s stance, side-on, the boots planted wide, the knees bent, the shoulders broad and squared, both hands closed in loose fists (the near fist low by his hip, the far fist a little forward), the chin down, looking ahead. The ponytail and the sash hang.',
      'Run, contact: leaning far forward, about 35 degrees, the chest and the head leading, the front leg reaching far ahead with the heel about to touch, the back leg stretched out behind, both arms swept straight back behind him at hip height with the hands open, the ponytail and the sash streaming out flat behind.',
      'Run, passing: the same lean with both arms still swept back, the standing leg bent under him, the other knee driving forward and up, the body at its lowest, the ponytail bouncing up.',
      'Jump, rising: the body stretched long, one knee lifted high, the other leg trailing straight down, both arms swung up and forward, the ponytail and the sash dragged down behind him.',
      'Falling: the legs reaching down and a little apart, knees slightly bent, the arms raised out for balance, the ponytail and the sash lifted up above and behind him by the air.',
      'Roll: tucked into a tight ball in the middle of a forward roll, shown upside down: his back rounded toward the ground, knees to his chest, the ponytail whipping round after his head.',
      'Landing: a deep three-point crouch, both boots flat on the ground line, knees wide, the near fist planted on the ground between his feet, the far arm back for balance, the sash spread on the ground, the ponytail thrown forward over his head.',
      'Hurt: thrown back by a blow from the right, the chest caved in, the head snapped back, the ponytail flung forward over his face, the arms thrown forward and out, one boot lifting off the ground.',
    ]),
  },
  // ------------------------------------------------------------------------------------------------ ground
  {
    id: 'H2', group: 'ground', file: 'hero_idle', title: 'Idle (loop)', size: EIGHT, attach: DRAWN,
    about: 'A ready stance that breathes and is never frozen. 8 drawings, 72 ticks a loop.',
    anims: [anim('idle', true, [9, 9, 9, 9, 9, 9, 9, 9])], grounded: 'all',
    ...frames('TASK: his idle, a seamless loop, strict side view facing right. A grounded fighter\'s stance: side-on, the boots planted wide, the knees bent, the shoulders broad and squared, both hands closed in loose fists (the near fist low by his hip, the far fist a little forward), the chin down. He is coiled and ready, never slack. Slow, heavy breathing, small shifts of weight, the ponytail and the sash stirring. His boots do not move.', [
      'At rest, breathing in: the chest and the pauldron starting to rise, the ponytail hanging.',
      'Breathing in: the shoulders higher, the chest full, the chin level.',
      'Top of the breath: the chin up a touch, the near fist flexing open.',
      'Breathing out: the shoulders settling, the knees softening, the ponytail starting a small sway back.',
      'The weight easing onto the front leg, the hips shifting a few pixels, the near fist closing again, the sash swaying forward.',
      'Low point of the breath: the shoulders at their lowest, the head dipped a degree or two, the ponytail swaying forward.',
      'The weight easing back, the far fist rolling its wrist, the sash settling.',
      'Leading back into frame 1: the breath about to rise, the ponytail and the sash hanging still again.',
    ]),
  },
  {
    id: 'H3', group: 'ground', file: 'hero_run', title: 'Run (loop)', size: EIGHT, attach: DRAWN,
    about: 'A fast, low run with his arms swept back behind him. Two strides a loop, 8 drawings, 24 ticks; he covers 88 px (3.7 tiles) a loop.',
    anims: [anim('run', true, [3, 3, 3, 3, 3, 3, 3, 3])], grounded: 'all',
    ...frames('TASK: his run, a seamless loop of two strides, strict side view facing right. A low, fast, driving run with his ARMS SWEPT BACK: he leans far forward, about 35 degrees, the chest and the head leading, and both arms trail straight back behind him at about hip height with the hands open and the fingers spread, as if he is diving forward. The arms do not pump: they stay swept back in every frame and only sway a little with each stride, a frame behind the body. The legs take long, low strides. The ponytail and the sash stream out flat behind him and bounce with each step. The legs alternate: frames 1–4 are the stride where the NEAR leg (normal colour, closer to us) lands in front, frames 5–8 the stride where the FAR leg (darker, behind) lands in front. Frames 5–8 are not copies of frames 1–4.', [
      'Contact: the near leg reaching far ahead, its heel touching the ground line, the far leg stretched out long behind with only the toe down. Both arms swept back behind him, the near arm a little higher. The longest, lowest silhouette of the loop.',
      'Down: the near foot flat, the near knee bending deep to take his weight, the body at its lowest and leaning furthest forward, the far leg leaving the ground behind him, the arms dipping a little behind his hips, the ponytail dipping.',
      'Passing: the near leg under his hips, the far knee swinging through beside it, the arms still swept back and lifting a little.',
      'Up: pushing off the near toe, the far knee driving forward and up, both boots off the ground for an instant, the body at its highest, the arms lifted behind him, the ponytail and the sash streaming.',
      'Contact: the far leg reaching far ahead, its heel touching the ground line, the near leg stretched out long behind. Both arms swept back behind him, the far arm a little higher.',
      'Down: the far foot flat, the far knee bending deep, the body at its lowest and leaning furthest forward, the near leg leaving the ground behind, the arms dipping behind his hips.',
      'Passing: the far leg under his hips, the near knee swinging through beside it, the arms still swept back.',
      'Up: pushing off the far toe, the near knee driving forward and up, both boots off the ground, the arms lifted behind him, leading back into frame 1.',
    ]),
    lift: { 4: 10, 8: 10 },
  },
  {
    id: 'H4', group: 'ground', file: 'hero_turn', title: 'Turn and stop', size: EIGHT, attach: DRAWN,
    about: 'Frames 1–4 a skid when he reverses at full speed (10 ticks). Frames 5–8 a brake when he lets go at full speed (16 ticks). Both play over the slide the game already does.',
    anims: [anim('turn', false, [2, 2, 3, 3]), anim('brake', false, [3, 3, 4, 6])], grounded: 'all',
    ...frames('TASK: two short ground moves, strict side view, his body facing right in every frame. Frames 1–4: a skid turn. He was running to the LEFT and has just reversed: he now faces right, but his body is still sliding to the left, so his boots are planted out to the left of his hips and he leans hard into his new direction. Frames 5–8: a hard stop from a full run to the right. Both boots stay on the ground line.', [
      'Skid: both boots planted out to his left and sliding, the knees deeply bent, the body leaning hard forward to the right against the slide, the far hand dragging low near the ground, the ponytail and the sash flung out to the left by the momentum.',
      'Skid, lowest: the weight piled over the left boot, the body at its lowest and most coiled, the ponytail and the sash at the end of their swing to the left.',
      'Push-off: the left leg driving, the body springing forward to the right, the arms pumping, the ponytail and the sash starting to swing back round behind him.',
      'Away: the first running stride to the right, leaning far forward, both arms swinging back behind him as in the run, the ponytail and the sash swinging in behind him: it leads into the run.',
      'Brake, plant: the front boot planted far ahead with the heel digging in, the body leaning back, both arms swung forward for balance, the ponytail and the sash flung forward past his shoulders.',
      'Brake, slide: the lowest point, the back knee bent deep, the weight back over the rear boot, the ponytail at the front of its swing.',
      'Settle: rising out of the brake, the front foot drawing back, the arms dropping, the ponytail and the sash swinging back behind him.',
      'Ready: back in his loose ready stance, the sash and the ponytail settling: it leads into the idle.',
    ]),
  },
  // ------------------------------------------------------------------------------------------------ air
  {
    id: 'H5', group: 'air', file: 'hero_air', title: 'Jump, fall and land', size: TWELVE, attach: DRAWN,
    about: 'Frames 1–4 the take-off and rise (the last one holds until he slows), 5–6 the top of the arc, 7–9 the fall (a loop), 10–12 the landing.',
    anims: [anim('jump', false, [2, 3, 4, 6]), anim('apex', false, [4, 4]), anim('fall', true, [5, 5, 5]), anim('land', false, [3, 3, 4])],
    grounded: [10, 11, 12],
    ...frames('TASK: his jump from take-off to landing, strict side view facing right. He leaves the ground the instant the button goes down: there is no crouch before the jump. The ponytail and the sash are dragged down behind him while he rises and lift up behind him while he falls. In frames 1–9 he is in the air: keep his body centred on x = 256 with his hips at about the same height as when standing; in frames 10–12 his soles are on the ground line.', [
      'Take-off: the body stretched long, the back leg straight with the toe just leaving the ground, the front knee driving up, both arms swinging up and forward.',
      'Rising: the front knee high, the back leg trailing straight down, the arms up and forward, the ponytail and the sash pulled down beneath him.',
      'Rising: the knees coming up together, the arms opening a little, the chin up.',
      'Rising, held until he slows: both knees bent up under him, the arms loose and a little forward, the body upright, the ponytail and the sash starting to lift.',
      'Top of the arc: weightless, the legs folded, the arms floating out from his sides, the ponytail and the sash floating level.',
      'Top of the arc, turning over: the legs beginning to drop, the arms rising for balance, the head tipping down to look where he will land.',
      'Falling: the legs reaching down and a little apart, the arms out and up for balance, the ponytail and the sash lifting up behind and above him.',
      'Falling: the same, the arms a little higher, the ponytail and the sash higher and fluttering the other way.',
      'Falling: the same, leading back into frame 7, the ponytail and the sash between the two.',
      'Landing, impact: both boots flat on the ground line, knees bending deep, the arms swinging down, the ponytail and the sash slapping down, the head dipped.',
      'Landing, lowest: a deep three-point crouch, the near fist touching the ground, the body squashed low, the sash spread.',
      'Landing, recovering: rising out of the crouch toward his ready stance, the arms coming back to his sides.',
    ]),
  },
  {
    id: 'H6', group: 'air', file: 'hero_roll', title: 'The roll', size: EIGHT, attach: DRAWN,
    about: 'A forward roll along the ground, 20 ticks; nothing can touch him from tick 1 to tick 17. He covers 126 px (5 tiles).',
    anims: [anim('roll', false, [2, 2, 3, 3, 3, 3, 2, 2])], grounded: 'all',
    ...frames('TASK: one fast forward roll along the ground, strict side view facing right. He dives into it straight from a run, tucks tight, rolls over his far shoulder and comes up on his feet already moving. Some part of him touches the ground line in every frame. The roll turns him through one full circle: frame 1 upright, frames 4–5 upside down, frame 8 upright again. The ponytail and the sash whip round a frame behind his body.', [
      'Diving in: the body thrown forward and low, the front knee bent, the head and shoulders ducking down toward the ground, the arms reaching ahead.',
      'Tucking: the far shoulder meeting the ground, the back rounded, the knees pulling in, the ponytail swinging over his head.',
      'Over the shoulder: the body a tight ball tilted a quarter turn forward, the boots coming up over him.',
      'Upside down: the back on the ground, the knees tight to the chest, the boots in the air above him, the ponytail and the sash trailing on the ground behind.',
      'Rolling on: three quarters of the way round, the hips rolling over, the boots swinging down toward the ground ahead.',
      'Feet down: the boots landing under him, still tucked low, the ponytail and the sash flicking over his back.',
      'Rising: pushing up out of the tuck, the body leaning forward, the arms coming free.',
      'Out: up on his feet in a low running crouch, leaning far forward, both arms swept back behind him, ready to run on, the ponytail streaming behind.',
    ]),
  },
  {
    id: 'H7', group: 'air', file: 'hero_double', title: 'The second jump', size: EIGHT, attach: DRAWN,
    about: 'A jump off the air itself: a tight forward somersault, 18 ticks, then the fall from H5 takes over.',
    anims: [anim('double', false, [2, 2, 2, 2, 2, 2, 3, 3])],
    ...frames('TASK: his second jump in mid-air, strict side view facing right: he kicks off nothing and turns one fast forward somersault, then opens out to fall. He is in the air in every frame: keep his body centred in the cell. The somersault turns him through one full circle: frame 1 upright, frames 4–5 upside down, frames 7–8 upright again. The ponytail and the sash whip round a frame behind him.', [
      'Kick: the body stretched, both legs pushing down hard against nothing, the arms thrown up, the ponytail and the sash swept down.',
      'Tucking: the knees snapping up to the chest, the head ducking forward, the arms wrapping the shins.',
      'Turning: a tight ball tipped a quarter turn forward, the ponytail and the sash whipping round behind.',
      'Upside down: the ball inverted, the boots above, the ponytail streaming below.',
      'Turning on: three quarters round, the legs starting to open.',
      'Opening: almost upright, the legs extending downward, the arms opening out.',
      'Open: upright, the legs reaching down and apart, the arms out for balance, the ponytail and the sash flaring up.',
      'Settling: the same, the arms a little lower, leading into the fall.',
    ]),
  },
  {
    id: 'H8', group: 'air', file: 'hero_ledge', title: 'Ledge mantle and ladder climb', size: EIGHT, attach: DRAWN,
    about: 'Frames 1–4 pull him up over a ledge he jumped short of (10 ticks). Frames 5–8 climb a ladder, a loop of 32 ticks that plays while he moves.',
    anims: [anim('mantle', false, [2, 2, 3, 3]), anim('climb', true, [8, 8, 8, 8])], grounded: [4],
    ...frames('TASK: two short motions. Frames 1–4: a quick mantle onto a ledge, strict side view facing right; the ledge is a flat stone edge to his right at the height named in each frame (do not draw it). Frames 5–8: climbing a ladder, seen from BEHIND (his back to us, the ponytail and the back of the scarf knot showing), the hands and boots on rungs that are not drawn. Keep his body centred on x = 256.', [
      'Mantle, catch: hanging at full stretch, both hands hooked on an edge at about y = 120 above his head, the body hanging below, the boots off the ground.',
      'Mantle, pull: the elbows bent, the chest coming up level with the edge at about y = 200, the knees swinging up, the sash hanging.',
      'Mantle, knee up: the near knee planted up on the edge at about y = 330, the hands pushing down, the body rising over it.',
      'Mantle, up: standing on the edge, the soles on the ground line, a little crouched, the arms coming back to his sides.',
      'Climb: the near hand high above his head, the far hand at shoulder height, the far knee raised, the near leg straight.',
      'Climb: both hands at head height, both legs half bent, the body rising, the ponytail swaying.',
      'Climb: the far hand high above his head, the near hand at shoulder height, the near knee raised, the far leg straight.',
      'Climb: both hands at head height again, leading back into frame 5.',
    ]),
  },
  // ------------------------------------------------------------------------------------------------ sword
  {
    id: 'H9', group: 'sword', file: 'hero_cuts', title: 'The first two cuts', size: TWELVE, attach: DRAWN_B, character: SABRE_CHARACTER, centre: 192, attack: true,
    about: 'The first two cuts of his sabre string, 6 drawings each and 18 ticks, the blade landing on tick 4. A lunging downward cut, then a rising cut that explodes up from a crouch. Each one is a coil and a release with three drawings after the blow: that is where a cut gets its weight.',
    anims: [anim('cut1', false, [2, 2, 3, 3, 4, 4], { contact: 3 }), anim('cut2', false, [2, 2, 3, 3, 4, 4], { contact: 3 })], grounded: 'all',
    ...frames('TASK: two sabre cuts that hit hard, strict side view facing right. In this sheet the point between his feet is at about x = 192, not 256, so the blade has room ahead of him; the point never goes past x = 500. Each cut is a coil and a release: he winds up away from the target, then throws his whole body through the cut with a lunging step, and the blade arrives last. Both boots stay on the ground line. No trails, arcs or flashes: the game adds them.', [
      'Cut 1, wind-up: sinking onto the back leg and twisting away from the target, the sabre cocked high behind his head with the point hanging down behind his back, the near elbow raised high, the far hand reaching out toward the target. Low and coiled.',
      'Cut 1, launch: the back leg starting to drive and the front boot stepping out, the hips turning toward the target first while the sabre still trails behind his head, the near elbow leading the swing.',
      'Cut 1, contact: a long lunge, the front boot planted far ahead with the knee deep, the back leg straight, the torso leaning in, the near arm fully extended and the sabre cutting down diagonally to point ahead and slightly down at full reach, the far arm flung back. The longest, lowest silhouette of the six.',
      'Cut 1, through: the blade carried on down and through until it points back past his front boot, the shoulders over-rotated, the body bent low over the front knee, the ponytail and the sash whipping forward past him.',
      'Cut 1, follow-through: still low in the lunge, the wrist rolling the blade over behind his front leg, the ponytail overshooting forward and starting back.',
      'Cut 1, recover: drawing half up out of the lunge, the sabre swinging back up to point ahead at waist height, the weight coming back: ready to cut again.',
      'Cut 2, load: dropping low, the shoulders turned away so the back of his near shoulder shows, the sabre swept low behind him with the edge turned up, the far fist forward.',
      'Cut 2, coil: the lowest point, the back knee almost touching the ground, the blade trailing behind his heel, the body wound tight like a spring.',
      'Cut 2, contact: exploding upward, the legs driving straight, up on the toes of the front boot, the near arm sweeping up and forward and the blade rising to point ahead and up at 45 degrees at full reach, the far arm flung down and back, the chest open.',
      'Cut 2, through: the blade carried high over his head, the body stretched tall and arched back, the near arm reaching straight up, the ponytail and the sash flung upward.',
      'Cut 2, follow-through: the blade carried back over his far shoulder, the body still stretched, the back foot stepping up under him.',
      'Cut 2, settle: back down onto flat feet, the sabre drawn back over his near shoulder, the knees bent, coiled: it leads into the finishing cut or the idle.',
    ]),
  },
  {
    id: 'H10', group: 'sword', file: 'hero_finisher', title: 'The finishing cut', size: EIGHT, attach: DRAWN_B, character: SABRE_CHARACTER, centre: 192, attack: true,
    about: 'The third cut: a leaping two-handed cleave that always crits. 28 ticks, landing on tick 8; he surges 130 px forward.',
    anims: [anim('finisher', false, [3, 3, 2, 2, 3, 4, 5, 6], { contact: 4 })], grounded: [1, 2, 4, 5, 6, 7, 8],
    ...frames('TASK: one huge finishing cut, a leaping cleave, strict side view facing right. He crouches, springs up off both boots as the far hand joins the near hand on the hilt, arches back at the top with the sabre far behind his head, and brings it down with his whole weight in one giant arc into the ground ahead as he lands. The point between his feet is at about x = 192; the point never goes past x = 500 or above y = 16. In frames 1, 2 and 4–8 his soles are on the ground line; in frame 3 he is in the air. No trails, arcs, cracks or flashes: the game adds them.', [
      'Gather: dropping into a deep crouch, the sabre swung low behind his hip, the far hand reaching across to join the near hand on the hilt, the shoulders turned away.',
      'Spring: driving up off both boots, the toes just leaving the ground, the body stretching up, both hands sweeping the sabre up behind him, the ponytail and the sash dragged down.',
      'Top of the leap: in the air, the knees tucked, the back arched like a drawn bow, both hands holding the sabre far back behind his head with the point down by his back, the ponytail and the sash floating up.',
      'Contact: landing with a stamp, the front boot far ahead with the knee deep, the back leg straight, the body slammed down and forward, both arms fully extended and the sabre brought down in front of him to point ahead and down at the ground at about x = 440. The strongest silhouette on the sheet.',
      'Impact: the blade bitten into the ground ahead of his front boot, the body crouched lowest over it, the shoulders hunched with the force, the ponytail and the sash slapping down and forward.',
      'Held: the same, the head down, the weight still driving into the blade, the ponytail swinging back.',
      'Recover: wrenching the blade up and back, rising out of the crouch, the far hand letting go.',
      'Settle: upright in his stance, the sabre held low and forward in the near hand, the ponytail and the sash settling, ready again.',
    ]),
    lift: { 3: 48 },
  },
  {
    id: 'H11', group: 'sword', file: 'hero_aircuts', title: 'Cuts in the air', size: TWELVE, attach: DRAWN_B, character: SABRE_CHARACTER, centre: 192, attack: true,
    about: 'The same string in mid-air, 6 drawings and 18 ticks each: a chop that folds him over the blade and a rising cut that uncoils him. In the air the third press repeats the first cut.',
    anims: [anim('aircut1', false, [2, 2, 3, 3, 4, 4], { contact: 3 }), anim('aircut2', false, [2, 2, 3, 3, 4, 4], { contact: 3 })],
    ...frames('TASK: two sabre cuts in mid-air that hit hard, strict side view facing right. He is in the air in every frame. Each cut is a coil and a release: he folds up away from the target, then throws his whole body through the cut while his legs swing the opposite way as a counterweight. His body is centred on x = 192 with his hips at about the height they are when standing; the point never goes past x = 500. No trails, arcs or flashes: the game adds them.', [
      'Air cut 1, wind-up: the knees drawn up, the back arched, the sabre cocked high behind his head with the point down by his back, the far arm reaching toward the target.',
      'Air cut 1, launch: the shoulders swinging forward first, the near elbow leading, the blade still trailing behind his head, the legs starting to kick back.',
      'Air cut 1, contact: the body jackknifed forward over the cut, the near arm fully extended and the blade chopping down diagonally to point ahead and down at full reach, both legs kicked back behind him, the far arm flung back. The longest silhouette of the six.',
      'Air cut 1, through: the blade carried down past his knees, the body curled tight over it, the ponytail and the sash flaring up behind.',
      'Air cut 1, follow-through: the wrist rolling the blade over beside his hip, the legs swinging back under him.',
      'Air cut 1, recover: opening out, the sabre at his side, the knees bent under him.',
      'Air cut 2, load: curled tight, the shoulders turned away, the sabre low behind his hip with the edge up, the knees tucked to his chest.',
      'Air cut 2, coil: wound tighter, the blade trailing below and behind him, the far fist forward.',
      'Air cut 2, contact: the body uncoiling upward, the legs kicking down straight, the near arm sweeping up and forward and the blade rising to point ahead and up at 45 degrees at full reach, the far arm flung down.',
      'Air cut 2, through: the blade high over his head, the body stretched long from boots to blade tip, the ponytail and the sash streaming down.',
      'Air cut 2, follow-through: the blade carried back over his far shoulder, the knees coming back up.',
      'Air cut 2, settle: tucked again, the sabre back at his shoulder, ready for the next cut.',
    ]),
  },
  {
    id: 'H12', group: 'sword', file: 'hero_plunge', title: 'The plunge', size: EIGHT, attach: DRAWN_B, character: SABRE_CHARACTER, attack: true,
    about: 'Down with attack in the air: a 6-tick hang, a straight drop with the sabre point-down (a loop), and an 18-tick impact that stuns everything nearby.',
    anims: [anim('plungeWind', false, [3, 3]), anim('plunge', true, [3, 3]), anim('plungeLand', false, [3, 4, 5, 6])], grounded: [5, 6, 7, 8],
    ...frames('TASK: a downward plunge attack, strict side view facing right. He hangs for an instant, flips the sabre point-down in both hands and drops straight down onto the ground, then rises out of the impact. Frames 1–4 are in the air with his body centred in the cell; in frames 5–8 his soles are on the ground line. No trails, dust or shockwaves: the game adds them.', [
      'Hang: knees drawn up, both hands raising the sabre above his head, the point turned down, the ponytail and the sash floating.',
      'Hang, turned over: the body tipping head-down a little, both hands high on the hilt, the blade pointing straight down beneath him.',
      'Drop: dropping straight down, the body upright and compact, both hands on the hilt at his chest, the blade pointing straight down below his boots, the ponytail and the sash blown straight up.',
      'Drop, flutter: the same, the ponytail and the sash fluttering the other way, leading back into frame 3.',
      'Impact: slammed down into a deep crouch, one knee down, the body folded over the hilt, both hands driving the blade point deep into the ground in front of his boots, the ponytail and the sash slapping down.',
      'Impact, held: the same crouch, the shoulders down, the head bowed, the ponytail falling forward over his shoulder.',
      'Rising: pulling the blade free, coming up off the knee.',
      'Up: standing, the sabre held low at his side, the sash settling.',
    ]),
  },
  // ------------------------------------------------------------------------------------------------ arms
  {
    id: 'H13', group: 'arms', file: 'hero_swings', title: 'One-hand swings (marker)', size: EIGHT, attach: DRAWN, character: GRIP_CHARACTER, centre: 192, attack: true,
    about: 'Light swinging weapons: the twin fangs and the cleaver. A forehand and a backhand, 18 ticks each at the reference speed; the game draws the weapon at the cyan marker.',
    anims: [anim('swing1', false, [3, 3, 5, 7], { contact: 2 }), anim('swing2', false, [3, 3, 5, 7], { contact: 2 })], grounded: 'all',
    ...frames('TASK: two fast one-handed swings with the cyan marker bar in his near hand, strict side view facing right. The point between his feet is at about x = 192. Quick but fully committed: each swing steps in, and the hips and shoulders snap round with the arm, so his whole body throws the weapon. Both boots stay on the ground line.', [
      'Forehand, raised: twisted away, the near hand cocked up by his near ear, the marker pointing back and up behind his head, the far hand forward, the weight on the back leg.',
      'Forehand, contact: stepping in, the near arm snapped forward and fully extended, the marker pointing straight ahead at shoulder height, the shoulders turned through, the far arm flung back.',
      'Forehand, through: the marker carried down to point ahead and down at 45 degrees, the body over the front knee, the ponytail swinging.',
      'Forehand, recover: the near hand coming back to his hip, the marker pointing down beside his leg.',
      'Backhand, loading: the near hand across his body at the far hip, the marker pointing back and down behind him.',
      'Backhand, contact: the hips snapped round, the near arm whipping out across to the front and fully extended, the marker pointing straight ahead at chest height, the back of the hand leading.',
      'Backhand, through: the marker carried up to point ahead and up at 45 degrees, the arm nearly straight.',
      'Backhand, recover: the near hand returning to his chest, the marker pointing up, the weight settling.',
    ]),
  },
  {
    id: 'H14', group: 'arms', file: 'hero_heavy', title: 'Two-hand overhead smash (marker)', size: EIGHT, attach: DRAWN, character: GRIP_CHARACTER, centre: 192, attack: true,
    about: 'The great maul and the other heavy weapons: a huge overhead smash in both hands, 37 ticks at the reference speed, landing on tick 16.',
    anims: [anim('heavy', false, [5, 5, 6, 2, 3, 6, 7, 3], { contact: 5 })], grounded: 'all',
    ...frames('TASK: one heavy two-handed overhead smash, strict side view facing right. Both hands hold the cyan marker bar together, the near hand above the far hand; the long end of the bar is the heavy head of the weapon. His body is centred on x = 192. It is slow and enormous: a long wind-up, a fast fall, a heavy recovery. Both boots stay on the ground line, planted wide.', [
      'Lift: both hands at his chest, the marker pointing up, the knees bending, the shoulders squaring.',
      'Wind, raised: both arms raising the marker up and back over his near shoulder, the long end pointing back and down behind him, the back arched, the weight on the back leg.',
      'Wind, top: the arms high, the marker lying back across his shoulders, the body coiled back as far as it goes, the front boot lifting to step.',
      'Fall: the front boot stamped forward, the arms swinging the marker overhead, the long end pointing straight up.',
      'Contact: the arms driven down and forward with all his weight, the long end of the marker pointing ahead and down into the ground at about x = 420, the back leg straight, the body bent deep over the front knee, the ponytail and the sash flung forward.',
      'Held: the same, the shoulders hunched with the weight of it, the head down.',
      'Recover: hauling the marker back up to his hip, pointing ahead and down, straightening.',
      'Settle: upright, the marker resting low across his body, pointing ahead and down.',
    ]),
  },
  {
    id: 'H15', group: 'arms', file: 'hero_thrust', title: 'Thrust and whip crack (marker)', size: EIGHT, attach: DRAWN, character: GRIP_CHARACTER, centre: 192, attack: true,
    about: 'Frames 1–4 a straight thrust for the pike and the needle (21 ticks, landing on tick 7). Frames 5–8 a whip crack for the lash (28 ticks, landing on tick 10).',
    anims: [anim('thrust', false, [4, 3, 5, 9], { contact: 3 }), anim('whip', false, [5, 5, 5, 13], { contact: 3 })], grounded: 'all',
    ...frames('TASK: two attacks with the cyan marker bar in his near hand, strict side view facing right. His body is centred on x = 192. Both boots stay on the ground line.', [
      'Thrust, drawn back: the near hand pulled back beside his ribs, the marker level and pointing straight ahead, the far hand forward, the weight on the back leg.',
      'Thrust, driving: the back leg pushing, the near hand starting forward along a straight line, the marker still level.',
      'Thrust, contact: a long, low fencer\'s lunge, the front knee deep over the toe, the back leg straight and driving, the torso leaning in, the near arm fully straight at shoulder height, the marker level and pointing straight ahead, the far arm flung back, the ponytail and the sash out behind. The longest silhouette of the sheet.',
      'Thrust, recover: drawing the near hand back to his chest, the marker level, stepping the back foot up.',
      'Whip, raised: the near hand high above and behind his head, the marker pointing back and up, the body leaning back.',
      'Whip, swing: the near arm swinging over and forward, the marker pointing straight up above him.',
      'Whip, crack: the whole body snapping forward over the front knee, the near arm cracked forward and fully extended, the marker pointing straight ahead at shoulder height, the far arm flung back.',
      'Whip, recover: the near hand drawn back to his hip, the marker pointing ahead and down, the weight settling.',
    ]),
  },
  {
    id: 'H16', group: 'arms', file: 'hero_shoot', title: 'Bow and throw (marker)', size: EIGHT, attach: DRAWN, character: GRIP_CHARACTER,
    about: 'Frames 1–4 draw and loose the bow (25 ticks, loosing on tick 12). Frames 5–8 a one-hand throw or shot: the knives, the slag cannon, the rime wand, firepots and flasks (18 ticks, release on tick 6).',
    anims: [anim('bow', false, [6, 6, 6, 7], { contact: 3 }), anim('throw', false, [3, 3, 4, 8], { contact: 3 })], grounded: 'all',
    ...frames('TASK: two ranged attacks, strict side view facing right. Both boots stay on the ground line. In frames 1–4 his FAR hand (behind) holds the cyan marker bar upright as the bow, the long end pointing UP, at arm\'s length in front of him, and his near hand draws an imaginary string (do not draw a string or arrow). In frames 5–8 his near hand holds the marker.', [
      'Bow, raise: the far arm lifting the upright marker in front of his chest, the near hand reaching to it, the feet set apart side-on.',
      'Bow, draw: the far arm straight out ahead at shoulder height holding the marker upright, the near hand drawn back to his jaw, the elbow high, the head level and aiming.',
      'Bow, loose: the near hand flung open and back past his ear, the far arm still straight ahead, the body rocking back a touch, the ponytail swaying.',
      'Bow, recover: the far arm lowering the marker, the near hand dropping to his hip.',
      'Throw, wind: the near hand drawn back behind his shoulder, the marker pointing back, the far arm forward and aiming, the weight on the back leg.',
      'Throw, whip: the near arm coming over and forward fast, the marker pointing up.',
      'Throw, release: the near arm extended straight ahead at shoulder height, the marker pointing straight ahead, the weight on the front leg, the sash swinging.',
      'Throw, recover: the near hand following through down across his body, the marker pointing down, settling.',
    ]),
  },
  {
    id: 'H17', group: 'arms', file: 'hero_guard', title: 'Guard and cast', size: EIGHT, attach: DRAWN, character: GRIP_CHARACTER,
    about: 'Frames 1–4 raise the buckler and hold the guard (the last two loop while the button is held). Frames 5–8 a cast for the rites: the snare, the totem, the knell and the others (18 ticks).',
    anims: [anim('guard', true, [3, 3, 10, 10], { loopFrom: 3 }), anim('cast', false, [3, 4, 5, 6], { contact: 3 })], grounded: 'all',
    ...frames('TASK: a shield guard and an empty-handed cast, strict side view facing right. Both boots stay on the ground line. In frames 1–4 his FAR hand holds the cyan marker bar upright in front of his chest: the game puts the shield there. In frames 5–8 both hands are empty and there is NO marker.', [
      'Guard, raise: the far arm bringing the upright marker up in front of his chest, the knees bending, the body turning side-on.',
      'Guard, set: the far forearm across his chest holding the marker upright at chin height, braced low, the front knee bent, the head lowered behind it.',
      'Guard, held: the same braced pose, the shoulders breathing in.',
      'Guard, held: the same, breathing out, the ponytail and the sash stirring: leads back into frame 3.',
      'Cast, gather: both hands drawn in to his chest as if cupping something, the head bowed.',
      'Cast, rise: both hands sweeping up and outward, the head lifting, the ponytail and the sash lifting.',
      'Cast, release: both arms flung wide and up, the palms open, the chest open, the head tipped back.',
      'Cast, settle: the arms falling back to his sides, the head level again.',
    ]),
  },
  // ------------------------------------------------------------------------------------------------ life
  {
    id: 'H18', group: 'life', file: 'hero_drink', title: 'Drinking the flask', size: EIGHT, attach: DRAWN, character: FLASK_CHARACTER,
    about: '42 ticks; the flask heals him on tick 25. He can walk slowly while he drinks.',
    anims: [anim('drink', false, [4, 5, 5, 6, 5, 6, 5, 6])], grounded: 'all',
    ...frames('TASK: drinking from his flask, strict side view facing right. He takes it from the pouch at his hip, drinks it in one long pull with his head tipped back, and puts it away. Both boots stay on the ground line.', [
      'Reach: the near hand taking the flask from the pouch at his hip.',
      'Lift: the flask coming up to his chest, the far hand loose.',
      'To the lips: the flask at his mouth above the scarf, the head starting to tip back.',
      'Drink: the head tipped back, the flask tipped up, the ponytail hanging down his back.',
      'Drink, deep: the same, the shoulders lifting with the swallow.',
      'Done: the flask coming down, the head level, the chest filling: this is the moment he heals.',
      'Away: the flask going back into the pouch, the shoulders rolling.',
      'Ready: back in his ready stance, both hands free.',
    ]),
  },
  {
    id: 'H19', group: 'life', file: 'hero_hurt', title: 'Hurt and death', size: EIGHT, attach: DRAWN,
    about: 'Frames 1–3 his flinch when struck (17 ticks). Frames 4–8 his death: thrown back, the fall, and the last held frame. The game plays the first three while he is in the air and the last two once he lands.',
    anims: [anim('hurt', false, [4, 6, 7]), anim('death', false, [4, 6, 8, 10, 40])], grounded: [1, 2, 3, 7, 8],
    ...frames('TASK: a flinch and a death, strict side view facing right; the blow comes from the right, in front of him. In frames 1–3 and 7–8 he touches the ground line; in frames 4–6 he is thrown into the air.', [
      'Hurt, struck: the chest caved in, the head snapped back, the ponytail flung forward, the arms thrown forward, the back boot sliding.',
      'Hurt, staggering: one step back, hunched over the blow, the near hand clutching his ribs, the sash swinging forward.',
      'Hurt, recovering: straightening, the hand coming away from his ribs, back to a guarded stance.',
      'Death, struck: thrown up and back off his feet, the body arched backward, the arms flung out ahead, the ponytail streaming.',
      'Death, falling: tipping over backward through the air, the legs swinging up, the sash flying.',
      'Death, landing: his back hitting the ground, the legs coming down, the arms falling.',
      'Death, still: lying flat on his back along the ground line, the ponytail spread on the ground, one arm out.',
      'Death, last: the same, utterly still, the sash settled flat. This frame holds.',
    ]),
  },
];

export const GROUPS = [
  ['keys', 'First', 'Key poses', 'One sheet that locks his look. Make it first and attach it to every card after it.'],
  ['ground', 'On the ground', 'Idle, run, turn and stop', 'He is at full speed four ticks after the stick moves and stops almost dead when it is let go. The skid and the brake sell that: they play over the slide the game already does.'],
  ['air', 'In the air', 'Jump, roll, second jump, ledge and ladder', 'Every one of these answers on the tick the button goes down, so none of them starts with a wind-up on the ground.'],
  ['sword', 'The sabre', 'His own blade', 'Three cuts on the ground, two in the air and a plunge. The third cut always crits. The game adds the blade trail, the impact flash, the freeze and the shake; the drawings sell the body. Every cut is a coil and a release: a deep wind-up away from the target, then the whole body thrown through the blow in a lunge, and three drawings after it lands: the follow-through is where a cut gets its weight.'],
  ['arms', 'Every other weapon', 'The grip marker', 'The run can hand him fangs, a cleaver, a maul, a pike, a needle, a lash, a bow, knives, a cannon, a wand, a buckler and thrown flasks. Rather than a sheet for each, these five sheets put a cyan bar in his fist; the importer reads where it is and which way it points, removes it, and the game draws the real weapon there.'],
  ['life', 'Life and death', 'Drink, hurt and fall', 'The flask, the flinch and the end of a run.'],
];
