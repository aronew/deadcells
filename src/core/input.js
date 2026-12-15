// Unified input: keyboard, mouse buttons, gamepad and touch feed one set of named actions.
// Each action exposes held / pressed-this-tick / released-this-tick, plus a short press buffer
// so that a button hit a few frames early still counts (jump, roll and attack buffering).

export const ACTIONS = ['left', 'right', 'up', 'down', 'jump', 'roll', 'attack', 'alt', 'skill1', 'skill2',
  'heal', 'interact', 'map', 'pause', 'confirm', 'cancel'];

const KEYMAP = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  Space: 'jump', KeyZ: 'jump',
  ShiftLeft: 'roll', ShiftRight: 'roll', KeyL: 'roll', KeyC: 'roll',
  KeyJ: 'attack', KeyX: 'attack',
  KeyK: 'alt', KeyV: 'alt',
  KeyQ: 'skill1', KeyU: 'skill1',
  KeyR: 'skill2', KeyI: 'skill2',
  KeyF: 'heal', KeyH: 'heal',
  KeyE: 'interact', Enter: 'interact',
  Tab: 'map', KeyM: 'map',
  Escape: 'pause', KeyP: 'pause',
};
// Menu aliases layered on top of gameplay keys.
const MENU_ALIAS = { jump: 'confirm', interact: 'confirm', attack: 'confirm', roll: 'cancel', pause: 'cancel' };

// [m] How long a press waits for a tick that can use it: the kit has no jump buffer (one kit step,
// 1/30 s) and buffers the roll for 0.3 s; everything else keeps a short buffer.
const BUFFER = { jump: 0.03, roll: 0.3 };         // 0.03: the press tick and the next one

const PAD_BUTTONS = { 0: 'jump', 1: 'roll', 2: 'attack', 3: 'alt', 4: 'heal', 5: 'interact', 6: 'skill1', 7: 'skill2',
  8: 'map', 9: 'pause', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };

export class Input {
  constructor(target = window) {
    this.held = {}; this.pressed = {}; this.released = {}; this.buffer = {};
    this.src = { key: {}, pad: {}, touch: {}, mouse: {} };
    for (const a of ACTIONS) { this.held[a] = false; this.pressed[a] = false; this.released[a] = false; this.buffer[a] = 0; }
    this.anyPressed = false;
    this.lastDevice = 'key';
    this.padConnected = false;
    this.touchActive = false;
    this._anyEdge = false;
    this._queue = [];            // edges collected between ticks so quick taps are never lost
    if (!target || !target.addEventListener) return;
    target.addEventListener('keydown', (e) => {
      const a = KEYMAP[e.code];
      if (!a) return;
      e.preventDefault();
      if (e.repeat) return;
      this.lastDevice = 'key';
      this._set('key', a, true);
    });
    target.addEventListener('keyup', (e) => {
      const a = KEYMAP[e.code];
      if (!a) return;
      e.preventDefault();
      // Two keys can map to one action; only release when none of them is down.
      this._keysDown.delete(e.code);
      let still = false;
      for (const c of this._keysDown) if (KEYMAP[c] === a) still = true;
      if (!still) this._set('key', a, false);
    });
    this._keysDown = new Set();
    target.addEventListener('keydown', (e) => { if (KEYMAP[e.code]) this._keysDown.add(e.code); }, true);
    target.addEventListener('blur', () => { this._keysDown.clear(); for (const a of ACTIONS) { this._set('key', a, false); this._set('mouse', a, false); this._set('touch', a, false); } });
    target.addEventListener('gamepadconnected', () => { this.padConnected = true; });
  }

  bindMouse(el) {
    el.addEventListener('mousedown', (e) => {
      if (this.touchActive) return;
      if (e.button === 0) this._set('mouse', 'attack', true);
      if (e.button === 2) this._set('mouse', 'alt', true);
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this._set('mouse', 'attack', false);
      if (e.button === 2) this._set('mouse', 'alt', false);
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _set(source, action, down) {
    const s = this.src[source];
    if (!!s[action] === down) return;
    s[action] = down;
    this._queue.push([action, down]);
  }

  setTouch(action, down) { this.lastDevice = 'touch'; this._set('touch', action, down); }

  _pollPad() {
    const pads = (typeof navigator !== 'undefined' && navigator.getGamepads) ? navigator.getGamepads() : [];
    let gp = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    if (!gp) { if (this.padConnected) { for (const a of ACTIONS) this._set('pad', a, false); this.padConnected = false; } return; }
    this.padConnected = true;
    const want = {};
    gp.buttons.forEach((b, i) => { const a = PAD_BUTTONS[i]; if (a && (b.pressed || b.value > 0.4)) want[a] = true; });
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    if (ax < -0.35) want.left = true; if (ax > 0.35) want.right = true;
    if (ay < -0.55) want.up = true; if (ay > 0.55) want.down = true;
    for (const a of ACTIONS) {
      const d = !!want[a];
      if (d && !this.src.pad[a]) this.lastDevice = 'pad';
      this._set('pad', a, d);
    }
  }

  // Call once per fixed tick, before game logic.
  tick(dt) {
    this._pollPad();
    for (const a of ACTIONS) { this.pressed[a] = false; this.released[a] = false; if (this.buffer[a] > 0) this.buffer[a] -= dt; }
    this.anyPressed = false;
    const q = this._queue; this._queue = [];
    for (const [a, down] of q) {
      const now = !!(this.src.key[a] || this.src.pad[a] || this.src.touch[a] || this.src.mouse[a]);
      if (down) {
        // A press edge counts even if the release already arrived in the same tick.
        if (!this.held[a] || !now) { this.pressed[a] = true; this.buffer[a] = BUFFER[a] ?? 0.14; this.anyPressed = true; }
        this.held[a] = now;
      } else {
        if (this.held[a] && !now) this.released[a] = true;
        this.held[a] = now;
      }
    }
    for (const g in MENU_ALIAS) {
      const m = MENU_ALIAS[g];
      if (this.pressed[g]) this.pressed[m] = true;
    }
  }

  // Consume a buffered press (returns true once per press, within the buffer window).
  take(a) { if (this.buffer[a] > 0) { this.buffer[a] = 0; return true; } return false; }
  peek(a) { return this.buffer[a] > 0; }
  clear() { for (const a of ACTIONS) { this.buffer[a] = 0; this.pressed[a] = false; } }
  get moveX() { return (this.held.right ? 1 : 0) - (this.held.left ? 1 : 0); }
  get moveY() { return (this.held.down ? 1 : 0) - (this.held.up ? 1 : 0); }

  rumble(strength = 0.5, ms = 80) {
    try {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const p of pads) if (p && p.vibrationActuator) p.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 });
    } catch (e) { /* not supported */ }
  }
}

// Human readable prompt for an action on the device last used.
export function promptFor(input, action) {
  const key = { jump: 'SPACE', roll: 'SHIFT', attack: 'J', alt: 'K', skill1: 'Q', skill2: 'R', heal: 'F', interact: 'E', map: 'TAB', pause: 'ESC',
    up: 'W', down: 'S', left: 'A', right: 'D', confirm: 'SPACE', cancel: 'ESC' };
  const pad = { jump: 'A', roll: 'B', attack: 'X', alt: 'Y', skill1: 'LT', skill2: 'RT', heal: 'LB', interact: 'RB', map: 'BACK', pause: 'START',
    up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', confirm: 'A', cancel: 'B' };
  const touch = { jump: 'JUMP', roll: 'ROLL', attack: 'ATK', alt: 'ALT', skill1: 'S1', skill2: 'S2', heal: 'HEAL', interact: 'USE', map: 'MAP', pause: 'II',
    up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', confirm: 'JUMP', cancel: 'ROLL' };
  const t = input.lastDevice === 'pad' ? pad : input.lastDevice === 'touch' ? touch : key;
  return t[action] || action.toUpperCase();
}
