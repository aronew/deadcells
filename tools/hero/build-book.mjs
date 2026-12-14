#!/usr/bin/env node
// Builds the Sexton's motion book from tools/hero/motion.mjs:
//   docs/hero-book.html     the prompts for GPT Sol, one card per sheet, each with a copy button
//   assets/hero/motion.json the timing of every animation, for tools/hero/prep.py
// Run: node tools/hero/build-book.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from './motion.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const STYLE = (s) => [
  'STYLE AND TECHNICAL RULES (they apply to everything in this request)',
  'These images become the sprites of the hero of a 2D side-view action platformer, so the technical rules matter as much as the look.',
  '',
  'Look',
  '- Clean flat cel style with bold, simple shapes, matching the attached character reference (A). Three tones per material at most: a base colour, one shadow, one small highlight. No gradients, no airbrush, no texture, no fine detail.',
  '- The game shrinks every cell 8 times, so he ends up about 40 pixels tall: every shape must still read at that size. Keep the hat brim, the scarf wrap, the coat tails, the lantern and the boots big and clear.',
  '- A dark outline (#07090D) of one even weight, about 8 px at this canvas size, unbroken around the whole figure.',
  '- Strict orthographic side view, like a 2D platformer: no perspective, no camera tilt, no floor plane, no three-quarter view.',
  '- Even, neutral light. No cast shadow, no ground shadow, no rim light, no glow, no bloom, no motion blur, no speed lines: the game adds all light and effects. The lantern and the eye glints are flat shapes with no halo.',
  '',
  'Canvas',
  '- Exact canvas: ' + s.size.words + '.',
  '- One drawing per cell, read left to right, top to bottom. Each drawing stays inside its own cell with clear space around it.',
  '- Place: the point between his feet when standing is at x = ' + (s.centre || M.CENTRE) + ', y = ' + M.GROUND + ' in every cell (cells are ' + M.CELL + ' px; x and y count from the cell\'s top left corner). His soles rest on that line whenever he is on the ground, and his body stays centred on x = ' + (s.centre || M.CENTRE) + '. Moves show as the pose changing, never as the body travelling across the cell.',
  '- Background: fully transparent (alpha) PNG. Never paint a checkerboard, paper, white or a scene behind him. If transparency is impossible, use one flat pure green #00FF00 background with no gradient, noise or shadow.',
  '- No grid lines, frames, borders, labels, numbers, captions, swatches, logos, signatures or watermarks. No text of any kind.',
  '- No other characters, no scenery, no ground, no wall, no ladder.',
].join('\n');

const MOTION = [
  'THE MOTION STANDARD: VERY FLUID (this matters most: stiff sheets are rejected)',
  '- These frames play in order. The number in brackets before each frame is how many ticks it shows for; a tick is one sixtieth of a second.',
  '- Every frame is a new drawing: no two frames on the sheet are copies, even in a held pose. In a hold something still moves: the breath, the coat tails, the lantern, the hands.',
  '- Each frame sits between its neighbours: no part of him jumps more than about a quarter of his height from one frame to the next, except the blade in the fastest frame of a cut.',
  '- Ease in and out: frames bunch up where a motion starts and stops and spread out in its fast middle.',
  '- Overlap and follow-through: the coat tails, the lantern and the hat brim lag a frame behind the body and overshoot when it stops.',
  '- Weight: he is tall and light. Squash on landings, stretch on take-offs and lunges, keeping his volume the same.',
  '- Arcs: the hands, the hat and the boots travel on curves, never in straight lines.',
  '- Silhouette: every pose reads if filled solid black. The wide hat brim and the split coat tails make it.',
  '- Loops: the last frame leads back into the first without a hitch, as if the sheet went round forever.',
].join('\n');

export function prompt(s) {
  const lines = [STYLE(s), '', (s.character || M.CHARACTER).join('\n'), ''];
  if (!s.reference) lines.push(MOTION, '');
  lines.push(s.task, '');
  const ticks = s.reference ? [] : s.anims.flatMap((a) => a.ticks);
  s.list.forEach((words, n) => lines.push(s.reference ? `${n + 1}. ${words}` : `${n + 1}. (${ticks[n]}) ${words}`));
  lines.push('', 'ATTACHED: ' + s.attach.map((a) => a === 'A' ? 'image A, the character reference' : a === 'B' ? 'image B, the turnaround (front view, and the sabre in his hand)' : a.replace(/^Your approved /, 'the approved ')).join('; ') + '.');
  return lines.join('\n');
}

// ---- motion.json -----------------------------------------------------------------------------------------------
const sheets = M.SHEETS.filter((s) => !s.reference).map((s) => {
  const cells = s.size.cols * s.size.rows; let first = 0;
  const anims = s.anims.map((a) => { const o = { ...a, first, count: a.ticks.length }; first += a.ticks.length; return o; });
  if (first !== cells || s.list.length !== cells) throw new Error(`${s.id}: ${first} ticks and ${s.list.length} frames for ${cells} cells`);
  const grounded = s.grounded === 'all' ? Array.from({ length: cells }, (_, i) => i + 1) : s.grounded || [];
  return { id: s.id, file: s.file, cols: s.size.cols, rows: s.size.rows, centre: s.centre || M.CENTRE, grip: s.character === M.GRIP_CHARACTER, grounded, lift: s.lift || {}, anims };
});
fs.mkdirSync(path.join(ROOT, 'assets', 'hero'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'assets', 'hero', 'motion.json'), JSON.stringify({ cell: M.CELL, ground: M.GROUND, centre: M.CENTRE, shrink: M.SHRINK, palette: M.PALETTE, marker: M.MARKER, sheets }, null, 1) + '\n');

// ---- the page --------------------------------------------------------------------------------------------------
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const refPath = path.join(ROOT, 'assets', 'hero', 'reference.png');
const ref = fs.existsSync(refPath) ? 'data:image/png;base64,' + fs.readFileSync(refPath).toString('base64') : '';
const turnPath = path.join(ROOT, 'assets', 'hero', 'turnaround.png');
const turn = fs.existsSync(turnPath) ? 'data:image/png;base64,' + fs.readFileSync(turnPath).toString('base64') : '';
const total = sheets.reduce((n, s) => n + s.cols * s.rows, 0);
const card = (s) => {
  const cells = s.size.cols * s.size.rows;
  const timing = s.reference ? 'Reference only' : s.anims.map((a) => `${a.name}: ${a.ticks.length} drawings, ${a.ticks.reduce((x, y) => x + y, 0)} ticks${a.loop ? ', loop' : ''}${a.contact ? `, lands on drawing ${a.contact}` : ''}`).join(' · ');
  return `<article class="card" id="${s.id}">
  <header><span class="id">${s.id}</span><h3>${esc(s.title)}</h3><span class="save">Save as <code>${s.file}.png</code></span></header>
  <p>${esc(s.about)}</p>
  <dl><dt>Canvas</dt><dd>${esc(s.size.words.split('.')[0])} (${cells} cells)</dd><dt>Attach</dt><dd>${s.attach.map(esc).join(', ')}</dd><dt>In the game</dt><dd>${esc(timing)}</dd></dl>
  <button class="copy" data-for="p-${s.id}">Copy prompt</button>
  <details><summary>Read the prompt</summary><pre id="p-${s.id}">${esc(prompt(s))}</pre></details>
</article>`;
};
const FIXES = [
  ['Long scarf tails appeared', 'Remove the long scarf tails from every frame. Keep only the scarf wound round his neck and chin and one short knot stub (about 30 px) at the back of his neck. Keep everything else.'],
  ['It is not fluid: frames jump', 'These frames jump. Keep every key pose, and redraw the frames between them so each one sits halfway between its neighbours: no part of his body moves more than about a quarter of his height from one frame to the next. Keep the canvas and the frame count.'],
  ['Some drawings are copies', 'Some frames are copies of others. Every frame must be a new drawing: in a held pose, change something small in each one (the breath, the coat tails, the lantern, the hands). Keep the poses and the canvas.'],
  ['He changes between frames', 'He must be identical in every cell: the same size, proportions, colours and details as the approved key-pose sheet H1. Only the pose changes. Redraw the frames that drift, keeping the poses.'],
  ['The hat changed or his face shows', 'The wide flat-crowned hat is on in every frame, the same size and shape, only tilting with his head. Under the brim his face stays in deep shadow with only two small pale eye glints and the point of his jaw. Redraw the frames where it differs.'],
  ['The run\'s legs do not swap', 'In this run the same leg stays in front. Redraw it so the legs alternate: frames 1–4 are the stride where the NEAR leg (normal colour, closer to the viewer) lands in front, frames 5–8 the stride where the FAR leg (clearly darker, behind) lands in front; frames 5–8 must not be copies of frames 1–4. Keep the lean, the long stride, the frame count and the canvas.'],
  ['He drifts around the cells', 'Keep the poses, but put his soles back on the same ground line (y = 448) in every grounded frame and keep his body centred on the x the prompt gives. The game moves him; the drawing must not.'],
  ['The sabre runs off the cell or changes length', 'The sabre is the same length in every frame (about 190 px from pommel to point) and stays inside its cell: when it is raised it lies back over his shoulder at a slant. Redraw the frames where it is cut off or changes size.'],
  ['A real weapon instead of the cyan bar', 'Replace the weapon in his hand with one flat straight bar of pure cyan #00FFFF, 90 px long and 16 px thick, no outline or shading, sticking out of his fist about 25 px on the little-finger side and 50 px on the thumb side, pointing where the weapon would point. Keep the poses.'],
  ['Too much detail', 'Simplify: flat colour, three tones per material at most, bold shapes, a thick even outline. Remove small seams, stitches, scratches and texture. He is shrunk to 40 pixels tall in the game.'],
  ['Glow, shadows or effects are painted in', 'Remove every glow, halo, ground shadow, spark, trail, swoosh, speed line and motion blur from the frames. The lantern and the eye glints are flat shapes. The game adds the light and the effects.'],
  ['Wrong number of cells, or frames cut by cell edges', 'Lay the sheet out again on the exact canvas: every cell 512 px, one whole drawing inside each cell with clear space around it, in the same order.'],
  ['It came back on white or a checkerboard', 'Remove the background completely. If you cannot make it transparent, use one flat pure green #00FF00 background instead.'],
];
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tollbound: the Sexton's motion book</title>
<style>
  :root { --bg:#0b0d12; --panel:#141821; --line:#262c3a; --ink:#e9edf3; --dim:#98a2b5; --teal:#6ff0e0; --scarf:#ff4f2e; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:16px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 900px; margin: 0 auto; padding: 28px 18px 80px; }
  h1 { font-size: 30px; margin: 0 0 6px; } h2 { font-size: 22px; margin: 44px 0 8px; padding-top: 14px; border-top: 1px solid var(--line); }
  h3 { font-size: 18px; margin: 0; } p { margin: 8px 0; } a { color: var(--teal); }
  .eyebrow { color: var(--scarf); font-size: 12px; letter-spacing: .12em; text-transform: uppercase; font-weight: 700; }
  .lead { color: var(--dim); max-width: 680px; }
  nav { display:flex; flex-wrap:wrap; gap:8px; margin: 18px 0 0; } nav a { text-decoration:none; border:1px solid var(--line); border-radius: 999px; padding: 4px 12px; font-size: 14px; color: var(--ink); }
  table { width:100%; border-collapse: collapse; font-size: 14.5px; } th, td { text-align:left; padding: 7px 8px; border-bottom: 1px solid var(--line); vertical-align: top; } th { color: var(--dim); font-weight: 600; }
  td code, .save code { color: var(--teal); }
  .card { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 16px 18px; margin: 14px 0; }
  .card header { display:flex; align-items:baseline; flex-wrap:wrap; gap: 10px; }
  .id { background: var(--scarf); color: #1a0603; font-weight: 800; border-radius: 6px; padding: 1px 8px; font-size: 14px; }
  .save { margin-left:auto; color: var(--dim); font-size: 13.5px; }
  dl { display:grid; grid-template-columns: 110px 1fr; gap: 4px 12px; margin: 10px 0 14px; font-size: 14.5px; } dt { color: var(--dim); } dd { margin:0; }
  button.copy { background: var(--scarf); color:#1a0603; border:0; border-radius: 8px; padding: 10px 18px; font-weight: 700; font-size: 15px; cursor:pointer; min-height: 44px; }
  button.copy.done { background: var(--teal); }
  details { margin-top: 12px; } summary { cursor:pointer; color: var(--dim); font-size: 14px; }
  pre { white-space: pre-wrap; word-break: break-word; background:#080a0e; border:1px solid var(--line); border-radius: 8px; padding: 12px; font: 13px/1.5 ui-monospace, Menlo, Consolas, monospace; color:#d5dbe6; max-height: 460px; overflow:auto; }
  ol, ul { padding-left: 22px; } li { margin: 5px 0; }
  .ref { display:flex; gap: 18px; flex-wrap: wrap; align-items:flex-start; } .ref img { width: 260px; border-radius: 10px; border:1px solid var(--line); background: #1b2130; }
  .fix { border-top: 1px solid var(--line); padding: 10px 0; } .fix strong { display:block; } .fix button { margin-top: 6px; background:none; border:1px solid var(--line); color: var(--ink); border-radius: 8px; padding: 6px 12px; cursor:pointer; min-height: 36px; }
  .sw { display:inline-block; width: 12px; height: 12px; border-radius: 3px; vertical-align: -1px; margin-right: 5px; border:1px solid #0006; }
</style></head><body><main>
<div class="eyebrow">Tollbound · prompt book</div>
<h1>The Sexton's motion book</h1>
<p class="lead">${M.SHEETS.length} sheets for GPT Sol: one key-pose sheet, then ${sheets.length} animation sheets with ${total} drawings. Each animation is timed to what his controls already do in the game, so a finished sheet drops straight in.</p>
<nav><a href="#direction">The direction</a><a href="#cards-table">The cards</a><a href="#workflow">How to use it</a><a href="#pack">Images to attach</a>${M.GROUPS.map((g) => `<a href="#g-${g[0]}">${g[2]}</a>`).join('')}<a href="#checks">Check every result</a><a href="#fixes">If Sol falls short</a><a href="#after">What happens next</a></nav>

<h2 id="direction">The direction</h2>
<ul>
  <li><strong>He answers at once.</strong> Jump, roll, second jump and every cut take effect on the tick the button goes down. The drawings never ask the game to wait: no crouch before a jump, no wind-up before a roll.</li>
  <li><strong>The game draws the scarf's tails.</strong> The sheets show only the scarf wound round his neck and chin. The two long tails are drawn by the game and follow his real movement, so they stream in a run, snap in a roll and settle when he stops. It is also one less thing for Sol to keep the same over ${total} drawings.</li>
  <li><strong>Simple, bold shapes.</strong> He is 40 pixels tall in the game, beside 24-pixel tiles. The wide hat brim, the red scarf, the split slate-blue coat and the teal lantern are what the eye follows.</li>
  <li><strong>The sword sells the hit; the game sells the impact.</strong> The cut poses are drawn with full commitment (the hips turn, the blade arrives last), and the game adds the blade trail sampled from the real swing, the impact flash along the cut, the freeze, the shake and the sound.</li>
  <li><strong>One marker for every other weapon.</strong> Five sheets put a cyan bar in his fist instead of a weapon. The importer finds it, records where it is and which way it points, and removes it; the game draws the maul, the pike, the bow or the buckler there.</li>
</ul>
<p>His colours: ${Object.entries(M.PALETTE).map(([k, v]) => `<span style="white-space:nowrap"><span class="sw" style="background:${v}"></span>${v}</span>`).join(' ')}</p>

<h2 id="cards-table">The cards</h2>
<table><tr><th></th><th>Sheet</th><th>Drawings</th><th>File</th></tr>
${M.SHEETS.map((s) => `<tr><td><a href="#${s.id}">${s.id}</a></td><td>${esc(s.title)}</td><td>${s.size.cols * s.size.rows}${s.reference ? ' (reference)' : ''}</td><td><code>${s.file}.png</code></td></tr>`).join('\n')}
</table>

<h2 id="workflow">How to use this book</h2>
<ol>
  <li><strong>Start with H1</strong>, the key poses. Attach the character reference (below), copy the prompt, and make it until you like him. This is the sheet that decides how he looks.</li>
  <li><strong>Then one card at a time.</strong> Attach your approved H1 and the reference, copy the card's prompt, and generate. H2 (idle), H3 (run) and H8 (the first two cuts) first: they are on screen the most.</li>
  <li><strong>Check the result</strong> against <a href="#checks">the checklist</a>. If something is off, paste the matching line from <a href="#fixes">If Sol falls short</a> as a follow-up in the same chat.</li>
  <li><strong>Drop the sheet in</strong> under the file name on its card and run <code>python3 tools/hero/prep.py &lt;the png&gt;</code>. It cuts the frames, shrinks them, snaps them to his colours and the game plays them on the next load.</li>
</ol>

<h2 id="pack">Images to attach</h2>
<div class="ref">${ref ? `<img src="${ref}" alt="The character reference: the Sexton in side view">` : ''}
<div><p><strong>A: the character reference.</strong> Attach it to every card. It is in the repository as <code>assets/hero/reference.png</code>.</p>
<p>The reference shows the scarf's two long tails. Every prompt tells Sol to leave them out, because the game draws them.</p></div></div>
<div class="ref">${turn ? `<img src="${turn}" alt="The turnaround: side, front, and side with the sabre" style="width:390px">` : ''}
<div><p><strong>B: the turnaround.</strong> Side, front, and side with the sabre in hand. Attach it to the four sabre cards (H8–H11). It is in the repository as <code>assets/hero/turnaround.png</code>.</p></div></div>

${M.GROUPS.map((g) => `<h2 id="g-${g[0]}"><span class="eyebrow">${g[1]}</span><br>${g[2]}</h2><p class="lead">${g[3]}</p>${M.SHEETS.filter((s) => s.group === g[0]).map(card).join('\n')}`).join('\n')}

<h2 id="checks">Check every result</h2>
<ul>
  <li><strong>Count the cells.</strong> The right number of drawings, each whole inside its own cell.</li>
  <li><strong>Flip through it.</strong> Look from one frame to the next quickly: nothing jumps, freezes or pops.</li>
  <li><strong>Same character.</strong> The same size, hat, scarf, coat, lantern and boots in every cell as in H1.</li>
  <li><strong>No scarf tails.</strong> Only the wrap round his neck and chin and a short stub.</li>
  <li><strong>Feet on the line.</strong> In grounded frames his soles sit at the same height in every cell.</li>
  <li><strong>The marker is clean.</strong> On the marker sheets, one flat cyan bar in the named hand and no other cyan anywhere.</li>
  <li><strong>Nothing but him.</strong> No glow, shadow, effects, ground, text or background.</li>
</ul>

<h2 id="fixes">If Sol falls short</h2>
<p class="lead">Paste one of these as a follow-up in the same chat.</p>
${FIXES.map(([t, f], i) => `<div class="fix"><strong>${esc(t)}</strong><span id="f-${i}">${esc(f)}</span><br><button class="copy-fix" data-for="f-${i}">Copy</button></div>`).join('\n')}

<h2 id="after">What happens next</h2>
<p><code>tools/hero/prep.py</code> takes each finished sheet: it squares the canvas to the grid, removes a green background if there is one, puts his soles on the ground line in grounded frames, shrinks each cell 8 times, snaps the colours to his palette, finds the scarf wrap so the game knows where to tie on the tails, and on the marker sheets reads and removes the cyan bar. The results go to <code>assets/art/hero/</code> and their timing to <code>src/gen/hero.js</code>. The game plays a finished animation in place of the stand-in figure as soon as its sheet is there, so sheets can arrive in any order.</p>
</main>
<script>
  function copy(btn, label) {
    var text = document.getElementById(btn.dataset.for).textContent;
    function done() { btn.textContent = 'Copied'; btn.classList.add('done'); setTimeout(function () { btn.textContent = label; btn.classList.remove('done'); }, 1600); }
    function old() { var t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (e) {} t.remove(); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, old); else old();
  }
  document.querySelectorAll('button.copy').forEach(function (b) { b.addEventListener('click', function () { copy(b, 'Copy prompt'); }); });
  document.querySelectorAll('button.copy-fix').forEach(function (b) { b.addEventListener('click', function () { copy(b, 'Copy'); }); });
</script>
</body></html>
`;
fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'hero-book.html'), html);
console.log(`${M.SHEETS.length} cards, ${total} drawings -> docs/hero-book.html, assets/hero/motion.json`);
