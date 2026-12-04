"""Cut the ink drawings in AiImages/ into transparent masks for the app.

    python3 scripts/illustrations.py

Writes public/illustrations/<name>.png: black pixels whose alpha is the ink, so
CSS can paint them in any colour with `mask` (the `.ink-art` class does this,
via the <Illustration> component). Paper becomes fully transparent.
"""

import os
from PIL import Image, ImageFilter

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SRC = os.path.join(ROOT, "AiImages", "new batch")
OUT = os.path.join(ROOT, "public", "illustrations")
MAX = 600

# name: (source file, crop box in the 1376x768 source, or None for the whole image)
BOT = "Botanical_ink_illustration_on_paper_20261005200740.jpg"
OBJ = "Ink_line_drawing_of_objects_20261005200753.jpg"
JOBS = {
    "blossom": (BOT, (0, 0, 688, 384)),
    "meadow": (BOT, (688, 0, 1376, 384)),
    "wildflowers": (BOT, (0, 384, 688, 768)),
    "branch": (BOT, (688, 384, 1376, 768)),
    "jar": ("Line_drawing_of_empty_objects_20261005200804.jpg", None),
    "book": (OBJ, (459, 0, 917, 768)),
    "chair": ("Ink_line_drawing_of_objects_20261005200759.jpg", None),
    # Cropped in: the photo shows the open book's gutter at both edges.
    "knot": ("Printer_ornament_with_knots_20261005200818.jpg", (470, 200, 906, 570)),
    "border": ("Printer_ornament_with_joined_knots_20261005200815.jpg", None),
}


def percentile(hist, total, q):
    acc = 0
    for v, n in enumerate(hist):
        acc += n
        if acc >= total * q:
            return v
    return 255


def to_mask(img):
    lum = img.convert("L")
    # Paper varies across a sheet (vignetting), so estimate it locally with a
    # wide blur of the brightest tones, then measure ink against that.
    paper = lum.filter(ImageFilter.MaxFilter(15)).filter(ImageFilter.GaussianBlur(40))
    hist = lum.histogram()
    ink = percentile(hist, lum.width * lum.height, 0.01)
    lp, pp = lum.load(), paper.load()
    alpha = Image.new("L", lum.size)
    ap = alpha.load()
    for y in range(lum.height):
        for x in range(lum.width):
            bg = pp[x, y]
            a = (bg - lp[x, y]) / max(12, bg - ink)
            a = 0.0 if a < 0.12 else min(1.0, (a - 0.12) / 0.7)
            ap[x, y] = int(a ** 0.85 * 255)
    return alpha


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, (file, box) in JOBS.items():
        img = Image.open(os.path.join(SRC, file)).convert("RGB")
        if box:
            img = img.crop(box)
        # Work at most at 2x the output size: faster, and plenty of detail.
        scale = min(1.0, (MAX * 2) / max(img.size))
        if scale < 1:
            img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
        alpha = to_mask(img)
        # Trim to the drawing, ignoring isolated specks of paper grain: a median
        # filter removes dots far smaller than any real stroke before measuring.
        solid = alpha.filter(ImageFilter.MedianFilter(7)).point(lambda v: 255 if v > 60 else 0)
        bbox = solid.getbbox()
        if not bbox:
            print(f"skip {name}: no ink found")
            continue
        pad = 8
        l, t, r, b = bbox
        alpha = alpha.crop((max(0, l - pad), max(0, t - pad), min(alpha.width, r + pad), min(alpha.height, b + pad)))
        alpha.thumbnail((MAX, MAX), Image.LANCZOS)
        # Specks outside the drawing's box were cropped away; clear any small
        # ones inside it too.
        alpha = Image.composite(alpha, Image.new("L", alpha.size, 0), alpha.filter(ImageFilter.MaxFilter(5)).point(lambda v: 255 if v > 90 else 0))
        out = Image.new("RGBA", alpha.size, (0, 0, 0, 0))
        out.putalpha(alpha)
        path = os.path.join(OUT, f"{name}.png")
        out.save(path, optimize=True)
        print(f"{name}.png {out.size[0]}x{out.size[1]} {os.path.getsize(path) // 1024} KB")


if __name__ == "__main__":
    main()
