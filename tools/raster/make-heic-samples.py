"""Synthetic HEIC samples for the File Preview harness.

The pictures are the test card of tools/raster/testcard.py. Each picture is HEVC-encoded with
pillow-heif (libheif + x265; `pip install pillow-heif`), then this script takes the coded
bitstreams and their configuration (hvcC) out of the encoder's file and assembles its own HEIF
containers, so the samples exercise what real phone pictures use:

  samples/sample.heic       primary 640×480 with an alpha plane, stored turned and shown upright
                            through an `irot` property, a 160×120 thumbnail, a second top-level image,
                            a depth map (auxiliary image) and an EXIF block (camera "Demo", GPS)
  samples/sample-grid.heic  a 2×2 grid of 256×256 HEVC tiles cropped to 480×400 (how cameras store
                            large pictures), with an nclx colour box
  samples/broken.heic       an ftyp box followed by garbage (no item table)

Run: python tools/raster/make-heic-samples.py   (needs numpy, Pillow and pillow-heif)
"""
import io
import os
import struct

import numpy as np
from PIL import Image, ImageDraw

import pillow_heif
from testcard import font, test_card

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "samples")

# ---------------------------------------------------------------------------------------------
# Reading the encoder's output


def boxes(b, start, end):
    p = start
    while p + 8 <= end:
        size, typ = struct.unpack(">I4s", b[p : p + 8])
        hdr = 8
        if size == 1:
            size = struct.unpack(">Q", b[p + 8 : p + 16])[0]
            hdr = 16
        elif size == 0:
            size = end - p
        yield typ.decode("latin1"), p, p + hdr, p + size
        p += size


def coded_items(heif):
    """{item id: {'type', 'data', 'props': {type: box bytes}, 'refs'}} and the primary id."""
    b = heif
    meta = next((s, e) for t, _, s, e in boxes(b, 0, len(b)) if t == "meta")
    mb = {t: (st, s, e) for t, st, s, e in boxes(b, meta[0] + 4, meta[1])}
    pitm = mb["pitm"][1]
    primary = struct.unpack(">H", b[pitm + 4 : pitm + 6])[0] if b[pitm] == 0 else struct.unpack(">I", b[pitm + 4 : pitm + 8])[0]
    items = {}
    _, s, e = mb["iinf"]
    skip = 6 if b[s] == 0 else 8
    for t, _, bs, be in boxes(b, s + skip, e):
        ver = b[bs]
        iid = struct.unpack(">H", b[bs + 4 : bs + 6])[0] if ver == 2 else struct.unpack(">I", b[bs + 4 : bs + 8])[0]
        q = bs + (8 if ver == 2 else 10)
        items[iid] = {"type": b[q : q + 4].decode("latin1"), "props": {}, "refs": [], "data": b""}
    _, s, e = mb["iloc"]
    ver = b[s]
    off_size, len_size, base_size = b[s + 4] >> 4, b[s + 4] & 15, b[s + 5] >> 4
    idx_size = b[s + 5] & 15 if ver in (1, 2) else 0
    p = s + 6
    count = struct.unpack(">H", b[p : p + 2])[0]
    p += 2
    rd = lambda q, n: int.from_bytes(b[q : q + n], "big") if n else 0
    for _ in range(count):
        iid = rd(p, 2)
        p += 2
        if ver in (1, 2):
            p += 2
        p += 2
        base = rd(p, base_size)
        p += base_size
        n = rd(p, 2)
        p += 2
        data = b""
        for _ in range(n):
            p += idx_size
            off = rd(p, off_size)
            p += off_size
            ln = rd(p, len_size)
            p += len_size
            data += b[base + off : base + off + ln]
        if iid in items:
            items[iid]["data"] = data
    _, s, e = mb["iprp"]
    ipco = next((cs, ce) for t, _, cs, ce in boxes(b, s, e) if t == "ipco")
    props = [(t, b[st:ce]) for t, st, cs, ce in boxes(b, ipco[0], ipco[1])]
    for t, _, ms, me in boxes(b, s, e):
        if t != "ipma":
            continue
        ver, flags = b[ms], int.from_bytes(b[ms + 1 : ms + 4], "big")
        p = ms + 4
        n = struct.unpack(">I", b[p : p + 4])[0]
        p += 4
        for _ in range(n):
            iid = rd(p, 2 if ver < 1 else 4)
            p += 2 if ver < 1 else 4
            m = b[p]
            p += 1
            for _ in range(m):
                if flags & 1:
                    v = rd(p, 2)
                    p += 2
                    idx = v & 0x7FFF
                else:
                    v = b[p]
                    p += 1
                    idx = v & 0x7F
                if idx and iid in items:
                    pt, pb = props[idx - 1]
                    items[iid]["props"][pt] = pb
    if "iref" in mb:
        _, s, e = mb["iref"]
        for t, _, rs, re_ in boxes(b, s + 4, e):
            frm = rd(rs, 2)
            n = rd(rs + 2, 2)
            to = [rd(rs + 4 + 2 * k, 2) for k in range(n)]
            if frm in items:
                items[frm]["refs"].append((t, to))
    return items, primary


def encode(img, quality=70, **kw):
    """HEVC-encodes a PIL image; returns (primary coded item, its alpha item or None)."""
    bio = io.BytesIO()
    pillow_heif.from_pillow(img).save(bio, quality=quality, **kw)
    items, primary = coded_items(bio.getvalue())
    alpha = next((it for it in items.values() if any(t == "auxl" and primary in to for t, to in it["refs"])), None)
    return items[primary], alpha


# ---------------------------------------------------------------------------------------------
# Writing HEIF


def box(t, *parts):
    body = b"".join(parts)
    return struct.pack(">I4s", 8 + len(body), t.encode("latin1")) + body


def full(t, version, flags, *parts):
    return box(t, bytes([version]) + flags.to_bytes(3, "big"), *parts)


def heif(items, primary, refs, brand="heic"):
    """items: list of dicts {id, type, data, props: [box bytes], name='', hidden=False}."""
    props = []
    assoc = {}
    for it in items:
        idx = []
        for pb in it["props"]:
            if pb not in props:
                props.append(pb)
            essential = pb[4:8] in (b"hvcC", b"irot", b"imir", b"av1C")
            idx.append((props.index(pb) + 1) | (0x80 if essential else 0))
        assoc[it["id"]] = idx
    ipco = box("ipco", *props)
    ipma = full("ipma", 0, 0, struct.pack(">I", len(items)), *[struct.pack(">HB", it["id"], len(assoc[it["id"]])) + bytes(assoc[it["id"]]) for it in items])
    infes = [full("infe", 2, 1 if it.get("hidden") else 0, struct.pack(">HH4s", it["id"], 0, it["type"].encode("latin1")), it.get("name", "").encode() + b"\0") for it in items]
    iinf = full("iinf", 0, 0, struct.pack(">H", len(items)), *infes)
    iref = full("iref", 0, 0, *[box(t, struct.pack(">HH", frm, len(to)) + b"".join(struct.pack(">H", x) for x in to)) for t, frm, to in refs]) if refs else b""
    hdlr = full("hdlr", 0, 0, b"\0\0\0\0pict" + b"\0" * 12 + b"\0")
    pitm = full("pitm", 0, 0, struct.pack(">H", primary))
    ftyp = box("ftyp", brand.encode() + b"\0\0\0\0" + b"mif1" + brand.encode() + b"miaf")

    def iloc(base):
        entries = []
        off = base
        for it in items:
            entries.append(struct.pack(">HHHII", it["id"], 0, 1, off, len(it["data"])))
            off += len(it["data"])
        return full("iloc", 0, 0, bytes([0x44, 0x00]), struct.pack(">H", len(items)), *entries)

    meta_len = len(full("meta", 0, 0, hdlr, pitm, iloc(0), iinf, iref, box("iprp", ipco, ipma)))
    data_start = len(ftyp) + meta_len + 8
    meta = full("meta", 0, 0, hdlr, pitm, iloc(data_start), iinf, iref, box("iprp", ipco, ipma))
    mdat = box("mdat", b"".join(it["data"] for it in items))
    return ftyp + meta + mdat


def ispe(w, h):
    return full("ispe", 0, 0, struct.pack(">II", w, h))


def irot(quarter_turns_ccw):
    return box("irot", bytes([quarter_turns_ccw & 3]))


def nclx(primaries=1, transfer=13, matrix=6, full_range=True):
    return box("colr", b"nclx" + struct.pack(">HHHB", primaries, transfer, matrix, 0x80 if full_range else 0))


def colr(coded):
    """The encoder's colour box (it matches the bitstream's range and matrix), else sRGB nclx."""
    return coded["props"].get("colr", nclx())


def pixi(n=3, bits=8):
    return full("pixi", 0, 0, bytes([n] + [bits] * n))


def aux_alpha():
    return full("auxC", 0, 0, b"urn:mpeg:hevc:2015:auxid:1\0")


def aux_depth():
    return full("auxC", 0, 0, b"urn:mpeg:hevc:2015:auxid:2\0")


def exif_item():
    """An EXIF block: 4-byte offset (0), then a little TIFF with IFD0, EXIF and GPS directories."""
    entries0, exif, gps = [], [], []

    def ascii(tag, s):
        return (tag, 2, s.encode() + b"\0")

    def short(tag, v):
        return (tag, 3, struct.pack("<H", v))

    def rational(tag, *vals):
        return (tag, 5, b"".join(struct.pack("<II", int(round(v * 10000)), 10000) for v in vals))

    entries0 = [ascii(271, "Demo"), ascii(272, "Demo Phone"), short(274, 1), ascii(305, "File Preview sample generator"), ascii(306, "2026:03:10 09:00:00")]
    exif = [rational(33434, 1 / 250), rational(33437, 1.8), short(34855, 100), ascii(36867, "2026:03:10 09:00:00"), rational(37386, 4.2), short(41989, 26), ascii(42036, "Demo back camera 4.2mm f/1.8")]
    gps = [ascii(1, "N"), rational(2, 48, 51, 30.24), ascii(3, "E"), rational(4, 2, 17, 40.2), (5, 1, b"\0"), rational(6, 35.0)]

    def ifd(entries, start, links=()):
        entries = sorted(entries + list(links))
        n = len(entries)
        head = struct.pack("<H", n)
        extra = b""
        ext_at = start + 2 + 12 * n + 4
        for tag, typ, raw in entries:
            size = {2: 1, 3: 2, 4: 4, 5: 8, 1: 1}[typ]
            count = len(raw) // size
            if len(raw) <= 4:
                head += struct.pack("<HHI", tag, typ, count) + raw.ljust(4, b"\0")
            else:
                head += struct.pack("<HHII", tag, typ, count, ext_at + len(extra))
                extra += raw + (b"\0" if len(raw) % 2 else b"")
        return head + b"\0\0\0\0" + extra

    # layout: header (8) | IFD0 | EXIF | GPS
    tmp0 = ifd(entries0, 8, [(34665, 4, b"\0" * 4), (34853, 4, b"\0" * 4)])
    ex_at = 8 + len(tmp0)
    ex = ifd(exif, ex_at)
    gps_at = ex_at + len(ex)
    g = ifd(gps, gps_at)
    d0 = ifd(entries0, 8, [(34665, 4, struct.pack("<I", ex_at)), (34853, 4, struct.pack("<I", gps_at))])
    tiff = b"II*\0" + struct.pack("<I", 8) + d0 + ex + g
    return struct.pack(">I", 0) + tiff


def write(name, data):
    with open(os.path.join(OUT, name), "wb") as f:
        f.write(data)
    print(f"{name:24} {len(data):8} bytes")


def sample_main():
    w, h = 640, 480
    card = Image.fromarray(test_card(w, h, "HEIC"))
    # transparent rounded corner region: alpha 0 in a circle at the bottom-left
    alpha = Image.new("L", (w, h), 255)
    ImageDraw.Draw(alpha).ellipse([-90, h - 110, 90, h + 70], fill=0)
    card.putalpha(alpha)
    # stored turned a quarter clockwise; irot = 1 (90° counter-clockwise) shows it upright
    stored = card.rotate(-90, expand=True)
    main, main_alpha = encode(stored, quality=70)
    thumb_img = card.convert("RGB").resize((160, 120), Image.LANCZOS).rotate(-90, expand=True)
    thumb, _ = encode(thumb_img, quality=60)
    second, _ = encode(Image.fromarray(test_card(320, 240, "IMAGE 2")).convert("RGB"), quality=60)
    depth_img = Image.fromarray(np.tile(np.linspace(40, 230, 120).astype(np.uint8)[:, None], (1, 160)), "L").rotate(-90, expand=True)
    ImageDraw.Draw(depth_img).ellipse([30, 50, 90, 110], fill=250)
    depth, _ = encode(depth_img, quality=60)
    ex = exif_item()
    sw, sh = stored.size
    items = [
        {"id": 1, "type": "hvc1", "data": main["data"], "props": [main["props"]["hvcC"], ispe(sw, sh), colr(main), pixi(), irot(1)]},
        {"id": 2, "type": "hvc1", "data": main_alpha["data"], "props": [main_alpha["props"]["hvcC"], ispe(sw, sh), pixi(1), aux_alpha(), irot(1)], "hidden": True},
        {"id": 3, "type": "hvc1", "data": thumb["data"], "props": [thumb["props"]["hvcC"], ispe(120, 160), colr(thumb), pixi(), irot(1)]},
        {"id": 4, "type": "hvc1", "data": second["data"], "props": [second["props"]["hvcC"], ispe(320, 240), colr(second), pixi()]},
        {"id": 5, "type": "hvc1", "data": depth["data"], "props": [depth["props"]["hvcC"], ispe(120, 160), pixi(1), aux_depth(), irot(1)], "hidden": True},
        {"id": 6, "type": "Exif", "data": ex, "props": [], "hidden": True},
    ]
    refs = [("auxl", 2, [1]), ("thmb", 3, [1]), ("auxl", 5, [1]), ("cdsc", 6, [1])]
    write("sample.heic", heif(items, 1, refs))


def sample_grid():
    W, H = 480, 400
    tile = 256
    card = Image.fromarray(test_card(W, H, "GRID")).convert("RGB")
    canvas = Image.new("RGB", (2 * tile, 2 * tile), (0, 0, 0))
    canvas.paste(card, (0, 0))
    items = []
    ids = []
    for r in range(2):
        for c in range(2):
            t, _ = encode(canvas.crop((c * tile, r * tile, (c + 1) * tile, (r + 1) * tile)), quality=70)
            iid = 2 + r * 2 + c
            ids.append(iid)
            items.append({"id": iid, "type": "hvc1", "data": t["data"], "props": [t["props"]["hvcC"], ispe(tile, tile), colr(t), pixi()], "hidden": True})
    grid = bytes([0, 0, 1, 1]) + struct.pack(">HH", W, H)
    items.insert(0, {"id": 1, "type": "grid", "data": grid, "props": [ispe(W, H), nclx(), pixi()]})
    write("sample-grid.heic", heif(items, 1, [("dimg", 1, ids)]))


def broken():
    ftyp = box("ftyp", b"heic\0\0\0\0mif1heic")
    write("broken.heic", ftyp + bytes(range(256)) * 3)


if __name__ == "__main__":
    sample_main()
    sample_grid()
    broken()
