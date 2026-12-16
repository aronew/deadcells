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
import { drawPixelText, textWidth, FONT_H, drawBodyText, bodyWidth, glyphMask } from './pixelfont.js';
import { heartChip } from '../render/vfx.js';

// Two faces, both pixel fonts built in code (ui/pixelfont.js), used everywhere: Knell, the gothic display
// face, for titles, headings, numbers, key caps and every word that floats over a fight; and Tally, the body
// face (5x7 capitals with lower case), for every sentence. Both are drawn in whole device pixels per font
// pixel; Tally at one font pixel per game pixel, so the HUD's type sits on the world's grid.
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
    this.counts = {}; this.rolling = {}; this.plus = {}; this.bumps = {};
  }
  pulse(k) { this.pulses[k] = 1; }
  // Currency paid in (a gold fleck reaching the hero, a coin or gem picked up): the purse's count rolls up to
  // the new sum over 0.25 s, a "+N" rises beside it (the gains of one stream add up in it) and the coin icon
  // swells 1.0 -> 1.4 -> 1.0 over 0.2 s. Nothing pulses without a change in the count.
  gain(k, n) {
    if (!(n > 0)) return;
    this.pulses[k] = 1; this.rolling[k] = true;
    const pl = this.plus[k];
    if (pl && pl.last < 0.5) { pl.n += n; pl.last = 0; } else this.plus[k] = { n, age: 0, last: 0 };
    if (!(this.bumps[k] < 0.1)) this.bumps[k] = 0;
  }
  // the count shown for a purse: it rolls up after a gain, and follows any other change (spending) at once
  shownCount(k, target, dt) {
    let c = this.counts[k];
    if (!c) c = this.counts[k] = { v: target, from: target, to: target, t: 1 };
    if (target !== c.to) {
      if (target > c.to && this.rolling[k]) { c.from = c.v; c.to = target; c.t = 0; }
      else { c.v = c.from = c.to = target; c.t = 1; }
    }
    this.rolling[k] = false;
    c.t = Math.min(1, c.t + dt / 0.25);
    c.v = c.from + (c.to - c.from) * easeOut(c.t);
    return Math.round(c.v);
  }

  // ---- primitives (coordinates in 640x360 view units)
  // the display face: u view units per font pixel, snapped to whole device pixels so it stays crisp
  px(u) { return Math.max(1, Math.round(u * this.s)); }
  display(str, x, y, u, color = INK, align = 'left', alpha = 1, o = {}) {
    if (alpha <= 0.003) return 0;
    const fill = Array.isArray(color) ? color : ramp(color);
    return drawPixelText(this.ctx, tidy(str), x * this.s, y * this.s, this.px(u), { fill, outline: o.outline ?? OUTLINE, align, alpha, spacing: o.spacing, shadow: o.shadow, rot: o.rot }) / this.s;
  }
  dwidth(str, u, spacing = 1) { return textWidth(str, spacing) * this.px(u) / this.s; }
  // body text (Tally): one font pixel per game pixel; the few big lines (size 11 and up) two
  bodyU(size) { return size >= 11 ? 2 : 1; }
  text(str, x, y, size, color = INK, align = 'left', kind = 'ui', alpha = 1) {
    if (kind === 'title') return this.display(str, x, y, titleU(size), color, align, alpha);
    if (alpha <= 0.003) return 0;
    return drawBodyText(this.ctx, tidy(str), x * this.s, y * this.s, this.px(this.bodyU(size)), { fill: color, align, alpha }) / this.s;
  }
  wrap(str, maxW, size) {
    const words = String(str).split(' '), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (this.width(t, size) > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    return lines;
  }
  width(str, size, kind = 'ui') { if (kind === 'title') return this.dwidth(str, titleU(size)); return bodyWidth(tidy(str)) * this.px(this.bodyU(size)) / this.s; }
  rect(x, y, w, h, color, alpha = 1) { const c = this.ctx, S = this.s; c.globalAlpha = alpha; c.fillStyle = color; c.fillRect(Math.round(x * S), Math.round(y * S), Math.round(w * S), Math.round(h * S)); c.globalAlpha = 1; }
  panel(x, y, w, h, border = '#2c3648', fill = PANEL) {
    const c = this.ctx, S = this.s;
    c.fillStyle = fill; c.fillRect(Math.round(x * S), Math.round(y * S), Math.round(w * S), Math.round(h * S));
    c.strokeStyle = border; c.lineWidth = Math.max(1, Math.round(S * 0.6)); c.strokeRect(Math.round(x * S) + 0.5, Math.round(y * S) + 0.5, Math.round(w * S) - 1, Math.round(h * S) - 1);
  }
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
    for (const k in this.plus) { const q = this.plus[k]; if (q) { q.age += dt; if ((q.last += dt) > 0.5) this.plus[k] = null; } }
    for (const k in this.bumps) this.bumps[k] += dt;
    const playing = g.state === 'play' || g.state === 'dying';
    g.fx.uiScale = this.s; g.fx.uiRects.length = 0;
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
      // an older number of a target that has a newer one is shown at half strength while it goes
      // numbers hold full strength, then fade over their last 0.25 s (fx.js NUM_LIFE)
      let k = 1, rot = 0, a = clamp(t.life / (t.lane === 'num' ? 0.25 : 0.22), 0, 1) * (t.old ? 0.55 : 1);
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
    const hk = promptFor(g.input, 'heal');
    this.display(hk, fx + p.flaskMax * 13 + 2, y + 8, 0.5, ['#a8b4c6', '#7a869a']);
    this.vitalsR = fx + p.flaskMax * 13 + 2 + this.dwidth(hk, 0.5);   // where the top-left cluster ends
    // scrolls read
    let sx = x, sy = framed ? y + 24 : y + 15;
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
    const r = this.pulses.res || 0;
    // the counts in the display face. Brass rolls up as it is paid in (gain), brighter while it counts, with the
    // coin swelling and a "+N" rising by it; resonance jumps a size for a moment
    const ru = r > 0.5 ? 1.5 : 1, c = this.counts.brass;
    const brass = String(this.shownCount('brass', Math.round(p.brass), this.dt || 0)), res = String(Math.round(p.resonance));
    const bw = this.dwidth(brass, 1), rw = this.dwidth(res, ru);
    this.display(brass, x, y, 1, c && c.t < 1 ? ['#ffffff', '#ffd25a'] : ['#fff0b0', '#e0a83a'], 'right');
    const ba = this.bumps.brass, sc = ba !== undefined && ba < 0.2 ? 1 + 0.4 * Math.sin(Math.PI * ba / 0.2) : 1;
    const iw = 9 * sc, ih = 9.4 * sc, icx = x - bw - 7.5, icy = y - 3.3;
    if (!this.img('icon/brass', icx - iw / 2, icy - ih / 2, iw, ih)) this.rect(icx - 2.5 * sc, icy - 2.5 * sc, 5 * sc, 5 * sc, '#e0a83a');
    const pl = this.plus.brass;
    if (pl) {
      // "+N" in Tally with a dark outline, rising 8 px over 0.5 s; it fades out over 0.2 s once 0.3 s have passed
      // without more coming in
      const k = clamp(pl.age / 0.5, 0, 1), rise = 8 * (1 - (1 - k) * (1 - k)), a = clamp((0.5 - pl.last) / 0.2, 0, 1), S = this.s;
      drawBodyText(this.ctx, '+' + pl.n, Math.round((icx - 9 * 0.7 - 3) * S), Math.round((y - 1 - rise) * S), this.px(1), { fill: ['#fff4c0', '#ffd25a'], outline: OUTLINE, shadow: false, align: 'right', alpha: a });
    }
    this.display(res, x, y + 13, ru, ['#c8fff6', TEAL], 'right');
    if (!this.img('icon/res', x - rw - 10 - r, y + 3.5 - r / 2, 6 + r, 10 + r)) this.rect(x - rw - 9, y + 7, 5, 5, TEAL);
    if (g.meta.resonance > 0) this.display(`BANKED ${Math.round(g.meta.resonance)}`, x, y + 24, 0.5, ['#a8b4c6', '#7a869a'], 'right');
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
    const a = clamp(r.t * 4, 0, 1) * clamp((14 - r.t) * 2, 0, 1), w = 340;
    const lines = this.wrap(r.text, w - 28, 7);
    const h = 36 + lines.length * 11 + (r.note ? 12 : 0), x = (VIEW_W - w) / 2, y = 96;
    this.rect(x, y, w, h, '#05080c', 0.86 * a);
    this.rect(x, y, w, 1, TEAL, 0.7 * a); this.rect(x, y + h - 1, w, 1, TEAL, 0.4 * a);
    const col = { essential: GOLD, common: '#c8d2e0', rare: '#9af0e0', legendary: '#ffb45e' }[r.rarity] || INK;
    this.display(r.title, VIEW_W / 2, y + 15, 1, col, 'center', a);
    lines.forEach((l, i) => this.text(l, VIEW_W / 2, y + 31 + i * 11, 7, INK, 'center', 'ui', a));
    if (r.note) this.text(r.note, VIEW_W / 2, y + h - 6, 5.5, DIM, 'center', 'ui', a);
  }

  buildMini(g) {
    const L = g.level;
    if (!this.mini || this.miniLevel !== L) { this.mini = makeCanvas(L.w, L.h); this.miniLevel = L; }
    const mc = this.mini.getContext('2d'), img = mc.createImageData(L.w, L.h), d = img.data;
    let ex0 = L.w, ey0 = L.h, ex1 = -1, ey1 = -1, ox0 = L.w, oy0 = L.h, ox1 = -1, oy1 = -1;
    const pal = g.palette, open = hex(mixHex(pal.wallHi, '#8090a8', 0.35)), plat = hex(mixHex(pal.rim, '#ffffff', 0.2)), edge = hex(pal.rim);
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const i = y * L.w + x;
      if (!L.explored[i]) continue;
      if (x < ex0) ex0 = x; if (x > ex1) ex1 = x; if (y < ey0) ey0 = y; if (y > ey1) ey1 = y;
      const t = L.tiles[i]; let c = null;
      if (isDrawnSolid(t)) { if (!isDrawnSolid(L.tile(x, y - 1)) || !isDrawnSolid(L.tile(x, y + 1)) || !isDrawnSolid(L.tile(x - 1, y)) || !isDrawnSolid(L.tile(x + 1, y))) c = edge; }
      else if (isLadderTile(t) || isOneWayTile(t)) c = plat; else c = open;
      if (!isDrawnSolid(t)) { if (x < ox0) ox0 = x; if (x > ox1) ox1 = x; if (y < oy0) oy0 = y; if (y > oy1) oy1 = y; }
      if (!c) continue;
      d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = c === edge ? 235 : c === plat ? 255 : 170;
    }
    mc.putImageData(img, 0, 0);
    this.miniBox = ex1 >= 0 ? [ex0, ey0, ex1 + 1, ey1 + 1] : null;     // the explored cells' bounds
    this.openBox = ox1 >= 0 ? [ox0, oy0, ox1 + 1, oy1 + 1] : this.miniBox;   // and the open ones' (the full map's frame)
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
    if (framed) { const k = w / 440; this.vslice('ui/mapframe', x - 25 * k, y - 55 * k, 480 * k, h + (55 + 33) * k, k, [80, 430]); }
    this.display(promptFor(g.input, 'map'), x + 4, y + h - 3.5, 0.5, ['#a8b4c6', '#7a869a']);
  }

  bossBar(g, dt) {
    const framed = !!art('ui/bossbar'), bh = framed ? 9 : 6;
    const b = g.boss, w = 300, x = (VIEW_W - w) / 2, y = VIEW_H - (framed ? 30 : 26), frac = clamp(b.hp / b.maxHp, 0, 1);
    this.bossLag = Math.max(frac, lerp(this.bossLag, frac, 1 - Math.exp(-dt * 2.5)));
    // the name sits under the bar (clear of its frame, which ends 15 px below the bar's top, and of the floor
    // the fight is on), only once the title card has gone, fading in after it
    const q = g.banner ? this.bannerAge(g.banner, g) : null;
    const la = q && q.isCard ? clamp((q.age - q.life) / 0.35, 0, 1) : 1;
    if (la > 0) this.display(b.def.name, VIEW_W / 2, framed ? y + bh + 17 : y + bh + 12, 1, ['#f8eedc', '#c8a878'], 'center', la, { spacing: 2 });
    if (!framed) this.rect(x - 2, y - 2, w + 4, 10, '#05070b', 0.92);
    this.rect(x, y, w, bh, '#1a1216'); this.rect(x, y, w * this.bossLag, bh, '#f0e2b8'); this.rect(x, y, w * frac, bh, b.enraged ? '#ff7a2a' : '#c8402e'); this.rect(x, y, w * frac, 1.5, '#ff9a8a', 0.7);
    const marks = b.type === 'founder' ? [0.55] : [0.66, 0.33];
    // a phase mark under the STAGGERED word is left out while the word shows, so it does not cut a letter
    for (const m of marks) if (!(b.stun > 0 && Math.abs(m - 0.5) * w < 26)) this.rect(x + w * m - 0.5, y - 1, 1, bh + 2, '#05070b');
    const pz = clamp(b.poise / b.def.poise, 0, 1);
    if (!b.stun && pz > 0.02) this.rect(x, y + bh - 1.5, w * pz, 1.5, GOLD, 0.9);
    // the frame's slot is source x 59..782, y 73..112; it is drawn so the slot wraps the bar
    if (framed) { const k = (bh + 4) / 39; this.hslice('ui/bossbar', x - 59 * k, y - 2 - 73 * k, w + (59 + 58) * k, k, [72, 345, 495, 768]); }
    // staggered: the word blinks on the bar itself
    if (b.stun > 0) this.display('STAGGERED', VIEW_W / 2, y + bh / 2 + 2.25, 0.5, GOLD, 'center', 0.75 + Math.sin(g.realTime * 10) * 0.25);
  }

  // In a fight: an aggroed enemy within 200 px of the hero, or a blow dealt or taken (g.clashT, combat.js) in
  // the last 3 s. Prompts and the controls hint stay away while it lasts.
  inCombat(g) {
    const p = g.player;
    if (g.realTime - (g.clashT ?? -99) < 3) return true;
    return g.enemies.some((e) => !e.dead && e.aggro && Math.hypot(e.x - p.x, e.y - p.y) < 200);
  }
  // What can be used here, in a quiet room only: an item's full card, or a key-and-label chip. In a fight
  // nothing shows at all; once it is over the prompt fades back in over 0.25 s. Its bottom sits at least
  // 48 px above the thing, and it never covers the hero (it goes over his head, or to his far side).
  prompt(g) {
    const fight = this.inCombat(g);
    this.promptA = fight ? 0 : Math.min(1, (this.promptA ?? 1) + (this.dt || 1 / 60) / 0.25);
    const pr = g.nearProp, a = this.promptA;
    if (!pr || a <= 0.01) return;
    const p = g.player, R = g.renderer;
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
      x = Math.round(x); y = Math.round(y);
      // the numbers of the fight keep clear of it (fx.layoutTexts), in world units
      const ox = R.ox + R.fracX, oy = R.oy + R.fracY;
      g.fx.uiRects.push({ x0: x + ox - 1, y0: y + oy - 1, x1: x + w + ox + 1, y1: y + h + oy + 1 });
      return [x, y];
    };
    if (pr.type === 'item') {
      const it = pr.item, lines = itemLines(it, g.player), title = itemTitle(it);
      let w = this.dwidth(title, 1); for (const l of lines) w = Math.max(w, this.width(l, 6));
      w = Math.min(250, w + 16);
      const all = []; for (const l of lines) all.push(...this.wrap(l, w - 14, 6));
      const h = 24 + all.length * 10 + 14, [x, y] = place(w, h);
      if (!this.ornate(x, y, w, h, 12, a)) this.panel(x, y, w, h, RARITY[it.rarity].color, PANEL);
      this.rect(x + 7, y + 16, w - 14, 1, RARITY[it.rarity].color, 0.6 * a);
      this.display(title, x + 7, y + 13, 1, RARITY[it.rarity].color, 'left', a);
      all.forEach((l, i) => this.text(l, x + 7, y + 28 + i * 10, 6, l.startsWith('+') ? '#bfe8ff' : i === 0 ? INK : DIM, 'left', 'ui', a));
      const ky = y + h - 6; const kwid = this.key(kw, x + 13, ky, 5.5, a); this.text(label, x + 13 + kwid / 2 + 4, ky, 6, pr.price && g.player.brass < pr.price ? '#ff7a6a' : INK, 'left', 'ui', a);
      return;
    }
    // the chip: the key and the label on one line
    const kwd = Math.max(10, this.dwidth(kw, 0.5) + 6), w = Math.round(this.width(label, 6.5) + kwd + 14), h = 14, [x, y] = place(w, h);
    this.rect(x, y, w, h, '#05070b', 0.82 * a);
    this.rect(x, y + h - 1, w, 1, GOLD, 0.35 * a);
    const kwid = this.key(kw, x + 4 + kwd / 2, y + 10, 6, a);
    this.text(label, x + 8 + kwid, y + 10, 6.5, INK, 'left', 'ui', a);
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
    const list = g.toasts.filter((t) => !t.controls);
    for (const t of g.toasts) if (t.controls) this.controlsHint(g, t, 22, clamp(Math.min(t.t, t.max - t.t) * 3, 0, 1));
    list.forEach((t, i) => {
      const a = clamp(Math.min(t.t, t.max - t.t) * 3, 0, 1), y = VIEW_H - 62 - (list.length - 1 - i) * 16;
      const w = Math.round(this.width(t.text, 7) + 18), x = Math.round((VIEW_W - w) / 2);
      this.rect(x, y - 10, w, 14, '#05070b', 0.74 * a);
      this.rect(x + 3, y - 10, w - 6, 1, GOLD, 0.35 * a);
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
    // a menu or the map open: the strip steps out of their way
    if (g.state !== 'play' || g.menu || g.mapOpen) { this.hintDuck = 1; return; }
    const H = g.input.held, p = g.player, u = this.hintUsed;
    const use = (id, on) => { if (on && !u[id]) { u[id] = true; this.hintLast = g.realTime; } };
    use('move', H.left || H.right); use('jump', H.jump); use('roll', H.roll || p.state === 'roll'); use('attack', H.attack || !!p.atk);
    const done = u.move && u.jump && u.roll && u.attack;
    const stale = this.hintLast !== null && g.realTime - this.hintLast > 20;
    if (done || stale || g.realTime - this.hintBorn > 45) t.t = Math.min(t.t, 0.5);
    else t.t = Math.max(t.t, 1);
    // it hides in a fight, and whenever any enemy is within 200 px
    const fight = this.inCombat(g) || g.enemies.some((e) => !e.dead && Math.hypot(e.x - p.x, e.y - p.y) < 200);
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
    // the strip sits at the top of the view (baseline y 22, level with the health bar), centred, but kept
    // clear of the health bar's cluster on the left and the minimap on the right
    const total = parts.reduce((s, q) => s + q.w, 0) + gap * (parts.length - 1) + 16;
    const right = VIEW_W - 112 - 22, x0 = Math.round(clamp((VIEW_W - total) / 2, (this.vitalsR || 0) + 10, Math.max((this.vitalsR || 0) + 10, right - total)));
    this.rect(x0, y - 11, Math.round(total), 15, '#05070b', 0.74 * a);
    this.rect(x0 + 3, y - 11, Math.round(total) - 6, 1, GOLD, 0.35 * a);
    let x = x0 + 8;
    for (const q of parts) {
      const qa = a * q.k * q.k;
      let kx = x;
      for (const k of q.keys) { const kw = Math.max(10, this.dwidth(k, 0.5) + 6); this.key(k, kx + kw / 2, y, 5.5, qa); kx += kw + 2; }
      this.text(q.label, x + q.kw + 4, y, 6.5, INK, 'left', 'ui', qa);
      x += q.w + gap;
    }
  }

  // How long a banner has been up and how long it stays. A boss's title card stays 2.0 s (0.3 s in, 1.4 s
  // held, 0.3 s out), then the name lives only on the boss bar.
  bannerAge(b, g) {
    let t0 = this.bannerSeen.get(b); if (t0 === undefined) { t0 = b.t; this.bannerSeen.set(b, t0); }
    const isCard = !!(b.boss && g.boss && !g.boss.dead && b.title === g.boss.def.name);
    return { age: t0 - b.t, life: isCard ? Math.min(t0, 2.0) : t0, isCard };
  }
  banner(b, g) {
    const { age, life, isCard } = this.bannerAge(b, g);
    if (age >= life) return;
    const a = isCard ? clamp(age / 0.3, 0, 1) * clamp((life - age) / 0.3, 0, 1) : clamp(age / 0.25, 0, 1) * clamp((life - age) / 0.45, 0, 1), y = isCard ? 92 : 84;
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
    if (b.sub) this.text(b.sub, VIEW_W / 2, y + 19, 7.5, '#c8d2e0', 'center', 'ui', a);
  }

  // The full map at game resolution: z game px per cell (a whole number, 6 at most). Every explored open cell is
  // filled in its room's shade; a 1-px light line runs round each room's open space wherever it meets rock, so
  // a doorway shows as a gap in it; one-way platforms and ladders are 1-px lines. Remade every 0.3 s.
  buildMap(g, z) {
    const L = g.level, bb = this.openBox;
    if (!bb) return null;
    const bw = bb[2] - bb[0], bh = bb[3] - bb[1], W = bw * z + 2, H = bh * z + 2;
    if (!this.mapCv || this.mapCv.width !== W || this.mapCv.height !== H) this.mapCv = makeCanvas(W, H);
    const cv = this.mapCv, mc = cv.getContext('2d'), img = mc.createImageData(W, H), D = new Uint32Array(img.data.buffer);
    const pal = g.palette, pack = (h, a = 255) => { const c = hex(h); return ((a << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0; };
    const fillA = pack(mixHex(pal.wallHi, '#24324a', 0.55), 235), fillB = pack(mixHex(pal.wallHi, '#2c3c56', 0.45), 235);
    const line = pack(mixHex(pal.rim, '#f4f0e8', 0.45)), plat = pack(mixHex(pal.rim, '#ffffff', 0.25), 200), deep = pack('#05070b', 255);
    const open = (x, y) => x >= 0 && y >= 0 && x < L.w && y < L.h && L.explored[y * L.w + x] && !isDrawnSolid(L.tiles[y * L.w + x]);
    const put = (x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H) D[y * W + x] = c; };
    for (let cy = bb[1]; cy < bb[3]; cy++) for (let cx = bb[0]; cx < bb[2]; cx++) {
      if (!open(cx, cy)) continue;
      const i = cy * L.w + cx, t = L.tiles[i], rid = L.roomAt ? L.roomAt[i] : 0, X = (cx - bb[0]) * z + 1, Y = (cy - bb[1]) * z + 1;
      const f = rid & 1 ? fillB : fillA;
      for (let y = 0; y < z; y++) for (let x = 0; x < z; x++) D[(Y + y) * W + X + x] = f;
      if (isLadderTile(t) || isOneWayTile(t)) for (let x = 0; x < z; x++) D[Y * W + X + x] = plat;
    }
    // the outline: round the explored open space (rock or the unseen past it), drawn on the far side of each
    // edge so the open space keeps its size; a door is open on both sides and so stays a gap
    for (let cy = bb[1]; cy < bb[3]; cy++) for (let cx = bb[0]; cx < bb[2]; cx++) {
      if (!open(cx, cy)) continue;
      const X = (cx - bb[0]) * z + 1, Y = (cy - bb[1]) * z + 1;
      const up = !open(cx, cy - 1), dn = !open(cx, cy + 1), lf = !open(cx - 1, cy), rt = !open(cx + 1, cy);
      if (up) for (let x = -1; x <= z; x++) put(X + x, Y - 1, line);
      if (dn) for (let x = -1; x <= z; x++) put(X + x, Y + z, line);
      if (lf) for (let y = -1; y <= z; y++) put(X - 1, Y + y, line);
      if (rt) for (let y = -1; y <= z; y++) put(X + z, Y + y, line);
    }
    // a dark rim outside the line, so it reads on the panel
    const out = new Uint32Array(D);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (D[y * W + x]) continue;
      if ((x > 0 && D[y * W + x - 1] === line) || (x < W - 1 && D[y * W + x + 1] === line) || (y > 0 && D[(y - 1) * W + x] === line) || (y < H - 1 && D[(y + 1) * W + x] === line)) out[y * W + x] = deep;
    }
    D.set(out);
    mc.putImageData(img, 0, 0);
    return cv;
  }
  // The map takes the whole screen (no HUD under it): the explored rooms in a framed area with a 15% margin,
  // at a whole number of game px per cell (6 at most), the level's name in the display face over it.
  fullMap(g) {
    const L = g.level, p = g.player, c = this.ctx, S = this.s, tp = g.teleport;
    this.buildMini(g);
    this.rect(0, 0, VIEW_W, VIEW_H, '#04060a', 0.9);
    const side = 150, ax = 22, ay = 50, mw = VIEW_W - side - 50, mh = VIEW_H - ay - 30;
    this.framedPanel(ax - 8, ay - 8, mw + 16, mh + 16, '#2c3648', PANEL, 18);
    const bb = this.openBox || [0, 0, L.w, L.h], bw = bb[2] - bb[0], bh = bb[3] - bb[1];
    const z = clamp(Math.floor(Math.min(mw / (bw * 1.3), mh / (bh * 1.3))), 1, 6);
    if (this.mapZ !== z || this.mapLevel !== L || (this.mapT -= this.dt || 0) <= 0 || !this.mapCv) { this.mapZ = z; this.mapLevel = L; this.mapT = 0.3; this.buildMap(g, z); }
    const ox = Math.round(ax + mw / 2 - bw * z / 2) - 1, oy = Math.round(ay + mh / 2 - bh * z / 2) - 1;
    const tw = this.display(g.biome.name, ax - 2, 34, 2, ['#fff6dc', '#f0c878', '#c8903a'], 'left', 1, { spacing: 2 });
    this.rect(ax - 2, 39, tw, 1, GOLD, 0.6); this.rect(ax - 2, 39, 6, 1, '#fff6dc', 0.9);
    this.text(tp ? `Choose a waystone  \u00b7  ${promptFor(g.input, 'left')}/${promptFor(g.input, 'right')} select  \u00b7  ${promptFor(g.input, 'confirm')} travel  \u00b7  ${promptFor(g.input, 'cancel')} close` : `${promptFor(g.input, 'map')} / ${promptFor(g.input, 'cancel')} close`, ax - 2, VIEW_H - 8, 6, DIM);
    c.save(); c.beginPath(); c.rect(Math.round(ax * S), Math.round(ay * S), Math.round(mw * S), Math.round(mh * S)); c.clip();
    c.imageSmoothingEnabled = false;
    if (this.mapCv) c.drawImage(this.mapCv, Math.round(ox * S), Math.round(oy * S), this.mapCv.width * S, this.mapCv.height * S);
    const toXY = (wx, wy) => [ox + 1 + (wx / T - bb[0]) * z, oy + 1 + (wy / T - bb[1]) * z];
    this.mapIcons(g, toXY, true);
    const [px, py] = toXY(p.x, p.y - 16);
    this.rect(Math.round(px) - 3, Math.round(py) - 3, 6, 6, '#05070b', 0.9); this.rect(Math.round(px) - 2, Math.round(py) - 2, 4, 4, '#fff6dc', Math.sin(g.realTime * 8) > -0.4 ? 1 : 0.55);
    if (tp) {
      const d = tp.list[tp.sel], [tx, ty] = toXY(d.x, d.y - 12), r = 6 + Math.round(Math.sin(g.realTime * 6) * 1.5);
      const x0 = Math.round(tx) - r, y0 = Math.round(ty) - r;
      this.rect(x0, y0, r * 2, 1, TEAL); this.rect(x0, y0 + r * 2 - 1, r * 2, 1, TEAL); this.rect(x0, y0, 1, r * 2, TEAL); this.rect(x0 + r * 2 - 1, y0, 1, r * 2, TEAL);
    }
    c.restore();
    // the sexton's ledger
    const x = VIEW_W - side - 6; let y = 26;
    this.framedPanel(x - 6, 10, side + 2, VIEW_H - 30, '#2c3648', PANEL, 18);
    this.display('LEDGER', x, y, 0.5, GOLD, 'left', 1, { spacing: 2 }); y += 13;
    for (const id of ['fervor', 'cunning', 'resolve']) { if (!this.img('icon/scroll_' + id, x - 2, y - 8, 10, 8)) this.rect(x, y - 6, 5, 5, STATS[id].color); this.text(`${STATS[id].name}  ${p.stats[id]}`, x + 11, y, 6.5, INK); y += 11; }
    y += 4; this.display('RITES', x, y, 0.5, GOLD, 'left', 1, { spacing: 2 }); y += 12;
    if (!p.perks.size) { this.text('None yet.', x, y, 6, DIM); y += 11; }
    for (const id of p.perks) { const ic = this.img('icon/' + id, x - 1, y - 8, 9, 9); this.text(RITES[id].name, x + (ic ? 11 : 0), y, 6.5, '#d8c0ff'); y += 10; for (const l of this.wrap(RITES[id].text, side - 12, 5.5)) { this.text(l, x, y, 5.5, DIM); y += 10; } y += 2; }
    y += 4; this.display('SIGILS', x, y, 0.5, GOLD, 'left', 1, { spacing: 2 }); y += 12;
    this.text('Rootcall', x, y, 6.5, g.meta.sigils.rootcall ? TEAL : '#4a5464'); y += 11; this.text('Breaker', x, y, 6.5, g.meta.sigils.breaker ? TEAL : '#4a5464'); y += 15;
    this.display('LEGEND', x, y, 0.5, GOLD, 'left', 1, { spacing: 2 }); y += 12;
    for (const [col, name] of [[TEAL, 'Waystone'], [GOLD, 'Way out'], ['#f0a83a', 'Chest'], ['#fff0b8', 'Scroll'], ['#ff9a4a', 'For sale']]) { this.rect(x, y - 6, 5, 5, '#05070b'); this.rect(x + 1, y - 5, 3, 3, col); this.text(name, x + 9, y, 6, DIM); y += 10; }
  }

  menu(g) {
    const m = g.menu, n = m.options.length;
    this.rect(0, 0, VIEW_W, VIEW_H, '#04060a', 0.72 * clamp(m.t * 6, 0, 1));
    const hint = `${promptFor(g.input, 'confirm')} choose${m.cancellable ? '  ·  ' + promptFor(g.input, 'cancel') + ' back' : ''}`;
    if (m.kind === 'cards') {
      const cw = 168, ch = 150, gap = 14, total = n * cw + (n - 1) * gap, x0 = (VIEW_W - total) / 2, y0 = 112;
      this.display(m.title, VIEW_W / 2, 70, 1.5, ['#fff6dc', '#d8a850'], 'center', 1, { spacing: 2 });
      if (m.sub) this.text(m.sub, VIEW_W / 2, 90, 7.5, DIM, 'center');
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
        for (const dl of o.desc || []) { for (const l of this.wrap(dl, cw - 22, 6.5)) { this.text(l, x + cw / 2, ty, 6.5, sel ? INK : DIM, 'center'); ty += 11; } ty += 3; }
      });
      this.text(`${promptFor(g.input, 'left')}/${promptFor(g.input, 'right')} select  ·  ${hint}`, VIEW_W / 2, VIEW_H - 40, 6.5, DIM, 'center');
      return;
    }
    const w = 340, x = (VIEW_W - w) / 2;
    let newLines = [];
    if (m.newItem) for (const dl of itemLines(m.newItem, g.player)) newLines.push(...this.wrap(dl, w - 62, 6));
    const headH = 32 + (m.sub ? 13 : 0) + (m.newItem ? 30 + newLines.length * 10 : 0);
    // as many rows as fit on the screen (the list scrolls round the selection)
    let rowsMax = m.newItem ? 3 : 6, first, rows, h;
    for (;;) {
      first = clamp(m.sel - Math.floor(rowsMax / 2), 0, Math.max(0, n - rowsMax));
      rows = m.options.slice(first, first + rowsMax).map((o) => { const d = o.item ? itemLines(o.item, g.player) : (o.desc || []); const lines = []; for (const dl of d) lines.push(...this.wrap(dl, w - 88, 6)); return { o, lines, h: 20 + lines.length * 10 }; });
      h = headH + rows.reduce((a, r) => a + r.h + 3, 0) + 22;
      if (h <= VIEW_H - 16 || rowsMax <= 1) break;
      rowsMax--;
    }
    const y = Math.round(Math.max(8, (VIEW_H - h) / 2));
    if (m.kind === 'pause') { const lg = pixelLogo(3); if (lg) { const c = this.ctx, S = this.s; c.imageSmoothingEnabled = false; c.globalAlpha = clamp(m.t * 6, 0, 1); c.drawImage(lg, Math.round((VIEW_W - lg.width) / 2 * S), Math.round(Math.max(2, y - lg.height - 6) * S), lg.width * S, lg.height * S); c.globalAlpha = 1; } }
    this.framedPanel(x, y, w, h, '#3a4a60', PANEL, 24);
    this.display(m.title, x + w / 2, y + 21, 1, ['#fff6dc', '#d8a850'], 'center', 1, { spacing: 2 });
    let ty = y + 32;
    if (m.sub) { this.text(m.sub, x + w / 2, ty + 4, 6.5, DIM, 'center'); ty += 13; }
    if (m.newItem) {
      const it = m.newItem, col = RARITY[it.rarity].color, bh = 26 + newLines.length * 10;
      this.rect(x + 10, ty, w - 20, bh, '#101622'); this.rect(x + 10, ty, 2, bh, col);
      this.icon(it, x + 28, ty + 15, 1.3);
      this.display(itemTitle(it), x + 48, ty + 13, 1, col);
      newLines.forEach((l, i) => this.text(l, x + 48, ty + 25 + i * 10, 6, l.startsWith('+') ? '#bfe8ff' : i === 0 ? INK : DIM));
      ty += bh + 4;
    }
    if (first > 0) this.text('\u25b2', x + w - 14, ty + 5, 6, DIM, 'center');
    rows.forEach((r, i) => {
      const o = r.o, sel = first + i === m.sel, col = o.item ? RARITY[o.item.rarity].color : (o.color || INK);
      this.rect(x + 12, ty, w - 24, r.h, sel ? '#1c2536' : '#0c1018', sel ? 0.95 : 0.7); if (sel) this.rect(x + 12, ty, 2, r.h, GOLD);
      let lx = x + 18;
      if (o.item) { this.icon(o.item, x + 28, ty + r.h / 2, 1.1); lx = x + 48; }
      else if (o.icon && art(o.icon)) { const pic = art(o.icon), k = 18 / Math.max(pic.width, pic.height); this.img(pic, x + 28 - pic.width * k / 2, ty + r.h / 2 - pic.height * k / 2, pic.width * k, pic.height * k, o.disabled ? 0.4 : 1); lx = x + 48; }
      this.text(o.item ? `${o.label}   ${itemTitle(o.item)}` : o.label, lx, ty + 13, 7.5, o.disabled ? '#5a6474' : sel ? '#ffffff' : col);
      r.lines.forEach((l, k) => this.text(l, lx, ty + 24 + k * 10, 6, o.disabled ? '#4a5464' : l.startsWith('+') ? '#9fc8e0' : DIM));
      if (o.tag) this.text(o.tag, x + w - 16, ty + 13, 7.5, o.disabled ? '#8a4a4a' : m.kind === 'tuner' ? TEAL : '#f0c860', 'right');
      ty += r.h + 3;
    });
    if (first + rowsMax < n) this.text('\u25bc', x + w - 14, ty + 3, 6, DIM, 'center');
    this.text(hint, x + w / 2, y + h - 8, 6, DIM, 'center');
  }

  // The title screen is drawn at game resolution (640x360, one view unit a pixel) into its own canvas and put
  // on screen with nearest-neighbour scaling, so it is pixels like the game: the key art as 320x180 pixel art
  // in 32 colours, the logo built from the display face, the controls in the body face on the gold-filigree panel.
  title(g) {
    const t = g.realTime, S = this.s;
    const cv = this.titleCv || (this.titleCv = makeCanvas(VIEW_W, VIEW_H)), tc = cv.getContext('2d');
    const keep = [this.ctx, this.s];
    this.ctx = tc; this.s = 1;
    try {
      tc.setTransform(1, 0, 0, 1, 0, 0); tc.globalAlpha = 1; tc.globalCompositeOperation = 'source-over';
      tc.fillStyle = '#05070b'; tc.fillRect(0, 0, VIEW_W, VIEW_H);
      // the key art as 320x180 pixel art, darkened where the text sits (pixelKeyArt)
      const key = pixelKeyArt(true);
      if (key) tc.drawImage(key, 0, 0);
      const lg = pixelLogo(4);
      if (lg) {
        const ly = 14 + Math.round(Math.sin(t * 0.8) * 1), lx = Math.round((VIEW_W - lg.width) / 2);
        // a glint runs along the letters every few seconds, cut to their own pixels
        const gl = this.glintCv || (this.glintCv = makeCanvas(lg.width, lg.height)), gx = gl.getContext('2d');
        gx.globalCompositeOperation = 'copy'; gx.globalAlpha = 1; gx.drawImage(lg, 0, 0);
        const sweep = ((t * 170) % 1000) - 140;
        if (sweep > -40 && sweep < lg.width + 40) {
          gx.globalCompositeOperation = 'source-atop'; gx.fillStyle = '#fff6dc';
          for (let y = 0; y < lg.height; y++) { const sx = Math.round(sweep - y * 0.5); gx.globalAlpha = 0.6; gx.fillRect(sx, y, 3, 1); gx.globalAlpha = 0.3; gx.fillRect(sx + 5, y, 1, 1); }
        }
        gx.globalAlpha = 1; gx.globalCompositeOperation = 'source-over';
        tc.imageSmoothingEnabled = false; tc.drawImage(gl, lx, ly);
        const orn = pixelOrnament(232);
        tc.drawImage(orn, Math.round((VIEW_W - orn.width) / 2), ly + lg.height + 1);
      } else this.titleText();
      this.titleBody(g, t);
    } finally { this.ctx = keep[0]; this.s = keep[1]; }
    const c = this.ctx;
    c.imageSmoothingEnabled = false;
    c.drawImage(cv, 0, 0, Math.round(VIEW_W * S), Math.round(VIEW_H * S));
  }
  titleText() { this.display(GAME_TITLE, VIEW_W / 2, 60, 4, ['#fff6dc', '#f0c878', '#c8903a', '#8a5a24'], 'center', 1, { spacing: 2 }); }
  titleBody(g, t) {
    const cx = VIEW_W / 2;
    this.text('A drowned citadel. A bell that will not stop. Die, and it all moves.', cx, 104, 7.5, '#c8d2e0', 'center');
    const dev = g.input.lastDevice;
    const go = dev === 'touch' ? 'TAP TO RISE' : dev === 'pad' ? `PRESS ${promptFor(g.input, 'confirm')} TO RISE` : 'PRESS SPACE OR CLICK TO RISE';
    // a slow breath, in two hard steps (no smooth fade on a pixel title)
    const on = Math.sin(t * 3) > -0.55;
    this.display(go, cx, 176, 1, on ? ['#ffffff', '#f0d8a0'] : ['#a8a8a8', '#8a7a5a'], 'center', 1, { spacing: 2 });
    const st = g.meta.stats, top = g.meta.maxDifficulty || 0;
    if (top > 0) {
      // [m] difficulty steps open one at a time, by beating the final boss on the step before
      const d = Math.min(g.meta.difficulty || 0, top);
      this.text(`${d > 0 ? '\u2039  ' : '    '}${DIFFICULTY.names[d]}${d < top ? '  \u203a' : '    '}`, cx, 140, 9, d ? '#e0a860' : GOLD, 'center');
      this.text(d ? 'More elites and loot, a drier fountain, new roads' : 'Left / right to choose a toll', cx, 152, 6, DIM, 'center');
    }
    if (st.runs > 0) this.text(`Lives spent ${st.runs}  \u00b7  Bells silenced ${st.wins}  \u00b7  Resonance banked ${g.meta.resonance}  \u00b7  Sigils ${(g.meta.sigils.rootcall ? 1 : 0) + (g.meta.sigils.breaker ? 1 : 0)}/2`, cx, 198, 6.5, DIM, 'center');
    const rows = dev === 'pad'
      ? [['Stick', 'Move / climb'], ['A', 'Jump'], ['B', 'Roll'], ['X / Y', 'Weapons'], ['LT / RT', 'Skills'], ['LB', 'Heal'], ['RB', 'Interact'], ['Back', 'Map']]
      : dev === 'touch'
      ? [['Pad', 'Move / climb / look'], ['JUMP', 'Jump (twice in the air)'], ['ROLL', 'Roll through attacks'], ['ATK  ALT', 'Weapons (hold a shield to block)'], ['S1  S2', 'Skills'], ['HEAL', 'Heal'], ['USE', 'Interact'], ['MAP', 'Map']]
      : [['A D / arrows', 'Move'], ['W S', 'Climb / look / drop'], ['Space', 'Jump (twice in the air)'], ['Shift', 'Roll through attacks'], ['J  K', 'Weapons (hold a shield to block)'], ['Q  R', 'Skills'], ['F', 'Heal'], ['E', 'Interact'], ['Tab', 'Map']];
    // two columns sized to what they hold
    const col = Math.ceil(rows.length / 2), A = rows.slice(0, col), B = rows.slice(col), LH = 12;
    const kw = (list) => Math.max(...list.map(([k]) => this.width(k, 6.5))) + 10, dw = (list) => Math.max(...list.map(([, v]) => this.width(v, 6.5)));
    const w1 = kw(A) + dw(A), w2 = B.length ? kw(B) + dw(B) : 0, gap = 30, pw = w1 + gap + w2 + 40, ph = col * LH + 46;
    const bx = Math.round(cx - pw / 2 + 20), by = 236;
    if (!this.ornate(bx - 20, by - 18, pw, ph, 16, 0.94)) this.panel(bx - 20, by - 18, pw, ph, '#2c3648', 'rgba(6,8,13,0.7)');
    const put = (list, x0) => list.forEach(([k, v], i) => { const y = by + i * LH; this.text(k, x0, y, 6.5, GOLD); this.text(v, x0 + kw(list), y, 6.5, INK); });
    put(A, bx); put(B, bx + w1 + gap);
    const dj = dev === 'touch' ? 'Pad down + JUMP' : dev === 'pad' ? 'Down + A' : 'S + Space';
    const pl = dev === 'touch' ? 'pad down + ATK' : dev === 'pad' ? 'down + X' : 'S + J';
    this.text(`${dj} drops through platforms`, cx, by + col * LH + 3, 6, DIM, 'center');
    this.text(`${pl} (or down twice) in the air plunges`, cx, by + col * LH + 14, 6, DIM, 'center');
  }

  summary(g) {
    const s = g.summary; if (!s) return;
    const a = clamp(g.endT * 1.5, 0, 1);
    this.rect(0, 0, VIEW_W, VIEW_H, s.win ? '#06090f' : '#0a0406', 0.8 * a + (g.state === 'dead' ? 0.1 : 0));
    const kp = s.win ? pixelKeyArt() : null;
    if (kp) { const c = this.ctx; c.imageSmoothingEnabled = false; c.globalAlpha = a * 0.35; c.drawImage(kp, 0, 0, Math.round(VIEW_W * this.s), Math.round(VIEW_H * this.s)); c.globalAlpha = 1; }
    const ph = 128 + s.lines.length * 15 + 16 + this.wrap(s.tip, 420, 7).length * 11 + 52 - 58;
    this.ornate(VIEW_W / 2 - 230, 58, 460, ph, 24, a * 0.94);
    this.display(s.title, VIEW_W / 2, 96, 2, s.win ? ['#fff8d8', '#e0b050'] : ['#ffb8a0', '#c8301e'], 'center', a, { spacing: 2 });
    this.rect(VIEW_W / 2 - 90, 104, 180, 0.8, s.win ? GOLD : '#e0503a', a * 0.8); this.rect(VIEW_W / 2 - 2, 103, 4, 2.8, s.win ? GOLD : '#e0503a', a);
    s.lines.forEach(([k, v], i) => {
      const y = 128 + i * 15; this.text(k, VIEW_W / 2 - 8, y, 7.5, DIM, 'right', 'ui', a);
      const lines = this.wrap(v, 250, 7.5); this.text(lines[0], VIEW_W / 2 + 8, y, 7.5, INK, 'left', 'ui', a);
    });
    const y = 128 + s.lines.length * 15 + 16;
    this.wrap(s.tip, 420, 7).forEach((l, i) => this.text(l, VIEW_W / 2, y + i * 11, 7, s.win ? '#c8d2e0' : '#c8a8a0', 'center', 'ui', a));
    if (g.endT > 0.8) {
      const pa = Math.sin(g.realTime * 3) > -0.55 ? 1 : 0.55, label = s.win ? 'BEGIN AGAIN' : 'RISE AGAIN';
      if (g.input.lastDevice === 'touch') this.display(`TAP TO ${label}`, VIEW_W / 2, y + 44, 1, ['#ffffff', '#c8d2e0'], 'center', pa, { spacing: 2 });
      else {
        const k = promptFor(g.input, 'confirm'), kw = Math.max(10, this.dwidth(k, 0.5) + 6), lw = this.dwidth(label, 1, 2), x0 = Math.round(VIEW_W / 2 - (kw + 6 + lw) / 2);
        this.key(k, x0 + kw / 2, y + 43, 6, pa); this.display(label, x0 + kw + 6, y + 44, 1, ['#ffffff', '#c8d2e0'], 'left', pa, { spacing: 2 });
      }
    }
  }
}

// ------------------------------------------------------------------ the title's pixel art
// The key art made pixel art: the painting brought down to 320x180 (one of its pixels is two of the game's),
// for the title with the shade laid into it (dark behind the logo and the controls, clear between), cut to a
// palette of 32 of its own colours (median cut, biased to keep the few bright accents) with no dither at all,
// specks of a single pixel folded into what is round them, then doubled nearest-neighbour. Made once.
const keyPix = {};
export function pixelKeyArt(shaded = false) {
  const key = shaded ? 'shaded' : 'plain';
  if (keyPix[key]) return keyPix[key];
  const im = art('ui/keyart');
  if (!im || typeof document === 'undefined') return null;
  const W = VIEW_W / 2, H = VIEW_H / 2, src = makeCanvas(W, H), x = src.getContext('2d', { willReadFrequently: true });
  const k = Math.max(W / im.width, H / im.height), w = im.width * k, h = im.height * k;
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
  const img = x.getImageData(0, 0, W, H), d = img.data;
  if (shaded) for (let y = 0; y < H; y++) {
    const a = shadeAt((y + 0.5) / H) * 0.92;
    for (let q = 0; q < W; q++) { const i = (y * W + q) * 4; d[i] += (3 - d[i]) * a; d[i + 1] += (5 - d[i + 1]) * a; d[i + 2] += (9 - d[i + 2]) * a; }
  }
  // the palette: boxes of colours split at the median of their widest channel (wide, full boxes first); the
  // warm few (the lit windows, the glow on the horizon) get five of the 32 to themselves, so they survive
  const cut = (pts, n) => {
    let boxes = [pts];
    while (boxes.length < n) {
      let bi = -1, br = -1, bc = 0;
      boxes.forEach((b, i) => { if (b.length < 2) return; for (let ch = 0; ch < 3; ch++) { let lo = 255, hi = 0; for (const p of b) { if (p[ch] < lo) lo = p[ch]; if (p[ch] > hi) hi = p[ch]; } const r = (hi - lo) * Math.sqrt(b.length); if (r > br) { br = r; bi = i; bc = ch; } } });
      if (bi < 0) break;
      const b = boxes[bi].sort((p, q) => p[bc] - q[bc]), m = b.length >> 1;
      boxes.splice(bi, 1, b.slice(0, m), b.slice(m));
    }
    return boxes.map((b) => { const s = [0, 0, 0]; for (const p of b) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; } return s.map((v) => Math.round(v / b.length)); });
  };
  const cool = [], warm = [], isWarm = (r, b) => r > b + 24 && r > 70;
  for (let i = 0; i < d.length; i += 4) (isWarm(d[i], d[i + 2]) ? warm : cool).push([d[i], d[i + 1], d[i + 2]]);
  const nw = warm.length > 40 && cool.length > 40 ? 5 : 0;
  const pal = nw ? [...cut(cool, 32 - nw), ...cut(warm, nw)] : cut([...cool, ...warm], 32), hot = pal.map((p) => isWarm(p[0], p[2]));
  const lut = new Int16Array(32768).fill(-1), idx = new Uint8Array(W * H);
  const near = (r, g, b) => {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let v = lut[key];
    if (v < 0) { let bd = 1e9; pal.forEach((p, i) => { const dd = (p[0] - r) ** 2 * 0.3 + (p[1] - g) ** 2 * 0.59 + (p[2] - b) ** 2 * 0.11; if (dd < bd) { bd = dd; v = i; } }); lut[key] = v; }
    return v;
  };
  for (let i = 0; i < W * H; i++) idx[i] = near(d[i * 4] | 0, d[i * 4 + 1] | 0, d[i * 4 + 2] | 0);
  // a pixel whose four neighbours (three at the edge of the frame) all share another colour takes it (a warm
  // accent keeps its own)
  const out = idx.slice();
  for (let y = 0; y < H; y++) for (let q = 0; q < W; q++) {
    const i = y * W + q, v = idx[i], nb = [];
    if (hot[v]) continue;
    if (q > 0) nb.push(idx[i - 1]); if (q < W - 1) nb.push(idx[i + 1]); if (y > 0) nb.push(idx[i - W]); if (y < H - 1) nb.push(idx[i + W]);
    if (nb.every((c) => c === nb[0]) && nb[0] !== v) out[i] = nb[0];
  }
  for (let i = 0; i < W * H; i++) { const p = pal[out[i]]; d[i * 4] = p[0]; d[i * 4 + 1] = p[1]; d[i * 4 + 2] = p[2]; d[i * 4 + 3] = 255; }
  x.putImageData(img, 0, 0);
  const c = makeCanvas(VIEW_W, VIEW_H), cx = c.getContext('2d');
  cx.imageSmoothingEnabled = false; cx.drawImage(src, 0, 0, VIEW_W, VIEW_H);
  keyPix[key] = c;
  return c;
}
// the title's shade down the frame (0 at the top, 1 at the bottom): dark behind the logo and the controls
function shadeAt(v) {
  const k = [[0, 0.66], [0.18, 0.4], [0.31, 0.38], [0.42, 0.06], [0.52, 0.22], [0.64, 0.72], [1, 0.9]];
  for (let i = 1; i < k.length; i++) if (v <= k[i][0]) { const u = (v - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * u; }
  return 0.9;
}
// The logo: the display face blown up k times, then worked at one game pixel: stone faces in four hard bands
// with a lit top row, a gold rim (pale on the top and left edges, deep on the bottom and right), teal cracks
// through the stone, the corners clipped, a dark outline and a drop shadow. Made once per size.
const logoCache = new Map();
export function pixelLogo(k = 4) {
  let c = logoCache.get(k);
  if (c) return c;
  if (typeof document === 'undefined') return null;
  const G = glyphMask(GAME_TITLE, 1), pad = 3, W = G.w * k + pad * 2 + 2, H = G.h * k + pad * 2 + 2;
  const F = (fx, fy) => fx >= 0 && fy >= 0 && fx < G.w && fy < G.h && G.m[fy * G.w + fx] === 1;
  const ink = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gx = x - pad, gy = y - pad;
    if (gx < 0 || gy < 0) continue;
    const fx = Math.floor(gx / k), fy = Math.floor(gy / k);
    if (!F(fx, fy)) continue;
    // clip the outer corner of a font pixel whose two sides there are open
    const ix = gx - fx * k, iy = gy - fy * k, L = ix === 0, R = ix === k - 1, U = iy === 0, D = iy === k - 1;
    if ((L && U && !F(fx - 1, fy) && !F(fx, fy - 1)) || (R && U && !F(fx + 1, fy) && !F(fx, fy - 1)) || (L && D && !F(fx - 1, fy) && !F(fx, fy + 1)) || (R && D && !F(fx + 1, fy) && !F(fx, fy + 1))) continue;
    ink[y * W + x] = 1;
  }
  const I = (x, y) => x >= 0 && y >= 0 && x < W && y < H && ink[y * W + x] === 1;
  c = makeCanvas(W, H);
  const cx = c.getContext('2d'), img = cx.createImageData(W, H), D = img.data;
  const set = (x, y, h, a = 255) => { const v = hex(h), i = (y * W + x) * 4; D[i] = v[0]; D[i + 1] = v[1]; D[i + 2] = v[2]; D[i + 3] = a; };
  const STONE = ['#ece7da', '#cfc8b6', '#ada592', '#8c8473'], top0 = pad, hh = G.h * k;
  // a fixed scatter of cracks: short walks down through the stone, never on the rim
  let seed = 7331;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const crack = new Uint8Array(W * H);
  for (let n = 0; n < 26; n++) {
    let x = Math.floor(rnd() * W), y = top0 + Math.floor(rnd() * hh * 0.7);
    for (let s = 0; s < 7 + rnd() * 6; s++) {
      if (I(x, y) && I(x - 1, y) && I(x + 1, y) && I(x, y - 1) && I(x, y + 1)) crack[y * W + x] = s === 0 ? 2 : 1;
      y += 1; x += rnd() < 0.4 ? -1 : rnd() < 0.66 ? 1 : 0;
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (I(x, y)) {
      const up = !I(x, y - 1), dn = !I(x, y + 1), lf = !I(x - 1, y), rt = !I(x + 1, y);
      if (up) set(x, y, '#fff0c0');
      else if (dn) set(x, y, '#7a4614');
      else if (lf) set(x, y, '#e8b048');
      else if (rt) set(x, y, '#a8681e');
      else if (!I(x, y - 2)) set(x, y, '#f8f4ea');
      else if (crack[y * W + x]) set(x, y, crack[y * W + x] === 2 ? '#c8fff6' : '#3fb8ac');
      else if (crack[(y - 1) * W + x] || crack[y * W + x - 1]) set(x, y, '#6a6458');
      else { const f = (y - top0) / hh; set(x, y, STONE[Math.min(3, Math.floor(f * 4))]); }
      continue;
    }
    // the outline, then the shadow below and right
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (I(x + dx, y + dy)) { near = true; break; }
    if (near) { set(x, y, '#160c06'); continue; }
    if (I(x - 2, y - 2) || I(x - 1, y - 2) || I(x - 2, y - 1)) set(x, y, '#05070b', 150);
  }
  cx.putImageData(img, 0, 0);
  logoCache.set(k, c);
  return c;
}
// The filigree under the logo: twin gold rails out from a teal gem, with knobs, tightening scrolls and
// arrow tips, worked at one game pixel.
let ornCv = null;
function pixelOrnament(w) {
  if (ornCv && ornCv.width === w) return ornCv;
  const H = 13, c = ornCv = makeCanvas(w, H), x = c.getContext('2d'), m = (w / 2) | 0, cy = 6;
  const px = (X, Y, col) => { x.fillStyle = col; x.fillRect(X, Y, 1, 1); };
  const both = (dx, Y, col) => { px(m + dx, Y, col); px(m - dx, Y, col); };
  // rails: a dark line under a lit one, thinning to the tips
  for (let d = 6; d < m - 6; d++) { both(d, cy - 1, '#160c06'); both(d, cy, d < m * 0.7 ? '#f0c060' : '#c89038'); both(d, cy + 1, '#7a4614'); both(d, cy + 2, '#160c06'); }
  // arrow tips
  for (let k = 0; k < 5; k++) for (let y = -k; y <= k; y++) { const col = y === -k ? '#fff0c0' : y === k ? '#7a4614' : '#d8a040'; both(m - 2 - k, cy + y, col); }
  for (let y = -5; y <= 5; y++) both(m - 1, cy + y, Math.abs(y) === 5 ? '#160c06' : '#160c06');
  // knobs and scrolls along the rails
  for (const d of [20, Math.round(m * 0.55)]) {
    for (let y = -3; y <= 3; y++) for (let q = -1; q <= 1; q++) both(d + q, cy + y, Math.abs(y) === 3 || Math.abs(q) === 1 ? '#160c06' : y < 0 ? '#ffe090' : '#b07428');
  }
  // small studs between them: a gold diamond on the rail
  for (const d of [Math.round(m * 0.32), Math.round(m * 0.78)]) for (let y = -2; y <= 2; y++) for (let q = -2; q <= 2; q++) {
    const a = Math.abs(y) + Math.abs(q);
    if (a <= 2) both(d + q, cy + y, a === 2 ? '#160c06' : y < 0 || (y === 0 && q < 0) ? '#fff0c0' : '#c88a30');
  }
  // the gem
  for (let y = -4; y <= 4; y++) for (let q = -4; q <= 4; q++) {
    const a = Math.abs(y) + Math.abs(q);
    if (a > 4) continue;
    px(m + q, cy + y, a === 4 ? '#160c06' : a === 3 ? '#e8b048' : y < 0 && q < 1 ? '#c8fff6' : '#3fb8ac');
  }
  return c;
}

const hexCache = new Map();
function hex(h) { let v = hexCache.get(h); if (!v) { v = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; hexCache.set(h, v); } return v; }
