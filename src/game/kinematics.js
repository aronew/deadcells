// The hero's basic motion integration, shared by the player controller and the level validator
// so that "provably reachable" means reachable with the real controls.
//
// [m] One tick in the kit's order (movement.md): gravity unless standing, the move with collision,
// x friction (and the knockback's own slower decay), y drag, then the run push. Jumps are set
// before the tick and the hold push comes after it.
import { MOVE } from './tuning.js';
import { moveBody } from './physics.js';

export function stepBody(grid, b, dt, o = {}) {
  if (!b.onGround) b.vy += MOVE.gravity * (o.grav ?? 1);
  moveBody(grid, b, dt, o.blockers);
  b.vx *= MOVE.frictionX;
  if (b.bx) { b.bx *= MOVE.bumpFrictionX; if (Math.abs(b.bx) < 2) b.bx = 0; }
  b.vy *= MOVE.frictionY;
  if (o.dir !== undefined) runPush(b, o.dir, o.speed ?? 1);
  // falling more than 1.7 floors halves the air speed every kit step
  if (!b.onGround && b.vy > 0 && b.fallTop !== undefined && b.y - b.fallTop > MOVE.bigFall) b.vx *= MOVE.bigFallDrag;
}

// The run: the ramp eases toward 1 and starts over whenever the stick changes direction.
export function runPush(b, dir, speed = 1) {
  if (dir !== b.rampDir) { b.ramp = 0; b.rampDir = dir; }
  if (!dir) return;
  b.ramp = (b.ramp || 0) + (1 - (b.ramp || 0)) * MOVE.rampLerp;
  b.vx += MOVE.runAccel * b.ramp * dir * speed;
}

// The jump hold: a push for each tick the button stays down, up to jumpHoldTicks.
export function holdPush(b, held) {
  if (b.holdLeft > 0) { if (held && b.vy < 0) { b.vy -= MOVE.jumpHold; b.holdLeft--; } else b.holdLeft = 0; }
}

// Track the top of the current flight, so falls can be measured from it.
export function trackFall(b) {
  if (b.onGround) { b.fallTop = b.y; return; }
  if (b.fallTop === undefined || b.y < b.fallTop) b.fallTop = b.y;
}

export const LIQUID_SLOW = 0.62;
