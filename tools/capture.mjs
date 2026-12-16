// Screenshot harness for art reviews: drives the game deterministically through ?manual and saves a set of
// frames (title, hub, every biome at rest, running, a combo string, hits, kills, a boss) plus animation strips.
//   node tools/capture.mjs [outDir]   then   python3 -I tools/capture_sheets.py [outDir]   for the animation contact sheets
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const out = resolve(process.argv[2] || 'shots');
mkdirSync(out, { recursive: true });
const PORT = 8000 + ((Math.random() * 900) | 0);
const server = spawn(process.execPath, ['tools/serve.mjs', String(PORT)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
// one seed for every run, so two captures of the same build show the same frames (CAPTURE_SEED to vary it)
const SEED = Number(process.env.CAPTURE_SEED || 20261216);
await page.addInitScript((seed) => { let s = seed % 2147483647 || 1; Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }, SEED);
await page.goto(`http://localhost:${PORT}/index.html?manual`);
await page.waitForFunction(() => window.__tb, null, { timeout: 30000 });

// the hero is kept alive (topped up between ticks) so every fight frame shows a fight, not a death
const step = (k) => page.evaluate((k) => { const t = window.__tb; for (let i = 0; i < k; i++) { t.step(1); const p = t.game.player; if (!p.__god) { p.__god = true; const d = p.die.bind(p); p.die = (h) => { if (window.__mortal) return d(h); p.hp = Math.round(p.maxHp * 0.6); }; } if (!window.__mortal && !p.dead) p.hp = Math.max(p.hp, p.maxHp * 0.6); } }, k);
const hold = (a, d) => page.evaluate(([a, d]) => window.__tb.input._set('key', a, d), [a, d]);
const tap = async (a) => { await hold(a, true); await step(1); await hold(a, false); };
const shot = async (name) => { await page.screenshot({ path: `${out}/${name}.png` }); };
const strip = async (name, frames, every, before) => {
  // a row of frames, captured `every` ticks apart, cropped around the hero
  for (let i = 0; i < frames; i++) {
    if (before) await before(i);
    await step(every);
    const box = await page.evaluate(() => {
      const { game, renderer } = window.__tb; const p = game.player, c = renderer.cam;
      const cv = document.getElementById('view').getBoundingClientRect();
      const sx = cv.width / 640, sy = cv.height / 360;
      return { x: cv.left + (p.x - c.x - 90) * sx, y: cv.top + (p.y - c.y - 90) * sy, width: 180 * sx, height: 120 * sy };
    });
    await page.screenshot({ path: `${out}/strip_${name}_${String(i).padStart(2, '0')}.png`, clip: box });
  }
};
const spawnEnemy = (type, dx, opts = {}) => page.evaluate(([type, dx, opts]) => {
  const { game, lib } = window.__tb; const p = game.player;
  const e = new lib.Enemy(game, type, { x: p.x + dx, y: p.y, ...opts }); e.facing = -Math.sign(dx) || 1; game.enemies.push(e); return true;
}, [type, dx, opts]);
const loadBiome = (id) => page.evaluate((id) => { const { game } = window.__tb; game.loadBiome(id); game.banner = null; game.toasts.length = 0; }, id);
const clearEnemiesNear = () => page.evaluate(() => { const { game } = window.__tb; const p = game.player; game.enemies = game.enemies.filter((e) => Math.abs(e.x - p.x) > 400 || Math.abs(e.y - p.y) > 250); });
// find a long flat stretch of floor and put the hero on it, so fights have room
const flatSpot = () => page.evaluate(() => {
  const { game, renderer } = window.__tb; const L = game.level, T = 24;
  let best = null;
  for (let cy = 4; cy < L.h - 2; cy++) {
    let run = 0;
    for (let cx = 1; cx < L.w - 1; cx++) {
      const ok = L.solidAtPx(cx * T + 12, cy * T + 12) && !L.solidAtPx(cx * T + 12, cy * T - 12) && !L.solidAtPx(cx * T + 12, cy * T - 36) && !L.solidAtPx(cx * T + 12, cy * T - 60) && !L.hiddenAtPx(cx * T + 12, cy * T - 12);
      run = ok ? run + 1 : 0;
      if (run >= 16 && (!best || run > best.run)) best = { run, x: (cx - run / 2) * T, y: cy * T };
    }
  }
  if (!best) return false;
  const p = game.player; p.x = best.x; p.y = best.y; p.vx = 0; p.vy = 0; renderer.snap(game); L.reveal(p.x, p.y - 16, 14);
  game.enemies = game.enemies.filter((e) => Math.abs(e.x - p.x) > 500 || Math.abs(e.y - p.y) > 300);
  return true;
});

// The largest bare rectangle of back wall in view, in cells: a cell of back wall (not rock, a platform, a
// ladder, water or a hidden pocket) with nothing on it: no dressing the decor pass claimed it for, no hole,
// no breaker, no prop or lamp. Recorded per shot in the JSON's "bare" (w x h, its area, and the share of
// the view's back wall that is bare).
const bare = {};
const bareWall = (name) => page.evaluate((name) => {
  const { game, renderer } = window.__tb; const L = game.level, D = L.decor || {}, T = 24, c = renderer.cam;
  const USED = (1 << 15) | (1 << 16) | (1 << 17) | (1 << 18) | (1 << 20);
  const x0 = Math.floor(c.x / T), y0 = Math.floor(c.y / T), x1 = Math.floor((c.x + 639) / T), y1 = Math.floor((c.y + 359) / T);
  const W = x1 - x0 + 1, H = y1 - y0 + 1, wall = new Uint8Array(W * H), cov = new Uint8Array(W * H);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (x < 0 || y < 0 || x >= L.w || y >= L.h) continue;
    const i = y * L.w + x, t = L.tiles[i], fl = L.flags[i], k = (y - y0) * W + (x - x0);
    if (!(t === 0 || t === 3 || t === 5 || t === 8 || t === 9) || !(fl & 1) || (fl & 6)) continue;
    wall[k] = 1;
    if ((D.flags && (D.flags[i] & USED)) || (D.hole && D.hole[i]) || t === 3) cov[k] = 1;
  }
  const rect = (rx, ry, rw, rh) => {
    for (let y = Math.max(y0, Math.floor(ry / T)); y <= Math.min(y1, Math.floor((ry + rh) / T)); y++) for (let x = Math.max(x0, Math.floor(rx / T)); x <= Math.min(x1, Math.floor((rx + rw) / T)); x++) {
      const cx = (x + 0.5) * T, cy = (y + 0.5) * T;
      if (cx >= rx - 4 && cx <= rx + rw + 4 && cy >= ry - 4 && cy <= ry + rh + 4) cov[(y - y0) * W + (x - x0)] = 1;
    }
  };
  const B = renderer.terrain && renderer.terrain.breakers;
  if (B) { for (const p of B.posts) rect(p.x, p.top, p.w, p.bot - p.top); for (const s of B.spans) rect(s.x0, s.top, s.x1 - s.x0, s.bot - s.top); }
  for (const p of game.props) {
    if (p.dead) continue;
    if (p.type === 'torch') { rect(p.fx - 10, p.fy - 14, 20, 30); continue; }
    if (p.type === 'dress' && p.spec) { const at = p.spec.at, w = p.w, h = p.h; rect(p.x - w / 2, at === 'ground' ? p.y - h : at === 'ceil' ? p.y : p.y - h / 2, w, h); continue; }
    if (p.box) { rect(p.box[0], p.box[1], p.box[2], p.box[3]); continue; }
    const w = p.w || 20, h = p.h || 30; rect(p.x - w / 2, p.y - h, w, h);
  }
  // the largest all-bare rectangle, by the histogram method
  const hh = new Int32Array(W); let best = { w: 0, h: 0, area: 0 }, nWall = 0, nBare = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) { const b = wall[y * W + x] && !cov[y * W + x]; hh[x] = b ? hh[x] + 1 : 0; nWall += wall[y * W + x]; nBare += b ? 1 : 0; }
    const st = [];
    for (let x = 0; x <= W; x++) {
      const v = x < W ? hh[x] : 0; let start = x;
      while (st.length && st[st.length - 1][1] >= v) { const [s0, sh] = st.pop(); const a = sh * (x - s0); if (a > best.area) best = { w: x - s0, h: sh, area: a }; start = s0; }
      st.push([start, v]);
    }
  }
  return { name, ...best, bare: +(nBare / Math.max(1, nWall)).toFixed(2), wall: +(nWall / (W * H)).toFixed(2) };
}, name).then((r) => { bare[name] = r; });

// ---------------------------------------------------------------- title and hub
await step(40); await shot('01_title');
await tap('jump'); await step(70);
// the run's seed and history pinned, so the same levels come up whatever the build draws before the run
// starts (the title's props and sparks draw from the same random stream)
await page.evaluate((seed) => { const g = window.__tb.game; g.run.seed = seed; g.run.seen = {}; g.run.path = []; g.loadBiome('undercroft'); g.banner = null; g.toasts.length = 0; }, SEED);
await page.evaluate(() => { const g = window.__tb.game; g.banner = null; });
await step(30); await shot('02_undercroft_start'); await bareWall('02_undercroft_start');
// run right for a while
await hold('right', true); await step(26); await shot('03_running'); await step(30); await hold('right', false); await step(4);
await shot('04_skid');

// ---------------------------------------------------------------- combat in the undercroft
await flatSpot(); await step(5);
await spawnEnemy('husk', 60, { gold: 6 }); await spawnEnemy('husk', 110, { gold: 6 }); await spawnEnemy('lunger', 150, { gold: 9 });
await step(20);
await shot('05_enemies_lineup');
// combo: tap attack and capture at each hit
for (let i = 0; i < 3; i++) { await tap('attack'); await step(7 + i * 2); await shot(`06_combo_${i + 1}`); await step(8); }
await step(2); for (let k = 0; k < 8; k++) { await tap('attack'); await step(10); } await shot('07_after_combo');
// kill everything nearby to see deaths
await page.evaluate(() => { const { game } = window.__tb; for (const e of game.enemies) if (Math.abs(e.x - game.player.x) < 200 && !e.dead) e.hp = 1; });
await tap('attack'); await step(6); await shot('08_kill'); await step(10); await shot('09_kill_after');
// get hurt
await spawnEnemy('husk', 30); await step(60); await shot('10_hurt_or_fight');
await clearEnemiesNear();
// roll and jump
await hold('right', true); await tap('roll'); await step(8); await shot('11_roll'); await step(14);
await tap('jump'); await step(10); await shot('12_jump'); await tap('jump'); await step(6); await shot('13_double_jump'); await step(30); await hold('right', false); await step(20);

// animation strips (cropped around the hero)
await flatSpot(); await step(4);
await strip('idle', 6, 8);
await hold('right', true); await step(10); await strip('run', 8, 3); await hold('right', false); await step(15);
await spawnEnemy('husk', 40); await step(5);
await strip('combo', 12, 3, async (i) => { if (i % 4 === 0) await tap('attack'); });
await clearEnemiesNear();

// ---------------------------------------------------------------- every biome
const biomes = ['rookery', 'sump', 'founder', 'foundry', 'reliquary', 'chandlery', 'gallows', 'weir', 'scriptorium', 'gaol', 'bellframe', 'crown'];
const roster = { rookery: ['archer', 'gloomwing', 'lunger'], sump: ['skitter', 'spitter', 'husk'], founder: ['warden', 'chanter'], foundry: ['thrall', 'tallow'], reliquary: ['chanter', 'warden', 'archer'], crown: ['warden', 'lunger', 'gloomwing'], chandlery: ['tallow', 'husk'], gallows: ['archer', 'lunger'], weir: ['skitter', 'spitter'], scriptorium: ['chanter', 'husk'], gaol: ['warden', 'husk'], bellframe: ['gloomwing', 'warden'] };
for (const b of biomes) {
  await loadBiome(b); await step(30);
  await shot(`20_${b}_start`); await bareWall(`20_${b}_start`);
  if (await flatSpot()) {
    await step(5);
    const r = roster[b]; let dx = 70;
    for (const t of r) { await spawnEnemy(t, dx, t === 'gloomwing' ? { y: undefined, air: true } : {}); dx += 45; }
    await page.evaluate(() => { const { game } = window.__tb; for (const e of game.enemies) if (e.type === 'gloomwing') e.y = game.player.y - 50; });
    await step(30);
    await tap('attack'); await step(8); await shot(`21_${b}_fight`); await bareWall(`21_${b}_fight`);
    await step(40); await shot(`22_${b}_fight2`);
  }
}

// ---------------------------------------------------------------- a boss
await page.evaluate(() => {
  const { game, lib } = window.__tb;
  game.loadBiome('founder'); game.banner = null;
  const b = game.enemies.find((e) => e.def && e.def.boss);
  if (b) { const p = game.player; p.x = b.x - 120; p.y = b.y; p.vx = 0; game.renderer.snap(game); game.level.reveal(p.x, p.y - 16, 16); }
});
await step(60); await shot('30_boss_approach');
await hold('right', true); await step(40); await hold('right', false); await step(30); await shot('31_boss_fight'); await bareWall('31_boss_fight');
await tap('attack'); await step(8); await shot('32_boss_hit'); await step(60); await shot('33_boss_fight2');

// ---------------------------------------------------------------- elites, a treasure room, water, a storm
await loadBiome('undercroft'); await step(10);
if (await flatSpot()) {
  await step(4);
  await spawnEnemy('husk', 70, { elite: true }); await spawnEnemy('warden', 130, { elite: true }); await spawnEnemy('lunger', 190, { elite: true, guardian: 'rootcall' });
  await step(40); await shot('34_elites');
  await tap('attack'); await step(8); await shot('35_elite_hit');
  await clearEnemiesNear();
}
// (the seeded path holds no treasure room: it is found on a page of its own at the end, so every frame
// after this one stays as it was)
// standing water in the sump
await loadBiome('sump'); await step(10);
const nearWater = await page.evaluate(() => {
  const { game, renderer } = window.__tb; const L = game.level, D = L.decor, T = 24;
  const w = (D && D.puddles && D.puddles[0]) || null;
  if (!w) return false;
  const p = game.player; p.x = (w.x0 - 2) * T + 12; p.y = w.y * T; p.vx = 0; p.vy = 0; renderer.snap(game); L.reveal(p.x, p.y - 16, 16);
  game.enemies = game.enemies.filter((e) => Math.abs(e.x - p.x) > 500 || Math.abs(e.y - p.y) > 300);
  return true;
});
if (nearWater) { await step(30); await shot('37_sump_water'); }
// the storm over the gallows: a few frames apart, so a lightning burst is likely among them
await loadBiome('gallows'); await step(10);
for (const k of ['a', 'b', 'c', 'd']) { await step(75); await shot('38_gallows_storm_' + k); }

// ---------------------------------------------------------------- menus
await page.evaluate(() => { const { game } = window.__tb; game.loadBiome('lull'); game.banner = null; game.state = 'play'; });
await step(40); await shot('40_lull_hub'); await bareWall('40_lull_hub');
await page.evaluate(() => { const { game } = window.__tb; game.menuScroll({}); });
await step(20); await shot('41_menu_scroll');
await page.evaluate(() => { const { game } = window.__tb; game.closeMenu(); game.mapOpen = true; });
await step(5); await shot('42_map');
await page.evaluate(() => { window.__mortal = true; const { game } = window.__tb; game.mapOpen = false; game.player.hp = 0; game.player.die({}); });
await step(200); await shot('43_death');

// ---------------------------------------------------------------- a treasure room, found the way a run would
// find one: a fresh page on the same seed, levels loaded one after another until one holds a treasure room
// (the hero stands in its middle, a little to the side of the chest)
let treasure = null;
{
  const pg = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await pg.addInitScript((seed) => { let s = seed % 2147483647 || 1; Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }, SEED);
  await pg.goto(`http://localhost:${PORT}/index.html?manual`);
  await pg.waitForFunction(() => window.__tb, null, { timeout: 30000 });
  const st = (k) => pg.evaluate((k) => { const t = window.__tb; for (let i = 0; i < k; i++) { t.step(1); const p = t.game.player; p.hp = Math.max(p.hp, p.maxHp * 0.6); } }, k);
  await st(40);
  await pg.evaluate(() => window.__tb.input._set('key', 'jump', true)); await st(1); await pg.evaluate(() => window.__tb.input._set('key', 'jump', false)); await st(70);
  await pg.evaluate((seed) => { const g = window.__tb.game; g.run.seed = seed; g.run.seen = {}; g.run.path = []; }, SEED);
  for (const b of ['undercroft', 'sump', 'foundry', 'weir', 'chandlery', 'reliquary', 'undercroft', 'sump', 'founder', 'gaol', 'undercroft', 'scriptorium', 'sump', 'foundry']) {
    treasure = await pg.evaluate((b) => {
      const { game, renderer } = window.__tb; game.loadBiome(b); game.banner = null; game.toasts.length = 0;
      const L = game.level, T = 24, r = L.rooms.find((q) => q.role === 'treasure');
      if (!r) return null;
      const chest = game.props.find((q) => q.type === 'chest' && q.room === r.id);
      const cx = chest ? Math.floor(chest.x / T) + 3 : r.x + Math.floor(r.w / 2);
      for (let cy = r.y + 1; cy < r.y + r.h + 2; cy++) if (L.solidAtPx(cx * T + 12, cy * T + 12) && !L.solidAtPx(cx * T + 12, cy * T - 12)) {
        const p = game.player; p.x = cx * T + 12; p.y = cy * T; p.vx = 0; p.vy = 0; p.facing = chest && chest.x < p.x ? -1 : 1; renderer.snap(game); L.reveal(p.x, p.y - 16, 16);
        game.enemies = game.enemies.filter((e) => Math.abs(e.x - p.x) > 500 || Math.abs(e.y - p.y) > 300);
        return { biome: b, room: r.id, w: r.w, h: r.h };
      }
      return null;
    }, b);
    if (treasure) break;
  }
  if (treasure) { await st(40); await pg.screenshot({ path: `${out}/36_treasure_room.png` }); }
  else errors.push('no treasure room found for 36_treasure_room');
  await pg.close();
}

console.log(JSON.stringify({ out, errors, treasure, bare }, null, 1));
await browser.close();
server.kill();
