"""Synthetic medical / research imaging samples for the File Preview harness and unit tests.

Every byte is written here, from scratch, with the Python standard library, numpy and Pillow (JPEG and
JPEG 2000 frames only): an own DICOM writer (Part 10, explicit/implicit VR, little/big endian, defined and
undefined length sequences, encapsulated pixel data), an own RLE (PackBits) and lossless JPEG (SOF3,
predictor 1) encoder, own NIfTI-1/2, NRRD and MetaImage writers. No real scan, person, institution or
device UID goes in: patient fields are "ANON^PHANTOM", dates a fixed 20260101, every UID is
2.25.<128-bit int> derived from a fixed seed string, so a re-run writes the same bytes.

The image content is one 3D head phantom (Shepp-Logan-like ellipsoids) defined in patient coordinates
(DICOM LPS, millimetres, head centred on the world origin, about 83 x 110 x 97 mm), sampled through each
file's own voxel-to-world transform. So every file shows the same anatomy at the same place, whatever its
axis order, flips or rotation, and an orientation bug shows as a mirrored or rotated head.

Orientation marker: a bright sphere (radius 6 mm) at world LPS (+25, -25, +28) mm = the patient's
LEFT, ANTERIOR, SUPERIOR side (RAS (-25, +25, +28)). CT: 1000 HU (bone 800); MR-like files: the brightest value.
In an axial view drawn radiologically (patient right on screen left, anterior up) it appears top right.

  samples/medical/ct-series/ct-0001.dcm..ct-0040.dcm
        CT 128x128 int16 (BitsStored 12, signed), explicit VR LE, HU = raw - 1024, pixel 1.5 mm,
        slices 3 mm, z = -60 + 3k. ct-0001 is the MOST SUPERIOR slice (z = +57) while InstanceNumber
        increases with the file number: sorting by InstanceNumber gives the reverse of z order.
        Window 40/400 (SOFT TISSUE) and -600/1500 (LUNG); private group 0009 ("FP PHANTOM"); a
        defined-length ProcedureCodeSequence and an undefined-length ReferencedImageSequence.
  samples/medical/mr-slice.dcm          MR, 192 columns x 160 rows uint16, implicit VR LE, sagittal
                                        (IOP 0\\1\\0\\0\\0\\-1) through x = +25 mm (the marker), pixel 1.2\\1.0
  samples/medical/mr-raw-implicit.dcm   no preamble/DICM/meta: implicit VR LE dataset only, 128x128 uint16
  samples/medical/mr-multiframe.dcm     Enhanced MR, 24 frames = 12 positions x 2 temporal positions,
                                        interleaved (frame f: slice f//2, time f%2), 96x96 uint16, 2 mm
                                        pixels, 4 mm slices at z = -22 + 4s; time 2 brightens the lesions
  samples/medical/us-cine-rgb.dcm       US multi-frame RGB, PlanarConfiguration 1, 8 frames 160x120
  samples/medical/ct-rle.dcm            RLE Lossless CT slice (z = +27, includes the marker)
  samples/medical/xa-jpeg-baseline.dcm  2 frames 256x256 8-bit, JPEG baseline (Pillow), offset table
  samples/medical/ct-jpeg-lossless.dcm  CT slice, JPEG lossless SV1 (own encoder, 12-bit, unsigned
                                        stored values, RescaleIntercept -1024)
  samples/medical/ct-deflate.dcm        CT slice, deflated explicit VR LE
  samples/medical/ct-bigendian.dcm      CT 64x64, explicit VR big endian
  samples/medical/palette.dcm           PALETTE COLOR 96x96 label map, 16-bit LUT entries
  samples/medical/ct-j2k.dcm            JPEG 2000 lossless 8-bit slice (viewer: header + unsupported codec)
  samples/medical/DICOMDIR + DICOM/ST000001/SE000001/IM000001..IM000010 (CT 64x64, extension-less)
                          + DICOM/ST000001/SE000002/IM000001 (MR)
  samples/medical/broken.dcm            a CT slice cut in the middle of its pixel data
  samples/medical/phantom.nii           NIfTI-1 int16 80x96x64, pixdim 1.5 1.25 1.75, qform = sform:
                                        i -> patient left (LAS-like), rotated 10 degrees about S;
                                        one comment extension (ecode 6)
  samples/medical/phantom.nii.gz        NIfTI-1 float32 (scl_slope 2, scl_inter -100), sform only, RAS
  samples/medical/phantom-nifti2.nii    NIfTI-2 uint8 64x64x40
  samples/medical/fmri-4d.nii.gz        NIfTI-1 int16 48x48x24x6, TR 2 s, a blob on in odd volumes
  samples/medical/rgb.nii, complex.nii  RGB24 32x32x16; complex64 32x32x8 (magnitude = phantom)
  samples/medical/analyze.hdr + .img    NIfTI-1 pair (magic ni1), uint8 48x48x32
  samples/medical/phantom-raw.nrrd      NRRD attached raw short 64x64x48, LPS, axis 0 -> +P (2 mm),
                                        axis 1 -> +L (2 mm), axis 2 -> +S (2.5 mm)
  samples/medical/phantom-gzip.nrrd     same geometry, ushort, big endian, gzip
  samples/medical/phantom-bzip2.nrrd    same geometry, float, bzip2
  samples/medical/phantom-ascii.nrrd    16x16x8 uchar, ascii encoding (pure text)
  samples/medical/rgb.nrrd              4-D: RGB-color x 32 x 32 x 16 uchar
  samples/medical/detached.nhdr + detached.raw   detached header, short, LPS diagonal 2 2 2.5
  samples/medical/phantom.mha           MetaImage inline MET_SHORT (HU), TransformMatrix 0 1 0 1 0 0 0 0 1
                                        (same geometry as phantom-raw.nrrd)
  samples/medical/phantom.mhd + .raw    MET_USHORT, identity directions
  samples/medical/phantom-z.mhd + .zraw MET_FLOAT, zlib-compressed data file
  samples/medical/missing.mhd           header whose data file (missing.raw) does not exist
  samples/medical/broken.nii, broken.nrrd   truncated copies

Run: python tools/make-medical-samples.py
"""
import bz2
import gzip
import io
import math
import os
import random
import struct
import zlib

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'samples', 'medical')

# ---------------------------------------------------------------------------------------------------------
# Phantom (world = DICOM LPS millimetres)

SCALE = 60.0  # normalised phantom coordinates are world / SCALE
MARKER = (25.0, -25.0, 28.0)  # LPS: left, anterior, superior
MARKER_R = 6.0
AIR, BONE, BRAIN, VENTRICLE, LESION, MARK, GREY = 0, 1, 2, 3, 4, 5, 6
# (label, centre, semi-axes, rotation about S in degrees), painted in order (later wins)
ELLIPSOIDS = [
    (BONE, (0, 0, 0), (0.69, 0.92, 0.81), 0),
    (BRAIN, (0, 0, 0), (0.6624, 0.874, 0.78), 0),
    (GREY, (0, 0.35, -0.15), (0.21, 0.25, 0.41), 0),
    (VENTRICLE, (0.22, 0, 0), (0.11, 0.31, 0.22), -18),
    (VENTRICLE, (-0.22, 0, 0), (0.16, 0.41, 0.28), 18),
    (LESION, (0, 0.1, -0.25), (0.046, 0.046, 0.05), 0),
    (LESION, (-0.08, -0.605, 0), (0.046, 0.023, 0.02), 0),
    (LESION, (0.06, -0.605, -0.1), (0.023, 0.023, 0.02), 0),
]
# raw = HU + 1024 must fit signed 12 bits (BitsStored 12): HU <= 1023. Air -1024 (raw 0) also puts NUL bytes
# early in the attached NRRD/MHA data, so Orca routes those files as binary (no NUL in 8 KB = text).
CT_HU = {AIR: -1024, BONE: 800, BRAIN: 40, VENTRICLE: 10, LESION: 75, MARK: 1000, GREY: 55}
MR_VAL = {AIR: 0, BONE: 250, BRAIN: 900, VENTRICLE: 2200, LESION: 1500, MARK: 3500, GREY: 1100}


def labels_lps(x, y, z):
    """Tissue labels at world LPS points (arrays of the same shape)."""
    lab = np.zeros(x.shape, np.uint8)
    nx, ny, nz = x / SCALE, y / SCALE, z / SCALE
    for label, c, a, rot in ELLIPSOIDS:
        t = math.radians(rot)
        dx, dy, dz = nx - c[0], ny - c[1], nz - c[2]
        u = dx * math.cos(t) + dy * math.sin(t)
        v = -dx * math.sin(t) + dy * math.cos(t)
        inside = (u / a[0]) ** 2 + (v / a[1]) ** 2 + (dz / a[2]) ** 2 <= 1
        lab[inside] = label
    m = (x - MARKER[0]) ** 2 + (y - MARKER[1]) ** 2 + (z - MARKER[2]) ** 2 <= MARKER_R ** 2
    lab[m] = MARK
    return lab


def world_grid(affine, shape):
    """World LPS coordinates of every voxel of a grid (affine: 4x4 voxel index -> LPS mm), indexed [i, j, k]."""
    idx = np.indices(shape, dtype=np.float64).reshape(3, -1)
    w = affine[:3, :3] @ idx + affine[:3, 3:4]
    return [c.reshape(shape) for c in w]


def ct_values(affine, shape):
    x, y, z = world_grid(affine, shape)
    lab = labels_lps(x, y, z)
    hu = np.vectorize(CT_HU.get)(lab).astype(np.float64)
    hu[lab == BRAIN] += 8 * (z[lab == BRAIN] / SCALE)  # a gentle gradient inside the brain
    return np.round(hu).astype(np.int16), lab


def mr_values(affine, shape, lesion_gain=1.0):
    x, y, z = world_grid(affine, shape)
    lab = labels_lps(x, y, z)
    v = np.vectorize(MR_VAL.get)(lab).astype(np.float64)
    v[lab == BRAIN] += 60 * (y[lab == BRAIN] / SCALE)
    v[lab == LESION] *= lesion_gain
    return np.clip(np.round(v), 0, 65535).astype(np.uint16), lab


def centred_affine(m3, shape):
    """4x4 affine with linear part m3 whose centre voxel maps to the world origin."""
    a = np.eye(4)
    a[:3, :3] = m3
    c = (np.array(shape, np.float64) - 1) / 2
    a[:3, 3] = -m3 @ c
    return a


# ---------------------------------------------------------------------------------------------------------
# DICOM writer

def uid(key):
    return '2.25.' + str(random.Random('fp-phantom:' + key).getrandbits(128))


IMPL_UID = uid('implementation')
TS_IMPLICIT = '1.2.840.10008.1.2'
TS_EXPLICIT = '1.2.840.10008.1.2.1'
TS_DEFLATE = '1.2.840.10008.1.2.1.99'
TS_BIG = '1.2.840.10008.1.2.2'
TS_RLE = '1.2.840.10008.1.2.5'
TS_JPEG_BASELINE = '1.2.840.10008.1.2.4.50'
TS_JPEG_LOSSLESS_SV1 = '1.2.840.10008.1.2.4.70'
TS_J2K_LOSSLESS = '1.2.840.10008.1.2.4.90'
CT_CLASS = '1.2.840.10008.5.1.4.1.1.2'
MR_CLASS = '1.2.840.10008.5.1.4.1.1.4'
ENH_MR_CLASS = '1.2.840.10008.5.1.4.1.1.4.1'
US_MF_CLASS = '1.2.840.10008.5.1.4.1.1.3.1'
XA_CLASS = '1.2.840.10008.5.1.4.1.1.12.1'
SC_CLASS = '1.2.840.10008.5.1.4.1.1.7'
DICOMDIR_CLASS = '1.2.840.10008.1.3.10'

LONG_VR = {'OB', 'OD', 'OF', 'OL', 'OV', 'OW', 'SQ', 'UC', 'UR', 'UT', 'UN'}
NUM = {'US': 'H', 'SS': 'h', 'UL': 'I', 'SL': 'i', 'FL': 'f', 'FD': 'd', 'UV': 'Q', 'SV': 'q'}


class SQ:
    def __init__(self, items, undefined=False):
        self.items = items
        self.undefined = undefined


class Encap:
    """Encapsulated pixel data: frames (bytes each, one fragment per frame) and an optional offset table."""

    def __init__(self, frames, bot=True):
        self.frames = frames
        self.bot = bot


def ds(*vals):
    out = []
    for v in vals:
        s = ('%.6f' % v).rstrip('0').rstrip('.') if isinstance(v, float) else str(v)
        out.append('0' if s == '-0' else s)
    return out


def enc_value(vr, v, ts):
    bo = '>' if ts == 'ebe' else '<'
    if vr in NUM:
        vals = v if isinstance(v, (list, tuple)) else [v]
        return struct.pack(bo + NUM[vr] * len(vals), *vals)
    if vr == 'AT':
        vals = v if isinstance(v, (list, tuple)) else [v]
        return b''.join(struct.pack(bo + 'HH', t >> 16, t & 0xFFFF) for t in vals)
    if vr in ('OB', 'OW', 'UN', 'OF', 'OD', 'OL'):
        if isinstance(v, np.ndarray):
            dt = v.dtype.newbyteorder(bo) if v.dtype.itemsize > 1 else v.dtype
            b = v.astype(dt).tobytes()
        else:
            b = bytes(v)
        return b + b'\0' if len(b) % 2 else b
    s = '\\'.join(str(x) for x in v) if isinstance(v, (list, tuple)) else str(v)
    b = s.encode('ascii')
    if len(b) % 2:
        b += b'\0' if vr == 'UI' else b' '
    return b


def tag_bytes(tag, ts):
    bo = '>' if ts == 'ebe' else '<'
    return struct.pack(bo + 'HH', tag >> 16, tag & 0xFFFF)


def enc_header(tag, vr, length, ts):
    bo = '>' if ts == 'ebe' else '<'
    if ts == 'ile':
        return tag_bytes(tag, ts) + struct.pack('<I', length)
    if vr in LONG_VR:
        return tag_bytes(tag, ts) + vr.encode() + b'\0\0' + struct.pack(bo + 'I', length)
    return tag_bytes(tag, ts) + vr.encode() + struct.pack(bo + 'H', length)


def item_delims(ts):
    bo = '>' if ts == 'ebe' else '<'
    return (lambda tag, n: tag_bytes(tag, ts) + struct.pack(bo + 'I', n))


def enc_elem(tag, vr, v, ts):
    d = item_delims(ts)
    if isinstance(v, SQ):
        body = b''
        for it in v.items:
            content = enc_dataset(it, ts)
            if v.undefined:
                body += d(0xFFFEE000, 0xFFFFFFFF) + content + d(0xFFFEE00D, 0)
            else:
                body += d(0xFFFEE000, len(content)) + content
        if v.undefined:
            return enc_header(tag, 'SQ', 0xFFFFFFFF, ts) + body + d(0xFFFEE0DD, 0)
        return enc_header(tag, 'SQ', len(body), ts) + body
    if isinstance(v, Encap):
        frags = [f + b'\0' if len(f) % 2 else f for f in v.frames]
        offs, o = [], 0
        for f in frags:
            offs.append(o)
            o += 8 + len(f)
        bot = struct.pack('<%dI' % len(offs), *offs) if v.bot else b''
        body = d(0xFFFEE000, len(bot)) + bot + b''.join(d(0xFFFEE000, len(f)) + f for f in frags)
        return enc_header(tag, 'OB', 0xFFFFFFFF, ts) + body + d(0xFFFEE0DD, 0)
    b = enc_value(vr, v, ts)
    return enc_header(tag, vr, len(b), ts) + b


def enc_dataset(elems, ts):
    return b''.join(enc_elem(t, vr, v, ts) for t, vr, v in sorted(elems, key=lambda e: e[0]))


TS_KIND = {TS_IMPLICIT: 'ile', TS_EXPLICIT: 'ele', TS_DEFLATE: 'ele', TS_BIG: 'ebe', TS_RLE: 'ele',
           TS_JPEG_BASELINE: 'ele', TS_JPEG_LOSSLESS_SV1: 'ele', TS_J2K_LOSSLESS: 'ele'}


def meta_group(sop_class, sop_uid, ts_uid):
    meta = [
        (0x00020001, 'OB', b'\x00\x01'),
        (0x00020002, 'UI', sop_class),
        (0x00020003, 'UI', sop_uid),
        (0x00020010, 'UI', ts_uid),
        (0x00020012, 'UI', IMPL_UID),
        (0x00020013, 'SH', 'FP_PHANTOM'),
    ]
    mb = enc_dataset(meta, 'ele')
    return enc_elem(0x00020000, 'UL', len(mb), 'ele') + mb


def part10(elems, ts_uid):
    d = {t: v for t, _, v in elems}
    body = enc_dataset(elems, TS_KIND[ts_uid])
    if ts_uid == TS_DEFLATE:
        c = zlib.compressobj(9, zlib.DEFLATED, -15)
        body = c.compress(body) + c.flush()
        if len(body) % 2:
            body += b'\0'
    return b'\0' * 128 + b'DICM' + meta_group(d[0x00080016], d[0x00080018], ts_uid) + body


def patient_study(study_key, series_key, modality, series_no, desc):
    return [
        (0x00080020, 'DA', '20260101'),
        (0x00080030, 'TM', '090000'),
        (0x00080050, 'SH', ''),
        (0x00080060, 'CS', modality),
        (0x00080070, 'LO', 'File Preview phantom generator'),
        (0x00081030, 'LO', 'Synthetic phantom study'),
        (0x0008103E, 'LO', desc),
        (0x00100010, 'PN', 'ANON^PHANTOM'),
        (0x00100020, 'LO', 'PHANTOM-001'),
        (0x00100030, 'DA', ''),
        (0x00100040, 'CS', 'O'),
        (0x0020000D, 'UI', uid('study:' + study_key)),
        (0x0020000E, 'UI', uid('series:' + series_key)),
        (0x00200010, 'SH', '1'),
        (0x00200011, 'IS', str(series_no)),
    ]


def image_pixel(rows, cols, bits_alloc, bits_stored, signed, photometric='MONOCHROME2', spp=1):
    e = [
        (0x00280002, 'US', spp),
        (0x00280004, 'CS', photometric),
        (0x00280010, 'US', rows),
        (0x00280011, 'US', cols),
        (0x00280100, 'US', bits_alloc),
        (0x00280101, 'US', bits_stored),
        (0x00280102, 'US', bits_stored - 1),
        (0x00280103, 'US', 1 if signed else 0),
    ]
    if spp > 1:
        e.append((0x00280006, 'US', 0))
    return e


def axial_affine(n, spacing, origin, dz):
    """Affine (index i=column, j=row, k=slice -> LPS) for axial slices."""
    a = np.eye(4)
    a[:3, :3] = np.diag([spacing, spacing, dz])
    a[:3, 3] = origin
    return a


def slice_of(vol, k):
    """vol[i, j, k] -> pixel array [row, column]."""
    return np.ascontiguousarray(vol[:, :, k].T)


# ---- CT series ----

def ct_series():
    n, nz, sp, dz = 128, 40, 1.5, 3.0
    origin = (-96.0, -96.0, -60.0)
    aff = axial_affine(n, sp, origin, dz)
    hu, _ = ct_values(aff, (n, n, nz))
    raw = (hu.astype(np.int32) + 1024).astype(np.int16)
    files = {}
    for fileno in range(1, nz + 1):
        k = nz - fileno  # ct-0001 holds the top slice (largest z)
        z = origin[2] + dz * k
        sop = uid('ct-series:%d' % fileno)
        e = patient_study('A', 'ct', 'CT', 2, 'Phantom head CT') + image_pixel(n, n, 16, 12, True) + [
            (0x00080008, 'CS', ['ORIGINAL', 'PRIMARY', 'AXIAL']),
            (0x00080016, 'UI', CT_CLASS),
            (0x00080018, 'UI', sop),
            (0x00081032, 'SQ', SQ([[(0x00080100, 'SH', 'PHANTOM'), (0x00080102, 'SH', 'FP'), (0x00080104, 'LO', 'Phantom head CT')]])),
            (0x00081140, 'SQ', SQ([[(0x00081150, 'UI', CT_CLASS), (0x00081155, 'UI', uid('ct-series:%d' % (fileno % nz + 1)))]], undefined=True)),
            (0x00090010, 'LO', 'FP PHANTOM'),
            (0x00091001, 'LO', 'synthetic slice %d' % fileno),
            (0x00180050, 'DS', ds(dz)),
            (0x00180060, 'DS', '120'),
            (0x00200013, 'IS', str(fileno)),
            (0x00200032, 'DS', ds(origin[0], origin[1], z)),
            (0x00200037, 'DS', ['1', '0', '0', '0', '1', '0']),
            (0x00200052, 'UI', uid('for:A')),
            (0x00201041, 'DS', ds(z)),
            (0x00280030, 'DS', ds(sp, sp)),
            (0x00281050, 'DS', ['40', '-600']),
            (0x00281051, 'DS', ['400', '1500']),
            (0x00281052, 'DS', '-1024'),
            (0x00281053, 'DS', '1'),
            (0x00281054, 'LO', 'HU'),
            (0x00281055, 'LO', ['SOFT TISSUE', 'LUNG']),
            (0x7FE00010, 'OW', slice_of(raw, k)),
        ]
        files['ct-series/ct-%04d.dcm' % fileno] = part10(e, TS_EXPLICIT)
    return files, raw, aff


def ct_single(key, ts, pixel_value=None, n=128, sp=1.5, z=27.0, signed=True, extra=()):
    """One CT slice through z (the marker plane at +27); answers its elements and the raw pixels."""
    origin = (-(n * sp) / 2, -(n * sp) / 2, z)
    aff = axial_affine(n, sp, origin, 3.0)
    hu, _ = ct_values(aff, (n, n, 1))
    raw = slice_of(hu.astype(np.int32) + 1024, 0)
    raw = raw.astype(np.int16 if signed else np.uint16)
    e = patient_study('B', 'single-' + key, 'CT', 10, 'Phantom CT slice (%s)' % key) + image_pixel(n, n, 16, 12, signed) + [
        (0x00080008, 'CS', ['ORIGINAL', 'PRIMARY', 'AXIAL']),
        (0x00080016, 'UI', CT_CLASS),
        (0x00080018, 'UI', uid('ct-single:' + key)),
        (0x00180050, 'DS', '3'),
        (0x00200013, 'IS', '1'),
        (0x00200032, 'DS', ds(origin[0], origin[1], z)),
        (0x00200037, 'DS', ['1', '0', '0', '0', '1', '0']),
        (0x00200052, 'UI', uid('for:B')),
        (0x00280030, 'DS', ds(sp, sp)),
        (0x00281050, 'DS', '40'),
        (0x00281051, 'DS', '400'),
        (0x00281052, 'DS', '-1024'),
        (0x00281053, 'DS', '1'),
        (0x00281054, 'LO', 'HU'),
        (0x7FE00010, 'OW' if pixel_value is None else 'OB', raw if pixel_value is None else pixel_value(raw)),
    ] + list(extra)
    return e, raw


# ---- RLE (PackBits per row, byte planes) ----

def packbits(row):
    out = bytearray()
    i, n = 0, len(row)
    while i < n:
        j = i
        while j + 1 < n and row[j + 1] == row[i] and j + 1 - i < 127:
            j += 1
        run = j - i + 1
        if run >= 2:
            out += bytes([257 - run, row[i]])
            i = j + 1
            continue
        lit = i
        while lit < n and lit - i < 128 and not (lit + 1 < n and row[lit + 1] == row[lit]):
            lit += 1
        if lit == i:
            lit = i + 1
        out += bytes([lit - i - 1]) + bytes(row[i:lit])
        i = lit
    return bytes(out)


def rle_frame(pixels_u16):
    rows, cols = pixels_u16.shape
    planes = [(pixels_u16 >> 8).astype(np.uint8), (pixels_u16 & 0xFF).astype(np.uint8)]
    segs = []
    for p in planes:
        s = b''.join(packbits(p[r].tobytes()) for r in range(rows))
        segs.append(s + b'\0' if len(s) % 2 else s)
    header = [len(segs)] + [0] * 15
    o = 64
    for i, s in enumerate(segs):
        header[1 + i] = o
        o += len(s)
    return struct.pack('<16I', *header) + b''.join(segs)


def unpackbits(seg, size):
    out = bytearray()
    i = 0
    while len(out) < size:
        h = seg[i]
        i += 1
        if h < 128:
            out += seg[i:i + h + 1]
            i += h + 1
        elif h > 128:
            out += bytes([seg[i]]) * (257 - h)
            i += 1
    return bytes(out[:size])


# ---- lossless JPEG (SOF3, predictor 1) ----

def huffman_lengths(freq):
    """Code lengths (<= 16) for symbols with frequencies; a reserved dummy keeps the all-ones code unused."""
    import heapq
    syms = [s for s in range(len(freq)) if freq[s]]
    heap = [(freq[s], s, (s,)) for s in syms] + [(0.5, 99, (99,))]
    heapq.heapify(heap)
    depth = {s: 0 for s in syms + [99]}
    tie = 100
    while len(heap) > 1:
        f1, _, a = heapq.heappop(heap)
        f2, _, b = heapq.heappop(heap)
        for s in a + b:
            depth[s] += 1
        heapq.heappush(heap, (f1 + f2, tie, a + b))
        tie += 1
    if max(depth.values()) > 16:
        return {s: 5 for s in range(17)}
    return {s: d for s, d in depth.items() if s != 99}


def ljpeg_encode(pixels, precision):
    rows, cols = pixels.shape
    p = pixels.astype(np.int64)
    pred = np.empty_like(p)
    pred[0, 0] = 1 << (precision - 1)
    pred[0, 1:] = p[0, :-1]
    pred[1:, 0] = p[:-1, 0]
    pred[1:, 1:] = p[1:, :-1]
    diff = (p - pred) % 65536
    diff = np.where(diff >= 32768, diff - 65536, diff).ravel()
    cats = np.array([0 if d == 0 else int(abs(int(d))).bit_length() for d in diff])
    freq = [int((cats == s).sum()) for s in range(17)]
    lengths = huffman_lengths(freq)
    order = sorted(lengths, key=lambda s: (lengths[s], s))
    codes, code, last = {}, 0, None
    for s in order:
        L = lengths[s]
        if last is not None:
            code = (code + 1) << (L - last)
        codes[s] = (code, L)
        last = L
    bits = [0] * 16
    for s in order:
        bits[lengths[s] - 1] += 1
    out = bytearray()
    acc, nacc = 0, 0

    def put(v, n):
        nonlocal acc, nacc
        acc = (acc << n) | (v & ((1 << n) - 1))
        nacc += n
        while nacc >= 8:
            byte = (acc >> (nacc - 8)) & 0xFF
            out.append(byte)
            if byte == 0xFF:
                out.append(0)
            nacc -= 8
        acc &= (1 << nacc) - 1

    for d, s in zip(diff.tolist(), cats.tolist()):
        c, L = codes[s]
        put(c, L)
        if s and s < 16:
            put(d if d > 0 else d + (1 << s) - 1, s)
    if nacc:
        put((1 << (8 - nacc)) - 1, 8 - nacc)
    seg = lambda m, body: struct.pack('>HH', m, len(body) + 2) + body
    sof = seg(0xFFC3, struct.pack('>BHHB', precision, rows, cols, 1) + bytes([1, 0x11, 0]))
    dht = seg(0xFFC4, bytes([0x00]) + bytes(bits) + bytes(order))
    sos = seg(0xFFDA, bytes([1, 1, 0x00, 1, 0, 0]))
    return b'\xff\xd8' + sof + dht + sos + bytes(out) + b'\xff\xd9'


# ---- DICOMDIR ----

def dicomdir_set():
    files = {}
    images = []  # (path parts, sop class, sop uid, ts)
    n, nz, sp, dz = 64, 10, 3.0, 6.0
    origin = (-96.0, -96.0, -27.0)
    aff = axial_affine(n, sp, origin, dz)
    hu, _ = ct_values(aff, (n, n, nz))
    raw = (hu.astype(np.int32) + 1024).astype(np.int16)
    for k in range(nz):
        sop = uid('dir-ct:%d' % k)
        z = origin[2] + dz * k
        e = patient_study('D', 'dir-ct', 'CT', 1, 'Phantom CT (DICOMDIR)') + image_pixel(n, n, 16, 12, True) + [
            (0x00080016, 'UI', CT_CLASS),
            (0x00080018, 'UI', sop),
            (0x00180050, 'DS', ds(dz)),
            (0x00200013, 'IS', str(k + 1)),
            (0x00200032, 'DS', ds(origin[0], origin[1], z)),
            (0x00200037, 'DS', ['1', '0', '0', '0', '1', '0']),
            (0x00200052, 'UI', uid('for:D')),
            (0x00280030, 'DS', ds(sp, sp)),
            (0x00281050, 'DS', '40'),
            (0x00281051, 'DS', '400'),
            (0x00281052, 'DS', '-1024'),
            (0x00281053, 'DS', '1'),
            (0x7FE00010, 'OW', slice_of(raw, k)),
        ]
        parts = ['DICOM', 'ST000001', 'SE000001', 'IM%06d' % (k + 1)]
        files['/'.join(parts)] = part10(e, TS_EXPLICIT)
        images.append(('SE1', parts, CT_CLASS, sop, k + 1))
    # one MR image in a second series
    maff = axial_affine(64, 3.0, (-96.0, -96.0, 28.0), 3.0)
    mr, _ = mr_values(maff, (64, 64, 1))
    sop = uid('dir-mr:1')
    e = patient_study('D', 'dir-mr', 'MR', 2, 'Phantom MR (DICOMDIR)') + image_pixel(64, 64, 16, 16, False) + [
        (0x00080016, 'UI', MR_CLASS),
        (0x00080018, 'UI', sop),
        (0x00180050, 'DS', '3'),
        (0x00200013, 'IS', '1'),
        (0x00200032, 'DS', ds(-96.0, -96.0, 28.0)),
        (0x00200037, 'DS', ['1', '0', '0', '0', '1', '0']),
        (0x00200052, 'UI', uid('for:D')),
        (0x00280030, 'DS', ds(3.0, 3.0)),
        (0x7FE00010, 'OW', slice_of(mr, 0)),
    ]
    parts = ['DICOM', 'ST000001', 'SE000002', 'IM000001']
    files['/'.join(parts)] = part10(e, TS_EXPLICIT)
    images.append(('SE2', parts, MR_CLASS, sop, 1))

    # records in sequence order: PATIENT, STUDY, SERIES 1, its images, SERIES 2, its image
    recs = []  # dict(type, keys, next, lower)
    recs.append({'type': 'PATIENT', 'keys': [(0x00100010, 'PN', 'ANON^PHANTOM'), (0x00100020, 'LO', 'PHANTOM-001')]})
    recs.append({'type': 'STUDY', 'keys': [(0x00080020, 'DA', '20260101'), (0x00080030, 'TM', '090000'), (0x00080050, 'SH', ''),
                                           (0x00081030, 'LO', 'Synthetic phantom study'), (0x0020000D, 'UI', uid('study:D')), (0x00200010, 'SH', '1')]})
    series_idx = {}
    for skey, modality, sno, sname in (('SE1', 'CT', 1, 'dir-ct'), ('SE2', 'MR', 2, 'dir-mr')):
        series_idx[skey] = len(recs)
        recs.append({'type': 'SERIES', 'keys': [(0x00080060, 'CS', modality), (0x0020000E, 'UI', uid('series:' + sname)), (0x00200011, 'IS', str(sno))]})
        for s, parts, cls, sop, inst in images:
            if s == skey:
                recs.append({'type': 'IMAGE', 'keys': [(0x00041500, 'CS', parts), (0x00041510, 'UI', cls), (0x00041511, 'UI', sop),
                                                       (0x00041512, 'UI', TS_EXPLICIT), (0x00200013, 'IS', str(inst))]})
    # links
    level = {'PATIENT': 0, 'STUDY': 1, 'SERIES': 2, 'IMAGE': 3}
    for i, r in enumerate(recs):
        r['next'] = None
        r['lower'] = None
        for j in range(i + 1, len(recs)):
            if level[recs[j]['type']] < level[r['type']]:
                break
            if level[recs[j]['type']] == level[r['type']]:
                r['next'] = j
                break
        if i + 1 < len(recs) and level[recs[i + 1]['type']] == level[r['type']] + 1:
            r['lower'] = i + 1

    def items(offsets):
        out = []
        for r in recs:
            out.append([
                (0x00041400, 'UL', offsets[r['next']] if r['next'] is not None else 0),
                (0x00041410, 'US', 0xFFFF),
                (0x00041420, 'UL', offsets[r['lower']] if r['lower'] is not None else 0),
                (0x00041430, 'CS', r['type']),
            ] + r['keys'])
        return out

    def build(offsets):
        head = [
            (0x00041130, 'CS', 'FP_PHANTOM'),
            (0x00041200, 'UL', offsets[0]),
            (0x00041202, 'UL', offsets[0]),
            (0x00041212, 'US', 0),
        ]
        sop = uid('dicomdir')
        e = head + [(0x00041220, 'SQ', SQ(items(offsets)))]
        meta = b'\0' * 128 + b'DICM' + meta_group(DICOMDIR_CLASS, sop, TS_EXPLICIT)
        before = enc_dataset(head, 'ele')
        return meta, before, e

    offsets = [0] * len(recs)
    for _ in range(2):
        meta, before, e = build(offsets)
        pos = len(meta) + len(before) + 12  # the sequence's header: tag, VR, reserved, length
        new = []
        for it in items(offsets):
            new.append(pos)
            pos += 8 + len(enc_dataset(it, 'ele'))
        offsets = new
    meta, before, e = build(offsets)
    files['DICOMDIR'] = meta + enc_dataset(e, 'ele')
    return files


# ---------------------------------------------------------------------------------------------------------
# NIfTI

def quat_from_rotation(R):
    """Quaternion (a, b, c, d), a >= 0, of a proper rotation matrix."""
    t = R[0, 0] + R[1, 1] + R[2, 2]
    if t > 0:
        s = math.sqrt(t + 1.0) * 2
        a, b, c, d = 0.25 * s, (R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s
    elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]:
        s = math.sqrt(1.0 + R[0, 0] - R[1, 1] - R[2, 2]) * 2
        a, b, c, d = (R[2, 1] - R[1, 2]) / s, 0.25 * s, (R[0, 1] + R[1, 0]) / s, (R[0, 2] + R[2, 0]) / s
    elif R[1, 1] > R[2, 2]:
        s = math.sqrt(1.0 + R[1, 1] - R[0, 0] - R[2, 2]) * 2
        a, b, c, d = (R[0, 2] - R[2, 0]) / s, (R[0, 1] + R[1, 0]) / s, 0.25 * s, (R[1, 2] + R[2, 1]) / s
    else:
        s = math.sqrt(1.0 + R[2, 2] - R[0, 0] - R[1, 1]) * 2
        a, b, c, d = (R[1, 0] - R[0, 1]) / s, (R[0, 2] + R[2, 0]) / s, (R[1, 2] + R[2, 1]) / s, 0.25 * s
    if a < 0:
        a, b, c, d = -a, -b, -c, -d
    return a, b, c, d


DT = {np.dtype('uint8'): (2, 8), np.dtype('int16'): (4, 16), np.dtype('int32'): (8, 32), np.dtype('float32'): (16, 32),
      np.dtype('complex64'): (32, 64), np.dtype('float64'): (64, 64), np.dtype('uint16'): (512, 16)}
RAS_FROM_LPS = np.diag([-1.0, -1.0, 1.0, 1.0])


def nifti1(data, affine_ras, pixdim, *, qform=True, sform=True, slope=0.0, inter=0.0, magic=b'n+1\0', ext=None,
           dtype_code=None, tr=0.0, descrip=b'File Preview phantom', vox_offset=None):
    """NIfTI-1 header (+ extension) and data; data indexed [i, j, k(, t)], written x fastest."""
    h = bytearray(348)
    shape = data.shape if dtype_code != 128 else data.shape[:-1]
    code, bitpix = (dtype_code, 24) if dtype_code == 128 else DT[data.dtype]
    dims = [len(shape)] + list(shape) + [1] * (7 - len(shape))
    struct.pack_into('<i', h, 0, 348)
    struct.pack_into('<c', h, 38, b'r')
    struct.pack_into('<8h', h, 40, *dims)
    struct.pack_into('<hh', h, 70, code, bitpix)
    qfac = 1.0
    M = affine_ras[:3, :3] / np.array(pixdim[:3])
    if np.linalg.det(M) < 0:
        qfac = -1.0
    pd = [qfac] + list(pixdim) + [0.0] * (7 - len(pixdim))
    if tr:
        pd[4] = tr
    struct.pack_into('<8f', h, 76, *pd)
    ext_bytes = b''
    if ext is not None:
        payload = ext + b'\0' * (-(len(ext) + 8) % 16)
        ext_bytes = struct.pack('<ii', len(payload) + 8, 6) + payload
    off = vox_offset if vox_offset is not None else 352 + len(ext_bytes)
    struct.pack_into('<fff', h, 108, float(off), slope, inter)
    struct.pack_into('<B', h, 123, 10)  # mm + s
    h[148:148 + len(descrip)] = descrip
    struct.pack_into('<hh', h, 252, 1 if qform else 0, 1 if sform else 0)
    if qform:
        Rq = M @ np.diag([1, 1, qfac])
        a, b, c, d = quat_from_rotation(Rq)
        struct.pack_into('<3f', h, 256, b, c, d)
        struct.pack_into('<3f', h, 268, *affine_ras[:3, 3])
    if sform:
        for r in range(3):
            struct.pack_into('<4f', h, 280 + 16 * r, *affine_ras[r])
    h[344:348] = magic
    extender = bytes([1 if ext is not None else 0, 0, 0, 0])
    body = np.asfortranarray(data).tobytes(order='F') if dtype_code != 128 else data.transpose(*reversed(range(data.ndim - 1)), data.ndim - 1).tobytes()
    if magic == b'ni1\0':
        return bytes(h) + extender, body
    return bytes(h) + extender + ext_bytes + body


def nifti2(data, affine_ras, pixdim):
    h = bytearray(540)
    code, bitpix = DT[data.dtype]
    struct.pack_into('<i8s', h, 0, 540, b'n+2\0\r\n\x1a\n')
    struct.pack_into('<hh', h, 12, code, bitpix)
    struct.pack_into('<8q', h, 16, data.ndim, *data.shape, *([1] * (7 - data.ndim)))
    struct.pack_into('<8d', h, 104, 1.0, *pixdim, *([0.0] * (7 - len(pixdim))))
    struct.pack_into('<qdd', h, 168, 544, 0.0, 0.0)
    h[240:240 + 20] = b'File Preview phantom'
    struct.pack_into('<ii', h, 344, 0, 1)
    for r in range(3):
        struct.pack_into('<4d', h, 400 + 32 * r, *affine_ras[r])
    struct.pack_into('<i', h, 500, 10)
    return bytes(h) + b'\0\0\0\0' + np.asfortranarray(data).tobytes(order='F')


def ras_affine(m3, shape):
    return centred_affine(m3, shape)


def sample_ras(aff_ras, shape, kind='mr'):
    lps = RAS_FROM_LPS @ aff_ras
    return (mr_values if kind == 'mr' else ct_values)(lps, shape)


def gz(b):
    return gzip.compress(b, compresslevel=9, mtime=0)


# ---------------------------------------------------------------------------------------------------------
# NRRD / MetaImage

NRRD_SHAPE = (64, 64, 48)
NRRD_DIRS = np.array([[0, 2.0, 0], [2.0, 0, 0], [0, 0, 2.5]])  # rows: axis 0, 1, 2 directions (LPS)


def nrrd_geometry():
    aff = centred_affine(NRRD_DIRS.T, NRRD_SHAPE)
    return aff, aff[:3, 3]


def vec(v):
    return '(' + ','.join(('%g' % x) for x in v) + ')'


def nrrd_header(lines):
    return ('NRRD0004\n# synthetic phantom (File Preview)\n' + ''.join(l + '\n' for l in lines)).encode('ascii')


def mha_header(lines):
    return ''.join(l + '\n' for l in lines).encode('ascii')


def raw_bytes(vol, dtype):
    return np.asfortranarray(vol.astype(dtype)).tobytes(order='F')


# ---------------------------------------------------------------------------------------------------------

def main():
    files = {}
    # ---- DICOM ----
    series, _, _ = ct_series()
    files.update(series)

    # MR sagittal slice, implicit VR
    cols, rows = 192, 160
    a = np.eye(4)
    a[:3, 0] = [0, 1.0, 0]  # i (column): +y, column spacing 1.0
    a[:3, 1] = [0, 0, -1.2]  # j (row): -z, row spacing 1.2
    a[:3, 2] = [1.0, 0, 0]
    a[:3, 3] = [25.0, -96.0, 96.0]
    mr, _ = mr_values(a, (cols, rows, 1))
    e = patient_study('B', 'mr-slice', 'MR', 3, 'Phantom MR sagittal') + image_pixel(rows, cols, 16, 16, False) + [
        (0x00080008, 'CS', ['ORIGINAL', 'PRIMARY', 'M']),
        (0x00080016, 'UI', MR_CLASS),
        (0x00080018, 'UI', uid('mr-slice')),
        (0x00180050, 'DS', '1'),
        (0x00180087, 'DS', '3'),
        (0x00200013, 'IS', '1'),
        (0x00200032, 'DS', ds(25.0, -96.0, 96.0)),
        (0x00200037, 'DS', ['0', '1', '0', '0', '0', '-1']),
        (0x00200052, 'UI', uid('for:B')),
        (0x00280030, 'DS', ds(1.2, 1.0)),
        (0x00281050, 'DS', '1200'),
        (0x00281051, 'DS', '2400'),
        (0x7FE00010, 'OW', slice_of(mr, 0)),
    ]
    files['mr-slice.dcm'] = part10(e, TS_IMPLICIT)

    # raw implicit VR, no preamble / meta
    a = axial_affine(128, 1.5, (-96.0, -96.0, 28.0), 3.0)
    mr, _ = mr_values(a, (128, 128, 1))
    e = patient_study('B', 'mr-raw', 'MR', 4, 'Phantom MR raw') + image_pixel(128, 128, 16, 16, False) + [
        (0x00080008, 'CS', ['ORIGINAL', 'PRIMARY', 'M']),
        (0x00080016, 'UI', MR_CLASS),
        (0x00080018, 'UI', uid('mr-raw')),
        (0x00200013, 'IS', '1'),
        (0x00200032, 'DS', ds(-96.0, -96.0, 28.0)),
        (0x00200037, 'DS', ['1', '0', '0', '0', '1', '0']),
        (0x00280030, 'DS', ds(1.5, 1.5)),
        (0x7FE00010, 'OW', slice_of(mr, 0)),
    ]
    files['mr-raw-implicit.dcm'] = enc_dataset(e, 'ile')

    # Enhanced MR multi-frame, interleaved positions x time
    n, ns, sp, dz = 96, 12, 2.0, 4.0
    frames, per_frame = [], []
    vols = []
    for t in range(2):
        aff = axial_affine(n, sp, (-96.0, -96.0, -22.0), dz)
        v, _ = mr_values(aff, (n, n, ns), lesion_gain=1.0 if t == 0 else 1.8)
        vols.append(v)
    for f in range(ns * 2):
        s, t = f // 2, f % 2
        frames.append(slice_of(vols[t], s))
        per_frame.append([
            (0x00209111, 'SQ', SQ([[(0x00209056, 'SH', '1'), (0x00209057, 'UL', s + 1), (0x00209128, 'UL', t + 1), (0x00209157, 'UL', [s + 1, t + 1])]])),
            (0x00209113, 'SQ', SQ([[(0x00200032, 'DS', ds(-96.0, -96.0, -22.0 + dz * s))]])),
        ])
    shared = [[
        (0x00209116, 'SQ', SQ([[(0x00200037, 'DS', ['1', '0', '0', '0', '1', '0'])]])),
        (0x00289110, 'SQ', SQ([[(0x00180050, 'DS', ds(dz)), (0x00280030, 'DS', ds(sp, sp))]])),
        (0x00289145, 'SQ', SQ([[(0x00281052, 'DS', '0'), (0x00281053, 'DS', '1'), (0x00281054, 'LO', 'US')]])),
    ]]
    e = patient_study('C', 'mr-mf', 'MR', 5, 'Phantom enhanced MR (2 phases)') + image_pixel(n, n, 16, 16, False) + [
        (0x00080008, 'CS', ['ORIGINAL', 'PRIMARY', 'M', 'NONE']),
        (0x00080016, 'UI', ENH_MR_CLASS),
        (0x00080018, 'UI', uid('mr-mf')),
        (0x00200013, 'IS', '1'),
        (0x00200052, 'UI', uid('for:C')),
        (0x00280008, 'IS', str(ns * 2)),
        (0x00281050, 'DS', '1200'),
        (0x00281051, 'DS', '2600'),
        (0x52009229, 'SQ', SQ(shared)),
        (0x52009230, 'SQ', SQ(per_frame)),
        (0x7FE00010, 'OW', np.stack(frames)),
    ]
    files['mr-multiframe.dcm'] = part10(e, TS_EXPLICIT)

    # US cine RGB, planar
    W, H, NF = 160, 120, 8
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    planes = []
    for f in range(NF):
        r = np.hypot(xx - W / 2, yy - 4)
        ang = np.degrees(np.arctan2(xx - W / 2, yy - 4))
        sector = (r < 110) & (np.abs(ang) < 40)
        speck = (np.sin(r * 0.9 + f * 0.6) * np.cos(ang * 0.7) + 1) * 60
        blob = 90 * np.exp(-(((xx - 60 - 5 * f) ** 2 + (yy - 70) ** 2) / 120))
        g = np.where(sector, speck + blob, 0)
        R = np.clip(g + np.where(sector & (blob > 30), 80, 0), 0, 255).astype(np.uint8)
        G = np.clip(g, 0, 255).astype(np.uint8)
        B = np.clip(g + np.where(sector & (blob > 30), -40, 0) + np.where(~sector & (yy < 12), 200, 0), 0, 255).astype(np.uint8)
        planes.append(np.stack([R, G, B]))  # planar: R plane, G plane, B plane
    e = patient_study('E', 'us', 'US', 6, 'Phantom ultrasound cine') + image_pixel(H, W, 8, 8, False, 'RGB', 3) + [
        (0x00080016, 'UI', US_MF_CLASS),
        (0x00080018, 'UI', uid('us-cine')),
        (0x00181063, 'DS', '40'),
        (0x00200013, 'IS', '1'),
        (0x00280008, 'IS', str(NF)),
        (0x00280009, 'AT', 0x00181063),
    ]
    e = [x for x in e if x[0] != 0x00280006] + [(0x00280006, 'US', 1), (0x7FE00010, 'OB', np.stack(planes).astype(np.uint8))]
    files['us-cine-rgb.dcm'] = part10(e, TS_EXPLICIT)

    # RLE
    e, raw = ct_single('rle', TS_RLE, pixel_value=lambda r: Encap([rle_frame(r.view(np.uint16))], bot=False))
    files['ct-rle.dcm'] = part10(e, TS_RLE)
    frag = rle_frame(raw.view(np.uint16))
    hdr = struct.unpack('<16I', frag[:64])
    hi = unpackbits(frag[hdr[1]:hdr[2]], raw.size)
    lo = unpackbits(frag[hdr[2]:], raw.size)
    back = (np.frombuffer(hi, np.uint8).astype(np.uint16) << 8) | np.frombuffer(lo, np.uint8)
    assert np.array_equal(back.reshape(raw.shape), raw.view(np.uint16)), 'RLE round trip'

    # JPEG baseline, 2 frames 8-bit
    jframes = []
    for f, z in enumerate((27.0, 0.0)):
        aff = axial_affine(256, 0.75, (-96.0, -96.0, z), 3.0)
        hu, _ = ct_values(aff, (256, 256, 1))
        img = np.clip((slice_of(hu, 0).astype(np.float64) + 160) / 400 * 255, 0, 255).astype(np.uint8)
        buf = io.BytesIO()
        Image.fromarray(img, 'L').save(buf, 'JPEG', quality=90)
        jframes.append(buf.getvalue())
    e = patient_study('E', 'xa', 'XA', 7, 'Phantom X-ray angiography (JPEG)') + image_pixel(256, 256, 8, 8, False) + [
        (0x00080016, 'UI', XA_CLASS),
        (0x00080018, 'UI', uid('xa-jpeg')),
        (0x00200013, 'IS', '1'),
        (0x00280008, 'IS', '2'),
        (0x00281050, 'DS', '128'),
        (0x00281051, 'DS', '256'),
        (0x00282110, 'CS', '01'),
        (0x7FE00010, 'OB', Encap(jframes, bot=True)),
    ]
    files['xa-jpeg-baseline.dcm'] = part10(e, TS_JPEG_BASELINE)

    # JPEG lossless SV1, 12-bit unsigned
    holder = {}

    def jl(raw_):
        holder['raw'] = raw_
        holder['jpeg'] = ljpeg_encode(raw_.astype(np.int64), 12)
        return Encap([holder['jpeg']], bot=False)

    e, raw = ct_single('jpeg-lossless', TS_JPEG_LOSSLESS_SV1, pixel_value=jl, signed=False)
    files['ct-jpeg-lossless.dcm'] = part10(e, TS_JPEG_LOSSLESS_SV1)
    os.makedirs(os.path.join(ROOT, '.orca'), exist_ok=True)
    with open(os.path.join(ROOT, '.orca', 'ljpeg-check.bin'), 'wb') as f:
        f.write(holder['raw'].astype('<u2').tobytes())
    with open(os.path.join(ROOT, '.orca', 'ljpeg-check.jpg'), 'wb') as f:
        f.write(holder['jpeg'])

    # deflated, big endian
    e, _ = ct_single('deflate', TS_DEFLATE)
    files['ct-deflate.dcm'] = part10(e, TS_DEFLATE)
    e, _ = ct_single('bigendian', TS_BIG, n=64, sp=3.0)
    files['ct-bigendian.dcm'] = part10(e, TS_BIG)

    # palette colour label map
    aff = axial_affine(96, 2.0, (-96.0, -96.0, 27.0), 3.0)
    _, lab = ct_values(aff, (96, 96, 1))
    lut = np.zeros((3, 256), np.uint16)
    colours = {AIR: (0, 0, 0), BONE: (230, 230, 210), BRAIN: (200, 120, 120), VENTRICLE: (60, 120, 230), LESION: (250, 200, 40), MARK: (40, 220, 90), GREY: (170, 90, 160)}
    for k, (r, g, b) in colours.items():
        lut[:, k] = (r * 257, g * 257, b * 257)
    e = patient_study('E', 'palette', 'OT', 8, 'Phantom label map (palette)') + image_pixel(96, 96, 8, 8, False, 'PALETTE COLOR') + [
        (0x00080016, 'UI', SC_CLASS),
        (0x00080018, 'UI', uid('palette')),
        (0x00200013, 'IS', '1'),
        (0x00281101, 'US', [256, 0, 16]),
        (0x00281102, 'US', [256, 0, 16]),
        (0x00281103, 'US', [256, 0, 16]),
        (0x00281201, 'OW', lut[0]),
        (0x00281202, 'OW', lut[1]),
        (0x00281203, 'OW', lut[2]),
        (0x7FE00010, 'OB', slice_of(lab, 0).astype(np.uint8)),
    ]
    files['palette.dcm'] = part10(e, TS_EXPLICIT)

    # JPEG 2000 lossless (8-bit)
    aff = axial_affine(128, 1.5, (-96.0, -96.0, 27.0), 3.0)
    hu, _ = ct_values(aff, (128, 128, 1))
    img8 = np.clip((slice_of(hu, 0).astype(np.float64) + 160) / 400 * 255, 0, 255).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(img8, 'L').save(buf, 'JPEG2000', irreversible=False, no_jp2=True)
    e = patient_study('E', 'j2k', 'CT', 9, 'Phantom CT (JPEG 2000)') + image_pixel(128, 128, 8, 8, False) + [
        (0x00080016, 'UI', SC_CLASS),
        (0x00080018, 'UI', uid('j2k')),
        (0x00200013, 'IS', '1'),
        (0x7FE00010, 'OB', Encap([buf.getvalue()], bot=False)),
    ]
    files['ct-j2k.dcm'] = part10(e, TS_J2K_LOSSLESS)

    files.update(dicomdir_set())

    # broken: a CT slice cut in the middle of its pixel data
    e, _ = ct_single('broken', TS_EXPLICIT)
    whole = part10(e, TS_EXPLICIT)
    files['broken.dcm'] = whole[: len(whole) - 128 * 128]

    # ---- NIfTI ----
    shape = (80, 96, 64)
    pix = (1.5, 1.25, 1.75)
    t = math.radians(10)
    Rz = np.array([[math.cos(t), -math.sin(t), 0], [math.sin(t), math.cos(t), 0], [0, 0, 1]])
    R = Rz @ np.diag([-1.0, 1.0, 1.0])  # i -> patient left (-R), rotated 10 degrees about S
    aff = ras_affine(R @ np.diag(pix), shape)
    mr, _ = sample_ras(aff, shape)
    phantom_nii = nifti1(mr.astype(np.int16), aff, pix, ext=b'synthetic phantom')
    files['phantom.nii'] = phantom_nii
    files['broken.nii'] = phantom_nii[: int(len(phantom_nii) * 0.6)]
    np.save(os.path.join(ROOT, '.orca', 'phantom-nii-affine.npy'), aff)

    aff2 = ras_affine(np.diag(pix), shape)
    mr2, _ = sample_ras(aff2, shape)
    stored = ((mr2.astype(np.float64) + 100) / 2).astype(np.float32)
    files['phantom.nii.gz'] = gz(nifti1(stored, aff2, pix, qform=False, slope=2.0, inter=-100.0))

    s3, p3 = (64, 64, 40), (2.0, 2.0, 2.5)
    aff3 = ras_affine(np.diag(p3), s3)
    mr3, _ = sample_ras(aff3, s3)
    files['phantom-nifti2.nii'] = nifti2(np.clip(mr3 // 16, 0, 255).astype(np.uint8), aff3, p3)

    s4, p4 = (48, 48, 24), (4.0, 4.0, 5.0)
    aff4 = ras_affine(np.diag(p4), s4)
    base, _ = sample_ras(aff4, s4)
    x, y, z = world_grid(RAS_FROM_LPS @ aff4, s4)  # LPS
    blob = np.exp(-(((x - 20) ** 2 + (y + 10) ** 2 + (z - 10) ** 2) / (2 * 8.0 ** 2)))
    vols = [np.round(base + (400 if tt % 2 else 0) * blob).astype(np.int16) for tt in range(6)]
    files['fmri-4d.nii.gz'] = gz(nifti1(np.stack(vols, axis=3), aff4, p4, tr=2.0))

    s5, p5 = (32, 32, 16), (6.0, 6.0, 7.5)
    aff5 = ras_affine(np.diag(p5), s5)
    x, y, z = world_grid(RAS_FROM_LPS @ aff5, s5)
    lab = labels_lps(x, y, z)
    rgb = np.zeros(s5 + (3,), np.uint8)
    for k, c in colours.items():
        rgb[lab == k] = c
    files['rgb.nii'] = nifti1(rgb, aff5, p5, dtype_code=128)

    s6, p6 = (32, 32, 8), (6.0, 6.0, 12.0)
    aff6 = ras_affine(np.diag(p6), s6)
    mag, _ = sample_ras(aff6, s6)
    ii = np.indices(s6)[0]
    phase = ii * 0.2
    cplx = (mag.astype(np.float64) * np.exp(1j * phase)).astype(np.complex64)
    files['complex.nii'] = nifti1(cplx, aff6, p6)

    s7, p7 = (48, 48, 32), (4.0, 4.0, 5.0)
    aff7 = ras_affine(np.diag(p7), s7)
    mr7, _ = sample_ras(aff7, s7)
    hdr, img = nifti1(np.clip(mr7 // 16, 0, 255).astype(np.uint8), aff7, p7, qform=False, magic=b'ni1\0', vox_offset=0)
    files['analyze.hdr'] = hdr
    files['analyze.img'] = img

    # ---- NRRD ----
    naff, origin = nrrd_geometry()
    hu, _ = ct_values(naff, NRRD_SHAPE)
    mrn, _ = mr_values(naff, NRRD_SHAPE)
    common = ['dimension: 3', 'space: left-posterior-superior', 'sizes: 64 64 48',
              'space directions: ' + ' '.join(vec(d) for d in NRRD_DIRS), 'kinds: domain domain domain', 'space origin: ' + vec(origin)]
    raw_nrrd = nrrd_header(['type: short'] + common + ['endian: little', 'encoding: raw']) + b'\n' + raw_bytes(hu, '<i2')
    files['phantom-raw.nrrd'] = raw_nrrd
    files['broken.nrrd'] = raw_nrrd[: int(len(raw_nrrd) * 0.7)]
    files['phantom-gzip.nrrd'] = nrrd_header(['type: ushort'] + common + ['endian: big', 'encoding: gzip']) + b'\n' + gz(raw_bytes(mrn, '>u2'))
    files['phantom-bzip2.nrrd'] = nrrd_header(['type: float'] + common + ['endian: little', 'encoding: bzip2']) + b'\n' + bz2.compress(raw_bytes(mrn.astype(np.float32) / 1000, '<f4'), 9)
    sa = (16, 16, 8)
    aaff = centred_affine(np.diag([8.0, 8.0, 12.0]), sa)
    av, _ = mr_values(aaff, sa)
    av = np.clip(av // 16, 0, 255).astype(np.uint8)
    lines = []
    flat = av.ravel(order='F')
    for r in range(0, flat.size, 16):
        lines.append(' '.join(str(int(v)) for v in flat[r:r + 16]))
    files['phantom-ascii.nrrd'] = nrrd_header(['type: uchar', 'dimension: 3', 'space: left-posterior-superior', 'sizes: 16 16 8',
                                               'space directions: (8,0,0) (0,8,0) (0,0,12)', 'kinds: domain domain domain',
                                               'space origin: ' + vec(aaff[:3, 3]), 'encoding: ascii']) + b'\n' + ('\n'.join(lines) + '\n').encode('ascii')
    raff = centred_affine(np.diag(p5), s5)
    x, y, z = world_grid(raff, s5)
    lab = labels_lps(x, y, z)
    rgbn = np.zeros((3,) + s5, np.uint8)
    for k, c in colours.items():
        for ch in range(3):
            rgbn[ch][lab == k] = c[ch]
    files['rgb.nrrd'] = nrrd_header(['type: uchar', 'dimension: 4', 'space: left-posterior-superior', 'sizes: 3 32 32 16',
                                     'space directions: none (6,0,0) (0,6,0) (0,0,7.5)', 'kinds: RGB-color domain domain domain',
                                     'space origin: ' + vec(raff[:3, 3]), 'encoding: raw']) + b'\n' + np.asfortranarray(rgbn).tobytes(order='F')
    daff = centred_affine(np.diag([2.0, 2.0, 2.5]), NRRD_SHAPE)
    dhu, _ = ct_values(daff, NRRD_SHAPE)
    files['detached.nhdr'] = nrrd_header(['type: short', 'dimension: 3', 'space: left-posterior-superior', 'sizes: 64 64 48',
                                          'space directions: (2,0,0) (0,2,0) (0,0,2.5)', 'kinds: domain domain domain',
                                          'space origin: ' + vec(daff[:3, 3]), 'endian: little', 'encoding: raw', 'data file: detached.raw'])
    files['detached.raw'] = raw_bytes(dhu, '<i2')

    # ---- MetaImage ----
    def mhd(etype, datafile, transform, offset, extra=()):
        return mha_header(['ObjectType = Image', 'NDims = 3', 'BinaryData = True', 'BinaryDataByteOrderMSB = False'] + list(extra) + [
            'TransformMatrix = ' + ' '.join('%g' % v for v in transform), 'Offset = ' + ' '.join('%g' % v for v in offset),
            'CenterOfRotation = 0 0 0', 'AnatomicalOrientation = RAI', 'ElementSpacing = 2 2 2.5', 'DimSize = 64 64 48',
            'ElementType = ' + etype, 'ElementDataFile = ' + datafile])

    tm = NRRD_DIRS / np.array([[2.0], [2.0], [2.5]])  # unit direction of axis 0, 1, 2 (consecutive triples)
    files['phantom.mha'] = mhd('MET_SHORT', 'LOCAL', tm.ravel(), origin, ['CompressedData = False']) + raw_bytes(hu, '<i2')
    files['phantom.mhd'] = mhd('MET_USHORT', 'phantom.raw', np.eye(3).ravel(), daff[:3, 3], ['CompressedData = False'])
    dmr, _ = mr_values(daff, NRRD_SHAPE)
    files['phantom.raw'] = raw_bytes(dmr, '<u2')
    zdata = zlib.compress(raw_bytes(dmr.astype(np.float32) / 1000, '<f4'), 9)
    files['phantom-z.mhd'] = mhd('MET_FLOAT', 'phantom-z.zraw', np.eye(3).ravel(), daff[:3, 3], ['CompressedData = True', 'CompressedDataSize = %d' % len(zdata)])
    files['phantom-z.zraw'] = zdata
    files['missing.mhd'] = mhd('MET_SHORT', 'missing.raw', np.eye(3).ravel(), daff[:3, 3], ['CompressedData = False'])

    # ---- write ----
    total = 0
    for name, data in sorted(files.items()):
        p = os.path.join(OUT, *name.split('/'))
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'wb') as f:
            f.write(data)
        total += len(data)
    print('%d files, %.2f MB -> samples/medical/' % (len(files), total / 1048576))


if __name__ == '__main__':
    main()
