"""Synthetic DNG samples for the File Preview harness and the raw-development tests.

A test picture (tools/raster/testcard.py) is turned into camera raw data the way a sensor would see
it: linear sRGB → XYZ → camera RGB through a made-up colour matrix, then one colour per pixel
through a Bayer colour filter, offset by a black level and scaled to the white level. The DNG
structure (TIFF IFDs, SubIFDs, EXIF and GPS directories) and the lossless JPEG encoder are written
here; no camera file or third-party content goes in. Metadata names a generic "Demo" camera.

  samples/sample.dng        IFD0 = 320×213 JPEG preview, SubIFD = 16-bit uncompressed RGGB raw in
                            strips, ActiveArea with a masked border, 2×2 BlackLevel repeat,
                            DefaultCrop, ColorMatrix1/2, AsShotNeutral, EXIF and GPS
  samples/sample-ljpeg.dng  IFD0 = 120×80 uncompressed RGB thumbnail, SubIFD = 12-bit lossless JPEG
                            (predictor 1, two components per row) in 256×256 tiles that overhang the
                            image, GRBG, LinearizationTable, ForwardMatrix, Orientation 6 (stored
                            turned a quarter to the left: the preview must show the arrow upright)
  samples/broken.dng        a TIFF header whose first directory lies outside the file

Run: python tools/raster/make-dng-samples.py   (needs numpy and Pillow)
"""
import heapq
import io
import os
import struct
from fractions import Fraction

import numpy as np
from PIL import Image

from testcard import test_card

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "samples")

# ---------------------------------------------------------------------------------------------
# Colour

SRGB_TO_XYZ = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.072175], [0.0193339, 0.119192, 0.9503041]])
XYZD50_TO_SRGB = np.array([[3.1338561, -1.6168667, -0.4906146], [-0.9787684, 1.9161415, 0.033454], [0.0719453, -0.2289914, 1.4052427]])
# made-up but plausible XYZ → camera matrices (D65 and standard light A)
CM_D65 = np.array([[0.68, -0.07, -0.08], [-0.42, 1.21, 0.24], [-0.06, 0.17, 0.62]])
CM_A = np.array([[0.74, -0.12, -0.02], [-0.38, 1.12, 0.29], [-0.03, 0.12, 0.84]])


def srgb_to_linear(v):
    v = v / 255.0
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def scene(w, h, label):
    return srgb_to_linear(test_card(w, h, label)[..., :3].astype(np.float64))


def mosaic(cam, pattern):
    """One camera channel per pixel; pattern like 'RGGB' (row-major 2×2)."""
    h, w = cam.shape[:2]
    idx = {"R": 0, "G": 1, "B": 2}
    out = np.zeros((h, w))
    for k, c in enumerate(pattern):
        y, x = k // 2, k % 2
        out[y::2, x::2] = cam[y::2, x::2, idx[c]]
    return out


# ---------------------------------------------------------------------------------------------
# TIFF writer

BYTE, ASCII, SHORT, LONG, RATIONAL, UNDEFINED, SRATIONAL = 1, 2, 3, 4, 5, 7, 10
SIZES = {BYTE: 1, ASCII: 1, SHORT: 2, LONG: 4, RATIONAL: 8, UNDEFINED: 1, SRATIONAL: 8}


class TiffWriter:
    def __init__(self):
        self.buf = bytearray(b"II*\0\0\0\0\0")

    def align(self):
        if len(self.buf) % 2:
            self.buf += b"\0"

    def data(self, blob):
        self.align()
        off = len(self.buf)
        self.buf += blob
        return off

    @staticmethod
    def encode(typ, values):
        if typ == ASCII:
            return values.encode("utf-8") + b"\0", len(values.encode("utf-8")) + 1
        if typ in (BYTE, UNDEFINED):
            b = bytes(values)
            return b, len(b)
        if not isinstance(values, (list, tuple)):
            values = [values]
        if typ == SHORT:
            return struct.pack(f"<{len(values)}H", *values), len(values)
        if typ == LONG:
            return struct.pack(f"<{len(values)}I", *values), len(values)
        out = b""
        for v in values:
            f = Fraction(v).limit_denominator(1000000)
            out += struct.pack("<ii" if typ == SRATIONAL else "<II", f.numerator, f.denominator)
        return out, len(values)

    def ifd(self, entries):
        """entries: {tag: (type, values)}; returns the directory offset."""
        self.align()
        start = len(self.buf)
        n = len(entries)
        extra_at = start + 2 + 12 * n + 4
        head = struct.pack("<H", n)
        extra = b""
        for tag in sorted(entries):
            typ, values = entries[tag]
            raw, count = self.encode(typ, values)
            if len(raw) <= 4:
                head += struct.pack("<HHI", tag, typ, count) + raw.ljust(4, b"\0")
            else:
                if (extra_at + len(extra)) % 2:
                    extra += b"\0"
                head += struct.pack("<HHII", tag, typ, count, extra_at + len(extra))
                extra += raw
        self.buf += head + b"\0\0\0\0" + extra
        return start

    def finish(self, ifd0):
        struct.pack_into("<I", self.buf, 4, ifd0)
        return bytes(self.buf)


def exif_ifd(t, date):
    return t.ifd(
        {
            33434: (RATIONAL, [1 / 125]),
            33437: (RATIONAL, [4.0]),
            34850: (SHORT, 2),
            34855: (SHORT, 200),
            36864: (UNDEFINED, b"0231"),
            36867: (ASCII, date),
            37386: (RATIONAL, [35.0]),
            37383: (SHORT, 5),
            37385: (SHORT, 0),
            41987: (SHORT, 0),
            42035: (ASCII, "Demo"),
            42036: (ASCII, "Demo 35mm F2"),
        }
    )


def gps_ifd(t):
    # a public landmark (no personal location)
    return t.ifd(
        {
            0: (BYTE, [2, 3, 0, 0]),
            1: (ASCII, "N"),
            2: (RATIONAL, [48, 51, 30.24]),
            3: (ASCII, "E"),
            4: (RATIONAL, [2, 17, 40.2]),
            5: (BYTE, [0]),
            6: (RATIONAL, [35.0]),
        }
    )


def common_ifd0(t, date, orientation, exif_off, gps_off, sub_off):
    return {
        271: (ASCII, "Demo"),
        272: (ASCII, "Demo Camera"),
        274: (SHORT, orientation),
        305: (ASCII, "File Preview sample generator"),
        306: (ASCII, date),
        330: (LONG, [sub_off]),
        34665: (LONG, exif_off),
        34853: (LONG, gps_off),
        50706: (BYTE, [1, 4, 0, 0]),
        50707: (BYTE, [1, 1, 0, 0]),
        50708: (ASCII, "Demo Camera"),
        50721: (SRATIONAL, list(CM_A.flatten())),
        50722: (SRATIONAL, list(CM_D65.flatten())),
        50778: (SHORT, 17),
        50779: (SHORT, 21),
    }


def jpeg(rgb8, quality=85):
    bio = io.BytesIO()
    Image.fromarray(rgb8).save(bio, "JPEG", quality=quality)
    return bio.getvalue()


# ---------------------------------------------------------------------------------------------
# Lossless JPEG (SOF3) encoder


def huffman_lengths(freq):
    """Code lengths (≤16) for symbols with non-zero frequency."""
    syms = [s for s in range(17) if freq[s]]
    if len(syms) == 1:
        return {syms[0]: 1}
    heap = [(freq[s], i, [s]) for i, s in enumerate(syms)]
    heapq.heapify(heap)
    lengths = {s: 0 for s in syms}
    k = len(heap)
    while len(heap) > 1:
        f1, _, a = heapq.heappop(heap)
        f2, _, b = heapq.heappop(heap)
        for s in a + b:
            lengths[s] += 1
        heapq.heappush(heap, (f1 + f2, k, a + b))
        k += 1
    assert max(lengths.values()) <= 15
    return lengths


def ljpeg_encode(samples, comps, precision):
    """samples: (rows, width*comps) uint16 array; predictor 1 (left), one scan."""
    rows, rowlen = samples.shape
    width = rowlen // comps
    s = samples.astype(np.int64)
    pred = np.zeros_like(s)
    pred[:, comps:] = s[:, :-comps]  # left neighbour (same component)
    pred[1:, :comps] = s[:-1, :comps]  # first column: above
    pred[0, :comps] = 1 << (precision - 1)  # first pixel
    diff = (s - pred) % 65536
    diff = np.where(diff >= 32768, diff - 65536, diff)
    # category: smallest n with |d| < 2^n
    ad = np.abs(diff)
    ssss = np.zeros_like(ad)
    nz = ad > 0
    ssss[nz] = np.floor(np.log2(ad[nz])).astype(int) + 1
    freq = np.bincount(ssss.flatten(), minlength=17)
    lengths = huffman_lengths(freq)
    order = sorted(lengths, key=lambda x: (lengths[x], x))
    bits = [0] * 16
    for sym in order:
        bits[lengths[sym] - 1] += 1
    codes = {}
    code = 0
    prev = 0
    for sym in order:
        code <<= lengths[sym] - prev
        prev = lengths[sym]
        codes[sym] = (code, lengths[sym])
        code += 1
    out = bytearray()
    acc = 0
    nacc = 0
    flat_d = diff.flatten().tolist()
    flat_s = ssss.flatten().tolist()
    for d, n in zip(flat_d, flat_s):
        c, l = codes[n]
        acc = (acc << l) | c
        nacc += l
        if 0 < n < 16:
            v = d if d >= 0 else d + (1 << n) - 1
            acc = (acc << n) | v
            nacc += n
        while nacc >= 8:
            nacc -= 8
            byte = (acc >> nacc) & 255
            out.append(byte)
            if byte == 0xFF:
                out.append(0)
        acc &= (1 << nacc) - 1
    if nacc:
        byte = ((acc << (8 - nacc)) | ((1 << (8 - nacc)) - 1)) & 255
        out.append(byte)
        if byte == 0xFF:
            out.append(0)
    seg = lambda m, body: struct.pack(">HH", m, len(body) + 2) + body
    sof = struct.pack(">BHHB", precision, rows, width, comps) + b"".join(struct.pack(">BBB", i + 1, 0x11, 0) for i in range(comps))
    dht = bytes([0]) + bytes(bits) + bytes(order)
    sos = bytes([comps]) + b"".join(bytes([i + 1, 0]) for i in range(comps)) + bytes([1, 0, 0])
    return b"\xff\xd8" + seg(0xFFC4, dht) + seg(0xFFC3, sof) + seg(0xFFDA, sos) + bytes(out) + b"\xff\xd9"


# ---------------------------------------------------------------------------------------------
# Samples


def write(name, data):
    with open(os.path.join(OUT, name), "wb") as f:
        f.write(data)
    print(f"{name:24} {len(data):8} bytes")


def sample_uncompressed():
    W, H = 480, 320
    margin = 4
    RW, RH = W + 2 * margin, H + 2 * margin
    lin = scene(W, H, "DNG")
    cam = lin @ (CM_D65 @ SRGB_TO_XYZ).T  # camera response under D65
    cam_white = CM_D65 @ SRGB_TO_XYZ @ np.ones(3)
    neutral = cam_white / cam_white[1]
    black = np.array([[256, 260], [258, 254]])
    white = 15000
    k = 0.85 / cam_white.max()
    raw_active = mosaic(cam * k, "RGGB") * (white - 256)
    raw = np.full((RH, RW), 0.0)
    raw[margin : margin + H, margin : margin + W] = raw_active
    # black per 2×2 cell over the whole sensor (the pattern phase starts at the active area)
    bl = np.tile(black, (RH // 2 + 1, RW // 2 + 1))[:RH, :RW]
    raw = np.clip(np.round(raw + bl), 0, 65535).astype("<u2")
    raw[:margin, :] = 40  # masked border (not used)
    baseline = float(-np.log2(k * cam_white[1]))

    t = TiffWriter()
    rows_per_strip = 64
    strips, counts = [], []
    for y in range(0, RH, rows_per_strip):
        blob = raw[y : y + rows_per_strip].tobytes()
        strips.append(t.data(blob))
        counts.append(len(blob))
    raw_ifd = t.ifd(
        {
            254: (LONG, 0),
            256: (LONG, RW),
            257: (LONG, RH),
            258: (SHORT, 16),
            259: (SHORT, 1),
            262: (SHORT, 32803),
            273: (LONG, strips),
            277: (SHORT, 1),
            278: (LONG, rows_per_strip),
            279: (LONG, counts),
            284: (SHORT, 1),
            33421: (SHORT, [2, 2]),
            33422: (BYTE, [0, 1, 1, 2]),
            50710: (BYTE, [0, 1, 2]),
            50711: (SHORT, 1),
            50713: (SHORT, [2, 2]),
            50714: (RATIONAL, [float(v) for v in black.flatten()]),
            50717: (LONG, white),
            50719: (LONG, [8, 8]),
            50720: (LONG, [W - 16, H - 16]),
            50829: (LONG, [margin, margin, margin + H, margin + W]),
        }
    )
    preview = jpeg(test_card(320, 213, "DNG")[..., :3])
    prev_off = t.data(preview)
    date = "2026:01:15 10:30:00"
    exif = exif_ifd(t, date)
    gps = gps_ifd(t)
    entries = common_ifd0(t, date, 1, exif, gps, raw_ifd)
    entries.update(
        {
            254: (LONG, 1),
            256: (LONG, 320),
            257: (LONG, 213),
            258: (SHORT, [8, 8, 8]),
            259: (SHORT, 7),
            262: (SHORT, 6),
            273: (LONG, prev_off),
            277: (SHORT, 3),
            278: (LONG, 213),
            279: (LONG, len(preview)),
            50728: (RATIONAL, list(neutral)),
            50730: (SRATIONAL, [baseline]),
        }
    )
    ifd0 = t.ifd(entries)
    write("sample.dng", t.finish(ifd0))


def sample_ljpeg():
    W, H = 480, 320  # displayed size (after orientation 6)
    lin = scene(W, H, "LJ92")
    # stored turned a quarter to the left; Orientation 6 turns it back clockwise
    stored = np.rot90(lin, 1)
    SH, SW = stored.shape[:2]
    # a ForwardMatrix mapping white-balanced camera RGB to XYZ D50 (rows sum to the D50 white)
    fm = np.array([[0.62, 0.22, 0.12], [0.26, 0.80, -0.06], [0.02, -0.18, 0.98]])
    d50 = np.array([0.9642, 1.0, 0.8249])
    fm = fm * (d50 / fm.sum(1))[:, None]
    xyz_d50 = stored @ np.linalg.inv(XYZD50_TO_SRGB).T
    cam_wb = xyz_d50 @ np.linalg.inv(fm).T
    neutral = np.array([0.55, 1.0, 0.7])
    cam = cam_wb * neutral
    k = 0.8 / max(1e-9, cam.max())
    black = 256
    # LinearizationTable: 12-bit codes → linear 16-bit values (a square-law curve)
    codes = np.arange(4096)
    table = np.round(65535 * (codes / 4095.0) ** 2).astype(int)
    linear = black + mosaic(cam * k, "GRBG") * (65535 - black)
    code = np.searchsorted(table, np.clip(linear, 0, 65535)).clip(0, 4095)
    raw = code.astype(np.uint16)
    baseline = float(-np.log2(k))

    t = TiffWriter()
    tile = 256
    across, down = -(-SW // tile), -(-SH // tile)
    offs, counts = [], []
    for ty in range(down):
        for tx in range(across):
            blk = np.zeros((tile, tile), np.uint16)
            part = raw[ty * tile : (ty + 1) * tile, tx * tile : (tx + 1) * tile]
            blk[: part.shape[0], : part.shape[1]] = part
            # pad by repeating the last row/column pair (keeps the CFA phase)
            if part.shape[1] < tile:
                for x in range(part.shape[1], tile):
                    blk[:, x] = blk[:, x - 2]
            if part.shape[0] < tile:
                for y in range(part.shape[0], tile):
                    blk[y, :] = blk[y - 2, :]
            data = ljpeg_encode(blk.reshape(tile, tile), 2, 12)
            offs.append(t.data(data))
            counts.append(len(data))
    raw_ifd = t.ifd(
        {
            254: (LONG, 0),
            256: (LONG, SW),
            257: (LONG, SH),
            258: (SHORT, 12),
            259: (SHORT, 7),
            262: (SHORT, 32803),
            277: (SHORT, 1),
            284: (SHORT, 1),
            322: (SHORT, tile),
            323: (SHORT, tile),
            324: (LONG, offs),
            325: (LONG, counts),
            33421: (SHORT, [2, 2]),
            33422: (BYTE, [1, 0, 2, 1]),
            50710: (BYTE, [0, 1, 2]),
            50712: (SHORT, table.tolist()),
            50714: (SHORT, black),
            50717: (SHORT, 65535),
            50719: (SHORT, [2, 2]),
            50720: (SHORT, [SW - 4, SH - 4]),
            50964: (SRATIONAL, list(fm.flatten())),
            50965: (SRATIONAL, list(fm.flatten())),
        }
    )
    thumb = np.rot90(test_card(120, 80, "LJ92")[..., :3], 1).copy()
    th_off = t.data(thumb.tobytes())
    date = "2026:02:20 14:05:00"
    exif = exif_ifd(t, date)
    gps = gps_ifd(t)
    entries = common_ifd0(t, date, 6, exif, gps, raw_ifd)
    entries.update(
        {
            254: (LONG, 1),
            256: (LONG, thumb.shape[1]),
            257: (LONG, thumb.shape[0]),
            258: (SHORT, [8, 8, 8]),
            259: (SHORT, 1),
            262: (SHORT, 2),
            273: (LONG, th_off),
            277: (SHORT, 3),
            278: (LONG, thumb.shape[0]),
            279: (LONG, thumb.size),
            50728: (RATIONAL, list(neutral)),
            50730: (SRATIONAL, [baseline]),
        }
    )
    ifd0 = t.ifd(entries)
    write("sample-ljpeg.dng", t.finish(ifd0))


def broken():
    write("broken.dng", b"II*\0" + struct.pack("<I", 0x7FFFFF00) + bytes(200))


if __name__ == "__main__":
    sample_uncompressed()
    sample_ljpeg()
    broken()
