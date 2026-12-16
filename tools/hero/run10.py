#!/usr/bin/env python3
"""run10.py: the hero's run as a 10-frame cycle with legs drawn for it, under the pack's upper body.
    python3 -I tools/hero/run10.py [--preview out.png]
Reads the pack's 8-frame run (assets/hero/run8.webp: what import_pack.py wrote; run this again after an import)
and writes assets/art/hero/run.webp and the run's entry in src/gen/hero.js.
  - The upper body (head, torso, arms, sash) is the pack's, from its two contact drawings (frames 0 and 4), cut off
    at the belt; it keeps the pack's lean, about 20 degrees from the hips to the head, so he is a forward wedge. The
    arms trailing behind him (glove, bracer and sleeve: a block about 21 px long behind his head) are taken in by
    ARM_IN px at the sleeve, so the block is 3 px shorter.
  - The legs are drawn here, per frame, by a small pixel routine: a thigh and a shin of two-bone IK from the hip to
    the ankle (the knee forward), a boot along the foot's angle, a dark outline round each leg, a lit front edge, a
    shaded back and a lit knee. The near leg is in the run's trouser ramp, the far leg a tone darker; the far one is
    drawn first. Their pixels are written at alpha 254: the game's load-time recolour (remapHeroPixels) keeps them
    as drawn here.
  - A cycle of 10 (the game picks the frame by the run's phase, 88 px of travel a cycle): contact, down, passing, up,
    float, for each foot. A support leg is given by where its ankle is, its knee bend and the foot's angle: the
    ankle's height comes from the boot on the floor and the pelvis is set at the height that bends the knee by
    exactly that (20-30 degrees on contact and down) while the foot slides back under him. The widest spread of the feet (toe to toe) is held to 0.85 of his height.
  - The body rides on the legs: the support leg sets the pelvis's height, so it is lowest on contact and rises
    through down, passing and up to the float (FLOAT_BOB); the upper body moves with it by whole pixels.
Needs Pillow and numpy.
"""
import json, math, re, sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC, OUT, GEN = ROOT / 'assets/hero/run8.webp', ROOT / 'assets/art/hero/run.webp', ROOT / 'src/gen/hero.js'
S = 64
FLOOR = 56.0               # the bottom edge of his soles' row (55)
CUT = 38                   # the upper body is the pack's drawing above this row (and the sash below it)
ARM_IN = 3                 # px the trailing arms are taken in by
ARM_ROWS = (26, 37)        # the rows of that block, and the column where it meets his back
ARM_SPLIT = 26
HIP_X = 31.5               # the middle of his pelvis in the pack's drawing
HIP_Y = 40.0
THIGH, SHIN = 8.3, 8.0     # hip to knee, knee to ankle
R_HIP, R_KNEE, R_ANK = 3.3, 2.6, 2.1
TICKS = [3, 2, 3, 2, 2, 3, 2, 3, 2, 2]
MAX_SPREAD = 0.85
FLOAT_BOB = -3.0           # the body's rise in the two float frames (px over the pack's drawing, - up)
# the near leg over the cycle (the far leg is the same five frames later), from its own hip:
#  ('st', ankle dx, knee bend, foot angle): a support leg, its boot on the floor (angle in degrees, + toe down); the
#     hip's height (the body's bob) is what puts the ankle there with the knee bent by that much
#  ('sw', ankle dx, ankle dy below the hip, foot angle): a swinging leg
NEAR = [
    ('st', 9.0, 23, -14),     # contact: the heel strikes ahead of him, the knee already giving
    ('st', 4.0, 29, 0),       # down: flat, the knee taking his weight
    ('st', -1.0, 24, 4),      # passing: under him
    ('st', -6.0, 14, 24),     # up: the heel lifting as he drives off
    ('sw', -8.8, 12.0, 55),   # float: the toe just off the floor behind
    ('sw', -11.0, 8.5, 68),   # (the other foot's contact) swinging up behind
    ('sw', -8.5, 4.5, 75),    # (down) the heel high behind
    ('sw', -2.5, 6.5, 55),    # (passing) tucked under the knee
    ('sw', 4.5, 7.5, 25),     # (up) the knee driving forward
    ('sw', 8.8, 12.3, -8),    # (float) reaching for the floor
]
NEAR_HIP, FAR_HIP = (0.6, 0.0), (-0.8, -0.5)   # each leg's hip from the middle of the pelvis
SRC_FRAME = [0, 0, 0, 0, 0, 4, 4, 4, 4, 4]


def hx(s): return np.array([int(s[i:i + 2], 16) for i in (1, 3, 5)] + [254], np.uint8)
# the run's trouser ramp (the cool greys remapHeroPixels gave the pack's legs, lifted off the floors' darks); the
# boots in the pack's blacks with its steel toe cap
NEAR_COL = {'out': hx('#1a1a22'), 'shade': hx('#3c3e4e'), 'body': hx('#52556a'), 'lit': hx('#6a6d86'), 'edge': hx('#7a7e96'), 'knee': hx('#8e92aa')}
FAR_COL = {'out': hx('#141418'), 'shade': hx('#2b2c37'), 'body': hx('#393b49'), 'lit': hx('#494b5b'), 'edge': hx('#56596b'), 'knee': hx('#62667a')}
BOOT = {'out': hx('#161516'), 'body': hx('#2e2c30'), 'lit': hx('#46444b'), 'sole': hx('#161516'), 'cap': hx('#7e838c'), 'capLit': hx('#c9cdd4')}
BOOT_FAR = {'out': hx('#121114'), 'body': hx('#1f1e22'), 'lit': hx('#2e2c30'), 'sole': hx('#121114'), 'cap': hx('#4e525a'), 'capLit': hx('#63666e')}
# the boot, in (along the foot toe-ward, up out of the sole) from the ankle
BOOT_P = [(-2.6, -2.3), (4.8, -2.3), (5.6, -1.0), (4.6, 0.6), (1.6, 2.4), (-1.9, 2.6)]
ANKLE_UP = 2.3


def frame_of(ang):
    u = (math.cos(math.radians(ang)), math.sin(math.radians(ang)))
    return u, (u[1], -u[0])


def boot_low(ang):
    """How far the boot reaches below the ankle at this angle."""
    u, v = frame_of(ang)
    return max(s * u[1] + h * v[1] for s, h in BOOT_P)


def leg_d(bend):
    return math.sqrt(THIGH * THIGH + SHIN * SHIN + 2 * THIGH * SHIN * math.cos(math.radians(bend)))


def ik(hx_, hy, ax, ay, a, b):
    dx, dy = ax - hx_, ay - hy
    d = min(max(math.hypot(dx, dy), abs(a - b) + 0.01), a + b - 0.01)
    base = math.atan2(dy, dx)
    c = max(-1, min(1, (a * a + d * d - b * b) / (2 * a * d)))
    # of the two solutions, the knee ahead of the line from hip to ankle (+x is forward)
    sols = [(hx_ + math.cos(base + s * math.acos(c)) * a, hy + math.sin(base + s * math.acos(c)) * a) for s in (-1, 1)]
    cross = lambda p: dx * (p[1] - hy) - dy * (p[0] - hx_)
    kx, ky = min(sols, key=cross)
    bend = 180 - math.degrees(math.acos(max(-1, min(1, (a * a + b * b - d * d) / (2 * a * b)))))
    return (kx, ky), bend


def seg_dist(px, py, x0, y0, x1, y1):
    vx, vy = x1 - x0, y1 - y0
    L2 = vx * vx + vy * vy
    t = 0 if L2 == 0 else max(0, min(1, ((px - x0) * vx + (py - y0) * vy) / L2))
    qx, qy = x0 + vx * t, y0 + vy * t
    return math.hypot(px - qx, py - qy), t, (px - qx, py - qy)


def in_poly(x, y, P):
    n, c = len(P), False
    for i in range(n):
        x0, y0 = P[i]; x1, y1 = P[(i + 1) % n]
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0): c = not c
    return c


def leg_layer(hip, ankle, ang, near):
    """One leg on a 64x64 RGBA layer: thigh, shin, boot, outline, shading."""
    (kx, ky), bend = ik(hip[0], hip[1], ankle[0], ankle[1], THIGH, SHIN)
    ax, ay = ankle
    C, B = (NEAR_COL, BOOT) if near else (FAR_COL, BOOT_FAR)
    kind = np.zeros((S, S), np.int8)        # 0 none, 1 cloth, 2 boot
    tone = np.zeros((S, S), np.int8)        # cloth: -1 shade, 0 body, 1 lit; boot: 0 body, 1 lit, 2 cap, 3 sole
    knee = np.zeros((S, S), bool)
    u, v = frame_of(ang)
    boot = [(ax + s * u[0] + h * v[0], ay + s * u[1] + h * v[1]) for s, h in BOOT_P]
    segs = ((hip[0], hip[1], kx, ky, R_HIP, R_KNEE), (kx, ky, ax, ay, R_KNEE, R_ANK))
    for y in range(S):
        for x in range(S):
            px, py = x + 0.5, y + 0.5
            best = None
            for (x0, y0, x1, y1, r0, r1) in segs:
                d, t, (ox, oy) = seg_dist(px, py, x0, y0, x1, y1)
                r = r0 + (r1 - r0) * t
                if d <= r and (best is None or d - r < best[0]):
                    # which side of the limb: the front-top (lit) or the back-bottom (shade)
                    nx, ny = -(y1 - y0), (x1 - x0)
                    nl = math.hypot(nx, ny) or 1
                    nx, ny = nx / nl, ny / nl
                    if nx * 0.8 - ny * 0.6 < 0: nx, ny = -nx, -ny
                    best = (d - r, (ox * nx + oy * ny) / r)
            if best is not None:
                kind[y, x] = 1
                tone[y, x] = 1 if best[1] > 0.3 else -1 if best[1] < -0.35 else 0
                if math.hypot(px - kx, py - ky) < 2.0 and best[1] > 0.2: knee[y, x] = True
            if in_poly(px, py, boot):
                kind[y, x] = 2
                s_ = (px - ax) * u[0] + (py - ay) * u[1]; h_ = (px - ax) * v[0] + (py - ay) * v[1]
                tone[y, x] = 2 if (s_ > 2.6 and h_ > -1.3) else 3 if h_ < -ANKLE_UP + 1.0 else 1 if h_ > 1.0 else 0
    out = np.zeros((S, S, 4), np.uint8)
    for y in range(S):
        for x in range(S):
            k = kind[y, x]
            if not k: continue
            nb = lambda dx, dy: kind[y + dy, x + dx] if 0 <= x + dx < S and 0 <= y + dy < S else 0
            edge = any(nb(dx, dy) == 0 for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))
            if k == 1:
                if edge: c = C['out']
                elif knee[y, x]: c = C['knee']
                elif tone[y, x] == 1 and (nb(1, 0) == 0 or nb(0, -1) == 0 or nb(1, -1) == 0 or nb(2, 0) == 0): c = C['edge']
                else: c = C['lit'] if tone[y, x] == 1 else C['shade'] if tone[y, x] == -1 else C['body']
            else:
                if edge: c = B['out']
                elif tone[y, x] == 2: c = B['capLit'] if nb(0, -1) != 2 or nb(1, -1) != 2 else B['cap']
                else: c = B['sole'] if tone[y, x] == 3 else B['lit'] if tone[y, x] == 1 else B['body']
            out[y, x] = c
    return out, bend, boot


def upper(sheet, i, bob):
    f = sheet[:, i * S:(i + 1) * S].copy()
    a = f[..., 3] > 0
    warm = (f[..., 0].astype(int) - f[..., 2].astype(int) > 40) & a
    keep = np.zeros((S, S), bool)
    keep[:CUT] = a[:CUT]
    keep[CUT:] = warm[CUT:]
    o = np.zeros_like(f)
    o[keep] = f[keep]
    # the trailing arms taken in: everything left of the split in those rows (but the sash) moves ARM_IN right, under
    # what is already there
    r0, r1 = ARM_ROWS
    blk = o[r0:r1 + 1, :ARM_SPLIT].copy()
    bw = (blk[..., 0].astype(int) - blk[..., 2].astype(int) > 40) & (blk[..., 3] > 0)
    o[r0:r1 + 1, :ARM_SPLIT][~bw] = 0
    for y in range(r1 - r0 + 1):
        for x in range(ARM_SPLIT - 1, -1, -1):
            p = blk[y, x]
            if p[3] == 0 or bw[y, x]: continue
            X = x + ARM_IN
            if X >= S: continue
            if o[r0 + y, X, 3] == 0 or X < ARM_SPLIT: o[r0 + y, X] = p
    if bob:
        o = np.roll(o, bob, axis=0)
        if bob < 0: o[bob:] = 0
        else: o[:bob] = 0
    return o


def over(dst, src):
    m = src[..., 3] > 0
    dst[m] = src[m]
    return dst


def stance_hip_y(e, hx_):
    """The hip's height that puts a support leg's ankle where its entry says with the knee bent by that much."""
    _, dx, bend, ang = e
    ay = FLOOR - boot_low(ang)
    return ay - math.sqrt(max(0.0, leg_d(bend) ** 2 - dx * dx)), (hx_ + dx, ay)


def build():
    sheet = np.array(Image.open(SRC).convert('RGBA'))
    frames, report = [], []
    for j in range(10):
        en, ef = NEAR[j], NEAR[(j + 5) % 10]
        # the pelvis's height: set by whichever leg is on the floor, or the float's
        if en[0] == 'st': hip_y = stance_hip_y(en, HIP_X + NEAR_HIP[0])[0] - NEAR_HIP[1]
        elif ef[0] == 'st': hip_y = stance_hip_y(ef, HIP_X + FAR_HIP[0])[0] - FAR_HIP[1]
        else: hip_y = HIP_Y + FLOAT_BOB
        bob = int(round(hip_y - HIP_Y))
        legs = []
        for e, (ox, oy), near in ((ef, FAR_HIP, False), (en, NEAR_HIP, True)):
            hip = (HIP_X + ox, hip_y + oy)
            if e[0] == 'st': ank, ang = stance_hip_y(e, hip[0])[1], e[3]
            else: ank, ang = (hip[0] + e[1], hip[1] + e[2]), e[3]
            legs.append(leg_layer(hip, ank, ang, near) + (ank,))
        (lf, bf, bootF, ankF), (ln, bn, bootN, ankN) = legs
        fr = np.zeros((S, S, 4), np.uint8)
        over(fr, lf); over(fr, ln)
        over(fr, upper(sheet, SRC_FRAME[j], bob))
        frames.append(fr)
        a = fr[..., 3] > 0
        ys, xs = np.nonzero(a.any(1))[0], np.nonzero(a[44:].any(0))[0]
        report.append((j, round(bn), round(bf), xs.max() - xs.min() + 1, int(FLOOR) - ys.min(), ankN[0] - HIP_X, ankF[0] - HIP_X, hip_y - HIP_Y))
    return frames, report


def main():
    frames, report = build()
    for j, bn, bf, spread, h, xn, xf, bob in report:
        flag = '' if spread <= MAX_SPREAD * h else '  << too wide'
        print('frame %d: hip %+4.1f, knees %3d / %3d deg (near / far), ankles %+5.1f / %+5.1f, feet spread %d px = %.2f of his height (%d px)%s' % (j, bob, bn, bf, xn, xf, spread, spread / h, h, flag))
    strip = np.concatenate(frames, axis=1)
    if '--preview' in sys.argv:
        Image.fromarray(strip, 'RGBA').save(sys.argv[sys.argv.index('--preview') + 1])
        return
    Image.fromarray(strip, 'RGBA').save(OUT, 'WEBP', lossless=True, method=6, exact=True)
    js = GEN.read_text()
    m = re.search(r'export const HERO = (\{.*?\});\n', js, re.S)
    H = json.loads(m.group(1))
    H['run'] = {**H['run'], 'n': len(frames), 'ticks': TICKS}
    js = js[:m.start(1)] + json.dumps(H, separators=(',', ':')) + js[m.end(1):]
    GEN.write_text(js)
    print('run: %d frames' % len(frames))


if __name__ == '__main__':
    main()
