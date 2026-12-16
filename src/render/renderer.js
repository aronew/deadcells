// Draws the world into a 640x360 pixel buffer (plus a one pixel margin, so the camera can sit
// between pixels when the buffer is put on screen): backdrop, interior walls, actors, the terrain
// silhouette and effects. Standing lights glow behind the actors; moving ones over everything.
import { clamp, lerp, damp, mixHex, easeOut } from '../core/util.js';
import { T, F_LIQUID, F_SECRET, isDrawnSolid } from '../world/tiles.js';
import { CHUNK } from '../world/level.js';
import { Terrain } from './terrain.js';
import { makeCanvas } from './art.js';
import { Background, makeRamp } from './background.js';
import { drawFigure, WallProbe } from './rig.js';
import { HeroLayer } from './hero.js';
import { drawProjectile, drawZone, drawTrap, drawPickup } from '../game/entities.js';
import { Ambience } from '../game/fx.js';
import { Critters } from './critters.js';
import { WindowLight } from './windows.js';
import { Foreground } from './foreground.js';
import { Water } from './water.js';
import { Gallows } from './gallows.js';
import { KIT, flicker } from '../world/decor.js';
import { Lighting, LIGHT, lightAt, luma, occluded, falloff, lightColour } from './lighting.js';
import * as VFX from './vfx.js';

export const VIEW_W = 640;
export const VIEW_H = 360;
const LIGHT_DIV = 2;
const RW = VIEW_W + 1, RH = VIEW_H + 1;
// [m] the kit's gradientScale by layer (backgrounds take the biome's own `grade`, see background.js)
const GRADE = { playfield: 0.4, props: 0.2, frontWalls: 0.4, characters: 0 };
// framing (see target): where his feet sit down the view, the vertical deadzone (px), the look-ahead (px),
// the wall (cells) shown round a room's open part and the floor below it, the door distances (cells) over
// which the view eases open into the next room; the lean toward open space (leanOpen): how far it may move
// the view (px), the share of rock it tolerates, and where the hero must stay ([x0, x1, y0, y1] of the view)
const CAM = {
  feet: 0.76, deadzone: 40, look: 48, edge: 1, floor: 2.5, doorNear: 3, doorFar: 13,
  reachX: 96, reachY: 72, rock: 0.24, zone: [0.24, 0.76, 0.5, 0.86],
};
// the characters' rim (rimLight): the strongest light within reach px, at a of its colour (a light must give
// at least min); a faint cool rim from above (cool) with no lamp near; a mob pressed dark against a bright
// wall keeps its rim at darkLuma or more, at dark
const RIM = { reach: 200, min: 0.12, a: 0.7, cool: 0.35, dark: 0.9, darkLuma: 0.62 };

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

// The level's summed-area table of drawn rock (hidden pockets count as rock: they are drawn as it), so
// the camera can tell how much of any view would be rock in four lookups.
function rockTable(L) {
  const W = L.w + 1, sum = new Float32Array(W * (L.h + 1));
  for (let y = 0; y < L.h; y++) {
    let row = 0;
    for (let x = 0; x < L.w; x++) {
      const i = y * L.w + x;
      if (isDrawnSolid(L.tiles[i]) || (L.flags[i] & F_SECRET)) row++;
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row;
    }
  }
  return { w: L.w, h: L.h, sum };
}

// A colour with its rose taken out: a hue in LIGHT.hue.rose (pink, mauve) mixed most of the way to a pale grey.
function roseFree(c) {
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)), mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx - mn < 8) return c;
  const d = mx - mn, h = (((mx === r ? (g - b) / d : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60) + 360) % 360, R = LIGHT.hue.rose;
  return h >= R[0] && h <= R[1] ? mixHex(c, '#d8d4dc', 0.7) : c;
}

// The cells of a chunk with slag in them, from its glow masks (canvases a chunk wide, the core at full alpha), and a
// light's place in every other one along a seam: [{ x, y }] in world px.
const TAU_ = Math.PI * 2;
function slagCells(masks, wx, wy) {
  const n = CHUNK, cnt = new Uint16Array(n * n), sx = new Float32Array(n * n), sy = new Float32Array(n * n);
  for (const m of masks) {
    if (!m) continue;
    const w = m.width, h = m.height, d = m.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] < 250) continue;
      const c = Math.min(n - 1, (y / T) | 0) * n + Math.min(n - 1, (x / T) | 0); cnt[c]++; sx[c] += x; sy[c] += y;
    }
  }
  const out = [], taken = new Uint8Array(n * n);
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    const c = cy * n + cx; if (cnt[c] < LIGHT.slag.minPx) continue;
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) { const x = cx + dx, y = cy + dy; if (x >= 0 && y >= 0 && x < n && y < n && taken[y * n + x]) { near = true; break; } }
    if (near) continue;
    taken[c] = 1; out.push({ x: wx + sx[c] / cnt[c], y: wy + sy[c] / cnt[c] });
  }
  return out;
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
    this.heroLayer = new HeroLayer();
    this.wallProbe = new WallProbe(RW, RH);   // the back wall behind the mobs, for their contrast floor
    this.entLights = new Map();       // entity -> the light that follows it (and fades when it dies)
    this.cast = []; this.frameLights = [];
  }
  setLevel(g) {
    const pal = g.palette;
    this.terrain = new Terrain(g.level, pal);
    // the kit's colour grading: the back walls (playfield) and the rock in front at 0.4, baked with each chunk
    const vis = g.level.biomeDef.visuals || {};
    if (vis.ramp) this.terrain.grade = { ramp: makeRamp(vis.ramp), back: vis.gradePlay ?? GRADE.playfield, front: vis.gradeFront ?? GRADE.frontWalls };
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
    this.waterArt = new Water(g.level, pal, this.puddles);
    this.smokeTex = makeSmoke(mixHex(pal.haze, '#ffffff', 0.35));
    this.critters = new Critters(D);
    this.windows = new WindowLight(g.level, pal, this.terrain, this.bg);
    this.fg = new Foreground(g.level, pal);
    this.gallows = new Gallows(g.level, pal);
    this.lighting.setLevel(g.level, g.level.biomeDef);
    this.rockSum = rockTable(g.level);
    // the rims the characters take where no lamp is near: the sky's out in the open, a pale cool one inside
    this.skyRim = g.level.outdoor ? vis.skyRim || mixHex(pal.shaft || pal.haze, '#ffffff', 0.3) : vis.skyRim || null;
    this.coolRim = mixHex(this.lighting.ambientHex, '#dfe6ff', 0.6);
    // the hero's halo on the walls is a fill: the room's ambient, lifted (lighting.js build)
    this.heroFill = lightColour(mixHex(this.lighting.ambientHex, '#ffffff', 0.45));
    this.bg.flashToLight = true;
    this.entLights.clear();
    this.snap(g);
  }
  // The camera frames the hero low, the way Dead Cells does, so the view shows the room ahead of him and
  // above him rather than the slab he stands on: his feet sit CAM.feet of the way down when he stands,
  // with a look-ahead in the way he faces. A vertical deadzone holds the view still through hops; it
  // follows him up once he climbs out of it and at once when he drops below where he last stood. The view
  // is held on the open part of the room he is in (one cell of wall at the sides and top, CAM.floor cells
  // of floor), eased open toward the next room as he nears one of its doors. Inside that, it leans away
  // from big masses of rock toward open space (leanOpen): the hero's room fills the view, not the rock.
  target(g) {
    const p = g.player, L = g.level, c = this.cam;
    if (c.anchorY === undefined) c.anchorY = p.y;
    let tx = p.x + c.lookX - VIEW_W / 2, ty = c.anchorY - VIEW_H * CAM.feet + c.lookY;
    const b = this.camBounds(g);
    const fit = (v, lo, hi, view) => (hi - lo <= view ? (lo + hi - view) / 2 : clamp(v, lo, hi - view));
    const clampX = (x) => {
      if (b) x = fit(x, b[0], b[2], VIEW_W);
      return L.pxW <= VIEW_W ? (L.pxW - VIEW_W) / 2 : clamp(x, 0, L.pxW - VIEW_W);
    };
    const clampY = (y) => {
      // open-air rooms keep their sky: only the floor side is held
      if (b) y = b[4] ? Math.min(y, b[3] - VIEW_H) : fit(y, b[1], b[3], VIEW_H);
      return L.pxH <= VIEW_H ? (L.pxH - VIEW_H) / 2 : clamp(y, 0, L.pxH - VIEW_H);
    };
    tx = clampX(tx); ty = clampY(ty);
    const [dx, dy] = this.leanOpen(g, tx, ty, clampX, clampY);
    c.wantX = dx; c.wantY = dy;
    return [tx, ty, clampX, clampY];
  }
  // The offset from the plain framing (tx, ty) that shows the least rock: a small search over offsets
  // within CAM.reach, each kept inside the bounds, scored by the share of the view that is solid rock
  // (from the level's summed-area table) against how far it moves the view and how far it is from the
  // offset already held, so the view settles rather than hunts. The hero stays inside CAM.zone.
  leanOpen(g, tx, ty, clampX, clampY) {
    // (and the side he faces keeps the larger part of the view)
    const p = g.player, c = this.cam, Z = p.facing > 0 ? [CAM.zone[0], 0.62, CAM.zone[2], CAM.zone[3]] : [0.38, CAM.zone[1], CAM.zone[2], CAM.zone[3]];
    const out = (h, lo, hi) => Math.max(0, lo - h, h - hi);
    const hx0 = out((p.x - tx) / VIEW_W, Z[0], Z[1]), hy0 = out((c.anchorY - ty) / VIEW_H, Z[2], Z[3]);
    const ox = c.offX || 0, oy = c.offY || 0;
    let best = Infinity, bx = 0, by = 0;
    const seen = new Set();
    for (let sy = -CAM.reachY; sy <= CAM.reachY; sy += 8) {
      const y = clampY(ty + sy), ey = y - ty;
      if (out((c.anchorY - y) / VIEW_H, Z[2], Z[3]) > hy0 + 1e-6) continue;
      for (let sx = -CAM.reachX; sx <= CAM.reachX; sx += 16) {
        const x = clampX(tx + sx), ex = x - tx;
        const key = Math.round(ex) * 4096 + Math.round(ey);
        if (seen.has(key)) continue;
        seen.add(key);
        if (out((p.x - x) / VIEW_W, Z[0], Z[1]) > hx0 + 1e-6) continue;
        const s = this.rockShare(x, y);
        const cost = 4 * s + 12 * Math.max(0, s - CAM.rock) + 5 * (ex / VIEW_W) ** 2 + 6 * (ey / VIEW_H) ** 2
          + 3 * ((ex - ox) / VIEW_W) ** 2 + 4 * ((ey - oy) / VIEW_H) ** 2;
        if (cost < best) { best = cost; bx = ex; by = ey; }
      }
    }
    return [bx, by];
  }
  // The share of a view-sized rectangle at (x, y) that is drawn rock (or a hidden pocket), exact to the
  // pixel: corner sums of the summed-area table, interpolated (the sum is bilinear within a cell).
  rockShare(x, y) {
    const R = this.rockSum; if (!R) return 0;
    const at = (px, py) => {
      const u = clamp(px / T, 0, R.w), v = clamp(py / T, 0, R.h);
      const i = Math.min(Math.floor(u), R.w - 1), j = Math.min(Math.floor(v), R.h - 1), fu = u - i, fv = v - j, W = R.w + 1, S = R.sum;
      const a = S[j * W + i], b2 = S[j * W + i + 1], c2 = S[(j + 1) * W + i], d = S[(j + 1) * W + i + 1];
      return a + (b2 - a) * fu + (c2 - a) * fv + (d - b2 - c2 + a) * fu * fv;
    };
    const s = at(x + VIEW_W, y + VIEW_H) - at(x, y + VIEW_H) - at(x + VIEW_W, y) + at(x, y);
    return s * T * T / (VIEW_W * VIEW_H);
  }
  // The rectangle the view is held in: the open part of the hero's room, grown toward each neighbour whose
  // door he is near (fully within CAM.doorNear cells, not at all past CAM.doorFar), as [x0, y0, x1, y1, open].
  camBounds(g) {
    const p = g.player, L = g.level, c = this.cam;
    const r = L.roomAtPx(p.x, p.y - 12) || (c.room && L.rooms[c.room.id] === c.room ? c.room : null);
    if (!r) return null;
    c.room = r;
    const b = this.roomBox(L, r).slice();
    for (const d of r.doors || []) {
      const n = L.rooms[d.to]; if (!n) continue;
      const dist = Math.hypot((d.x + 0.5) * T - p.x, (d.y + 0.5) * T - (p.y - 20)) / T;
      const w = clamp((CAM.doorFar - dist) / (CAM.doorFar - CAM.doorNear), 0, 1);
      if (w <= 0) continue;
      const e = w * w * (3 - 2 * w), nb = this.roomBox(L, n);
      b[0] = lerp(b[0], Math.min(b[0], nb[0]), e); b[1] = lerp(b[1], Math.min(b[1], nb[1]), e);
      b[2] = lerp(b[2], Math.max(b[2], nb[2]), e); b[3] = lerp(b[3], Math.max(b[3], nb[3]), e);
      if (n.open && e > 0.5) b[4] = 1;
    }
    return b;
  }
  // A room's open part (the box round its cells that are not rock), plus the margins, in px; made once.
  roomBox(L, r) {
    if (r._camBox) return r._camBox;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      if (isDrawnSolid(L.tile(x, y)) || (L.flag(x, y) & F_SECRET)) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x0 > x1) { x0 = r.x; x1 = r.x + r.w - 1; y0 = r.y; y1 = r.y + r.h - 1; }
    r._camBox = [(x0 - CAM.edge) * T, (y0 - CAM.edge) * T, (x1 + 1 + CAM.edge) * T, (y1 + 1 + CAM.floor) * T, r.open ? 1 : 0];
    return r._camBox;
  }
  snap(g) {
    const c = this.cam, p = g.player;
    c.lookX = p.facing * CAM.look; c.lookY = 0; c.anchorY = p.y; c.room = null; c.offX = 0; c.offY = 0;
    let [x, y, cx, cy] = this.target(g);
    c.offX = c.wantX; c.offY = c.wantY;
    [x, y, cx, cy] = this.target(g); c.offX = c.wantX; c.offY = c.wantY;
    x = cx(x + c.offX); y = cy(y + c.offY);
    c.x = c.px = x; c.y = c.py = y; p.px = p.x; p.py = p.y;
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
    const [bx, by, cx, cy] = this.target(g);
    // the lean toward open space eases in slowly, so it reads as framing, not as the camera moving
    c.offX = lerp(c.offX || 0, c.wantX, damp(2.5, dt)); c.offY = lerp(c.offY || 0, c.wantY, damp(2.5, dt));
    const tx = cx(bx + c.offX), ty = cy(by + c.offY);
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
    // the gallows out on the walls, behind the play
    this.gallows.draw(ctx, ox, oy, RW, RH, time, this.bg.flash);

    // ---- props: lit, fogged at depth 0.36
    // (only the part of the screen that holds them is composited)
    const pc = this.pctx, box = [1e9, 1e9, -1e9, -1e9];
    const grow = (x, y, w, h) => { if (x < box[0]) box[0] = x; if (y < box[1]) box[1] = y; if (x + w > box[2]) box[2] = x + w; if (y + h > box[3]) box[3] = y + h; };
    pc.setTransform(1, 0, 0, 1, 0, 0); pc.clearRect(0, 0, RW, RH); pc.translate(-ox, -oy);
    for (const pr of g.props) {
      if (pr.dead || !vis(pr) || L.hiddenAtPx(pr.x, pr.y - 8)) continue;
      pr.draw(pc, g);
      if (pr.box) grow(pr.box[0], pr.box[1], pr.box[2], pr.box[3]); else grow(pr.x - 70, pr.y - 110, 140, 130);
    }
    for (const z of g.zones) { drawZone(pc, z, time); grow(z.x - z.w / 2 - 40, z.y - (z.h || 0) - 60, z.w + 80, (z.h || 0) + 90); }
    for (const tr of g.traps) { drawTrap(pc, tr, time); grow(tr.x - 60, tr.y - 80, 120, 120); }
    for (const c of g.pickups) { if (!vis(c) || L.hiddenAtPx(c.x, c.y - 4)) continue; drawPickup(pc, c, time); grow(c.x - 30, c.y - 40, 60, 60); }
    pc.globalAlpha = 1; pc.globalCompositeOperation = 'source-over';
    if (box[2] > box[0]) this.lighting.applyLayer(ctx, this.propsCv, LIGHT.layer.props, [box[0] - ox, box[1] - oy, box[2] - box[0], box[3] - box[1]]);
    // the warm lamps' glow, over the wall and props, under the characters and the rock in front
    this.lighting.bloom(ctx, LS, ox, oy);
    // the view through the holes in the back wall: after the lamps' wash, which lights the wall but not
    // the space beyond it, and round the props standing in front
    this.terrain.drawHoles(ctx, ox, oy, RW, RH, this.bg, this.propsCv, LS);

    // ---- characters: toon-lit, not graded or fogged
    const ac = this.actx;
    ac.setTransform(1, 0, 0, 1, 0, 0); ac.clearRect(0, 0, RW, RH); ac.translate(-ox, -oy);
    const cast = this.cast; cast.length = 0;
    const jolt = fx.hitstop > 0 ? ((this.frame = (this.frame || 0) + 1) & 2 ? 1 : -1) : 0;
    // each mob is told the light it stands in (its cel band goes away from the key light) and the luma of the wall
    // right behind it as drawn so far (its colours keep 0.25 from it)
    const wp = this.wallProbe, lg = this.lighting;
    wp.sample(this.cv, ox, oy);
    const others = this.mobLights || (this.mobLights = []);
    for (const e of g.enemies) {
      if (!vis(e) || e.dead) continue;
      // (its own light, the accent's or an elite's, does not count as the one it is lit by)
      others.length = 0; for (const l of LS) if (l.owner !== e) others.push(l);
      const cy = e.y - e.h / 2, amb = lg.ambientAt(e.x, cy), q = e.lq = lightAt(lg.S, others, e.x, cy, amb, LIGHT.shadow.actor);
      q.open = amb >= 0.95;
      const top = e.def.brain === 'ceiling' ? e.anchorY : e.y - (e.drawH || e.h), bot = e.def.brain === 'ceiling' ? e.anchorY + 30 : e.y - 2;
      const W = wp.at(e.x - e.w / 2 - 3, top - 4, e.x + e.w / 2 + 3, bot);
      if (W != null) e.wallL = e.wallL == null ? W : e.wallL + (W - e.wallL) * 0.25;
    }
    for (const e of g.enemies) {
      if (!vis(e)) continue;
      if (jolt && time - e.lastHit < 0.05) { ac.translate(jolt, 0); e.draw(ac, g); ac.translate(-jolt, 0); }
      else e.draw(ac, g);
      if (!e.dead) cast.push(e);
    }
    // the mobs' cel bands and rims, then the elites' red lines (after the rim, so no light tints them); the hero is
    // drawn after all of it, last of the actors, and lit in his own layer (hero.js), so nothing of theirs is on him
    this.toonBands(ac, cast, LS);
    this.rimLight(ac, cast, LS, ox, oy);
    for (const e of cast) {
      if (!e.elite) continue;
      const j = jolt && time - e.lastHit < 0.05 ? jolt : 0;
      ac.translate(j, 0); e.drawEliteLine(ac); ac.translate(-j, 0);
    }
    const heroCast = this.heroCast || (this.heroCast = []); heroCast.length = 0;
    if (!g.hidePlayer) {
      const f = p.figure(), cy = p.y - p.h / 2, amb = lg.ambientAt(p.x, cy), own = this.heroLights || (this.heroLights = []);
      own.length = 0; for (const l of LS) if (l.owner !== p) own.push(l);
      const q = lightAt(lg.S, own, p.x, cy, amb, LIGHT.shadow.actor);
      const over = g.enemies.some((e) => !e.dead && vis(e) && Math.abs(e.x - p.x) < (e.w * (e.def.boss ? 1.6 : 1) + p.w) / 2 + 6 && e.y - (e.drawH || e.h) * (e.def.boss ? 1.3 : 1) - 8 < p.y && p.y - p.h < e.y);
      const bg = wp.rgbAt(p.x - 32, p.y - p.h - 32, p.x + 32, p.y + 4);
      this.heroLayer.draw(ac, p, f, { amb, key: q.key, dir: q.dir, toon: lg.toon, bg }, over, drawFigure);
      if (!p.dead) heroCast.push(p);
      if (p.critNext > 0 || p.riposte > 0) { ac.globalAlpha = 0.5 + Math.sin(time * 20) * 0.2; ac.fillStyle = p.critNext > 0 ? '#b684f5' : '#ffe066'; ac.fillRect(Math.round(p.x) - 1, Math.round(p.y - p.h - 12), 2, 5); ac.fillRect(Math.round(p.x) - 1, Math.round(p.y - p.h - 6), 2, 2); ac.globalAlpha = 1; }
      if (p.barrier > 0) { ac.globalAlpha = 0.35 + Math.sin(time * 9) * 0.1; ac.fillStyle = '#c8d2e0'; VFX.pixRing(ac, Math.round(p.x), Math.round(p.y - 18), 13, 22, 1); ac.globalAlpha = 1; }
      if (p.curse > 0 && Math.random() < 0.3) fx.part({ x: p.x + (Math.random() - 0.5) * 12, y: p.y - Math.random() * 34, vx: 0, vy: -24, life: 0.6, max: 0.6, size: 1.4, color: '#ff5a8a', gravity: -10, drag: 0.5, glow: true, shrink: true });
    }
    this.rimLight(ac, heroCast, LS, ox, oy);
    // the tells and marks over the mobs go over everyone, the hero too
    for (const e of g.enemies) if (vis(e)) e.drawMarks(ac, g);
    ac.globalAlpha = 1; ac.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.bossShadows(ctx, g, LS, ox, oy, vis, false);
    // the grass and tufts over the floors: behind the actors (terrain.js splitFloor)
    this.terrain.draw(ctx, 'mid', ox, oy, RW, RH);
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
    // ---- effects: the pieces of the killed, dust and sparks, then the smears in front of everyone
    ctx.save(); ctx.translate(-ox, -oy);
    VFX.drawGibs(ctx, fx);
    VFX.drawParts(ctx, fx, false);
    VFX.drawAirBursts(ctx, fx);
    this.drawSlashes(ctx, fx);
    this.drawImpacts(ctx, fx);
    ctx.globalCompositeOperation = 'lighter';
    VFX.drawParts(ctx, fx, true);
    VFX.drawFlecks(ctx, fx);
    // beams in whole-pixel steps: the colour, then a white core
    for (const b of fx.beams) {
      const k = b.life / b.max;
      ctx.globalAlpha = k; ctx.fillStyle = b.color; VFX.pixLine(ctx, b.x0, b.y0, b.x1, b.y1, Math.max(1, b.width * k));
      ctx.globalAlpha = k * 0.8; ctx.fillStyle = '#ffffff'; VFX.pixLine(ctx, b.x0, b.y0, b.x1, b.y1, 1);
    }
    ctx.globalCompositeOperation = 'source-over';
    VFX.drawRings(ctx, fx);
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

    // ---- the rock in front of it all, its lips and the one-ways: drawn on a layer of its own and lit there in
    // one pass at the props' depth (lighting.applyFront), so a lamp lights the ledge it hangs over
    this.heroLayer.snap(this.cv, 0, ox, oy);
    const fc = this.frontCtx || (this.frontCtx = (this.frontCv = makeCanvas(RW, RH)).getContext('2d'));
    fc.setTransform(1, 0, 0, 1, 0, 0); fc.globalAlpha = 1; fc.globalCompositeOperation = 'source-over'; fc.imageSmoothingEnabled = false; fc.clearRect(0, 0, RW, RH);
    this.terrain.draw(fc, 'front', ox, oy, RW, RH);
    this.lighting.applyFront(ctx, this.frontCv);
    this.bossShadows(ctx, g, LS, ox, oy, vis, true);
    this.terrain.prewarm(ox, oy, RW, RH);
    // blood lying on the floors, over the rock's top edge
    VFX.drawDecals(ctx, fx, ox, oy, RW, RH);
    this.drawLiquid(ctx, L, g.palette.liquid || '#3fae5a', ox, oy, time);
    // ---- the foreground: silhouettes on a nearer plane, sliding past in front of it all
    this.fg.draw(ctx, ox, oy, RW, RH, g, LS);
    // where any of that covers the hero, his outline and a faint fill show through it
    this.heroLayer.snap(this.cv, 1, ox, oy); this.heroLayer.xray(ctx);

    ctx.save(); ctx.translate(-ox, -oy);
    // health bars, once a mob is hurt (elites always): a dark frame round a deep red well, the red
    // fill with a lit top row, and a pale trail of the damage just taken that holds for a moment and
    // then drains down to the fill over 0.4 s. They float a few pixels clear of the head as drawn, and
    // two bars never overlap (vfx.js layoutBars)
    const trails = this.hpTrails || (this.hpTrails = new WeakMap());
    const barred = this.barred || (this.barred = []);
    barred.length = 0;
    for (const e of g.enemies) if (!(e.dead || e.def.boss || !vis(e) || (e.hp >= e.maxHp && !e.elite))) barred.push(e);
    VFX.layoutBars(barred);
    for (const e of barred) {
      const frac = clamp(e.hp / e.maxHp, 0, 1);
      let tr = trails.get(e);
      if (!tr) { tr = { v: 1, from: 1, last: 1, t: time }; trails.set(e, tr); }
      if (frac < tr.last - 1e-6) { tr.from = Math.max(tr.v, frac); tr.t = time; } else if (frac > tr.last) tr.v = tr.from = frac;
      tr.last = frac;
      const q = clamp((time - tr.t - 0.12) / 0.4, 0, 1); tr.v = Math.max(frac, lerp(tr.from, frac, q * q));
      const bb = VFX.barBox(e), w = bb.w, bx = bb.x, by = bb.y;
      const fw = e.hp > 0 ? Math.max(1, Math.round(w * frac)) : 0, tw = Math.round(w * tr.v);
      ctx.fillStyle = '#07090d'; ctx.fillRect(bx - 1, by - 1, w + 2, 5);
      ctx.fillStyle = '#3a0f14'; ctx.fillRect(bx, by, w, 3);
      ctx.fillStyle = '#4e161c'; ctx.fillRect(bx, by, w, 1);
      if (tw > fw) { ctx.fillStyle = '#f4e4c4'; ctx.fillRect(bx + fw, by, tw - fw, 3); }
      ctx.fillStyle = e.elite ? '#e0407a' : '#d2382a'; ctx.fillRect(bx, by, fw, 3);
      ctx.fillStyle = e.elite ? '#ff9ac4' : '#ff8a6a'; ctx.fillRect(bx, by, fw, 1);
      ctx.fillStyle = e.elite ? '#8a1a48' : '#8e1c16'; ctx.fillRect(bx, by + 2, fw, 1);
      if (e.elite) { ctx.fillStyle = '#ffd76a'; ctx.fillRect(bx - 2, by - 1, 1, 5); ctx.fillRect(bx + w + 1, by - 1, 1, 5); ctx.fillRect(bx - 1, by - 2, 2, 1); ctx.fillRect(bx + w - 1, by - 2, 2, 1); }
      if (e.def.guard && e.guard > 0) { ctx.fillStyle = '#07090d'; ctx.fillRect(bx - 1, by + 4, w + 2, 2); ctx.fillStyle = '#dfe8f4'; ctx.fillRect(bx, by + 4, Math.round(w * (1 - e.guard / e.def.guard)), 1); }
      let ix = bx;
      for (const [on, col] of [[e.st.burn > 0, '#ff8a3a'], [e.st.bleed > 0, '#e0405a'], [e.st.poison > 0, '#9dff6a'], [e.st.frost > 0 || e.st.frozen > 0, '#9adfff'], [e.st.root > 0, '#dfe8f4']]) if (on) { ctx.fillStyle = '#07090d'; ctx.fillRect(ix - 1, by - 6, 5, 5); ctx.fillStyle = col; ctx.fillRect(ix, by - 5, 3, 3); ix += 6; }
    }
    // status chips (BLOCKED, STAGGERED...) just above the bars, one per target
    VFX.drawChips(ctx, fx);
    ctx.restore();

    // ---- vignette, flashes
    ctx.drawImage(this.vignette, 0, 0);
    // the red edge of a hit and the low-life heartbeat: over the whole frame, after the world, before the HUD
    VFX.drawEdges(ctx, g, RW, RH);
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
    // (each goes on the light map half white, its tint capped: lightColour; its own colour is kept for its flame)
    const push = (l) => { l.map = lightColour(l.color); l.luma = luma(l.map); LS.push(l); };
    const AC = LIGHT.accent;
    for (const pr of g.props) {
      if (pr.dead || pr.x < x0 - 300 || pr.x > x1 + 300 || pr.y < y0 - 300 || pr.y > y1 + 300 || L.hiddenAtPx(pr.x, pr.y - 8)) continue;
      const got = pr.light(g); if (!got) continue;
      // (a prop can give several: a chandelier's candles and its fill)
      for (const li of Array.isArray(got) ? got : [got]) {
        // a biome's accent (fungus, coolant, crystals, a spirit flame) is a small local glow, not a lamp: the
        // accent preset, its intensity keeping the flicker the prop gives it
        if (pr.type === 'glim' && pr.sort !== 'brazier') { li.i = AC.i * (li.i ?? 1) / ((pr.preset && pr.preset.i) || li.i || 1); li.r = AC.r; li.decay = AC.decay; }
        else if (pr.type === 'bossFire') { li.i *= LIGHT.altar.i; li.decay = LIGHT.altar.decay; }
        else if (pr.type === 'torch' && pr.dim < 1) li.i *= LIGHT.altar.lamp;
        else if (!li.decay && li.r >= LIGHT.pool.r) li.decay = LIGHT.pool.decay;
        push({ x: li.x, y: li.y, r: li.r, i: li.i ?? 1, color: li.color, cast: !!li.cast, key: li.cast ? (li.key || pr) : undefined, depth: li.depth, flame: !!li.flame, decay: li.decay, bloom: li.bloom, rim: li.rim });
      }
    }
    for (const z of g.zones) if (z.type === 'fire') push({ x: z.x, y: z.y - 6, r: z.w * 1.3, i: 1.4, color: '#ff9a4a', flame: true });
    // the decor lights; a quarter of them flicker by the kit's formula, phases one radian apart
    const ox = this.ox, oy = this.oy;
    for (let gy = Math.floor((oy - 300) / 256); gy <= Math.floor((oy + RH + 300) / 256); gy++) for (let gx = Math.floor((ox - 300) / 256); gx <= Math.floor((ox + RW + 300) / 256); gx++) {
      const ls = this.decLights.get(gx + ',' + gy); if (!ls) continue;
      for (const l of ls) {
        if (l.x < x0 - l.r || l.x > x1 + l.r || l.y < y0 - l.r || l.y > y1 + l.r || L.hiddenAtPx(l.x, l.y)) continue;
        if (l.elite && !g.enemies.some((e) => e.elite && !e.dead && e.room === l.room)) continue;
        const base = l.i ?? 1, glint = l.why === 'cliff edge' || l.why === 'overhang';
        // (a glint takes the biome's rim colour; a rose one is greyed, so it does not lay pink on every ledge)
        if (glint && l.glintColor === undefined) l.glintColor = roseFree(l.color);
        // the edge highlights are glints for the eye, not lamps: no bloom, no rim on the actors
        // (and on the walls a glint is a touch, not a pool: a run of ledges lit at full made a flat gold sheet)
        push({ x: l.x, y: l.y, r: l.r, i: l.flicker ? flicker(base, time, l.phase) : base, color: glint ? l.glintColor : l.color, depth: l.depth, decay: l.decay, cast: true, key: l, ...(glint ? { bloom: false, rim: false, wall: LIGHT.glintWall } : {}) });
      }
    }
    // the slag in a foundry's seams: a small warm light every two cells of it, breathing with the glow
    if ((this.terrain.slagLights && this.terrain.slagLights.length) || (this.terrain.wallStyle && this.terrain.wallStyle.slag)) {
      const S = LIGHT.slag, got = this.slagLights(x0, y0, x1, y1);
      for (const l of got) push({ x: l.x, y: l.y, r: S.r, i: S.i * (S.pulse[0] + (S.pulse[1] - S.pulse[0]) * (0.5 + 0.5 * Math.sin(time * TAU_ / S.period + l.x * 0.05))), color: S.color, depth: S.depth, decay: S.decay });
    }
    // pickups glow: currency 100 px / 6, gold 11 cells
    for (const c of g.pickups) {
      if (!vis(c) || L.hiddenAtPx(c.x, c.y - 4)) continue;
      if (c.type === 'res') push({ x: c.x, y: c.y, r: KIT.light.currency.r, i: KIT.light.currency.i, color: '#58d6c9' });
      else if (c.type === 'gem') push({ x: c.x, y: c.y - 8, r: 11 * T, i: 1, color: '#ffd76a' });
    }
    // lights that ride on actors follow with a speed-scaled lerp and fade x0.97 a frame once it dies
    const want = (e, x, y, r, i, color, cast, bloom, wall = 1, pool = null, depth, rim) => {
      let st = this.entLights.get(e);
      if (!st) { st = { x, y, a: 1 }; this.entLights.set(e, st); }
      const k = clamp(0.3 + Math.hypot(e.vx || 0, e.vy || 0) / 400, 0.3, 1);
      st.x += (x - st.x) * k; st.y += (y - st.y) * k; st.a = 1; st.r = r; st.i = i; st.color = color; st.cast = cast; st.bloom = bloom; st.wall = wall; st.pool = pool; st.depth = depth; st.rim = rim; st.seen = this.frameNo;
    };
    this.frameNo = (this.frameNo || 0) + 1;
    for (const e of g.enemies) {
      if (e.dead || !vis(e)) continue;
      // The kit: elites carry a red light, 240 px, 1.8. It lights the characters (their toon band and rim)
      // and, on the walls, only a tight low pool round the elite: at full reach three elites turned a
      // room pink.
      if (e.elite) want(e, e.x, e.y - e.h / 2, KIT.light.elite.r, KIT.light.elite.i, e.guardian ? '#58d6c9' : '#ff3a2a', false, undefined, 0, LIGHT.elitePool);
      // the boss's own glow: a warm pool on the floor and wall round him (the altar lights the arena)
      else if (e.def.boss) want(e, e.x, e.y - e.h / 2, 150, e.enraged ? 1.6 : 1, e.type === 'founder' ? '#ff8a3a' : e.type === 'gaoler' ? '#ffd27a' : '#9ec0ff', false, undefined, 0.45);
      // every other mob: the kit's entity light (5 cells, 1), tinted to its accent and riding on it. It sits on
      // the mob, well in front of the wall (depth 0.1), so it tints the wall behind in a soft pool instead of
      // lighting it up to the mob's own tones (which would undo the mob's contrast floor); a glow, not a lamp, it
      // puts no rim on the actors round it
      else if (e.accent) want(e, e.glowX ?? e.x, e.glowY ?? e.y - e.h * 0.8, LIGHT.entity.r, LIGHT.entity.i, e.accent, false, false, 1, null, 0.1, false);
    }
    // the hero's own light: 250 px, intensity 1, shadows cut every frame (it lights him and the mobs in
    // full; on the walls it is a halo at heroWall, left out of the bloom: no wash follows him about)
    if (!g.hidePlayer && !p.dead) want(p, p.x, p.y - 20, KIT.light.hero.r, KIT.light.hero.i, mixHex(g.palette.torch, '#ffffff', 0.5), true, false, LIGHT.heroWall);
    for (const [e, st] of this.entLights) {
      if (st.seen !== this.frameNo) { st.a *= LIGHT.deathFade; if (st.a < 0.02) { this.entLights.delete(e); continue; } }
      push({ x: st.x, y: st.y, r: st.r, i: st.i * st.a, color: st.color, cast: !!st.cast, bloom: st.bloom, wall: st.wall, depth: st.depth, rim: st.rim, owner: e });
      if (e === p) { const l = LS[LS.length - 1]; l.fill = true; l.map = this.heroFill; }
      // (the pool goes on the lamps' map, so it carries its red into the hue pass: off it, it only lightened the wall)
      if (st.pool) push({ x: st.x, y: st.y + st.pool.dy, r: st.pool.r, i: st.pool.i * st.a, color: st.color, rim: false, owner: e, decay: st.pool.decay });
    }
    // shots: 5 cells, 1.2
    for (const s of g.projectiles) if (s.glow && vis(s)) push({ x: s.x, y: s.y, r: LIGHT.projectile.r, i: LIGHT.projectile.i, color: s.color });
    for (const l of g.fx.lights) push({ x: l.x, y: l.y, r: l.r * 1.5, i: 2 * l.a * (l.life / l.max), color: l.color });
    return LS;
  }

  // The slag lights in view (LIGHT.slag.max of them at most, nearest the middle first): read off each chunk's glow
  // masks (the terrain's, glowB in the back wall's seams and glowF in the rock) when it is baked: the cells with
  // slag in them, a light at the slag's middle in every other one along a seam.
  slagLights(x0, y0, x1, y1) {
    const out = this.slagOut || (this.slagOut = []), TR = this.terrain, CP = CHUNK * T, S = LIGHT.slag;
    out.length = 0;
    // the terrain plans its seams and publishes a light every two cells of them (terrain.slagLights)
    if (TR.slagLights && TR.slagLights.length) {
      for (const l of TR.slagLights) if (l.x > x0 - S.r && l.x < x1 + S.r && l.y > y0 - S.r && l.y < y1 + S.r) out.push(l);
    } else for (let cy = Math.floor((y0 - S.r) / CP); cy <= Math.floor((y1 + S.r) / CP); cy++) for (let cx = Math.floor((x0 - S.r) / CP); cx <= Math.floor((x1 + S.r) / CP); cx++) {
      const ch = TR.chunks && TR.chunks.get(cx + ',' + cy); if (!ch) continue;
      if (ch.slagB !== ch.glowB || ch.slagF !== ch.glowF) { ch.slagB = ch.glowB; ch.slagF = ch.glowF; ch.slagAt = slagCells([ch.glowB, ch.glowF], cx * CP, cy * CP); }
      for (const l of ch.slagAt) if (l.x > x0 - S.r && l.x < x1 + S.r && l.y > y0 - S.r && l.y < y1 + S.r) out.push(l);
    }
    if (out.length > S.max) { const mx = (x0 + x1) / 2, my = (y0 + y1) / 2; out.sort((a, b) => Math.hypot(a.x - mx, a.y - my) - Math.hypot(b.x - mx, b.y - my)); out.length = S.max; }
    return out;
  }

  // Two-band cel shading: an actor in the open light stays as painted, with the dark band (33% of
  // the toon shadow colour) over the side away from its key light; an actor out of the light sits
  // wholly in the dark band.
  toonBands(ac, cast, LS) {
    const lg = this.lighting, toon = lg.toon;
    ac.globalCompositeOperation = 'source-atop';
    for (const e of cast) {
      if (e.celBaked) continue;                             // its sprite was shaded by this light already (pixel.js)
      const cy = e.y - e.h / 2, amb = lg.ambientAt(e.x, cy), q = lightAt(lg.S, LS, e.x, cy, amb, LIGHT.shadow.actor), dh = e.drawH || e.h;
      const pad = 14, bx = e.x - e.w / 2 - pad, by = e.y - dh - pad, bw = e.w + pad * 2, bh = dh + pad + 4;
      if (amb >= 0.95 && q.key < 0.25) continue;            // out in the open: daylight, no band
      // the band on the side away from the key light (with none, the side it faces away from): at most 40% of
      // its width, never the whole of it
      const dir = (q.key >= 0.25 && q.dir) || e.facing || 1, gr = ac.createLinearGradient(e.x + dir * bw / 2, 0, e.x - dir * bw / 2, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.52, 'rgba(0,0,0,0)'); gr.addColorStop(0.6, toon); gr.addColorStop(1, toon);
      ac.globalAlpha = LIGHT.celDark; ac.fillStyle = gr; ac.fillRect(bx, by, bw, bh);
    }
    ac.globalAlpha = 1; ac.globalCompositeOperation = 'source-over';
  }

  // The rim: a 1-px edge in the colour of the strongest light near an actor (not its own, within RIM.reach,
  // taken at the characters' shadow share where a shadow lies between), at RIM.a, on the side that faces
  // it, so a figure reads against the wall it stands in front of and takes the room's colour. Out in the
  // open a sky rim (the biome's skyRim) lies on the upper back edge as well; with no lamp near, a faint cool
  // one from above. A mob pressed dark against a bright wall reads by its rim: it is kept at RIM.darkLuma or
  // more, near full. The figure's silhouette is filled with the colour, then a copy shifted one pixel away
  // from the light cuts its inside out: what is left is the edge the light falls on.
  rimLight(ac, cast, LS, ox, oy) {
    const S = this.lighting.S, lg = this.lighting, R = RIM;
    for (const e of cast) {
      const cx = e.x, cy = e.y - e.h / 2;
      let best = null, bv = R.min;
      for (const l of LS) {
        if (l.owner === e || l.rim === false) continue;
        const dx = l.x - cx, dy = l.y - cy, d = Math.hypot(dx, dy);
        if (d >= l.r || d < 6 || d > R.reach) continue;
        let v = l.i * LIGHT.gain * falloff(d, l.r) * (0.4 + (l.luma ?? 1) * 0.6);
        if (v <= bv) continue;
        if (l.cast !== false && S && occluded(S, l.x, l.y, cx, cy)) { v *= LIGHT.shadow.actor; if (v <= bv) continue; }
        best = l; bv = v;
      }
      const open = lg.ambientAt(cx, cy) >= 0.95, dark = !!e.darkLook;
      if (open && this.skyRim) this.rim(ac, e, this.skyRim, -(e.facing || 1), -1, dark ? R.dark : R.a, ox, oy);
      if (best) {
        const dx = best.x - cx, dy = best.y - cy, d = Math.hypot(dx, dy);
        const sx = Math.abs(dx) > d * 0.38 ? Math.sign(dx) : 0, sy = Math.abs(dy) > d * 0.38 ? Math.sign(dy) : 0;
        let c = mixHex(best.color, '#ffffff', 0.3);
        if (dark && luma(c) < R.darkLuma) c = mixHex(c, '#ffffff', (R.darkLuma - luma(c)) / Math.max(0.05, 1 - luma(c)));
        this.rim(ac, e, c, sx, sy, dark ? R.dark : R.a, ox, oy);
      } else if (!open) this.rim(ac, e, dark ? '#c8d2f0' : this.coolRim, 0, -1, dark ? R.dark : R.cool, ox, oy);
    }
    ac.globalAlpha = 1; ac.globalCompositeOperation = 'source-over';
  }
  rim(ac, e, colour, sx, sy, a, ox, oy) {
    const dh = e.drawH || e.h, pad = 16, bx = Math.floor(e.x - e.w / 2 - pad - ox), by = Math.floor(e.y - dh - pad - oy), bw = Math.ceil(e.w + pad * 2), bh = Math.ceil(dh + pad + 6);
    if (bx + bw <= 0 || by + bh <= 0 || bx >= RW || by >= RH) return;
    let rc = this.rimCv, rx = this.rimCx;
    if (!rc || rc.width < bw || rc.height < bh) { rc = this.rimCv = makeCanvas(Math.max(bw, 96), Math.max(bh, 96)); rx = this.rimCx = rc.getContext('2d'); rx.imageSmoothingEnabled = false; }
    rx.globalCompositeOperation = 'source-over'; rx.globalAlpha = 1; rx.clearRect(0, 0, bw, bh);
    rx.drawImage(this.actCv, bx, by, bw, bh, 0, 0, bw, bh);
    rx.globalCompositeOperation = 'source-in'; rx.fillStyle = colour; rx.fillRect(0, 0, bw, bh);
    rx.globalCompositeOperation = 'destination-out';
    rx.drawImage(this.actCv, bx, by, bw, bh, -sx, -sy, bw, bh);
    ac.save(); ac.setTransform(1, 0, 0, 1, 0, 0);
    ac.globalCompositeOperation = 'source-atop'; ac.globalAlpha = a;
    ac.drawImage(rc, 0, 0, bw, bh, bx, by, bw, bh);
    ac.restore();
  }

  // A boss stands in the light rather than pasted on it. Behind him (lip false, before the actors go on):
  // his silhouette cast faintly on the back wall away from the strongest light on him, leaning from his
  // feet, and a dark contact pool on the wall where he meets the floor. Over the rock in front (lip
  // true): the same pool on the floor's top edge.
  bossShadows(ctx, g, LS, ox, oy, vis, lip) {
    const B = LIGHT.bossShadow;
    for (const e of g.enemies) {
      if (e.dead || !e.def.boss || !vis(e) || !e.onGround) continue;
      const fx = Math.round(e.x) - ox, fy = Math.round(e.y) - oy, rx = e.w * B.contactW + 6;
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      // behind him the shadow lies on the back wall only: never on the rock, nor below the floor line
      if (!lip && !this.wallClip(ctx, g.level, e, fx, fy, ox, oy)) { ctx.restore(); continue; }
      if (lip) {
        ctx.beginPath(); ctx.rect(fx - rx - 2, fy, rx * 2 + 4, B.lip + 2); ctx.clip();
        ctx.translate(fx, fy); ctx.scale(1, B.lip / rx);
        const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
        gr.addColorStop(0, `rgba(0,0,0,${B.lipA})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gr; ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
        ctx.restore(); continue;
      }
      // the strongest light on him that is not his own (nor the hero's halo)
      const cx = e.x, cy = e.y - e.h / 2;
      let best = null, bv = 0.3;
      for (const l of LS) {
        if (l.owner || !(l.wall ?? 1) || l.bloom === false) continue;
        const d = Math.hypot(l.x - cx, l.y - cy); if (d >= l.r) continue;
        const v = l.i * falloff(d, l.r); if (v > bv) { bv = v; best = l; }
      }
      const spr = e.spr, I = spr && spr.info;
      // (a light from overhead casts no silhouette: the contact pool is his whole shadow; else it lies low, away
      // from the light, squashed onto the floor line and the foot of the wall, never thrown up the wall)
      const side = best ? clamp((cx - best.x) / (Math.hypot(cx - best.x, cy - best.y) || 1), -1, 1) : 0;
      if (best && I && I.w > 0 && Math.abs(side) >= B.side) {
        const lean = side;
        let sc = this.shCv, sx = this.shCx;
        if (!sc || sc.width < I.w || sc.height < I.h) { sc = this.shCv = makeCanvas(Math.max(I.w, 128), Math.max(I.h, 128)); sx = this.shCx = sc.getContext('2d'); }
        sx.globalCompositeOperation = 'source-over'; sx.clearRect(0, 0, sc.width, sc.height);
        sx.drawImage(spr.cv, I.x0, I.y0, I.w, I.h, 0, 0, I.w, I.h);
        sx.globalCompositeOperation = 'source-in'; sx.fillStyle = this.lighting.toon; sx.fillRect(0, 0, I.w, I.h);
        // feet fixed, squashed to B.squash of his height, its top leaning away from the light and the whole
        // pushed that way (the wall is behind him)
        const ax = Math.round(e.x) - spr.ox + I.x0 - ox, ay = Math.round(e.y) - spr.oy + I.y0 - oy;
        ctx.translate(fx, fy); ctx.transform(1, 0, -lean * B.lean, B.squash, lean * B.shift, 0); ctx.translate(-fx, -fy);
        ctx.globalAlpha = clamp(B.castA * Math.min(1, bv / 1.5), 0, B.castA);
        ctx.drawImage(sc, 0, 0, I.w, I.h, ax, ay, I.w, I.h);
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
      }
      ctx.translate(fx, fy); ctx.scale(1, B.contactH / rx);
      const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      gr.addColorStop(0, `rgba(0,0,0,${B.contactA})`); gr.addColorStop(0.6, `rgba(0,0,0,${B.contactA * 0.45})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
      ctx.restore();
    }
  }

  // The clip of a boss's shadow on the wall: the open (back-wall) cells around him, above his feet.
  wallClip(ctx, L, e, fx, fy, ox, oy) {
    const r = Math.ceil(Math.max(e.w, e.drawH || e.h) * 1.6 / T) + 2, c0 = Math.floor(e.x / T) - r, c1 = Math.floor(e.x / T) + r;
    const r1 = Math.floor((e.y - 1) / T), r0 = r1 - Math.ceil((e.drawH || e.h) * LIGHT.bossShadow.squash / T);   // the foot of the wall only
    ctx.beginPath(); let n = 0;
    for (let y = r0; y <= r1; y++) {
      let x = c0;
      while (x <= c1) {
        if (isDrawnSolid(L.tile(x, y))) { x++; continue; }
        const xs = x; while (x <= c1 && !isDrawnSolid(L.tile(x, y))) x++;
        const top = y * T - oy, bot = Math.min((y + 1) * T - oy, fy);
        if (bot > top) { ctx.rect(xs * T - ox, top, (x - xs) * T, bot - top); n++; }
      }
    }
    if (n) ctx.clip();
    return n > 0;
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
  // the pools and the puddles (render/water.js)
  drawLiquid(ctx, L, color, ox, oy, time) { if (this.waterArt) this.waterArt.draw(ctx, this.terrain, ox, oy, RW, RH, time); }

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

  // weapon smears, thrusts and enemy arcs; the star, cut and capped glow where blows land (render/vfx.js)
  drawSlashes(ctx, fx) { VFX.drawSlashes(ctx, fx); }
  drawImpacts(ctx, fx) { VFX.drawImpacts(ctx, fx); }
}
