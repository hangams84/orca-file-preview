"""The synthetic test picture shared by the raster sample generators: colour bars, a grey ramp, a
two-axis gradient, a grid and an up-arrow (so a wrong orientation is obvious), with a label."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont


def font(size):
    for name in ("arialbd.ttf", "DejaVuSans-Bold.ttf", "Arial Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


def test_card(w, h, label="", alpha=False):
    """Colour bars on top, a grey ramp, a hue gradient, a grid and an up-arrow (orientation)."""
    img = Image.new("RGBA", (w, h), (0, 0, 0, 255))
    a = np.zeros((h, w, 4), np.float32)
    bars = [(255, 255, 255), (255, 255, 0), (0, 255, 255), (0, 255, 0), (255, 0, 255), (255, 0, 0), (0, 0, 255), (0, 0, 0)]
    bh = h // 3
    for i, c in enumerate(bars):
        x0, x1 = i * w // 8, (i + 1) * w // 8
        a[:bh, x0:x1, :3] = c
    ramp = np.linspace(0, 255, w)[None, :]
    a[bh : bh + h // 6, :, 0] = ramp
    a[bh : bh + h // 6, :, 1] = ramp
    a[bh : bh + h // 6, :, 2] = ramp
    y0 = bh + h // 6
    yy, xx = np.mgrid[y0:h, 0:w]
    a[y0:, :, 0] = 255 * xx / max(1, w - 1)
    a[y0:, :, 1] = 255 * (yy - y0) / max(1, h - y0 - 1)
    a[y0:, :, 2] = 160
    a[..., 3] = 255
    if alpha:
        # alpha falls off to the right in the lower half
        a[h // 2 :, :, 3] = np.clip(255 * (1.15 - np.linspace(0, 1, w))[None, :], 0, 255)
    img = Image.fromarray(a.astype(np.uint8), "RGBA")
    d = ImageDraw.Draw(img)
    step = max(8, w // 8)
    for x in range(0, w, step):
        d.line([(x, y0), (x, h)], fill=(40, 40, 40, 255), width=1)
    for y in range(y0, h, step):
        d.line([(0, y), (w, y)], fill=(40, 40, 40, 255), width=1)
    # an arrow pointing up (shows orientation)
    cx, top = w * 3 // 4, y0 + (h - y0) // 8
    s = (h - y0) // 2
    d.polygon([(cx, top), (cx - s // 3, top + s // 3), (cx + s // 3, top + s // 3)], fill=(255, 255, 255, 255), outline=(0, 0, 0, 255))
    d.rectangle([cx - s // 9, top + s // 3, cx + s // 9, top + s], fill=(255, 255, 255, 255), outline=(0, 0, 0, 255))
    if label:
        f = font(max(10, h // 6))
        d.text((w // 12, y0 + (h - y0) // 4), label, fill=(255, 255, 255, 255), font=f, stroke_width=max(1, h // 64), stroke_fill=(0, 0, 0, 255))
    return np.asarray(img).copy()
