// The hero drawn from his animation sheets (docs/hero-book.html -> tools/hero/prep.py -> src/gen/hero.js).
// Each state of the player picks an animation and a frame; an animation whose frames are not there yet falls back
// to the stand-in figure in rig.js, so sheets can arrive one at a time. The game still draws what the sheets leave
// out: the scarf's tails, the weapon at the grip marker, the hit flash.
import { HERO } from '../gen/hero.js';
import { art, makeCanvas } from './art.js';
import { drawWeapon, drawShield, drawScarfTails } from './rig.js';
import { MOVE } from '../game/tuning.js';
import { clamp } from '../core/util.js';

const TAU = Math.PI * 2;
const SIZE = 64;
const total = (d) => d.ticks.reduce((a, b) => a + b, 0);

// Frame for a tick count since the animation began.
function frameAt(d, tick) {
  const T = d.ticks, all = total(d);
  if (d.loop) {
    let pre = 0; for (let i = 0; i < (d.loopFrom || 1) - 1; i++) pre += T[i];
    if (tick >= pre) tick = pre + ((tick - pre) % (all - pre));
  }
  let acc = 0;
  for (let i = 0; i < T.length; i++) { acc += T[i]; if (tick < acc) return i; }
  return T.length - 1;
}

// An attack sheet drawn for one weapon serves all that share it: the frames before the contact drawing are spread
// over the weapon's wind-up and the rest over its follow-through, so the blow lands on the weapon's own hit tick.
function attackTick(d, m, t) {
  const c = (d.contact || 1) - 1;
  let pre = 0; for (let i = 0; i < c; i++) pre += d.ticks[i];
  const post = total(d) - pre, h0 = m.hit[0];
  if (t < h0) return h0 > 0 ? (t / h0) * pre : pre;
  return pre + ((t - h0) / Math.max(0.01, m.t - h0)) * post;
}

const ready = (n) => !!(HERO[n] && art('hero/' + n));
export const heroDrawn = () => Object.keys(HERO).length > 0;

function attackAnim(p, a) {
  const m = a.move, def = a.item.def;
  if (def.hold === 'sabre') return p.onGround ? ['cut1', 'cut2', 'finisher'][a.idx] || 'cut1' : ['aircut1', 'aircut2', 'aircut1'][a.idx] || 'aircut1';
  if (m.anim === 'thrust') return 'thrust';
  if (m.anim === 'whip') return 'whip';
  if (m.anim === 'shoot') return def.hold === 'bow' ? 'bow' : 'throw';
  if (m.heavy) return 'heavy';
  return a.idx % 2 ? 'swing2' : 'swing1';
}

// { name, i } for the player's state this frame, or null to draw the stand-in figure.
export function heroAnim(p) {
  if (!heroDrawn()) return null;
  const a = p.atk;
  let name, tick = 0, i = -1;
  if (p.dead) {
    // thrown while he is in the air, down once he lands, whatever the slow motion does to the clock
    name = 'death';
    const d = HERO.death;
    if (d) { const air = d.ticks[0] + d.ticks[1] + d.ticks[2]; tick = (p.downT || 0) > 0 ? air + p.downT * 60 : Math.min(p.deadT * 60, air - 1); }
  }
  else if (p.state === 'roll') { name = 'roll'; tick = (p.stateT / MOVE.rollTime) * (HERO.roll ? total(HERO.roll) : 1); }
  else if (p.state === 'climb') { name = 'climb'; if (HERO.climb) i = Math.floor((((p.runPhase % TAU) + TAU) % TAU) / TAU * HERO.climb.n) % HERO.climb.n; }
  else if (p.state === 'stun') { name = 'land'; tick = Math.min(p.stateT * 60, (HERO.land ? total(HERO.land) : 1) * 0.5); /* held in the crouch of a hard landing */ }
  else if (p.state === 'ledge') { name = 'mantle'; tick = (p.stateT / MOVE.mantleTime) * (HERO.mantle ? total(HERO.mantle) : 1); }
  else if (p.state === 'slam') { if (p.slamT > 0) { name = 'plungeWind'; tick = (0.1 - p.slamT) * 60; } else { name = 'plunge'; tick = p.stateT * 60; } }
  else if (p.state === 'heal') { name = 'drink'; tick = (p.stateT / 0.67) * (HERO.drink ? total(HERO.drink) : 1); /* the kit's 0.67 s drink */ }
  else if (p.state === 'guard') { name = 'guard'; tick = p.stateT * 60; }
  else if (p.state === 'attack' && a) { name = attackAnim(p, a); if (HERO[name]) tick = attackTick(HERO[name], a.move, a.t); }
  else if (p.hurtT > 0) { name = 'hurt'; tick = (0.28 - p.hurtT) * 60; }
  else if (p.castT > 0) { name = p.castKind === 'firepot' || p.castKind === 'rimeflask' ? 'throw' : 'cast'; tick = ((0.3 - p.castT) / 0.3) * (HERO[name] ? total(HERO[name]) : 1); }
  else if (!p.onGround) {
    if (p.djT < 0.3 && ready('double')) { name = 'double'; tick = p.djT * 60; }
    else if (p.vy < -120) { name = 'jump'; tick = p.jumpT * 60; }
    else if (p.vy <= 120) { name = 'apex'; tick = ((p.vy + 120) / 240) * (HERO.apex ? total(HERO.apex) : 1); }
    else { name = 'fall'; tick = p.animT * 60; }
  }
  else if (p.plungeT < 0.3 && Math.abs(p.vx) < 24) { name = 'plungeLand'; tick = p.plungeT * 60; }
  else if (ready('turn') && p.turnT * 60 < total(HERO.turn)) { name = 'turn'; tick = p.turnT * 60; }
  else if (Math.abs(p.vx) > 24) { name = 'run'; if (HERO.run) i = Math.floor((((p.runPhase % TAU) + TAU) % TAU) / TAU * HERO.run.n) % HERO.run.n; }
  else if (ready('brake') && p.brakeT * 60 < total(HERO.brake)) { name = 'brake'; tick = p.brakeT * 60; }
  else if (p.landT > 0 && p.landK > 0) { name = 'land'; tick = (1 - p.landT / p.landK) * (HERO.land ? total(HERO.land) : 1); }
  else { name = 'idle'; tick = p.animT * 60; }
  if (!ready(name)) return null;
  const d = HERO[name];
  if (i < 0) i = frameAt(d, Math.max(0, tick));
  return { name, i: clamp(i, 0, d.n - 1) };
}

// A flat copy of each strip in the flash colour (white for a parry, red for a hit taken).
const white = new Map();
function whiteOf(name, img, color = '#ffffff') {
  let c = white.get(name + color);
  if (!c) {
    c = makeCanvas(img.width, img.height); const x = c.getContext('2d');
    x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, img.width, img.height);
    white.set(name + color, c);
  }
  return c;
}

// Draw the player from his sheets. Returns false when the stand-in figure should be drawn instead.
export function drawHero(ctx, p, f) {
  const A = heroAnim(p);
  if (!A) return false;
  const d = HERO[A.name], img = art('hero/' + A.name), sx = A.i * SIZE;
  const L = f.look, out = L.outline;
  ctx.save();
  ctx.translate(Math.round(f.x), Math.round(f.y));
  if (f.alpha !== undefined && f.alpha < 1) ctx.globalAlpha *= f.alpha;
  ctx.scale(f.facing, 1);
  const nk = d.neck && d.neck[A.i];
  if (nk && L.scarf) {
    const drift = clamp(-(f.vx || 0) * f.facing / 200, -1, 1), rise = clamp((f.vy || 0) / 500, -1, 1);
    drawScarfTails(ctx, nk[0], nk[1] - 1, f.t || 0, drift, rise, L.scarf, out);
  }
  ctx.drawImage(img, sx, 0, SIZE, SIZE, -d.ax, -d.ay, SIZE, SIZE);
  if (f.flash > 0) {
    const a = ctx.globalAlpha; ctx.globalAlpha = a * Math.min(1, f.flash);
    ctx.drawImage(whiteOf(A.name, img, f.flashColor), sx, 0, SIZE, SIZE, -d.ax, -d.ay, SIZE, SIZE);
    ctx.globalAlpha = a;
  }
  // the weapon goes where the marker was
  const g = d.grip && d.grip[A.i];
  if (g) {
    const [gx, gy, ang] = g;
    if (A.name === 'guard') drawShield(ctx, gx, gy, { outline: out, color: f.shieldColor, trim: L.trim, flash: f.shieldFlash });
    else {
      const a = p.atk;
      let kind = a ? a.item.def.hold : f.weapon;
      if (!a && p.castT > 0) kind = p.castKind === 'firepot' ? 'pot' : p.castKind === 'rimeflask' ? 'flask' : null;
      if (kind === 'bow') {
        // the bar is the stave: whichever way it was found, aim across it, forward
        const up = Math.sin(ang) > 0 ? ang - Math.PI : ang;
        drawWeapon(ctx, 'bow', gx, gy, up + Math.PI / 2, { outline: out, draw: A.i === 1 ? 1 : 0 });
      }
      else if (kind) drawWeapon(ctx, kind, gx, gy, ang, { outline: out, hot: f.hot });
    }
  }
  ctx.restore();
  return true;
}
