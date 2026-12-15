// Axis-separated AABB movement against the tile grid. Pure functions over a "grid view"
// ({w,h,tile(x,y)}), so the game and the offline level validator share the same code.
import { T, isSolidTile, isOneWayTile, isLadderTile, SPIKE, ROLLGAP } from '../world/tiles.js';

// Body: {x (centre), y (feet), w, h, vx, vy, bx (knockback), onGround, dropY, hitWall, hitCeil, ignoreOneWay}
// dropY: the feet height a drop through a one-way platform started at; one-ways are ignored until
// the feet are DROP_DEPTH below it.
// blockers: optional array of {x0,y0,x1,y1} dynamic solids (doors).

export const DROP_DEPTH = 2 * T;

// roll: the body is dodge-rolling, so roll-only gaps let it through
function solidAt(grid, cx, cy, roll = false) { const t = grid.tile(cx, cy); return t === ROLLGAP ? !roll : isSolidTile(t); }

export function boxHitsSolid(grid, x0, y0, x1, y1, blockers, roll = false) {
  const cx0 = Math.floor(x0 / T), cx1 = Math.floor((x1 - 0.001) / T);
  const cy0 = Math.floor(y0 / T), cy1 = Math.floor((y1 - 0.001) / T);
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) if (solidAt(grid, cx, cy, roll)) return true;
  if (blockers) for (const b of blockers) if (!b.open && x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0) return true;
  return false;
}

export function moveBody(grid, b, dt, blockers) {
  const hw = b.w / 2, R = !!b.rollThrough;
  b.hitWall = 0; b.hitCeil = false;
  const wasGround = b.onGround;
  // ---- horizontal
  let dx = (b.vx + (b.bx || 0)) * dt;
  if (dx !== 0) {
    let nx = b.x + dx;
    const y0 = b.y - b.h, y1 = b.y, dir = dx > 0 ? 1 : -1;
    let hit = false;
    if (boxHitsSolid(grid, nx - hw, y0, nx + hw, y1, null, R)) {
      // slide up to the tile edge
      hit = true;
      if (dir > 0) {
        const edge = Math.floor((nx + hw) / T) * T;
        nx = Math.min(nx, edge - hw - 0.001);
      } else {
        const edge = (Math.floor((nx - hw) / T) + 1) * T;
        nx = Math.max(nx, edge + hw + 0.001);
      }
    }
    // doors are not on the grid: stop against their own faces
    if (blockers) for (const k of blockers) {
      if (k.open || !(nx - hw < k.x1 && nx + hw > k.x0 && y0 < k.y1 && y1 > k.y0)) continue;
      hit = true;
      nx = dir > 0 ? Math.min(nx, k.x0 - hw - 0.001) : Math.max(nx, k.x1 + hw + 0.001);
    }
    if (hit) {
      // multi-cell overlap: fall back to a few shrinking steps
      if (boxHitsSolid(grid, nx - hw, y0, nx + hw, y1, blockers, R)) {
        nx = b.x;
        let step = dx;
        for (let i = 0; i < 5; i++) {
          step *= 0.5;
          if (!boxHitsSolid(grid, nx + step - hw, y0, nx + step + hw, y1, blockers, R)) nx += step;
        }
      }
      b.hitWall = dir; b.vx = 0; b.bx = 0;
    }
    b.x = nx;
  }
  // ---- vertical
  let dy = b.vy * dt;
  b.onGround = false; b.onOneWay = false;
  if (dy !== 0 || wasGround) {
    if (dy === 0) dy = 0.5;                      // keep ground contact when resting
    let ny = b.y + dy;
    const x0 = b.x - hw, x1 = b.x + hw;
    if (dy > 0) {
      let landed = false;
      if (boxHitsSolid(grid, x0, ny - b.h, x1, ny, blockers, R)) {
        // snap feet to the top of the first solid row crossed
        const row = Math.floor(ny / T);
        let top = row * T;
        if (boxHitsSolid(grid, x0, top - b.h, x1, top, blockers, R)) {
          // blocker (door) rather than a tile row: step back
          top = b.y;
        }
        ny = top; landed = true;
      } else if (!b.ignoreOneWay) {
        const below = b.dropY != null ? b.dropY + DROP_DEPTH : -Infinity;
        // one-way platforms: only when the feet cross the platform top this step
        const r0 = Math.floor((b.y + 0.001) / T), r1 = Math.floor(ny / T);
        const cx0 = Math.floor(x0 / T), cx1 = Math.floor((x1 - 0.001) / T);
        outer: for (let r = Math.max(r0, 0); r <= r1; r++) {
          const top = r * T;
          if (b.y > top + 0.01 || top < below) continue;
          for (let cx = cx0; cx <= cx1; cx++) {
            if (isOneWayTile(grid.tile(cx, r))) { ny = top; landed = true; b.onOneWay = true; break outer; }
          }
        }
      }
      if (landed) { b.onGround = true; b.vy = 0; }
      b.y = ny;
      if (b.dropY != null && (landed || b.y > b.dropY + DROP_DEPTH)) b.dropY = null;
    } else {
      // clipped a ceiling corner by a few pixels: slip around it instead of losing the jump
      if (b.cornerNudge && boxHitsSolid(grid, x0, ny - b.h, x1, ny, blockers, R)) {
        const pref = b.vx < 0 ? -1 : 1;
        for (let s = 1; s <= 5; s++) {
          let done = false;
          for (const d of [pref * s, -pref * s]) {
            if (!boxHitsSolid(grid, x0 + d, ny - b.h, x1 + d, ny, blockers, R) && !boxHitsSolid(grid, x0 + d, b.y - b.h, x1 + d, b.y, blockers, R)) { b.x += d; b.y = ny; done = true; break; }
          }
          if (done) return b;
        }
      }
      if (boxHitsSolid(grid, x0, ny - b.h, x1, ny, blockers, R)) {
        const row = Math.floor((ny - b.h) / T);
        ny = (row + 1) * T + b.h + 0.001;
        if (boxHitsSolid(grid, x0, ny - b.h, x1, ny, blockers, R)) ny = b.y;
        b.vy = 0; b.hitCeil = true;
      }
      b.y = ny;
    }
  }
  return b;
}

export function onLadder(grid, x, y, h) {
  // true when the body's middle overlaps a ladder cell
  const cx = Math.floor(x / T);
  const cyA = Math.floor((y - h * 0.5) / T), cyB = Math.floor((y - 2) / T);
  return isLadderTile(grid.tile(cx, cyA)) || isLadderTile(grid.tile(cx, cyB));
}

export function ladderBelowFeet(grid, x, y) {
  const cx = Math.floor(x / T), cy = Math.floor((y + 2) / T);
  return isLadderTile(grid.tile(cx, cy));
}

// Centre x of the ladder group containing column cx (ladders may be two cells wide).
export function ladderCentreX(grid, cx, cy) {
  let a = cx, b = cx;
  while (isLadderTile(grid.tile(a - 1, cy))) a--;
  while (isLadderTile(grid.tile(b + 1, cy))) b++;
  return ((a + b + 1) / 2) * T;
}

export function touchesSpike(grid, x, y, w) {
  const cy = Math.floor((y - 2) / T);
  const cx0 = Math.floor((x - w / 2 + 2) / T), cx1 = Math.floor((x + w / 2 - 2) / T);
  for (let cx = cx0; cx <= cx1; cx++) if (grid.tile(cx, cy) === SPIKE) return true;
  return false;
}

// Is there something to stand on directly under this point?
export function groundBelow(grid, x, y) {
  const cx = Math.floor(x / T), cy = Math.floor((y + 1) / T);
  const t = grid.tile(cx, cy);
  return isSolidTile(t) || isOneWayTile(t);
}

// Grid DDA line of sight between two world points (solid tiles block).
export function lineOfSight(grid, ax, ay, bx, by, blockers) {
  const dx = bx - ax, dy = by - ay;
  const d = Math.hypot(dx, dy);
  if (d < 1) return true;
  const steps = Math.ceil(d / (T * 0.45));
  for (let i = 1; i < steps; i++) {
    const px = ax + (dx * i) / steps, py = ay + (dy * i) / steps;
    if (solidAt(grid, Math.floor(px / T), Math.floor(py / T))) return false;
    if (blockers) for (const b of blockers) if (!b.open && px > b.x0 && px < b.x1 && py > b.y0 && py < b.y1) return false;
  }
  return true;
}

// Cast a ray; returns distance to the first solid (capped at maxDist).
export function rayDist(grid, ax, ay, dirx, diry, maxDist) {
  const step = 4;
  for (let d = 0; d < maxDist; d += step) {
    if (solidAt(grid, Math.floor((ax + dirx * d) / T), Math.floor((ay + diry * d) / T))) return d;
  }
  return maxDist;
}

// [m] The automatic mantle: the cell beside the hero is solid with free space above it, its top is
// within reach of the top of the head, and there is room to stand there. Never a one-way platform.
// maxUp limits how far above the feet the ledge may be (a step hop takes one cell).
export function findLedge(grid, b, dir, reach, blockers, maxUp = Infinity) {
  const wx = Math.floor((b.x + dir * (b.w / 2 + 2)) / T);
  for (let cy = Math.floor((b.y - b.h - reach) / T); cy <= Math.floor((b.y - 10) / T); cy++) {
    if (!isSolidTile(grid.tile(wx, cy)) || isSolidTile(grid.tile(wx, cy - 1)) || isSolidTile(grid.tile(wx, cy - 2))) continue;
    const top = cy * T;
    if (top < b.y - b.h - reach || top > b.y - 10 || b.y - top > maxUp) continue;
    const tx = (wx + 0.5) * T;
    if (boxHitsSolid(grid, tx - b.w / 2, top - b.h, tx + b.w / 2, top, blockers)) continue;
    // nothing overhead on this side either
    if (isSolidTile(grid.tile(Math.floor(b.x / T), Math.floor((top - b.h + 2) / T)))) continue;
    return { x1: tx, y1: top, cx: wx, cy: cy - 1 };
  }
  return null;
}
