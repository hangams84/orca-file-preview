/** NIfTI-1 and NIfTI-2 (single .nii, gzip-compressed .nii.gz, and the .hdr/.img pair, also ANALYZE 7.5):
 *  every datatype (complex as magnitude, RGB/RGBA as colour, 64-bit integers as float), scl_slope/scl_inter,
 *  orientation from sform, else qform, else pixdim; dim[4] time points and dim[5] vector components as frames;
 *  header extensions listed. The voxel data may be read by range (File Preview panel), one frame at a time. */
import { flipXY, fmtNum, MedError, samplesOf, scaleAffine, type MetaRow, type SampleKind, type Volume, type VoxelArray } from './volume.ts'

type Tr = (ko: string, en: string) => string

export interface NiftiHeader {
  version: 1 | 2
  little: boolean
  /** dim[0..7] */
  dim: number[]
  datatype: number
  bitpix: number
  pixdim: number[]
  voxOffset: number
  sclSlope: number
  sclInter: number
  calMin: number
  calMax: number
  qformCode: number
  sformCode: number
  quatern: [number, number, number]
  qoffset: [number, number, number]
  srow: number[]
  xyztUnits: number
  intentCode: number
  intentName: string
  descrip: string
  auxFile: string
  magic: string
  /** 'n+1'/'n+2': data in the same file; 'ni1'/'ni2': in the .img; '' ANALYZE 7.5 */
  single: boolean
  extensions: { code: number; size: number; text: string }[]
  headerSize: number
}

/** Datatype codes → sample kind, components, name. */
const TYPES: Record<number, [SampleKind, number, string]> = {
  2: ['u8', 1, 'uint8'],
  4: ['i16', 1, 'int16'],
  8: ['i32', 1, 'int32'],
  16: ['f32', 1, 'float32'],
  32: ['f32', 2, 'complex64'],
  64: ['f64', 1, 'float64'],
  128: ['u8', 3, 'RGB24'],
  256: ['i8', 1, 'int8'],
  512: ['u16', 1, 'uint16'],
  768: ['u32', 1, 'uint32'],
  1024: ['i64', 1, 'int64'],
  1280: ['u64', 1, 'uint64'],
  1792: ['f64', 2, 'complex128'],
  2304: ['u8', 4, 'RGBA32']
}
const UNSUPPORTED: Record<number, string> = { 1: 'binary', 1536: 'float128', 2048: 'complex256' }

const EXT_CODES: Record<number, string> = { 2: 'DICOM', 4: 'AFNI', 6: 'comment', 8: 'XCEDE', 10: 'jimdiminfo', 12: 'workflow_fwds', 14: 'FreeSurfer', 16: 'pypickle', 18: 'MIND_ident', 20: 'b_value', 22: 'spherical_direction', 24: 'DT_component', 26: 'SHC_degreeorder', 28: 'voxbo', 30: 'Caret', 32: 'CIfTI', 34: 'VariableFrameTiming', 38: 'Eval', 40: 'MATLAB', 42: 'Quantiphyse', 44: 'MRS' }

/** True when the bytes start with a NIfTI-1/2 or ANALYZE header (either byte order). */
export function isNifti(b: Uint8Array): boolean {
  if (b.length < 4) return false
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const s = dv.getInt32(0, true)
  return s === 348 || s === 540 || dv.getInt32(0, false) === 348 || dv.getInt32(0, false) === 540
}

export function parseNiftiHeader(b: Uint8Array, tr: Tr): NiftiHeader {
  if (b.length < 348) throw truncated(tr)
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let little = true
  let size = dv.getInt32(0, true)
  if (size !== 348 && size !== 540) {
    little = false
    size = dv.getInt32(0, false)
  }
  if (size !== 348 && size !== 540) throw new MedError('nifti-not-nifti', 'NIfTI 헤더가 아닙니다 (sizeof_hdr가 348/540이 아님).', 'Not a NIfTI header (sizeof_hdr is not 348 or 540).')
  const str = (o: number, n: number) => new TextDecoder('latin1').decode(b.subarray(o, o + n)).replace(/\0.*$/s, '').trim()
  const f32 = (o: number) => dv.getFloat32(o, little)
  const f64 = (o: number) => dv.getFloat64(o, little)
  const i16 = (o: number) => dv.getInt16(o, little)
  const i32 = (o: number) => dv.getInt32(o, little)
  const i64 = (o: number) => Number(dv.getBigInt64(o, little))
  let h: NiftiHeader
  if (size === 348) {
    h = {
      version: 1,
      little,
      dim: Array.from({ length: 8 }, (_, i) => i16(40 + i * 2)),
      intentCode: i16(68),
      datatype: i16(70),
      bitpix: i16(72),
      pixdim: Array.from({ length: 8 }, (_, i) => f32(76 + i * 4)),
      voxOffset: f32(108),
      sclSlope: f32(112),
      sclInter: f32(116),
      calMax: f32(124),
      calMin: f32(128),
      xyztUnits: b[123],
      descrip: str(148, 80),
      auxFile: str(228, 24),
      qformCode: i16(252),
      sformCode: i16(254),
      quatern: [f32(256), f32(260), f32(264)],
      qoffset: [f32(268), f32(272), f32(276)],
      srow: Array.from({ length: 12 }, (_, i) => f32(280 + i * 4)),
      intentName: str(328, 16),
      magic: str(344, 4),
      single: false,
      extensions: [],
      headerSize: 348
    }
  } else {
    if (b.length < 540) throw truncated(tr)
    h = {
      version: 2,
      little,
      magic: str(4, 8),
      datatype: i16(12),
      bitpix: i16(14),
      dim: Array.from({ length: 8 }, (_, i) => i64(16 + i * 8)),
      pixdim: Array.from({ length: 8 }, (_, i) => f64(104 + i * 8)),
      voxOffset: i64(168),
      sclSlope: f64(176),
      sclInter: f64(184),
      calMax: f64(192),
      calMin: f64(200),
      descrip: str(240, 80),
      auxFile: str(320, 24),
      qformCode: i32(344),
      sformCode: i32(348),
      quatern: [f64(352), f64(360), f64(368)],
      qoffset: [f64(376), f64(384), f64(392)],
      srow: Array.from({ length: 12 }, (_, i) => f64(400 + i * 8)),
      xyztUnits: i32(500),
      intentCode: i32(504),
      intentName: str(508, 16),
      single: false,
      extensions: [],
      headerSize: 540
    }
  }
  h.single = h.magic === 'n+1' || h.magic === 'n+2'
  // extensions: 4 bytes after the header; flag byte 0 set → esize/ecode records up to vox_offset
  const hs = h.headerSize
  if (b.length >= hs + 4 && b[hs] !== 0) {
    let p = hs + 4
    const end = h.single ? Math.min(b.length, h.voxOffset) : b.length
    while (p + 8 <= end && h.extensions.length < 64) {
      const esize = i32(p)
      const ecode = i32(p + 4)
      if (esize < 16 || esize % 16 !== 0 || p + esize > end) break
      const body = b.subarray(p + 8, p + esize)
      const printable = body.every((c) => c === 0 || c === 9 || c === 10 || c === 13 || (c >= 0x20 && c < 0x7f) || c >= 0x80)
      h.extensions.push({ code: ecode, size: esize, text: printable ? new TextDecoder().decode(body).replace(/\0+$/, '').slice(0, 2000) : '' })
      p += esize
    }
  }
  const nd = h.dim[0]
  if (!(nd >= 1 && nd <= 7)) throw new MedError('nifti-dims', `dim[0]=${nd}: 차원 수가 잘못되었습니다.`, `dim[0]=${nd}: invalid number of dimensions.`)
  for (let i = 1; i <= nd; i++) if (!(h.dim[i] >= 1)) throw new MedError('nifti-dims', `dim[${i}]=${h.dim[i]}: 크기가 잘못되었습니다.`, `dim[${i}]=${h.dim[i]}: invalid size.`)
  if (UNSUPPORTED[h.datatype]) throw new MedError('nifti-datatype', `datatype ${UNSUPPORTED[h.datatype]}은 지원하지 않습니다.`, `Datatype ${UNSUPPORTED[h.datatype]} is not supported.`)
  if (!TYPES[h.datatype]) throw new MedError('nifti-datatype', `알 수 없는 datatype ${h.datatype}입니다.`, `Unknown datatype ${h.datatype}.`)
  return h
}

const truncated = (tr: Tr) => new MedError('nifti-truncated', tr('NIfTI 파일이 잘렸습니다.', 'The NIfTI file is cut short.'), 'The NIfTI file is cut short.')

/** The voxel → RAS affine (sform, qform, else pixdim), row-major 4×4, and which one it came from. */
export function niftiAffine(h: NiftiHeader): { m: number[]; source: 'sform' | 'qform' | 'pixdim' } {
  const pd = [1, 2, 3].map((i) => (h.pixdim[i] > 0 && Number.isFinite(h.pixdim[i]) ? h.pixdim[i] : 1))
  if (h.sformCode > 0 && h.srow.some((v) => v !== 0)) return { m: [...h.srow, 0, 0, 0, 1], source: 'sform' }
  if (h.qformCode > 0) {
    const [b, c, d] = h.quatern
    const a = Math.sqrt(Math.max(0, 1 - (b * b + c * c + d * d)))
    const qfac = h.pixdim[0] < 0 ? -1 : 1
    const R = [a * a + b * b - c * c - d * d, 2 * (b * c - a * d), 2 * (b * d + a * c), 2 * (b * c + a * d), a * a + c * c - b * b - d * d, 2 * (c * d - a * b), 2 * (b * d - a * c), 2 * (c * d + a * b), a * a + d * d - c * c - b * b]
    const s = [pd[0], pd[1], pd[2] * qfac]
    return {
      m: [R[0] * s[0], R[1] * s[1], R[2] * s[2], h.qoffset[0], R[3] * s[0], R[4] * s[1], R[5] * s[2], h.qoffset[1], R[6] * s[0], R[7] * s[1], R[8] * s[2], h.qoffset[2], 0, 0, 0, 1],
      source: 'qform'
    }
  }
  return { m: scaleAffine([pd[0], pd[1], pd[2]]), source: 'pixdim' }
}

export interface NiftiSource {
  /** bytes of the data file (the .nii itself, or the .img), or a ranged reader */
  size: number
  read(offset: number, length: number): Promise<Uint8Array>
}

/** Frames are dim[4] × dim[5] … (time points, then vector components). */
export function niftiVolume(h: NiftiHeader, data: NiftiSource, dataOffset: number, tr: Tr): Volume {
  const [kind, comps, typeName] = TYPES[h.datatype]
  const d = h.dim
  const nx = d[1]
  const ny = d[0] >= 2 ? d[2] : 1
  const nz = d[0] >= 3 ? d[3] : 1
  let frames = 1
  for (let i = 4; i <= d[0]; i++) frames *= d[i]
  const perFrame = nx * ny * nz
  const sampleBytes = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, f32: 4, f64: 8, u64: 8, i64: 8 }[kind]
  const frameBytes = perFrame * comps * sampleBytes
  const need = dataOffset + frameBytes * frames
  const notes: string[] = []
  if (data.size < dataOffset + frameBytes) throw truncated(tr)
  let available = frames
  if (data.size < need) {
    available = Math.floor((data.size - dataOffset) / frameBytes)
    notes.push(tr(`파일이 잘려 ${frames}개 중 ${available}개 프레임만 있습니다.`, `The file is cut short: ${available} of ${frames} frames are present.`))
  }
  if (frameBytes > 1024 * 1024 * 1024) throw new MedError('nifti-too-large', tr('한 프레임이 1 GB를 넘어 표시할 수 없습니다.', 'One frame is over 1 GB: too large to show.'), 'One frame is over 1 GB: too large to show.')
  const { m: ras, source } = niftiAffine(h)
  const slope = h.sclSlope && Number.isFinite(h.sclSlope) ? h.sclSlope : 1
  const inter = h.sclSlope && Number.isFinite(h.sclInter) ? h.sclInter : 0
  const cache = new Map<number, VoxelArray>()
  const components: 1 | 3 = comps === 3 || comps === 4 ? 3 : 1
  const frame = (t: number): Promise<VoxelArray> | VoxelArray => {
    const tt = Math.min(t, available - 1)
    const hit = cache.get(tt)
    if (hit) return hit
    return data.read(dataOffset + tt * frameBytes, frameBytes).then((raw) => {
      if (raw.length < frameBytes) throw truncated(tr)
      let a = samplesOf(raw, 0, perFrame * comps, kind, h.little)
      if (comps === 2) a = magnitude(a as Float32Array | Float64Array, perFrame)
      else if (comps === 4) a = dropAlpha(a as Uint8Array, perFrame)
      if (cache.size > 3) cache.delete(cache.keys().next().value!)
      cache.set(tt, a)
      return a
    })
  }
  const spacing = [1, 2, 3].map((i) => Math.abs(h.pixdim[i]) || 1) as [number, number, number]
  const windows = h.calMax > h.calMin ? [{ name: tr('cal_min–cal_max', 'cal_min–cal_max'), center: (h.calMax + h.calMin) / 2, width: h.calMax - h.calMin }] : []
  const tUnit = h.xyztUnits & 0x38
  const tScale = tUnit === 8 ? 1 : tUnit === 16 ? 1e-3 : tUnit === 24 ? 1e-6 : 0
  if (source === 'pixdim') notes.push(tr('방향 정보(qform/sform)가 없어 축 방향을 알 수 없습니다.', 'No orientation (qform/sform): anatomical directions are unknown.'))
  if (comps === 2) notes.push(tr('복소수 데이터의 크기(magnitude)를 표시합니다.', 'Complex data: showing the magnitude.'))
  return {
    format: h.version === 2 ? 'NIfTI-2' : h.magic ? 'NIfTI-1' : 'ANALYZE 7.5',
    dims: [nx, ny, nz],
    frames: available,
    components,
    frame,
    spacing,
    affine: flipXY(ras),
    oriented: source !== 'pixdim',
    space: 'RAS',
    slope,
    intercept: inter,
    unit: '',
    invert: false,
    windows,
    modality: '',
    frameLabel: d[0] >= 5 && d[4] === 1 ? tr('성분', 'Component') : tr('시간', 'Time'),
    frameStep: d[0] >= 4 && d[4] > 1 && tScale && h.pixdim[4] > 0 ? h.pixdim[4] * tScale : undefined,
    notes,
    meta: niftiMeta(h, typeName, source)
  }
}

function magnitude(a: Float32Array | Float64Array, n: number): Float32Array {
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.hypot(a[i * 2], a[i * 2 + 1])
  return out
}

function dropAlpha(a: Uint8Array, n: number): Uint8Array {
  const out = new Uint8Array(n * 3)
  for (let i = 0; i < n; i++) {
    out[i * 3] = a[i * 4]
    out[i * 3 + 1] = a[i * 4 + 1]
    out[i * 3 + 2] = a[i * 4 + 2]
  }
  return out
}

const XFORM: Record<number, string> = { 0: 'unknown', 1: 'scanner', 2: 'aligned', 3: 'talairach', 4: 'mni_152', 5: 'template' }
const SPACE_UNITS: Record<number, string> = { 0: 'unknown', 1: 'm', 2: 'mm', 3: 'µm' }
const TIME_UNITS: Record<number, string> = { 0: 'unknown', 8: 's', 16: 'ms', 24: 'µs', 32: 'Hz', 40: 'ppm', 48: 'rad/s' }

function niftiMeta(h: NiftiHeader, typeName: string, source: string): MetaRow[] {
  const row = (name: string, value: string, vr = ''): MetaRow => ({ tag: '', name, vr, value })
  const f = (v: number) => fmtNum(v, 6)
  const rows: MetaRow[] = [
    row('sizeof_hdr', String(h.headerSize), 'int'),
    row('magic', h.magic || '(ANALYZE 7.5)', 'char'),
    row('byte order', h.little ? 'little endian' : 'big endian'),
    row('dim', `[${h.dim.join(', ')}]`, 'int'),
    row('datatype', `${h.datatype} (${typeName})`, 'int'),
    row('bitpix', String(h.bitpix), 'int'),
    row('pixdim', `[${h.pixdim.map(f).join(', ')}]`, 'float'),
    row('vox_offset', String(h.voxOffset), 'float'),
    row('scl_slope', f(h.sclSlope), 'float'),
    row('scl_inter', f(h.sclInter), 'float'),
    row('cal_min', f(h.calMin), 'float'),
    row('cal_max', f(h.calMax), 'float'),
    row('xyzt_units', `${h.xyztUnits} (space ${SPACE_UNITS[h.xyztUnits & 7] ?? '?'}, time ${TIME_UNITS[h.xyztUnits & 0x38] ?? '?'})`, 'char'),
    row('intent_code', `${h.intentCode}${h.intentName ? ` (${h.intentName})` : ''}`, 'int'),
    row('descrip', h.descrip, 'char'),
    row('aux_file', h.auxFile, 'char'),
    row('qform_code', `${h.qformCode} (${XFORM[h.qformCode] ?? '?'})`, 'int'),
    row('quatern_b/c/d', h.quatern.map(f).join(', '), 'float'),
    row('qoffset_x/y/z', h.qoffset.map(f).join(', '), 'float'),
    row('sform_code', `${h.sformCode} (${XFORM[h.sformCode] ?? '?'})`, 'int'),
    row('srow_x', h.srow.slice(0, 4).map(f).join(', '), 'float'),
    row('srow_y', h.srow.slice(4, 8).map(f).join(', '), 'float'),
    row('srow_z', h.srow.slice(8, 12).map(f).join(', '), 'float'),
    row('orientation from', source)
  ]
  h.extensions.forEach((e, i) => rows.push(row(`extension ${i + 1}`, `code ${e.code} (${EXT_CODES[e.code] ?? 'unknown'}), ${e.size} bytes${e.text ? `: ${e.text.slice(0, 300)}` : ''}`)))
  return rows
}
