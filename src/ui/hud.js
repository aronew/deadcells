// Everything drawn over the world at full display resolution: bars, slots, minimap, prompts,
// floating numbers, menus and the title / death / victory screens.
import { clamp, lerp, TAU, easeOut, mixHex } from '../core/util.js';
import { T, isSolidTile, isLadderTile, isOneWayTile } from '../world/tiles.js';
import { RARITY, STATS, RITES } from '../game/items.js';
import { drawItemIcon } from '../game/props.js';
import { itemLines, itemTitle, GAME_TITLE } from '../game/game.js';
import { promptFor } from '../core/input.js';
import { VIEW_W, VIEW_H } from '../render/renderer.js';
import { makeCanvas } from '../render/terrain.js';

const UI_FONT = '"Trebuchet MS", "Segoe UI", "Helvetica Neue", Arial, sans-serif';
const TITLE_FONT = 'Georgia, "Palatino Linotype", "Times New Roman", serif';
const INK = '#e8edf4', DIM = '#8f9bb0', GOLD = '#ffd76a', TEAL = '#58d6c9', PANEL = 'rgba(8,11,17,0.9)';

export class Hud {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d'); this.s = 2;
    this.pulses = {}; this.mini = null; this.miniT = 0; this.miniLevel = null; this.hpLag = 1; this.bossLag = 1;
  }
  pulse(k) { this.pulses[k] = 1; }

  // ---- primitives (coordinates in 640x360 view units)
  font(size, kind = 'ui') { this.ctx.font = `${kind === 'title' ? '' : 'bold '}${Math.max(7, Math.round(size * this.s))}px ${kind === 'title' ? TITLE_FONT : UI_FONT}`; }
  text(str, x, y, size, color = INK, align = 'left', kind = 'ui', alpha = 1) {
    const c = this.ctx, S = this.s;
    this.font(size, kind); c.textAlign = align; c.textBaseline = 'alphabetic';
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
  width(str, size, kind = 'ui') { this.font(size, kind); return this.ctx.measureText(str).width / this.s; }
  icon(item, x, y, scale = 1) { const c = this.ctx, S = this.s; c.save(); c.scale(S, S); drawItemIcon(c, item, x, y, scale); c.restore(); }
  key(label, x, y, size = 6) {
    const w = Math.max(11, this.width(label, size) + 6);
    this.rect(x - w / 2, y - size - 2, w, size + 5, '#0b0f16', 0.92); this.rect(x - w / 2, y + 2, w, 1, '#3a4a60');
    this.text(label, x, y, size, '#dfe8f4', 'center');
    return w;
  }

  // ---- frame
  draw(g, dt) {
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    for (const k in this.pulses) this.pulses[k] = Math.max(0, this.pulses[k] - dt * 3);
    const playing = g.state === 'play' || g.state === 'dying';
    if (g.state !== 'title') this.worldTexts(g);
    if (playing) {
      this.vitals(g, dt); this.slots(g); this.minimap(g, dt); this.purse(g);
      if (g.boss && !g.boss.dead) this.bossBar(g, dt);
      if (!g.menu && !g.mapOpen) this.prompt(g);
      this.lowHealth(g);
    }
    this.toasts(g);
    if (g.banner && !g.menu && !g.mapOpen) this.banner(g.banner);
    if (g.mapOpen) this.fullMap(g);
    if (g.menu) this.menu(g);
    if (g.state === 'title') this.title(g);
    if (g.state === 'dead' || g.state === 'victory') this.summary(g);
    if (g.state === 'dying') this.rect(0, 0, VIEW_W, VIEW_H, '#000000', clamp((g.endT - 0.9) / 1.2, 0, 0.7));
    if (g.transition) { const tr = g.transition, k = tr.t / tr.dur; this.rect(0, 0, VIEW_W, VIEW_H, '#000000', clamp(k < 0.5 ? k * 2.2 : (1 - k) * 2.2, 0, 1)); }
  }

  worldTexts(g) {
    const R = g.renderer;
    for (const t of g.fx.texts) {
      const [x, y] = R.toScreen(t.x, t.y), k = t.life / t.max;
      const pop = t.crit ? 1 + 0.5 * clamp((k - 0.8) * 5, 0, 1) : 1;
      this.text(t.str, x, y, t.size * pop, t.color, 'center', 'ui', clamp(k * 3, 0, 1));
    }
  }

  vitals(g, dt) {
    const p = g.player, x = 10, y = 10, w = clamp(96 + p.maxHp * 0.42, 120, 250), h = 9;
    const frac = clamp(p.hp / p.maxHp, 0, 1);
    this.hpLag = Math.max(frac, lerp(this.hpLag, frac, 1 - Math.exp(-dt * 3)));
    this.rect(x - 2, y - 2, w + 4, h + 4, '#05070b', 0.9);
    this.rect(x, y, w, h, '#1a1216');
    this.rect(x, y, w * clamp(this.hpLag, 0, 1), h, '#7a2a22');
    if (p.rally > 0) this.rect(x + w * frac, y, w * clamp(p.rally / p.maxHp, 0, 1 - frac), h, '#e8c8a0', 0.55 + Math.sin(g.realTime * 10) * 0.15);
    this.rect(x, y, w * frac, h, p.curse > 0 ? '#c83a6a' : '#d8483a');
    this.rect(x, y, w * frac, 2, '#ff8a7a', 0.7);
    if (p.barrier > 0) this.rect(x, y + h - 2, w * clamp(p.barrier / p.maxHp, 0, 1), 2, '#c8d2e0');
    this.text(`${Math.max(0, Math.ceil(p.hp))} / ${p.maxHp}`, x + w / 2, y + 7.6, 6.5, '#ffffff', 'center');
    // flasks
    for (let i = 0; i < p.flaskMax; i++) {
      const fx0 = x + w + 9 + i * 13, full = i < p.flask;
      this.rect(fx0, y - 1, 9, 11, '#05070b', 0.9); this.rect(fx0 + 3, y - 3, 3, 3, '#05070b', 0.9);
      this.rect(fx0 + 1, y, 7, 9, full ? TEAL : '#1c2630'); if (full) this.rect(fx0 + 2, y + 1, 2, 3, '#c8fff6');
    }
    this.text(promptFor(g.input, 'heal'), x + w + 9 + p.flaskMax * 13 + 2, y + 8, 5.5, DIM);
    // scrolls read
    let sx = x;
    for (const id of ['fervor', 'cunning', 'resolve']) {
      this.rect(sx, y + 15, 5, 5, STATS[id].color); this.text(String(p.stats[id]), sx + 8, y + 20.5, 6.5, INK);
      sx += 24;
    }
    if (p.curse > 0) this.text(`CURSED  ${p.curse}`, sx + 4, y + 20.5, 6.5, '#ff5a8a', 'left', 'ui', 0.75 + Math.sin(g.realTime * 8) * 0.25);
    let ix = x;
    for (const [on, col, name] of [[p.st.burn > 0, '#ff8a3a', 'BURNING'], [p.st.poison > 0, '#9dff6a', 'POISONED'], [p.st.bleed > 0, '#e0405a', 'BLEEDING']]) if (on) { this.text(name, ix, y + 31, 5.5, col); ix += this.width(name, 5.5) + 8; }
  }

  slots(g) {
    // with thumbs on the glass the bottom corners are taken: the bar moves to the top centre
    const touch = g.input.touchActive && g.input.lastDevice === 'touch';
    const p = g.player, sz = touch ? 24 : 28, y = touch ? 6 : VIEW_H - 38, x0 = touch ? VIEW_W / 2 - (sz * 4 + 23) / 2 : 10;
    const defs = [[p.weapons[0], 'attack'], [p.weapons[1], 'alt'], [p.skills[0], 'skill1'], [p.skills[1], 'skill2']];
    defs.forEach(([it, act], i) => {
      const x = x0 + i * (sz + 5) + (i >= 2 ? 8 : 0);
      const col = it ? RARITY[it.rarity].color : '#2c3648';
      const active = p.atk && p.atk.item === it;
      this.panel(x, y, sz, sz, active ? '#ffffff' : col, 'rgba(8,11,17,0.82)');
      if (it) {
        this.icon(it, x + sz / 2, y + sz / 2 - 1, touch ? 1 : 1.15);
        if (it.ammoMax) {
          const pw = (sz - 4) / it.ammoMax;
          for (let k = 0; k < it.ammoMax; k++) this.rect(x + 2 + k * pw, y + sz - 4, Math.max(1, pw - 1), 2, k < it.ammo ? '#ffe9a8' : '#2c3648');
        }
        if (it.def.kind === 'skill' && it.cd > 0) {
          const k = clamp(it.cd / it.def.cd, 0, 1);
          this.rect(x + 1, y + 1 + (sz - 2) * (1 - k), sz - 2, (sz - 2) * k, '#05070b', 0.78);
          this.text(it.cd.toFixed(it.cd < 3 ? 1 : 0), x + sz / 2, y + sz / 2 + 3, 8, '#ffffff', 'center');
        }
        if (it.level > 1) this.text('+' + (it.level - 1), x + sz - 2, y + 8, 5.5, GOLD, 'right');
      }
      this.key(promptFor(g.input, act), x + sz / 2, y + sz + 8, 5.5);
    });
  }

  purse(g) {
    const p = g.player, x = VIEW_W - 10, y = 92;
    const b = this.pulses.brass || 0, r = this.pulses.res || 0;
    this.text(String(p.brass), x, y, 8 + b * 2, '#f0c860', 'right'); this.rect(x - this.width(String(p.brass), 8 + b * 2) - 9, y - 6, 5, 5, '#e0a83a');
    this.text(String(p.resonance), x, y + 12, 8 + r * 2, TEAL, 'right'); this.rect(x - this.width(String(p.resonance), 8 + r * 2) - 9, y + 6, 5, 5, TEAL);
    if (g.meta.resonance > 0) this.text(`banked ${g.meta.resonance}`, x, y + 21, 5, DIM, 'right');
  }

  buildMini(g) {
    const L = g.level;
    if (!this.mini || this.miniLevel !== L) { this.mini = makeCanvas(L.w, L.h); this.miniLevel = L; }
    const mc = this.mini.getContext('2d'), img = mc.createImageData(L.w, L.h), d = img.data;
    const pal = g.palette, open = hex(mixHex(pal.wallHi, '#8090a8', 0.35)), plat = hex(mixHex(pal.rim, '#ffffff', 0.2)), edge = hex(pal.rim);
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const i = y * L.w + x;
      if (!L.explored[i]) continue;
      const t = L.tiles[i]; let c = null;
      if (isSolidTile(t)) { if (!isSolidTile(L.tile(x, y - 1)) || !isSolidTile(L.tile(x, y + 1)) || !isSolidTile(L.tile(x - 1, y)) || !isSolidTile(L.tile(x + 1, y))) c = edge; }
      else if (isLadderTile(t) || isOneWayTile(t)) c = plat; else c = open;
      if (!c) continue;
      d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = c === edge ? 235 : c === plat ? 255 : 170;
    }
    mc.putImageData(img, 0, 0);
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
    const w = 112, h = 70, x = VIEW_W - w - 10, y = 10, z = 2.2;
    this.panel(x - 1, y - 1, w + 2, h + 2, '#2c3648', 'rgba(6,8,13,0.72)');
    const cx = p.x / T, cy = (p.y - 16) / T;
    c.save(); c.beginPath(); c.rect(x * S, y * S, w * S, h * S); c.clip();
    c.imageSmoothingEnabled = false;
    c.drawImage(this.mini, (x + w / 2 - cx * z) * S, (y + h / 2 - cy * z) * S, L.w * z * S, L.h * z * S);
    this.mapIcons(g, (wx, wy) => [x + w / 2 + (wx / T - cx) * z, y + h / 2 + (wy / T - cy) * z], false);
    c.restore();
    this.rect(x + w / 2 - 1.5, y + h / 2 - 1.5, 3, 3, '#ffffff', 0.6 + Math.sin(g.realTime * 8) * 0.4);
    this.text(promptFor(g.input, 'map'), x + 3, y + h - 3, 5, DIM);
  }

  bossBar(g, dt) {
    const b = g.boss, w = 300, x = (VIEW_W - w) / 2, y = VIEW_H - 26, frac = clamp(b.hp / b.maxHp, 0, 1);
    this.bossLag = Math.max(frac, lerp(this.bossLag, frac, 1 - Math.exp(-dt * 2.5)));
    this.text(b.def.name, VIEW_W / 2, y - 5, 9, INK, 'center', 'title');
    this.rect(x - 2, y - 2, w + 4, 10, '#05070b', 0.92);
    this.rect(x, y, w, 6, '#1a1216'); this.rect(x, y, w * this.bossLag, 6, '#f0e2b8'); this.rect(x, y, w * frac, 6, b.enraged ? '#ff7a2a' : '#c8402e'); this.rect(x, y, w * frac, 1.5, '#ff9a8a', 0.7);
    const marks = b.type === 'founder' ? [0.55] : [0.66, 0.33];
    for (const m of marks) this.rect(x + w * m - 0.5, y - 1, 1, 8, '#05070b');
    const pz = clamp(b.poise / b.def.poise, 0, 1);
    if (b.stun > 0) this.text('STAGGERED', VIEW_W / 2, y + 16, 6, GOLD, 'center'); else if (pz > 0.02) this.rect(x, y + 7, w * pz, 1.5, GOLD, 0.9);
  }

  prompt(g) {
    const pr = g.nearProp;
    if (!pr) return;
    const [sx, sy] = g.renderer.toScreen(pr.x, pr.y - pr.h - 8);
    const label = g.nearLabel, kw = promptFor(g.input, 'interact');
    if (pr.type === 'item') {
      const it = pr.item, lines = itemLines(it, g.player), title = itemTitle(it);
      let w = this.width(title, 8); for (const l of lines) w = Math.max(w, this.width(l, 6));
      w = Math.min(230, w + 14);
      const all = []; for (const l of lines) all.push(...this.wrap(l, w - 12, 6));
      const h = 20 + all.length * 8 + 12, x = clamp(sx - w / 2, 4, VIEW_W - w - 4), y = clamp(sy - h - 4, 4, VIEW_H - h - 4);
      this.panel(x, y, w, h, RARITY[it.rarity].color);
      this.text(title, x + 7, y + 12, 8, RARITY[it.rarity].color);
      all.forEach((l, i) => this.text(l, x + 7, y + 23 + i * 8, 6, l.startsWith('+') ? '#bfe8ff' : i === 0 ? INK : DIM));
      const ky = y + h - 5; const kwid = this.key(kw, x + 13, ky, 5.5); this.text(label, x + 13 + kwid / 2 + 4, ky, 6, pr.price && g.player.brass < pr.price ? '#ff7a6a' : INK);
      return;
    }
    const w = this.width(label, 6.5) + this.width(kw, 6) + 22, x = clamp(sx - w / 2, 4, VIEW_W - w - 4), y = clamp(sy - 14, 14, VIEW_H - 20);
    this.rect(x, y - 9, w, 14, '#05070b', 0.82);
    const kwid = this.key(kw, x + 4 + (this.width(kw, 6) + 6) / 2, y, 6);
    this.text(label, x + 8 + kwid, y, 6.5, INK);
  }

  lowHealth(g) {
    const p = g.player, f = p.hp / p.maxHp;
    if (f > 0.3 || p.dead) return;
    const c = this.ctx, W = this.cv.width, H = this.cv.height, a = (0.3 - f) / 0.3 * (0.35 + Math.sin(g.realTime * 6) * 0.12);
    const gr = c.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.7);
    gr.addColorStop(0, 'rgba(180,20,20,0)'); gr.addColorStop(1, `rgba(180,20,20,${clamp(a, 0, 0.6)})`);
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
  }

  toasts(g) {
    g.toasts.forEach((t, i) => {
      const a = clamp(Math.min(t.t, t.max - t.t) * 3, 0, 1), y = VIEW_H - 62 - (g.toasts.length - 1 - i) * 14;
      const w = this.width(t.text, 7) + 16;
      this.rect((VIEW_W - w) / 2, y - 9, w, 13, '#05070b', 0.7 * a);
      this.text(t.text, VIEW_W / 2, y, 7, INK, 'center', 'ui', a);
    });
  }

  banner(b) {
    const a = clamp(Math.min(b.t, 1) * 1.4, 0, 1), y = 84;
    const w = Math.max(this.width(b.title, 20, 'title'), this.width(b.sub || '', 7.5)) + 60;
    const c = this.ctx, S = this.s, gr = c.createLinearGradient((VIEW_W - w) / 2 * S, 0, (VIEW_W + w) / 2 * S, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.25, `rgba(0,0,0,${0.6 * a})`); gr.addColorStop(0.75, `rgba(0,0,0,${0.6 * a})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = gr; c.fillRect((VIEW_W - w) / 2 * S, (y - 22) * S, w * S, 40 * S);
    this.text(b.title, VIEW_W / 2, y, 20, b.boss ? '#ff9a7a' : '#f4ecd8', 'center', 'title', a);
    this.rect(VIEW_W / 2 - 40, y + 4, 80, 0.8, b.boss ? '#ff9a7a' : GOLD, a * 0.8);
    if (b.sub) this.text(b.sub, VIEW_W / 2, y + 14, 7.5, '#c8d2e0', 'center', 'ui', a);
  }

  fullMap(g) {
    const L = g.level, p = g.player, c = this.ctx, S = this.s, tp = g.teleport;
    this.buildMini(g);
    this.rect(0, 0, VIEW_W, VIEW_H, '#04060a', 0.86);
    const side = 150, mw = VIEW_W - side - 30, mh = VIEW_H - 60;
    const z = Math.min(mw / L.w, mh / L.h, 5), ox = 15 + (mw - L.w * z) / 2, oy = 40 + (mh - L.h * z) / 2;
    this.text(g.biome.name, 15, 24, 14, '#f4ecd8', 'left', 'title');
    this.text(tp ? `Choose a waystone  ·  ${promptFor(g.input, 'left')}/${promptFor(g.input, 'right')} select  ·  ${promptFor(g.input, 'confirm')} travel  ·  ${promptFor(g.input, 'cancel')} close` : `${promptFor(g.input, 'map')} / ${promptFor(g.input, 'cancel')} close`, 15, VIEW_H - 8, 6, DIM);
    c.imageSmoothingEnabled = false;
    c.drawImage(this.mini, ox * S, oy * S, L.w * z * S, L.h * z * S);
    const toXY = (wx, wy) => [ox + wx / T * z, oy + wy / T * z];
    this.mapIcons(g, toXY, true);
    const [px, py] = toXY(p.x, p.y - 16);
    this.rect(px - 2, py - 2, 4, 4, '#ffffff', 0.6 + Math.sin(g.realTime * 8) * 0.4);
    if (tp) {
      const d = tp.list[tp.sel], [tx, ty] = toXY(d.x, d.y - 12), r = 6 + Math.sin(g.realTime * 6) * 1.5;
      c.strokeStyle = TEAL; c.lineWidth = Math.max(1, S); c.strokeRect((tx - r) * S, (ty - r) * S, r * 2 * S, r * 2 * S);
    }
    // the sexton's ledger
    const x = VIEW_W - side - 6; let y = 24;
    this.panel(x - 6, 10, side + 2, VIEW_H - 30);
    this.text('LEDGER', x, y, 7, GOLD); y += 12;
    for (const id of ['fervor', 'cunning', 'resolve']) { this.rect(x, y - 5, 5, 5, STATS[id].color); this.text(`${STATS[id].name}  ${p.stats[id]}`, x + 9, y, 6.5, INK); y += 9; }
    y += 4; this.text('RITES', x, y, 7, GOLD); y += 10;
    if (!p.perks.size) { this.text('None yet.', x, y, 6, DIM); y += 9; }
    for (const id of p.perks) { this.text(RITES[id].name, x, y, 6.5, '#d8c0ff'); y += 8; for (const l of this.wrap(RITES[id].text, side - 12, 5.5)) { this.text(l, x, y, 5.5, DIM); y += 7; } y += 2; }
    y += 4; this.text('SIGILS', x, y, 7, GOLD); y += 10;
    this.text('Rootcall', x, y, 6.5, g.meta.sigils.rootcall ? TEAL : '#4a5464'); y += 9; this.text('Breaker', x, y, 6.5, g.meta.sigils.breaker ? TEAL : '#4a5464'); y += 13;
    this.text('LEGEND', x, y, 7, GOLD); y += 10;
    for (const [col, name] of [[TEAL, 'Waystone'], [GOLD, 'Way out'], ['#f0a83a', 'Chest'], ['#fff0b8', 'Scroll'], ['#ff9a4a', 'For sale']]) { this.rect(x, y - 4.5, 4, 4, col); this.text(name, x + 8, y, 6, DIM); y += 8; }
  }

  menu(g) {
    const m = g.menu, n = m.options.length;
    this.rect(0, 0, VIEW_W, VIEW_H, '#04060a', 0.72 * clamp(m.t * 6, 0, 1));
    const hint = `${promptFor(g.input, 'confirm')} choose${m.cancellable ? '  ·  ' + promptFor(g.input, 'cancel') + ' back' : ''}`;
    if (m.kind === 'cards') {
      const cw = 168, ch = 150, gap = 14, total = n * cw + (n - 1) * gap, x0 = (VIEW_W - total) / 2, y0 = 112;
      this.text(m.title, VIEW_W / 2, 66, 18, '#f4ecd8', 'center', 'title');
      if (m.sub) this.text(m.sub, VIEW_W / 2, 84, 7.5, DIM, 'center');
      m.options.forEach((o, i) => {
        const sel = i === m.sel, x = x0 + i * (cw + gap), y = y0 - (sel ? 6 : 0);
        this.panel(x, y, cw, ch, sel ? (o.color || GOLD) : '#2c3648', sel ? 'rgba(16,21,31,0.97)' : PANEL);
        if (sel) this.rect(x, y, cw, 3, o.color || GOLD);
        this.text(o.label, x + cw / 2, y + 26, 10, o.color || INK, 'center', 'title');
        let ty = y + 46;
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
    this.panel(x, y, w, h, '#3a4a60');
    this.text(m.title, x + w / 2, y + 20, 14, '#f4ecd8', 'center', 'title');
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
      this.rect(x + 8, ty, w - 16, r.h, sel ? '#18202e' : '#0c1018'); if (sel) this.rect(x + 8, ty, 2, r.h, GOLD);
      let lx = x + 18;
      if (o.item) { this.icon(o.item, x + 26, ty + r.h / 2, 1.1); lx = x + 46; }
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
    const gr = c.createLinearGradient(0, 0, 0, VIEW_H * S);
    gr.addColorStop(0, 'rgba(3,5,9,0.9)'); gr.addColorStop(0.5, 'rgba(3,5,9,0.45)'); gr.addColorStop(1, 'rgba(3,5,9,0.85)');
    c.fillStyle = gr; c.fillRect(0, 0, VIEW_W * S, VIEW_H * S);
    this.font(54, 'title'); c.textAlign = 'center';
    const sp = 10 * S, str = GAME_TITLE; let tw = 0; for (const ch of str) tw += c.measureText(ch).width + sp; tw -= sp;
    let x = VIEW_W / 2 * S - tw / 2;
    for (const ch of str) {
      const cw = c.measureText(ch).width;
      c.textAlign = 'left'; c.fillStyle = 'rgba(0,0,0,0.8)'; c.fillText(ch, x + 2 * S, 118 * S + 2 * S);
      const g2 = c.createLinearGradient(0, 78 * S, 0, 120 * S); g2.addColorStop(0, '#fff6dc'); g2.addColorStop(0.55, '#e0b860'); g2.addColorStop(1, '#8a5a2a');
      c.fillStyle = g2; c.fillText(ch, x, 118 * S); x += cw + sp;
    }
    this.rect(VIEW_W / 2 - 110, 128, 220, 0.8, GOLD, 0.7);
    this.text('A drowned citadel. A bell that will not stop. Die, and it all moves.', VIEW_W / 2, 143, 7.5, '#c8d2e0', 'center');
    this.text(g.input.lastDevice === 'touch' ? 'Tap to rise' : g.input.lastDevice === 'pad' ? `Press  ${promptFor(g.input, 'confirm')}  to rise` : 'Press  SPACE  or click to rise', VIEW_W / 2, 196, 10, '#ffffff', 'center', 'ui', 0.55 + Math.sin(t * 3) * 0.45);
    const st = g.meta.stats;
    if (st.runs > 0) this.text(`Lives spent ${st.runs}   ·   Bells silenced ${st.wins}   ·   Resonance banked ${g.meta.resonance}   ·   Sigils ${(g.meta.sigils.rootcall ? 1 : 0) + (g.meta.sigils.breaker ? 1 : 0)}/2`, VIEW_W / 2, 214, 6.5, DIM, 'center');
    const rows = g.input.lastDevice === 'pad'
      ? [['Stick', 'Move / climb'], ['A', 'Jump'], ['B', 'Roll'], ['X / Y', 'Weapons'], ['LT / RT', 'Skills'], ['LB', 'Heal'], ['RB', 'Interact'], ['Back', 'Map']]
      : g.input.lastDevice === 'touch'
      ? [['Pad', 'Move / climb / look'], ['JUMP', 'Jump (twice in the air)'], ['ROLL', 'Roll through attacks'], ['ATK  ALT', 'Weapons (hold a shield to block)'], ['S1  S2', 'Skills'], ['HEAL', 'Heal'], ['USE', 'Interact'], ['MAP', 'Map']]
      : [['A D / arrows', 'Move'], ['W S', 'Climb / look / drop'], ['Space', 'Jump (twice in the air)'], ['Shift', 'Roll through attacks'], ['J  K', 'Weapons (hold a shield to block)'], ['Q  R', 'Skills'], ['F', 'Heal'], ['E', 'Interact'], ['Tab', 'Map']];
    const col = Math.ceil(rows.length / 2), bx = VIEW_W / 2 - 190, by = 246;
    this.panel(bx - 10, by - 14, 400, col * 11 + 22, '#2c3648', 'rgba(6,8,13,0.7)');
    rows.forEach(([k, v], i) => { const cx = bx + (i >= col ? 200 : 0), cy = by + (i % col) * 11; this.text(k, cx, cy, 6.5, GOLD); this.text(v, cx + 62, cy, 6.5, INK); });
    const dj = g.input.lastDevice === 'touch' ? 'Pad down + JUMP' : g.input.lastDevice === 'pad' ? 'Down + A' : 'S + Space';
    this.text(`${dj} drops through platforms  ·  ${dj} in the air plunges`, VIEW_W / 2, by + col * 11 + 2, 6, DIM, 'center');
  }

  summary(g) {
    const s = g.summary; if (!s) return;
    const a = clamp(g.endT * 1.5, 0, 1);
    this.rect(0, 0, VIEW_W, VIEW_H, s.win ? '#06090f' : '#0a0406', 0.8 * a + (g.state === 'dead' ? 0.1 : 0));
    this.text(s.title, VIEW_W / 2, 92, 26, s.win ? '#ffe9a8' : '#e0503a', 'center', 'title', a);
    this.rect(VIEW_W / 2 - 90, 102, 180, 0.8, s.win ? GOLD : '#e0503a', a * 0.8);
    s.lines.forEach(([k, v], i) => {
      const y = 128 + i * 15; this.text(k, VIEW_W / 2 - 8, y, 7.5, DIM, 'right', 'ui', a);
      const lines = this.wrap(v, 250, 7.5); this.text(lines[0], VIEW_W / 2 + 8, y, 7.5, INK, 'left', 'ui', a);
    });
    const y = 128 + s.lines.length * 15 + 16;
    this.wrap(s.tip, 420, 7).forEach((l, i) => this.text(l, VIEW_W / 2, y + i * 10, 7, s.win ? '#c8d2e0' : '#c8a8a0', 'center', 'ui', a));
    if (g.endT > 0.8) this.text(`${g.input.lastDevice === 'touch' ? 'Tap to' : promptFor(g.input, 'confirm') + ' '} ${s.win ? 'begin again' : 'rise again'}`, VIEW_W / 2, y + 44, 9, '#ffffff', 'center', 'ui', 0.55 + Math.sin(g.realTime * 3) * 0.45);
  }
}

const hexCache = new Map();
function hex(h) { let v = hexCache.get(h); if (!v) { v = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; hexCache.set(h, v); } return v; }
