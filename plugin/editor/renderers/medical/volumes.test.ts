import { assert, test } from 'orca/testing'
import { RENDERERS, textType } from '../../app.ts'
import { LABELS, orientationOf, pixelToVoxel, planeGeometry, sliceSteps, voxelToPixel } from './geometry.ts'
import { colormapLut, downsampleMax, histogram, mipRender, percentile, renderSlice } from './kernels.ts'
import { isMetaImage, metaImageVolume, parseMetaHeader } from './metaimage.ts'
import { isNifti, niftiAffine, niftiVolume, parseNiftiHeader } from './nifti.ts'
import { MissingData, isNrrd, nrrdVolume, parseNrrdHeader, printf } from './nrrd.ts'
import { unpack } from './unpack.ts'
import { applyAffine, samplesOf, type VoxelArray } from './volume.ts'

const tr = (_ko: string, en: string): string => en
const enc = (s: string) => new TextEncoder().encode(s)
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const i16 = (v: number[], little = true) => {
  const b = new Uint8Array(v.length * 2)
  v.forEach((x, i) => new DataView(b.buffer).setInt16(i * 2, x, little))
  return b
}
const values = async (v: { frame(t: number): VoxelArray | Promise<VoxelArray> }, t = 0) => Array.from(await v.frame(t))
const near = (a: number[], b: number[], eps = 1e-5) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= eps)

// ---- routing ---------------------------------------------------------------------------------------------------

test('medical: text-mode routing of NRRD and MetaImage headers', () => {
  const t = (text: string) => textType('model3d', enc(text))
  assert.equal(t('NRRD0004\n# Complete NRRD file format specification at:\ntype: uchar\ndimension: 3\nsizes: 2 2 2\nencoding: ascii\n\n1 2 3 4 5 6 7 8\n'), 'nrrd')
  assert.equal(t('NRRD0005\ntype: short\ndimension: 3\nsizes: 64 64 48\nencoding: raw\ndata file: detached.raw\n'), 'nhdr')
  assert.equal(t('NRRD0004\ntype: short\ndimension: 3\nsizes: 64 64 48\nencoding: raw\ndatafile: LIST\na.raw\n'), 'nhdr')
  assert.equal(t('ObjectType = Image\nNDims = 3\nDimSize = 64 64 48\nElementType = MET_SHORT\nElementDataFile = phantom.raw\n'), 'mhd')
  assert.equal(t('ObjectType = Image\nNDims = 3\nDimSize = 4 4 4\nElementType = MET_UCHAR\nElementDataFile = LOCAL\n'), 'mha')
  assert.equal(t('NDims = 2\nDimSize = 4 4\nElementType = MET_UCHAR\nElementDataFile = x.raw\n'), 'mhd')
  // not misclassified: other model3d texts, and text that merely mentions the words
  assert.equal(t('ply\nformat ascii 1.0\n'), 'ply')
  assert.equal(t('v 0 0 0\nv 1 0 0\nf 1 2 3\n'), 'obj')
  assert.equal(t('# .PCD v0.7 - Point Cloud Data\nVERSION 0.7\nFIELDS x y z\nSIZE 4 4 4\nDATA ascii\n'), 'pcd')
  assert.notEqual(t('solid NRRD0004 cube\n facet normal 0 0 1\n'), 'nrrd')
  assert.notEqual(t('ObjectType = Scene\nNDims = 3\n'), 'mhd')
  for (const s of ['dcm', 'nii', 'nii.gz', 'nrrd', 'nhdr', 'mha', 'mhd', 'hdr']) assert.ok(RENDERERS[s], s)
})

// ---- NIfTI -----------------------------------------------------------------------------------------------------

interface NiiOpts {
  dims: number[]
  datatype: number
  bitpix: number
  pixdim?: number[]
  slope?: number
  inter?: number
  qform?: { code: number; quatern: number[]; offset: number[]; qfac?: number }
  srow?: number[]
  little?: boolean
  units?: number
}

function nifti1(o: NiiOpts, data: Uint8Array): Uint8Array {
  const h = new Uint8Array(352)
  const dv = new DataView(h.buffer)
  const le = o.little ?? true
  dv.setInt32(0, 348, le)
  dv.setInt16(40, o.dims.length, le)
  o.dims.forEach((d, i) => dv.setInt16(42 + i * 2, d, le))
  dv.setInt16(70, o.datatype, le)
  dv.setInt16(72, o.bitpix, le)
  const pd = o.pixdim ?? [1, 1, 1]
  dv.setFloat32(76, o.qform?.qfac ?? 1, le)
  pd.forEach((p, i) => dv.setFloat32(80 + i * 4, p, le))
  dv.setFloat32(108, 352, le)
  dv.setFloat32(112, o.slope ?? 0, le)
  dv.setFloat32(116, o.inter ?? 0, le)
  h[123] = o.units ?? 10 // mm, s
  if (o.qform) {
    dv.setInt16(252, o.qform.code, le)
    o.qform.quatern.forEach((q, i) => dv.setFloat32(256 + i * 4, q, le))
    o.qform.offset.forEach((q, i) => dv.setFloat32(268 + i * 4, q, le))
  }
  if (o.srow) {
    dv.setInt16(254, 2, le)
    o.srow.forEach((v, i) => dv.setFloat32(280 + i * 4, v, le))
  }
  h.set(enc('n+1\0'), 344)
  return cat(h, data)
}

const memory = (b: Uint8Array) => ({ size: b.length, read: async (o: number, n: number) => b.subarray(o, o + n) })

test('nifti: sform in RAS becomes an LPS affine; scl_slope/inter apply', async () => {
  const b = nifti1({ dims: [2, 3, 2], datatype: 4, bitpix: 16, pixdim: [2, 3, 4], slope: 2, inter: -100, srow: [2, 0, 0, 10, 0, 3, 0, 20, 0, 0, 4, 30] }, i16([...Array(12).keys()].map((x) => x * 10 - 50)))
  assert.ok(isNifti(b))
  const h = parseNiftiHeader(b, tr)
  assert.equal(niftiAffine(h).source, 'sform')
  const v = niftiVolume(h, memory(b), 352, tr)
  assert.deepEqual(v.dims, [2, 3, 2])
  assert.equal(v.space, 'RAS')
  assert.deepEqual(v.spacing, [2, 3, 4])
  assert.deepEqual([v.slope, v.intercept], [2, -100])
  // voxel (1, 2, 1) → RAS (12, 26, 34) → LPS (-12, -26, 34)
  assert.ok(near(applyAffine(v.affine, 1, 2, 1), [-12, -26, 34]))
  assert.deepEqual((await values(v)).slice(0, 3), [-50, -40, -30])
})

test('nifti: qform quaternion with qfac -1; big-endian headers; 4D frames', async () => {
  // identity rotation, qfac -1: k runs towards inferior
  const b = nifti1({ dims: [2, 2, 2, 3], datatype: 2, bitpix: 8, pixdim: [1, 1, 2, 1.5], qform: { code: 1, quatern: [0, 0, 0], offset: [0, 0, 0], qfac: -1 }, little: false }, new Uint8Array(24).map((_, i) => i))
  const h = parseNiftiHeader(b, tr)
  assert.equal(h.little, false)
  const a = niftiAffine(h)
  assert.equal(a.source, 'qform')
  assert.equal(a.m[10], -2)
  const v = niftiVolume(h, memory(b), 352, tr)
  assert.equal(v.frames, 3)
  assert.equal(v.frameStep, 1.5)
  assert.deepEqual(await values(v, 2), [16, 17, 18, 19, 20, 21, 22, 23])
  // the planes: k flipped, so the axial slice number 0 is the most inferior voxel plane k = 1
  const o = orientationOf(v.affine)
  assert.deepEqual(o.sign, [-1, -1, -1])
  const g = planeGeometry(v, o, 'axial')
  assert.equal(pixelToVoxel(g, 0, 0, 0)[2], 1)
})

test('nifti: gzip (.nii.gz) unpacks through the shared unpacker', async () => {
  if (typeof CompressionStream === 'undefined') return
  const b = nifti1({ dims: [2, 1, 1], datatype: 16, bitpix: 32 }, new Uint8Array(new Float32Array([1.5, -2]).buffer))
  const gz = new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
  const back = await unpack(gz, 'gzip')
  assert.deepEqual(await values(niftiVolume(parseNiftiHeader(back, tr), memory(back), 352, tr)), [1.5, -2])
  await assert.rejects(() => unpack(gz.subarray(0, 20), 'gzip'))
})

test('nifti: unsupported or broken headers fail with a reason', () => {
  assert.throws(() => parseNiftiHeader(new Uint8Array(100), tr))
  assert.throws(() => parseNiftiHeader(new Uint8Array(400), tr))
})

// ---- NRRD ------------------------------------------------------------------------------------------------------

test('nrrd: attached raw data, space directions and origin', async () => {
  const head = 'NRRD0004\n# comment\ntype: short\ndimension: 3\nsizes: 2 3 2\nencoding: raw\nendian: big\nspace: left-posterior-superior\nspace directions: (0,2,0) (2,0,0) (0,0,2.5)\nspace origin: (1,2,3)\nkey:=value\n\n'
  const b = cat(enc(head), i16([...Array(12).keys()].map((x) => x - 6), false))
  assert.ok(isNrrd(b))
  const h = parseNrrdHeader(b)
  assert.equal(h.fields.get('type'), 'short')
  const v = await nrrdVolume(b, h, async () => null, tr)
  assert.deepEqual(v.dims, [2, 3, 2])
  assert.deepEqual(v.spacing, [2, 2, 2.5])
  assert.ok(near(applyAffine(v.affine, 1, 1, 1), [3, 4, 5.5]))
  assert.deepEqual((await values(v)).slice(0, 4), [-6, -5, -4, -3])
  assert.ok(v.meta.some((r) => r.name === 'key' && r.value === 'value'))
  // the axial plane shows i (posterior) along the screen's y, j (left) along x
  const g = planeGeometry(v, orientationOf(v.affine), 'axial')
  assert.deepEqual([g.au, g.av, g.as], [1, 0, 2])
})

test('nrrd: ascii and gzip encodings; RAS space; detached data', async () => {
  const ascii = enc('NRRD0004\ntype: uchar\ndimension: 2\nsizes: 3 2\nencoding: ascii\n\n1 2 3\n4 5 6\n')
  const va = await nrrdVolume(ascii, parseNrrdHeader(ascii), async () => null, tr)
  assert.deepEqual(va.dims, [3, 2, 1])
  assert.deepEqual(await values(va), [1, 2, 3, 4, 5, 6])
  assert.equal(va.oriented, false)

  const ras = enc('NRRD0004\ntype: float\ndimension: 3\nsizes: 1 1 1\nencoding: ascii\nspace: RAS\nspace directions: (1,0,0) (0,1,0) (0,0,1)\nspace origin: (5,6,7)\n\n2.5\n')
  const vr = await nrrdVolume(ras, parseNrrdHeader(ras), async () => null, tr)
  assert.ok(near(applyAffine(vr.affine, 0, 0, 0), [-5, -6, 7]))
  assert.equal(vr.space, 'RAS')

  const det = enc('NRRD0004\ntype: uchar\ndimension: 3\nsizes: 2 2 1\nencoding: raw\ndata file: side.raw\n')
  const hd = parseNrrdHeader(det)
  assert.deepEqual(hd.dataFiles, ['side.raw'])
  await assert.rejects(() => nrrdVolume(det, hd, async () => null, tr), (e) => e instanceof MissingData && e.files[0] === 'side.raw')
  const got = await nrrdVolume(det, hd, async (n) => (n === 'side.raw' ? new Uint8Array([9, 8, 7, 6]) : null), tr)
  assert.deepEqual(await values(got), [9, 8, 7, 6])

  if (typeof CompressionStream !== 'undefined') {
    const gz = new Uint8Array(await new Response(new Blob([new Uint8Array([1, 2, 3, 4]) as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
    const b = cat(enc('NRRD0004\ntype: uchar\ndimension: 1\nsizes: 4\nencoding: gzip\n\n'), gz)
    assert.deepEqual(await values(await nrrdVolume(b, parseNrrdHeader(b), async () => null, tr)), [1, 2, 3, 4])
  }
  assert.equal(printf('slice%03d.raw', 7), 'slice007.raw')
  assert.throws(() => parseNrrdHeader(enc('NOT NRRD')))
})

// ---- MetaImage -------------------------------------------------------------------------------------------------

test('metaimage: inline data, TransformMatrix columns and Offset', async () => {
  const head = 'ObjectType = Image\nNDims = 3\nBinaryData = True\nBinaryDataByteOrderMSB = False\nTransformMatrix = 0 1 0 1 0 0 0 0 1\nOffset = 5 6 7\nElementSpacing = 2 3 4\nDimSize = 2 2 1\nElementType = MET_SHORT\nElementDataFile = LOCAL\n'
  const b = cat(enc(head), i16([-1, 0, 1, 2]))
  assert.ok(isMetaImage(b))
  const h = parseMetaHeader(b)
  const v = await metaImageVolume(b, h, async () => null, tr)
  assert.deepEqual(v.dims, [2, 2, 1])
  assert.deepEqual(v.spacing, [2, 3, 4])
  // the matrix lists each axis' direction: i → +y, j → +x
  assert.ok(near(applyAffine(v.affine, 1, 1, 0), [8, 8, 7]))
  assert.deepEqual(await values(v), [-1, 0, 1, 2])
})

test('metaimage: a missing data file names itself; zlib data files', async () => {
  const mhd = enc('ObjectType = Image\nNDims = 2\nDimSize = 2 2\nElementType = MET_UCHAR\nElementDataFile = gone.raw\n')
  await assert.rejects(() => metaImageVolume(mhd, parseMetaHeader(mhd), async () => null, tr), (e) => e instanceof MissingData && e.files[0] === 'gone.raw')
  if (typeof CompressionStream !== 'undefined') {
    const z = new Uint8Array(await new Response(new Blob([new Uint8Array([4, 3, 2, 1]) as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
    const zh = enc('ObjectType = Image\nNDims = 2\nDimSize = 2 2\nElementType = MET_UCHAR\nCompressedData = True\nElementDataFile = d.zraw\n')
    const v = await metaImageVolume(zh, parseMetaHeader(zh), async (n) => (n === 'd.zraw' ? z : null), tr)
    assert.deepEqual(await values(v), [4, 3, 2, 1])
  }
})

// ---- geometry and kernels --------------------------------------------------------------------------------------

test('geometry: radiological planes from LPS and RAS-ordered voxels', () => {
  const vol = { dims: [4, 5, 6] as [number, number, number], spacing: [1, 2, 3] as [number, number, number] }
  const lps = [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1]
  const o = orientationOf(lps)
  const ax = planeGeometry(vol, o, 'axial')
  assert.deepEqual([ax.width, ax.height, ax.slices, ax.du, ax.dv, ax.ds], [4, 5, 6, 1, 1, 1])
  const cor = planeGeometry(vol, o, 'coronal')
  assert.deepEqual([cor.au, cor.av, cor.as, cor.dv], [0, 2, 1, -1])
  // i towards the right (RAS-like voxel order): the axial x runs against i
  const ras = [-1, 0, 0, 0, 0, -2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1]
  const g = planeGeometry(vol, orientationOf(ras), 'axial')
  assert.deepEqual([g.du, g.dv], [-1, -1])
  for (const p of [[0, 0, 0], [3, 4, 5], [1, 2, 3]]) {
    const px = voxelToPixel(g, p)
    assert.deepEqual(pixelToVoxel(g, px.x, px.y, px.s), p)
  }
  const st = sliceSteps(g, vol.dims, 0)
  assert.equal(st.base, 3 + 4 * 4)
  assert.deepEqual([st.stepU, st.stepV], [-1, -4])
  assert.deepEqual(LABELS.axial, ['R', 'L', 'A', 'P'])
  // 30° oblique: still the nearest axes
  const c = Math.cos(Math.PI / 6)
  const s = Math.sin(Math.PI / 6)
  const ob = orientationOf([c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  assert.deepEqual(ob.axisOf, [0, 1, 2])
  assert.ok(Math.abs(ob.obliqueDeg - 30) < 1e-6)
})

test('kernels: slice rendering through the raw-value table equals the direct path', () => {
  const lut = colormapLut('grey')
  assert.equal(lut[0] >>> 0, 0xff000000)
  assert.equal(lut[255] >>> 0, 0xffffffff)
  assert.equal(colormapLut('inverted')[0] >>> 0, 0xffffffff)
  const raw = [-1024, -500, 0, 40, 240, 3000]
  const m = { slope: 1, intercept: 0, lo: -160, hi: 240, lut }
  const a = new Uint32Array(6)
  const b = new Uint32Array(6)
  renderSlice(new Int16Array(raw), 1, 0, 1, 3, 3, 2, m, a)
  renderSlice(new Float32Array(raw), 1, 0, 1, 3, 3, 2, m, b)
  assert.deepEqual(Array.from(a), Array.from(b))
  assert.equal(a[0] & 0xff, 0)
  assert.equal(a[5] & 0xff, 255)
  // RGB: per channel, colour map ignored
  const rgb = new Uint32Array(1)
  renderSlice(new Uint8Array([255, 0, 128]), 3, 0, 1, 1, 1, 1, { slope: 1, intercept: 0, lo: 0, hi: 255, lut }, rgb)
  assert.equal(rgb[0] >>> 0, (0xff000000 | (128 << 16) | 255) >>> 0)
})

test('kernels: max pooling, MIP, histogram and percentiles', () => {
  const dims: [number, number, number] = [4, 4, 4]
  const src = new Int16Array(64).map((_, i) => i)
  const d = downsampleMax(src, 1, dims, 2, -10, 2)
  assert.deepEqual(d.dims, [2, 2, 2])
  assert.deepEqual(d.factor, [2, 2, 2])
  assert.equal(d.data[0], (1 + 4 + 16) * 2 - 10)
  assert.equal(d.data[7], 63 * 2 - 10)
  // negative slope: the max of display values is the min of raw values
  assert.equal(downsampleMax(src, 1, dims, -1, 0, 2).data[0], 0)
  const vol = new Float32Array(8).fill(0)
  vol[7] = 5
  const img = mipRender(vol, [2, 2, 2], [1, 0, 0, 0, 1, 0, 0, 0, 1], [1, 1, 1], 4, 4)
  assert.equal(img.length, 16)
  assert.equal(Math.max(...img), 5)
  const hist = histogram(src, 1, 1, 0, 0, 64, 64)
  assert.equal(hist.reduce((s, x) => s + x, 0), 64)
  assert.ok(Math.abs(percentile(hist, 0, 64, 0.5) - 32) <= 1)
  assert.deepEqual(Array.from(samplesOf(new Uint8Array([0, 1, 0, 2]), 0, 2, 'u16', false)), [1, 2])
})
