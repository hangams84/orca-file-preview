/** NRRD (teem's "nearly raw raster data", NRRD0001–0005): attached data after the header's blank line, or
 *  detached (.nhdr with `data file:` — one file, a LIST, or a printf pattern); encodings raw, ascii/text/txt,
 *  hex, gzip and bzip2; byte and line skips; endian; space, space directions and space origin (LPS/RAS…);
 *  kinds (an RGB/RGBA-colour axis becomes colour, other non-spatial axes frames). */
import { unpack } from './unpack.ts'
import { allocate, flipXY, KIND_BYTES, MedError, samplesOf, scaleAffine, type MetaRow, type SampleKind, type Volume, type VoxelArray } from './volume.ts'

type Tr = (ko: string, en: string) => string

export interface NrrdHeader {
  magic: string
  fields: Map<string, string>
  keyvals: [string, string][]
  /** header lines in order (comments included), for the info table */
  lines: string[]
  /** offset of the first data byte (attached data), or the file length */
  dataStart: number
  /** detached data files (`data file:`), resolved names; empty for attached data */
  dataFiles: string[]
}

/** True when the bytes start with an NRRD magic. */
export const isNrrd = (b: Uint8Array): boolean => b.length >= 8 && new TextDecoder('latin1').decode(b.subarray(0, 7)) === 'NRRD000'

export function parseNrrdHeader(b: Uint8Array): NrrdHeader {
  if (!isNrrd(b)) throw new MedError('nrrd-magic', 'NRRD 파일이 아닙니다 (NRRD000x로 시작하지 않음).', 'Not an NRRD file (does not start with NRRD000x).')
  // the header ends at the first empty line (or the end of a detached header)
  const limit = Math.min(b.length, 1 << 20)
  let end = limit
  let dataStart = b.length
  for (let i = 0; i < limit; i++) {
    if (b[i] !== 0x0a) continue
    const next = i + 1
    if (b[next] === 0x0a) {
      end = i
      dataStart = next + 1
      break
    }
    if (b[next] === 0x0d && b[next + 1] === 0x0a) {
      end = i
      dataStart = next + 2
      break
    }
  }
  const text = new TextDecoder('latin1').decode(b.subarray(0, end))
  const lines = text.split(/\r?\n/)
  const fields = new Map<string, string>()
  const keyvals: [string, string][] = []
  const dataFiles: string[] = []
  let listMode = false
  for (const line of lines.slice(1)) {
    if (listMode) {
      if (line.trim()) dataFiles.push(line.trim())
      continue
    }
    if (line.startsWith('#') || !line.trim()) continue
    const kv = line.indexOf(':=')
    const f = line.indexOf(': ')
    if (kv >= 0 && (f < 0 || kv < f)) {
      keyvals.push([line.slice(0, kv), line.slice(kv + 2)])
      continue
    }
    if (f < 0) continue
    const key = line.slice(0, f).trim().toLowerCase()
    const value = line.slice(f + 2).trim()
    fields.set(key, value)
    if (key === 'data file' || key === 'datafile') {
      const parts = value.split(/\s+/)
      if (parts[0] === 'LIST') listMode = true
      else if (parts.length >= 4 && /%/.test(parts[0])) {
        // printf pattern: name%03d.raw min max step [subdim]
        const [pat, a, z, s] = parts
        const min = Number(a)
        const max = Number(z)
        const step = Number(s) || 1
        for (let k = min; step > 0 ? k <= max : k >= max; k += step) {
          if (dataFiles.length > 100000) break
          dataFiles.push(printf(pat, k))
        }
      } else dataFiles.push(value)
    }
  }
  return { magic: lines[0].trim(), fields, keyvals, lines, dataStart: dataFiles.length ? b.length : dataStart, dataFiles }
}

/** `name%03d.raw` with k filled in. */
export const printf = (pat: string, k: number): string => pat.replace(/%(0?)(\d*)d/, (_m, zero: string, width: string) => String(k).padStart(Number(width) || 0, zero ? '0' : ' '))

const TYPES: [RegExp, SampleKind][] = [
  [/^(signed char|int8|int8_t)$/, 'i8'],
  [/^(uchar|unsigned char|uint8|uint8_t)$/, 'u8'],
  [/^(short|short int|signed short|signed short int|int16|int16_t)$/, 'i16'],
  [/^(ushort|unsigned short|unsigned short int|uint16|uint16_t)$/, 'u16'],
  [/^(int|signed int|int32|int32_t)$/, 'i32'],
  [/^(uint|unsigned int|uint32|uint32_t)$/, 'u32'],
  [/^(longlong|long long|long long int|signed long long|signed long long int|int64|int64_t)$/, 'i64'],
  [/^(ulonglong|unsigned long long|unsigned long long int|uint64|uint64_t)$/, 'u64'],
  [/^float$/, 'f32'],
  [/^double$/, 'f64']
]

const COLOR_KINDS = /^(rgb-color|rgba-color|3-color|4-color|hsv-color|xyz-color)$/i
const SPATIAL_KINDS = /^(domain|space)$/i

/** Parses `(x,y,z)` vectors and `none`. */
function vectors(s: string | undefined): (number[] | null)[] {
  if (!s) return []
  const out: (number[] | null)[] = []
  const re = /\(([^)]*)\)|none/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) out.push(m[1] === undefined ? null : m[1].split(',').map((x) => Number(x.trim())))
  return out
}

/** Reads a detached data file by the name the header gives; null when it is not available. */
export type DataReader = (name: string) => Promise<Uint8Array | null>

/** Raised when the detached data file is not available: the viewer shows the header and asks for it. */
export class MissingData extends Error {
  constructor(
    readonly files: string[],
    readonly meta: MetaRow[],
    readonly format: string
  ) {
    super(`missing data file: ${files.join(', ')}`)
    this.name = 'MissingData'
  }
}

const wide = (k: SampleKind): SampleKind => (k === 'u64' || k === 'i64' ? 'f64' : k)

export async function nrrdVolume(b: Uint8Array, h: NrrdHeader, readData: DataReader, tr: Tr): Promise<Volume> {
  const meta = nrrdMeta(h)
  const f = h.fields
  const typeName = (f.get('type') ?? '').toLowerCase()
  const kind = TYPES.find(([re]) => re.test(typeName))?.[1]
  if (!kind) throw new MedError('nrrd-type', `NRRD 형식(type) "${typeName}"은 지원하지 않습니다.`, `NRRD type "${typeName}" is not supported.`)
  const dim = Number(f.get('dimension'))
  const sizes = (f.get('sizes') ?? '').split(/\s+/).filter(Boolean).map(Number)
  if (!(dim >= 1) || sizes.length !== dim || sizes.some((s) => !(s >= 1))) throw new MedError('nrrd-sizes', 'NRRD 헤더의 dimension/sizes가 잘못되었습니다.', 'The NRRD header has an invalid dimension or sizes.')
  const kinds = (f.get('kinds') ?? '').split(/\s+/).filter(Boolean)
  const dirs = vectors(f.get('space directions'))
  const spacings = (f.get('spacings') ?? '').split(/\s+/).filter(Boolean).map(Number)
  // which axes are spatial, which one holds colour, the rest are frames
  const spatial: number[] = []
  const colour = sizes.findIndex((s, a) => COLOR_KINDS.test(kinds[a] ?? '') && (s === 3 || s === 4))
  for (let a = 0; a < dim; a++) {
    if (a === colour) continue
    const isSpace = dirs.length === dim ? dirs[a] !== null : kinds.length === dim ? SPATIAL_KINDS.test(kinds[a]) || kinds[a] === '???' : true
    if (isSpace && spatial.length < 3) spatial.push(a)
  }
  if (!spatial.length) spatial.push(colour === 0 ? 1 : 0)
  const frameAxes = sizes.map((_, a) => a).filter((a) => a !== colour && !spatial.includes(a))
  const total = sizes.reduce((p, s) => p * s, 1)
  const bytesNeeded = total * KIND_BYTES[kind]
  // the data
  const encoding = (f.get('encoding') ?? 'raw').toLowerCase()
  const little = (f.get('endian') ?? 'little').toLowerCase() !== 'big'
  const lineSkip = Number(f.get('line skip') ?? f.get('lineskip') ?? 0) || 0
  const byteSkip = Number(f.get('byte skip') ?? f.get('byteskip') ?? 0) || 0
  const pieces: Uint8Array[] = []
  if (h.dataFiles.length) {
    const missing: string[] = []
    for (const name of h.dataFiles) {
      const d = await readData(name)
      if (!d) missing.push(name)
      else pieces.push(d)
    }
    if (missing.length) throw new MissingData(missing, meta, 'NRRD')
  } else pieces.push(b.subarray(h.dataStart))
  const tooShort = () => new MedError('nrrd-truncated', tr('NRRD 데이터가 잘렸습니다: 헤더의 크기보다 짧습니다.', 'The NRRD data is cut short: shorter than the header says.'), 'The NRRD data is cut short: shorter than the header says.')
  const decoded: Uint8Array[] = []
  for (let p of pieces) {
    if (lineSkip) {
      let n = 0
      let i = 0
      while (n < lineSkip && i < p.length) if (p[i++] === 0x0a) n++
      p = p.subarray(i)
    }
    if (encoding === 'gzip' || encoding === 'gz') p = await unpack(p, 'gzip')
    else if (encoding === 'bzip2' || encoding === 'bz2') p = await unpack(p, 'bzip2')
    if (byteSkip > 0) p = p.subarray(byteSkip)
    decoded.push(p)
  }
  let samples: VoxelArray
  if (encoding === 'ascii' || encoding === 'text' || encoding === 'txt') {
    const nums = decoded
      .map((d) => new TextDecoder('latin1').decode(d))
      .join('\n')
      .split(/[\s,]+/)
      .filter(Boolean)
    if (nums.length < total) throw tooShort()
    samples = allocate(wide(kind), total)
    for (let i = 0; i < total; i++) samples[i] = Number(nums[i])
  } else if (encoding === 'hex') {
    const hex = decoded.map((d) => new TextDecoder('latin1').decode(d)).join('').replace(/[^0-9a-fA-F]/g, '')
    if (hex.length < bytesNeeded * 2) throw tooShort()
    const raw = new Uint8Array(bytesNeeded)
    for (let i = 0; i < bytesNeeded; i++) raw[i] = parseInt(hex.substr(i * 2, 2), 16)
    samples = samplesOf(raw, 0, total, kind, little)
  } else if (['raw', 'gzip', 'gz', 'bzip2', 'bz2'].includes(encoding)) {
    let all = decoded.length === 1 ? decoded[0] : concat(decoded)
    if (byteSkip === -1) {
      if (encoding !== 'raw') throw new MedError('nrrd-skip', '"byte skip: -1"은 raw 인코딩에서만 쓸 수 있습니다.', '"byte skip: -1" works with raw encoding only.')
      all = all.subarray(Math.max(0, all.length - bytesNeeded))
    }
    if (all.length < bytesNeeded) throw tooShort()
    samples = samplesOf(all, 0, total, kind, little)
  } else throw new MedError('nrrd-encoding', `NRRD 인코딩 "${encoding}"은 지원하지 않습니다.`, `NRRD encoding "${encoding}" is not supported.`)

  // reshape to [colour][x][y][z] per frame
  const strides: number[] = []
  let s = 1
  for (let a = 0; a < dim; a++) {
    strides.push(s)
    s *= sizes[a]
  }
  const nComp = colour >= 0 ? sizes[colour] : 1
  const comps: 1 | 3 = nComp >= 3 ? 3 : 1
  const n = [0, 1, 2].map((i) => (spatial[i] !== undefined ? sizes[spatial[i]] : 1)) as [number, number, number]
  const frames = frameAxes.reduce((p, a) => p * sizes[a], 1)
  const perFrame = n[0] * n[1] * n[2]
  const data: VoxelArray[] = []
  const lead = colour === 0 ? 1 : 0
  const contiguous = (colour < 0 || colour === 0) && nComp !== 4 && spatial.every((a, i) => a === i + lead) && frameAxes.every((a, i) => a === spatial.length + lead + i)
  for (let t = 0; t < frames; t++) {
    if (contiguous) {
      data.push(samples.subarray(t * perFrame * nComp, (t + 1) * perFrame * nComp))
      continue
    }
    let base = 0
    let rest = t
    for (const a of frameAxes) {
      base += (rest % sizes[a]) * strides[a]
      rest = Math.floor(rest / sizes[a])
    }
    const out = allocate(wide(kind), perFrame * comps)
    const st = [0, 1, 2].map((i) => (spatial[i] !== undefined ? strides[spatial[i]] : 0))
    const cs = colour >= 0 ? strides[colour] : 0
    let o = 0
    for (let k = 0; k < n[2]; k++)
      for (let j = 0; j < n[1]; j++)
        for (let i = 0; i < n[0]; i++) {
          const p = base + i * st[0] + j * st[1] + k * st[2]
          for (let c = 0; c < comps; c++) out[o++] = samples[p + c * cs]
        }
    data.push(out)
  }
  // geometry
  const space = (f.get('space') ?? '').toLowerCase()
  const origin = vectors(f.get('space origin'))[0] ?? [0, 0, 0]
  const o: [number, number, number] = [origin[0] ?? 0, origin[1] ?? 0, origin[2] ?? 0]
  let affine: number[]
  let oriented = false
  const notes: string[] = []
  const spacing = [1, 1, 1] as [number, number, number]
  if (dirs.length === dim && spatial.every((a) => dirs[a])) {
    const c: number[][] = [0, 1, 2].map((i) => {
      const v = spatial[i] !== undefined ? dirs[spatial[i]] : null
      return v ? [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0] : []
    })
    // a 2-D image: the third axis is the normal of the first two
    if (!c[1].length) c[1] = [0, 1, 0]
    if (!c[2].length) c[2] = unit(cross(c[0], c[1]))
    c.forEach((v, i) => (spacing[i] = Math.hypot(v[0], v[1], v[2]) || 1))
    affine = [c[0][0], c[1][0], c[2][0], o[0], c[0][1], c[1][1], c[2][1], o[1], c[0][2], c[1][2], c[2][2], o[2], 0, 0, 0, 1]
    if (/^(right-anterior-superior|ras)$/.test(space)) {
      affine = flipXY(affine)
      oriented = true
    } else if (/^(left-anterior-superior|las)$/.test(space)) {
      for (let k = 0; k < 4; k++) affine[4 + k] = -affine[4 + k]
      oriented = true
    } else if (/^(left-posterior-superior|lps)$/.test(space)) oriented = true
    else notes.push(tr(`좌표계 "${space || '없음'}"는 환자 기준이 아니어서 방향 글자를 표시하지 않습니다.`, `Space "${space || 'none'}" is not patient-based: no anatomical labels.`))
  } else {
    spatial.forEach((a, i) => (spacing[i] = Math.abs(spacings[a]) || 1))
    affine = scaleAffine(spacing, o)
  }
  const min = Number(f.get('min'))
  const max = Number(f.get('max'))
  return {
    format: `NRRD${h.dataFiles.length ? ' (detached)' : ''} · ${encoding}`,
    dims: n,
    frames,
    components: comps,
    frame: (t) => data[t],
    spacing,
    affine,
    oriented,
    space: /^(right-anterior-superior|ras)$/.test(space) ? 'RAS' : 'LPS',
    slope: 1,
    intercept: 0,
    unit: '',
    invert: false,
    windows: Number.isFinite(min) && Number.isFinite(max) && max > min ? [{ name: 'min–max', center: (min + max) / 2, width: max - min }] : [],
    modality: '',
    frameLabel: frameAxes.length ? frameAxes.map((a) => kinds[a] || `axis ${a}`).join('×') : '',
    notes,
    meta
  }
}

const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (v: number[]) => {
  const n = Math.hypot(v[0], v[1], v[2]) || 1
  return v.map((x) => x / n)
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

export function nrrdMeta(h: NrrdHeader): MetaRow[] {
  const rows: MetaRow[] = [{ tag: '', name: 'magic', vr: '', value: h.magic }]
  for (const [k, v] of h.fields) rows.push({ tag: '', name: k, vr: 'field', value: v })
  for (const [k, v] of h.keyvals) rows.push({ tag: '', name: k, vr: 'key/value', value: v })
  for (const l of h.lines) if (l.startsWith('#')) rows.push({ tag: '', name: '#', vr: 'comment', value: l.replace(/^#\s?/, '') })
  if (h.dataFiles.length > 1) rows.push({ tag: '', name: 'data files', vr: '', value: `${h.dataFiles.length}: ${h.dataFiles.slice(0, 5).join(', ')}${h.dataFiles.length > 5 ? ' …' : ''}` })
  return rows
}
