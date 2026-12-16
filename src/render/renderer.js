// Draws the world into a 640x360 pixel buffer (plus a one pixel margin, so the camera can sit
// between pixels when the buffer is put on screen): backdrop, interior walls, actors, the terrain
// silhouette and effects. Standing lights glow behind the actors; moving ones over everything.
import { clamp, lerp, TAU, damp, mixHex, easeOut, easeOut3 } from '../core/util.js';
import { T, F_LIQUID, isDrawnSolid } from '../world/tiles.js';
import { Terrain } from './terrain.js';
import { makeCanvas } from './art.js';
import { Background } from './background.js';
import { drawFigure } from './rig.js';
import { drawHero } from './hero.js';
import { drawProjectile, drawZone, drawTrap, drawPickup } from '../game/entities.js';
import { Ambience } from '../game/fx.js';
import { Critters } from './critters.js';
import { WindowLight } from './windows.js';
import { Foreground } from './foreground.js';
import { KIT, flicker } from '../world/decor.js';
import { Lighting, LIGHT, lightAt, luma } from './lighting.js';

export const VIEW_W = 640;
export const VIEW_H = 360;
const LIGHT_DIV = 2;
const RW = VIEW_W + 1, RH = VIEW_H + 1;
// framing (see target): where his feet sit down the view, the vertical deadzone (px), the look-ahead (px),
// how much of the frame may lie outside the room on each axis, and the door distances (cells) over which
// the view eases open into the next room
const CAM = { feet: 0.7, deadzone: 40, look: 48, voidX: 0.15, voidY: 0.15, doorNear: 3, doorFar: 13 };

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

// A long strip of soft smoke, made once; tinted pale so the backdrop's colour shows through it. Billows
// of several sizes, densest along the floor, thinning into wisps above.
const SMOKE_H = 34;
function makeSmoke(tint) {
  const c = makeCanvas(256, SMOKE_H), x = c.getContext('2d');
  for (let k = 0; k < 64; k++) {
    const cx = (k * 97 + (k >> 3) * 13) % 256, big = k % 5 === 0, cy = SMOKE_H - 8 - ((k * 37) % (big ? 9 : 6)), r = big ? 13 + ((k * 53) % 7) : 6 + ((k * 53) % 8);
    for (const dx of [-256, 0, 256]) {
      const g = x.createRadialGradient(cx + dx, cy, 1, cx + dx, cy, r);
      g.addColorStop(0, `rgba(230,236,255,${big ? 0.3 : 0.4})`); g.addColorStop(1, 'rgba(230,236,255,0)');
      x.fillStyle = g; x.fillRect(cx + dx - r, cy - r, r * 2, r * 2);
    }
  }
  const m = x.createLinearGradient(0, 0, 0, SMOKE_H); m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(0.55, 'rgba(0,0,0,0.85)'); m.addColorStop(0.85, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0.7)');
  x.globalCompositeOperation = 'destination-in'; x.fillStyle = m; x.fillRect(0, 0, 256, SMOKE_H);
  x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.7; x.fillStyle = tint; x.fillRect(0, 0, 256, SMOKE_H);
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
    this.lights = [];                 // flashes of the effects, screened over everything (glow)
    this.lighting = new Lighting(RW, RH, 3);   // the light map at a third of the buffer: soft, cheap
    this.propsCv = makeCanvas(RW, RH); this.pctx = this.propsCv.getContext('2d'); this.pctx.imageSmoothingEnabled = false;
    this.actCv = makeCanvas(RW, RH); this.actx = this.actCv.getContext('2d'); this.actx.imageSmoothingEnabled = false;
    this.entLights = new Map();       // entity -> the light that follows it (and fades when it dies)
    this.cast = []; this.frameLights = [];
  }
  setLevel(g) {
    const pal = g.palette;
    this.terrain = new Terrain(g.level, pal);
    this.bg = new Background(g.level.biomeDef, RW, RH);
    this.motes = new Ambience(pal.motes, pal.motes === 'embers' ? '#ffb060' : pal.motes === 'spores' ? '#b8ff8a' : pal.motes === 'feathers' ? '#e8d8c8' : '#b8c4dc',
      { level: g.level, glow: pal.glow, rain: g.level.outdoor && this.bg.weather === 'storm' });
    // the decor pass's lights (room lights, cliff-edge highlights, overhangs, water), filed by 256-px cell
    const D = g.level.decor;
    this.decLights = new Map();
    if (D) for (const l of D.lights) { const k = ((l.x / 256) | 0) + ',' + ((l.y / 256) | 0); if (!this.decLights.has(k)) this.decLights.set(k, []); this.decLights.get(k).push(l); }
    this.smoke = D ? D.smoke : [];
    this.water = D ? D.water : [];
    this.puddles = D && D.puddles ? D.puddles : [];
    this.smokeTex = makeSmoke(mixHex(pal.haze, '#ffffff', 0.35));
    this.critters = new Critters(D);
    this.windows = new WindowLight(g.level, pal, this.terrain, this.bg);
    this.fg = new Foreground(g.level, pal);
    this.lighting.setLevel(g.level, g.level.biomeDef);
    this.bg.flashToLight = true;
    this.entLights.clear();
    this.snap(g);
  }
  // The camera frames the hero low, the way Dead Cells does, so the view shows the level ahead of him and
  // above him rather than the slab he stands on: his feet sit CAM.feet of the way down when he stands,
  // with a look-ahead in the way he faces. A vertical deadzone holds the view still through hops; it
  // follows him up once he climbs out of it and at once when he drops below where he last stood. The view
  // is held inside the room he is in (plus a margin, so rock outside the room never fills more than about
  // 15% of the frame), eased open toward the next room as he nears one of its doors.
  target(g) {
    const p = g.player, L = g.level, c = this.cam;
    if (c.anchorY === undefined) c.anchorY = p.y;
    let tx = p.x + c.lookX - VIEW_W / 2, ty = c.anchorY - VIEW_H * CAM.feet + c.lookY;
    const b = this.camBounds(g);
    if (b) {
      const fit = (v, lo, hi, view, m) => (hi - lo + 2 * m <= view ? (lo + hi - view) / 2 : clamp(v, lo - m, hi + m - view));
      tx = fit(tx, b[0], b[2], VIEW_W, VIEW_W * CAM.voidX);
      // open-air rooms keep their sky: only the floor side is held
      ty = b[4] ? Math.min(ty, b[3] + VIEW_H * CAM.voidY - VIEW_H) : fit(ty, b[1], b[3], VIEW_H, VIEW_H * CAM.voidY);
    }
    // under a low ceiling the open span is centred instead, so the rock above and the floor below share
    // what the span leaves of the frame (rather than the ceiling's rock filling the top half)
    const top = this.ceilingOver(L, p.x, c.anchorY);
    if (top !== null) ty = Math.max(ty, (top + c.anchorY) / 2 - VIEW_H / 2 + c.lookY);
    tx = L.pxW <= VIEW_W ? (L.pxW - VIEW_W) / 2 : clamp(tx, 0, L.pxW - VIEW_W);
    ty = L.pxH <= VIEW_H ? (L.pxH - VIEW_H) / 2 : clamp(ty, 0, L.pxH - VIEW_H);
    return [tx, ty];
  }
  // The rectangle the view is held in: the hero's room, grown toward each neighbour whose door he is
  // near (fully within CAM.doorNear cells, not at all past CAM.doorFar), as [x0, y0, x1, y1, open].
  camBounds(g) {
    const p = g.player, L = g.level, c = this.cam;
    const r = L.roomAtPx(p.x, p.y - 12) || (c.room && L.rooms[c.room.id] === c.room ? c.room : null);
    if (!r) return null;
    c.room = r;
    const b = [r.x * T, r.y * T, (r.x + r.w) * T, (r.y + r.h) * T, r.open ? 1 : 0];
    for (const d of r.doors || []) {
      const n = L.rooms[d.to]; if (!n) continue;
      const dist = Math.hypot((d.x + 0.5) * T - p.x, (d.y + 0.5) * T - (p.y - 20)) / T;
      const w = clamp((CAM.doorFar - dist) / (CAM.doorFar - CAM.doorNear), 0, 1);
      if (w <= 0) continue;
      const e = w * w * (3 - 2 * w);
      b[0] = lerp(b[0], Math.min(b[0], n.x * T), e); b[1] = lerp(b[1], Math.min(b[1], n.y * T), e);
      b[2] = lerp(b[2], Math.max(b[2], (n.x + n.w) * T), e); b[3] = lerp(b[3], Math.max(b[3], (n.y + n.h) * T), e);
      if (n.open && e > 0.5) b[4] = 1;
    }
    return b;
  }
  // The underside of the ceiling over the hero (px), the highest of the few columns around him, or null
  // when it is out of sight above.
  ceilingOver(L, px, footY) {
    const cx = Math.floor(px / T), cy = Math.floor((footY - 1) / T) - 1, reach = Math.ceil(VIEW_H * (1 - CAM.feet) / T) + 9;
    let top = Infinity;
    for (let x = cx - 3; x <= cx + 3; x++) {
      let y = cy;
      while (y > cy - reach && !isDrawnSolid(L.tile(x, y))) y--;
      if (y <= cy - reach) return null;
      top = Math.min(top, (y + 1) * T);
    }
    return top;
  }
  snap(g) {
    const c = this.cam, p = g.player;
    c.lookX = p.facing * CAM.look; c.lookY = 0; c.anchorY = p.y; c.room = null;
    const [x, y] = this.target(g); c.x = c.px = x; c.y = c.py = y; p.px = p.x; p.py = p.y;
  }
  updateCamera(g, dt) {
    const p = g.player, c = this.cam;
    c.lookX = lerp(c.lookX, p.facing * CAM.look + clamp(p.vx * 0.1, -20, 20), damp(3, dt));
    const still = p.onGround && Math.abs(p.vx) < 5 && p.state === 'normal';
    c.downT = still && g.input.held.down ? c.downT + dt : 0;
    // the vertical deadzone: where he stands is the anchor; in the air it moves only when he leaves the band
    if (c.anchorY === undefined) c.anchorY = p.y;
    const footed = p.onGround || p.state === 'climb' || p.state === 'ledge' || p.dead;
    if (footed) c.anchorY = lerp(c.anchorY, p.y, damp(14, dt));
    else if (p.y > c.anchorY) c.anchorY = p.y;
    else if (p.y < c.anchorY - CAM.deadzone) c.anchorY = p.y + CAM.deadzone;
    const fall = !p.onGround && p.vy > 300 ? clamp((p.vy - 300) * 0.16, 0, 60) : 0;
    c.lookY = lerp(c.lookY, (c.downT > 0.35 ? 84 : 0) + fall, damp(4, dt));
    const [tx, ty] = this.target(g);
    c.x = lerp(c.x, tx, damp(9, dt));
    c.y = lerp(c.y, ty, damp(footed ? 7 : 10, dt));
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

    // ---- every light of the frame first: the light map is built before anything it lights is drawn
    const LS = this.collectLights(g, x0, y0, x1, y1, vis);
    this.lighting.build(LS, ox, oy, this.bg.flash, time);

    // ---- the back walls (backdrop and the dressing behind the play), lit and fogged at depth 1.0
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    this.bg.draw(ctx, ox, oy, time, L.pxH, L.pxW);
    this.terrain.draw(ctx, 'back', ox, oy, RW, RH);
    this.lighting.applyBack(ctx);
    // daylight through the windows: their glass and a halo on the wall
    this.windows.drawGlass(ctx, ox, oy, RW, RH, time);

    // ---- props: lit, fogged at depth 0.36
    // (only the part of the screen that holds them is composited)
    const pc = this.pctx, box = [1e9, 1e9, -1e9, -1e9];
    const grow = (x, y, w, h) => { if (x < box[0]) box[0] = x; if (y < box[1]) box[1] = y; if (x + w > box[2]) box[2] = x + w; if (y + h > box[3]) box[3] = y + h; };
    pc.setTransform(1, 0, 0, 1, 0, 0); pc.clearRect(0, 0, RW, RH); pc.translate(-ox, -oy);
    for (const pr of g.props) {
      if (pr.dead || !vis(pr) || L.hiddenAtPx(pr.x, pr.y - 8)) continue;
      pr.draw(pc, g); grow(pr.x - 70, pr.y - 110, 140, 130);
    }
    for (const z of g.zones) { drawZone(pc, z, time); grow(z.x - z.w / 2 - 40, z.y - (z.h || 0) - 60, z.w + 80, (z.h || 0) + 90); }
    for (const tr of g.traps) { drawTrap(pc, tr, time); grow(tr.x - 60, tr.y - 80, 120, 120); }
    for (const c of g.pickups) { if (!vis(c) || L.hiddenAtPx(c.x, c.y - 4)) continue; drawPickup(pc, c, time); grow(c.x - 30, c.y - 40, 60, 60); }
    pc.globalAlpha = 1; pc.globalCompositeOperation = 'source-over';
    if (box[2] > box[0]) this.lighting.applyLayer(ctx, this.propsCv, LIGHT.layer.props, [box[0] - ox, box[1] - oy, box[2] - box[0], box[3] - box[1]]);
    // the warm lamps' glow, over the wall and props, under the characters and the rock in front
    this.lighting.bloom(ctx, LS, ox, oy);

    // ---- characters: toon-lit, not graded or fogged
    const ac = this.actx;
    ac.setTransform(1, 0, 0, 1, 0, 0); ac.clearRect(0, 0, RW, RH); ac.translate(-ox, -oy);
    const cast = this.cast; cast.length = 0;
    const jolt = fx.hitstop > 0 ? ((this.frame = (this.frame || 0) + 1) & 2 ? 1 : -1) : 0;
    for (const e of g.enemies) {
      if (!vis(e)) continue;
      if (jolt && time - e.lastHit < 0.05) { ac.translate(jolt, 0); e.draw(ac, g); ac.translate(-jolt, 0); }
      else e.draw(ac, g);
      if (!e.dead) cast.push(e);
    }
    if (!g.hidePlayer) {
      const f = p.figure();
      if (!drawHero(ac, p, f)) drawFigure(ac, f);
      if (!p.dead) cast.push(p);
      if (p.critNext > 0 || p.riposte > 0) { ac.globalAlpha = 0.5 + Math.sin(time * 20) * 0.2; ac.fillStyle = p.critNext > 0 ? '#b684f5' : '#ffe066'; ac.fillRect(Math.round(p.x) - 1, Math.round(p.y - p.h - 12), 2, 5); ac.fillRect(Math.round(p.x) - 1, Math.round(p.y - p.h - 6), 2, 2); ac.globalAlpha = 1; }
      if (p.barrier > 0) { ac.globalAlpha = 0.35 + Math.sin(time * 9) * 0.1; ac.strokeStyle = '#c8d2e0'; ac.lineWidth = 1.5; ac.beginPath(); ac.ellipse(p.x, p.y - 18, 13, 22, 0, 0, TAU); ac.stroke(); ac.globalAlpha = 1; }
      if (p.curse > 0 && Math.random() < 0.3) fx.part({ x: p.x + (Math.random() - 0.5) * 12, y: p.y - Math.random() * 34, vx: 0, vy: -24, life: 0.6, max: 0.6, size: 1.4, color: '#ff5a8a', gravity: -10, drag: 0.5, glow: true, shrink: true });
    }
    this.toonBands(ac, cast, LS);
    ac.globalAlpha = 1; ac.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    {
      // only the part of the screen the actors cover, with room for their swings
      let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
      for (const e of g.enemies) if (vis(e)) { bx0 = Math.min(bx0, e.x - e.w / 2 - 120); bx1 = Math.max(bx1, e.x + e.w / 2 + 120); by0 = Math.min(by0, e.y - e.h - 120); by1 = Math.max(by1, e.y + 60); }
      if (!g.hidePlayer) { bx0 = Math.min(bx0, p.x - 140); bx1 = Math.max(bx1, p.x + 140); by0 = Math.min(by0, p.y - 150); by1 = Math.max(by1, p.y + 60); }
      const sx = clamp(Math.floor(bx0 - ox), 0, RW), sy = clamp(Math.floor(by0 - oy), 0, RH), ex = clamp(Math.ceil(bx1 - ox), 0, RW), ey = clamp(Math.ceil(by1 - oy), 0, RH);
      if (ex > sx && ey > sy) ctx.drawImage(this.actCv, sx, sy, ex - sx, ey - sy, sx, sy, ex - sx, ey - sy);
    }

    // ---- shots: they carry their own light, so they are drawn as they are
    ctx.save(); ctx.translate(-ox, -oy);
    for (const s of g.projectiles) { if (!vis(s)) continue; drawProjectile(ctx, s); }
    ctx.restore();

    // ---- shafts of daylight from the windows, over the actors and under the rock
    this.windows.drawShafts(ctx, ox, oy, RW, RH, time);

    // ---- drifting motes: in the air, so the rock in front hides them
    if (this.motes) this.motes.draw(ctx, this.cam, RW, RH);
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

    // ---- the rock in front of it all: coloured when baked, unlit
    this.terrain.draw(ctx, 'front', ox, oy, RW, RH);
    this.terrain.prewarm(ox, oy, RW, RH);
    this.drawLiquid(ctx, L, g.palette.liquid || '#3fae5a', ox, oy, time);
    // ---- the foreground: silhouettes on a nearer plane, sliding past in front of it all
    this.fg.draw(ctx, ox, oy, RW, RH, g.hidePlayer ? null : p);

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

  // The frame's lights, in the kit's terms: { x, y, r (px), i (intensity), color, depth?, cast?, key? }.
  // Standing lights cast shadows and keep their cut mask (key); the hero's is cut every frame.
  collectLights(g, x0, y0, x1, y1, vis) {
    const L = g.level, LS = this.frameLights, time = g.time, p = g.player;
    LS.length = 0;
    const push = (l) => { l.luma = luma(l.color); LS.push(l); };
    for (const pr of g.props) {
      if (pr.dead || pr.x < x0 - 300 || pr.x > x1 + 300 || pr.y < y0 - 300 || pr.y > y1 + 300 || L.hiddenAtPx(pr.x, pr.y - 8)) continue;
      const li = pr.light(g); if (!li) continue;
      push({ x: li.x, y: li.y, r: li.r, i: li.i ?? 1, color: li.color, cast: !!li.cast, key: li.cast ? pr : undefined, depth: li.depth });
    }
    for (const z of g.zones) if (z.type === 'fire') push({ x: z.x, y: z.y - 6, r: z.w * 1.3, i: 1.4, color: '#ff9a4a' });
    // the decor lights; a quarter of them flicker by the kit's formula, phases one radian apart
    const ox = this.ox, oy = this.oy;
    for (let gy = Math.floor((oy - 300) / 256); gy <= Math.floor((oy + RH + 300) / 256); gy++) for (let gx = Math.floor((ox - 300) / 256); gx <= Math.floor((ox + RW + 300) / 256); gx++) {
      const ls = this.decLights.get(gx + ',' + gy); if (!ls) continue;
      for (const l of ls) {
        if (l.x < x0 - l.r || l.x > x1 + l.r || l.y < y0 - l.r || l.y > y1 + l.r || L.hiddenAtPx(l.x, l.y)) continue;
        if (l.elite && !g.enemies.some((e) => e.elite && !e.dead && e.room === l.room)) continue;
        const base = l.i ?? 1;
        push({ x: l.x, y: l.y, r: l.r, i: l.flicker ? flicker(base, time, l.phase) : base, color: l.color, depth: l.depth, cast: true, key: l });
      }
    }
    // pickups glow: currency 100 px / 6, gold 11 cells
    for (const c of g.pickups) {
      if (!vis(c) || L.hiddenAtPx(c.x, c.y - 4)) continue;
      if (c.type === 'res') push({ x: c.x, y: c.y, r: KIT.light.currency.r, i: KIT.light.currency.i, color: '#58d6c9' });
      else if (c.type === 'gem') push({ x: c.x, y: c.y - 8, r: 11 * T, i: 1, color: '#ffd76a' });
    }
    // lights that ride on actors follow with a speed-scaled lerp and fade x0.97 a frame once it dies
    const want = (e, x, y, r, i, color, cast) => {
      let st = this.entLights.get(e);
      if (!st) { st = { x, y, a: 1 }; this.entLights.set(e, st); }
      const k = clamp(0.3 + Math.hypot(e.vx || 0, e.vy || 0) / 400, 0.3, 1);
      st.x += (x - st.x) * k; st.y += (y - st.y) * k; st.a = 1; st.r = r; st.i = i; st.color = color; st.cast = cast; st.seen = this.frameNo;
    };
    this.frameNo = (this.frameNo || 0) + 1;
    for (const e of g.enemies) {
      if (e.dead || !vis(e)) continue;
      // the kit: elites carry a red light, 240 px, 1.8
      if (e.elite) want(e, e.x, e.y - e.h / 2, KIT.light.elite.r, KIT.light.elite.i, e.guardian ? '#58d6c9' : '#ff3a2a');
      else if (e.def.boss) want(e, e.x, e.y - e.h / 2, 150, e.enraged ? 1.6 : 1, e.type === 'founder' ? '#ff8a3a' : e.type === 'gaoler' ? '#ffd27a' : '#9ec0ff');
      else if (e.type === 'thrall' || e.type === 'tallow') want(e, e.x, e.y - e.h * 0.8, LIGHT.entity.r, LIGHT.entity.i, '#ffb060');
    }
    // the hero's own light: 250 px, intensity 1, shadows cut every frame
    if (!g.hidePlayer && !p.dead) want(p, p.x, p.y - 20, KIT.light.hero.r, KIT.light.hero.i, mixHex(g.palette.torch, '#ffffff', 0.5), true);
    for (const [e, st] of this.entLights) {
      if (st.seen !== this.frameNo) { st.a *= LIGHT.deathFade; if (st.a < 0.02) { this.entLights.delete(e); continue; } }
      push({ x: st.x, y: st.y, r: st.r, i: st.i * st.a, color: st.color, cast: !!st.cast });
    }
    // shots: 5 cells, 1.2
    for (const s of g.projectiles) if (s.glow && vis(s)) push({ x: s.x, y: s.y, r: LIGHT.projectile.r, i: LIGHT.projectile.i, color: s.color });
    for (const l of g.fx.lights) push({ x: l.x, y: l.y, r: l.r * 1.5, i: 2 * l.a * (l.life / l.max), color: l.color });
    return LS;
  }

  // Two-band cel shading: an actor in the open light stays as painted, with the dark band (33% of
  // the toon shadow colour) over the side away from its key light; an actor out of the light sits
  // wholly in the dark band.
  toonBands(ac, cast, LS) {
    const lg = this.lighting, toon = lg.toon;
    ac.globalCompositeOperation = 'source-atop';
    for (const e of cast) {
      const cy = e.y - e.h / 2, amb = lg.ambientAt(e.x, cy), q = lightAt(lg.S, LS, e.x, cy, amb);
      const pad = 14, bx = e.x - e.w / 2 - pad, by = e.y - e.h - pad, bw = e.w + pad * 2, bh = e.h + pad + 4;
      if (amb >= 0.95 && q.key < 0.25) continue;            // out in the open: daylight, no band
      if (q.key < 0.25) { ac.globalAlpha = LIGHT.celDark; ac.fillStyle = toon; ac.fillRect(bx, by, bw, bh); continue; }
      const dir = q.dir || 1, gr = ac.createLinearGradient(e.x + dir * bw / 2, 0, e.x - dir * bw / 2, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,0)'); gr.addColorStop(0.58, toon); gr.addColorStop(1, toon);
      ac.globalAlpha = LIGHT.celDark; ac.fillStyle = gr; ac.fillRect(bx, by, bw, bh);
    }
    ac.globalAlpha = 1; ac.globalCompositeOperation = 'source-over';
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
    // shallow standing water in the floor's hollows (decor puddles): a body over the floor's lip, the same
    // four drifting surface layers, thinning at the ends where it laps the rock
    for (const q of this.puddles) {
      const x0 = q.x0 * T - ox, x1 = (q.x1 + 1) * T - ox, fy = q.y * T - oy, top = fy - q.depth;
      if (x1 < 0 || x0 > RW || top > RH || fy + 4 < 0) continue;
      ctx.globalAlpha = 0.42; ctx.fillStyle = color; ctx.fillRect(x0, top + 1, x1 - x0, fy + 3 - top);
      for (let k = 0; k < 4; k++) {
        const scroll = -0.15 * tick * (1 + k * 0.35), wob = Math.sin(time * (0.9 + k * 0.4) + k * 1.7 + q.ph) * 4;
        ctx.fillStyle = k === 0 ? lite : color;
        for (let i = 0; i < x1 - x0; i += 2) {
          const end = Math.min(i, x1 - x0 - i), fade = Math.min(1, end / 6);
          const wx = x0 + ox + i + scroll + wob, h = k * 1.2 + Math.sin(wx * (0.09 + k * 0.03) + k) * 1.1;
          ctx.globalAlpha = 0.6 / (1 + k * 0.6) * fade;
          ctx.fillRect(x0 + i, Math.round(top + Math.max(0, h)), 2, k === 0 ? 1 : 2);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  // Ground smoke along each floor run of four cells or more (the kit's 0.25-0.4): two sheets of the cloud
  // strip drifting at their own speeds, the nearer one lower and slower, so the haze rolls.
  drawSmoke(ctx, ox, oy, time) {
    const tex = this.smokeTex, tw = tex.width, th = tex.height;
    for (const s of this.smoke) {
      const x = s.x * T - ox, y = (s.y + 1) * T - oy, w = s.w * T;
      if (x > RW || x + w < 0 || y < -20 || y - th - 6 > RH) continue;
      // the strip is laid on its own canvas and feathered at both ends, so a run never ends in a hard edge
      const sc = this.smokeCv || (this.smokeCv = makeCanvas(RW + 64, th + 6)), sx = sc.getContext('2d'), cw = Math.min(w, sc.width), sx0 = Math.max(x, -32);
      const vis = Math.min(cw, x + w - sx0);
      if (vis <= 0) continue;
      sx.globalCompositeOperation = 'source-over'; sx.clearRect(0, 0, sc.width, sc.height);
      for (let j = 0; j < 2; j++) {
        sx.globalAlpha = j ? 0.14 / 0.2 : 1;
        const off = ((time * (j ? -11 : 6) + s.ph * 40 + j * 97 + (sx0 - x)) % tw + tw) % tw, by = 5 - j * 5;
        for (let k = 0; k < vis; k += tw) {
          const ww = Math.min(tw, vis - k);
          const a = Math.min(ww, tw - off);
          sx.drawImage(tex, off, 0, a, th, k, by, a, th);
          if (a < ww) sx.drawImage(tex, 0, 0, ww - a, th, k + a, by, ww - a, th);
        }
      }
      sx.globalAlpha = 1; sx.globalCompositeOperation = 'destination-in';
      const fade = Math.min(28, w / 3), g = sx.createLinearGradient(x - sx0, 0, x - sx0 + w, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(fade / w, 'rgba(0,0,0,1)'); g.addColorStop(1 - fade / w, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      sx.fillStyle = g; sx.fillRect(0, 0, vis, sc.height);
      ctx.globalAlpha = 0.2; ctx.drawImage(sc, 0, 0, vis, th + 5, sx0, y - th - 1, vis, th + 5);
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
