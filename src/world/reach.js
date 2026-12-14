// Movement-search reachability. Plays the real controller physics over a tile grid and builds
// a graph of every place the hero can stand or hang, so templates and whole levels can be
// proven traversable (and free of pits you cannot climb out of).
import { T, SOLID, SPIKE, LADDER_TOP, isSolidTile, isOneWayTile, isLadderTile, F_LIQUID } from './tiles.js';
import { MOVE, TICK } from '../game/tuning.js';
import { moveBody, ladderCentreX, boxHitsSolid } from '../game/physics.js';
import { stepRun, stepGravity, LADDER_JUMP, LIQUID_SLOW } from '../game/kinematics.js';

export function gridView(w, h, tiles, flags) {
  return {
    w, h, tiles, flags,
    tile(x, y) { return x < 0 || y < 0 || x >= w || y >= h ? SOLID : tiles[y * w + x]; },
    flag(x, y) { return x < 0 || y < 0 || x >= w || y >= h ? 0 : flags[y * w + x]; },
  };
}

// node ids: standing = cell index * 2, hanging on a ladder = cell index * 2 + 1
const STAND = 0, HANG = 1;

function canStand(g, cx, cy) {
  const t = g.tile(cx, cy);
  if (isSolidTile(t) || t === SPIKE) return false;
  const dn = g.tile(cx, cy + 1);
  if (!(isSolidTile(dn) || isOneWayTile(dn))) return false;
  const x = (cx + 0.5) * T, y = (cy + 1) * T;
  return !boxHitsSolid(g, x - MOVE.bodyW / 2, y - MOVE.bodyH, x + MOVE.bodyW / 2, y);
}

// Input programs tried from every node: run direction, speed, jump hold, optional air jump.
const PROGRAMS = (() => {
  const out = [];
  const djT = [0.1, 0.2, 0.3, 0.42, 0.56, 0.72];
  for (const dir of [-1, 0, 1]) for (const frac of dir === 0 ? [1] : [1, 0.45]) {
    out.push({ jump: false, dir, frac, hold: 0, dj: -1, dir2: dir });                 // walk off / drop
    for (const hold of [1, 0.12]) {
      out.push({ jump: true, dir, frac, hold, dj: -1, dir2: dir });
      for (const dj of djT) for (const dir2 of [-1, 0, 1]) out.push({ jump: true, dir, frac, hold, dj, dir2 });
    }
  }
  return out;
})();
const AIR_PROGRAMS = PROGRAMS.filter((p) => p.hold === 1 || !p.jump);

export function buildReach(g, starts, opts = {}) {
  const W = g.w;
  const id = (cx, cy, kind) => (cy * W + cx) * 2 + kind;
  const seen = new Map();          // id -> out edges (array of ids)
  const queue = [];
  const add = (from, n) => {
    if (from !== null) seen.get(from).push(n);
    if (!seen.has(n)) { seen.set(n, []); queue.push(n); }
  };
  const hurtCells = new Set();

  const simulate = (from, x, y, vy0, onGround, prog, djAvail, dropThrough) => {
    const b = { x, y, w: MOVE.bodyW, h: MOVE.bodyH, vx: 0, vy: vy0, onGround, dropT: dropThrough ? MOVE.dropThrough : 0 };
    let t = 0, jumped = !prog.jump, cut = false, dj = djAvail && prog.dj >= 0, left = !onGround;
    const startCx = Math.floor(x / T), startCy = Math.floor((y - 1) / T);
    for (let step = 0; step < 150; step++) {
      const dir = (dj === false && prog.dj >= 0 && t >= prog.dj) ? prog.dir2 : prog.dir;
      const liquid = g.flag(Math.floor(b.x / T), Math.floor((b.y - 2) / T)) & F_LIQUID;
      if (!jumped && b.onGround) { b.vy = -MOVE.jumpVel; b.onGround = false; jumped = true; left = true; }
      if (prog.jump && !cut && t >= prog.hold * 1 && prog.hold < 1 && b.vy < 0) { b.vy *= MOVE.jumpCut; cut = true; }
      if (dj && t >= prog.dj && !b.onGround) { b.vy = -MOVE.doubleJumpVel; dj = false; }
      stepRun(b, dir, TICK, prog.frac * (liquid ? LIQUID_SLOW : 1));
      if (!b.onGround) stepGravity(b, TICK);
      if (b.dropT > 0) b.dropT -= TICK;
      moveBody(g, b, TICK);
      t += TICK;
      if (!b.onGround) left = true;
      const cx = Math.floor(b.x / T);
      // grab a ladder in flight
      const mcy = Math.floor((b.y - b.h * 0.5) / T);
      if (left && isLadderTile(g.tile(cx, mcy)) && !(cx === startCx && Math.abs(mcy - startCy) <= 1 && t < 0.15)) add(from, id(cx, mcy, HANG));
      if (b.onGround && left) {
        const cy = Math.floor((b.y - 1) / T);
        if (g.tile(cx, cy) === SPIKE) { hurtCells.add(cy * W + cx); return; }
        if (canStand(g, cx, cy)) add(from, id(cx, cy, STAND));
        else {
          // landed straddling an edge: try the neighbouring cell under the body
          for (const ox of [-1, 1]) {
            const ex = Math.floor((b.x + ox * b.w / 2) / T);
            if (ex !== cx && canStand(g, ex, cy)) add(from, id(ex, cy, STAND));
          }
        }
        return;
      }
      if (b.y > (g.h + 2) * T) return;
    }
  };

  for (const s of starts) {
    if (s.kind === HANG || s.hang) { if (isLadderTile(g.tile(s.x, s.y))) add(null, id(s.x, s.y, HANG)); }
    else if (canStand(g, s.x, s.y)) add(null, id(s.x, s.y, STAND));
  }

  while (queue.length) {
    const n = queue.pop();
    const kind = n & 1, cell = n >> 1, cx = cell % W, cy = (cell / W) | 0;
    if (kind === STAND) {
      const x = (cx + 0.5) * T, y = (cy + 1) * T;
      for (const ox of [-1, 1]) if (canStand(g, cx + ox, cy)) add(n, id(cx + ox, cy, STAND));
      if (isLadderTile(g.tile(cx, cy))) add(n, id(cx, cy, HANG));
      else if (isLadderTile(g.tile(cx, cy - 1))) add(n, id(cx, cy - 1, HANG));
      if (g.tile(cx, cy + 1) === LADDER_TOP) add(n, id(cx, cy + 1, HANG));
      const onOneWay = isOneWayTile(g.tile(cx, cy + 1));
      for (const p of PROGRAMS) simulate(n, x, y, 0, true, p, true, false);
      if (onOneWay) for (const p of PROGRAMS) if (!p.jump) simulate(n, x, y, 0, false, p, true, true);
    } else {
      const x = ladderCentreX(g, cx, cy), y = (cy + 0.5) * T + MOVE.bodyH / 2;
      if (isLadderTile(g.tile(cx, cy - 1))) add(n, id(cx, cy - 1, HANG));
      if (isLadderTile(g.tile(cx, cy + 1))) add(n, id(cx, cy + 1, HANG));
      if (g.tile(cx, cy) === LADDER_TOP && canStand(g, cx, cy - 1)) add(n, id(cx, cy - 1, STAND));
      if (canStand(g, cx, cy)) add(n, id(cx, cy, STAND));                    // step off at the foot
      for (const p of AIR_PROGRAMS) {
        // leap off (jump programs) or let go (non-jump programs)
        const b0y = Math.min(y, (cy + 1) * T);
        simulate(n, x, b0y, p.jump ? -MOVE.jumpVel * LADDER_JUMP : 0, false, { ...p, jump: false }, true, false);
      }
    }
  }

  const api = {
    nodes: seen, hurtCells,
    canStandAt(cx, cy) { return seen.has(id(cx, cy, STAND)); },
    canHangAt(cx, cy) { return seen.has(id(cx, cy, HANG)); },
    touches(cx, cy) { return seen.has(id(cx, cy, STAND)) || seen.has(id(cx, cy, HANG)); },
    // nodes from which at least one of the goal nodes can be reached
    canReturn(goals) {
      const rev = new Map();
      for (const [a, outs] of seen) for (const b of outs) { if (!rev.has(b)) rev.set(b, []); rev.get(b).push(a); }
      const ok = new Set(); const st = [];
      for (const gl of goals) { const k = id(gl.x, gl.y, gl.hang ? HANG : STAND); if (seen.has(k)) { ok.add(k); st.push(k); } }
      while (st.length) { const k = st.pop(); for (const p of rev.get(k) || []) if (!ok.has(p)) { ok.add(p); st.push(p); } }
      const stuck = [];
      for (const k of seen.keys()) if (!ok.has(k)) { const c = k >> 1; stuck.push({ x: c % W, y: (c / W) | 0, hang: !!(k & 1) }); }
      return stuck;
    },
  };
  return api;
}
