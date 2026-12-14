// The Sexton's motion book as data: one card per sheet that GPT Sol paints.
// tools/hero/build-book.mjs turns it into docs/hero-book.html (the prompts, one copy button per card) and
// assets/hero/motion.json (the timing that tools/hero/prep.py and the game read). Change a card here, then run:
//   node tools/hero/build-book.mjs
//
// Ticks are the game's fixed steps: 60 a second. The numbers match src/game/tuning.js (MOVE) and the weapon moves
// in src/game/items.js: a roll is 20 ticks, a ledge mantle 10, a drink 42 with the swallow on tick 25, the sabre's
// first cut 18 with the blade landing on tick 4.
//
// Every cell is 512 px. He stands 320 px tall (boot soles to hat crown) with his soles on y = 448 and his body
// centred on x = 256. Attack sheets that need room ahead of him put his body at x = 192 instead (`centre`). The
// game shrinks each cell 8 times, so he is 40 px tall beside 24 px tiles.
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
  hat: '#2A3448', hatLight: '#3E4C66', band: '#6FF0E0',
  shadow: '#0E1218', eye: '#D8FFFA', skin: '#E0CDB0', skinShade: '#B39E82',
  coat: '#3C4C66', coatLight: '#56698A', coatDeep: '#26324A',
  tunic: '#506280', tunicShade: '#3A4A66',
  scarf: '#FF4F2E', scarfLight: '#FF8A5A', scarfShade: '#B8321C',
  leather: '#2E2620', leatherLight: '#4A3C32',
  brass: '#D8B45A', brassShade: '#9A7A34',
  steel: '#C9D6E2', steelShade: '#8A9AAC', grip: '#6A5030',
  flask: '#58D6C9',
};
// The colour of the grip marker (see GRIP). It is never snapped: prep.py reads it and removes it.
export const MARKER = '#00FFFF';

export const CHARACTER = [
  'THE CHARACTER (match attached image A, the character reference, exactly; match the approved key-pose sheet H1 exactly when it is attached)',
  '- The Sexton: the last keeper of a drowned bell-tower city, now a swordsman. A tall, lean, long-limbed man with narrow shoulders, light and precise on his feet, never hurried. He never speaks, and we never see his whole face.',
  '- Size: 320 px tall from his boot soles to the top of his hat crown when standing upright, at this cell size. The same size in every cell.',
  '- Hat: a wide-brimmed, flat-crowned hat in dark slate (#2A3448, light #3E4C66) with a thin teal band (#6FF0E0), worn low. The brim is wide, about 150 px across, a little wider than his shoulders. It keeps its size and shape in every frame, only tilting with his head, and it never comes off.',
  '- Face: under the brim his face is in deep shadow (#0E1218). Only two small pale glints for eyes (#D8FFFA), side by side, and the pale point of his jaw (#E0CDB0, shade #B39E82) show. No mouth, no nose, no other features.',
  '- Scarf: a long red scarf (#FF4F2E, light #FF8A5A, shade #B8321C) wound thickly round his neck and up over his chin to just under the eye glints, with one short knot stub (about 30 px) at the back of his neck. DRAW ONLY THE WRAP AND THE STUB. Image A shows two long tails flying behind him: leave them out of every frame. The game draws and animates the tails itself.',
  '- Coat: a long, high-collared greatcoat in slate blue (#3C4C66, light #56698A, deep #26324A) reaching just below the knee, open at the front over a fitted tunic (#506280, shade #3A4A66) and cinched at the waist by a dark leather belt (#2E2620) with a small brass buckle (#D8B45A). Below the belt the coat splits into a front tail and a back tail that swing with every move. The sleeves end at the wrist in a turned-back cuff.',
  '- Lantern: a small round lantern, about 34 px, hangs from his belt at the near hip on a short chain: teal glass (#6FF0E0) in a brass cage (#D8B45A). It swings with his steps. Flat colour only, no glow.',
  '- Hands: dark leather gloves (#2E2620, light #4A3C32) to mid-forearm.',
  '- Legs: slim dark trousers (#26324A) tucked into tall dark leather boots (#2E2620, light #4A3C32) that reach just below the knee, each with one buckled strap at the ankle and a thin hard sole.',
  '- He carries nothing: no weapon in his hands, no sheath, no scabbard, no bag. Both hands are empty. The game shows his weapon only when he attacks.',
  '- Never: a flame, fire or glow for a head; a single eye; a bare head, a hood or a visible full face; shoulder armour or a pauldron; bandages or wrappings on the arms; tan or khaki trousers; a cape; a bell; green anywhere on him.',
];

// His own sword, for the four sabre sheets.
const SABRE = '- IN THIS SHEET HE HOLDS HIS SABRE in his near hand: a slim, slightly curved, single-edged steel blade (#C9D6E2, shadow #8A9AAC) about 150 px long and 14 px wide with a sharp point, a brass knuckle-bow guard (#D8B45A, shadow #9A7A34) that curls round his fist, and a dark leather grip (#6A5030): about 190 px from pommel to point. It is a flat shape inside the same dark outline as everything else. No glow, no shine streak, no smear, no trail, no arc: the game adds those. The sabre is the same length in every frame and never leaves the cell: when he raises it, it lies back over his shoulder at a slant instead of standing straight up.';
export const SABRE_CHARACTER = CHARACTER.map((l) => l.startsWith('- He carries nothing') ? SABRE : l.startsWith('- Never:') ? l.replace('a bell;', 'a bell; a second sword or a scabbard;') : l);

// Every other weapon (a maul, a spear, a whip, a bow, knives, a shield) is drawn by the game at a marker the
// sheet puts in his fist, so one set of sheets serves them all.
const GRIP = '- IN THIS SHEET HE HOLDS A MARKER, NOT A WEAPON. In every frame the hand named in the frame closes round one straight bar of pure cyan (#00FFFF): 90 px long and 16 px thick, flat, with no outline, shading or texture, sticking out of his fist on both sides, about 25 px on the side of his little finger and about 50 px on the side of his thumb. The long end points exactly where the weapon\'s head or blade would point. The game removes the bar and draws the right weapon in its place. Never draw a real weapon, and use that cyan nowhere else on the sheet.';
export const GRIP_CHARACTER = CHARACTER.map((l) => l.startsWith('- He carries nothing') ? GRIP : l);

// The drink sheet: his flask in hand.
const FLASK = '- IN THIS SHEET HE HOLDS HIS FLASK in his near hand: a small round glass flask about 40 px across, filled with teal (#58D6C9), with a short neck and a brass cap (#D8B45A). Flat colour, no glow. He has no weapon.';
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
      'Idle: standing easy and tall, weight on the back leg, knees soft, arms loose at his sides with the gloved hands half closed, the hat level, looking ahead. The coat hangs straight.',
      'Run, contact: leaning forward about 20 degrees, the front leg reaching far ahead with the heel about to touch, the back leg stretched out behind, the arms swinging (the near arm back, the far arm forward), the coat tails flaring out behind.',
      'Run, passing: the same lean, the standing leg bent under him, the other knee driving forward and up, the body at its lowest, the coat tails between swings.',
      'Jump, rising: the body stretched long, one knee lifted high, the other leg trailing straight down, both arms swung up and forward, the coat tails hanging down behind his legs, the hat tipped up a touch.',
      'Falling: the legs reaching down and a little apart, knees slightly bent, the arms raised out for balance, the coat tails lifted up behind him by the air, the hat tipped down to look where he will land.',
      'Roll: tucked into a tight ball in the middle of a forward roll, shown upside down: his back rounded toward the ground, knees to his chest, the near hand pressing the hat to his head, the coat wrapped round him.',
      'Landing: a deep crouch, both boots flat on the ground line, knees wide, the near hand touching the ground between his feet, the far arm back for balance, the coat tails spread on the ground behind him, the hat dipped.',
      'Hurt: thrown back by a blow from the right, the chest caved in, the head snapped back so the hat brim tips up, the arms flung forward and out, one boot lifting off the ground.',
    ]),
  },
  // ------------------------------------------------------------------------------------------------ ground
  {
    id: 'H2', group: 'ground', file: 'hero_idle', title: 'Idle (loop)', size: EIGHT, attach: DRAWN,
    about: 'Standing, breathing, never frozen. 8 drawings, 72 ticks a loop.',
    anims: [anim('idle', true, [9, 9, 9, 9, 9, 9, 9, 9])], grounded: 'all',
    ...frames('TASK: his idle, a seamless loop, strict side view facing right. He stands easy and tall with his weight on the back leg, arms loose, hands half closed. Slow breathing, small shifts of weight, the lantern swaying a little on its chain. His boots do not move.', [
      'At rest, breathing in: the chest and shoulders starting to rise, the lantern hanging still.',
      'Breathing in: the shoulders higher, the coat front lifting a little, the hat level.',
      'Top of the breath: the chin up a touch, the fingers of the near hand opening.',
      'Breathing out: the shoulders settling, the knees softening, the lantern starting a small swing forward.',
      'The weight easing onto the front leg, the hips shifting a few pixels, the near hand closing again, the lantern at the front of its swing.',
      'Low point of the breath: the shoulders at their lowest, the hat dipped a degree or two, the lantern swinging back.',
      'The weight easing back, the far hand flexing, the coat tails settling.',
      'Leading back into frame 1: the breath about to rise, the lantern hanging still again.',
    ]),
  },
  {
    id: 'H3', group: 'ground', file: 'hero_run', title: 'Run (loop)', size: EIGHT, attach: DRAWN,
    about: 'A long, low, gliding run. Two strides a loop, 8 drawings, 24 ticks; he covers 88 px (3.7 tiles) a loop.',
    anims: [anim('run', true, [3, 3, 3, 3, 3, 3, 3, 3])], grounded: 'all',
    ...frames('TASK: his run, a seamless loop of two strides, strict side view facing right. He leans forward about 20 degrees in every frame with long reaching strides, the arms swinging in opposition to the legs, the coat tails flaring out behind him and the lantern bouncing. The legs alternate: frames 1–4 are the stride where the NEAR leg (normal colour, closer to us) lands in front, frames 5–8 the stride where the FAR leg (darker, behind) lands in front. Frames 5–8 are not copies of frames 1–4.', [
      'Contact: the near leg reaching far ahead, its heel touching the ground line, the far leg stretched out behind with only the toe down. The near arm swung back, the far arm forward. The longest silhouette of the loop.',
      'Down: the near foot flat, the near knee bending to take his weight, the body at its lowest, the far leg leaving the ground behind him.',
      'Passing: the near leg straight under his hips, the far knee swinging through beside it, both arms passing his sides.',
      'Up: pushing off the near toe, the far knee driving forward and up, both boots off the ground for an instant, the body at its highest, the coat tails streaming.',
      'Contact: the far leg reaching far ahead, its heel touching the ground line, the near leg stretched out behind. The far arm swung back, the near arm forward.',
      'Down: the far foot flat, the far knee bending, the body at its lowest, the near leg leaving the ground behind.',
      'Passing: the far leg straight under his hips, the near knee swinging through beside it.',
      'Up: pushing off the far toe, the near knee driving forward and up, both boots off the ground, leading back into frame 1.',
    ]),
    lift: { 4: 10, 8: 10 },
  },
  // ------------------------------------------------------------------------------------------------ air
  {
    id: 'H4', group: 'air', file: 'hero_air', title: 'Jump, fall and land', size: TWELVE, attach: DRAWN,
    about: 'Frames 1–4 the take-off and rise (the last one holds until he slows), 5–6 the top of the arc, 7–9 the fall (a loop), 10–12 the landing.',
    anims: [anim('jump', false, [2, 3, 4, 6]), anim('apex', false, [4, 4]), anim('fall', true, [5, 5, 5]), anim('land', false, [3, 3, 4])],
    grounded: [10, 11, 12],
    ...frames('TASK: his jump from take-off to landing, strict side view facing right. He leaves the ground the instant the button goes down: there is no crouch before the jump. The coat tails hang down behind his legs while he rises and lift up behind him while he falls. In frames 1–9 he is in the air: keep his body centred on x = 256 with his hips at about the same height as when standing; in frames 10–12 his soles are on the ground line.', [
      'Take-off: the body stretched long, the back leg straight with the toe just leaving the ground, the front knee driving up, both arms swinging up and forward.',
      'Rising: the front knee high, the back leg trailing straight down, the arms up and forward, the coat tails hanging long beneath him.',
      'Rising: the knees coming up together, the arms opening a little, the hat tipped up.',
      'Rising, held until he slows: both knees bent up under him, the arms loose and a little forward, the body upright, the coat tails dropping round his legs.',
      'Top of the arc: weightless, the legs folded, the arms floating out from his sides, the coat tails drifting level.',
      'Top of the arc, turning over: the legs beginning to drop, the arms rising for balance, the hat starting to tip down.',
      'Falling: the legs reaching down and a little apart, the arms out and up for balance, the coat tails lifting behind and above his hips.',
      'Falling: the same, the arms a little higher, the coat tails higher and fluttering the other way.',
      'Falling: the same, leading back into frame 7, the coat tails between the two.',
      'Landing, impact: both boots flat on the ground line, knees bending deep, the arms swinging down, the coat tails slapping down behind him, the hat dipped.',
      'Landing, lowest: a deep crouch, the near hand almost touching the ground, the body squashed low, the coat tails spread.',
      'Landing, recovering: rising out of the crouch toward standing, the arms coming back to his sides.',
    ]),
  },
  {
    id: 'H5', group: 'air', file: 'hero_roll', title: 'The roll', size: EIGHT, attach: DRAWN,
    about: 'A forward roll along the ground, 20 ticks; nothing can touch him from tick 1 to tick 17. He covers 126 px (5 tiles).',
    anims: [anim('roll', false, [2, 2, 3, 3, 3, 3, 2, 2])], grounded: 'all',
    ...frames('TASK: one fast forward roll along the ground, strict side view facing right. He dives into it straight from a run, tucks tight, rolls over his far shoulder and comes up on his feet already moving. His near hand holds his hat on through the whole roll. Some part of him touches the ground line in every frame. The roll turns him through one full circle: frame 1 upright, frames 4–5 upside down, frame 8 upright again.', [
      'Diving in: the body thrown forward and low, the front knee bent, the head and shoulders ducking down toward the ground, the near hand going to the hat brim.',
      'Tucking: the far shoulder meeting the ground, the back rounded, the knees pulling in, the coat wrapping round him.',
      'Over the shoulder: the body a tight ball tilted a quarter turn forward, the boots coming up over him.',
      'Upside down: the back on the ground, the knees tight to the chest, the boots in the air above him, the near hand pressing the hat to his head.',
      'Rolling on: three quarters of the way round, the hips rolling over, the boots swinging down toward the ground ahead.',
      'Feet down: the boots landing under him, still tucked low, the coat tails flicking over his back.',
      'Rising: pushing up out of the tuck, the body leaning forward, the arms coming free.',
      'Out: up on his feet in a low running crouch, leaning forward, ready to run on, the hand leaving the hat.',
    ]),
  },
  {
    id: 'H6', group: 'air', file: 'hero_double', title: 'The second jump', size: EIGHT, attach: DRAWN,
    about: 'A jump off the air itself: a tight forward somersault, 18 ticks, then the fall from H4 takes over.',
    anims: [anim('double', false, [2, 2, 2, 2, 2, 2, 3, 3])],
    ...frames('TASK: his second jump in mid-air, strict side view facing right: he kicks off nothing and turns one fast forward somersault, then opens out to fall. He is in the air in every frame: keep his body centred in the cell. The somersault turns him through one full circle: frame 1 upright, frames 4–5 upside down, frames 7–8 upright again. His near hand holds his hat on through the turn.', [
      'Kick: the body stretched, both legs pushing down hard against nothing, the arms thrown up, the coat tails swept down.',
      'Tucking: the knees snapping up to the chest, the head ducking forward, the near hand to the hat brim.',
      'Turning: a tight ball tipped a quarter turn forward, the coat tails whipping round behind.',
      'Upside down: the ball inverted, the boots above, the hat held on.',
      'Turning on: three quarters round, the legs starting to open.',
      'Opening: almost upright, the legs extending downward, the arms opening out.',
      'Open: upright, the legs reaching down and apart, the arms out for balance, the coat tails flaring up.',
      'Settling: the same, the arms a little lower, leading into the fall.',
    ]),
  },
  {
    id: 'H7', group: 'air', file: 'hero_ledge', title: 'Ledge mantle and ladder climb', size: EIGHT, attach: DRAWN,
    about: 'Frames 1–4 pull him up over a ledge he jumped short of (10 ticks). Frames 5–8 climb a ladder, a loop of 32 ticks that plays while he moves.',
    anims: [anim('mantle', false, [2, 2, 3, 3]), anim('climb', true, [8, 8, 8, 8])], grounded: [4],
    ...frames('TASK: two short motions. Frames 1–4: a quick mantle onto a ledge, strict side view facing right; the ledge is a flat stone edge to his right at the height named in each frame (do not draw it). Frames 5–8: climbing a ladder, seen from BEHIND (his back to us, the hat brim seen from behind), the hands and boots on rungs that are not drawn. Keep his body centred on x = 256.', [
      'Mantle, catch: hanging at full stretch, both hands hooked on an edge at about y = 120 above his head, the body hanging below, the boots off the ground.',
      'Mantle, pull: the elbows bent, the chest coming up level with the edge at about y = 200, the knees swinging up, the coat tails hanging.',
      'Mantle, knee up: the near knee planted up on the edge at about y = 330, the hands pushing down, the body rising over it.',
      'Mantle, up: standing on the edge, the soles on the ground line, a little crouched, the arms coming back to his sides.',
      'Climb: the near hand high above his head, the far hand at shoulder height, the far knee raised, the near leg straight.',
      'Climb: both hands at head height, both legs half bent, the body rising.',
      'Climb: the far hand high above his head, the near hand at shoulder height, the near knee raised, the far leg straight.',
      'Climb: both hands at head height again, leading back into frame 5.',
    ]),
  },
  // ------------------------------------------------------------------------------------------------ sword
  {
    id: 'H8', group: 'sword', file: 'hero_cuts', title: 'The first two cuts', size: EIGHT, attach: DRAWN_B, character: SABRE_CHARACTER, centre: 192,
    about: 'The first two cuts of his sabre string, 18 ticks each, the blade landing on tick 4. A downward diagonal cut, then a rising backhand.',
    anims: [anim('cut1', false, [3, 3, 5, 7], { contact: 2 }), anim('cut2', false, [3, 3, 5, 7], { contact: 2 })], grounded: 'all',
    ...frames('TASK: two sabre cuts, strict side view facing right. In this sheet his body is centred on x = 192, not 256, so the blade has room ahead of him; the point never goes past x = 500. He cuts with his whole body: the hips and shoulders turn through every cut and the blade arrives last. Both boots stay on the ground line. No trails, arcs or flashes: the game adds them.', [
      'Cut 1, raised: a sharp step in, the sabre swept up and back over his near shoulder, the point behind his head, the far hand out in front for balance, looking ahead under the brim.',
      'Cut 1, contact: the sabre whipped down diagonally and now pointing ahead and slightly down at full reach, the near arm straight, the shoulders turned through, the front knee bent, the coat tails swinging. The clearest silhouette of the four.',
      'Cut 1, through: the blade carried on down past the target to point at the ground ahead, the body over the front knee, the far arm swung back, the coat tails and the lantern swinging after the turn.',
      'Cut 1, recover: the wrist turning the blade over, the sabre low beside his front leg, the weight settling, ready to cut again.',
      'Cut 2, loading: the sabre low and back beside his far leg, the knees bent, the shoulders turned away, coiled.',
      'Cut 2, contact: the near arm sweeping up and forward, the blade rising through chest height and pointing ahead and up at 30 degrees, the legs pushing straight, the back heel lifting.',
      'Cut 2, through: the blade high and ahead of him, lying back at a slant above his head, the arm nearly straight, the body stretched tall, the coat tails lifting.',
      'Cut 2, settle: the sabre drawn back to his shoulder, the elbow bent, the weight dropping onto the back leg: it leads into the finishing cut or the idle.',
    ]),
  },
  {
    id: 'H9', group: 'sword', file: 'hero_finisher', title: 'The finishing cut', size: EIGHT, attach: DRAWN_B, character: SABRE_CHARACTER, centre: 192,
    about: 'The third cut: a leaping overhead cut that always crits. 28 ticks, landing on tick 8; he surges 130 px forward.',
    anims: [anim('finisher', false, [3, 3, 2, 2, 3, 4, 5, 6], { contact: 4 })], grounded: 'all',
    ...frames('TASK: one big finishing sabre cut, strict side view facing right. He gathers, springs forward and brings the sabre over his head and down in one huge arc from behind him to the ground ahead. His body is centred on x = 192 in every frame; the point never goes past x = 500 or above y = 16. Both boots stay on the ground line, the stance stretching long in the lunge. No trails, arcs or flashes: the game adds them.', [
      'Gather: the weight sinking back, the knees bent, the sabre drawn back low behind his hip, the shoulders turning away.',
      'Wind: the sabre swung up behind him so it points back and up at a slant over his near shoulder, the back arched, the coat tails swinging round his legs, the hat brim dipped.',
      'Spring: the back leg driving him forward, the body rising, both arms carrying the sabre up over his head, lying back at a slant.',
      'Strike: the lunge, the front leg stepping far forward, the sabre coming over the top of its arc above his head, pointing up and forward.',
      'Contact: the blade brought down to point straight ahead at shoulder height, the near arm and the blade in one straight line, the deepest lunge, the far arm flung back, the coat tails flying out behind. The strongest silhouette on the sheet.',
      'Through: the blade carried on down to point at the ground ahead of his front boot, the body folded over the front knee, the coat tails whipping forward.',
      'Recover: drawing up out of the lunge, the sabre swung low beside his leg.',
      'Settle: upright, the sabre held low and forward, the coat and lantern settling, ready again.',
    ]),
  },
  {
    id: 'H10', group: 'sword', file: 'hero_aircuts', title: 'Cuts in the air', size: EIGHT, attach: DRAWN_B, character: SABRE_CHARACTER, centre: 192,
    about: 'The same string in mid-air, 18 ticks each: a downward cut and a rising backhand with the legs tucked. In the air the third press repeats the first cut.',
    anims: [anim('aircut1', false, [3, 3, 5, 7], { contact: 2 }), anim('aircut2', false, [3, 3, 5, 7], { contact: 2 })],
    ...frames('TASK: two sabre cuts in mid-air, strict side view facing right. He is in the air in every frame: legs tucked up and apart, the coat tails lifting. His body is centred on x = 192 and his hips at about the height they are when standing; the point never goes past x = 500. No trails, arcs or flashes: the game adds them.', [
      'Air cut 1, raised: knees drawn up, the sabre swept back over his near shoulder, the far arm out ahead for balance.',
      'Air cut 1, contact: the blade cutting down diagonally to point ahead and slightly down at full reach, the body folding forward over it, the legs kicking back.',
      'Air cut 1, through: the blade below and ahead of him, the body curled over it, the coat tails flaring up behind.',
      'Air cut 1, recover: the sabre turning over beside his hip, the legs opening again.',
      'Air cut 2, loading: the sabre low and behind, the shoulders turned away, the knees tucked.',
      'Air cut 2, contact: the blade sweeping up and forward to point ahead and up at 30 degrees, the body opening upward, the legs extending down.',
      'Air cut 2, through: the blade high at a slant above his head, stretched out long, the coat tails hanging.',
      'Air cut 2, settle: the sabre back at his shoulder, the knees coming up again.',
    ]),
  },
  {
    id: 'H11', group: 'sword', file: 'hero_plunge', title: 'The plunge', size: EIGHT, attach: DRAWN_B, character: SABRE_CHARACTER,
    about: 'Down with attack in the air: a 6-tick hang, a straight drop with the sabre point-down (a loop), and an 18-tick impact that stuns everything nearby.',
    anims: [anim('plungeWind', false, [3, 3]), anim('plunge', true, [3, 3]), anim('plungeLand', false, [3, 4, 5, 6])], grounded: [5, 6, 7, 8],
    ...frames('TASK: a downward plunge attack, strict side view facing right. He hangs for an instant, flips the sabre point-down in both hands and drops straight down onto the ground, then rises out of the impact. Frames 1–4 are in the air with his body centred in the cell; in frames 5–8 his soles are on the ground line. No trails, dust or shockwaves: the game adds them.', [
      'Hang: knees drawn up, both hands raising the sabre above his head, the point turned down, the coat tails floating.',
      'Hang, turned over: the body tipping head-down a little, both hands high on the hilt, the blade pointing straight down beneath him.',
      'Drop: dropping straight down, the body upright and compact, both hands on the hilt at his chest, the blade pointing straight down below his boots, the coat tails and the hat brim blown upward.',
      'Drop, flutter: the same, the coat tails fluttering the other way, leading back into frame 3.',
      'Impact: landed in a deep crouch, one knee down, both hands driving the blade point into the ground in front of his boots, the coat tails slapping down.',
      'Impact, held: the same crouch, the shoulders down, the hat brim dipped low.',
      'Rising: pulling the blade free, coming up off the knee.',
      'Up: standing, the sabre held low at his side, the coat settling.',
    ]),
  },
  // ------------------------------------------------------------------------------------------------ arms
  {
    id: 'H12', group: 'arms', file: 'hero_swings', title: 'One-hand swings (marker)', size: EIGHT, attach: DRAWN, character: GRIP_CHARACTER, centre: 192,
    about: 'Light swinging weapons: the twin fangs and the cleaver. A forehand and a backhand, 18 ticks each at the reference speed; the game draws the weapon at the cyan marker.',
    anims: [anim('swing1', false, [3, 3, 5, 7], { contact: 2 }), anim('swing2', false, [3, 3, 5, 7], { contact: 2 })], grounded: 'all',
    ...frames('TASK: two quick one-handed swings with the cyan marker bar in his near hand, strict side view facing right. His body is centred on x = 192. The swings are tighter and quicker than a sword cut: the elbow stays bent, the wrist does the work. Both boots stay on the ground line.', [
      'Forehand, raised: the near hand up by his near ear, the marker pointing back and up behind his head, the far hand forward.',
      'Forehand, contact: the near arm snapped forward, the marker pointing straight ahead at shoulder height, the shoulders turned in.',
      'Forehand, through: the marker carried down to point ahead and down at 45 degrees, the body over the front knee.',
      'Forehand, recover: the near hand coming back to his hip, the marker pointing down beside his leg.',
      'Backhand, loading: the near hand across his body at the far hip, the marker pointing back and down behind him.',
      'Backhand, contact: the near arm sweeping out across to the front, the marker pointing straight ahead at chest height, the back of the hand leading.',
      'Backhand, through: the marker carried up to point ahead and up at 45 degrees, the arm nearly straight.',
      'Backhand, recover: the near hand returning to his chest, the marker pointing up, the weight settling.',
    ]),
  },
  {
    id: 'H13', group: 'arms', file: 'hero_heavy', title: 'Two-hand overhead smash (marker)', size: EIGHT, attach: DRAWN, character: GRIP_CHARACTER, centre: 192,
    about: 'The great maul and the other heavy weapons: a huge overhead smash in both hands, 37 ticks at the reference speed, landing on tick 16.',
    anims: [anim('heavy', false, [5, 5, 6, 2, 3, 6, 7, 3], { contact: 4 })], grounded: 'all',
    ...frames('TASK: one heavy two-handed overhead smash, strict side view facing right. Both hands hold the cyan marker bar together, the near hand above the far hand; the long end of the bar is the heavy head of the weapon. His body is centred on x = 192. It is slow and enormous: a long wind-up, a fast fall, a heavy recovery. Both boots stay on the ground line, planted wide.', [
      'Lift: both hands at his chest, the marker pointing up, the knees bending, the shoulders squaring.',
      'Wind, raised: both arms raising the marker up and back over his near shoulder, the long end pointing back and down behind him, the back arched, the weight on the back leg.',
      'Wind, top: the arms high, the marker lying back across his shoulders, the body coiled back as far as it goes, the front boot lifting to step.',
      'Fall: the front boot stamped forward, the arms swinging the marker overhead and down, the long end pointing ahead and up.',
      'Contact: the arms driven down and forward, the long end of the marker pointing ahead and down into the ground at about x = 420, the body bent deep over the front knee, the coat tails flung forward.',
      'Held: the same, the shoulders hunched with the weight of it, the hat brim low.',
      'Recover: hauling the marker back up to his hip, pointing ahead and down, straightening.',
      'Settle: upright, the marker resting low across his body, pointing ahead and down.',
    ]),
  },
  {
    id: 'H14', group: 'arms', file: 'hero_thrust', title: 'Thrust and whip crack (marker)', size: EIGHT, attach: DRAWN, character: GRIP_CHARACTER, centre: 192,
    about: 'Frames 1–4 a straight thrust for the pike and the needle (21 ticks, landing on tick 7). Frames 5–8 a whip crack for the lash (28 ticks, landing on tick 10).',
    anims: [anim('thrust', false, [4, 3, 5, 9], { contact: 3 }), anim('whip', false, [5, 5, 5, 13], { contact: 3 })], grounded: 'all',
    ...frames('TASK: two attacks with the cyan marker bar in his near hand, strict side view facing right. His body is centred on x = 192. Both boots stay on the ground line.', [
      'Thrust, drawn back: the near hand pulled back beside his ribs, the marker level and pointing straight ahead, the far hand forward, the weight on the back leg.',
      'Thrust, driving: the back leg pushing, the near hand starting forward along a straight line, the marker still level.',
      'Thrust, contact: a long lunge, the near arm fully straight at shoulder height, the marker level and pointing straight ahead, the far arm flung back, the coat tails out behind. The longest silhouette of the sheet.',
      'Thrust, recover: drawing the near hand back to his chest, the marker level, stepping the back foot up.',
      'Whip, raised: the near hand high above and behind his head, the marker pointing back and up, the body leaning back.',
      'Whip, swing: the near arm swinging over and forward, the marker pointing straight up above him.',
      'Whip, crack: the near arm snapped forward and down to point ahead, the marker pointing straight ahead at shoulder height, the body leaning in over the front knee.',
      'Whip, recover: the near hand drawn back to his hip, the marker pointing ahead and down, the weight settling.',
    ]),
  },
  {
    id: 'H15', group: 'arms', file: 'hero_shoot', title: 'Bow and throw (marker)', size: EIGHT, attach: DRAWN, character: GRIP_CHARACTER,
    about: 'Frames 1–4 draw and loose the bow (25 ticks, loosing on tick 12). Frames 5–8 a one-hand throw or shot: the knives, the slag cannon, the rime wand, firepots and flasks (18 ticks, release on tick 6).',
    anims: [anim('bow', false, [6, 6, 6, 7], { contact: 3 }), anim('throw', false, [3, 3, 4, 8], { contact: 3 })], grounded: 'all',
    ...frames('TASK: two ranged attacks, strict side view facing right. Both boots stay on the ground line. In frames 1–4 his FAR hand (behind) holds the cyan marker bar upright as the bow, the long end pointing UP, at arm\'s length in front of him, and his near hand draws an imaginary string (do not draw a string or arrow). In frames 5–8 his near hand holds the marker.', [
      'Bow, raise: the far arm lifting the upright marker in front of his chest, the near hand reaching to it, the feet set apart side-on.',
      'Bow, draw: the far arm straight out ahead at shoulder height holding the marker upright, the near hand drawn back to his jaw under the scarf, the elbow high, the hat brim level and aiming.',
      'Bow, loose: the near hand flung open and back past his ear, the far arm still straight ahead, the body rocking back a touch.',
      'Bow, recover: the far arm lowering the marker, the near hand dropping to his hip.',
      'Throw, wind: the near hand drawn back behind his shoulder, the marker pointing back, the far arm forward and aiming, the weight on the back leg.',
      'Throw, whip: the near arm coming over and forward fast, the marker pointing up.',
      'Throw, release: the near arm extended straight ahead at shoulder height, the marker pointing straight ahead, the weight on the front leg, the coat tails swinging.',
      'Throw, recover: the near hand following through down across his body, the marker pointing down, settling.',
    ]),
  },
  {
    id: 'H16', group: 'arms', file: 'hero_guard', title: 'Guard and cast', size: EIGHT, attach: DRAWN, character: GRIP_CHARACTER,
    about: 'Frames 1–4 raise the buckler and hold the guard (the last two loop while the button is held). Frames 5–8 a cast for the rites: the snare, the totem, the knell and the others (18 ticks).',
    anims: [anim('guard', true, [3, 3, 10, 10], { loopFrom: 3 }), anim('cast', false, [3, 4, 5, 6], { contact: 3 })], grounded: 'all',
    ...frames('TASK: a shield guard and an empty-handed cast, strict side view facing right. Both boots stay on the ground line. In frames 1–4 his FAR hand holds the cyan marker bar upright in front of his chest: the game puts the shield there. In frames 5–8 both hands are empty and there is NO marker.', [
      'Guard, raise: the far arm bringing the upright marker up in front of his chest, the knees bending, the body turning side-on.',
      'Guard, set: the far forearm across his chest holding the marker upright at chin height, braced low, the front knee bent, the hat brim lowered behind it.',
      'Guard, held: the same braced pose, the shoulders breathing in.',
      'Guard, held: the same, breathing out, the coat tails stirring: leads back into frame 3.',
      'Cast, gather: both hands drawn in to his chest as if cupping something, the head bowed, the coat drawn in.',
      'Cast, rise: both hands sweeping up and outward, the head lifting, the coat tails lifting.',
      'Cast, release: both arms flung wide and up, the palms open, the chest open, the hat tipped back.',
      'Cast, settle: the arms falling back to his sides, the head level again.',
    ]),
  },
  // ------------------------------------------------------------------------------------------------ life
  {
    id: 'H17', group: 'life', file: 'hero_drink', title: 'Drinking the flask', size: EIGHT, attach: DRAWN, character: FLASK_CHARACTER,
    about: '42 ticks; the flask heals him on tick 25. He can walk slowly while he drinks.',
    anims: [anim('drink', false, [4, 5, 5, 6, 5, 6, 5, 6])], grounded: 'all',
    ...frames('TASK: drinking from his flask, strict side view facing right. He pulls the scarf down with his far hand, drinks under the hat brim, then pulls the scarf back up. Both boots stay on the ground line.', [
      'Reach: the near hand taking the flask from his belt beside the lantern.',
      'Lift: the flask coming up to his chest, the far hand reaching to the scarf.',
      'Uncover: the far hand pulling the scarf down off his chin, the flask at his jaw.',
      'Drink: the head tipped back, the flask tipped up under the brim, the hat brim lifted toward us a little.',
      'Drink, deep: the same, the shoulders lifting with the swallow.',
      'Done: the flask coming down, the head level, the chest filling: this is the moment he heals.',
      'Cover: the far hand drawing the scarf back up over his chin, the flask going back to the belt.',
      'Ready: standing, both hands free, the shoulders back.',
    ]),
  },
  {
    id: 'H18', group: 'life', file: 'hero_hurt', title: 'Hurt and death', size: EIGHT, attach: DRAWN,
    about: 'Frames 1–3 his flinch when struck (17 ticks). Frames 4–8 his death: struck down, a fall and the last held frame.',
    anims: [anim('hurt', false, [4, 6, 7]), anim('death', false, [4, 6, 8, 10, 40])], grounded: [1, 2, 3, 7, 8],
    ...frames('TASK: a flinch and a death, strict side view facing right; the blow comes from the right, in front of him. In frames 1–3 and 7–8 he touches the ground line; in frames 4–6 he is thrown into the air.', [
      'Hurt, struck: the chest caved in, the head snapped back so the brim tips up, the arms flung forward, the back boot sliding.',
      'Hurt, staggering: one step back, hunched over the blow, the near hand clutching his ribs, the coat tails swinging forward.',
      'Hurt, recovering: straightening, the hand coming away from his ribs, back to a guarded stance.',
      'Death, struck: thrown up and back off his feet, the body arched backward, the arms flung out ahead, the hat still on, tipping.',
      'Death, falling: tipping over backward through the air, the legs swinging up, the coat flapping open.',
      'Death, landing: his back hitting the ground, the legs coming down, the arms falling.',
      'Death, still: lying flat on his back along the ground line, the hat tipped over his face, one arm out.',
      'Death, last: the same, utterly still, the coat settled flat; the scarf wrap loosened. This frame holds.',
    ]),
  },
];

export const GROUPS = [
  ['keys', 'First', 'Key poses', 'One sheet that locks his look. Make it first and attach it to every card after it.'],
  ['ground', 'On the ground', 'Idle and run', 'He is at full speed four ticks after the stick moves and stops almost dead when it is let go. The run is long and low, the coat tails do the talking.'],
  ['air', 'In the air', 'Jump, roll, second jump, ledge and ladder', 'Every one of these answers on the tick the button goes down, so none of them starts with a wind-up on the ground.'],
  ['sword', 'The sabre', 'His own blade', 'Three cuts on the ground, two in the air and a plunge. The third cut always crits. The game adds the blade trail, the impact flash, the freeze and the shake; the drawings only have to sell the body.'],
  ['arms', 'Every other weapon', 'The grip marker', 'The run can hand him fangs, a cleaver, a maul, a pike, a needle, a lash, a bow, knives, a cannon, a wand, a buckler and thrown flasks. Rather than a sheet for each, these five sheets put a cyan bar in his fist; the importer reads where it is and which way it points, removes it, and the game draws the real weapon there.'],
  ['life', 'Life and death', 'Drink, hurt and fall', 'The flask, the flinch and the end of a run.'],
];
