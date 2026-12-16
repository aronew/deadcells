// The Sexton: movement, combat actions and the pose that the rig draws.
import { clamp, approach, lerp, sign, rnd, TAU } from '../core/util.js';
import { T, isSolidTile, isLadderTile, isOneWayTile, LADDER_TOP, BREAKABLE, CRACKED, F_LIQUID, SPIKE } from '../world/tiles.js';
import { MOVE } from './tuning.js';
import { moveBody, boxHitsSolid, ladderCentreX, touchesSpike, rayDist, lineOfSight, findLedge } from './physics.js';
import { stepBody, holdPush, trackFall, LIQUID_SLOW } from './kinematics.js';
import { ITEMS, STATS, RARITY, hasAffix, itemMult, adjLevel, itemCooldown } from './items.js';
import { SCALE, heroLife, itemDamageBonus, FLASK, RALLY } from './scaling.js';
import { hitEnemy, blast, hurtPlayer, newStatus, tickStatus, wallBehind } from './combat.js';
import { LOOKS, poseIdle, poseRun, poseAir, poseRoll, poseClimb, poseHurt, poseDrink, poseGuard, poseLedge, poseSlam, poseSwing, poseCast, poseThrow, blendPose, swingAngle } from '../render/rig.js';
import { PAL, smearShape } from '../render/vfx.js';

const ROLL_H = 18;

// The palette of a weapon's smear: gold for the rarest, the element it carries, else the weapon's own
// (the sabre white and cyan, heavy weapons orange, ...). render/vfx.js has the colours.
const OWN = { sabre: PAL.sabre, fangs: PAL.fangs, maul: PAL.heavy, pike: PAL.pike, needle: PAL.needle, lash: PAL.lash, cleaver: PAL.heavy };
function bladeColour(item) {
  const d = item.def, st = d.moves && d.moves.find((m) => m.status)?.status;
  if (item.rarity >= 3) return PAL.gold;
  if (hasAffix(item, 'addBurn') || st?.burn) return PAL.burn;
  if (hasAffix(item, 'addFrost') || st?.frost) return PAL.frost;
  if (hasAffix(item, 'addBleed') || st?.bleed) return PAL.bleed;
  return OWN[d.hold] || (d.cat === 'heavy' ? PAL.heavy : PAL.steel);
}
// The way the blade is travelling when it meets someone, as an angle on screen.
function cutAngle(m, t, f) {
  if (m.anim === 'thrust' || m.anim === 'whip') return f > 0 ? 0 : Math.PI;
  const a = swingAngle(m, t), d = Math.sign(m.a1 - m.a0) || 1;
  return Math.atan2(Math.cos(a) * d, -f * Math.sin(a) * d);
}

export class Player {
  constructor(g) {
    this.g = g;
    this.x = 0; this.y = 0; this.w = MOVE.bodyW; this.h = MOVE.bodyH; this.vx = 0; this.vy = 0; this.bx = 0;
    this.onGround = false; this.onOneWay = false; this.dropY = null; this.hitWall = 0;
    this.facing = 1;
    this.state = 'normal'; this.stateT = 0;
    this.maxHp = 100; this.hp = 100; this.rally = 0; this.rallyGrace = 0; this.flaskCd = 0;
    this.barrier = 0; this.barrierT = 0; this.barrierCd = 0;
    this.stats = { fervor: 0, cunning: 0, resolve: 0 }; this.scrolls = 0;
    this.weapons = [null, null]; this.skills = [null, null];
    this.perks = new Set();
    this.flask = 1; this.flaskMax = 1;
    this.brass = 0; this.resonance = 0;
    this.curse = 0;
    this.st = newStatus();
    this.def = { boss: false };
    this.reset();
  }
  reset() {
    this.coyote = 0; this.airJumps = 1; this.holdLeft = 0; this.ramp = 0; this.rampDir = 0; this.bx = 0;
    this.dropY = null; this.fallTop = undefined; this.ignoreOneWay = false; this.ladderLock = 0; this.ctlLock = 0; this.downTap = 0;
    this.killHeat = 0; this.rollMore = 0; this.stunT = 0;
    this.rollCd = 0; this.invuln = 0; this.hurtT = 0; this.bumpT = 0; this.dead = false; this.deadT = 0; this.cornerNudge = true;
    this.atk = null; this.combo = 0; this.comboT = 0; this.comboHits = 0;
    this.afterRoll = 0; this.riposte = 0; this.critNext = 0; this.rage = 0; this.haste = 0;
    this.runPhase = 0; this.animT = 0; this.landT = 0; this.castT = 0; this.castKind = '';
    this.jumpT = 9; this.turnT = 9; this.brakeT = 9; this.djT = 9; this.plungeT = 9; this.landK = 0;   // clocks for the drawn animations
    this.parryFlash = 0; this.blockFlash = 0; this.mercyT = 0; this.unhit = 0;
    this.pose = null; this.prevPose = null; this.blendT = 0; this.lastAnim = '';
    this.ledge = null; this.secondWindUsed = false; this.perfectDodged = false;
    this.liquidT = 0; this.safeX = this.x; this.safeY = this.y; this.fallPeak = 0;
    this.state = 'normal'; this.stateT = 0; this.h = MOVE.bodyH; this.vx = 0; this.vy = 0; this.fallTop = this.y;
  }

  // ------------------------------------------------------------ numbers
  // [m] a weapon's tier is the higher of its stats' tiers (1 + scrolls read); hero damage x1.15 a tier
  statTier(stats) {
    let best = 0;
    for (const s of stats) best = Math.max(best, this.stats[s] || 0);
    return 1 + best;
  }
  statMult(stats) { return SCALE.hero(this.statTier(stats)); }
  // [m] the plunge, like the kit's trinkets, uses the average of the three tiers and the level's loot level
  bodyMult() {
    const st = this.stats, avg = 1 + Math.floor((st.fervor + st.cunning + st.resolve) / 3);
    return SCALE.hero(avg) * (1 + itemDamageBonus(Math.round(1 + 0.75 * (this.g.biome ? this.g.biome.depth || 0 : 0))));
  }
  recalc() {
    const ratio = this.hp / this.maxHp;
    // [m] health: 100 x the three stats' life multipliers, multiplied together (scaling.js)
    let m = heroLife(this.stats);
    if (this.perks.has('glassbell')) m *= 0.75;
    this.maxHp = Math.round(m);
    this.hp = Math.max(1, Math.round(this.maxHp * ratio));
    for (const w of this.weapons) if (w && w.def.ammo) {
      const max = w.def.ammo + (hasAffix(w, 'quiver') ? 2 : 0) + (this.perks.has('deepquiver') ? 2 : 0);
      if (max !== w.ammoMax) { w.ammo = Math.min(max, w.ammo + Math.max(0, max - w.ammoMax)); w.ammoMax = max; }
    }
  }
  addScroll(stat) {
    this.stats[stat]++;
    this.scrolls++;
    const before = this.maxHp;
    this.recalc();
    this.hp = Math.min(this.maxHp, this.hp + (this.maxHp - before) + Math.round(this.maxHp * 0.1));
  }
  heal(n) { this.hp = Math.min(this.maxHp, this.hp + n); }
  guardItem() { return this.weapons.find((w) => w && w.def.kind === 'shield') || null; }
  get speedMul() {
    // [m] the speed combo: x(1 + 0.4k), k = 0.5 after 4.5 quick kills and 1 after 9
    const c = MOVE.combo, k = this.killHeat >= c.full ? 1 : this.killHeat >= c.half ? 0.5 : 0;
    let m = 1 + c.per * k;
    if (this.perks.has('tailwind')) m *= this.haste > 0 ? 1.35 : 1.12;
    if (this.st.frost > 0) m *= 0.7;
    return m;
  }

  interrupt() {
    if (this.state === 'heal' || this.state === 'attack' || this.state === 'guard' || this.state === 'climb' || this.state === 'ledge' || this.state === 'slam') this.setState('normal');
    this.atk = null;
  }
  setState(s) {
    if (this.state === 'roll' && s !== 'roll') { this.h = MOVE.bodyH; this.rollCd = MOVE.rollCooldown; this.afterRoll = 0.9; }
    if (this.state === 'slam' && s !== 'slam') this.ignoreOneWay = false;
    this.state = s; this.stateT = 0;
    this.rollThrough = s === 'roll';       // [m] only the dodge roll passes a roll-only gap
  }

  // ------------------------------------------------------------ per tick
  update(dt) {
    const g = this.g, inp = g.input, L = g.level;
    this.animT += dt; this.stateT += dt; this.jumpT += dt; this.djT += dt; this.plungeT += dt; this.turnT += dt; this.brakeT += dt;
    for (const k of ['flaskCd', 'rollCd', 'invuln', 'hurtT', 'bumpT', 'afterRoll', 'riposte', 'critNext', 'rage', 'haste', 'landT', 'castT', 'parryFlash', 'blockFlash', 'mercyT', 'barrierCd', 'comboT', 'ladderLock', 'ctlLock', 'downTap']) if (this[k] > 0) this[k] -= dt;
    if (this.barrierT > 0) { this.barrierT -= dt; if (this.barrierT <= 0) this.barrier = 0; }
    if (this.dead) { this.deadT += dt; if (this.onGround && this.vy >= 0) this.downT += dt; stepBody(L, this, dt, { blockers: L.blockers }); return; }
    this.unhit += dt;
    if (this.killHeat > 0) this.killHeat = Math.max(0, this.killHeat - MOVE.combo.decay * dt);
    if (this.comboT <= 0) { this.combo = 0; this.comboHits = 0; }
    // [m] rally: lost health that can still be won back; after a 0.3 s grace it drains 8% of max life
    // a second (Tempered halves the drain)
    if (this.rally > 0) {
      if (this.rallyGrace > 0) this.rallyGrace -= dt;
      else this.rally = Math.max(0, this.rally - this.maxHp * RALLY.drain * (this.perks.has('tempered') ? 0.5 : 1) * dt);
    }
    const dot = tickStatus(this, dt, g);
    if (dot > 0) { this.dotAcc = (this.dotAcc || 0) + dot; if (this.dotAcc >= 1) { const d = Math.floor(this.dotAcc); this.dotAcc -= d; this.hp -= d; if (this.hp <= 0) { this.hp = 0; this.die({}); return; } } }
    // weapons recharge slowly on their own; melee hits are the fast way
    for (const w of this.weapons) if (w && w.ammoMax) {
      if (w.ammo < w.ammoMax) { w.regenT += dt * (this.perks.has('deepquiver') ? 2 : 1); if (w.regenT >= 2.4) { w.regenT = 0; w.ammo++; } } else w.regenT = 0;
    }
    for (const s of this.skills) if (s && s.cd > 0) s.cd = Math.max(0, s.cd - dt);

    const inLiquid = (L.flagAtPx(this.x, this.y - 4) & F_LIQUID) !== 0;
    if (inLiquid) {
      this.liquidT += dt;
      if (this.liquidT > 0.5) { this.liquidT = 0; { const k = SCALE.mobDamage(g.run.tier || 1); hurtPlayer(g, { dmg: 3 * k, src: 'dot', status: { poison: 3 * k } }); /* scaled like enemy damage */ } if (Math.random() < 0.6) g.fx.burst(this.x, this.y - 4, 3, { color: g.palette.liquid || '#3fae5a', speed: 60, dir: -1.57, spread: 1, life: 0.4, gravity: 300 }); }
    } else this.liquidT = 0;

    switch (this.state) {
      case 'roll': this.tickRoll(dt); break;
      case 'climb': this.tickClimb(dt); break;
      case 'ledge': this.tickLedge(dt); break;
      case 'slam': this.tickSlam(dt); break;
      case 'stun': this.tickStun(dt); break;
      default: this.tickNormal(dt, inLiquid); break;
    }
    if (this.dead) return;
    // hazards
    if (touchesSpike(L, this.x, this.y, this.w) && this.invuln <= 0) {
      const r = hurtPlayer(g, { dmg: Math.round(8 + this.maxHp * 0.08), src: 'hazard', kb: 0, lift: 330, dir: -this.facing });
      if (r === 'hit') { this.bx = -this.facing * 90; this.invuln = 1.0; }
    }
    if (this.onGround && !inLiquid && L.tileAtPx(this.x, this.y - 2) !== SPIKE) { this.safeX = this.x; this.safeY = this.y; }
  }

  tickNormal(dt, inLiquid) {
    const g = this.g, inp = g.input, L = g.level;
    const wasGround = this.onGround;
    // a mob's touch is a 0.1 s shove, never damage; a mantle or a hard landing locks the stick briefly
    const locked = this.hurtT > 0.12 || this.bumpT > 0 || this.ctlLock > 0;
    let dir = locked ? 0 : inp.moveX;
    let speed = this.speedMul * (inLiquid ? LIQUID_SLOW : 1);
    const a = this.atk;
    if (this.state === 'attack' && a) {
      // once the blow has landed, moving breaks out of the follow-through (the combo window stays open)
      if (a.t > a.move.hit[1] + 0.04 && dir !== 0 && !inp.peek('attack') && !inp.peek('alt')) { this.atk = null; this.setState('normal'); }
      else if (this.onGround) speed *= a.move.shot ? 0.5 : 0.3;
    }
    if (this.state === 'heal') speed *= 0.4;
    if (this.state === 'guard') speed *= 0.3;
    if (this.st.root > 0) speed = 0;
    // facing: free to turn unless mid-swing. Reversing at speed is a skid; letting go at speed is a brake (drawn only)
    const fast = this.onGround && this.state === 'normal' && Math.abs(this.vx) > MOVE.runSpeed * 0.6;
    if (dir !== 0 && !(this.state === 'attack' && a && a.t > 0.03 && a.t < a.move.hit[1])) {
      if (fast && dir !== this.facing && Math.sign(this.vx) !== dir) this.turnT = 0;
      this.facing = dir;
    } else if (dir === 0 && fast) this.brakeT = 0;

    // ---- jump: [m] set before the step's physics. Coyote 0.12 s, no jump buffer, no air jump after a big fall
    if (this.onGround) { this.coyote = MOVE.coyote; this.airJumps = 1; } else this.coyote -= dt;
    // [m] ground pound: a double tap of down in the air (down + attack is in tryAttack)
    if (inp.pressed.down && !locked) {
      if (this.downTap > 0 && !this.onGround && this.canSlam()) { this.downTap = 0; this.startSlam(); return; }
      this.downTap = MOVE.slamDoubleTap;
    }
    if (!locked && inp.peek('jump')) {
      if (inp.held.down && this.onGround && this.onOneWay) {
        // [m] down + jump drops through; the platform is ignored until 2 cells below
        inp.take('jump'); this.dropY = this.y; this.onGround = false; this.coyote = 0;
      } else if (this.coyote > 0) {
        inp.take('jump'); this.jump(MOVE.jumpVel);
      } else if (this.airJumps > 0 && !this.bigFall()) {
        inp.take('jump'); this.airJumps--; this.jump(MOVE.doubleJumpVel, true);
      }
    }

    // ---- actions
    if (!locked) {
      if (inp.peek('roll') && this.rollCd <= 0) { inp.take('roll'); this.startRoll(dir); return; }
      else if (this.state !== 'heal') {
        if (inp.peek('attack')) this.tryAttack(0);
        if (inp.peek('alt')) this.tryAttack(1);
        if (inp.take('skill1')) this.useSkill(0);
        if (inp.take('skill2')) this.useSkill(1);
        if (inp.take('heal')) this.startHeal();
      }
    }
    if (this.state === 'slam') return;
    if (this.state === 'attack') this.tickAttack(dt);
    else if (this.state === 'heal') this.tickHeal(dt);
    else if (this.state === 'guard') this.tickGuard(dt);

    // ---- ladders
    if (this.state === 'normal' || this.state === 'attack') {
      const cxm = Math.floor(this.x / T), cym = Math.floor((this.y - this.h * 0.5) / T);
      const onLad = isLadderTile(L.tile(cxm, cym)) || isLadderTile(L.tile(cxm, Math.floor((this.y - 3) / T)));
      if (inp.held.up && onLad && this.vy >= -120 && this.state === 'normal' && this.ladderLock <= 0) { this.startClimb(cxm, isLadderTile(L.tile(cxm, cym)) ? cym : Math.floor((this.y - 3) / T)); return; }
      if (inp.held.down && this.onGround && L.tile(cxm, Math.floor((this.y + 2) / T)) === LADDER_TOP && !inp.peek('jump') && this.state === 'normal' && this.stateT > 0.15) {
        this.y += 3; this.onGround = false; this.startClimb(cxm, Math.floor((this.y + 2) / T)); return;
      }
    }

    // ---- the step: gravity, the move, friction and drag, the run push, then the jump hold
    const grav = this.state === 'attack' && a && this.vy > 0 && a.t < a.move.hit[1] ? 0.55 : 1;
    stepBody(L, this, dt, { dir, speed, grav, blockers: L.blockers });
    if (this.hitCeil) this.holdLeft = 0;
    holdPush(this, inp.held.jump);
    if (this.vy > 0) this.fallPeak = Math.max(this.fallPeak, this.vy);
    this.afterMove(wasGround);
    if (this.state !== 'normal' && this.state !== 'attack' && this.state !== 'heal' && this.state !== 'guard') return;
    // ---- [m] the automatic mantle: catch a solid ledge you almost made; running into a one-cell step hops it
    if (this.hitWall !== 0 && dir === this.hitWall && this.state === 'normal') {
      if (!this.onGround && !this.bigFall()) this.tryLedge(this.hitWall);
      else if (this.onGround) this.tryLedge(this.hitWall, T);
    }
    // ---- doors open when you walk into them, harder when you roll or strike
    if (this.hitWall !== 0) for (const d of L.blockers) if (!d.open && d.door && Math.abs(d.cx - (this.x + this.hitWall * 8)) < 12 && this.y > d.y0 && this.y - this.h < d.y1) d.door.open(g, this.hitWall, false);
    if (Math.abs(this.vx) > 30 && this.onGround) this.runPhase += Math.abs(this.vx) * dt / 22 * Math.PI * 0.5;
  }

  // Fallen more than 1.7 floors from the top of this flight: no air jump, no mantle.
  bigFall() { return !this.onGround && this.vy > 0 && this.fallTop !== undefined && this.y - this.fallTop > MOVE.bigFall; }

  // After any move: land (measuring the fall from the top of the flight), then track the next flight.
  afterMove(wasGround) {
    if (this.onGround && !wasGround) this.land(this.y - (this.fallTop ?? this.y));
    trackFall(this);
  }

  // [m] Height does no damage. Landing stuns by height in floors (more than 0.6: 0.01 s, 1.3: 0.1 s,
  // 2: 1 s and the action is lost, 3: 2 s); landing in a roll, or with a roll pressed, counts x0.65.
  land(h) {
    const g = this.g, inp = g.input;
    this.jumping = false; this.holdLeft = 0;
    const rolling = this.state === 'roll' || (inp.peek('roll') && this.rollCd <= 0);
    const floors = h / (6 * T) * (rolling ? MOVE.landRollMul : 1);
    let stun = 0;
    for (const [f, s] of MOVE.landStun) if (floors > f) { stun = s; break; }
    const hard = this.fallPeak > 420 || floors > 0.6;
    this.landT = hard ? 0.16 : 0.09; this.landK = this.landT;
    g.fx.landDust(this.x, this.y, hard);
    if (hard) g.fx.dust(this.x, this.y, 3);
    g.audio.play('land', hard ? 1 : 0.5);
    if (hard) g.fx.addShake(stun >= 1 ? 4 : 1.5);
    this.fallPeak = 0;
    if (this.state === 'slam' || this.dead) return;
    if (stun >= 1) {
      this.atk = null; if (this.state === 'roll') this.h = MOVE.bodyH;
      this.setState('stun'); this.stunT = stun; this.vx = 0;
      g.fx.dust(this.x, this.y, 10);
    } else if (stun >= 0.1) this.ctlLock = Math.max(this.ctlLock, stun);
  }
  tickStun(dt) {
    const L = this.g.level, wasGround = this.onGround;
    stepBody(L, this, dt, { dir: 0, blockers: L.blockers });
    this.afterMove(wasGround);
    if (this.state === 'stun' && this.stateT >= this.stunT) this.setState('normal');
  }

  jump(v, air = false) {
    const g = this.g;
    this.vy = -v; this.onGround = false; this.coyote = 0; this.jumping = true; this.fallPeak = 0;
    this.holdLeft = air ? 0 : MOVE.jumpHoldTicks;       // [m] the double jump has no hold bonus
    this.jumpT = 0; if (air) this.djT = 0;
    if (air) { g.fx.airBurst(this.x, this.y); g.audio.play('djump'); }
    else { g.fx.dust(this.x, this.y, 3); g.audio.play('jump'); }
    if (this.state === 'heal') this.setState('normal');
  }

  // ------------------------------------------------------------ roll
  // [m] 0.4 s, invulnerable throughout, a push of 0.33 cells a step (x0.7 in the air) that carries
  // about 6 cells; it runs on 0.1 s while it overlaps an enemy, and ends at x0.75 or dead against a wall.
  startRoll(dir) {
    const g = this.g;
    if (dir !== 0) this.facing = dir;
    this.atk = null;
    this.setState('roll');
    this.h = ROLL_H; this.perfectDodged = false; this.rollMore = 0; this.holdLeft = 0;
    g.fx.dust(this.x - this.facing * 6, this.y, 5);
    g.audio.play('roll');
  }
  tickRoll(dt) {
    const g = this.g, L = g.level, t = this.stateT, wasGround = this.onGround;
    this.invuln = Math.max(this.invuln, 0.03);
    stepBody(L, this, dt, { blockers: L.blockers });
    this.vx += this.facing * MOVE.rollAccel * (this.onGround ? 1 : MOVE.rollAirMul) * (this.st.frost > 0 ? 0.8 : 1);
    if (this.onGround) this.coyote = MOVE.coyote;
    this.afterMove(wasGround);
    if (this.state !== 'roll') return;
    if (this.hitWall) for (const d of L.blockers) if (!d.open && d.door && Math.abs(d.cx - (this.x + this.hitWall * 8)) < 14 && this.y > d.y0 && this.y - this.h < d.y1) d.door.open(g, this.hitWall, true);
    if (Math.random() < 0.5) g.fx.part({ x: this.x - this.facing * 4, y: this.y - 2, vx: -this.facing * 20, vy: -10, life: 0.25, max: 0.25, size: 2, color: '#8a93a8', gravity: -30, drag: 3, shrink: true });
    // jump out of a roll
    if (g.input.peek('jump') && this.coyote > 0 && t > 0.1 && this.canStand()) { g.input.take('jump'); this.setState('normal'); this.jump(MOVE.jumpVel); return; }
    if (t >= MOVE.rollTime + this.rollMore) {
      if (this.rollMore < 0.3 && this.overEnemy()) { this.rollMore += MOVE.rollCrowdExtend; return; }
      if (this.canStand()) {
        const wall = boxHitsSolid(L, this.x - this.w / 2 + this.facing * 4, this.y - MOVE.bodyH, this.x + this.w / 2 + this.facing * 4, this.y - 1, L.blockers);
        this.setState('normal'); this.vx = wall ? 0 : this.vx * MOVE.rollEndKeep;
      } else this.stateT = MOVE.rollTime * 0.7 + this.rollMore;   // keep tumbling through a low gap
    }
  }
  overEnemy() {
    for (const e of this.g.enemies) if (!e.dead && Math.abs(e.x - this.x) < (e.w + this.w) / 2 && this.y > e.y - e.h && this.y - this.h < e.y) return true;
    return false;
  }
  canStand() {
    const L = this.g.level;
    return !boxHitsSolid(L, this.x - this.w / 2, this.y - MOVE.bodyH, this.x + this.w / 2, this.y, L.blockers);
  }

  // ------------------------------------------------------------ ladders and ledges
  startClimb(cx, cy) {
    const L = this.g.level;
    this.setState('climb'); this.atk = null;
    this.climbX = ladderCentreX(L, cx, cy);
    this.vx = 0; this.vy = 0; this.bx = 0; this.airJumps = 1; this.holdLeft = 0; this.dropY = null;
  }
  // [m] Climbing is 0.55 cells a step, x1.5 for the first 0.3 s. Leaving by a jump: up jumps with a
  // 0.25 s lock on grabbing a ladder again, down lets go with 0.35 s, sideways pushes 0.3 with 0.4 s.
  tickClimb(dt) {
    const g = this.g, inp = g.input, L = g.level;
    this.x = approach(this.x, this.climbX, 160 * dt);
    const my = inp.moveY;
    this.vy = my * MOVE.climbSpeed * (this.stateT < MOVE.climbBoostTime ? MOVE.climbBoost : 1);
    this.vx = 0;
    if (my !== 0) this.runPhase += dt * 20;
    if (inp.take('jump')) {
      this.setState('normal'); this.onGround = false; this.coyote = 0; this.fallTop = this.y;
      if (inp.held.down) { this.vy = 0; this.ladderLock = MOVE.ladderLock.down; }
      else {
        const side = inp.moveX;
        this.jump(MOVE.jumpVel);
        this.ladderLock = side ? MOVE.ladderLock.side : MOVE.ladderLock.up;
        if (side) { this.vx = side * MOVE.ladderSidePush; this.facing = side; }
      }
      return;
    }
    if (inp.peek('roll') || inp.peek('attack')) { this.setState('normal'); this.fallTop = this.y; return; }
    const ny = this.y + this.vy * dt;
    const cx = Math.floor(this.climbX / T - 0.01), cxb = Math.floor(this.climbX / T);
    const lad = (yy) => isLadderTile(L.tile(cx, Math.floor(yy / T))) || isLadderTile(L.tile(cxb, Math.floor(yy / T)));
    if (my < 0) {
      // climbing up: stop when the ladder ends; step onto the top if it is a platform
      if (!lad(ny - this.h * 0.5)) {
        const topRow = Math.floor((this.y - this.h * 0.5) / T);
        if (L.tile(cx, topRow) === LADDER_TOP || L.tile(cxb, topRow) === LADDER_TOP || lad(this.y - 2)) {
          const row = Math.floor((this.y - 2) / T);
          const top = (L.tile(cxb, row) === LADDER_TOP || L.tile(cx, row) === LADDER_TOP) ? row : topRow;
          if (L.tile(cxb, top) === LADDER_TOP || L.tile(cx, top) === LADDER_TOP) { this.y = top * T; this.vy = 0; this.onGround = true; this.fallTop = this.y; this.setState('normal'); return; }
        }
        this.vy = 0;
      } else if (boxHitsSolid(L, this.x - this.w / 2, ny - this.h, this.x + this.w / 2, ny, L.blockers)) this.vy = 0;
      else this.y = ny;
    } else if (my > 0) {
      if (boxHitsSolid(L, this.x - this.w / 2, ny - this.h, this.x + this.w / 2, ny, L.blockers)) { this.onGround = true; this.fallTop = this.y; this.setState('normal'); return; }
      if (!lad(ny - this.h * 0.5) && !lad(ny)) { this.fallTop = this.y; this.setState('normal'); return; }
      this.y = ny;
    }
    this.onGround = false; this.fallTop = this.y;
  }
  tryLedge(dir, maxUp = Infinity) {
    const L = this.g.level;
    const hit = findLedge(L, this, dir, MOVE.ledgeGrabReach, L.blockers, maxUp);
    if (!hit) return false;
    this.ledge = { x0: this.x, y0: this.y, x1: hit.x1, y1: hit.y1 };
    this.setState('ledge'); this.vx = 0; this.vy = 0; this.bx = 0; this.holdLeft = 0; this.facing = dir; this.atk = null;
    return true;
  }
  tickLedge(dt) {
    const k = clamp(this.stateT / MOVE.mantleTime, 0, 1), l = this.ledge;
    this.x = lerp(l.x0, l.x1, k * k); this.y = lerp(l.y0, l.y1, Math.min(1, k * 1.4));
    this.invuln = Math.max(this.invuln, 0.05);
    if (k >= 1) { this.x = l.x1; this.y = l.y1; this.onGround = true; this.fallTop = this.y; this.airJumps = 1; this.ctlLock = MOVE.mantleLock; this.setState('normal'); }
  }

  // ------------------------------------------------------------ ground pound
  // [m] From at least 1.5 cells up: dy x0.3, then gravity x1.5 and straight through one-way
  // platforms. Landing deals 35 power in a 1-cell radius, or 90 in 2 cells after a fall of a floor
  // or more, x1.5 from 2.5 floors; it breaks weak floors.
  canSlam() {
    const L = this.g.level, cx = Math.floor(this.x / T);
    for (let y = this.y; y < this.y + MOVE.slamMinHeight; y += 4) if (isSolidTile(L.tile(cx, Math.floor(y / T)))) return false;
    return true;
  }
  startSlam() {
    this.setState('slam'); this.atk = null;
    this.vy *= 0.3; this.holdLeft = 0; this.ignoreOneWay = true; this.dropY = null; this.slamT = 0.1;
    this.g.audio.play('swingHeavy');
  }
  tickSlam(dt) {
    const g = this.g, L = g.level, wasGround = this.onGround;
    if (this.slamT > 0) this.slamT -= dt;
    this.invuln = Math.max(this.invuln, 0.03);
    stepBody(L, this, dt, { grav: MOVE.slamGravity, blockers: L.blockers });
    if (this.slamT <= 0 && Math.random() < 0.8) g.fx.part({ x: this.x + rnd(-5, 5), y: this.y - 20, vx: 0, vy: -60, life: 0.18, max: 0.18, size: 2, color: '#bff5ee', gravity: 0, drag: 0, glow: true, shrink: true });
    if (this.onGround) {
      const floors = (this.y - (this.fallTop ?? this.y)) / (6 * T), S = MOVE.slam;
      const big = floors >= S.big.floors, power = (big ? S.big.power : S.small.power) * (floors >= S.huge.floors ? S.huge.mul : 1);
      const r = (big ? S.big.r : S.small.r) + this.w / 2;
      this.afterMove(wasGround);
      blast(g, this.x, this.y - 6, r, power * this.bodyMult(), { src: 'skill', status: { stun: 0.8 }, kb: 160, lift: 200, shake: big ? 6 : 3 });
      g.fx.ring(this.x, this.y - 2, { r, color: '#bff5ee', life: 0.25, width: 3 });
      g.fx.dust(this.x, this.y, big ? 14 : 8); g.fx.debris(this.x, this.y - 2, big ? 8 : 4, g.palette.brick);
      g.audio.play('slam');
      // weak floors give way; cracked ones only under the Breaker sigil
      const cy = Math.floor((this.y + 2) / T);
      for (let cx = Math.floor((this.x - 14) / T); cx <= Math.floor((this.x + 14) / T); cx++) {
        const t = L.tile(cx, cy);
        if (t === BREAKABLE || (t === CRACKED && g.meta.sigils.breaker)) {
          const cells = L.breakWall(cx, cy, t);
          for (const c of cells) g.fx.debris((c.x + 0.5) * T, (c.y + 0.5) * T, 8, g.palette.brick);
          g.audio.play('break'); g.fx.addShake(7); this.onGround = false;
          if (t === BREAKABLE) g.onSecretFound(cx, cy);
        }
      }
      if (!g.meta.sigils.breaker && L.tile(Math.floor(this.x / T), cy) === CRACKED) g.toast('The floor is cracked. It needs a heavier blow than you can give.');
      this.landT = 0.2; this.landK = 0.2; this.plungeT = 0; this.invuln = Math.max(this.invuln, 0.15);
      this.setState('normal');
    } else trackFall(this);
  }

  // ------------------------------------------------------------ healing
  startHeal() {
    if (this.flask <= 0 || this.hp >= this.maxHp) { this.g.audio.play('deny'); return; }
    if (this.state !== 'normal' || this.flaskCd > 0) return;
    this.setState('heal'); this.healDone = false;
  }
  tickHeal(dt) {
    const g = this.g;
    // [m] the flask: 0.67 s to drink, then 60% of max life, then 0.5 s before the next
    if (!this.healDone && this.stateT >= FLASK.cast) {
      this.healDone = true; this.flask--; this.flaskCd = FLASK.cooldown;
      const n = Math.round(this.maxHp * FLASK.heal);
      this.heal(n); this.rally = 0; this.st.poison = 0; this.st.bleed = 0;
      g.fx.burst(this.x, this.y - 22, 14, { color: '#58d6c9', speed: 70, life: 0.7, gravity: -120, glow: true });
      g.fx.text(this.x, this.y - 46, '+' + n, { color: '#58d6c9', size: 10, target: this, channel: 'heal' });
      g.audio.play('heal');
    }
    if (this.stateT >= FLASK.cast) this.setState('normal');
  }

  // ------------------------------------------------------------ attacking
  tryAttack(slot) {
    const g = this.g, inp = g.input, action = slot === 0 ? 'attack' : 'alt';
    const item = this.weapons[slot];
    if (!item) { inp.take(action); return; }
    if (item.def.kind === 'shield') {
      if (this.state === 'normal' && inp.held[action]) { inp.take(action); this.setState('guard'); this.guardSlot = slot; this.atk = null; g.audio.play('guard'); }
      else if (!inp.held[action]) inp.take(action);
      return;
    }
    if (this.state === 'guard') return;
    const a = this.atk;
    if (this.state === 'attack' && a) {
      // chain only once the current swing has landed
      if (a.t < a.move.hit[1] + 0.02) return;
    }
    // slam shortcut: down + attack in the air
    if (!this.onGround && inp.held.down && this.coyote <= 0 && item.def.kind === 'melee' && this.canSlam()) { inp.take(action); this.startSlam(); return; }
    if (item.def.kind === 'ranged' && item.ammo <= 0) { inp.take(action); g.audio.play('deny'); g.fx.text(this.x, this.y - 42, 'EMPTY', { color: '#c8d2e0', size: 7, target: this }); return; }
    inp.take(action);
    const moves = item.def.moves;
    let idx = 0;
    if (this.comboItem === item.uid && this.comboT > 0) idx = (this.combo + 1) % moves.length;
    this.combo = idx; this.comboItem = item.uid;
    const move = moves[idx];
    const speed = this.rage > 0 ? 1.15 : 1;
    this.atk = { item, slot, move, idx, t: 0, hitDone: new Set(), fired: false, speed, started: false, hitWalls: false };
    this.setState('attack');
    if (inp.moveX !== 0) this.facing = inp.moveX;
    if (!this.onGround && this.vy > 0) this.vy *= 0.4;
  }
  tickAttack(dt) {
    const g = this.g, a = this.atk, L = g.level;
    if (!a) { this.setState('normal'); return; }
    const m = a.move;
    a.t += dt * a.speed;
    this.comboT = m.t - a.t + 0.42;
    if (!a.started && a.t >= m.hit[0]) {
      a.started = true;
      if (m.lunge && this.onGround) {
        this.vx = this.facing * m.lunge * (g.input.moveX === -this.facing ? 0.3 : 1);
        if (m.lunge >= 100) g.fx.dust(this.x - this.facing * 5, this.y - 1, 4, this.facing > 0 ? -2.6 : -0.5);
      }
      if (m.shot) this.fire(a);
      else {
        // each blow of a chain sounds a little different, and the finisher lower
        g.audio.play(m.heavy ? 'swingHeavy' : 'swing', 1, (m.anim === 'thrust' ? 1.25 : 1) * (m.big ? 0.88 : 1 + a.idx * 0.07));
        const pal = bladeColour(a.item);
        if (m.anim === 'thrust') g.fx.slash({ follow: this, thrust: true, len: m.reach, facing: this.facing, color: pal, life: m.big ? 0.16 : 0.12, oy: -21 + (m.aim || 0) * 14, thin: !m.big });
        else if (m.anim === 'whip') g.fx.slash({ follow: this, thrust: true, len: m.reach, facing: this.facing, color: PAL.lash, life: 0.16, oy: -20, thin: true });
        else {
          // a smear frame of the swing, in front of the hero and anchored at his weapon arm: its shape
          // follows the step (a flat cut, a rising one, an overhead slam), its colours the weapon; the
          // full arc holds while the blade is cutting, then thins to the tip
          const geo = smearShape(m, this.onGround), life = Math.min(0.16, (m.hit[1] - m.hit[0]) / a.speed * 0.6 + (m.heavy ? 0.08 : 0.06));
          g.fx.slash({ follow: this, geo, pal, facing: this.facing, life });
          if (geo.kind === 'slam' && this.onGround) {
            // the blow comes down on the floor in front: dust both ways and a few chips
            const gx = this.x + this.facing * geo.rx * 0.8;
            for (const s of [-1, 1]) for (let k = 0; k < (m.heavy ? 3 : 2); k++) g.fx.puff(gx + s * (2 + k * 4), this.y - 1 - k, s * rnd(40, 100), -rnd(6, 24), { size: 2 + (k & 1), grow: 3 });
            g.fx.debris(gx, this.y - 2, m.heavy ? 5 : 3, g.palette.brick);
          }
        }
      }
    }
    // An arc connects once the blade has come round to the front (it starts from behind the shoulder),
    // so the freeze of a hit always shows the blade in the target. Thrusts connect at once.
    if (!m.shot && a.t >= m.hit[0] && a.t <= m.hit[1]) {
      const arc = m.a0 !== undefined && m.anim !== 'thrust' && m.anim !== 'whip';
      if (!arc || a.cut || swingAngle(m, a.t) * (Math.sign(m.a1 - m.a0) || 1) >= -0.4 || a.t + dt * a.speed > m.hit[1]) { a.cut = true; this.meleeHits(a); }
    }
    if (m.quake && !a.quaked && a.t >= m.hit[1] && this.onGround) {
      a.quaked = true;
      const mult = itemMult(a.item) * this.statMult(a.item.def.stats);
      blast(g, this.x + this.facing * m.reach * 0.8, this.y - 4, m.quake, m.dmg * 0.5 * mult, { src: 'skill', item: a.item, kb: 180, lift: 220, shake: 8, status: { stun: 0.5 } });
      g.fx.ring(this.x + this.facing * m.reach * 0.8, this.y - 2, { r: m.quake, color: '#ffe9a8', life: 0.3, width: 3 });
      g.fx.debris(this.x + this.facing * m.reach * 0.8, this.y - 2, 10, g.palette.brick); g.audio.play('slam');
    }
    if (a.t >= m.t) { this.atk = null; this.setState('normal'); }
  }
  meleeHits(a) {
    const g = this.g, m = a.move, L = g.level, f = this.facing;
    const x0 = f > 0 ? this.x - 6 : this.x - m.reach, x1 = f > 0 ? this.x + m.reach : this.x + 6;
    const y0 = this.y - (m.thin ? 30 : 46) + (m.aim ? m.aim * 14 : 0), y1 = this.y + (m.thin ? -8 : 5);
    const item = a.item;
    const mult = itemMult(item) * this.statMult(item.def.stats);
    let n = 0;
    for (const e of g.enemies) {
      if (e.dead || a.hitDone.has(e) || !e.active) continue;
      if (!(x0 < e.x + e.w / 2 && x1 > e.x - e.w / 2 && y0 < e.y && y1 > e.y - e.h)) continue;
      a.hitDone.add(e);
      const dist = Math.abs(e.x - this.x);
      const ctx = { player: this, enemy: e, move: m, moveIndex: a.idx, dist, pinned: wallBehind(g, e, f) };
      const crit = !!item.def.crit(ctx) || this.riposte > 0;
      const res = hitEnemy(g, e, { dmg: m.dmg * mult, crit, critMul: m.critMul, breachBonus: m.breachBonus, dir: f, kb: m.push ?? (m.heavy ? 230 : m.big ? 190 : 110), lift: m.heavy ? 120 : 0, poise: m.poise, item, src: 'melee', status: m.status, ignoreShield: m.ignoreShield, breach: m.breach, big: m.big, cut: cutAngle(m, a.t, f), finisher: m.big || m.heavy, pal: bladeColour(item),
        // the contact point: the side of the body that faces the hero (between the two when they overlap)
        x: f > 0 ? clamp(e.x - e.w / 2, Math.min(this.x, e.x), e.x) : clamp(e.x + e.w / 2, e.x, Math.max(this.x, e.x)), y: clamp(this.y - 22, e.y - e.h, e.y) });
      if (!res.blocked) { n++; if (this.riposte > 0 && crit) this.riposte = 0; }
      else if (!m.heavy) { this.vx = -f * 140; }       // a blocked light blow bounces off
    }
    if (n) this.comboHits += n;
    // things that are not enemies
    for (const pr of g.props) if (pr.breakable && !pr.dead && !a.hitDone.has(pr) && x0 < pr.x + pr.w / 2 && x1 > pr.x - pr.w / 2 && y0 < pr.y && y1 > pr.y - pr.h) { a.hitDone.add(pr); pr.hit(g, f, true); }
    for (const pj of g.projectiles) if (pj.owner === 'enemy' && pj.breakable && !pj.dead && pj.x > x0 && pj.x < x1 && pj.y > y0 && pj.y < y1) { pj.dead = true; g.fx.sparks(pj.x, pj.y, 0, 8, pj.color); g.audio.play('hit'); }
    if (!a.hitWalls) {
      // cracked walls
      const cy0 = Math.floor(y0 / T), cy1 = Math.floor((y1 - 6) / T);
      const tipX = this.x + f * Math.min(m.reach, 44);
      for (let cy = cy0; cy <= cy1; cy++) for (const px of [this.x + f * 14, tipX]) {
        const cx = Math.floor(px / T);
        if (L.tile(cx, cy) === BREAKABLE) {
          a.hitWalls = true;
          const cells = L.breakWall(cx, cy);
          for (const c of cells) g.fx.debris((c.x + 0.5) * T, (c.y + 0.5) * T, 9, g.palette.brick);
          g.fx.addShake(6); g.fx.stop(0.06); g.audio.play('break'); g.onSecretFound(cx, cy);
          return;
        }
      }
    }
  }
  fire(a) {
    const g = this.g, m = a.move, s = m.shot, item = a.item;
    item.ammo--; item.regenT = 0;
    const mult = itemMult(item) * this.statMult(item.def.stats);
    const n = s.count || 1;
    const ox = this.x + this.facing * 12, oy = this.y - 22;
    for (let i = 0; i < n; i++) {
      const ang = (n > 1 ? (i / (n - 1) - 0.5) * s.spread : 0) + (s.gravity ? -0.05 : 0);
      g.shoot({ x: ox, y: oy, vx: Math.cos(ang) * s.speed * this.facing, vy: Math.sin(ang) * s.speed, gravity: s.gravity, kind: s.kind, owner: 'player', dmg: m.dmg * mult, life: s.life * (0.85 + Math.random() * 0.3),
        item, status: s.status, pierce: (s.pierce || 0) + (hasAffix(item, 'pierce') ? 3 : 0), kb: s.kb ?? 90, poise: s.poise ?? 18, sx: this.x, critFn: item.def.crit, critMul: m.critMul, breachBonus: m.breachBonus });
    }
    if (m.recoil) { this.vx = -this.facing * m.recoil; g.fx.addShake(5); g.fx.light(ox, oy, { r: 90, color: '#ffb060', life: 0.12 }); g.fx.burst(ox, oy, 12, { color: '#ffb060', speed: 260, dir: this.facing > 0 ? 0 : Math.PI, spread: 0.8, life: 0.25, glow: true, gravity: 100 }); }
    g.audio.play(s.kind === 'slag' ? 'cannon' : s.kind === 'rime' ? 'cast' : 'bow');
  }
  tickGuard(dt) {
    const g = this.g, inp = g.input, action = this.guardSlot === 0 ? 'attack' : 'alt';
    if (inp.moveX !== 0) this.facing = inp.moveX;
    if (!inp.held[action] && this.stateT > 0.22) this.setState('normal');
  }

  // ------------------------------------------------------------ skills
  useSkill(slot) {
    const g = this.g, item = this.skills[slot];
    if (!item) return;
    if (item.cd > 0) { g.audio.play('deny'); return; }
    const d = item.def, f = this.facing;
    const mult = itemMult(item) * this.statMult(d.stats);
    const dmg = d.dmg * mult;
    item.cd = itemCooldown(item, this);
    this.castT = 0.3; this.castKind = d.use;
    switch (d.use) {
      case 'firepot': case 'rimeflask':
        {
          // lob toward the nearest enemy ahead, or a default arc when nothing is in reach
          const sx = this.x + f * 8, sy = this.y - 28;
          let vx = f * 200 + this.vx * 0.4, vy = -270, best = null, bd = 230;
          for (const e of g.enemies) {
            const dx = (e.x - sx) * f;
            if (e.dead || dx < 20 || dx > bd || Math.abs(e.y - this.y) > 110 || !lineOfSight(g.level, sx, sy, e.x, e.y - e.h * 0.5)) continue;
            bd = dx; best = e;
          }
          if (best) { const tf = clamp(bd / 250, 0.36, 0.9); vx = (best.x + best.vx * tf * 0.5 - sx) / tf; vy = (best.y - best.h * 0.45 - sy) / tf - 450 * tf; }
          g.shoot({ x: sx, y: sy, vx, vy, gravity: 900, kind: d.use === 'firepot' ? 'pot' : 'flask', owner: 'player', dmg, life: 3, item, explode: d.use, r: 5, arc: true });
        }
        g.audio.play('throw');
        break;
      case 'snare': g.addTrap({ type: 'snare', x: this.x + f * 10, y: this.y, dmg, item, life: 30 }); g.audio.play('trap'); break;
      case 'totem': g.addTrap({ type: 'totem', x: this.x + f * 10, y: this.y, dmg, item, life: 9, t: 0 }); g.audio.play('trap'); break;
      case 'knell':
        blast(g, this.x, this.y - 18, 82, dmg, { item, status: { stun: 1.6 }, kb: 320, lift: 180, color: '#ffe9a8', shake: 9 });
        for (const pj of g.projectiles) if (pj.owner === 'enemy' && Math.hypot(pj.x - this.x, pj.y - this.y + 18) < 100) pj.dead = true;
        g.fx.ring(this.x, this.y - 18, { r: 120, color: '#ffe9a8', life: 0.5, width: 2 });
        g.audio.play('bell', 1, 1.5); g.fx.bump(0.04);
        break;
      case 'ghoststep': {
        const L = g.level;
        let best = null, bd = 170;
        for (const e of g.enemies) {
          if (e.dead || !e.active) continue;
          const dx = (e.x - this.x) * f;
          if (dx < 4 || dx > bd || Math.abs(e.y - this.y) > 70) continue;
          best = e; bd = dx;
        }
        const from = { x: this.x, y: this.y };
        let tx, ty = this.y;
        if (best) {
          tx = best.x + f * (best.w / 2 + 14); ty = best.y;
          if (boxHitsSolid(L, tx - this.w / 2, ty - this.h, tx + this.w / 2, ty, L.blockers)) tx = best.x - f * (best.w / 2 + 14);
          if (boxHitsSolid(L, tx - this.w / 2, ty - this.h, tx + this.w / 2, ty, L.blockers)) { tx = this.x; ty = this.y; }
          else this.facing = Math.sign(best.x - tx) || f;
        } else {
          const d2 = Math.min(120, rayDist(L, this.x, this.y - 18, f, 0, 120) - 10);
          tx = this.x + f * Math.max(0, d2);
          if (boxHitsSolid(L, tx - this.w / 2, ty - this.h, tx + this.w / 2, ty, L.blockers)) tx = this.x;
        }
        this.x = tx; this.y = ty; this.vy = 0; this.vx = 0;
        this.critNext = 1.6; this.invuln = Math.max(this.invuln, 0.3);
        g.fx.burst(from.x, from.y - 18, 16, { color: '#b684f5', speed: 90, life: 0.4, gravity: -60, glow: true });
        g.fx.burst(tx, ty - 18, 16, { color: '#b684f5', speed: 120, life: 0.35, gravity: 0, glow: true });
        g.fx.beam({ x0: from.x, y0: from.y - 18, x1: tx, y1: ty - 18, color: '#b684f5', width: 6, life: 0.18 });
        g.audio.play('blink');
        break;
      }
      default: break;
    }
  }

  // ------------------------------------------------------------ outcomes
  // [m] every weapon hit wins back min(damage x 0.12, 20% of max life) of the rally
  onWeaponHit(dmg) {
    if (this.rally > 0) {
      const back = Math.min(this.rally, dmg * RALLY.regain, this.maxHp * RALLY.regainCap);
      this.rally -= back; this.heal(back);
    }
  }
  // [m] a hit after 1.2 s unhurt opens a fresh pool at the life you had before it; a hit inside that
  // time keeps the open pool. Either way 20% of the blow is gone for good.
  rallyHit(before, dmg) {
    const pool = (this.unhit >= RALLY.openAfter ? before : before + this.rally) - dmg * (1 - RALLY.kept);
    const hp = Math.max(0, this.hp);
    this.rally = clamp(pool - hp, 0, this.maxHp - hp);
    this.rallyGrace = RALLY.grace;
  }
  onKill(e, item, src) {
    const g = this.g;
    this.killHeat += 1;
    if (src === 'melee' && this.perks.has('gravedue')) this.heal(Math.max(1, Math.round(this.maxHp * 0.03)));
    if (this.perks.has('tailwind')) this.haste = 5;
    if (item && hasAffix(item, 'leech')) this.heal(Math.max(1, Math.round(this.maxHp * 0.02)));
    if (item && hasAffix(item, 'recharge') && src === 'melee') for (const w of this.weapons) if (w && w.ammoMax) w.ammo = Math.min(w.ammoMax, w.ammo + 2);
    if (this.curse > 0) {
      this.curse--;
      if (this.curse <= 0) { g.fx.text(this.x, this.y - 52, 'THE CURSE LIFTS', { color: '#58d6c9', size: 10, life: 1.6, target: this }); g.audio.play('scroll'); g.fx.ring(this.x, this.y - 18, { r: 80, color: '#58d6c9', life: 0.5 }); }
      else g.fx.text(this.x, this.y - 52, this.curse + ' TO GO', { color: '#ff5a8a', size: 7, life: 0.9, target: this });
    }
  }
  die(h) {
    if (this.dead) return;
    const g = this.g;
    this.dead = true; this.deadT = 0; this.downT = 0; this.atk = null; this.state = 'dead'; this.h = MOVE.bodyH;
    this.vx = 0; this.bx = (h && h.dir ? h.dir : -this.facing) * 300; this.vy = -330;
    g.fx.stop(0.25); g.fx.slow(1.6, 0.25); g.fx.addShake(10); g.fx.flash('#ffffff', 0.6);
    g.fx.burst(this.x, this.y - 20, 40, { colors: ['#58d6c9', '#bff5ee', '#ffffff'], speed: 220, life: 1.2, gravity: -40, glow: true });
    g.audio.play('death');
    g.onPlayerDeath();
  }

  // ------------------------------------------------------------ drawing data
  figure() {
    const L = LOOKS.sexton;
    let pose, anim, weapon = null, offhand = null, shield = null;
    const a = this.atk;
    const primary = this.weapons.find((w) => w && w.def.kind === 'melee') || this.weapons[0];
    if (primary && primary.def.kind !== 'shield') weapon = primary.def.hold;
    const sh = this.guardItem();
    if (this.dead) { pose = poseHurt(L, 0); pose.rot = clamp(this.deadT * 4, 0, 1) * 1.5 * -1; pose.pivotY = -6; anim = 'dead'; }
    else if (this.state === 'roll') { pose = poseRoll(L, this.stateT / MOVE.rollTime); anim = 'roll'; }
    else if (this.state === 'climb') { pose = poseClimb(L, this.runPhase); anim = 'climb'; }
    else if (this.state === 'ledge') { pose = poseLedge(L, this.stateT / MOVE.mantleTime); anim = 'ledge'; }
    else if (this.state === 'slam') { pose = poseSlam(L); anim = 'slam'; }
    else if (this.state === 'heal') { pose = poseDrink(L, this.stateT / FLASK.cast); anim = 'heal'; weapon = null; }
    else if (this.state === 'guard') { pose = poseGuard(L, this.stateT); anim = 'guard'; shield = 'buckler'; }
    else if (this.state === 'attack' && a) {
      pose = poseSwing(L, a.move, a.t, this.onGround); anim = 'atk' + a.idx + a.item.uid;
      weapon = a.item.def.hold;
      if (a.item.def.hold === 'bow') { offhand = 'bow'; weapon = null; pose.off = 0; pose.handB = [9, -1]; pose.handF = [9 - (pose.draw || 0) * 8, -1]; }
    }
    else if (this.hurtT > 0) { pose = poseHurt(L, 1 - this.hurtT / 0.28); anim = 'hurt'; }
    else if (this.castT > 0) { pose = (this.castKind === 'firepot' || this.castKind === 'rimeflask') ? poseThrow(L, 1 - this.castT / 0.3) : poseCast(L, 1 - this.castT / 0.3); anim = 'cast'; }
    else if (!this.onGround) { pose = poseAir(L, this.vy); anim = 'air'; }
    else if (Math.abs(this.vx) > 24) { pose = poseRun(L, this.runPhase, clamp(Math.abs(this.vx) / MOVE.runSpeed, 0.5, 1.15)); anim = 'run'; }
    else { pose = poseIdle(L, this.animT); anim = 'idle'; }
    if (this.landT > 0 && this.onGround) { const k = this.landT / 0.16; pose.sy = (pose.sy || 1) * (1 - 0.14 * k); pose.sx = (pose.sx || 1) * (1 + 0.1 * k); }
    // short cross-fade between animations so nothing pops
    if (anim !== this.lastAnim) { this.prevPose = this.pose; this.blendT = (anim === 'roll' || anim.startsWith('atk') || anim === 'hurt') ? 0.04 : 0.09; this.blendMax = this.blendT; this.lastAnim = anim; }
    if (this.blendT > 0 && this.prevPose && !pose.rot && !this.prevPose.rot) { pose = blendPose(this.prevPose, pose, 1 - this.blendT / this.blendMax); this.blendT -= 1 / 60; }
    this.pose = pose;
    if (sh && !shield && (anim === 'idle' || anim === 'run' || anim === 'air' || anim === 'cast')) shield = 'buckler';   // slung at the hip when not raised
    const hurtRed = this.g.fx.frame - (this.hurtFrame ?? -99) <= 2;      // two frames red when hit
    const blink = this.invuln > 0 && this.state !== 'roll' && this.state !== 'slam' && this.state !== 'ledge' && !this.dead && (Math.floor(this.animT * 22) & 1);
    return {
      x: this.x, y: this.y + (this.state === 'roll' ? 1 : 0), facing: this.facing, look: L, pose, weapon, offhand, shield, t: this.animT, vx: this.vx, vy: this.vy,
      // tints capped at 60%, so the hero's own shading always shows (a red hit, a white parry, a pale block)
      flash: hurtRed ? 0.6 : this.parryFlash > 0 ? 0.6 : this.blockFlash > 0 ? 0.45 : 0, flashColor: hurtRed ? '#ff3a34' : '#ffffff', alpha: hurtRed ? 1 : blink ? 0.45 : 1,
      whipLen: a && a.move.anim === 'whip' ? a.move.reach - 10 : 0, shieldColor: '#7f8a99', shieldFlash: this.parryFlash > 0 ? 0.8 : 0,
    };
  }
}
