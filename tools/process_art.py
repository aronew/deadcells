#!/usr/bin/env python3
"""Turn the full-size generated art into game-resolution assets.

usage: python3 tools/process_art.py <dir with the original PNGs>

Originals are named <biome>_<far|mid|near>.png for backdrops, <sheet>.png for the sprite sheets in
SHEETS below and ui_<name>.png for the interface pieces in single(). Results go to assets/art/ (WebP)
and the list of them to src/gen/art.js; tools/bundle.mjs inlines them into the single-file build.
The originals themselves are not kept in the repository (they are 2-5 MB each).
"""
import os, sys
from collections import deque
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'art')

# Backdrop layer heights in game pixels (the view is 640x360).
LAYER_H = {'far': 488, 'mid': 400, 'near': 520}
# Tone curve per layer (gamma, gain): the near layer is pushed toward a silhouette so it never
# competes with the terrain and the fighters; the far layer is left as painted.
LAYER_TONE = {'far': (1.0, 1.0), 'mid': (1.12, 0.96), 'near': (1.75, 0.78)}
BIOMES = ['undercroft', 'rookery', 'sump', 'foundry', 'reliquary', 'crown', 'lull', 'founder']


def save(im, name, lossless=False, q=88):
    path = os.path.join(OUT, name + '.webp')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if lossless:
        im.save(path, 'WEBP', lossless=True, method=6)
    else:
        im.save(path, 'WEBP', quality=q, method=6, alpha_quality=90)
    return path


def downscale(im, h):
    w = round(im.width * h / im.height)
    if im.mode == 'RGBA':
        # premultiply so transparent pixels do not bleed their colour into the edges
        a = im.getchannel('A')
        rgb = Image.composite(im.convert('RGB'), Image.new('RGB', im.size, (0, 0, 0)), a)
        rgb = rgb.resize((w, h), Image.LANCZOS)
        a2 = a.resize((w, h), Image.LANCZOS)
        px, pa = rgb.load(), a2.load()
        for y in range(h):
            for x in range(w):
                al = pa[x, y]
                if al < 8:
                    px[x, y] = (0, 0, 0); pa[x, y] = 0
                elif al < 255:
                    r, g, b = px[x, y]; k = 255 / al
                    px[x, y] = (min(255, int(r * k)), min(255, int(g * k)), min(255, int(b * k)))
        out = rgb.convert('RGBA'); out.putalpha(a2)
        return out
    return im.convert('RGB').resize((w, h), Image.LANCZOS)


def tone(im, gamma, gain):
    if gamma == 1.0 and gain == 1.0:
        return im
    lut = [min(255, round(255 * ((v / 255) ** gamma) * gain)) for v in range(256)]
    if im.mode == 'RGBA':
        r, g, b, a = im.split()
        return Image.merge('RGBA', (r.point(lut), g.point(lut), b.point(lut), a))
    return im.point(lut * 3)


# Sheets laid out as a grid: (columns, rows, names in reading order). Each object is found as the
# connected shapes whose centre falls in its cell, so a blade that pokes into the next cell is kept.
SHEETS = {
    'sheet_melee': (4, 2, ['sabre', 'fangs', 'maul', 'pike', 'lash', 'needle', 'cleaver', 'buckler']),
    'sheet_ranged': (5, 2, ['bow', 'knives', 'cannon', 'rime', 'firepot', 'rimeflask', 'snare', 'totem', 'ghoststep', 'knell']),
    'sheet_pickups': (4, 3, ['brass', 'pile', 'res', 'gem', 'flask', 'apple', 'drumstick', 'bread',
                             'scroll_fervor', 'scroll_cunning', 'scroll_resolve', 'sigil_rootcall']),
    'sheet_props': (4, 3, ['chest', 'chest_open', 'cursed', 'cursed_open', 'urn', 'altar', 'forge', 'fountain',
                           'waystone', 'pedestal', 'stall', 'signpost']),
    'sheet_rites': (4, 4, ['gravedue', 'secondwind', 'tailwind', 'opening', 'quickhands', 'deepquiver', 'tempered',
                           'bloodletter', 'kindling', 'counterweight', 'glassbell', 'scavenger', 'momentum', 'ironhide',
                           'rite_extra1', 'rite_extra2']),
    'sheet_extra': (4, 1, ['sigil_breaker', 'exit', 'crate', 'urn_b']),
}
# Where each sliced object goes and how big it is there: ('icon', 96) is a HUD/menu icon of at most
# 96 px; ('prop', w) is a world sprite w game pixels wide; ('pick', h) a world pickup h pixels tall.
PLACE = {
    **{n: [('icon', 96), ('pick', 18)] for n in SHEETS['sheet_melee'][2] + SHEETS['sheet_ranged'][2]},
    **{n: [('icon', 64)] for n in SHEETS['sheet_rites'][2]},
    'brass': [('icon', 48), ('pick', 8)], 'pile': [('pick', 13)], 'res': [('icon', 48), ('pick', 12)],
    'gem': [('pick', 11)], 'flask': [('icon', 64)], 'apple': [('pick', 12)], 'drumstick': [('pick', 12)],
    'bread': [('pick', 11)], 'scroll_fervor': [('icon', 64), ('pick', 14)], 'scroll_cunning': [('icon', 64), ('pick', 14)],
    'scroll_resolve': [('icon', 64), ('pick', 14)], 'sigil_rootcall': [('icon', 64), ('pick', 18)],
    'sigil_breaker': [('icon', 64), ('pick', 18)],
    'chest': [('prop', 28)], 'chest_open': [('prop', 28)], 'cursed': [('prop', 30)], 'cursed_open': [('prop', 30)],
    'urn': [('prop', 15)], 'altar': [('prop', 36)], 'forge': [('prop', 42)], 'fountain': [('prop', 36)],
    'waystone': [('prop', 22)], 'pedestal': [('prop', 18)], 'stall': [('prop', 58)], 'signpost': [('prop', 22)],
    'exit': [('prop', 44)], 'crate': [('prop', 16)], 'urn_b': [('prop', 15)],
}


def components(alpha, cols, rows, thresh=24, k=4):
    """Label the opaque shapes of a sheet (on a 1/k grid) and give each cell the labels centred in it."""
    small = alpha[::k, ::k] > thresh
    h, w = small.shape
    lab = np.zeros((h, w), np.int32)
    cells = {}
    n = 0
    for y0 in range(h):
        for x0 in range(w):
            if not small[y0, x0] or lab[y0, x0]:
                continue
            n += 1
            q = deque([(y0, x0)]); lab[y0, x0] = n; pts = []
            while q:
                y, x = q.popleft(); pts.append((y, x))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < h and 0 <= xx < w and small[yy, xx] and not lab[yy, xx]:
                        lab[yy, xx] = n; q.append((yy, xx))
            if len(pts) < 6:
                continue
            cy = sum(p[0] for p in pts) / len(pts); cx = sum(p[1] for p in pts) / len(pts)
            cell = min(rows - 1, int(cy / h * rows)) * cols + min(cols - 1, int(cx / w * cols))
            cells.setdefault(cell, []).append(n)
    return lab, cells


def slice_sheet(path, cols, rows, names):
    im = Image.open(path).convert('RGBA')
    arr = np.array(im)
    lab, cells = components(arr[:, :, 3], cols, rows)
    k = 4
    out = {}
    for i, name in enumerate(names):
        ids = cells.get(i)
        if not ids:
            print('  missing', name); continue
        m = np.isin(lab, ids)
        m = np.repeat(np.repeat(m, k, 0), k, 1)[:arr.shape[0], :arr.shape[1]]
        # grow the mask a little so the anti-aliased rim survives
        g = m.copy()
        for dy in (-k, 0, k):
            for dx in (-k, 0, k):
                g |= np.roll(np.roll(m, dy, 0), dx, 1)
        a = arr.copy(); a[:, :, 3] = np.where(g, a[:, :, 3], 0)
        ys, xs = np.nonzero(a[:, :, 3] > 8)
        crop = Image.fromarray(a[ys.min():ys.max() + 1, xs.min():xs.max() + 1])
        out[name] = crop
    return out


def sprites(src):
    for sheet, (cols, rows, names) in SHEETS.items():
        f = os.path.join(src, sheet + '.png')
        if not os.path.exists(f):
            continue
        for name, crop in slice_sheet(f, cols, rows, names).items():
            for kind, size in PLACE.get(name, []):
                if kind == 'icon':
                    sc = size / max(crop.width, crop.height)
                else:
                    sc = (size / crop.width) if kind == 'prop' else (size / crop.height)
                w, h = max(1, round(crop.width * sc)), max(1, round(crop.height * sc))
                small = downscale(crop, h) if h < crop.height else crop
                small = small.resize((w, h), Image.LANCZOS) if small.size != (w, h) else small
                p = save(small, f'{kind}/{name}', q=95)
                print(f'{p}  {small.size}')


def single(src):
    """Interface pieces and title art that are one image each: (file, key, target width, opaque)."""
    for f, key, width, opaque in [
        # twice the size they take at 640x360, so they stay sharp on the full-resolution HUD canvas
        ('ui_hpbar', 'ui/hpbar', 600, False), ('ui_bossbar', 'ui/bossbar', 840, False),
        ('ui_slot', 'ui/slot', 128, False), ('ui_mapframe', 'ui/mapframe', 480, False),
        ('ui_panel', 'ui/panel', 960, False), ('ui_logo', 'ui/logo', 1120, False),
        ('ui_keyart', 'ui/keyart', 1280, True),
    ]:
        path = os.path.join(src, f + '.png')
        if not os.path.exists(path):
            continue
        im = Image.open(path).convert('RGB' if opaque else 'RGBA')
        if not opaque:
            arr = np.array(im); ys, xs = np.nonzero(arr[:, :, 3] > 8)
            im = im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
        h = round(im.height * width / im.width)
        p = save(downscale(im, h), key, q=92)
        print(f'{p}  {width}x{h}')


def write_manifest():
    keys = []
    for d, _, files in os.walk(OUT):
        for f in files:
            if f.endswith('.webp'):
                keys.append(os.path.relpath(os.path.join(d, f), OUT)[:-5].replace(os.sep, '/'))
    keys.sort()
    js = ('// Generated by tools/process_art.py - do not edit.\n'
          '// Keys of the images in assets/art. The bundler replaces ART_INLINE with the images themselves.\n'
          'export const ART_KEYS = [\n' + ''.join(f"  '{k}',\n" for k in keys) + '];\n'
          'export const ART_INLINE = null;\n')
    with open(os.path.join(ROOT, 'src', 'gen', 'art.js'), 'w') as fh:
        fh.write(js)
    print(f'src/gen/art.js: {len(keys)} images')


def backdrops(src):
    for b in BIOMES:
        for layer, h in LAYER_H.items():
            f = os.path.join(src, f'{b}_{layer}.png')
            if not os.path.exists(f):
                continue
            im = Image.open(f)
            im = im.convert('RGB') if layer == 'far' else im.convert('RGBA')
            out = tone(downscale(im, h), *LAYER_TONE[layer])
            p = save(out, f'bg/{b}_{layer}', q=90 if layer == 'far' else 92)
            print(f'{p}  {out.size}  {os.path.getsize(p) // 1024} KB')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    backdrops(sys.argv[1])
    sprites(sys.argv[1])
    single(sys.argv[1])
    write_manifest()
