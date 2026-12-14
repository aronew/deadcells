#!/usr/bin/env python3
"""prep.py: turn the hero's sheets from GPT Sol into game frames.
    python3 -I tools/hero/prep.py              every sheet that is in assets/hero/sol/
    python3 -I tools/hero/prep.py hero_run     only that one (the game data still lists every sheet that is ready)
It reads assets/hero/motion.json (written by tools/hero/build-book.mjs) for the grid and timing of each sheet, and
assets/hero/sol/<file>.png (or <file>_a.png and <file>_b.png for a sheet made in two parts). For each sheet it
  1. squares the canvas to the exact grid of 512-px cells,
  2. removes a flat background if the picture has no transparency (the colour of its corners: green, white...),
  3. rescales him so he stands 320 px tall in a 512 cell, whatever size he was drawn (measured on the idle sheet),
  4. places each drawing: soles on the ground line in grounded cells and in tall air poses, tucked poses hung at
     hip height, and lifts the frames the sheet asks to lift,
  5. on the marker sheets finds the cyan bar in his fist, records where it is and which way it points (the game
     draws the real weapon there) and removes it,
  6. finds the scarf wrap in each cell: that is where the game ties on the tails it draws,
  7. shrinks every cell 8 times and snaps each pixel to his palette,
then writes assets/art/hero/<animation>.webp (one strip of 64-px frames per animation), src/gen/hero.js (the
timing and anchors the game reads), refreshes src/gen/art.js, and, to look at, assets/hero/preview/<animation>.gif.
Needs Pillow and numpy.
"""
import json, math, sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC, OUT, PREVIEW = ROOT / 'assets/hero/sol', ROOT / 'assets/art/hero', ROOT / 'assets/hero/preview'
MOTION = json.loads((ROOT / 'assets/hero/motion.json').read_text())
CELL, GROUND, SHRINK = MOTION['cell'], MOTION['ground'], MOTION['shrink']
SMALL = CELL // SHRINK
STAND, HIPS = 320, 318          # his standing height, and where a tucked pose hangs
PAL = np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in MOTION['palette'].values()], np.float32)
LANCZOS = Image.Resampling.LANCZOS


def load(sheet):
    """The sheet as one RGBA picture on the exact grid, or None when it is not there yet."""
    w, h = sheet['cols'] * CELL, sheet['rows'] * CELL
    whole = SRC / (sheet['file'] + '.png')
    if whole.exists():
        im = Image.open(whole).convert('RGBA')
        return im if im.size == (w, h) else im.resize((w, h), LANCZOS)
    parts = sorted(SRC.glob(sheet['file'] + '_[a-z].png'))
    if not parts:
        return None
    out, y = Image.new('RGBA', (w, h)), 0
    for p in parts:
        im = Image.open(p).convert('RGBA')
        ph = max(1, round(im.height * w / im.width / CELL)) * CELL
        out.paste(im.resize((w, ph), LANCZOS), (0, y)); y += ph
    if y < h:
        sys.exit(f"{sheet['file']}: the parts make {y // CELL} rows, the sheet needs {sheet['rows']}")
    return out


def cut_background(a):
    """No transparency in the picture: its corner colour is the background."""
    if (a[..., 3] < 250).mean() > 0.05:
        return a
    key = np.median(np.concatenate([a[:8, :8, :3].reshape(-1, 3), a[-8:, -8:, :3].reshape(-1, 3),
                                    a[:8, -8:, :3].reshape(-1, 3), a[-8:, :8, :3].reshape(-1, 3)]), axis=0)
    d = np.sqrt(((a[..., :3] - key) ** 2).sum(-1))
    a[..., 3] = np.clip((d - 60) / 60, 0, 1) * 255
    return a


def box(cell):
    ys, xs = np.where(cell[..., 3] > 128)
    return (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1) if len(xs) else None


def cells(sheet):
    a = cut_background(np.array(load(sheet)).astype(np.float32)).astype(np.uint8)
    for n in range(sheet['cols'] * sheet['rows']):
        r, c = divmod(n, sheet['cols'])
        cell = a[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL].copy()
        # drop stray specks: an opaque pixel with almost nothing opaque around it
        op = (cell[..., 3] > 128).astype(np.int32)
        ii = np.pad(op, ((17, 16), (17, 16))).cumsum(0).cumsum(1)
        near = ii[33:, 33:] - ii[:-33, 33:] - ii[33:, :-33] + ii[:-33, :-33]
        cell[(op > 0) & (near < 60), 3] = 0
        yield n, cell


def scale_of():
    """How much to resize him: from his height on the idle sheet (1 when it is not there yet)."""
    idle = next(s for s in MOTION['sheets'] if s['file'] == 'hero_idle')
    if load(idle) is None:
        return 1.0
    hs = [b[3] - b[1] for _, c in cells(idle) for b in [box(c)] if b]
    return STAND / float(np.median(hs)) if hs else 1.0


def place(cell, k, centre, grounded):
    """The drawing resized by k and set down in a fresh cell, keeping its place relative to the sheet's centre."""
    b = box(cell)
    if b is None:
        return np.zeros_like(cell)
    crop = Image.fromarray(cell[b[1]:b[3], b[0]:b[2]])
    w, h = max(1, round(crop.width * k)), max(1, round(crop.height * k))
    crop = crop.resize((w, h), LANCZOS)
    x = round(centre + (b[0] - centre) * k)
    y = GROUND - h if grounded or h >= 0.8 * STAND else HIPS - h // 2
    canvas = Image.new('RGBA', (CELL, CELL))
    canvas.paste(crop, (x, y))
    return np.array(canvas)


def cyan(c):
    """The marker is pure #00FFFF. His hat band (#6FF0E0) and lantern glass are cyan too, but carry red."""
    r, g, b = c[..., 0].astype(np.int32), c[..., 1].astype(np.int32), c[..., 2].astype(np.int32)
    return (g > 190) & (b > 190) & (r < 70) & (abs(g - b) < 50)


def grip(cell, centre):
    """Find the marker bar, remove it, and say where his fist is and which way the long end points."""
    m = cyan(cell) & (cell[..., 3] > 64)
    ys, xs = np.where(m)
    if len(xs) < 40:
        return None
    # take the cyan tint off the bar's soft edge too
    pad = np.zeros_like(m)
    for dy in range(-3, 4):
        for dx in range(-3, 4):
            pad |= np.roll(np.roll(m, dy, 0), dx, 1)
    c = cell.astype(np.int32)
    tint = pad & (c[..., 2] > c[..., 0] + 30) & (c[..., 1] > c[..., 0] + 30)
    cell[m | tint, 3] = 0
    # the bar's axis, and the gap the fist leaves in it
    pts = np.stack([xs, ys], 1).astype(np.float32)
    mean = pts.mean(0)
    _, _, vt = np.linalg.svd(pts - mean, full_matrices=False)
    axis = vt[0]
    t = (pts - mean) @ axis
    lo, hi = t.min(), t.max()
    hist, edges = np.histogram(t, bins=max(8, int(hi - lo) // 2))
    empty = np.where(hist == 0)[0]
    if len(empty):
        # the longest run of empty bins is the fist
        runs, start = [], empty[0]
        for i in range(1, len(empty) + 1):
            if i == len(empty) or empty[i] != empty[i - 1] + 1:
                runs.append((start, empty[i - 1])); start = empty[i] if i < len(empty) else None
        s, e = max(runs, key=lambda r: r[1] - r[0])
        fist = (edges[s] + edges[e + 1]) / 2
    else:
        fist = None
    if fist is not None and lo < fist < hi:
        if hi - fist < fist - lo:            # the long end is the head of the weapon
            axis, fist = -axis, -fist
            lo, hi = -hi, -lo
        at = mean + axis * fist
    else:
        # no gap to see: the bar starts at his fist and runs out from his body, so the end nearer his middle is the fist
        body = (cell[..., 3] > 128)
        by, bx = np.where(body)
        mid = np.array([bx.mean(), by.mean()], np.float32) if len(bx) else mean
        e0, e1 = mean + axis * lo, mean + axis * hi
        if np.linalg.norm(e1 - mid) < np.linalg.norm(e0 - mid):
            axis = -axis
            lo, hi = -hi, -lo
        at = mean + axis * (lo - 6)
    ang = math.atan2(float(axis[1]), float(axis[0]))
    return [round((float(at[0]) - centre) / SHRINK, 2), round((float(at[1]) - GROUND) / SHRINK, 2), round(ang, 3)]


def scarf_mask(c):
    """His scarf is saffron; so are his sash and (nearly) the ring in his hair."""
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    return (r > 170) & (g > 0.45 * r) & (g < 0.88 * r) & (b < 0.45 * r)


def skin_mask(c):
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    return (r > 100) & (r < 225) & (g > 0.45 * r) & (g < 0.8 * r) & (b > 0.25 * r) & (b < 0.62 * r)


def blobs(m, step=4):
    """Connected patches of a mask, found on a coarse grid: a list of (ys, xs) in full-size pixels."""
    h, w = m.shape
    small = m[:h - h % step, :w - w % step].reshape(h // step, step, w // step, step).any((1, 3))
    seen = np.zeros_like(small)
    out = []
    for y0, x0 in zip(*np.where(small)):
        if seen[y0, x0]:
            continue
        stack, cells = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop(); cells.append((y, x))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                v, u = y + dy, x + dx
                if 0 <= v < small.shape[0] and 0 <= u < small.shape[1] and small[v, u] and not seen[v, u]:
                    seen[v, u] = True; stack.append((v, u))
        keep = np.zeros_like(small); cy, cx = zip(*cells); keep[list(cy), list(cx)] = True
        full = np.repeat(np.repeat(keep, step, 0), step, 1)
        full = np.pad(full, ((0, h - full.shape[0]), (0, w - full.shape[1])))
        ys, xs = np.where(full & m)
        out.append((ys, xs))
    return out


def neck(cell, centre):
    """The scarf wrap, where the game ties the tails on: the saffron patch that touches his face and neck, not the
    sash at his belt or the ring in his hair. Its middle, a little toward his back."""
    rgb = cell[..., :3].astype(np.float32); solid = cell[..., 3] > 128
    parts = [p for p in blobs(scarf_mask(rgb) & solid) if len(p[0]) >= 60]
    if not parts:
        return None
    skin = skin_mask(rgb) & solid
    near = np.zeros_like(skin)
    for dy in range(-10, 11, 2):
        for dx in range(-10, 11, 2):
            near |= np.roll(np.roll(skin, dy, 0), dx, 1)
    touch = [int(near[ys, xs].sum()) for ys, xs in parts]
    if max(touch) >= 20:
        ys, xs = parts[int(np.argmax(touch))]
    else:
        # his face is turned away (the ladder): the highest big patch
        ys, xs = min(parts, key=lambda p: p[0].mean() - len(p[0]) * 0.002)
    x = float(np.percentile(xs, 30))
    return [round((x - centre) / SHRINK, 2), round((float(ys.mean()) - GROUND) / SHRINK, 2)]


def shrink(cell):
    """8 times smaller, hard edged, in his colours."""
    a = cell.astype(np.float32)
    al = a[..., 3:4] / 255
    rgb = (a[..., :3] * al).reshape(SMALL, SHRINK, SMALL, SHRINK, 3).sum((1, 3))
    cover = al.reshape(SMALL, SHRINK, SMALL, SHRINK).sum((1, 3))
    rgb = rgb / np.maximum(cover, 1e-6)[..., None]
    solid = cover / SHRINK ** 2 > 0.45
    idx = ((rgb[:, :, None, :] - PAL[None, None]) ** 2).sum(-1).argmin(-1)
    out = np.zeros((SMALL, SMALL, 4), np.uint8)
    out[..., :3] = PAL[idx]
    out[..., 3] = solid * 255
    return out


def sheet_frames(sheet, k):
    """Every frame of one sheet: (small RGBA, neck, grip)."""
    res = []
    for n, cell in cells(sheet):
        c = place(cell, k, sheet['centre'], n + 1 in sheet['grounded'])
        up = sheet['lift'].get(str(n + 1), 0)
        if up:
            c = np.roll(c, -up, axis=0)
        g = grip(c, sheet['centre']) if sheet['grip'] else None
        res.append((shrink(c), neck(c, sheet['centre']), g))
    return res


def write_game_data(done):
    """src/gen/hero.js: every animation whose frames exist. Frames left from a figure with another palette (an earlier
    hero) are dropped the first time a sheet of the new one comes in, so the game never mixes two figures: until
    the rest of his sheets arrive it draws those animations with the stand-in figure in his colours."""
    keep = ROOT / 'assets/hero/frames.json'
    old = json.loads(keep.read_text()) if keep.exists() else {}
    same = old.get('_palette') == MOTION['palette']
    if not done and not same:
        print('no sheets of this figure yet: the game data is left as it was'); return
    anims = {}
    for sheet in MOTION['sheets']:
        for an in sheet['anims']:
            data = done.get(an['name'])
            strip = OUT / (an['name'] + '.webp')
            if data is None and same and strip.exists():
                data = old.get(an['name'])
            if data is None:
                if not same:
                    strip.unlink(missing_ok=True); (PREVIEW / (an['name'] + '.gif')).unlink(missing_ok=True)
                continue
            anims[an['name']] = data
    keep.write_text(json.dumps({'_palette': MOTION['palette'], **anims}, indent=1) + '\n')
    js = ('// Generated by tools/hero/prep.py - do not edit.\n'
          '// The hero\'s drawn animations: frames are 64 px, (ax, ay) is the point between his feet, neck is where\n'
          '// the scarf tails are tied on and grip where a weapon goes (x, y, angle), both relative to (ax, ay).\n'
          '// HERO_LOOK: his colours, for the stand-in figure and the scarf tails.\n'
          'export const HERO = ' + json.dumps(anims, separators=(',', ':')) + ';\n'
          'export const HERO_LOOK = ' + json.dumps(MOTION['look'], separators=(',', ':')) + ';\n')
    (ROOT / 'src/gen/hero.js').write_text(js)
    print(f'src/gen/hero.js: {len(anims)} animations' + ('' if same else ' (the earlier figure\'s frames were dropped)'))


def main(only):
    k = scale_of()
    print(f'scale {k:.3f}')
    OUT.mkdir(parents=True, exist_ok=True); PREVIEW.mkdir(parents=True, exist_ok=True)
    done = {}
    for sheet in MOTION['sheets']:
        if only and sheet['file'] not in only:
            continue
        if load(sheet) is None:
            continue
        frames = sheet_frames(sheet, k)
        for an in sheet['anims']:
            part = frames[an['first']:an['first'] + an['count']]
            strip = Image.new('RGBA', (SMALL * len(part), SMALL))
            for i, (im, _, _) in enumerate(part):
                strip.paste(Image.fromarray(im), (i * SMALL, 0))
            strip.save(OUT / (an['name'] + '.webp'), 'WEBP', lossless=True, method=6)
            big = [Image.fromarray(im).resize((SMALL * 4, SMALL * 4), Image.Resampling.NEAREST) for im, _, _ in part]
            bg = [Image.alpha_composite(Image.new('RGBA', b.size, (40, 48, 66, 255)), b).convert('P') for b in big]
            bg[0].save(PREVIEW / (an['name'] + '.gif'), save_all=True, append_images=bg[1:],
                       duration=[round(t * 1000 / 60) for t in an['ticks']], loop=0)
            d = {'n': an['count'], 'ax': sheet['centre'] // SHRINK, 'ay': GROUND // SHRINK, 'loop': an['loop'],
                 'ticks': an['ticks'], 'neck': [f[1] for f in part]}
            if sheet['grip']:
                d['grip'] = [f[2] for f in part]
            for key in ('contact', 'loopFrom'):
                if key in an:
                    d[key] = an[key]
            done[an['name']] = d
            miss = sum(1 for f in part if f[1] is None)
            gm = sum(1 for f in part if sheet['grip'] and f[2] is None)
            print(f"{sheet['file']} -> hero/{an['name']}  {an['count']} frames" + (f'  ({miss} without a scarf)' if miss else '') + (f'  ({gm} without a marker)' if gm else ''))
    write_game_data(done)
    sys.path.insert(0, str(ROOT / 'tools'))
    import process_art
    process_art.write_manifest()


if __name__ == '__main__':
    main(set(a[:-4] if a.endswith('.png') else a for a in sys.argv[1:]))
