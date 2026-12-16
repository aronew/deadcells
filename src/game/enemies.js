// The citadel's residents. Every attack is Prepare -> Release -> Recover: a readable wind-up
// (yellow glint = can be parried, red = must be dodged), a short active window, and a recovery
// that is the player's opening.
//
// Every mob runs the shared brain of the roguevania level kit (reference/enemy-ai.md, decoded from a
// shipped game): threat builds while it sees you, patrols pace a platform end to end with a turn
// delay, skills are tried in a fixed order, the hit area is captured when the wind-up starts, the
// "!" shows 0.32 s before release, damage during a wind-up builds breach, and same-type neighbours
// stagger their attacks.
import { clamp, lerp, approach, rnd, TAU } from '../core/util.js';
import { T, isSolidTile, SPIKE, F_LIQUID } from '../world/tiles.js';
import { moveBody, lineOfSight, groundBelow, boxHitsSolid } from './physics.js';
import { hurtPlayer, newStatus, tickStatus, hitEnemy, blast, applyStatus } from './combat.js';
import { hasAffix } from './items.js';
import { SCALE, BREACH } from './scaling.js';
import { diffStep } from '../world/world.js';
import { LOOKS, basePose, poseIdle, poseRun, poseAir, poseHurt, poseStunned, poseSwing, poseCast, poseThrow, figureBox, renderFigure, renderCreature, biomeLook, CREATURES, DARKEN_AT } from '../render/rig.js';
import { mobLook, bodyLuma, keyFactor, wallShift } from '../render/mobtone.js';
import { makeSprite, blitSprite, blitAccents, blitOutline, silhouette, sideFill, packHex } from '../render/pixel.js';
import { bossBody } from '../render/bossrig.js';
import { dropResonance, dropFood, dropBlueprint } from './entities.js';
// a hit tints the sprite at most 60% (the rest of its own shading shows through) and keeps its dark outline,
// so the pose still reads in the white frames
const FLASH_TINT = 0.6;
// the white of a blow, frame by frame: small mobs, large sprites (1.5x the hero's height and up), bosses
const HIT_CURVE = { mob: [0.85, 0.5, 0.25], large: [0.5, 0.5, 0.25], boss: [0.7, 0.5, 0.25] };
const HIT_OUTLINE = packHex('#0a0a12', 235);
// an elite's one line round it (drawEliteLine pulses it 70-100% at 1 Hz); on a mob dressed in red the line is two
// tones, dark inside and red outside, so it stands apart from the red of the body
const ELITE_LINE = packHex('#ff3a3a'), ELITE_LINE_RED = [packHex('#2a0606'), packHex('#ff3a3a')];
const redCache = new Map();
function redLook(hex) {
  if (!hex) return false;
  let v = redCache.get(hex);
  if (v === undefined) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const d = mx - mn, h = d === 0 ? 0 : mx === r ? ((((g - b) / d) % 6) + 6) % 6 * 60 : mx === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
    v = mx === r && d / Math.max(1, mx) > 0.35 && (h <= 22 || h >= 335);
    redCache.set(hex, v);
  }
  return v;
}
// how far each hat stands over the head's top (figure units): the health bar and the cel bands go by drawH
const HAT_UP = { mitre: 10.5, candle: 9, cowl: 4.5, bellhelm: 7, spike: 2.5, helm: 1.5, hood: 0.5 };
// elites keep at least this far apart (centre to centre, px): a soft push, so two never stand in one another
const ELITE_GAP = 24, ELITE_PUSH = 70;

// enemy life and damage follow the kit's tier curves (scaling.js)
export const hpScale = SCALE.mobLife, dmgScale = SCALE.mobDamage;

// The kit's shared-brain numbers (seconds, and cells turned into pixels).
export const AI = {
  detectAhead: 15 * T, detectBehind: 7 * T,     // sight along the floor
  bandUp: 2 * T + 4, bandDown: T + 4,            // the rows a walker watches: 2 above to 1 below
  threatPerSec: 3, threatCap: 25,                // while the hero is seen
  touchThreat: 15, touchThreatCap: 50,
  threatGrace: 1.7, threatDecay: 16,             // decay starts 1.7 s after the last rise
  acquire: 1.0,                                  // about 0.33 s of being seen
  unreachableMul: 0.4,                           // a target on another row builds threat slower
  attackDistance: 15 * T,                        // beyond this the target is dropped
  turnDelay: 0.28,                               // the backstab window
  globalCooldown: 1.0,                           // per mob, after any attack
  telegraph: 0.32,                               // the "!" before release
  superTail: 0.52, superAfter: 0.2,              // no flinch at the end of a wind-up and just after
  staggerRadius: 25 * T, staggerFactor: 0.6,     // same-type pack stagger
  breachAt: BREACH.at, breachStun: BREACH.stun, breachDecay: BREACH.decay, eliteBreachMul: BREACH.elite,
  microStunMax: 0.1,                             // a flinch blocks starting attacks only
  contactPushEvery: 0.3, contactStun: 0.1,
  enrageAt: 0.55, enrageSelfStun: 1, enrageStunOthers: 0.35,
  eliteTeleRange: 40 * T, eliteTeleCharge: 0.5, eliteTeleBehind: 3 * T,
};

// Lob something on an arc from (sx,sy) so that it lands on (tx,ty).
export function lobVelocity(sx, sy, tx, ty, grav, tMin = 0.55, tMax = 1.15) {
  const tf = clamp(Math.hypot(tx - sx, ty - sy) / 250, tMin, tMax);
  return { vx: (tx - sx) / tf, vy: (ty - sy) / tf - 0.5 * grav * tf };
}

export function spawnShock(e, g, dmg, speed = 235) {
  for (const d of [-1, 1]) g.shoot({ kind: 'shock', owner: 'enemy', x: e.x + d * (e.w / 2 + 4), y: e.y - 1, vx: d * speed, vy: 0, dmg, life: 1.7, r: 7, unblockable: true, attacker: e, kb: 200, lift: 240 });
  g.fx.dust(e.x, e.y, 12); g.fx.addShake(6); g.audio.play('slam');
}

// ------------------------------------------------------------------ attack data
export const ELITE_LIFE = 420;   // [m]
const ELITE_QUAKE = { id: 'quake', range: 120, vrange: 28, windup: 0.8, active: 0.1, recover: 0.75, cd: 6.5, w: 0.8, tele: 'r', dmg: 15, reach: 34, a0: -3.0, a1: 1.5, heavy: true,
  release: (e, g) => spawnShock(e, g, 14 * e.dmgMul) };

function fireBolt(e, g, A) {
  const a = A.aim ?? 0, hand = { x: e.x + e.facing * 10, y: e.y - e.h * 0.62 };
  g.shoot({ kind: 'bolt', owner: 'enemy', x: hand.x, y: hand.y, vx: Math.cos(a) * 340, vy: Math.sin(a) * 340, gravity: 40, dmg: 12 * e.dmgMul, life: 1.6, attacker: e });
  g.audio.play('bow', 0.6, 0.85);
}
// The aim is fixed where the hero stood when the wind-up began: stepping out of the line is the answer.
function aimTick(e, g, dt, phase, A) {
  if (phase !== 'windup' || A.aim !== undefined) return;
  A.aim = Math.atan2((A.ty - g.player.h * 0.55) - (e.y - e.h * 0.62), A.tx - e.x);
}

export const ENEMY_DEFS = {
  husk: {
    name: 'Drowned Husk', look: 'husk', brain: 'walker', w: 14, h: 32, hp: 120, speed: 58, poise: 22, brass: 5, weapon: 'hook', turn: 0.3, blood: '#8fe0c0',
    attacks: [
      { id: 'swipe', range: 34, windup: 0.52, active: 0.12, recover: 0.6, cd: 1.3, tele: 'y', dmg: 10, reach: 30, a0: -2.4, a1: 1.0, lunge: 120 },
      { id: 'flail', range: 30, windup: 0.3, active: 0.1, recover: 0.75, cd: 3.4, w: 0.5, tele: 'y', dmg: 7, reach: 28, a0: 1.2, a1: -1.6, lunge: 60, next: 'flail2' },
      { id: 'flail2', chainOnly: true, windup: 0.26, active: 0.1, recover: 0.8, tele: 'y', dmg: 8, reach: 30, a0: -2.2, a1: 1.2, lunge: 110 },
    ],
  },
  lunger: {
    name: 'Gaffer', look: 'lunger', brain: 'walker', w: 13, h: 34, hp: 110, speed: 84, poise: 34, brass: 7, weapon: 'pike', turn: 0.75, keep: 70, blood: '#e0705a',
    attacks: [
      { id: 'lunge', range: 170, min: 48, vrange: 26, windup: 0.6, active: 0.32, recover: 0.85, cd: 2.2, tele: 'y', dmg: 15, reach: 30, anim: 'thrust', dash: 460, up: 30, kb: 240, slash: false,
        tick: (e, g, dt, ph) => { if (ph === 'active' && Math.random() < 0.7) g.fx.part({ x: e.x - e.facing * 8, y: e.y - rnd(4, 24), vx: -e.facing * 40, vy: 0, life: 0.2, max: 0.2, size: 2, color: '#ffb0a0', gravity: 0, drag: 2, shrink: true }); if (ph === 'active' && e.hitWall) e.atk.t = 99; },
        end: (e) => { e.vx *= 0.2; } },
      { id: 'jab', range: 44, windup: 0.36, active: 0.1, recover: 0.5, cd: 1.5, tele: 'y', dmg: 8, reach: 40, anim: 'thrust', lunge: 60, up: 30, slash: false },
    ],
  },
  archer: {
    name: 'Rook-keeper', look: 'archer', brain: 'ranged', w: 13, h: 33, hp: 90, speed: 64, poise: 15, brass: 6, offhand: 'bow', turn: 0.35, vsight: 150, tooClose: 84, far: 290, blood: '#c9a0ff',
    attacks: [{ id: 'shoot', range: 310, vrange: 150, windup: 0.85, active: 0.05, recover: 0.5, cd: 2.5, tele: 'y', anim: 'shoot', bow: true, twoHand: true, aimLine: true, sound: null, tick: aimTick, release: fireBolt }],
  },
  warden: {
    name: 'Bulwark', look: 'warden', brain: 'walker', w: 17, h: 37, hp: 200, speed: 42, poise: 85, guard: 100, brass: 11, weapon: 'mace', shield: 'tower', turn: 0.45, kbResist: 0.5, blood: '#d8b45a',
    attacks: [
      { id: 'bash', range: 34, windup: 0.42, active: 0.12, recover: 0.7, cd: 2.0, tele: 'y', dmg: 10, reach: 26, anim: 'thrust', lunge: 190, kb: 300, slash: false, up: 34 },
      { id: 'crush', range: 46, windup: 0.75, active: 0.14, recover: 0.95, cd: 2.6, tele: 'y', dmg: 15, reach: 40, a0: -2.9, a1: 1.3, heavy: true, lunge: 70 },
    ],
  },
  tallow: {
    name: 'Tallowman', look: 'tallow', brain: 'ranged', w: 17, h: 34, hp: 100, speed: 46, poise: 30, brass: 8, weapon: 'pot', turn: 0.5, vsight: 160, tooClose: 70, far: 230, blood: '#f4e8c0',
    attacks: [{ id: 'lob', range: 250, vrange: 170, windup: 0.62, active: 0.05, recover: 0.7, cd: 2.7, tele: 'r', anim: 'throw', sound: 'throw',
      release: (e, g, A) => { const sx = e.x + e.facing * 8, sy = e.y - e.h * 0.9, v = lobVelocity(sx, sy, A.tx, A.ty - 4, 720);
        g.shoot({ kind: 'firepot', owner: 'enemy', x: sx, y: sy, vx: v.vx, vy: v.vy, gravity: 720, dmg: 15 * e.dmgMul, life: 3, explode: 'enemyfire', arc: true, attacker: e, r: 5 }); } }],
    onDeath: (e, g) => { g.addZone({ type: 'fire', owner: 'enemy', x: e.x, y: e.y, w: 50, life: 2.6, dmg: 4 * e.dmgMul }); g.fx.burst(e.x, e.y - 16, 16, { color: '#ffb060', speed: 140, life: 0.5, glow: true }); },
  },
  chanter: {
    name: 'Cantor', look: 'chanter', brain: 'ranged', w: 13, h: 36, hp: 110, speed: 40, poise: 20, brass: 10, weapon: 'censer', turn: 0.2, vsight: 170, tooClose: 60, far: 260, blink: true, blood: '#c08aff',
    attacks: [
      { id: 'sigil', range: 280, vrange: 170, windup: 0.6, active: 0.05, recover: 0.6, cd: 3.0, tele: 'r', anim: 'cast', sound: 'cast',
        release: (e, g, A) => { const n = e.elite ? 3 : 1;
          for (let i = 0; i < n; i++) g.addZone({ type: 'sigil', x: A.tx + (i - (n - 1) / 2) * 52, y: g.groundAt(A.tx, A.ty - 8), r: 20, h: 96, delay: 0.85 + i * 0.12, life: 2, dmg: 12 * e.dmgMul, attacker: e, color: '#c08aff' }); } },
      { id: 'wisps', range: 300, vrange: 170, windup: 0.7, active: 0.05, recover: 0.5, cd: 5.5, w: 0.7, tele: 'y', anim: 'cast', sound: 'cast',
        release: (e, g) => { for (const d of [-0.5, 0.5]) g.shoot({ kind: 'wisp', owner: 'enemy', x: e.x, y: e.y - e.h - 4, vx: e.facing * 70, vy: -90 * (d + 1), homing: 2.0, accel: 60, maxSpeed: 150, dmg: 8 * e.dmgMul, life: 4, attacker: e }); } },
    ],
  },
  thrall: {
    name: 'Kiln Thrall', look: 'thrall', brain: 'walker', w: 24, h: 46, hp: 300, speed: 36, poise: 170, superArmor: true, brass: 22, weapon: null, turn: 1.0, kbResist: 0.15, blood: '#ffb060', res: 0.5,
    attacks: [
      { id: 'slam', range: 60, windup: 0.95, active: 0.12, recover: 1.0, cd: 2.6, tele: 'r', dmg: 20, reach: 46, a0: -3.0, a1: 1.5, heavy: true, twoHand: true, release: (e, g) => spawnShock(e, g, 12 * e.dmgMul) },
      { id: 'vent', range: 120, min: 24, windup: 0.7, active: 0.5, recover: 0.8, cd: 4.2, tele: 'r', anim: 'cast', sound: 'vent', dmg: 0,
        release: (e, g) => { g.addZone({ type: 'fire', owner: 'enemy', x: e.x + e.facing * 62, y: e.y, w: 104, life: 2.4, dmg: 6 * e.dmgMul }); g.fx.burst(e.x + e.facing * 14, e.y - 26, 26, { color: '#ffb060', speed: 320, dir: e.facing > 0 ? 0.15 : Math.PI - 0.15, spread: 0.5, life: 0.4, glow: true, gravity: 200 });
          const p = g.player; if (Math.abs(p.x - (e.x + e.facing * 60)) < 60 && Math.abs(p.y - e.y) < 40) hurtPlayer(g, { dmg: 12 * e.dmgMul, x: e.x, attacker: e, unblockable: true, status: { burn: 1 } }); } },
    ],
  },
  gloomwing: {
    name: 'Gloomwing', brain: 'flyer', w: 14, h: 12, hp: 40, speed: 120, poise: 5, brass: 4, flying: true, vsight: 200, allSeeing: true, noBack: true, blood: '#8a70b0',
    attacks: [{ id: 'swoop', range: 150, vrange: 150, windup: 0.44, active: 0.42, recover: 0.55, cd: 2.2, tele: 'y', dmg: 10, sound: 'screech',
      tick: (e, g, dt, ph, A) => {
        const p = g.player;
        if (ph === 'windup') { e.vx = approach(e.vx, 0, 600 * dt); e.vy = approach(e.vy, -30, 600 * dt); if (!A.dir) { const dx = A.tx - e.x, dy = A.ty - p.h * 0.5 - (e.y - 6), d = Math.hypot(dx, dy) || 1; A.dir = [dx / d, dy / d]; } }
        else if (ph === 'active') {
          e.vx = A.dir[0] * 340; e.vy = A.dir[1] * 340;
          if (!A.hit && Math.abs(p.x - e.x) < 14 && e.y - 6 > p.y - p.h - 6 && e.y - 6 < p.y + 6) { const r = hurtPlayer(g, { dmg: A.a.dmg * e.dmgMul, dir: Math.sign(A.dir[0]) || 1, x: e.x, attacker: e, kb: 150 }); if (r && r !== 'dodge') A.hit = true; if (r === 'parry') e.atk = null; }
          if (e.hitWall || e.hitCeil || e.onGround) A.t = A.a.windup + A.a.active;
        } else { e.vx = approach(e.vx, 0, 500 * dt); e.vy = approach(e.vy, -70, 500 * dt); }
      } }],
  },
  skitter: {
    name: 'Skitterling', brain: 'walker', w: 12, h: 9, hp: 30, speed: 118, poise: 4, brass: 2, drops: true, turn: 0.28, keep: 30, noBack: true, blood: '#b0e890', res: 0.06,
    attacks: [{ id: 'hop', range: 78, vrange: 40, windup: 0.26, active: 0.1, recover: 0.45, cd: 1.3, tele: 'none', dmg: 6, sound: 'hop',
      release: (e, g, A) => { e.vx = e.facing * 215; e.vy = -235; e.onGround = false; A.hold = true; },
      tick: (e, g, dt, ph, A) => {
        if (ph !== 'hold' && ph !== 'active') return;
        const p = g.player;
        if (!A.hit && Math.abs(p.x - e.x) < 12 && e.y > p.y - p.h && e.y - e.h < p.y) { const r = hurtPlayer(g, { dmg: A.a.dmg * e.dmgMul, dir: e.facing, x: e.x, attacker: e, kb: 110, lift: 80 }); if (r && r !== 'dodge') A.hit = true; if (r === 'parry') { e.atk = null; return; } }
        if (ph === 'hold' && e.onGround && A.t > A.a.windup + 0.12) { A.hold = false; A.t = A.a.windup + A.a.active; }
      } }],
  },
  spitter: {
    name: 'Brine Polyp', brain: 'ceiling', w: 16, h: 22, hp: 70, speed: 0, poise: 999, brass: 5, flying: true, rooted: true, vsight: 260, allSeeing: true, noBack: true, blood: '#9dff6a',
    attacks: [{ id: 'spit', range: 270, vrange: 280, windup: 0.6, active: 0.05, recover: 0.5, cd: 2.5, tele: 'r', sound: 'spit',
      release: (e, g, A) => { const sx = e.x, sy = e.y - 2, v = lobVelocity(sx, sy, A.tx, A.ty - 6, 620, 0.5, 1.0);
        g.shoot({ kind: 'glob', owner: 'enemy', x: sx, y: sy, vx: v.vx, vy: v.vy, gravity: 620, dmg: 10 * e.dmgMul, life: 3, explode: 'glob', arc: true, attacker: e, r: 4 }); } }],
    init: (e, s, g) => {
      // hang from the ceiling above the marker
      const L = g.level; let cy = Math.floor((s.y - 4) / T);
      while (cy > 0 && !isSolidTile(L.tile(Math.floor(s.x / T), cy))) cy--;
      e.anchorY = (cy + 1) * T; e.y = e.anchorY + 26; e.home.y = e.y; e.facing = 1;
    },
  },
};
for (const id in ENEMY_DEFS) ENEMY_DEFS[id].id = id;

// ------------------------------------------------------------------ brains
// The kit's loop: threat and target are updated in Enemy.sense(), a pending turn blocks everything
// else, then the brain moves and tries its skills in their listed order.
function tryAttack(e, adx, dy) {
  if (e.gcd > 0 || e.microT > 0 || e.g.player.dead) return false;
  const a = e.pickAttack(adx, dy);
  if (!a) return false;
  e.startAttack(a);
  return true;
}

function brainWalker(e, g, dt) {
  const p = g.player, def = e.def;
  const dx = p.x - e.x, dy = p.y - e.y, adx = Math.abs(dx);
  e.want = 0;
  if (e.atk) { e.runAttack(dt); return; }
  if (!e.aggro) { e.patrol(dt); return; }
  const want = Math.sign(dx) || e.facing;
  // a skill that needs facing pays the turn delay first
  if (want !== e.facing) { e.turnTo(want); return; }
  if (e.onGround && tryAttack(e, adx, dy)) return;
  // chase on its own platform only, within 2 rows; there is no path-finder
  const keep = def.keep ?? 22;
  let dir = 0;
  if (Math.abs(dy) <= AI.bandUp + 12) { if (adx > keep + 6) dir = want; else if (adx < keep - 14) dir = -want; }
  if (dir && !e.canStep(dir)) dir = 0;
  e.want = dir * def.speed * (e.enraged ? 1.25 : 1) * (e.st.frost > 0 ? 0.6 : 1);
}

function brainRanged(e, g, dt) {
  const p = g.player, def = e.def;
  const dx = p.x - e.x, dy = p.y - e.y, adx = Math.abs(dx);
  e.want = 0;
  if (e.atk) { e.runAttack(dt); return; }
  if (!e.aggro) { e.patrol(dt); return; }
  const want = Math.sign(dx) || e.facing;
  if (want !== e.facing) { e.turnTo(want); return; }
  const los = e.hasLos();
  if (def.blink) {
    e.blinkCd = (e.blinkCd || 0) - dt;
    if (adx < 66 && Math.abs(dy) < 50 && e.blinkCd <= 0) { e.blinkAway(); return; }
  }
  if (los && e.onGround && tryAttack(e, adx, dy)) return;
  // hold, or back off when the hero is close
  let dir = 0;
  if (adx < def.tooClose && Math.abs(dy) < 60) dir = -want; else if ((adx > def.far || !los) && Math.abs(dy) < 60) dir = want;
  if (dir && !e.canStep(dir)) dir = 0;
  e.want = dir * def.speed * (e.st.frost > 0 ? 0.6 : 1);
}

function brainFlyer(e, g, dt) {
  const p = g.player, def = e.def;
  const dx = p.x - e.x, dy = (p.y - p.h * 0.5) - (e.y - 6), adx = Math.abs(dx);
  if (e.atk) { e.runAttack(dt); return; }
  if (!e.aggro) {
    // hovering until it wakes
    e.vx = approach(e.vx, 0, 200 * dt); e.vy = approach(e.vy, Math.sin(e.t * 2.2) * 12 + (e.home.y - e.y) * 0.8, 200 * dt);
    return;
  }
  e.facing = Math.sign(dx) || e.facing;
  const side = e.side || (e.side = Math.random() < 0.5 ? -1 : 1);
  if (Math.random() < dt * 0.25) e.side = -e.side;
  const tx = p.x + side * 66 + Math.sin(e.t * 1.7) * 14, ty = p.y - p.h - 26 + Math.sin(e.t * 2.6) * 10;
  const sp = def.speed * (e.st.frost > 0 ? 0.6 : 1);
  e.vx = approach(e.vx, clamp((tx - e.x) * 3, -sp, sp), 420 * dt);
  e.vy = approach(e.vy, clamp((ty - e.y + 6) * 3, -sp, sp), 420 * dt);
  if (e.hasLos()) tryAttack(e, Math.hypot(dx, dy), 0);
}

function brainCeiling(e, g, dt) {
  const p = g.player;
  const dx = p.x - e.x, dy = p.y - e.y, adx = Math.abs(dx);
  e.aim = clamp(dx / 120, -1, 1);
  if (e.atk) { e.runAttack(dt); return; }
  if (!e.aggro) return;
  if (dy > 10 && e.hasLos()) tryAttack(e, adx, dy);
}

const BRAINS = { walker: brainWalker, ranged: brainRanged, flyer: brainFlyer, ceiling: brainCeiling };

// ------------------------------------------------------------------ the enemy
// Base numbers follow the kit's archetypes at tier 1 (reference/enemies.md): life 100-150 for most,
// 30-40 for flyers and swarmers, 200-300 for shielders and brutes; strongest hits 10-15 (20 for a
// brute). All growth after that comes from tiers (scaling.js).
export class Enemy {
  constructor(g, type, s, defs = ENEMY_DEFS) {
    const def = defs[type];
    this.g = g; this.type = type; this.def = def;
    this.elite = !!s.elite; this.guardian = s.guardian || null;
    // loot (world/loot.js); enemies born later (summons, splits) carry nothing
    this.gold = s.gold || 0; this.currency = s.currency || 0; this.carry = s.carry || []; this.blueprint = s.blueprint || null;
    this.gems = s.gems || null; this.lootLevel = s.lootLevel || 0;
    this.tier = Math.max(1, s.tier || g.run.tier);
    this.scale = this.elite ? 1.26 : 1;
    this.w = def.w * this.scale; this.h = def.h * this.scale;
    this.x = s.x; this.y = s.y; this.vx = 0; this.vy = 0; this.onGround = false; this.hitWall = 0;
    // [m] an elite has +420 base life and one more tier (given at placement); at high difficulty elites
    // and bosses carry extra life on top (world.js)
    const d = g.run ? g.run.difficulty || 0 : 0;
    const extra = def.boss ? diffStep('bossLife', d) : this.elite ? diffStep('eliteLife', d) : 0;
    this.maxHp = Math.round((def.hp + (this.elite ? ELITE_LIFE : 0)) * hpScale(this.tier) * (1 + extra));
    this.hp = this.maxHp;
    this.dmgMul = dmgScale(this.tier);
    this.facing = Math.random() < 0.5 ? -1 : 1;
    this.st = newStatus();
    this.aggro = false; this.alertT = 0; this.bored = 0;
    this.poise = 0; this.guard = 0; this.guardFlash = 0; this.stun = 0; this.staggerT = 0;
    this.flash = 0; this.invuln = 0; this.lastHit = -9;
    this.cds = {}; this.gcd = rnd(0.2, 0.7);
    this.threat = 0; this.sinceThreat = 99; this.breach = 0; this.turnT = 0; this.turnDir = 0;
    this.microT = 0; this.recentHits = 0; this.lastFlinch = -9; this.contactT = 0;
    this.raged = false; this.teleT = 0; this.teleCd = 0;
    this.atk = null; this.t = rnd(0, 10); this.runPhase = rnd(0, 6); this.want = 0;
    this.home = { x: s.x, y: s.y }; this.patrolDir = 0; this.patrolT = rnd(0.5, 3);
    this.dead = false; this.deadT = 0; this.active = false; this.dotAcc = 0; this.room = s.room;
    this.attacks = def.attacks || [];
    if (this.elite) {
      // knock-back resistance of at least 0.75 (kit): at most a quarter of the push lands
      this.def = { ...def, poise: def.poise * 2.4, kbResist: Math.min(0.25, def.kbResist ?? 1), name: 'Elite ' + def.name };
      if (def.brain === 'walker' || def.brain === 'ranged') this.attacks = [...this.attacks, ELITE_QUAKE];
    }
    if (def.init) def.init(this, s, g);
  }

  // ---- reactions used by the combat rules
  // Aggro. Sight and damage feed threat; at 1.0 the hero becomes the target.
  notice(force = false, quiet = false) {
    if (this.aggro || this.dead) return;
    this.aggro = true; this.alertShow = 0.7; this.bored = 0;
    this.threat = Math.max(this.threat, AI.acquire); this.sinceThreat = 0;
    if (!quiet) this.g.audio.play('alert', 0.5);
  }
  addThreat(n, cap = AI.threatCap) {
    if (this.dead) return;
    if (this.threat < cap) this.threat = Math.min(Math.max(cap, this.threat), this.threat + n);
    this.sinceThreat = 0;
    if (!this.aggro && this.threat >= AI.acquire) this.notice();
  }
  // A stun, breach or lost target resets the wind-up and starts the skill's full cooldown.
  interrupt() {
    const A = this.atk;
    if (!A) return;
    this.cds[A.a.id] = Math.max(this.cds[A.a.id] || 0, A.a.cd ?? 1.5);
    if (A.a.end) A.a.end(this, this.g);
    this.atk = null;
  }
  stunFor(t) {
    if (this.dead) return;
    if (this.def.boss) t *= 0.55;
    this.stun = Math.max(this.stun, t); this.interrupt(); this.want = 0; this.turnT = 0;
    if (!this.aggro) this.notice(true, true);
  }
  // Flinch. A wind-up is never cancelled by a flinch (only by a stun or a breach); outside one, a hit
  // is a micro-stun of at most 0.1 s, shorter for each hit in a row, that blocks starting attacks.
  stagger(t, heavy) {
    if (this.dead) return;
    if (heavy) { this.stun = Math.max(this.stun, t); this.g.fx.text(this.x, this.y - this.h - 10, 'STAGGERED', { color: '#ffd76a', size: 9, target: this }); this.g.audio.play('break'); this.interrupt(); return; }
    if (this.atk || this.def.superArmor) return;
    const g = this.g;
    this.recentHits = g.time - this.lastFlinch < 1 ? this.recentHits + 1 : 0;
    this.lastFlinch = g.time;
    const d = Math.min(t, AI.microStunMax) / (1 + this.recentHits);
    this.microT = Math.max(this.microT, d); this.staggerT = Math.max(this.staggerT, d);
  }
  windingUp() { return !!this.atk && !this.atk.released; }
  // the last 0.52 s of a wind-up and 0.2 s after release
  superArmour() {
    const A = this.atk;
    if (!A) return false;
    return A.released ? A.t - A.a.windup < AI.superAfter : A.a.windup - A.t <= AI.superTail;
  }
  // Damage taken during a wind-up builds breach; at 100 it interrupts with a 1.4 s stun.
  // [m] breach += damage x (1 + the strike's breach bonus), x 0.08 on elites
  addBreach(dmg, bonus = 0) {
    if (!this.windingUp() || this.def.boss || this.dead) return;
    this.breach += Math.round(dmg) * clamp(1 + bonus, 0, 10) * (this.elite ? AI.eliteBreachMul : 1 - (this.def.breachRes ?? 0));
    if (this.breach < AI.breachAt) return;
    const g = this.g;
    this.breach = 0;
    this.stunFor(AI.breachStun);
    g.fx.slow(BREACH.slow, 0.4); g.fx.addShake(5);
    g.fx.text(this.x, this.y - this.h - 10, 'BREACH!', { color: '#ffb04a', size: 9, target: this });
    g.fx.ring(this.x, this.y - this.h / 2, { r: 34, color: '#ffd76a', life: 0.25, width: 3 });
    g.audio.play('break');
  }
  // Elites enrage once at 55% life: a 1 s self-stun and a shove; afterwards they teleport behind the hero.
  checkEnrage() {
    if (!this.elite || this.raged || this.dead || this.hp <= 0 || this.hp > this.maxHp * AI.enrageAt) return;
    const g = this.g, p = g.player;
    this.raged = true; this.enraged = true;
    this.interrupt(); this.stun = Math.max(this.stun, AI.enrageSelfStun);
    g.fx.ring(this.x, this.y - this.h / 2, { r: 90, color: '#ff5a5a', life: 0.4, width: 4 }); g.fx.addShake(7); g.audio.play('roar', 0.8);
    g.fx.text(this.x, this.y - this.h - 12, 'ENRAGED', { color: '#ff7a6a', size: 9, target: this });
    if (!p.dead && Math.abs(p.x - this.x) < 3.5 * T && Math.abs(p.y - this.y) < 2 * T && p.invuln <= 0) {
      const d = Math.sign(p.x - this.x) || 1;
      p.bx = d * 320; p.vy = -180; p.hurtT = Math.max(p.hurtT, AI.enrageStunOthers);
    }
  }
  blocks(h, dir) {
    return !!this.def.shield && this.stun <= 0 && this.st.frozen <= 0 && this.staggerT <= 0 && dir === -this.facing && !(this.atk && this.atk.t > this.atk.a.windup);
  }
  die(h, item) {
    if (this.dead) return;
    const g = this.g, p = g.player, def = this.def;
    this.dead = true; this.deadT = 0; this.atk = null;
    this.vx = (h.dir || -this.facing) * 150; this.vy = -200;
    g.run.kills++; g.run.noHitKills++;
    p.onKill(this, item, h.src);
    // what it holds was set when the level was built (world/loot.js): its share of the gold budget,
    // resonance, carried items and food, and maybe a blueprint; bosses pay out in onBossDeath. The gold
    // is not dropped as coins: it bursts out with the body as gold flecks that fly to the hero and pay
    // into the purse as they reach him (fx.kill, fx.goldBurst)
    let brass = this.gold;
    if (p.perks.has('scavenger')) brass *= 1.35;
    if (hasAffix(item, 'gilded')) brass *= 1.5;
    brass = Math.round(brass);
    if (this.currency && !def.boss) dropResonance(g, this.x, this.y - this.h / 2, this.currency);
    for (const c of this.carry) {
      if (c.food) dropFood(g, this.x, this.y, c.food);
      else g.dropItem(g.rollItem(c.level, { group: c.item, legendary: c.legendary }), this.x, this.y);
    }
    if (this.blueprint && !def.boss) dropBlueprint(g, this.x, this.y - this.h / 2, this.blueprint);
    // the body holds a capped white for three frames, then bursts into pieces with a shock ring and streaks
    // in the weapon's colour (fx.kill, fx.gib); here blood thrown out to land on the floor, and the pop of
    // the currency coming out (the coins carry the kit's pickup light themselves)
    const col = def.blood || '#9de8d8', my = this.y - this.h / 2;
    this.diedFrame = g.fx.frame;
    g.fx.kill(this, g, this.killTint, brass);
    g.fx.blood(this.x, my, -Math.PI / 2, this.elite || def.boss ? 14 : 8, col, { spread: 2.6, speed: 230 });
    if (brass > 0 || this.currency) {
      g.fx.light(this.x, my, { r: 44, color: '#ffd76a', life: 0.1, a: 0.6 });
      g.fx.coinPop(this.x, my, brass > 0, !!this.currency);
    }
    g.audio.play(this.elite ? 'killBig' : 'kill');
    if (def.onDeath) def.onDeath(this, g);
    if (hasAffix(item, 'shatter')) blast(g, this.x, this.y - this.h / 2, 44, this.maxHp * 0.22, { color: col, src: 'skill', kb: 120, shake: 2 });
    if (p.perks.has('bloodletter') && this.st.bleed > 0) for (const o of g.enemies) if (o !== this && !o.dead && Math.hypot(o.x - this.x, o.y - this.y) < 70) applyStatus(o, { bleed: 2 }, 1 + 0.2 * this.tier);
    if (this.elite) g.onEliteDeath(this);
  }

  // ---- senses
  hasLos() {
    const g = this.g, p = g.player;
    if (g.time - (this.losAt || -1) > 0.15) { this.losAt = g.time; this.los = lineOfSight(g.level, this.x, this.y - this.h * 0.7, p.x, p.y - p.h * 0.6, g.level.blockers); }
    return this.los;
  }
  // The kit's detection: 15 cells ahead, 7 behind, from 2 rows above to 1 below (ranged and flying
  // mobs watch a taller band), with a line of sight; doors block it.
  detects() {
    const p = this.g.player, def = this.def;
    if (p.dead) return false;
    const dx = p.x - this.x, dy = p.y - this.y;
    const ahead = Math.sign(dx) === this.facing || Math.abs(dx) < 8 || def.allSeeing;
    if (Math.abs(dx) > (ahead ? AI.detectAhead : AI.detectBehind)) return false;
    if (def.brain === 'walker') { if (dy < -AI.bandUp || dy > AI.bandDown) return false; }
    else if (Math.abs(dy) > (def.vsight ?? 150)) return false;
    return this.hasLos();
  }
  // Threat: +3/s while seen (x0.4 off its row for walkers), decaying 16/s from 1.7 s after the last
  // rise. The target is dropped at once when the hero dies or is over 15 cells away, and otherwise
  // when threat runs out, about 3.3 s after it was last seen.
  sense(dt) {
    const p = this.g.player;
    if (this.detects()) {
      const off = this.def.brain === 'walker' && Math.abs(p.y - this.y) > T * 1.5;
      this.addThreat(AI.threatPerSec * dt * (off ? AI.unreachableMul : 1));
    } else {
      this.sinceThreat += dt;
      if (this.sinceThreat > AI.threatGrace) this.threat = Math.max(0, this.threat - AI.threatDecay * dt);
    }
    if (this.aggro && (p.dead || this.threat <= 0 || Math.abs(p.x - this.x) > AI.attackDistance)) {
      this.aggro = false; this.threat = 0;
      if (this.windingUp()) this.interrupt();
    }
  }
  // A turn waits the mob's turn delay; nothing else runs while it is pending.
  turnTo(dir) {
    if (dir === this.facing) return;
    if (this.turnT <= 0) { this.turnT = this.def.turn ?? AI.turnDelay; this.turnDir = dir; }
  }
  canStep(dir) {
    const L = this.g.level, x = this.x + dir * (this.w / 2 + 5);
    if (L.solidAtPx(x, this.y - 8)) return false;
    for (const b of L.blockers) if (!b.open && x > b.x0 - 2 && x < b.x1 + 2 && this.y > b.y0 && this.y - 8 < b.y1) return false;
    if (L.tileAtPx(x, this.y - 2) === SPIKE || (L.flagAtPx(x, this.y - 2) & F_LIQUID)) return false;
    if (!groundBelow(L, x, this.y + 1)) {
      if (!this.def.drops || !this.aggro) return false;
      // little things may hop down a short drop when hunting
      for (let d = 1; d <= 5; d++) { const t = L.tileAtPx(x, this.y + d * T); if (t === SPIKE || (L.flagAtPx(x, this.y + d * T - 4) & F_LIQUID)) return false; if (isSolidTile(t)) return true; }
      return false;
    }
    return true;
  }
  // End-to-end pacing: walk to the end of the platform (or the edge of a hazard), turn, walk back.
  patrol(dt) {
    if (this.def.brain !== 'walker' && this.def.brain !== 'ranged') return;
    if (!this.canStep(this.facing)) { this.turnTo(-this.facing); return; }
    this.want = this.facing * this.def.speed * (this.st.frost > 0 ? 0.6 : 1);
  }
  blinkAway() {
    const g = this.g, L = g.level, p = g.player;
    const from = { x: this.x, y: this.y };
    for (let i = 0; i < 12; i++) {
      const dir = i % 2 ? 1 : -1, d = 110 + Math.floor(i / 2) * 26;
      const nx = this.x + dir * d;
      if (Math.abs(nx - p.x) < 90) continue;
      if (boxHitsSolid(L, nx - this.w / 2, this.y - this.h, nx + this.w / 2, this.y, L.blockers) || !groundBelow(L, nx, this.y + 1)) continue;
      if (!lineOfSight(L, this.x, this.y - 12, nx, this.y - 12, L.blockers)) continue;
      this.x = nx; this.blinkCd = 3.6; this.gcd = 0.45;
      g.fx.burst(from.x, from.y - 18, 14, { color: '#c08aff', speed: 90, life: 0.4, gravity: -50, glow: true });
      g.fx.burst(nx, this.y - 18, 14, { color: '#c08aff', speed: 110, life: 0.35, gravity: 0, glow: true });
      g.fx.beam({ x0: from.x, y0: from.y - 18, x1: nx, y1: this.y - 18, color: '#c08aff', width: 4, life: 0.16 });
      g.audio.play('blink', 0.6, 1.3);
      return true;
    }
    this.blinkCd = 1.2;
    return false;
  }

  // ---- attacks
  // No random weighting: skills are tried in their listed order and the first whose area reaches the
  // hero wins. Variety comes from ranges, cooldowns and conditions.
  pickAttack(adx, dy) {
    for (const a of this.attacks) {
      if ((this.cds[a.id] || 0) > 0 || a.chainOnly) continue;
      if (adx > a.range * (this.scale > 1 ? 1.1 : 1) || adx < (a.min || 0) || Math.abs(dy) > (a.vrange ?? 44)) continue;
      if (a.can && !a.can(this, this.g)) continue;
      return a;
    }
    return null;
  }
  startAttack(a) {
    const g = this.g, p = g.player;
    // the area is captured now: facing and the hero's spot stay as they were when the wind-up began
    this.atk = { a, t: 0, hit: false, released: false, hold: false, told: false, tx: p.x, ty: p.y, facing: this.facing };
    this.want = 0;
    if (this.def.boss) this.cds[a.id] = (a.cd ?? 1.5) * (this.enraged ? 0.7 : 1);
    else {
      // same-type neighbours within 25 cells wait, so a pack staggers instead of swinging together
      const lock = (a.windup + (a.cd ?? 1.5)) * AI.staggerFactor;
      for (const o of g.enemies) if (o !== this && !o.dead && o.type === this.type && Math.hypot(o.x - this.x, o.y - this.y) <= AI.staggerRadius) o.cds[a.id] = Math.max(o.cds[a.id] || 0, lock);
    }
    if (a.start) a.start(this, g, this.atk);
  }
  runAttack(dt) {
    const g = this.g, p = g.player, A = this.atk, a = A.a;
    A.t += dt * (this.enraged ? 1.15 : 1) * (this.st.frost > 0 ? 0.7 : 1);
    const w = a.windup, act = a.active ?? 0.12, rec = a.recover ?? 0.5;
    if (A.t < w) {
      if (this.def.boss) { if (A.t < w * (a.track ?? 0.6) && !a.noTurn) this.facing = Math.sign(p.x - this.x) || this.facing; }
      else {
        this.facing = A.facing;
        // a walker knocked off its feet loses the wind-up
        if (!this.onGround && !this.def.flying) { this.interrupt(); return; }
      }
      // the "!" and its sound come 0.32 s before release
      if (!A.told && w - A.t <= AI.telegraph) { A.told = true; if (a.tele !== 'none') g.audio.play(a.tele === 'r' ? 'telegraphRed' : 'telegraph', 0.55); }
      if (a.tick) a.tick(this, g, dt, 'windup', A);
      return;
    }
    if (!A.released) {
      A.released = true;
      if (a.lunge && !(this.st.root > 0)) this.vx = this.facing * a.lunge;
      if (a.sound !== null) g.audio.play(a.sound || (a.heavy ? 'swingHeavy' : 'swing'), 0.65, 0.8);
      if (a.reach && a.slash !== false) g.fx.slash({ follow: this, r: (a.reach + this.w / 2) * 0.95, a0: a.a0 ?? -2.2, a1: a.a1 ?? 1.0, facing: this.facing, color: a.tele === 'r' ? '#ff8a7a' : '#ffe9a8', life: 0.16, oy: -this.h * 0.62, wide: a.heavy ? 1.6 : 1 });
      if (a.release) a.release(this, g, A);
      if (this.atk !== A) return;
    }
    if (A.t < w + act) {
      if (a.dash && !(this.st.root > 0)) this.vx = this.facing * a.dash;
      if (a.reach && !A.hit) this.strike(a, A);
      if (this.atk === A && a.tick) a.tick(this, g, dt, 'active', A);
      return;
    }
    if (A.hold) { if (a.tick) a.tick(this, g, dt, 'hold', A); return; }
    if (a.dash && !A.braked) { A.braked = true; this.vx *= 0.4; }
    if (a.tick) a.tick(this, g, dt, 'recover', A);
    if (this.atk === A && A.t >= w + act + rec) {
      // recovery is over: the skill's cooldown and the 1 s global cooldown start now
      this.atk = null;
      if (this.def.boss) this.gcd = a.gcd ?? 0.4;
      else { this.cds[a.id] = Math.max(this.cds[a.id] || 0, (a.cd ?? 1.5) * (this.enraged ? 0.7 : 1)); this.gcd = a.gcd ?? AI.globalCooldown; }
      if (a.end) a.end(this, g);
      if (a.next) { const n = this.attacks.find((q) => q.id === a.next); if (n) this.startAttack(n); }
    }
  }
  strike(a, A) {
    const g = this.g, p = g.player, f = this.facing;
    const x0 = f > 0 ? this.x - 4 : this.x - this.w / 2 - a.reach, x1 = f > 0 ? this.x + this.w / 2 + a.reach : this.x + 4;
    const y0 = this.y - (a.up ?? this.h + 8), y1 = this.y + 4;
    if (p.dead || x1 < p.x - p.w / 2 || x0 > p.x + p.w / 2 || y1 < p.y - p.h || y0 > p.y) return;
    const res = hurtPlayer(g, { dmg: a.dmg * this.dmgMul, dir: f, x: this.x, attacker: this, unblockable: a.tele === 'r', kb: a.kb ?? 190, lift: a.lift, status: a.status });
    if (res && res !== 'dodge') A.hit = true;
    if (res === 'parry') {
      if (!this.def.boss) this.interrupt();
      else if (this.poise >= this.def.poise) { this.poise = 0; this.stagger(1.8, true); }
    } else if (res === 'block') this.vx = -f * 100;
  }

  // ---- per tick
  update(dt) {
    const g = this.g, L = g.level, def = this.def;
    this.t += dt;
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 7);
    if (this.guardFlash > 0) this.guardFlash -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    if (this.alertShow > 0) this.alertShow -= dt;
    if (this.dead) {
      // held white for three frames, then burst apart by fx (counted in frames, hit-stop included): no body is left to fade
      this.deadT += dt; this.vy += 900 * dt; this.x += this.vx * dt; this.y += this.vy * dt; return;
    }
    const st = this.st;
    const dot = tickStatus(this, dt, g);
    if (dot > 0) {
      this.dotAcc += dot;
      if (this.dotAcc >= 1) { const d = Math.floor(this.dotAcc); this.dotAcc -= d; hitEnemy(g, this, { dmg: d, src: 'dot', color: st.burn > 0 ? '#ffb060' : st.poison > 0 ? '#9dff6a' : '#ff7a8a' }); if (this.dead) return; }
    }
    if (st.burn > 0 && Math.random() < 0.35) g.fx.part({ x: this.x + rnd(-this.w / 2, this.w / 2), y: this.y - rnd(0, this.h), vx: 0, vy: -rnd(30, 70), life: 0.35, max: 0.35, size: 2, color: Math.random() < 0.4 ? '#ffe9a8' : '#ff8a3a', gravity: -40, drag: 1, glow: true, shrink: true });
    if (st.bleed > 0 && Math.random() < 0.12 * st.bleed) g.fx.part({ x: this.x + rnd(-3, 3), y: this.y - this.h * 0.5, vx: rnd(-20, 20), vy: 0, life: 0.5, max: 0.5, size: 1.8, color: '#e0405a', gravity: 600, drag: 0.5, collide: true });
    if (g.time - this.lastHit > 1.2 && this.poise > 0) this.poise = Math.max(0, this.poise - 40 * dt);
    if (this.guard > 0 && g.time - this.lastHit > 2.5) this.guard = Math.max(0, this.guard - 35 * dt);
    for (const k in this.cds) if (this.cds[k] > 0) this.cds[k] -= dt;
    if (this.gcd > 0) this.gcd -= dt;
    if (this.microT > 0) this.microT -= dt;
    if (this.teleCd > 0) this.teleCd -= dt;
    if (!this.windingUp() && this.breach > 0) this.breach = Math.max(0, this.breach - AI.breachDecay * dt);
    this.want = 0;
    const frozen = st.frozen > 0;
    if (!def.boss) { this.sense(dt); this.touch(dt); }
    if (frozen) this.interrupt();
    else if (this.stun > 0) { this.stun -= dt; }
    else if (this.staggerT > 0) { this.staggerT -= dt; }
    else if (this.teleT > 0) { this.teleT -= dt; if (this.teleT <= 0) this.teleportBehind(); }
    else if (this.turnT > 0 && !this.atk && !def.boss) { this.turnT -= dt; if (this.turnT <= 0) this.facing = this.turnDir; }
    else if (this.raged && this.aggro && !this.atk && this.teleCd <= 0 && this.wantsTeleport()) { this.teleT = AI.eliteTeleCharge; this.teleCd = 2; g.audio.play('blink', 0.5, 0.7); }
    else this.think(dt);
    // ---- physics
    if (def.rooted) return;
    if (def.flying) {
      if (frozen || this.stun > 0) { this.vx = approach(this.vx, 0, 300 * dt); this.vy = Math.min(500, this.vy + 900 * dt); }
      else if (this.staggerT > 0) { this.vx = approach(this.vx, 0, 500 * dt); this.vy = approach(this.vy, 0, 500 * dt); }
      moveBody(L, this, dt, L.blockers);
      return;
    }
    if (!this.onGround) this.vy = Math.min(640, this.vy + 1700 * dt);
    const A = this.atk;
    const dashing = A && A.released && (A.hold || (A.a.dash && A.t < A.a.windup + (A.a.active ?? 0.12)));
    if (!dashing) {
      const want = (frozen || st.root > 0) ? 0 : this.want + this.eliteSep();
      this.vx = approach(this.vx, want, (this.onGround ? (want ? 700 : 900) : 150) * dt);
    }
    // never slide off a ledge from knockback unless thrown hard
    if (this.onGround && !def.drops && Math.abs(this.vx) < 260 && this.vx !== 0 && !this.atk) {
      const d = Math.sign(this.vx);
      if (!groundBelow(L, this.x + d * (this.w / 2 + 1), this.y + 1) && groundBelow(L, this.x, this.y + 1)) this.vx = 0;
    }
    moveBody(L, this, dt, L.blockers);
    if (Math.abs(this.vx) > 8 && this.onGround) this.runPhase += Math.abs(this.vx) * dt / 22 * Math.PI * 0.5;
    if (this.y > L.pxH + 80) { this.dead = true; this.deadT = 1; }
  }
  think(dt) { BRAINS[this.def.brain](this, this.g, dt); }
  // A soft push (px/s, added to the speed it wants) away from any other elite nearer than ELITE_GAP on its floor.
  eliteSep() {
    if (!this.elite || !this.onGround || this.dead) return 0;
    const E = this.g.enemies;
    let v = 0;
    for (let i = 0; i < E.length; i++) {
      const o = E[i];
      if (o === this || !o.elite || o.dead || o.def.flying || Math.abs(this.y - o.y) > 30) continue;
      const dx = this.x - o.x, gap = Math.max(ELITE_GAP, (this.w + o.w) / 2 + 4);
      if (Math.abs(dx) >= gap) continue;
      v += (Math.sign(dx) || (E.indexOf(this) < i ? -1 : 1)) * ELITE_PUSH * (1 - Math.abs(dx) / gap);
    }
    if (v && !groundBelow(this.g.level, this.x + Math.sign(v) * (this.w / 2 + 1), this.y + 1)) return 0;   // never off a ledge
    return clamp(v, -ELITE_PUSH, ELITE_PUSH);
  }
  // Touching a mob does no damage: it shoves the hero (at most every 0.3 s) and raises threat.
  touch(dt) {
    const p = this.g.player;
    if (this.contactT > 0) this.contactT -= dt;
    if (p.dead || this.def.flying || this.contactT > 0 || p.state === 'roll') return;
    if (Math.abs(p.x - this.x) > (p.w + this.w) / 2 || p.y < this.y - this.h || p.y - p.h > this.y) return;
    const d = Math.sign(p.x - this.x) || -this.facing;
    p.bx = d * 150; p.bumpT = AI.contactStun;
    this.contactT = AI.contactPushEvery;
    this.addThreat(AI.touchThreat, AI.touchThreatCap);
  }
  // An enraged elite blinks behind a hero it cannot walk to.
  wantsTeleport() {
    const p = this.g.player, dx = p.x - this.x, dy = p.y - this.y;
    if (this.def.flying || this.def.rooted || Math.hypot(dx, dy) > AI.eliteTeleRange) return false;
    return Math.abs(dy) > AI.bandUp + 12 || Math.abs(dx) > 8 * T;
  }
  teleportBehind() {
    const g = this.g, L = g.level, p = g.player;
    if (p.dead) return;
    for (const side of [-p.facing, p.facing]) {
      const nx = p.x + side * AI.eliteTeleBehind, ny = g.groundAt(nx, p.y - 8);
      if (Math.abs(ny - p.y) > T * 2 || boxHitsSolid(L, nx - this.w / 2, ny - this.h, nx + this.w / 2, ny, L.blockers)) continue;
      const from = { x: this.x, y: this.y };
      this.x = nx; this.y = ny; this.vx = 0; this.vy = 0; this.home = { x: nx, y: ny };
      this.facing = Math.sign(p.x - nx) || 1; this.gcd = Math.max(this.gcd, 0.35);
      for (const q of [from, this]) g.fx.burst(q.x, q.y - this.h / 2, 18, { color: '#ff5a5a', speed: 120, life: 0.4, gravity: -40, glow: true });
      g.audio.play('blink', 0.7, 0.9);
      return;
    }
  }

  // ---- drawing
  // the "!" shows for the last 0.32 s of a wind-up (from the start of a shorter one)
  telegraphing() {
    const A = this.atk;
    return !!A && !A.released && A.a.tele !== 'none' && A.a.windup - A.t <= AI.telegraph;
  }
  pose(L) {
    const A = this.atk;
    if (this.st.frozen > 0) return this.lastPose || poseIdle(L, 0);
    if (this.stun > 0) return poseStunned(L, this.t);
    if (this.staggerT > 0) return poseHurt(L, 1 - clamp(this.staggerT / 0.28, 0, 1));
    if (A) {
      const a = A.a, act = a.active ?? 0.12, rec = a.recover ?? 0.5;
      if (a.anim === 'cast') { const pz = poseCast(L, clamp(A.t / (a.windup + act + rec), 0, 1)); if (A.t < a.windup) { pz.handF = [3 + Math.sin(this.t * 30) * 0.5, -8 - (A.t / a.windup) * 4]; pz.handB = [-3, -6 - (A.t / a.windup) * 3]; } return pz; }
      if (a.anim === 'throw') return poseThrow(L, A.t < a.windup ? (A.t / a.windup) * 0.45 : 0.45 + clamp((A.t - a.windup) / rec, 0, 1) * 0.55);
      const m = a.poseMove || (a.poseMove = { t: a.windup + act + rec, hit: [a.windup, a.windup + act], a0: a.a0 ?? -2.3, a1: a.a1 ?? 1.0, anim: a.anim, heavy: a.heavy, twoHand: a.twoHand, bow: a.bow, aim: a.aimY });
      const pz = poseSwing(L, m, A.t, this.onGround);
      if (a.dash && A.t >= a.windup && A.t < a.windup + act) { pz.lean += 0.35; pz.footF = [8, -1]; pz.footB = [-8, -3]; }
      if (a.anim === 'thrust' && A.t < a.windup) { pz.hipY += 3 * (A.t / a.windup); pz.lean += 0.15; }
      return pz;
    }
    if (!this.onGround) return poseAir(L, this.vy);
    if (Math.abs(this.vx) > 10) return poseRun(L, this.runPhase, clamp(Math.abs(this.vx) / 90, 0.45, 1));
    return poseIdle(L, this.t, this.aggro ? 0.6 : 0);
  }
  // Pixel art (render/pixel.js): the pose is rasterised into this mob's own sprite only when it changes (at most
  // 30 times a second), then put down at its feet. On top: the accent's glow, the wind-up glow that ramps from
  // nothing to full over the weapon (or the eyes), and the marks. The sprite needs nothing but this mob and g,
  // so draw() can be pointed at any canvas.
  spriteBox() {
    const def = this.def, s = this.scale;
    if (def.brain === 'flyer') return { W: 44 * s, H: 36 * s, ox: 22 * s, oy: 20 * s };
    if (def.brain === 'ceiling') return { W: 40 * s, H: 50 * s, ox: 20 * s, oy: 6 };
    if (!def.look) return { W: 40 * s, H: 30 * s, ox: 20 * s, oy: 22 * s };
    return figureBox(LOOKS[def.look], s, def.weapon || def.offhand);
  }
  // the colours this mob wears here: clear of the back wall (the kit's readability floor). The renderer measures the
  // wall right behind it (wallL); without that measure, the biome's painted wall (indoors) stands in.
  wallHex(g) {
    const pal = g && g.palette, bd = g && g.level && g.level.biomeDef;
    return pal && pal.wall && !(bd && bd.outdoor) ? pal.wall : null;
  }
  wallLevel() {
    const W = this.wallL;
    if (W == null) return null;
    if (this.darkLook) { if (W < DARKEN_AT - 0.05) this.darkLook = false; } else if (W > DARKEN_AT + 0.02) this.darkLook = true;
    return Math.round(W * 25) / 25;
  }
  draw(ctx, g) {
    const def = this.def;
    // dead: white until it bursts (fx.gib draws it once more, in its own colours, with snap set)
    if (this.dead && (this.shattered || this.diedFrame === undefined) && !this.snap) return;
    const alpha = 1, hold = this.dead && !this.snap;
    const frozen = this.st.frozen > 0;
    const A = this.atk, tele = A && A.a.tele !== 'none';
    // a blow: white laid over the sprite's own shading (pixel.js mixes it in per tone, so the outline and both
    // cel bands stay), 85% / 50% / 25% over three frames; a large sprite (a heavy, 1.5x the hero's height and up)
    // 50 / 50 / 25, a boss 70 / 50 / 25. A dying mob holds the first step, then 70%, until it bursts; the
    // snapshot fx.gib takes for the pieces is drawn in its own colours. Damage over time and the other tints
    // stay capped at 60%.
    const hitAge = g.fx.frame - (this.hitFrame ?? -99);
    let flash = frozen ? 0.8 : this.flash > 0.05 && hitAge > 8 ? 0.2 : 0, flashColor = frozen ? '#9adfff' : '#ff5a4a', flashAmt;
    const curve = def.boss ? HIT_CURVE.boss : (this.drawH || this.h) >= 48 ? HIT_CURVE.large : HIT_CURVE.mob;
    let hitK = 0;
    if (hold) hitK = g.fx.frame - (this.diedFrame ?? g.fx.frame) <= 1 ? curve[0] : Math.min(curve[0], 0.7);
    else if (hitAge >= 0 && hitAge <= 3) hitK = curve[Math.max(0, hitAge - 1)];
    if (hitK > 0) { flash = hitK; flashColor = '#ffffff'; }
    if (this.snap) { flash = 0; hitK = 0; }
    let outline;
    // the wind-up: a glow over the weapon from nothing to full; the last 0.16 s rims the mob in the tell's colour
    // (yellow: parry it, red: dodge it), and the instant of release flashes a white outline
    const windK = A && !A.released && tele ? clamp(A.t / A.a.windup, 0, 1) : 0;
    const late = windK > 0 && A.a.windup - A.t < 0.16, released = !!(A && A.released && A.t - A.a.windup < 0.034 && A.a.tele !== 'none');
    const windRGB = A && A.a.tele === 'r' ? [255, 60, 32] : [255, 118, 40];
    if (!flash && late) { outline = packHex(A.a.tele === 'r' ? '#ff4a3a' : '#ffe066'); flash = 0.3; flashAmt = 0.22; flashColor = A.a.tele === 'r' ? '#ff5a4a' : '#ffe066'; }
    if (!flash && released) outline = packHex('#ffffff');
    if (!flash && this.guardFlash > 0.14) { flash = 0.2; flashColor = '#dfe8f4'; }   // the shield itself flashes (shieldFlash)
    if (!flash && this.st.root > 0) { flash = 0.3; flashColor = '#dfe8f4'; }
    flashAmt = hitK > 0 ? hitK : Math.min(FLASH_TINT, flashAmt ?? (flash > 0 ? Math.min(1, ((flash * 4) | 0) / 4 + 0.25) : 0));
    if (flash > 0.5 && !outline) outline = HIT_OUTLINE;
    const big = def.boss ? 1.6 : 1;
    // an elite: one 1-px red line round it (its outline, again, on a layer of its own: drawEliteLine puts it down
    // after the rim light, so no light tints it), unless a tell or a blow has the outline
    const eliteLine = this.elite && !this.dead && !flash && !outline ? (def.look && (redLook(LOOKS[def.look].cloth) || redLook(LOOKS[def.look].trim)) ? ELITE_LINE_RED : ELITE_LINE) : 0;
    // the light it stands in (the renderer's measure, this frame): the dark band goes on the side away from the key
    // light, or over most of each part when no key light reaches it (not out in the open daylight)
    // (no key light: the band goes on the side it faces away from, never over the whole of it)
    const lq = this.lq, lit = lq && lq.key >= 0.25 ? lq.dir : 0;
    const Wq = this.wallLevel(), dk = !!this.darkLook;
    // a boss struck: three frames (at 30 Hz) of recoil, away from the hero, 3, 2 then 1 px, the body knocked back with it
    let rk = -1;
    if (def.boss && !this.dead && hitAge >= 0 && hitAge < 6) {
      if (this.recFor !== this.hitFrame) { this.recFor = this.hitFrame; this.recDir = Math.sign(this.x - g.player.x) || -this.facing; }
      rk = hitAge >> 1;
    }
    // its colours: its own palette in every room (mobtone.js), x the key light it stands in, a little lighter or
    // darker to keep clear of the wall behind it; a boss keeps its own (biomeLook)
    const kf = lq ? keyFactor(lq.key) : 1, own = def.brain === 'flyer' ? CREATURES.gloomwing : def.brain === 'ceiling' ? CREATURES.spitter : !def.look ? CREATURES.skitter : LOOKS[def.look];
    let ws = 0;
    if (own && !own.boss) [ws, this.toneSide] = wallShift(Wq, bodyLuma(own, kf), this.toneSide);
    const look = (L) => (L && L.boss ? biomeLook(L, wall, Wq, dk) : mobLook(L, ws, kf));
    const spr = this.spr || (this.spr = (() => { const b = this.spriteBox(); return makeSprite(b.W, b.H, b.ox, b.oy); })());
    const key = ((this.t * 30) | 0) + '|' + this.facing + '|' + ((flash * 8) | 0) + flashColor + (outline || '') + '|' + (A ? A.a.id + (A.released ? 'r' : 'w') : '') + '|'
      + (this.dead ? 'd' : '') + (this.stun > 0 ? 's' : '') + (this.staggerT > 0 ? 'g' : '') + (frozen ? 'f' : '') + (this.onGround ? 'o' : '') + (this.shieldGone ? 'x' : '') + (this.guardFlash > 0 ? 'b' : '')
      + '|' + lit + '|' + kf + '|' + ws + '|' + Wq + (dk ? 'k' : '') + (eliteLine ? 'E' : '') + (rk >= 0 ? 'R' + rk : '');
    const wall = this.wallHex(g);
    const fo = { outline, windK, windColor: windRGB, flashAmt, light: lit, dark: false, olLayer: eliteLine };
    this.celBaked = !!lq;
    let ax = this.x, ay = this.y;
    if (def.brain === 'flyer') ay = this.y - 6; else if (def.brain === 'ceiling') ay = this.anchorY;
    if (rk >= 0) ax += this.recDir * (3 - rk);
    if (spr.key !== key) {
      spr.key = key;
      // how tall it is drawn, from its feet to the top of its head or hat (a heavy stands well over its hitbox):
      // the health bar, the rim and the cel bands go by this
      if (def.brain === 'flyer') this.drawH = Math.round(6 + 8 * this.scale);
      else if (def.brain === 'ceiling') this.drawH = this.h;
      else if (!def.look) this.drawH = Math.round(Math.max(this.h, 10 * this.scale));
      if (def.brain === 'flyer') {
        renderCreature(spr, { kind: 'gloomwing', facing: this.facing, t: this.t, look: look(CREATURES.gloomwing), scale: this.scale, flash, flashColor, fast: !!A, eye: windK > 0 ? '#ff5a4a' : undefined }, fo);
      } else if (def.brain === 'ceiling') {
        renderCreature(spr, { kind: 'spitter', facing: 1, t: this.t, look: look(CREATURES.spitter), scale: this.scale, flash, flashColor, aim: this.aim || 0, puff: windK }, fo);
      } else if (!def.look) {
        renderCreature(spr, { kind: 'skitter', facing: this.facing, t: this.t, look: look(CREATURES.skitter), scale: this.scale, flash, flashColor, moving: Math.abs(this.vx) > 10, air: !this.onGround, crouch: A && A.t < A.a.windup ? A.t / A.a.windup : 0 }, fo);
      } else {
        const L = look(LOOKS[def.look]);
        const pz = this.pose(L);
        // a boss's whole body over its moves, its breath and its recoil (bossrig.js), and what trails behind it
        if (def.boss && !frozen) bossBody(L, pz, { A: this.dead ? null : A, t: this.t, rec: rk, recDir: rk >= 0 ? this.recDir * this.facing : 0 });
        this.lastPose = pz;
        const f = { x: 0, y: 0, facing: this.facing, look: L, pose: pz, flash, flashColor, weapon: def.weapon, offhand: def.offhand, shield: this.shieldGone ? null : def.shield, t: this.t, vx: this.vx, vy: this.vy, scale: this.scale, hot: this.enraged, heat: windK,
          shieldColor: L.shield || '#6f7986', shieldFlash: this.guardFlash > 0 ? 0.7 : 0, lag: def.boss ? this.bossLag(pz, L) : null };
        if (def.shield && !this.dead) { pz.shieldUp = this.blocks(null, -this.facing) ? 1 : 0; if (pz.shieldUp) { pz.handB = [8, 2]; pz.off = 0; } }
        if (def.offhand === 'bow' && A && A.a.anim === 'shoot') { pz.off = A.aim ? clamp(Math.atan2(Math.sin(A.aim), Math.abs(Math.cos(A.aim))), -1, 1) : 0; pz.handB = [9, -1 + pz.off * 5]; pz.handF = [9 - (pz.draw || 0) * 8, -1 + pz.off * 2]; }
        const r = renderFigure(spr, f, fo);
        spr.head = [r.headX, r.headY];
        // a rig with a top of its own (the Gaoler's cage, the Hierophant's mitre) has its marks over that
        spr.markY = r.top != null ? Math.round(r.headY - r.top) - 3 : null;
        this.drawH = Math.max(this.h, Math.round(-r.headY + (r.top ?? (L.body.headR + (HAT_UP[L.hat] || 0)) * (L.scale || 1) * this.scale) + 1));
      }
      // where its accent burns, for the small light it carries
      let gb = null; for (const gl of spr.info.glows) if (!gb || gl.n > gb.n) gb = gl;
      spr.glowAt = gb ? [gb.x - spr.ox, gb.y - spr.oy] : null;
    }
    this.accent = (def.look ? LOOKS[def.look] : CREATURES[def.brain === 'flyer' ? 'gloomwing' : def.brain === 'ceiling' ? 'spitter' : 'skitter']).accent || null;
    if (spr.glowAt) { this.glowX = Math.round(ax) + spr.glowAt[0]; this.glowY = Math.round(ay) + spr.glowAt[1]; }
    // the accents glow brighter as the wind-up builds; a boss's pulse on a 1.2 s sine (its molten seams)
    const glow = 0.5 + windK * 0.5, wind = windK > 0 ? { k: windK, rgb: windRGB, r: Math.round(7 * this.scale * big + 2) } : null;
    if (def.boss && !this.dead && !flash && spr.info && spr.info.w > 0) {
      // a boss: rimmed in furnace orange from the side its key light is on, a cool fill from the other
      if (lit) this.rimSide = lit; else if (!this.rimSide) this.rimSide = -this.facing;
      const side = this.rimSide, I = spr.info, dx = Math.round(ax) - spr.ox + I.x0, dy = Math.round(ay) - spr.oy + I.y0;
      const rc = silhouette(spr, '#ff8a2a', 0);
      ctx.drawImage(rc, I.x0, I.y0, I.w, I.h, dx + side, dy, I.w, I.h);
      ctx.drawImage(rc, I.x0, I.y0, I.w, I.h, dx + side, dy - 1, I.w, I.h);
      blitSprite(ctx, spr, ax, ay, alpha, 0, null, 0);
      const a0 = ctx.globalAlpha; ctx.globalAlpha = a0 * 0.3;
      ctx.drawImage(sideFill(spr, '#4a7aa0', -side), I.x0, I.y0, I.w, I.h, dx, dy, I.w, I.h);
      ctx.globalAlpha = a0;
      blitAccents(ctx, spr, ax, ay, alpha, glow, wind, 0.8 + 0.2 * Math.sin(this.t * TAU / 1.2));
    } else blitSprite(ctx, spr, ax, ay, alpha, glow, wind);
    const head = def.look && spr.head ? { headX: Math.round(ax) + spr.head[0], headY: Math.round(ay) + spr.head[1] } : null;
    this.drawAt = [ax, ay];
    this.markAt = [head ? head.headX : this.x, head && spr.markY != null ? Math.round(ay) + spr.markY : (head ? head.headY : (def.brain === 'ceiling' ? this.y + 4 : this.y - this.h)) - 9];
    if (frozen && !this.dead) {
      ctx.globalAlpha = 0.35; ctx.fillStyle = '#bfefff';
      ctx.fillRect(Math.round(this.x - this.w / 2 - 3), Math.round(this.y - this.h - 3), Math.round(this.w + 6), Math.round(this.h + 3)); ctx.globalAlpha = 1;
    }
  }
  // What trails a boss's body (the Gaoler's chain and keys, the Hierophant's censers and hem, the Bellfounder's
  // apron): where his chest was 3 to 6 frames (30 Hz) ago against where it is now, in figure units (+x the way he
  // faces), and the weapon's angle then. A ring of the last 8 frames; only the drawing reads it.
  bossLag(p, L) {
    const sc = (L.scale || 1) * this.scale, b = L.body, fi = Math.floor(this.t * 30);
    const cx = this.x + this.facing * sc * (p.hipX + Math.sin(p.lean) * b.torso * 0.7) * (p.sx || 1), cy = this.y + sc * (p.hipY - Math.cos(p.lean) * b.torso * 0.7) * (p.sy || 1);
    const H = this.lagH || (this.lagH = []);
    if (!H.length || H[H.length - 1].fi !== fi) { if (H.length && (H[H.length - 1].fi > fi || fi - H[H.length - 1].fi > 8)) H.length = 0; H.push({ fi, x: cx, y: cy, w: p.weapon }); if (H.length > 8) H.shift(); }
    else { const e = H[H.length - 1]; e.x = cx; e.y = cy; e.w = p.weapon; }
    const out = this.lagOut || (this.lagOut = [null, null, null, [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    for (let n = 3; n <= 6; n++) {
      let e = H[0];
      for (let i = H.length - 1; i >= 0; i--) if (H[i].fi <= fi - n) { e = H[i]; break; }
      const o = out[n];
      o[0] = clamp((e.x - cx) * this.facing / sc, -9, 9); o[1] = clamp((e.y - cy) / sc, -9, 9); o[2] = e.w;
    }
    return out;
  }
  // An elite's red line, after the rim light: pulsing 70-100% at 1 Hz.
  drawEliteLine(ctx) {
    const s = this.spr;
    if (!this.elite || this.dead || !s || !s.info || !s.info.ol || !this.drawAt) return;
    blitOutline(ctx, s, this.drawAt[0], this.drawAt[1], 0.7 + 0.15 * (1 + Math.sin(this.t * TAU)));
  }
  // The marks over a mob (the aim line, the gold or red tell, the aggro "!", stun stars): after every actor,
  // the hero included, so nothing ever hides a telegraph.
  drawMarks(ctx, g) {
    const def = this.def, A = this.atk;
    if (this.dead || !this.markAt || this.snap) return;
    if (def.look && A && A.a.aimLine && A.t < A.a.windup && A.aim !== undefined) {
      const k = A.t / A.a.windup, sx = this.x + this.facing * 10, sy = this.y - this.h * 0.62;
      ctx.globalAlpha = 0.25 + 0.6 * k; ctx.strokeStyle = k > 0.72 ? '#ffffff' : '#ffe066'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(A.aim) * 260, sy + Math.sin(A.aim) * 260); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    const topX = this.markAt[0], topY = this.markAt[1];
    // wind-up glint: the instant to read
    if (A && this.telegraphing()) {
      const k = clamp((AI.telegraph - (A.a.windup - A.t)) / 0.3, 0, 1), col = A.a.tele === 'r' ? '#ff4a4a' : '#ffe066';
      const r = 3 + 6 * Math.sin(k * Math.PI) + (A.a.windup - A.t < 0.16 ? 2 : 0);
      const gx = Math.round(topX), gy = Math.round(topY - 2);
      ctx.fillStyle = col; ctx.beginPath();
      ctx.moveTo(gx, gy - r); ctx.lineTo(gx + r * 0.28, gy - r * 0.28); ctx.lineTo(gx + r, gy); ctx.lineTo(gx + r * 0.28, gy + r * 0.28);
      ctx.lineTo(gx, gy + r); ctx.lineTo(gx - r * 0.28, gy + r * 0.28); ctx.lineTo(gx - r, gy); ctx.lineTo(gx - r * 0.28, gy - r * 0.28); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(gx - 1, gy - 1, 2, 2);
    } else if (this.alertShow > 0 && !A) {
      // the aggro "!": pops in 0 -> 1.3 -> 1 over six frames
      const age = 0.7 - this.alertShow, s = age < 0.05 ? 1.3 * age / 0.05 : age < 0.1 ? 1.3 - 0.3 * (age - 0.05) / 0.05 : 1;
      if (s > 0.25) {
        const X = Math.round(topX), Y = Math.round(topY) + 1;
        const w = Math.max(1, Math.round(2 * s)), hb = Math.max(2, Math.round(5 * s)), hd = Math.max(1, Math.round(2 * s)), gap = Math.max(1, Math.round(s)), H = hb + gap + hd, x0 = X - (w >> 1);
        ctx.fillStyle = '#07090d'; ctx.fillRect(x0 - 1, Y - H - 1, w + 2, H + 2);
        ctx.fillStyle = '#ffe066'; ctx.fillRect(x0, Y - H, w, hb); ctx.fillRect(x0, Y - hd, w, hd);
        ctx.fillStyle = '#fff8d8'; ctx.fillRect(x0, Y - H, w, 1);
      }
    }
    if (this.stun > 0) {
      for (let i = 0; i < 3; i++) { const a = this.t * 5 + i * TAU / 3; ctx.fillStyle = '#ffe066'; ctx.fillRect(Math.round(topX + Math.cos(a) * 8) - 1, Math.round(topY + 4 + Math.sin(a) * 2.5) - 1, 2, 2); }
    }
  }
}
