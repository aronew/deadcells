// Things in flight and things on the floor: projectiles, ground zones, traps and loose pickups.
import { clamp, rnd, TAU, lerp } from '../core/util.js';
import { T, isSolidTile, isOneWayTile } from '../world/tiles.js';
import { hitEnemy, blast, hurtPlayer, applyStatus } from './combat.js';
import { itemMult, adjLevel, ITEMS } from './items.js';
import { LOOT, goldPickups } from '../world/loot.js';
import { lineOfSight } from './physics.js';
import { art, sprite } from '../render/art.js';

export function floorBelow(L, x, y, max = 260) {
  for (let d = 0; d < max; d += 4) {
    const t = L.tileAtPx(x, y + d);
    if (isSolidTile(t) || isOneWayTile(t)) return Math.floor((y + d) / T) * T;
  }
  return y + max;
}

// ------------------------------------------------------------------ projectiles
export const SHOT_LOOK = {
  arrow: { color: '#e8e0c8', len: 13 },
  bolt: { color: '#ffd0a0', len: 13, glow: 26, breakable: true, reflect: true },
  knife: { color: '#dfe8f4', len: 7, spin: 0 },
  key: { color: '#d8b45a', len: 8, glow: 16, breakable: true },
  dart: { color: '#ffe9a8', len: 6, glow: 18 },
  slag: { color: '#ffb060', r: 2.2, glow: 30, trail: '#ff7a2a' },
  rime: { color: '#bfefff', r: 3.2, glow: 44, trail: '#bfefff' },
  pot: { color: '#c8703a', r: 4, spin: 9 },
  flask: { color: '#9adfff', r: 4, spin: 9, glow: 26 },
  firepot: { color: '#e08a3a', r: 4.5, spin: 8, glow: 34, trail: '#ffb060', breakable: true },
  glob: { color: '#9dff6a', r: 4, glow: 30, trail: '#6fc44a', breakable: true },
  wisp: { color: '#c08aff', r: 4.5, glow: 50, trail: '#c08aff', breakable: true, reflect: true },
  orb: { color: '#9ec0ff', r: 5, glow: 60, trail: '#9ec0ff', reflect: true },
  gold: { color: '#ffd76a', r: 4, glow: 50, trail: '#ffd76a', reflect: true },
  slagball: { color: '#ff8a3a', r: 6.5, glow: 70, trail: '#ff7a2a' },
  shock: { color: '#ffb060', glow: 60 },
};

export function makeShot(o) {
  const look = SHOT_LOOK[o.kind] || SHOT_LOOK.arrow;
  return { gravity: 0, life: 1.5, r: look.r || 2.5, pierce: 0, t: 0, dead: false, hitSet: new Set(), color: look.color, glow: look.glow || 0,
    breakable: !!look.breakable && o.owner === 'enemy', reflect: !!look.reflect, look, ...o };
}

function burstShot(g, s) {
  const fx = g.fx, L = g.level, p = g.player;
  const fy = floorBelow(L, s.x, s.y - 8, 80);
  const near = (r) => Math.hypot(clamp(s.x, p.x - p.w / 2, p.x + p.w / 2) - s.x, clamp(s.y, p.y - p.h, p.y) - s.y) < r;
  switch (s.explode) {
    case 'firepot':
      blast(g, s.x, s.y, 54, s.dmg, { item: s.item, status: { burn: 1 }, color: '#ffb060', shake: 6 });
      g.addZone({ type: 'fire', owner: 'player', x: s.x, y: fy, w: 86, life: 4.5, dmg: s.dmg * 0.22, item: s.item });
      g.audio.play('explode');
      break;
    case 'rimeflask':
      blast(g, s.x, s.y, 62, s.dmg, { item: s.item, status: { freeze: 3.2 }, color: '#bfefff', shake: 4, kb: 40, lift: 0 });
      g.audio.play('freeze');
      break;
    case 'enemyfire':
      fx.ring(s.x, s.y, { r: 34, color: '#ffb060', life: 0.25, width: 3 }); fx.burst(s.x, s.y, 16, { color: '#ffb060', speed: 150, life: 0.4, glow: true, gravity: 200 });
      fx.light(s.x, s.y, { r: 90, color: '#ffb060', life: 0.2 }); fx.addShake(3);
      if (near(30)) hurtPlayer(g, { dmg: s.dmg, x: s.x, attacker: s.attacker, ranged: true, status: { burn: 1 }, kb: 150 });
      g.addZone({ type: 'fire', owner: 'enemy', x: s.x, y: fy, w: s.zoneW || 58, life: s.zoneLife || 3.2, dmg: s.dmg * 0.3 });
      g.audio.play('explode', 0.7);
      break;
    case 'glob':
      fx.burst(s.x, s.y, 12, { color: '#9dff6a', speed: 120, life: 0.4, gravity: 500 }); fx.ring(s.x, s.y, { r: 22, color: '#9dff6a', life: 0.2 });
      if (near(20)) hurtPlayer(g, { dmg: s.dmg, x: s.x, attacker: s.attacker, ranged: true, status: { poison: s.dmg * 0.35 }, kb: 90, lift: 60 });
      g.audio.play('splat');
      break;
    case 'orb':
      fx.ring(s.x, s.y, { r: 28, color: s.color, life: 0.25, width: 3 }); fx.burst(s.x, s.y, 12, { color: s.color, speed: 140, life: 0.35, glow: true, gravity: 0 });
      if (near(24)) hurtPlayer(g, { dmg: s.dmg, x: s.x, attacker: s.attacker, ranged: true, kb: 160 });
      g.audio.play('explode', 0.5, 1.6);
      break;
    default: break;
  }
}

function shotImpact(g, s) {
  if (s.explode) burstShot(g, s);
  else {
    g.fx.sparks(s.x, s.y, Math.atan2(-s.vy, -s.vx), 5, s.color);
    if (s.kind === 'arrow' || s.kind === 'bolt' || s.kind === 'knife') g.audio.play('tick', 0.5);
  }
  s.dead = true;
}

function stepShot(g, s, dt) {
  const L = g.level, p = g.player;
  if (s.homing && s.owner === 'enemy' && !p.dead) {
    const want = Math.atan2(p.y - 18 - s.y, p.x - s.x), cur = Math.atan2(s.vy, s.vx);
    let d = want - cur; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
    const a = cur + clamp(d, -s.homing * dt, s.homing * dt), sp = Math.hypot(s.vx, s.vy);
    s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp;
  }
  if (s.accel) { const sp = Math.hypot(s.vx, s.vy) || 1, k = Math.min(s.maxSpeed || 600, sp + s.accel * dt) / sp; s.vx *= k; s.vy *= k; }
  s.vy += s.gravity * dt;
  const dist = Math.hypot(s.vx, s.vy) * dt, n = Math.max(1, Math.ceil(dist / 5));
  for (let i = 0; i < n && !s.dead; i++) {
    s.x += s.vx * dt / n; s.y += s.vy * dt / n;
    if (s.kind === 'shock') {
      // a wave that runs along the floor and dies at walls and ledges
      if (L.solidAtPx(s.x + Math.sign(s.vx) * 4, s.y - 6) || !(L.solidAtPx(s.x, s.y + 4) || isOneWayTile(L.tileAtPx(s.x, s.y + 4)))) { s.dead = true; break; }
    } else if (L.solidAtPx(s.x, s.y)) { shotImpact(g, s); break; }
    else if (s.arc && s.vy > 0 && isOneWayTile(L.tileAtPx(s.x, s.y)) && (s.y % T) < 6) { shotImpact(g, s); break; }
    for (const b of L.blockers) if (!b.open && s.x > b.x0 && s.x < b.x1 && s.y > b.y0 && s.y < b.y1) {
      if (s.owner === 'player' && b.door) b.door.hit(g, Math.sign(s.vx) || 1, false);
      shotImpact(g, s); break;
    }
    if (s.dead) break;
    if (s.owner === 'player') {
      for (const e of g.enemies) {
        if (e.dead || !e.active || s.hitSet.has(e)) continue;
        if (s.x < e.x - e.w / 2 - s.r || s.x > e.x + e.w / 2 + s.r || s.y < e.y - e.h - s.r || s.y > e.y + s.r) continue;
        if (s.explode) { shotImpact(g, s); break; }
        s.hitSet.add(e);
        const d = Math.abs(e.x - (s.sx ?? s.x));
        const crit = s.critFn ? !!s.critFn({ player: p, enemy: e, move: { reach: 0 }, moveIndex: 0, dist: d, pinned: false }) : false;
        const res = hitEnemy(g, e, { dmg: s.dmg, crit, critMul: s.critMul, breachBonus: s.breachBonus, dir: Math.sign(s.vx) || 1, kb: s.kb ?? 90, poise: s.poise ?? 18, item: s.item, src: 'ranged', status: s.status, x: s.x, y: s.y, noStop: s.kind === 'slag' || s.kind === 'dart' });
        if (res.blocked || s.pierce <= 0) { s.dead = true; break; }
        s.pierce--;
      }
      if (!s.dead) for (const pr of g.props) if (pr.breakable && !pr.dead && !s.hitSet.has(pr) && Math.abs(pr.x - s.x) < pr.w / 2 + s.r && s.y > pr.y - pr.h && s.y < pr.y) {
        s.hitSet.add(pr); pr.hit(g, Math.sign(s.vx) || 1, false);
        if (s.explode) shotImpact(g, s); else if (s.pierce-- <= 0) s.dead = true;
        break;
      }
    } else if (!p.dead && s.x > p.x - p.w / 2 - s.r && s.x < p.x + p.w / 2 + s.r && s.y > p.y - p.h - s.r && s.y < p.y + s.r) {
      if (s.explode) {
        if (p.invuln > 0) { hurtPlayer(g, { dmg: 0, x: s.x }); continue; }
        shotImpact(g, s); break;
      }
      const res = hurtPlayer(g, { dmg: s.dmg, dir: Math.sign(s.vx) || 1, x: s.x, attacker: s.attacker, ranged: true, status: s.status, unblockable: s.unblockable, kb: s.kb ?? 130, lift: s.lift });
      if (res === 'parry' && s.reflect) {
        // turned back on its owner
        s.owner = 'player'; s.vx = -s.vx * 1.5; s.vy = -Math.abs(s.vy) * 0.2 - 10; s.dmg *= 3.2; s.hitSet = new Set(); s.life = 1.6; s.homing = 0; s.breakable = false; s.critFn = null; s.item = null;
        s.sx = s.x; s.color = '#ffffff'; s.kb = 200; s.poise = 60;
      } else if (res === 'dodge') { /* passes through the roll */ }
      else if (res) { s.dead = true; if (s.kind === 'shock') g.fx.burst(s.x, s.y - 8, 10, { color: s.color, speed: 160, life: 0.3, glow: true }); break; }
    }
  }
  const lk = s.look;
  if (lk.trail && Math.random() < 0.7) g.fx.part({ x: s.x + rnd(-1, 1), y: s.y + rnd(-1, 1), vx: -s.vx * 0.05, vy: -s.vy * 0.05 - 10, life: 0.28, max: 0.28, size: (lk.r || 2) * 0.7, color: lk.trail, gravity: 0, drag: 2, glow: true, shrink: true });
  if (s.kind === 'shock' && Math.random() < 0.8) g.fx.part({ x: s.x, y: s.y - rnd(0, 14), vx: -s.vx * 0.1, vy: -rnd(30, 90), life: 0.3, max: 0.3, size: 2.4, color: Math.random() < 0.5 ? '#ffe9a8' : '#ff8a3a', gravity: 300, drag: 1, glow: true, shrink: true });
}

export function updateProjectiles(g, dt) {
  const arr = g.projectiles;
  for (let i = arr.length - 1; i >= 0; i--) {
    const s = arr[i];
    s.life -= dt; s.t += dt;
    if (s.life <= 0 && !s.dead) { if (s.explode && s.arc) burstShot(g, s); s.dead = true; }
    if (!s.dead) stepShot(g, s, dt);
    if (s.dead) { arr[i] = arr[arr.length - 1]; arr.pop(); }
  }
}

export function drawProjectile(ctx, s) {
  const lk = s.look, a = Math.atan2(s.vy, s.vx);
  const x = Math.round(s.x), y = Math.round(s.y);
  ctx.lineCap = 'round';
  if (s.kind === 'shock') {
    const d = Math.sign(s.vx) || 1, h = 16 + Math.sin(s.t * 40) * 3;
    ctx.fillStyle = '#ff8a3a'; ctx.beginPath(); ctx.moveTo(x - d * 12, y); ctx.quadraticCurveTo(x + d * 2, y - h * 0.4, x + d * 5, y - h); ctx.quadraticCurveTo(x + d * 8, y - h * 0.4, x + d * 9, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.moveTo(x - d * 5, y); ctx.quadraticCurveTo(x + d * 3, y - h * 0.3, x + d * 5, y - h * 0.7); ctx.quadraticCurveTo(x + d * 6, y - h * 0.3, x + d * 7, y); ctx.closePath(); ctx.fill();
    return;
  }
  if (lk.len) {
    const c = Math.cos(a), sn = Math.sin(a);
    ctx.strokeStyle = '#07090d'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x - c * lk.len, y - sn * lk.len); ctx.lineTo(x, y); ctx.stroke();
    ctx.strokeStyle = s.color; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x - c * lk.len, y - sn * lk.len); ctx.lineTo(x, y); ctx.stroke();
    if (s.kind === 'arrow' || s.kind === 'bolt') { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - c * 3, y - sn * 3); ctx.lineTo(x, y); ctx.stroke(); }
    return;
  }
  const r = lk.r || 3;
  ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.arc(x, y, r + 1, 0, TAU); ctx.fill();
  ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.4, 0, TAU); ctx.fill();
  if (lk.spin) { const q = s.t * lk.spin; ctx.strokeStyle = '#07090d'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - Math.cos(q) * r, y - Math.sin(q) * r); ctx.lineTo(x + Math.cos(q) * r, y + Math.sin(q) * r); ctx.stroke(); }
}

// ------------------------------------------------------------------ zones (burning floor, sigils, tolls)
export function updateZones(g, dt) {
  const p = g.player, fx = g.fx;
  for (let i = g.zones.length - 1; i >= 0; i--) {
    const z = g.zones[i];
    z.t = (z.t || 0) + dt; z.life -= dt;
    if (z.type === 'fire') {
      z.tick = (z.tick || 0) - dt;
      if (Math.random() < 0.6) fx.part({ x: z.x + rnd(-z.w / 2, z.w / 2), y: z.y - rnd(0, 4), vx: rnd(-8, 8), vy: -rnd(30, 80), life: 0.45, max: 0.45, size: rnd(1.5, 3), color: Math.random() < 0.4 ? '#ffe9a8' : z.owner === 'player' ? '#ffb060' : '#ff6a3a', gravity: -60, drag: 1, glow: true, shrink: true });
      if (z.tick <= 0) {
        z.tick = 0.4;
        if (z.owner === 'player') {
          const scale = (z.item ? itemMult(z.item) : 1) * p.statMult(z.item ? z.item.def.stats : ['cunning']);
          for (const e of g.enemies) if (!e.dead && e.active && Math.abs(e.x - z.x) < z.w / 2 + e.w / 2 && e.y > z.y - 10 && e.y - e.h < z.y + 4) { applyStatus(e, { burn: 1 }, scale); hitEnemy(g, e, { dmg: z.dmg, src: 'dot', item: z.item, color: '#ffb060' }); }
        } else if (Math.abs(p.x - z.x) < z.w / 2 + 2 && p.y > z.y - 8 && p.y < z.y + 8) hurtPlayer(g, { dmg: z.dmg, src: 'dot', status: { burn: 1 }, color: '#ffb060' });
      }
    } else if (z.type === 'sigil') {
      // a marked patch of floor that erupts after a delay
      if (!z.fired && z.t >= z.delay) {
        z.fired = true; z.life = 0.3;
        const col = z.color || '#c08aff';
        fx.beam({ x0: z.x, y0: z.y, x1: z.x, y1: z.y - z.h, color: col, width: z.r * 2, life: 0.3 });
        fx.burst(z.x, z.y, 18, { color: col, speed: 240, dir: -Math.PI / 2, spread: 0.9, life: 0.5, glow: true, gravity: 300 });
        fx.light(z.x, z.y - z.h / 2, { r: z.h * 1.4, color: col, life: 0.25 }); fx.addShake(z.shake ?? 3);
        g.audio.play(z.sound || 'erupt', 0.8);
        if (Math.abs(p.x - z.x) < z.r + p.w / 2 && p.y > z.y - z.h && p.y - p.h < z.y + 2) hurtPlayer(g, { dmg: z.dmg, x: z.x, attacker: z.attacker, unblockable: true, kb: 120, lift: 260, status: z.status });
        if (z.fire) g.addZone({ type: 'fire', owner: 'enemy', x: z.x, y: z.y, w: z.r * 2 + 8, life: z.fire, dmg: z.dmg * 0.25 });
      }
    } else if (z.type === 'ring') {
      // an expanding toll: roll through the wavefront
      z.rad = (z.rad || 0) + z.speed * dt;
      const d = Math.hypot(p.x - z.x, p.y - 18 - z.y);
      if (!z.hit && Math.abs(d - z.rad) < 9 && z.rad > 14) {
        const res = hurtPlayer(g, { dmg: z.dmg, x: z.x, attacker: z.attacker, unblockable: true, kb: 200 });
        if (res) z.hit = true;
      }
      if (z.rad > z.max) z.life = 0;
    }
    if (z.life <= 0) g.zones.splice(i, 1);
  }
}

export function drawZone(ctx, z, time) {
  if (z.type === 'fire') {
    const a = clamp(z.life / 0.6, 0, 1);
    ctx.globalAlpha = 0.55 * a;
    ctx.fillStyle = z.owner === 'player' ? '#ffb060' : '#ff5a2a';
    for (let x = -z.w / 2; x < z.w / 2; x += 5) {
      const h = 5 + Math.sin(time * 13 + x * 0.9 + z.x) * 3 + Math.sin(time * 7 + x * 0.3) * 2;
      ctx.fillRect(Math.round(z.x + x), Math.round(z.y - h), 5, Math.ceil(h));
    }
    ctx.globalAlpha = 0.8 * a; ctx.fillStyle = '#ffe9a8';
    for (let x = -z.w / 2 + 2; x < z.w / 2 - 2; x += 7) { const h = 2 + Math.sin(time * 16 + x + z.x) * 1.5; ctx.fillRect(Math.round(z.x + x), Math.round(z.y - h), 3, Math.ceil(h)); }
    ctx.globalAlpha = 1;
  } else if (z.type === 'sigil' && !z.fired) {
    const k = clamp(z.t / z.delay, 0, 1), col = z.color || '#c08aff';
    ctx.globalAlpha = 0.25 + 0.5 * k;
    ctx.fillStyle = col; ctx.fillRect(Math.round(z.x - z.r), Math.round(z.y - 2), z.r * 2, 2);
    ctx.globalAlpha = 0.10 + 0.22 * k * (0.6 + 0.4 * Math.sin(time * 30));
    ctx.fillRect(Math.round(z.x - z.r * k), Math.round(z.y - z.h), Math.ceil(z.r * 2 * k), z.h);
    ctx.globalAlpha = 0.9; ctx.strokeStyle = z.red === false ? col : '#ff4a4a'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(z.x, z.y - 1, z.r * (1.2 - 0.2 * k), 3, 0, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 1;
  } else if (z.type === 'ring' && z.rad > 2) {
    const a = clamp(1 - z.rad / z.max, 0, 1);
    ctx.globalAlpha = 0.35 + 0.6 * a; ctx.strokeStyle = z.color || '#ffd76a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(z.x, z.y, Math.max(1, z.rad), 0, TAU); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(z.x, z.y, Math.max(1, z.rad - 2), 0, TAU); ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

// ------------------------------------------------------------------ traps the player sets
export function updateTraps(g, dt) {
  const p = g.player;
  for (let i = g.traps.length - 1; i >= 0; i--) {
    const tr = g.traps[i];
    tr.t = (tr.t || 0) + dt; tr.life -= dt;
    if (!tr.landed) { tr.y = floorBelow(g.level, tr.x, tr.y - 10, 200); tr.landed = true; }
    if (tr.type === 'snare' && tr.t > 0.35) {
      for (const e of g.enemies) {
        if (e.dead || !e.active || e.def.flying || Math.abs(e.x - tr.x) > 12 + e.w / 2 || Math.abs(e.y - tr.y) > 14) continue;
        hitEnemy(g, e, { dmg: tr.dmg, src: 'skill', item: tr.item, status: { root: e.def.boss ? 1.5 : 4, bleed: 2 }, kb: 0, poise: 80, ignoreShield: true, big: true, x: e.x, y: e.y - 6 });
        g.fx.sparks(tr.x, tr.y - 4, -Math.PI / 2, 12, '#dfe8f4'); g.audio.play('snap');
        tr.life = 0; break;
      }
    } else if (tr.type === 'totem') {
      tr.cd = (tr.cd || 0.3) - dt;
      if (tr.cd <= 0) {
        let best = null, bd = 190;
        for (const e of g.enemies) {
          if (e.dead || !e.active) continue;
          const d = Math.hypot(e.x - tr.x, e.y - e.h / 2 - tr.y + 20);
          if (d < bd && lineOfSight(g.level, tr.x, tr.y - 22, e.x, e.y - e.h / 2, g.level.blockers)) { bd = d; best = e; }
        }
        if (best) {
          const a = Math.atan2(best.y - best.h / 2 - (tr.y - 22), best.x - tr.x);
          g.shoot({ x: tr.x, y: tr.y - 22, vx: Math.cos(a) * 420, vy: Math.sin(a) * 420, kind: 'dart', owner: 'player', dmg: tr.dmg, life: 0.6, item: tr.item, kb: 40, poise: 10, sx: tr.x });
          g.audio.play('chime', 0.5, 1 + Math.random() * 0.3); tr.cd = 0.42; tr.pulse = 0.2;
        } else tr.cd = 0.15;
      }
      if (tr.pulse > 0) tr.pulse -= dt;
    }
    if (tr.life <= 0) { if (tr.type === 'totem') g.fx.burst(tr.x, tr.y - 16, 10, { color: '#ffe9a8', speed: 80, life: 0.4, glow: true }); g.traps.splice(i, 1); }
  }
}

export function drawTrap(ctx, tr, time) {
  const x = Math.round(tr.x), y = Math.round(tr.y);
  if (tr.type === 'snare') {
    const open = clamp(tr.t / 0.35, 0, 1);
    ctx.strokeStyle = '#07090d'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x, y - 1); ctx.lineTo(x + s * 9 * open, y - 1 - 5 * (1 - open) - 1); ctx.stroke(); }
      ctx.strokeStyle = '#aeb8c6'; ctx.lineWidth = 1.4;
    }
    ctx.fillStyle = '#dfe8f4';
    for (let k = -2; k <= 2; k++) if (k) ctx.fillRect(x + k * 4 * open - 0.5, y - 4, 1, 3);
  } else {
    const fade = tr.life < 1 ? 0.4 + 0.6 * Math.abs(Math.sin(time * 20)) : 1;
    ctx.globalAlpha = fade;
    ctx.fillStyle = '#07090d'; ctx.fillRect(x - 2, y - 20, 4, 20); ctx.fillRect(x - 5, y - 2, 10, 2);
    ctx.fillStyle = '#8a6a40'; ctx.fillRect(x - 1, y - 19, 2, 18);
    const sw = Math.sin(time * 6) * 1.5 + (tr.pulse > 0 ? 2 : 0);
    ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.arc(x + sw, y - 23, 5, 0, TAU); ctx.fill();
    ctx.fillStyle = tr.pulse > 0 ? '#ffffff' : '#ffd76a'; ctx.beginPath(); ctx.arc(x + sw, y - 23, 4, Math.PI, TAU); ctx.fill(); ctx.fillRect(x + sw - 4, y - 23, 8, 2);
    ctx.globalAlpha = 1;
  }
}

// ------------------------------------------------------------------ pickups (brass, resonance, food)
export function dropBrass(g, x, y, amount) {
  if (amount <= 0) return;
  const n = goldPickups(amount);      // [m] up to 6 pickups
  for (let i = 0; i < n; i++) g.pickups.push({ type: 'brass', x, y: y - 8, vx: rnd(-90, 90), vy: rnd(-260, -120), amount: i === 0 ? amount - Math.floor(amount / n) * (n - 1) : Math.floor(amount / n), t: 0, ph: rnd(0, 6) });
}
// Gems burst out like coins and are worth their size in brass (world/loot.js).
export function dropGems(g, x, y, sizes) {
  sizes.forEach((size, i) => g.pickups.push({ type: 'brass', gem: size, x, y: y - 8, vx: rnd(-150, 150), vy: rnd(-340, -160), amount: LOOT.gem[size], t: -i * 0.03, ph: rnd(0, 6) }));
}
export function dropBlueprint(g, x, y, id) { g.pickups.push({ type: 'blueprint', id, x, y: y - 10, vx: rnd(-40, 40), vy: -220, t: 0, ph: rnd(0, 6) }); }
export function dropFood(g, x, y, size = 'small') { g.pickups.push({ type: 'food', size, x, y, t: 0, v: size === 'large' ? 1 : Math.random() < 0.5 ? 0 : 2 }); }
export function dropResonance(g, x, y, amount) {
  for (let i = 0; i < amount; i++) g.pickups.push({ type: 'res', x: x + rnd(-6, 6), y: y - 14 + rnd(-6, 6), vx: rnd(-120, 120), vy: rnd(-200, -60), amount: 1, t: -i * 0.04, ph: rnd(0, 6) });
}

// brass paid into the purse: the HUD rolls its count up to it and shows a "+N" (ui/hud.js gain)
const gainBrass = (g, n) => { if (g.hud.gain) g.hud.gain('brass', n); else g.hud.pulse('brass'); };
export function updatePickups(g, dt) {
  const p = g.player, L = g.level;
  for (let i = g.pickups.length - 1; i >= 0; i--) {
    const c = g.pickups[i];
    c.t += dt;
    const dx = p.x - c.x, dy = p.y - 16 - c.y, d = Math.hypot(dx, dy);
    let take = false;
    if (c.type === 'brass' || c.type === 'res') {
      const pull = !p.dead && c.t > 0.45 && d < (c.type === 'res' ? 260 : 74);
      if (pull) {
        const sp = Math.min(520, 160 + c.t * 420);
        c.vx = lerp(c.vx, (dx / (d || 1)) * sp, 0.25); c.vy = lerp(c.vy, (dy / (d || 1)) * sp, 0.25);
        c.x += c.vx * dt; c.y += c.vy * dt;
      } else if (!c.rest) {
        c.vy += (c.type === 'res' ? 300 : 900) * dt;
        if (c.type === 'res') { c.vx *= 1 - 3 * dt; c.vy *= 1 - 3 * dt; }
        const nx = c.x + c.vx * dt, ny = c.y + c.vy * dt;
        if (L.solidAtPx(nx, c.y)) c.vx *= -0.5; else c.x = nx;
        if (L.solidAtPx(c.x, ny + 3) || (c.vy > 0 && isOneWayTile(L.tileAtPx(c.x, ny + 3)) && (ny + 3) % T < 8)) {
          if (c.vy > 0) { c.y = Math.floor((ny + 3) / T) * T - 3; c.vy *= -0.35; c.vx *= 0.6; if (Math.abs(c.vy) < 40) { c.vy = 0; c.vx = 0; c.rest = true; } } else c.vy = 0;
        } else c.y = ny;
      }
      take = !p.dead && d < 13 && c.t > 0.2;
      if (take) {
        if (c.type === 'brass') {
          p.brass += c.amount; g.run.brass += c.amount; gainBrass(g, c.amount);
          if (c.gem) { g.audio.play('gem', 0.6, 1 + Math.random() * 0.2); g.fx.text(c.x, c.y - 10, '+' + c.amount, { color: '#ffd76a', size: 8 }); }
          else g.audio.play('brass', 0.5, 1 + Math.random() * 0.4);
        }
        else { p.resonance += c.amount; g.audio.play('res', 0.6, 1 + Math.random() * 0.5); g.hud.pulse('res'); g.fx.burst(p.x, p.y - 18, 3, { color: '#58d6c9', speed: 50, life: 0.3, glow: true, gravity: -60 }); }
      }
    } else if (c.type === 'gem') {
      take = !p.dead && d < 18;
      if (take) { p.brass += c.amount; g.run.brass += c.amount; g.audio.play('gem'); g.fx.burst(c.x, c.y, 14, { color: '#ffd76a', speed: 110, life: 0.5, glow: true, gravity: 100 }); g.fx.text(c.x, c.y - 14, '+' + c.amount, { color: '#ffd76a', size: 9 }); gainBrass(g, c.amount); }
    } else if (c.type === 'pile') {
      take = !p.dead && d < 18;
      if (take) { dropBrass(g, c.x, c.y, c.amount); }
    } else if (c.type === 'blueprint') {
      if (c.vy || !c.rest) {
        c.vy += 500 * dt; const ny = c.y + c.vy * dt, nx = c.x + c.vx * dt;
        if (!L.solidAtPx(nx, c.y)) c.x = nx;
        if (L.solidAtPx(c.x, ny + 2) && c.vy > 0) { c.vy = 0; c.vx = 0; c.rest = true; } else c.y = ny;
      }
      take = !p.dead && d < 20 && c.t > 0.4;
      if (take) {
        const m = g.meta;
        if (!m.found.includes(c.id)) { m.found.push(c.id); g.saveMeta(); }
        g.banner = { title: 'BLUEPRINT: ' + ITEMS[c.id].name.toUpperCase(), sub: 'The Tuner can make it real, for resonance.', t: 3.5 };
        g.audio.play('scroll'); g.fx.burst(c.x, c.y - 6, 18, { color: '#58d6c9', speed: 110, life: 0.6, glow: true, gravity: -40 });
      }
    } else if (c.type === 'food') {
      take = !p.dead && d < 16 && p.hp < p.maxHp;
      if (take) {
        const n = Math.round(p.maxHp * (p.perks.has('scavenger') ? 2 : 1) * (c.size === 'large' ? 0.3 : 0.15));
        p.heal(n); g.fx.text(p.x, p.y - 46, '+' + n, { color: '#6ad08a', size: 10 }); g.fx.burst(p.x, p.y - 20, 8, { color: '#6ad08a', speed: 60, life: 0.5, gravity: -100, glow: true }); g.audio.play('eat');
      }
    }
    if (take) g.pickups.splice(i, 1);
  }
}

const FOODS = ['apple', 'drumstick', 'bread'];
const GEM_SCALE = { small: 0.6, medium: 0.8, big: 1, huge: 1.3 };
// a rolled sheet of plans, glowing teal
function drawBlueprint(ctx, c, x, y, time) {
  const b = c.rest ? Math.sin(time * 2.6 + c.ph) * 1.5 : 0, cy = y - 9 + b;
  const g = ctx.createRadialGradient(x, cy, 0, x, cy, 16);
  g.addColorStop(0, 'rgba(88,214,201,0.35)'); g.addColorStop(1, 'rgba(88,214,201,0)');
  ctx.fillStyle = g; ctx.fillRect(x - 16, cy - 16, 32, 32);
  ctx.fillStyle = '#07090d'; ctx.fillRect(x - 8, cy - 6, 16, 12);
  ctx.fillStyle = '#2a6a8a'; ctx.fillRect(x - 7, cy - 5, 14, 10);
  ctx.fillStyle = '#9fe8ff'; ctx.fillRect(x - 5, cy - 3, 6, 1); ctx.fillRect(x - 5, cy - 1, 9, 1); ctx.fillRect(x - 5, cy + 1, 4, 1); ctx.fillRect(x + 2, cy + 1, 3, 3);
  ctx.fillStyle = '#d8c89a'; ctx.fillRect(x - 9, cy - 6, 2, 12); ctx.fillRect(x + 7, cy - 6, 2, 12);
}
export function drawPickup(ctx, c, time) {
  const x = Math.round(c.x), y = Math.round(c.y);
  if (c.type === 'blueprint') { drawBlueprint(ctx, c, x, y, time); return; }
  if (art('pick/brass')) {
    if (c.type === 'brass' && c.gem) { if (c.t < 0) return; sprite(ctx, 'pick/gem', x, y + 2, GEM_SCALE[c.gem] || 1); return; }
    if (c.type === 'brass') {            // a coin turning over
      const im = art('pick/brass'), w = Math.max(1, Math.round(im.width * (Math.abs(Math.cos(time * 9 + c.ph)) * 0.8 + 0.2)));
      ctx.drawImage(im, x - (w >> 1), y - 5, w, im.height); return;
    }
    if (c.type === 'res') { if (c.t < 0) return; sprite(ctx, 'pick/res', x, y + Math.sin(time * 10 + c.ph) * 0.8, 1, 0.5, 0.5); return; }
    if (c.type === 'gem') { sprite(ctx, 'pick/gem', x, y - 1 + Math.sin(time * 3 + c.x) * 1.5); return; }
    if (c.type === 'pile') { sprite(ctx, 'pick/pile', x, y + 1); return; }
    if (c.type === 'food') { if (c.v === undefined) c.v = (Math.random() * 3) | 0; sprite(ctx, 'pick/' + FOODS[c.v], x, y + Math.sin(time * 2.4 + c.x) * 1, c.size === 'large' ? 1.3 : 1); return; }
  }
  if (c.type === 'brass') {
    const w = Math.abs(Math.cos(time * 9 + c.ph)) * 2.4 + 0.6;
    ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.ellipse(x, y, w + 1, 3.4, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e0a83a'; ctx.beginPath(); ctx.ellipse(x, y, w, 2.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff0b0'; ctx.fillRect(x - 0.5, y - 1.5, 1, 1.5);
  } else if (c.type === 'res') {
    if (c.t < 0) return;
    const r = 2.2 + Math.sin(time * 10 + c.ph) * 0.6;
    ctx.fillStyle = '#58d6c9'; ctx.beginPath(); ctx.moveTo(x, y - r - 1.5); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r + 1.5); ctx.lineTo(x - r, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8fffb'; ctx.fillRect(x - 0.5, y - 1, 1, 2);
  } else if (c.type === 'gem') {
    const b = Math.sin(time * 3 + c.x) * 1.5;
    ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.moveTo(x, y - 14 + b); ctx.lineTo(x + 6, y - 8 + b); ctx.lineTo(x, y - 1 + b); ctx.lineTo(x - 6, y - 8 + b); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd76a'; ctx.beginPath(); ctx.moveTo(x, y - 13 + b); ctx.lineTo(x + 5, y - 8 + b); ctx.lineTo(x, y - 2 + b); ctx.lineTo(x - 5, y - 8 + b); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff6c8'; ctx.beginPath(); ctx.moveTo(x, y - 13 + b); ctx.lineTo(x + 2, y - 9 + b); ctx.lineTo(x - 3, y - 8 + b); ctx.closePath(); ctx.fill();
  } else if (c.type === 'pile') {
    ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.ellipse(x, y - 3, 8, 4.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#c8922e'; ctx.beginPath(); ctx.ellipse(x, y - 3, 7, 3.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f0c860'; ctx.fillRect(x - 4, y - 5, 3, 1.5); ctx.fillRect(x + 1, y - 4, 3, 1.5); ctx.fillRect(x - 1, y - 6, 2, 1);
  } else if (c.type === 'food') {
    const b = Math.sin(time * 2.4 + c.x) * 1;
    ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.arc(x, y - 6 + b, 5.5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#c8553a'; ctx.beginPath(); ctx.arc(x, y - 6 + b, 4.5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f0907a'; ctx.beginPath(); ctx.arc(x - 1.5, y - 7.5 + b, 1.5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#6ad08a'; ctx.fillRect(x, y - 13 + b, 1.5, 3);
  }
}
