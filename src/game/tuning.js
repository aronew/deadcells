// Movement and feel constants. One place, because the level validator proves rooms against
// exactly these numbers - change them and `npm test` tells you which rooms stop working.

export const TICK = 1 / 60;

export const MOVE = {
  bodyW: 12, bodyH: 34,          // collision box (feet-centred)
  runSpeed: 216,                 // px/s  (9 tiles/s)
  groundAccel: 3600,             // full speed in four frames
  groundDecel: 4200,
  airAccel: 2800,
  airDecel: 1400,
  gravityUp: 1900,
  gravityDown: 2600,
  maxFall: 780,
  jumpVel: 568,                  // apex ~85px = 3.5 tiles, reached in 0.3s
  jumpCut: 0.45,                 // velocity kept when the button is released early
  doubleJumpVel: 510,            // +68px = 2.9 tiles
  coyote: 0.11,
  jumpBuffer: 0.13,
  rollSpeed: 370,
  rollTime: 0.34,
  rollInvuln: [0.02, 0.28],      // i-frame window inside the roll
  rollCooldown: 0.16,
  climbSpeed: 200,
  slamSpeed: 860,
  dropThrough: 0.22,
  ledgeGrabReach: 10,            // px above a ledge the hands may be to auto-mantle
  mantleTime: 0.16,
};
