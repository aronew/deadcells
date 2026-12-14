// Parallax backdrops, generated per biome: sky gradient, a light source, two silhouette layers
// and drifting fog. Seen through windows indoors and filling the sky outdoors.
import { RNG, mixHex, rgba, hexToRgb } from '../core/util.js';
import { makeCanvas } from './terrain.js';

const STYLE = { undercroft: 'arches', rookery: 'spires', sump: 'pipes', founder: 'forge', foundry: 'forge', reliquary: 'arches', crown: 'spires', lull: 'arches' };

function layerCanvas(w, h, draw) { const c = makeCanvas(w, h); draw(c.getContext('2d'), w, h); return c; }

function spires(x, w, h, rng, col, lit) {
  x.fillStyle = col;
  let px = 0;
  while (px < w) {
    const bw = rng.int(14, 44), bh = rng.int(40, 190);
    x.fillRect(px, h - bh, bw, bh);
    if (rng.chance(0.55)) { x.beginPath(); x.moveTo(px - 2, h - bh); x.lineTo(px + bw / 2, h - bh - rng.int(14, 48)); x.lineTo(px + bw + 2, h - bh); x.closePath(); x.fill(); }
    else for (let k = 0; k < bw; k += 6) x.fillRect(px + k, h - bh - 4, 3, 4);
    if (lit) { x.fillStyle = lit; for (let k = 0; k < 3; k++) if (rng.chance(0.35)) x.fillRect(px + rng.int(3, Math.max(4, bw - 5)), h - bh + rng.int(8, Math.max(9, bh - 20)), 2, 3); x.fillStyle = col; }
    px += bw + rng.int(-4, 26);
  }
}
function arches(x, w, h, rng, col) {
  x.fillStyle = col;
  const span = rng.int(70, 110);
  for (let px = -20; px < w; px += span) {
    const pw = rng.int(10, 18);
    x.fillRect(px, 0, pw, h);
    x.fillRect(px - 4, 0, pw + 8, 10 + rng.int(0, 12));
    x.beginPath(); x.moveTo(px + pw, 0); x.lineTo(px + pw, 70); x.quadraticCurveTo(px + pw + span * 0.5 - pw * 0.5, -30, px + span, 70); x.lineTo(px + span, 0); x.closePath(); x.fill();
    if (rng.chance(0.5)) { const cx = px + span * 0.55, len = rng.int(30, 120); x.fillRect(cx, 0, 1, len); x.fillRect(cx - 3, len, 7, 9); }
  }
  x.fillRect(0, h - 28, w, 28);
}
function pipes(x, w, h, rng, col) {
  x.fillStyle = col;
  for (let k = 0; k < 7; k++) { const py = rng.int(10, h - 40), ph = rng.int(8, 22); x.fillRect(0, py, w, ph); for (let j = 0; j < w; j += rng.int(50, 120)) x.fillRect(j, py - 3, 7, ph + 6); }
  for (let k = 0; k < 9; k++) { const px = rng.int(0, w), pw = rng.int(8, 20); x.fillRect(px, 0, pw, h); }
  x.strokeStyle = col; x.lineWidth = 2;
  for (let k = 0; k < 16; k++) { const px = rng.int(0, w), len = rng.int(20, 110); x.beginPath(); x.moveTo(px, 0); x.quadraticCurveTo(px + rng.int(-14, 14), len * 0.6, px + rng.int(-8, 8), len); x.stroke(); }
}
function forge(x, w, h, rng, col, lit) {
  x.fillStyle = col;
  for (let k = 0; k < 9; k++) { const px = rng.int(0, w), pw = rng.int(16, 40), ph = rng.int(90, 250); x.fillRect(px, h - ph, pw, ph); x.fillRect(px - 3, h - ph, pw + 6, 7); }
  for (let k = 0; k < 6; k++) { const px = rng.int(0, w), len = rng.int(40, 170); x.fillRect(px, 0, 2, len); x.beginPath(); x.arc(px + 1, len + 5, 6, 0, 6.3); x.fill(); }
  x.fillRect(0, h - 40, w, 40);
  if (lit) { x.fillStyle = lit; for (let k = 0; k < 6; k++) x.fillRect(rng.int(0, w), h - rng.int(42, 60), rng.int(10, 30), 3); }
}
const GEN = { spires, arches, pipes, forge };

export class Background {
  constructor(biome, vw, vh) {
    const p = biome.palette; this.pal = p; this.vw = vw; this.vh = vh;
    const rng = new RNG(biome.id.length * 7919 + biome.tier * 31 + 5);
    const style = STYLE[biome.id] || 'arches';
    const W = 960, H = vh + 140;
    const far = mixHex(p.skyBot, p.fog, 0.35), mid = mixHex(p.skyBot, p.stone, 0.62), near = mixHex(p.skyBot, p.stone, 0.86);
    this.sky = layerCanvas(8, vh, (x) => {
      const g = x.createLinearGradient(0, 0, 0, vh);
      g.addColorStop(0, p.skyTop); g.addColorStop(0.72, p.skyBot); g.addColorStop(1, mixHex(p.skyBot, p.fog, 0.6));
      x.fillStyle = g; x.fillRect(0, 0, 8, vh);
    });
    this.orb = biome.outdoor || biome.final ? layerCanvas(220, 220, (x) => {
      const c = biome.final ? '#cfe0ff' : '#ffd9a8';
      const g = x.createRadialGradient(110, 110, 4, 110, 110, 110);
      g.addColorStop(0, rgba(c, 0.95)); g.addColorStop(0.16, rgba(c, 0.85)); g.addColorStop(0.2, rgba(c, 0.25)); g.addColorStop(1, rgba(c, 0));
      x.fillStyle = g; x.fillRect(0, 0, 220, 220);
    }) : null;
    this.stars = layerCanvas(W, vh, (x) => {
      for (let k = 0; k < 110; k++) { x.fillStyle = `rgba(255,255,255,${rng.float(0.1, 0.6)})`; x.fillRect(rng.int(0, W), rng.int(0, vh * 0.7), 1, 1); }
    });
    this.layers = [
      { z: 0.1, zy: 0.05, c: layerCanvas(W, H, (x, w, h) => GEN[style](x, w, h, rng, far, null)) },
      { z: 0.22, zy: 0.1, c: layerCanvas(W, H, (x, w, h) => GEN[style](x, w, h, rng, mid, style === 'spires' || style === 'forge' ? rgba(p.torch, 0.7) : null)) },
      { z: 0.4, zy: 0.18, c: layerCanvas(W, H, (x, w, h) => GEN[style](x, w, h, rng, near, null)) },
    ];
    this.fog = layerCanvas(512, 96, (x) => {
      for (let k = 0; k < 26; k++) {
        const fx = rng.int(0, 512), fy = rng.int(20, 76), r = rng.int(30, 90);
        const g = x.createRadialGradient(fx, fy, 2, fx, fy, r);
        g.addColorStop(0, rgba(p.fog, 0.2)); g.addColorStop(1, rgba(p.fog, 0));
        x.fillStyle = g; x.fillRect(fx - r, 0, r * 2, 96);
        if (fx < r) { x.save(); x.translate(512, 0); x.fillRect(fx - r, 0, r * 2, 96); x.restore(); }
        if (fx > 512 - r) { x.save(); x.translate(-512, 0); x.fillRect(fx - r, 0, r * 2, 96); x.restore(); }
      }
    });
  }

  draw(ctx, camX, camY, t, levelH) {
    const vw = this.vw, vh = this.vh;
    ctx.drawImage(this.sky, 0, 0, vw, vh);
    ctx.drawImage(this.stars, -((camX * 0.02) % 960), 0);
    ctx.drawImage(this.stars, -((camX * 0.02) % 960) + 960, 0);
    if (this.orb) ctx.drawImage(this.orb, vw * 0.66 - camX * 0.015, 20 - camY * 0.01);
    const depth = Math.max(1, levelH - vh);
    for (const L of this.layers) {
      const w = L.c.width;
      let ox = -((camX * L.z) % w); if (ox > 0) ox -= w;
      const oy = Math.round(vh - L.c.height + 60 + (0.5 - camY / depth) * 120 * L.zy * 4);
      for (let x = ox; x < vw; x += w) ctx.drawImage(L.c, Math.round(x), oy);
    }
    for (let k = 0; k < 2; k++) {
      let ox = -((camX * (0.3 + k * 0.25) + t * (9 + k * 7)) % 512); if (ox > 0) ox -= 512;
      for (let x = ox; x < vw; x += 512) ctx.drawImage(this.fog, x, vh - 150 + k * 60, 512, 150);
    }
  }
}
