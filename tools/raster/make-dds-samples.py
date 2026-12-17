"""Synthetic DirectDraw Surface (.dds) samples for the File Preview harness.

Every picture is drawn here (colour bars, gradients, a grid, an arrow, the mip number); the block
encoders (BC1 and BC7 mode 6) are small ones written for these samples, not production quality.

  samples/sample.dds          DX9 DXT1 (BC1) 256×256, full mip chain, each level labelled
  samples/sample-bc7.dds      DX10 BC7_UNORM_SRGB 256×256 with an alpha gradient, 3 mips
  samples/sample-cube.dds     DX9 cube map, BC1 128×128 per face, 8 mips, faces labelled +X…−Z
  samples/sample-rgba.dds     DX10 R8G8B8A8_UNORM 128×128 with alpha, uncompressed
  samples/sample-hdr.dds      DX10 R16G16B16A16_FLOAT 64×64, values up to 16 (HDR)
  samples/broken.dds          damaged header (the preview must explain, not crash)

Run: python tools/raster/make-dds-samples.py   (needs numpy and Pillow)
"""
import os
import struct

import numpy as np
from PIL import Image, ImageDraw

from testcard import font, test_card

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "samples")


# ---------------------------------------------------------------------------------------------
# Encoders


def blocks(rgba):
    """4×4 blocks (padded by edge repeat) as an array (by, bx, 16, 4)."""
    h, w = rgba.shape[:2]
    ph, pw = (h + 3) // 4 * 4, (w + 3) // 4 * 4
    p = np.pad(rgba, ((0, ph - h), (0, pw - w), (0, 0)), mode="edge").astype(np.float32)
    return p.reshape(ph // 4, 4, pw // 4, 4, 4).transpose(0, 2, 1, 3, 4).reshape(ph // 4, pw // 4, 16, 4)


def to565(c):
    r, g, b = (int(round(v)) for v in c[:3])
    return ((r * 31 + 127) // 255) << 11 | ((g * 63 + 127) // 255) << 5 | ((b * 31 + 127) // 255)


def from565(v):
    r, g, b = (v >> 11) & 31, (v >> 5) & 63, v & 31
    return np.array([(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)], np.float32)


def bc1(rgba):
    out = bytearray()
    for row in blocks(rgba):
        for blk in row:
            px = blk[:, :3]
            mean = px.mean(0)
            cov = np.cov((px - mean).T) if px.std() > 0 else np.eye(3)
            axis = np.linalg.eigh(cov)[1][:, -1]
            t = (px - mean) @ axis
            e0, e1 = px[t.argmax()], px[t.argmin()]
            c0, c1 = to565(e0), to565(e1)
            if c0 < c1:
                c0, c1 = c1, c0
            if c0 == c1:
                idx = [0] * 16
            else:
                p0, p1 = from565(c0), from565(c1)
                pal = np.array([p0, p1, (2 * p0 + p1) // 3, (p0 + 2 * p1) // 3])
                idx = [int(np.argmin(((pal - q) ** 2).sum(1))) for q in px]
            bits = 0
            for i, v in enumerate(idx):
                bits |= v << (2 * i)
            out += struct.pack("<HHI", c0, c1, bits)
    return bytes(out)


class BitWriter:
    def __init__(self):
        self.v = 0
        self.n = 0

    def put(self, value, count):
        self.v |= (value & ((1 << count) - 1)) << self.n
        self.n += count

    def bytes(self):
        return self.v.to_bytes(16, "little")


W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64]


def bc7_mode6(rgba):
    """BC7 mode 6: one subset, RGBA 7.7.7.7 endpoints with a p-bit each, 4-bit indices."""
    out = bytearray()
    for row in blocks(rgba):
        for blk in row:
            lo, hi = blk.min(0), blk.max(0)
            best = None
            for p0 in (0, 1):
                for p1 in (0, 1):
                    q0 = np.clip(np.round((lo - p0) / 2), 0, 127).astype(int)
                    q1 = np.clip(np.round((hi - p1) / 2), 0, 127).astype(int)
                    e0 = (q0 << 1 | p0).astype(np.float32)
                    e1 = (q1 << 1 | p1).astype(np.float32)
                    pal = np.array([((64 - w) * e0 + w * e1 + 32) // 64 for w in W4])
                    d = ((blk[:, None, :] - pal[None, :, :]) ** 2).sum(2)
                    idx = d.argmin(1)
                    err = d.min(1).sum()
                    if best is None or err < best[0]:
                        best = (err, q0, q1, p0, p1, idx)
            _, q0, q1, p0, p1, idx = best
            if idx[0] >= 8:  # the anchor index has 3 bits: swap the endpoints
                q0, q1, p0, p1 = q1, q0, p1, p0
                idx = 15 - idx
            w = BitWriter()
            w.put(1 << 6, 7)  # mode 6
            for c in range(4):
                w.put(int(q0[c]), 7)
                w.put(int(q1[c]), 7)
            w.put(p0, 1)
            w.put(p1, 1)
            for i, v in enumerate(idx):
                w.put(int(v), 3 if i == 0 else 4)
            out += w.bytes()
    return bytes(out)


def half(a):
    return np.asarray(a, np.float16).tobytes()


# ---------------------------------------------------------------------------------------------
# Headers

DDSD_CAPS, DDSD_HEIGHT, DDSD_WIDTH, DDSD_PITCH, DDSD_PIXELFORMAT, DDSD_MIPMAPCOUNT, DDSD_LINEARSIZE = 0x1, 0x2, 0x4, 0x8, 0x1000, 0x20000, 0x80000
DDSCAPS_COMPLEX, DDSCAPS_TEXTURE, DDSCAPS_MIPMAP = 0x8, 0x1000, 0x400000
CUBE_ALL = 0x200 | 0xFC00


def header(w, h, mips, pixelformat, linear_size, caps2=0, depth=0):
    flags = DDSD_CAPS | DDSD_HEIGHT | DDSD_WIDTH | DDSD_PIXELFORMAT | DDSD_LINEARSIZE | (DDSD_MIPMAPCOUNT if mips > 1 else 0)
    caps = DDSCAPS_TEXTURE | (DDSCAPS_COMPLEX | DDSCAPS_MIPMAP if mips > 1 else 0) | (DDSCAPS_COMPLEX if caps2 else 0)
    return b"DDS " + struct.pack("<7I", 124, flags, h, w, linear_size, depth, mips) + b"\0" * 44 + pixelformat + struct.pack("<5I", caps, caps2, 0, 0, 0)


def pf_fourcc(cc):
    return struct.pack("<II4s5I", 32, 0x4, cc, 0, 0, 0, 0, 0)


def dx10(dxgi, array=1, cube=False, dim=3):
    return struct.pack("<5I", dxgi, dim, 0x4 if cube else 0, array, 0)


def write(name, data):
    with open(os.path.join(OUT, name), "wb") as f:
        f.write(data)
    print(f"{name:24} {len(data):8} bytes")


def main():
    # BC1 with a full mip chain, each level labelled with its number
    levels = 9
    chain = [test_card(max(1, 256 >> m), max(1, 256 >> m), f"MIP {m}" if m < 5 else "") for m in range(levels)]
    data = b"".join(bc1(m) for m in chain)
    write("sample.dds", header(256, 256, levels, pf_fourcc(b"DXT1"), 256 * 256 // 2) + data)

    # BC7 sRGB with alpha, three mips
    chain = [test_card(256 >> m, 256 >> m, "BC7" if m == 0 else f"MIP {m}", alpha=True) for m in range(3)]
    data = b"".join(bc7_mode6(m) for m in chain)
    write("sample-bc7.dds", header(256, 256, 3, pf_fourcc(b"DX10"), 256 * 256) + dx10(99) + data)

    # cube map: six labelled faces, BC1, full chain
    faces = ["+X", "-X", "+Y", "-Y", "+Z", "-Z"]
    tints = [(255, 80, 80), (120, 0, 0), (80, 255, 80), (0, 120, 0), (80, 80, 255), (0, 0, 120)]
    levels = 8
    data = b""
    for face, tint in zip(faces, tints):
        for m in range(levels):
            s = max(1, 128 >> m)
            img = Image.new("RGBA", (s, s), tint + (255,))
            d = ImageDraw.Draw(img)
            for k in range(0, s, max(4, s // 8)):
                d.line([(k, 0), (k, s)], fill=(255, 255, 255, 255))
                d.line([(0, k), (s, k)], fill=(255, 255, 255, 255))
            if s >= 16:
                d.text((s // 6, s // 4), face, fill=(255, 255, 255, 255), font=font(s // 2), stroke_width=max(1, s // 40), stroke_fill=(0, 0, 0, 255))
            data += bc1(np.asarray(img))
    write("sample-cube.dds", header(128, 128, levels, pf_fourcc(b"DXT1"), 128 * 128 // 2, caps2=CUBE_ALL) + data)

    # uncompressed RGBA8 (DX10 header)
    img = test_card(128, 128, "RGBA", alpha=True)
    write("sample-rgba.dds", header(128, 128, 1, pf_fourcc(b"DX10"), 128 * 4) + dx10(28) + img.astype(np.uint8).tobytes())

    # HDR half floats: a ramp from 0 to 16 across, colour rows
    w = h = 64
    a = np.zeros((h, w, 4), np.float32)
    ramp = np.linspace(0, 16, w)[None, :]
    a[:, :, 0] = ramp * (np.arange(h)[:, None] % 32 < 16)
    a[:, :, 1] = ramp * 0.5
    a[:, :, 2] = ramp * (np.arange(h)[:, None] >= 32)
    a[:, :, 3] = 1
    write("sample-hdr.dds", header(w, h, 1, pf_fourcc(b"DX10"), w * 8) + dx10(10) + half(a))

    # damaged: header size field wrong, then garbage
    write("broken.dds", b"DDS " + struct.pack("<I", 99) + bytes(range(256)) * 2)


if __name__ == "__main__":
    main()
