// The citadel's residents. Every attack is Prepare -> Release -> Recover: a readable wind-up
// (yellow glint = can be parried, red = must be dodged), a short active window, and a recovery
// that is the player's opening.
import { clamp, lerp, approach, rnd, TAU } from '../core/util.js';
import { T, isSolidTile, SPIKE, F_LIQUID } from '../world/tiles.js';
import { moveBody, lineOfSight, groundBelow, boxHitsSolid } from './physics.js';
import { hurtPlayer, newStatus, tickStatus, hitEnemy, blast, applyStatus } from './combat.js';
import { hasAffix } from './items.js';
import { LOOKS, basePose, poseIdle, poseRun, poseAir, poseHurt, poseStunned, poseSwing, poseCast, poseThrow, drawFigure, drawGloomwing, drawSkitter, drawSpitter } from '../render/rig.js';
import { dropBrass, dropResonance } from './entities.js';

export const hpScale = (tier) => Math.pow(1.42, Math.max(0, tier - 1));
export const dmgScale = (tier) => Math.pow(1.22, Math.max(0, tier - 1));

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
const ELITE_QUAKE = { id: 'quake', range: 120, vrange: 28, windup: 0.8, active: 0.1, recover: 0.75, cd: 6.5, w: 0.8, tele: 'r', dmg: 18, reach: 34, a0: -3.0, a1: 1.5, heavy: true,
  release: (e, g) => spawnShock(e, g, 14 * e.dmgMul) };

function fireBolt(e, g, A) {
  const a = A.aim ?? 0, hand = { x: e.x + e.facing * 10, y: e.y - e.h * 0.62 };
  g.shoot({ kind: 'bolt', owner: 'enemy', x: hand.x, y: hand.y, vx: Math.cos(a) * 340, vy: Math.sin(a) * 340, gravity: 40, dmg: 11 * e.dmgMul, life: 1.6, attacker: e });
  g.audio.play('bow', 0.6, 0.85);
}
function aimTick(e, g, dt, phase, A) {
  if (phase !== 'windup') return;
  const p = g.player, a = A.a;
  if (A.t < a.windup * 0.72 || A.aim === undefined) A.aim = Math.atan2((p.y - p.h * 0.55) - (e.y - e.h * 0.62), p.x - e.x);
}

export const ENEMY_DEFS = {
  husk: {
    name: 'Drowned Husk', look: 'husk', brain: 'walker', w: 14, h: 32, hp: 58, speed: 58, poise: 22, brass: 5, weapon: 'hook', sight: 210, blood: '#8fe0c0',
    attacks: [
      { id: 'swipe', range: 34, windup: 0.52, active: 0.12, recover: 0.6, cd: 1.3, tele: 'y', dmg: 13, reach: 30, a0: -2.4, a1: 1.0, lunge: 120 },
      { id: 'flail', range: 30, windup: 0.3, active: 0.1, recover: 0.75, cd: 3.4, w: 0.5, tele: 'y', dmg: 9, reach: 28, a0: 1.2, a1: -1.6, lunge: 60, next: 'flail2' },
      { id: 'flail2', chainOnly: true, windup: 0.26, active: 0.1, recover: 0.8, tele: 'y', dmg: 11, reach: 30, a0: -2.2, a1: 1.2, lunge: 110 },
    ],
  },
  lunger: {
    name: 'Gaffer', look: 'lunger', brain: 'walker', w: 13, h: 34, hp: 50, speed: 84, poise: 34, brass: 7, weapon: 'pike', sight: 260, keep: 70, blood: '#e0705a',
    attacks: [
      { id: 'lunge', range: 170, min: 48, vrange: 26, windup: 0.6, active: 0.32, recover: 0.85, cd: 2.2, tele: 'y', dmg: 17, reach: 30, anim: 'thrust', dash: 460, track: 0.75, up: 30, kb: 240, slash: false,
        tick: (e, g, dt, ph) => { if (ph === 'active' && Math.random() < 0.7) g.fx.part({ x: e.x - e.facing * 8, y: e.y - rnd(4, 24), vx: -e.facing * 40, vy: 0, life: 0.2, max: 0.2, size: 2, color: '#ffb0a0', gravity: 0, drag: 2, shrink: true }); if (ph === 'active' && e.hitWall) e.atk.t = 99; },
        end: (e) => { e.vx *= 0.2; } },
      { id: 'jab', range: 44, windup: 0.36, active: 0.1, recover: 0.5, cd: 1.5, tele: 'y', dmg: 10, reach: 40, anim: 'thrust', lunge: 60, up: 30, slash: false },
    ],
  },
  archer: {
    name: 'Rook-keeper', look: 'archer', brain: 'ranged', w: 13, h: 33, hp: 38, speed: 64, poise: 15, brass: 6, offhand: 'bow', sight: 300, vsight: 150, tooClose: 84, far: 290, blood: '#c9a0ff',
    attacks: [{ id: 'shoot', range: 310, vrange: 150, windup: 0.85, active: 0.05, recover: 0.5, cd: 2.5, tele: 'y', anim: 'shoot', bow: true, twoHand: true, aimLine: true, sound: null, tick: aimTick, release: fireBolt }],
  },
  warden: {
    name: 'Bulwark', look: 'warden', brain: 'walker', w: 17, h: 37, hp: 105, speed: 42, poise: 85, guard: 100, brass: 11, weapon: 'mace', shield: 'tower', sight: 220, turn: 0.55, kbResist: 0.5, blood: '#d8b45a',
    attacks: [
      { id: 'bash', range: 34, windup: 0.42, active: 0.12, recover: 0.7, cd: 2.0, tele: 'y', dmg: 12, reach: 26, anim: 'thrust', lunge: 190, kb: 300, slash: false, up: 34 },
      { id: 'crush', range: 46, windup: 0.75, active: 0.14, recover: 0.95, cd: 2.6, tele: 'y', dmg: 23, reach: 40, a0: -2.9, a1: 1.3, heavy: true, lunge: 70 },
    ],
  },
  tallow: {
    name: 'Tallowman', look: 'tallow', brain: 'ranged', w: 17, h: 34, hp: 54, speed: 46, poise: 30, brass: 8, weapon: 'pot', sight: 260, vsight: 160, tooClose: 70, far: 230, blood: '#f4e8c0',
    attacks: [{ id: 'lob', range: 250, vrange: 170, windup: 0.62, active: 0.05, recover: 0.7, cd: 2.7, tele: 'r', anim: 'throw', sound: 'throw',
      release: (e, g) => { const p = g.player, sx = e.x + e.facing * 8, sy = e.y - e.h * 0.9, v = lobVelocity(sx, sy, p.x + p.vx * 0.3, p.y - 4, 720);
        g.shoot({ kind: 'firepot', owner: 'enemy', x: sx, y: sy, vx: v.vx, vy: v.vy, gravity: 720, dmg: 13 * e.dmgMul, life: 3, explode: 'enemyfire', arc: true, attacker: e, r: 5 }); } }],
    onDeath: (e, g) => { g.addZone({ type: 'fire', owner: 'enemy', x: e.x, y: e.y, w: 50, life: 2.6, dmg: 4 * e.dmgMul }); g.fx.burst(e.x, e.y - 16, 16, { color: '#ffb060', speed: 140, life: 0.5, glow: true }); },
  },
  chanter: {
    name: 'Cantor', look: 'chanter', brain: 'ranged', w: 13, h: 36, hp: 46, speed: 40, poise: 20, brass: 10, weapon: 'censer', sight: 300, vsight: 170, tooClose: 60, far: 260, blink: true, blood: '#c08aff',
    attacks: [
      { id: 'sigil', range: 280, vrange: 170, windup: 0.6, active: 0.05, recover: 0.6, cd: 3.0, tele: 'r', anim: 'cast', sound: 'cast',
        release: (e, g) => { const p = g.player; const n = e.elite ? 3 : 1;
          for (let i = 0; i < n; i++) g.addZone({ type: 'sigil', x: p.x + p.vx * 0.25 + (i - (n - 1) / 2) * 52, y: g.groundAt(p.x, p.y - 8), r: 20, h: 96, delay: 0.85 + i * 0.12, life: 2, dmg: 15 * e.dmgMul, attacker: e, color: '#c08aff' }); } },
      { id: 'wisps', range: 300, vrange: 170, windup: 0.7, active: 0.05, recover: 0.5, cd: 5.5, w: 0.7, tele: 'y', anim: 'cast', sound: 'cast',
        release: (e, g) => { for (const d of [-0.5, 0.5]) g.shoot({ kind: 'wisp', owner: 'enemy', x: e.x, y: e.y - e.h - 4, vx: e.facing * 70, vy: -90 * (d + 1), homing: 2.0, accel: 60, maxSpeed: 150, dmg: 9 * e.dmgMul, life: 4, attacker: e }); } },
    ],
  },
  thrall: {
    name: 'Kiln Thrall', look: 'thrall', brain: 'walker', w: 24, h: 46, hp: 250, speed: 36, poise: 170, superArmor: true, brass: 22, weapon: null, sight: 240, turn: 0.5, kbResist: 0.15, blood: '#ffb060', res: 0.5,
    attacks: [
      { id: 'slam', range: 60, windup: 0.95, active: 0.12, recover: 1.0, cd: 2.6, tele: 'r', dmg: 26, reach: 46, a0: -3.0, a1: 1.5, heavy: true, twoHand: true, release: (e, g) => spawnShock(e, g, 15 * e.dmgMul) },
      { id: 'vent', range: 120, min: 24, windup: 0.7, active: 0.5, recover: 0.8, cd: 4.2, tele: 'r', anim: 'cast', sound: 'vent', dmg: 0,
        release: (e, g) => { g.addZone({ type: 'fire', owner: 'enemy', x: e.x + e.facing * 62, y: e.y, w: 104, life: 2.4, dmg: 6 * e.dmgMul }); g.fx.burst(e.x + e.facing * 14, e.y - 26, 26, { color: '#ffb060', speed: 320, dir: e.facing > 0 ? 0.15 : Math.PI - 0.15, spread: 0.5, life: 0.4, glow: true, gravity: 200 });
          const p = g.player; if (Math.abs(p.x - (e.x + e.facing * 60)) < 60 && Math.abs(p.y - e.y) < 40) hurtPlayer(g, { dmg: 14 * e.dmgMul, x: e.x, attacker: e, unblockable: true, status: { burn: 1 } }); } },
    ],
  },
  gloomwing: {
    name: 'Gloomwing', brain: 'flyer', w: 14, h: 12, hp: 20, speed: 120, poise: 5, brass: 4, flying: true, sight: 230, vsight: 200, allSeeing: true, noBack: true, blood: '#8a70b0',
    attacks: [{ id: 'swoop', range: 150, vrange: 150, windup: 0.44, active: 0.42, recover: 0.55, cd: 2.2, tele: 'y', dmg: 9, sound: 'screech',
      tick: (e, g, dt, ph, A) => {
        const p = g.player;
        if (ph === 'windup') { e.vx = approach(e.vx, 0, 600 * dt); e.vy = approach(e.vy, -30, 600 * dt); if (A.t < A.a.windup * 0.75 || !A.dir) { const dx = p.x - e.x, dy = p.y - p.h * 0.5 - (e.y - 6), d = Math.hypot(dx, dy) || 1; A.dir = [dx / d, dy / d]; } }
        else if (ph === 'active') {
          e.vx = A.dir[0] * 340; e.vy = A.dir[1] * 340;
          if (!A.hit && Math.abs(p.x - e.x) < 14 && e.y - 6 > p.y - p.h - 6 && e.y - 6 < p.y + 6) { const r = hurtPlayer(g, { dmg: A.a.dmg * e.dmgMul, dir: Math.sign(A.dir[0]) || 1, x: e.x, attacker: e, kb: 150 }); if (r && r !== 'dodge') A.hit = true; if (r === 'parry') e.atk = null; }
          if (e.hitWall || e.hitCeil || e.onGround) A.t = A.a.windup + A.a.active;
        } else { e.vx = approach(e.vx, 0, 500 * dt); e.vy = approach(e.vy, -70, 500 * dt); }
      } }],
  },
  skitter: {
    name: 'Skitterling', brain: 'walker', w: 12, h: 9, hp: 14, speed: 118, poise: 4, brass: 2, drops: true, sight: 200, keep: 30, noBack: true, blood: '#b0e890', res: 0.06,
    attacks: [{ id: 'hop', range: 78, vrange: 40, windup: 0.26, active: 0.1, recover: 0.45, cd: 1.3, tele: 'none', dmg: 7, sound: 'hop',
      release: (e, g, A) => { e.vx = e.facing * 215; e.vy = -235; e.onGround = false; A.hold = true; },
      tick: (e, g, dt, ph, A) => {
        if (ph !== 'hold' && ph !== 'active') return;
        const p = g.player;
        if (!A.hit && Math.abs(p.x - e.x) < 12 && e.y > p.y - p.h && e.y - e.h < p.y) { const r = hurtPlayer(g, { dmg: A.a.dmg * e.dmgMul, dir: e.facing, x: e.x, attacker: e, kb: 110, lift: 80 }); if (r && r !== 'dodge') A.hit = true; if (r === 'parry') { e.atk = null; return; } }
        if (ph === 'hold' && e.onGround && A.t > A.a.windup + 0.12) { A.hold = false; A.t = A.a.windup + A.a.active; }
      } }],
  },
  spitter: {
    name: 'Brine Polyp', brain: 'ceiling', w: 16, h: 22, hp: 30, speed: 0, poise: 999, brass: 5, flying: true, rooted: true, sight: 270, vsight: 260, allSeeing: true, noBack: true, blood: '#9dff6a',
    attacks: [{ id: 'spit', range: 270, vrange: 280, windup: 0.6, active: 0.05, recover: 0.5, cd: 2.5, tele: 'r', sound: 'spit',
      release: (e, g) => { const p = g.player, sx = e.x, sy = e.y - 2, v = lobVelocity(sx, sy, p.x + p.vx * 0.25, p.y - 6, 620, 0.5, 1.0);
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
function brainWalker(e, g, dt) {
  const p = g.player, def = e.def;
  const dx = p.x - e.x, dy = p.y - e.y, adx = Math.abs(dx);
  e.want = 0;
  if (e.atk) { e.runAttack(dt); return; }
  if (!e.aggro) { e.look(dx, dy, adx); e.patrol(dt); return; }
  if (e.alertT > 0) { e.alertT -= dt; e.facing = Math.sign(dx) || e.facing; return; }
  e.loseInterest(dt, adx, dy);
  const want = Math.sign(dx) || e.facing;
  if (want !== e.facing) { e.turnT = (e.turnT || 0) + dt; if (e.turnT >= (def.turn ?? 0.14)) { e.facing = want; e.turnT = 0; } } else e.turnT = 0;
  if (e.gcd <= 0 && e.facing === want && !p.dead && e.onGround) {
    const a = e.pickAttack(adx, dy);
    if (a) { e.startAttack(a); return; }
  }
  const keep = def.keep ?? 22;
  let dir = 0;
  if (adx > keep + 6) dir = want; else if (adx < keep - 14) dir = -want;
  if (Math.abs(dy) > 60 && adx < 26) dir = 0;
  if (dir && !e.canStep(dir)) dir = 0;
  e.want = dir * def.speed * (e.enraged ? 1.25 : 1) * (e.st.frost > 0 ? 0.6 : 1);
}

function brainRanged(e, g, dt) {
  const p = g.player, def = e.def;
  const dx = p.x - e.x, dy = p.y - e.y, adx = Math.abs(dx);
  e.want = 0;
  if (e.atk) { e.runAttack(dt); return; }
  if (!e.aggro) { e.look(dx, dy, adx); e.patrol(dt); return; }
  if (e.alertT > 0) { e.alertT -= dt; e.facing = Math.sign(dx) || e.facing; return; }
  e.loseInterest(dt, adx, dy);
  const want = Math.sign(dx) || e.facing;
  e.facing = want;
  const los = e.hasLos();
  if (def.blink) {
    e.blinkCd = (e.blinkCd || 0) - dt;
    if (adx < 66 && Math.abs(dy) < 50 && e.blinkCd <= 0) { e.blinkAway(); return; }
  }
  if (e.gcd <= 0 && los && !p.dead && e.onGround) {
    const a = e.pickAttack(adx, dy);
    if (a) { e.startAttack(a); return; }
  }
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
    e.look(dx, p.y - e.y, adx);
    e.vx = approach(e.vx, 0, 200 * dt); e.vy = approach(e.vy, Math.sin(e.t * 2.2) * 12 + (e.home.y - e.y) * 0.8, 200 * dt);
    return;
  }
  if (e.alertT > 0) { e.alertT -= dt; e.facing = Math.sign(dx) || e.facing; e.vx *= 0.9; e.vy = approach(e.vy, -40, 300 * dt); return; }
  e.loseInterest(dt, adx, dy);
  e.facing = Math.sign(dx) || e.facing;
  const side = e.side || (e.side = Math.random() < 0.5 ? -1 : 1);
  if (Math.random() < dt * 0.25) e.side = -e.side;
  const tx = p.x + side * 66 + Math.sin(e.t * 1.7) * 14, ty = p.y - p.h - 26 + Math.sin(e.t * 2.6) * 10;
  const sp = def.speed * (e.st.frost > 0 ? 0.6 : 1);
  e.vx = approach(e.vx, clamp((tx - e.x) * 3, -sp, sp), 420 * dt);
  e.vy = approach(e.vy, clamp((ty - e.y + 6) * 3, -sp, sp), 420 * dt);
  if (e.gcd <= 0 && !p.dead && e.hasLos()) {
    const a = e.pickAttack(Math.hypot(dx, dy), 0);
    if (a) e.startAttack(a);
  }
}

function brainCeiling(e, g, dt) {
  const p = g.player;
  const dx = p.x - e.x, dy = p.y - e.y, adx = Math.abs(dx);
  e.aim = clamp(dx / 120, -1, 1);
  if (e.atk) { e.runAttack(dt); return; }
  if (!e.aggro) { if (dy > -10) e.look(dx, dy, adx); return; }
  if (e.alertT > 0) { e.alertT -= dt; return; }
  e.loseInterest(dt, adx, dy);
  if (e.gcd <= 0 && !p.dead && dy > 10 && e.hasLos()) {
    const a = e.pickAttack(adx, dy);
    if (a) e.startAttack(a);
  }
}

const BRAINS = { walker: brainWalker, ranged: brainRanged, flyer: brainFlyer, ceiling: brainCeiling };

// ------------------------------------------------------------------ the enemy
export class Enemy {
  constructor(g, type, s, defs = ENEMY_DEFS) {
    const def = defs[type];
    this.g = g; this.type = type; this.def = def;
    this.elite = !!s.elite; this.guardian = s.guardian || null;
    this.tier = Math.max(1, s.tier || g.run.tier);
    this.scale = this.elite ? 1.26 : 1;
    this.w = def.w * this.scale; this.h = def.h * this.scale;
    this.x = s.x; this.y = s.y; this.vx = 0; this.vy = 0; this.onGround = false; this.hitWall = 0;
    this.maxHp = Math.round(def.hp * hpScale(this.tier) * (this.elite ? 3.6 : 1));
    this.hp = this.maxHp;
    this.dmgMul = dmgScale(this.tier) * (this.elite ? 1.25 : 1);
    this.facing = Math.random() < 0.5 ? -1 : 1;
    this.st = newStatus();
    this.aggro = false; this.alertT = 0; this.bored = 0;
    this.poise = 0; this.guard = 0; this.guardFlash = 0; this.stun = 0; this.staggerT = 0;
    this.flash = 0; this.invuln = 0; this.lastHit = -9;
    this.cds = {}; this.gcd = rnd(0.2, 0.7);
    this.atk = null; this.t = rnd(0, 10); this.runPhase = rnd(0, 6); this.want = 0;
    this.home = { x: s.x, y: s.y }; this.patrolDir = 0; this.patrolT = rnd(0.5, 3);
    this.dead = false; this.deadT = 0; this.active = false; this.dotAcc = 0; this.room = s.room;
    this.attacks = def.attacks || [];
    if (this.elite) {
      this.def = { ...def, poise: def.poise * 2.4, kbResist: (def.kbResist ?? 1) * 0.45, name: 'Elite ' + def.name };
      if (def.brain === 'walker' || def.brain === 'ranged') this.attacks = [...this.attacks, ELITE_QUAKE];
    }
    if (def.init) def.init(this, s, g);
  }

  // ---- reactions used by the combat rules
  notice(force = false, quiet = false) {
    if (this.aggro || this.dead) return;
    this.aggro = true; this.alertT = force ? 0.1 : 0.4; this.bored = 0;
    this.alertShow = 0.7;
    if (!quiet) {
      this.g.audio.play('alert', 0.5);
      for (const o of this.g.enemies) if (o !== this && !o.aggro && !o.dead && o.active && Math.abs(o.x - this.x) < 150 && Math.abs(o.y - this.y) < 60) o.notice(false, true);
    }
  }
  stunFor(t) {
    if (this.dead) return;
    if (this.def.boss) t *= 0.55;
    this.stun = Math.max(this.stun, t); this.atk = null; this.want = 0;
    if (!this.aggro) this.notice(true, true);
  }
  stagger(t, heavy) {
    if (this.dead) return;
    if (heavy) { this.stun = Math.max(this.stun, t); this.g.fx.text(this.x, this.y - this.h - 10, 'STAGGERED', { color: '#ffd76a', size: 8 }); this.g.audio.play('break'); }
    else this.staggerT = Math.max(this.staggerT, t);
    if (this.atk && this.atk.a.end) this.atk.a.end(this, this.g);
    this.atk = null; this.gcd = Math.max(this.gcd, 0.3);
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
    let brass = def.brass * (1 + 0.5 * (this.tier - 1)) * (this.elite ? 6 : 1) * rnd(0.8, 1.2);
    if (p.perks.has('scavenger')) brass *= 1.35;
    if (hasAffix(item, 'gilded')) brass *= 1.5;
    dropBrass(g, this.x, this.y - this.h / 2, Math.round(brass));
    const res = this.elite ? 5 + Math.round(this.tier) : def.boss ? 0 : Math.random() < (def.res ?? 0.16) ? 1 : 0;
    if (res) dropResonance(g, this.x, this.y - this.h / 2, res);
    if (!def.boss && Math.random() < 0.035) g.pickups.push({ type: 'food', x: this.x, y: this.y, t: 0 });
    const col = def.blood || '#9de8d8';
    g.fx.burst(this.x, this.y - this.h / 2, this.elite ? 30 : 16, { color: col, speed: 220, life: 0.6, size: 2.6, gravity: 700, collide: true });
    g.fx.burst(this.x, this.y - this.h / 2, 8, { color: '#ffffff', speed: 120, life: 0.25, glow: true, gravity: 0 });
    g.fx.ring(this.x, this.y - this.h / 2, { r: this.elite ? 50 : 26, color: col, life: 0.22, width: 2 });
    g.audio.play(this.elite ? 'killBig' : 'kill');
    if (h.src !== 'dot') g.fx.stop(this.elite ? 0.12 : 0.05);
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
  look(dx, dy, adx) {
    const p = this.g.player, def = this.def;
    if (p.dead) return;
    if (adx > (def.sight ?? 220) || Math.abs(dy) > (def.vsight ?? 78)) return;
    if (adx > 46 && Math.sign(dx) !== this.facing && !def.allSeeing) return;
    if (this.hasLos()) this.notice();
  }
  loseInterest(dt, adx, dy) {
    if (adx > 520 || Math.abs(dy) > 230 || this.g.player.dead) { this.bored += dt; if (this.bored > 2.5) { this.aggro = false; this.bored = 0; } } else this.bored = 0;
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
  patrol(dt) {
    if (this.def.brain !== 'walker' && this.def.brain !== 'ranged') return;
    this.patrolT -= dt;
    if (this.patrolT <= 0) { this.patrolT = rnd(1.4, 3.6); this.patrolDir = this.patrolDir ? 0 : (Math.random() < 0.5 ? -1 : 1); }
    let dir = this.patrolDir;
    if (dir && (!this.canStep(dir) || (this.x - this.home.x) * dir > 80)) { this.patrolDir = -dir; dir = 0; this.patrolT = Math.min(this.patrolT, 0.8); }
    if (dir) this.facing = dir;
    this.want = dir * this.def.speed * 0.42;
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
  pickAttack(adx, dy) {
    let best = null, bw = 0;
    for (const a of this.attacks) {
      if ((this.cds[a.id] || 0) > 0 || a.chainOnly) continue;
      if (adx > a.range * (this.scale > 1 ? 1.1 : 1) || adx < (a.min || 0) || Math.abs(dy) > (a.vrange ?? 44)) continue;
      if (a.can && !a.can(this, this.g)) continue;
      const w = (a.w ?? 1) * (0.5 + Math.random());
      if (w > bw) { bw = w; best = a; }
    }
    return best;
  }
  startAttack(a) {
    this.atk = { a, t: 0, hit: false, released: false, hold: false };
    this.cds[a.id] = (a.cd ?? 1.5) * (this.enraged ? 0.7 : 1);
    this.want = 0;
    if (a.start) a.start(this, this.g, this.atk);
    if (a.tele !== 'none') this.g.audio.play(a.tele === 'r' ? 'telegraphRed' : 'telegraph', 0.55);
  }
  runAttack(dt) {
    const g = this.g, p = g.player, A = this.atk, a = A.a;
    A.t += dt * (this.enraged ? 1.15 : 1) * (this.st.frost > 0 ? 0.7 : 1);
    const w = a.windup, act = a.active ?? 0.12, rec = a.recover ?? 0.5;
    if (A.t < w) {
      if (A.t < w * (a.track ?? 0.6) && !a.noTurn) this.facing = Math.sign(p.x - this.x) || this.facing;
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
      this.atk = null; this.gcd = a.gcd ?? 0.4;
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
      if (!this.def.boss) { if (a.end) a.end(this, g); this.atk = null; }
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
    if (this.dead) { this.deadT += dt; this.vy += 900 * dt; this.x += this.vx * dt; this.y += this.vy * dt; return; }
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
    this.want = 0;
    const frozen = st.frozen > 0;
    if (frozen) { if (this.atk && this.atk.a.end) this.atk.a.end(this, g); this.atk = null; }
    else if (this.stun > 0) { this.stun -= dt; }
    else if (this.staggerT > 0) { this.staggerT -= dt; }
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
      const want = (frozen || st.root > 0) ? 0 : this.want;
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

  // ---- drawing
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
  draw(ctx, g) {
    const def = this.def;
    const alpha = this.dead ? clamp(1 - this.deadT / 0.4, 0, 1) : 1;
    if (alpha <= 0) return;
    const frozen = this.st.frozen > 0;
    const A = this.atk;
    let flash = frozen ? 0.8 : this.flash > 0.05 ? this.flash : 0, flashColor = frozen ? '#9adfff' : '#ffffff';
    if (!flash && A && A.t < A.a.windup && A.a.tele !== 'none') {
      const left = A.a.windup - A.t;
      if (left < 0.16) { flash = 0.7; flashColor = A.a.tele === 'r' ? '#ff5a4a' : '#ffe066'; }
    }
    if (!flash && this.guardFlash > 0) { flash = 0.5; flashColor = '#dfe8f4'; }
    if (!flash && this.st.root > 0) { flash = 0.3; flashColor = '#dfe8f4'; }
    let head = null;
    if (def.brain === 'flyer') {
      drawGloomwing(ctx, this.x, this.y - 6, this.facing, this.t, { alpha, flash: flash > 0.4, fast: !!A, eye: A && A.t < A.a.windup ? '#ff5a4a' : undefined });
    } else if (def.brain === 'ceiling') {
      drawSpitter(ctx, this.x, this.anchorY, this.t, { alpha, flash: flash > 0.4, aim: this.aim || 0, puff: A && A.t < A.a.windup ? A.t / A.a.windup : 0 });
    } else if (!def.look) {
      drawSkitter(ctx, this.x, this.y, this.facing, this.t, { alpha, flash: flash > 0.4, moving: Math.abs(this.vx) > 10, air: !this.onGround, crouch: A && A.t < A.a.windup ? A.t / A.a.windup : 0 });
    } else {
      const L = LOOKS[def.look];
      const pz = this.pose(L);
      this.lastPose = pz;
      if (this.dead) { pz.rot = -this.deadT * 5 * Math.sign(this.vx || 1) * this.facing; pz.pivotY = -this.h * 0.4; }
      const f = { x: this.x, y: this.y, facing: this.facing, look: L, pose: pz, flash, flashColor, alpha, weapon: def.weapon, offhand: def.offhand, shield: def.shield, t: this.t, vx: this.vx, vy: this.vy, scale: this.scale, hot: this.enraged,
        shieldColor: '#6f7986', shieldFlash: this.guardFlash > 0 ? 0.7 : 0 };
      if (def.shield && !this.dead) { pz.shieldUp = this.blocks(null, -this.facing) ? 1 : 0; if (pz.shieldUp) { pz.handB = [8, 2]; pz.off = 0; } }
      if (def.offhand === 'bow' && A && A.a.anim === 'shoot') { pz.off = A.aim ? clamp(Math.atan2(Math.sin(A.aim), Math.abs(Math.cos(A.aim))), -1, 1) : 0; pz.handB = [9, -1 + pz.off * 5]; pz.handF = [9 - (pz.draw || 0) * 8, -1 + pz.off * 2]; }
      if (this.elite && !this.dead) {
        // a coloured halo marks an elite
        const col = this.guardian ? '#58d6c9' : '#ff5a8a';
        for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1]]) drawFigure(ctx, { ...f, x: this.x + ox, y: this.y + oy, flash: 1, flashColor: col, alpha: 0.55 + Math.sin(this.t * 6) * 0.15 });
      }
      head = drawFigure(ctx, f);
      if (A && A.a.aimLine && A.t < A.a.windup && A.aim !== undefined) {
        const k = A.t / A.a.windup, sx = this.x + this.facing * 10, sy = this.y - this.h * 0.62;
        ctx.globalAlpha = 0.25 + 0.6 * k; ctx.strokeStyle = k > 0.72 ? '#ffffff' : '#ffe066'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(A.aim) * 260, sy + Math.sin(A.aim) * 260); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
    }
    if (this.dead) return;
    const topY = (head ? head.headY : (def.brain === 'ceiling' ? this.y + 4 : this.y - this.h)) - 9;
    const topX = head ? head.headX : this.x;
    // wind-up glint: the instant to read
    if (A && A.t < A.a.windup && A.a.tele !== 'none') {
      const k = clamp(A.t / 0.3, 0, 1), col = A.a.tele === 'r' ? '#ff4a4a' : '#ffe066';
      const r = 3 + 6 * Math.sin(k * Math.PI) + (A.a.windup - A.t < 0.16 ? 2 : 0);
      const gx = Math.round(topX), gy = Math.round(topY - 2);
      ctx.fillStyle = col; ctx.beginPath();
      ctx.moveTo(gx, gy - r); ctx.lineTo(gx + r * 0.28, gy - r * 0.28); ctx.lineTo(gx + r, gy); ctx.lineTo(gx + r * 0.28, gy + r * 0.28);
      ctx.lineTo(gx, gy + r); ctx.lineTo(gx - r * 0.28, gy + r * 0.28); ctx.lineTo(gx - r, gy); ctx.lineTo(gx - r * 0.28, gy - r * 0.28); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(gx - 1, gy - 1, 2, 2);
    } else if (this.alertShow > 0 && this.alertT > 0) {
      ctx.fillStyle = '#07090d'; ctx.fillRect(Math.round(topX) - 2, Math.round(topY) - 9, 4, 10);
      ctx.fillStyle = '#ffe066'; ctx.fillRect(Math.round(topX) - 1, Math.round(topY) - 8, 2, 5); ctx.fillRect(Math.round(topX) - 1, Math.round(topY) - 2, 2, 2);
    }
    if (this.stun > 0) {
      for (let i = 0; i < 3; i++) { const a = this.t * 5 + i * TAU / 3; ctx.fillStyle = '#ffe066'; ctx.fillRect(Math.round(topX + Math.cos(a) * 8) - 1, Math.round(topY + 4 + Math.sin(a) * 2.5) - 1, 2, 2); }
    }
    if (frozen) {
      ctx.globalAlpha = 0.35; ctx.fillStyle = '#bfefff';
      ctx.fillRect(Math.round(this.x - this.w / 2 - 3), Math.round(this.y - this.h - 3), Math.round(this.w + 6), Math.round(this.h + 3)); ctx.globalAlpha = 1;
    }
  }
}
