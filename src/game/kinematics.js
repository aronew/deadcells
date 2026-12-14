// The hero's basic motion integration, shared by the player controller and the level validator
// so that "provably reachable" means reachable with the real controls.
import { approach } from '../core/util.js';
import { MOVE } from './tuning.js';

export function stepRun(b, dir, dt, speedMul = 1) {
  const target = dir * MOVE.runSpeed * speedMul;
  const acc = b.onGround ? (dir !== 0 ? MOVE.groundAccel : MOVE.groundDecel) : (dir !== 0 ? MOVE.airAccel : MOVE.airDecel);
  b.vx = approach(b.vx, target, acc * dt);
}

export function stepGravity(b, dt, scale = 1) {
  const g = b.vy < 0 ? MOVE.gravityUp : MOVE.gravityDown;
  b.vy = Math.min(b.vy + g * scale * dt, MOVE.maxFall);
}

export const LADDER_JUMP = 0.78;      // fraction of jump velocity when leaping off a ladder
export const LIQUID_SLOW = 0.62;
