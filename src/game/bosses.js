// The keepers of the citadel. Pattern fights: every move has a tell and an answer.
import { clamp, rnd, approach } from '../core/util.js';
import { T, isSolidTile } from '../world/tiles.js';
import { hurtPlayer } from './combat.js';
import { Enemy, spawnShock } from './enemies.js';
import { boxHitsSolid } from './physics.js';

function slagRain(e, g, n, spread = 230) {
  const p = g.player, A = e.arena;
  for (let i = 0; i < n; i++) {
    const x = clamp(i === 0 ? p.x : p.x + rnd(-spread, spread), A.x0 + 12, A.x1 - 12);
    g.addZone({ type: 'sigil', x, y: g.groundAt(x, A.y0 + 30), r: 17, h: 300, delay: 0.85 + i * 0.2, life: 4, dmg: 17 * e.dmgMul, attacker: e, color: '#ff8a3a', fire: 2.2, shake: 2, sound: 'explode' });
  }
}

const FOUNDER_ATTACKS = [
  { id: 'sweep', range: 118, vrange: 100, windup: 0.56, active: 0.16, recover: 0.3, cd: 2.4, w: 3, tele: 'y', dmg: 19, reach: 76, a0: -2.6, a1: 1.1, heavy: true, twoHand: true, lunge: 180, next: 'sweep2', gcd: 0 },
  { id: 'sweep2', chainOnly: true, windup: 0.44, active: 0.16, recover: 1.05, tele: 'y', dmg: 21, reach: 80, a0: 1.3, a1: -2.4, heavy: true, twoHand: true, lunge: 210, gcd: 0.5 },
  { id: 'slam', range: 126, vrange: 100, windup: 0.86, active: 0.14, recover: 1.15, cd: 3.4, w: 3, tele: 'r', dmg: 28, reach: 72, a0: -3.1, a1: 1.5, heavy: true, twoHand: true, gcd: 0.5,
    release: (e, g) => { spawnShock(e, g, 15 * e.dmgMul, 265); g.fx.addShake(10); g.fx.debris(e.x + e.facing * 60, e.y - 2, 14, g.palette.brick); if (e.phase2) slagRain(e, g, 3); } },
  { id: 'leap', range: 470, min: 160, vrange: 220, windup: 0.62, active: 0.1, recover: 0.95, cd: 5.5, w: 2, tele: 'r', dmg: 0, sound: 'swingHeavy', anim: 'thrust', gcd: 0.5,
    release: (e, g, A) => { const p = g.player, tf = 0.84; e.vx = clamp((p.x - e.x) / tf, -540, 540); e.vy = -0.5 * 1700 * tf; e.onGround = false; A.hold = true; },
    tick: (e, g, dt, ph, A) => {
      if (ph !== 'hold' || !e.onGround || A.t < A.a.windup + 0.2) return;
      A.hold = false; A.t = A.a.windup + A.a.active; e.vx = 0;
      spawnShock(e, g, 15 * e.dmgMul, 275);
      g.fx.ring(e.x, e.y - 4, { r: 84, color: '#ffb060', life: 0.3, width: 4 }); g.fx.addShake(12); g.fx.debris(e.x, e.y - 2, 18, g.palette.brick);
      const p = g.player;
      if (Math.abs(p.x - e.x) < 62 && p.y > e.y - 50) hurtPlayer(g, { dmg: 26 * e.dmgMul, x: e.x, attacker: e, unblockable: true, kb: 300, lift: 260 });
      if (e.phase2) slagRain(e, g, 2);
    } },
  { id: 'charge', can: (e) => e.phase2, range: 480, min: 130, vrange: 70, windup: 0.95, active: 1.4, recover: 0.5, cd: 8, w: 2.2, tele: 'r', dmg: 25, reach: 16, dash: 400, up: 76, kb: 340, lift: 220, slash: false, anim: 'thrust', sound: 'roar', gcd: 0.4,
    tick: (e, g, dt, ph, A) => {
      if (ph !== 'active') return;
      if (Math.random() < 0.8) g.fx.dust(e.x - e.facing * 16, e.y, 2);
      if (e.hitWall) {
        // a wall stops him cold: the big opening of the fight
        A.t = 99; e.atk = null; e.vx = -e.facing * 120; e.stun = 2.3; e.gcd = 0.5;
        g.fx.addShake(12); g.fx.debris(e.x + e.facing * 20, e.y - 40, 20, g.palette.brick); g.audio.play('slam');
        g.fx.text(e.x, e.y - e.h - 10, 'STUNNED', { color: '#ffd76a', size: 9 });
        slagRain(e, g, 3, 160);
      }
    } },
  { id: 'rain', can: (e) => e.phase2, range: 700, vrange: 320, windup: 1.0, active: 0.1, recover: 0.6, cd: 12, w: 1.3, tele: 'r', anim: 'cast', sound: 'roar', gcd: 0.3, release: (e, g) => slagRain(e, g, 8) },
  { id: 'roar', chainOnly: true, windup: 1.2, active: 0.1, recover: 0.5, tele: 'none', anim: 'cast', sound: 'roar', gcd: 0.2,
    start: (e, g) => { e.invuln = 1.5; g.fx.addShake(8); g.fx.slow(0.5, 0.4); g.toast('The furnace wakes.'); },
    tick: (e, g, dt, ph) => { if (ph === 'windup' && Math.random() < 0.8) g.fx.embers(e.x + rnd(-20, 20), e.y - rnd(10, e.h), 1, '#ff8a3a'); },
    release: (e, g) => {
      e.phase2 = true; e.enraged = true;
      g.fx.ring(e.x, e.y - e.h / 2, { r: 200, color: '#ff8a3a', life: 0.5, width: 5 }); g.fx.flash('#ff8a3a', 0.35); g.fx.addShake(12);
      const p = g.player; if (Math.abs(p.x - e.x) < 150) { p.bx = Math.sign(p.x - e.x || 1) * 340; p.vy = -200; }
      slagRain(e, g, 6);
    } },
];

const HIERO_ATTACKS = [
  { id: 'cut', range: 100, vrange: 90, windup: 0.5, active: 0.14, recover: 0.25, cd: 2.2, w: 3, tele: 'y', dmg: 20, reach: 68, a0: -2.4, a1: 1.0, twoHand: true, lunge: 150, next: 'cut2', gcd: 0 },
  { id: 'cut2', chainOnly: true, windup: 0.36, active: 0.14, recover: 0.25, tele: 'y', dmg: 20, reach: 70, a0: 1.2, a1: -2.2, twoHand: true, lunge: 170, next: 'pierce', gcd: 0 },
  { id: 'pierce', chainOnly: true, windup: 0.52, active: 0.14, recover: 1.0, tele: 'r', dmg: 28, reach: 96, anim: 'thrust', lunge: 280, up: 60, slash: false, gcd: 0.5 },
  { id: 'volley', range: 560, min: 90, vrange: 280, windup: 0.66, active: 0.1, recover: 0.6, cd: 4.6, w: 2, tele: 'y', anim: 'cast', sound: 'cast', gcd: 0.45,
    release: (e, g) => {
      const p = g.player, sx = e.x + e.facing * 14, sy = e.y - e.h * 0.8;
      const base = Math.atan2(p.y - 18 - sy, p.x - sx), n = 2 + e.phase;
      for (let i = 0; i < n; i++) { const a = base + (i - (n - 1) / 2) * 0.2; g.shoot({ kind: 'gold', owner: 'enemy', x: sx, y: sy, vx: Math.cos(a) * 255, vy: Math.sin(a) * 255, dmg: 14 * e.dmgMul, life: 2.8, attacker: e }); }
    } },
  { id: 'toll', range: 700, vrange: 320, windup: 0.98, active: 0.1, recover: 0.75, cd: 7.5, w: 1.6, tele: 'r', anim: 'cast', sound: null, gcd: 0.5,
    release: (e, g) => {
      for (let k = 0; k < e.phase; k++) g.addZone({ type: 'ring', x: e.x, y: e.y - e.h * 0.5, speed: 250, max: 470, rad: -k * 135, dmg: 21 * e.dmgMul, life: 6, attacker: e, color: '#ffd76a' });
      g.audio.play('bell', 1, 0.7); g.fx.addShake(7); g.fx.bump(0.03);
    } },
  { id: 'pillars', can: (e) => e.phase >= 2, range: 700, vrange: 320, windup: 0.82, active: 0.1, recover: 0.85, cd: 9.5, w: 1.5, tele: 'r', anim: 'cast', sound: 'cast', gcd: 0.5,
    release: (e, g) => {
      const A = e.arena, gap = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < 24; i++) {
        const x = e.x + e.facing * (54 + i * 42);
        if (x < A.x0 + 8 || x > A.x1 - 8) break;
        if (i % 5 === gap) continue;                     // the safe lane
        g.addZone({ type: 'sigil', x, y: g.groundAt(x, A.y0 + 30), r: 15, h: 320, delay: 0.6 + i * 0.09, life: 4, dmg: 19 * e.dmgMul, attacker: e, color: '#9ec0ff', shake: 1, sound: 'pillar' });
      }
    } },
  { id: 'wisps', can: (e) => e.phase >= 3, range: 700, vrange: 320, windup: 0.7, active: 0.1, recover: 0.5, cd: 10, w: 1.2, tele: 'y', anim: 'cast', sound: 'cast', gcd: 0.4,
    release: (e, g) => { for (let i = 0; i < 3; i++) g.shoot({ kind: 'wisp', owner: 'enemy', x: e.x + (i - 1) * 18, y: e.y - e.h - 6, vx: (i - 1) * 70, vy: -120, homing: 2.2, accel: 70, maxSpeed: 170, dmg: 11 * e.dmgMul, life: 5, attacker: e }); } },
  { id: 'step', range: 700, vrange: 320, windup: 0.34, active: 0.05, recover: 0.12, cd: 5.2, w: 1.3, tele: 'none', anim: 'cast', sound: null, gcd: 0.05, release: (e) => e.blinkTo() },
  { id: 'ascend', chainOnly: true, windup: 1.1, active: 0.1, recover: 0.4, tele: 'none', anim: 'cast', sound: null, gcd: 0.2,
    start: (e, g) => { e.invuln = 1.4; e.blinkTo((e.arena.x0 + e.arena.x1) / 2); g.fx.slow(0.5, 0.4); g.toast(e.phase === 1 ? 'The Great Bell stirs.' : 'The Great Bell answers.'); },
    release: (e, g) => {
      e.phase++; if (e.phase >= 3) e.enraged = true;
      g.fx.flash('#ffd76a', 0.35); g.fx.addShake(10);
      for (let k = 0; k < e.phase; k++) g.addZone({ type: 'ring', x: e.x, y: e.y - e.h * 0.5, speed: 250, max: 470, rad: -k * 135, dmg: 21 * e.dmgMul, life: 6, attacker: e, color: '#ffd76a' });
      g.audio.play('bell', 1, 0.6);
    } },
];

// Iron cages dropped from the gaol's ceiling onto where the hero stands, and around.
function cageDrop(e, g, n, spread = 200) {
  const p = g.player, A = e.arena;
  for (let i = 0; i < n; i++) {
    const x = clamp(i === 0 ? p.x : p.x + rnd(-spread, spread), A.x0 + 12, A.x1 - 12);
    g.addZone({ type: 'sigil', x, y: g.groundAt(x, A.y0 + 30), r: 16, h: 300, delay: 0.8 + i * 0.18, life: 4, dmg: 18 * e.dmgMul, attacker: e, color: '#b8c8d8', shake: 3, sound: 'slam' });
  }
}

// The Gaoler: a tower shield in front, so get behind him, break his guard, or punish his swings. At
// half health he throws the shield away and comes faster, raining cages.
const GAOLER_ATTACKS = [
  { id: 'bash', range: 74, vrange: 90, windup: 0.42, active: 0.14, recover: 0.5, cd: 2.2, w: 3, tele: 'y', dmg: 16, reach: 50, anim: 'thrust', lunge: 160, kb: 320, slash: false, gcd: 0.3 },
  { id: 'swing', range: 112, vrange: 100, windup: 0.6, active: 0.16, recover: 0.3, cd: 2.6, w: 3, tele: 'y', dmg: 21, reach: 74, a0: -2.6, a1: 1.1, heavy: true, lunge: 170, next: 'swing2', gcd: 0 },
  { id: 'swing2', chainOnly: true, windup: 0.42, active: 0.16, recover: 1.0, tele: 'y', dmg: 22, reach: 78, a0: 1.2, a1: -2.4, heavy: true, lunge: 200, gcd: 0.5 },
  { id: 'charge', range: 480, min: 140, vrange: 70, windup: 0.9, active: 1.3, recover: 0.5, cd: 7, w: 2, tele: 'r', dmg: 24, reach: 18, dash: 380, up: 70, kb: 340, lift: 200, slash: false, anim: 'thrust', sound: 'roar', gcd: 0.4,
    tick: (e, g, dt, ph, A) => {
      if (ph !== 'active') return;
      if (Math.random() < 0.8) g.fx.dust(e.x - e.facing * 16, e.y, 2);
      if (e.hitWall) {
        // the wall takes the shield's weight: he is stunned, open from both sides
        A.t = 99; e.atk = null; e.vx = -e.facing * 120; e.stun = 2.1; e.gcd = 0.5;
        g.fx.addShake(12); g.fx.debris(e.x + e.facing * 20, e.y - 40, 20, g.palette.brick); g.audio.play('slam');
        g.fx.text(e.x, e.y - e.h - 10, 'STUNNED', { color: '#ffd76a', size: 9 });
        cageDrop(e, g, 2, 140);
      }
    } },
  { id: 'cages', range: 700, vrange: 320, windup: 0.9, active: 0.1, recover: 0.6, cd: 9, w: 1.4, tele: 'r', anim: 'cast', sound: 'roar', gcd: 0.4, release: (e, g) => cageDrop(e, g, e.phase2 ? 5 : 3) },
  { id: 'keys', can: (e) => e.phase2, range: 520, min: 90, vrange: 260, windup: 0.55, active: 0.1, recover: 0.5, cd: 4.5, w: 2, tele: 'y', anim: 'throw', sound: 'swing', gcd: 0.4,
    release: (e, g) => {
      const p = g.player, sx = e.x + e.facing * 14, sy = e.y - e.h * 0.7;
      const base = Math.atan2(p.y - 20 - sy, p.x - sx);
      for (let i = -1; i <= 1; i++) { const a = base + i * 0.16; g.shoot({ kind: 'key', owner: 'enemy', x: sx, y: sy, vx: Math.cos(a) * 300, vy: Math.sin(a) * 300 - 60, gravity: 260, dmg: 13 * e.dmgMul, life: 2.4, attacker: e }); }
    } },
  { id: 'unshackle', chainOnly: true, windup: 1.2, active: 0.1, recover: 0.5, tele: 'none', anim: 'cast', sound: 'roar', gcd: 0.2,
    start: (e, g) => { e.invuln = 1.5; g.fx.addShake(8); g.fx.slow(0.5, 0.4); g.toast('The Gaoler throws down his shield.'); },
    release: (e, g) => {
      e.phase2 = true; e.enraged = true; e.shieldGone = true;
      g.fx.debris(e.x + e.facing * 16, e.y - 30, 24, '#6f7986'); g.fx.ring(e.x, e.y - e.h / 2, { r: 200, color: '#b8c8d8', life: 0.5, width: 5 }); g.fx.addShake(12);
      const p = g.player; if (Math.abs(p.x - e.x) < 150) { p.bx = Math.sign(p.x - e.x || 1) * 340; p.vy = -200; }
      cageDrop(e, g, 6);
    } },
];

export const BOSS_DEFS = {
  founder: { id: 'founder', name: 'The Bellfounder', title: 'Maker of the Great Bell', look: 'founder', boss: true, w: 40, h: 82, hp: 1500, speed: 50, poise: 330, superArmor: true, kbResist: 0, brass: 160, weapon: 'hammer', turn: 0.3, keep: 78, blood: '#ffb060', noBack: true, attacks: FOUNDER_ATTACKS },
  gaoler: { id: 'gaoler', name: 'The Gaoler', title: 'Keeper of the Iron Tongue', look: 'gaoler', boss: true, w: 34, h: 74, hp: 1550, speed: 46, poise: 340, guard: 240, superArmor: true, kbResist: 0, brass: 0, weapon: 'mace', shield: 'tower', turn: 0.55, keep: 66, blood: '#c8d8e8', noBack: true, attacks: GAOLER_ATTACKS, phaseAt: 0.5, phaseMove: 'unshackle' },
  hierophant: { id: 'hierophant', name: 'The Hierophant', title: 'He Who Rings', look: 'hierophant', boss: true, w: 26, h: 72, hp: 1450, speed: 58, poise: 300, superArmor: true, kbResist: 0, brass: 300, weapon: 'staff', turn: 0.22, keep: 70, blood: '#ffd76a', noBack: true, attacks: HIERO_ATTACKS },
};

export class Boss extends Enemy {
  constructor(g, type, s) {
    super(g, type, { ...s, elite: false }, BOSS_DEFS);
    const room = g.level.rooms[s.room];
    // the arena's top is the first open row under the room's rock roof (the template carries rock above it)
    const L = g.level, mx = room.x + (room.w >> 1);
    let top = room.y + 1;
    while (top < room.y + room.h - 2 && isSolidTile(L.tile(mx, top))) top++;
    this.arena = { x0: (room.x + 1) * T + this.w / 2, x1: (room.x + room.w - 1) * T - this.w / 2, y0: top * T, y1: (room.y + room.h - 1) * T };
    this.awake = false; this.phase = 1; this.phase2 = false; this.introT = 0;
    this.facing = -1; this.aggro = false; this.ignoreOneWay = true;
  }
  notice() { if (!this.awake) this.wake(); }
  wake() {
    if (this.awake) return;
    this.awake = true; this.aggro = true; this.introT = 1.3;
    this.g.startBoss(this);
  }
  blinkTo(tx) {
    const g = this.g, p = g.player, L = g.level, A = this.arena;
    const from = { x: this.x, y: this.y };
    let x = tx;
    if (x === undefined) {
      const side = Math.random() < 0.65 ? -p.facing : p.facing;
      x = p.x + side * rnd(120, 170);
      if (x < A.x0 + 10 || x > A.x1 - 10) x = p.x - side * rnd(120, 170);
    }
    x = clamp(x, A.x0 + 10, A.x1 - 10);
    const y = g.groundAt(x, A.y1 - 60);
    if (boxHitsSolid(L, x - this.w / 2, y - this.h, x + this.w / 2, y, L.blockers)) return;
    this.x = x; this.y = y; this.vx = 0; this.vy = 0;
    this.facing = Math.sign(p.x - x) || 1;
    for (const q of [from, this]) g.fx.burst(q.x, q.y - this.h / 2, 22, { color: '#9ec0ff', speed: 130, life: 0.45, gravity: -40, glow: true });
    g.fx.beam({ x0: from.x, y0: from.y - this.h / 2, x1: x, y1: y - this.h / 2, color: '#9ec0ff', width: 7, life: 0.2 });
    g.audio.play('blink', 0.8, 0.8);
  }
  think(dt) {
    const g = this.g, p = g.player, def = this.def;
    const dx = p.x - this.x, dy = p.y - this.y, adx = Math.abs(dx);
    this.want = 0;
    if (this.atk) { this.runAttack(dt); return; }
    if (!this.awake) { if (adx < 260 && Math.abs(dy) < 200 && !p.dead) this.wake(); return; }
    if (this.introT > 0) { this.introT -= dt; this.facing = Math.sign(dx) || this.facing; return; }
    if (p.dead) return;
    // phase changes
    const frac = this.hp / this.maxHp;
    if (this.type === 'founder' && !this.phase2 && frac < 0.55 && this.onGround) { this.startAttack(this.attacks.find((a) => a.id === 'roar')); return; }
    if (this.def.phaseMove && !this.phase2 && frac < this.def.phaseAt && this.onGround) { this.startAttack(this.attacks.find((a) => a.id === this.def.phaseMove)); return; }
    if (this.type === 'hierophant' && this.onGround && ((this.phase === 1 && frac < 0.66) || (this.phase === 2 && frac < 0.33))) { this.startAttack(this.attacks.find((a) => a.id === 'ascend')); return; }
    const want = Math.sign(dx) || this.facing;
    if (want !== this.facing) { this.bTurn = (this.bTurn || 0) + dt; if (this.bTurn >= def.turn) { this.facing = want; this.bTurn = 0; } } else this.bTurn = 0;
    if (this.gcd <= 0 && this.facing === want && this.onGround) {
      const a = this.pickAttack(adx, dy);
      if (a) { this.startAttack(a); return; }
    }
    if (adx > def.keep && this.canStep(want)) this.want = want * def.speed * (this.enraged ? 1.25 : 1);
  }
  // The kit's boss deck: actions are dealt from a shuffled deck, never the same one twice in a row.
  // An action out of range goes back under the deck; when every action is cooling down the boss waits 1 s.
  pickAttack(adx, dy) {
    const pool = this.attacks.filter((a) => !a.chainOnly && !a.phaseOnly && a.id !== 'roar' && a.id !== 'ascend' && a.id !== this.def.phaseMove && (!a.can || a.can(this, this.g)));
    if (!pool.length) return null;
    if (pool.every((a) => (this.cds[a.id] || 0) > 0)) { this.gcd = Math.max(this.gcd, 1); return null; }
    const usable = (a) => (this.cds[a.id] || 0) <= 0 && adx <= a.range && adx >= (a.min || 0) && Math.abs(dy) <= (a.vrange ?? 44);
    for (let pass = 0; pass < 2; pass++) {
      // a fresh deck when it runs out, or when nothing left in it fits where the hero stands
      if (pass === 1 || !this.deck || !this.deck.length) {
        this.deck = pool.map((a) => a.id);
        for (let i = this.deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]]; }
      }
      for (let k = this.deck.length - 1; k >= 0; k--) {
        const a = pool.find((x) => x.id === this.deck[k]);
        if (!a) { this.deck.splice(k, 1); continue; }
        if ((a.id === this.lastAct && pool.length > 1) || !usable(a)) continue;
        this.deck.splice(k, 1); this.lastAct = a.id;
        return a;
      }
    }
    return null;
  }
  // a shield only guards while he still holds it
  blocks(h, dir) { return !this.shieldGone && super.blocks(h, dir); }
  die(h, item) {
    if (this.dead) return;
    super.die(h, item);
    this.g.onBossDeath(this);
  }
}
