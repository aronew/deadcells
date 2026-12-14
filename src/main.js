// Boot: canvases, fixed-step loop, presentation scaling and touch controls.
import { Input } from './core/input.js';
import { Sound } from './core/audio.js';
import { Renderer, VIEW_W, VIEW_H } from './render/renderer.js';
import { loadTileAtlas } from './render/terrain.js';
import { loadArt } from './render/art.js';
import { Hud } from './ui/hud.js';
import { Game } from './game/game.js';
import { TICK } from './game/tuning.js';
import { Enemy, ENEMY_DEFS } from './game/enemies.js';
import { Boss, BOSS_DEFS } from './game/bosses.js';
import { Prop } from './game/props.js';
import { ITEMS, RITES, makeItem } from './game/items.js';

const SAVE_KEY = 'tollbound.save.v1';

function makeStorage() {
  let mem = null;
  return {
    get() { try { return globalThis.localStorage.getItem(SAVE_KEY) ?? mem; } catch (e) { return mem; } },
    set(v) { mem = v; try { globalThis.localStorage.setItem(SAVE_KEY, v); } catch (e) { /* kept in memory */ } },
  };
}

function buildTouch(root, input, tapConfirms) {
  root.style.display = 'block';
  input.touchActive = true; input.lastDevice = 'touch';
  // on the title and end screens a tap anywhere is "continue"
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || !tapConfirms() || (e.target && e.target.closest && e.target.closest('.tb'))) return;
    input.setTouch('jump', true); setTimeout(() => input.setTouch('jump', false), 90);
  });
  const mk = (cls, label, style) => { const b = document.createElement('div'); b.className = 'tb ' + cls; b.textContent = label; Object.assign(b.style, style); root.appendChild(b); return b; };
  const hold = (el, action) => {
    const down = (e) => { e.preventDefault(); el.classList.add('on'); input.setTouch(action, true); try { el.setPointerCapture(e.pointerId); } catch (err) { /* fine */ } };
    const up = (e) => { e.preventDefault(); el.classList.remove('on'); input.setTouch(action, false); };
    el.addEventListener('pointerdown', down); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
  };
  // a pad you can slide a thumb across
  const pad = mk('pad', '', { left: '2.5vmin', bottom: '4vmin' });
  const nub = document.createElement('div'); nub.className = 'nub'; pad.appendChild(nub);
  const setPad = (e, on) => {
    e.preventDefault();
    const r = pad.getBoundingClientRect(), dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    input.setTouch('left', on && dx < -0.28); input.setTouch('right', on && dx > 0.28);
    input.setTouch('up', on && dy < -0.5); input.setTouch('down', on && dy > 0.5);
    nub.style.transform = on ? `translate(${Math.max(-1, Math.min(1, dx)) * 30}%, ${Math.max(-1, Math.min(1, dy)) * 30}%)` : '';
  };
  pad.addEventListener('pointerdown', (e) => { try { pad.setPointerCapture(e.pointerId); } catch (err) { /* fine */ } setPad(e, true); });
  pad.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') setPad(e, true); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(ev, (e) => setPad(e, false));
  const R = (r, b) => ({ right: r + 'vmin', bottom: b + 'vmin' });
  hold(mk('big', 'JUMP', R(3, 4)), 'jump');
  hold(mk('big', 'ATK', R(19, 4)), 'attack');
  hold(mk('big', 'ROLL', R(3, 20)), 'roll');
  hold(mk('', 'ALT', R(19, 20)), 'alt');
  hold(mk('', 'S1', R(34, 4)), 'skill1');
  hold(mk('', 'S2', R(34, 17)), 'skill2');
  hold(mk('', 'HEAL', R(19, 34)), 'heal');
  hold(mk('', 'USE', R(3, 36)), 'interact');
  hold(mk('sm', 'II', { left: '2.5vmin', top: '17vmin' }), 'pause');
  hold(mk('sm', 'MAP', { left: '15vmin', top: '17vmin' }), 'map');
}

async function boot() {
  const stage = document.getElementById('stage'), view = document.getElementById('view'), over = document.getElementById('hud');
  const vctx = view.getContext('2d');
  await Promise.all([loadTileAtlas(), loadArt()]);
  const input = new Input(window);
  input.bindMouse(stage);
  const audio = new Sound();
  const renderer = new Renderer();
  const hud = new Hud(over);
  const game = new Game({ input, audio, renderer, storage: makeStorage() });
  game.hud = hud;
  const unlock = () => audio.unlock();
  window.addEventListener('keydown', unlock); window.addEventListener('pointerdown', unlock);
  // inside a frame the keyboard only arrives once the frame has focus
  window.addEventListener('pointerdown', () => { try { window.focus(); } catch (e) { /* fine */ } });
  const coarse = (globalThis.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
  if (coarse) buildTouch(document.getElementById('touch'), input, () => game.state !== 'play' && game.state !== 'dying');

  let cssW = 0, cssH = 0, intScale = 1;
  function layout() {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const W = window.innerWidth, H = window.innerHeight;
    const sc = Math.min(W / VIEW_W, H / VIEW_H);
    cssW = Math.floor(VIEW_W * sc); cssH = Math.floor(VIEW_H * sc);
    intScale = Math.max(1, Math.min(6, Math.round(sc * dpr)));
    view.width = VIEW_W * intScale; view.height = VIEW_H * intScale;
    over.width = Math.round(cssW * dpr); over.height = Math.round(cssH * dpr);
    for (const el of [view, over]) { el.style.width = cssW + 'px'; el.style.height = cssH + 'px'; }
    stage.style.width = cssW + 'px'; stage.style.height = cssH + 'px';
    hud.s = over.width / VIEW_W;
  }
  layout();
  window.addEventListener('resize', layout);

  function present(dt, alpha = 1) {
    renderer.draw(game, alpha);
    vctx.imageSmoothingEnabled = false;
    // the buffer carries a one pixel margin: the fraction of a pixel the camera sits at is applied here, at screen resolution
    const z = renderer.zoom || 1, S = intScale * z;
    const w = renderer.cv.width * S, h = renderer.cv.height * S;
    vctx.drawImage(renderer.cv, Math.round((view.width - VIEW_W * S) / 2 - renderer.fracX * S), Math.round((view.height - VIEW_H * S) / 2 - renderer.fracY * S), w, h);
    hud.draw(game, dt);
  }

  // positions before the tick, so frames that fall between two ticks can be drawn in between
  function remember() {
    const p = game.player, c = renderer.cam;
    p.px = p.x; p.py = p.y; c.px = c.x; c.py = c.y;
    for (const e of game.enemies) { e.px = e.x; e.py = e.y; }
    for (const q of game.projectiles) { q.px = q.x; q.py = q.y; }
  }
  function tick() { remember(); input.tick(TICK); game.update(TICK); }

  let last = performance.now(), acc = 0;
  function frame(now) {
    let dt = Math.min(0.1, (now - last) / 1000); last = now;
    // a display that refreshes at the tick rate (or a simple multiple) gets an exact number of updates per frame,
    // so timer noise can never turn into frames with no update followed by frames with two
    let whole = false;
    for (const m of [1, 2, 3]) if (Math.abs(dt - TICK * m) < TICK * 0.18) { dt = TICK * m; whole = true; }
    if (!whole && Math.abs(dt - TICK / 2) < TICK * 0.08) dt = TICK / 2;
    acc += dt;
    let n = 0;
    while (acc >= TICK - 1e-7 && n < 6) { tick(); acc -= TICK; n++; }
    if (n === 6 || acc < 1e-7) acc = 0;
    present(dt, whole && acc === 0 ? 1 : acc / TICK);
    requestAnimationFrame(frame);
  }
  // test hooks: deterministic stepping without the frame clock
  window.__tb = { game, input, renderer, hud, lib: { Enemy, ENEMY_DEFS, Boss, BOSS_DEFS, Prop, ITEMS, RITES, makeItem }, step(k = 1) { for (let i = 0; i < k; i++) tick(); present(TICK * k); } };
  if (!/[?&]manual/.test(location.search)) requestAnimationFrame(frame);
  else present(0);
  document.getElementById('boot').style.display = 'none';
}

boot().catch((e) => { const b = document.getElementById('boot'); b.style.display = 'flex'; b.textContent = 'Could not start: ' + e.message; console.error(e); });
