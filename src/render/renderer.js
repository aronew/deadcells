// Draws the world into a 640x360 pixel buffer (plus a one pixel margin, so the camera can sit
// between pixels when the buffer is put on screen): backdrop, interior walls, actors, the terrain
// silhouette and effects. Standing lights glow behind the actors; moving ones over everything.
import { clamp, lerp, TAU, damp, mixHex, easeOut, easeOut3 } from '../core/util.js';
import { T, F_LIQUID } from '../world/tiles.js';
import { makeCanvas, Terrain } from './terrain.js';
import { Background } from './background.js';
import { drawFigure } from './rig.js';
import { drawHero } from './hero.js';
import { drawProjectile, drawZone, drawTrap, drawPickup } from '../game/entities.js';
import { Ambience } from '../game/fx.js';
import { Critters } from './critters.js';
import { KIT, lightAlpha, flicker } from '../world/decor.js';

export const VIEW_W = 640;
export const VIEW_H = 360;
const LIGHT_DIV = 2;
const RW = VIEW_W + 1, RH = VIEW_H + 1;

const lightSprites = new Map();
function lightSprite(color) {
  let c = lightSprites.get(color);
  if (!c) {
    c = makeCanvas(128, 128);
    const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, color); g.addColorStop(0.35, mixHex(color, '#000000', 0.45)); g.addColorStop(0.7, mixHex(color, '#000000', 0.85)); g.addColorStop(1, '#000000');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    lightSprites.set(color, c);
  }
  return c;
}

// A long strip of soft smoke, made once; tinted pale so the backdrop's colour shows through it.
function makeSmoke(tint) {
  const c = makeCanvas(256, 22), x = c.getContext('2d');
  for (let k = 0; k < 40; k++) {
    const cx = (k * 97) % 256, cy = 13 + ((k * 37) % 7), r = 8 + ((k * 53) % 9);
    for (const dx of [-256, 0, 256]) {
      const g = x.createRadialGradient(cx + dx, cy, 1, cx + dx, cy, r);
      g.addColorStop(0, 'rgba(230,236,255,0.35)'); g.addColorStop(1, 'rgba(230,236,255,0)');
      x.fillStyle = g; x.fillRect(cx + dx - r, cy - r, r * 2, r * 2);
    }
  }
  const m = x.createLinearGradient(0, 0, 0, 22); m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(0.6, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0.6)');
  x.globalCompositeOperation = 'destination-in'; x.fillStyle = m; x.fillRect(0, 0, 256, 22);
  x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.7; x.fillStyle = tint; x.fillRect(0, 0, 256, 22);
  return c;
}

export class Renderer {
  constructor() {
    this.cv = makeCanvas(RW, RH); this.ctx = this.cv.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.lightCv = makeCanvas(Math.ceil(RW / LIGHT_DIV), Math.ceil(RH / LIGHT_DIV)); this.lctx = this.lightCv.getContext('2d');
    this.cam = { x: 0, y: 0, lookX: 0, lookY: 0, downT: 0 };
    this.fracX = 0; this.fracY = 0; this.ox = 0; this.oy = 0;
    this.terrain = null; this.bg = null; this.motes = null;
    this.vignette = makeCanvas(RW, RH);
    const v = this.vignette.getContext('2d'), g = v.createRadialGradient(RW / 2, RH / 2, RH * 0.46, RW / 2, RH / 2, RW * 0.7);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.4)');
    v.fillStyle = g; v.fillRect(0, 0, RW, RH);
    this.lights = [];
  }
  setLevel(g) {
    const pal = g.palette;
    this.terrain = new Terrain(g.level, pal);
    this.bg = new Background(g.level.biomeDef, RW, RH);
    this.motes = new Ambience(pal.motes, pal.motes === 'embers' ? '#ffb060' : pal.motes === 'spores' ? '#b8ff8a' : pal.motes === 'feathers' ? '#e8d8c8' : '#b8c4dc');
    // the decor pass's lights (room lights, cliff-edge highlights, overhangs, water), filed by 256-px cell
    const D = g.level.decor;
    this.decLights = new Map();
    if (D) for (const l of D.lights) { const k = ((l.x / 256) | 0) + ',' + ((l.y / 256) | 0); if (!this.decLights.has(k)) this.decLights.set(k, []); this.decLights.get(k).push(l); }
    this.smoke = D ? D.smoke : [];
    this.water = D ? D.water : [];
    this.smokeTex = makeSmoke(mixHex(pal.haze, '#ffffff', 0.35));
    this.critters = new Critters(D);
    this.snap(g);
  }
  target(g) {
    const p = g.player, L = g.level, c = this.cam;
    let tx = p.x + c.lookX - VIEW_W / 2, ty = p.y - 46 + c.lookY - VIEW_H / 2;
    tx = L.pxW <= VIEW_W ? (L.pxW - VIEW_W) / 2 : clamp(tx, 0, L.pxW - VIEW_W);
    ty = L.pxH <= VIEW_H ? (L.pxH - VIEW_H) / 2 : clamp(ty, 0, L.pxH - VIEW_H);
    return [tx, ty];
  }
  snap(g) { const c = this.cam; c.lookX = g.player.facing * 26; c.lookY = 0; const [x, y] = this.target(g); c.x = c.px = x; c.y = c.py = y; g.player.px = g.player.x; g.player.py = g.player.y; }
  updateCamera(g, dt) {
    const p = g.player, c = this.cam;
    c.lookX = lerp(c.lookX, p.facing * 30 + clamp(p.vx * 0.12, -24, 24), damp(3, dt));
    const still = p.onGround && Math.abs(p.vx) < 5 && p.state === 'normal';
    c.downT = still && g.input.held.down ? c.downT + dt : 0;
    const fall = !p.onGround && p.vy > 300 ? clamp((p.vy - 300) * 0.16, 0, 60) : 0;
    c.lookY = lerp(c.lookY, (c.downT > 0.35 ? 84 : 0) + fall, damp(4, dt));
    const [tx, ty] = this.target(g);
    c.x = lerp(c.x, tx, damp(9, dt));
    c.y = lerp(c.y, ty, damp(p.onGround ? 7 : 10, dt));
    if (this.motes) this.motes.update(dt, c, VIEW_W, VIEW_H);
    if (this.critters) this.critters.update(dt, p, c, VIEW_W, VIEW_H);
  }
  toScreen(x, y) { return [x - this.ox - this.fracX, y - this.oy - this.fracY]; }

  light(x, y, r, color, a = 1) { this.lights.push(x, y, r, color, a); }

  // alpha < 1: this frame falls between two ticks, so moving things are drawn part of the way there
  draw(g, alpha = 1) {
    const ctx = this.ctx, L = g.level, fx = g.fx, p = g.player, time = g.time, c = this.cam;
    const zoom = 1 + fx.zoom;
    const moved = [];
    let cx = c.x, cy = c.y;
    if (alpha < 1) {
      const ip = (o) => {
        if (o.px === undefined || Math.abs(o.x - o.px) > 40 || Math.abs(o.y - o.py) > 40) return;
        moved.push(o, o.x, o.y); o.x = o.px + (o.x - o.px) * alpha; o.y = o.py + (o.y - o.py) * alpha;
      };
      ip(p); for (const e of g.enemies) ip(e); for (const q of g.projectiles) ip(q);
      if (c.px !== undefined && Math.abs(c.x - c.px) < 60 && Math.abs(c.y - c.py) < 60) { cx = lerp(c.px, c.x, alpha); cy = lerp(c.py, c.y, alpha); }
    }
    // The hero is drawn on whole pixels. Shifting the camera by the fraction he was rounded by keeps
    // him perfectly steady against it; the fraction itself is applied when the buffer goes on screen.
    const camX = Math.max(0, cx + fx.shakeX + fx.kickX + (g.hidePlayer ? 0 : Math.round(p.x) - p.x));
    const camY = Math.max(0, cy + fx.shakeY + fx.kickY + (g.hidePlayer ? 0 : Math.round(p.y) - p.y));
    const ox = this.ox = Math.floor(camX), oy = this.oy = Math.floor(camY);
    this.fracX = camX - ox; this.fracY = camY - oy;
    const x0 = ox - 40, x1 = ox + VIEW_W + 40, y0 = oy - 60, y1 = oy + VIEW_H + 60;
    const vis = (o) => o.x > x0 && o.x < x1 && o.y > y0 && o.y < y1 + 40;
    this.lights.length = 0;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    this.bg.draw(ctx, ox, oy, time, L.pxH, L.pxW);
    this.terrain.draw(ctx, 'back', ox, oy, RW, RH);

    // lamps and other standing lights warm the space behind everything; the terrain in front of
    // them stays a clean silhouette
    for (const pr of g.props) {
      if (pr.dead || pr.x < x0 - 120 || pr.x > x1 + 120 || pr.y < y0 - 120 || pr.y > y1 + 160 || L.hiddenAtPx(pr.x, pr.y - 8)) continue;
      const li = pr.light(g); if (li) this.light(li.x, li.y, li.r, li.color, li.a);
    }
    for (const z of g.zones) if (z.type === 'fire') this.light(z.x, z.y - 6, z.w * 1.3, '#ff9a4a', 0.7);
    // the decor lights; a quarter of them flicker by the kit's formula, phases one radian apart
    for (let gy = Math.floor((oy - 160) / 256); gy <= Math.floor((oy + RH + 160) / 256); gy++) for (let gx = Math.floor((ox - 160) / 256); gx <= Math.floor((ox + RW + 160) / 256); gx++) {
      const ls = this.decLights.get(gx + ',' + gy); if (!ls) continue;
      for (const l of ls) {
        if (l.x < x0 - l.r || l.x > x1 + l.r || l.y < y0 - l.r || l.y > y1 + l.r) continue;
        if (l.elite && !g.enemies.some((e) => e.elite && !e.dead && e.room === l.room)) continue;
        this.light(l.x, l.y, l.r, l.color, l.flicker ? l.a * (1 + ((Math.cos(time * 3 + l.phase) + 1) * 0.05 + Math.random() * 0.06)) : l.a);
      }
    }
    this.glow(ctx, ox, oy, 0.78);

    ctx.save(); ctx.translate(-ox, -oy);
    for (const pr of g.props) {
      if (pr.dead || !vis(pr) || L.hiddenAtPx(pr.x, pr.y - 8)) continue;
      pr.draw(ctx, g);
    }
    for (const z of g.zones) drawZone(ctx, z, time);
    for (const tr of g.traps) drawTrap(ctx, tr, time);
    // pickups glow: currency 100 px, gold 11 cells
    for (const c of g.pickups) { if (!vis(c) || L.hiddenAtPx(c.x, c.y - 4)) continue; drawPickup(ctx, c, time); if (c.type === 'res') this.light(c.x, c.y, KIT.light.currency.r, '#58d6c9', 0.45); else if (c.type === 'gem') this.light(c.x, c.y - 8, 11 * T, '#ffd76a', 0.5); }
    const jolt = fx.hitstop > 0 ? ((this.frame = (this.frame || 0) + 1) & 2 ? 1 : -1) : 0;
    for (const e of g.enemies) {
      if (!vis(e)) continue;
      if (jolt && time - e.lastHit < 0.05) { ctx.translate(jolt, 0); e.draw(ctx, g); ctx.translate(-jolt, 0); }
      else e.draw(ctx, g);
      // the kit: elites carry a red light, 240 px, 1.8
      if (e.elite && !e.dead) this.light(e.x, e.y - e.h / 2, KIT.light.elite.r, e.guardian ? '#58d6c9' : '#ff3a2a', lightAlpha(KIT.light.elite.i) * 0.6);
      else if (e.def.boss && !e.dead) this.light(e.x, e.y - e.h / 2, 150, e.type === 'founder' ? '#ff8a3a' : e.type === 'gaoler' ? '#ffd27a' : '#9ec0ff', e.enraged ? 0.9 : 0.6);
      else if ((e.type === 'thrall' || e.type === 'tallow') && !e.dead) this.light(e.x, e.y - e.h * 0.8, 54, '#ffb060', 0.6);
    }
    if (!g.hidePlayer) {
      // the hero's own light: 250 px, intensity 1
      if (!p.dead) this.light(p.x, p.y - 20, KIT.light.hero.r, mixHex(g.palette.torch, '#ffffff', 0.5), 0.35);
      const f = p.figure();
      if (!drawHero(ctx, p, f)) drawFigure(ctx, f);
      if (p.critNext > 0 || p.riposte > 0) { ctx.globalAlpha = 0.5 + Math.sin(time * 20) * 0.2; ctx.fillStyle = p.critNext > 0 ? '#b684f5' : '#ffe066'; ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y - p.h - 12), 2, 5); ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y - p.h - 6), 2, 2); ctx.globalAlpha = 1; }
      if (p.barrier > 0) { ctx.globalAlpha = 0.35 + Math.sin(time * 9) * 0.1; ctx.strokeStyle = '#c8d2e0'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(p.x, p.y - 18, 13, 22, 0, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1; }
      if (p.curse > 0 && Math.random() < 0.3) fx.part({ x: p.x + (Math.random() - 0.5) * 12, y: p.y - Math.random() * 34, vx: 0, vy: -24, life: 0.6, max: 0.6, size: 1.4, color: '#ff5a8a', gravity: -10, drag: 0.5, glow: true, shrink: true });
    }
    for (const s of g.projectiles) { if (!vis(s)) continue; drawProjectile(ctx, s); if (s.glow) this.light(s.x, s.y, s.glow, s.color, 0.8); }
    ctx.restore();

    // ---- drifting motes: in the air, so the rock in front hides them
    if (this.motes) {
      ctx.fillStyle = this.motes.color;
      for (const m of this.motes.p) { ctx.globalAlpha = m.a * 0.7; ctx.fillRect(Math.round(m.x - this.cam.x * m.z), Math.round(m.y - this.cam.y * m.z), Math.ceil(m.size), Math.ceil(m.size)); }
      ctx.globalAlpha = 1;
    }
    // ---- effects
    ctx.save(); ctx.translate(-ox, -oy);
    for (const q of fx.parts) {
      if (q.glow) continue;
      const k = q.life / q.max, sz = q.shrink ? q.size * (0.35 + 0.65 * k) : q.size;
      ctx.globalAlpha = q.shrink ? 1 : clamp(k * 3, 0, 1); ctx.fillStyle = q.color;
      ctx.fillRect(Math.round(q.x - sz / 2), Math.round(q.y - sz / 2), Math.max(1, Math.round(sz)), Math.max(1, Math.round(sz)));
    }
    ctx.globalAlpha = 1;
    this.drawSlashes(ctx, fx);
    this.drawTrails(ctx, fx);
    this.drawImpacts(ctx, fx);
    ctx.globalCompositeOperation = 'lighter';
    for (const q of fx.parts) {
      if (!q.glow) continue;
      const k = clamp(q.life / q.max, 0, 1), sz = q.shrink ? q.size * (0.3 + 0.7 * k) : q.size;
      ctx.globalAlpha = 0.5 + 0.5 * k; ctx.fillStyle = q.color;
      ctx.fillRect(Math.round(q.x - sz / 2), Math.round(q.y - sz / 2), Math.max(1, Math.round(sz)), Math.max(1, Math.round(sz)));
    }
    for (const b of fx.beams) {
      const k = b.life / b.max;
      ctx.globalAlpha = k; ctx.strokeStyle = b.color; ctx.lineWidth = Math.max(1, b.width * k); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke();
      ctx.globalAlpha = k * 0.8; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, b.width * k * 0.3); ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    for (const r of fx.rings) {
      const k = 1 - r.life / r.max, rad = lerp(r.r, r.r1, easeOut3(k));
      ctx.globalAlpha = 1 - k; ctx.strokeStyle = r.color; ctx.lineWidth = Math.max(1, r.width * (1 - k * 0.6));
      ctx.beginPath(); ctx.arc(r.x, r.y, rad, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    for (const l of fx.lights) this.light(l.x, l.y, l.r, l.color, l.a * (l.life / l.max));

    // ---- glow of moving things: sparks, shots, blows, elites
    this.glow(ctx, ox, oy, 0.6);

    // ---- ground smoke along the floors, and the critters, just behind the rock
    this.drawSmoke(ctx, ox, oy, time);
    ctx.save(); ctx.translate(-ox, -oy);
    if (this.critters) this.critters.draw(ctx, time, x0, y0, x1, y1);
    ctx.restore();

    // ---- the rock in front of it all: pure black, unlit
    this.terrain.draw(ctx, 'front', ox, oy, RW, RH);
    this.terrain.prewarm(ox, oy, RW, RH);
    this.drawLiquid(ctx, L, g.palette.liquid || '#3fae5a', ox, oy, time);

    ctx.save(); ctx.translate(-ox, -oy);
    // health bars for anything wounded
    for (const e of g.enemies) {
      if (e.dead || e.def.boss || !vis(e) || (e.hp >= e.maxHp && !e.elite)) continue;
      const w = Math.round(clamp(e.w * 1.5, 16, 34)), bx = Math.round(e.x - w / 2), by = Math.round((e.def.brain === 'ceiling' ? e.y + 6 : e.y - e.h - 7));
      ctx.fillStyle = '#07090d'; ctx.fillRect(bx - 1, by - 1, w + 2, 4);
      ctx.fillStyle = e.elite ? '#ff5a8a' : '#e0503a'; ctx.fillRect(bx, by, Math.max(0, Math.round(w * e.hp / e.maxHp)), 2);
      if (e.def.guard && e.guard > 0) { ctx.fillStyle = '#dfe8f4'; ctx.fillRect(bx, by + 2, Math.round(w * (1 - e.guard / e.def.guard)), 1); }
      let ix = bx;
      for (const [on, col] of [[e.st.burn > 0, '#ff8a3a'], [e.st.bleed > 0, '#e0405a'], [e.st.poison > 0, '#9dff6a'], [e.st.frost > 0 || e.st.frozen > 0, '#9adfff'], [e.st.root > 0, '#dfe8f4']]) if (on) { ctx.fillStyle = '#07090d'; ctx.fillRect(ix - 1, by - 6, 5, 5); ctx.fillStyle = col; ctx.fillRect(ix, by - 5, 3, 3); ix += 6; }
    }
    ctx.restore();

    // ---- vignette, flashes
    ctx.drawImage(this.vignette, 0, 0);
    // a mob about to strike from off screen shows its "!" at the screen edge
    for (const e of g.enemies) {
      if (e.dead || !e.telegraphing || !e.telegraphing()) continue;
      const sx = e.x - ox, sy = e.y - e.h / 2 - oy;
      if (sx >= 0 && sx <= RW && sy >= 0 && sy <= RH) continue;
      if (sx < -RW || sx > RW * 2 || sy < -RH || sy > RH * 2) continue;
      const mx = clamp(sx, 10, RW - 10), my = clamp(sy, 12, RH - 12);
      const red = e.atk.a.tele === 'r', blink = (time * 12 | 0) % 2;
      ctx.fillStyle = '#07090d'; ctx.fillRect(Math.round(mx) - 4, Math.round(my) - 7, 9, 14);
      ctx.fillStyle = red ? (blink ? '#ff5a4a' : '#ffb0a0') : (blink ? '#ffd76a' : '#fff2c0');
      ctx.fillRect(Math.round(mx) - 1, Math.round(my) - 5, 3, 6); ctx.fillRect(Math.round(mx) - 1, Math.round(my) + 3, 3, 2);
    }
    if (fx.screenFlash > 0) { ctx.globalAlpha = clamp(fx.screenFlash, 0, 1); ctx.fillStyle = fx.screenFlashColor; ctx.fillRect(0, 0, RW, RH); ctx.globalAlpha = 1; }
    this.zoom = zoom;
    for (let i = 0; i < moved.length; i += 3) { moved[i].x = moved[i + 1]; moved[i].y = moved[i + 2]; }
  }

  // Screens the collected lights over what has been drawn so far, then forgets them.
  glow(ctx, ox, oy, strength) {
    const A = this.lights;
    if (!A.length) return;
    const lc = this.lctx, sc = 1 / LIGHT_DIV;
    lc.globalCompositeOperation = 'source-over'; lc.globalAlpha = 1; lc.fillStyle = '#000000'; lc.fillRect(0, 0, this.lightCv.width, this.lightCv.height);
    lc.globalCompositeOperation = 'lighter';
    for (let i = 0; i < A.length; i += 5) {
      const r = A[i + 2];
      lc.globalAlpha = clamp(A[i + 4], 0, 1);
      lc.drawImage(lightSprite(A[i + 3]), (A[i] - ox - r) * sc, (A[i + 1] - oy - r) * sc, r * 2 * sc, r * 2 * sc);
    }
    ctx.globalCompositeOperation = 'screen'; ctx.imageSmoothingEnabled = true; ctx.globalAlpha = strength;
    ctx.drawImage(this.lightCv, 0, 0, this.lightCv.width * LIGHT_DIV, this.lightCv.height * LIGHT_DIV);
    ctx.imageSmoothingEnabled = false; ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    A.length = 0;
  }

  // The kit's water: the body, then four drifting surface layers at 0.6 alpha, scrolling -0.15 px a tick
  // with a 4-px wobble; each surface cell carries its own light (decor pass).
  drawLiquid(ctx, L, color, ox, oy, time) {
    const cx0 = Math.floor(ox / T), cx1 = Math.floor((ox + RW) / T), cy0 = Math.floor(oy / T), cy1 = Math.floor((oy + RH) / T);
    const lite = mixHex(color, '#ffffff', 0.5), tick = time * 60;
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      if (!(L.flag(cx, cy) & F_LIQUID)) continue;
      const x = cx * T - ox, y = cy * T - oy, top = !(L.flag(cx, cy - 1) & F_LIQUID);
      ctx.globalAlpha = 0.45; ctx.fillStyle = color;
      if (!top) { ctx.fillRect(x, y, T, T); continue; }
      ctx.fillRect(x, y + 6, T, T - 6);
      for (let k = 0; k < 4; k++) {
        const scroll = -0.15 * tick * (1 + k * 0.35), wob = Math.sin(time * (0.9 + k * 0.4) + k * 1.7) * 4;
        ctx.globalAlpha = 0.6 / (1 + k * 0.6); ctx.fillStyle = k === 0 ? lite : color;
        for (let i = 0; i < T; i += 2) {
          const wx = cx * T + i + scroll + wob, h = 4 + k * 1.5 + Math.sin(wx * (0.09 + k * 0.03) + k) * 1.6;
          ctx.fillRect(x + i, Math.round(y + h), 2, k === 0 ? 1 : 2);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  // One stretched, tinted cloud strip along each floor run of four cells or more.
  drawSmoke(ctx, ox, oy, time) {
    const tex = this.smokeTex, tw = tex.width;
    ctx.globalAlpha = 0.16;
    for (const s of this.smoke) {
      const x = s.x * T - ox, y = (s.y + 1) * T - oy, w = s.w * T;
      if (x > RW || x + w < 0 || y < -20 || y - 24 > RH) continue;
      const off = ((time * 7 + s.ph * 40) % tw + tw) % tw;
      for (let k = 0; k < w; k += tw) {
        const ww = Math.min(tw, w - k);
        const a = Math.min(ww, tw - off);
        ctx.drawImage(tex, off, 0, a, tex.height, x + k, y - tex.height + 4, a, tex.height);
        if (a < ww) ctx.drawImage(tex, 0, 0, ww - a, tex.height, x + k + a, y - tex.height + 4, ww - a, tex.height);
      }
    }
    ctx.globalAlpha = 1;
  }

  drawSlashes(ctx, fx) {
    for (const s of fx.slashes) {
      const k = 1 - s.life / s.max, f = s.facing;
      const cx = s.follow ? s.follow.x : s.x, cy = (s.follow ? s.follow.y : s.y) + (s.oy || 0);
      if (s.thrust) {
        // a spear of light: a soft glow, the coloured body and a white core, with a few speed lines
        const len = s.len * easeOut(clamp(k * 2.4, 0, 1)), fade = 1 - k, w = (s.thin ? 2 : 3.4) * fade + 0.6;
        const tip = cx + f * len, back = cx + f * 6;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.35 * fade; ctx.fillStyle = s.color;
        ctx.beginPath(); ctx.moveTo(back, cy - w * 2.2); ctx.lineTo(tip + f * 4, cy); ctx.lineTo(back, cy + w * 2.2); ctx.closePath(); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.9 * fade;
        ctx.beginPath(); ctx.moveTo(back, cy - w); ctx.lineTo(tip, cy); ctx.lineTo(back, cy + w); ctx.closePath(); ctx.fill();
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = fade; ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(Math.min(back, tip)), Math.round(cy - 0.5), Math.round(Math.abs(tip - back) * 0.9), 1);
        if (!s.thin) for (const dy of [-6, 5]) { ctx.globalAlpha = 0.5 * fade; ctx.fillRect(Math.round(cx + f * len * 0.3 - (f < 0 ? len * 0.5 : 0)), Math.round(cy + dy), Math.round(len * 0.5), 1); }
        ctx.globalCompositeOperation = 'source-over';
        continue;
      }
      // a crescent that sweeps from a0 to a1 and thins out behind the blade: glow, body, bright edge
      const head = lerp(s.a0, s.a1, easeOut3(clamp(k * 1.7, 0, 1))), tail = lerp(s.a0, s.a1, easeOut3(clamp(k * 1.7 - 0.45, 0, 1)));
      const n = 12, R = s.r, wide = (s.wide || 1) * 7, fade = 1 - k * k;
      const band = (r0, r1) => {
        ctx.beginPath();
        for (let i = 0; i <= n; i++) { const a = lerp(tail, head, i / n); ctx.lineTo(cx + f * Math.cos(a) * r0, cy + Math.sin(a) * r0); }
        for (let i = n; i >= 0; i--) { const u = i / n, a = lerp(tail, head, u), r2 = r0 - (r0 - r1) * u * (1 - k * 0.5); ctx.lineTo(cx + f * Math.cos(a) * r2, cy + Math.sin(a) * r2); }
        ctx.closePath(); ctx.fill();
      };
      ctx.fillStyle = s.color;
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.3 * fade; band(R + 3, R - wide - 3);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.85 * fade; band(R, R - wide);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.9 * fade; ctx.fillStyle = '#ffffff'; band(R - 0.5, R - wide * 0.3);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;
  }

  // Blade trails: one quad between each pair of samples (each sample split into a few steps along the
  // arc), widest and brightest where the blade is now, thinning and fading behind it.
  drawTrails(ctx, fx) {
    const STEPS = 5;
    for (const tr of fx.trails) {
      const S = tr.samples; if (S.length < 2) continue;
      const cx = tr.follow.x, cy = tr.follow.y + tr.oy, f = tr.facing, R = tr.R;
      const fresh = (q) => clamp(1 - (fx.time - q.t) / tr.fade, 0, 1);
      const pts = [];
      for (let i = 0; i < S.length - 1; i++) {
        const a0 = S[i].a, a1 = S[i + 1].a, k0 = fresh(S[i]), k1 = fresh(S[i + 1]);
        for (let j = 0; j < STEPS; j++) { const u = j / STEPS; pts.push(lerp(a0, a1, u), lerp(k0, k1, u)); }
      }
      pts.push(S[S.length - 1].a, fresh(S[S.length - 1]));
      const P = (a, r) => [cx + f * Math.cos(a) * r, cy + Math.sin(a) * r];
      const quad = (a0, a1, o0, i0, o1, i1) => {
        const p0 = P(a0, o0), p1 = P(a1, o1), q1 = P(a1, i1), q0 = P(a0, i0);
        ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(q1[0], q1[1]); ctx.lineTo(q0[0], q0[1]); ctx.closePath(); ctx.fill();
      };
      const layer = (mode, color, alpha, outer, inner) => {
        ctx.globalCompositeOperation = mode; ctx.fillStyle = color;
        for (let i = 0; i + 3 < pts.length; i += 2) {
          const a0 = pts[i], k0 = pts[i + 1], a1 = pts[i + 2], k1 = pts[i + 3];
          if (k0 <= 0 && k1 <= 0) continue;
          ctx.globalAlpha = alpha * (k0 + k1) * 0.5;
          quad(a0, a1, outer(k0), inner(k0), outer(k1), inner(k1));
        }
      };
      const w = tr.w;
      layer('lighter', tr.glow || tr.color, 0.28, (k) => R + 3, (k) => R - w * k - 4);
      layer('source-over', tr.color, 0.92, (k) => R, (k) => R - w * k * k);
      layer('lighter', '#ffffff', 1, (k) => R - 0.5, (k) => R - 0.5 - w * 0.38 * k * k);
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }

  // Where a blow lands: a long bright cut along the blade's path, a short cross-cut and a burst.
  drawImpacts(ctx, fx) {
    ctx.globalCompositeOperation = 'lighter';
    for (const im of fx.impacts) {
      const k = 1 - im.life / im.max, fade = 1 - k, s = im.size;
      const spike = (ang, len, wid, color, a) => {
        const c = Math.cos(ang), n = Math.sin(ang);
        ctx.globalAlpha = a; ctx.fillStyle = color; ctx.beginPath();
        ctx.moveTo(im.x - c * len, im.y - n * len); ctx.lineTo(im.x - n * wid, im.y + c * wid);
        ctx.lineTo(im.x + c * len, im.y + n * len); ctx.lineTo(im.x + n * wid, im.y - c * wid); ctx.closePath(); ctx.fill();
      };
      const grow = easeOut(clamp(k * 3, 0, 1));
      const len = (im.crit ? 34 : 24) * s * (0.55 + grow * 0.45);
      spike(im.ang, len + 4, 4 * s * fade, im.color, 0.55 * fade);
      spike(im.ang, len, 1.6 * s * fade + 0.4, '#ffffff', fade);
      spike(im.ang + Math.PI / 2 + im.spin, len * 0.42, 2.2 * s * fade, im.color, 0.6 * fade);
      if (im.crit) { spike(im.ang + 0.8, len * 0.5, 1.8 * s * fade, '#ffe9a8', 0.8 * fade); spike(im.ang - 0.8, len * 0.5, 1.8 * s * fade, '#ffe9a8', 0.8 * fade); }
      if (k < 0.45) { const r = (6 + k * 10) * s; ctx.globalAlpha = 1 - k / 0.45; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(im.x, im.y, r * (1 - k), 0, TAU); ctx.fill(); }
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }
}
