/** MetaImage (ITK/VTK MetaIO): .mha with the data after the header (ElementDataFile = LOCAL) and .mhd with a
 *  separate data file (.raw, zlib-compressed .zraw, a LIST or a printf pattern of slice files). ElementType,
 *  ElementNumberOfChannels (RGB/RGBA as colour, other counts as frames), TransformMatrix/Offset/ElementSpacing
 *  (LPS, as ITK writes them), byte order, CompressedData, HeaderSize; 4-D images as frames. */
import { concat, MissingData, printf, type DataReader } from './nrrd.ts'
import { unpack } from './unpack.ts'
import { allocate, KIND_BYTES, MedError, samplesOf, scaleAffine, type MetaRow, type SampleKind, type Volume, type VoxelArray } from './volume.ts'

type Tr = (ko: string, en: string) => string

export interface MetaHeader {
  fields: Map<string, string>
  /** keys in file order with their values */
  rows: [string, string][]
  /** first data byte after the ElementDataFile line */
  dataStart: number
}

/** True when the text looks like a MetaImage header. */
export function isMetaImage(b: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(b.subarray(0, 4096))
  return /^\s*(ObjectType\s*=\s*Image\b|NDims\s*=)/im.test(head) && /^\s*(DimSize|ElementType)\s*=/m.test(head)
}

export function parseMetaHeader(b: Uint8Array): MetaHeader {
  const fields = new Map<string, string>()
  const rows: [string, string][] = []
  let p = 0
  const limit = Math.min(b.length, 1 << 20)
  while (p < limit) {
    let e = p
    while (e < limit && b[e] !== 0x0a) e++
    const line = new TextDecoder('latin1').decode(b.subarray(p, e)).replace(/\r$/, '')
    p = e + 1
    const i = line.indexOf('=')
    if (i < 0) continue
    const key = line.slice(0, i).trim()
    const value = line.slice(i + 1).trim()
    fields.set(key.toLowerCase(), value)
    rows.push([key, value])
    if (key.toLowerCase() === 'elementdatafile') break
  }
  if (!fields.has('elementdatafile') && !fields.has('dimsize')) throw new MedError('mha-header', 'MetaImage 헤더가 아닙니다 (DimSize/ElementDataFile 없음).', 'Not a MetaImage header (no DimSize or ElementDataFile).')
  return { fields, rows, dataStart: Math.min(p, b.length) }
}

const TYPES: Record<string, SampleKind> = {
  MET_UCHAR: 'u8',
  MET_CHAR: 'i8',
  MET_USHORT: 'u16',
  MET_SHORT: 'i16',
  MET_UINT: 'u32',
  MET_INT: 'i32',
  MET_ULONG: 'u32',
  MET_LONG: 'i32',
  MET_ULONG_LONG: 'u64',
  MET_LONG_LONG: 'i64',
  MET_FLOAT: 'f32',
  MET_DOUBLE: 'f64'
}

const numbers = (s: string | undefined): number[] => (s ? s.split(/\s+/).filter(Boolean).map(Number) : [])
const truthy = (s: string | undefined): boolean => /^(true|1|yes)$/i.test(s ?? '')

export function metaRowsOf(h: MetaHeader): MetaRow[] {
  return h.rows.map(([k, v]) => ({ tag: '', name: k, vr: '', value: v }))
}

export async function metaImageVolume(b: Uint8Array, h: MetaHeader, readData: DataReader, tr: Tr): Promise<Volume> {
  const f = h.fields
  const meta = metaRowsOf(h)
  if ((f.get('objecttype') ?? 'Image').toLowerCase() !== 'image') throw new MedError('mha-object', `ObjectType "${f.get('objecttype')}"은 영상이 아닙니다.`, `ObjectType "${f.get('objecttype')}" is not an image.`)
  const nd = Number(f.get('ndims'))
  const dimSize = numbers(f.get('dimsize'))
  if (!(nd >= 1) || dimSize.length < nd || dimSize.slice(0, nd).some((s) => !(s >= 1))) throw new MedError('mha-dims', 'MetaImage 헤더의 NDims/DimSize가 잘못되었습니다.', 'The MetaImage header has an invalid NDims or DimSize.')
  const typeName = (f.get('elementtype') ?? '').toUpperCase()
  const kind = TYPES[typeName]
  if (!kind) throw new MedError('mha-type', `ElementType "${typeName}"은 지원하지 않습니다.`, `ElementType "${typeName}" is not supported.`)
  const channels = Math.max(1, Number(f.get('elementnumberofchannels') ?? 1) || 1)
  const msb = truthy(f.get('binarydatabyteordermsb') ?? f.get('elementbyteordermsb'))
  const compressed = truthy(f.get('compresseddata'))
  const binary = f.has('binarydata') ? truthy(f.get('binarydata')) : true
  const headerSize = Number(f.get('headersize') ?? 0) || 0
  const total = dimSize.slice(0, nd).reduce((p, s) => p * s, 1) * channels
  const bytesNeeded = total * KIND_BYTES[kind]
  // the data
  const fileSpec = f.get('elementdatafile') ?? 'LOCAL'
  let pieces: Uint8Array[] = []
  if (/^LOCAL$/i.test(fileSpec)) pieces = [b.subarray(h.dataStart)]
  else {
    const parts = fileSpec.split(/\s+/)
    let names: string[]
    if (parts[0] === 'LIST') {
      // file names follow the header line, one per line
      names = new TextDecoder('latin1').decode(b.subarray(h.dataStart)).split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    } else if (parts.length >= 4 && /%/.test(parts[0])) {
      const [pat, a, z, s] = parts
      names = []
      for (let k = Number(a); k <= Number(z) && names.length < 100000; k += Number(s) || 1) names.push(printf(pat, k))
    } else names = [fileSpec]
    const missing: string[] = []
    for (const name of names) {
      const d = await readData(name)
      if (!d) missing.push(name)
      else pieces.push(d)
    }
    if (missing.length) throw new MissingData(missing, meta, 'MetaImage')
  }
  const decoded: Uint8Array[] = []
  for (let p of pieces) {
    if (compressed) p = await unpack(p, 'zlib')
    if (headerSize > 0) p = p.subarray(headerSize)
    decoded.push(p)
  }
  let all = decoded.length === 1 ? decoded[0] : concat(decoded)
  if (headerSize === -1 && binary) all = all.subarray(Math.max(0, all.length - bytesNeeded))
  let samples: VoxelArray
  const tooShort = () => new MedError('mha-truncated', tr('MetaImage 데이터가 잘렸습니다: 헤더의 크기보다 짧습니다.', 'The MetaImage data is cut short: shorter than the header says.'), 'The MetaImage data is cut short: shorter than the header says.')
  if (!binary) {
    const nums = new TextDecoder('latin1').decode(all).split(/[\s,]+/).filter(Boolean)
    if (nums.length < total) throw tooShort()
    samples = allocate(kind === 'u64' || kind === 'i64' ? 'f64' : kind, total)
    for (let i = 0; i < total; i++) samples[i] = Number(nums[i])
  } else {
    if (all.length < bytesNeeded) throw tooShort()
    samples = samplesOf(all, 0, total, kind, !msb)
  }
  // shape: channels fastest, then x, y, z, (t)
  const n: [number, number, number] = [dimSize[0], nd >= 2 ? dimSize[1] : 1, nd >= 3 ? dimSize[2] : 1]
  const frames = nd >= 4 ? dimSize.slice(3, nd).reduce((p, s) => p * s, 1) : 1
  const perFrame = n[0] * n[1] * n[2]
  const comps: 1 | 3 = channels === 3 || channels === 4 ? 3 : 1
  const data: VoxelArray[] = []
  if (channels === 1 || channels === 3) {
    for (let t = 0; t < frames; t++) data.push(samples.subarray(t * perFrame * channels, (t + 1) * perFrame * channels))
  } else if (channels === 4) {
    for (let t = 0; t < frames; t++) {
      const out = allocate(kind, perFrame * 3)
      for (let i = 0; i < perFrame; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = samples[(t * perFrame + i) * 4 + c]
      data.push(out)
    }
  } else {
    // other channel counts: each channel of each frame is a frame of its own
    for (let t = 0; t < frames; t++)
      for (let c = 0; c < channels; c++) {
        const out = allocate(kind === 'u64' || kind === 'i64' ? 'f64' : kind, perFrame)
        for (let i = 0; i < perFrame; i++) out[i] = samples[(t * perFrame + i) * channels + c]
        data.push(out)
      }
  }
  // geometry (LPS, ITK)
  const spacing = numbers(f.get('elementspacing') ?? f.get('elementsize'))
  const sp = [0, 1, 2].map((i) => Math.abs(spacing[i]) || 1) as [number, number, number]
  const tm = numbers(f.get('transformmatrix') ?? f.get('rotation') ?? f.get('orientation'))
  const off = numbers(f.get('offset') ?? f.get('position') ?? f.get('origin'))
  const o = [off[0] ?? 0, off[1] ?? 0, off[2] ?? 0]
  let affine = scaleAffine(sp, o as [number, number, number])
  let oriented = false
  const k = Math.min(nd, 3)
  if (tm.length === k * k && k >= 2) {
    // axis a's direction: the a-th group of k values
    const dir = (a: number) => (a < k ? [0, 1, 2].map((w) => (w < k ? tm[a * k + w] : 0)) : [0, 0, 1])
    const c = [dir(0), dir(1), dir(2)]
    affine = [c[0][0] * sp[0], c[1][0] * sp[1], c[2][0] * sp[2], o[0], c[0][1] * sp[0], c[1][1] * sp[1], c[2][1] * sp[2], o[1], c[0][2] * sp[0], c[1][2] * sp[1], c[2][2] * sp[2], o[2], 0, 0, 0, 1]
    oriented = k === 3
  }
  const lo = Number(f.get('elementmin'))
  const hi = Number(f.get('elementmax'))
  return {
    format: `MetaImage${/^LOCAL$/i.test(fileSpec) ? '' : ' (detached)'}${compressed ? ' · zlib' : ''}`,
    dims: n,
    frames: data.length,
    components: comps,
    frame: (t) => data[t],
    spacing: sp,
    affine,
    oriented,
    space: 'LPS',
    slope: 1,
    intercept: 0,
    unit: '',
    invert: false,
    windows: Number.isFinite(lo) && Number.isFinite(hi) && hi > lo ? [{ name: 'ElementMin–Max', center: (lo + hi) / 2, width: hi - lo }] : [],
    modality: (f.get('modality') ?? '').replace(/^MET_MOD_/, ''),
    frameLabel: channels > 1 && comps === 1 ? tr('채널', 'Channel') : tr('시간', 'Time'),
    notes: [],
    meta
  }
}
