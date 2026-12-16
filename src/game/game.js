// The run: biome to biome, death to death. Owns the world state and the rules that tie it together.
import { RNG, clamp } from '../core/util.js';
import { T, F_VINE } from '../world/tiles.js';
import { BIOMES, FIRST_BIOME } from '../world/biomes.js';
import { DIFFICULTY, MAX_DIFFICULTY, diffStep, exitsAt, restMinutes } from '../world/world.js';
import { LORE_BY_ID, LORE_TOTAL } from '../world/lore.js';
import { heroLife } from './scaling.js';
// the hero's health once a scroll of this stat is read (the kit's multiplied life tables)
const lifeAfter = (p, id) => Math.round(heroLife({ ...p.stats, [id]: p.stats[id] + 1 }) * (p.perks.has('glassbell') ? 0.75 : 1));
import { generateLevel, growVine } from '../world/levelgen.js';
import { Level } from '../world/level.js';
import { Fx } from './fx.js';
import { Player } from './player.js';
import { Enemy } from './enemies.js';
import { Boss } from './bosses.js';
import { Prop, hasPropType } from './props.js';
import { ITEMS, RARITY, STATS, RITES, AFFIXES, makeItem, rollLoot, itemPower, itemPrice } from './items.js';
import { LOOT, forgeChances, forgeStepCost, prettify } from '../world/loot.js';
import { makeShot, updateProjectiles, updateZones, updateTraps, updatePickups, floorBelow, dropResonance, dropGems, dropBlueprint } from './entities.js';
import { promptFor } from '../core/input.js';
import { itemArtKey } from '../render/art.js';

export const GAME_TITLE = 'TOLLBOUND';
const START_POOL = ['sabre', 'bow', 'buckler', 'firepot', 'snare', 'fangs', 'needle', 'knives'];

// Permanent things the Tuner sells for resonance.
export const UNLOCKS = [
  { id: 'flask2', name: 'Second Draught', desc: 'Carry one more healing flask.', cost: 20 },
  { id: 'flask3', name: 'Third Draught', desc: 'Carry one more healing flask.', cost: 60, needs: 'flask2' },
  { id: 'flask4', name: 'Fourth Draught', desc: 'Carry one more healing flask.', cost: 120, needs: 'flask3' },   // [m] 0-4 charges
  { id: 'purse', name: 'Sewn Purse', desc: 'Begin each life with 1,000 brass.', cost: 15 },
  { id: 'heirloom', name: 'Heirloom Edge', desc: 'Begin each life with a Fine sabre.', cost: 40 },
  { id: 'rite', name: 'First Rite', desc: 'Begin each life with one random rite.', cost: 80 },
  // blueprints: the Tuner can only make what you have found (enemies drop them; see world/loot.js)
  ...Object.keys(ITEMS).filter((id) => !START_POOL.includes(id)).map((id) => ({ id: 'bp_' + id, item: id, name: ITEMS[id].name, desc: 'Adds it to the citadel. ' + ITEMS[id].blurb, cost: ITEMS[id].tier >= 2 ? 30 : 15 })),
];
const FORGE_TEXT = ['Shop and found gear rolls one quality higher', 'Upgraded gear rolls a second quality higher', 'Twice-upgraded gear rolls a third time'];

const SIGIL_TEXT = {
  rootcall: ['SIGIL OF ROOTCALL', 'Sleeping roots will climb for you - in this life and every one after.'],
  breaker: ['SIGIL OF THE BREAKER', 'Plunge onto cracked floors (down + attack in the air) to shatter them. Forever.'],
};
const TIPS = [
  'Lost health lingers as a pale bar. Strike back quickly to win it home.',
  'A yellow glint can be parried or rolled. A red one can only be dodged.',
  'Every weapon crits in its own way. Read the card, then fight to its rule.',
  'Melee hits refill your ranged ammunition and shorten skill cooldowns.',
  'Roll or strike through a door to stun whoever waits behind it.',
  'Cracked walls hide rooms. Hit anything that looks wrong.',
  'Unbanked resonance is lost when you die. The Tuner keeps it safe.',
  'Down + attack in the air, or down twice, is a plunge. From a floor up it hits twice as wide.',
  'A long fall costs no health, but a hard landing stuns you. Roll as you land to shake most of it off.',
  'Bulwarks block from the front. Roll behind, break the guard, or use something that ignores shields.',
  'Drop through thin platforms with down + jump.',
];

export function itemLines(item, player) {
  const d = item.def, out = [];
  const pw = itemPower(item, player);
  const stat = d.stats.map((s) => STATS[s].name).join(' / ');
  if (d.kind === 'shield') out.push(`Blocks ${Math.round((item.affixes.includes('bastion') ? 0.9 : d.block) * 100)}%  ·  ${stat}`);
  else if (d.kind === 'skill') out.push(`${pw ? pw + ' damage  ·  ' : ''}${d.cd}s cooldown  ·  ${stat}`);
  else out.push(`${pw}${d.moves[0].shot && d.moves[0].shot.count ? ' x' + d.moves[0].shot.count : ''} damage  ·  ${d.ammo ? d.ammo + ' shots  ·  ' : ''}${stat}`);
  out.push(d.critText || d.blurb);
  if (item.quality) out.push(`Upgraded ${'+'.repeat(item.quality)}: fights as ${item.quality * 2} levels higher`);
  for (const a of item.affixes) out.push('+ ' + AFFIXES[a].text);
  return out;
}
export const itemTitle = (item) => `${item.rarity ? RARITY[item.rarity].name + ' ' : ''}${item.def.name}${item.level > 1 ? '  ' + roman(item.level) : ''}${item.quality ? ' ' + '+'.repeat(item.quality) : ''}`;
function roman(n) { return ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][n] || String(n); }

export class Game {
  constructor({ input, audio, renderer, storage }) {
    this.input = input; this.audio = audio; this.renderer = renderer; this.storage = storage;
    this.fx = new Fx();
    this.meta = this.loadMeta();
    this.audio.setMuted(!!this.meta.muted);
    this.state = 'title'; this.menu = null; this.mapOpen = false; this.teleport = null;
    this.time = 0; this.realTime = 0; this.frozen = false;
    this.toasts = []; this.banner = null; this.transition = null; this.summary = null; this.boss = null;
    this.enemies = []; this.props = []; this.projectiles = []; this.zones = []; this.traps = []; this.pickups = [];
    this.hud = { pulse() {} };
    this.trials = []; this.timedDoors = []; this.reading = null;
    this.run = this.blankRun();
    this.player = new Player(this);
    this.loadBiome('lull', true);
  }

  // ------------------------------------------------------------ persistence
  loadMeta() {
    const base = { v: 1, sigils: {}, unlocked: [], found: [], lore: [], forge: [0, 0, 0], difficulty: 0, maxDifficulty: 0, upgrades: {}, resonance: 0, muted: false, stats: { runs: 0, wins: 0, kills: 0, best: 0, bosses: 0 } };
    try {
      const raw = this.storage.get();
      if (raw) {
        const m = { ...base, ...JSON.parse(raw) };
        m.stats = { ...base.stats, ...(m.stats || {}) };
        for (const id of m.unlocked) if (!m.found.includes(id)) m.found.push(id);   // saves from before blueprints dropped
        return m;
      }
    } catch (e) { /* fresh start */ }
    return base;
  }
  saveMeta() { try { this.storage.set(JSON.stringify(this.meta)); } catch (e) { /* storage unavailable: progress lasts for this session */ } }
  lootPool() { return Object.keys(ITEMS).filter((id) => START_POOL.includes(id) || this.meta.unlocked.includes(id)); }
  forgeChances() { return forgeChances(this.meta.forge); }
  // Every item a level gives goes through here: its loot level from world/loot.js, the forge's upgrades.
  rollItem(level, opts = {}) { return rollLoot(new RNG((Math.random() * 1e9) | 0), this.lootPool(), level, { forge: this.forgeChances(), ...opts }); }

  // ------------------------------------------------------------ run flow
  blankRun() { return { seed: (Math.random() * 2 ** 31) | 0, tier: 1, stage: 0, kills: 0, brass: 0, hitsTaken: 0, noHitKills: 0, time: 0, secrets: 0, path: [], pending: null, forged: 0, shopStreak: 0, altarMisses: 0, pairBias: LOOT.pairBias.slice(), difficulty: 0, levelStart: null, lastLevelTime: -1, seen: {} }; }
  startRun() {
    const up = this.meta.upgrades;
    this.run = this.blankRun();
    this.run.difficulty = Math.min(this.meta.difficulty || 0, this.meta.maxDifficulty || 0);
    this.state = 'play'; this.summary = null; this.boss = null;
    const p = this.player = new Player(this);
    p.flaskMax = 1 + (up.flask2 ? 1 : 0) + (up.flask3 ? 1 : 0) + (up.flask4 ? 1 : 0); p.flask = p.flaskMax;
    p.weapons[0] = makeItem('sabre', 1, up.heirloom ? 1 : 0);
    p.brass = up.purse ? 1000 : 0;
    if (up.rite) { const ids = Object.keys(RITES); p.perks.add(ids[(Math.random() * ids.length) | 0]); }
    p.recalc(); p.hp = p.maxHp;
    this.meta.stats.runs++; this.saveMeta();
    this.loadBiome(FIRST_BIOME);
    // a first choice: reach, or a guard
    const s = this.level.playerStart, L = this.level;
    const clear = (x) => !L.solidAtPx(x, s.y - 8) && !L.solidAtPx(x, s.y - 30) && L.solidAtPx(x, s.y + 6);
    const side = clear(s.x + 52) && clear(s.x + 92) ? 1 : -1;
    this.props.push(new Prop(this, { type: 'item', x: s.x + side * 52, y: s.y, item: makeItem('bow', 1, 0) }));
    this.props.push(new Prop(this, { type: 'item', x: s.x + side * 92, y: s.y, item: makeItem('buckler', 1, 0) }));
    p.facing = side;
    // the control hint: the HUD drops each action from it once done, and lets it go when all are (or after 12 s)
    if (this.meta.stats.runs <= 2) { this.toast(`${promptFor(this.input, 'left')}/${promptFor(this.input, 'right')} move · ${promptFor(this.input, 'jump')} jump · ${promptFor(this.input, 'roll')} roll · ${promptFor(this.input, 'attack')} strike · ${promptFor(this.input, 'interact')} take`, 12); this.toasts[this.toasts.length - 1].controls = true; }
  }
  loadBiome(id, title = false) {
    const biome = BIOMES[id], run = this.run, p = this.player;
    // the run clock per level: the rest stop's challenge door reads how long the level before took
    if (biome.rest) run.lastLevelTime = run.levelStart !== null ? run.time - run.levelStart : -1;
    else run.levelStart = run.time;
    if (!biome.rest) { run.tier = biome.tier; run.stage = biome.depth + 1; run.path.push(id); this.meta.stats.best = Math.max(this.meta.stats.best, run.stage); }
    const seed = (run.seed + run.path.length * 9973 + (biome.rest ? 7 : 0)) >>> 0;
    const prevDepth = Math.max(0, run.stage - 1);
    const data = generateLevel(biome, seed, { sigils: this.meta.sigils, found: this.meta.found, altarMisses: run.altarMisses, difficulty: run.difficulty || 0, restMinutes: restMinutes(prevDepth), restDepth: prevDepth, seen: run.seen });
    // the run's template history: later biomes lean away from rooms already met (levelgen CROSS_PENALTY)
    if (!biome.rest) { run.seen ||= {}; for (const [k, n] of Object.entries(data.templates || {})) run.seen[k] = (run.seen[k] || 0) + n; }
    const L = this.level = new Level(data, biome);
    if (!biome.rest && !biome.boss) run.altarMisses = data.loot.altar ? 0 : run.altarMisses + 1;
    this.palette = biome.palette; this.biome = biome;
    this.enemies = []; this.props = []; this.projectiles = []; this.zones = []; this.traps = []; this.pickups = [];
    this.timedDoors = []; this.reading = null;
    // [m] triggered doors: the trial arenas of this level (struct.js addTrialRoom)
    this.trials = L.rooms.filter((r) => (r.flags || []).includes('trial'));
    for (const r of this.trials) r.trial = 'idle';
    this.fx.clear(); this.boss = null; this.nearProp = null; this.nearLabel = null; this.mapOpen = false; this.teleport = null;
    p.x = L.playerStart.x; p.y = L.playerStart.y; p.reset(); p.facing = L.playerStart.facing || 1;
    const shopRng = new RNG(seed ^ 0x5bd1);
    const pool = this.lootPool(), forge = this.forgeChances();
    // [m] each shop is a weapon shop with chance 0.5 + 0.25 x streak, else a skill shop; the streak
    // moves against the kind just picked, so shops rarely repeat
    const shopKind = new Map();
    const kindOf = (room) => {
      if (!shopKind.has(room)) {
        const weapon = shopRng.next() < LOOT.weaponShop + LOOT.shopStreak * run.shopStreak;
        run.shopStreak = clamp(run.shopStreak + (weapon ? -1 : 1), -2, 2);
        shopKind.set(room, weapon ? 'weapon' : 'skill');
      }
      return shopKind.get(room);
    };
    for (const s of L.spawns) {
      switch (s.type) {
        case 'enemy': this.enemies.push(new Enemy(this, s.enemy, { ...s, y: s.air ? s.y - 8 : s.y, guardian: s.guardian && !this.meta.sigils[s.guardian] ? s.guardian : null })); break;
        case 'boss': { const b = new Boss(this, s.boss, s); this.enemies.push(b); break; }
        case 'brass': if (s.amount > 0) this.pickups.push({ type: 'pile', x: s.x, y: s.y, amount: s.amount, t: 0 }); break;
        case 'gem': this.pickups.push({ type: 'gem', x: s.x, y: s.y, amount: s.amount, size: s.size, t: 0 }); break;
        case 'food': this.pickups.push({ type: 'food', x: s.x, y: s.y, t: 0 }); break;
        case 'shopItem': {
          const item = rollLoot(shopRng, pool, Math.max(1, s.level), { group: kindOf(s.room), forge, exclude: this.props.filter((q) => q.type === 'item' && q.price).map((q) => q.item.id) });
          this.props.push(new Prop(this, { type: 'item', x: s.x, y: s.y, room: s.room, item, price: itemPrice(item) }));
          break;
        }
        case 'altar': {     // [m] the legendary altar
          const item = rollLoot(shopRng, pool, s.level, { group: 'weapon', legendary: true, forge });
          this.props.push(new Prop(this, { type: 'item', x: s.x, y: s.y, room: s.room, item, stand: true }));
          break;
        }
        case 'window': break;
        default: if (hasPropType(s.type)) this.props.push(new Prop(this, s));
      }
    }
    // portals
    for (const ex of L.exits) {
      if (biome.rest) {
        const pend = run.pending ? run.pending[ex.index] : null;
        if (title || !pend) continue;
        const pr = new Prop(this, { type: 'exit', x: ex.x, y: ex.y, room: ex.room, exit: ex, dest: pend.to });
        pr.sealed = !!pend.gate && !this.meta.sigils[pend.gate]; pr.gate = pend.gate;
        this.props.push(pr);
      } else this.props.push(new Prop(this, { type: 'exit', x: ex.x, y: ex.y, room: ex.room, exit: ex, dest: biome.final ? 'victory' : biome.boss ? 'lull' : ex.to }));
    }
    this.renderer.setLevel(this);
    L.reveal(p.x, p.y - 16, 12);
    if (!title) {
      this.banner = { title: biome.name, sub: biome.blurb, t: 3.6 };
      if (biome.boss) { this.calmSpec = { ...biome.music, bpm: 66, boss: false, calm: true }; this.audio.setMusic(this.calmSpec); }
      else this.audio.setMusic(biome.music);
    } else this.audio.setMusic(biome.music);
    this.saveMeta();
  }
  destName(id) { return id === 'victory' ? 'the open sky' : BIOMES[id] ? BIOMES[id].name : 'the dark'; }
  fadeTo(action, dur = 0.7) { if (!this.transition) this.transition = { t: 0, dur, action, done: false }; }
  takeExit(pr) {
    const biome = this.biome;
    if (pr.sealed) { this.toast(pr.gate === 'breaker' ? 'Sealed. This way opens to the Sigil of the Breaker.' : 'Sealed. This way opens to the Sigil of Rootcall.'); this.audio.play('deny'); return; }
    this.audio.play('portal');
    if (biome.final) { this.fadeTo(() => this.victory(), 1.2); return; }
    if (biome.rest) { const dest = pr.dest; this.fadeTo(() => this.loadBiome(dest)); return; }
    // a boss fans out to every biome of the next band (world.js); a biome's exit leads to one
    this.run.pending = biome.boss ? exitsAt(biome, this.run.difficulty || 0) : [biome.exits[pr.exit.index] || biome.exits[0]];
    this.fadeTo(() => this.loadBiome('lull'));
  }
  onPlayerDeath() {
    const p = this.player, run = this.run;
    this.state = 'dying'; this.endT = 0;
    this.audio.setMusic(null);
    this.meta.stats.kills += run.kills;
    this.summary = { title: 'THE BELL TOLLS FOR YOU', win: false, lines: [
      ['Fell in', this.biome.rest ? 'The Lull' : this.biome.name], ['Depth', `${Math.max(0, run.stage - 1)} of 8   ·   ${DIFFICULTY.names[run.difficulty || 0]}`], ['Slain', String(run.kills)], ['Brass gathered', String(run.brass)],
      ['Resonance lost', String(p.resonance)], ['Time', fmtTime(run.time)],
    ], tip: TIPS[(Math.random() * TIPS.length) | 0] };
    this.saveMeta();
  }
  victory() {
    const p = this.player, run = this.run;
    this.state = 'victory'; this.endT = 0;
    this.meta.stats.wins++; this.meta.stats.kills += run.kills; this.meta.resonance += p.resonance;
    // [m] beating the final boss opens the next difficulty step
    const d = run.difficulty || 0, opened = d >= (this.meta.maxDifficulty || 0) && d < MAX_DIFFICULTY;
    if (opened) { this.meta.maxDifficulty = d + 1; this.meta.difficulty = d + 1; }
    // a full run is nine levels: the route wraps onto as many rows as it needs
    const route = [];
    for (const n of run.path.map((id) => BIOMES[id].name.replace('The ', ''))) {
      if (route.length && (route[route.length - 1] + ' > ' + n).length <= 52) route[route.length - 1] += ' > ' + n; else route.push(n);
    }
    this.summary = { title: 'THE BELL IS SILENT', win: true, lines: [
      ...route.map((r, i) => [i ? '' : 'Route', r + (i < route.length - 1 ? ' >' : '')]), ['Toll', DIFFICULTY.names[d]], ['Slain', String(run.kills)], ['Blows taken', String(run.hitsTaken)],
      ['Resonance banked', String(p.resonance)], ['Time', fmtTime(run.time)],
    ], tip: opened ? `The ${DIFFICULTY.names[d + 1]} is open: more elites, deeper loot, a drier fountain.` : 'The citadel will rise again, reshuffled. Other roads are still sealed.' };
    p.resonance = 0;
    this.audio.setMusic(null); this.audio.play('victory');
    this.saveMeta();
  }
  toTitle() {
    this.state = 'title'; this.summary = null; this.run = this.blankRun(); this.player = new Player(this);
    this.loadBiome('lull', true);
  }

  // ------------------------------------------------------------ helpers the world calls
  shoot(o) { const s = makeShot(o); this.projectiles.push(s); return s; }
  addZone(z) { this.zones.push(z); }
  addTrap(t) { for (let i = this.traps.length - 1; i >= 0; i--) if (this.traps[i].type === t.type) this.traps.splice(i, 1); this.traps.push(t); }
  groundAt(x, y) { return floorBelow(this.level, x, y); }
  toast(text, t = 4) { if (this.toasts.length && this.toasts[this.toasts.length - 1].text === text) { this.toasts[this.toasts.length - 1].t = t; return; } this.toasts.push({ text, t, max: t }); if (this.toasts.length > 3) this.toasts.shift(); }
  dropItem(item, x, y, opts = {}) { const pr = new Prop(this, { type: 'item', x, y: this.groundAt(x, y - 12), item, pop: true, ...opts }); this.props.push(pr); return pr; }
  // A lore stone: its lines on screen until the hero walks off; the first read is remembered.
  readLore(id) {
    const l = LORE_BY_ID[id];
    if (!l) return;
    const m = this.meta;
    m.lore = m.lore || [];
    const fresh = !m.lore.includes(id);
    if (fresh) { m.lore.push(id); this.saveMeta(); this.audio.play('scroll', 0.6); }
    const pr = this.nearProp;
    this.reading = { title: l.title, text: l.text, rarity: l.rarity, x: pr ? pr.x : this.player.x, t: 0, note: fresh ? `Lore ${m.lore.length} of ${LORE_TOTAL}` : null };
  }
  // [m] triggered doors: once the hero is inside a trial arena (clear of its doorways) while
  // enemies stand in it, bars drop on every link; they rise when none is left. A two-minute
  // fallback lifts them if an enemy is stuck somewhere it cannot be reached.
  updateTrials(dt) {
    const p = this.player;
    for (const r of this.trials) {
      if (r.trial === 'done') continue;
      const inside = (e) => e.x > r.x * T && e.x < (r.x + r.w) * T && e.y > r.y * T && e.y <= (r.y + r.h) * T;
      const gates = this.props.filter((q) => q.type === 'trialGate' && q.room === r.id);
      const foes = this.enemies.filter((e) => !e.dead && inside(e));
      if (r.trial === 'idle') {
        if (!inside(p) || gates.some((q) => Math.abs(q.x - p.x) < T * 1.6)) continue;
        if (!foes.length) { r.trial = 'done'; continue; }
        r.trial = 'sealed'; r.trialT = 0;
        for (const q of gates) q.blocker.open = false;
        this.toast('The bars drop. Clear the room.');
      } else if ((r.trialT += dt) > 120 || !foes.length) {
        r.trial = 'done';
        for (const q of gates) q.blocker.open = true;
        this.toast('The bars rise.'); this.audio.play('portal', 0.6);
      }
    }
  }
  onSecretFound() { this.run.secrets++; this.toast('A hidden room.'); this.audio.play('scroll', 0.7); }
  onEliteDeath(e) {
    // its item is in e.carry and drops with the rest of what it held (enemies.js)
    if (e.guardian && !this.meta.sigils[e.guardian]) this.props.push(new Prop(this, { type: 'sigil', x: e.x + 26, y: this.groundAt(e.x + 26, e.y - 12), sigil: e.guardian }));
    this.fx.slow(0.5, 0.35); this.fx.addShake(8);
  }
  startBoss(b) {
    this.boss = b;
    for (const pr of this.props) if (pr.type === 'bossDoor') { pr.blocker.open = false; pr.locked = true; }
    this.banner = { title: b.def.name, sub: b.def.title, t: 3.2, boss: true };
    this.audio.setMusic(this.biome.music); this.audio.play('bell', 1, 0.5);
    this.fx.addShake(6);
  }
  onBossDeath(b) {
    const p = this.player;
    this.boss = null;
    for (const pr of this.props) if (pr.type === 'bossDoor') { pr.blocker.open = true; pr.locked = false; }
    for (const ex of this.level.exits) ex.locked = false;
    for (let i = this.projectiles.length - 1; i >= 0; i--) if (this.projectiles[i].owner === 'enemy') this.projectiles.splice(i, 1);
    this.zones.length = 0;
    this.fx.slow(1.8, 0.2); this.fx.stop(0.3); this.fx.addShake(14); this.fx.flash('#ffffff', 0.7);
    this.fx.burst(b.x, b.y - b.h / 2, 60, { colors: [b.def.blood, '#ffffff', '#ffe9a8'], speed: 320, life: 1.4, size: 3.4, gravity: 300, glow: true });
    for (let k = 0; k < 3; k++) this.fx.ring(b.x, b.y - b.h / 2, { r: 90 + k * 60, color: b.def.blood, life: 0.5 + k * 0.2, width: 4 });
    this.audio.play('killBig'); this.audio.play('bell', 1, 0.5);
    this.audio.setMusic(this.calmSpec);
    this.meta.stats.bosses++;
    // [m] the level's whole gold budget bursts out as gems; resonance 20 / 40; the boss's blueprint
    dropResonance(this, b.x, b.y - b.h / 2, b.currency || LOOT.bossCurrency[b.type] || 20);
    dropGems(this, b.x, b.y - b.h / 2, b.gems || []);
    if (b.blueprint) dropBlueprint(this, b.x, b.y - b.h / 2, b.blueprint);
    this.dropItem(this.rollItem(b.lootLevel || this.level.loot.lootLevel + LOOT.bonus.boss), b.x - 30, b.y);
    for (const dx of [30, 62]) this.props.push(new Prop(this, { type: 'scroll', x: clamp(b.x + dx, b.arena.x0, b.arena.x1), y: this.groundAt(clamp(b.x + dx, b.arena.x0, b.arena.x1), b.y - 12) }));
    p.heal(Math.round(p.maxHp * 0.3)); p.flask = Math.min(p.flaskMax, p.flask + 1);
    this.banner = { title: b.def.name.replace('The ', 'THE ').toUpperCase() + ' FALLS', sub: 'The way on is open.', t: 4 };
    this.saveMeta();
  }
  takeSigil(pr) {
    pr.dead = true;
    this.meta.sigils[pr.sigil] = true; this.saveMeta();
    const txt = SIGIL_TEXT[pr.sigil];
    this.banner = { title: txt[0], sub: txt[1], t: 6 };
    this.audio.play('sigil'); this.fx.flash('#58d6c9', 0.5); this.fx.ring(pr.x, pr.y - 20, { r: 160, color: '#58d6c9', life: 0.8, width: 4 }); this.fx.slow(0.6, 0.4);
    if (pr.sigil === 'rootcall') {
      const L = this.level;
      for (const s of L.spawns) if (s.type === 'root' && !s.grown) { growVine(L, s); for (let y = s.cy; y > 0 && (L.flags[y * L.w + s.cx] & F_VINE); y--) L.touch(s.cx, y); }
      for (const q of this.props) if (q.type === 'root') q.grown = true;
    }
  }

  // ------------------------------------------------------------ interactions
  // [m] a chest: one item (weapon : skill = 1 : 1) at +1, then 15% +5 resonance, or 4% a mimic with 8.
  // A cursed chest: a weapon or skill (3 : 2) at +1 and upgraded once, a stat scroll and a big gem.
  openChest(pr) {
    const p = this.player, lv = pr.level || this.level.loot.lootLevel + LOOT.bonus.chest;
    pr.opened = true;
    const held = [p.weapons[0] && p.weapons[0].id, p.weapons[1] && p.weapons[1].id, p.skills[0] && p.skills[0].id, p.skills[1] && p.skills[1].id].filter(Boolean);
    const item = this.rollItem(lv, { group: pr.item || 'weapon', quality: pr.quality || 0, exclude: held });
    this.dropItem(item, pr.x, pr.y - 6);
    if (pr.currency) dropResonance(this, pr.x, pr.y - 12, pr.currency);
    this.audio.play('pickup'); this.fx.burst(pr.x, pr.y - 12, 14, { color: pr.cursed ? '#ff5a8a' : '#ffd76a', speed: 120, life: 0.5, glow: true, gravity: 200 });
    if (pr.mimic) {
      pr.bite = 0.6; this.audio.play('roar', 0.5, 1.6); this.fx.addShake(5);
      this.fx.text(pr.x, pr.y - 34, 'A MIMIC', { color: '#ff9a6a', size: 9, life: 1.2 });
    }
    if (pr.cursed) {
      this.props.push(new Prop(this, { type: 'scroll', x: pr.x + 30, y: this.groundAt(pr.x + 30, pr.y - 12) }));
      dropGems(this, pr.x, pr.y - 10, [pr.gem || 'big']);
      p.curse = 10; this.audio.play('curse'); this.fx.flash('#ff5a8a', 0.35); this.fx.addShake(6);
      this.banner = { title: 'CURSED', sub: 'One blow will kill you. Ten kills lift it.', t: 4.5, boss: true };
    }
  }
  takeItem(pr) {
    const p = this.player, item = pr.item, skill = item.def.kind === 'skill';
    if (pr.price && p.brass < pr.price) { this.toast('Not enough brass.'); this.audio.play('deny'); return; }
    const slots = skill ? p.skills : p.weapons;
    const names = skill ? ['skill1', 'skill2'] : ['attack', 'alt'];
    const equip = (i) => {
      if (pr.price) { p.brass -= pr.price; pr.price = 0; }
      const old = slots[i];
      slots[i] = item; pr.dead = true;
      if (old) this.dropItem(old, p.x - p.facing * 14, p.y, { pop: true });
      p.recalc(); p.atk = null; p.combo = 0;
      this.audio.play('equip'); this.fx.text(p.x, p.y - 50, item.def.name, { color: RARITY[item.rarity].color, size: 8, life: 1.2, vy: -30 });
      this.closeMenu();
    };
    const free = slots.indexOf(null);
    if (free >= 0) { equip(free); return; }
    this.openMenu({ kind: 'item', title: pr.price ? `Buy for ${pr.price} brass?` : 'Take it?', newItem: item, cancellable: true, sel: !skill && item.def.kind !== 'melee' ? 1 : 0,
      options: [
        ...slots.map((old, i) => ({ label: `Replace  [${promptFor(this.input, names[i])}]`, item: old, action: () => equip(i) })),
        { label: 'Leave it', action: () => this.closeMenu() },
      ] });
  }
  // A single scroll teaches any stat. A two-stat scroll offers a pair, and favours pairs without your
  // lowest stat 100 : 10; each pick against that bias adds 40 to the other side [m].
  scrollPair(pr) {
    if (pr.pair) return pr.pair;
    const p = this.player, run = this.run, ids = Object.keys(STATS);
    const low = Math.min(...ids.map((id) => p.stats[id])), lowest = ids.filter((id) => p.stats[id] === low);
    const worst = lowest[(Math.random() * lowest.length) | 0];
    const pairs = [[ids[0], ids[1]], [ids[0], ids[2]], [ids[1], ids[2]]].map((pair) => ({ pair, w: pair.includes(worst) ? run.pairBias[1] : run.pairBias[0] }));
    let r = Math.random() * pairs.reduce((a, o) => a + o.w, 0), pick = pairs[0];
    for (const o of pairs) { r -= o.w; if (r < 0) { pick = o; break; } }
    if (pick.pair.includes(worst)) run.pairBias[0] += LOOT.pairBiasStep;
    return (pr.pair = pick.pair);
  }
  menuScroll(pr) {
    const p = this.player;
    const ids = pr.two ? this.scrollPair(pr) : Object.keys(STATS);
    this.openMenu({ kind: 'cards', title: pr.two ? 'A scroll of two virtues' : 'A scroll of the drowned', sub: pr.two ? 'It can teach one of these two.' : 'Choose what it teaches you.', cancellable: true,
      options: ids.map((id) => {
        const s = STATS[id], scaled = [...p.weapons, ...p.skills].filter((it) => it && it.def.stats.includes(id)).map((it) => it.def.name);
        return { label: `${s.name}  ${p.stats[id]} > ${p.stats[id] + 1}`, color: s.color, icon: 'icon/scroll_' + id, desc: [s.blurb, `+15% damage for ${s.name} gear`, `Health ${p.maxHp} > ${lifeAfter(p, id)}`, scaled.length ? 'Empowers: ' + scaled.join(', ') : 'Nothing you carry uses it'],
          action: () => { p.addScroll(id); pr.used = true; this.audio.play('scroll'); this.fx.ring(p.x, p.y - 18, { r: 70, color: s.color, life: 0.5, width: 3 }); this.fx.burst(p.x, p.y - 20, 20, { color: s.color, speed: 120, life: 0.7, glow: true, gravity: -60 }); this.closeMenu(); } };
      }) });
  }
  menuRites(pr) {
    const p = this.player;
    if (!pr.choices) { const ids = Object.keys(RITES).filter((id) => !p.perks.has(id)); const rng = new RNG((this.run.seed + this.run.path.length * 31) >>> 0); pr.choices = rng.shuffle(ids).slice(0, 3); }
    this.openMenu({ kind: 'cards', title: 'The rites of the bell', sub: 'One will stay with you until you die.', cancellable: true,
      options: pr.choices.map((id) => ({ label: RITES[id].name, color: '#b684f5', icon: 'icon/' + id, desc: [RITES[id].text],
        action: () => { p.perks.add(id); p.recalc(); pr.used = true; this.audio.play('scroll'); this.fx.burst(p.x, p.y - 20, 24, { color: '#b684f5', speed: 130, life: 0.7, glow: true, gravity: -60 }); this.closeMenu(); } })) });
  }
  menuTuner() {
    const p = this.player, m = this.meta;
    if (p.resonance > 0) { m.resonance += p.resonance; this.toast(`${p.resonance} resonance is safe with the Tuner.`); p.resonance = 0; this.audio.play('gem'); this.saveMeta(); }
    const sel = this.menu && this.menu.kind === 'tuner' ? this.menu.sel : 0;
    const owned = (u) => (u.item ? m.unlocked.includes(u.item) : !!m.upgrades[u.id]);
    const list = UNLOCKS.filter((u) => !owned(u) && (!u.needs || m.upgrades[u.needs]) && (!u.item || m.found.includes(u.item)));
    // [m] the forge: three tiers worth 500 / 3,000 / 10,000 resonance, bought in 5% steps, capped
    const ch = forgeChances(m.forge), forgeOpts = [];
    for (let k = 0; k < 3; k++) {
      if (ch[k] >= LOOT.forge.caps[k]) continue;
      if (k > 0 && ch[k - 1] < LOOT.forge.caps[k - 1]) break;
      const cost = forgeStepCost(k), pct = Math.round(ch[k] * 100);
      forgeOpts.push({ label: `The Forge ${roman(k + 1)}   ${pct}% > ${pct + 5}%`, desc: [`${FORGE_TEXT[k]} (+2 levels).`, `Tier ${roman(k + 1)} rises to ${Math.round(LOOT.forge.caps[k] * 100)}%.`], tag: String(cost), disabled: m.resonance < cost,
        action: () => { m.resonance -= cost; m.forge[k] = (m.forge[k] || 0) + 1; this.saveMeta(); this.audio.play('clang'); this.menuTuner(); } });
      break;
    }
    const hidden = UNLOCKS.filter((u) => u.item && !owned(u) && !m.found.includes(u.item)).length;
    this.openMenu({ kind: 'tuner', title: 'The Tuner', sub: `"What you bring me, the bell cannot take."   Resonance: ${m.resonance}${hidden ? `   ·   ${hidden} blueprints still out there` : ''}`, cancellable: true, sel,
      options: [
        ...forgeOpts,
        ...list.map((u) => ({ label: u.name, desc: [u.desc], tag: String(u.cost), disabled: m.resonance < u.cost, itemId: u.item,
          icon: u.item ? 'icon/' + itemArtKey({ def: ITEMS[u.item] }) : /flask/.test(u.id) ? 'icon/flask' : null,
          action: () => { m.resonance -= u.cost; if (u.item) m.unlocked.push(u.item); else m.upgrades[u.id] = true; if (u.id === 'flask2' || u.id === 'flask3' || u.id === 'flask4') { p.flaskMax++; p.flask++; } this.saveMeta(); this.audio.play('scroll'); this.menuTuner(); } })),
        { label: list.length || forgeOpts.length ? 'Leave' : hidden ? 'Find more blueprints, then come back. Leave' : 'There is nothing left to teach you. Leave', action: () => this.closeMenu() },
      ] });
    this.menu.sel = Math.min(sel, this.menu.options.length - 1);
  }
  // The anvil at the rest stop, for brass [m]: refining (+1 item level) costs 2.5%, 5%, then 7.5% of
  // the item's shop value, three times at most; rerolling its affixes costs 5%, rising 1% a time to 8%.
  menuForge() {
    const p = this.player;
    const sel = this.menu && this.menu.kind === 'forge' ? this.menu.sel : 0;
    const gear = [...p.weapons, ...p.skills].filter(Boolean);
    const F = LOOT.forge;
    const refineCost = (it) => prettify(itemPrice(it) * F.refine[0] * (1 + (it.refined || 0)));
    const rerollCost = (it) => prettify(itemPrice(it) * Math.min(F.reroll[1], F.reroll[0] + 0.01 * (it.rerolls || 0)));
    const opts = [];
    for (const it of gear) {
      const maxed = (it.refined || 0) >= Math.round(F.refine[1] / F.refine[0]);
      opts.push({ label: maxed ? 'Fully refined' : `Refine ${roman(it.level) || 'I'} > ${roman(it.level + 1)}`, item: it, tag: maxed ? '' : String(refineCost(it)), disabled: maxed || p.brass < refineCost(it),
        action: () => { p.brass -= refineCost(it); it.level++; it.refined = (it.refined || 0) + 1; this.run.forged++; this.audio.play('clang'); this.audio.play('scroll', 0.6); this.fx.sparks(p.x, p.y - 20, -1.57, 16, '#ffb060'); this.menuForge(); } });
      if (it.affixes.length) opts.push({ label: 'Reroll affixes', item: it, tag: String(rerollCost(it)), disabled: p.brass < rerollCost(it),
        action: () => { p.brass -= rerollCost(it); this.reroll(it); this.audio.play('clang'); this.fx.sparks(p.x, p.y - 20, -1.57, 10, '#9fc8e0'); this.menuForge(); } });
    }
    this.openMenu({ kind: 'forge', title: 'The Forge', sub: `Refining raises an item's level (+10% power). Rerolling draws new affixes.   Brass: ${p.brass}`, cancellable: true, sel,
      options: [...opts, { label: 'Leave', action: () => this.closeMenu() }] });
    this.menu.sel = Math.min(sel, this.menu.options.length - 1);
  }
  reroll(it) {
    const fresh = makeItem(it.id, it.level, it.rarity);
    it.affixes = fresh.affixes; it.rerolls = (it.rerolls || 0) + 1;
    if (it.def.ammo) { it.ammoMax = fresh.ammoMax; it.ammo = Math.min(it.ammo, it.ammoMax); }
    this.player.recalc();
  }
  openTeleport(from) {
    const list = this.props.filter((q) => q.type === 'teleporter' && q.on);
    this.mapOpen = true; this.teleport = { list, sel: Math.max(0, list.indexOf(from)), from };
    this.input.clear();
  }
  openPause() {
    this.openMenu({ kind: 'pause', title: 'Paused', cancellable: true, options: [
      { label: 'Resume', action: () => this.closeMenu() },
      { label: this.meta.muted ? 'Sound: off' : 'Sound: on', action: () => { this.meta.muted = !this.meta.muted; this.audio.setMuted(this.meta.muted); this.saveMeta(); this.closeMenu(); this.openPause(); this.menu.sel = 1; } },
      { label: 'Abandon this life', action: () => { this.closeMenu(); if (this.state === 'play') this.player.die({}); } },
    ] });
  }
  openMenu(m) { this.menu = { sel: 0, t: 0, ...m }; this.input.clear(); this.audio.play('ui'); }
  closeMenu() { this.menu = null; this.input.clear(); }

  // ------------------------------------------------------------ per tick
  update(dt) {
    const inp = this.input, fx = this.fx;
    this.realTime += dt;
    for (let i = this.toasts.length - 1; i >= 0; i--) { this.toasts[i].t -= dt; if (this.toasts[i].t <= 0) this.toasts.splice(i, 1); }
    if (this.banner) { this.banner.t -= dt; if (this.banner.t <= 0) this.banner = null; }
    this.audio.update(dt);
    if (this.transition) {
      const tr = this.transition; tr.t += dt;
      if (!tr.done && tr.t >= tr.dur / 2) { tr.done = true; tr.action(); }
      if (tr.t >= tr.dur) this.transition = null;
      if (!tr.done) return;
    }
    if (this.menu) { this.updateMenu(dt); return; }
    if (this.mapOpen) { this.updateMap(); return; }
    if (this.state === 'title') {
      this.time += dt; this.player.animT += dt;
      for (const pr of this.props) pr.update(this, dt);
      fx.update(dt, this.level); this.renderer.updateCamera(this, dt);
      const top = this.meta.maxDifficulty || 0;
      if (top > 0 && (inp.pressed.left || inp.pressed.right)) {
        this.meta.difficulty = clamp((this.meta.difficulty || 0) + (inp.pressed.right ? 1 : -1), 0, top); this.saveMeta(); this.audio.play('ui');
      }
      if (inp.pressed.confirm) { this.audio.unlock(); this.audio.play('uiOk'); this.fadeTo(() => this.startRun(), 0.8); }
      return;
    }
    if (this.state === 'dead' || this.state === 'victory') {
      this.endT += dt;
      if (this.endT > 0.8 && inp.pressed.confirm) { inp.clear(); this.audio.play('uiOk'); this.fadeTo(() => this.toTitle(), 0.7); }
      if (this.state === 'victory') return;
    }
    if (this.state === 'dying') { this.endT += dt; if (this.endT > 2.1) { this.state = 'dead'; this.endT = 0; } }
    if (this.state === 'play') {
      if (inp.take('pause')) { this.openPause(); return; }
      if (inp.take('map')) { this.mapOpen = true; this.teleport = null; inp.clear(); return; }
    }
    // hit-stop freezes the world for a few frames; slow motion stretches it
    if (fx.hitstop > 0) { fx.hitstop -= dt; fx.update(dt * 0.05, this.level); return; }
    let sdt = dt;
    if (fx.slowmo > 0) { fx.slowmo -= dt; sdt = dt * fx.slowScale; }
    this.time += sdt;
    if (this.state === 'play') this.run.time += dt;
    const p = this.player, L = this.level;
    p.update(sdt);
    let hunted = 0;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.active = Math.abs(e.x - p.x) < 600 && Math.abs(e.y - p.y) < 360;
      if (e.active || e.dead) e.update(sdt);
      if (e.aggro && e.active && !e.dead) hunted++;
      if (e.dead && e.deadT > 0.45) this.enemies.splice(i, 1);
    }
    this.separate();
    if (this.trials.length) this.updateTrials(sdt);
    if (this.reading && ((this.reading.t += dt) > 14 || Math.abs(p.x - this.reading.x) > 70)) this.reading = null;
    updateProjectiles(this, sdt); updateZones(this, sdt); updateTraps(this, sdt); updatePickups(this, sdt);
    for (let i = this.props.length - 1; i >= 0; i--) {
      const pr = this.props[i];
      if (pr.dead) { this.props.splice(i, 1); continue; }
      if (Math.abs(pr.x - p.x) < 520 && Math.abs(pr.y - p.y) < 330) pr.update(this, sdt);
    }
    fx.update(sdt, L);
    this.renderer.updateCamera(this, dt);
    this.audio.wantIntensity = this.boss ? 1 : hunted ? 1 : 0.25;
    if (((this.realTime * 60) | 0) % 5 === 0) L.reveal(p.x, p.y - 16, 12);
    if (p.y > L.pxH + 160 && !p.dead) { p.hp = 0; p.die({}); }
    // what can be used here?
    this.nearProp = null; this.nearLabel = null;
    if (this.state === 'play' && !p.dead) {
      let bd = 1e9;
      for (const pr of this.props) {
        const dx = Math.abs(pr.x - p.x);
        if (dx > pr.w / 2 + 18 || dx >= bd || p.y < pr.y - pr.h - 20 || p.y > pr.y + 26) continue;
        if (L.hiddenAtPx(pr.x, pr.y - 8)) continue;
        const label = pr.prompt(this);
        if (!label) continue;
        bd = dx; this.nearProp = pr; this.nearLabel = label;
      }
      if (this.nearProp && inp.take('interact') && (p.state === 'normal' || p.state === 'guard')) this.nearProp.interact(this);
    }
  }
  // keep walkers from stacking into one sprite
  separate() {
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) {
      const a = es[i];
      if (!a.active || a.dead || a.def.flying || a.def.boss) continue;
      for (let j = i + 1; j < es.length; j++) {
        const b = es[j];
        if (!b.active || b.dead || b.def.flying || b.def.boss || Math.abs(a.y - b.y) > 20) continue;
        const d = b.x - a.x, min = (a.w + b.w) * 0.4;
        if (Math.abs(d) < min) { const push = (d >= 0 ? 1 : -1) * 28; if (!a.atk) a.vx -= push * 0.2; if (!b.atk) b.vx += push * 0.2; }
      }
    }
  }
  updateMenu(dt) {
    const m = this.menu, inp = this.input, n = m.options.length;
    m.t += dt;
    const horiz = m.kind === 'cards';
    if (inp.pressed[horiz ? 'left' : 'up'] || (horiz && inp.pressed.up)) { m.sel = (m.sel + n - 1) % n; this.audio.play('ui'); }
    if (inp.pressed[horiz ? 'right' : 'down'] || (horiz && inp.pressed.down)) { m.sel = (m.sel + 1) % n; this.audio.play('ui'); }
    if (m.t < 0.18) return;
    if (inp.pressed.confirm) {
      const o = m.options[m.sel];
      if (o.disabled) { this.audio.play('deny'); return; }
      this.audio.play('uiOk'); inp.clear(); o.action();
    } else if (inp.pressed.cancel && m.cancellable) { this.closeMenu(); }
  }
  updateMap() {
    const inp = this.input, tp = this.teleport;
    if (tp) {
      const n = tp.list.length;
      if (inp.pressed.left || inp.pressed.up) { tp.sel = (tp.sel + n - 1) % n; this.audio.play('ui'); }
      if (inp.pressed.right || inp.pressed.down) { tp.sel = (tp.sel + 1) % n; this.audio.play('ui'); }
      if (inp.pressed.confirm) {
        const dst = tp.list[tp.sel], p = this.player;
        this.mapOpen = false; this.teleport = null; inp.clear();
        if (dst !== tp.from) {
          this.fx.burst(p.x, p.y - 20, 20, { color: this.palette.glow, speed: 120, life: 0.5, glow: true, gravity: -80 });
          p.x = dst.x; p.y = dst.y; p.vx = 0; p.vy = 0;
          this.renderer.snap(this); this.level.reveal(p.x, p.y - 16, 12);
          this.fx.burst(p.x, p.y - 20, 20, { color: this.palette.glow, speed: 140, life: 0.5, glow: true, gravity: -80 }); this.fx.ring(p.x, p.y - 20, { r: 60, color: this.palette.glow, life: 0.4 });
          this.audio.play('portal');
        }
        return;
      }
    }
    if (inp.pressed.cancel || inp.pressed.map) { this.mapOpen = false; this.teleport = null; inp.clear(); }
  }
}

function fmtTime(s) { const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; }
