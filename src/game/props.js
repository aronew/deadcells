// Fixtures of the level: things you open, read, buy, break, walk through or just admire.
import { clamp, rnd, TAU, lerp } from '../core/util.js';
import { T } from '../world/tiles.js';
import { BIOMES } from '../world/biomes.js';
import { RARITY } from './items.js';
import { LOOKS, poseIdle, drawFigure, drawWeapon, drawShield } from '../render/rig.js';
import { dropBrass } from './entities.js';
import { art, sprite, itemArtKey } from '../render/art.js';

// Small picture of an item, centred on (x, y). Used in the world and on the HUD.
export function drawItemIcon(ctx, item, x, y, s = 1) {
  const d = item.def;
  const im = art('pick/' + itemArtKey(item));
  if (im) { const w = im.width * s, h = im.height * s; ctx.drawImage(im, Math.round(x - w / 2), Math.round(y - h / 2), Math.round(w), Math.round(h)); return; }
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  if (d.kind === 'shield') drawShield(ctx, 0, 0, { color: '#7f8a99', trim: '#d8b45a' });
  else if (d.kind === 'skill') {
    const out = '#07090d';
    switch (d.use) {
      case 'firepot': ctx.fillStyle = out; ctx.beginPath(); ctx.arc(0, 1, 6, 0, TAU); ctx.fill(); ctx.fillStyle = '#c8703a'; ctx.beginPath(); ctx.arc(0, 1, 5, 0, TAU); ctx.fill(); ctx.fillStyle = '#ffb060'; ctx.fillRect(-1, -8, 2, 4); ctx.fillStyle = '#ffe9a8'; ctx.fillRect(-0.5, -9, 1, 2); break;
      case 'rimeflask': ctx.fillStyle = out; ctx.fillRect(-4, -3, 8, 10); ctx.fillRect(-2, -8, 4, 6); ctx.fillStyle = '#9adfff'; ctx.fillRect(-3, -1, 6, 7); ctx.fillStyle = '#e8fbff'; ctx.fillRect(-2, 0, 2, 2); ctx.fillStyle = '#8a6a40'; ctx.fillRect(-1, -7, 2, 3); break;
      case 'snare': ctx.strokeStyle = out; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.arc(0, 4, 7, Math.PI, TAU); ctx.stroke(); ctx.strokeStyle = '#aeb8c6'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0, 4, 7, Math.PI, TAU); ctx.stroke(); ctx.fillStyle = '#dfe8f4'; for (let k = -2; k <= 2; k++) ctx.fillRect(k * 2.6 - 0.6, -1 - (2 - Math.abs(k)), 1.2, 3); break;
      case 'totem': ctx.fillStyle = out; ctx.fillRect(-2, -3, 4, 11); ctx.fillStyle = '#8a6a40'; ctx.fillRect(-1, -2, 2, 9); ctx.fillStyle = out; ctx.beginPath(); ctx.arc(0, -5, 5, 0, TAU); ctx.fill(); ctx.fillStyle = '#ffd76a'; ctx.beginPath(); ctx.arc(0, -5, 4, Math.PI, TAU); ctx.fill(); ctx.fillRect(-4, -5, 8, 2); break;
      case 'ghoststep': ctx.fillStyle = '#b684f5'; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.ellipse(-3, 0, 3, 7, 0, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; ctx.beginPath(); ctx.ellipse(3, 0, 3, 7, 0, 0, TAU); ctx.fill(); ctx.fillStyle = '#ffffff'; ctx.fillRect(2, -3, 1.5, 1.5); break;
      case 'knell': ctx.fillStyle = out; ctx.beginPath(); ctx.moveTo(-7, 6); ctx.quadraticCurveTo(-6, -8, 0, -8); ctx.quadraticCurveTo(6, -8, 7, 6); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#e0a83a'; ctx.beginPath(); ctx.moveTo(-6, 5); ctx.quadraticCurveTo(-5, -7, 0, -7); ctx.quadraticCurveTo(5, -7, 6, 5); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#fff0b0'; ctx.fillRect(-3, -4, 1.5, 6); ctx.fillStyle = out; ctx.beginPath(); ctx.arc(0, 7, 2, 0, TAU); ctx.fill(); break;
      default: break;
    }
  } else if (d.hold === 'bow') drawWeapon(ctx, 'bow', -2, 0, 0, {});
  else if (d.hold === 'rime') { ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 0); ctx.lineTo(0, 8); ctx.lineTo(-6, 0); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#bfefff'; ctx.beginPath(); ctx.moveTo(0, -6.5); ctx.lineTo(4.5, 0); ctx.lineTo(0, 6.5); ctx.lineTo(-4.5, 0); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#ffffff'; ctx.fillRect(-1, -3, 1.5, 3); }
  else if (d.hold === 'knives') { for (const o of [-4, 0, 4]) drawWeapon(ctx, 'knives', o - 2, 4, -1.1, {}); }
  else if (d.hold === 'lash') { ctx.strokeStyle = '#07090d'; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.arc(0, 0, 5.5, 0.6, TAU); ctx.stroke(); ctx.strokeStyle = '#a87850'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0, 0, 5.5, 0.6, TAU); ctx.stroke(); drawWeapon(ctx, 'lash', 3, 5, 0.9, {}); }
  else {
    const len = { sabre: 19, fangs: 11, maul: 20, pike: 29, needle: 22, cleaver: 15, cannon: 14 }[d.hold] || 16;
    const a = -0.85, k = Math.min(1, 15 / len);
    ctx.scale(k, k);
    drawWeapon(ctx, d.hold, -Math.cos(a) * len * 0.5, -Math.sin(a) * len * 0.5, a, {});
  }
  ctx.restore();
}

function glowDisc(ctx, x, y, r, color, a) {
  ctx.globalAlpha = a; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
}
function npc(ctx, p, look, extra = {}) {
  const L = LOOKS[look];
  drawFigure(ctx, { x: p.x, y: p.y, facing: p.facing || 1, look: L, pose: poseIdle(L, p.t), t: p.t, vx: 0, vy: 0, ...extra });
}

const PROP_TYPES = {
  // A caged lantern: hung on a chain where there is a ceiling within reach, else stood on a pole.
  torch: {
    init: (p, s, g) => {
      p.color = g.palette.torch; p.lightR = 118; p.hang = 0; p.stand = 0;
      for (let k = 1; k <= 8 && !p.hang; k++) if (g.level.solidAtPx(p.x, p.y - k * T)) p.hang = p.y - 17 - (Math.floor((p.y - k * T) / T) + 1) * T;
      if (!p.hang) for (let k = 1; k <= 5 && !p.stand; k++) if (g.level.solidAtPx(p.x, p.y + k * T)) p.stand = Math.floor((p.y + k * T) / T) * T - p.y;
    },
    update: (p, g) => { if (Math.random() < 0.05) g.fx.part({ x: p.x + rnd(-1.5, 1.5), y: p.y - 12, vx: rnd(-6, 6), vy: -rnd(14, 30), life: 0.7, max: 0.7, size: 1.3, color: p.color, gravity: -30, drag: 1, glow: true, shrink: true }); },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y), ink = '#07090d';
      ctx.fillStyle = ink;
      if (p.hang > 0) { for (let k = 0; k < p.hang; k += 3) ctx.fillRect(x - ((k / 3) & 1), y - 17 - p.hang + k, 1, 2); }
      else if (p.stand > 0) { ctx.fillRect(x + 8, y - 20, 2, p.stand + 20); ctx.fillRect(x, y - 20, 9, 2); ctx.fillRect(x + 5, y + p.stand - 2, 8, 2); }
      ctx.fillRect(x - 1, y - 18, 2, 3); ctx.fillRect(x - 3, y - 16, 6, 2); ctx.fillRect(x - 5, y - 14, 10, 2); ctx.fillRect(x - 4, y - 1, 8, 2); ctx.fillRect(x - 1, y + 1, 2, 2);
      const f = Math.sin(p.t * 19) * 0.5 + Math.sin(p.t * 31) * 0.3;
      ctx.globalAlpha = 0.9; ctx.fillStyle = p.color; ctx.fillRect(x - 4, y - 12, 8, 11); ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff3c4'; ctx.fillRect(x - 1, Math.round(y - 9 - f), 2, Math.round(6 + f)); ctx.fillRect(x - 2, y - 7, 4, 3);
      ctx.fillStyle = ink; ctx.fillRect(x - 5, y - 12, 1, 11); ctx.fillRect(x + 4, y - 12, 1, 11); ctx.fillRect(x - 2, y - 12, 1, 11); ctx.fillRect(x + 1, y - 12, 1, 11);
    },
    light: (p) => ({ x: p.x, y: p.y - 7, r: p.lightR * (0.94 + Math.sin(p.t * 13) * 0.04 + Math.sin(p.t * 29) * 0.03), color: p.color, a: 0.95 }),
  },
  chain: {
    init: (p, s) => { p.len = s.len; },
    draw: (p, ctx) => {
      const sw = Math.sin(p.t * 1.3 + p.x) * 2;
      for (let i = 0; i < p.len * 4; i++) {
        const k = i / (p.len * 4), x = Math.round(p.x + sw * k * k), y = Math.round(p.y + i * 6);
        ctx.fillStyle = '#07090d'; ctx.fillRect(x - 2, y, 4, 6);
        ctx.fillStyle = i & 1 ? '#3a4250' : '#4a5464'; ctx.fillRect(x - 1, y + 1, 2, 4);
      }
    },
  },
  teleporter: {
    init: (p) => { p.h = 40; p.w = 26; p.on = false; p.icon = 'tele'; },
    update: (p, g) => {
      if (!p.on && Math.abs(g.player.x - p.x) < 46 && Math.abs(g.player.y - p.y) < 50) {
        p.on = true; g.fx.ring(p.x, p.y - 20, { r: 50, color: g.palette.glow, life: 0.5, width: 3 }); g.audio.play('portal', 0.7);
        g.fx.burst(p.x, p.y - 20, 16, { color: g.palette.glow, speed: 90, life: 0.6, gravity: -80, glow: true });
      }
      if (p.on && Math.random() < 0.12) g.fx.part({ x: p.x + rnd(-8, 8), y: p.y - 4, vx: 0, vy: -rnd(20, 50), life: 0.9, max: 0.9, size: 1.3, color: g.palette.glow, gravity: -10, drag: 0.5, glow: true, shrink: true });
    },
    draw: (p, ctx, g) => {
      const x = Math.round(p.x), y = Math.round(p.y), c = p.on ? g.palette.glow : '#3a4250';
      if (art('prop/waystone')) {
        if (p.on) glowDisc(ctx, x, y - 18, 15, c, 0.16 + Math.sin(p.t * 3) * 0.05);
        sprite(ctx, 'prop/waystone', x, y + 1);
        if (p.on) { for (let i = 0; i < 4; i++) { const k = (p.t * 0.7 + i / 4) % 1; glowDisc(ctx, x + Math.sin(k * 9 + i) * 5, y - 6 - k * 30, 2 - k * 1.4, c, 0.8 * (1 - k)); } }
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 13, y - 4, 26, 4); ctx.fillRect(x - 12, y - 34, 5, 31); ctx.fillRect(x + 7, y - 34, 5, 31); ctx.fillRect(x - 12, y - 38, 24, 6);
      ctx.fillStyle = '#2a3140'; ctx.fillRect(x - 12, y - 3, 24, 2); ctx.fillRect(x - 11, y - 33, 3, 29); ctx.fillRect(x + 8, y - 33, 3, 29); ctx.fillRect(x - 11, y - 37, 22, 4);
      ctx.fillStyle = c; ctx.fillRect(x - 10, y - 20, 1, 3); ctx.fillRect(x + 9, y - 26, 1, 3); ctx.fillRect(x - 2, y - 36, 4, 2);
      if (p.on) { for (let i = 0; i < 4; i++) { const k = (p.t * 0.7 + i / 4) % 1; glowDisc(ctx, x + Math.sin(k * 9 + i) * 3, y - 4 - k * 27, 2 - k * 1.4, c, 0.8 * (1 - k)); } glowDisc(ctx, x, y - 18, 8, c, 0.13 + Math.sin(p.t * 3) * 0.04); }
    },
    prompt: (p, g) => (p.on && g.props.filter((q) => q.type === 'teleporter' && q.on).length > 1 ? 'Travel' : null),
    interact: (p, g) => g.openTeleport(p),
    light: (p, g) => (p.on ? { x: p.x, y: p.y - 18, r: 70, color: g.palette.glow, a: 0.7 } : null),
  },
  exit: {
    init: (p, s, g) => { p.exit = s.exit; p.h = 52; p.w = 34; p.icon = 'exit'; p.dest = s.dest; p.color = s.dest && BIOMES[s.dest] ? BIOMES[s.dest].palette.accent : '#ffd76a'; },
    update: (p, g) => { if (!p.exit.locked && Math.random() < 0.3) { const a = rnd(0, TAU); g.fx.part({ x: p.x + Math.cos(a) * 11, y: p.y - 22 + Math.sin(a) * 18, vx: -Math.cos(a) * 14, vy: -Math.sin(a) * 22, life: 0.6, max: 0.6, size: 1.4, color: p.color, gravity: 0, drag: 0.5, glow: true, shrink: true }); } },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y), open = !p.exit.locked && !p.sealed;
      if (art('prop/exit')) {
        ctx.save();
        ctx.beginPath(); ctx.moveTo(x - 11, y); ctx.lineTo(x - 11, y - 32); ctx.quadraticCurveTo(x - 11, y - 48, x, y - 50); ctx.quadraticCurveTo(x + 11, y - 48, x + 11, y - 32); ctx.lineTo(x + 11, y); ctx.closePath();
        ctx.fillStyle = open ? '#05060a' : '#10131a'; ctx.fill(); ctx.clip();
        if (open) {
          for (let i = 0; i < 5; i++) { const k = (p.t * 0.5 + i / 5) % 1; ctx.globalAlpha = 0.55 * (1 - k); ctx.strokeStyle = p.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, y - 24, 12 * (1 - k), 24 * (1 - k), p.t * 0.6 + i, 0, TAU); ctx.stroke(); }
          ctx.globalAlpha = 0.3 + Math.sin(p.t * 2.4) * 0.08; ctx.fillStyle = p.color; ctx.fillRect(x - 12, y - 52, 24, 52);
        } else { ctx.fillStyle = '#2a303c'; for (let i = -8; i <= 8; i += 4) ctx.fillRect(x + i - 1, y - 50, 2, 50); ctx.fillRect(x - 11, y - 28, 22, 2); ctx.fillRect(x - 11, y - 12, 22, 2); }
        ctx.restore(); ctx.globalAlpha = 1;
        sprite(ctx, 'prop/exit', x, y + 1);
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.moveTo(x - 18, y); ctx.lineTo(x - 18, y - 30); ctx.quadraticCurveTo(x - 18, y - 52, x, y - 52); ctx.quadraticCurveTo(x + 18, y - 52, x + 18, y - 30); ctx.lineTo(x + 18, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#323a4a'; ctx.beginPath(); ctx.moveTo(x - 16, y); ctx.lineTo(x - 16, y - 30); ctx.quadraticCurveTo(x - 16, y - 50, x, y - 50); ctx.quadraticCurveTo(x + 16, y - 50, x + 16, y - 30); ctx.lineTo(x + 16, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = open ? '#05060a' : '#161a22'; ctx.beginPath(); ctx.moveTo(x - 11, y); ctx.lineTo(x - 11, y - 28); ctx.quadraticCurveTo(x - 11, y - 44, x, y - 44); ctx.quadraticCurveTo(x + 11, y - 44, x + 11, y - 28); ctx.lineTo(x + 11, y); ctx.closePath(); ctx.fill();
      if (open) {
        ctx.save(); ctx.clip();
        for (let i = 0; i < 5; i++) { const k = (p.t * 0.5 + i / 5) % 1; ctx.globalAlpha = 0.5 * (1 - k); ctx.strokeStyle = p.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, y - 22, 12 * (1 - k), 22 * (1 - k), p.t * 0.6 + i, 0, TAU); ctx.stroke(); }
        ctx.globalAlpha = 0.28 + Math.sin(p.t * 2.4) * 0.08; ctx.fillStyle = p.color; ctx.fillRect(x - 12, y - 46, 24, 46);
        ctx.restore(); ctx.globalAlpha = 1;
      } else { ctx.fillStyle = '#2a303c'; for (let i = -8; i <= 8; i += 4) ctx.fillRect(x + i - 1, y - 40 + Math.abs(i) * 0.6, 2, 40 - Math.abs(i) * 0.6); ctx.fillRect(x - 11, y - 24, 22, 2); ctx.fillRect(x - 11, y - 10, 22, 2); }
      ctx.fillStyle = open ? p.color : '#4a5464'; ctx.fillRect(x - 2, y - 51, 4, 3);
    },
    prompt: (p, g) => (p.exit.locked ? null : p.sealed ? 'Sealed' : 'Enter ' + g.destName(p.dest)),
    interact: (p, g) => g.takeExit(p),
    light: (p) => (p.exit.locked || p.sealed ? null : { x: p.x, y: p.y - 22, r: 96, color: p.color, a: 0.85 }),
  },
  door: {
    init: (p, s, g) => {
      p.w = 8; p.h = T * 4; p.breakable = true; p.swing = 0; p.dir = 1;
      p.blocker = { x0: p.x - 4, x1: p.x + 4, y0: p.y - T * 4, y1: p.y, cx: p.x, open: false, door: p };
      g.level.blockers.push(p.blocker);
      p.open = (g2, dir, hard) => PROP_TYPES.door.openDoor(p, g2, dir, hard);
    },
    openDoor: (p, g, dir, hard) => {
      if (p.blocker.open || p.locked) return;
      p.blocker.open = true; p.breakable = false; p.dir = dir; p.hard = hard;
      g.audio.play(hard ? 'doorSmash' : 'door');
      if (hard) {
        g.fx.debris(p.x, p.y - 40, 12, '#5a4030'); g.fx.addShake(5);
        // anyone standing behind it gets a faceful of door
        for (const e of g.enemies) if (!e.dead && !e.def.boss && (e.x - p.x) * dir > -6 && (e.x - p.x) * dir < 58 && Math.abs(e.y - p.y) < 50) { e.stunFor(2.2); e.vx += dir * 160; g.fx.sparks(e.x, e.y - e.h / 2, 0, 8, '#ffffff'); }
      }
    },
    hit: (p, g, dir) => PROP_TYPES.door.openDoor(p, g, dir, true),
    update: (p, g, dt) => { if (p.blocker.open && p.swing < 1) p.swing = Math.min(1, p.swing + dt * (p.hard ? 9 : 4)); },
    draw: (p, ctx, g) => {
      const x = Math.round(p.x), y = Math.round(p.y), h = T * 4;
      const flip = p.dir < 0;
      if (p.hard && p.blocker.open) {            // smashed: the hinges and a few splinters are left
        if (sprite(ctx, 'prop/door_broken', x - (flip ? -1 : 1) * 3, y, 0.8, 0, 1, flip)) return;
        ctx.fillStyle = '#07090d'; ctx.fillRect(x - 3, y - h, 6, 5); ctx.fillStyle = '#5a4030'; ctx.fillRect(x - 2, y - h, 4, 4);
        return;
      }
      // closed it is seen on edge; it turns toward us as it swings open on its hinge at x
      if (p.swing === 0 ? sprite(ctx, 'prop/door_edge', x, y) : sprite(ctx, p.swing < 0.45 ? 'prop/door_turn' : 'prop/door_face', x - (flip ? -1 : 1) * 3, y, 1, 0, 1, flip)) return;
      const wv = Math.round(lerp(8, 30, p.swing)), ox = p.swing > 0 ? (p.dir > 0 ? 0 : -wv) : -4;
      ctx.fillStyle = '#07090d'; ctx.fillRect(x + ox - 1, y - h, wv + 2, h);
      ctx.fillStyle = p.swing > 0 ? '#4a3626' : '#6a4a30'; ctx.fillRect(x + ox, y - h + 1, wv, h - 1);
      ctx.fillStyle = '#3a2a1c'; for (let k = 1; k < 4; k++) ctx.fillRect(x + ox, y - h + k * (h / 4), wv, 1);
      ctx.fillStyle = '#8a93a0'; ctx.fillRect(x + ox, y - h + 8, wv, 2); ctx.fillRect(x + ox, y - 12, wv, 2);
      if (p.swing === 0) { ctx.fillStyle = '#d8b45a'; ctx.fillRect(x - 1, y - h / 2, 2, 3); }
    },
  },
  bossDoor: {
    init: (p, s, g) => {
      p.w = 10; p.h = T * 4; p.drop = 0; p.locked = false;
      p.blocker = { x0: p.x - 5, x1: p.x + 5, y0: p.y - T * 4, y1: p.y, cx: p.x, open: true, door: p };
      g.level.blockers.push(p.blocker);
      p.open = () => {};
      p.hit = () => {};
    },
    update: (p, g, dt) => {
      const want = p.blocker.open ? 0 : 1;
      if (p.drop !== want) { p.drop = clamp(p.drop + (want ? 5 : -1.5) * dt, 0, 1); if (p.drop === 1 && want) { g.fx.addShake(6); g.fx.dust(p.x, p.y, 10); g.audio.play('slam'); } }
    },
    draw: (p, ctx, g) => {
      const x = Math.round(p.x), y = Math.round(p.y), h = T * 4, d = Math.round(h * (1 - p.drop * p.drop));
      ctx.save(); ctx.beginPath(); ctx.rect(x - 20, y - h, 40, h); ctx.clip();
      if (!sprite(ctx, 'prop/portcullis', x, y - d, 0.8)) {
        ctx.fillStyle = '#07090d'; ctx.fillRect(x - 6, y - h - d, 12, h);
        ctx.fillStyle = '#4a5464'; for (let i = -4; i <= 4; i += 4) ctx.fillRect(x + i - 1, y - h - d, 2, h); for (let k = 0; k < 5; k++) ctx.fillRect(x - 5, y - h - d + 6 + k * 19, 10, 2);
        ctx.fillStyle = '#8a93a0'; for (let i = -4; i <= 4; i += 4) ctx.fillRect(x + i - 1, y - d - 4, 2, 4);
      }
      ctx.restore();
    },
  },
  urn: {
    init: (p, s) => { p.w = 13; p.h = 17; p.breakable = true; p.loot = s.loot; p.kindV = (Math.random() * 3) | 0; },
    hit: (p, g, dir) => {
      p.dead = true; g.fx.debris(p.x, p.y - 8, 10, '#6a5a4a'); g.fx.dust(p.x, p.y - 4, 5); g.audio.play('pot');
      if (p.loot === 'brass') dropBrass(g, p.x, p.y - 6, Math.round(rnd(4, 9) * g.run.tier));
      else if (p.loot === 'food') g.pickups.push({ type: 'food', x: p.x, y: p.y, t: 0 });
    },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (sprite(ctx, ['prop/urn', 'prop/urn_b', 'prop/crate'][p.kindV], x, y + 1, p.kindV === 0 ? 0.84 : 1)) return;
      if (p.kindV === 2) {            // crate
        ctx.fillStyle = '#07090d'; ctx.fillRect(x - 8, y - 15, 16, 15); ctx.fillStyle = '#6a4a30'; ctx.fillRect(x - 7, y - 14, 14, 13);
        ctx.fillStyle = '#4a3220'; ctx.fillRect(x - 7, y - 14, 14, 2); ctx.fillRect(x - 7, y - 3, 14, 2); ctx.fillRect(x - 1, y - 14, 2, 13);
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.ellipse(x, y - 7, 7, 8, 0, 0, TAU); ctx.fill(); ctx.fillRect(x - 4, y - 17, 8, 4);
      ctx.fillStyle = p.kindV ? '#6a5a4a' : '#5a5f6e'; ctx.beginPath(); ctx.ellipse(x, y - 7, 6, 7, 0, 0, TAU); ctx.fill(); ctx.fillRect(x - 3, y - 16, 6, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x - 4, y - 11, 2, 6);
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 5, y - 6, 10, 1);
    },
  },
  chest: {
    init: (p, s) => { p.w = 24; p.h = 18; p.opened = false; p.level = s.level; p.icon = 'chest'; p.lid = 0; p.cursed = s.type === 'cursedChest'; },
    update: (p, g, dt) => {
      if (p.opened && p.lid < 1) p.lid = Math.min(1, p.lid + dt * 6);
      if (p.cursed && !p.opened && Math.random() < 0.2) g.fx.part({ x: p.x + rnd(-10, 10), y: p.y - rnd(0, 16), vx: 0, vy: -rnd(10, 30), life: 0.8, max: 0.8, size: 1.4, color: '#ff5a8a', gravity: -10, drag: 0.5, glow: true, shrink: true });
    },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y), c = p.cursed ? ['#3a1a2e', '#5a2444', '#ff5a8a'] : ['#4a3220', '#6a4a30', '#e0a83a'];
      if (sprite(ctx, 'prop/' + (p.cursed ? 'cursed' : 'chest') + (p.lid > 0.25 ? '_open' : ''), x, y + 1)) {
        if (p.opened && p.lid < 1) glowDisc(ctx, x, y - 14, 18 * (1 - p.lid), c[2], 0.7);
        else if (!p.opened) glowDisc(ctx, x, y - 10, 13, c[2], 0.07 + Math.sin(p.t * 2.5) * 0.03);
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 13, y - 12, 26, 12);
      ctx.fillStyle = c[1]; ctx.fillRect(x - 12, y - 11, 24, 10);
      ctx.fillStyle = c[0]; ctx.fillRect(x - 12, y - 5, 24, 1);
      ctx.fillStyle = c[2]; ctx.fillRect(x - 12, y - 11, 2, 10); ctx.fillRect(x + 10, y - 11, 2, 10);
      const up = Math.round(p.lid * 8);
      ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.moveTo(x - 13, y - 11 - up); ctx.quadraticCurveTo(x, y - 24 - up, x + 13, y - 11 - up); ctx.closePath(); ctx.fill();
      ctx.fillStyle = c[1]; ctx.beginPath(); ctx.moveTo(x - 12, y - 12 - up); ctx.quadraticCurveTo(x, y - 22 - up, x + 12, y - 12 - up); ctx.closePath(); ctx.fill();
      if (p.opened) { ctx.fillStyle = '#05060a'; ctx.fillRect(x - 11, y - 12 - up + 1, 22, up); if (p.lid < 1) glowDisc(ctx, x, y - 12, 14 * (1 - p.lid), c[2], 0.6); }
      else { ctx.fillStyle = c[2]; ctx.fillRect(x - 2, y - 13, 4, 5); ctx.fillStyle = '#07090d'; ctx.fillRect(x - 0.5, y - 11, 1, 2); }
    },
    prompt: (p) => (p.opened ? null : p.cursed ? 'Open the cursed chest' : 'Open'),
    interact: (p, g) => g.openChest(p),
    light: (p) => (p.opened ? null : { x: p.x, y: p.y - 8, r: 46, color: p.cursed ? '#ff5a8a' : '#e0a83a', a: 0.5 }),
  },
  scroll: {
    init: (p) => { p.w = 18; p.h = 30; p.used = false; p.icon = 'scroll'; },
    update: (p, g) => { if (!p.used && Math.random() < 0.15) g.fx.part({ x: p.x + rnd(-5, 5), y: p.y - 24, vx: 0, vy: -rnd(8, 26), life: 0.9, max: 0.9, size: 1.2, color: '#ffe9a8', gravity: -8, drag: 0.4, glow: true, shrink: true }); },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (art('prop/pedestal')) {
        sprite(ctx, 'prop/pedestal', x, y + 1);
        if (p.used) return;
        const b = Math.round(Math.sin(p.t * 2.4) * 2), k = ['fervor', 'cunning', 'resolve'][Math.floor(p.t / 1.6) % 3];
        glowDisc(ctx, x, y - 28 + b, 10, '#ffe9a8', 0.14 + Math.sin(p.t * 3) * 0.04);
        sprite(ctx, 'pick/scroll_' + k, x, y - 28 + b, 1, 0.5, 0.5);
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 8, y - 4, 16, 4); ctx.fillRect(x - 5, y - 14, 10, 11); ctx.fillRect(x - 8, y - 17, 16, 4);
      ctx.fillStyle = '#3a4250'; ctx.fillRect(x - 7, y - 3, 14, 2); ctx.fillRect(x - 4, y - 13, 8, 10); ctx.fillRect(x - 7, y - 16, 14, 2);
      if (p.used) return;
      const b = Math.round(Math.sin(p.t * 2.4) * 2);
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 7, y - 31 + b, 14, 9);
      ctx.fillStyle = '#f0e2b8'; ctx.fillRect(x - 5, y - 30 + b, 10, 7);
      ctx.fillStyle = '#c8a860'; ctx.fillRect(x - 6, y - 30 + b, 2, 7); ctx.fillRect(x + 4, y - 30 + b, 2, 7);
      ctx.fillStyle = '#8a6a40'; ctx.fillRect(x - 3, y - 28 + b, 6, 1); ctx.fillRect(x - 3, y - 26 + b, 4, 1);
    },
    prompt: (p) => (p.used ? null : 'Read the scroll'),
    interact: (p, g) => g.menuScroll(p),
    light: (p) => (p.used ? null : { x: p.x, y: p.y - 26, r: 58, color: '#ffe9a8', a: 0.75 }),
  },
  item: {
    init: (p, s) => { p.item = s.item; p.price = s.price || 0; p.w = 20; p.h = 26; p.vy = s.pop ? -220 : 0; p.vx = s.pop ? rnd(-50, 50) : 0; p.floor = s.y; p.y = s.pop ? s.y - 8 : s.y; p.icon = p.price ? 'shop' : null; },
    update: (p, g, dt) => {
      if (p.y < p.floor || p.vy < 0) { p.vy += 900 * dt; p.y += p.vy * dt; const nx = p.x + p.vx * dt; if (!g.level.solidAtPx(nx + Math.sign(p.vx) * 8, p.y - 8)) p.x = nx; if (p.y >= p.floor) { p.y = p.floor; p.vy = 0; p.vx = 0; } }
      const col = RARITY[p.item.rarity].color;
      if (p.item.rarity > 0 && Math.random() < 0.06 * p.item.rarity) g.fx.part({ x: p.x + rnd(-6, 6), y: p.y - rnd(8, 22), vx: 0, vy: -rnd(10, 30), life: 0.7, max: 0.7, size: 1.2, color: col, gravity: -10, drag: 0.5, glow: true, shrink: true });
    },
    draw: (p, ctx) => {
      const stand = p.price && art('prop/pedestal');
      const x = Math.round(p.x), b = Math.sin(p.t * 2.6) * 2, y = Math.round(p.y - (stand ? 30 : 15) + b), col = RARITY[p.item.rarity].color;
      if (stand) sprite(ctx, 'prop/pedestal', x, Math.round(p.y) + 1);
      else if (p.price) { ctx.fillStyle = '#07090d'; ctx.fillRect(x - 9, Math.round(p.y) - 5, 18, 5); ctx.fillStyle = '#5a4030'; ctx.fillRect(x - 8, Math.round(p.y) - 4, 16, 3); }
      glowDisc(ctx, x, y, 11, col, 0.16 + Math.sin(p.t * 3) * 0.04);
      if (!stand) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, Math.round(p.y) - (p.price ? 6 : 1), 7, 2, 0, 0, TAU); ctx.fill(); }
      drawItemIcon(ctx, p.item, x, y, 1);
    },
    prompt: (p, g) => (p.price ? `Buy · ${p.price} brass` : 'Take'),
    interact: (p, g) => g.takeItem(p),
    light: (p) => ({ x: p.x, y: p.y - (p.price ? 30 : 15), r: 40 + p.item.rarity * 8, color: RARITY[p.item.rarity].color, a: 0.5 }),
  },
  merchant: {
    init: (p) => { p.facing = 1; p.w = 20; p.h = 36; p.line = 0; },
    update: (p, g) => { p.facing = Math.sign(g.player.x - p.x) || 1; },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (sprite(ctx, 'prop/stall', x, y + 1)) { npc(ctx, p, 'merchant'); return; }
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 18, y - 12, 12, 12); ctx.fillStyle = '#5a4030'; ctx.fillRect(x - 17, y - 11, 10, 10); ctx.fillStyle = '#e0a83a'; ctx.fillRect(x - 15, y - 13, 6, 2);
      npc(ctx, p, 'merchant');
    },
    prompt: () => 'Talk',
    interact: (p, g) => { const lines = ['"Brass spends the same on either side of the grave."', '"Everything here washed up. Like you."', '"No refunds. No resurrections. Well - one of those."', '"The bell tolls, the shelves refill. Do not ask."']; g.toast(lines[p.line++ % lines.length]); },
  },
  root: {
    init: (p, s) => { p.w = 20; p.h = 14; p.grown = !!s.grown; },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      ctx.fillStyle = '#07090d'; ctx.beginPath(); ctx.ellipse(x, y - 3, 9, 5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = p.grown ? '#3f7a4a' : '#4a4238'; ctx.beginPath(); ctx.ellipse(x, y - 3, 8, 4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = p.grown ? '#6fc48a' : '#6a5e4e'; ctx.fillRect(x - 4, y - 6, 3, 2); ctx.fillRect(x + 2, y - 5, 2, 2);
      if (!p.grown) { ctx.fillStyle = '#58d6c9'; ctx.globalAlpha = 0.4 + Math.sin(p.t * 2) * 0.2; ctx.fillRect(x - 1, y - 8, 2, 2); ctx.globalAlpha = 1; }
    },
    prompt: (p) => (p.grown ? null : 'Examine'),
    interact: (p, g) => g.toast('A sleeping root. It would climb for the right sigil.'),
  },
  tuner: {
    init: (p) => { p.facing = -1; p.w = 22; p.h = 36; p.icon = 'npc'; },
    update: (p, g) => { p.facing = Math.sign(g.player.x - p.x) || 1; },
    draw: (p, ctx) => {
      npc(ctx, p, 'tuner', { weapon: 'staff' });
    },
    prompt: () => 'Speak with the Tuner',
    interact: (p, g) => g.menuTuner(p),
    light: (p) => ({ x: p.x, y: p.y - 30, r: 60, color: '#58d6c9', a: 0.5 }),
  },
  riteAltar: {
    init: (p) => { p.w = 26; p.h = 30; p.used = false; },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (sprite(ctx, 'prop/altar', x, y + 1)) {
        if (p.used) return;
        for (let i = 0; i < 3; i++) { const a = p.t * 1.2 + i * TAU / 3, cx = x + Math.cos(a) * 11, cy = y - 44 + Math.sin(a) * 3; glowDisc(ctx, cx, cy, 3.4, '#b684f5', 0.35); ctx.fillStyle = '#e6d0ff'; ctx.fillRect(Math.round(cx) - 1, Math.round(cy) - 1, 2, 2); }
        return;
      }
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 13, y - 5, 26, 5); ctx.fillRect(x - 9, y - 16, 18, 12); ctx.fillRect(x - 12, y - 20, 24, 5);
      ctx.fillStyle = '#3a4250'; ctx.fillRect(x - 12, y - 4, 24, 3); ctx.fillRect(x - 8, y - 15, 16, 11); ctx.fillRect(x - 11, y - 19, 22, 3);
      if (p.used) return;
      for (let i = 0; i < 3; i++) { const a = p.t * 1.2 + i * TAU / 3, cx = x + Math.cos(a) * 9, cy = y - 30 + Math.sin(a) * 3; glowDisc(ctx, cx, cy, 3.4, '#b684f5', 0.35); ctx.fillStyle = '#e6d0ff'; ctx.fillRect(Math.round(cx) - 1, Math.round(cy) - 1, 2, 2); }
    },
    prompt: (p) => (p.used ? null : 'Choose a rite'),
    interact: (p, g) => g.menuRites(p),
    light: (p) => (p.used ? null : { x: p.x, y: p.y - 36, r: 64, color: '#b684f5', a: 0.7 }),
  },
  forge: {
    init: (p) => { p.w = 30; p.h = 26; },
    update: (p, g) => { if (Math.random() < 0.2) g.fx.part({ x: p.x - 6 + rnd(-4, 4), y: p.y - 16, vx: rnd(-10, 10), vy: -rnd(30, 70), life: 0.6, max: 0.6, size: 1.4, color: '#ffb060', gravity: -30, drag: 1, glow: true, shrink: true }); },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (sprite(ctx, 'prop/forge', x, y + 1)) return;
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 16, y - 18, 20, 18); ctx.fillStyle = '#3a3038'; ctx.fillRect(x - 15, y - 17, 18, 16);
      ctx.fillStyle = '#ff8a3a'; ctx.fillRect(x - 12, y - 12, 12, 7); ctx.fillStyle = '#ffe9a8'; ctx.fillRect(x - 10, y - 10 + Math.round(Math.sin(p.t * 9)), 8, 3);
      ctx.fillStyle = '#07090d'; ctx.fillRect(x + 6, y - 9, 12, 4); ctx.fillRect(x + 9, y - 6, 6, 6); ctx.fillStyle = '#5a6270'; ctx.fillRect(x + 7, y - 8, 10, 2); ctx.fillRect(x + 10, y - 6, 4, 5);
    },
    prompt: () => 'Temper your gear',
    interact: (p, g) => g.menuForge(p),
    light: (p) => ({ x: p.x - 6, y: p.y - 10, r: 80, color: '#ff8a3a', a: 0.8 }),
  },
  fountain: {
    init: (p) => { p.w = 30; p.h = 26; p.used = false; },
    update: (p, g) => { if (!p.used && Math.random() < 0.3) g.fx.part({ x: p.x + rnd(-2, 2), y: p.y - (art('prop/fountain') ? 34 : 22), vx: rnd(-22, 22), vy: -rnd(20, 50), life: 0.5, max: 0.5, size: 1.4, color: '#9ae8ff', gravity: 300, drag: 0.5, glow: true, shrink: true }); },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (sprite(ctx, 'prop/fountain', x, y + 1)) return;
      ctx.fillStyle = '#07090d'; ctx.fillRect(x - 15, y - 9, 30, 9); ctx.fillRect(x - 3, y - 22, 6, 14);
      ctx.fillStyle = '#3a4250'; ctx.fillRect(x - 14, y - 8, 28, 7); ctx.fillRect(x - 2, y - 21, 4, 13);
      ctx.fillStyle = p.used ? '#1c2430' : '#58d6c9'; ctx.fillRect(x - 12, y - 8, 24, 2);
      if (!p.used) { ctx.fillStyle = '#bff5ee'; ctx.fillRect(x - 12 + ((p.t * 14) % 20 | 0), y - 8, 3, 1); }
    },
    prompt: (p) => (p.used ? null : 'Drink'),
    interact: (p, g) => {
      const pl = g.player; p.used = true; pl.flask = pl.flaskMax; pl.heal(Math.round(pl.maxHp * 0.5)); pl.rally = 0;
      g.fx.burst(pl.x, pl.y - 20, 18, { color: '#58d6c9', speed: 80, life: 0.7, gravity: -120, glow: true }); g.audio.play('heal'); g.toast('Your flask is full again.');
    },
    light: (p) => (p.used ? null : { x: p.x, y: p.y - 12, r: 70, color: '#58d6c9', a: 0.7 }),
  },
  sigil: {
    init: (p, s) => { p.sigil = s.sigil; p.w = 20; p.h = 30; p.icon = 'sigil'; },
    update: (p, g) => { if (Math.random() < 0.4) { const a = rnd(0, TAU); g.fx.part({ x: p.x + Math.cos(a) * 16, y: p.y - 22 + Math.sin(a) * 16, vx: -Math.cos(a) * 26, vy: -Math.sin(a) * 26, life: 0.55, max: 0.55, size: 1.5, color: '#58d6c9', gravity: 0, drag: 0.3, glow: true, shrink: true }); } },
    draw: (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y - 22 + Math.sin(p.t * 2) * 3);
      glowDisc(ctx, x, y, 14, '#58d6c9', 0.2);
      if (sprite(ctx, 'pick/sigil_' + p.sigil, x, y, 1, 0.5, 0.5)) return;
      ctx.save(); ctx.translate(x, y); ctx.rotate(p.t * 0.8);
      ctx.strokeStyle = '#07090d'; ctx.lineWidth = 4; ctx.strokeRect(-6, -6, 12, 12); ctx.strokeStyle = '#58d6c9'; ctx.lineWidth = 2; ctx.strokeRect(-6, -6, 12, 12);
      ctx.restore();
      ctx.fillStyle = '#e8fffb'; if (p.sigil === 'rootcall') { ctx.fillRect(x - 1, y - 4, 2, 8); ctx.fillRect(x - 3, y - 2, 2, 2); ctx.fillRect(x + 1, y, 2, 2); } else { ctx.fillRect(x - 3, y - 3, 6, 2); ctx.fillRect(x - 1, y - 1, 2, 5); }
    },
    prompt: () => 'Take the sigil',
    interact: (p, g) => g.takeSigil(p),
    light: () => null,
  },
};
PROP_TYPES.cursedChest = PROP_TYPES.chest;

export class Prop {
  constructor(g, s) {
    this.type = s.type; this.x = s.x; this.y = s.y; this.w = 16; this.h = 24; this.room = s.room;
    this.dead = false; this.breakable = false; this.t = rnd(0, 10); this.kind = PROP_TYPES[s.type];
    if (this.kind.init) this.kind.init(this, s, g);
    if (!this.hit) this.hit = (g2, dir, melee) => { if (this.kind.hit) this.kind.hit(this, g2, dir, melee); };
  }
  update(g, dt) { this.t += dt; if (this.kind.update) this.kind.update(this, g, dt); }
  draw(ctx, g) { this.kind.draw(this, ctx, g); }
  prompt(g) { return this.kind.prompt ? this.kind.prompt(this, g) : null; }
  interact(g) { if (this.kind.interact) this.kind.interact(this, g); }
  light(g) { return this.kind.light ? this.kind.light(this, g) : null; }
}
export const hasPropType = (t) => !!PROP_TYPES[t];
