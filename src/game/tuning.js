// Movement and feel constants. One place, because the level validator proves rooms against
// exactly these numbers - change them and `npm test` tells you which rooms stop working.

export const TICK = 1 / 60;

export const MOVE = {
  bodyW: 12, bodyH: 34,          // collision box (feet-centred)
  runSpeed: 176,                 // px/s  (~7.3 tiles/s)
  groundAccel: 2400,
  groundDecel: 3000,
  airAccel: 1700,
  airDecel: 700,
  gravityUp: 1500,
  gravityDown: 2050,
  maxFall: 640,
  jumpVel: 505,                  // apex ~85px = 3.5 tiles
  jumpCut: 0.45,                 // velocity kept when the button is released early
  doubleJumpVel: 455,            // +69px = 2.9 tiles
  coyote: 0.1,
  jumpBuffer: 0.12,
  rollSpeed: 310,
  rollTime: 0.36,
  rollInvuln: [0.02, 0.30],      // i-frame window inside the roll
  rollCooldown: 0.22,
  climbSpeed: 120,
  slamSpeed: 760,
  dropThrough: 0.22,
  ledgeGrabReach: 10,            // px above a ledge the hands may be to auto-mantle
  mantleTime: 0.2,
};
