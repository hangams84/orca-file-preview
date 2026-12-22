import { assert, test } from 'orca/testing'
import { dicomDirTree, dicomMeta, dicomVolume, isDicomDir, recordFiles, seriesKey } from './dicom.ts'
import { T, TS, num, readDicom, seq, str, tagInfo, uidName } from './dicom-parse.ts'
import { pixelInfo, unpackBits, unsupportedReason } from './dicom-pixels.ts'
import type { VoxelArray } from './volume.ts'

const tr = (_ko: string, en: string): string => en

// ---- a tiny DICOM writer (test data only) ----------------------------------------------------------------------

type El = [number, number, string, Uint8Array | El[][] | string | number[]]
const LONG = new Set(['OB', 'OW', 'SQ', 'UN', 'UT', 'UC', 'UR', 'OF', 'OD', 'OL'])
const enc = (s: string) => new TextEncoder().encode(s)

function valueOf(vr: string, v: Exclude<El[3], El[][]>, little: boolean): Uint8Array {
  if (v instanceof Uint8Array) return v
  if (typeof v === 'string') {
    const b = enc(v)
    if (b.length % 2 === 0) return b
    const out = new Uint8Array(b.length + 1)
    out.set(b)
    out[b.length] = vr === 'UI' || vr === 'OB' ? 0 : 0x20
    return out
  }
  const size = vr === 'US' || vr === 'SS' ? 2 : 4
  const out = new Uint8Array(v.length * size)
  const dv = new DataView(out.buffer)
  v.forEach((x, i) => {
    if (vr === 'US') dv.setUint16(i * 2, x, little)
    else if (vr === 'SS') dv.setInt16(i * 2, x, little)
    else if (vr === 'FL') dv.setFloat32(i * 4, x, little)
    else dv.setUint32(i * 4, x, little)
  })
  return out
}

/** Encodes elements (sorted by the caller); a sequence value is a list of items, `undefined` lengths when asked. */
function dataSet(els: El[], o: { explicit: boolean; little: boolean; undefinedSeq?: boolean }): Uint8Array {
  const parts: Uint8Array[] = []
  const u16 = (x: number) => {
    const b = new Uint8Array(2)
    new DataView(b.buffer).setUint16(0, x, o.little)
    return b
  }
  const u32 = (x: number) => {
    const b = new Uint8Array(4)
    new DataView(b.buffer).setUint32(0, x >>> 0, o.little)
    return b
  }
  const header = (g: number, e: number, vr: string, len: number) => {
    parts.push(u16(g), u16(e))
    if (!o.explicit) parts.push(u32(len))
    else if (LONG.has(vr)) parts.push(enc(vr), new Uint8Array(2), u32(len))
    else parts.push(enc(vr), u16(len))
  }
  for (const [g, e, vr, v] of els) {
    if (vr === 'SQ') {
      const items = (v as El[][]).map((it) => dataSet(it, o))
      if (o.undefinedSeq) {
        header(g, e, vr, 0xffffffff)
        for (const it of items) parts.push(u16(0xfffe), u16(0xe000), u32(0xffffffff), it, u16(0xfffe), u16(0xe00d), u32(0))
        parts.push(u16(0xfffe), u16(0xe0dd), u32(0))
      } else {
        header(g, e, vr, items.reduce((s, it) => s + it.length + 8, 0))
        for (const it of items) parts.push(u16(0xfffe), u16(0xe000), u32(it.length), it)
      }
      continue
    }
    const b = valueOf(vr, v as Exclude<El[3], El[][]>, o.little)
    header(g, e, vr, b.length)
    parts.push(b)
  }
  return cat(parts)
}

function cat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** A Part 10 file: preamble, DICM, the meta group (explicit LE) and the data set in the transfer syntax. */
function part10(ts: string, els: El[], undefinedSeq = false): Uint8Array {
  const metaBody = dataSet([[0x0002, 0x0001, 'OB', new Uint8Array([0, 1])], [0x0002, 0x0010, 'UI', ts]], { explicit: true, little: true })
  const meta = cat([dataSet([[0x0002, 0x0000, 'UL', [metaBody.length]]], { explicit: true, little: true }), metaBody])
  const explicit = ts !== TS.implicitLE
  const little = ts !== TS.explicitBE
  return cat([new Uint8Array(128), enc('DICM'), meta, dataSet(els, { explicit, little, undefinedSeq })])
}

function words(values: number[], little = true): Uint8Array {
  const b = new Uint8Array(values.length * 2)
  const dv = new DataView(b.buffer)
  values.forEach((v, i) => dv.setUint16(i * 2, v & 0xffff, little))
  return b
}

/** A 4×3 CT slice (12-bit signed stored in 16) at z, with stored values `base + i + 10·j`. */
function ctSlice(z: number, instance: number, base: number, ts = TS.explicitLE): Uint8Array {
  const px = Array.from({ length: 12 }, (_, n) => base + (n % 4) + 10 * Math.floor(n / 4))
  return part10(ts, [
    [0x0008, 0x0060, 'CS', 'CT'],
    [0x0010, 0x0010, 'PN', 'ANON^PHANTOM'],
    [0x0020, 0x000e, 'UI', '2.25.1'],
    [0x0020, 0x0013, 'IS', String(instance)],
    [0x0020, 0x0032, 'DS', `-3\\-2\\${z}`],
    [0x0020, 0x0037, 'DS', '1\\0\\0\\0\\1\\0'],
    [0x0028, 0x0002, 'US', [1]],
    [0x0028, 0x0004, 'CS', 'MONOCHROME2'],
    [0x0028, 0x0010, 'US', [3]],
    [0x0028, 0x0011, 'US', [4]],
    [0x0028, 0x0030, 'DS', '0.5\\0.75'],
    [0x0028, 0x0100, 'US', [16]],
    [0x0028, 0x0101, 'US', [12]],
    [0x0028, 0x0102, 'US', [11]],
    [0x0028, 0x0103, 'US', [1]],
    [0x0028, 0x1050, 'DS', '40\\-600'],
    [0x0028, 0x1051, 'DS', '400\\1500'],
    [0x0028, 0x1052, 'DS', '-1024'],
    [0x0028, 0x1053, 'DS', '1'],
    [0x7fe0, 0x0010, 'OW', words(px, ts !== TS.explicitBE)]
  ])
}

async function frame0(v: { frame(t: number): VoxelArray | Promise<VoxelArray> }): Promise<number[]> {
  return Array.from(await v.frame(0))
}

// ---- tests -----------------------------------------------------------------------------------------------------

test('dicom: the dictionary knows the common tags, repeating groups and UIDs', () => {
  assert.deepEqual(tagInfo(T(0x0010, 0x0010)), ['PN', 'PatientName'])
  assert.deepEqual(tagInfo(T(0x0028, 0x1050)), ['DS', 'WindowCenter'])
  assert.equal(tagInfo(T(0x6002, 0x3000))?.[1], 'OverlayData')
  assert.equal(uidName('1.2.840.10008.1.2.4.70'), 'JPEG Lossless, Non-Hierarchical, First-Order Prediction (Process 14 [Selection Value 1])')
  assert.equal(uidName('1.2.840.10008.5.1.4.1.1.2'), 'CT Image Storage')
})

test('dicom: Part 10 explicit VR little endian, values and rescale', async () => {
  const f = await readDicom(ctSlice(5, 1, 0x0ff0))
  assert.equal(f.part10, true)
  assert.equal(f.transferSyntax, TS.explicitLE)
  assert.equal(str(f.ds, T(0x0010, 0x0010)), 'ANON^PHANTOM')
  assert.equal(num(f.ds, T(0x0028, 0x0010)), 3)
  const v = await dicomVolume([f], tr)
  assert.deepEqual(v.dims, [4, 3, 1])
  assert.equal(v.intercept, -1024)
  assert.equal(v.unit, 'HU')
  assert.deepEqual(v.windows.map((w) => [w.center, w.width]), [[40, 400], [-600, 1500]])
  // 12-bit signed: 0x0ff0 → -16 (sign bit 11 set), and the upper bits are ignored
  const px = await frame0(v)
  assert.equal(px[0], -16)
  assert.equal(px[1], -15)
  assert.deepEqual(v.spacing.slice(0, 2), [0.75, 0.5]) // PixelSpacing is row\column: i (columns) step 0.75
})

test('dicom: a series sorts by position along the normal, not by InstanceNumber', async () => {
  // InstanceNumber increases while z decreases
  const files = await Promise.all([ctSlice(6, 1, 300), ctSlice(0, 3, 100), ctSlice(3, 2, 200)].map((b) => readDicom(b)))
  const v = await dicomVolume(files, tr)
  assert.deepEqual(v.dims, [4, 3, 3])
  assert.equal(v.spacing[2], 3)
  const px = await frame0(v)
  assert.deepEqual([px[0], px[12], px[24]], [100, 200, 300])
  // affine: origin at the lowest slice, k along +z
  assert.deepEqual([v.affine[3], v.affine[7], v.affine[11]], [-3, -2, 0])
  assert.equal(v.affine[10], 3)
  assert.equal(v.oriented, true)
})

test('dicom: implicit VR, raw data sets without a preamble, and big endian', async () => {
  const els: El[] = [
    [0x0008, 0x0060, 'CS', 'MR'],
    [0x0010, 0x0010, 'PN', 'ANON^PHANTOM'],
    [0x0028, 0x0010, 'US', [1]],
    [0x0028, 0x0011, 'US', [2]],
    [0x0028, 0x0100, 'US', [16]],
    [0x0028, 0x0101, 'US', [16]],
    [0x7fe0, 0x0010, 'OW', words([1000, 2000])]
  ]
  const raw = await readDicom(dataSet(els, { explicit: false, little: true }))
  assert.equal(raw.part10, false)
  assert.equal(str(raw.ds, T(0x0008, 0x0060)), 'MR')
  assert.deepEqual(await frame0(await dicomVolume([raw], tr)), [1000, 2000])
  const be = await readDicom(ctSlice(0, 1, 7, TS.explicitBE))
  assert.equal(be.ds.little, false)
  assert.equal((await frame0(await dicomVolume([be], tr)))[5], 7 + 1 + 10)
  const imp = await readDicom(ctSlice(0, 1, 9, TS.implicitLE))
  assert.equal(imp.ds.explicit, false)
  assert.equal((await frame0(await dicomVolume([imp], tr)))[0], 9)
})

test('dicom: sequences of defined and undefined length, private tags, the tag table', async () => {
  for (const undef of [false, true]) {
    const b = part10(
      TS.explicitLE,
      [
        [0x0008, 0x0060, 'CS', 'OT'],
        [0x0008, 0x1140, 'SQ', [[[0x0008, 0x1150, 'UI', '1.2.3'], [0x0008, 0x1155, 'UI', '2.25.7']], [[0x0008, 0x1155, 'UI', '2.25.8']]]],
        [0x0009, 0x0010, 'LO', 'FP PHANTOM'],
        [0x0009, 0x1001, 'LO', 'private value'],
        [0x0010, 0x0010, 'PN', 'ANON^PHANTOM']
      ],
      undef
    )
    const f = await readDicom(b)
    const items = seq(f.ds, T(0x0008, 0x1140))
    assert.equal(items.length, 2)
    assert.equal(str(items[1], T(0x0008, 0x1155)), '2.25.8')
    assert.equal(str(f.ds, T(0x0010, 0x0010)), 'ANON^PHANTOM')
    const rows = dicomMeta(f)
    const nested = rows.find((r) => r.name === 'ReferencedSOPInstanceUID')
    assert.equal(nested?.depth, 2) // sequence 0, its item row 1, the item's elements 2
    assert.ok(rows.some((r) => r.name === 'Item 2' && r.depth === 1))
    assert.ok(rows.some((r) => r.tag === '(0009,1001)' && r.value === 'private value'))
    assert.equal(unsupportedReason(pixelInfo(f), f.transferSyntax, tr), 'This DICOM file has no image (Pixel Data).')
  }
})

test('dicom: RLE lossless frames (PackBits segments, high byte first)', async () => {
  // 2×2 16-bit: values 0x0102, 0x0304, 0x0506, 0x0708 → segment 0 high bytes, segment 1 low bytes
  const seg = (b: number[]) => [b.length - 1, ...b]
  const s0 = seg([1, 3, 5, 7])
  const s1 = [-4 & 0xff, 9] // a run: 9 repeated 5 times (only 4 used)
  const head = new Uint8Array(64)
  const hv = new DataView(head.buffer)
  hv.setUint32(0, 2, true)
  hv.setUint32(4, 64, true)
  hv.setUint32(8, 64 + s0.length, true)
  const frame = cat([head, new Uint8Array(s0), new Uint8Array(s1)])
  const padded = frame.length % 2 ? cat([frame, new Uint8Array(1)]) : frame
  const u32 = (x: number) => new Uint8Array(new Uint32Array([x]).buffer)
  const u16 = (x: number) => new Uint8Array(new Uint16Array([x]).buffer)
  const pixel = cat([
    u16(0x7fe0), u16(0x0010), enc('OB'), new Uint8Array(2), u32(0xffffffff),
    u16(0xfffe), u16(0xe000), u32(0),
    u16(0xfffe), u16(0xe000), u32(padded.length), padded,
    u16(0xfffe), u16(0xe0dd), u32(0)
  ])
  const b = cat([
    part10('1.2.840.10008.1.2.5', [
      [0x0028, 0x0002, 'US', [1]],
      [0x0028, 0x0004, 'CS', 'MONOCHROME2'],
      [0x0028, 0x0010, 'US', [2]],
      [0x0028, 0x0011, 'US', [2]],
      [0x0028, 0x0100, 'US', [16]],
      [0x0028, 0x0101, 'US', [16]],
      [0x0028, 0x0103, 'US', [0]]
    ]),
    pixel
  ])
  const f = await readDicom(b)
  assert.equal(pixelInfo(f).codec, 'rle')
  assert.deepEqual(await frame0(await dicomVolume([f], tr)), [0x0109, 0x0309, 0x0509, 0x0709])
  assert.deepEqual(Array.from(unpackBits(new Uint8Array([2, 1, 2, 3, 0xfe, 4]), 0, 6, 6)), [1, 2, 3, 4, 4, 4])
})

test('dicom: unsupported codecs are named, not decoded', async () => {
  const f = await readDicom(part10('1.2.840.10008.1.2.4.90', [
    [0x0028, 0x0010, 'US', [2]],
    [0x0028, 0x0011, 'US', [2]],
    [0x0028, 0x0100, 'US', [8]]
  ]))
  // pixel data present as a native element: the TS still decides
  const withPixels = await readDicom(cat([part10('1.2.840.10008.1.2.4.90', [[0x0028, 0x0010, 'US', [2]], [0x0028, 0x0011, 'US', [2]], [0x0028, 0x0100, 'US', [8]]]), dataSet([[0x7fe0, 0x0010, 'OB', new Uint8Array(4)]], { explicit: true, little: true })]))
  assert.match(unsupportedReason(pixelInfo(withPixels), withPixels.transferSyntax, tr) ?? '', /JPEG 2000/)
  assert.equal(f.transferSyntax, '1.2.840.10008.1.2.4.90')
})

test('dicom: deflated data sets are inflated', async () => {
  if (typeof CompressionStream === 'undefined') return
  const body = dataSet([[0x0008, 0x0060, 'CS', 'CT'], [0x0010, 0x0010, 'PN', 'ANON^PHANTOM']], { explicit: true, little: true })
  const packed = new Uint8Array(await new Response(new Blob([body as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
  const head = part10(TS.deflatedLE, [])
  const f = await readDicom(cat([head, packed]))
  assert.equal(f.deflated, true)
  assert.equal(str(f.ds, T(0x0010, 0x0010)), 'ANON^PHANTOM')
})

test('dicom: a truncated file keeps what was read', async () => {
  const b = ctSlice(0, 1, 5)
  const f = await readDicom(b.subarray(0, b.length - 10))
  assert.equal(f.truncated, true)
  assert.equal(str(f.ds, T(0x0010, 0x0010)), 'ANON^PHANTOM')
  await assert.rejects(() => readDicom(enc('just some text that is not DICOM at all')))
})

test('dicom: DICOMDIR records and their files', async () => {
  const rec = (type: string, extra: El[]): El[] => [[0x0004, 0x1400, 'UL', [0]], [0x0004, 0x1410, 'US', [0xffff]], [0x0004, 0x1420, 'UL', [0]], [0x0004, 0x1430, 'CS', type], ...extra]
  const b = part10(TS.explicitLE, [
    [0x0004, 0x1130, 'CS', 'PHANTOM'],
    [0x0004, 0x1220, 'SQ', [
      rec('PATIENT', [[0x0010, 0x0010, 'PN', 'ANON^PHANTOM']]),
      rec('STUDY', [[0x0008, 0x1030, 'LO', 'HEAD']]),
      rec('SERIES', [[0x0008, 0x0060, 'CS', 'CT']]),
      rec('IMAGE', [[0x0004, 0x1500, 'CS', 'DICOM\\SE1\\IM1'], [0x0020, 0x0013, 'IS', '1']]),
      rec('IMAGE', [[0x0004, 0x1500, 'CS', 'DICOM\\SE1\\IM2'], [0x0020, 0x0013, 'IS', '2']])
    ]]
  ])
  const f = await readDicom(b)
  assert.ok(isDicomDir(f))
  const tree = dicomDirTree(f)
  assert.equal(tree.length, 1)
  assert.equal(tree[0].type, 'PATIENT')
  const series = tree[0].children[0].children[0]
  assert.equal(series.type, 'SERIES')
  assert.deepEqual(recordFiles(series), ['DICOM/SE1/IM1', 'DICOM/SE1/IM2'])
})

test('dicom: series keys', async () => {
  assert.equal(seriesKey(await readDicom(ctSlice(0, 1, 5))).uid, '2.25.1')
})
