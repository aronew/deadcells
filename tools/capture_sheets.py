# Joins the animation strips written by tools/capture.mjs into contact sheets: python3 -I tools/capture_sheets.py <shots dir>
import sys, glob, os
from PIL import Image
d = sys.argv[1]
names = sorted({os.path.basename(f).rsplit('_', 1)[0] for f in glob.glob(d + '/strip_*.png')})
for n in names:
    fs = sorted(glob.glob(f'{d}/{n}_*.png'))
    ims = [Image.open(f) for f in fs]
    w, h = ims[0].size
    cols = min(6, len(ims)); rows = (len(ims) + cols - 1) // cols
    sheet = Image.new('RGB', (w * cols, h * rows), (40, 0, 40))
    for i, im in enumerate(ims): sheet.paste(im, ((i % cols) * w, (i // cols) * h))
    sheet.save(f'{d}/sheet_{n[6:]}.png')
    for f in fs: os.remove(f)
print(os.listdir(d))
