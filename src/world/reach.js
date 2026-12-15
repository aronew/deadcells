// Movement-search reachability. Plays the real controller physics over a tile grid and builds
// a graph of every place the hero can stand or hang, so templates and whole levels can be
// proven traversable (and free of pits you cannot climb out of).
import { T, SOLID, SPIKE, LADDER_TOP, ROLLGAP, isSolidTile, isOneWayTile, isLadderTile, F_LIQUID } from './tiles.js';
import { MOVE, TICK } from '../game/tuning.js';
import { ladderCentreX, boxHitsSolid, findLedge } from '../game/physics.js';
import { stepBody, holdPush, trackFall, LIQUID_SLOW } from '../game/kinematics.js';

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

// Input programs tried from every node: run direction, speed, jump hold (ticks), optional air jump,
// and a running start where there is floor behind to build speed on.
const PROGRAMS = (() => {
  const out = [];
  const djT = [0.1, 0.2, 0.3, 0.42, 0.56, 0.72];
  for (const dir of [-1, 0, 1]) for (const frac of dir === 0 ? [1] : [1, 0.45]) for (const runup of dir !== 0 && frac === 1 ? [false, true] : [false]) {
    out.push({ jump: false, dir, frac, hold: 0, dj: -1, dir2: dir, runup });                 // walk off / drop
    for (const hold of [MOVE.jumpHoldTicks, MOVE.jumpTapTicks]) {
      out.push({ jump: true, dir, frac, hold, dj: -1, dir2: dir, runup });
      for (const dj of djT) for (const dir2 of [-1, 0, 1]) out.push({ jump: true, dir, frac, hold, dj, dir2, runup });
    }
  }
  return out;
})();
const AIR_PROGRAMS = PROGRAMS.filter((p) => !p.runup && (p.hold === MOVE.jumpHoldTicks || !p.jump));
const RUNWAY = 3;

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

  // o: { vx, hold (ticks of jump hold already granted), dropY }
  const simulate = (from, x, y, vy0, onGround, prog, djAvail, o = {}) => {
    const b = { x, y, w: MOVE.bodyW, h: MOVE.bodyH, vx: o.vx || 0, vy: vy0, bx: 0, onGround, dropY: o.dropY ?? null,
      ramp: prog.runup ? 1 : 0, rampDir: prog.runup ? prog.dir : 0, holdLeft: o.hold || 0, fallTop: y };
    if (prog.runup) b.vx = prog.dir * MOVE.runSpeed;
    let t = 0, jumped = !prog.jump, dj = djAvail && prog.dj >= 0, left = !onGround;
    const startCx = Math.floor(x / T), startCy = Math.floor((y - 1) / T);
    for (let step = 0; step < 150; step++) {
      const dir = (dj === false && prog.dj >= 0 && t >= prog.dj) ? prog.dir2 : prog.dir;
      const liquid = g.flag(Math.floor(b.x / T), Math.floor((b.y - 2) / T)) & F_LIQUID;
      if (!jumped && b.onGround) { b.vy = -MOVE.jumpVel; b.onGround = false; b.holdLeft = prog.hold; jumped = true; left = true; }
      if (dj && t >= prog.dj && !b.onGround) {
        // no air jump once the fall passes 1.7 floors
        if (!(b.vy > 0 && b.y - b.fallTop > MOVE.bigFall)) { b.vy = -MOVE.doubleJumpVel; b.holdLeft = 0; }
        dj = false;
      }
      stepBody(g, b, TICK, { dir, speed: prog.frac * (liquid ? LIQUID_SLOW : 1) });
      holdPush(b, true);
      trackFall(b);
      t += TICK;
      if (!b.onGround) left = true;
      const cx = Math.floor(b.x / T);
      // the automatic mantle onto a solid ledge (a one-cell step hop from the ground)
      if (b.hitWall !== 0 && b.hitWall === dir && (b.onGround || !(b.vy > 0 && b.y - b.fallTop > MOVE.bigFall))) {
        const hit = findLedge(g, b, b.hitWall, MOVE.ledgeGrabReach, null, b.onGround ? T : Infinity);
        if (hit && canStand(g, hit.cx, hit.cy)) { add(from, id(hit.cx, hit.cy, STAND)); return; }
      }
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
  // floor to build a run on: RUNWAY standable cells behind, on the same row
  const runway = (cx, cy, dir) => { for (let k = 1; k <= RUNWAY; k++) if (!canStand(g, cx - dir * k, cy)) return false; return true; };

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
      // [m] a roll-only gap at floor level: the dodge roll carries the hero sideways through it
      for (const ox of [-1, 1]) {
        if (g.tile(cx + ox, cy) !== ROLLGAP) continue;
        let k = cx + ox; while (g.tile(k, cy) === ROLLGAP && Math.abs(k - cx) <= 6) k += ox;
        if (Math.abs(k - cx) * T > MOVE.rollAccel / (1 - MOVE.frictionX) * MOVE.rollTime) continue;
        if (canStand(g, k, cy)) add(n, id(k, cy, STAND));
        else if (!isSolidTile(g.tile(k, cy))) simulate(n, (k + 0.5) * T, y, 0, false, { jump: false, dir: 0, frac: 1, hold: 0, dj: -1, dir2: 0 }, true);
      }
      if (isLadderTile(g.tile(cx, cy))) add(n, id(cx, cy, HANG));
      else if (isLadderTile(g.tile(cx, cy - 1))) add(n, id(cx, cy - 1, HANG));
      if (g.tile(cx, cy + 1) === LADDER_TOP) add(n, id(cx, cy + 1, HANG));
      const onOneWay = isOneWayTile(g.tile(cx, cy + 1));
      for (const p of PROGRAMS) if (!p.runup || runway(cx, cy, p.dir)) simulate(n, x, y, 0, true, p, true);
      if (onOneWay) for (const p of PROGRAMS) if (!p.jump && !p.runup) simulate(n, x, y, 0, false, p, true, { dropY: y });
    } else {
      const x = ladderCentreX(g, cx, cy), y = (cy + 0.5) * T + MOVE.bodyH / 2;
      if (isLadderTile(g.tile(cx, cy - 1))) add(n, id(cx, cy - 1, HANG));
      if (isLadderTile(g.tile(cx, cy + 1))) add(n, id(cx, cy + 1, HANG));
      if (g.tile(cx, cy) === LADDER_TOP && canStand(g, cx, cy - 1)) add(n, id(cx, cy - 1, STAND));
      if (canStand(g, cx, cy)) add(n, id(cx, cy, STAND));                    // step off at the foot
      for (const p of AIR_PROGRAMS) {
        // [m] leap off with a full jump (sideways pushes 0.3 cells a step) or let go
        const b0y = Math.min(y, (cy + 1) * T);
        if (p.jump) simulate(n, x, b0y, -MOVE.jumpVel, false, { ...p, jump: false }, true, { hold: p.hold, vx: p.dir * MOVE.ladderSidePush });
        else simulate(n, x, b0y, 0, false, p, true);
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
