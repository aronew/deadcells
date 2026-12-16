// Damage rules shared by everything that can hit or be hit.
import { clamp, rnd } from '../core/util.js';
import { T, isSolidTile } from '../world/tiles.js';
import { RARITY, hasAffix, itemMult, adjLevel } from './items.js';
import { SCALE, CRIT, DEFENCE, rollPower } from './scaling.js';
import { MOVE } from './tuning.js';

export const newStatus = () => ({ bleed: 0, bleedT: 0, bleedDps: 0, burn: 0, burnDps: 0, poison: 0, poisonDps: 0, frost: 0, frostT: 0, frozen: 0, thaw: 0, root: 0 });

export function applyStatus(e, status, scale = 1) {
  const st = e.st;
  if (!status) return;
  if (status.bleed) { st.bleed = Math.min(5, st.bleed + status.bleed); st.bleedT = 4; st.bleedDps = Math.max(st.bleedDps, 4.5 * scale); }
  if (status.burn) { st.burn = Math.max(st.burn, 3); st.burnDps = Math.max(st.burnDps, 10 * scale); }
  if (status.poison) { st.poison = Math.max(st.poison, 3.5); st.poisonDps = Math.max(st.poisonDps, status.poison); }
  if (status.frost && st.thaw <= 0 && !(e.def && e.def.boss && st.frozen <= 0 && status.frost < 2 && st.frost >= 1 && false)) {
    st.frost += status.frost; st.frostT = 3.5;
    if (st.frost >= 2) { st.frozen = e.def && e.def.boss ? 0.9 : 1.9; st.frost = 0; st.thaw = 4; }
  }
  if (status.freeze && st.thaw <= 0) { st.frozen = e.def && e.def.boss ? 1.0 : status.freeze; st.frost = 0; st.thaw = 4.5; }
  if (status.root) st.root = Math.max(st.root, status.root);
  if (status.stun && e.stunFor) e.stunFor(status.stun);
}

// Ticks damage over time; returns the damage to apply this step.
export function tickStatus(e, dt, g) {
  const st = e.st;
  let dmg = 0;
  if (st.bleed > 0) { dmg += st.bleed * st.bleedDps * dt * (g.player.perks.has('bloodletter') && e !== g.player ? 1.6 : 1); st.bleedT -= dt; if (st.bleedT <= 0) { st.bleed = 0; st.bleedDps = 0; } }
  if (st.burn > 0) { dmg += st.burnDps * dt; st.burn -= dt; if (st.burn <= 0) st.burnDps = 0; }
  if (st.poison > 0) { dmg += st.poisonDps * dt; st.poison -= dt; if (st.poison <= 0) st.poisonDps = 0; }
  if (st.frostT > 0) { st.frostT -= dt; if (st.frostT <= 0) st.frost = 0; }
  if (st.frozen > 0) st.frozen -= dt;
  if (st.thaw > 0) st.thaw -= dt;
  if (st.root > 0) st.root -= dt;
  return dmg;
}

export const BLOOD = { default: '#9de8d8' };
// hit-stop in frames (a hair under, so the countdown never runs a frame over)
const FRAMES = (n) => n / 60 - 1e-4;

// A player-owned hit landing on an enemy. Returns {blocked, dmg, killed, crit}.
const AI_MICRO = 0.1;   // a flinch: at most 0.1 s, blocks starting attacks only
export function hitEnemy(g, e, h) {
  if (e.dead || e.invuln > 0) return { blocked: false, dmg: 0 };
  const p = g.player, fx = g.fx;
  const item = h.item || null;
  const dir = h.dir || Math.sign(e.x - p.x) || 1;
  const cx = h.x ?? e.x, cy = h.y ?? (e.y - e.h * 0.55);
  if (h.src !== 'dot') g.clashT = g.realTime;   // the HUD keeps its prompts down for a moment after any exchange
  // ---- shields
  if (e.blocks && e.blocks(h, dir) && !h.ignoreShield) {
    if (h.breach) { e.guard = 0; e.stunFor(1.8); fx.text(e.x, e.y - e.h - 8, 'GUARD BROKEN', { color: '#ffd76a', size: 9, target: e }); g.audio.play('break'); }
    else {
      e.guard += (h.poise || 20) * 1.1; e.guardFlash = 0.2;
      fx.sparks(cx - dir * 6, cy, Math.PI * (dir > 0 ? 1 : 0), 7, '#dfe8f4'); fx.stop(0.03);
      g.audio.play('clang');
      e.vx += dir * 30;
      if (e.guard >= e.def.guard) { e.guard = 0; e.stunFor(1.6); fx.text(e.x, e.y - e.h - 8, 'GUARD BROKEN', { color: '#ffd76a', size: 9, target: e }); g.audio.play('break'); }
      else fx.text(e.x, e.y - e.h - 4, '\u26e8 BLOCKED', { color: '#dfe8f4', size: 7, target: e });
      if (e.def.boss) { if (!e.aggro) e.notice(); } else e.addThreat(h.dmg || 10, 50);
      return { blocked: true, dmg: 0 };
    }
  }
  // ---- numbers: the kit's formula (scaling.js). h.dmg arrives as power x item bonus x the hero's tier;
  // here it gets the 0.9-1.1 roll, the bonuses (which add up) and the crit
  let dmg = h.src === 'dot' ? h.dmg : rollPower(h.dmg);
  let crit = !!h.crit;
  if (p.critNext > 0 && h.src !== 'dot') { crit = true; if (h.src === 'melee') p.critNext = 0; }
  let bonus = 0;
  if (item) {
    if (hasAffix(item, 'brutal')) bonus += 0.2;
    if (hasAffix(item, 'vsBleed') && e.st.bleed > 0) bonus += 0.4;
    if (hasAffix(item, 'vsBurn') && e.st.burn > 0) bonus += 0.4;
    if (hasAffix(item, 'vsFrost') && (e.st.frost > 0 || e.st.frozen > 0)) bonus += 0.4;
  }
  if (h.src !== 'dot') {
    if (p.perks.has('opening') && e.hp >= e.maxHp) bonus += 0.6;
    if (p.perks.has('kindling') && e.st.burn > 0) bonus += 0.25;
    if (p.perks.has('glassbell')) bonus += 0.3;
    if (p.perks.has('momentum') && h.src === 'melee') bonus += Math.min(0.3, p.comboHits * 0.06);
    if (p.rage > 0) bonus += 0.25;
  }
  dmg *= 1 + bonus;
  // [m] a crit is x2 times the strike's own multiplier; Keen adds 0.35 to that multiplier
  if (crit) dmg *= CRIT.base * ((h.critMul || 1) + (hasAffix(item, 'keen') ? 0.35 : 0));
  if (e.st.frozen > 0 && h.src === 'melee') { e.st.frozen = 0; }           // a blow shatters the ice
  dmg = Math.max(1, Math.round(dmg));
  e.hp -= dmg;
  e.flash = h.src === 'dot' ? Math.max(e.flash, 0.3) : 1; e.lastHit = g.time;
  if (h.src !== 'dot') e.hitFrame = fx.frame;          // white for two frames, then red for two
  // damage taken is threat; during a wind-up it is also breach
  if (e.def.boss) { if (!e.aggro) e.notice(true); }
  else { e.addThreat(dmg, 50); if (h.src !== 'dot' || e.windingUp()) e.addBreach(dmg, h.breachBonus ?? (h.breach ? 1 : 0)); }
  if (!e.def.boss) e.checkEnrage();
  const scale = (item ? itemMult(item) : 1) * p.statMult(item ? item.def.stats : ['cunning']);
  if (h.status) applyStatus(e, h.status, scale);
  if (item && h.src !== 'dot') {
    if (hasAffix(item, 'addBleed')) applyStatus(e, { bleed: 1 }, scale);
    if (hasAffix(item, 'addBurn')) applyStatus(e, { burn: 1 }, scale);
    if (hasAffix(item, 'addFrost')) applyStatus(e, { frost: 1 }, scale);
  }
  // ---- stagger and knockback
  if (h.src !== 'dot') {
    e.poise += h.poise ?? 20;
    const kb = (h.kb ?? 120) * (e.def.kbResist ?? 1) * (crit ? 1.3 : 1);
    if (!e.def.rooted) { e.vx += dir * kb; if (h.lift && e.onGround) e.vy = -h.lift; }
    if (e.def.boss) { if (e.poise >= e.def.poise) { e.poise = 0; e.stagger(1.8, true); } }
    else { e.poise = 0; if (!e.superArmour()) e.stagger(AI_MICRO, false); }
  }
  // ---- feel: a star at the contact, spark streaks in the weapon's colour, drops of the enemy's blood,
  // hit-stop of 3 frames (4 on a crit or a big blow, 6 on a finisher) and a 2 px shake (5 on a finisher)
  // the weapon's colour: the sparks of the blow, and the streaks a kill bursts with
  const tint = h.src === 'dot' ? h.color || null : crit ? '#ffd76a' : h.pal ? h.pal.body : h.tint || '#a6dcff';
  if (h.src !== 'dot') {
    const fwd = dir > 0 ? 0 : Math.PI, fin = !!h.finisher;
    fx.blood(cx, cy, dir > 0 ? -0.6 : Math.PI + 0.6, crit || fin ? 5 : 3 + ((Math.random() * 2) | 0), e.def.blood || BLOOD.default, { speed: 170 });
    fx.sparks(cx, cy, fwd, crit || fin ? 10 : 6 + ((Math.random() * 3) | 0), tint, { spread: 1.7 });
    fx.light(cx, cy, { r: crit ? 34 : 24, color: tint, life: 0.1, a: 0.6 });
    if (h.src === 'melee' || h.cut !== undefined) fx.impact(cx, cy, { ang: h.cut ?? fwd, crit, size: crit ? 1.2 : h.big ? 1.1 : 1, color: tint });
    if (!h.noStop) fx.stop(FRAMES(fin && h.src === 'melee' ? 6 : crit || h.big ? 4 : 3));
    fx.addShake(fin ? 5 : crit ? 3 : 2);
    fx.kick(dir * (crit ? 3 : 1.5), 0);
    // the last blow of a chain lands harder: the view punches in and time drags for a moment
    if (h.finisher && h.src === 'melee') { fx.bump(crit ? 0.03 : 0.02); fx.slow(0.09, 0.45); }
    g.audio.play(crit ? 'crit' : h.big ? 'hitHeavy' : 'hit');
    fx.text(e.x, e.y - e.h - 2, dmg, { color: crit ? '#ffe066' : '#ffffff', size: crit ? 12 : 9, crit, target: e });
  } else if (g.time - (e.dotTextT || 0) > 0.45) {
    e.dotTextT = g.time;
    fx.text(e.x, e.y - e.h - 2, Math.max(1, Math.round(h.shown || dmg)), { color: h.color || '#ff9a7a', size: 7, target: e, channel: 'dot' });
  }
  // ---- what landing a blow gives back
  if (h.src === 'melee' || h.src === 'ranged') p.onWeaponHit(dmg);
  if (h.src === 'melee') {
    for (const w of p.weapons) if (w && w.ammoMax && w.ammo < w.ammoMax) w.ammo++;
    for (const s of p.skills) if (s && s.cd > 0) s.cd = Math.max(0, s.cd - 0.3);
  }
  let killed = false;
  if (e.hp <= 0) {
    killed = true; e.killTint = h.pal ? h.pal.body : tint; e.die(h, item);
    // a killing blow holds longer than a hit and rings out: two frames of hit-stop on top of the blow's own
    // (four for an elite), one tick's kills counted once
    // (the enemy holds a capped white for three frames, then bursts apart with streaks in the weapon's colour: fx.gib)
    if (h.src !== 'dot') {
      if (e.def.boss) fx.stop(0.2); else fx.stopMore(FRAMES(e.elite ? 4 : 2));
      fx.bump(e.def.boss ? 0.05 : 0.018); g.audio.play('slay');
    }
  }
  return { blocked: false, dmg, killed, crit };
}

// Area damage from the player's side (explosions, quakes, the Knell).
export function blast(g, x, y, r, dmg, o = {}) {
  const hits = [];
  for (const e of g.enemies) {
    if (e.dead) continue;
    const ex = clamp(x, e.x - e.w / 2, e.x + e.w / 2), ey = clamp(y, e.y - e.h, e.y);
    if (Math.hypot(ex - x, ey - y) > r) continue;
    hits.push(e);
    hitEnemy(g, e, { dmg, dir: Math.sign(e.x - x) || 1, kb: o.kb ?? 200, lift: o.lift ?? 120, poise: o.poise ?? 60, src: o.src || 'skill', item: o.item, status: o.status, ignoreShield: true, noStop: true, big: true });
  }
  for (const pr of g.props) if (pr.breakable && !pr.dead && Math.hypot(pr.x - x, pr.y - 10 - y) < r) pr.hit(g, Math.sign(pr.x - x) || 1);
  if (o.color) {
    g.fx.ring(x, y, { r, color: o.color, life: 0.3, width: 3 });
    g.fx.burst(x, y, 22, { color: o.color, speed: r * 3.2, life: 0.45, size: 2.6, gravity: 200, glow: true });
    g.fx.light(x, y, { r: r * 1.6, color: o.color, life: 0.1, a: 0.6 });
  }
  g.fx.addShake(o.shake ?? 5); g.fx.stop(0.04);
  return hits;
}

// Damage arriving at the player. Returns 'hit' | 'parry' | 'block' | 'dodge' | false.
export function hurtPlayer(g, h) {
  const p = g.player, fx = g.fx;
  if (p.dead || g.frozen) return false;
  if (h.src !== 'dot' && h.src !== 'hazard') g.clashT = g.realTime;
  if (p.invuln > 0) {
    if (p.state === 'roll' && !p.perfectDodged && p.stateT <= MOVE.perfectDodge && h.src !== 'hazard' && h.src !== 'dot') {   // [m] 0.25 s window
      p.perfectDodged = true;
      fx.text(p.x, p.y - 44, 'DODGED', { color: '#bff5ee', size: 7, target: p });
      if (p.perks.has('counterweight')) for (const s of p.skills) if (s) s.cd = Math.max(0, s.cd - 3);
      p.afterRoll = Math.max(p.afterRoll, 1.1);
    }
    return 'dodge';
  }
  const dir = h.dir || Math.sign(p.x - (h.x ?? p.x - p.facing)) || 1;
  const shield = p.guardItem();
  if (shield && p.state === 'guard' && !h.unblockable && dir === -p.facing) {
    if (p.stateT <= shield.def.parry) {
      // --- parry
      p.riposte = 2.2; p.parryFlash = 0.3; p.invuln = Math.max(p.invuln, 0.3);
      fx.ring(p.x + p.facing * 10, p.y - 20, { r: 46, color: '#ffffff', life: 0.25, width: 3 });
      fx.sparks(p.x + p.facing * 10, p.y - 20, p.facing > 0 ? 0 : Math.PI, 16, '#ffe9a8');
      fx.stop(0.11); fx.addShake(4); fx.bump(0.035); fx.light(p.x, p.y - 20, { r: 110, color: '#ffffff', life: 0.18 });
      g.audio.play('parry');
      fx.text(p.x, p.y - 46, 'PARRY!', { color: '#ffffff', size: 10, target: p });
      if (h.attacker && !h.attacker.dead && !h.ranged && !h.attacker.def.boss) h.attacker.stunFor(1.7);
      if (h.attacker && h.attacker.def.boss && !h.ranged) { h.attacker.poise += 120; }
      if (hasAffix(shield, 'resound')) blast(g, p.x, p.y - 16, 70, 15 * itemMult(shield) * p.statMult(['resolve']), { status: { stun: 1.2 }, color: '#ffe9a8', item: shield, kb: 240 });
      if (p.perks.has('counterweight')) for (const s of p.skills) if (s) s.cd = Math.max(0, s.cd - 3);
      return 'parry';
    }
    // --- block
    const absorb = hasAffix(shield, 'bastion') ? 0.9 : shield.def.block;
    const dmgB = Math.max(1, Math.round(h.dmg * (1 - absorb)));
    p.hp -= dmgB; p.bx = (p.bx || 0) + dir * 80; p.blockFlash = 0.2;
    fx.sparks(p.x + p.facing * 10, p.y - 20, p.facing > 0 ? 0 : Math.PI, 8, '#dfe8f4'); fx.stop(0.04); fx.addShake(2);
    fx.text(p.x, p.y - 44, dmgB, { color: '#c8d2e0', size: 8, target: p, channel: 'block' });
    g.audio.play('clang');
    if (hasAffix(shield, 'thorns') && h.attacker && !h.attacker.dead) hitEnemy(g, h.attacker, { dmg: 18 * itemMult(shield) * p.statMult(['resolve']), src: 'skill', item: shield, poise: 40 });
    if (p.hp <= 0) p.hp = 1;
    return 'block';
  }
  // ---- a clean hit
  let dmg = h.dmg;
  // [m] damage reduction never passes 30%; a trap never takes more than 30% of max life in one hit
  const reduce = Math.min(DEFENCE.reduceCap, p.perks.has('tempered') ? 0.15 : 0);
  dmg *= 1 - reduce;
  if (h.src === 'hazard') dmg = Math.min(dmg, p.maxHp * DEFENCE.trapCap);
  if (p.curse > 0 && h.src !== 'dot') { dmg = p.hp + p.barrier + 999; fx.text(p.x, p.y - 50, 'THE CURSE TAKES YOU', { color: '#ff5a8a', size: 9, life: 1.4, target: p }); }
  dmg = Math.max(1, Math.round(dmg));
  if (p.barrier > 0) { const a = Math.min(p.barrier, dmg); p.barrier -= a; dmg -= a; }
  // mercy: one blow cannot take you from healthy to dead
  if (dmg >= p.hp && p.hp > p.maxHp * 0.3 && p.mercyT <= 0 && !(p.curse > 0)) { dmg = p.hp - 1; p.mercyT = 30; fx.spared(); }
  const before = p.hp;
  p.hp -= dmg;
  // statuses on the hero scale like enemy damage (bleed and burn bases are sized for the hero's weapons)
  if (h.status) applyStatus(p, h.status, 0.46 * (h.attacker && h.attacker.dmgMul ? h.attacker.dmgMul : SCALE.mobDamage(g.run.tier || 1)));
  if (h.src === 'dot' && g.time - (p.dotTextT || 0) > 0.5) { p.dotTextT = g.time; fx.text(p.x, p.y - 42, dmg, { color: h.color || '#ff9a7a', size: 7, target: p, channel: 'dot' }); }
  if (h.src !== 'dot') {
    p.rallyHit(before, dmg);
    p.invuln = 0.75; p.hurtT = 0.28; p.comboHits = 0;
    p.bx = dir * (h.kb ?? 190); if (h.lift !== 0) p.vy = Math.min(p.vy, -(h.lift ?? 150));
    p.interrupt();
    // the hero flashes red for two frames and the view gets a red edge; the play itself is never tinted
    fx.blood(p.x, p.y - 20, dir > 0 ? -0.4 : Math.PI + 0.4, 5, '#e8404a');
    fx.sparks(p.x, p.y - 22, dir > 0 ? 0 : Math.PI, 6, '#ff6a5a', { spread: 2 });
    fx.stop(0.09); fx.addShake(5); fx.hurtFlash(); p.hurtFrame = fx.frame;
    g.audio.play('hurt'); g.input.rumble(0.8, 140);
    fx.text(p.x, p.y - 44, dmg, { color: '#ff7a6a', size: 10, target: p, channel: 'hurt' });
    p.unhit = 0;
    if (p.perks.has('ironhide') && p.barrierCd <= 0) { p.barrier = Math.round(p.maxHp * 0.1); p.barrierT = 4; p.barrierCd = 10; }
    g.run.hitsTaken++; g.run.noHitKills = 0;
  }
  if (p.hp <= 0) {
    if (p.perks.has('secondwind') && !p.secondWindUsed && !(p.curse > 0)) {
      p.secondWindUsed = true; p.hp = Math.round(p.maxHp * 0.25); p.invuln = 2; p.rally = 0;
      fx.ring(p.x, p.y - 18, { r: 90, color: '#58d6c9', life: 0.5, width: 4 }); fx.flash('#58d6c9', 0.5);
      blast(g, p.x, p.y - 16, 90, 5, { status: { stun: 1.5 }, kb: 300 });
      fx.text(p.x, p.y - 52, 'SECOND WIND', { color: '#58d6c9', size: 10, life: 1.4, target: p });
    } else { p.hp = 0; p.die(h); }
  }
  return 'hit';
}

// Is there a wall close behind this enemy (for "pinned" crits)?
export function wallBehind(g, e, dir, range = 30) {
  const x = e.x + dir * (e.w / 2 + range), y = e.y - e.h * 0.5;
  return isSolidTile(g.level.tileAtPx(x, y)) || isSolidTile(g.level.tileAtPx(e.x + dir * (e.w / 2 + range * 0.5), y));
}
