"""Generates the GIMP and OpenRaster samples from scratch (no GIMP needed), after GIMP's
devel-docs/xcf.txt and the resource formats GIMP reads:

    samples/sample.xcf          RGB 8-bit, XCF v11 (64-bit offsets), RLE tiles: a pass-through group
                                (star, multiply circle), a text layer, a hidden layer, a layer with a
                                mask, offsets, a channel, a path, guides, a comment parasite
    samples/sample-16bit.xcf    RGB half float, linear light, XCF v12, zlib tiles
    samples/sample-indexed.xcf  indexed (8-colour map) with an alpha layer, XCF v3, RLE tiles
    samples/sample-gray.xcf     greyscale, XCF v0 ("gimp xcf file"), uncompressed tiles
    samples/sample.xcf.gz .bz2 .xz   sample.xcf compressed
    samples/sample.ora          OpenRaster: nested stack, multiply, hidden layer, offsets, merged image
    samples/sample.gbr .gih .pat .vbr .ggr .gpl    brush, image pipe, pattern, parametric brush,
                                gradient, palette
    samples/broken.xcf .xcf.gz .ora .gbr           damaged copies (must give a friendly error)

Everything is generic demo content (MIT, like the repository).

    python tools/gimp/make-gimp-samples.py
"""
import bz2
import gzip
import io
import lzma
import math
import struct
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "samples"


# ----------------------------------------------------------------------------- pixels

class Img:
    """Straight RGBA, 8-bit sRGB, as a flat bytearray."""

    def __init__(self, w, h, fill=(0, 0, 0, 0)):
        self.w, self.h = w, h
        self.px = bytearray(bytes(fill) * (w * h))

    def get(self, x, y):
        i = (y * self.w + x) * 4
        return tuple(self.px[i:i + 4])

    def set(self, x, y, c):
        if 0 <= x < self.w and 0 <= y < self.h:
            i = (y * self.w + x) * 4
            self.px[i:i + 4] = bytes(int(max(0, min(255, round(v)))) for v in c)

    def blend(self, x, y, c, cover=1.0):
        """Paints colour c (RGBA) over the pixel with coverage `cover`."""
        if not (0 <= x < self.w and 0 <= y < self.h):
            return
        r, g, b, a = self.get(x, y)
        sa = c[3] / 255 * cover
        da = a / 255
        oa = sa + da * (1 - sa)
        if oa <= 0:
            return
        out = [(c[k] * sa + (r, g, b)[k] * da * (1 - sa)) / oa for k in range(3)]
        self.set(x, y, (*out, oa * 255))


def cover_aa(f, x, y, n=3):
    """Coverage of the pixel (x, y) by the region f(px, py) -> bool, supersampled n x n."""
    s = 0
    for i in range(n):
        for j in range(n):
            if f(x + (i + 0.5) / n, y + (j + 0.5) / n):
                s += 1
    return s / (n * n)


def star_poly(cx, cy, r_out, r_in, points=5, rot=-math.pi / 2):
    pts = []
    for k in range(points * 2):
        r = r_out if k % 2 == 0 else r_in
        a = rot + k * math.pi / points
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def inside_poly(pts, x, y):
    c = False
    j = len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def hsv(h, s, v):
    i = int(h * 6) % 6
    f = h * 6 - int(h * 6)
    p, q, t = v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)
    return [(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)][i]


FONT = {  # 5 x 7
    "D": ["1110.", "1..1.", "1...1", "1...1", "1...1", "1..1.", "1110."],
    "E": ["11111", "1....", "1....", "1111.", "1....", "1....", "11111"],
    "M": ["1...1", "11.11", "1.1.1", "1.1.1", "1...1", "1...1", "1...1"],
    "O": [".111.", "1...1", "1...1", "1...1", "1...1", "1...1", ".111."],
}


def draw_text(img, text, x0, y0, scale, color):
    x = x0
    for ch in text:
        rows = FONT[ch]
        for ry, row in enumerate(rows):
            for rx, bit in enumerate(row):
                if bit == "1":
                    for dy in range(scale):
                        for dx in range(scale):
                            img.set(x + rx * scale + dx, y0 + ry * scale + dy, color)
        x += 6 * scale


# ----------------------------------------------------------------------------- XCF writer

def srgb_to_linear(v):
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def rle_plane(data):
    """GIMP's XCF RLE for one byte plane."""
    out = bytearray()
    n = len(data)
    i = 0
    while i < n:
        j = i + 1
        while j < n and data[j] == data[i] and j - i < 32768:
            j += 1
        run = j - i
        if run >= 3:
            if run <= 127:
                out.append(run - 1)
            else:
                out.append(127)
                out += struct.pack(">H", run)
            out.append(data[i])
            i = j
            continue
        # literal run until the next run of 3 equal bytes
        j = i
        while j < n and j - i < 32768:
            if j + 2 < n and data[j] == data[j + 1] == data[j + 2]:
                break
            j += 1
        count = j - i
        if count <= 127:
            out.append(256 - count)
        else:
            out.append(128)
            out += struct.pack(">H", count)
        out += data[i:j]
        i = j
    return bytes(out)


class Xcf:
    """Writes an XCF file. Layers are dicts; see make_xcf_* below."""

    def __init__(self, version, w, h, base, precision=None, compression=1):
        self.version = version
        self.wide = version >= 11
        self.w, self.h, self.base = w, h, base
        self.precision = precision
        self.compression = compression
        self.b = bytearray()

    # primitives
    def u8(self, v):
        self.b += struct.pack(">B", v)

    def u32(self, v):
        self.b += struct.pack(">I", v)

    def i32(self, v):
        self.b += struct.pack(">i", v)

    def f32(self, v):
        self.b += struct.pack(">f", v)

    def ptr_placeholder(self):
        at = len(self.b)
        self.b += b"\0" * (8 if self.wide else 4)
        return at

    def patch(self, at, value):
        if self.wide:
            self.b[at:at + 8] = struct.pack(">Q", value)
        else:
            self.b[at:at + 4] = struct.pack(">I", value)

    def ptr0(self):
        self.b += b"\0" * (8 if self.wide else 4)

    def string(self, s):
        data = s.encode("utf-8") + b"\0"
        self.u32(len(data))
        self.b += data

    def prop(self, t, payload=b""):
        self.u32(t)
        self.u32(len(payload))
        self.b += payload

    @staticmethod
    def sstr(s):
        data = s.encode("utf-8") + b"\0"
        return struct.pack(">I", len(data)) + data

    # pixel encoding
    def comp_bytes(self, v, alpha=False):
        """One component (0..1 sRGB value or alpha) in the file's precision."""
        p = self.precision or 150
        kind, curve = p // 100, p % 100
        if not alpha and curve == 0:
            v = srgb_to_linear(v)
        if kind == 1:
            return struct.pack(">B", round(v * 255))
        if kind == 2:
            return struct.pack(">H", round(v * 65535))
        if kind == 3:
            return struct.pack(">I", round(v * 4294967295))
        if kind == 5:
            return struct.pack(">e", v)
        if kind == 6:
            return struct.pack(">f", v)
        return struct.pack(">d", v)

    def encode_pixels(self, img, ltype, indexed_px=None):
        """Raw interleaved pixel bytes for a whole layer (row-major) and bytes per pixel."""
        out = bytearray()
        fast = (self.precision or 150) == 150
        for y in range(img.h):
            for x in range(img.w):
                if ltype >= 4:
                    out.append(indexed_px[y * img.w + x])
                    if ltype == 5:
                        out.append(img.get(x, y)[3])
                    continue
                r, g, b, a = img.get(x, y)
                if ltype in (2, 3):
                    vals = [round(0.2126 * r + 0.7152 * g + 0.0722 * b)]
                else:
                    vals = [r, g, b]
                if fast:
                    out += bytes(vals)
                    if ltype in (1, 3):
                        out.append(a)
                else:
                    for v in vals:
                        out += self.comp_bytes(v / 255)
                    if ltype in (1, 3):
                        out += self.comp_bytes(a / 255, alpha=True)
        ncomp = [3, 4, 1, 2, 1, 2][ltype]
        bpp = ncomp if ltype >= 4 else len(out) // (img.w * img.h)
        return bytes(out), bpp

    def mask_pixels(self, values, w, h):
        out = bytearray()
        for v in values:
            out += self.comp_bytes(v / 255, alpha=True) if (self.precision or 150) != 150 else bytes([v])
        return bytes(out), len(out) // (w * h)

    def hierarchy(self, w, h, raw, bpp):
        hstart = len(self.b)
        self.u32(w)
        self.u32(h)
        self.u32(bpp)
        lp = self.ptr_placeholder()
        self.ptr0()
        self.patch(lp, len(self.b))
        self.u32(w)
        self.u32(h)
        cols, rows = (w + 63) // 64, (h + 63) // 64
        tptrs = [self.ptr_placeholder() for _ in range(cols * rows)]
        self.ptr0()
        for ty in range(rows):
            for tx in range(cols):
                tw, th = min(64, w - tx * 64), min(64, h - ty * 64)
                tile = bytearray()
                for y in range(th):
                    row = ((ty * 64 + y) * w + tx * 64) * bpp
                    tile += raw[row:row + tw * bpp]
                self.patch(tptrs[ty * cols + tx], len(self.b))
                if self.compression == 0:
                    self.b += tile
                elif self.compression == 1:
                    for c in range(bpp):
                        self.b += rle_plane(bytes(tile[c::bpp]))
                else:
                    self.b += zlib.compress(bytes(tile))
        return hstart

    def channel(self, name, w, h, values, opacity=255, visible=True, color=(0, 0, 0), extra=b""):
        start = len(self.b)
        self.u32(w)
        self.u32(h)
        self.string(name)
        self.prop(6, struct.pack(">I", opacity))
        self.prop(8, struct.pack(">I", 1 if visible else 0))
        self.prop(16, bytes(color))
        self.b += extra
        self.prop(0)
        hp = self.ptr_placeholder()
        raw, bpp = self.mask_pixels(values, w, h)
        self.patch(hp, self.hierarchy(w, h, raw, bpp))
        return start

    def write(self, layers, channels=(), image_props=b"", colormap=None):
        tag = b"file" if self.version == 0 else b"v%03d" % self.version
        self.b += b"gimp xcf " + tag + b"\0"
        self.u32(self.w)
        self.u32(self.h)
        self.u32(self.base)
        if self.version >= 4:
            self.u32(self.precision)
        if colormap:
            self.prop(1, struct.pack(">I", len(colormap)) + b"".join(bytes(c) for c in colormap))
        self.prop(17, bytes([self.compression]))
        self.b += image_props
        self.prop(0)
        lptrs = [self.ptr_placeholder() for _ in layers]
        self.ptr0()
        cptrs = [self.ptr_placeholder() for _ in channels]
        self.ptr0()
        for at, L in zip(lptrs, layers):
            self.patch(at, len(self.b))
            img = L["img"]
            self.u32(img.w)
            self.u32(img.h)
            self.u32(L["type"])
            self.string(L["name"])
            props = bytearray()

            def p(t, payload=b""):
                props.extend(struct.pack(">II", t, len(payload)) + payload)

            p(6, struct.pack(">I", round(L.get("opacity", 1) * 255)))
            if self.version >= 6:
                p(33, struct.pack(">f", L.get("opacity", 1)))
            p(8, struct.pack(">I", 0 if L.get("hidden") else 1))
            p(7, struct.pack(">I", L.get("mode", 28 if self.version >= 6 else 0)))
            p(15, struct.pack(">ii", L.get("x", 0), L.get("y", 0)))
            if "mask" in L:
                p(11, struct.pack(">I", 1))
            if L.get("group"):
                p(29)
                p(31, struct.pack(">I", 1))
            if "path" in L:
                p(30, b"".join(struct.pack(">I", i) for i in L["path"]))
            if L.get("text"):
                p(26, struct.pack(">I", 0))
                p(21, self.sstr("gimp-text-layer") + struct.pack(">I", 1) + struct.pack(">I", len(L["text"])) + L["text"])
            self.b += props
            self.prop(0)
            hp = self.ptr_placeholder()
            mp = self.ptr_placeholder()
            raw, bpp = self.encode_pixels(img, L["type"], L.get("indexed"))
            self.patch(hp, self.hierarchy(img.w, img.h, raw, bpp))
            if "mask" in L:
                self.patch(mp, self.channel(f"{L['name']} mask", img.w, img.h, L["mask"]))
        for at, C in zip(cptrs, channels):
            self.patch(at, self.channel(C["name"], self.w, self.h, C["values"], C.get("opacity", 128), C.get("visible", False), C.get("color", (255, 0, 0)), C.get("extra", b"")))
        return bytes(self.b)


def parasites(*items):
    out = b""
    for name, data in items:
        out += Xcf.sstr(name) + struct.pack(">II", 1, len(data)) + data
    return struct.pack(">II", 21, len(out)) + out


def vectors_prop(name, points):
    """PROP_VECTORS (25) with one closed Bézier stroke through `points` (anchors with their handles)."""
    stroke = struct.pack(">IIII", 1, 1, 2, len(points) * 3)
    for (x, y) in points:
        for t in (1, 0, 1):
            stroke += struct.pack(">Iff", t, x, y)
    path = Xcf.sstr(name) + struct.pack(">IIIII", 0, 1, 0, 0, 1) + stroke
    payload = struct.pack(">III", 1, 0, 1) + path
    return struct.pack(">II", 25, len(payload)) + payload


def guides_prop(guides):
    payload = b"".join(struct.pack(">ib", pos, orient) for pos, orient in guides)
    return struct.pack(">II", 18, len(payload)) + payload


# ----------------------------------------------------------------------------- the XCF samples

def background(w, h):
    img = Img(w, h)
    for y in range(h):
        for x in range(w):
            c = (246, 241, 228, 255)
            if x % 20 == 0 or y % 20 == 0:
                c = (214, 206, 190, 255)
            img.set(x, y, c)
    return img


def rainbow(w, h):
    img = Img(w, h)
    for y in range(h):
        for x in range(w):
            r, g, b = hsv(x / w, 0.75, 0.95)
            img.set(x, y, (r * 255, g * 255, b * 255, 255))
    return img


def vignette_mask(w, h):
    vals = []
    cx, cy = w / 2, h / 2
    for y in range(h):
        for x in range(w):
            d = math.hypot((x - cx) / (w * 0.5), (y - cy) / (h * 0.5))
            vals.append(int(max(0, min(255, (1.0 - d) * 2.2 * 255))))
    return vals


def star_layer(size, color):
    img = Img(size, size)
    pts = star_poly(size / 2, size / 2 + 3, size * 0.48, size * 0.2)
    for y in range(size):
        for x in range(size):
            c = cover_aa(lambda px, py: inside_poly(pts, px, py), x, y)
            if c:
                img.blend(x, y, color, c)
    return img


def disc_layer(size, color):
    img = Img(size, size)
    r = size / 2 - 1
    for y in range(size):
        for x in range(size):
            c = cover_aa(lambda px, py: math.hypot(px - size / 2, py - size / 2) <= r, x, y)
            if c:
                img.blend(x, y, color, c)
    return img


def make_sample_xcf():
    W, H = 320, 240
    bar = Img(200, 40, (200, 40, 40, 230))
    draw_text(bar, "DEMO", 52, 6, 4, (255, 255, 255, 255))
    label = Img(84, 24)
    draw_text(label, "DEMO", 4, 3, 3, (24, 40, 110, 255))
    layers = [
        {"name": "Shapes", "type": 1, "img": Img(250, 150), "x": 30, "y": 40, "group": True, "mode": 61},
        {"name": "Star", "type": 1, "img": star_layer(100, (255, 205, 0, 255)), "x": 30, "y": 40, "path": [0, 0]},
        {"name": "Circle (multiply)", "type": 1, "img": disc_layer(120, (40, 170, 220, 255)), "x": 150, "y": 70, "mode": 30, "opacity": 0.9, "path": [0, 1]},
        {"name": "Label", "type": 1, "img": label, "x": 226, "y": 10, "text": b'(text "DEMO")\n(font "Sans-serif")\n(font-size 21)\n'},
        {"name": "Hidden note", "type": 1, "img": bar, "x": 60, "y": 180, "hidden": True},
        {"name": "Rainbow (masked)", "type": 0, "img": rainbow(W, H), "mask": vignette_mask(W, H), "opacity": 0.85},
        {"name": "Background", "type": 0, "img": background(W, H)},
    ]
    ch_vals = [int(255 * x / (W - 1)) for y in range(H) for x in range(W)]
    props = (
        struct.pack(">IIff", 19, 8, 72.0, 72.0)
        + struct.pack(">III", 22, 4, 1)
        + guides_prop([(120, 1), (160, 2)])
        + parasites(("gimp-comment", b"Demo image for the File Preview plugin.\0"))
        + vectors_prop("Demo path", [(40, 40), (280, 60), (160, 200)])
    )
    return Xcf(11, W, H, 0, precision=150, compression=1).write(layers, [{"name": "Demo channel", "values": ch_vals}], props)


def make_16bit_xcf():
    W, H = 256, 160
    grad = Img(W, H)
    for y in range(H):
        for x in range(W):
            t = x / (W - 1)
            grad.set(x, y, (128 + 127 * t, 128 + 40 * t, 128 - 100 * t, 255))
    disc = disc_layer(110, (30, 90, 230, 200))
    layers = [
        {"name": "Disc", "type": 1, "img": disc, "x": 73, "y": 25, "opacity": 0.8},
        {"name": "Ramp", "type": 0, "img": grad},
    ]
    props = struct.pack(">IIff", 19, 8, 300.0, 300.0) + parasites(("gimp-comment", b"Demo: half float, linear light.\0"))
    return Xcf(12, W, H, 0, precision=500, compression=2).write(layers, [], props)


PALETTE = [(20, 24, 46), (240, 236, 220), (230, 70, 60), (250, 190, 40), (70, 170, 90), (60, 120, 220), (160, 80, 200), (255, 255, 255)]


def make_indexed_xcf():
    W, H = 160, 120
    bg = Img(W, H)
    bg_idx = []
    for y in range(H):
        for x in range(W):
            i = 1 if ((x // 16) + (y // 16)) % 2 == 0 else 7
            bg_idx.append(i)
            bg.set(x, y, (*PALETTE[i], 255))
    face = Img(64, 64)
    face_idx = []
    for y in range(64):
        for x in range(64):
            d = math.hypot(x - 31.5, y - 31.5)
            i, a = 0, 0
            if d <= 30:
                i, a = 3, 255
                if math.hypot(x - 21, y - 24) < 5 or math.hypot(x - 42, y - 24) < 5:
                    i = 0
                if 34 <= y <= 46 and abs(math.hypot(x - 31.5, y - 30) - 14) < 2.5:
                    i = 2
            elif d <= 31.5:
                i, a = 0, 255
            face_idx.append(i)
            face.set(x, y, (*PALETTE[i], a))
    layers = [
        {"name": "Pixel face", "type": 5, "img": face, "indexed": face_idx, "x": 48, "y": 28, "mode": 0},
        {"name": "Checks", "type": 4, "img": bg, "indexed": bg_idx, "mode": 0},
    ]
    return Xcf(3, W, H, 2, compression=1).write(layers, [], b"", colormap=PALETTE)


def make_gray_xcf():
    W, H = 128, 96
    paper = Img(W, H)
    for y in range(H):
        for x in range(W):
            v = 200 + 40 * math.sin(x / 9) * math.cos(y / 11)
            paper.set(x, y, (v, v, v, 255))
    ink = Img(80, 60)
    for y in range(60):
        for x in range(80):
            c = cover_aa(lambda px, py: abs(math.hypot(px - 40, py - 30) - 22) < 5, x, y)
            if c:
                ink.blend(x, y, (30, 30, 30, 255), c)
    layers = [
        {"name": "Ink ring", "type": 3, "img": ink, "x": 24, "y": 18, "mode": 0},
        {"name": "Paper", "type": 2, "img": paper, "mode": 0},
    ]
    return Xcf(0, W, H, 1, compression=0).write(layers)


# ----------------------------------------------------------------------------- PNG and OpenRaster

def png(img):
    raw = b"".join(b"\x00" + bytes(img.px[y * img.w * 4:(y + 1) * img.w * 4]) for y in range(img.h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", img.w, img.h, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def over(dst, src, ox, oy, opacity=1.0, multiply=False):
    for y in range(src.h):
        for x in range(src.w):
            dx, dy = x + ox, y + oy
            if not (0 <= dx < dst.w and 0 <= dy < dst.h):
                continue
            s = src.get(x, y)
            sa = s[3] / 255 * opacity
            if sa <= 0:
                continue
            d = dst.get(dx, dy)
            da = d[3] / 255
            if multiply:
                bl = [d[k] * s[k] / 255 for k in range(3)]
            else:
                bl = s[:3]
            oa = sa + da - sa * da
            out = [(sa * (1 - da) * s[k] + sa * da * bl[k] + (1 - sa) * da * d[k]) / oa for k in range(3)]
            dst.set(dx, dy, (*out, oa * 255))


def make_ora():
    W, H = 320, 240
    bg = background(W, H)
    sky = Img(W, 120)
    for y in range(120):
        for x in range(W):
            t = y / 119
            sky.set(x, y, (90 + 120 * t, 150 + 70 * t, 235, 255))
    sun = disc_layer(90, (255, 190, 40, 255))
    shade = disc_layer(110, (120, 200, 160, 255))
    star = star_layer(80, (230, 60, 90, 255))
    hidden = Img(140, 30, (20, 20, 20, 255))
    draw_text(hidden, "DEMO", 24, 4, 3, (255, 255, 255, 255))
    layers = {"bg.png": bg, "sky.png": sky, "sun.png": sun, "shade.png": shade, "star.png": star, "hidden.png": hidden}
    stack = """<?xml version="1.0" encoding="UTF-8"?>
<image version="0.0.5" w="320" h="240" xres="96" yres="96">
  <stack>
    <layer name="Hidden caption" src="data/hidden.png" x="90" y="200" visibility="hidden"/>
    <stack name="Shapes" opacity="1.0" isolation="isolate" composite-op="svg:src-over" visibility="visible">
      <layer name="Star" src="data/star.png" x="40" y="130" opacity="1.0"/>
      <layer name="Shade (multiply)" src="data/shade.png" x="170" y="90" opacity="0.8" composite-op="svg:multiply"/>
    </stack>
    <layer name="Sun" src="data/sun.png" x="200" y="20" opacity="0.9"/>
    <layer name="Sky" src="data/sky.png" x="0" y="0" opacity="0.6"/>
    <layer name="Background" src="data/bg.png" x="0" y="0"/>
  </stack>
</image>
"""
    merged = Img(W, H)
    over(merged, bg, 0, 0)
    over(merged, sky, 0, 0, 0.6)
    over(merged, sun, 200, 20, 0.9)
    group = Img(W, H)
    over(group, shade, 170, 90, 0.8)  # bottom child onto the empty group
    over(group, star, 40, 130)
    # the multiply child sits on an isolated (transparent) group: it composites as normal there
    over(merged, group, 0, 0)
    thumb = Img(256, 192)
    for y in range(192):
        for x in range(256):
            thumb.set(x, y, merged.get(x * W // 256, y * H // 192))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "image/openraster", compress_type=zipfile.ZIP_STORED)
        z.writestr("stack.xml", stack, compress_type=zipfile.ZIP_DEFLATED)
        for name, img in layers.items():
            z.writestr(f"data/{name}", png(img), compress_type=zipfile.ZIP_STORED)
        z.writestr("mergedimage.png", png(merged), compress_type=zipfile.ZIP_STORED)
        z.writestr("Thumbnails/thumbnail.png", png(thumb), compress_type=zipfile.ZIP_STORED)
    return buf.getvalue()


# ----------------------------------------------------------------------------- resources

def gbr(name, w, h, data, bpp, spacing=25):
    nb = name.encode("utf-8") + b"\0"
    head = struct.pack(">IIIII", 28 + len(nb), 2, w, h, bpp) + b"GIMP" + struct.pack(">I", spacing) + nb
    return head + bytes(data)


def make_gbr():
    size = 64
    data = bytearray()
    pts = star_poly(32, 34, 30, 13)
    for y in range(size):
        for x in range(size):
            c = cover_aa(lambda px, py: inside_poly(pts, px, py), x, y, 4)
            soft = max(0.0, 1 - math.hypot(x - 32, y - 34) / 34)
            data.append(round(255 * c * (0.35 + 0.65 * soft)))
    return gbr("Demo Star", size, size, data, 1, 25)


def make_gih():
    cells = []
    colors = [(230, 70, 60), (250, 190, 40), (70, 170, 90), (60, 120, 220)]
    for k, col in enumerate(colors):
        data = bytearray()
        for y in range(32):
            for x in range(32):
                if k == 0:
                    inside = math.hypot(x - 15.5, y - 15.5) < 13
                elif k == 1:
                    inside = abs(x - 15.5) < 12 and abs(y - 15.5) < 12
                elif k == 2:
                    inside = abs(x - 15.5) + abs(y - 15.5) < 14
                else:
                    inside = inside_poly(star_poly(15.5, 17, 15, 6), x + 0.5, y + 0.5)
                data += bytes((*col, 255 if inside else 0))
        cells.append(gbr(f"Demo cell {k + 1}", 32, 32, data, 4, 30))
    head = b"Demo Pipe\n4 ncells:4 cellwidth:32 cellheight:32 step:100 dim:1 cols:2 rows:2 placement:constant rank0:4 sel0:incremental\n"
    return head + b"".join(cells)


def make_pat():
    w, h = 48, 48
    data = bytearray()
    for y in range(h):
        for x in range(w):
            row = y // 12
            off = 12 if row % 2 else 0
            mortar = y % 12 == 0 or (x + off) % 24 == 0
            shade = 10 * math.sin(x * 0.7 + y * 1.3)
            c = (205, 200, 190) if mortar else (170 + shade, 70 + shade / 2, 50)
            data += bytes(int(max(0, min(255, v))) for v in c)
    nb = "Demo Bricks".encode("utf-8") + b"\0"
    return struct.pack(">IIIII", 24 + len(nb), 1, w, h, 3) + b"GPAT" + nb + bytes(data)


VBR = """GIMP-VBR
1.5
Demo Star 5
circle
20.000000
5
40.000000
0.750000
1.500000
20.000000
"""

GGR = """GIMP Gradient
Name: Demo Sunset
4
0.000000 0.150000 0.300000 0.050000 0.050000 0.200000 1.000000 0.600000 0.150000 0.450000 1.000000 0 0 0 0
0.300000 0.450000 0.550000 0.600000 0.150000 0.450000 1.000000 1.000000 0.450000 0.100000 1.000000 2 0 0 0
0.550000 0.700000 0.800000 1.000000 0.450000 0.100000 1.000000 1.000000 0.900000 0.300000 1.000000 1 1 0 0
0.800000 0.900000 1.000000 1.000000 0.900000 0.300000 1.000000 1.000000 1.000000 1.000000 0.000000 3 2 0 4
"""


def make_gpl():
    names = ["Ink", "Paper", "Tomato", "Sun", "Leaf", "Sky", "Plum", "White"]
    more = [("Rust", (150, 70, 40)), ("Sand", (220, 200, 150)), ("Moss", (110, 130, 60)), ("Teal", (30, 140, 140)), ("Navy", (30, 45, 100)),
            ("Rose", (230, 120, 150)), ("Slate", (100, 110, 125)), ("Cream", (250, 240, 210)), ("Coral", (250, 125, 95)), ("Olive", (125, 125, 40)),
            ("Mint", (160, 230, 190)), ("Ocean", (20, 90, 160)), ("Lilac", (200, 170, 230)), ("Ash", (180, 180, 175)), ("Mustard", (210, 165, 30)),
            ("Charcoal", (55, 55, 60))]
    lines = ["GIMP Palette", "Name: Demo Palette", "Columns: 8", "#", "# Demo colours for the File Preview plugin", "#"]
    for n, (r, g, b) in list(zip(names, PALETTE)) + more:
        lines.append(f"{r:3d} {g:3d} {b:3d}\t{n}")
    return "\n".join(lines) + "\n"


# ----------------------------------------------------------------------------- main

def write(name, data):
    path = OUT / name
    path.write_bytes(data if isinstance(data, bytes) else data.encode("utf-8"))
    print(f"{name:24s} {len(path.read_bytes()):>8d} bytes")
    return data


def main():
    xcf = write("sample.xcf", make_sample_xcf())
    write("sample-16bit.xcf", make_16bit_xcf())
    write("sample-indexed.xcf", make_indexed_xcf())
    write("sample-gray.xcf", make_gray_xcf())
    write("sample.xcf.gz", gzip.compress(xcf, 9, mtime=0))
    write("sample.xcf.bz2", bz2.compress(xcf, 9))
    write("sample.xcf.xz", lzma.compress(xcf, format=lzma.FORMAT_XZ, preset=6))
    ora = write("sample.ora", make_ora())
    gbr_bytes = write("sample.gbr", make_gbr())
    write("sample.gih", make_gih())
    write("sample.pat", make_pat())
    write("sample.vbr", VBR)
    write("sample.ggr", GGR)
    write("sample.gpl", make_gpl())
    # damaged copies: a cut XCF (layer pointers past the end), a cut gzip stream, a cut zip, a short brush
    write("broken.xcf", xcf[: len(xcf) // 3])
    gz = gzip.compress(xcf, 9, mtime=0)
    write("broken.xcf.gz", gz[: len(gz) // 2])
    write("broken.ora", ora[: len(ora) // 2])
    write("broken.gbr", gbr_bytes[: len(gbr_bytes) // 2])


if __name__ == "__main__":
    main()
