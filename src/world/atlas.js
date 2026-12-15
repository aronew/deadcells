// The level kit's room atlas (reference/room-atlas.md, data/rooms.json): measured numbers per room type,
// as p10 / p25 / p50 / p75 / p90 over the shipped game's templates, and the same measurements taken on
// our library. tools/roomgen.mjs builds combat rooms to the Combat row; tests/validate.mjs reports how
// the whole library sits against every row.

// [m] per kit room type
export const ATLAS = {
  Combat: { n: 1055, w: [24, 28, 37, 50, 56], h: [19, 21, 30, 36, 45], air: [0.473, 0.623, 0.701, 0.762, 0.848], oneWays: [2, 3, 6, 8, 11], ladders: [0, 0, 1, 2, 4], floors: [6, 9, 13, 17, 23], headroom: [4, 5, 8, 15, 23], add: [0, 0, 3, 5, 8], roll: 0.422 },
  Entrance: { n: 64, w: [20, 24, 33, 49, 68], h: [14, 22, 30, 50, 65], air: [0.167, 0.223, 0.393, 0.645, 0.769], oneWays: [0, 0, 0, 1, 3], ladders: [0, 0, 0, 0, 0], floors: [1, 1, 3, 8, 16], headroom: [4, 6, 10, 18, 50], add: [0, 0, 0, 0, 0], roll: 0.047 },
  Exit: { n: 50, w: [20, 22, 30, 45, 80], h: [13, 22, 37, 67, 100], air: [0.17, 0.275, 0.37, 0.595, 0.7], oneWays: [0, 0, 0, 1, 5], ladders: [0, 0, 0, 0, 0], floors: [1, 1, 4, 8, 23], headroom: [4, 6, 11, 16, 29], add: [0, 0, 0, 0, 1], roll: 0.02 },
  Treasure: { n: 43, w: [23, 26, 30, 38, 43], h: [11, 14, 18, 23, 23], air: [0.336, 0.389, 0.489, 0.607, 0.753], oneWays: [0, 0, 0, 1, 2], ladders: [0, 0, 0, 0, 1], floors: [2, 3, 5, 8, 10], headroom: [4, 5, 6, 7, 12], add: [0, 0, 0, 0, 0], roll: 0.047 },
  PaidTreasure: { n: 9, w: [18, 18, 20, 35, 35], h: [11, 11, 12, 27, 27], air: [0.455, 0.607, 0.662, 0.727, 0.742], oneWays: [0, 0, 0, 2, 3], ladders: [0, 0, 0, 0, 0], floors: [1, 3, 5, 7, 9], headroom: [4, 5, 9, 15, 19], add: [0, 0, 0, 0, 0], roll: 0 },
  Shop: { n: 19, w: [28, 31, 34, 36, 37], h: [14, 18, 18, 18, 21], air: [0.553, 0.575, 0.636, 0.67, 0.808], oneWays: [0, 0, 1, 2, 3], ladders: [0, 0, 0, 1, 1], floors: [2, 3, 4, 4, 7], headroom: [5, 5, 11, 12, 15], add: [0, 0, 0, 0, 1], roll: 0 },
  CursedTreasure: { n: 9, w: [23, 24, 33, 33, 34], h: [9, 10, 18, 18, 26], air: [0.335, 0.409, 0.661, 0.758, 0.779], oneWays: [0, 0, 0, 1, 1], ladders: [0, 0, 0, 1, 1], floors: [1, 2, 3, 6, 6], headroom: [5, 5, 6, 9, 14], add: [0, 0, 0, 0, 0], roll: 0.111 },
  EliteRoom: { n: 4, w: [26, 26, 30, 30, 30], h: [15, 15, 15, 15, 15], air: [0.477, 0.477, 0.644, 0.713, 0.713], oneWays: [0, 0, 1, 2, 2], ladders: [0, 0, 0, 0, 0], floors: [4, 4, 4, 5, 5], headroom: [5, 6, 10, 12, 13], add: [0, 0, 0, 0, 0], roll: 0 },
  HiddenDoor: { n: 15, w: [11, 13, 15, 16, 17], h: [7, 10, 17, 19, 27], air: [0.556, 0.603, 0.699, 0.801, 0.816], oneWays: [0, 0, 1, 2, 2], ladders: [0, 0, 0, 0, 0], floors: [1, 2, 3, 4, 5], headroom: [3, 5, 6, 9, 14], add: [0, 0, 0, 0, 0], roll: 0 },
  Boss: { n: 25, w: [34, 41, 49, 50, 55], h: [22, 27, 28, 36, 71], air: [0.314, 0.376, 0.566, 0.758, 0.774], oneWays: [0, 0, 0, 0, 2], ladders: [0, 0, 0, 0, 0], floors: [0, 1, 3, 5, 9], headroom: [5, 8, 16, 23, 25], add: [0, 0, 0, 0, 0], roll: 0 },
  Story: { n: 150, w: [19, 21, 28, 39, 50], h: [10, 12, 15, 23, 34], air: [0.327, 0.422, 0.529, 0.646, 0.772], oneWays: [0, 0, 1, 1, 4], ladders: [0, 0, 0, 0, 1], floors: [1, 3, 4, 7, 11], headroom: [3, 5, 6, 10, 16], add: [0, 0, 0, 0, 0], roll: 0.187 },
  TimedDoor: { n: 6, w: [9, 10, 11, 13, 14], h: [7, 7, 7, 11, 11], air: [0.578, 0.734, 0.744, 0.744, 0.765], oneWays: [0, 0, 0, 0, 0], ladders: [0, 0, 0, 0, 0], floors: [2, 2, 2, 2, 2], headroom: [5, 5, 5, 6, 9], add: [0, 0, 0, 0, 0], roll: 0 },
  Merchant: { n: 11, w: [22, 25, 37, 39, 42], h: [13, 16, 16, 22, 30], air: [0.436, 0.446, 0.564, 0.613, 0.683], oneWays: [0, 0, 1, 2, 3], ladders: [0, 0, 0, 1, 2], floors: [3, 3, 4, 4, 7], headroom: [4, 5, 9, 11, 14], add: [0, 0, 0, 0, 0], roll: 0 },
  Healing: { n: 14, w: [10, 18, 25, 28, 37], h: [9, 11, 16, 20, 26], air: [0.425, 0.556, 0.576, 0.638, 0.647], oneWays: [0, 0, 1, 2, 3], ladders: [0, 0, 0, 1, 1], floors: [1, 1, 5, 6, 9], headroom: [5, 5, 6, 8, 12], add: [0, 0, 0, 0, 2], roll: 0.214 },
};
// [m] link kinds over every combat link
export const LINK_KINDS = { exit: 0.36, enter: 0.32, either: 0.32 };

// our room kinds to the kit's types
export const KIND_TYPE = { hall: 'Combat', shaft: 'Combat', arena: 'Combat', span: 'Combat', entrance: 'Entrance', exit: 'Exit', treasure: 'Treasure', vault: 'PaidTreasure', shop: 'Shop', cursed: 'CursedTreasure', elite: 'EliteRoom', secret: 'HiddenDoor', boss: 'Boss', timed: 'TimedDoor', story: 'Story', rest_entrance: 'Entrance', rest_forge: 'Merchant', rest_collector: 'Merchant', rest_shop: 'Shop', rest_fountain: 'Healing', rest_exit: 'Exit' };

// A template measured the way the atlas measures rooms. Rock, breakables, cracked floors, roll gaps,
// invisible walls and del blocks count as wall; add blocks as air (each applies only half the time).
export function measureRoom(def) {
  const norm = (c) => ('#%_-ri'.includes(c) ? '#' : c === '=' ? '=' : c === 'H' ? 'H' : '.');
  const rows = def.rows.map((r) => [...r].map(norm).join('')), W = rows[0].length, H = rows.length;
  const c = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? '#' : rows[y][x]);
  let air = 0;
  for (const r of rows) for (const ch of r) if (ch === '.') air++;
  // one-way runs and ladders (vertical runs)
  let oneWays = 0, ladders = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (c(x, y) === '=' && c(x - 1, y) !== '=') oneWays++;
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (c(x, y) === 'H' && c(x, y - 1) !== 'H') ladders++;
  // floors: runs of air standing on wall or one-way; headroom over the middle of each
  const floors = [], headroom = [];
  for (let y = 0; y < H - 1; y++) {
    let k = 0, x0 = 0;
    for (let x = 0; x <= W; x++) {
      const ok = x < W && c(x, y) === '.' && (c(x, y + 1) === '#' || c(x, y + 1) === '=');
      if (ok) { if (!k) x0 = x; k++; continue; }
      if (k) {
        floors.push(k);
        const mx = (x0 + x - 1) >> 1;
        let hr = 0;
        for (let yy = y; yy >= 0 && c(mx, yy) !== '#'; yy--) hr++;
        headroom.push(hr);
      }
      k = 0;
    }
  }
  // random add blocks: connected '+' groups
  const seen = new Set();
  let add = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (def.rows[y][x] !== '+' || seen.has(y * W + x)) continue;
    add++;
    const st = [[x, y]];
    seen.add(y * W + x);
    while (st.length) {
      const [a, b] = st.pop();
      for (const [p, q] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) {
        if (p >= 0 && q >= 0 && p < W && q < H && def.rows[q][p] === '+' && !seen.has(q * W + p)) { seen.add(q * W + p); st.push([p, q]); }
      }
    }
  }
  const roll = def.rows.some((r) => r.includes('r'));
  return { w: W, h: H, air: air / (W * H), oneWays, ladders, floors: floors.length, headroom, add, roll };
}

const quant = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : null; };

// The library against the atlas: one row per (type, metric) with our p25/p50/p75 and the kit's band.
// `out` marks a median outside the kit's p10..p90.
export function atlasReport(defs) {
  const by = {};
  for (const d of defs) { const t = KIND_TYPE[d.kind]; if (t) (by[t] = by[t] || []).push(measureRoom(d)); }
  const METRICS = [['w', (m) => m.w], ['h', (m) => m.h], ['air', (m) => m.air], ['oneWays', (m) => m.oneWays], ['ladders', (m) => m.ladders],
    ['floors', (m) => m.floors], ['headroom', (m) => m.headroom, true], ['add', (m) => m.add]];
  const out = [];
  for (const [type, ms] of Object.entries(by)) {
    const A = ATLAS[type];
    for (const [key, f, flat] of METRICS) {
      const v = flat ? ms.flatMap(f) : ms.map(f);
      const ours = [0.25, 0.5, 0.75].map((p) => quant(v, p));
      out.push({ type, n: ms.length, key, ours, kit: A[key], out: ours[1] < A[key][0] || ours[1] > A[key][4] });
    }
    out.push({ type, n: ms.length, key: 'roll', ours: [null, ms.filter((m) => m.roll).length / ms.length, null], kit: [A.roll, A.roll, A.roll, A.roll, A.roll], share: true });
  }
  return out;
}
