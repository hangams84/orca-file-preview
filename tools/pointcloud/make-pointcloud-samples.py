"""Writes the point-cloud, voxel and NumPy spatial-data samples into samples/ (top level, so the browser
harness opens each one). Everything is synthetic and generated here from fixed seeds: a made-up terrain
with a few box "buildings" and cone "trees", a small voxel robot, a depth map of an imaginary room.
No real scans, places or names.

  python -m pip install numpy laspy lazrs      # tested with numpy 2.5.5, laspy 2.7.0, lazrs 0.9.0 (MIT)
  python tools/pointcloud/make-pointcloud-samples.py

sample.laz is sample.las compressed by laspy with the lazrs backend (laz-perf, which the preview uses to
read LAZ, only decodes). Damaged copies (broken.*) must end in a friendly error in the preview.
"""

import io
import struct
import zipfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "samples"

# ---------------------------------------------------------------------------------------------------
# The synthetic site: terrain, buildings, trees, a pond. Local coordinates in metres.

SITE = 120.0  # metres along x and y
BUILDINGS = [  # x0, y0, x1, y1, height
    (18, 20, 42, 38, 9.0),
    (60, 70, 78, 96, 14.0),
    (85, 18, 105, 34, 6.5),
]
TREES = [(30, 75, 7.5, 3.2), (40, 90, 9.0, 3.8), (70, 40, 6.0, 2.8), (100, 60, 8.0, 3.4), (12, 100, 10.0, 4.0), (52, 52, 7.0, 3.0)]
POND = (95, 95, 11.0)  # cx, cy, radius


def ground(x, y):
    return 12.0 + 2.5 * np.sin(x / 19.0) + 1.8 * np.cos(y / 23.0) + 0.6 * np.sin((x + y) / 7.0)


def in_building(x, y):
    for b in BUILDINGS:
        if b[0] <= x <= b[2] and b[1] <= y <= b[3]:
            return b
    return None


def site_points(n, rng):
    """Returns columns x y z intensity return_number number_of_returns classification r g b gps_time."""
    rows = []
    t0 = 302_400.0  # GPS week seconds (synthetic)
    for i in range(n):
        x, y = rng.uniform(0, SITE, 2)
        gz = ground(x, y)
        t = t0 + i * 0.0005
        b = in_building(x, y)
        dx, dy = x - POND[0], y - POND[1]
        if b is not None:
            # roof (flat with a small ridge), class 6
            ridge = 0.8 * (1 - abs((y - b[1]) / (b[3] - b[1]) * 2 - 1))
            z = ground((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) + b[4] + ridge
            shade = 150 + int(40 * ridge)
            rows.append((x, y, z, rng.normal(900, 60), 1, 1, 6, shade + 30, shade - 20, shade - 30, t))
            continue
        tree = None
        for tr in TREES:
            if (x - tr[0]) ** 2 + (y - tr[1]) ** 2 < tr[3] ** 2:
                tree = tr
                break
        if tree is not None and rng.random() < 0.85:
            # crown (cone): first return on vegetation, last return on the ground below
            d = np.hypot(x - tree[0], y - tree[1]) / tree[3]
            top = ground(tree[0], tree[1]) + tree[2]
            z = top - d * tree[2] * 0.7 + rng.normal(0, 0.25)
            cls = 5 if z - gz > 5 else 4 if z - gz > 2 else 3
            g = 110 + int(rng.integers(0, 50))
            rows.append((x, y, z, rng.normal(220, 40), 1, 2, cls, 40, g, 35, t))
            rows.append((x, y, gz + rng.normal(0, 0.03), rng.normal(120, 30), 2, 2, 2, 95, 80, 60, t + 0.00001))
            continue
        if dx * dx + dy * dy < POND[2] ** 2:
            rows.append((x, y, ground(POND[0], POND[1]) - 0.4, rng.normal(40, 10), 1, 1, 9, 40, 80, 140, t))
            continue
        if rng.random() < 0.004:
            rows.append((x, y, gz + rng.uniform(25, 40), rng.normal(15, 5), 1, 1, 7, 200, 200, 200, t))  # noise (birds)
            continue
        g = 120 + int(30 * np.sin(x / 9.0) + 20 * np.cos(y / 11.0))
        rows.append((x, y, gz + rng.normal(0, 0.03), rng.normal(380, 50), 1, 1, 2, g - 20, g, g - 50, t))
    # building walls (sparse, class 6)
    for b in BUILDINGS:
        for _ in range(140):
            side = rng.integers(0, 4)
            u = rng.random()
            x = b[0] + (b[2] - b[0]) * u if side < 2 else (b[0] if side == 2 else b[2])
            y = (b[1] if side == 0 else b[3]) if side < 2 else b[1] + (b[3] - b[1]) * u
            base = ground(x, y)
            z = base + rng.random() * (ground((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) + b[4] - base)
            rows.append((x, y, z, rng.normal(600, 50), 1, 1, 6, 170, 160, 150, t0 + 10))
    a = np.array(rows, dtype=np.float64)
    a[:, 3] = np.clip(a[:, 3], 0, 65535)
    a[:, 7:10] = np.clip(a[:, 7:10], 0, 255)
    return a


# ---------------------------------------------------------------------------------------------------
# LAS / LAZ

GEOKEYS_CITATION = b"Synthetic site grid (local, metres)|\x00"


def write_las(path, a, laz=False):
    import laspy

    header = laspy.LasHeader(point_format=3, version="1.2")
    header.offsets = np.array([1000.0, 2000.0, 0.0])  # local site grid origin (synthetic)
    header.scales = np.array([0.001, 0.001, 0.001])
    header.system_identifier = "File Preview sample"
    header.generating_software = "make-pointcloud-samples"
    import datetime

    header.creation_date = datetime.date(2024, 1, 2)
    # GeoTIFF keys: a user-defined projected CRS in metres, described by its citation
    keys = [1, 1, 0, 4, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 32767, 3076, 0, 1, 9001]
    # GTCitationGeoKey (1026) in GeoAsciiParams
    keys[3] = 5
    keys += [1026, 34737, len(GEOKEYS_CITATION) - 1, 0]
    header.vlrs.append(laspy.VLR(user_id="LASF_Projection", record_id=34735, description="GeoKeyDirectoryTag", record_data=struct.pack(f"<{len(keys)}H", *keys)))
    header.vlrs.append(laspy.VLR(user_id="LASF_Projection", record_id=34737, description="GeoAsciiParamsTag", record_data=GEOKEYS_CITATION))
    header.vlrs.append(laspy.VLR(user_id="LASF_Spec", record_id=3, description="Text area description", record_data=b"Synthetic terrain with three buildings, six trees and a pond.\x00"))
    las = laspy.LasData(header)
    las.x = a[:, 0] + 1000.0
    las.y = a[:, 1] + 2000.0
    las.z = a[:, 2]
    las.intensity = a[:, 3].astype(np.uint16)
    las.return_number = a[:, 4].astype(np.uint8)
    las.number_of_returns = a[:, 5].astype(np.uint8)
    las.classification = a[:, 6].astype(np.uint8)
    # 16-bit colour, as the specification asks (8-bit values scaled up)
    las.red = (a[:, 7] * 257).astype(np.uint16)
    las.green = (a[:, 8] * 257).astype(np.uint16)
    las.blue = (a[:, 9] * 257).astype(np.uint16)
    las.gps_time = a[:, 10]
    las.scan_angle_rank = np.clip((a[:, 0] - SITE / 2) / 4, -20, 20).astype(np.int8)
    las.point_source_id = np.full(len(a), 7, dtype=np.uint16)
    if laz:
        las.write(str(path), laz_backend=laspy.LazBackend.Lazrs)
    else:
        las.write(str(path))


def write_las14(path, a):
    """LAS 1.4 point format 7 (RGB), an OGC WKT CRS and an extra-bytes field (height above ground)."""
    import laspy

    header = laspy.LasHeader(point_format=7, version="1.4")
    header.offsets = np.array([0.0, 0.0, 0.0])
    header.scales = np.array([0.01, 0.01, 0.01])
    header.system_identifier = "File Preview sample"
    header.generating_software = "make-pointcloud-samples"
    import datetime

    header.creation_date = datetime.date(2024, 1, 2)
    header.add_extra_dim(laspy.ExtraBytesParams(name="height_above_ground", type=np.uint16, scales=np.array([0.01]), offsets=np.array([0.0]), description="metres above the terrain"))
    wkt = 'LOCAL_CS["Synthetic site grid",LOCAL_DATUM["Arbitrary",0],UNIT["metre",1],AXIS["Easting",EAST],AXIS["Northing",NORTH]]'
    header.vlrs.append(laspy.VLR(user_id="LASF_Projection", record_id=2112, description="OGC WKT", record_data=wkt.encode() + b"\x00"))
    header.global_encoding.wkt = True
    las = laspy.LasData(header)
    las.x, las.y, las.z = a[:, 0], a[:, 1], a[:, 2]
    las.intensity = a[:, 3].astype(np.uint16)
    las.return_number = a[:, 4].astype(np.uint8)
    las.number_of_returns = a[:, 5].astype(np.uint8)
    las.classification = a[:, 6].astype(np.uint8)
    las.red = (a[:, 7] * 257).astype(np.uint16)
    las.green = (a[:, 8] * 257).astype(np.uint16)
    las.blue = (a[:, 9] * 257).astype(np.uint16)
    las.gps_time = a[:, 10]
    las.height_above_ground = np.clip(a[:, 2] - ground(a[:, 0], a[:, 1]), 0, None)
    las.write(str(path))


# ---------------------------------------------------------------------------------------------------
# PCD


def pack_rgb(r, g, b):
    u = (r.astype(np.uint32) << 16) | (g.astype(np.uint32) << 8) | b.astype(np.uint32)
    return u.view(np.float32)


def pcd_header(fields, sizes, types, counts, width, height, data, viewpoint="0 0 0 1 0 0 0"):
    n = width * height
    return (
        "# .PCD v0.7 - Point Cloud Data file format\n"
        f"VERSION 0.7\nFIELDS {' '.join(fields)}\nSIZE {' '.join(map(str, sizes))}\nTYPE {' '.join(types)}\n"
        f"COUNT {' '.join(map(str, counts))}\nWIDTH {width}\nHEIGHT {height}\nVIEWPOINT {viewpoint}\nPOINTS {n}\nDATA {data}\n"
    ).encode()


def write_pcd_ascii(path, a):
    rgb = pack_rgb(a[:, 7].astype(int), a[:, 8].astype(int), a[:, 9].astype(int))
    lines = [pcd_header(["x", "y", "z", "rgb", "intensity"], [4, 4, 4, 4, 4], ["F", "F", "F", "F", "F"], [1] * 5, len(a), 1, "ascii")]
    body = []
    for p, c in zip(a, rgb):
        # PCL writes the packed colour as a float with enough digits to round-trip
        body.append(f"{p[0]:.3f} {p[1]:.3f} {p[2]:.3f} {np.format_float_scientific(c, unique=True)} {p[3]:.0f}\n")
    path.write_bytes(lines[0] + "".join(body).encode())


def organized_view(rng):
    """A 128 x 96 organized cloud as a depth camera would see the scene: rows/columns of the image,
    NaN where nothing was measured (sky, beyond range)."""
    w, h = 128, 96
    fx = fy = 90.0
    pts = np.full((h, w, 3), np.nan, dtype=np.float32)
    col = np.zeros((h, w, 3), dtype=np.uint8)
    for v in range(h):
        for u in range(w):
            dx = (u - w / 2) / fx
            dy = (v - h / 2) / fy
            # a floor 1.4 m below the camera, a back wall at 6 m, a box on the floor
            t_floor = 1.4 / dy if dy > 0 else np.inf
            t_wall = 6.0
            t = min(t_floor, t_wall)
            hit = "floor" if t_floor < t_wall else "wall"
            # box: x in [-0.6, 0.4], y in [0.6, 1.4] (down), z in [2.5, 3.3]
            tz = 2.5
            bx, by = dx * tz, dy * tz
            if -0.6 <= bx <= 0.4 and 0.6 <= by <= 1.4 and tz < t:
                t, hit = tz, "box"
            if (u - 20) ** 2 + (v - 15) ** 2 < 60 or rng.random() < 0.01:
                continue  # dropouts (a reflective patch and random noise)
            x, y, z = dx * t, dy * t, t
            pts[v, u] = (x, y, z)
            col[v, u] = {"floor": (150, 130, 100), "wall": (200, 205, 215), "box": (200, 70, 40)}[hit]
            if hit == "floor" and (int(x * 2) + int(z * 2)) % 2 == 0:
                col[v, u] = (120, 105, 80)
    return pts.reshape(-1, 3), col.reshape(-1, 3), w, h


def write_pcd_binary(path, rng):
    xyz, col, w, h = organized_view(rng)
    rgb = pack_rgb(col[:, 0], col[:, 1], col[:, 2])
    rec = np.zeros(len(xyz), dtype=[("x", "<f4"), ("y", "<f4"), ("z", "<f4"), ("rgb", "<f4")])
    rec["x"], rec["y"], rec["z"], rec["rgb"] = xyz[:, 0], xyz[:, 1], xyz[:, 2], rgb
    head = pcd_header(["x", "y", "z", "rgb"], [4, 4, 4, 4], ["F", "F", "F", "F"], [1] * 4, w, h, "binary", "0 0 0 1 0 0 0")
    path.write_bytes(head + rec.tobytes())


def lzf_compress(data: bytes) -> bytes:
    """A small LZF compressor (format of liblzf, which PCL uses for binary_compressed)."""
    out = bytearray()
    lit = bytearray()
    table = {}
    i = 0
    n = len(data)

    def flush():
        nonlocal lit
        while lit:
            chunk = lit[:32]
            out.append(len(chunk) - 1)
            out.extend(chunk)
            lit = lit[32:]

    while i < n:
        if i + 2 < n:
            key = data[i : i + 3]
            ref = table.get(key)
            table[key] = i
            if ref is not None and i - ref - 1 < 8192:
                length = 3
                maxlen = min(264, n - i)
                while length < maxlen and data[ref + length] == data[i + length]:
                    length += 1
                flush()
                off = i - ref - 1
                ln = length - 2
                if ln < 7:
                    out.append((ln << 5) | (off >> 8))
                else:
                    out.append((7 << 5) | (off >> 8))
                    out.append(ln - 7)
                out.append(off & 0xFF)
                for k in range(i + 1, min(i + length, n - 2)):
                    table[data[k : k + 3]] = k
                i += length
                continue
        lit.append(data[i])
        i += 1
    flush()
    return bytes(out)


def lzf_decompress(data: bytes, size: int) -> bytes:
    out = bytearray()
    i = 0
    while i < len(data):
        c = data[i]
        i += 1
        if c < 32:
            out += data[i : i + c + 1]
            i += c + 1
        else:
            ln = c >> 5
            if ln == 7:
                ln += data[i]
                i += 1
            ref = len(out) - ((c & 0x1F) << 8) - 1 - data[i]
            i += 1
            for k in range(ln + 2):
                out.append(out[ref + k])
    assert len(out) == size
    return bytes(out)


def write_pcd_compressed(path, a):
    # every second terrain point with normals from the terrain slope, a label and an intensity
    a = a[::2]
    n = len(a)
    gx = (ground(a[:, 0] + 0.5, a[:, 1]) - ground(a[:, 0] - 0.5, a[:, 1]))
    gy = (ground(a[:, 0], a[:, 1] + 0.5) - ground(a[:, 0], a[:, 1] - 0.5))
    nrm = np.stack([-gx, -gy, np.ones(n)], 1)
    nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
    cols = {
        "x": a[:, 0].astype("<f4"),
        "y": a[:, 1].astype("<f4"),
        "z": a[:, 2].astype("<f4"),
        "intensity": a[:, 3].astype("<f4"),
        "normal_x": nrm[:, 0].astype("<f4"),
        "normal_y": nrm[:, 1].astype("<f4"),
        "normal_z": nrm[:, 2].astype("<f4"),
        "label": a[:, 6].astype("<u4"),
    }
    raw = b"".join(c.tobytes() for c in cols.values())
    comp = lzf_compress(raw)
    assert lzf_decompress(comp, len(raw)) == raw
    head = pcd_header(list(cols), [4] * 8, ["F"] * 7 + ["U"], [1] * 8, n, 1, "binary_compressed")
    path.write_bytes(head + struct.pack("<II", len(comp), len(raw)) + comp)


# ---------------------------------------------------------------------------------------------------
# PLY (points only): a spiral galaxy-like toy shape with colour and a scalar


def write_ply_points(path, rng):
    n = 6000
    arm = rng.integers(0, 3, n)
    r = rng.gamma(2.0, 1.6, n)
    theta = r * 0.9 + arm * (2 * np.pi / 3) + rng.normal(0, 0.18, n)
    x = r * np.cos(theta)
    y = r * np.sin(theta)
    z = rng.normal(0, 0.25, n) * np.exp(-r / 4)
    heat = np.clip(1 - r / 9, 0, 1)
    red = (255 * np.clip(0.4 + heat, 0, 1)).astype(np.uint8)
    green = (255 * np.clip(0.3 + 0.6 * heat, 0, 1)).astype(np.uint8)
    blue = (255 * np.clip(1 - 0.6 * heat, 0, 1)).astype(np.uint8)
    rec = np.zeros(n, dtype=[("x", "<f4"), ("y", "<f4"), ("z", "<f4"), ("red", "u1"), ("green", "u1"), ("blue", "u1"), ("intensity", "<f4")])
    rec["x"], rec["y"], rec["z"], rec["red"], rec["green"], rec["blue"], rec["intensity"] = x, y, z, red, green, blue, heat * 100
    head = (
        "ply\nformat binary_little_endian 1.0\ncomment synthetic point cloud (File Preview sample)\n"
        f"element vertex {n}\nproperty float x\nproperty float y\nproperty float z\n"
        "property uchar red\nproperty uchar green\nproperty uchar blue\nproperty float intensity\nend_header\n"
    ).encode()
    path.write_bytes(head + rec.tobytes())


# ---------------------------------------------------------------------------------------------------
# MagicaVoxel .vox: a little robot and a crate, in a scene graph (nTRN/nGRP/nSHP), with a palette,
# materials and layers


def vox_string(s):
    b = s.encode()
    return struct.pack("<i", len(b)) + b


def vox_dict(d):
    return struct.pack("<i", len(d)) + b"".join(vox_string(k) + vox_string(v) for k, v in d.items())


def chunk(cid, content=b"", children=b""):
    return cid.encode() + struct.pack("<ii", len(content), len(children)) + content + children


def robot_voxels():
    """Voxel robot, 16 x 12 x 24 (x, y, z up). Colour indices refer to the palette below."""
    v = {}

    def box(x0, y0, z0, x1, y1, z1, c):
        for x in range(x0, x1):
            for y in range(y0, y1):
                for z in range(z0, z1):
                    v[(x, y, z)] = c

    box(4, 3, 0, 7, 9, 2, 5)  # left foot
    box(9, 3, 0, 12, 9, 2, 5)
    box(5, 4, 2, 7, 8, 8, 3)  # legs
    box(9, 4, 2, 11, 8, 8, 3)
    box(3, 2, 8, 13, 10, 16, 1)  # body
    box(6, 1, 10, 10, 2, 14, 4)  # chest panel
    box(1, 4, 9, 3, 8, 15, 3)  # arms
    box(13, 4, 9, 15, 8, 15, 3)
    box(1, 4, 7, 3, 8, 9, 5)  # hands
    box(13, 4, 7, 15, 8, 9, 5)
    box(5, 3, 16, 11, 9, 21, 2)  # head
    box(6, 2, 18, 8, 3, 20, 6)  # eyes
    box(9, 2, 18, 11, 3, 20, 6)
    box(7, 2, 17, 10, 3, 18, 4)  # mouth
    box(8, 5, 21, 9, 6, 23, 3)  # antenna
    box(7, 4, 23, 10, 7, 24, 6)
    return v, (16, 12, 24)


def crate_voxels():
    v = {}
    n = 8
    for x in range(n):
        for y in range(n):
            for z in range(n):
                edge = sum(c in (0, n - 1) for c in (x, y, z)) >= 2
                v[(x, y, z)] = 8 if edge else 7
    return v, (n, n, n)


def xyzi(v, size):
    body = struct.pack("<i", len(v)) + b"".join(struct.pack("<BBBB", x, y, z, c) for (x, y, z), c in sorted(v.items()))
    return chunk("SIZE", struct.pack("<iii", *size)) + chunk("XYZI", body)


def write_vox(path):
    palette = [(0, 0, 0, 0)] * 256
    colours = {
        1: (230, 232, 236, 255),  # body (light grey)
        2: (205, 210, 220, 255),  # head
        3: (90, 96, 110, 255),  # limbs (dark grey)
        4: (40, 150, 220, 255),  # panel (blue)
        5: (60, 60, 66, 255),  # feet and hands
        6: (255, 190, 40, 255),  # eyes (amber, emissive)
        7: (176, 122, 66, 255),  # crate wood
        8: (120, 78, 38, 255),  # crate edges
    }
    for i in range(1, 256):
        # a gentle gradient for unused entries, so the palette strip is not empty
        palette[i] = colours.get(i, (int(40 + i * 0.8) % 256, int(80 + i * 0.5) % 256, int(120 + i * 0.3) % 256, 255))
    robot, rsize = robot_voxels()
    crate, csize = crate_voxels()
    models = xyzi(robot, rsize) + xyzi(crate, csize)
    # scene graph: 0 nTRN → 1 nGRP → (2 nTRN → 3 nSHP model 0) and (4 nTRN → 5 nSHP model 1)
    rot90 = (1 << 0) | (0 << 2) | (1 << 4)  # 90 degrees about z: row 0 = (0, -1, 0), row 1 = (1, 0, 0)
    scene = (
        chunk("nTRN", struct.pack("<i", 0) + vox_dict({}) + struct.pack("<iiii", 1, -1, -1, 1) + vox_dict({}))
        + chunk("nGRP", struct.pack("<i", 1) + vox_dict({}) + struct.pack("<iii", 2, 2, 4))
        + chunk("nTRN", struct.pack("<i", 2) + vox_dict({"_name": "robot"}) + struct.pack("<iiii", 3, -1, 0, 1) + vox_dict({"_t": "0 0 12"}))
        + chunk("nSHP", struct.pack("<i", 3) + vox_dict({}) + struct.pack("<ii", 1, 0) + vox_dict({}))
        + chunk("nTRN", struct.pack("<i", 4) + vox_dict({"_name": "crate"}) + struct.pack("<iiii", 5, -1, 1, 1) + vox_dict({"_t": "14 2 4", "_r": str(rot90)}))
        + chunk("nSHP", struct.pack("<i", 5) + vox_dict({}) + struct.pack("<ii", 1, 1) + vox_dict({}))
    )
    layers = chunk("LAYR", struct.pack("<i", 0) + vox_dict({"_name": "robot"}) + struct.pack("<i", -1)) + chunk("LAYR", struct.pack("<i", 1) + vox_dict({"_name": "props"}) + struct.pack("<i", -1))
    mats = chunk("MATL", struct.pack("<i", 6) + vox_dict({"_type": "_emit", "_emit": "0.8", "_flux": "1"})) + chunk("MATL", struct.pack("<i", 4) + vox_dict({"_type": "_metal", "_rough": "0.2", "_metal": "0.9"}))
    rgba = chunk("RGBA", b"".join(struct.pack("<BBBB", *palette[i + 1 if i < 255 else 0]) for i in range(256)))
    main = chunk("MAIN", b"", models + scene + layers + rgba + mats)
    path.write_bytes(b"VOX " + struct.pack("<i", 200) + main)
    return robot, crate


# ---------------------------------------------------------------------------------------------------
# NumPy


def depth_map(h, w, rng):
    """A depth camera looking into an imaginary room: floor, back wall, a box and a ball. Metres;
    0 where the sensor saw nothing, NaN for a few dropped pixels. Also returns what each pixel sees
    (0 wall, 1 floor, 2 box, 3 ball, 4 nothing)."""
    fx = fy = w * 0.8
    v, u = np.mgrid[0:h, 0:w].astype(np.float64)
    dx = (u - w / 2) / fx
    dy = (v - h / 2) / fy
    with np.errstate(divide="ignore"):
        t_floor = np.where(dy > 0, 1.2 / dy, np.inf)
    t = np.minimum(t_floor, 5.0)
    what = np.where(t_floor < 5.0, 1, 0)
    # box front face at 2.2 m
    box = (dx * 2.2 > -0.9) & (dx * 2.2 < -0.1) & (dy * 2.2 > 0.3) & (dy * 2.2 < 1.2) & (t > 2.2)
    t = np.where(box, 2.2, t)
    what = np.where(box, 2, what)
    # ball of radius 0.45 m centred at (0.7, 0.75, 3.0)
    c = np.array([0.7, 0.75, 3.0])
    d = np.stack([dx, dy, np.ones_like(dx)], -1)
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    b = d @ c
    disc = b * b - (c @ c - 0.45**2)
    tb = np.where(disc > 0, b - np.sqrt(np.maximum(disc, 0)), np.inf) / d[..., 2]
    ball = tb < t
    t = np.where(ball, tb, t)
    what = np.where(ball, 3, what)
    depth = (t + rng.normal(0, 0.004, t.shape)).astype(np.float32)
    window = (u - w * 0.85) ** 2 + (v - h * 0.2) ** 2 < (h * 0.07) ** 2
    depth[window] = 0  # a window: no return
    what[window] = 4
    depth[rng.random(depth.shape) < 0.003] = np.nan
    return depth, what


def rgb_image(depth, what):
    h, w = depth.shape
    v, u = np.mgrid[0:h, 0:w]
    img = np.zeros((h, w, 3), np.uint8)
    img[..., 0] = 180 - (v * 60 // h)
    img[..., 1] = 190 - (v * 40 // h)
    img[..., 2] = 200
    img[what == 1] = (140, 115, 90)
    img[(what == 1) & (((u // 12) + (v // 6)) % 2 == 0)] = (120, 98, 76)
    img[what == 2] = (200, 90, 50)
    img[what == 3] = (60, 160, 90)
    img[what == 4] = (235, 240, 250)
    return img


def depth_points(depth, img, step=2):
    h, w = depth.shape
    fx = fy = w * 0.8
    v, u = np.mgrid[0:h:step, 0:w:step]
    z = depth[::step, ::step]
    ok = np.isfinite(z) & (z > 0) & (z < 4.9)
    x = (u - w / 2) / fx * z
    y = (v - h / 2) / fy * z
    col = img[::step, ::step] / 255.0
    # camera frame (x right, y down, z forward) → z up: (x, z, -y)
    pts = np.stack([x[ok], z[ok], -y[ok], col[ok][:, 0], col[ok][:, 1], col[ok][:, 2]], 1).astype(np.float32)
    return pts


def voxel_house(n=32):
    """bool D x H x W occupancy (D = height): a small house with a pitched roof, a door and windows."""
    g = np.zeros((n, n, n), bool)
    g[0, 2:30, 2:30] = True  # ground slab
    g[1:14, 6:26, 6:26] = True  # walls (solid, hollowed next)
    g[2:14, 7:25, 7:25] = False
    for k in range(10):  # roof
        g[14 + k, 5 + k : 27 - k, 4:28] = True
    g[1:8, 14:18, 6] = False  # door
    g[6:10, 9:12, 6] = False  # windows
    g[6:10, 20:23, 6] = False
    g[16:22, 20:23, 9:12] = True  # chimney
    return g


def write_npz(path, arrays):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name, arr in arrays.items():
            buf = io.BytesIO()
            np.save(buf, arr)
            info = zipfile.ZipInfo(name + ".npy", date_time=(2024, 1, 2, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, buf.getvalue())


# ---------------------------------------------------------------------------------------------------


def main():
    rng = np.random.default_rng(20240102)
    site = site_points(11000, rng)
    write_las(OUT / "sample.las", site)
    write_las(OUT / "sample.laz", site, laz=True)
    write_las14(OUT / "sample-v14.las", site[::4])
    write_pcd_ascii(OUT / "sample.pcd", site[::2])
    write_pcd_binary(OUT / "sample-binary.pcd", rng)
    write_pcd_compressed(OUT / "sample-compressed.pcd", site)
    write_ply_points(OUT / "sample-points.ply", rng)
    write_vox(OUT / "sample.vox")
    depth, what = depth_map(240, 320, rng)
    np.save(OUT / "sample-depth.npy", depth)
    np.save(OUT / "sample-voxels.npy", voxel_house())
    img = rgb_image(depth, what)
    pts = depth_points(depth, img, step=3)
    np.save(OUT / "sample-points.npy", pts)
    small = depth[::2, ::2].copy()
    write_npz(OUT / "sample-scene.npz", {"depth": small, "rgb": img[::2, ::2].copy(), "points": depth_points(depth, img, step=4)})

    # damaged copies
    las = (OUT / "sample.las").read_bytes()
    (OUT / "broken.las").write_bytes(las[:227] + las[227:400])  # header and VLRs cut off before the points
    laz = (OUT / "sample.laz").read_bytes()
    (OUT / "broken.laz").write_bytes(laz[: len(laz) // 3])  # chunk table and most chunks missing
    pcd = (OUT / "sample-binary.pcd").read_bytes()
    (OUT / "broken.pcd").write_bytes(pcd[: len(pcd) // 4])  # binary data cut short
    vox = (OUT / "sample.vox").read_bytes()
    bad = bytearray(vox[:200])
    struct.pack_into("<i", bad, 12, 0x7FFFFFF0)  # MAIN claims an enormous content size
    (OUT / "broken.vox").write_bytes(bytes(bad))

    for f in sorted(OUT.glob("*")):
        if f.is_file() and (f.suffix in (".las", ".laz", ".pcd", ".vox") or f.name in ("sample-points.ply", "sample-depth.npy", "sample-voxels.npy", "sample-points.npy", "sample-scene.npz")):
            print(f"{f.name:28} {f.stat().st_size:>8}")


if __name__ == "__main__":
    main()
