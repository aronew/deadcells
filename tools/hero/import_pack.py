#!/usr/bin/env python3
"""import_pack.py: bring in a finished animation pack for the hero and make the game's frames from it.
    python3 -I tools/hero/import_pack.py [pack folder]        default: assets/hero/sol_pack
A pack is a folder of 512-px cells drawn to one pivot, with their data:
  Sexton.json        every sheet's file, pivot, frames, ticks, scarf knot, weapon marker and named clips
  Sheets/*.png       the sheets, four cells across, read left to right then down
  WithoutMarkers/    the marker sheets with the art under the cyan bar restored (used instead of the marked ones)
  Inbetweens/        the roll and the somersault with extra drawings over the same time (used for both)
The last two are optional, and so are the scarf knots and the weapon markers in Sexton.json. A pack without them
(the pixel-art revision) has its roll and somersault taken from its own clips, no scarf knot (the sheets draw the
whole scarf), and its weapon markers read off the cyan bars in the art: the end of the bar at his glove is the grip,
the bar's direction the weapon's, and the bar is then painted out from the colours around it.
Nothing is guessed: each cell is shrunk 8 times about its own pivot, so the point between his feet lands on (ax, ay)
of a 64-px frame, and snapped to his palette. The scarf knot becomes `neck`, where the game ties on the tails it
draws, and the marker's grip point and direction become `grip`, where it draws the weapon. Writes
assets/art/hero/<animation>.webp, src/gen/hero.js, assets/hero/frames.json, src/gen/art.js, and previews in
assets/hero/preview/. Needs Pillow and numpy.
"""
import json, math, sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT, PREVIEW = ROOT / 'assets/art/hero', ROOT / 'assets/hero/preview'
MOTION = json.loads((ROOT / 'assets/hero/motion.json').read_text())
SHRINK, SMALL = 8, 64
PAL = np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in MOTION['palette'].values()], np.float32)
COVER = 0.4             # how much of an 8x8 block must be drawn for its pixel to be solid

# the game's animations, from the pack's sheets: (sheet, first, last) with frames counted from 1, or a clip of the
# in-between set. Ticks come from the pack; contact drawings and where a loop starts come from the motion book.
GAME = {
    'idle': ('H2', 1, 8), 'run': ('H3', 1, 8), 'turn': ('H4', 1, 4), 'brake': ('H4', 5, 8),
    'jump': ('H5', 1, 4), 'apex': ('H5', 5, 6), 'fall': ('H5', 7, 9), 'land': ('H5', 10, 12),
    'roll': 'Roll', 'double': 'DoubleJump',
    'mantle': ('H8', 1, 4), 'climb': ('H8', 5, 8),
    'finisher': ('H9', 1, 8),
    'plungeWind': ('H10', 1, 2), 'plunge': ('H10', 3, 4), 'plungeLand': ('H10', 5, 8),
    'swing1': ('H11', 1, 4), 'swing2': ('H11', 5, 8), 'heavy': ('H12', 1, 8),
    'thrust': ('H13', 1, 4), 'whip': ('H13', 5, 8), 'bow': ('H14', 1, 4), 'throw': ('H14', 5, 8),
    'guard': ('H15', 1, 4), 'cast': ('H15', 5, 8), 'drink': ('H16', 1, 8),
    'hurt': ('H17', 1, 3), 'death': ('H17', 4, 8),
    'aircut1': ('H18', 1, 6), 'aircut2': ('H18', 7, 12), 'cut1': ('H19', 1, 6), 'cut2': ('H19', 7, 12),
}
BOOK = {an['name']: an for s in MOTION['sheets'] for an in s['anims']}
BLADES = {'H9', 'H18', 'H19'}                       # the sabre sheets: the blade is drawn in, thin and pale
MARKED = {'H11', 'H12', 'H13', 'H14', 'H15'}        # the equipment sheets, where a cyan bar marks the weapon


def cyan(c):
    return (c[..., 3] > 0) & (c[..., 0] < 110) & (c[..., 1] > 160) & (c[..., 2] > 160) & (c[..., 2] - c[..., 0] > 80)


def components(mask):
    """4-connected pieces of a mask, largest first, as (ys, xs) arrays."""
    seen, out = np.zeros_like(mask), []
    h, w = mask.shape
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        st, ys, xs = [(y0, x0)], [], []
        seen[y0, x0] = True
        while st:
            y, x = st.pop(); ys.append(y); xs.append(x)
            for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not seen[yy, xx]:
                    seen[yy, xx] = True; st.append((yy, xx))
        out.append((np.array(ys), np.array(xs)))
    return sorted(out, key=lambda c: -len(c[0]))


def read_marker(cell):
    """(grip [x, y], degrees, cleaned cell) from the cyan bar in a cell, or None when it has none."""
    m = cyan(cell)
    parts = [c for c in components(m) if len(c[0]) >= 30]
    if not parts:
        return None
    ys, xs = parts[0]
    pts = np.stack([xs, ys], 1).astype(np.float32)
    mid = pts.mean(0)
    u, sv, vt = np.linalg.svd(pts - mid, full_matrices=False)
    axis = vt[0]
    t = (pts - mid) @ axis
    ends = [mid + axis * t.min(), mid + axis * t.max()]
    # the grip is the end in his glove: the darkest surroundings, then the most drawn ones
    body = (cell[..., 3] > 0) & ~m
    lum = cell[..., :3].astype(np.float32) @ np.array([0.3, 0.59, 0.11], np.float32)
    def score(pt):
        x, y = int(round(pt[0])), int(round(pt[1]))
        y0, y1, x0, x1 = max(0, y - 14), y + 15, max(0, x - 14), x + 15
        b = body[y0:y1, x0:x1]
        return (b & (lum[y0:y1, x0:x1] < 48)).sum() * 3 + b.sum()
    grip, tip = (ends[0], ends[1]) if score(ends[0]) >= score(ends[1]) else (ends[1], ends[0])
    deg = math.degrees(math.atan2(tip[1] - grip[1], tip[0] - grip[0]))
    return [round(float(grip[0]), 1), round(float(grip[1]), 1)], round(deg, 1), paint_out(cell, m)


def paint_out(cell, m):
    """The cell with the cyan painted over: inside him from the nearest drawn colours, outside him cleared."""
    out = cell.copy()
    todo = m.copy()
    out[todo, 3] = 0
    keep = (out[..., 3] > 0)
    for _ in range(12):
        if not todo.any():
            break
        ys, xs = np.nonzero(todo)
        fill = []
        for y, x in zip(ys, xs):
            y0, y1, x0, x1 = max(0, y - 1), y + 2, max(0, x - 1), x + 2
            k = keep[y0:y1, x0:x1]
            if k.sum() >= 5:                           # enclosed by drawing: take the commonest neighbour colour
                cols = out[y0:y1, x0:x1][k]
                fill.append((y, x, cols[len(cols) // 2]))
        if not fill:
            break
        for y, x, c in fill:
            out[y, x] = c; keep[y, x] = True; todo[y, x] = False
    return out


def shrink(cell, thin=False):
    """8 times smaller, hard edged, in his colours. With thin, a pale blade a few pixels wide survives the
    shrink: a block crossed by enough bright, grey pixels is drawn in their colour even when mostly empty."""
    a = cell.astype(np.float32)
    al = a[..., 3:4] / 255
    rgb = (a[..., :3] * al).reshape(SMALL, SHRINK, SMALL, SHRINK, 3).sum((1, 3))
    cover = al.reshape(SMALL, SHRINK, SMALL, SHRINK).sum((1, 3))
    rgb = rgb / np.maximum(cover, 1e-6)[..., None]
    solid = cover / SHRINK ** 2 > COVER
    if thin:
        c = a[..., :3]
        blade = ((al[..., 0] > 0.5) & (c.min(-1) > 150) & (c.max(-1) - c.min(-1) < 40)).astype(np.float32)
        n = blade.reshape(SMALL, SHRINK, SMALL, SHRINK).sum((1, 3))
        brgb = (c * blade[..., None]).reshape(SMALL, SHRINK, SMALL, SHRINK, 3).sum((1, 3)) / np.maximum(n, 1)[..., None]
        add = ~solid & (n >= 5)
        rgb[add] = brgb[add]
        solid = solid | add
    idx = ((rgb[:, :, None, :] - PAL[None, None]) ** 2).sum(-1).argmin(-1)
    out = np.zeros((SMALL, SMALL, 4), np.uint8)
    out[..., :3] = PAL[idx]
    out[..., 3] = solid * 255
    return out


def rel(pt, pivot):
    return [round((pt[0] - pivot[0]) / SHRINK, 2), round((pt[1] - pivot[1]) / SHRINK, 2)]


def main(pack):
    data = json.loads((pack / 'Sexton.json').read_text())
    if data['cell'] != [512, 512] or data['columns'] != 4:
        sys.exit('expected 512-px cells, four across')
    tfile = pack / 'Inbetweens/playback.json'
    tw = json.loads(tfile.read_text()) if tfile.exists() else None
    tween, tpivot = (tw['clips'], tw['pivot']) if tw else ({}, None)
    OUT.mkdir(parents=True, exist_ok=True); PREVIEW.mkdir(parents=True, exist_ok=True)
    sheets = {}
    anims = {}
    for name, src in GAME.items():
        frames = []                                  # (RGBA 512 cell, neck, grip)
        if isinstance(src, str) and src not in tween:
            c = data['clips'][src]                     # no in-betweens: the pack's own clip
            src = (c['sheet'], c['first'], c['last'])
        if isinstance(src, str):
            clip = tween[src]
            for f in clip['frames']:
                im = np.array(Image.open(pack / 'Inbetweens' / f['file']).convert('RGBA'))
                frames.append((im, rel(f['scarfKnot'], tpivot), None))
            ticks, pv = clip['ticks'], tpivot
        else:
            sid, first, last = src
            s = data['sheets'][sid]
            if sid not in sheets:
                sheets[sid] = np.array(Image.open(pack / s.get('clean', s['file'])).convert('RGBA'))
            whole, pv = sheets[sid], s['pivot']
            for f in s['frames'][first - 1:last]:
                x, y, w, h = f['src']
                cell = whole[y:y + h, x:x + w]
                m = f.get('marker')
                if not m and sid in MARKED:
                    found = read_marker(cell)
                    if found:
                        m = {'grip': found[0], 'degrees': found[1]}; cell = found[2]
                grip = rel(m['grip'], pv) + [round(math.radians(m['degrees']), 3)] if m else None
                frames.append((cell, rel(f['scarfKnot'], pv) if 'scarfKnot' in f else None, grip))
            ticks = s['ticks'][first - 1:last]
        if pv[0] % SHRINK or pv[1] % SHRINK:
            sys.exit(f'{name}: the pivot {pv} does not fall on an 8-px step')
        small = [shrink(c, isinstance(src, tuple) and src[0] in BLADES) for c, _, _ in frames]
        strip = Image.new('RGBA', (SMALL * len(small), SMALL))
        for i, im in enumerate(small):
            strip.paste(Image.fromarray(im), (i * SMALL, 0))
        strip.save(OUT / (name + '.webp'), 'WEBP', lossless=True, method=6)
        big = [Image.fromarray(im).resize((SMALL * 4, SMALL * 4), Image.Resampling.NEAREST) for im in small]
        bg = [Image.alpha_composite(Image.new('RGBA', b.size, (40, 48, 66, 255)), b).convert('P') for b in big]
        bg[0].save(PREVIEW / (name + '.gif'), save_all=True, append_images=bg[1:],
                   duration=[round(t * 1000 / 60) for t in ticks], loop=0)
        book = BOOK.get(name, {})
        d = {'n': len(frames), 'ax': pv[0] // SHRINK, 'ay': pv[1] // SHRINK, 'loop': book.get('loop', False),
             'ticks': ticks}
        if any(f[1] for f in frames):
            d['neck'] = [f[1] for f in frames]
        if any(f[2] for f in frames):
            d['grip'] = [f[2] for f in frames]
        for key in ('contact', 'loopFrom'):
            if key in book:
                d[key] = book[key]
        anims[name] = d
        print(f"hero/{name:<11} {len(frames):>2} frames  {sum(ticks):>3} ticks" + ('  grip' if 'grip' in d else ''))
    (ROOT / 'assets/hero/frames.json').write_text(json.dumps({'_palette': MOTION['palette'], **anims}, indent=1) + '\n')
    js = ('// Generated by tools/hero/import_pack.py - do not edit.\n'
          '// The hero\'s drawn animations: frames are 64 px, (ax, ay) is the point between his feet, neck is where\n'
          '// the scarf tails are tied on and grip where a weapon goes (x, y, angle), both relative to (ax, ay).\n'
          '// HERO_LOOK: his colours, for the stand-in figure and the scarf tails.\n'
          'export const HERO = ' + json.dumps(anims, separators=(',', ':')) + ';\n'
          'export const HERO_LOOK = ' + json.dumps(MOTION['look'], separators=(',', ':')) + ';\n')
    (ROOT / 'src/gen/hero.js').write_text(js)
    print(f'src/gen/hero.js: {len(anims)} animations')
    sys.path.insert(0, str(ROOT / 'tools'))
    import process_art
    process_art.write_manifest()


if __name__ == '__main__':
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets/hero/sol_pack')
