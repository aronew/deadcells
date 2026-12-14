// Quick look at generated levels: node tests/gen.mjs <biome> <seed> [ascii]
import { BIOMES } from '../src/world/biomes.js';
import { generateLevel, levelToAscii, templateLibrary } from '../src/world/levelgen.js';
const [biomeId = 'undercroft', seed = '1', mode = ''] = process.argv.slice(2);
console.log('templates:', templateLibrary().length);
if (biomeId === 'all') {
  for (const id of Object.keys(BIOMES)) {
    let ok = 0, fail = 0, att = 0, rooms = 0, en = 0, t0 = Date.now(); const errs = {};
    for (let s = 1; s <= 60; s++) {
      try { const L = generateLevel(BIOMES[id], s * 1013); ok++; att += L.attempts; rooms += L.rooms.length; en += L.enemyCount; }
      catch (e) { fail++; errs[e.message.split(': ')[1]] = (errs[e.message.split(': ')[1]] || 0) + 1; }
    }
    console.log(id.padEnd(11), 'ok', ok, 'fail', fail, 'avg attempts', (att / Math.max(1, ok)).toFixed(1), 'rooms', (rooms / Math.max(1, ok)).toFixed(1), 'enemies', (en / Math.max(1, ok)).toFixed(1), 'ms/level', ((Date.now() - t0) / 60).toFixed(1), JSON.stringify(errs));
  }
} else {
  const L = generateLevel(BIOMES[biomeId], Number(seed));
  console.log(`${biomeId} seed ${seed}: ${L.w}x${L.h}, rooms ${L.rooms.length}, enemies ${L.enemyCount}, attempts ${L.attempts}`);
  console.log(L.rooms.map((r) => `${r.id}:${r.base}(${r.role}${r.main ? '*' : ''} d${r.depth})`).join('  '));
  if (mode) console.log(levelToAscii(L));
}
