// Movement and feel constants. One place, because the level validator proves rooms against
// exactly these numbers - change them and `npm test` tells you which rooms stop working.
//
// [m] The kit's hero runs at 30 fixed steps a second in cells per step (movement.md). The game ticks
// at 60 Hz, so each per-step factor is converted to a per-tick one: a multiplier m becomes sqrt(m),
// and a per-step push is sized so the steady speed it reaches is the kit's. The three jump
// impulses are fitted so the 60 Hz jump lands on the kit's simulated numbers: apex 1.95 cells
// with a full hold, 1.24 tapped, 3.85 with a double jump at the apex, 0.567 s in the air, and a
// running jump of 5.6 cells (10.5 with the double jump).

export const TICK = 1 / 60;
const T = 24, KIT_HZ = 30, cps = T * KIT_HZ;          // one cell per kit step, in px/s
const perTick = (m) => Math.pow(m, KIT_HZ / 60);

export const KIT = {
  frictionX: 0.3, frictionY: 0.9, bumpFrictionX: 0.82, bumpFrictionY: 0.94,
  runAccel: 0.23, rampLerp: 0.15, terminalFall: 0.65,
  jump: 0.36, jumpHold: 0.1, jumpHoldSteps: 3, doubleJump: 0.65,
  floorCells: 6, bigFallFloors: 1.7,
  rollPush: 0.33, rollAirMul: 0.7, climb: 0.55,
};

export const MOVE = {
  bodyW: 12, bodyH: 34,          // collision box (feet-centred)
  // ---- run: x friction 0.3 a step, a push of 0.23 x ramp, the ramp eases in over ~15 steps (0.5 s)
  frictionX: perTick(KIT.frictionX),                                  // 0.548 a tick: no slide
  bumpFrictionX: perTick(KIT.bumpFrictionX),                          // knockback decays on its own
  runSpeed: KIT.runAccel / (1 - KIT.frictionX) * cps,                 // 237 px/s (9.86 cells/s)
  get runAccel() { return this.runSpeed * (1 - this.frictionX); },    // px/s added a tick at full ramp
  rampLerp: 1 - perTick(1 - KIT.rampLerp),
  // ---- fall: gravity then drag 0.9 a step, so the fall settles at 0.65 cells a step (468 px/s), no cap
  frictionY: perTick(KIT.frictionY),
  terminalFall: KIT.terminalFall * cps,
  get gravity() { return this.terminalFall * (1 - this.frictionY); }, // px/s added a tick (~1440 px/s^2)
  // ---- jump: impulse, then a push for each tick the button is held, up to 0.1 s; letting go cuts nothing
  jumpVel: 294,
  jumpHold: 39, jumpHoldTicks: 6, jumpTapTicks: 2,                    // a tap still holds for one kit step
  doubleJumpVel: 460,            // no hold bonus
  coyote: 0.12,
  jumpBuffer: 1 / KIT_HZ,        // [m] no jump buffer: the press must land on a step that allows it
  bigFall: KIT.bigFallFloors * KIT.floorCells * T,   // past 1.7 floors: no air jump, no mantle, half air speed
  bigFallDrag: perTick(0.5),
  // ---- dodge roll: 0.4 s, a push of 0.33 a step (x0.7 in the air), invulnerable throughout
  rollTime: 0.4,
  get rollAccel() { return KIT.rollPush / (1 - KIT.frictionX) * cps * (1 - this.frictionX); },   // steady 339 px/s
  rollAirMul: KIT.rollAirMul,
  rollCooldown: 0.37,
  rollBuffer: 0.3,
  perfectDodge: 0.25,            // a blow dodged this early in the roll is a perfect dodge
  rollCrowdExtend: 0.1,          // the roll runs on while it overlaps an enemy
  rollEndKeep: 0.75,
  // ---- ladders: 0.55 cells a step, x1.5 for the first 0.3 s
  climbSpeed: KIT.climb * cps,   // 396 px/s
  climbBoost: 1.5, climbBoostTime: 0.3,
  ladderLock: { up: 0.25, down: 0.35, side: 0.4 },   // no regrab for this long after leaving by a jump
  ladderSidePush: 0.3 * cps,
  // ---- one-way platforms: down + jump drops through; they are ignored until 2 cells below
  dropDepth: 2 * T,
  // ---- ground pound: from 1.5 cells up, dy x0.3, gravity x1.5, through one-way platforms
  slamMinHeight: 1.5 * T,
  slamGravity: 1.5,
  slamDoubleTap: 0.25,
  slam: { small: { power: 35, r: T }, big: { power: 90, r: 2 * T, floors: 1 }, huge: { mul: 1.5, floors: 2.5 } },
  // ---- ledges: an automatic mantle onto a solid ledge the hands reach, then a 0.1 s control lock
  ledgeGrabReach: 10,            // px above a ledge the top of the head may be to auto-mantle
  mantleTime: 0.14,
  mantleLock: 0.1,
  // ---- landing: no damage from height, a stun by height in floors; a roll counts the height x0.65
  landStun: [[3, 2], [2, 1], [1.3, 0.1], [0.6, 0.01]],
  landRollMul: 0.65,
  // ---- speed combo: x(1 + 0.4k), k = 0.5 after 4.5 quick kills, 1 after 9
  combo: { per: 0.4, half: 4.5, full: 9, decay: 0.5 },   // decay: kills a second the streak loses
};
