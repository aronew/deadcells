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
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'art')

# Backdrop layers are painted in full colour (tools/backdrop/painted.mjs): the far one edge to edge, the
# middle and near ones on transparency. Height of each layer in game pixels (the view is 640x360); the
# taller a layer, the further it slides up and down as the camera climbs.
LAYER_H = {'far': 400, 'mid': 440, 'near': 480}
# Each layer is darkened toward the viewer so depth reads far (bright, hazy) > mid > near > the black
# play area: (how bright the body stays, how bright the lit rims stay).
LAYER_GRADE = {'far': (1.0, 1.0), 'mid': (0.8, 0.95), 'near': (0.4, 0.85)}
BIOMES = ['undercroft', 'rookery', 'sump', 'foundry', 'reliquary', 'crown', 'lull', 'founder',
          'chandlery', 'gallows', 'weir', 'scriptorium', 'gaol', 'bellframe']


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
        src = np.asarray(im).astype(np.float32)
        pre = (src[..., :3] * (src[..., 3:4] / 255)).round().astype(np.uint8)
        rgb = np.asarray(Image.fromarray(pre, 'RGB').resize((w, h), Image.LANCZOS)).astype(np.float32)
        al = np.asarray(im.getchannel('A').resize((w, h), Image.LANCZOS)).astype(np.float32)
        out = np.zeros((h, w, 4), np.uint8)
        k = np.where(al >= 8, 255 / np.maximum(al, 1), 0)[..., None]
        out[..., :3] = np.clip(rgb * k, 0, 255).astype(np.uint8)
        out[..., 3] = np.where(al >= 8, al, 0).astype(np.uint8)
        return Image.fromarray(out, 'RGBA')
    return im.convert('RGB').resize((w, h), Image.LANCZOS)


# Sheets laid out as a grid: (columns, rows, names in reading order). Each object is found as the
# connected shapes whose centre falls in its cell, so a blade that pokes into the next cell is kept.
# A sheet whose objects are not evenly spaced lists where its columns divide (fractions of the width)
# in CUTS.
SHEETS = {
    'sheet_melee': (4, 2, ['sabre', 'fangs', 'maul', 'pike', 'lash', 'needle', 'cleaver', 'buckler']),
    'sheet_ranged': (5, 2, ['bow', 'knives', 'cannon', 'rime', 'firepot', 'rimeflask', 'snare', 'totem', 'ghoststep', 'knell']),
    'sheet_pickups': (4, 3, ['brass', 'pile', 'res', 'gem', 'flask', 'apple', 'drumstick', 'bread',
                             'scroll_fervor', 'scroll_cunning', 'scroll_resolve', 'sigil_rootcall']),
    'sheet_props': (4, 3, ['chest', 'chest_open', 'cursed', 'cursed_open', 'urn', 'altar', 'forge', 'fountain',
                           None, 'pedestal', None, 'signpost']),
    'sheet_rites': (4, 4, ['gravedue', 'secondwind', 'tailwind', 'opening', 'quickhands', 'deepquiver', 'tempered',
                           'bloodletter', 'kindling', 'counterweight', 'glassbell', 'scavenger', 'momentum', 'ironhide',
                           'rite_extra1', 'rite_extra2']),
    'sheet_extra': (4, 1, ['sigil_breaker', 'exit', 'crate', 'urn_b']),
    'sheet_doors': (5, 1, ['door_edge', 'door_turn', 'door_face', None, 'portcullis']),
    # one object each (tools/props/kit.mjs)
    'gate': (1, 1, ['gate']), 'shop': (1, 1, ['shop']),
    'lamps': (2, 1, ['lantern', 'sconce']),
    # the black silhouette kit: platform decks, ladder, things standing on floors and hanging from ceilings
    'ink_ledges': (1, 4, [None, 'ledge_beam', 'ledge_stone', 'ledge_grate']),
    'ink_ladder': (1, 1, ['ladder']),
    'ink_floor': (4, 3, ['grass', 'fern', 'grave', 'bones', 'stump', 'thorns', 'cage_down', 'reeds',
                         'rubble', 'fence', 'statue', 'sapling']),
    'ink_ceiling': (8, 1, ['roots', 'moss', 'stalactites', 'hook', 'cage', 'banner', 'vines', 'beam']),
    # the coloured kit (tools/props/playkit.mjs), painted in neutral greys and tinted per level in the game
    'kit_ledges': (1, 3, ['ledge_beam', 'ledge_stone', 'ledge_grate']),
    'kit_ladder': (1, 1, ['ladder']),
    'kit_hang': (8, 1, ['roots', 'moss', 'stalactites', 'hook', 'cage', 'banner', 'vines', 'beam']),
    'kit_floor': (4, 3, ['grass', 'fern', 'grave', 'bones', 'stump', 'thorns', 'cage_down', 'reeds',
                         'rubble', 'fence', 'statue', 'sapling']),
    'kit_braces': (2, 1, ['brace_small', 'brace_big']),
    # things fixed to the back wall, one set per kit, named by the wall-junk kind they stand for
    'wall_hall': (4, 2, ['window', 'niche', 'chains', 'ring', 'sconce', 'shelf', 'crack', 'tapestry']),
    'wall_works': (4, 2, ['vent', 'pipes', 'grate', 'gauge', 'chains', 'ring', 'shelf', 'crack']),
    'wall_forge': (4, 2, ['vent', 'gear', 'chains', 'pipes', 'shelf', 'grate', 'crack', 'plaque']),
    'wall_nave': (4, 2, ['window', 'niche', 'shield', 'shelf', 'sconce', 'tapestry', 'plaque', 'crack']),
    'wall_ruins': (4, 2, ['window', 'shield', 'sconce', 'tapestry', 'crack', 'bars', 'ring', 'plaque']),
    # the shop: the trader's pitch against the back wall, and the trader who stands in front of it
    # big set pieces standing on floors against the back wall, the doors, and spike clusters
    'wall_arch_a': (4, 1, ['arch', 'alcove', 'gothic', 'arcade']),
    'wall_arch_b': (4, 1, ['culvert', 'sluice', 'furnace', 'ruin']),
    'doors_kit': (5, 1, ['door_edge', 'door_turn', 'door_face', 'portcullis', 'door_frame']),
    'spikes_kit': (4, 2, [f'spike_{i}' for i in range(8)]),
    'shop_pitch': (1, 1, ['pitch']),
    'merchant': (1, 1, ['merchant']),
}
# sheets whose pieces hang from a band along the top edge, which would join them into one shape
TOP_BAND = {'ink_ceiling', 'kit_hang'}
# silhouette pieces whose fine splinters and nail heads turn to speckle when shrunk: their outline is
# softened a little before it is cut
SMOOTH = {'ledge_beam', 'ledge_stone', 'ledge_grate', 'ladder'}
CUTS = {'sheet_doors': [0.1, 0.24, 0.525, 0.755], 'doors_kit': [0.1, 0.26, 0.48, 0.72]}
# Where each sliced object goes and how big it is there: ('icon', 96) is a HUD/menu icon of at most
# 96 px; ('prop', w) is a world sprite w game pixels wide; ('tall', h) one h pixels tall; ('pick', h) a world
# pickup h pixels tall.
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
    'pedestal': [('prop', 18)], 'signpost': [('prop', 22)],
    'exit': [('prop', 44)], 'crate': [('prop', 16)], 'urn_b': [('prop', 15)],
    **{n: [('tall', 96)] for n in ['door_edge', 'door_turn', 'door_face', 'portcullis']},
    'gate': [('tall', 66)], 'shop': [('prop', 116)], 'lantern': [('tall', 24)],
    'sconce': [('tall', 28)],
    # ('ink', f): flat black, f times the size it was painted at; ('inkw', w): flat black, w pixels wide
    **{n: [('ink', 0.12)] for n in SHEETS['ink_ledges'][2] if n},
    **{n: [('ink', 0.09)] for n in SHEETS['ink_floor'][2] + SHEETS['ink_ceiling'][2]},
    'ladder': [('inkw', 20)],
}
# The coloured kit, by sheet: ('w', px) wide or ('h', px) tall, saved in colour under the given folder. The
# platform, ladder, floor and ceiling pieces keep the sizes of the silhouettes they replace, so the decor
# pass places them the same way.
KIT_H = {'roots': 84, 'moss': 35, 'stalactites': 28, 'hook': 54, 'cage': 48, 'banner': 55, 'vines': 64, 'beam': 41,
         'grass': 32, 'fern': 16, 'grave': 20, 'bones': 16, 'stump': 25, 'thorns': 22, 'cage_down': 21, 'reeds': 27,
         'rubble': 15, 'fence': 24, 'statue': 27, 'sapling': 27, 'brace_small': 38, 'brace_big': 60}
# wall pieces: the cells they take (decor.js WALL_SIZE); each fits in that square, a little inside it
WALL_CELLS = {'ring': 1, 'sconce': 1, 'plaque': 1, 'crack': 1, 'vent': 1, 'gauge': 1, 'gear': 2, 'shelf': 2,
              'chains': 2, 'pipes': 2, 'shield': 2, 'bars': 2, 'window': 3, 'niche': 3, 'tapestry': 3, 'grate': 3}


# the big set pieces' height in cells (decor.js ARCHES gives each its footprint)
ARCH_CELLS = {'arch': 6, 'alcove': 6, 'gothic': 7, 'arcade': 6, 'culvert': 4, 'sluice': 5, 'furnace': 5, 'ruin': 5}


def kit_place(sheet, name):
    if sheet.startswith('wall_arch'):
        return ('h', ARCH_CELLS[name] * 24, 'arch/' + name)
    if sheet == 'doors_kit':
        return ('h', 124 if name == 'door_frame' else 96, 'prop/' + name)
    if sheet == 'spikes_kit':
        return ('w', 26, 'kit/' + name)
    if sheet == 'kit_ledges':
        return ('w', 242, 'kit/' + name)
    if sheet == 'kit_ladder':
        return ('w', 22, 'kit/ladder')
    if sheet == 'shop_pitch':
        return ('w', 150, 'prop/pitch')
    if sheet == 'merchant':
        return ('h', 56, 'prop/merchant')
    if sheet.startswith('wall_'):
        return ('max', round(WALL_CELLS[name] * 24 * 0.92), f'wall/{sheet[5:]}_{name}')
    return ('h', KIT_H[name], 'kit/' + name)


def components(alpha, cols, rows, thresh=24, k=4, cuts=None):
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
            col = sum(cx / w > c for c in cuts) if cuts else min(cols - 1, int(cx / w * cols))
            cell = min(rows - 1, int(cy / h * rows)) * cols + col
            cells.setdefault(cell, []).append(n)
    return lab, cells


def slice_sheet(path, cols, rows, names, cuts=None, top_band=False):
    im = Image.open(path).convert('RGBA')
    arr = np.array(im)
    if top_band:
        cover = (arr[:, :, 3] > 128).mean(axis=1)
        arr[:int(np.argmax(cover < 0.5)) + 2, :, 3] = 0
    lab, cells = components(arr[:, :, 3], cols, rows, cuts=cuts)
    k = 4
    out = {}
    for i, name in enumerate(names):
        if name is None:            # a cell whose piece the game no longer uses
            continue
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
        for name, crop in slice_sheet(f, cols, rows, names, CUTS.get(sheet), sheet in TOP_BAND).items():
            if sheet.startswith(('kit_', 'wall_')) or sheet in ('shop_pitch', 'merchant', 'doors_kit', 'spikes_kit'):
                mode, px, key = kit_place(sheet, name)
                sc = px / (crop.width if mode == 'w' else crop.height if mode == 'h' else max(crop.size))
                w, h = max(1, round(crop.width * sc)), max(1, round(crop.height * sc))
                small = downscale(crop, h).resize((w, h), Image.LANCZOS)
                p = save(small, key, q=95)
                print(f'{p}  {small.size}')
                continue
            for kind, size in PLACE.get(name, []):
                if kind in ('ink', 'inkw'):
                    sc = size if kind == 'ink' else size / crop.width
                    w, h = max(1, round(crop.width * sc)), max(1, round(crop.height * sc))
                    al = crop.getchannel('A').resize((w, h), Image.LANCZOS if name in SMOOTH else Image.BOX)
                    if name in SMOOTH:
                        al = al.filter(ImageFilter.GaussianBlur(0.75))
                    a = np.asarray(al)
                    out = np.zeros((h, w, 4), np.uint8); out[..., 3] = np.where(a >= 120, 255, 0)
                    p = save(Image.fromarray(out, 'RGBA'), f'ink/{name}', lossless=True)
                    print(f'{p}  {(w, h)}')
                    continue
                if kind == 'icon':
                    sc = size / max(crop.width, crop.height)
                else:
                    sc = (size / crop.width) if kind == 'prop' else (size / crop.height)
                    kind = 'prop' if kind == 'tall' else kind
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


def colour_layer(path, layer):
    """Shrink a painted layer to game size. The far layer is opaque; the others keep their alpha, with
    the faint fringe the painter leaves around shapes cut away so the edges stay crisp."""
    im = Image.open(path)
    h = LAYER_H[layer]
    if layer == 'far':
        return im.convert('RGB').resize((round(im.width * h / im.height), h), Image.LANCZOS), 1.0
    im = downscale(im.convert('RGBA'), h)
    a = np.asarray(im).copy()
    body, rim = LAYER_GRADE[layer]
    rgb = a[..., :3].astype(np.float32)
    lit = np.clip((rgb.max(axis=2, keepdims=True) / 255 - 0.72) / 0.25, 0, 1)
    lit = lit * lit * (3 - 2 * lit)
    a[..., :3] = np.clip(rgb * (body + (rim - body) * lit), 0, 255).astype(np.uint8)
    al = a[..., 3].astype(np.int32)
    al = np.clip((al - 40) * 255 // 175, 0, 255)          # 40 and below goes, 215 and above is solid
    a[..., 3] = al
    a[al == 0, :3] = 0
    return Image.fromarray(a, 'RGBA'), float((al > 128).mean())


def backdrops(src):
    for b in BIOMES:
        for layer in LAYER_H:
            f = os.path.join(src, f'{b}_{layer}.png')
            if not os.path.exists(f):
                continue
            im, cover = colour_layer(f, layer)
            p = save(im, f'bg/{b}_{layer}', q=86)
            print(f'{p}  {im.size}  cover {cover:.0%}  {os.path.getsize(p) // 1024} KB')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    backdrops(sys.argv[1])
    sprites(sys.argv[1])
    single(sys.argv[1])
    write_manifest()
