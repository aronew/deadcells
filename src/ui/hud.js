// Everything drawn over the world at full display resolution: bars, slots, minimap, prompts,
// floating numbers, menus and the title / death / victory screens.
import { clamp, lerp, TAU, easeOut, mixHex } from '../core/util.js';
import { T, isSolidTile, isDrawnSolid, isLadderTile, isOneWayTile } from '../world/tiles.js';
import { RARITY, STATS, RITES } from '../game/items.js';
import { drawItemIcon } from '../game/props.js';
import { itemLines, itemTitle, GAME_TITLE } from '../game/game.js';
import { promptFor } from '../core/input.js';
import { DIFFICULTY } from '../world/world.js';
import { VIEW_W, VIEW_H } from '../render/renderer.js';
import { makeCanvas, art, itemArtKey } from '../render/art.js';
import { drawPixelText, textWidth, FONT_H } from './pixelfont.js';
import { heartChip } from '../render/vfx.js';

// Two faces, used everywhere: Knell, the pixel display face (ui/pixelfont.js), for titles, headings,
// numbers, key caps and every word that floats over a fight; and one sans stack for sentences. The
// stack only names sans faces and ends on the generic sans, so it can never land on a default serif.
const UI_FONT = 'Inter, "Segoe UI", "Helvetica Neue", Helvetica, Arial, "Liberation Sans", "DejaVu Sans", sans-serif';
const INK = '#e8edf4', DIM = '#8f9bb0', GOLD = '#ffd76a', TEAL = '#58d6c9', PANEL = 'rgba(8,11,17,0.9)';
const OUTLINE = '#0b0710';
// legacy text sizes asked for the title kind, as display-face scales (view units per font pixel)
const titleU = (size) => (size >= 24 ? 2 : size >= 16 ? 1.5 : size >= 8.5 ? 1 : 0.5);
// float debris never reaches the screen: anything with three or more decimals is shown whole
const tidy = (str) => String(str).replace(/\d+\.\d{3,}/g, (m) => String(Math.round(Number(m))));
// a colour as a lit-top gradient for the display face
const ramp = (col, lift = 0.45, drop = 0.12) => [mixHex(col, '#ffffff', lift), mixHex(col, '#000000', drop)];

export class Hud {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d'); this.s = 2;
    this.pulses = {}; this.mini = null; this.miniT = 0; this.miniLevel = null; this.hpLag = 1; this.bossLag = 1;
    this.bannerSeen = new WeakMap(); this.hint = null; this.hintUsed = {};
    this.keep = [];       // the HUD's panels this frame, [x, y, w, h] in view units: the red edge is cut away under them
  }
  pulse(k) { this.pulses[k] = 1; }

  // ---- primitives (coordinates in 640x360 view units)
  font(size) { this.ctx.font = `bold ${Math.max(7, Math.round(size * this.s))}px ${UI_FONT}`; }
  // the display face: u view units per font pixel, snapped to whole device pixels so it stays crisp
  px(u) { return Math.max(1, Math.round(u * this.s)); }
  display(str, x, y, u, color = INK, align = 'left', alpha = 1, o = {}) {
    if (alpha <= 0.003) return 0;
    const fill = Array.isArray(color) ? color : ramp(color);
    return drawPixelText(this.ctx, tidy(str), x * this.s, y * this.s, this.px(u), { fill, outline: o.outline ?? OUTLINE, align, alpha, spacing: o.spacing, shadow: o.shadow, rot: o.rot }) / this.s;
  }
  dwidth(str, u, spacing = 1) { return textWidth(str, spacing) * this.px(u) / this.s; }
  text(str, x, y, size, color = INK, align = 'left', kind = 'ui', alpha = 1) {
    if (kind === 'title') return this.display(str, x, y, titleU(size), color, align, alpha);
    const c = this.ctx, S = this.s;
    str = tidy(str);
    this.font(size); c.textAlign = align; c.textBaseline = 'alphabetic';
    c.globalAlpha = alpha * 0.8; c.fillStyle = '#000000'; c.fillText(str, x * S + Math.max(1, S * 0.5), y * S + Math.max(1, S * 0.6));
    c.globalAlpha = alpha; c.fillStyle = color; c.fillText(str, x * S, y * S);
    c.globalAlpha = 1;
  }
  rect(x, y, w, h, color, alpha = 1) { const c = this.ctx, S = this.s; c.globalAlpha = alpha; c.fillStyle = color; c.fillRect(Math.round(x * S), Math.round(y * S), Math.round(w * S), Math.round(h * S)); c.globalAlpha = 1; }
  panel(x, y, w, h, border = '#2c3648', fill = PANEL) {
    const c = this.ctx, S = this.s;
    c.fillStyle = fill; c.fillRect(Math.round(x * S), Math.round(y * S), Math.round(w * S), Math.round(h * S));
    c.strokeStyle = border; c.lineWidth = Math.max(1, Math.round(S * 0.6)); c.strokeRect(Math.round(x * S) + 0.5, Math.round(y * S) + 0.5, Math.round(w * S) - 1, Math.round(h * S) - 1);
  }
  wrap(str, maxW, size) {
    this.font(size);
    const words = String(str).split(' '), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (this.ctx.measureText(t).width > maxW * this.s && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    return lines;
  }
  width(str, size, kind = 'ui') { if (kind === 'title') return this.dwidth(str, titleU(size)); this.font(size); return this.ctx.measureText(tidy(str)).width / this.s; }
  icon(item, x, y, scale = 1) {
    const im = art('icon/' + itemArtKey(item));
    if (im) { const box = 19 * scale, k = box / Math.max(im.width, im.height); this.img(im, x - im.width * k / 2, y - im.height * k / 2, im.width * k, im.height * k); return; }
    const c = this.ctx, S = this.s; c.save(); c.scale(S, S); drawItemIcon(c, item, x, y, scale); c.restore();
  }
  // a painted image (or art key) in view units, smoothed: the HUD canvas is full resolution
  img(im, x, y, w, h, alpha = 1) {
    if (typeof im === 'string') im = art(im);
    if (!im) return false;
    const c = this.ctx, S = this.s;
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.globalAlpha = alpha;
    const x0 = Math.round(x * S), y0 = Math.round(y * S);
    c.drawImage(im, x0, y0, Math.round((x + w) * S) - x0, Math.round((y + h) * S) - y0);
    c.globalAlpha = 1;
    return true;
  }
  // part of an image: source rectangle (sx, sy, sw, sh) into a view rectangle, snapped to device pixels
  part(im, sx, sy, sw, sh, x, y, w, h) {
    if (sw <= 0 || sh <= 0 || w <= 0 || h <= 0) return;
    const S = this.s, x0 = Math.round(x * S), y0 = Math.round(y * S);
    this.ctx.drawImage(im, sx, sy, sw, sh, x0, y0, Math.round((x + w) * S) - x0, Math.round((y + h) * S) - y0);
  }
  // A frame stretched sideways: cuts are source x positions; pieces alternate fixed, stretched,
  // fixed... Fixed pieces and the height scale by k (view units per source pixel).
  hslice(key, x, y, w, k, cuts, alpha = 1) {
    const im = art(key); if (!im) return false;
    const xs = [0, ...cuts, im.width], fixed = xs.slice(1).reduce((a, b, i) => a + (i % 2 ? 0 : (b - xs[i]) * k), 0);
    const stretchSrc = xs.slice(1).reduce((a, b, i) => a + (i % 2 ? b - xs[i] : 0), 0), q = Math.max(0, w - fixed) / Math.max(1, stretchSrc);
    const c = this.ctx; c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.globalAlpha = alpha;
    let dx = x;
    for (let i = 0; i + 1 < xs.length; i++) { const sw = xs[i + 1] - xs[i], dw = sw * (i % 2 ? q : k); this.part(im, xs[i], 0, sw, im.height, dx, y, dw, im.height * k); dx += dw; }
    c.globalAlpha = 1;
    return true;
  }
  // the same, stretched up and down
  vslice(key, x, y, w, h, k, cuts) {
    const im = art(key); if (!im) return false;
    const ys = [0, ...cuts, im.height], fixed = ys.slice(1).reduce((a, b, i) => a + (i % 2 ? 0 : (b - ys[i]) * k), 0);
    const stretchSrc = ys.slice(1).reduce((a, b, i) => a + (i % 2 ? b - ys[i] : 0), 0), q = Math.max(0, h - fixed) / Math.max(1, stretchSrc);
    this.ctx.imageSmoothingEnabled = true;
    let dy = y;
    for (let i = 0; i + 1 < ys.length; i++) { const sh = ys[i + 1] - ys[i], dh = sh * (i % 2 ? q : k); this.part(im, 0, ys[i], im.width, sh, x, dy, w, dh); dy += dh; }
    return true;
  }
  // the ornate panel, nine-sliced: corners of cs view units
  ornate(x, y, w, h, cs = 22, alpha = 1) {
    const im = art('ui/panel'); if (!im) return false;
    const C = 132, W = im.width, H = im.height, c = this.ctx, m = cs * 0.24;   // the art has a soft margin
    x -= m; y -= m; w += m * 2; h += m * 2;
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.globalAlpha = alpha;
    const sx = [0, C, W - C, W], sy = [0, C, H - C, H], dx = [x, x + cs, x + w - cs, x + w], dy = [y, y + cs, y + h - cs, y + h];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) this.part(im, sx[i], sy[j], sx[i + 1] - sx[i], sy[j + 1] - sy[j], dx[i], dy[j], dx[i + 1] - dx[i], dy[j + 1] - dy[j]);
    c.globalAlpha = 1;
    return true;
  }
  framedPanel(x, y, w, h, border, fill, cs) { if (!this.ornate(x, y, w, h, cs || clamp(Math.min(w, h) * 0.2, 10, 24))) this.panel(x, y, w, h, border, fill); }
  // a key cap: the label in the display face on a small dark cap with a lit lower lip
  key(label, x, y, size = 6, alpha = 1) {
    const u = 0.5, lw = this.dwidth(label, u), ch = FONT_H * this.px(u) / this.s, w = Math.max(10, lw + 6), top = y - ch - 2;
    this.rect(x - w / 2, top, w, ch + 4.5, '#0b0f16', 0.92 * alpha); this.rect(x - w / 2, top + ch + 3.5, w, 1, '#3a4a60', alpha);
    this.rect(x - w / 2, top, w, 0.5, '#566782', 0.6 * alpha);
    this.display(label, x, y, u, ['#ffffff', '#c8d2e0'], 'center', alpha);
    return w;
  }

  // ---- frame
  draw(g, dt) {
    const c = this.ctx;
    this.dt = dt;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    for (const k in this.pulses) this.pulses[k] = Math.max(0, this.pulses[k] - dt * 3);
    const playing = g.state === 'play' || g.state === 'dying';
    g.fx.uiScale = this.s; g.fx.uiRects.length = 0;
    this.keep.length = 0;
    // the map takes the whole screen: no HUD under it
    if (g.state !== 'title' && !g.mapOpen) this.worldTexts(g);
    if (playing && !g.mapOpen) {
      this.vitals(g, dt); this.slots(g); this.minimap(g, dt); this.purse(g);
      if (g.boss && !g.boss.dead) this.bossBar(g, dt);
      if (!g.menu) this.prompt(g);
      this.timedClock(g);
      if (g.reading && !g.menu) this.reading(g.reading);
      this.spared(g);
    }
    this.toasts(g);
    if (g.banner && !g.menu && !g.mapOpen) this.banner(g.banner, g);
    if (g.mapOpen) this.fullMap(g);
    if (g.menu) this.menu(g);
    if (g.state === 'title') this.title(g);
    if (g.state === 'dead' || g.state === 'victory') this.summary(g);
    if (g.state === 'dying') this.rect(0, 0, VIEW_W, VIEW_H, '#000000', clamp((g.endT - 0.9) / 1.2, 0, 0.7));
    if (g.transition) { const tr = g.transition, k = tr.t / tr.dur; this.rect(0, 0, VIEW_W, VIEW_H, '#000000', clamp(k < 0.5 ? k * 2.2 : (1 - k) * 2.2, 0, 1)); }
  }

  // Floating combat text (laid out by Fx: lanes, merging, stacking). Numbers pop 1 -> 1.6 -> 1 over
  // about six frames each time their total grows; crits are bigger, orange-yellow, tilted, and hold the
  // peak for four frames. Words pop in from small and sit in their own band. All in the display face
  // with a crisp dark outline, scaled by whole device pixels.
  worldTexts(g) {
    const R = g.renderer, c = this.ctx, S = this.s, pops = this.pops || (this.pops = new WeakMap());
    for (const t of g.fx.texts) {
      if (t.lane === 'chip') continue;          // status chips are pixel art in the world (render/vfx.js)
      // the pop runs on the real clock, so it plays out during hit-stop instead of waiting for it
      let st = pops.get(t);
      if (!st || st.hits !== t.hits) { st = { hits: t.hits, age: 0 }; pops.set(t, st); } else st.age += this.dt || 0;
      const [x, y] = R.toScreen(t.wx, t.wy), age = st.age;
      let k = 1, rot = 0, a = clamp(t.life / 0.22, 0, 1);
      if (t.lane === 'num') {
        const up = 0.034, hold = t.crit ? 0.067 : 0, down = 0.066;
        const pk = age < up ? age / up : age < up + hold ? 1 : Math.max(0, 1 - (age - up - hold) / down);
        // it swells only as far as the room fx left round it (popCap), so a pop never covers a neighbour
        k = Math.min(1 + 0.6 * pk, t.popCap ?? 1.6); rot = t.rot * (0.6 + 0.4 * pk);
      } else {
        k = age < 0.05 ? 0.5 + age / 0.05 * 0.7 : age < 0.11 ? 1.2 - (age - 0.05) / 0.06 * 0.2 : 1;
        a *= clamp(age / 0.03, 0, 1);
      }
      const base = Math.max(1, Math.round(t.u * S)), px = Math.max(1, Math.round(base * k));
      // scale about the middle of the text, not its baseline
      const cy = y * S - FONT_H * base / 2, by = cy + FONT_H * px / 2;
      const col = t.color;
      const fill = t.lane === 'word' ? ramp(col, 0.55, 0.05)
        : t.crit ? ['#fff8b8', '#ff9416']
        : t.channel === 'hurt' ? ['#ffc0b0', '#e8302a']
        : t.channel === 'hit' ? ['#ffffff', '#cdd6e4']
        : ramp(col, 0.4, 0.05);
      const outline = t.crit ? '#2e0c00' : t.channel === 'hurt' ? '#2a0508' : OUTLINE;
      drawPixelText(c, t.str, x * S, by, px, { fill, outline, align: 'center', alpha: a, rot });
    }
  }

  vitals(g, dt) {
    const framed = !!art('ui/hpbar');
    const p = g.player, x = framed ? 42 : 10, y = framed ? 20 : 10, w = clamp(96 + p.maxHp * 0.42, 120, 250), h = 9;
    const frac = clamp(p.hp / p.maxHp, 0, 1);
    this.hpLag = Math.max(frac, lerp(this.hpLag, frac, 1 - Math.exp(-dt * 3)));
    if (!framed) this.rect(x - 2, y - 2, w + 4, h + 4, '#05070b', 0.9);
    this.rect(x, y, w, h, '#1a1216');
    this.rect(x, y, w * clamp(this.hpLag, 0, 1), h, '#7a2a22');
    if (p.rally > 0) this.rect(x + w * frac, y, w * clamp(p.rally / p.maxHp, 0, 1 - frac), h, '#e8c8a0', 0.55 + Math.sin(g.realTime * 10) * 0.15);
    this.rect(x, y, w * frac, h, p.curse > 0 ? '#c83a6a' : '#d8483a');
    this.rect(x, y, w * frac, 2, '#ff8a7a', 0.7);
    if (p.barrier > 0) this.rect(x, y + h - 2, w * clamp(p.barrier / p.maxHp, 0, 1), 2, '#c8d2e0');
    // the frame's slot runs from source x 63 to 565 and y 33 to 52 (at half scale: 9.5 units tall)
    if (framed) this.hslice('ui/hpbar', x - 31.5, y - 16.75, w + 31.5 + 17.5, 0.5, [76, 300, 336, 552]);
    this.keep.push(framed ? [x - 31.5, y - 16.75, w + 49, art('ui/hpbar').height * 0.5] : [x - 2, y - 2, w + 4, h + 4]);
    this.hpOrb = framed ? [x - 11, y + 4] : [x + 6, y + 4];
    this.display(`${Math.max(0, Math.ceil(p.hp))} / ${Math.round(p.maxHp)}`, x + w / 2, y + 7, 0.5, ['#ffffff', '#f0d8d0'], 'center');
    // flasks
    const flaskArt = art('icon/flask'), fx = x + w + (framed ? 24 : 9);
    for (let i = 0; i < p.flaskMax; i++) {
      const fx0 = fx + i * 13, full = i < p.flask;
      if (flaskArt) { this.img(flaskArt, fx0 - 1, y - 4, 11, 14.5, full ? 1 : 0.28); continue; }
      this.rect(fx0, y - 1, 9, 11, '#05070b', 0.9); this.rect(fx0 + 3, y - 3, 3, 3, '#05070b', 0.9);
      this.rect(fx0 + 1, y, 7, 9, full ? TEAL : '#1c2630'); if (full) this.rect(fx0 + 2, y + 1, 2, 3, '#c8fff6');
    }
    this.display(promptFor(g.input, 'heal'), fx + p.flaskMax * 13 + 2, y + 8, 0.5, ['#a8b4c6', '#7a869a']);
    this.keep.push([fx - 2, y - 5, p.flaskMax * 13 + 16, 17]);
    // scrolls read
    let sx = x, sy = framed ? y + 24 : y + 15;
    this.keep.push([x - 4, sy - 4, 86, 12]);
    for (const id of ['fervor', 'cunning', 'resolve']) {
      if (!this.img('icon/scroll_' + id, sx - 2, sy - 2.5, 11, 9)) this.rect(sx, sy, 5, 5, STATS[id].color);
      this.display(String(Math.round(p.stats[id])), sx + 11, sy + 6, 0.5, ['#ffffff', '#c8d2e0']);
      sx += 27;
    }
    if (p.curse > 0) this.display(`CURSED ${p.curse}`, sx + 4, sy + 6, 0.5, '#ff5a8a', 'left', 0.75 + Math.sin(g.realTime * 8) * 0.25);
    let ix = x;
    for (const [on, col, name] of [[p.st.burn > 0, '#ff8a3a', 'BURNING'], [p.st.poison > 0, '#9dff6a', 'POISONED'], [p.st.bleed > 0, '#e0405a', 'BLEEDING']]) if (on) { this.display(name, ix, sy + 16, 0.5, col); ix += this.dwidth(name, 0.5) + 8; }
  }

  slots(g) {
    // with thumbs on the glass the bottom corners are taken: the bar moves to the top centre
    const touch = g.input.touchActive && g.input.lastDevice === 'touch';
    const p = g.player, sz = touch ? 24 : 28, y = touch ? 6 : VIEW_H - 38, x0 = touch ? (art('ui/hpbar') ? 352 : VIEW_W / 2 - (sz * 4 + 23) / 2) : 10;
    const defs = [[p.weapons[0], 'attack'], [p.weapons[1], 'alt'], [p.skills[0], 'skill1'], [p.skills[1], 'skill2']];
    defs.forEach(([it, act], i) => {
      const x = x0 + i * (sz + 5) + (i >= 2 ? 8 : 0);
      const col = it ? RARITY[it.rarity].color : '#2c3648';
      const active = p.atk && p.atk.item === it;
      this.keep.push([x - 3, y - 3, sz + 6, sz + 13]);
      if (art('ui/slot')) {
        this.rect(x + 2, y + 2, sz - 4, sz - 4, '#080b11', 0.85);
        if (it) { const c = this.ctx, S = this.s, gr = c.createRadialGradient((x + sz / 2) * S, (y + sz / 2) * S, 1, (x + sz / 2) * S, (y + sz / 2) * S, sz * 0.62 * S); gr.addColorStop(0, col + '55'); gr.addColorStop(1, col + '00'); c.fillStyle = gr; c.fillRect((x + 2) * S, (y + 2) * S, (sz - 4) * S, (sz - 4) * S); }
        this.img('ui/slot', x - 2, y - 2, sz + 4, sz + 4);
        if (active) this.img('ui/slot', x - 3, y - 3, sz + 6, sz + 6, 0.6);
        if (it && it.rarity > 0) this.rect(x + 4, y + sz - 3.2, sz - 8, 1, col, 0.9);
      } else this.panel(x, y, sz, sz, active ? '#ffffff' : col, 'rgba(8,11,17,0.82)');
      if (it) {
        this.icon(it, x + sz / 2, y + sz / 2 - 1, touch ? 1 : 1.15);
        if (it.ammoMax) {
          const pw = (sz - 4) / it.ammoMax;
          for (let k = 0; k < it.ammoMax; k++) this.rect(x + 2 + k * pw, y + sz - 4, Math.max(1, pw - 1), 2, k < it.ammo ? '#ffe9a8' : '#2c3648');
        }
        if (it.def.kind === 'skill' && it.cd > 0) {
          const k = clamp(it.cd / it.def.cd, 0, 1);
          this.rect(x + 1, y + 1 + (sz - 2) * (1 - k), sz - 2, (sz - 2) * k, '#05070b', 0.78);
          this.display(it.cd < 3 ? it.cd.toFixed(1) : String(Math.ceil(it.cd)), x + sz / 2, y + sz / 2 + 4.5, 1, ['#ffffff', '#c8d2e0'], 'center');
        }
        const lv = it.level + 2 * (it.quality || 0);   // quality upgrades count as two levels
        if (lv > 1) this.display('+' + (lv - 1), x + sz - 2, y + 7.5, 0.5, GOLD, 'right');
      }
      this.key(promptFor(g.input, act), x + sz / 2, y + sz + 7.5, 5.5);
    });
  }

  purse(g) {
    const p = g.player, x = VIEW_W - 10, y = art('ui/mapframe') ? 112 : 92;
    const b = this.pulses.brass || 0, r = this.pulses.res || 0;
    // the counts in the display face; a pickup makes them jump a size for a moment
    const bu = b > 0.5 ? 1.5 : 1, ru = r > 0.5 ? 1.5 : 1;
    this.keep.push([x - 64, y - 13, 66, 30]);
    const brass = String(Math.round(p.brass)), res = String(Math.round(p.resonance));
    const bw = this.dwidth(brass, bu), rw = this.dwidth(res, ru);
    this.display(brass, x, y, bu, ['#fff0b0', '#e0a83a'], 'right');
    if (!this.img('icon/brass', x - bw - 12 - b, y - 8 - b / 2, 9 + b, 9.4 + b)) this.rect(x - bw - 9, y - 6, 5, 5, '#e0a83a');
    this.display(res, x, y + 13, ru, ['#c8fff6', TEAL], 'right');
    if (!this.img('icon/res', x - rw - 10 - r, y + 3.5 - r / 2, 6 + r, 10 + r)) this.rect(x - rw - 9, y + 7, 5, 5, TEAL);
    if (g.meta.resonance > 0) this.text(`banked ${Math.round(g.meta.resonance)}`, x, y + 22, 5, DIM, 'right');
  }

  // [m] a timed door still open somewhere in this level: how long it has left on the run clock
  timedClock(g) {
    const d = (g.timedDoors || []).find((q) => !q.rest && !q.shut && !q.passed);
    if (!d) return;
    const left = Math.max(0, d.minutes * 60 - g.run.time);
    const x = VIEW_W - 10, y = (art('ui/mapframe') ? 112 : 92) + (g.meta.resonance > 0 ? 34 : 27);
    const urgent = left < 30, a = urgent ? 0.6 + Math.sin(g.realTime * 10) * 0.4 : 0.9;
    this.display(`TIMED DOOR ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`, x, y, 0.5, urgent ? '#ff7a5a' : GOLD, 'right', a);
  }

  // a lore stone's lines, until the hero walks off
  reading(r) {
    const a = clamp(r.t * 4, 0, 1) * clamp((14 - r.t) * 2, 0, 1), w = 300;
    const lines = this.wrap(r.text, w - 28, 7);
    const h = 34 + lines.length * 10 + (r.note ? 10 : 0), x = (VIEW_W - w) / 2, y = 104;
    this.rect(x, y, w, h, '#05080c', 0.86 * a);
    this.rect(x, y, w, 1, TEAL, 0.7 * a); this.rect(x, y + h - 1, w, 1, TEAL, 0.4 * a);
    const col = { essential: GOLD, common: '#c8d2e0', rare: '#9af0e0', legendary: '#ffb45e' }[r.rarity] || INK;
    this.text(r.title, VIEW_W / 2, y + 14, 8, col, 'center', 'ui', a);
    lines.forEach((l, i) => this.text(l, VIEW_W / 2, y + 28 + i * 10, 7, INK, 'center', 'ui', a));
    if (r.note) this.text(r.note, VIEW_W / 2, y + h - 6, 5.5, DIM, 'center', 'ui', a);
  }

  buildMini(g) {
    const L = g.level;
    if (!this.mini || this.miniLevel !== L) { this.mini = makeCanvas(L.w, L.h); this.miniLevel = L; }
    const mc = this.mini.getContext('2d'), img = mc.createImageData(L.w, L.h), d = img.data;
    let ex0 = L.w, ey0 = L.h, ex1 = -1, ey1 = -1;
    const pal = g.palette, open = hex(mixHex(pal.wallHi, '#8090a8', 0.35)), plat = hex(mixHex(pal.rim, '#ffffff', 0.2)), edge = hex(pal.rim);
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const i = y * L.w + x;
      if (!L.explored[i]) continue;
      if (x < ex0) ex0 = x; if (x > ex1) ex1 = x; if (y < ey0) ey0 = y; if (y > ey1) ey1 = y;
      const t = L.tiles[i]; let c = null;
      if (isDrawnSolid(t)) { if (!isDrawnSolid(L.tile(x, y - 1)) || !isDrawnSolid(L.tile(x, y + 1)) || !isDrawnSolid(L.tile(x - 1, y)) || !isDrawnSolid(L.tile(x + 1, y))) c = edge; }
      else if (isLadderTile(t) || isOneWayTile(t)) c = plat; else c = open;
      if (!c) continue;
      d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = c === edge ? 235 : c === plat ? 255 : 170;
    }
    mc.putImageData(img, 0, 0);
    this.miniBox = ex1 >= 0 ? [ex0, ey0, ex1 + 1, ey1 + 1] : null;     // the explored cells' bounds
  }
  mapIcons(g, toXY, big) {
    const L = g.level, sz = big ? 3 : 2.5;
    for (const pr of g.props) {
      if (!pr.icon || pr.dead) continue;
      const cx = Math.floor(pr.x / T), cy = Math.floor((pr.y - 4) / T);
      if (!L.explored[cy * L.w + cx]) continue;
      if (pr.icon === 'chest' && pr.opened) continue; if (pr.icon === 'scroll' && pr.used) continue;
      const col = { tele: pr.on ? TEAL : '#4a5a6a', exit: pr.exit && pr.exit.locked ? '#6a6a6a' : GOLD, chest: pr.cursed ? '#ff5a8a' : '#f0a83a', scroll: '#fff0b8', shop: '#ff9a4a', sigil: '#ffffff', npc: TEAL }[pr.icon];
      const [x, y] = toXY(pr.x, pr.y - 12);
      this.rect(x - sz / 2 - 0.6, y - sz / 2 - 0.6, sz + 1.2, sz + 1.2, '#05070b'); this.rect(x - sz / 2, y - sz / 2, sz, sz, col);
      if (pr.icon === 'exit') this.rect(x - sz / 2, y - sz / 2 - 2, sz, 1.4, col);
    }
  }
  minimap(g, dt) {
    const L = g.level, p = g.player, c = this.ctx, S = this.s;
    this.miniT -= dt;
    if (this.miniT <= 0 || this.miniLevel !== L) { this.buildMini(g); this.miniT = 0.3; }
    const framed = !!art('ui/mapframe');
    const w = 112, h = 70, x = VIEW_W - w - 10, y = framed ? 19 : 10, z = 2.2;
    if (framed) this.rect(x, y, w, h, '#06080d', 0.72); else this.panel(x - 1, y - 1, w + 2, h + 2, '#2c3648', 'rgba(6,8,13,0.72)');
    const cx = p.x / T, cy = (p.y - 16) / T;
    c.save(); c.beginPath(); c.rect(x * S, y * S, w * S, h * S); c.clip();
    c.imageSmoothingEnabled = false;
    c.drawImage(this.mini, (x + w / 2 - cx * z) * S, (y + h / 2 - cy * z) * S, L.w * z * S, L.h * z * S);
    this.mapIcons(g, (wx, wy) => [x + w / 2 + (wx / T - cx) * z, y + h / 2 + (wy / T - cy) * z], false);
    c.restore();
    this.rect(x + w / 2 - 1.5, y + h / 2 - 1.5, 3, 3, '#ffffff', 0.6 + Math.sin(g.realTime * 8) * 0.4);
    // the frame's window is source x 25..465, y 55..448
    if (framed) { const k = w / 440; this.vslice('ui/mapframe', x - 25 * k, y - 55 * k, 480 * k, h + (55 + 33) * k, k, [80, 430]); this.keep.push([x - 25 * k, y - 55 * k, 480 * k, h + 88 * k]); }
    else this.keep.push([x - 1, y - 1, w + 2, h + 2]);
    this.display(promptFor(g.input, 'map'), x + 4, y + h - 3.5, 0.5, ['#a8b4c6', '#7a869a']);
  }

  bossBar(g, dt) {
    const framed = !!art('ui/bossbar'), bh = framed ? 9 : 6;
    const b = g.boss, w = 300, x = (VIEW_W - w) / 2, y = VIEW_H - (framed ? 30 : 26), frac = clamp(b.hp / b.maxHp, 0, 1);
    this.keep.push([x - 24, y - 38, w + 48, 46]);
    this.bossLag = Math.max(frac, lerp(this.bossLag, frac, 1 - Math.exp(-dt * 2.5)));
    // the name sits on the bar only once the title card has gone, fading in after it
    const q = g.banner ? this.bannerAge(g.banner, g) : null;
    const la = q && q.isCard ? clamp((q.age - q.life) / 0.35, 0, 1) : 1;
    if (la > 0) this.display(b.def.name, VIEW_W / 2, framed ? y - 27 : y - 5, 1, ['#f8eedc', '#c8a878'], 'center', la, { spacing: 2 });
    if (!framed) this.rect(x - 2, y - 2, w + 4, 10, '#05070b', 0.92);
    this.rect(x, y, w, bh, '#1a1216'); this.rect(x, y, w * this.bossLag, bh, '#f0e2b8'); this.rect(x, y, w * frac, bh, b.enraged ? '#ff7a2a' : '#c8402e'); this.rect(x, y, w * frac, 1.5, '#ff9a8a', 0.7);
    const marks = b.type === 'founder' ? [0.55] : [0.66, 0.33];
    for (const m of marks) this.rect(x + w * m - 0.5, y - 1, 1, bh + 2, '#05070b');
    const pz = clamp(b.poise / b.def.poise, 0, 1);
    if (!b.stun && pz > 0.02) this.rect(x, y + bh - 1.5, w * pz, 1.5, GOLD, 0.9);
    // the frame's slot is source x 59..782, y 73..112; it is drawn so the slot wraps the bar
    if (framed) { const k = (bh + 4) / 39; this.hslice('ui/bossbar', x - 59 * k, y - 2 - 73 * k, w + (59 + 58) * k, k, [72, 345, 495, 768]); }
    if (b.stun > 0) this.display('STAGGERED', VIEW_W / 2, y + (framed ? 24 : 16), 0.5, GOLD, 'center', 0.75 + Math.sin(g.realTime * 10) * 0.25);
  }

  // What can be used here. In a quiet room: an item's full card, or a key-and-label chip. While an aggroed
  // enemy is within 160 px of the hero only the one-line chip shows. Either way its bottom sits at least
  // 48 px above the thing, and it never covers the hero (it goes over his head, or to his far side).
  prompt(g) {
    const pr = g.nearProp;
    if (!pr) return;
    const p = g.player, R = g.renderer;
    const fight = g.enemies.some((e) => !e.dead && e.aggro && Math.hypot(e.x - p.x, e.y - p.y) < 160);
    const [ix, iy] = R.toScreen(pr.x, pr.y - pr.h), [hx, hy] = R.toScreen(p.x, p.y);
    const hero = [hx - 13, hy - p.h - 12, 26, p.h + 14];
    const label = g.nearLabel, kw = promptFor(g.input, 'interact');
    const place = (w, h) => {
      let x = clamp(ix - w / 2, 4, VIEW_W - w - 4), y = Math.max(4, iy - 48 - h);
      const over = (x0, y0) => x0 < hero[0] + hero[2] && x0 + w > hero[0] && y0 < hero[1] + hero[3] && y0 + h > hero[1];
      if (over(x, y)) {
        const ya = hero[1] - 6 - h;
        if (ya >= 4) y = Math.min(y, ya);
        else x = ix >= hx ? clamp(hero[0] + hero[2] + 6, 4, VIEW_W - w - 4) : clamp(hero[0] - 6 - w, 4, VIEW_W - w - 4);
      }
      // the numbers of the fight keep clear of it (fx.layoutTexts), in world units
      const ox = R.ox + R.fracX, oy = R.oy + R.fracY;
      g.fx.uiRects.push({ x0: x + ox - 1, y0: y + oy - 1, x1: x + w + ox + 1, y1: y + h + oy + 1 });
      return [x, y];
    };
    if (pr.type === 'item' && !fight) {
      const it = pr.item, lines = itemLines(it, g.player), title = itemTitle(it);
      let w = this.width(title, 8); for (const l of lines) w = Math.max(w, this.width(l, 6));
      w = Math.min(230, w + 14);
      const all = []; for (const l of lines) all.push(...this.wrap(l, w - 12, 6));
      const h = 20 + all.length * 8 + 12, [x, y] = place(w, h);
      this.framedPanel(x, y, w, h, RARITY[it.rarity].color, PANEL, 12);
      this.rect(x + 7, y + 15, w - 14, 0.7, RARITY[it.rarity].color, 0.6);
      this.text(title, x + 7, y + 12, 8, RARITY[it.rarity].color);
      all.forEach((l, i) => this.text(l, x + 7, y + 23 + i * 8, 6, l.startsWith('+') ? '#bfe8ff' : i === 0 ? INK : DIM));
      const ky = y + h - 5; const kwid = this.key(kw, x + 13, ky, 5.5); this.text(label, x + 13 + kwid / 2 + 4, ky, 6, pr.price && g.player.brass < pr.price ? '#ff7a6a' : INK);
      return;
    }
    // the chip: the key and the label on one line (an item for sale keeps its price colour)
    const col = pr.type === 'item' ? (pr.price && p.brass < pr.price ? '#ff7a6a' : RARITY[pr.item.rarity].color) : INK;
    const w = this.width(label, 6.5) + this.width(kw, 6) + 22, h = 14, [x, y] = place(w, h);
    this.rect(x, y, w, h, '#05070b', 0.82);
    if (pr.type === 'item') this.rect(x, y + h - 1, w, 1, RARITY[pr.item.rarity].color, 0.7);
    const kwid = this.key(kw, x + 4 + (this.width(kw, 6) + 6) / 2, y + 9, 6);
    this.text(label, x + 8 + kwid, y + 9, 6.5, col);
  }

  // A blow survived by the mercy rule: the edges of the view beat hard (render/vfx.js drawEdges, under the
  // HUD) and a heart chip throbs on the health bar's orb for as long. The low-life heartbeat is in the edges too.
  spared(g) {
    const age = g.fx.sparedAge;
    if (!(age >= 0 && age < 1.6)) return;
    const [ox, oy] = this.hpOrb || [31, 24], beat = (age * 2) % 1;
    const u = beat < 0.1 ? 1.5 : 1, px = this.px(u), W = 11 * px, S = this.s, c = this.ctx;
    c.imageSmoothingEnabled = false; c.globalAlpha = clamp((1.6 - age) / 0.3, 0, 1);
    c.drawImage(heartChip(), Math.round(ox * S - W / 2), Math.round(oy * S - W / 2), W, W);
    c.globalAlpha = 1;
  }

  toasts(g) {
    this.trackHint(g);
    g.toasts.forEach((t, i) => {
      const a = clamp(Math.min(t.t, t.max - t.t) * 3, 0, 1), y = VIEW_H - 62 - (g.toasts.length - 1 - i) * 16;
      if (t.controls) { this.controlsHint(g, t, y, a); return; }
      const w = this.width(t.text, 7) + 18;
      this.rect((VIEW_W - w) / 2, y - 9.5, w, 14, '#05070b', 0.74 * a);
      this.rect((VIEW_W - w) / 2 + 3, y - 9.5, w - 6, 0.6, GOLD, 0.35 * a);
      this.text(t.text, VIEW_W / 2, y, 7, INK, 'center', 'ui', a);
    });
  }

  // The first-runs control hint: one key cap per action. Each action drops out of the row once the hero
  // has done it. The whole strip goes once all of them have been done, or 20 s after the last action done
  // for the first time (45 s at most), and it ducks out of the way while a fight is on. Taking things is
  // not in it: the key shows on the prompt of whatever can be taken.
  hintActions(g) {
    const P = (a) => promptFor(g.input, a);
    return [['move', [P('left'), P('right')], 'move'], ['jump', [P('jump')], 'jump'], ['roll', [P('roll')], 'roll'], ['attack', [P('attack')], 'strike']];
  }
  trackHint(g) {
    const t = g.toasts.find((q) => q.controls);
    if (!t) { this.hint = null; return; }
    if (this.hint !== t) { this.hint = t; this.hintUsed = {}; this.hintFade = {}; this.hintBorn = g.realTime; this.hintLast = null; this.hintDuck = 0; }
    if (g.state !== 'play' || g.menu || g.mapOpen) return;
    const H = g.input.held, p = g.player, u = this.hintUsed;
    const use = (id, on) => { if (on && !u[id]) { u[id] = true; this.hintLast = g.realTime; } };
    use('move', H.left || H.right); use('jump', H.jump); use('roll', H.roll || p.state === 'roll'); use('attack', H.attack || !!p.atk);
    const done = u.move && u.jump && u.roll && u.attack;
    const stale = this.hintLast !== null && g.realTime - this.hintLast > 20;
    if (done || stale || g.realTime - this.hintBorn > 45) t.t = Math.min(t.t, 0.5);
    else t.t = Math.max(t.t, 1);
    const fight = g.enemies.some((e) => !e.dead && e.aggro && Math.hypot(e.x - p.x, e.y - p.y) < 160);
    this.hintDuck = clamp(this.hintDuck + (fight ? 1 : -1) * (this.dt || 1 / 60) * 5, 0, 1);
  }
  controlsHint(g, t, y, a) {
    a *= 1 - (this.hintDuck || 0);
    if (a <= 0.01) return;
    const items = this.hintActions(g), f = this.hintFade, gap = 9, dt = this.dt || 1 / 60;
    // each item's share of the row eases away once used
    for (const [id] of items) f[id] = this.hintUsed[id] ? Math.max(0, (f[id] ?? 1) - dt * 4) : 1;
    const parts = items.map(([id, keys, label]) => {
      const kw = keys.reduce((s, k) => s + Math.max(10, this.dwidth(k, 0.5) + 6) + 2, -2), lw = this.width(label, 6.5);
      return { id, keys, label, kw, w: (kw + 4 + lw) * easeOut(f[id]), k: f[id] };
    }).filter((q) => q.k > 0.01);
    if (!parts.length) return;
    const total = parts.reduce((s, q) => s + q.w, 0) + gap * (parts.length - 1) + 16;
    this.rect((VIEW_W - total) / 2, y - 10.5, total, 15, '#05070b', 0.74 * a);
    this.rect((VIEW_W - total) / 2 + 3, y - 10.5, total - 6, 0.6, GOLD, 0.35 * a);
    let x = (VIEW_W - total) / 2 + 8;
    for (const q of parts) {
      const qa = a * q.k * q.k;
      let kx = x;
      for (const k of q.keys) { const kw = Math.max(10, this.dwidth(k, 0.5) + 6); this.key(k, kx + kw / 2, y, 5.5, qa); kx += kw + 2; }
      this.text(q.label, x + q.kw + 4, y, 6.5, INK, 'left', 'ui', qa);
      x += q.w + gap;
    }
  }

  // How long a banner has been up and how long it stays. A boss's title card stays 2.5 s, then
  // the name lives only on the boss bar.
  bannerAge(b, g) {
    let t0 = this.bannerSeen.get(b); if (t0 === undefined) { t0 = b.t; this.bannerSeen.set(b, t0); }
    const isCard = !!(b.boss && g.boss && !g.boss.dead && b.title === g.boss.def.name);
    return { age: t0 - b.t, life: isCard ? Math.min(t0, 2.5) : t0, isCard };
  }
  banner(b, g) {
    const { age, life, isCard } = this.bannerAge(b, g);
    if (age >= life) return;
    const a = clamp(age / 0.25, 0, 1) * clamp((life - age) / 0.45, 0, 1), y = isCard ? 92 : 84;
    const u = isCard ? 2 : 1.5, sp = isCard ? 2 : 1;
    // the title settles from a little larger as it fades in
    const tw = this.dwidth(b.title, u, sp), w = Math.max(tw, this.width(b.sub || '', 7.5)) + 80;
    const c = this.ctx, S = this.s, gr = c.createLinearGradient((VIEW_W - w) / 2 * S, 0, (VIEW_W + w) / 2 * S, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.22, `rgba(0,0,0,${0.62 * a})`); gr.addColorStop(0.78, `rgba(0,0,0,${0.62 * a})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    const th = FONT_H * this.px(u) / S;
    c.fillStyle = gr; c.fillRect((VIEW_W - w) / 2 * S, (y - th - 12) * S, w * S, (th + 34) * S);
    const fill = b.boss ? ['#ffd8c0', '#d8402e'] : ['#fff6dc', '#d8a850'];
    this.display(b.title, VIEW_W / 2, y, u, fill, 'center', a, { spacing: sp });
    // a rule under it that draws outward from the middle
    const rw = (tw * 0.5 + 10) * easeOut(clamp(age / 0.5, 0, 1)), col = b.boss ? '#ff7a5a' : GOLD;
    this.rect(VIEW_W / 2 - rw, y + 5, rw * 2, 0.8, col, a * 0.85);
    this.rect(VIEW_W / 2 - 2, y + 4, 4, 2.8, col, a);
    if (b.sub) this.text(b.sub, VIEW_W / 2, y + 17, 7.5, '#c8d2e0', 'center', 'ui', a);
  }

  // The map takes the whole screen (no HUD under it): the explored rooms fitted into a framed area with a
  // 15% margin at a whole number of device pixels per cell, the level's name in the display face over it.
  fullMap(g) {
    const L = g.level, p = g.player, c = this.ctx, S = this.s, tp = g.teleport;
    this.buildMini(g);
    this.rect(0, 0, VIEW_W, VIEW_H, '#04060a', 0.9);
    const side = 150, ax = 22, ay = 50, mw = VIEW_W - side - 50, mh = VIEW_H - ay - 30;
    this.framedPanel(ax - 8, ay - 8, mw + 16, mh + 16, '#2c3648', PANEL, 18);
    const bb = this.miniBox || [0, 0, L.w, L.h], bw = bb[2] - bb[0], bh = bb[3] - bb[1];
    const zd = Math.max(1, Math.floor(Math.min(mw * S / (bw * 1.3), mh * S / (bh * 1.3)))), z = zd / S;
    const ox = Math.round((ax + mw / 2 - (bb[0] + bw / 2) * z) * S) / S, oy = Math.round((ay + mh / 2 - (bb[1] + bh / 2) * z) * S) / S;
    const tw = this.display(g.biome.name, ax - 2, 34, 2, ['#fff6dc', '#f0c878', '#c8903a'], 'left', 1, { spacing: 2 });
    this.rect(ax - 2, 39, tw, 1, GOLD, 0.6); this.rect(ax - 2, 39, 6, 1, '#fff6dc', 0.9);
    this.text(tp ? `Choose a waystone  ·  ${promptFor(g.input, 'left')}/${promptFor(g.input, 'right')} select  ·  ${promptFor(g.input, 'confirm')} travel  ·  ${promptFor(g.input, 'cancel')} close` : `${promptFor(g.input, 'map')} / ${promptFor(g.input, 'cancel')} close`, ax - 2, VIEW_H - 9, 6, DIM);
    c.save(); c.beginPath(); c.rect(Math.round(ax * S), Math.round(ay * S), Math.round(mw * S), Math.round(mh * S)); c.clip();
    c.imageSmoothingEnabled = false;
    c.drawImage(this.mini, Math.round(ox * S), Math.round(oy * S), L.w * zd, L.h * zd);
    const toXY = (wx, wy) => [ox + wx / T * z, oy + wy / T * z];
    this.mapIcons(g, toXY, true);
    const [px, py] = toXY(p.x, p.y - 16);
    this.rect(px - 2, py - 2, 4, 4, '#ffffff', 0.6 + Math.sin(g.realTime * 8) * 0.4);
    if (tp) {
      const d = tp.list[tp.sel], [tx, ty] = toXY(d.x, d.y - 12), r = 6 + Math.sin(g.realTime * 6) * 1.5;
      c.strokeStyle = TEAL; c.lineWidth = Math.max(1, S); c.strokeRect((tx - r) * S, (ty - r) * S, r * 2 * S, r * 2 * S);
    }
    c.restore();
    // the sexton's ledger
    const x = VIEW_W - side - 6; let y = 24;
    this.framedPanel(x - 6, 10, side + 2, VIEW_H - 30, '#2c3648', PANEL, 18);
    this.display('LEDGER', x, y, 0.5, GOLD, 'left', 1, { spacing: 2 }); y += 12;
    for (const id of ['fervor', 'cunning', 'resolve']) { if (!this.img('icon/scroll_' + id, x - 2, y - 7, 10, 8)) this.rect(x, y - 5, 5, 5, STATS[id].color); this.text(`${STATS[id].name}  ${p.stats[id]}`, x + 11, y, 6.5, INK); y += 9; }
    y += 4; this.display('RITES', x, y, 0.5, GOLD, 'left', 1, { spacing: 2 }); y += 10;
    if (!p.perks.size) { this.text('None yet.', x, y, 6, DIM); y += 9; }
    for (const id of p.perks) { const ic = this.img('icon/' + id, x - 1, y - 7, 9, 9); this.text(RITES[id].name, x + (ic ? 11 : 0), y, 6.5, '#d8c0ff'); y += 8; for (const l of this.wrap(RITES[id].text, side - 12, 5.5)) { this.text(l, x, y, 5.5, DIM); y += 7; } y += 2; }
    y += 4; this.display('SIGILS', x, y, 0.5, GOLD, 'left', 1, { spacing: 2 }); y += 10;
    this.text('Rootcall', x, y, 6.5, g.meta.sigils.rootcall ? TEAL : '#4a5464'); y += 9; this.text('Breaker', x, y, 6.5, g.meta.sigils.breaker ? TEAL : '#4a5464'); y += 13;
    this.display('LEGEND', x, y, 0.5, GOLD, 'left', 1, { spacing: 2 }); y += 10;
    for (const [col, name] of [[TEAL, 'Waystone'], [GOLD, 'Way out'], ['#f0a83a', 'Chest'], ['#fff0b8', 'Scroll'], ['#ff9a4a', 'For sale']]) { this.rect(x, y - 4.5, 4, 4, col); this.text(name, x + 8, y, 6, DIM); y += 8; }
  }

  menu(g) {
    const m = g.menu, n = m.options.length;
    this.rect(0, 0, VIEW_W, VIEW_H, '#04060a', 0.72 * clamp(m.t * 6, 0, 1));
    const hint = `${promptFor(g.input, 'confirm')} choose${m.cancellable ? '  ·  ' + promptFor(g.input, 'cancel') + ' back' : ''}`;
    if (m.kind === 'cards') {
      const cw = 168, ch = 150, gap = 14, total = n * cw + (n - 1) * gap, x0 = (VIEW_W - total) / 2, y0 = 112;
      this.display(m.title, VIEW_W / 2, 70, 1.5, ['#fff6dc', '#d8a850'], 'center', 1, { spacing: 2 });
      if (m.sub) this.text(m.sub, VIEW_W / 2, 88, 7.5, DIM, 'center');
      m.options.forEach((o, i) => {
        const sel = i === m.sel, x = x0 + i * (cw + gap), y = y0 - (sel ? 6 : 0);
        const ornate = !!art('ui/panel');
        if (ornate) {
          if (sel) { const c = this.ctx, S = this.s; c.save(); c.shadowColor = o.color || GOLD; c.shadowBlur = 14 * S; this.rect(x + 6, y + 6, cw - 12, ch - 12, o.color || GOLD, 0.5); c.restore(); }
          this.ornate(x, y, cw, ch, 20, sel ? 1 : 0.86);
          if (sel) this.rect(x + 22, y + 9, cw - 44, 1.2, o.color || GOLD, 0.9);
        } else {
          this.panel(x, y, cw, ch, sel ? (o.color || GOLD) : '#2c3648', sel ? 'rgba(16,21,31,0.97)' : PANEL);
          if (sel) this.rect(x, y, cw, 3, o.color || GOLD);
        }
        const pic = o.icon && art(o.icon);
        if (pic) { const k = 26 / Math.max(pic.width, pic.height); this.img(pic, x + cw / 2 - pic.width * k / 2, y + 12, pic.width * k, pic.height * k, sel ? 1 : 0.75); }
        const ly = pic ? 52 : 26;
        this.display(o.label, x + cw / 2, y + ly, 1, o.color || INK, 'center', sel ? 1 : 0.85);
        let ty = y + ly + 20;
        for (const dl of o.desc || []) { for (const l of this.wrap(dl, cw - 22, 6.5)) { this.text(l, x + cw / 2, ty, 6.5, sel ? INK : DIM, 'center'); ty += 9.5; } ty += 4; }
      });
      this.text(`${promptFor(g.input, 'left')}/${promptFor(g.input, 'right')} select  ·  ${hint}`, VIEW_W / 2, VIEW_H - 40, 6.5, DIM, 'center');
      return;
    }
    const w = 330, x = (VIEW_W - w) / 2, rowsMax = m.newItem ? 3 : 6;
    const first = clamp(m.sel - Math.floor(rowsMax / 2), 0, Math.max(0, n - rowsMax)), shown = m.options.slice(first, first + rowsMax);
    const rows = shown.map((o) => { const d = o.item ? itemLines(o.item, g.player) : (o.desc || []); const lines = []; for (const dl of d) lines.push(...this.wrap(dl, w - 86, 6)); return { o, lines, h: 18 + lines.length * 8 }; });
    let newLines = [];
    if (m.newItem) for (const dl of itemLines(m.newItem, g.player)) newLines.push(...this.wrap(dl, w - 60, 6));
    const headH = 30 + (m.sub ? 12 : 0) + (m.newItem ? 26 + newLines.length * 8 : 0);
    const h = headH + rows.reduce((a, r) => a + r.h + 3, 0) + 20, y = Math.max(8, (VIEW_H - h) / 2);
    if (m.kind === 'pause' && art('ui/logo')) { const lw = 210, lh = lw * art('ui/logo').height / art('ui/logo').width; this.img('ui/logo', (VIEW_W - lw) / 2, Math.max(2, y - lh - 4), lw, lh, clamp(m.t * 6, 0, 1)); }
    this.framedPanel(x, y, w, h, '#3a4a60', PANEL, 24);
    this.display(m.title, x + w / 2, y + 21, 1, ['#fff6dc', '#d8a850'], 'center', 1, { spacing: 2 });
    let ty = y + 30;
    if (m.sub) { this.text(m.sub, x + w / 2, ty + 3, 6.5, DIM, 'center'); ty += 12; }
    if (m.newItem) {
      const it = m.newItem, col = RARITY[it.rarity].color;
      this.rect(x + 10, ty, w - 20, 22 + newLines.length * 8, '#101622'); this.rect(x + 10, ty, 2, 22 + newLines.length * 8, col);
      this.icon(it, x + 28, ty + 15, 1.3);
      this.text(itemTitle(it), x + 48, ty + 12, 8.5, col);
      newLines.forEach((l, i) => this.text(l, x + 48, ty + 22 + i * 8, 6, l.startsWith('+') ? '#bfe8ff' : i === 0 ? INK : DIM));
      ty += 26 + newLines.length * 8;
    }
    if (first > 0) this.text('▲', x + w - 14, ty + 4, 6, DIM, 'center');
    rows.forEach((r, i) => {
      const o = r.o, sel = first + i === m.sel, col = o.item ? RARITY[o.item.rarity].color : (o.color || INK);
      this.rect(x + 12, ty, w - 24, r.h, sel ? '#1c2536' : '#0c1018', sel ? 0.95 : 0.7); if (sel) this.rect(x + 12, ty, 2, r.h, GOLD);
      let lx = x + 18;
      if (o.item) { this.icon(o.item, x + 28, ty + r.h / 2, 1.1); lx = x + 48; }
      else if (o.icon && art(o.icon)) { const pic = art(o.icon), k = 18 / Math.max(pic.width, pic.height); this.img(pic, x + 28 - pic.width * k / 2, ty + r.h / 2 - pic.height * k / 2, pic.width * k, pic.height * k, o.disabled ? 0.4 : 1); lx = x + 48; }
      this.text(o.item ? `${o.label}   ${itemTitle(o.item)}` : o.label, lx, ty + 12, 7.5, o.disabled ? '#5a6474' : sel ? '#ffffff' : col);
      r.lines.forEach((l, k) => this.text(l, lx, ty + 21 + k * 8, 6, o.disabled ? '#4a5464' : l.startsWith('+') ? '#9fc8e0' : DIM));
      if (o.tag) this.text(o.tag, x + w - 16, ty + 12, 7.5, o.disabled ? '#8a4a4a' : m.kind === 'tuner' ? TEAL : '#f0c860', 'right');
      ty += r.h + 3;
    });
    if (first + rowsMax < n) this.text('▼', x + w - 14, ty + 2, 6, DIM, 'center');
    this.text(hint, x + w / 2, y + h - 7, 6, DIM, 'center');
  }

  title(g) {
    const t = g.realTime, c = this.ctx, S = this.s;
    const key = art('ui/keyart'), logo = art('ui/logo');
    if (key) {            // the key art, drifting slowly, darkened where the text sits
      const z = 1.06 + Math.sin(t * 0.05) * 0.02, kw = VIEW_W * z, kh = kw * key.height / key.width;
      this.img(key, (VIEW_W - kw) / 2 + Math.sin(t * 0.07) * 10, (VIEW_H - kh) / 2 + Math.cos(t * 0.06) * 5, kw, kh);
    }
    const gr = c.createLinearGradient(0, 0, 0, VIEW_H * S);
    if (key) { gr.addColorStop(0, 'rgba(3,5,9,0.55)'); gr.addColorStop(0.32, 'rgba(3,5,9,0.05)'); gr.addColorStop(0.55, 'rgba(3,5,9,0.35)'); gr.addColorStop(1, 'rgba(3,5,9,0.92)'); }
    else { gr.addColorStop(0, 'rgba(3,5,9,0.9)'); gr.addColorStop(0.5, 'rgba(3,5,9,0.45)'); gr.addColorStop(1, 'rgba(3,5,9,0.85)'); }
    c.fillStyle = gr; c.fillRect(0, 0, VIEW_W * S, VIEW_H * S);
    if (logo) {
      const lw = 290, lh = lw * logo.height / logo.width, ly = 8 + Math.sin(t * 0.8) * 1.2;
      c.save(); c.shadowColor = 'rgba(88,214,201,0.35)'; c.shadowBlur = (14 + Math.sin(t * 1.3) * 4) * S; this.img(logo, (VIEW_W - lw) / 2, ly, lw, lh); c.restore();
    } else this.titleText();
    this.titleBody(g, t);
  }
  titleText() { this.display(GAME_TITLE, VIEW_W / 2, 116, 4.5, ['#fff6dc', '#b07a38'], 'center', 1, { spacing: 2 }); }
  titleBody(g, t) {
    this.rect(VIEW_W / 2 - 110, 128, 220, 0.8, GOLD, 0.7);
    this.text('A drowned citadel. A bell that will not stop. Die, and it all moves.', VIEW_W / 2, 143, 7.5, '#c8d2e0', 'center');
    this.text(g.input.lastDevice === 'touch' ? 'Tap to rise' : g.input.lastDevice === 'pad' ? `Press  ${promptFor(g.input, 'confirm')}  to rise` : 'Press  SPACE  or click to rise', VIEW_W / 2, 196, 10, '#ffffff', 'center', 'ui', 0.55 + Math.sin(t * 3) * 0.45);
    const st = g.meta.stats, top = g.meta.maxDifficulty || 0;
    if (top > 0) {
      // [m] difficulty steps open one at a time, by beating the final boss on the step before
      const d = Math.min(g.meta.difficulty || 0, top);
      this.text(`${d > 0 ? '\u2039  ' : '    '}${DIFFICULTY.names[d]}${d < top ? '  \u203a' : '    '}`, VIEW_W / 2, 166, 9, d ? '#e0a860' : GOLD, 'center', 'ui');
      this.text(d ? 'More elites and loot, a drier fountain, new roads' : 'Left / right to choose a toll', VIEW_W / 2, 178, 6, DIM, 'center');
    }
    if (st.runs > 0) this.text(`Lives spent ${st.runs}   ·   Bells silenced ${st.wins}   ·   Resonance banked ${g.meta.resonance}   ·   Sigils ${(g.meta.sigils.rootcall ? 1 : 0) + (g.meta.sigils.breaker ? 1 : 0)}/2`, VIEW_W / 2, 214, 6.5, DIM, 'center');
    const rows = g.input.lastDevice === 'pad'
      ? [['Stick', 'Move / climb'], ['A', 'Jump'], ['B', 'Roll'], ['X / Y', 'Weapons'], ['LT / RT', 'Skills'], ['LB', 'Heal'], ['RB', 'Interact'], ['Back', 'Map']]
      : g.input.lastDevice === 'touch'
      ? [['Pad', 'Move / climb / look'], ['JUMP', 'Jump (twice in the air)'], ['ROLL', 'Roll through attacks'], ['ATK  ALT', 'Weapons (hold a shield to block)'], ['S1  S2', 'Skills'], ['HEAL', 'Heal'], ['USE', 'Interact'], ['MAP', 'Map']]
      : [['A D / arrows', 'Move'], ['W S', 'Climb / look / drop'], ['Space', 'Jump (twice in the air)'], ['Shift', 'Roll through attacks'], ['J  K', 'Weapons (hold a shield to block)'], ['Q  R', 'Skills'], ['F', 'Heal'], ['E', 'Interact'], ['Tab', 'Map']];
    const col = Math.ceil(rows.length / 2), bx = VIEW_W / 2 - 190, by = 246;
    if (!this.ornate(bx - 14, by - 16, 408, col * 11 + 26, 16, 0.92)) this.panel(bx - 10, by - 14, 400, col * 11 + 22, '#2c3648', 'rgba(6,8,13,0.7)');
    rows.forEach(([k, v], i) => { const cx = bx + (i >= col ? 200 : 0), cy = by + (i % col) * 11; this.text(k, cx, cy, 6.5, GOLD); this.text(v, cx + 62, cy, 6.5, INK); });
    const dev = g.input.lastDevice, dj = dev === 'touch' ? 'Pad down + JUMP' : dev === 'pad' ? 'Down + A' : 'S + Space';
    const pl = dev === 'touch' ? 'pad down + ATK' : dev === 'pad' ? 'down + X' : 'S + J';
    this.text(`${dj} drops through platforms  ·  ${pl} (or down twice) in the air plunges`, VIEW_W / 2, by + col * 11 + 2, 6, DIM, 'center');
  }

  summary(g) {
    const s = g.summary; if (!s) return;
    const a = clamp(g.endT * 1.5, 0, 1);
    this.rect(0, 0, VIEW_W, VIEW_H, s.win ? '#06090f' : '#0a0406', 0.8 * a + (g.state === 'dead' ? 0.1 : 0));
    if (s.win && art('ui/keyart')) { const key = art('ui/keyart'), kh = VIEW_W * key.height / key.width; this.img(key, 0, (VIEW_H - kh) / 2, VIEW_W, kh, a * 0.35); }
    const ph = 128 + s.lines.length * 15 + 16 + this.wrap(s.tip, 420, 7).length * 10 + 52 - 58;
    this.ornate(VIEW_W / 2 - 230, 58, 460, ph, 24, a * 0.94);
    this.display(s.title, VIEW_W / 2, 96, 2, s.win ? ['#fff8d8', '#e0b050'] : ['#ffb8a0', '#c8301e'], 'center', a, { spacing: 2 });
    this.rect(VIEW_W / 2 - 90, 104, 180, 0.8, s.win ? GOLD : '#e0503a', a * 0.8); this.rect(VIEW_W / 2 - 2, 103, 4, 2.8, s.win ? GOLD : '#e0503a', a);
    s.lines.forEach(([k, v], i) => {
      const y = 128 + i * 15; this.text(k, VIEW_W / 2 - 8, y, 7.5, DIM, 'right', 'ui', a);
      const lines = this.wrap(v, 250, 7.5); this.text(lines[0], VIEW_W / 2 + 8, y, 7.5, INK, 'left', 'ui', a);
    });
    const y = 128 + s.lines.length * 15 + 16;
    this.wrap(s.tip, 420, 7).forEach((l, i) => this.text(l, VIEW_W / 2, y + i * 10, 7, s.win ? '#c8d2e0' : '#c8a8a0', 'center', 'ui', a));
    if (g.endT > 0.8) {
      const pa = 0.55 + Math.sin(g.realTime * 3) * 0.45, label = s.win ? 'begin again' : 'rise again';
      if (g.input.lastDevice === 'touch') this.text(`Tap to ${label}`, VIEW_W / 2, y + 44, 9, '#ffffff', 'center', 'ui', pa);
      else {
        const k = promptFor(g.input, 'confirm'), kw = Math.max(10, this.dwidth(k, 0.5) + 6), lw = this.width(label, 9), x0 = VIEW_W / 2 - (kw + 6 + lw) / 2;
        this.key(k, x0 + kw / 2, y + 43, 6, pa); this.text(label, x0 + kw + 6, y + 44, 9, '#ffffff', 'left', 'ui', pa);
      }
    }
  }
}

const hexCache = new Map();
function hex(h) { let v = hexCache.get(h); if (!v) { v = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; hexCache.set(h, v); } return v; }
