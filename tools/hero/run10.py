#!/usr/bin/env python3
"""run10.py: the hero's run as a 10-frame cycle, his upper body stood up out of the pack's lean.
    python3 -I tools/hero/run10.py
Reads the pack's 8-frame run (assets/hero/run8.webp: what import_pack.py wrote; run this again after an import)
and writes assets/art/hero/run.webp and the run's entry in src/gen/hero.js.
  - The pack runs with his head pitched well forward of his hips. The head is moved back BACK px and the torso
    under it slid back row by row (all of it at the neck, none at the hip), so his line from hip to head stands
    at about 20 degrees instead; the drawing itself is not resampled. The legs are left as drawn.
  - A cycle of 10: contact, down, passing, up, float, for each foot. The pack draws contact, passing, up and float;
    the down frame is the contact frame with the body above the hips sunk DOWN px, so the passing drawings fall on
    frames 3 and 8 (counted from 1).
Needs Pillow and numpy.
"""
import json, re
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC, OUT, GEN = ROOT / 'assets/hero/run8.webp', ROOT / 'assets/art/hero/run.webp', ROOT / 'src/gen/hero.js'
S = 64
BACK = 3           # px the head is moved back over the hips (the torso slides back under it)
DOWN = 1           # px the body sinks in the down frames
ORDER = [(0, 0), (0, DOWN), (1, 0), (2, 0), (3, 0), (4, 0), (4, DOWN), (5, 0), (6, 0), (7, 0)]
TICKS = [3, 2, 3, 2, 2, 3, 2, 3, 2, 2]


def frame(sheet, i, down):
    f = sheet[:, i * S:(i + 1) * S]
    ys, xs = np.nonzero(f[..., 3] > 0)
    top, feet = ys.min(), ys.max()
    hip, neck = feet - 17, top + 10
    out = np.zeros_like(f)
    out[hip:] = f[hip:]
    for y in range(hip):
        # the head and hair move back as one; the torso between the neck and the hip is slid back row by row,
        # from all of BACK at the neck to nothing at the hip. In a down frame it all sinks `down` px over the hip
        # (the rows it covers are the legs' tops, so nothing opens up)
        k = 1.0 if y <= neck else (hip - y) / (hip - neck)
        d, Y = int(round(BACK * k)), y + down
        row = np.zeros_like(f[y])
        row[:S - d] = f[y, d:]
        m = row[:, 3] > 0
        out[Y][m] = row[m]
    return out


def main():
    src = SRC
    if not src.exists():
        # first run: the pack's sheet is the one in the game
        Image.open(OUT).save(SRC, 'WEBP', lossless=True, method=6)
    sheet = np.array(Image.open(src).convert('RGBA'))
    frames = [frame(sheet, i, d) for i, d in ORDER]
    strip = np.concatenate(frames, axis=1)
    Image.fromarray(strip, 'RGBA').save(OUT, 'WEBP', lossless=True, method=6)
    js = GEN.read_text()
    m = re.search(r'export const HERO = (\{.*?\});\n', js, re.S)
    H = json.loads(m.group(1))
    H['run'] = {**H['run'], 'n': len(ORDER), 'ticks': TICKS}
    js = js[:m.start(1)] + json.dumps(H, separators=(',', ':')) + js[m.end(1):]
    GEN.write_text(js)
    print('run: %d frames, head %d px further back over the hips' % (len(ORDER), BACK))


if __name__ == '__main__':
    main()
